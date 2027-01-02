// 모의고사 › 성적 입력 · 시험 목록: 여러 줄에 하는 일과 칸에서 바로 저장하는 자리를 ① 센터 · 학년 · 과목 탭으로 거른 채 ② 저장(찾기) 답을 늦춰 놓고 다음 칸 · 다음 학생 · 다른 시험으로 옮기며 걷는다.
//   거르지 않고 답을 기다려 가며 하면 안 보이는 흠(옆 학생에게 저장 · 늦은 답이 새 답을 덮음 · 내 저장을 남의 것으로 알림)을 지킨다. 붙여넣기는 mock_paste_rows, 학년 칸은 mock_grade_keep, 설정 표는 mock_setup_paste_rows, 시험을 바꾼 뒤 온 5초 확인은 mock_switch_keep. 자료는 모두 가상.
import { execFileSync } from "node:child_process";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { toolSheets } from "../../web/src/areas/scores/tool";
import { xlsxBytes } from "../../web/src/shared/core/xlsx";
import { apiCall, type J, openAs, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { prShot } from "./pr_shot";
import { API } from "./urls";

const PR = 1137, LOAD = { timeout: 30_000 }, S: J = {}, ME = "hw-me@test.kr", NAMES = ["가상가", "가상나", "가상다", "가상라"];
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 30_000 });
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const cell = (p: Page, n: string, no = 1, sb = "수학") => p.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
const takers = async (rq: APIRequestContext, id = S.e) => (await call(rq, "mockGet", { id })).takers as J[];
/** 들어간 점수만 "이름:값들" */
const got = async (rq: APIRequestContext, id = S.e) => (await takers(rq, id)).map((t) => [t.name, [...t.m, ...t.s]]).filter(([, v]) => (v as unknown[]).some((x) => x != null)).map(([n, v]) => `${n}:${(v as unknown[]).map((x) => x ?? "-").join()}`).sort().join(" ");
/** action 의 첫 요청을 open() 까지 붙든다. 서버에는 바로 들어가고 답만 늦음 · before = 서버에 가는 것부터 늦음 */
async function late(p: Page, action: string, before = false): Promise<{ open: () => void; got: Promise<void>; done: Promise<void> }> {
  let open = () => {}, in1 = () => {}, out = () => {}, n = 0;
  const gate = new Promise<void>((ok) => { open = ok; }), here = new Promise<void>((ok) => { in1 = ok; }), done = new Promise<void>((ok) => { out = ok; });
  await p.route((u) => u.href === API, async (r) => {
    if ((r.request().postDataJSON() as J | null)?.action !== action || n++) return r.fallback();
    if (before) { in1(); await gate; }
    const res = await r.fetch(); if (!before) { in1(); await gate; }
    await r.fulfill({ response: res }); out();
  });
  return { open, got: here, done };
}
const go = (p: Page, q = "", id = S.e) => openAs(p, ME, `/#/weiz/mock/${id}/input${q}`, 60_000);
const calm = (p: Page) => expect(p.locator(".savest")).toHaveText("저장됨", LOAD);
/** 내 저장을 남이 한 일로 알리지 않는다(5초 확인이 한 번 돌 때까지 봄) */
async function notOthers(p: Page): Promise<void> { await p.waitForTimeout(6000); await expect.soft(p.getByText(/다른 분/)).toHaveCount(0); }

