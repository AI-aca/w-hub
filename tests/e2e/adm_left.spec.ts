// 항목 116 입시 전수 대조에서 남은 것(통합 가지로 다시 대조, 보고서 reports/redesign) — 고치기 전에 틀린 것을 먼저 잡는 화면 시험.
//   E8 참고용 학생은 자소서 칸이 '-'(원본 과학고 대시보드, 문서 52 399줄) · 숫자 칩에도 세지 않음.
// 자료는 모두 지어낸 가상 자료. 입시 영역은 이 시험 DB 에서만 켠다. 사진은 SHOTS_DIR 아래 adm_left/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/adm_left`;
const shot = async (page: Page, name: string) => { mkdirSync(OUT, { recursive: true }); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true }); };
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
const SCH = "가상남은과고";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = String(S.owner)): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function open(page: Page, email: string, path: string) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, email, email);
  await page.goto(path);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const row = (page: Page, name: string) => page.locator(".content table.t tbody tr").filter({ hasText: name });
const chip = (page: Page, name: string) => page.getByRole("group", { name: "빠른 거름" }).getByRole("button").filter({ hasText: new RegExp(`^${name}\\d+$`) });

test("준비: 입시 영역 켜기(시험 DB 만)·가상 학생(보통·참고용)·지원학교 문항", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'admission'`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as { workspace_id: string; name: string; id: number }[];
  const cid = centers.find((c) => c.workspace_id === "weiz")!.id; // 작업공간 A 의 첫 센터(이름은 시험 DB 것)
  for (const [k, n] of [["A", "가상남갑"], ["R", "가상남참고"]]) {
    S[k] = (await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" })).id as number;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: 2028 });
  }
  await call(request, "admEssaySchoolSave", { school_name: SCH, school_year: null, include_spaces: true, questions: [{ label: "가상 동기", content: "가상 지원 동기를 쓰세요.", limit_chars: 100, details: [] }] });
  const rows = (await call(request, "admList")).rows as { student_id: number; track_id: number }[];
  for (const k of ["A", "R"]) {
    S["t" + k] = rows.find((r) => r.student_id === S[k])!.track_id;
    await call(request, "admProfileSave", { track_id: S["t" + k], ver: 0, target_school: SCH, ...(k === "R" ? { is_reference: true } : {}) });
  }
});

test("E8 참고용 학생: 자소서 칸은 '-'(상태·글자수·선생님 수정·마지막 저장) · 작성전 칩에 세지 않음 · 보통 학생은 그대로", async ({ page }) => {
  await open(page, "owner@test.kr", "/#/weiz/record");
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await expect(page.locator(".content table.t thead th")).toHaveText(["센터", "학생", "지원학교", "자소서 상태", "글자수 현황", "선생님 수정", "마지막 저장", "열기"]);
  const cells = (name: string) => row(page, name).locator("td");
  await expect(cells("가상남갑").nth(3)).toHaveText("작성전");
  for (const i of [3, 4, 5, 6]) await expect(cells("가상남참고").nth(i), `참고용 칸 ${i}`).toHaveText("-");
  await expect(chip(page, "작성전")).toHaveText("작성전1");
  await chip(page, "작성전").click();
  await expect(row(page, "가상남참고")).toHaveCount(0);
  await expect(row(page, "가상남갑")).toHaveCount(1);
  await shot(page, "E8_참고용_자소서칸");
});

test("71·25·92 생기부 목록에서만 숨기기: 숨긴 학생은 생기부 목록에서 빠지고 자소서 목록엔 그대로 · 생기부 설정 '숨긴 학생' 표 [다시 보이기] → 생기부 목록에 돌아옴", async ({ page, request }) => {
  const rows = (await call(request, "admList")).rows as { track_id: number; ver: number }[];
  const v = rows.find((r) => r.track_id === S.tA)!.ver;
  await call(request, "admRecordListHide", { track_id: S.tA, hidden: true, ver: v });
  await open(page, "owner@test.kr", "/#/weiz/record");
  await expect(row(page, "가상남참고")).toHaveCount(1);
  await expect(row(page, "가상남갑"), "생기부 목록에서 빠짐").toHaveCount(0);
  await page.locator(".top").getByRole("link", { name: "자소서", exact: true }).click();
  await expect(row(page, "가상남갑"), "자소서 목록엔 그대로").toHaveCount(1);
  await page.goto("/#/weiz/record/settings");
  const card = page.getByRole("region", { name: "숨긴 학생" }).or(page.locator('[aria-label="숨긴 학생"]'));
  const t = card.getByRole("table", { name: "숨긴 학생 목록" });
  await expect(t.locator("tbody tr")).toHaveCount(1);
  await expect(t.locator("tbody tr").first()).toContainText("가상남갑");
  await expect(t.locator("tbody tr").first()).toContainText("2028");
  await shot(page, "71_숨긴학생_표");
  await t.getByRole("button", { name: "가상남갑 다시 보이기" }).click();
  await expect(t.locator("tbody tr")).toHaveText(["숨긴 학생이 없습니다."]);
  await page.goto("/#/weiz/record");
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(row(page, "가상남갑"), "생기부 목록에 돌아옴").toHaveCount(1);
});
