// 고르기 칸을 펼쳐 둔 사이 화면이 새 값을 받아도, 다른 분이 그사이 넣은 값을 묻지 않고 덮지 않는다 — 모의면접 일정의 학생 · 차수 칸(틀363), 지원 결과의 결과 칸(틀365).
//   전에는 고른 순간 화면에 있던 새 판이 '보던 판'으로 나가, 본 적 없는 값을 서버가 그대로 덮었다. 두 작업공간, 자료는 모두 가상.
import { expect as base, request as rqNew, test, type Page } from "@playwright/test";
import { apiCall, type J, openAs, shooter, token } from "./daily_kit";
import { resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { API } from "./urls";

const expect = base.configure({ timeout: 20_000 }), OWNER = "owner@test.kr", S: J = {}, db = testDb({ max: 1 }), shot = shooter("adm_held_pick");
const KIDS = ["가상펼가", "가상펼나", "가상펼다", "가상펼라"] as const, I1 = "면접관 1", I2 = "면접관 2";
const WS = { weiz: { name: "작업공간 A", school: "가상펼과학고", first: "과학고 1차 합불", last: "과학고 최종 합불", q: "?kind=sci" }, yonsei: { name: "작업공간 B", school: "가상펼국제고", first: "서류 전형 합불", last: "최종 합격 합불", q: "" } } as const;
type Ws = keyof typeof WS;
type Kid = typeof KIDS[number];
test.describe.configure({ timeout: 90_000 });
test.use({ viewport: { width: 1707, height: 897 }, actionTimeout: 15_000 });

const api = (ws: Ws, a: string, b: J = {}) => apiCall(S.rq, a, b, S.tk, ws), sid = (ws: Ws, n: Kid) => S[`${ws} ${n}`].id as string, tid = (ws: Ws, n: Kid) => S[`${ws} ${n}`].t as number;
test.beforeAll(async () => {
  test.setTimeout(180_000);
  resetDb();
  await db`update core.workspace_areas set ready = true where area in ('admission', 'students')`;
  S.rq = await rqNew.newContext(); S.tk = await token(S.rq, OWNER, "원장");
  for (const ws of Object.keys(WS) as Ws[]) {
    for (const n of KIDS) {
      const id = (await api(ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
      await api(ws, "studentTrackSave", { student_id: id, school_year: 2028 });
      const t = (await db`select id::int as id from people.student_tracks where student_id = ${id}`)[0].id; S[`${ws} ${n}`] = { id, t };
      await db`insert into admission.profiles (track_id) values (${t}) on conflict (track_id) do nothing`;
      await db`insert into admission.targets (track_id, school_name) values (${t}, ${WS[ws].school})`;
    }
    S[`${ws} day`] = (await api(ws, "admMockDaySave", { school_year: 2028, kind: "", day_date: "2027-10-05", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: [I1, I2] })).id;
  }
});
test.afterAll(async () => { await S.rq?.dispose(); await db.end(); });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

/** 다음 번 action 요청을 서버에 닿기 전에 붙잡는다: seen = 붙잡힘, free = 보냄 */
async function hold(page: Page, action: string): Promise<{ seen: Promise<void>; free: () => void }> {
  let free = () => {}, got = () => {}, on = true; const gate = new Promise<void>((ok) => { free = ok; }), seen = new Promise<void>((ok) => { got = ok; });
  await page.route(API, async (r) => { if (on && (r.request().postDataJSON() as J | null)?.action === action) { on = false; got(); await gate; } return r.fallback(); });
  return { seen, free };
}
const sent = (page: Page, action: string) => page.waitForResponse((r) => r.request().postData()?.includes(`"${action}"`) === true);
const toasts = (page: Page) => page.locator("#toasts");

for (const ws of Object.keys(WS) as Ws[]) {
  const W = WS[ws];
  /** 둘째 칸(09:30 면접관 2)에 지금 든 학생 · 차수 */
  const slot = async () => { const [r] = await db`select student_id::text as s, round from admission.mock_interview_slots where day_id = ${S[`${ws} day`]} and slot_time = '09:30' and interviewer = ${I2}`; return r ? [KIDS.find((n) => sid(ws, n) === r.s), r.round] : null; };
  const put = async (n: Kid) => { const [c] = await db`select id::int as id, ver from admission.mock_interview_slots where day_id = ${S[`${ws} day`]} and slot_time = '09:30' and interviewer = ${I2}`; await api(ws, "admMockSlotSave", { day_id: S[`${ws} day`], slot_time: "09:30", interviewer: I2, student_id: sid(ws, n), slot_id: c?.id ?? "", ver: c?.ver ?? 0 }); };
  const CASES = [
    { name: "빈 칸을 펼쳐 둔 사이 다른 분이 학생을 넣음 → 그 학생을 덮지 않음", was: "", them: "가상펼나", kind: "학생", v: "가상펼다", left: ["가상펼나", 1] },
    { name: "학생이 든 칸을 펼쳐 둔 사이 다른 분이 다른 학생으로 바꿈 → 빈 칸을 골라도 지우지 않음", was: "가상펼라", them: "가상펼나", kind: "학생", v: "", left: ["가상펼나", 1] },
    { name: "차수를 펼쳐 둔 사이 다른 분이 학생을 바꿈 → 바뀐 학생의 차수를 바꾸지 않음", was: "가상펼라", them: "가상펼나", kind: "차수", v: "2", left: ["가상펼나", 1] },
    { name: "펼쳐 둔 사이 다른 분이 바꾸지 않음 → 고른 학생이 그대로 저장됨", was: "가상펼라", them: "", kind: "학생", v: "가상펼다", left: ["가상펼다", 1] },
    { name: "앞 칸을 고른 뒤 곧바로 다음 칸을 마우스로 펼침 → 앞 칸을 떠나도 펼칠 때 본 것이 남아, 다른 분의 학생을 덮지 않음", was: "", them: "가상펼나", kind: "학생", v: "가상펼다", left: ["가상펼나", 1], mouse: true },
  ] as const;
  for (const [i, c] of CASES.entries())
    test(`${W.name} 모의면접 일정 — ${c.name}`, async ({ page }) => {
      await db`delete from admission.mock_interview_slots`; if (c.was) await put(c.was);
      await openAs(page, OWNER, `/#/${ws}/interview/mock${W.q}`, 60_000);
      const at = (t: string, who: string, k: string) => page.getByLabel(new RegExp(`${t} ${who} ${k}$`)), cell = at("09:30", I2, c.kind);
      const h = await hold(page, "admMockGet");
      const mouse = "mouse" in c; if (mouse) await at("09:00", I1, "학생").click(); await at("09:00", I1, "학생").selectOption(sid(ws, "가상펼가")); await h.seen; // 앞 칸은 저장됐고, 새 일정은 아직 오지 않음
      await expect(cell).toBeEnabled(); if (mouse) await cell.click(); else { await cell.focus(); await cell.dispatchEvent("mousedown"); }
      if (c.them) await put(c.them);
      h.free(); await expect(at("09:00", I1, "차수"), "새 일정이 옴").toBeVisible(); await expect(at("09:30", I2, "학생")).toHaveValue(sid(ws, c.them || "가상펼라"));
      await shot(page, `${ws}_일정${i + 1}_1_펼친채`);
      const done = sent(page, "admMockSlotSave"); await cell.selectOption(c.kind === "학생" && c.v ? sid(ws, c.v as Kid) : c.v); await done;
      await expect(page.locator(".loading")).toHaveCount(0);
      if (c.them) await expect.soft(toasts(page)).toContainText("최신 일정을 다시 불러왔습니다"); else await expect(toasts(page)).not.toContainText("최신 일정");
      await page.waitForTimeout(600); await shot(page, `${ws}_일정${i + 1}_2_고른뒤`);
      expect(await slot(), "칸에 남은 학생 · 차수").toEqual(c.left);
      await expect(at("09:30", I2, "학생")).toHaveValue(sid(ws, c.left[0]));
    });

  for (const what of ["날짜", "면접관"] as const) test(`${W.name} 모의면접 일정 — 칸을 펼쳐 둔 사이 다른 분이 앞에 ${what === "날짜" ? "날짜를" : "면접관을"} 더함 → 고른 학생은 펼친 그 칸에 들어감(틀367)`, async ({ page }) => {
    const day = S[`${ws} day`] as number, body = { school_year: 2028, kind: "", category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [] };
    await db`delete from admission.mock_interview_slots`;
    await openAs(page, OWNER, `/#/${ws}/interview/mock${W.q}`, 60_000);
    const at = (t: string, who: string, k: string) => page.getByLabel(new RegExp(`^10/5\\D.* ${t} ${who} ${k}$`)), h = await hold(page, "admMockGet");
    await at("09:00", I1, "학생").selectOption(sid(ws, "가상펼가")); await h.seen;
    await expect(at("09:30", I2, "학생")).toBeEnabled(); await at("09:30", I2, "학생").click();
    let extra = 0; const ver = async () => (await db`select ver from admission.mock_interview_days where id = ${day}`)[0].ver as number;
    try {
      if (what === "날짜") extra = (await api(ws, "admMockDaySave", { ...body, day_date: "2027-10-01", interviewers: [I1, I2] })).id;
      else await api(ws, "admMockDaySave", { ...body, id: day, ver: await ver(), day_date: "2027-10-05", interviewers: ["면접관 0", I1, I2] });
      h.free(); await expect(what === "날짜" ? page.getByLabel(/^10\/1\D.* 09:30 면접관 2 학생$/) : at("09:30", "면접관 0", "학생"), "더한 것이 보임").toBeVisible();
      await shot(page, `${ws}_옆칸_${what}_1_펼친채`);
      const done = sent(page, "admMockSlotSave"); await page.locator("select:focus").selectOption(sid(ws, "가상펼다")); await done; await page.waitForTimeout(600); await shot(page, `${ws}_옆칸_${what}_2_고른뒤`);
      const rows = await db`select day_id::int as d, slot_time as t, interviewer as w from admission.mock_interview_slots where student_id = ${sid(ws, "가상펼다")}`;
      expect(rows.map((r) => [r.d, r.t, r.w]), "고른 학생이 든 칸").toEqual([[day, "09:30", I2]]);
    } finally {
      h.free(); await db`delete from admission.mock_interview_slots`; if (extra) await db`delete from admission.mock_interview_days where id = ${extra}`;
      await db`update admission.mock_interview_days set interviewers = ${[I1, I2]} where id = ${day}`;
    }
  });

  test(`${W.name} 모의면접 일정 — 학교의 실제 면접일을 치는 사이 다른 분이 앞 차례의 학교를 더함 → 친 날짜는 치던 학교에 들어감(틀367)`, async ({ page }) => {
    await db`delete from admission.mock_interview_slots`; await db`delete from admission.mock_interview_schools`; const early = "가가상앞학교", last = tid(ws, "가상펼라");
    await openAs(page, OWNER, `/#/${ws}/interview/mock${W.q}`, 60_000);
    const h = await hold(page, "admMockGet"), date = (n: string) => page.getByLabel(`${n} 실제 면접일`, { exact: true });
    await page.getByLabel(/^10\/5\D.* 09:00 면접관 1 학생$/).selectOption(sid(ws, "가상펼가")); await h.seen;
    await expect(date(W.school)).toBeEnabled(); await date(W.school).click(); await date(W.school).fill("2027-11-20");
    try {
      await db`update admission.targets set school_name = ${early} where track_id = ${last}`;
      h.free(); await expect(date(early), "더한 학교가 보임").toBeVisible(); await shot(page, `${ws}_면접일_1_치는중`);
      const done = sent(page, "admMockSchoolSave"); await page.locator("input[type=date]:focus").press("Enter"); await done; await page.waitForTimeout(600); await shot(page, `${ws}_면접일_2_저장뒤`);
      const rows = await db`select school_name as n, actual_date as d from admission.mock_interview_schools`;
      expect(rows.map((r) => [r.n, r.d]), "날짜가 들어간 학교").toEqual([[W.school, "11/20"]]);
    } finally { h.free(); await db`update admission.targets set school_name = ${W.school} where track_id = ${last}`; await db`delete from admission.mock_interview_schools`; }
  });

  const row = async (n: Kid) => (await db`select result_1st as a, result_final as z from admission.profiles where track_id = ${tid(ws, n)}`)[0];
  const list = async (page: Page) => { await db`update admission.profiles set result_1st = '', result_2nd = '', result_final = ''`; await openAs(page, OWNER, `/#/${ws}/apply`, 60_000); if (ws === "weiz") await expect(page.getByRole("tab", { name: "과학고" })).toHaveAttribute("aria-selected", "true"); };
  const pass = (page: Page, n: Kid, k: string) => page.getByLabel(`${n} ${k}`, { exact: true });

  for (const mouse of [false, true]) test(`${W.name} 지원 결과 — 다른 화면에서 돌아와 ${mouse ? "앞 칸을 고르고 곧바로 마우스로 " : ""}펼쳐 둔 사이 다른 분이 넣은 최종 결과가 보임 → 덮지 않고 알림`, async ({ page }) => {
    await list(page);
    const one = sent(page, "admPassSave"); await pass(page, "가상펼가", W.last).selectOption("합"); await one;
    await page.evaluate((h) => { location.hash = h; }, `#/${ws}/home`); await expect(page.locator(".adm-list")).toHaveCount(0);
    const h = await hold(page, "admList"), cell = pass(page, "가상펼나", W.last);
    await page.evaluate((u) => { location.hash = u; }, `#/${ws}/apply`); await h.seen;
    if (mouse) { const two = sent(page, "admPassSave"); await pass(page, "가상펼라", W.last).click(); await pass(page, "가상펼라", W.last).selectOption("합"); await cell.click(); await two; }
    else { await cell.focus(); await cell.dispatchEvent("mousedown"); }
    const r = ((await api(ws, "admList")).rows as J[]).find((x) => x.track_id === tid(ws, "가상펼나"))!; await api(ws, "admPassSave", { track_id: r.track_id, key: "result_final", value: "합", ver: r.ver });
    h.free(); await expect(cell, "다른 분이 넣은 결과가 보임").toHaveValue("합"); await shot(page, `${ws}_결과${mouse ? 2 : 1}_1_펼친채`);
    const done = sent(page, "admPassSave"); await cell.selectOption("불"); await done;
    await expect.soft(toasts(page)).toContainText("다른 분이 먼저"); await page.waitForTimeout(600); await shot(page, `${ws}_결과${mouse ? 2 : 1}_2_고른뒤`);
    expect((await row("가상펼나")).z, "다른 분이 넣은 결과가 남음").toBe("합"); await expect(cell).toHaveValue("합");
  });
  test(`${W.name} 지원 결과 — 내 앞 칸의 답을 기다리는 사이 같은 학생의 최종을 펼침 → 둘 다 저장됨`, async ({ page }) => {
    await list(page);
    const h = await hold(page, "admPassSave"), cell = pass(page, "가상펼다", W.last);
    await pass(page, "가상펼다", W.first).selectOption("합"); await h.seen; await cell.focus(); await cell.dispatchEvent("mousedown");
    const one = sent(page, "admPassSave"); h.free(); await one; await page.waitForTimeout(400);
    const two = sent(page, "admPassSave"); await cell.selectOption("합"); await two;
    await expect.poll(() => row("가상펼다")).toEqual({ a: "합", z: "합" }); await expect(toasts(page)).not.toContainText("다른 분이 먼저");
  });
}
