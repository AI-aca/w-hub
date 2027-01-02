// 온라인 진단: 정답을 바로잡은 뒤 [다시 채점] · 이은 응시의 이름을 다른 사람으로 고칠 때 묻기 · 같은 학생 확인에서 응시를 골라 정하기 · 평균과 만점.
//   셈은 서버 시험(diag_grade_test ⑪ ⑫ · merge_diag_test)이 본다. 여기서는 누르는 길과 보이는 글만. 자료는 모두 지어낸 가상 자료. AI 는 부르지 않는다.
import { expect, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter } from "./daily_kit";
import { diagAccounts, diagPaper, diagTake, WS } from "./diag_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";

test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ actionTimeout: 30_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, snap = shooter("diag_regrade"), db = testDb();
let call: (a: string, b?: J) => Promise<J>, n = 0;
const box = (p: Page, id: string) => p.getByTestId(id), row = (p: Page, id: string, name: string) => box(p, id).locator("tbody tr", { hasText: name });
const dlg = (p: Page, name: string) => p.getByRole("dialog", { name });
const open = (p: Page, s: string, q = "") => openAs(p, "owner@test.kr", `/#/${WS}/${s}?p=${S.a.pid}${q}`);
const rows = async (): Promise<J[]> => (await call("diagAttempts", { paper_id: S.a.pid })).rows;
const tot = async (name: string) => { const r = (await rows()).find((x) => x.taker_name === name)!; return [r.total, r.max]; };
/** 두 너비 사진: 1707 · 1280 */
const shot = async (p: Page, name: string) => { await snap(p, name); await p.setViewportSize({ width: 1280, height: 800 }); await snap(p, `${name}_1280`); await p.setViewportSize({ width: 1707, height: 897 }); };

test.beforeAll(async ({ playwright }) => {
  resetDb();
  const rq = await playwright.request.newContext();
  S.T = await diagAccounts(rq, "drg"); S.a = await diagPaper(rq, S.T.owner, "가상 진단 갑", 40);
  const q = S.a.q as number[], take = (name: string, a: string) => diagTake(rq, S.T.de, S.a.pid, name, { [q[0]]: a }, "가상A반");
  await take("가상하늘", "2"); await take("가상바람", "1"); await take("가상구름", "3"); await take("가상노을", "2");
  await rq.dispose();
});
test.afterAll(() => db.end());
test.beforeEach(async ({ request, page }) => { call = (a, b = {}) => apiCall(request, a, b, S.T.owner, WS); await page.setViewportSize({ width: 1707, height: 897 }); });

