// 답만 잃은 뒤 고쳐서 다시 넣기(2027-01-01): [저장]이 서버에는 들어갔는데 답이 끊기면 창이 그대로 남는다. 값을 고쳐 다시 [저장]하면 앞의 줄을 고쳐 한 줄로 남는다
//   (앞은 고친 것과 앞 것이 둘 다 남음) — 시간대 · 업무 일정 · 조치 기록. 그사이 다른 분이 그 줄을 고쳤으면 덮지 않고 알린다. 자료는 모두 지어낸 가상 자료.
import { type APIRequestContext, expect, type Locator, type Page, test } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { seedReport } from "./report_seed";
import { seedTermMock } from "./term_mock_seed";
import { failShown } from "./toast_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeAll(resetDb);
const S: J = {}, long = { timeout: 30_000 };
const call = (rq: APIRequestContext, action: string, body: J = {}) => apiCall(rq, action, body, S.owner, "weiz");
const shot = shooter("class_resend_edit");
const open = (p: Page, scr: string) => openAs(p, "owner@test.kr", `/#/weiz/class/${S.term}/${scr}`, 90_000);
const dlg = (p: Page, name: string | RegExp) => p.getByRole("dialog", { name });
const term = async (rq: APIRequestContext) => await call(rq, "classTerm", { term_id: S.term });

/** 이 동작의 답을 times 번 잃는다: 서버까지 가서 저장된 뒤 끊김. sent = 화면이 보낸 본문들 */
async function lose(page: Page, action: string, times: number): Promise<{ sent: J[]; lost: number }> {
  const s = { sent: [] as J[], lost: 0 };
  await page.route(API, async (r) => {
    const b = r.request().postDataJSON() as J | null;
    if (b?.action !== action) return r.fallback();
    s.sent.push(b);
    if (s.lost >= times) return r.fallback();
    await r.fetch(); s.lost++;
    await r.abort("internetdisconnected");
  });
  return s;
}
/** [저장] → 답이 끊겨 창이 남음 */
async function lostSave(d: Locator, s: { lost: number }, n: number): Promise<void> {
  await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect.poll(() => s.lost, long).toBe(n);
  await expect(d.getByRole("button", { name: "저장", exact: true }), "창이 남고 다시 누를 수 있음").toBeEnabled(long);
}

test("준비: 가상 과정 · 학기 · 반 · 과목 · 학생 둘 · 모의고사 세 회", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  await call(request, "classSetup", { kind: "course", name: "가상 다시넣기 과정" });
  S.course = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 학기", starts_on: "2026-03-01", ends_on: "2026-06-30" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상반" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "가상대수", category: "수학" });
  const m = await call(request, "classMeta"), stu: string[] = [];
  S.term = m.terms[0].id; S.cls = m.classes[0].id; S.sub = m.subjects[0].id;
  for (const n of ["가상하나", "가상둘"]) {
    const s = await call(request, "studentSave", { name: n });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = ((await call(request, "rosterList", { course_id: S.course })).rows as J[]).find((x) => x.student_id === s.id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    stu.push(s.id);
  }
  for (const [i, d] of ["2026-03-07", "2026-03-14", "2026-03-21"].entries()) await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2098, round: i + 1, date: d, mathMax: 40, sciMax: 30,
    rows: [{ student_id: stu[0], m: 36, s: 27 }, { student_id: stu[1], m: 18, s: 12 }] });
  const cells = [{ class_id: S.cls, subject_id: S.sub, staff_id: null, note: "" }];
  const t = await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-18", start_t: "10:00", end_t: "12:00", week_label: "가상 2주", cells });
  const sid = (t.sessions as J[]).find((x) => x.on_date === "2026-03-18")!.id;
  for (const [i, v] of [90, 40].entries()) await call(request, "recordSave", { session_id: sid, class_id: S.cls, student_id: stu[i], field: "test", value: v });
  await seedReport((a, b) => call(request, a, b), S.term);
});