test.beforeEach(async ({ request: rq }) => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_mock';
    insert into people.students (workspace_id, name, center_id) select 'weiz', v.n, (select id from org.centers where workspace_id = 'weiz' order by sort offset v.c limit 1) from (values ('가상가', 0), ('가상나', 1), ('가상다', 0), ('가상라', 1)) v(n, c);`);
  S.owner = await token(rq, "owner@test.kr", "가상원장"); await token(rq, ME, "가상선생");
  await call(rq, "userSave", { email: ME, name: "가상선생", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin", center_ids: null }] });
  S.ids = Object.fromEntries(((await call(rq, "studentList", { limit: 500 })).rows as J[]).filter((s) => NAMES.includes(s.name)).map((s) => [s.name, s.id]));
  const make = async (round: number, title: string) => {
    const id = (await call(rq, "mockCreate", { school_year: 2046, round, title })).id;
    await call(rq, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] });
    await call(rq, "mockItemAdd", { id, subject: "sci", items: [{ no: "1", area: "물리", max: 10 }] });
    await call(rq, "mockTakerAdd", { id, student_ids: NAMES.map((n) => S.ids[n]) });
    return id;
  };
  S.e = await make(1, "가상 걷기 하나"); S.e2 = await make(2, "가상 걷기 둘");
  const t = await takers(rq); S.c1 = t.find((x) => x.name === "가상가")!.center; S.c2 = t.find((x) => x.name === "가상나")!.center;
});

test("센터로 거른 채 점수 답을 기다리는 사이 다음 학생 · 다른 센터로 옮겨 넣어도 저마다 제 학생에게", async ({ page: p, request: rq }) => {
  await go(p, `?c=${encodeURIComponent(S.c1)}`); await expect(cell(p, "가상나")).toHaveCount(0);
  const h = await late(p, "mockCell");
  await cell(p, "가상가").fill("1"); await p.keyboard.press("Enter"); await h.got;
  await expect(cell(p, "가상다")).toBeFocused(); await p.keyboard.type("3"); await p.keyboard.press("Tab");
  await p.evaluate((c) => { location.hash = location.hash.replace(/c=[^&]*/, `c=${encodeURIComponent(c)}`); }, S.c2);
  await expect(cell(p, "가상나")).toBeVisible(LOAD); await cell(p, "가상나").fill("2"); await p.keyboard.press("Enter"); await p.keyboard.type("4"); await p.keyboard.press("Tab");
  h.open(); await calm(p);
  await expect.poll(() => got(rq), LOAD).toBe("가상가:1,-,- 가상나:2,-,- 가상다:3,-,- 가상라:4,-,-");
  await expect(cell(p, "가상나")).toHaveValue("2"); await expect(cell(p, "가상라")).toHaveValue("4");
});

test("수학만에서 넣은 점수의 답을 기다리는 사이 과학만으로 바꿔 넣고 돌아와도 두 과목 모두 그대로", async ({ page: p, request: rq }) => {
  await go(p); const h = await late(p, "mockCell");
  await cell(p, "가상나", 2).fill("2"); await p.keyboard.press("Tab"); await h.got;
  await p.getByRole("tab", { name: "과학만" }).click(); await cell(p, "가상나", 1, "과학").fill("9"); await p.keyboard.press("Tab");
  await p.getByRole("tab", { name: "수학만" }).click(); await expect(cell(p, "가상나", 2)).toHaveValue("2"); h.open(); await calm(p);
  await expect.poll(() => got(rq), LOAD).toBe("가상나:-,2,9"); await expect(cell(p, "가상나", 2)).toHaveValue("2");
});

test("학년 미입력으로 거른 채 첫 학생 [삭제]의 답을 기다리는 사이 다음 학생의 점수를 치고 있으면, 줄이 빠진 뒤에도 그 학생에게", async ({ page: p, request: rq }) => {
  await go(p, "?g=none"); const h = await late(p, "mockTakerDelete");
  await p.getByRole("button", { name: "가상가 응시자 삭제" }).click(); await p.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click(); await h.got;
  await cell(p, "가상나").focus(); await p.keyboard.type("7"); h.open();
  await expect(cell(p, "가상가")).toHaveCount(0, LOAD); await expect.soft(cell(p, "가상나")).toBeFocused(); await p.keyboard.type(".5"); await p.keyboard.press("Tab"); await calm(p);
  await expect.poll(() => got(rq), LOAD).toBe("가상나:7.5,-,-"); expect((await takers(rq)).length).toBe(3);
});

test("[삭제]의 답을 기다리는 사이 저장한 다른 학생의 점수가 화면에 남고, 내 점수를 다른 분 것으로 알리지 않음", async ({ page: p, request: rq }) => {
  await go(p); const h = await late(p, "mockTakerDelete");
  await p.getByRole("button", { name: "가상가 응시자 삭제" }).click(); await p.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click(); await h.got;
  await cell(p, "가상나").fill("7"); await p.keyboard.press("Tab"); await expect.poll(() => got(rq), LOAD).toBe("가상나:7,-,-");
  h.open(); await expect(cell(p, "가상가")).toHaveCount(0, LOAD); await expect.soft(cell(p, "가상나"), "방금 저장한 점수").toHaveValue("7", { timeout: 500 });
  await notOthers(p); await expect(cell(p, "가상나")).toHaveValue("7");
});

test("점수 답을 기다리는 사이 그 학생을 [삭제]하면, 내가 막 넣은 점수를 '다른 분이 고쳤습니다'라고 하지 않음", async ({ page: p, request: rq }) => {
  await go(p); const h = await late(p, "mockCell");
  await cell(p, "가상가").fill("5"); await p.keyboard.press("Tab"); await h.got;
  await p.getByRole("button", { name: "가상가 응시자 삭제" }).click(); setTimeout(h.open, 1500);
  const d = p.getByRole("dialog"); await expect(d).toContainText("점수 1칸도 함께 삭제", LOAD);
  await d.getByRole("button", { name: "삭제", exact: true }).click(); await expect(cell(p, "가상가")).toHaveCount(0, LOAD);
  await expect(p.getByText(/다른 분/)).toHaveCount(0); expect((await takers(rq)).length).toBe(3);
});

test("학생 넣기 창: 처음 목록의 답이 늦어도, 먼저 온 이름 찾기 결과가 그대로", async ({ page: p, request: rq }) => {
  for (const t of (await takers(rq)).filter((x) => x.name !== "가상라")) await call(rq, "mockTakerDelete", { id: S.e, attempt_id: t.id, seen: [] });
  await go(p); const h = await late(p, "mockStudents");
  await p.getByRole("button", { name: "+ 학생 넣기" }).first().click(); await h.got;
  const d = p.locator("dialog"), row = (n: string) => d.locator("label.item", { hasText: n });
  await d.getByLabel("이름 검색").fill("가상나"); await p.keyboard.press("Enter"); await expect(row("가상나")).toBeVisible(LOAD); await expect(row("가상가")).toHaveCount(0);
  h.open(); await h.done; await p.waitForTimeout(500);
  await expect(row("가상나"), "찾은 학생이 그대로").toBeVisible(); await expect(d).toContainText("이름으로 찾은 학생"); await expect(row("가상가")).toHaveCount(0);
});

test("점수 답을 기다리는 사이 학생을 넣어도 점수가 남고, 내가 한 일을 다른 분 것으로 알리지 않음", async ({ page: p, request: rq }) => {
  const a = (await takers(rq)).find((x) => x.name === "가상라")!; await call(rq, "mockTakerDelete", { id: S.e, attempt_id: a.id, seen: [] });
  await go(p, `?c=${encodeURIComponent(S.c1)}`); const h = await late(p, "mockCell", true);
  await cell(p, "가상다").fill("6"); await p.keyboard.press("Tab"); await h.got;
  await p.getByRole("button", { name: "+ 학생 넣기" }).first().click(); const d = p.locator("dialog");
  await d.getByLabel("이름 검색").fill("가상라"); await p.keyboard.press("Enter"); await d.locator("label.item", { hasText: "가상라" }).click(LOAD); await d.getByRole("button", { name: "1명 넣기" }).click();
  await expect(d).toHaveCount(0, LOAD); h.open(); await calm(p);
  await expect(cell(p, "가상다")).toHaveValue("6"); await notOthers(p); await expect(cell(p, "가상다")).toHaveValue("6"); expect(await got(rq)).toBe("가상다:6,-,-");
});

test("점수 한꺼번에 되돌리기: 센터로 거른 채 해도 안 보이는 학생까지 세어 알리고, 저장 중이던 점수가 말없이 사라지지 않음", async ({ page: p, request: rq }) => {
  const t = await takers(rq), it = (await call(rq, "mockGet", { id: S.e })).items.math[0].id;
  await call(rq, "mockCell", { id: S.e, attempt_id: t.find((x) => x.name === "가상나")!.id, item_id: it, value: 8 });
  await go(p, `?c=${encodeURIComponent(S.c1)}`); const h = await late(p, "mockCell", true);
  await cell(p, "가상가").fill("5"); await p.keyboard.press("Tab"); await h.got;
  await p.getByRole("button", { name: "점수 한꺼번에 되돌리기", exact: true }).click(); const d = p.getByRole("dialog", { name: "점수 한꺼번에 되돌리기" });
  await d.getByRole("row", { name: /맨 처음/ }).getByRole("button").click(LOAD); await expect(d).toContainText("수학 점수 1칸이 바뀝니다", LOAD); await expect(d.getByRole("table", { name: "바뀌는 칸" })).toContainText("가상나");
  h.open(); await expect.poll(() => got(rq), LOAD).toBe("가상가:5,-,- 가상나:8,-,-");
  await d.getByRole("button", { name: "되돌리기", exact: true }).click(); await expect(d.getByRole("alert")).toContainText("그사이 점수가 바뀌어", LOAD); await expect(d).toContainText("수학 점수 2칸이 바뀝니다", LOAD);
  await d.getByRole("button", { name: "되돌리기", exact: true }).click(); await expect(d).toHaveCount(0, LOAD); expect(await got(rq)).toBe(""); await expect(cell(p, "가상가")).toHaveValue(""); await notOthers(p);
});

for (const [what, q, tab] of [["다른 과목 탭", "", "과학만"], ["다른 센터", "c", ""], ["다른 학년", "g", ""]] as const) {
  test(`빨간 칸이 ${what}에 가려져 있어도 머리의 [저장 안 됨]을 누르면 그 칸으로`, async ({ page: p, request: rq }) => {
    if (q === "g") { const t = (await takers(rq)).find((x) => x.name === "가상가")!; await call(rq, "mockTakerSave", { id: S.e, attempt_id: t.id, ver: t.ver, grade: "중1" }); }
    await go(p); await cell(p, "가상가").fill("99"); await p.keyboard.press("Tab"); await expect(p.getByText("저장된 점수 빈칸")).toBeVisible(LOAD);
    if (tab) await p.getByRole("tab", { name: tab }).click(); else await p.evaluate((x) => { location.hash += `?${x}`; }, q === "c" ? `c=${encodeURIComponent(S.c2)}` : "g=none");
    await expect(cell(p, "가상가")).toHaveCount(0, LOAD);
    await p.getByRole("button", { name: /^저장 안 됨/ }).click(); await expect(cell(p, "가상가")).toBeFocused(LOAD); await expect(cell(p, "가상가")).toHaveValue("99"); if (tab) { await prShot(p, PR, "red_cell_shown"); await prShot(p, PR, "red_cell_shown_1280", 1280); }
  });
}

test("점수 · 학년의 답을 기다리는 사이 다른 시험에 다녀와도 저마다 제 시험에, 다른 분 것으로 알리지 않음", async ({ page: p, request: rq }) => {
  await go(p); const h = await late(p, "mockCell"), g = await late(p, "mockTakerSave");
  await cell(p, "가상가").fill("5"); await p.keyboard.press("Tab"); await h.got; await p.getByLabel("가상나 학년", { exact: true }).selectOption("중1"); await g.got;
  const ex = p.getByLabel("시험", { exact: true }); await ex.selectOption(String(S.e2)); await expect(cell(p, "가상가")).toHaveValue("", LOAD); await cell(p, "가상가").fill("3"); await p.keyboard.press("Tab");
  await ex.selectOption(String(S.e)); await expect(cell(p, "가상가")).toHaveValue("5", LOAD); await expect(p.getByLabel("가상나 학년", { exact: true })).toHaveValue("중1");
  h.open(); g.open(); await calm(p); await notOthers(p); await expect(cell(p, "가상가")).toHaveValue("5");
  expect([await got(rq), await got(rq, S.e2)]).toEqual(["가상가:5,-,-", "가상가:3,-,-"]); expect((await takers(rq)).map((t) => t.grade).join()).toContain("중1"); expect((await takers(rq, S.e2)).every((t) => !t.grade)).toBe(true);
});

test("시험 목록: 한 시험 [삭제]의 답을 기다리는 사이 다른 시험을 열어도 연 시험이 그대로", async ({ page: p }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.e2}/manage`, 60_000);
  const row = (n: string) => p.locator("tr", { hasText: n }), h = await late(p, "mockDelete");
  await row("가상 걷기 하나").getByRole("button", { name: "삭제", exact: true }).click(LOAD); await p.getByRole("dialog").getByRole("button", { name: "삭제", exact: true }).click(); await h.got;
  await row("가상 걷기 둘").getByRole("link", { name: "열기" }).click(); await cell(p, "가상나").fill("4", LOAD); await p.keyboard.press("Tab"); h.open();
  await expect(p.locator("#toasts")).toContainText("삭제했습니다", LOAD); await expect(cell(p, "가상나")).toHaveValue("4"); await expect(p.getByLabel("시험", { exact: true }).locator("option", { hasText: "가상 걷기 하나" })).toHaveCount(0, LOAD);
});