test("다시 채점: 정답을 고친 뒤 바뀌는 응시와 앞 → 뒤 점수를 먼저 보고 [바꾸기] · 손으로 고친 점수는 그대로 · 취소하면 그대로", async ({ page }) => {
  const q0 = (S.a.q as number[])[0], hand = (await rows()).find((x) => x.taker_name === "가상노을")!;
  const g = await call("diagGradeGet", { attempt_id: hand.id }), it = (g.items as J[]).find((x) => x.question_id === q0)!;
  await call("diagGradeSave", { attempt_id: hand.id, ver: g.attempt.ver, scores: { [it.item_id]: 0.5 } });
  await open(page, "diag/grading"); await expect(row(page, "diag-grading", "가상하늘")).toBeVisible(LOAD);
  await box(page, "diag-regrade-open").click(); await expect(box(page, "diag-regrade-none")).toBeVisible(LOAD); await expect(dlg(page, "다시 채점")).toContainText("이 시험지의 모든 응시를 다시 매깁니다"); await dlg(page, "다시 채점").getByRole("button", { name: "닫기", exact: true }).last().click();
  const had = [await tot("가상하늘"), await tot("가상바람"), await tot("가상구름"), await tot("가상노을")];
  const one = ((await call("bankQuestions", { paper_id: S.a.pid })).questions as J[]).find((x) => x.id === q0)!;
  expect(one.answer).toBe("2"); await call("bankQuestionSave", { id: q0, ver: one.ver, values: { ...one, answer: "1" } });
  await box(page, "diag-regrade-open").click(); const d = dlg(page, "다시 채점");
  await expect(d).toContainText("점수가 바뀌는 응시 2건 · 오름 1 · 내림 1", LOAD); await expect(d).toContainText("지금 정답 1"); await expect(d).toContainText("손으로 고친 점수 1개");
  await expect(box(page, "diag-regrade-row")).toHaveCount(2); await expect(d).toContainText("목록에서 거른 것과 상관없이 이 시험지의 모든 응시를 다시 매깁니다."); await shot(page, "1_다시채점_먼저보기");
  await d.getByRole("button", { name: "취소" }).click(); await expect(d).toHaveCount(0);
  expect([await tot("가상하늘"), await tot("가상바람"), await tot("가상구름"), await tot("가상노을")], "취소하면 그대로").toEqual(had);
  // 보던 사이 다른 분이 한 명을 손으로 고침 → 바꾸지 않고 새로 보임
  await box(page, "diag-regrade-open").click(); await expect(d).toContainText("점수가 바뀌는 응시 2건", LOAD);
  const up = (await rows()).find((x) => x.taker_name === "가상바람")!, u = await call("diagGradeGet", { attempt_id: up.id });
  await call("diagGradeSave", { attempt_id: up.id, ver: u.attempt.ver, scores: { [it.item_id]: 0.5 } });
  await box(page, "diag-regrade-go").click(); await expect(d).toContainText("그사이 점수나 정답이 바뀌어", LOAD); await expect(box(page, "diag-regrade-row")).toHaveCount(1);
  await box(page, "diag-regrade-go").click(); await expect(d).toHaveCount(0, LOAD); await expect(page.getByText("1건의 점수를 바꿨습니다.")).toBeVisible();
  expect(await tot("가상하늘")).toEqual([had[0][0] - it.max, had[0][1]]); expect([await tot("가상구름"), await tot("가상노을")]).toEqual([had[2], had[3]]);
  await expect(row(page, "diag-grading", "가상하늘"), "목록도 새 점수").toContainText(`${had[0][0] - it.max} / ${had[0][1]}`, LOAD);
  await page.goto(`/#/${WS}/diag/grading`); await expect(box(page, "diag-regrade-open"), "시험지를 고르기 전에는 눌리지 않음").toBeDisabled(LOAD);
});

test("이은 응시의 이름을 다른 사람으로 고치면 묻기: 취소(저장 안 함) · 그대로 두기 · 이음 풀기 — 응시 기록과 점수 직접 넣기", async ({ page }) => {
  const [s] = await db`insert into people.students (workspace_id, name, center_id, school_name, entry_year, created_by, updated_by)
    values (${WS}, '가상하늘', (select id from org.centers where workspace_id = ${WS} and kind = 'current' order by sort, id limit 1), '가상중', 2025, 'test', 'test') returning id::text as id`;
  const sid = async (id: number) => (await db`select student_id::text as s, taker_name as n from assess.attempts where id = ${id}`)[0];
  const at = (await rows()).find((x) => x.taker_name === "가상하늘")!.id as number;
  await db`update assess.attempts set student_id = ${s.id}::uuid where id = ${at}`;
  await open(page, "diag/attempts"); const edit = async (name: string, to: string) => { await row(page, "diag-attempts", name).getByRole("button", { name: `${name} 고치기` }).click(LOAD); await box(page, "diag-att-name").fill(to); await box(page, "diag-att-save").click(); };
  const q = dlg(page, "명부 학생과 이은 응시입니다"), form = dlg(page, "응시 기록 고치기");
  await edit("가상하늘", "가상새벽"); await expect(q).toBeVisible(LOAD); await expect(q).toContainText("가상하늘"); await shot(page, "2_이름고칠때_묻기");
  await box(page, "diag-link-cancel").click(); await expect(q).toHaveCount(0); await expect(box(page, "diag-att-name"), "취소하면 고친 칸은 그대로").toHaveValue("가상새벽"); expect(await sid(at)).toEqual({ s: s.id, n: "가상하늘" });
  await box(page, "diag-att-save").click(); await box(page, "diag-link-keep").click(LOAD); await expect(form).toHaveCount(0, LOAD); expect(await sid(at)).toEqual({ s: s.id, n: "가상새벽" });
  await edit("가상새벽", "가상저녁"); await box(page, "diag-link-cut").click(LOAD); await expect(form).toHaveCount(0, LOAD); expect(await sid(at)).toEqual({ s: null, n: "가상저녁" });
  await edit("가상저녁", "가상아침"); await expect(form, "이은 학생이 없으면 묻지 않음").toHaveCount(0, LOAD); expect((await sid(at)).n).toBe("가상아침");
  // 점수 직접 넣기의 [고치기]
  const m = (await call("diagManualSave", { paper_id: S.a.pid, client_key: `e2e${Date.now()}drg${n++}`, values: { taker_name: "가상하늘", grade: "중2", class_name: "", test_date: "2026-12-20", mode: "sections", items: {}, sections: { Reading: 1 } } })).id as number;
  await db`update assess.attempts set student_id = ${s.id}::uuid where id = ${m}`;
  await page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name: "점수 직접 넣기", exact: true }).click(); await row(page, "diag-man-list", "가상하늘").getByRole("button", { name: "고치기" }).click(LOAD); await expect(page.getByLabel("독해 점수")).toHaveValue("1", LOAD);
  await box(page, "diag-man-name").fill("가상한낮"); await page.getByLabel("독해 점수").fill("2"); await box(page, "diag-man-save").click(); await box(page, "diag-link-cut").click(LOAD);
  await expect.poll(() => sid(m), LOAD).toEqual({ s: null, n: "가상한낮" });
});

