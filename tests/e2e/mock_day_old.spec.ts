// 모의면접 일정의 [날짜 추가] 창과 날짜 머리 — 옛 외고 사이트(76b8f32) mock_iv.js 에 있던 것:
//   새 날짜의 처음 값(348~353줄: 외고 · 17:00~22:00 · 20분 · 전에 쓴 면접관 둘) · 구분 단추(363) · 전에 쓴 면접관 추천(345 · 369~370) · 날짜마다 잡힌 학생 수(265~266).
//   작업공간 A 는 옛 사이트에 없던 화면이라 시각 · 길이 · 구분은 지금 그대로 두고, 면접관 추천과 날짜마다 학생 수만 같다. 자료는 모두 가상.
import { mkdirSync } from "node:fs";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const YR = 2028, OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_day_old`;
const db = testDb(), S: Record<string, string> = {};
const I1 = "가상면접관1", I2 = "가상면접관2", I3 = "가상면접관3";
const KIND = { weiz: { kind: "sci" }, yonsei: {} } as const;
type Ws = keyof typeof KIND;
async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, ws: Ws, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  for (const [width, height] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width, height }); await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/${name}_${width}.png` }); }
  await page.setViewportSize({ width: 1707, height: 897 });
}
const clean = async (page: Page, where: string) => expect((await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);
async function open(page: Page, ws: Ws): Promise<void> {
  await prepare(page); await page.setViewportSize({ width: 1707, height: 897 }); await page.goto("/"); await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${ws}/interview/mock?y=${YR}${ws === "weiz" ? "&kind=sci" : ""}`); await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
const dlg = (page: Page) => page.getByRole("dialog", { name: /모의면접 날짜 추가$/ });
const add = async (page: Page) => { await page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }).click(); await expect(dlg(page)).toBeVisible(); };
const val = (page: Page, lab: string) => dlg(page).getByLabel(lab, { exact: true });
const who = (page: Page) => dlg(page).getByLabel(/^면접관/);

test.beforeAll(() => resetDb());
/** 앞 시험이 지면 새 일꾼이 이어 받아 기억한 값이 비므로, 시험마다 스스로 로그인하고 학생을 (없으면) 넣는다 */
test.beforeEach(async ({ request }) => {
  await db`update core.workspace_areas set ready = true where workspace_id = any(${["weiz", "yonsei"]}) and area = 'admission'`;
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const ws of ["weiz", "yonsei"] as const) for (const n of ["가상날가", "가상날나"]) {
    const had = (await db`select id::text as id from people.students where workspace_id = ${ws} and name = ${n}`)[0]?.id;
    S[`${ws} ${n}`] = had ?? (await call(request, ws, "studentSave", { name: n, school_name: "가상중학교" })).id;
    if (!had) await call(request, ws, "studentTrackSave", { student_id: S[`${ws} ${n}`], school_year: YR });
  }
});
test.afterAll(() => db.end());

test("작업공간 B 새 날짜: 처음 값은 외고 · 17:00~22:00 · 20분이고, 구분은 단추로 고르고 직접 쓸 수도 있음", async ({ page }) => {
  await open(page, "yonsei"); await add(page);
  await expect(val(page, "시작")).toHaveValue("17:00"); await expect(val(page, "끝")).toHaveValue("22:00"); await expect(val(page, "한 명에 몇 분")).toHaveValue("20");
  const cat = val(page, "구분(선택)"); await expect(cat).toHaveValue("외고");
  const b = (n: string) => dlg(page).getByRole("button", { name: n, exact: true });
  await expect(b("외고")).toHaveAttribute("aria-pressed", "true"); await b("국제고").click(); await expect(cat).toHaveValue("국제고"); await expect(b("국제고")).toHaveAttribute("aria-pressed", "true"); await expect(b("외고")).toHaveAttribute("aria-pressed", "false");
  await cat.fill("가상직접"); await expect(b("국제고")).toHaveAttribute("aria-pressed", "false"); await b("국제고").click(); await expect(cat, "직접 쓴 뒤 같은 단추를 다시 눌러도 들어감").toHaveValue("국제고");
  await shot(page, "B_새날짜"); await clean(page, "새 날짜 창");
  await val(page, "날짜").fill("2027-10-05"); await who(page).fill(`${I1}, ${I2}`); await dlg(page).getByRole("button", { name: "저장", exact: true }).click(); await expect(dlg(page)).toHaveCount(0);
  expect(await db`select category, start_time, end_time, slot_minutes::int as m, interviewers from admission.mock_interview_days where workspace_id = 'yonsei'`).toEqual([{ category: "국제고", start_time: "17:00", end_time: "22:00", m: 20, interviewers: [I1, I2] }]);
});

for (const ws of ["weiz", "yonsei"] as const) test(`${ws === "weiz" ? "작업공간 A" : "작업공간 B"}: 전에 쓴 면접관 둘은 미리 들어가고 나머지는 눌러서 넣음 · 눌러 넣은 것도 닫을 때 물음 · 날짜마다 잡힌 학생 수`, async ({ page, request }) => {
  await db`delete from admission.mock_interview_days where workspace_id = ${ws}`;
  const day = async (day_date: string, interviewers: string[]) => (await call(request, ws, "admMockDaySave", { school_year: YR, ...KIND[ws], day_date, category: "", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers })).id as number;
  const d1 = await day("2027-10-05", [I1, I2]); await day("2027-10-12", [I2, I3]);
  // 한 명이 같은 날 두 칸에 들어가도 사람 수는 하나(머리의 '잡힌 학생'과 같은 셈)
  for (const [t, n] of [["09:00", "가상날가"], ["09:30", "가상날가"]] as const) await call(request, ws, "admMockSlotSave", { day_id: d1, slot_time: t, interviewer: I1, slot_id: "", ver: 0, student_id: S[`${ws} ${n}`] });
  await call(request, ws, "admMockSlotSave", { day_id: d1, slot_time: "09:00", interviewer: I2, slot_id: "", ver: 0, student_id: S[`${ws} 가상날나`] });
  await open(page, ws);
  const head = (d: string) => page.getByLabel(`${d} 모의면접`, { exact: true }).locator(".ch");
  await expect(head("10/5(화)")).toContainText("잡힌 학생 2명"); await expect(head("10/12(화)")).toContainText("잡힌 학생 0명"); await shot(page, `${ws}_날짜머리`); await clean(page, "일정 화면");
  await add(page);
  if (ws === "weiz") { await expect(val(page, "시작"), "작업공간 A 의 처음 값은 그대로").toHaveValue("09:00"); await expect(val(page, "한 명에 몇 분")).toHaveValue("30"); await expect(val(page, "구분(선택)")).toHaveValue(""); await expect(dlg(page).getByRole("button", { name: "국제고" })).toHaveCount(0); }
  await expect(who(page), "전에 쓴 면접관 둘").toHaveValue(`${I1}, ${I2}`);
  const sug = dlg(page).getByRole("button", { name: /^\+ / }); await expect(sug, "아직 안 넣은 면접관만").toHaveText([`+ ${I3}`]);
  // 눌러 넣은 것도 고친 것: [닫기]를 누르면 묻고, [취소]면 그대로
  await sug.click(); await expect(who(page)).toHaveValue(`${I1}, ${I2}, ${I3}`); await expect(sug).toHaveCount(0);
  await dlg(page).getByRole("button", { name: "닫기", exact: true }).last().click(); const q = page.getByRole("dialog", { name: "닫을까요?" }); await expect(q).toBeVisible(); await q.getByRole("button", { name: "취소" }).click(); await expect(who(page)).toHaveValue(`${I1}, ${I2}, ${I3}`);
  // 이름을 지우면 다시 추천에 나온다
  await who(page).fill(I3); await expect(sug).toHaveText([`+ ${I1}`, `+ ${I2}`]); await sug.first().click(); await expect(who(page)).toHaveValue(`${I3}, ${I1}`); await shot(page, `${ws}_면접관추천`); await clean(page, "면접관 추천");
  await val(page, "날짜").fill("2027-10-19"); await dlg(page).getByRole("button", { name: "저장", exact: true }).click(); await expect(dlg(page)).toHaveCount(0);
  expect((await db`select interviewers from admission.mock_interview_days where workspace_id = ${ws} and day_date = '2027-10-19'`)[0].interviewers).toEqual([I3, I1]);
});

for (const ws of ["weiz", "yonsei"] as const) test(`${ws === "weiz" ? "작업공간 A" : "작업공간 B"} 실제 면접일: 저장이 거절되어 일정을 다시 받는 사이에 새로 넣은 날짜가 지워지지 않고 저장됨`, async ({ page }) => {
  const sc = "가상날학교", saved = async () => (await db`select actual_date from admission.mock_interview_schools where workspace_id = ${ws} and school_name = ${sc}`)[0]?.actual_date ?? "";
  await db`delete from admission.mock_interview_schools where workspace_id = ${ws}`;
  await db`insert into admission.targets (track_id, school_name) select id, ${sc} from people.student_tracks where student_id = ${S[`${ws} 가상날가`]}::uuid and not exists (select 1 from admission.targets x where x.track_id = people.student_tracks.id)`;
  await open(page, ws);
  const iv = page.getByLabel(`${sc} 실제 면접일`), save = page.getByRole("button", { name: `${sc} 면접일 저장` });
  let no = true, go: () => void = () => {}, got = false; const wait = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    const a = (r.request().postDataJSON() as J | null)?.action;
    if (a === "admMockSchoolSave" && no) { no = false; await r.fulfill({ status: 400, json: { ok: false, error: "가상으로 거절함" } }); return; }
    if (a === "admMockGet" && !no && !got) { got = true; await wait; }
    await r.fallback();
  });
  await iv.fill("2027-10-07"); await save.click(); await expect(page.locator("#toasts")).toContainText("가상으로 거절함"); await expect.poll(() => got, "거절된 뒤 일정을 다시 받는 중").toBe(true);
  await expect(iv).toBeEnabled(); await iv.fill("2027-10-08");
  const back = page.waitForResponse((r) => (r.request().postDataJSON() as J | null)?.action === "admMockGet"); go(); await back; await page.waitForTimeout(500);
  await expect(iv, "다시 받는 사이에 넣은 날짜").toHaveValue("2027-10-08"); await save.click(); await expect.poll(saved).toBe("10/8"); await expect(save).toHaveCount(0);
});
