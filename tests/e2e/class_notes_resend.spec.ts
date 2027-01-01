// 특이사항 쓰기 · 요청 쓰기 · 회차 추가: 서버에는 들어갔는데 답만 잃은 뒤 글을 고쳐 다시 누름 → 한 줄, 고친 글 ·
//   그사이 다른 분이 그 줄을 고쳤으면 덮지 않고 알림(쓴 글은 창에 남음) · 창을 닫고 새로 쓴 글은 앞 글을 고치지 않고 따로 들어감.
//   글을 안 고치고 다시 누르는 길은 save_walk_class_notes · save_walk_class_tt 가 본다. 자료는 모두 지어낸 가상 자료.
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { lostReply, sent, shotNames } from "./save_walk_kit";

test.describe.configure({ mode: "default", timeout: 120_000 });
const S: J = {}, LOAD = { timeout: 30_000 }, shot = shooter("class_notes_resend");
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
test.beforeAll(async ({ playwright }) => {
  await resetDb(); shotNames();
  const rq = await playwright.request.newContext();
  S.owner = await token(rq, "owner@test.kr", "원장");
  await call(rq, "classSetup", { kind: "course", name: "가상 다시 넣기" });
  S.course = (await call(rq, "classMeta")).courses[0].id;
  await call(rq, "classSetup", { kind: "term", course_id: S.course, name: "[시험] 다시 넣기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(rq, "classSetup", { kind: "class", course_id: S.course, name: "가상다시반" });
  await call(rq, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  S.term = (await call(rq, "classMeta")).terms[0].id;
  await rq.dispose();
});

const notes = (rq: APIRequestContext) => call(rq, "notesList", { course_id: S.course });
type Case = { name: string; scr: string; open: string; dlg: string; /** 저장한 뒤 목록에 보이는 글(요청 · 회차 목록에는 쓴 글이 없다) */ seen: string; save: string; action: string; fill: (d: Locator, text: string) => Promise<void>; box: (d: Locator) => Locator; rows: (rq: APIRequestContext) => Promise<J[]>; text: (r: J) => string; other: (r: J, text: string) => J };
const CASES: Case[] = [
  { name: "특이사항", scr: "incidents", open: "+ 특이사항 쓰기", dlg: "특이사항 쓰기", seen: "가상하나 고친 글", save: "특이사항 쓰기", action: "incidentSave", box: (d) => d.getByLabel("내용"), fill: (d, t) => d.getByLabel("내용").fill(t),
    rows: async (rq) => (await notes(rq)).incidents, text: (r) => r.body, other: (r, body) => ({ id: r.id, ver: r.ver, on_date: r.on_date, kind: r.kind, level: r.level, class_id: "", student_id: "", body }) },
  { name: "요청", scr: "requests", open: "+ 요청 쓰기", dlg: "요청·건의 쓰기", seen: "가상 요청", save: "요청 쓰기", action: "requestSave", box: (d) => d.getByLabel("내용"), fill: async (d, t) => { await d.getByLabel("제목").fill("가상 요청"); await d.getByLabel("내용").fill(t); },
    rows: async (rq) => (await notes(rq)).requests, text: (r) => r.body, other: (r, body) => ({ id: r.id, ver: r.ver, on_date: r.on_date, kind: r.kind, title: r.title, body }) },
  { name: "회차", scr: "detail", open: "+ 회차 추가", dlg: "회차 추가", seen: "2026-05-02", save: "저장", action: "sessionSave", box: (d) => d.getByLabel("메모"), fill: async (d, t) => { await d.getByLabel("날짜").fill(`2026-05-0${/하나/.test(t) ? 2 : /둘/.test(t) ? 3 : /앞/.test(t) ? 4 : 5}`); await d.getByLabel("시작").fill("10:00"); await d.getByLabel("끝").fill("12:00"); await d.getByLabel("메모").fill(t); },
    rows: async (rq) => (await call(rq, "classTerm", { term_id: S.term })).sessions, text: (r) => r.note, other: (r, note) => ({ term_id: S.term, id: r.id, ver: r.ver, on_date: r.on_date, start_t: r.start_t, end_t: r.end_t, week_label: r.week_label, note, important: r.important, kind: r.kind, mock: r.mock }) },
];

for (const c of CASES) test(`${c.name}: 답만 잃은 뒤 글을 고쳐 다시 → 한 줄 · 다른 분이 고쳤으면 덮지 않음 · 새 창의 글은 따로`, async ({ page, request }) => {
  const mine = async (word: string) => (await c.rows(request)).filter((r) => String(c.text(r)).includes(word));
  const d = page.getByRole("dialog", { name: c.dlg, exact: true }), save = d.getByRole("button", { name: c.save, exact: true });
  const lose = async (p: Page, text: string) => { // 열고 써서 누름 → 서버에는 들어가고 답만 잃음
    await p.getByRole("button", { name: c.open }).click(LOAD); await c.fill(d, text);
    const lost = await lostReply(p, c.action); await save.click(); await expect.poll(() => lost.n, LOAD).toBe(1); await expect(save).toBeEnabled(LOAD);
  };
  const shut = async () => { await d.getByRole("button", { name: "취소" }).click(); await page.getByRole("button", { name: "버리고 닫기", exact: true }).click(LOAD); }; // 쓴 글이 있으므로 묻는다
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/${c.scr}`, 45_000);
  // 글을 고쳐 다시
  await lose(page, "가상하나 처음 글"); expect((await mine("가상하나")).map(c.text), "서버에는 이미 들어감").toEqual(["가상하나 처음 글"]);
  await c.box(d).fill("가상하나 고친 글"); await sent(page, c.action, () => save.click()); await expect(d).toHaveCount(0, LOAD);
  expect((await mine("가상하나")).map(c.text), "한 줄 · 고친 글").toEqual(["가상하나 고친 글"]);
  await expect(page.locator("main"), "목록에 한 줄").toContainText(c.seen, LOAD);
  // 그사이 다른 분이 고침. 앞 걸음의 저장 알림이 사라진 뒤에 눌러, 답이 온 창에는 그 답 한 가지만 보이는지 본다(붉은 줄도 초록 알림도 없음)
  const green = page.locator("#toasts").getByText(/올렸습니다|등록했습니다|저장했습니다/), band = page.locator("#net .net-band");
  await expect(green).toHaveCount(0, LOAD);
  await lose(page, "가상둘 처음 글"); await expect(band, "답을 잃은 동안은 모름").toContainText("저장됐는지 알 수 없습니다", LOAD); await call(request, c.action, c.other((await mine("가상둘"))[0], "가상둘 다른 분이 고친 글"));
  await c.box(d).fill("가상둘 내가 고친 글"); await sent(page, c.action, () => save.click());
  await expect(d.locator("[role=alert]", { hasText: "다른 곳에서 바뀌었습니다" }).first(), "덮지 않았다고 창 안에 알림").toBeVisible(LOAD); await page.waitForTimeout(600); await expect(band, "답이 왔으면 붉은 줄은 거둠").toHaveCount(0); await expect(green, "이번 다시 넣기는 저장했다고 하지 않음").toHaveCount(0); await shot(page, `다시넣기_${c.name}_다른분`); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, `다시넣기_${c.name}_다른분_1280`); await page.setViewportSize({ width: 1707, height: 897 });
  await expect(c.box(d), "쓴 글은 창에 남음").toHaveValue("가상둘 내가 고친 글");
  expect((await mine("가상둘")).map(c.text), "다른 분 글 그대로 · 한 줄").toEqual(["가상둘 다른 분이 고친 글"]);
  await shut();
  await expect(d).toHaveCount(0, LOAD);
  // 답을 잃은 창을 닫고 새로 쓴 글은 앞 글을 고치지 않음
  await lose(page, "가상셋 앞 글"); await shut(); await expect(d).toHaveCount(0, LOAD);
  await page.getByRole("button", { name: c.open }).click(LOAD); await c.fill(d, "가상셋 다른 글"); await sent(page, c.action, () => save.click()); await expect(d).toHaveCount(0, LOAD);
  expect((await mine("가상셋")).map(c.text).sort(), "둘 다 남음").toEqual(["가상셋 다른 글", "가상셋 앞 글"]);
});

// 있던 줄을 고치다 답만 잃음: 다시 저장하면 '다른 분이 먼저 고쳤습니다' 없이 저장 · 그 뒤 정말 다른 곳에서 바뀌었으면 전처럼 알림
type Edit = { name: string; scr: string; dlg: string; action: string; add: J; open: (p: Page) => Promise<void>; put: (d: Locator, n: number) => Promise<void>; now: (rq: APIRequestContext) => Promise<J>; val: (r: J) => string; of: (n: number) => string; other: (r: J) => J };
const on = "2026-06-13", hm = (n: number) => `12:${n}0`, rowOf = async (rq: APIRequestContext) => (await call(rq, "classTerm", { term_id: S.term }));
const EDITS: Edit[] = [
  { name: "특이사항", scr: "incidents", dlg: "특이사항 고치기", action: "incidentSave", add: { on_date: on, kind: "학생 생활", level: "normal", body: "가상고침 0" }, open: (p) => p.locator("main table.t tbody tr", { hasText: "가상고침" }).getByRole("button", { name: /고치기$/ }).click(LOAD),
    put: (d, n) => d.getByLabel("내용").fill(`가상고침 ${n}`), now: async (rq) => (await notes(rq)).incidents.find((r: J) => r.body.startsWith("가상고침")), val: (r) => r.body, of: (n) => `가상고침 ${n}`, other: (r) => ({ id: r.id, ver: r.ver, on_date: r.on_date, kind: r.kind, level: r.level, class_id: "", student_id: "", body: "가상고침 9" }) },
  { name: "요청", scr: "requests", dlg: "요청 고치기", action: "requestSave", add: { on_date: on, kind: "물품", title: "가상고침 0", body: "" }, open: async (p) => { await p.getByRole("link", { name: /^가상고침/ }).click(LOAD); await p.getByRole("button", { name: "고치기", exact: true }).click(LOAD); },
    put: (d, n) => d.getByLabel("제목").fill(`가상고침 ${n}`), now: async (rq) => (await notes(rq)).requests.find((r: J) => r.title.startsWith("가상고침")), val: (r) => r.title, of: (n) => `가상고침 ${n}`, other: (r) => ({ id: r.id, ver: r.ver, on_date: r.on_date, kind: r.kind, title: "가상고침 9", body: "" }) },
  { name: "회차", scr: "detail", dlg: "회차 고치기", action: "sessionSave", add: { on_date: on, start_t: "10:00", end_t: hm(0), week_label: "1주차", note: "", cells: [] }, open: (p) => p.locator("table.g.tt tbody tr", { hasText: on }).getByRole("button", { name: /날짜·시간 고치기/ }).click(LOAD),
    put: (d, n) => d.getByLabel("끝").fill(hm(n)), now: async (rq) => (await rowOf(rq)).sessions.find((r: J) => r.on_date === on), val: (r) => r.end_t, of: hm, other: (r) => ({ id: r.id, ver: r.ver, on_date: on, start_t: "10:00", end_t: "13:00", week_label: "1주차", note: "" }) },
  { name: "일정", scr: "calendar/2026-06", dlg: "일정 고치기", action: "eventSave", add: { on_date: on, title: "가상고침 0", note: "" }, open: (p) => p.locator('.cal-day [data-kind="event"]', { hasText: "가상고침" }).click(LOAD),
    put: (d, n) => d.getByLabel("일정 제목").fill(`가상고침 ${n}`), now: async (rq) => (await rowOf(rq)).events[0], val: (r) => r.title, of: (n) => `가상고침 ${n}`, other: (r) => ({ id: r.id, ver: r.ver, on_date: on, title: "가상고침 9", note: "가상 메모" }) },
  { name: "시간대", scr: "summary", dlg: "시간대 고치기", action: "slotSave", add: { weekday: 6, start_t: "10:00", end_t: hm(0), cells: [] }, open: (p) => p.getByRole("button", { name: /시간 고치기$/ }).click(LOAD),
    put: (d, n) => d.getByLabel("끝").fill(hm(n)), now: async (rq) => (await rowOf(rq)).slots[0], val: (r) => r.end_t, of: hm, other: (r) => ({ id: r.id, ver: r.ver, weekday: 6, start_t: "10:00", end_t: "13:00" }) },
];
for (const c of EDITS) test(`${c.name} 고치기: 답만 잃은 뒤 그대로 · 더 고쳐 다시 저장 → 알림 없이 저장 · 정말 다른 곳에서 바뀌었으면 알림`, async ({ page, request }) => {
  const tt = /session|slot|event/.test(c.action) ? { term_id: S.term } : {}, val = async () => c.val(await c.now(request));
  await call(request, c.action, { ...(tt.term_id ? tt : { course_id: S.course }), ...c.add });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/${c.scr}`, 45_000);
  const d = page.getByRole("dialog", { name: c.dlg, exact: true }), save = d.getByRole("button", { name: "저장", exact: true }), clash = page.getByText("다른 분이 먼저 고쳤습니다");
  const lose = async (n: number) => { await c.open(page); await c.put(d, n); const x = await lostReply(page, c.action); await save.click(); await expect.poll(() => x.n, LOAD).toBe(1); await expect(save).toBeEnabled(LOAD); expect(await val(), "서버에는 이미 들어감").toBe(c.of(n)); };
  const shut = async () => { for (let i = 0; i < 4 && await page.locator("dialog[open]").count(); i++) { await page.keyboard.press("Escape"); const y = page.getByRole("button", { name: "버리고 닫기", exact: true }); if (await y.count()) await y.click(); await page.waitForTimeout(300); } await expect(page.locator("dialog[open]")).toHaveCount(0); };
  // 그대로 다시
  await lose(1); await sent(page, c.action, () => save.click()); await expect(d, "한 번에 닫힘").toHaveCount(0, LOAD); await expect(clash).toHaveCount(0); expect(await val()).toBe(c.of(1)); await shut();
  // 더 고쳐 다시(답을 두 번 잃음)
  await lose(2); await c.put(d, 3); const y = await lostReply(page, c.action); await save.click(); await expect.poll(() => y.n, LOAD).toBe(1); await expect(save).toBeEnabled(LOAD);
  await c.put(d, 4); await sent(page, c.action, () => save.click()); await expect(d).toHaveCount(0, LOAD); await expect(clash).toHaveCount(0); expect(await val()).toBe(c.of(4)); await shut();
  await page.reload(); await expect(page.locator(".loading")).toHaveCount(0, LOAD); expect(await val()).toBe(c.of(4));
  // 그 뒤 정말 다른 곳에서 바뀜 → 덮지 않고 알림, 쓴 값은 창에
  await lose(5); await call(request, c.action, { ...tt, ...c.other(await c.now(request)) }); const moved = await val();
  await c.put(d, 2); await save.click(); await expect(clash.first()).toBeVisible(LOAD); await expect(d).toHaveCount(1); for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `고치기_${c.name}_다른곳에서바뀜_${w}`); }
  expect(await val(), "덮지 않음").toBe(moved); await shut();
});

