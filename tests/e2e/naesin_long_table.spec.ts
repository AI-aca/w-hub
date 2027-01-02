// 내신 성적 입력: 줄이 350개를 넘는 시험에서만 칸의 칠하는 범위를 가둔다(한 글자마다 0.7초 멈추던 것 — 시간은 재는 PC 에 따라 달라 여기서 재지 않는다).
//   켜지는 줄 수와, 켜진 채로도 붙여넣기 · 화살표 · 머리 줄 고정 · 고치는 칸의 테두리가 그대로인지를 본다. 자료는 모두 지어낸 것.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { naesinYear as year } from "./naesin_year";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ viewport: { width: 1707, height: 897 } });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
/** 시험의 줄을 이 수까지 더한다(학생 번호 차례 = 이름 차례 = 표의 차례) */
const fill = (n: number) => sql(`insert into assess.attempts (assessment_id, center_id, student_id, school_id, school_name_at, grade_at, score)
  select a.id, a.center_id, s.id, c.id, c.name, '중1', s.n % 101 from assess.assessments a, org.schools c, (select id, right(name, 4)::int as n from people.students where name like '긴표%') s
  where a.title = '긴 표' and c.name = '긴표중' and s.n <= ${n} and not exists (select 1 from assess.attempts t where t.assessment_id = a.id and t.student_id = s.id)`);
const table = (page: Page) => page.getByRole("table", { name: "내신 성적" }), cell = (page: Page, n: number, f: string) => table(page).locator("tr[data-row]").nth(n - 1).locator(`input[data-f="${f}"]`);
const scores = (page: Page) => table(page).locator('input[aria-label$=" 점수"]');
async function open(page: Page, n: number): Promise<void> {
  await prepare(page); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/naesin/input?c=${S.c}&y=${year}&s=${encodeURIComponent("수학")}&e=1-중간`);
  await expect(scores(page)).toHaveCount(n, { timeout: 40_000 });
}
const held = (page: Page) => scores(page).first().evaluate((e) => getComputedStyle(e).contain);
const paste = (page: Page, text: string) => page.evaluate((t) => {
  const dt = new DataTransfer(); dt.setData("text/plain", t);
  return !document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, text);

test.beforeAll(async ({ request }) => {
  resetDb(); sql(`update core.workspace_areas set ready = true where area = 'scores_naesin'`);
  const cred = await (await request.get(`${SIGN}?email=owner%40test.kr&name=owner`)).text();
  S.owner = (await (await request.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
  S.c = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz")!.id;
  await call(request, "naesinSubjectSave", { center_id: S.c, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${S.c}, '긴표중', '중');
    insert into people.students (workspace_id, name, center_id) select 'weiz', '긴표' || lpad(g::text, 4, '0'), ${S.c} from generate_series(1, 351) g;
    insert into assess.assessments (workspace_id, kind, school_year, title, center_id, semester, period, subject) values ('weiz', 'naesin', ${year}, '긴 표', ${S.c}, 1, '중간', '수학')`);
});

test("349줄 · 350줄에서는 꺼져 있고 351줄에서 켜진다", async ({ page }) => {
  fill(349); await open(page, 349); expect(await held(page)).toBe("none");
  for (const [n, on] of [[350, "none"], [351, "paint"]] as const) {
    fill(n); await page.reload(); await expect(scores(page)).toHaveCount(n, { timeout: 40_000 }); expect(await held(page), `${n}줄`).toBe(on);
  }
});

test("켜진 표: 붙여넣기는 줄마다 나뉘어 저장되고, 화살표로 칸을 옮기며, 고치는 칸의 테두리가 보인다", async ({ page, request }) => {
  await open(page, 351); expect(await held(page)).toBe("paint");
  await cell(page, 2, "memo").click(); expect(await paste(page, "가상 하나\n가상 둘\n가상 셋\n")).toBe(true);
  for (const [n, v] of [[2, "가상 하나"], [3, "가상 둘"], [4, "가상 셋"]] as const) await expect(cell(page, n, "memo")).toHaveValue(v);
  const id = (await call(request, "naesinExamList", { center_id: S.c, school_year: year })).exams[0].id;
  const memos = async () => ((await call(request, "naesinExamGet", { id })).rows as J[]).filter((r) => r.memo).map((r) => [r.name, r.memo]).sort();
  await expect.poll(memos, { timeout: 20_000 }).toEqual([["긴표0002", "가상 하나"], ["긴표0003", "가상 둘"], ["긴표0004", "가상 셋"]]);
  await cell(page, 2, "score").click();
  const on = (n: number) => expect(cell(page, n, "score"), `${n}번째 줄 점수`).toBeFocused();
  await page.keyboard.press("ArrowDown"); await on(3); await page.keyboard.press("ArrowDown"); await on(4); await page.keyboard.press("ArrowUp"); await on(3); await page.keyboard.press("Enter"); await on(4);
  expect(await cell(page, 4, "score").evaluate((e) => getComputedStyle(e).boxShadow), "테두리").toContain("inset");
});

test("켜진 표: 아래로 굴려도 머리 줄이 제자리에 있고 칸에 가리지 않는다", async ({ page }) => {
  await open(page, 351); await cell(page, 200, "score").scrollIntoViewIfNeeded(); await page.waitForTimeout(300);
  const at = () => table(page).getByRole("columnheader", { name: "점수", exact: true }).evaluate((h) => { const b = h.getBoundingClientRect(), e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return { top: Math.round(b.y), seen: e === h || h.contains(e) }; });
  const a = await at(); expect(a.seen, "머리 줄이 맨 위에 보임").toBe(true); expect(a.top).toBeGreaterThanOrEqual(0); expect(a.top).toBeLessThan(897);
  await cell(page, 300, "score").scrollIntoViewIfNeeded(); await page.waitForTimeout(300); expect(await at()).toEqual(a);
});