test("같은 학생 확인: 이름 · 학년이 같은 두 학생의 응시를 골라 나눠 잇기 · 고르지 않으면 한 줄로 알림", async ({ page }) => {
  const [p] = await db`select assessment_id::int as a from bank.papers where id = ${S.a.pid}`;
  for (const [no, sc] of [[0, "가상중"], [1, "나상중"]] as const) await db`insert into people.students (workspace_id, name, name_no, center_id, school_name, entry_year, created_by, updated_by)
    values (${WS}, '가상별', ${no}, (select id from org.centers where workspace_id = ${WS} and kind = 'current' order by sort, id limit 1), ${sc}, 2025, 'test', 'test')`;
  for (const [d, c] of [["2026-05-01", "가상A반"], ["2026-09-01", "가상B반"], ["2026-11-01", "가상A반"]] as const) await db`insert into assess.attempts (assessment_id, taker_name, grade_at, test_date, status, source, total_score, max_score, class_name, grade_status)
    values (${p.a}, '가상별', '중2', ${d}, 'submitted', 'legacy', 7, 10, ${c}, 'confirmed')`;
  const no = async () => (await db`select to_char(a.test_date, 'MM') as m, s.name_no::int as no from assess.attempts a left join people.students s on s.id = a.student_id where a.taker_name = '가상별' order by 1`).map((r) => [r.m, r.no]);
  await openAs(page, "owner@test.kr", `/#/${WS}/admin/merge?s=diag`); await page.getByRole("button", { name: "같은 이름 검색" }).click(LOAD); await expect(page.locator(".mq-slot")).toContainText("새 후보", LOAD);
  await page.locator(".mq-side").getByRole("link", { name: /가상별/ }).first().click(LOAD); const card = page.locator(".mq-pane .mq-card"), note = card.locator("[data-act-note]"), ticks = card.locator("[data-tick]");
  await expect(ticks).toHaveCount(3, LOAD); await expect(note).toContainText("응시 3건을 모두 한 학생의 것으로 정합니다. 응시일이나 시험지가 다르니"); await shot(page, "3_응시고르기_전");
  await card.locator(".mq-tick", { hasText: "26-05-01" }).click(); await card.locator(".mq-tick", { hasText: "26-11-01" }).click(); await expect(note).toContainText("고른 2건만 정합니다. 나머지 1건은 남아"); await shot(page, "3_응시고르기_둘");
  await card.locator("[data-same]").first().click(); await expect(page.locator(".mq-slot")).toContainText("(응시 2건)", LOAD);
  await expect(page.locator(".mq-pane .mq-card h3"), "남은 응시의 건이 이어서 열림").toHaveText("가상별", LOAD); await expect(page.locator(".mq-pane .mq-tests")).toContainText("26-09-01"); await expect(ticks).toHaveCount(0);
  expect(await no()).toEqual([["05", 0], ["09", null], ["11", 0]]); await shot(page, "3_응시고르기_남은것");
  await card.locator("[data-same]").nth(1).click(); await expect.poll(no, LOAD).toEqual([["05", 0], ["09", 1], ["11", 0]]);
});

