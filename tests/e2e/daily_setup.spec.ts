// 일일보고 › 일일보고 설정 화면 시험(조각 D-5). 자료는 모두 지어낸 가상 자료. 영역은 이 시험 DB 에서만 켠다.
// 차례: 권한(관리만 목록·주소) → 시작 기준값 없음 → 일별의 안내에서 설정으로 → 시작 기준값 넣기 창 → 학생수 보정 넣기 창(지금 센 숫자·바뀌는 기간) →
//       기준값 칸 고치기(묻고, 취소하면 그대로) → 보정 삭제 → 진단비 기본 금액(새 줄에만) · 잘못된 값 → 비용 구분(더하기·이름 바꾸기·순서·빼기, 지난 줄은 그대로) →
//       유형 안내 글(일별 보고에 줄바꿈 그대로) → 그사이 다른 분이 바꿈(두 값 묻기) → 끊김(저장 안 됨 → 다시 보내기) →
//       PR #147 검수 낮음 1~3(삭제 충돌 · 내 저장 둘 · 기준값 끊김) → 마감한 달 풀기 → 바뀐 내역 → 두 너비 사진 → 앞 저장 끊김 + 뒤 저장 됨(12-15 확인 낮음 1) →
//       검수 중간 1(뒤 달 마감이면 앞 날짜의 학생수만 잠김 · 오지 않음은 됨 · 다시 마감 한 줄).
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { apiCall, type J, openAs, repCounts, shooter, token, widthsCheck } from "./daily_kit";
import { expectBad, resetDb } from "./fixtures";
import { logoutAsks, pressLogout } from "./leave_kit";
import { API } from "./urls";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const shot = shooter("daily_setup");
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const WS = "yonsei";
// 날짜는 지난 날(2026년 2~3월)로 고정. 시작 기준값 = 2026-02-27 끝, 학생수 보정 = 2026-03-09 끝
const BASE = "2026-02-27", FIX = "2026-03-09";
const call = (rq: APIRequestContext, action: string, body: J = {}, tk = S.owner): Promise<J> => apiCall(rq, action, body, tk, WS);
const SET = `/#/${WS}/daily/settings`;
const dayUrl = (d: string) => `/#/${WS}/daily/day?d=${d}`;
const dlg = (page: Page, name: string) => page.getByRole("dialog", { name });
const settings = async (rq: APIRequestContext): Promise<J> => (await call(rq, "dailySettingsGet", {}, S.ad));
const saved = (page: Page) => expect(page.locator(".savest")).toHaveText("저장됨");
/** 기준값 표의 줄(날짜 차례: 0 = 시작 기준값, 1 = 학생수 보정) */
const baseRow = (page: Page, i: number) => page.getByTestId("daily-base-row").nth(i);
const toasts = (page: Page) => page.locator("#toasts .toast");