test("시간대: 두 번 답을 잃고 고쳐 다시 넣어도 한 줄 — 마지막 값 · 그 뒤 새로 하나 더 넣으면 두 줄", async ({ page, request }) => {
  await open(page, "summary");
  const slots = async () => ((await term(request)).slots as J[]).map((x) => `${x.weekday} ${x.start_t}~${x.end_t}`);
  const add = page.getByRole("button", { name: "+ 시간대 추가" }), d = dlg(page, "시간대 추가"), t = d.locator('input[type="time"]'), band = page.locator("#net .net-band");
  await add.click(long);
  const s = await lose(page, "slotSave", 2);
  await t.nth(0).fill("10:00"); await t.nth(1).fill("12:00"); await lostSave(d, s, 1);
  expect(await slots(), "답만 잃음 — 서버에는 들어감").toEqual(["6 10:00~12:00"]);
  await expect(band).toContainText("저장됐는지 알 수 없습니다", long); await shot(page, "시간대_답을_잃은_뒤");
  await t.nth(1).fill("12:30"); await lostSave(d, s, 2); await page.waitForTimeout(600); await expect(band, "또 끊김 — 아직 모름").toContainText("저장됐는지 알 수 없습니다");
  await t.nth(1).fill("12:00"); await d.getByRole("button", { name: "저장", exact: true }).click(); // 처음 값으로 되돌려 넣기
  await expect(d).toHaveCount(0, long);
  await expect(band, "고쳐 다시 보낸 저장이 됨 — 앞의 둘도 풀림(2027-01-01)").toHaveCount(0); await page.waitForTimeout(600); await expect(band).toHaveCount(0);
  expect(await slots()).toEqual(["6 10:00~12:00"]);
  expect(s.sent.map((b) => (b.was_keys ?? []).length), "앞 열쇠를 같이 보냄").toEqual([0, 1, 2]);
  expect(new Set(s.sent.map((b) => b.client_key)).size).toBe(3);
  await expect(page.getByRole("button", { name: /시간 고치기$/ })).toHaveCount(1);
  await shot(page, "시간대_한_줄");
  await add.click(); await t.nth(0).fill("13:00"); await t.nth(1).fill("14:00"); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0, long);
  expect(s.sent.at(-1)!.was_keys, "새 창은 앞 창의 열쇠를 안 보냄").toBeUndefined();
  expect((await slots()).sort()).toEqual(["6 10:00~12:00", "6 13:00~14:00"]);
});

test("붉은 줄: 끊긴 창을 닫고 새 창에서 다른 것을 넣은 저장이 되어도 남음 — 앞 저장은 아직 모름", async ({ page }) => {
  await open(page, "summary");
  const add = page.getByRole("button", { name: "+ 시간대 추가" }), d = dlg(page, "시간대 추가"), t = d.locator('input[type="time"]'), band = page.locator("#net .net-band");
  await add.click(long); const s = await lose(page, "slotSave", 1);
  await t.nth(0).fill("15:00"); await t.nth(1).fill("16:00"); await lostSave(d, s, 1); await expect(band).toContainText("저장됐는지 알 수 없습니다", long);
  await d.getByRole("button", { name: "취소", exact: true }).click(); const drop = page.getByRole("button", { name: /^버리고/ }); if (await drop.isVisible()) await drop.click(); await expect(d).toHaveCount(0);
  await add.click(); await t.nth(0).fill("17:00"); await t.nth(1).fill("18:00"); await d.getByRole("button", { name: "저장", exact: true }).click(); await expect(d).toHaveCount(0, long);
  expect(s.sent.at(-1)!.was_keys).toBeUndefined(); await page.waitForTimeout(600); await expect(band, "다른 저장이 된 것으로는 걷지 않음").toContainText("저장됐는지 알 수 없습니다");
});

