// 받아 둔 명단이 다른 화면의 저장을 따라가는지(web/src/shell/fresh.ts — 학생 · 홈 · 관리 걷기 12-25): 입시 목록 넷과 학생 목록을 열어 둔 채
//   [학생]에서 등록 · 보관하고 새로 고침 없이 돌아오면 네 목록에 나타나고 빠진다. 저장이 없으면 다시 받지 않는다. 두 작업공간 · 가상 학생.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

const expect = base.configure({ timeout: 20_000 }), db = testDb(), OW = "owner@test.kr";
const LISTS = ["생기부", "자소서", "면접", "지원·합격"], NEW = "가상새얼굴", OLD = "가상먼저";
test.use({ actionTimeout: 15_000 });
test.beforeAll(async () => { resetDb(); await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`; });
test.afterAll(() => db.end());

const idle = (p: Page) => expect(p.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0);
async function top(p: Page, name: string): Promise<void> {
  const a = p.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name, exact: true });
  await a.click();
  await expect(a, "화면이 바뀐 뒤에 본다(앞 화면의 표를 보지 않게)").toHaveAttribute("aria-current", "page");
  await idle(p);
}
const row = (p: Page, name: string) => p.locator(".content table tbody tr").filter({ hasText: name });

for (const ws of ["weiz", "yonsei"]) test(`다른 화면에서 등록 · 보관 → 새로 고침 없이 입시 목록 넷 · 학생 목록이 따라옴 (${ws === "weiz" ? "작업공간 A" : "작업공간 B"})`, async ({ page: p, request: rq }) => {
  test.setTimeout(180_000);
  const tk = await token(rq, OW), call = (a: string, b: J = {}) => apiCall(rq, a, b, tk, ws);
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id, year = new Date().getFullYear() + 1;
  const add = async (name: string) => {
    const id = (await call("studentSave", { name, center_id: cid, school_name: "가상중학교" })).id as string;
    await call("studentTrackSave", { student_id: id, school_year: year });
    return id;
  };
  await add(OLD);
  const calls: string[] = [];
  p.on("request", (r) => { if (r.url().endsWith("/api") && r.method() === "POST") calls.push(String((r.postDataJSON() as J | null)?.action)); });
  await openAs(p, OW, `/#/${ws}/record?y=all`, 30_000);
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, OLD), m).toHaveCount(1); }
  // 저장이 없으면 돌아와도 다시 받지 않음
  calls.length = 0;
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, OLD), m).toHaveCount(1); }
  expect(calls.filter((a) => /^(admList|studentList)$/.test(a)), "저장 없음 → 다시 받지 않음").toEqual([]);
  // [학생]에서 등록(입시 등록까지 함께)
  await p.locator("main.main").getByRole("button", { name: "+ 학생 등록" }).click();
  const d = p.getByRole("dialog", { name: "학생 등록" });
  await d.getByLabel("1번째 줄 이름").fill(NEW);
  await d.getByLabel("1번째 줄 학년").selectOption({ label: "중3" });
  await d.getByLabel(/입시 등록까지 함께/).check();
  // 등록 뒤 학생 명단을 다시 읽는 사이 다른 메뉴로 가도 그 메뉴의 조건이 바뀌지 않아야 한다(명단 답을 1초 늦춤)
  await p.route((u) => u.pathname.endsWith("/api"), async (rt) => { if ((rt.request().postDataJSON() as J | null)?.action === "studentList") await new Promise((ok) => setTimeout(ok, 1000)); await rt.fallback(); });
  await d.getByRole("button", { name: "등록", exact: true }).click();
  await expect(d).toHaveCount(0);
  await top(p, LISTS[0]);
  await p.waitForTimeout(1500); // 늦은 명단 답이 온 뒤
  expect(p.url(), "생기부 주소에 학생 메뉴의 조건이 없음").not.toContain("k=");
  for (const m of LISTS) { await top(p, m); await expect(row(p, NEW), `등록 뒤 ${m}`).toHaveCount(1); }
  // 보관
  const id = (await db`select id::text as id from people.students where workspace_id = ${ws} and name = ${NEW}`)[0].id as string;
  await p.goto(`/#/${ws}/students/${id}`);
  await idle(p);
  await p.locator("main.main").getByRole("button", { name: "보관", exact: true }).click();
  await p.locator("dialog[open]").getByRole("button", { name: "보관", exact: true }).click();
  await expect(p.locator("dialog[open]")).toHaveCount(0);
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, NEW), `보관 뒤 ${m}`).toHaveCount(0); await expect(row(p, OLD), m).toHaveCount(1); }
});
