// 받아 둔 명단이 다른 화면의 저장을 따라가는지(web/src/shell/fresh.ts — 학생 · 홈 · 관리 걷기 12-25): 입시 목록 넷과 학생 목록을 열어 둔 채
//   학생 한 명 화면도 같다: 다른 메뉴에서 바뀐 뒤 같은 학생으로 돌아오면 탭 줄이 새 값이다.
//   [학생]에서 등록 · 보관하고 새로 고침 없이 돌아오면 네 목록에 나타나고 빠진다. 학생 목록은 저장이 없어도 돌아올 때마다 뒤에서 새로 받는다(다른 분이 바꾼 것 — student_back_fresh.spec.ts). 두 작업공간 · 가상 학생.
import { expect as base, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { calYear } from "./naesin_year";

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
  const cid = ((await call("me")).centers as J[]).find((c) => c.workspace_id === ws)!.id, year = calYear + 1;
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
  // 저장이 없으면: 입시 네 목록은 돌아와도 다시 받지 않음. 학생 목록은 돌아올 때 뒤에서 한 번(할 일 목록 126번)
  calls.length = 0;
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, OLD), m).toHaveCount(1); }
  expect(calls.filter((a) => a === "admList"), "저장 없음 → 입시 목록은 다시 받지 않음").toEqual([]);
  expect(calls.filter((a) => a === "studentList").length, "학생 목록은 돌아올 때 한 번").toBe(1);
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
  await p.locator("main.main").getByRole("button", { name: "명단에서 빼기", exact: true }).click();
  await p.locator("dialog[open]").getByRole("button", { name: "명단에서 빼기", exact: true }).click();
  await expect(p.locator("dialog[open]")).toHaveCount(0);
  for (const m of [...LISTS, "학생"]) { await top(p, m); await expect(row(p, NEW), `보관 뒤 ${m}`).toHaveCount(0); await expect(row(p, OLD), m).toHaveCount(1); }
});

test("학생 한 명: 같은 학생 확인에서 진단을 잇고 되돌린 뒤 돌아오면 [온라인 진단] 탭 줄이 따라옴 · 탭 사이는 다시 받지 않음 (작업공간 B)", async ({ page: p }) => {
  test.setTimeout(120_000);
  await db`update core.workspace_areas set ready = true where workspace_id = 'yonsei' and area in ('bank', 'scores_diag', 'scores_naesin')`;
  const [s] = await db`insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by)
    values ('yonsei', '가상이음', (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by sort, id limit 1), '가상중', 2025, 'test', 'test') returning id::text as id`;
  const [a] = await db`insert into assess.assessments (workspace_id, kind, school_year) values ('yonsei', 'diag', 2025) returning id`;
  await db`insert into bank.papers (workspace_id, assessment_id, name) values ('yonsei', ${a.id}, '가상 진단지')`;
  await db`insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, grade_status) values (${a.id}, '가상이음', '중1', '2025-05-01', 'submitted', 'legacy', 7, 10, 'confirmed')`;
  const calls: string[] = [];
  p.on("request", (r) => { if (r.url().endsWith("/api") && r.method() === "POST") calls.push(String((r.postDataJSON() as J | null)?.action)); });
  const tab = p.getByRole("tab", { name: /온라인 진단/ }), slot = p.locator(".mq-slot"), go = async (h: string) => { await p.goto(h); await idle(p); };
  await openAs(p, OW, `/#/yonsei/students/${s.id}`, 30_000);
  await expect(tab).toContainText("기록 없음");
  calls.length = 0;
  await p.getByRole("tab", { name: /내신/ }).click(); await idle(p);
  await tab.click(); await idle(p);
  expect(calls.filter((x) => x === "studentGet"), "탭 사이는 다시 받지 않음").toEqual([]);
  await go("/#/yonsei/admin/merge?s=diag");
  await p.getByRole("button", { name: "같은 이름 검색" }).click();
  await p.getByTestId("mq-bulk").getByRole("button", { name: "고른 1건 합치기" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "합치기", exact: true }).click();
  await expect(slot).toContainText("1건을 합쳤습니다.");
  await go(`/#/yonsei/students/${s.id}`);
  await expect(tab, "합친 뒤").toContainText("1회");
  await go("/#/yonsei/admin/merge?s=diag");
  await p.getByRole("button", { name: /이미 정한 것 1건/ }).click();
  await p.locator(".mq-list a").filter({ hasText: "가상이음" }).click();
  await p.locator(".mq-card[data-item]").getByRole("button", { name: /^이 결정 되돌리기/ }).click();
  await expect(slot).toContainText("되돌렸습니다.");
  await go(`/#/yonsei/students/${s.id}`);
  await expect(tab, "되돌린 뒤").toContainText("기록 없음");
});