// 일정은 막힌 창에서 그대로 한 번 더 누르면 풀린다(창이 옛 판 번호를 계속 보내 닫고 다시 열어야 했던 것)
test("일정 고치기: 다른 분이 먼저 고쳐 막힌 창에서 지금 값을 보고 다시 [저장] → 저장 · 손대지 않은 메모는 다른 분 것", async ({ page, request }) => {
  const now = async () => (await rowOf(request)).events[0] as J, d = page.getByRole("dialog", { name: "일정 고치기", exact: true }), save = d.getByRole("button", { name: "저장", exact: true });
  const e0 = await now(); if (e0) await call(request, "eventSave", { term_id: S.term, id: e0.id, remove: true });
  await call(request, "eventSave", { term_id: S.term, on_date: on, title: "가상 일정", note: "" });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/calendar/2026-06`, 45_000);
  await page.locator('.cal-day [data-kind="event"]').click(LOAD); const e = await now();
  await call(request, "eventSave", { term_id: S.term, id: e.id, ver: e.ver, on_date: on, title: "가상 일정", note: "가상 다른 분 메모" });
  await d.getByLabel("일정 제목").fill("가상 일정(나)"); await save.click();
  await expect(d.getByTestId("tt-clash")).toContainText("지금 값: 2026-06-13", LOAD); await expect(d.getByLabel("일정 메모")).toHaveValue("가상 다른 분 메모");
  await sent(page, "eventSave", () => save.click()); await expect(d).toHaveCount(0, LOAD);
  expect([(await now()).title, (await now()).note]).toEqual(["가상 일정(나)", "가상 다른 분 메모"]);
});
test("진도 주차 추가: 이름을 비운 채 답만 잃고 다시 눌러도 하나 · 일부러 하나 더면 둘 · 이름을 고쳐 다시면 앞 이름이 남지 않음 / 삭제의 답만 잃고 다시 누르면 줄이 사라짐", async ({ page, request }) => {
  const weeks = async () => ((await rowOf(request)).weeks as J[]).filter((w) => w.category === "수학").map((w) => w.label as string);
  for (const w of (await rowOf(request)).weeks as J[]) await call(request, "weekSave", { term_id: S.term, category: w.category, id: w.id, remove: true });
  await call(request, "weekSave", { term_id: S.term, category: "수학", label: "1주차" });
  await openAs(page, "owner@test.kr", `/#/weiz/class/${S.term}/math`, 45_000);
  const add = page.getByRole("button", { name: "+ 주차 추가" }), d = page.getByRole("dialog", { name: "주차 추가", exact: true }), save = d.getByRole("button", { name: "저장", exact: true });
  const lose = async (name: string) => { await add.click(LOAD); if (name) await d.getByLabel("주차 이름").fill(name); const x = await lostReply(page, "weekSave"); await save.click(); await expect.poll(() => x.n, LOAD).toBe(1); await expect(save).toBeEnabled(LOAD); };
  const again = async () => { await sent(page, "weekSave", () => save.click()); await expect(d).toHaveCount(0, LOAD); };
  await lose(""); expect(await weeks(), "서버에는 이미 들어감").toEqual(["1주차", "2주차"]);
  for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `주차추가_답을잃음_${w}`); }
  await again(); expect(await weeks(), "다시 눌러도 하나").toEqual(["1주차", "2주차"]);
  await expect(page.getByRole("button", { name: "2주차 이름 바꾸기 · 삭제" })).toHaveCount(1, LOAD);
  for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `주차추가_하나만_${w}`); }
  await add.click(); await again(); expect(await weeks(), "일부러 하나 더").toEqual(["1주차", "2주차", "3주차"]);
  await lose("9주차"); await d.getByLabel("주차 이름").fill("4주차"); await again(); expect(await weeks(), "앞 이름이 남지 않음").toEqual(["1주차", "2주차", "3주차", "4주차"]);
  // 삭제: 서버에서는 지워졌는데 답만 잃음 → 다시 누르면 '없는 주차입니다', 줄은 사라짐
  const row = page.getByRole("button", { name: "4주차 이름 바꾸기 · 삭제" }), e = page.getByRole("dialog", { name: "주차 이름 바꾸기", exact: true }), ask = page.getByRole("dialog", { name: "주차 삭제" });
  const del = async () => { await e.getByRole("button", { name: "삭제", exact: true }).click(); await ask.getByRole("button", { name: "삭제", exact: true }).click(); };
  await row.click(LOAD); const x = await lostReply(page, "weekSave"); await del(); await expect.poll(() => x.n, LOAD).toBe(1); await expect(e.getByRole("button", { name: "삭제", exact: true })).toBeEnabled(LOAD);
  expect(await weeks()).toEqual(["1주차", "2주차", "3주차"]); await expect(row).toHaveCount(1);
  await del(); await expect(page.getByText("없는 주차입니다").first()).toBeVisible(LOAD); await expect(row, "지운 줄이 남아 보이지 않음").toHaveCount(0, LOAD);
});
