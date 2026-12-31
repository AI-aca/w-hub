// 모의고사 걷기(12-22)에서 나온 고침 넷(총괄 결정 1·2·4·5)을 화면에서 확인(PC 1707). 자료는 모두 가상.
//   4: 새 시험 창의 '앞 차수 복사' — 같은 학년도에 앞 차수가 없으면 칸이 없고, 있으면 처음부터 켜짐
//   2: 학생 넣기 때 학년 채우기 — 시험 본 날의 학교 학년(명부 입학 연도 · 3월에 오름). 시행일이 없거나 입학 연도를 모르면 빈칸. 넣은 뒤 손으로 바꿈
//   1: 붙여넣기가 이미 값이 든 칸을 바꾸면 저장 전 확인 창(칸 수 · 학생 이름). [취소]는 아무것도 넣지 않음, 빈 칸만 채우면 창 없이 저장. [바뀐 내역]에서 붙여넣은 칸 되돌리기
//   5: 값이 하나도 없는 커트라인 줄은 성적표에 싣지 않음(설정 화면에는 그대로)
// 사진은 SHOTS_DIR 아래 mock_walk_fix/.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { gradeYear } from "../../web/src/shared/core/grade";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_walk_fix`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = any;
const S: J = {};
// 표는 이름 차례: 갑 · 병 · 을
const GAP = "가상고침갑", EUL = "가상고침을", BYEONG = "가상고침병", C1 = "달빛(지역)";
const EUL_ENTRY = gradeYear(); // 올해 중1 입학 → 오늘 기준 중1(공용 학년 셈과 같은 값을 시험도 계산)

