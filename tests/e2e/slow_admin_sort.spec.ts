// 관리 › 같은 학생 확인(322 ~ 324)을 둘째 길로 걷는다: 표 머리를 눌러 차례를 바꾼 채 여럿을 고르거나 체크를 풀고 한 번에 정함.
//   줄이 자리를 옮겨도누른 학생의 체크만 바뀌고, 보이는 체크와 정해지는 것이 같아야 한다. 자료는 모두 지어낸 가상 자료.
import { execFileSync } from "node:child_process";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { holdAnswers, listen, quiet } from "./slow_kit";

test.describe.configure({ mode: "default", timeout: 150_000 });
const A = "weiz", B = "yonsei", S: J = {}, LOAD = { timeout: 30_000 }, OWNER = "owner@test.kr", shot = shooter("slow_admin_sort"), CA = "(select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by sort, id limit 1)";
const NAMES = ["가온", "나래", "다솜", "라온", "마루", "바다"], list = (n: string[]) => n.map((x, i) => `(${i + 1}, '${x}')`).join();
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
let call: (a: string, b: J, ws: string) => Promise<J>;
test.beforeAll(async ({ playwright }) => {
  resetDb(); const rq = await playwright.request.newContext(); S.owner = await token(rq, OWNER, "가상원장"); await rq.dispose();
  // 내신: 이름마다 같은 시험에 성적이 둘(학년이 다름) · 온라인 진단: 이름마다 명부 학생 하나와 응시 하나
  sql(`update core.workspace_areas set ready = true;
    insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${CA}, '가람중', '중');
    insert into assess.assessments (workspace_id, kind, school_year, center_id, semester, period, subject, legacy_ref) values ('weiz', 'naesin', 2025, ${CA}, 1, '중간', '수학', 'naesin.results:20251중간');
    insert into assess.attempts (assessment_id, center_id, taker_name, school_id, school_name_at, grade_at, score, source, legacy_ref)
      select a.id, a.center_id, v.n, s.id, s.name, g.g, 80, 'legacy', 'b' || v.i || g.g from (values ${list(NAMES)}) v(i, n), (values ('중1'), ('중2')) g(g), assess.assessments a, org.schools s
      where a.legacy_ref = 'naesin.results:20251중간' and s.workspace_id = 'weiz' and s.name = '가람중';
    insert into people.merge_queue (workspace_id, source, source_key, payload, candidates, reason)
      select 'weiz', 'naesin', 'grp:weiz|' || ${CA} || '|' || v.n || '|0|' || y.y, jsonb_build_object('kind', 'q_multi', 'rows', 1), '{}', 'r' from (values ${list(NAMES)}) v(i, n), (values (2025), (2024)) y(y);
    with a as (insert into assess.assessments (workspace_id, kind, school_year) values ('yonsei', 'diag', 2025) returning id) insert into bank.papers (workspace_id, assessment_id, name) select 'yonsei', id, '가상 진단 시험지' from a;
    insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
      select 'yonsei', v.n, 0, (select id from org.centers where workspace_id = 'yonsei' and kind = 'current' order by sort, id limit 1), '가람중', 2025, 'test', 'test' from (values ${list(NAMES)}) v(i, n);
    insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status)
      select p.assessment_id, v.n, '중1', date '2025-05-10' - v.i, 'submitted', 'legacy', 70, 100, '가상반', 'confirmed' from bank.papers p, (values ${list(NAMES)}) v(i, n) where p.name = '가상 진단 시험지'`);
});
test.beforeEach(async ({ request, page }) => { call = (a, b, ws) => apiCall(request, a, b, S.owner, ws); await page.setViewportSize({ width: 1707, height: 897 }); });

const enter = async (p: Page, path: string, ws: string) => { await openAs(p, OWNER, `/#/${ws}/admin/${path}`, 45_000); await listen(p); };
const ids = async (ws: string, source: string, done: boolean): Promise<number[]> => ((await call("mergeList", { source, done }, ws)).items as J[]).map((x) => Number(x.id)).sort((a, b) => a - b);
const pri = (p: Page, n: string) => p.locator("dialog[open]").last().getByRole("button", { name: n }).last().click();
const head = (c: Locator, l: string) => c.locator("thead th").filter({ hasText: l }).first().click();
/** 지금 보이는 차례대로: 줄의 번호 · 이름 · 체크 */
const seen = (c: Locator) => c.locator("tbody tr").evaluateAll((a) => a.map((r) => { const x = r.querySelector<HTMLInputElement>("input[data-pick]")!; return { id: Number(x.dataset.pick), name: r.querySelector("a.lnk")!.textContent!.trim(), on: x.checked }; }));
const box = (c: Locator, id: number) => c.locator(`input[data-pick="${id}"]`);

