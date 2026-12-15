// 홈 '진단 전 입시 학생'(항목 117 검수 낮음 5): 두 작업공간에서 숫자 카드(있을 때 — 작업공간 A 원장은 카드 4장 상한에 밀려 없음)와
//   지금 바로 할 일 묶음의 수 = 그 [모두 보기 ›]·카드로 닿은 생기부 목록의 줄 수.
//   닿은 목록은 조건 줄에 '진단 전'이 보이고 [거르기 풀기]로 모두 보기. 작업공간 A = 생기부 파일을 올렸는데 진단이 없는 학생,
//   작업공간 B = 진단이 없는 학생 모두(서버 core/home.ts admission 과 같은 조건). 자료는 모두 가상(이름·학교). 입시 영역은 이 시험 DB 에서만 켠다.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'admission' and workspace_id in ('weiz', 'yonsei')`);
});
test.afterAll(() => sql(`update core.workspace_areas set ready = false where area = 'admission' and workspace_id in ('weiz', 'yonsei')`));
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};

async function call(rq: APIRequestContext, ws: string, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const rows = (page: Page) => page.locator(".content table.t tbody tr").filter({ hasText: "가상대기" });
const card = (page: Page) => page.locator(".home a.kpi", { has: page.locator(".k", { hasText: /^진단 전 입시 학생$/ }) });
const todo = (page: Page) => page.getByRole("region", { name: "진단 전 입시 학생" });

test("준비: 두 작업공간에 가상 입시 학생(A: 파일만 둘 · 파일 없음 하나, B: 진단 없음 셋)", async ({ request }) => {
  const cred = await (await request.get(`${SIGN}?email=${encodeURIComponent("owner@test.kr")}&name=${encodeURIComponent("원장")}`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  const centers = (await call(request, "weiz", "me")).centers as J[];
  for (const [ws, n, withFile] of [["weiz", "가상대기가", true], ["weiz", "가상대기나", true], ["weiz", "가상대기다", false],
    ["yonsei", "가상대기라", false], ["yonsei", "가상대기마", false], ["yonsei", "가상대기바", true]] as [string, string, boolean][]) {
    const cid = centers.find((c) => c.workspace_id === ws).id;
    const id = (await call(request, ws, "studentSave", { name: n, center_id: cid, school_name: "가상대기중학교" })).id;
    await call(request, ws, "studentTrackSave", { student_id: id, school_year: 2028 });
    if (withFile) sql(`insert into admission.record_files (student_id, stage, storage_path, file_name, file_size, parsed_text, parsed_at, uploaded_by, uploaded_at)
      values ('${id}', 'C', '${id}/1_C_wait.pdf', '[생기부] 가상.pdf', 1000, '가상 생기부 글자', now(), 'owner@test.kr', now())`);
  }
});

for (const [ws, want, all] of [["weiz", 2, 3], ["yonsei", 3, 3]] as [string, number, number][]) {
  test(`${ws === "weiz" ? "작업공간 A" : "작업공간 B"}: 진단 전 ${want}명 = 홈에서 간 생기부 목록 줄 수 · 조건 줄 '진단 전' · [거르기 풀기]`, async ({ page }) => {
    await prepare(page);
    await page.goto("/");
    await loginAs(page, "owner@test.kr", "원장");
    await page.goto(`/#/${ws}/home`);
    await expect(todo(page)).toContainText(`${want}건`);
    if (ws === "yonsei") {
      await expect(card(page).locator(".v")).toContainText(String(want));
      await expect(card(page)).toHaveAttribute("href", `#/${ws}/record?g=none`);
    } else await expect(card(page), "작업공간 A 원장 홈은 카드 4장 상한에 밀림").toHaveCount(0);
    await todo(page).getByRole("link", { name: "모두 보기 ›" }).click();
    await expect(page).toHaveURL(new RegExp(`#/${ws}/record\\?g=none$`));
    await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
    await expect(rows(page)).toHaveCount(want);
    await expect(page.locator(".cond .cond-v")).toContainText("진단 전");
    await page.locator(".cond").getByRole("button", { name: "거르기 풀기" }).click();
    await expect(rows(page)).toHaveCount(all);
    await expect(page.locator(".cond").getByRole("button", { name: "거르기 풀기" })).toHaveCount(0);
    await expect(page).not.toHaveURL(/g=none/);
  });
}
