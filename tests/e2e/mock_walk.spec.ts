// 모의고사를 선생님이 하는 일 순서로 화면에서 끝까지(PC 1707) — 걸음마다 누른 수 · 새로 고쳐도 값이 남는지 · 계산이 손 계산과 같은지.
//   시험 만들기 → 문항·만점(배점)·영역·환산 설정 → 학생 넣기 → 점수 넣기(손 입력 · 엑셀 붙여넣기) → 종합성적 · 석차 · 환산
//   → 학생별 점수 변화 → 학교별 커트라인 설정 → 학생 화면의 모의고사 탭.
//   누른 수 = 단추·링크·탭·고르기 한 번(글자 넣기는 따로). 새로 고침 확인은 page.reload() 뒤 화면 값.
// 자료는 모두 가상(학생 가명 · 시험 DB 의 가명 센터). 모의고사 영역은 이 시험 DB 에만 켠다. 사진은 SHOTS_DIR 아래 mock_walk/.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";

test.describe.configure({ mode: "serial" });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string | number> = {};
// 가상 학생 넷(센터 1). 점수는 아래 손 계산 표와 같다.
const STU = ["가상모걸갑", "가상모걸을", "가상모걸병", "가상모걸정"];
const C1 = "달빛(지역)";

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`);
});

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); await l.press("Tab"); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; };
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 20_000 });
const saved = (page: Page) => expect(page.locator("td.saving, .saving")).toHaveCount(0, { timeout: 15_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name, exact: true });
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}" });
async function shot(page: Page, name: string, full = false) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); }

test("준비: 가상 학생 넷(센터 1) · 원장 계정", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cid = ((await call(request, "me")).centers as J[]).find((c) => c.name === C1)!.id;
  for (const n of STU) await call(request, "studentSave", { name: n, center_id: cid, school_name: "가상중학교" });
});

test("모의고사 걷기(1707)", async ({ page }) => {
  test.setTimeout(600_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await idle(page);

  // 1. 시험 만들기: 위 띠 [모의고사] → (시험 없음) [+ 새 시험 만들기] → 이름 → [만들기] → 모의고사 설정으로 감
  await press(top(page, "모의고사"));
  await expect(page.getByRole("heading", { name: "성적 입력" })).toBeVisible();
  await idle(page);
  await shot(page, "01_메뉴_첫화면");
  await press(page.getByRole("button", { name: "+ 새 시험 만들기" }).first());
  const cd = page.getByRole("dialog", { name: "새 시험 만들기" });
  await type(cd.getByLabel("시험 이름"), "가상 걷기 1차 모의고사");
  await shot(page, "02_새시험_창");
  await press(cd.getByRole("button", { name: "만들기" }));
  await expect(page).toHaveURL(/\/settings/);
  await idle(page);
  S.exam = Number(page.url().match(/mock\/(\d+)\//)![1]);
  await shot(page, "03_만든뒤_설정");
  done("1. 시험 만들기", "-", "만들면 바로 모의고사 설정으로 감");

  // 2. 문항·만점 설정: 시행일 · 영역 이름 · 수학 2문항(대수 10, 기하 10) · 과학 2문항(물리 15, 화학 15). 환산은 기본(1.2 · 2/3)
  await type(page.getByLabel("시행일"), "2026-12-20");
  await type(page.getByLabel("수학 영역"), "대수, 기하");
  await type(page.getByLabel("과학 영역"), "물리, 화학");
  await saved(page);
  const items = async (sb: string, rows: [string, number][]) => {
    const card = page.locator(".card").filter({ has: page.getByRole("heading", { name: `${sb} 문항` }) });
    for (let i = 0; i < rows.length; i++) { await press(card.getByRole("button", { name: "+ 문항" })); await expect(card.locator("tbody tr")).toHaveCount(i + 1); await saved(page); }
    for (const [i, [area, max]] of rows.entries()) {
      await pick(page.getByLabel(`${sb} ${i + 1}번 영역`), area); await saved(page);
      await type(page.getByLabel(`${sb} ${i + 1}번 배점`), String(max)); await saved(page);
    }
  };
  await items("수학", [["대수", 10], ["기하", 10]]);
  await items("과학", [["물리", 15], ["화학", 15]]);
  await expect(page.getByText("환산 만점: 수학 24 + 과학 20 = 44")).toBeVisible();
  await expect(page.getByTestId("full-odd"), "200 이 아니면 알림").toContainText("이 시험의 환산 만점은 44점입니다");
  await shot(page, "04_문항_만점", true);
  await page.reload(); await idle(page);
  await expect(page.getByLabel("시행일")).toHaveValue("2026-12-20");
  await expect(page.getByLabel("수학 2번 배점")).toHaveValue("10");
  await expect(page.getByLabel("과학 2번 영역")).toHaveValue("화학");
  await expect(page.getByText("환산 만점: 수학 24 + 과학 20 = 44")).toBeVisible();
  done("2. 문항·만점 설정", "남음(시행일·영역·배점·환산 만점)", "환산 만점 44 = 20×1.2 + 30×2/3 손 계산과 같음");

  // 3. 응시 학생 넣기: [성적 입력] → [+ 학생 넣기] → 이름으로 찾기 → 모두 고르기 → [4명 넣기]
  await press(side(page, "성적 입력"));
  await idle(page);
  await shot(page, "05_성적입력_빈");
  await press(page.getByRole("button", { name: "+ 학생 넣기" }).first());
  const ad = page.getByRole("dialog", { name: "학생 넣기" });
  await idle(page);
  await shot(page, "06_학생넣기_기본목록");
  const defaultEmpty = await ad.getByText("넣을 학생이 없습니다").count();
  await type(ad.getByLabel("이름 검색"), "가상모걸");
  await press(ad.getByRole("button", { name: "검색" }));
  await expect(ad.locator("label.item")).toHaveCount(4);
  await press(ad.getByText("모두 고르기"));
  await press(ad.getByRole("button", { name: "4명 넣기" }));
  await expect(page.locator("table.mki tbody tr")).toHaveCount(4);
  for (const n of STU.slice(0, 2)) { await pick(page.getByLabel(`${n} 학년`), "중2"); await saved(page); }
  done("3. 응시 학생 넣기", "-", defaultEmpty ? "기본 목록(영재·과학고·실전특강 학생)에 명부만 있는 학생은 안 보여 이름으로 찾아야 함" : "");

  // 4-1. 점수 손 입력(갑 · 을): 칸에 넣고 Tab
  const sc = (n: string, sb: string, no: number) => page.getByLabel(`${n} ${sb} ${no}번`, { exact: true });
  // 표는 이름 차례(갑 · 병 · 을 · 정)라 위 두 줄(갑 · 병)을 손으로, 아래 두 줄(을 · 정)을 붙여넣기로
  const hand: [string, (number | "")[]][] = [[STU[0], [10, 8, 15, 12]], [STU[2], [10, 10, 3, ""]]];
  await press(page.getByRole("tab", { name: "전체" }));
  await idle(page);
  for (const [n, v] of hand) {
    for (const [j, x] of v.entries()) await type(sc(n, j < 2 ? "수학" : "과학", (j % 2) + 1), String(x));
  }
  await saved(page);
  done("4-1. 점수 손 입력(2명 × 4칸)", "-");

  // 4-2. 엑셀 붙여넣기(을 · 정): 을 수학 1번 칸을 누르고 붙여넣기. 빈칸 = 미응시
  await press(sc(STU[1], "수학", 1));
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "6\t4\t9\t15\n0\t7\t\t\n");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await saved(page);
  await expect(page.locator("#toasts")).toContainText("8칸을 붙여넣어 저장했습니다");
  await expect(sc(STU[3], "수학", 2)).toHaveValue("7");
  await shot(page, "07_점수_입력뒤");
  await page.reload(); await idle(page);
  const want: Record<string, string[]> = { [STU[0]]: ["10", "8", "15", "12"], [STU[1]]: ["6", "4", "9", "15"], [STU[2]]: ["10", "10", "3", ""], [STU[3]]: ["0", "7", "", ""] };
  for (const [n, v] of Object.entries(want)) for (const [j, x] of v.entries()) await expect(sc(n, j < 2 ? "수학" : "과학", (j % 2) + 1), `${n} ${j}`).toHaveValue(x);
  await expect(page.getByLabel(`${STU[0]} 학년`)).toHaveValue("중2");
  done("4-2. 엑셀 붙여넣기(2명 × 4칸)", "남음(점수 16칸 · 빈칸 · 0점 · 학년)", "칸을 한 번 누르고 붙여넣기");

  // 5. 종합성적 · 석차 · 환산: 손 계산(환산 = 수학합×1.2 + 과학합×2/3)
  //   갑 18·27 → 21.6+18 = 39.6(1등) · 을 10·24 → 12+16 = 28.0(2) · 병 20·3 → 24+2 = 26.0(3) · 정 7·- → 8.4(4). 백분위 = 석차 ÷ 4
  await press(side(page, "종합성적"));
  await idle(page);
  const tt = page.getByRole("table", { name: "종합성적" });
  await expect(tt.locator("tbody tr")).toHaveCount(4);
  await shot(page, "08_종합성적");
  const hand5: Record<string, [string, string, string, string, string]> = {
    [STU[0]]: ["18.0", "27.0", "45.0", "39.6", "1"], [STU[1]]: ["10.0", "24.0", "34.0", "28.0", "2"],
    [STU[2]]: ["20.0", "3.0", "23.0", "26.0", "3"], [STU[3]]: ["7.0", "-", "7.0", "8.4", "4"],
  };
  const got5: Record<string, string[]> = {};
  for (const n of STU) {
    const cells = (await tt.locator("tbody tr").filter({ hasText: n }).locator("td").allInnerTexts()).map((x) => x.trim());
    const v = cells.slice(6); // 번호·이름·센터·학교·학년·반 뒤: 대수 3칸 · 기하 3칸 · 수학 합계 3칸 · 물리 3 · 화학 3 · 과학 합계 3 · 총점 3 · 환산 3
    got5[n] = [v[6], v[15], v[18], v[21], v[22]];
  }
  const pct = await Promise.all(STU.map(async (n) => (await tt.locator("tbody tr").filter({ hasText: n }).locator("td").last().innerText()).trim()));
  expect(got5, "종합성적 = 손 계산").toEqual(hand5);
  expect(pct, "환산 백분위 = 석차 ÷ 4").toEqual(["25.0%", "50.0%", "75.0%", "100.0%"]);
  done("5. 종합성적·석차·환산", "-", "수학합·과학합·총점·환산·석차·백분위가 손 계산과 같음(16칸 + 백분위 4칸)");

  // 6-0. 추이를 보려고 2차 시험: [시험 목록] → [+ 새 시험 만들기] → 1차 문항 복사 → [만들기] → [성적 입력] → 학생 넣기 → 4줄 붙여넣기
  //   2차 손 계산: 갑 16·24 → 19.2+16 = 35.2(2) · 병 10·12 → 12+8 = 20.0(4) · 을 19·30 → 22.8+20 = 42.8(1) · 정 14·18 → 16.8+12 = 28.8(3)
  await press(side(page, "시험 목록"));
  await idle(page);
  await shot(page, "09_시험목록");
  await press(page.getByRole("button", { name: "+ 새 시험 만들기" }).first());
  const cd2 = page.getByRole("dialog", { name: "새 시험 만들기" });
  await expect(cd2.getByLabel("차수")).toHaveValue("2");
  await type(cd2.getByLabel("시험 이름"), "가상 걷기 2차 모의고사");
  await expect(cd2.getByRole("checkbox"), "앞 차수 복사 칸은 처음부터 켜짐(총괄 결정 4)").toBeChecked();
  await press(cd2.getByRole("button", { name: "만들기" }));
  await expect(page).toHaveURL(/\/settings/);
  await idle(page);
  S.exam2 = Number(page.url().match(/mock\/(\d+)\//)![1]);
  await expect(page.getByLabel("과학 2번 배점")).toHaveValue("15");
  await press(side(page, "성적 입력"));
  await idle(page);
  await press(page.getByRole("button", { name: "+ 학생 넣기" }).first());
  await type(ad.getByLabel("이름 검색"), "가상모걸");
  await press(ad.getByRole("button", { name: "검색" }));
  await expect(ad.locator("label.item")).toHaveCount(4);
  await press(ad.getByText("모두 고르기"));
  await press(ad.getByRole("button", { name: "4명 넣기" }));
  await expect(page.locator("table.mki tbody tr")).toHaveCount(4);
  // 시행일 · 명부 입학 연도가 없어 모두 빈칸(1차에 적은 학년을 가져오지 않음, 원장님 결정 12-30) → 갑 · 을은 손으로 중2
  for (const n of STU.slice(0, 2)) { await expect(page.getByLabel(`${n} 학년`)).toHaveValue(""); await pick(page.getByLabel(`${n} 학년`), "중2"); await saved(page); }
  await expect(page.getByLabel(`${STU[2]} 학년`)).toHaveValue("");
  await press(page.getByRole("tab", { name: "전체" }));
  await press(sc(STU[0], "수학", 1));
  await page.evaluate(() => {
    const dt = new DataTransfer(); dt.setData("text/plain", "8\t8\t12\t12\n5\t5\t6\t6\n10\t9\t15\t15\n7\t7\t9\t9\n");
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await saved(page);
  await expect(page.locator("#toasts")).toContainText("16칸을 붙여넣어 저장했습니다");
  done("6-0. 2차 시험(복사) 만들고 점수 붙여넣기", "-", "앞 차수 복사 칸은 처음부터 켜짐 · 학년은 빈칸이라 손으로 중2");

  // 6. 학생별 점수 변화: [성적 추이] → 학생 탭(기본) → 첫 학생(갑) — 1차 39.6(1등) · 2차 35.2(2등)
  await press(side(page, "성적 추이"));
  await idle(page);
  const tr = page.getByRole("table", { name: "학생 성적 추이" });
  await expect(tr.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByLabel("학생", { exact: true })).toHaveValue(/.+/);
  const trow = async (r: number) => (await tr.locator("tbody tr").nth(r).locator("td").allInnerTexts()).map((x) => x.trim());
  // 갑을 이름으로 찾아 고름
  await type(page.getByLabel("학생 이름 검색"), STU[0]);
  await idle(page);
  const r1 = await trow(0), r2 = await trow(1);
  await shot(page, "10_성적추이_갑");
  expect([r1[0], r2[0]]).toEqual(["1차", "2차"]);
  expect(r1.join(" "), "1차 환산 39.6 · 1등").toMatch(/^1차 39\.6 1 \/ 4 25\.0%/);
  expect(r2.join(" "), "2차 환산 35.2 · 2등").toMatch(/^2차 35\.2 2 \/ 4 50\.0%/);
  done("6. 학생별 점수 변화", "-", "1차 39.6·1등 · 2차 35.2·2등(손 계산과 같음)");

  // 7. 학교별 커트라인: 2차 [모의고사 설정] → [+ 커트라인] → 이름 · 수학 20 · 과학 15 → 총점 35 → 새로 고침 → 성적표에 컷
  await press(page.getByRole("navigation", { name: "모의고사 화면" }).getByRole("link", { name: "모의고사 설정" }));
  await idle(page);
  const cut = page.getByRole("table", { name: "합격 커트라인" });
  await cut.scrollIntoViewIfNeeded();
  await shot(page, "11a_커트라인_처음");
  const n0 = await cut.locator("tbody tr").count();
  const names0 = await Promise.all(Array.from({ length: n0 }, (_, i) => page.getByLabel(`커트라인 ${i + 1} 이름`).inputValue()));
  console.log("CUT0", JSON.stringify(names0));
  await press(page.getByRole("button", { name: "+ 커트라인" }));
  await type(page.getByLabel("새 커트라인 줄 이름"), "가상과학고");
  await saved(page);
  const L = `커트라인 ${n0 + 1}`;
  await expect(page.getByLabel(`${L} 이름`)).toHaveValue("가상과학고");
  await type(page.getByLabel(`${L} 수학`), "20"); await saved(page);
  await type(page.getByLabel(`${L} 과학`), "15"); await saved(page);
  await expect(cut.locator("tbody tr").nth(n0).locator("td").nth(3)).toHaveText("35");
  await shot(page, "11_커트라인");
  await page.reload(); await idle(page);
  await expect(page.getByLabel(`${L} 과학`)).toHaveValue("15");
  done("7. 학교별 커트라인", "남음(이름·수학·과학, 총점 35)", "이름을 먼저 넣어야 줄이 저장됨(점수만 넣으면 저장 안 됨 — 줄 끝 '이름을 넣으면 저장')");

  // 7-1. 성적표에서 컷 확인(2차 · 갑)
  await press(side(page, "성적표"));
  await idle(page);
  await shot(page, "12_성적표");
  await press(page.locator(".content tbody tr").filter({ hasText: STU[0] }).getByRole("button", { name: /보기/ }));
  const pv = page.getByRole("dialog").last();
  await expect(pv).toContainText("가상과학고");
  await page.waitForTimeout(800);
  await shot(page, "13_성적표_보기");
  // 컷 백분위 손 계산: 2차 환산 35.2·20.0·42.8·28.8 중 35 보다 큰 것 2개 → (2+1)/4 = 75.0%
  const cutTxt = (await pv.locator("tr").filter({ hasText: "가상과학고" }).first().innerText()) + " / " + (await pv.locator("tr").filter({ hasText: "가상과학고" }).first().locator("xpath=following-sibling::tr[1]").innerText());
  console.log("CUTROW", cutTxt.replace(/\s+/g, " "));
  expect(cutTxt.replace(/\s+/g, " ")).toMatch(/20\.0 15\.0 35\.0/);
  expect(cutTxt.replace(/\s+/g, " ")).toContain("75.0%");
  await press(pv.getByRole("button", { name: "닫기" }));
  await expect(page.getByRole("dialog")).toHaveCount(0);
  done("7-1. 성적표에 컷", "-", "컷 점수 35.0 · 총점 컷 백분위 75.0%(손 계산 (2+1)÷4)");

  // 8. 학생 화면의 모의고사 탭: 위 띠 [학생] → 이름 찾기 → 학생 → [모의고사] 탭 — 1차·2차 두 줄, 손 계산과 같은 값
  await press(top(page, "학생"));
  await expect(page).toHaveURL(/#\/weiz\/students/);
  await idle(page);
  await shot(page, "14_학생목록");
  await type(page.getByPlaceholder(/이름/).first(), STU[0]);
  const stuLink = page.locator(".content table tbody tr").filter({ hasText: STU[0] }).getByRole("link").first();
  await expect(stuLink).toBeVisible();
  await press(stuLink);
  await expect(page).toHaveURL(/[0-9a-f]{8}-[0-9a-f]{4}/);
  await idle(page);
  await shot(page, "15a_학생화면");
  await press(page.getByRole("tab", { name: /^모의고사/ }));
  await expect(page).toHaveURL(/#\/weiz\/mock\/[0-9a-f]{8}-/);
  await idle(page);
  const card = page.getByTestId("stu-mock");
  await expect(card.locator("tbody tr")).toHaveCount(2);
  await shot(page, "15_학생_모의고사탭");
  const lines = (await card.locator("tbody tr").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  console.log("STUMOCK", JSON.stringify(lines));
  const l1 = lines.find((x) => x.includes("1차"))!, l2 = lines.find((x) => x.includes("2차"))!;
  expect(l1, "1차: 수학 18 · 과학 27 · 총점 45 · 환산 39.6 · 1/4 · 25%").toMatch(/18\.0 27\.0 45\.0 39\.6 1 \/ 4 25\.0%/);
  expect(l2, "2차: 16 · 24 · 40 · 35.2 · 2/4 · 50%").toMatch(/16\.0 24\.0 40\.0 35\.2 2 \/ 4 50\.0%/);
  await page.reload(); await idle(page);
  await expect(card.locator("tbody tr")).toHaveCount(2);
  done("8. 학생 화면 모의고사 탭", "남음(새로 고쳐도 같은 탭·두 줄)", "수학·과학·총점·환산·석차·백분위가 손 계산과 같음");
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
});