/** 차례를 세 번 바꾸며 셋의 체크를 풂 → 푼 것만 풀려 보임. 푼 번호를 돌려준다 */
async function choose(c: Locator, col: string): Promise<{ off: number[]; on: number[] }> {
  const all = await seen(c), off: number[] = []; expect(all.length, "여섯 줄 이상").toBeGreaterThanOrEqual(6); expect(all.every((x) => x.on), "처음에는 모두 고름").toBe(true);
  const same = async (why: string) => expect.soft((await seen(c)).filter((x) => !x.on).map((x) => x.id).sort(), why).toEqual([...off].sort());
  await head(c, "이름"); const up = (await seen(c)).map((x) => x.name); await head(c, "이름"); const down = (await seen(c)).map((x) => x.name);
  expect.soft(up.join() === down.join(), "머리를 누르면 차례가 바뀜").toBe(false);
  const a = (await seen(c))[1].id; await box(c, a).click(); off.push(a); await same("이름 거꾸로: 누른 줄만 풀림");
  await head(c, col); await same(`${col} 차례로 세워도 그대로`);
  for (const k of [0, 0]) { const id = (await seen(c)).filter((x) => x.on)[k].id; await box(c, id).click(); off.push(id); await same(`${col} 차례: 누른 줄만 풀림`); }
  await head(c, "이름"); await same("다시 이름으로 세워도 그대로");
  return { off: [...off].sort((x, y) => x - y), on: all.map((x) => x.id).filter((x) => !off.includes(x)).sort((x, y) => x - y) };
}

test("1 (323) 내신 여러 건: 차례를 바꿔 가며 셋의 체크를 풀고 [정하기] → 고른 것만 정해지고 푼 것만 남음 · [되돌리기]면 모두 그대로", async ({ page }) => {
  await enter(page, "merge", A); await page.locator(".mq-list a").filter({ hasText: "같은 시험에 성적이 따로" }).click(); const c = page.getByTestId("mq-grp"); await expect(c).toBeVisible(LOAD);
  const before = await ids(A, "naesin", false), { off, on } = await choose(c, "학년"); await shot(page, "1_차례를_바꿔_고름");
  await expect.soft(c.locator("[data-act=confirm]")).toContainText(`${on.length}건 정하기`);
  const h = await holdAnswers(page, ["mergeBulk"]); await c.locator("[data-act=confirm]").click(); await pri(page, "정하기"); await h.wait(1); await h.free();
  await expect.poll(async () => (await ids(A, "naesin", false)).filter((x) => on.includes(x)), LOAD).toEqual([]);
  const left = await ids(A, "naesin", false); expect.soft(left.filter((x) => off.includes(x)), "푼 것은 남음").toEqual(off); await shot(page, "1_정한_뒤");
  await page.locator(".mq-slot").getByRole("button", { name: "되돌리기" }).click(); await pri(page, "되돌리기");
  await expect.poll(() => ids(A, "naesin", false), LOAD).toEqual(before); await quiet(page, "실패 글 없음");
});

test("2 (324) 온라인 진단 한 번에 합치기: 차례를 바꿔 가며 셋의 체크를 풀고 [합치기] → 고른 학생만 이어짐", async ({ page }) => {
  await enter(page, "merge?s=diag", B); await page.getByRole("button", { name: "같은 이름 검색" }).click(); const c = page.getByTestId("mq-bulk"); await expect(c.locator("tbody tr")).toHaveCount(NAMES.length, LOAD);
  const { off, on } = await choose(c, "응시"); await shot(page, "2_차례를_바꿔_고름");
  await c.getByRole("button", { name: `고른 ${on.length}건 합치기` }).click(); await pri(page, "합치기");
  await expect.poll(() => ids(B, "diag", false), LOAD).toEqual(off); expect.soft(await ids(B, "diag", true), "고른 것만 정해짐").toEqual(on);
  await quiet(page, "실패 글 없음"); await shot(page, "2_합친_뒤");
});