test("업무 일정: 답을 잃고 고쳐 다시 넣으면 한 줄 · 그사이 다른 분이 고쳤으면 덮지 않고 알림", async ({ page, request }) => {
  await open(page, "calendar/2026-04");
  const events = async () => ((await term(request)).events as J[]).map((x) => `${x.on_date} ${x.title}`);
  const add = page.getByRole("button", { name: "+ 일정 추가", exact: true }), d = dlg(page, "일정 추가"), band = page.locator("#net .net-band"), changed = failShown(page).filter({ hasText: "앞서 보낸 것이 이미 들어갔고, 그 뒤에 다른 곳에서 바뀌었습니다" }).first();
  const fill = async (day: string, title: string) => { await d.getByLabel("일정 날짜", { exact: true }).fill(day); await d.getByLabel("일정 제목", { exact: true }).fill(title); };
  await add.click(long);
  let s = await lose(page, "eventSave", 1);
  await fill("2026-04-15", "가상 캠프"); await lostSave(d, s, 1);
  await fill("2026-04-16", "가상 캠프(이틀)"); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0, long);
  expect(await events()).toEqual(["2026-04-16 가상 캠프(이틀)"]);
  await expect(page.locator('.cal-day [data-kind="event"]')).toHaveText(["가상 캠프(이틀)"]);
  await page.unroute(API);
  // 그사이 다른 창에서 고침
  await add.click(); s = await lose(page, "eventSave", 1);
  await fill("2026-04-20", "가상 상담"); await lostSave(d, s, 1); await expect(band).toContainText("저장됐는지 알 수 없습니다", long);
  const e = ((await term(request)).events as J[]).find((x) => x.title === "가상 상담")!;
  await call(request, "eventSave", { term_id: S.term, id: e.id, ver: e.ver, on_date: "2026-04-21", title: "가상 상담(다른 분)" });
  await d.getByLabel("일정 제목", { exact: true }).fill("가상 상담(나)"); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(changed).toBeVisible(long);
  await expect(band, "앞 저장이 들어간 것을 알았으므로 붉은 줄은 내림").toHaveCount(0); await page.waitForTimeout(600); await expect(band).toHaveCount(0);
  await expect(d.getByLabel("일정 제목", { exact: true }), "쓴 글은 창에 그대로").toHaveValue("가상 상담(나)");
  expect((await events()).sort()).toEqual(["2026-04-16 가상 캠프(이틀)", "2026-04-21 가상 상담(다른 분)"]);
  await expect(page.locator('.cal-day[data-date="2026-04-21"] [data-kind="event"]'), "창 뒤 달력은 지금 값으로").toHaveText("가상 상담(다른 분)", long);
  for (const [w, h] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width: w, height: h }); await shot(page, `일정_그사이_바뀜_${w}`); }
  // 서버가 옛 판(표시 없음)이면 전처럼 붉은 줄이 남고, 그 저장을 모르는 동안에는 다른 저장이 풀려도 붉은 줄이 남는다
  const shut = async () => { await d.getByRole("button", { name: "취소", exact: true }).click(); const drop = page.getByRole("button", { name: /^버리고/ }); if (await drop.isVisible()) await drop.click(); await expect(d).toHaveCount(0); };
  for (const [day, title, old] of [["2026-04-22", "가상 옛 서버", true], ["2026-04-23", "가상 다른 저장", false]] as const) {
    await shut(); await page.unroute(API); await add.click(); s = await lose(page, "eventSave", 1);
    await fill(day, title); await lostSave(d, s, 1); await expect(band).toContainText("저장됐는지 알 수 없습니다", long);
    const x = ((await term(request)).events as J[]).find((v) => v.title === title)!;
    await call(request, "eventSave", { term_id: S.term, id: x.id, ver: x.ver, on_date: day, title: `${title}(다른 분)` });
    const marks: unknown[] = [];
    await page.route(API, async (r) => { if ((r.request().postDataJSON() as J | null)?.action !== "eventSave") return r.fallback(); const a = await r.fetch(), j = await a.json() as J; marks.push(j.code, j.sent_changed); if (old) delete j.sent_changed; await r.fulfill({ response: a, json: j }); });
    await d.getByLabel("일정 제목", { exact: true }).fill(`${title}(나)`); await d.getByRole("button", { name: "저장", exact: true }).click();
    await expect(changed).toBeVisible(long); await expect(d.getByLabel("일정 제목", { exact: true })).toHaveValue(`${title}(나)`);
    await page.waitForTimeout(600); await expect(band, old ? "표시가 없는 옛 서버: 전처럼 남음" : "앞의 다른 저장은 아직 모름").toContainText("저장됐는지 알 수 없습니다");
    expect(marks).toEqual(["conflict", true]);
    await expect(page.locator(`.cal-day[data-date="${day}"] [data-kind="event"]`), "conflict 를 보고 목록을 다시 받음").toHaveText(`${title}(다른 분)`, long);
  }
});