test("통계의 만점은 시험지의 지금 만점 · 만점이 다른 응시 수를 같은 줄에", async ({ page }) => {
  const q = ((await call("bankQuestions", { paper_id: S.a.pid })).questions as J[])[0], now = ((await call("diagStats", { paper_id: S.a.pid })).total as J).max as number;
  await call("bankQuestionSave", { id: q.id, ver: q.ver, values: { ...q, score: Number(q.score) + 2 } });
  await open(page, "diag/stats"); await expect(box(page, "diag-stats")).toContainText(new RegExp(`만점 ${now + 2}점 · 응시 \\d+건 모두 만점이 지금과 다름`), LOAD); await expect(box(page, "diag-stats")).not.toContainText("섞여 있음"); await shot(page, "4_통계_만점_모두다름");
  // 지금 만점으로 본 응시가 하나라도 있으면 섞였다고 적음
  await call("diagManualSave", { paper_id: S.a.pid, client_key: `rgmax${Date.now()}`, values: { taker_name: "가상지금만점", grade: "중2", class_name: "", test_date: "", mode: "sections", sections: { Reading: 1 }, items: {} } });
  await page.reload(); await expect(box(page, "diag-stats")).toContainText(new RegExp(`만점 ${now + 2}점 · 만점이 다른 응시 \\d+건도 섞여 있음`), LOAD); await shot(page, "4_통계_만점_섞임");
  await page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name: "성적표", exact: true }).click(); await expect(row(page, "diag-report-list", "가상구름")).toBeVisible(LOAD);
});

