// 실전특강 걷기(시간표 · 달력) — 넣기 → 저장 → 새로 고침 뒤 그대로 → 다른 화면에 같은 값 → 고치기 → 지우기를 화면으로 끝까지.
//   251 달력 일정 · 253 요일 틀 시간대 추가 · 255 시간대 삭제 · 256 여러 주 한꺼번에 만들기 · 257 회차 · 휴강 추가 · 258 회차 칸과 주차 이름 고치기 · 260 모의고사 해설 날
import { expect, type Page, test } from "@playwright/test";
import { type J, openAs, shooter } from "./daily_kit";
import { resetDb } from "./fixtures";
import { answer, back, type Base, type Call, caller, day, fresh, goto, md, noDialog, OWNER, save, seedCourse, slow, top, wd, WS } from "./class_walk_kit";
import { seedTermMock } from "./term_mock_seed";

test.describe.configure({ mode: "serial", timeout: 120_000 });
const shot = shooter("class_tt_walk");
let call: Call, S: Base;
const url = (p: string) => `/#/${WS}/class/${S.term}/${p}`;
const term = () => call("classTerm", { term_id: S.term });
/** 화면마다 날짜 글이 달라(2027-01-30 · 1/30) 어느 쪽이든 찾음 */
const dm = (d: string) => new RegExp(`${d}|(?<!\\d)${md(d)}(?!\\d)`);
const tt = (page: Page) => page.locator("table.g.tt tbody tr");
/** 첫 주: 열흘 뒤가 든 주의 토 · 일 */
const SAT = [0, 1, 2, 3, 4, 5, 6].map((n) => day(10 + n)).find((d) => wd(d) === 6)!;
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test.beforeAll(async ({ playwright }) => {
  test.setTimeout(120_000); // 준비에도 걸음과 같은 시간(가상 자료를 하나씩 저장함)
  await resetDb();
  call = await caller(playwright);
  S = await seedCourse(call, { name: "가상 시간표과정", classes: ["가상일반", "가상이반"], subjects: [["대수", "수학"], ["기하", "수학"], ["물리", "과학"]], staff: ["가상갑쌤", "가상을쌤"], students: [["가상하나", "가상일반"], ["가상두리", "가상이반"]] });
});