test("조치 기록: 답을 잃고 내용을 고쳐 다시 넣으면 한 줄", async ({ page, request }) => {
  await open(page, "care?f=all");
  await page.locator('table.fu tbody tr[data-kind="low5"]').first().getByRole("button", { name: "조치 기록 쓰기" }).click(long);
  const d = dlg(page, /^조치 기록/), s = await lose(page, "followupSave", 1), fus = async () => ((await call(request, "focusData", { term_id: S.term })).follows as J[]).map((x) => `${x.kind} ${x.body}`);
  await d.getByLabel("날짜").fill("2026-03-25"); // 고른 기간(03-21 ~ 06-30) 안의 날 — 오늘이면 그 기간 목록에 안 나온다
  await d.locator(".fu-body").fill("가상 보충 약속"); await lostSave(d, s, 1);
  expect(await fus()).toEqual(["보충수업 가상 보충 약속"]);
  await d.locator("select").first().selectOption("학생 상담"); await d.locator(".fu-body").fill("가상 상담으로 바꿈"); await d.getByRole("button", { name: "저장", exact: true }).click();
  await expect(d).toHaveCount(0, long);
  expect(await fus()).toEqual(["학생 상담 가상 상담으로 바꿈"]);
  await shot(page, "조치_한_줄");
});

// 답을 잃은 추가를 그사이 누가 지웠으면 말없이 되살리지 않는다: 알리고 창은 그대로, 알림대로 한 번 더 누르면 들어감(2027-01-01)
const GONE = "앞서 보낸 것은 이미 들어갔고, 그 뒤에 지워졌습니다. 그래도 넣으려면 [저장]을 한 번 더 누르세요.";
async function goneThenAgain(page: Page, d: Locator, name: string, rows: () => Promise<number>, del: () => Promise<unknown>): Promise<void> {
  const band = page.locator("#net .net-band"), save = d.getByRole("button", { name: "저장", exact: true }), green = page.locator("#toasts .toast.ok");
  await expect(band).toContainText("저장됐는지 알 수 없습니다", long); expect(await rows(), "서버에는 들어감").toBe(1);
  await del(); expect(await rows(), "그사이 지움").toBe(0); await expect(green, "앞 저장의 초록 알림이 사라진 뒤에 누름").toHaveCount(0, long);
  await save.click(); await expect(failShown(page).filter({ hasText: GONE }).first()).toBeVisible(long);
  await expect(d, "창과 쓴 글은 그대로").toHaveCount(1); expect(await rows(), "되살아나지 않음").toBe(0); await expect(band, "앞 저장이 어떻게 됐는지 알았으므로 내림").toHaveCount(0, long); await expect(green, "막힌 저장은 초록 알림을 내지 않음").toHaveCount(0);
  for (const [w, h] of [[1280, 800], [1707, 897]]) { await page.setViewportSize({ width: w!, height: h! }); await shot(page, `지운뒤_${name}_${w}`); }
  await save.click(); await expect(d).toHaveCount(0, long); expect(await rows(), "한 번 더 누르면 하나").toBe(1);
}
test("답을 잃은 추가를 그사이 지웠으면(업무 일정 · 주차 · 학기 · 조치 기록): 되살리지 않고 알림 · 한 번 더 누르면 하나", async ({ page, request }) => {
  const find = async (list: string, k: string, v: string) => ((await term(request))[list] as J[]).filter((x) => x[k] === v);
  await open(page, "calendar/2026-05");
  await page.getByRole("button", { name: "+ 일정 추가", exact: true }).click(long); let d = dlg(page, "일정 추가"), s = await lose(page, "eventSave", 1);
  await d.getByLabel("일정 날짜", { exact: true }).fill("2026-05-13"); await d.getByLabel("일정 제목", { exact: true }).fill("가상 지울 일정"); await lostSave(d, s, 1);
  const ev = () => find("events", "title", "가상 지울 일정");
  await goneThenAgain(page, d, "일정", async () => (await ev()).length, async () => call(request, "eventSave", { term_id: S.term, id: (await ev())[0]!.id, remove: true }));
  await page.unroute(API); await page.goto(`/#/weiz/class/${S.term}/math`);
  await page.getByRole("button", { name: "+ 주차 추가", exact: true }).click(long); d = dlg(page, "주차 추가"); s = await lose(page, "weekSave", 1);
  await d.getByPlaceholder("비우면 ‘N주차’").fill("가상 지울 주"); await lostSave(d, s, 1);
  const wk = () => find("weeks", "label", "가상 지울 주");
  await goneThenAgain(page, d, "주차", async () => (await wk()).length, async () => call(request, "weekSave", { term_id: S.term, category: "수학", id: (await wk())[0]!.id, remove: true }));
  await page.unroute(API); await page.goto(`/#/weiz/class/${S.term}/setup`);
  await page.getByRole("button", { name: "+ 학기 추가", exact: true }).click(long); d = dlg(page, "학기 추가"); s = await lose(page, "classSetup", 1);
  await d.getByLabel("이름", { exact: true }).fill("가상 지울 학기"); await lostSave(d, s, 1);
  const tm = async () => ((await call(request, "classMeta")).terms as J[]).filter((x) => x.name === "가상 지울 학기");
  await goneThenAgain(page, d, "학기", async () => (await tm()).length, async () => call(request, "classSetup", { kind: "term", course_id: S.course, id: (await tm())[0]!.id, remove: true }));
  await page.unroute(API); await page.goto(`/#/weiz/class/${S.term}/care?f=all`);
  await page.locator('table.fu tbody tr[data-kind="low5"]').first().getByRole("button", { name: "조치 기록 쓰기" }).click(long); d = dlg(page, /^조치 기록/); s = await lose(page, "followupSave", 1);
  await d.getByLabel("날짜").fill("2026-03-26"); await d.locator(".fu-body").fill("가상 지울 기록"); await lostSave(d, s, 1);
  const fu = async () => ((await call(request, "focusData", { term_id: S.term })).follows as J[]).filter((x) => x.body === "가상 지울 기록");
  await goneThenAgain(page, d, "조치", async () => (await fu()).length, async () => call(request, "followupDelete", { id: (await fu())[0]!.id }));
});

