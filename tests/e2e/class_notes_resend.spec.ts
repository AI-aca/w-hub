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