test("253 · 255 시간대: 빈칸 · 끝을 먼저 · 저장 두 번 → 하나만 · 새로 고침 · 수업 시각 표 → 고치기 → 칸이 든 시간대 삭제", async ({ page }) => {
  await openAs(page, OWNER, url("summary"));
  const add = page.getByRole("button", { name: "+ 시간대 추가" });
  await add.click();
  await save(page).click(); // 빈칸
  await page.waitForTimeout(1500);
  const blank = (await term()).slots as J[];
  console.log("[253 빈칸 저장]", await page.locator("dialog[open]").count(), JSON.stringify(await page.locator("#toasts").innerText()), JSON.stringify(blank.map((s) => [s.weekday, s.start_t, s.end_t])), JSON.stringify(await tt(page).allInnerTexts()));
  await shot(page, "253_빈칸저장");
  if (blank.length) { // 시각 없이도 들어가면 화면에서 지우고 이어 감
    await tt(page).getByRole("button", { name: /시간 고치기$/ }).click();
    await answer(page, "삭제"); await answer(page, "삭제"); await noDialog(page);
    await add.click();
  }
  await top(page).getByLabel(/^끝/).fill("12:00"); // 끝을 먼저
  await top(page).getByLabel(/^시작/).fill("13:00");
  await expect(top(page).getByRole("alert")).toContainText("끝 시각은 시작 시각보다 늦어야 합니다");
  await expect(save(page)).toBeDisabled();
  await top(page).getByLabel(/^시작/).fill("10:00");
  await top(page).getByLabel("요일").selectOption({ label: "토요일" });
  const q = await slow(page, "slotSave");
  await save(page).dblclick(); // 저장이 끝나기 전에 또 누름
  await page.keyboard.press("Escape"); // 닫으려 함 → 저장 중이라고 물음
  await expect(top(page)).toContainText("닫을까요?"); await shot(page, "253_저장중_닫기"); await answer(page, "기다리기");
  await noDialog(page);
  expect(q.sent.length, "두 번 눌러도 한 번 보냄").toBe(1);
  q.off();
  await fresh(page);
  await expect(tt(page)).toHaveCount(1);
  await expect(tt(page)).toContainText("토요일 10:00~12:00 (120분)");
  await expect(page.getByTestId("tt-periods").getByRole("table", { name: "토요일 수업 시각" })).toContainText("10:00~12:00");
  // 둘째 시간대 · 일요일
  for (const [w, a, b] of [["토요일", "13:00", "15:00"], ["일요일", "09:00", "11:00"]]) {
    await add.click();
    await top(page).getByLabel("요일").selectOption({ label: w });
    await top(page).getByLabel(/^시작/).fill(a); await top(page).getByLabel(/^끝/).fill(b);
    await save(page).click(); await noDialog(page);
  }
  await expect(page.getByTestId("tt-periods")).toContainText("쉬는 시간");
  // 칸 넣기(대수 · 갑, 이반은 물리 · 을)
  for (const [k, sub, st] of [["가상일반", "대수", "가상갑쌤"], ["가상이반", "물리", "가상을쌤"]]) {
    await page.getByRole("button", { name: `토 10:00 ${k} 칸 고치기` }).click();
    await top(page).getByLabel("선생님").selectOption({ label: st }); // 선생님을 먼저
    await top(page).getByLabel("과목").selectOption({ label: sub });
    await save(page).click(); await noDialog(page);
  }
  for (const w of [["토 13:00", "기하"], ["일 09:00", "대수"]]) {
    await page.getByRole("button", { name: `${w[0]} 가상일반 칸 고치기` }).click();
    await top(page).getByLabel("과목").selectOption({ label: w[1] });
    await save(page).click(); await noDialog(page);
  }
  // 고치기 → 새로 고침
  await page.getByRole("button", { name: /^토요일 13:00~15:00.* 시간 고치기$/ }).click();
  await top(page).getByLabel(/^끝/).fill("14:30");
  await save(page).click(); await noDialog(page);
  await fresh(page);
  await expect(tt(page).nth(1)).toContainText("토요일 13:00~14:30 (90분)");
  await expect(tt(page).nth(1), "시각만 바꿔도 칸은 그대로").toContainText("기하");
  await expect(page.getByTestId("tt-teachers")).toContainText("가상갑쌤");
  await shot(page, "253_요일별");
  // 삭제: 취소하면 그대로, 삭제하면 새로 고쳐도 없음
  await page.getByRole("button", { name: /^토요일 13:00~14:30.* 시간 고치기$/ }).click();
  await answer(page, "삭제");
  console.log("[255 물음]", JSON.stringify(await top(page).innerText()));
  await answer(page, "취소");
  await answer(page, "취소"); await noDialog(page);
  await expect(tt(page)).toHaveCount(3);
  await page.getByRole("button", { name: /^토요일 13:00~14:30.* 시간 고치기$/ }).click();
  await answer(page, "삭제"); await answer(page, "삭제"); await noDialog(page);
  await expect(tt(page)).toHaveCount(2);
  await fresh(page);
  await expect(tt(page)).toHaveCount(2);
  await expect(page.locator("table.g.tt")).not.toContainText("기하");
});