test("학급 이름 고치기: 학급 평균을 새 이름으로 복사 · 새 이름에 전에 넣어 둔 평균이 있으면 두 평균을 보이고 물음(취소하면 저장 안 함)", async ({ page }) => {
  const G = "중1", zero = { reading: 0, writing: 0, vocab: 0, grammar: 0 };
  const cls = async () => (await call("diagClasses")).grades.find((g: J) => g.grade === G) as J, names = async () => (await cls()).rows.map((r: J) => r.name);
  const avg = async () => Object.fromEntries((await call("diagClassAvg")).avgs.filter((a: J) => a.grade === G).map((a: J) => [a.class_name, a.total]));
  await call("diagClassesSave", { grade: G, stamp: "0", rows: [{ name: "가상갑반" }, { name: "가상을반" }] });
  await call("diagClassAvgSave", { grade: G, stamp: (await call("diagClassAvg")).stamps[G], rows: [["가상갑반", 8], ["가상을반", 3]].map(([class_name, t]) => ({ class_name, listening: t, ...zero, total: t })) });
  const c = await cls(); await call("diagClassesSave", { grade: G, stamp: c.stamp, rows: [{ id: c.rows[0].id, name: "가상갑반" }] }); // 가상을반은 빼고 평균만 남음
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/settings`); await expect(box(page, "diag-grade")).toBeVisible(LOAD); await box(page, "diag-grade").selectOption(G);
  const name = page.getByLabel("1번째 학급 이름"), save = box(page, "diag-classes-save"); await expect(name).toHaveValue("가상갑반");
  await name.fill("가상병반"); await save.click(); await expect(save).toBeDisabled(LOAD); await expect.poll(names).toEqual(["가상병반"]); expect(await avg()).toEqual({ 가상갑반: 8, 가상병반: 8, 가상을반: 3 });
  await name.fill("가상을반"); await save.click(); const d = dlg(page, "학급 평균 확인");
  await expect(d).toContainText("새 이름 '가상을반'에 전에 넣어 둔 평균", LOAD); await expect(d).toContainText("Total 3"); await expect(d).toContainText("Total 8"); await shot(page, "5_학급이름_평균_묻기");
  await d.getByRole("button", { name: "취소", exact: true }).click(); await expect(d).toHaveCount(0); await expect(name).toHaveValue("가상을반"); expect(await names(), "취소하면 저장 안 함").toEqual(["가상병반"]);
  await save.click(); await d.getByRole("button", { name: "저장", exact: true }).click(LOAD); await expect(save).toBeDisabled(LOAD); await expect.poll(names).toEqual(["가상을반"]); expect(await avg(), "있던 평균은 덮어쓰지 않음").toEqual({ 가상갑반: 8, 가상병반: 8, 가상을반: 3 });
});

test("학급 이름 고치기: 그 이름으로 적은 응시 건수를 알리고 배정 반도 바꿀지 물음 — 취소(저장 안 함) · 그대로 두기 · 함께 바꾸기(성적표도 새 이름) · 응시가 없으면 묻지 않음", async ({ page }) => {
  const G = "초5", cls = async () => (await call("diagClasses")).grades.find((g: J) => g.grade === G) as J, names = async () => (await cls()).rows.map((r: J) => r.name);
  const put = async (taker_name: string, class_name: string) => (await call("diagManualSave", { paper_id: S.a.pid, client_key: `took${Date.now()}${n++}`, values: { taker_name, grade: G, class_name, test_date: "", mode: "sections", sections: { Reading: 1 }, items: {} } })).id as number;
  await call("diagClassesSave", { grade: G, stamp: "0", rows: [{ name: "가상별반" }, { name: "가상빈반" }] });
  const ids = [await put("가상반하나", "가상별반"), await put("가상반둘", "가상별반")], on = async () => { const r = await rows(); return ids.map((i) => r.find((x) => x.id === i)!.class_name); };
  await openAs(page, "owner@test.kr", `/#/${WS}/diag/settings`); await expect(box(page, "diag-grade")).toBeVisible(LOAD); await box(page, "diag-grade").selectOption(G);
  const name = page.getByLabel("1번째 학급 이름"), empty = page.getByLabel("2번째 학급 이름"), save = box(page, "diag-classes-save"), d = dlg(page, "응시의 배정 반");
  const go = async () => { await save.click(); await dlg(page, "학급 목록 바꾸기").getByRole("button", { name: "저장", exact: true }).click(LOAD); };
  const done = () => expect(page.locator(".chip.warn", { hasText: "저장 안 됨" }), "저장이 끝남([저장]은 저장하는 동안에도 꺼져 있어 그것으로는 모름)").toHaveCount(0, LOAD);
  await expect(name).toHaveValue("가상별반", LOAD);
  await empty.fill("가상빈반둘"); await go(); await done(); await expect(d, "응시가 없는 학급").toHaveCount(0); expect(await names()).toEqual(["가상별반", "가상빈반둘"]);
  await name.fill("가상해반"); await go(); await expect(d).toContainText("이 학급으로 적은 응시 2건의 배정 반도 새 이름으로 바꿀까요?", LOAD); await expect(d).toContainText("'가상별반'으로 적은 응시 2건 → 새 이름 '가상해반'"); await shot(page, "6_배정반_묻기");
  await box(page, "diag-took-cancel").click(); await expect(d).toHaveCount(0); await expect(name).toHaveValue("가상해반"); expect([await names(), await on()], "취소하면 저장 안 함").toEqual([["가상별반", "가상빈반둘"], ["가상별반", "가상별반"]]);
  await go(); await box(page, "diag-took-keep").click(LOAD); await done(); expect([await names(), await on()], "그대로 두기").toEqual([["가상해반", "가상빈반둘"], ["가상별반", "가상별반"]]);
  // 이름을 되돌리면 그 이름의 응시와 다시 만나고, 이번에는 함께 바꾼다
  await name.fill("가상별반"); await go(); await done(); await expect(d, "새 이름의 응시는 묻지 않음(가상해반으로 적힌 응시 없음)").toHaveCount(0);
  // 아직 쓰지 않은 입장 코드도 나란히 알리고 함께 바꾼다
  const code = (await call("diagSessionIssue", { client_key: `tookc${Date.now()}`, paper_id: S.a.pid, taker_name: "가상반셋", grade: G, class_name: "가상별반" })).id as number;
  await name.fill("가상달반"); await go(); await expect(d).toContainText("응시 2건의 배정 반과 입장 코드 1개의 학급도 새 이름으로 바꿀까요?", LOAD); await shot(page, "6_배정반_입장코드도");
  await box(page, "diag-took-move").click(); await done(); expect([await names(), await on()], "함께 바꾸기").toEqual([["가상달반", "가상빈반둘"], ["가상달반", "가상달반"]]);
  expect(((await call("diagSessions", { paper_id: S.a.pid })).rows as J[]).find((x) => x.id === code)!.class_name, "입장 코드의 학급").toBe("가상달반");
  await page.getByRole("navigation", { name: "온라인 진단 화면" }).getByRole("link", { name: "성적표", exact: true }).click(); await box(page, "diag-paper-pick").selectOption(String(S.a.pid), LOAD);
  await expect(row(page, "diag-report-list", "가상반하나")).toContainText("가상달반", LOAD); await shot(page, "6_배정반_바꾼뒤_성적표");
});
