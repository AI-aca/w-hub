// 모의면접 일정: 표 아래 세 묶음(면접관별 인원 · 아직 안 잡힌 학생 · 학생 검색) · 칸의 1차 · 2차 고르기 · 고르기 글의 잡힌 일정 · 겹칠 때 저장 전 물음.
//   옛 외고 사이트(76b8f32) mock_iv.js 288~317 · 422~456. 자료는 모두 가상, 사진은 SHOTS_DIR 아래 mock_sum/.
import { mkdirSync } from "node:fs";
import { type APIRequestContext, expect, type Page, test } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { testDb } from "./test_db";
import { audit } from "./uiux_audit";
import { API, SIGN, WEB } from "./urls";

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const WS = "yonsei", YR = 2028, OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_sum`;
const db = testDb(), S: Record<string, string> = {};
const I1 = "가상면접관1", I2 = "가상면접관2";
async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const cell = (page: Page, d: string, t: string, who: string) => page.getByLabel(`${d} ${t} ${who} 학생`, { exact: true });
const round = (page: Page, d: string, t: string, who: string) => page.getByLabel(`${d} ${t} ${who} 차수`, { exact: true });
const slots = async (k: string) => (await db`select d.day_date::text as d, s.slot_time as t, s.interviewer as w, s.round::int as r from admission.mock_interview_slots s
  join admission.mock_interview_days d on d.id = s.day_id where s.student_id = ${S[k]} order by 1, 2, 3`).map((x) => `${x.d} ${x.t} ${x.w} ${x.r}`);
const box = (page: Page, n: string) => page.getByTestId("mock-sum").getByLabel(n, { exact: true }).first();
async function shot(page: Page, name: string, full = true) {
  mkdirSync(OUT, { recursive: true });
  for (const [width, height] of [[1707, 897], [1280, 800]]) { await page.setViewportSize({ width, height }); await page.waitForTimeout(600); await page.screenshot({ path: `${OUT}/${name}_${width}.png`, fullPage: full }); }
  await page.setViewportSize({ width: 1707, height: 897 });
}
const clean = async (page: Page, where: string) => expect((await audit(page)).findings.map((x) => `${x.rule} ${x.sig} ${x.sample}`), `${where}: 화면 기준 위반`).toEqual([]);

test.beforeAll(() => resetDb());
test.afterAll(() => db.end());

test("준비: 가상 학생 넷(하나는 끝낸 등록) · 날짜 둘 · 면접관 둘", async ({ request }) => {
  await db`update core.workspace_areas set ready = true where workspace_id = any(${["weiz", WS]}) and area = 'admission'`;
  S.owner = await token(request, "owner@test.kr", "원장");
  for (const [k, n] of [["A", "가상요가"], ["B", "가상요나"], ["C", "가상요다"], ["D", "가상요라"]] as const) {
    S[k] = (await call(request, "studentSave", { name: n, school_name: "가상중학교" })).id;
    await call(request, "studentTrackSave", { student_id: S[k], school_year: YR });
  }
  await db`insert into admission.targets (track_id, school_name) select id, '가상외국어고' from people.student_tracks where student_id = any(${[S.A, S.B]}::uuid[])`;
  await db`update people.student_tracks set status = 'done' where student_id = ${S.D}`;
  for (const day_date of ["2027-10-05", "2027-10-12"]) await call(request, "admMockDaySave", { school_year: YR, day_date, category: "외고", start_time: "09:00", end_time: "10:00", slot_minutes: 30, breaks: [], interviewers: [I1, I2] });
});

test("표 아래 세 묶음 · 고르기 글의 잡힌 일정 · 같은 시간 · 같은 차수는 저장 전에 물음 · 1차 · 2차 손으로 고르기", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/${WS}/interview/mock`);
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await expect(box(page, "면접관별 인원")).toContainText("아직 없음");
  await expect(box(page, "아직 안 잡힌 학생"), "끝낸 등록(숨김)은 세지 않음").toContainText("한 번도 없음 3명: 가상요가, 가상요나, 가상요다");
  const d1 = "10/5(화)", d2 = "10/12(화)", q = page.getByRole("dialog", { name: "그대로 저장할까요?" });
  // 처음 넣기: 묻지 않고 1차
  await cell(page, d1, "09:00", I1).selectOption(S.A);
  await expect(round(page, d1, "09:00", I1)).toHaveValue("1");
  await expect(box(page, "면접관별 인원")).toContainText(`${I1} · 1명`);
  await expect(box(page, "아직 안 잡힌 학생")).toContainText("한 번도 없음 2명: 가상요나, 가상요다");
  await expect(box(page, "아직 안 잡힌 학생")).toContainText("1차만 있음 1명: 가상요가");
  // 같은 시간 다른 면접관: 고르기 글에 잡힌 일정 · 저장 전에 물음 · [취소]면 빈 칸 그대로
  const c2 = cell(page, d1, "09:00", I2);
  await expect(c2.locator("option", { hasText: "가상요가" })).toHaveText(`가상요가 · 가상외국어고 · 1차 ${d1} 09:00 ${I1}`);
  await c2.selectOption(S.A);
  await expect(q).toContainText(`같은 시간에 ${I1} 칸에도 들어가 있습니다.`);
  await expect(q).not.toContainText("이미");
  await shot(page, "겹침_물음", false);
  await q.getByRole("button", { name: "취소" }).click();
  await expect(c2).toHaveValue("");
  expect(await slots("A")).toEqual([`2027-10-05 09:00 ${I1} 1`]);
  // 둘째 날짜: 겹치지 않으면 묻지 않고 저절로 2차
  await cell(page, d2, "09:30", I1).selectOption(S.A);
  await expect(round(page, d2, "09:30", I1)).toHaveValue("2");
  await expect(q).toHaveCount(0);
  await expect(box(page, "아직 안 잡힌 학생")).toContainText("1차만 있음 0명");
  await expect(page.locator(".head .chip", { hasText: "잡힌 학생" }), "한 명이 두 칸에 들어도 1명(칸 수가 아니라 사람 수)").toHaveText("잡힌 학생 1명");
  // 손으로 1차로: 이미 1차가 있어 물음 → [취소]면 2차 그대로 → [그대로 저장]이면 1차 · 확인 필요
  await round(page, d2, "09:30", I1).selectOption("1");
  await expect(q).toContainText(`이미 1차가 잡혀 있습니다(${d1} 09:00 ${I1}).`);
  await q.getByRole("button", { name: "취소" }).click();
  await expect(round(page, d2, "09:30", I1)).toHaveValue("2");
  await round(page, d2, "09:30", I1).selectOption("1");
  await q.getByRole("button", { name: "그대로 저장" }).click();
  await expect(page.getByRole("alert", { name: "확인 필요" })).toContainText("가상요가 · 1차가 2번 잡혀 있음");
  expect(await slots("A")).toEqual([`2027-10-05 09:00 ${I1} 1`, `2027-10-12 09:30 ${I1} 1`]);
  await round(page, d2, "09:30", I1).selectOption("2"); // 겹치지 않아 묻지 않음
  await expect(page.getByRole("alert", { name: "확인 필요" })).toHaveCount(0);
  // 처음부터 2차만 보는 학생 · 새로 고쳐도 그대로
  await cell(page, d1, "09:30", I2).selectOption(S.B);
  await expect(round(page, d1, "09:30", I2)).toHaveValue("1");
  await round(page, d1, "09:30", I2).selectOption("2");
  await expect.poll(() => slots("B")).toEqual([`2027-10-05 09:30 ${I2} 2`]);
  await page.reload();
  await expect(round(page, d1, "09:30", I2)).toHaveValue("2", { timeout: 15_000 });
  // 학생 검색: 지원학교 · 잡힌 일정 · 없는 학생 · 숨긴 학생
  const find = page.getByLabel("학생 검색").locator("input"), out = box(page, "학생 검색");
  await find.fill("요가");
  await expect(out).toContainText("가상외국어고");
  await expect(out).toContainText(`1차 ${d1} 09:00 ${I1} · 2차 ${d2} 09:30 ${I1}`);
  await find.fill("요다");
  await expect(out).toContainText("아직 없음");
  await find.fill("요라");
  await expect(out).toContainText("가상요라 (숨김)");
  await find.fill("없는이름");
  await expect(out).toContainText("없음");
  await find.fill("가상요");
  await clean(page, "작업공간 B 모의면접 일정");
  await shot(page, "작업공간B_모의면접");
  for (const [width, height] of [[1707, 897], [1280, 800]]) { // 표 아래 세 칸이 다 보이게 내려서
    await page.setViewportSize({ width, height }); await page.waitForTimeout(600);
    await page.getByTestId("mock-sum").evaluate((e) => e.scrollIntoView({ block: "end" }));
    await page.screenshot({ path: `${OUT}/작업공간B_모의면접_요약_${width}.png` });
  }
  await page.setViewportSize({ width: 1707, height: 897 });
  // 빼기는 묻지 않음
  await cell(page, d1, "09:30", I2).selectOption("");
  await expect.poll(() => slots("B")).toEqual([]);
  await expect(round(page, d1, "09:30", I2)).toHaveCount(0);
});