test("256 여러 주 한꺼번에: 빈칸 · 0주 · 가운데 휴강 → 이름과 날짜 · 진도 · 달력 · 주간 기록에 같은 주차 · 다시 눌러도 두 벌이 안 됨", async ({ page }) => {
  await openAs(page, OWNER, url("detail"));
  // 257 휴강 먼저: 둘째 주 토 · 일이 모두 휴강
  for (const [d, why] of [[plus(SAT, 7), "가상 연휴"], [plus(SAT, 8), "가상 연휴"]]) {
    await page.getByRole("button", { name: "+ 휴강 추가" }).click();
    await top(page).getByLabel("휴강 사유").fill(why); // 사유를 먼저
    await top(page).getByLabel("날짜").fill(d);
    await save(page).click(); await noDialog(page);
  }
  await expect(tt(page)).toHaveCount(2);
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }).click();
  const go = top(page).getByRole("button", { name: "복사해 만들기" });
  await go.click();
  await expect(top(page).getByRole("alert")).toContainText("모든 요일의 날짜를 고르세요");
  await top(page).getByLabel("일요일 날짜").fill(plus(SAT, 1));
  await top(page).getByLabel("토요일 날짜").fill(SAT);
  await top(page).getByLabel("몇 주").fill("0");
  await go.click();
  await expect(top(page).getByRole("alert")).toContainText("사이 정수로 넣어 주세요");
  await top(page).getByLabel("몇 주").fill("3");
  await expect(top(page).getByTestId("batch-plan")).toContainText("3주 가운데 2주 만듦");
  console.log("[256 미리 보기]", JSON.stringify(await top(page).getByTestId("batch-plan").innerText()));
  await shot(page, "256_만들기창");
  const q = await slow(page, "sessionsFromSlots");
  await go.dblclick();
  await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await fresh(page);
  await expect(tt(page)).toHaveCount(6); // 두 주 × 두 시간대 + 휴강 둘
  const ses = async () => ((await term()).sessions as J[]).filter((s) => s.kind === "class").map((s) => [s.on_date, s.week_label, s.start_t]);
  expect(await ses()).toEqual([[SAT, "1주차", "10:00"], [plus(SAT, 1), "1주차", "09:00"], [plus(SAT, 14), "2주차", "10:00"], [plus(SAT, 15), "2주차", "09:00"]]);
  await expect(tt(page).filter({ hasText: dm(plus(SAT, 14)) }).first()).toContainText("2주차");
  await expect(tt(page).filter({ hasText: "가상 연휴" })).toHaveCount(2);
  // 다시 누름: 같은 날짜면 새로 만들지 않음
  await page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }).click();
  await top(page).getByLabel("주차 이름").fill("1주차");
  await top(page).getByLabel("토요일 날짜").fill(SAT); await top(page).getByLabel("일요일 날짜").fill(plus(SAT, 1)); await top(page).getByLabel("몇 주").fill("3");
  await go.click(); await noDialog(page);
  await expect(page.locator("#toasts")).toContainText("새로 만든 회차 0개");
  expect((await ses()).length).toBe(4);
  // 다른 화면: 달력 · 진도 · 주간 기록
  await goto(page, url(`calendar/${SAT.slice(0, 7)}`));
  await expect(page.locator(`.cal-day[data-date="${SAT}"] .cal-s[data-kind=class]`).first()).toContainText("10:00");
  await goto(page, url("math"));
  await expect(page.locator(".content")).toContainText("1주차");
  await expect(page.locator(".content")).toContainText("2주차");
  await expect(page.locator(".content")).not.toContainText("3주차");
  await shot(page, "256_진도");
  await goto(page, url("week"));
  expect(await page.locator("select").allInnerTexts().then((x) => x.join(" ")), "주간 기록의 주차 고르기").toMatch(/1주차/);
  await back(page);
  await expect(page, "뒤로 가면 진도").toHaveURL(/\/math/);
});