test("켜기·계정 + 권한: 설정은 관리만 왼쪽 목록에 보이고, 입력·열람이 주소로 오면 까닭과 갈 곳", async ({ page, request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where area = 'daily' and workspace_id = '${WS}'`);
  const m = (role: string) => [{ workspace_id: WS, area: "daily", role, center_ids: null }];
  for (const [k, e, ms] of [["vw", "ds-vw@test.kr", m("viewer")], ["ed", "ds-ed@test.kr", m("editor")], ["ad", "ds-ad@test.kr", m("admin")]] as [string, string, J[]][]) {
    await token(request, e, `가상${k}`);
    await call(request, "userSave", { email: e, name: `가상${k}`, status: "approved", memberships: ms });
    S[k] = await token(request, e, `가상${k}`);
  }
  await openAs(page, "ds-ed@test.kr", SET);
  await expect(page.locator(".side").getByRole("link")).toHaveText(["일별 보고", "주별 보고", "월별 보고"]);
  await expect(page.getByText("‘일일보고 설정’은 관리 권한이 있어야 열 수 있습니다.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "‘일별 보고’ 화면으로 가기" })).toBeVisible();
  // 일별 보고의 '시작 기준값 없음' 안내: 입력 권한은 글만(누르는 곳 없음)
  await page.goto(dayUrl(FIX));
  await expect(page.getByText("시작 기준값이 아직 없습니다.", { exact: false })).toBeVisible();
  await expect(page.getByTestId("daily-go-setup")).toHaveCount(0);
});

test("시작 기준값 없음 → 일별 안내에서 설정으로 → 시작 기준값 넣기 창 → 일별 학생수가 나옴", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", dayUrl(FIX));
  await expect(page.locator(".side").getByRole("link")).toHaveText(["일별 보고", "주별 보고", "월별 보고", "일일보고 설정"]);
  await page.getByTestId("daily-go-setup").click();
  await expect(page.locator("h1.title")).toHaveText("일일보고 설정");
  await expect(page.getByTestId("daily-base-none")).toBeVisible();
  await expect(page.locator(".head .btn.pri")).toHaveText("시작 기준값 넣기");
  await widthsCheck(page, "일일보고 설정(기준값 없음)", "setup_empty", shot);
  await page.locator(".head .btn.pri").click();
  const d = dlg(page, "시작 기준값 넣기");
  await d.getByLabel("시작 기준값 날짜(그 날 끝)", { exact: true }).fill(BASE); // 날짜 칸 이름(항목 117 총괄 msg_841188919ae7)
  await d.getByRole("button", { name: "넣기" }).click();
  await expect(d.getByRole("alert")).toHaveText("정규·특강·별도 학생수를 0부터 9999까지 정수로 모두 넣으세요."); // 빈 칸이면 보내지 않음
  await d.getByLabel("정규 학생수").fill("100");
  await d.getByLabel("특강 학생수").fill("10");
  await d.getByLabel("별도 학생수").fill("5");
  await d.getByRole("button", { name: "넣기" }).click();
  await expect(d).toHaveCount(0);
  await saved(page);
  await expect(page.getByTestId("daily-base-row")).toHaveCount(1);
  await expect(page.getByTestId("daily-base-row").getByText("시작 기준값")).toBeVisible();
  const s = await settings(request);
  expect(s.baselines.map((b: J) => [b.day, b.regular, b.special, b.separate])).toEqual([[BASE, 100, 10, 5]]);
  // 가상 줄: 03-02 신규 정규 1 · 03-10 퇴원 정규 1 · 03-05 진단(지금 기본 진단비 20,000) · 03-05 비용(법인카드)
  await call(request, "dailyEntrySave", { day: "2026-03-02", values: { type: "new", course: "regular", student_name: "가상학생01", amount: 200000 } }, S.ed);
  await call(request, "dailyEntrySave", { day: "2026-03-10", values: { type: "quit", course: "regular", student_name: "가상학생02", amount: 100000 } }, S.ed);
  S.diag = (await call(request, "dailyEntrySave", { day: "2026-03-05", values: { type: "diag", student_name: "가상진단01" } }, S.ed)).row.id;
  await call(request, "dailyExpenseSave", { day: "2026-03-05", values: { method: "법인카드", amount: 30000, note: "가상 비품" } }, S.ed);
  await page.locator(".side").getByRole("link", { name: "일별 보고" }).click();
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await expect.poll(() => repCounts(page, "당일 학생수")).toEqual([101, 10, 5, 116]);
});

test("학생수 보정 넣기 창: 그 날 지금 센 학생수를 보여 미리 넣고, 바꾸면 바뀌는 기간·숫자를 알림 → 넣으면 그 날부터 새 기준", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  await expect(page.locator(".head .btn.pri")).toHaveText("+ 학생수 보정");
  await page.locator(".head .btn.pri").click();
  const d = dlg(page, "학생수 보정 넣기");
  await d.getByLabel("날짜(그 날 끝)").fill(FIX);
  await expect(d.getByTestId("daily-base-now")).toHaveText("지금 센 이 날 끝 학생수: 정규 101 · 특강 10 · 별도 5 (계 116)");
  await expect(d.getByLabel("정규 학생수")).toHaveValue("101");
  await expect(d.getByTestId("daily-base-effect")).toContainText("그대로입니다(숫자가 같음)");
  await d.getByLabel("정규 학생수").fill("103");
  await expect(d.getByTestId("daily-base-effect")).toHaveText("넣으면 2026-03-09 (월)부터 오늘까지(앞으로 넣는 날도)의 학생수가 계 2명 늘어납니다. 넣은 줄은 그대로입니다.");
  await d.getByLabel("까닭(고른 것)").fill("가상 출석부로 셈");
  await shot(page, "setup_fix_dialog");
  await d.getByRole("button", { name: "넣기" }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByTestId("daily-base-row")).toHaveCount(2);
  // 같은 날 다시: 창이 막음
  await page.locator(".head .btn.pri").click();
  await d.getByLabel("날짜(그 날 끝)").fill(FIX);
  await expect(d.getByRole("alert")).toHaveText("2026-03-09 (월) 기준값이 이미 있습니다. 목록에서 그 줄을 고치세요.");
  await expect(d.getByRole("button", { name: "넣기" })).toBeDisabled();
  await d.getByRole("button", { name: "취소" }).click();
  // 앞 날은 그대로, 그 날부터 새 기준
  expect((await call(request, "dailyDay", { day: "2026-03-08" }, S.vw)).report.cur.total).toBe(116);
  expect((await call(request, "dailyDay", { day: FIX }, S.vw)).report.cur).toEqual({ regular: 103, special: 10, separate: 5, total: 118 });
  expect((await call(request, "dailyDay", { day: "2026-03-10" }, S.vw)).report.cur.total).toBe(117);
});

test("기준값 칸 고치기: 숫자를 바꾸면 바뀌는 기간을 보여 묻고, 취소하면 칸·서버 모두 그대로 · 바꾸면 저장 · 보정 삭제도 묻고 되돌아감", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const row = baseRow(page, 1);
  const sp = row.getByLabel("2026-03-09 (월) 기준값 특강");
  await sp.fill("12");
  await sp.press("Tab");
  const q = dlg(page, "지난 날 학생수가 바뀝니다");
  await expect(q).toContainText("학생수 보정(정규 103 · 특강 10 · 별도 5 (계 118) → 정규 103 · 특강 12 · 별도 5 (계 120))을 바꾸면 2026-03-09 (월)부터 오늘까지(앞으로 넣는 날도)의 모든 일별·주별·월별 학생수가 함께 바뀝니다.");
  await q.getByRole("button", { name: "취소" }).click();
  await expect(sp).toHaveValue("10");
  expect((await settings(request)).baselines[1].special).toBe(10);
  await sp.fill("12");
  await sp.press("Tab");
  await q.getByRole("button", { name: "바꾸기" }).click();
  await saved(page);
  expect((await settings(request)).baselines[1].special).toBe(12);
  expect((await call(request, "dailyDay", { day: FIX }, S.vw)).report.cur.total).toBe(120);
  // 시작 기준값의 날짜를 앞으로: 다음 기준값(03-09) 전날까지만 바뀐다고 알림 → 취소
  const first = baseRow(page, 0).getByLabel("시작 기준값 날짜");
  await first.fill("2026-02-20");
  await first.press("Tab");
  await expect(q).toContainText("2026-02-20 (금)부터 2026-03-08 (일)까지(2026-03-09 (월) 기준값부터는 그대로)");
  await q.getByRole("button", { name: "취소" }).click();
  await expect(first).toHaveValue(BASE);
  // 까닭만 고치면 학생수가 안 바뀌므로 묻지 않고 저장
  const memo = baseRow(page, 1).getByLabel("2026-03-09 (월) 기준값 까닭");
  await memo.fill("가상 출석부로 다시 셈");
  await memo.press("Tab");
  await saved(page);
  await expect(q).toHaveCount(0);
  expect((await settings(request)).baselines[1].memo).toBe("가상 출석부로 다시 셈");
  // 시작 기준값은 삭제 단추가 없음, 보정은 묻고 삭제
  await expect(baseRow(page, 0).getByRole("button", { name: /삭제/ })).toHaveCount(0);
  await baseRow(page, 1).getByRole("button", { name: "2026-03-09 (월) 학생수 보정 삭제" }).click();
  const dq = dlg(page, "학생수 보정 삭제");
  await expect(dq).toContainText("2026-03-09 (월)부터 오늘까지(앞으로 넣는 날도)의 학생수를 앞 기준값부터 넣은 줄로 다시 셉니다.");
  await dq.getByRole("button", { name: "삭제" }).click();
  await expect(page.getByTestId("daily-base-row")).toHaveCount(1);
  expect((await call(request, "dailyDay", { day: FIX }, S.vw)).report.cur.total).toBe(116);
});

test("진단비 기본 금액: 새 진단 줄에만 쓰이고 이미 넣은 줄은 그대로 · 숫자가 아니면 저장하지 않고 그 칸에 까닭", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const fee = page.getByLabel("진단비 기본 금액");
  await expect(fee).toHaveValue("20,000");
  const ver0 = (await settings(request)).settings.ver;
  await fee.fill("2만");
  await fee.press("Tab");
  await expect(page.getByText("0부터 1,000,000까지 숫자(원 단위)로 넣으세요. 이 값은 아직 저장하지 않았습니다.")).toBeVisible();
  await expect(fee).toHaveValue("2만"); // 넣은 글은 칸에 그대로
  await expectBad(fee);
  expect((await settings(request)).settings.ver).toBe(ver0);
  // Tab 으로 옮겨 간 [설명]: 초점 테두리는 글자 폭만(칸 폭 전체를 둘러 빈 상자로 보이던 것)
  const tip = page.locator(".qtip>summary:focus");
  await expect(tip).toHaveText("설명");
  await expect(tip).toHaveCSS("outline-style", "solid");
  expect((await tip.boundingBox())!.width, "[설명] 폭 = 글자 폭").toBeLessThan(60);
  await fee.fill("25,000");
  await fee.press("Tab");
  await saved(page);
  await expect(fee).toHaveValue("25,000");
  expect((await settings(request)).settings.diag_fee).toBe(25000);
  // 이미 넣은 진단 줄(20,000)은 그대로, 새 진단 줄은 25,000
  const old = (await call(request, "dailyDay", { day: "2026-03-05" }, S.vw)).rows.find((e: J) => e.id === S.diag);
  expect(old.amount).toBe(20000);
  expect((await call(request, "dailyEntrySave", { day: "2026-03-06", values: { type: "diag", student_name: "가상진단02" } }, S.ed)).row.amount).toBe(25000);
  await page.goto(dayUrl("2026-03-06"));
  await expect(page.getByText("금액은 진단비(기본 25,000원)")).toBeVisible();
});

test("비용 구분 목록: 추가 · 이름 바꾸기 · 순서 · 빼기(묻고) — 이미 넣은 비용 줄의 구분은 그대로", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  await page.getByRole("button", { name: "+ 구분 추가" }).click();
  await page.getByLabel("새 비용 구분").fill("가상현금");
  await page.getByLabel("새 비용 구분").press("Tab");
  await saved(page);
  await expect(page.getByLabel("비용 구분 2")).toHaveValue("가상현금");
  await page.getByLabel("비용 구분 1").press("ArrowDown"); // 공용 입력 표: 화살표로 아래 칸
  await expect(page.getByLabel("비용 구분 2")).toBeFocused();
  await page.getByLabel("비용 구분 2").fill("가상 계좌이체");
  await page.getByLabel("비용 구분 2").press("Tab");
  await saved(page);
  await page.getByRole("button", { name: "가상 계좌이체 위로" }).click();
  await saved(page);
  expect((await settings(request)).settings.expense_methods).toEqual(["가상 계좌이체", "법인카드"]);
  // 이미 있는 이름으로 바꾸면 거절(보내지 않음)
  await page.getByLabel("비용 구분 1").fill("법인카드");
  await page.getByLabel("비용 구분 1").press("Tab");
  await expect(page.getByText("‘법인카드’는 이미 목록에 있습니다.")).toBeVisible();
  await expect(page.getByLabel("비용 구분 1")).toHaveValue("가상 계좌이체");
  // 빼기: 묻고 → 이미 넣은 03-05 비용 줄(법인카드)은 그대로 보이고 고를 수 있음
  await page.getByRole("button", { name: "법인카드 빼기" }).click();
  const q = dlg(page, "비용 구분 빼기");
  await expect(q).toContainText("이미 넣은 비용 줄의 구분은 그대로 남습니다");
  await q.getByRole("button", { name: "빼기" }).click();
  await saved(page);
  expect((await settings(request)).settings.expense_methods).toEqual(["가상 계좌이체"]);
  await expect(page.getByRole("button", { name: "가상 계좌이체 빼기" })).toBeDisabled(); // 하나는 남아야 함
  await page.goto(dayUrl("2026-03-05"));
  await expect(page.getByLabel("비용 1번째 줄 구분")).toHaveValue("법인카드");
  await expect(page.getByLabel("비용 1번째 줄 구분").locator("option")).toHaveText(["가상 계좌이체", "법인카드"]);
});

test("유형 안내 글: 설정에 적으면 일별 보고 '그날 줄' 위에 줄바꿈 그대로 · 비우면 사라짐", async ({ page }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const ta = page.getByLabel("유형 안내 글");
  await ta.fill("[정규] 가상 정규 수업\n[특강] 가상 문법특강\n진단은 유형을 고르지 않음");
  await ta.press("Tab");
  await saved(page);
  await page.locator(".side").getByRole("link", { name: "일별 보고" }).click();
  await expect(page.getByTestId("daily-typehelp")).toHaveText("[정규] 가상 정규 수업\n[특강] 가상 문법특강\n진단은 유형을 고르지 않음", { useInnerText: true });
  await page.locator(".side").getByRole("link", { name: "일일보고 설정" }).click();
  await page.getByLabel("유형 안내 글").fill("");
  await page.getByLabel("유형 안내 글").press("Tab");
  await saved(page);
  await page.locator(".side").getByRole("link", { name: "일별 보고" }).click();
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await expect(page.getByTestId("daily-typehelp")).toHaveCount(0);
});

// 누름 점검(항목 117) 작업공간 B 묶음 2 '새로 고침 다름': 설정 화면은 날짜를 읽지 않아, 거기서 새로 고치면 왼쪽 줄이 고른 날짜를 잃고 일별이 오늘로 열렸다
test("설정에서 새로 고쳐도 고른 날짜를 이어 감: 일별에서 고른 날 → 설정 → 새로 고침 → 왼쪽 '일별 보고'가 그 날로 열림", async ({ page }) => {
  await openAs(page, "ds-ad@test.kr", dayUrl(FIX));
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(FIX);
  const side = page.locator(".side"), dayLink = side.getByRole("link", { name: "일별 보고" });
  await side.getByRole("link", { name: "일일보고 설정" }).click();
  await expect(page.locator("h1.title")).toHaveText("일일보고 설정");
  await expect(dayLink).toHaveAttribute("href", new RegExp(`[?&]d=${FIX}$`));
  await page.reload();
  await expect(page.locator("h1.title")).toHaveText("일일보고 설정");
  await expect(dayLink).toHaveAttribute("href", new RegExp(`[?&]d=${FIX}$`));
  await expect(side.getByRole("link", { name: "월별 보고" })).toHaveAttribute("href", new RegExp(`[?&]d=${FIX}$`));
  await dayLink.click();
  await expect(page.locator("h1.title")).toHaveText("일별 보고");
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(FIX);
});

test("그사이 다른 분이 설정을 바꿈: 덮지 않고 두 값을 보여 묻기 · 끊김: 저장 안 됨 + 넣은 글은 칸에 그대로 → 눌러서 다시 보냄", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const s = await settings(request);
  await call(request, "dailySettingsSave", { ver: s.settings.ver, diag_fee: 30000 }, S.owner); // 다른 분(원장)이 먼저 30,000
  const fee = page.getByLabel("진단비 기본 금액");
  await fee.fill("22,000");
  await fee.press("Tab");
  const q = dlg(page, "다른 분이 먼저 바꿨습니다");
  await expect(q).toContainText("다른 분이 넣은 값: 30,000원내가 넣은 값: 22,000원");
  await q.getByRole("button", { name: "그대로 두기" }).click();
  await expect(fee).toHaveValue("30,000");
  expect((await settings(request)).settings.diag_fee).toBe(30000);
  // 취소한 뒤로는 새 값을 들고 있으므로, 다른 분이 한 번 더 바꾼 경우로 '내 값으로 바꾸기'
  await call(request, "dailySettingsSave", { ver: (await settings(request)).settings.ver, diag_fee: 31000 }, S.owner);
  await fee.fill("22,000");
  await fee.press("Tab");
  await expect(q).toContainText("다른 분이 넣은 값: 31,000원내가 넣은 값: 22,000원");
  await q.getByRole("button", { name: /^내 값.*으로 바꾸기$/ }).click();
  await saved(page);
  expect((await settings(request)).settings.diag_fee).toBe(22000);
  // 끊김
  await page.route("**/*", (r) => (r.request().postData()?.includes("dailySettingsSave") ? r.abort() : r.fallback()));
  await fee.fill("23,000");
  await fee.press("Tab");
  await expect(page.locator(".savest")).toHaveText("저장 안 됨");
  await expect(fee).toHaveValue("23,000");
  await page.unroute("**/*");
  await page.locator(".savest").click();
  await saved(page);
  expect((await settings(request)).settings.diag_fee).toBe(23000);
});

test("기준값 삭제가 그사이 바뀜에 걸리면(PR #147 검수 낮음 1): 새 값을 불러와 보이고 '저장됨'이 아님 · 다시 누르면 삭제됨", async ({ page, request }) => {
  const b = (await call(request, "dailyBaselineSave", { day: FIX, regular: 101, special: 10, separate: 5, memo: "가상 보정" }, S.ad)).baselines.find((x: J) => x.day === FIX);
  await openAs(page, "ds-ad@test.kr", SET);
  await expect(page.getByTestId("daily-base-row")).toHaveCount(2);
  await call(request, "dailyBaselineSave", { id: b.id, ver: b.ver, day: FIX, regular: 101, special: 10, separate: 5, memo: "가상 원장이 고침" }, S.owner); // 다른 분(원장)
  const del = async () => {
    await baseRow(page, 1).getByRole("button", { name: "2026-03-09 (월) 학생수 보정 삭제" }).click();
    await dlg(page, "학생수 보정 삭제").getByRole("button", { name: "삭제" }).click();
  };
  await del();
  await expect(toasts(page).filter({ hasText: "그사이 다른 분이 이 기준값을 바꿨습니다" })).toBeVisible();
  await expect(baseRow(page, 1).getByLabel("2026-03-09 (월) 기준값 까닭")).toHaveValue("가상 원장이 고침");
  await expect(page.locator(".savest")).toHaveCount(0);
  expect((await settings(request)).baselines).toHaveLength(2);
  await del();
  await saved(page);
  await expect(page.getByTestId("daily-base-row")).toHaveCount(1);
  expect((await settings(request)).baselines).toHaveLength(1);
});

test("다른 분이 먼저 삭제 · 추가 · 마감 풀기, 또는 답만 잃음(틀244): 목록을 새로 받아 그 화면에서 이어 할 수 있음", async ({ page, request }) => {
  const add = async (n = 101) => (await call(request, "dailyBaselineSave", { day: FIX, regular: n, special: 10, separate: 5, memo: "가상 보정" }, S.owner)).baselines.find((x: J) => x.day === FIX);
  const drop = (b: J) => call(request, "dailyBaselineDelete", { id: b.id, ver: b.ver }, S.owner);
  const rows = page.getByTestId("daily-base-row"), memo = () => baseRow(page, 1).getByLabel("2026-03-09 (월) 기준값 까닭");
  const fixes = async () => (await settings(request)).baselines.filter((x: J) => x.day === FIX).map((x: J) => x.regular);
  // 고치기: 줄이 이미 삭제됨 → 까닭과 쓴 글을 알리고 줄은 사라짐
  let b = await add(); await openAs(page, "ds-ad@test.kr", SET); await expect(rows).toHaveCount(2); await drop(b);
  await memo().fill("가상 쓰던 까닭"); await memo().press("Tab");
  await expect(toasts(page).filter({ hasText: "그사이 다른 분이 삭제한 기준값입니다. 목록을 다시 불러왔습니다. 쓴 값: 가상 쓰던 까닭" })).toBeVisible();
  await expect(rows).toHaveCount(1); await page.setViewportSize({ width: 1707, height: 897 }); await shot(page, "setup_gone"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "setup_gone_1280"); await page.setViewportSize({ width: 1707, height: 897 });
  // 삭제: 이미 삭제됨 → 하려던 대로 됐으므로 그대로 끝남
  b = await add(); await page.reload(); await expect(rows).toHaveCount(2); await drop(b);
  await baseRow(page, 1).getByRole("button", { name: "2026-03-09 (월) 학생수 보정 삭제" }).click(); await dlg(page, "학생수 보정 삭제").getByRole("button", { name: "삭제" }).click();
  await expect(toasts(page).filter({ hasText: "학생수 보정을 삭제했습니다." })).toBeVisible(); await expect(rows).toHaveCount(1);
  // 넣기: 그날 것을 다른 분이 먼저 넣음 → 그 줄이 목록에 보이고 창에도 까닭
  const d = dlg(page, "학생수 보정 넣기"), put = d.getByRole("button", { name: "넣기", exact: true });
  const fill = async (n: string) => { await page.locator(".head .btn.pri").click(); await d.getByLabel("학생수 보정 날짜(그 날 끝)").fill(FIX); await expect(d.getByTestId("daily-base-now")).toContainText("지금 센 이 날 끝 학생수"); await d.getByLabel("정규 학생수").fill(n); };
  await fill("77"); b = await add(); await put.click();
  await expect(d.getByRole("alert").filter({ hasText: "기준값이 이미 있습니다. 목록에서 그 줄을 고치세요. 목록을 다시 불러왔습니다." })).toBeVisible(); // 창이 열려 있으면 알림도 창 안에
  await expect(rows).toHaveCount(2); await expect(d.getByTestId("daily-base-dlg").getByRole("alert")).toHaveText("2026-03-09 (월) 기준값이 이미 있습니다. 목록에서 그 줄을 고치세요."); await page.setViewportSize({ width: 1707, height: 897 }); await shot(page, "setup_taken"); await page.setViewportSize({ width: 1280, height: 800 }); await shot(page, "setup_taken_1280"); await page.setViewportSize({ width: 1707, height: 897 }); expect(await fixes()).toEqual([101]);
  await d.getByRole("button", { name: "취소" }).click(); await drop(b); await page.reload(); await expect(rows).toHaveCount(1);
  // 넣기: 서버에는 들어갔는데 답만 잃음 → 다시 누르면 한 줄로 끝남
  let lost = 0; await page.route("**/*", async (r) => { if (r.request().postData()?.includes("dailyBaselineSave")) { await r.fetch(); lost++; return r.abort(); } return r.fallback(); });
  await fill("78"); await put.click(); await expect.poll(() => lost).toBe(1); await expect(page.locator(".savest")).toHaveText("저장 안 됨"); await page.unroute("**/*");
  await put.click(); await expect(d).toHaveCount(0); await saved(page); await expect(rows).toHaveCount(2); expect(await fixes()).toEqual([78]);
  await drop((await settings(request)).baselines.find((x: J) => x.day === FIX));
  // 마감 풀기: 다른 분이 먼저 품
  await call(request, "dailyMonthClose", { month: "2026-02" }, S.owner); await page.reload(); const closed = page.getByTestId("daily-closed-list");
  await expect(closed.getByRole("button", { name: "2026년 2월 마감 풀기" })).toBeVisible(); await call(request, "dailyMonthOpen", { month: "2026-02" }, S.owner);
  await closed.getByRole("button", { name: "2026년 2월 마감 풀기" }).click(); await dlg(page, "마감 풀기").getByRole("button", { name: "마감 풀기" }).click();
  await expect(toasts(page).filter({ hasText: "2026년 2월 마감을 풀었습니다." })).toBeVisible(); await expect(closed).toContainText("마감한 달이 없습니다.");
});

test("내 저장 둘이 겹쳐도(PR #147 검수 낮음 2): 차례로 보내 둘 다 저장 · '다른 분' 창이 뜨지 않음", async ({ page, request }) => {
  await call(request, "dailySettingsSave", { ver: (await settings(request)).settings.ver, expense_methods: ["가상A", "가상B"] }, S.ad);
  await openAs(page, "ds-ad@test.kr", SET);
  // 설정 저장을 1.5초 늦춤 → 첫 저장이 끝나기 전에 둘째 칸을 고침
  await page.route("**/*", async (r) => { if (r.request().postData()?.includes("dailySettingsSave")) await new Promise((f) => setTimeout(f, 1500)); await r.fallback(); });
  await page.getByLabel("비용 구분 1").fill("가상A2");
  await page.getByLabel("비용 구분 1").press("Tab");
  await page.getByLabel("비용 구분 2").fill("가상B2");
  await page.getByLabel("비용 구분 2").press("Tab");
  await saved(page);
  await expect(dlg(page, "다른 분이 먼저 바꿨습니다")).toHaveCount(0);
  expect((await settings(request)).settings.expense_methods).toEqual(["가상A2", "가상B2"]);
  await expect(page.getByLabel("비용 구분 1")).toHaveValue("가상A2");
  await expect(page.getByLabel("비용 구분 2")).toHaveValue("가상B2");
  await page.unroute("**/*");
});

test("기준값 저장이 끊기면(PR #147 검수 낮음 3): 넣은 값이 칸에 남고 '저장 안 됨'을 누르면 그 값으로 저장", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const sp = baseRow(page, 0).getByLabel("2026-02-27 (금) 기준값 특강");
  const sp0 = Number(await sp.inputValue());
  await page.route("**/*", (r) => (r.request().postData()?.includes("dailyBaselineSave") ? r.abort() : r.fallback()));
  await sp.fill(String(sp0 + 1));
  await sp.press("Tab");
  await dlg(page, "지난 날 학생수가 바뀝니다").getByRole("button", { name: "바꾸기" }).click();
  await expect(page.locator(".savest")).toHaveText("저장 안 됨");
  await expect(sp).toHaveValue(String(sp0 + 1));
  expect((await settings(request)).baselines[0].special).toBe(sp0);
  await page.unroute("**/*");
  await page.locator(".savest").click();
  await saved(page);
  await expect(sp).toHaveValue(String(sp0 + 1));
  expect((await settings(request)).baselines[0].special).toBe(sp0 + 1);
});

test("마감한 달: 목록 · 달을 누르면 월별 · 마감 풀기(묻고) · 바뀐 내역은 설정 것만", async ({ page, request }) => {
  await call(request, "dailyMonthClose", { month: "2026-02" }, S.ad);
  await openAs(page, "ds-ad@test.kr", SET);
  const list = page.getByTestId("daily-closed-list").locator("table.t"); // 공용 목록 표(정렬)
  await expect(list.locator("tbody tr")).toHaveCount(1);
  await expect(list.locator("tbody tr td").first()).toHaveText("2026년 2월");
  await expect(list.locator("tbody tr td").nth(1)).toHaveText("가상ad");
  await page.locator(".content").evaluate((el) => { el.scrollTop = 0; });
  await widthsCheck(page, "일일보고 설정", "setup", shot, "[data-testid=daily-closed-list]");
  await list.getByRole("button", { name: "2026년 2월 마감 풀기" }).click();
  await dlg(page, "마감 풀기").getByRole("button", { name: "마감 풀기" }).click();
  await saved(page);
  await expect(page.getByTestId("daily-closed-list").getByText("마감한 달이 없습니다.", { exact: false })).toBeVisible();
  expect((await settings(request)).closed).toEqual([]);
  // 바뀐 내역: 기준값·달 마감·설정만(넣은 줄·비용은 없음)
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const h = dlg(page, "바뀐 내역");
  await expect(h).toContainText("일일보고 설정");
  await expect(h).toContainText("기준값 · 2026-03-09");
  await expect(h).toContainText("진단비 기본 금액");
  await expect(h).toContainText("가상 계좌이체 · 법인카드"); // 목록 칸은 이어 붙여 보임
  await expect(h).not.toContainText("가상학생01");
  await shot(page, "setup_log");
});

test("앞 저장이 끊기고 뒤 저장이 되면(12-15 확인 검수 낮음 1): 머리는 '저장 안 됨' 그대로 · 끊긴 칸은 글이 남고 · 누르면 둘 다 서버에", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const s0 = (await settings(request)).settings;
  // 진단비 저장만 끊김 → 그다음 유형 안내 글 저장은 됨
  await page.route("**/*", (r) => (r.request().postData()?.includes("diag_fee") ? r.abort() : r.fallback()));
  const fee = page.getByLabel("진단비 기본 금액");
  await fee.fill("24,000");
  await fee.press("Tab");
  await expect(page.locator(".savest")).toHaveText("저장 안 됨");
  const help = page.getByLabel("유형 안내 글");
  await help.fill("가상 안내 낮음1");
  await help.press("Tab");
  await expect.poll(async () => (await settings(request)).settings.type_help).toBe("가상 안내 낮음1");
  await expect(page.locator(".savest")).toHaveText("저장 안 됨"); // 뒤 저장이 됐어도 앞에 끊긴 칸이 남아 있음
  await expect(fee).toHaveValue("24,000");
  expect((await settings(request)).settings.diag_fee).toBe(s0.diag_fee);
  await page.unroute("**/*");
  await page.locator(".savest").click();
  await saved(page);
  const s1 = (await settings(request)).settings;
  expect([s1.diag_fee, s1.type_help]).toEqual([24000, "가상 안내 낮음1"]);
  await call(request, "dailySettingsSave", { ver: s1.ver, diag_fee: s0.diag_fee, type_help: s0.type_help }, S.ad); // 되돌려 둠
});

test("뒤 달이 마감이면 앞 날짜의 학생수만 잠김(PR #147 검수 중간 1 · 12-15 확인 검수 중간 1): 꺼진 단추·칸은 누르기 전에 까닭, 숫자를 바꾸지 않는 일(오지 않음·진단·기록·기준값 까닭)은 됨 · 마감한 달 숫자 그대로 → 풀기 → '다시 마감' 한 줄 → 다시 마감", async ({ page, request }) => {
  const mar = async () => (await call(request, "dailyMonth", { day: "2026-03-10" }, S.vw)).report;
  // 2월 말일: 신규 줄 하나·가등록 하나(마감 전에)
  await call(request, "dailyEntrySave", { day: "2026-02-28", values: { type: "new", course: "regular", student_name: "가상학생52", amount: 100000 } }, S.ed);
  await call(request, "dailyEntrySave", { day: "2026-02-28", values: { type: "pre", course: "special", student_name: "가상학생53" } }, S.ed);
  await call(request, "dailyMonthClose", { month: "2026-03" }, S.ad);
  const M0 = await mar();
  // 서버 글 = 앞 문장 + 마감 푸는 곳(권한 표시). 화면 글은 같은 앞 문장 + 권한별 한마디 — 여기 화면은 모두 일일보고 관리 계정(항목 117 A1)
  const head = "2026년 3월이 마감돼 있어 그 앞 날짜의 학생수는 바꿀 수 없습니다(신규·재등록·퇴원·휴원 줄과 기준값).";
  const serverWhy = `${head} [월별 보고]나 [일일보고 설정]에서 2026년 3월 마감을 먼저 푸세요(일일보고 관리 권한).`;
  const why = `${head} [월별 보고]나 [일일보고 설정]에서 2026년 3월 마감을 먼저 푸세요.`;
  await expect(call(request, "dailyEntrySave", { day: "2026-02-28", values: { type: "new", course: "regular", student_name: "가상학생50", amount: 100000 } }, S.ed)).rejects.toThrow(serverWhy);
  // 설정: 시작 기준값(2월) 줄의 날짜·숫자가 잠기고 표 위에 까닭 — 까닭(메모) 칸은 고칠 수 있음
  await openAs(page, "ds-ad@test.kr", SET);
  await expect(page.getByTestId("daily-base-locked")).toHaveText(`2026-02-27 (금) 기준값은 지금 날짜·숫자를 고치거나 삭제할 수 없습니다(뒤에 마감한 달만 있는 줄은 까닭 칸을 고칠 수 있음). ${why}`);
  await expect(baseRow(page, 0).getByLabel("2026-02-27 (금) 기준값 특강")).toBeDisabled();
  await expect(baseRow(page, 0).getByLabel("시작 기준값 날짜")).toBeDisabled();
  const memo = baseRow(page, 0).getByLabel("2026-02-27 (금) 기준값 까닭");
  await expect(memo).toBeEnabled();
  await memo.fill("가상 까닭 고침");
  await memo.press("Tab");
  await saved(page);
  expect((await settings(request)).baselines[0].memo).toBe("가상 까닭 고침");
  await page.locator(".head .btn.pri").click();
  const d = dlg(page, "학생수 보정 넣기");
  await d.getByLabel("날짜(그 날 끝)").fill("2026-02-28");
  await expect(d.getByTestId("daily-base-dlg-lock")).toHaveText(why);
  await expect(d.getByRole("button", { name: "넣기" })).toBeDisabled();
  await shot(page, "setup_later_closed_dialog");
  await d.getByRole("button", { name: "취소" }).click();
  await dlg(page, "닫을까요?").getByRole("button", { name: "버리고 닫기" }).click(); // 날짜를 고친 창이라 [취소]도 먼저 묻는다(#156 창 규칙)
  await expect(d).toHaveCount(0);
  await shot(page, "setup_later_closed");
  // 일별(2월 28일): 고칠 수 있는 날 — 학생수를 바꾸는 칸·단추만 꺼지고 까닭은 위에 한 줄과 칸의 title
  await page.goto(dayUrl("2026-02-28"));
  await expect(page.getByTestId("daily-chain-lock")).toContainText(why);
  await expect(page.getByTestId("daily-lock")).toHaveCount(0);
  await expect(page.locator(".head").getByRole("button", { name: "+ 그날 줄" })).toBeVisible();
  const ty = page.getByLabel("1번째 줄 구분");
  await expect(ty).toHaveValue("new");
  await expect(ty.locator('option[value="re"]')).toBeEnabled(); // 신규 ↔ 재등록은 학생수 그대로
  for (const t of ["quit", "pause", "diag", "pre"]) await expect(ty.locator(`option[value="${t}"]`)).toBeDisabled();
  await expect(page.getByLabel("1번째 줄 유형")).toBeDisabled();
  await expect(page.getByLabel("1번째 줄 유형")).toHaveAttribute("title", why);
  await expect(page.getByRole("button", { name: "1번째 줄 삭제" })).toBeDisabled();
  // 가등록 줄(2째): 신규 등으로 바꾸는 구분은 꺼짐, 진단은 됨
  for (const t of ["new", "re", "quit", "pause"]) await expect(page.getByLabel("2번째 줄 구분").locator(`option[value="${t}"]`)).toBeDisabled();
  await expect(page.getByLabel("2번째 줄 구분").locator('option[value="diag"]')).toBeEnabled();
  await expect(page.getByLabel("1번째 줄 기록")).toBeEnabled();
  await page.getByLabel("1번째 줄 기록").fill("가상 기록 고침");
  await page.getByLabel("1번째 줄 기록").press("Tab");
  await expect(page.locator(".savest")).toHaveText(/저장됨/);
  // 등록 대기: '등록으로 바꾸기'는 꺼지고 까닭이 보임, '오지 않음'은 켜져 있고 됨 → 되돌리기
  await expect(page.getByTestId("daily-pre-why")).toHaveText(`‘등록으로 바꾸기’가 꺼져 있습니다. ${why} ‘오지 않음’은 됩니다.`);
  await expect(page.getByRole("button", { name: "가상학생53 등록으로 바꾸기" })).toBeDisabled();
  await shot(page, "day_later_closed");
  await page.getByRole("button", { name: "가상학생53 오지 않음" }).click();
  await dlg(page, "오지 않음").getByRole("button", { name: "오지 않음" }).click();
  await expect(page.getByRole("button", { name: "가상학생53 오지 않음" })).toHaveCount(0);
  await page.locator(".daily-undo").getByRole("button", { name: "되돌리기" }).click();
  await expect(page.getByRole("button", { name: "가상학생53 오지 않음" })).toBeVisible();
  // 붙여넣기: 신규 등이 섞이면 넣기를 끄고 까닭, 진단·가등록만이면 넣음
  await page.getByRole("button", { name: "엑셀에서 붙여넣기" }).click();
  const pd = dlg(page, "엑셀에서 붙여넣기");
  await pd.getByLabel("붙여 넣을 줄").fill("진단\t\t가상학생54\n신규\t정규\t가상학생55\t\t\t\t100000");
  await expect(pd.getByTestId("daily-paste-chain")).toContainText(why);
  await expect(pd.getByRole("button", { name: "넣기" })).toBeDisabled();
  await shot(page, "day_later_closed_paste");
  await pd.getByLabel("붙여 넣을 줄").fill("진단\t\t가상학생54");
  await expect(pd.getByTestId("daily-paste-chain")).toHaveCount(0);
  await pd.getByRole("button", { name: "넣기" }).click();
  await expect(pd).toHaveCount(0);
  await expect(page.getByLabel("3번째 줄 학생")).toHaveValue("가상학생54"); // 1째 신규 · 2째 가등록 · 3째 붙여 넣은 진단
  // 마감한 달(3월 10일)을 보는 중에도 '오지 않음'은 켜짐, '등록으로 바꾸기'는 꺼지고 까닭
  await page.goto(dayUrl("2026-03-10"));
  await expect(page.getByTestId("daily-lock")).toBeVisible();
  await expect(page.getByTestId("daily-pre-why")).toContainText("지금 보는 날짜(03-10 (화))의 달이 마감돼 있어 등록 줄을 만들 수 없습니다.");
  await expect(page.getByRole("button", { name: "가상학생53 등록으로 바꾸기" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "가상학생53 오지 않음" })).toBeEnabled();
  await shot(page, "day_closed_pending");
  // 월별(2월)도 같은 까닭 · 마감한 3월 숫자 그대로
  await page.goto(`/#/${WS}/daily/month?d=2026-02-28`);
  await expect(page.getByTestId("daily-later-closed")).toHaveText(why);
  expect(await mar()).toEqual(M0);
  // 풀기(창에 '다시 마감' 안내) → 앞 달(시작 기준값) 고침 → 마감을 푼 달의 월별·일별에 '다시 마감' 한 줄 → 일별에서 다시 마감
  await page.goto(SET);
  await page.getByTestId("daily-closed-list").getByRole("button", { name: "2026년 3월 마감 풀기" }).click();
  const od = dlg(page, "마감 풀기");
  await expect(od).toContainText("고친 뒤에는 다시 마감하세요");
  await expect(od).not.toContainText(".).");
  await od.getByRole("button", { name: "마감 풀기" }).click();
  await saved(page);
  await expect(page.getByTestId("daily-base-locked")).toHaveCount(0);
  const sp = baseRow(page, 0).getByLabel("2026-02-27 (금) 기준값 특강");
  const sp0 = Number(await sp.inputValue());
  await sp.fill(String(sp0 + 2));
  await sp.press("Tab");
  await dlg(page, "지난 날 학생수가 바뀝니다").getByRole("button", { name: "바꾸기" }).click();
  await saved(page);
  // 고치는 앞 달(2월) 화면에도 풀어 둔 달 한 줄 → [그 달로 가기](#147 두 번째 확인 검수 낮음 1)
  await page.goto(dayUrl("2026-02-27"));
  const rm = page.getByTestId("daily-reopened-months");
  await expect(rm).toHaveText(/^마감이 풀린 달: 2026년 3월\s*그 달로 가기$/);
  await shot(page, "day_reopened_months");
  await rm.getByRole("link", { name: "그 달로 가기" }).click();
  await expect(page).toHaveURL(/\/daily\/month\?d=2026-03-01$/);
  await expect(page.getByTestId("daily-reopened")).toBeVisible();
  await expect(page.getByTestId("daily-reopened-months").filter({ hasText: "2026년 3월" }), "보고 있는 달은 '이 달은 마감이 풀려 있습니다' 한 줄로").toHaveCount(0);
  // 주별 화면에도 같은 한 줄(#147 확인 검수 낮음 1)
  await page.goto(`/#/${WS}/daily/week?d=2026-02-25`);
  const rw = page.getByTestId("daily-reopened-months");
  await expect(rw).toContainText(/^마감이 풀린 달: (2026년 \d+월\s*그 달로 가기 · )*2026년 3월\s*그 달로 가기/); // 주별은 보고 있는 달을 빼지 않음(앞 시험이 푼 2월도 나옴)
  await shot(page, "week_reopened_months");
  await rw.locator("a[href$='d=2026-03-01']").click();
  await expect(page).toHaveURL(/\/daily\/month\?d=2026-03-01$/);
  await page.goto(`/#/${WS}/daily/month?d=2026-03-10`);
  await expect(page.getByTestId("daily-reopened")).toHaveText("이 달은 마감이 풀려 있습니다 — 고친 뒤 다시 마감");
  await shot(page, "month_reopened");
  await page.goto(dayUrl("2026-03-10"));
  const ro = page.getByTestId("daily-reopened");
  await expect(ro).toBeVisible();
  await shot(page, "day_reopened");
  await ro.getByRole("button", { name: "다시 마감" }).click();
  await dlg(page, "이 달 마감").getByRole("button", { name: "마감" }).click();
  await expect(page.getByTestId("daily-lock")).toBeVisible();
  await expect(page.getByTestId("daily-reopened")).toHaveCount(0);
  await page.goto(dayUrl("2026-02-27"));
  await expect(page.getByTestId("daily-chain-lock")).toBeVisible();
  await expect(page.getByTestId("daily-reopened-months").filter({ hasText: "2026년 3월" }), "다시 마감하면 앞 달 화면의 한 줄에서도 빠짐").toHaveCount(0);
  const M1 = await mar();
  expect([M1.prev.special, M1.cur.special, M1.cur.regular]).toEqual([M0.prev.special + 2, M0.cur.special + 2, M0.cur.regular]);
  await expect(call(request, "dailyEntrySave", { day: "2026-02-28", values: { type: "quit", course: "special", student_name: "가상학생51", amount: 0 } }, S.ed)).rejects.toThrow(serverWhy); // 서버 글(끝에 권한 한마디) — 화면 글(why)과 다름
  expect(await mar()).toEqual(M1);
});

test("저장을 보내는 도중 로그아웃하면 물음 → 머무르면 저장이 끝나고, 그 뒤에는 묻지 않고 로그아웃", async ({ page, request }) => {
  await openAs(page, "ds-ad@test.kr", SET);
  const fee = page.getByLabel("진단비 기본 금액");
  await expect(fee).not.toHaveValue("");
  let go = () => {}, sent = 0; const gate = new Promise<void>((ok) => { go = ok; });
  await page.route(API, async (r) => {
    if (!(r.request().postData() ?? "").includes('"action":"dailySettingsSave"')) return r.fallback();
    sent++; await gate; return r.fallback();
  });
  await fee.fill("31,000"); await fee.press("Tab");
  await expect.poll(() => sent).toBe(1);
  await logoutAsks(page, () => expect(fee).toHaveValue("31,000"), "stay");
  go();
  await saved(page);
  expect((await settings(request)).settings.diag_fee).toBe(31000);
  await pressLogout(page);
  await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
});