test("답을 잃은 추가를 그사이 지웠으면(시간대 · 회차 · 휴강): 되살리지 않고 알림 · 한 번 더 누르면 하나", async ({ page, request }) => {
  const find = async (list: string, ok: (x: J) => boolean) => ((await term(request))[list] as J[]).filter(ok);
  const del = async (action: string, x: J) => call(request, action, { term_id: S.term, id: x.id, ver: x.ver });
  await open(page, "summary");
  await page.getByRole("button", { name: "+ 시간대 추가", exact: true }).click(long); let d = dlg(page, "시간대 추가"), s = await lose(page, "slotSave", 1);
  await d.getByLabel("시작").fill("07:10"); await d.getByLabel("끝", { exact: true }).fill("07:50"); await lostSave(d, s, 1);
  const sl = () => find("slots", (x) => x.start_t === "07:10");
  await goneThenAgain(page, d, "시간대", async () => (await sl()).length, async () => del("slotDelete", (await sl())[0]!));
  for (const [what, note, name] of [["회차", "메모", "가상 지울 회차"], ["휴강", "휴강 사유", "가상 지울 휴강"]] as const) {
    await page.unroute(API); await page.goto(`/#/weiz/class/${S.term}/detail`);
    await page.getByRole("button", { name: `+ ${what} 추가`, exact: true }).click(long); d = dlg(page, `${what} 추가`); s = await lose(page, "sessionSave", 1);
    await d.getByLabel("날짜").fill("2026-05-20"); await d.getByLabel(note).fill(name); await lostSave(d, s, 1);
    const ss = () => find("sessions", (x) => x.note === name);
    await goneThenAgain(page, d, what, async () => (await ss()).length, async () => del("sessionDelete", (await ss())[0]!));
  }
});