test("257 · 258 회차: 날짜 없이 저장 · 같은 날 둘 · 휴강 고치기 → 칸 고치기(빠르게 이어) · 주차 이름 같이 바꾸기 · 선생님별 · 삭제", async ({ page }) => {
  await openAs(page, OWNER, url("detail"));
  const add = page.getByRole("button", { name: "+ 회차 추가" }), D = plus(SAT, 21), row = (d: string) => tt(page).filter({ hasText: dm(d) });
  await add.click();
  await save(page).click();
  await expect(page.locator("dialog[open]")).toHaveCount(1);
  await expect.poll(async () => `${await top(page).innerText()} ${await page.locator("#toasts, .net-band").allInnerTexts()}`).toMatch(/날짜/);
  console.log("[257 날짜 없이]", JSON.stringify(await page.locator("#toasts").innerText()), JSON.stringify(await top(page).innerText()));
  await top(page).getByLabel(/^끝/).fill("20:00"); await top(page).getByLabel(/^시작/).fill("18:00"); await top(page).getByLabel("주차").fill("3주차"); await top(page).getByLabel("날짜").fill(D);
  const q = await slow(page, "sessionSave");
  await save(page).dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await add.click(); // 같은 날 앞 시각
  await top(page).getByLabel("날짜").fill(D); await top(page).getByLabel(/^시작/).fill("10:00"); await top(page).getByLabel(/^끝/).fill("12:00"); await top(page).getByLabel("주차").fill("3주차");
  await save(page).click(); await noDialog(page);
  await fresh(page);
  await expect(row(D)).toHaveCount(2);
  await expect(row(D).first(), "늦게 넣어도 시각 차례").toContainText("10:00~12:00");
  // 칸: 두 칸을 저장이 끝나기 전에 이어서 — 첫 칸 저장 중에는 창이 남고, 닫히면 곧바로 다음 칸
  const cell = (t: string, k: string) => row(D).filter({ hasText: t }).getByRole("button", { name: new RegExp(`${k} 칸 고치기`) });
  const q2 = await slow(page, "sessionCellSave", 400);
  for (const [k, sub, st] of [["가상일반", "대수", "가상갑쌤"], ["가상이반", "물리", "가상갑쌤"]]) {
    await cell("10:00", k).click();
    await top(page).getByLabel("선생님").selectOption({ label: st }); await top(page).getByLabel("과목").selectOption({ label: sub });
    await save(page).click(); await noDialog(page);
  }
  q2.off();
  await cell("18:00", "가상일반").click();
  await top(page).getByLabel("과목").selectOption({ label: "기하" }); await top(page).getByLabel("메모").fill("가상 메모");
  await save(page).click(); await noDialog(page);
  await fresh(page);
  await expect(cell("10:00", "가상일반")).toContainText("대수 5회 (가상갑쌤)");
  await expect(cell("18:00", "가상일반")).toContainText("기하 1회 - 가상 메모");
  // 다른 화면: 선생님별 두 줄
  await goto(page, url(`byteacher/${S.staff.가상갑쌤}`));
  await expect(page.locator(".card", { has: page.getByRole("heading", { name: "가상갑쌤 수업" }) }).locator("tbody tr").filter({ hasText: dm(D) })).toHaveCount(2);
  await back(page);
  // 주차 이름: 이 회차만 · 같이
  const edit = (t: string) => row(D).filter({ hasText: t }).getByRole("button", { name: /날짜·시간 고치기/ });
  await edit("10:00").click();
  await top(page).getByLabel("주차").fill("보강주"); await save(page).click();
  await expect(top(page)).toContainText("같은 '3주차' 주차의 다른 회차 1개");
  await answer(page, "이 회차만"); await noDialog(page);
  await fresh(page);
  await expect(row(D).first()).toContainText("보강주"); await expect(row(D).nth(1)).toContainText("3주차");
  await edit("10:00").click(); await top(page).getByLabel("주차").fill("3주차"); await save(page).click(); await noDialog(page);
  await edit("18:00").click(); await top(page).getByLabel("주차").fill("4주차"); await save(page).click();
  await answer(page, "1개도 같이 바꾸기"); await noDialog(page);
  await fresh(page);
  await expect(row(D).first()).toContainText("4주차"); await expect(row(D).nth(1)).toContainText("4주차");
  // 날짜 옮기기: 칸도 따라감
  await edit("18:00").click(); await top(page).getByLabel("날짜").fill(plus(D, 1)); await save(page).click(); await noDialog(page);
  await fresh(page);
  await expect(row(plus(D, 1))).toContainText("기하 1회 - 가상 메모");
  await shot(page, "258_날짜별");
  // 휴강 고치기 · 삭제
  const H = plus(SAT, 7);
  await row(H).getByRole("button", { name: /날짜·시간 고치기/ }).click();
  await top(page).getByLabel("휴강 사유").fill("가상 휴원"); await save(page).click(); await noDialog(page);
  await goto(page, url(`calendar/${H.slice(0, 7)}`));
  await expect(page.locator(`.cal-day[data-date="${H}"] .cal-s[data-kind=holiday]`).first()).toContainText("가상 휴원");
  await back(page);
  for (const d of [H, plus(D, 1)]) {
    const n = await tt(page).count();
    await row(d).getByRole("button", { name: /날짜·시간 고치기/ }).click();
    await answer(page, "삭제"); await answer(page, "삭제"); await noDialog(page);
    await expect(tt(page)).toHaveCount(n - 1);
  }
  await fresh(page);
  await expect(row(H)).toHaveCount(0);
  await expect(row(plus(D, 1))).toHaveCount(0);
});