async function token(rq: APIRequestContext, email: string): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(email)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const saved = (page: Page) => expect(page.locator("td.saving")).toHaveCount(0, { timeout: 15_000 });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name, exact: true });
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
async function shot(page: Page, name: string) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png` }); }
const sc = (page: Page, n: string, no: number) => page.getByLabel(`${n} 수학 ${no}번`, { exact: true });
async function paste(page: Page, at: string, text: string) {
  await sc(page, at, 1).click();
  await page.evaluate((t) => {
    const dt = new DataTransfer(); dt.setData("text/plain", t);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
});

test("준비: 가상 학생 셋(을만 명부 입학 연도)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.name === C1).id;
  S.gap = (await call(request, "studentSave", { name: GAP, center_id: cid })).id;
  S.eul = (await call(request, "studentSave", { name: EUL, center_id: cid, entry_year: EUL_ENTRY })).id;
  S.byeong = (await call(request, "studentSave", { name: BYEONG, center_id: cid })).id;
});

test("4 · 5 · 2 · 1: 복사 칸 기본 · 빈 컷 줄 숨김 · 학년 채우기 · 붙여넣기 확인 창 · 바뀐 내역 되돌리기", async ({ page, request }) => {
  test.setTimeout(240_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto("/#/weiz/mock");
  await idle(page);

  // 4-가. 첫 시험: 앞 차수가 없으니 복사 칸 없음
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).first().click();
  let cd = page.getByRole("dialog", { name: "새 시험 만들기" });
  await expect(cd.getByLabel("차수")).toHaveValue("1");
  await expect(cd.getByRole("checkbox"), "앞 차수가 없으면 복사 칸 없음").toHaveCount(0);
  await cd.getByLabel("시험 이름").fill("가상 고침 1차");
  await cd.getByRole("button", { name: "만들기" }).click();
  await expect(page).toHaveURL(/\/settings/);
  S.e1 = Number(page.url().match(/mock\/(\d+)\//)![1]);

  // 1차 문항(수학 2문항)·커트라인(값 없는 줄 + 값 있는 줄)·응시자 갑(학년 중3)·점수 — API 로
  let g = await call(request, "mockGet", { id: S.e1 });
  const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
  g = await call(request, "mockConfigSave", { id: S.e1, ver: g.exam.ver, revs: g.exam.revs, school_year: g.exam.school_year, round: 1, title: g.exam.title, date: null, conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it([["1", g.exam.areas.math[0], 10], ["2", g.exam.areas.math[0], 10]]), sci: [] },
    cutoffs: [{ name: "가상 빈줄학교", math: null, sci: null, grp: null }, { name: "가상 값줄학교", math: 10, sci: null, grp: null }] });
  g = await call(request, "mockTakerAdd", { id: S.e1, student_ids: [S.gap] });
  expect(g.takers[0].grade, "앞 차수 없음 · 입학 연도 없음 → 빈칸").toBe("");
  await call(request, "mockTakerSave", { id: S.e1, attempt_id: g.takers[0].id, ver: g.takers[0].ver, grade: "중3" });
  await call(request, "mockPaste", { id: S.e1, cells: g.items.math.map((x: J) => ({ attempt_id: g.takers[0].id, item_id: x.id, value: "8", from: null })) });

  // 5. 성적표: 값 없는 줄은 없고 값 있는 줄만 · 설정 화면에는 두 줄 그대로
  await page.goto(`/#/weiz/mock/${S.e1}/report`);
  await idle(page);
  await page.locator(".content tbody tr").filter({ hasText: GAP }).getByRole("button", { name: /보기/ }).click();
  const pv = page.getByRole("dialog").last();
  await expect(pv).toContainText("가상 값줄학교");
  await expect(pv, "값이 하나도 없는 커트라인 줄은 성적표에 없음").not.toContainText("가상 빈줄학교");
  await pv.getByText("학교별 합격 커트라인").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await shot(page, "01_성적표_빈컷줄_숨김");
  await pv.getByRole("button", { name: "닫기" }).click();
  await page.goto(`/#/weiz/mock/${S.e1}/settings`);
  await idle(page);
  await expect(page.getByLabel("커트라인 1 이름")).toHaveValue("가상 빈줄학교");
  await expect(page.getByLabel("커트라인 2 이름")).toHaveValue("가상 값줄학교");

  // 4-나. 2차: 같은 학년도에 1차가 있으니 복사 칸이 처음부터 켜짐
  await side(page, "시험 목록").click();
  await idle(page);
  await page.getByRole("button", { name: "+ 새 시험 만들기" }).first().click();
  cd = page.getByRole("dialog", { name: "새 시험 만들기" });
  await expect(cd.getByLabel("차수")).toHaveValue("2");
  await expect(cd.getByRole("checkbox"), "앞 차수가 있으면 복사 칸 켜짐").toBeChecked();
  await cd.getByLabel("시험 이름").fill("가상 고침 2차");
  await shot(page, "02_새시험_복사칸_켜짐");
  await cd.getByRole("button", { name: "만들기" }).click();
  await expect(page).toHaveURL(/\/settings/);
  S.e2 = Number(page.url().match(/mock\/(\d+)\//)![1]);
  await expect(page.getByLabel("수학 2번 배점"), "1차 문항 복사됨").toHaveValue("10");

  // 2. 학생 넣기: 을 = 시험 본 날의 학교 학년 · 갑(1차에 손으로 적은 중3) · 병 = 입학 연도를 몰라 빈칸
  await side(page, "성적 입력").click();
  await idle(page);
  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click();
  const ad = page.getByRole("dialog", { name: "학생 넣기" });
  // 시행일이 없으면 학년이 빈칸으로 들어간다고 알림 → 시행일을 넣고 다시 열면 알림이 없음
  await expect(ad.getByTestId("no-day")).toContainText("시행일이 없어 학년은 빈칸으로 들어갑니다");
  await shot(page, "03_학생넣기_시행일없음");
  sql(`update assess.assessments set date = '${EUL_ENTRY + 1}-02-28' where id = ${S.e2}`);
  await page.reload(); await idle(page);
  await page.getByRole("button", { name: "+ 학생 넣기" }).first().click();
  await expect(ad.getByRole("button", { name: "검색" })).toBeVisible();
  await expect(ad.getByTestId("no-day")).toHaveCount(0);
  await ad.getByLabel("이름 검색").fill("가상고침");
  await ad.getByRole("button", { name: "검색" }).click();
  await expect(ad.locator("label.item")).toHaveCount(3);
  await ad.getByText("모두 고르기").click();
  await ad.getByRole("button", { name: "3명 넣기" }).click();
  await expect(page.locator("table.mki tbody tr")).toHaveCount(3);
  const eulWant = "중1"; // 입학한 다음 해 2월 28일 = 아직 중1
  await expect(page.getByLabel(`${GAP} 학년`), "갑 = 입학 연도 모름 → 빈칸(1차 학년을 가져오지 않음)").toHaveValue("");
  await expect(page.getByLabel(`${EUL} 학년`), "을 = 시험 본 날의 학교 학년").toHaveValue(eulWant);
  await expect(page.getByLabel(`${BYEONG} 학년`), "병 = 빈칸").toHaveValue("");
  await shot(page, "03_학생넣기_학년채움");
  // 채운 학년은 손으로 바꿀 수 있음 → 새로 고쳐도 남음
  await page.getByLabel(`${GAP} 학년`).selectOption("중2");
  await saved(page);
  await expect(page.locator(".top, header").first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.reload(); await idle(page);
  await expect(page.getByLabel(`${GAP} 학년`)).toHaveValue("중2");
  await expect(page.getByLabel(`${EUL} 학년`)).toHaveValue(eulWant);

  // 1-가. 빈 칸만 채우는 붙여넣기(갑·병 두 줄): 창 없이 바로 저장
  await paste(page, GAP, "5\t5\n6\t6\n");
  await expect(page.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다(바뀐 칸 4)");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(sc(page, BYEONG, 2)).toHaveValue("6");
  // 1-나. 값이 든 칸을 바꾸는 붙여넣기 → 확인 창(3칸 · 갑, 병) → [취소] 하면 아무것도 안 바뀜
  await paste(page, GAP, "7\t9\n1\t6\n");
  const box = page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" });
  await expect(box).toContainText(`이미 값이 있는 3칸이 바뀝니다 — ${GAP}, ${BYEONG}. 계속할까요?`);
  await page.waitForTimeout(400);
  await shot(page, "04_붙여넣기_확인창");
  await box.getByRole("button", { name: "취소" }).click();
  await expect(box).toHaveCount(0);
  await expect(sc(page, GAP, 1)).toHaveValue("5");
  await page.reload(); await idle(page);
  await expect(sc(page, GAP, 1), "[취소] 뒤 서버 값 그대로").toHaveValue("5");
  await expect(sc(page, BYEONG, 1)).toHaveValue("6");
  // 1-다. 다시 붙여넣고 [계속] → 저장
  await paste(page, GAP, "7\t9\n1\t6\n");
  await page.getByRole("dialog", { name: "이미 값이 있는 칸을 바꿉니다" }).getByRole("button", { name: "계속" }).click();
  await expect(page.locator("#toasts")).toContainText("4칸을 붙여넣어 저장했습니다(바뀐 칸 3)");
  await page.reload(); await idle(page);
  await expect(sc(page, GAP, 1)).toHaveValue("7");
  await expect(sc(page, GAP, 2)).toHaveValue("9");
  await expect(sc(page, BYEONG, 1)).toHaveValue("1");

  // 1-라. [바뀐 내역]: 붙여넣어 바뀐 병 수학 1번(6 → 1)을 되돌리면 6
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const log = page.getByRole("table", { name: "바뀐 내역" });
  const line = log.locator("tbody tr").filter({ hasText: BYEONG }).filter({ hasText: "수학 1번" }).filter({ hasText: "6 → 1" });
  await expect(line).toHaveCount(1);
  await expect(line).toContainText("점수 붙여넣기");
  await shot(page, "05_바뀐내역_붙여넣기");
  await line.getByRole("button", { name: "되돌리기" }).click();
  await page.getByRole("dialog", { name: "칸 되돌리기" }).getByRole("button", { name: "되돌리기" }).click();
  await expect(page.locator("#toasts")).toContainText("되돌렸습니다.");
  await page.keyboard.press("Escape");
  await page.reload(); await idle(page);
  await expect(sc(page, BYEONG, 1), "되돌린 값").toHaveValue("6");
  await expect(sc(page, GAP, 1), "다른 칸은 그대로").toHaveValue("7");
});