test("엑셀 가져오기: [넣을 과목]을 바꾸고 답이 오기 전에 또 바꾸면, 미리 보기는 마지막에 고른 것", async ({ page: p }) => {
  await openAs(p, ME, `/#/weiz/mock/${S.e2}/manage`, 60_000);
  const buffer = Buffer.from(xlsxBytes(toolSheets({ year: 2047, round: 1, title: "가상 가져오기", items: { math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] }, cutoffs: [],
    rows: NAMES.map((name, i) => ({ name, center: i % 2 ? S.c2 : S.c1, sid: S.ids[name], m: [1, 2], s: [3] })), avg: { m: [1, 2], s: [3] } })));
  await p.locator("input[type=file]").setInputFiles({ name: "가상 가져오기.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer });
  const row = p.locator("tr", { hasText: "가상 가져오기.xlsx" }); await expect(row).toContainText("넣을 점수 12개", LOAD);
  const h = await late(p, "mockImportCheck"); await row.getByLabel("넣을 과목").selectOption("math"); await h.got; await row.getByLabel("넣을 과목").selectOption("sci"); await expect(row).toContainText("넣을 점수 4개", LOAD);
  h.open(); await h.done; await p.waitForTimeout(500); await expect.soft(row, "과학만의 수").toContainText("넣을 점수 4개");
  const h2 = await late(p, "mockImportCheck"); await row.getByLabel("넣을 센터").selectOption({ label: S.c1 }); await h2.got; await row.getByLabel("넣을 센터").selectOption(""); await expect(row).toContainText("넣을 점수 4개", LOAD);
  h2.open(); await h2.done; await p.waitForTimeout(500); await expect(row, "전체 센터의 수").toContainText("넣을 점수 4개");
});

test("함께 보는 분의 이름은 시험을 바꾸면 곧바로 사라지고, 늦게 온 앞 시험의 답으로 다시 뜨지 않음", async ({ page: p, request: rq }) => {
  await call(rq, "mockRev", { id: S.e, ping: true }); await go(p); const chip = p.getByText("지금 같이 보는 분"); await expect(chip).toContainText("가상원장", LOAD);
  const h = await late(p, "mockRev"); await h.got; await p.getByLabel("시험", { exact: true }).selectOption(String(S.e2)); await expect(cell(p, "가상나")).toBeVisible(LOAD);
  await expect.soft(chip).toHaveCount(0, { timeout: 500 }); h.open(); await h.done; await p.waitForTimeout(500); await expect(chip).toHaveCount(0, { timeout: 500 });
});

test("성적 추이: 10초 확인의 답이 학년도를 바꾼 뒤에 와도 고른 학년도 그대로이고, '바뀌었다'고 하지 않음", async ({ page: p, request: rq }) => {
  await call(rq, "mockCreate", { school_year: 2045, round: 1, title: "가상 앞 학년도" });
  await openAs(p, ME, `/#/weiz/mock/${S.e}/trend`, 60_000); const y = p.getByLabel("학년도", { exact: true }); await expect(y).toHaveValue("2046", LOAD);
  const h = await late(p, "mockList"); await h.got; await y.selectOption("2045"); await p.waitForTimeout(1000);
  const asked: number[] = []; p.on("request", (r) => { const b = r.url() === API ? r.postDataJSON() as J | null : null; if (b?.action === "mockTrend") asked.push(Number(b.school_year)); });
  h.open(); await h.done; await p.waitForTimeout(1000); expect.soft(asked, "앞 학년도를 다시 부르지 않음").toEqual([]); await expect(y).toHaveValue("2045"); await expect(p.getByRole("button", { name: /다시 불러오기/ })).toHaveCount(0);
});

for (const at of ["모의고사 설정", "시험 목록"] as const) {
  test(`시험 이름을 고친 답이 오기 전에 ${at}의 [삭제]를 눌러도, 내가 고친 것을 다른 분 것으로 알리지 않고 삭제됨`, async ({ page: p, request: rq }) => {
    await openAs(p, ME, `/#/weiz/mock/${S.e}/settings`, 60_000); const t = p.getByLabel("시험 이름", { exact: true }); await expect(t).toHaveValue("가상 걷기 하나", LOAD); const h = await late(p, "mockExamCell");
    await t.fill("가상 걷기 고침"); await p.keyboard.press("Tab"); await h.got; setTimeout(h.open, 2500);
    if (at === "시험 목록") { await p.getByRole("link", { name: "시험 목록", exact: true }).click(); await p.getByRole("row", { name: /1차/ }).getByRole("button", { name: "삭제" }).dblclick(); } else await p.getByRole("button", { name: "시험 삭제" }).dblclick(); // 기다리는 사이 또 눌러도 확인 창은 하나
    const d = p.locator("dialog[open]"); await expect(d).toContainText("삭제할까요", LOAD); await expect(d).toHaveCount(1); await h.done; await d.getByRole("button", { name: "삭제", exact: true }).click();
    await expect(p.getByText(/삭제했습니다/).first()).toBeVisible(LOAD); await expect.soft(p.getByText(/다른 분/)).toHaveCount(0);
    expect(((await call(rq, "mockList")).rows as J[]).map((x) => x.id)).not.toContain(S.e);
  });
}