test("260 모의고사 해설 날: 다음 수업 날 → 손으로 정함 → 새로 고침 · 모의고사 일정에 같은 날 → 수업 없는 날 → 되돌리기", async ({ page }) => {
  const E = plus(SAT, 5), next = plus(SAT, 14), D = plus(SAT, 21); // 시험은 첫 주 뒤, 다음 수업은 둘째 주(가운데 주는 휴강)
  await seedTermMock((a, b) => call(a, b), { term_id: S.term, school_year: 2097, round: 1, date: E, mathMax: 40, sciMax: 30, rows: [{ student_id: S.stu.가상하나, m: 0, s: 30 }] });
  await openAs(page, OWNER, url("detail"));
  const btn = page.getByRole("button", { name: "모의고사 1회 해설 날 바꾸기" }), rowOf = (d: string) => tt(page).filter({ hasText: dm(d) }).filter({ has: btn });
  await expect(rowOf(next)).toHaveCount(1);
  await btn.click();
  await expect(top(page).getByRole("button", { name: "저장", exact: true })).toBeDisabled(); // 빈칸
  await top(page).getByLabel("해설 날").fill(D);
  const q = await slow(page, "termMockSave");
  await save(page).dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await fresh(page);
  await expect(rowOf(D)).toHaveCount(1); await expect(btn).toHaveCount(1);
  await goto(page, url("calendar/mock"));
  await expect(page.getByTestId("ov-mocks").locator("tbody tr")).toContainText(dm(D));
  await shot(page, "260_모의고사일정");
  await back(page);
  await btn.click(); // 수업 없는 날
  await top(page).getByLabel("해설 날").fill(plus(D, 2)); await save(page).click(); await noDialog(page);
  await expect(page.getByTestId("tt-review-off")).toContainText(dm(plus(D, 2)));
  await goto(page, url("calendar/mock"));
  await expect(page.getByTestId("ov-mocks").locator("tbody tr")).toContainText("수업 없음");
  await back(page);
  await btn.click();
  await answer(page, "다음 수업 날로 되돌리기"); await noDialog(page);
  await fresh(page);
  await expect(rowOf(next)).toHaveCount(1);
  await expect(page.getByTestId("tt-review-off")).toHaveCount(0);
});

test("251 달력 일정: 제목 빈칸 · 같은 날 같은 제목 둘 · 새로 고침 · 학부모 안내장에 제목만 → 고치기 → 삭제", async ({ page }) => {
  const E = plus(SAT, 4), E1 = plus(E, 1), cal = (d: string) => url(`calendar/${d.slice(0, 7)}`), chips = (d = E) => page.locator(`.cal-day[data-date="${d}"] [data-kind=event]`);
  await openAs(page, OWNER, cal(E));
  const add = page.getByRole("button", { name: "+ 일정 추가" });
  await add.click();
  await top(page).getByLabel("일정 날짜").fill(E);
  await save(page).click(); // 제목 빈칸
  await page.waitForTimeout(700);
  await shot(page, "251_제목빈칸");
  console.log("[251 제목 빈칸]", JSON.stringify(await top(page).innerText()), JSON.stringify(await page.locator("#toasts").innerText()), await top(page).locator("[aria-invalid=true]").count());
  await top(page).getByLabel("일정 메모").fill("가상 속메모"); // 메모를 먼저
  await top(page).getByLabel("일정 제목").fill("가상 캠프");
  const q = await slow(page, "eventSave");
  await save(page).dblclick(); await noDialog(page);
  expect(q.sent.length).toBe(1);
  q.off();
  await add.click(); // 같은 날 같은 제목 하나 더
  await top(page).getByLabel("일정 날짜").fill(E); await top(page).getByLabel("일정 제목").fill("가상 캠프"); await save(page).click(); await noDialog(page);
  await fresh(page);
  await expect(chips()).toHaveCount(2);
  await chips().first().click();
  console.log("[251 첫 일정]", await top(page).getByLabel("일정 메모").inputValue());
  await top(page).getByLabel("일정 제목").fill("가상 설명회"); await top(page).getByLabel("일정 날짜").fill(E1); await save(page).click(); await noDialog(page);
  await fresh(page);
  await expect(chips()).toHaveCount(1);
  await goto(page, cal(E1)); await expect(chips(E1)).toHaveText("가상 설명회"); // 옮긴 날이 다음 달일 수 있어(E 가 말일) 그 날의 달을 엶
  await shot(page, "251_달력");
  await goto(page, url("letter"));
  await expect(page.locator(".content")).toContainText("가상 설명회");
  await expect(page.locator(".content")).toContainText("가상 캠프");
  await expect(page.locator(".content")).not.toContainText("가상 속메모");
  await shot(page, "251_안내장");
  await back(page);
  await expect(chips(E1)).toHaveCount(1); // 뒤로 가면 보던 달 그대로
  for (const [d, t] of [[E, "가상 캠프"], [E1, "가상 설명회"]]) {
    await goto(page, cal(d));
    await chips(d).filter({ hasText: t }).click();
    await answer(page, "삭제");
    await expect(top(page)).toContainText(t);
    await answer(page, "삭제"); await noDialog(page);
    await expect(chips(d)).toHaveCount(0);
  }
  await fresh(page);
  await expect(page.locator("[data-kind=event]")).toHaveCount(0);
  expect((await term()).events).toEqual([]);
});
