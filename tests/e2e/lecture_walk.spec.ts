// 실전특강을 새 과정 하나부터 선생님이 하는 일 순서로 화면에서 끝까지(PC 1707) — 걸음마다 누른 수 · 새로 고쳐도 값이 남는지 · 손 계산 대조.
//   ① 만들기 ~ 시간표: 과정 · 학기 → 과목 · 반 → 학생 넣기 · 반편성(학년 · 지난 반 · 담임, 승급/유급 후보, 담임 돌려 맡기) → 요일별 시간표
//      → 학기 모의고사 잇기 → 여러 주 수업 한꺼번에 만들기(3주) → 날짜별 수업(모의고사 · 해설 칸, 휴강) → 요일별 시간표 아래(수업 시각 · 담당 강사 · 보통 주/모의고사 보는 주 · 운영 원칙)
//      → 수업 현황 요약(학기 계획 · 작년과 달라지는 점) · 달력 특별 일정.
//   누른 수 = 단추·링크·탭·고르기 한 번(글자 넣기는 따로). 새로 고침 확인은 page.reload() 뒤 화면 값.
// 준비(다른 메뉴에서 하는 일)만 서버 기능으로: 강사 둘(관리 메뉴) · 학생 명부 여섯(학생 메뉴) · 모의고사 한 회(모의고사 메뉴).
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터). 사진은 SHOTS_DIR 아래 lecture_walk/.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { gradeOf } from "../../web/src/shared/core/grade";
import { okIfAsked } from "./ask_ok";
import { readXlsx } from "../../web/src/shared/core/xlsx_read";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/lecture_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)"; // 시험 DB 의 가명 센터
const COURSE = "가상 걷기과정", TERM = "가상 1학기";
const T1 = "가상강사갑", T2 = "가상강사을";
// 학생 여섯: [이름, 반(0 = A, 1 = B), 대수, 기하, 조합]
const STU: [string, number, number, number, number][] = [
  ["가상특강일", 0, 30, 30, 30], ["가상특강이", 0, 25, 25, 20], ["가상특강삼", 0, 20, 20, 20],
  ["가상특강사", 1, 28, 28, 28], ["가상특강오", 1, 15, 15, 15], ["가상특강육", 1, 10, 10, 10],
];
const CLS = ["가상A반", "가상B반"];
const LOAD = { timeout: 20_000 };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string; ms: number } // ms = 그 걸음에 걸린 시간(3분 안 목표를 걸음마다 봄)
const steps: Step[] = [];
let clicks = 0, typed = 0, tStep = Date.now();
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const typeTab = async (l: Locator, v: string) => { typed++; await l.fill(v); await l.press("Tab"); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note, ms: Date.now() - tStep }); clicks = 0; typed = 0; tStep = Date.now(); writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.paper-org,.paper-f span:last-child{font-size:0 !important}.paper-org::after,.paper-f span:last-child::after{content:'작업공간 A';font-size:11px !important}" }); // 문서 머리 · 꼬리의 기관 이름(시험 DB 사본 값)도 가린다
async function shot(page: Page, name: string, full = false) { mkdirSync(OUT, { recursive: true }); await maskWs(page); await page.mouse.move(1, 1); await page.waitForTimeout(300); await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full }); }
const dlg = (page: Page) => page.locator("dialog[open]").last();
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "실전특강 화면" }).getByRole("link", { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).or(page.locator(".tabs a, .itabs a, nav a").filter({ hasText: new RegExp(`^${name}$`) })).first();
const card = (page: Page, h: string) => page.locator(".card", { has: page.getByRole("heading", { name: h, exact: true }) });
async function addIn(page: Page, h: string, fill: Record<string, string>, sel: Record<string, string | { label: string }> = {}) {
  await press(card(page, h).getByRole("button", { name: "+ 추가" }));
  for (const [k, v] of Object.entries(fill)) await type(dlg(page).getByLabel(k, { exact: true }), v);
  for (const [k, v] of Object.entries(sel)) await pick(dlg(page).getByLabel(k), v);
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
}

test.beforeAll(() => { resetDb(); mkdirSync(OUT, { recursive: true }); });

const STALL: string[] = []; // 걷다 만난 막힘(보고용)
test.afterAll(() => { if (STALL.length) writeFileSync(`${OUT}/stall.txt`, STALL.join("\n"), "utf8"); });
test("준비(다른 메뉴의 일): 실전특강 영역 · 선생님 둘 · 학생 명부 여섯 · 모의고사 한 회", async ({ request }) => {
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  for (const name of [T1, T2]) await call(request, "staffSave", { name, subjects: ["수학", "과학"] });
  for (const [name] of STU) await call(request, "studentSave", { name, center_id: S.cid, entry_year: 2025, school_name: "가상중학교" });
  S.mock = (await call(request, "mockCreate", { school_year: 2026, round: 1, title: "가상 걷기 모의" })).id;
  sql(`update assess.assessments set date = '2026-11-14' where id = ${S.mock}`);
  // 담임 돌려 맡기는 모의고사 시험 둘의 합계 석차로 나눈다(시험이 둘 이상이어야 단추가 보임) — 두 번째 시험(앞 해 끝 회)도 둔다
  S.mock0 = (await call(request, "mockCreate", { school_year: 2025, round: 9, title: "가상 앞 모의" })).id;
});

test("① 만들기 ~ 시간표(1707)", async ({ page, request }) => {
  test.setTimeout(900_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");

  // 1. 과정 · 학기 만들기: 위 띠 [실전특강] → (과정이 없으면 설정) → 과정 [+ 추가] → 학기 [+ 추가](이름 · 시작일 · 끝나는 날)
  await press(page.locator(".top .menu").getByRole("link", { name: "실전특강", exact: true }));
  await expect(page.getByRole("heading", { name: "실전특강 설정" })).toBeVisible(LOAD);
  await shot(page, "01_과정없음_설정");
  await addIn(page, "과정", { "이름": COURSE });
  await addIn(page, "학기", { "이름": TERM, "시작일": "2026-11-01", "끝나는 날": "2027-01-31" });
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible(LOAD);
  const m0 = await call(request, "classMeta");
  S.course = m0.courses.find((c: J) => c.name === COURSE).id;
  S.term = m0.terms.find((t: J) => t.name === TERM).id;
  done("1. 과정 · 학기 만들기", "-", "학기를 만들면 수업 현황으로 감");

  // 2. 과목 · 반: 왼쪽 [실전특강 설정] → 과목 둘(대수 수학 · 물리 과학) → 반 둘(담임 강사)
  await press(side(page, "실전특강 설정"));
  await addIn(page, "과목", { "이름": "대수" }, { "구분": "수학" });
  await addIn(page, "과목", { "이름": "물리" }, { "구분": "과학" });
  await addIn(page, "반", { "이름": CLS[0] }, { "반 담임": { label: T1 } });
  await addIn(page, "반", { "이름": CLS[1] }, { "반 담임": { label: T2 } });
  await page.reload();
  for (const t of ["대수", "물리", ...CLS]) await expect(page.locator(".main")).toContainText(t, LOAD);
  await shot(page, "02_설정_과목반", true);
  done("2. 과목 둘 · 반 둘", "남음");

  // 3. 학생 넣기: [학생·반편성] → [+ 학생 넣기] → 찾기 → 여섯 고르기 → [넣기]
  await press(side(page, "학생·반편성"));
  await press(page.getByRole("button", { name: "+ 학생 넣기" }));
  await type(dlg(page).getByLabel("학생 검색"), "가상특강");
  await press(dlg(page).getByRole("button", { name: "검색" }));
  await expect(dlg(page).locator("label.item")).toHaveCount(6, LOAD);
  for (const c of await dlg(page).locator("label.item input").all()) { clicks++; await c.check(); }
  await shot(page, "03_학생추가_창");
  await press(dlg(page).getByRole("button", { name: "넣기" }));
  const grid = page.getByRole("table", { name: "학생·반편성 표" });
  await expect(grid.locator("tbody tr")).toHaveCount(6, LOAD);
  done("3. 학생 여섯 넣기", "-");

  // 4. 반편성: 반 · 대수 · 기하 · 조합 → 합 · 반마다 승급/유급 후보(손 계산), 지난 반 · 담임 한 명
  for (const [n, k, a, g, c] of STU) {
    await pick(grid.getByLabel(`${n} 반`), { label: CLS[k] });
    await typeTab(grid.getByLabel(`${n} 대수`), String(a));
    await typeTab(grid.getByLabel(`${n} 기하`), String(g));
    await typeTab(grid.getByLabel(`${n} 조합`), String(c));
  }
  await typeTab(grid.getByLabel(`${STU[0][0]} 지난 반`), "가상W1");
  await pick(grid.getByLabel(`${STU[0][0]} 담임`), { label: T2 });
  await expect(page.locator("td.saving, .saving")).toHaveCount(0, LOAD);
  await page.reload();
  await expect(grid.locator("tbody tr")).toHaveCount(6, LOAD);
  // 학년 = 명부 입학 연도로 셈(공용 grade.ts)
  const gHd = (await grid.locator("thead tr").last().locator("th").allInnerTexts()).map((t) => t.trim()); // 칸 차례가 바뀌어도(센터 칸 등) 머리 이름으로 — 머리는 두 줄(위 줄 = 반편성 시험 점수 묶음)이라 아래 줄에서
  await expect(grid.locator("tbody tr", { hasText: STU[0][0] }).locator("td").nth(gHd.indexOf("학년"))).toHaveText(gradeOf(2025));
  await expect(grid.getByLabel(`${STU[0][0]} 지난 반`)).toHaveValue("가상W1");
  for (const [n, , a, g, c] of STU) {
    await expect(grid.getByLabel(`${n} 대수`)).toHaveValue(String(a));
    await expect(grid.locator("tbody tr", { hasText: n })).toContainText(String(a + g + c)); // 합 = 대수 + 기하 + 조합
  }
  // 손 계산: A반(첫 반) = 유급 후보만 — 합 낮은 둘(삼 60 · 이 70), B반(끝 반) = 승급 후보만 — 합 높은 둘(사 84 · 오 45)
  const cid = (await call(request, "classMeta")).classes.filter((x: J) => x.course_id === S.course).map((x: J) => x.id);
  const kpi = (i: number) => page.locator(`.kpi[data-cls="${cid[i]}"]`);
  await expect(kpi(0).locator("[data-promo=up]")).toHaveCount(0);
  await expect(kpi(0).locator("[data-promo=down]")).toHaveText(["↓ 유급 가상특강삼 총점 60", "↓ 유급 가상특강이 총점 70"]);
  await expect(kpi(1).locator("[data-promo=down]")).toHaveCount(0);
  await expect(kpi(1).locator("[data-promo=up]")).toHaveText(["↑ 승급 가상특강사 총점 84", "↑ 승급 가상특강오 총점 45"]);
  await shot(page, "04_반편성_후보", true);
  done("4. 반편성(반 · 점수 18칸 · 지난 반 · 담임)", "남음(반 · 점수 · 합 · 지난 반)", "승급/유급 후보 = 손 계산");

  // 5. 담임 돌려 맡기: [담임] 탭 → [담임 돌려 맡기] → 선생님 둘 맡기 → [미리보기] → [적용] → 덮어쓰기 확인
  await press(page.getByRole("tab", { name: "학생별 담임" }));
  await press(page.getByRole("button", { name: "담임 돌려 맡기" }));
  for (const t of [T1, T2]) { const c = dlg(page).getByLabel(`${t} 맡기`); if (!(await c.isChecked())) { clicks++; await c.check(); } }
  await press(dlg(page).getByRole("button", { name: "미리 보기" }));
  const pv = dlg(page).getByRole("table", { name: "돌려 맡기 미리 보기" });
  await expect(pv.locator("tbody tr")).toHaveCount(6);
  const preview = await pv.locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent?.trim()).join(" | ")));
  writeFileSync(`${OUT}/homeroom_preview.json`, JSON.stringify(preview, null, 1));
  await shot(page, "05_담임_미리보기");
  await press(dlg(page).getByRole("button", { name: "적용" }));
  const confirm = page.locator("dialog[open]").last();
  if (await confirm.filter({ hasText: "덮어쓰기" }).isVisible().catch(() => false)) await press(confirm.getByRole("button", { name: "적용" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  const homes = (await call(request, "rosterList", { course_id: S.course })).rows.map((r: J) => r.homeroom_staff_id);
  expect(homes.filter(Boolean)).toHaveLength(6);
  await page.reload();
  await expect(page.getByRole("group", { name: "선생님 고르기" })).toContainText("6", LOAD);
  await shot(page, "06_담임_적용뒤");
  done("5. 담임 돌려 맡기 → 미리보기 → 적용", "남음(6명 모두 담임)", `미리보기 ${preview.length}줄`);

  // 6. 요일별 시간표: [시간표] → [+ 시간대 추가] 토 10:00~12:00 · 13:00~15:00 → 칸마다 과목 · 강사
  await press(side(page, "시간표"));
  for (const [s, e] of [["10:00", "12:00"], ["13:00", "15:00"]]) {
    await press(page.getByRole("button", { name: "+ 시간대 추가" }));
    await pick(dlg(page).getByLabel("요일"), { label: "토요일" });
    await type(dlg(page).getByLabel("시작"), s);
    await type(dlg(page).getByLabel("끝"), e);
    await press(dlg(page).getByRole("button", { name: "저장" }));
    await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  }
  const cell = async (when: string, cls: string, sub: string, tch: string) => {
    await press(page.getByRole("button", { name: `토 ${when} ${cls} 칸 고치기` }));
    await pick(dlg(page).getByLabel("과목"), { label: sub });
    await pick(dlg(page).getByLabel("선생님"), { label: `${tch} (수학·과학)` }); // 선생님 이름 뒤에 맡는 과목
    await press(dlg(page).getByRole("button", { name: "저장" }));
    await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  };
  await cell("10:00", CLS[0], "대수", T1); await cell("10:00", CLS[1], "물리", T2);
  await cell("13:00", CLS[0], "물리", T2); await cell("13:00", CLS[1], "대수", T1);
  await page.reload();
  await expect(page.locator("table.tt tbody tr")).toHaveCount(2, LOAD);
  await expect(page.locator("table.tt tbody tr").first()).toContainText("대수");
  done("6. 요일별 시간표(시간대 둘 · 칸 넷)", "남음");

  // 7. 학기 모의고사 잇기: [실전특강 설정] → [평가·경보 기준] → 이을 모의고사 → [학기에 잇기]. 시험 날은 모의고사의 시행일 하나만 쓰고 여기서는 보기만(12-25 — 시행일은 준비에서 넣음: 2주차 토요일)
  await press(side(page, "실전특강 설정"));
  await press(page.getByRole("tab", { name: "평가·경보 기준" }).or(page.getByRole("link", { name: "평가·경보 기준", exact: true })).first());
  const mk = page.getByLabel("이을 모의고사");
  await pick(mk, (await mk.locator("option", { hasText: "가상 걷기 모의" }).getAttribute("value"))!);
  await expect(page.getByTestId("tm-date")).toContainText("2026-11-14");
  await press(page.getByRole("button", { name: "학기에 잇기" }));
  if (await okIfAsked(page, "학기에 잇기", "잇기")) clicks++; // 응시가 있는 모의고사를 이으면 묻는다(12-23)
  await expect(page.getByRole("table", { name: "학기 모의고사 표" })).toContainText("1회", LOAD);
  done("7. 학기 모의고사 잇기", "-");

  // 8. 여러 주 수업 한꺼번에 만들기: [시간표] → [여러 주 수업 한꺼번에 만들기] 한 번, 몇 주 = 3(1주차 11-07 · 2주차 11-14 · 3주차 11-21) → 날짜별 수업
  await press(side(page, "시간표"));
  await press(page.getByRole("button", { name: "여러 주 수업 한꺼번에 만들기" }));
  await type(dlg(page).getByLabel("토요일 날짜"), "2026-11-07");
  await type(dlg(page).getByLabel("몇 주"), "3");
  await expect(dlg(page).getByTestId("batch-plan")).toContainText("3주 만듦: 1주차 ~ 3주차");
  await press(dlg(page).getByRole("button", { name: "복사해 만들기" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  const rows = page.locator("table.tt tbody tr");
  await expect(rows.filter({ hasText: "11-21" })).toHaveCount(2, LOAD);
  await expect(rows).toHaveCount(6);
  done("8. 여러 주 수업 한꺼번에 만들기 3주", "-", "창 한 번에 세 주(몇 주 = 3)");

  // 9. 날짜별 수업: 모의고사 칸(11-14 마지막 회차 = 1회) · 해설 칸(그 뒤 첫 수업 = 1회 해설) · 휴강 추가
  const rowOf = (date: string, time: string) => rows.filter({ hasText: date }).filter({ hasText: time });
  await expect(rowOf("11-14", "13:00~15:00")).toContainText("1회", LOAD);
  await expect(rowOf("11-21", "10:00~12:00")).toContainText("1회 해설");
  await press(page.getByRole("button", { name: "+ 휴강 추가" }));
  await type(dlg(page).getByLabel("날짜"), "2026-11-28");
  await type(dlg(page).getByLabel("휴강 사유"), "가상 휴강");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await expect(page.locator("td.holnote")).toHaveText("가상 휴강", LOAD);
  await page.reload();
  await expect(page.locator("td.holnote")).toHaveText("가상 휴강", LOAD);
  await shot(page, "07_날짜별회차", true);
  done("9. 날짜별 수업 확인 · 휴강 추가", "남음(휴강)", "모의고사 · 해설 칸 = 손 계산");

  // 10. 요일별 시간표 아래(PR 339): 수업 시각 · 담당 강사(맡은 회차) · 보통 주/모의고사 보는 주 · 운영 원칙(쓰고 칸을 떠나면 저장)
  await press(page.getByRole("tab", { name: "요일별 시간표" }).or(page.getByRole("link", { name: "요일별 시간표", exact: true })).first());
  const per = page.getByTestId("tt-periods");
  for (const t of ["1교시", "10:00~12:00", "2교시", "13:00~15:00", "수업 합계", "240"]) await expect(per).toContainText(t, LOAD);
  // 손 계산: A반 대수 = 갑 3회(10시 × 3주) · 물리 = 을 3회
  const tea = page.getByTestId("tt-teachers");
  await expect(tea.locator("tr").filter({ hasText: CLS[0] })).toContainText(`${T1} · 수업 3번`);
  await expect(tea.locator("tr").filter({ hasText: CLS[0] })).toContainText(`${T2} · 수업 3번`);
  const wk = page.getByTestId("tt-weekkinds");
  await expect(wk).toContainText("보통 주 시간표 1주차 · 3주차");
  await expect(wk).toContainText("모의고사 보는 주 시간표 2주차");
  const rule = page.getByTestId("text-tt_rules").getByLabel("운영 원칙", { exact: true });
  await type(rule, "가상 운영 원칙: 결석은 다음 주에 보충");
  await press(per);
  await page.reload();
  await expect(page.getByTestId("text-tt_rules").getByLabel("운영 원칙", { exact: true })).toHaveValue("가상 운영 원칙: 결석은 다음 주에 보충", LOAD);
  await shot(page, "08_요일틀_아래", true);
  done("10. 요일별 시간표 아래 요약 · 운영 원칙", "남음(운영 원칙)", "담당 선생님 회차 · 보통 주/모의고사 보는 주 = 손 계산");

  // 11. 수업 현황(PR 343): 요약의 학기 계획 · 작년과 달라지는 점(저장) · 달력 특별 일정 추가
  await press(side(page, "수업 현황"));
  await expect(page.locator(".main")).toContainText("이번 학기 한눈에", LOAD);
  const plan = await page.locator(".main").innerText();
  writeFileSync(`${OUT}/overview_text.txt`, plan);
  const diff = page.getByLabel("작년과 달라지는 점", { exact: true });
  await type(diff, "가상: 올해는 모의고사 해설을 다음 주 첫 수업에");
  await press(page.locator(".main h1, .main .head").first());
  await page.reload();
  await expect(page.getByLabel("작년과 달라지는 점", { exact: true })).toHaveValue("가상: 올해는 모의고사 해설을 다음 주 첫 수업에", LOAD);
  await shot(page, "09_수업현황_요약", true);
  await press(page.getByRole("tab", { name: "달력" }).or(page.getByRole("link", { name: "달력", exact: true })).first());
  await press(page.getByRole("button", { name: "+ 일정 추가" }));
  const ed = page.getByRole("dialog", { name: "일정 추가" });
  await type(ed.getByLabel("일정 날짜", { exact: true }), "2026-11-15");
  await type(ed.getByLabel("일정 제목", { exact: true }), "가상 학부모 설명회");
  await shot(page, "10_달력_일정추가창");
  await press(ed.getByRole("button", { name: "저장", exact: true }));
  await expect(ed).toHaveCount(0, LOAD);
  // 달력은 오늘이 든 달부터 — 11월로 옮겨 봄
  const mon = page.getByLabel("달", { exact: true });
  if (await mon.count()) await pick(mon, "2026-11");
  const day = (d: string) => page.locator(`.cal-day[data-date="${d}"]`);
  await expect(day("2026-11-15").locator('[data-kind="event"]')).toHaveText("가상 학부모 설명회", LOAD);
  await expect(day("2026-11-14").locator('[data-kind="mock"]')).toHaveText("모의고사 1회");
  await page.reload();
  await expect(day("2026-11-15").locator('[data-kind="event"]')).toHaveText("가상 학부모 설명회", LOAD);
  await shot(page, "11_달력_11월", true);
  done("11. 수업 현황 요약(학기 계획 · 작년과 달라지는 점) · 달력 특별 일정", "남음(작년과 달라지는 점 · 일정)", "학기 계획 = 손 계산(기간 · 6회 · 휴강 1 · 모의 1 · 대수/물리 6시간 · 반 3명씩)");
});

test("② 진도 ~ 학부모 안내장(1707)", async ({ page, request }) => {
  test.setTimeout(900_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  // 인쇄 창 대신: 인쇄 직전 종이 글 · 종이 수를 남긴다(class_175a 와 같은 방식)
  await page.addInitScript(() => {
    const w = window as unknown as { print: () => void; __pp: { text: string; pages: number }[] };
    w.__pp = [];
    w.print = () => { const r = document.querySelector("#paper-print") as HTMLElement | null; w.__pp.push({ text: r?.innerText ?? "", pages: r?.querySelectorAll("section.paper").length ?? 0 }); };
  });
  const printed = () => page.evaluate(() => (window as unknown as { __pp: { text: string; pages: number }[] }).__pp);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await press(page.locator(".top .menu").getByRole("link", { name: "실전특강", exact: true }));
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible(LOAD);
  done("② 시작: [실전특강](고른 과정 · 학기 그대로)");

  // 12. 진도: [진도·계획] → 진도(수학) — 여러 주 수업 한꺼번에 만들기가 만든 1~3주차 줄 · 반 칸에 진도 글 → 물리로 바꿔 한 칸
  await press(side(page, "진도·계획"));
  for (const w of ["1주차", "2주차", "3주차"]) await expect(page.getByLabel(`${w} ${CLS[0]}`)).toBeVisible(LOAD);
  await type(page.getByLabel(`1주차 ${CLS[0]}`), "가상 대수 1단원 다항식");
  await typeTab(page.getByLabel(`1주차 ${CLS[1]}`), "가상 대수 1단원 다항식(B)");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  const subSel = page.getByLabel("보기 과목", { exact: true }), subOf = async (n: string) => await subSel.locator("option").filter({ hasText: n }).first().getAttribute("value") ?? "";
  await pick(subSel, await subOf("물리"));
  // PR 351(총괄 결정 12-22): 여러 주 수업 한꺼번에 만들기가 과학 진도 주차도 같은 이름으로 만든다(전에는 빈 표 → 손으로 [+ 주차 추가])
  for (const w of ["1주차", "2주차", "3주차"]) await expect(page.getByLabel(`${w} ${CLS[0]}`)).toBeVisible(LOAD);
  await expect(page.getByText("주차가 없습니다.")).toHaveCount(0);
  await shot(page, "12a_진도_과학_주차");
  await typeTab(page.getByLabel(`1주차 ${CLS[0]}`), "가상 물리 1단원 운동");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(page.getByLabel(`1주차 ${CLS[0]}`)).toHaveValue("가상 물리 1단원 운동", LOAD);
  await pick(subSel, await subOf("대수"));
  await expect(page.getByLabel(`1주차 ${CLS[0]}`)).toHaveValue("가상 대수 1단원 다항식", LOAD);
  await expect(page.getByLabel(`1주차 ${CLS[1]}`)).toHaveValue("가상 대수 1단원 다항식(B)");
  await shot(page, "12_진도_수학");
  done("12. 진도(수학 두 칸 · 과학 한 칸)", "남음(세 칸)", "수학 · 과학 1~3주차 줄 모두 여러 주 수업 한꺼번에 만들기가 만들어 둠(PR 351)");

  // 13. 수업 계획서: 보기 탭 [수업 계획서] → 대수 카드 글 칸 넷 → '다 씀' 칩
  await press(page.getByRole("tab", { name: "수업 계획서" }));
  const syl = page.getByRole("region", { name: "대수 수업 계획서" }).or(page.locator('section[aria-label="대수 수업 계획서"]')).first();
  await expect(syl).toBeVisible(LOAD);
  const SYLV: [string, string][] = [["목표", "가상 목표: 다항식 계산을 정확히"], ["내용", "가상 내용: 1~3주 다항식 · 인수분해"], ["정규 수업과 다른 점", "가상: 심화 문제 위주"], ["학부모 안내장에 나갈 한 줄", "가상 요약: 다항식 심화"]];
  for (const [k, v] of SYLV) await typeTab(syl.getByLabel(k, { exact: true }), v);
  await expect(syl.locator(".chip")).toHaveText("다 씀", LOAD);
  await page.reload();
  for (const [k, v] of SYLV) await expect(page.locator('section[aria-label="대수 수업 계획서"]').getByLabel(k, { exact: true })).toHaveValue(v, LOAD);
  await shot(page, "13_수업계획서");
  done("13. 수업 계획서(대수 글 칸 넷)", "남음(넷 · 다 씀)");

  // 14. 학부모 안내장: 보기 탭 [학부모 안내장] → '(아직 넣지 않음) 설정에서 넣기' → 설정 손글 셋 → 돌아와 받는 분 · 인쇄
  await press(page.getByRole("tab", { name: "학부모 안내장" }));
  const letter = page.getByRole("article", { name: "학부모 안내장" }).or(page.locator('article[aria-label="학부모 안내장"]')).first();
  await expect(letter).toContainText("대수 가상 요약: 다항식 심화", LOAD); // 과목별 수업 계획 = 계획서의 안내장 요약
  await expect(letter).toContainText(`${CLS[0]} 3명`); // 반 배정 안내
  await press(letter.getByRole("link", { name: "설정에서 넣기" }).first());
  const LT: [string, string][] = [["운영 개요", "가상 운영 개요: 토요일 두 교시"], ["학생 관리 원칙", "가상 원칙: 결석 시 보충"], ["안내 사항", "가상 안내: 주차장 없음"]];
  for (const [k, v] of LT) await typeTab(page.getByLabel(k, { exact: true }), v);
  // PR 350: 설정 머리에 '저장됨'
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await shot(page, "14a_설정_안내장글_저장표시");
  const st14 = await page.locator(".hsave .savest").innerText();
  await page.reload();
  for (const [k, v] of LT) await expect(page.getByLabel(k, { exact: true })).toHaveValue(v, LOAD);
  await page.goBack();
  await expect(letter).toContainText("가상 운영 개요: 토요일 두 교시", LOAD);
  const to = page.locator(".head .cond").getByLabel("받는 분", { exact: true });
  await expect(to.locator("option")).toHaveCount(7, LOAD); // 공용 + 수강생 여섯(통합)
  await pick(to, { label: STU[0][0] });
  await expect(page.getByTestId("letter-to")).toHaveText(`${STU[0][0]} 학생 학부모님께 — ${CLS[0]}에 배정되었습니다.`);
  await shot(page, "14_안내장_받는분", true);
  await press(page.getByRole("button", { name: "인쇄·PDF", exact: true }));
  // 대수만 요약을 썼다 → 나머지 과목 요약이 비었다고 묻고, 그대로 인쇄하면 그 칸은 종이에 없음
  await press(page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }));
  await expect.poll(async () => (await printed()).length, LOAD).toBe(1);
  const p1 = (await printed())[0];
  expect([p1.pages, p1.text.includes(`${STU[0][0]} 학생 학부모님께`), p1.text.includes("가상 안내: 주차장 없음"), p1.text.includes("설정에서 넣기")]).toEqual([1, true, true, false]);
  // 반을 A반으로 → 반 전체 인쇄(3명 → 3장)
  await pick(page.locator(".head .cond").getByLabel("반", { exact: true }), { label: CLS[0] });
  await press(page.getByRole("button", { name: /^반 전체 인쇄/ }));
  await press(page.getByRole("dialog", { name: "빈 칸이 있는 안내장" }).getByRole("button", { name: "그대로 인쇄" }));
  await expect.poll(async () => (await printed()).length, LOAD).toBe(2);
  const p2 = (await printed())[1];
  expect([p2.pages, ...STU.filter(([, k]) => k === 0).map(([n]) => p2.text.includes(`${n} 학생 학부모님께`)), p2.text.includes(STU[3][0])]).toEqual([3, true, true, true, false]);
  done("14. 학부모 안내장(손글 셋 · 받는 분 · 한 장 인쇄 · 반 전체 인쇄)", "남음(손글 셋)", `인쇄 종이 수 = 1장 · A반 3명 3장. 설정 머리 저장 표시: ${st14}`);

  // 15. 발송 기록: 탭 [안내장 발송 기록] → 한 학생 보낸 날 · 메모 → 새로 고침
  await press(page.getByRole("tab", { name: "안내장 보낸 날 적기" }));
  await typeTab(page.getByLabel(`${STU[0][0]} 보낸 날`), "2026-11-02");
  await typeTab(page.getByLabel(`${STU[0][0]} 메모`), "가상 문자 보냄");
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(page.getByLabel(`${STU[0][0]} 보낸 날`)).toHaveValue("2026-11-02", LOAD);
  await expect(page.getByLabel(`${STU[0][0]} 메모`)).toHaveValue("가상 문자 보냄");
  await shot(page, "15_안내장_발송기록");
  done("15. 안내장 발송 기록", "남음(보낸 날 · 메모)");
});

// ③ 기록 ~ 리포트: A반 대수 주간 기록(한 주 두 회차 · 엑셀 붙여넣기) → 평가 반 명단 · 관리 대상 · 엑셀 → 학생 리포트 → 특이사항 · 요청.
// 손 계산(아래 hand): 항목 점수 = 새 과정 기본 방식(구성 정리 문서, 항목 186: 출결 100−5×결석 수업−2×지각 수업 · 교재 100−5×미지참 수업 · 태도 100−3×지적 횟수 · 과제 A100 B60 C20 D0 평균
//   · 적극성 발표 1회 5점, 최대 100 · 테스트 = 넣은 위클리테스트 평균) · 모의 몫 = 그 과목 원점수 ÷ 만점 × 100 · 과목 종합 = 비율 합 − 노트 미흡 1회 2점(빈 과제 · 테스트 · 모의는 빼고 남은 비율로) · 최종 = 수학 60 : 과학 40.
type Rec = { att?: string; book?: boolean; beh?: number; hw?: string; act?: number; test?: number; nt?: number };
// A반 학생 셋의 대수 기록: w1 · w2a(11-14 토) · w2b(11-18 수 — 같은 2주차 두 번째 회차) · w3(엑셀 붙여넣기 과제만)
const REC: Record<string, { w1: Rec; w2a: Rec; w2b: Rec; w3: Rec }> = {
  가상특강일: { w1: { att: "출석", beh: 1, hw: "A", act: 2, test: 80 }, w2a: { att: "출석", beh: 0, hw: "B", act: 1, test: 90, nt: 1 }, w2b: { att: "지각", beh: 2 }, w3: { hw: "C" } },
  가상특강이: { w1: { att: "지각", book: true, beh: 0, hw: "B", act: 21, test: 60 }, w2a: { att: "출석", beh: 2, hw: "A" }, w2b: { att: "출석", beh: 1, nt: 2 }, w3: { hw: "A" } },
  가상특강삼: { w1: { att: "결석" }, w2a: { att: "지각", beh: 1, hw: "C" }, w2b: { att: "결석" }, w3: { hw: "B" } }, // 위클리테스트를 안 봄 → 테스트 몫을 빼고 셈
};
// 모의고사 메뉴 점수: [대수, 기하 | 물리, 화학] (만점 50 · 50 | 60 · 60). 가상특강육은 응시 안 함
const MOCK: Record<string, [number, number, number, number]> = {
  가상특강일: [40, 35, 45, 30], 가상특강이: [30, 30, 30, 30], 가상특강삼: [20, 25, 24, 36], 가상특강사: [50, 50, 60, 60], 가상특강오: [10, 10, 12, 12],
};
const PT: Record<string, number> = { A: 100, B: 60, C: 20, D: 0 };
const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
function hand(name: string, W: Record<string, number>, CW: Record<string, number>) {
  const m = MOCK[name];
  const mock = m ? ((m[0] + m[1]) / 100 * 120 + (m[2] + m[3]) / 120 * 80) / 2 : 0;
  // 빈 항목(null)은 빼고 남은 비율로
  const tot = (v: Record<string, number | null>, nt = 0) => { const on = Object.keys(W).filter((k) => v[k] != null); return on.reduce((a, k) => a + v[k]! * W[k], 0) / on.reduce((a, k) => a + W[k], 0) - 2 * nt; };
  const mAlg = m ? m[0] / 50 * 100 : null, mPhy = m ? m[2] / 60 * 100 : null;
  const r = REC[name];
  let alg: Record<string, number | null>, nt = 0;
  if (!r) alg = { att: 100, book: 100, beh: 100, hw: null, act: 0, test: null, mock: mAlg };
  else {
    const all = [r.w1, r.w2a, r.w2b, r.w3];
    nt = all.reduce((a, x) => a + (x.nt ?? 0), 0);
    alg = {
      att: 100 - 5 * all.filter((x) => x.att === "결석").length - 2 * all.filter((x) => x.att === "지각").length,
      book: 100 - 5 * all.filter((x) => x.book).length,
      beh: Math.max(0, 100 - 3 * all.reduce((a, x) => a + (x.beh ?? 0), 0)),
      hw: avg(all.filter((x) => x.hw).map((x) => PT[x.hw!])), act: Math.min(100, 5 * all.reduce((a, x) => a + (x.act ?? 0), 0)),
      test: avg(all.filter((x) => x.test != null).map((x) => x.test!)), mock: mAlg,
    };
  }
  const phy = { att: 100, book: 100, beh: 100, hw: null, act: 0, test: null, mock: mPhy };
  const a = tot(alg, nt), p = tot(phy);
  return { alg: a, phy: p, final: (a * CW["수학"] + p * CW["과학"]) / (CW["수학"] + CW["과학"]), mock, items: alg };
}
const f1 = (v: number) => v.toFixed(1);

test("③ 주간 기록 ~ 특이사항 · 요청(1707)", async ({ page, request }) => {
  test.setTimeout(900_000);
  // 다른 메뉴의 일(모의고사 메뉴): 걷기 모의 문항 넷 · 응시 다섯 · 점수
  const meta = await call(request, "classMeta");
  S.course = meta.courses.find((c: J) => c.name === COURSE).id;
  S.term = meta.terms.find((t: J) => t.course_id === S.course).id;
  const roster = (await call(request, "rosterList", { course_id: S.course })).rows as J[];
  S.sid = Object.fromEntries(roster.map((r) => [r.name, r.student_id]));
  let g = await call(request, "mockGet", { id: S.mock });
  const it = (a: [string, string, number][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
  g = await call(request, "mockConfigSave", { id: S.mock, ver: g.exam.ver, revs: g.exam.revs, school_year: 2026, round: 1, title: g.exam.title, date: "2026-11-14", conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null, items: { math: it([["1", "대수", 50], ["2", "기하", 50]]), sci: it([["1", "물리", 60], ["2", "화학", 60]]) }, cutoffs: [] });
  expect(g.exam.conv).toEqual({ math: "1.2", sci: "2/3" });
  g = await call(request, "mockTakerAdd", { id: S.mock, student_ids: Object.keys(MOCK).map((n) => S.sid[n]) });
  const cells: J[] = [];
  for (const t of g.takers as J[]) {
    const nm = Object.keys(S.sid).find((n) => S.sid[n] === t.student_id)!;
    [...g.items.math, ...g.items.sci].forEach((x: J, j: number) => cells.push({ attempt_id: t.id, item_id: x.id, value: MOCK[nm][j], from: null }));
  }
  await call(request, "mockPaste", { id: S.mock, cells });
  const R = (await call(request, "rulesGet", { course_id: S.course })).rules;
  expect([R.weights, R.cat_weights, R.hw_scale, Number(R.note_penalty)]).toEqual([{ att: 5, book: 5, beh: 5, hw: 10, act: 5, test: 20, mock: 50 }, { 수학: 60, 과학: 40 }, { A: 100, B: 60, C: 20, D: 0 }, 2]);
  const H = Object.fromEntries(STU.map(([n]) => [n, hand(n, R.weights, R.cat_weights)]));
  writeFileSync(`${OUT}/hand.json`, JSON.stringify(H, null, 1));

  await prepare(page);
  // 느린 서버 요청 기록(3초 넘는 것 — 걷기 중 '오래 걸리고 있습니다' 까닭 찾기)
  const slow: string[] = [];
  const t0 = new Map<object, number>();
  page.on("request", (q) => { if (q.url().includes("/api")) t0.set(q, Date.now()); });
  const fin = (q: import("@playwright/test").Request, how: string) => { const b = t0.get(q); if (b == null) return; const ms = Date.now() - b; if (ms > 3000) { let act = ""; try { act = (q.postDataJSON() as J)?.action ?? ""; } catch { /* 글 아님 */ } slow.push(`${new Date().toISOString()} ${act} ${ms}ms ${how}`); writeFileSync(`${OUT}/slow_api.txt`, slow.join("\n")); } };
  page.on("requestfinished", (q) => fin(q, "ok")); page.on("requestfailed", (q) => fin(q, "failed"));
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await press(page.locator(".top .menu").getByRole("link", { name: "실전특강", exact: true }));
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible(LOAD);
  done("③ 시작: [실전특강]");

  // 16. 한 주 두 회차 만들기: [시간표] › 날짜별 수업 [+ 회차 추가] 11-18(수) 19:00~21:00 '2주차' → A반 칸 대수 · 갑
  await press(side(page, "시간표"));
  await press(tab(page, "날짜별 수업"));
  await press(page.getByRole("button", { name: "+ 회차 추가" }));
  await type(dlg(page).getByLabel("날짜"), "2026-11-18");
  await type(dlg(page).getByLabel("주차"), "2주차");
  await type(dlg(page).getByLabel("시작"), "19:00");
  await type(dlg(page).getByLabel("끝"), "21:00");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await press(page.getByRole("button", { name: new RegExp(`2026-11-18.*19:00 ${CLS[0]} 칸 고치기`) }));
  await pick(dlg(page).getByLabel("과목"), { label: "대수" });
  await pick(dlg(page).getByLabel("선생님"), { label: `${T1} (수학·과학)` });
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  done("16. 한 주 두 회차: 2주차 수요일 회차 추가 · A반 칸 대수");

  // 17. [주간 기록] A반 · 대수 · 1주차 → 2주차(회차 둘 — 회차 고르기) 칸마다 넣기
  await press(side(page, "주간 기록"));
  const cond = page.locator(".head .cond");
  await pick(cond.getByLabel("반", { exact: true }), { label: CLS[0] });
  const pickStarts = async (l: Locator, start: string) => {
    const find = () => l.locator("option").evaluateAll((os, st) => (os as HTMLOptionElement[]).find((o) => o.textContent!.trim().startsWith(st as string) || o.textContent!.includes(st as string))?.value ?? "", start);
    await expect.poll(find, { ...LOAD, message: start }).not.toBe("");
    const v = await find();
    await pick(l, v);
  };
  await pickStarts(cond.getByLabel("과목", { exact: true }), "대수");
  const fillRec = async (r: Rec, n: string) => {
    if (r.att) await pick(page.getByLabel(`${n} 출결`, { exact: true }), r.att);
    if (r.book) { clicks++; await page.getByLabel(`${n} 교재 미지참`, { exact: true }).check(); }
    if (r.beh != null) await typeTab(page.getByLabel(`${n} 태도 지적`, { exact: true }), String(r.beh));
    if (r.hw) await pick(page.getByLabel(`${n} 과제`, { exact: true }), r.hw);
    if (r.nt != null) await typeTab(page.getByLabel(`${n} 노트 미흡`, { exact: true }), String(r.nt));
    if (r.act != null) await typeTab(page.getByLabel(`${n} 발표`, { exact: true }), String(r.act));
    if (r.test != null) await typeTab(page.getByLabel(`${n} 테스트`, { exact: true }), String(r.test));
  };
  await pickStarts(cond.getByLabel("주", { exact: true }), "1주차");
  await expect(page.getByLabel(`가상특강일 출결`, { exact: true })).toBeVisible(LOAD);
  // 새 과정 기본 방식(항목 186): 칸 = 발표(횟수) · 테스트(점수) · 노트 미흡(횟수). 수업 참여(A~C) · 복습 칸은 없음
  for (const x of ["수업 참여", "복습 1차"]) await expect(page.getByLabel(`가상특강일 ${x}`, { exact: true })).toHaveCount(0);
  for (const [n, r] of Object.entries(REC)) await fillRec(r.w1, n);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await shot(page, "16_주간기록_1주차");
  done("17a. 주간 기록 1주차(A반 대수 셋)", "-", "발표 횟수 · 테스트 점수 · 노트 미흡 칸");
  await pickStarts(cond.getByLabel("주", { exact: true }), "2주차");
  const ses = cond.getByLabel("회차", { exact: true });
  await expect(ses).toBeVisible(LOAD);
  expect(await ses.locator("option").count()).toBe(2);
  for (const [n, r] of Object.entries(REC)) await fillRec(r.w2a, n);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await pickStarts(ses, "11-18");
  await expect(page.getByLabel("가상특강일 출결", { exact: true })).toHaveValue("", LOAD); // 두 번째 회차는 따로
  for (const [n, r] of Object.entries(REC)) await fillRec(r.w2b, n);
  await expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
  await page.reload();
  await expect(page.getByLabel("가상특강일 태도 지적", { exact: true })).toHaveValue("2", LOAD);
  await expect(page.getByLabel("가상특강삼 출결", { exact: true })).toHaveValue("결석");
  await shot(page, "17_주간기록_2주차_둘째회차");
  done("17b. 주간 기록 2주차(회차 둘 — 회차 고르기로 따로)", "남음(둘째 회차 값)", "같은 주 두 회차 = 회차 고르기 칸 두 개");

  // 17c. 위클리테스트: 보기 [한 항목씩 쓰기] → 항목 '테스트' → 주간 입력에서 넣은 점수가 주마다 보임
  await press(cond.getByRole("tab", { name: "한 항목씩 쓰기", exact: true }));
  await pick(cond.getByLabel("항목", { exact: true }), "test");
  await expect(page.getByLabel("가상특강일 1주차 테스트", { exact: true })).toHaveValue("80", LOAD);
  await expect(page.getByLabel("가상특강이 1주차 테스트", { exact: true })).toHaveValue("60");
  await shot(page, "17c_항목별_테스트", true);
  done("17c. 위클리테스트([한 항목씩 쓰기] › 테스트)", "-", "주간 입력에서 넣은 점수가 그대로 보임");
  await press(cond.getByRole("tab", { name: "한 주씩 쓰기", exact: true }));

  // 18. 3주차: [엑셀에서 붙여넣기] 과제(이름 · 등급 세 줄)
  await pickStarts(cond.getByLabel("주", { exact: true }), "3주차");
  await press(page.getByRole("button", { name: "엑셀에서 붙여넣기" }));
  await pick(dlg(page).getByLabel("붙여넣을 항목"), "hw");
  await type(dlg(page).getByLabel("붙여넣을 내용"), Object.entries(REC).map(([n, r]) => `${n}\t${r.w3.hw}`).join("\n"));
  await press(dlg(page).getByRole("button", { name: "넣기", exact: true }));
  await expect(dlg(page).locator(".note b", { hasText: "3명에게 넣었습니다" })).toBeVisible(LOAD);
  await shot(page, "18_엑셀_붙여넣기");
  await press(dlg(page).getByRole("button", { name: "닫기", exact: true }).last());
  await page.reload();
  for (const [n, r] of Object.entries(REC)) await expect(page.getByLabel(`${n} 과제`, { exact: true })).toHaveValue(r.w3.hw!, LOAD);
  done("18. 3주차 과제 엑셀 붙여넣기(세 줄)", "남음(셋)");

  // 19. 평가 › 반 명단(A반 · B반): 과목 종합 · 최종 = 손 계산
  await press(side(page, "평가"));
  await expect(page.locator("main h1")).toHaveText("평가", LOAD);
  const ev = page.locator("table.ev");
  // 반 명단 표: 머리 칸 이름으로 열을 찾아 숫자 비교(화면은 소수 한 자리 — 손 계산과 차이 0.05 이하. 꼭 반올림 경계(…5)는 부동소수 차이로 위 · 아래 어느 쪽도 됨)
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.05 + 1e-9;
  const cmp: string[] = [];
  const checkCls = async (ci: number) => {
    await pick(page.locator(".head .cond").getByLabel("반", { exact: true }), { label: CLS[ci] });
    const mine = STU.filter(([, k]) => k === ci).map(([n]) => n);
    for (const n of mine) await expect(ev.locator("tbody tr").filter({ hasText: n })).toBeVisible(LOAD);
    const hd = (await ev.locator("thead th").allInnerTexts()).map((t) => t.replace(/[▲▼]/g, "").trim());
    const at = (h: string) => hd.indexOf(h);
    for (const n of mine) {
      const td = await ev.locator("tbody tr").filter({ hasText: n }).locator("td").allInnerTexts();
      // 넣은 기록이 하나도 없는 학생(주간 기록 · 복습 · 모의고사 모두 없음 — 가상특강육) = 최종 '기록 없음' · 석차 '-'(총괄 12-23, 점수 셈은 그대로라 손 계산 비교는 하지 않음)
      if (!REC[n] && !MOCK[n]) {
        expect([td[at("총점")].trim(), td[at("석차")].trim()], `${n} 기록 없음`).toEqual(["기록 없음", "-"]);
        cmp.push(`${n}: 기록 없음`);
        continue;
      }
      const got = { alg: Number(td[at("대수")]), phy: Number(td[at("물리")]), final: Number(td[at("총점")]), mock: td[at("최근 모의고사 평균(200점)")].trim() === "-" ? 0 : Number(td[at("최근 모의고사 평균(200점)")]) }; // 응시 안 함 = '-'(모의 몫 0)
      const want = { alg: H[n].alg, phy: H[n].phy, final: H[n].final, mock: H[n].mock * 2 };
      cmp.push(`${n}: 대수 ${got.alg}/${want.alg.toFixed(3)} · 물리 ${got.phy}/${want.phy.toFixed(3)} · 최종 ${got.final}/${want.final.toFixed(3)} · 환산 ${got.mock}/${want.mock.toFixed(3)}`);
      expect([near(got.alg, want.alg), near(got.phy, want.phy), near(got.final, want.final), near(got.mock, want.mock)], cmp[cmp.length - 1]).toEqual([true, true, true, true]);
    }
    writeFileSync(`${OUT}/eval_compare.txt`, cmp.join("\n"));
  };
  await checkCls(0);
  await shot(page, "19_평가_A반", true);
  await checkCls(1);
  done("19. 평가 반 명단 A · B반", "-", STU.map(([n]) => `${n} 최종 ${f1(H[n].final)}`).join(" · "));
  // 엑셀로 내보내기(A반) → 파일 안 최종 = 손 계산
  await pick(page.locator(".head .cond").getByLabel("반", { exact: true }), { label: CLS[0] });
  await expect(ev.locator("tbody tr").filter({ hasText: "가상특강일" })).toBeVisible(LOAD);
  const dl = page.waitForEvent("download");
  await press(page.getByRole("button", { name: "엑셀로 내보내기" }));
  const file = await (await dl).path();
  const sh = (await readXlsx(new Uint8Array(readFileSync(file))))[0];
  const hd = sh.rows[0].map(String);
  const col = (h: string) => hd.indexOf(h);
  const xl = Object.fromEntries(sh.rows.slice(1).map((r) => [String(r[col("이름")]), { final: Number(r[col("총점")]), alg: Number(r[col("대수")]), phy: Number(r[col("물리")]) }]));
  writeFileSync(`${OUT}/eval_xlsx.json`, JSON.stringify({ head: hd, rows: sh.rows.slice(1) }, null, 1));
  for (const [n] of STU.filter(([, k]) => k === 0)) expect([near(xl[n].final, H[n].final), near(xl[n].alg, H[n].alg), near(xl[n].phy, H[n].phy)], `${n} ${JSON.stringify(xl[n])}`).toEqual([true, true, true]);
  done("20. 평가 엑셀로 내보내기(A반)", "-", "파일 안 대수 · 물리 · 최종 = 손 계산");

  // 21. 관리 대상
  await press(tab(page, "관리 대상"));
  await expect(page.locator(".content")).toBeVisible(LOAD);
  await page.waitForTimeout(800);
  await shot(page, "21_관리대상", true);
  writeFileSync(`${OUT}/care_text.txt`, await page.locator(".content").innerText());
  done("21. 관리 대상 보기");
  // 22. 리포트 기간: 모의고사가 3회 미만이면 기간이 저절로 안 생김 → [실전특강 설정 › 평가·경보 기준] 리포트 기간 [고치기] → [기간 추가] → 1회 고르기 → 저장
  await press(page.getByRole("link", { name: "실전특강 설정", exact: true }));
  await press(tab(page, "평가·경보 기준"));
  const rp = page.locator('[data-card="report-periods"]');
  await expect(rp).toBeVisible(LOAD);
  await press(rp.getByRole("button", { name: "고치기", exact: true }));
  await press(rp.getByRole("button", { name: "기간 추가", exact: true }));
  await press(rp.getByRole("checkbox", { name: /^1차 1회/ }));
  await press(rp.getByRole("button", { name: "리포트 기간 저장", exact: true }));
  if (await okIfAsked(page, "리포트 기간 바꾸기", "바꾸기")) clicks++; // 기록이 있는 학기면 묻는다(12-23)
  await expect(rp.getByRole("list", { name: "리포트 기간" })).toContainText("1회", LOAD);
  done("22. 리포트 기간 1차 = 1회(설정)", "-", "모의고사 3회 전에는 손으로 정해야 리포트가 열림");

  // 23. 학생 리포트: A반 · 1차 → 목록 → 가상특강일 보기 창
  await press(side(page, "학생 리포트"));
  const list = page.getByRole("table", { name: "학생 리포트 목록" });
  await pick(page.locator(".head .cond").getByLabel("반", { exact: true }), { label: CLS[0] });
  await expect(list.locator("tbody tr")).toHaveCount(3, LOAD);
  await shot(page, "23_리포트_목록", true);
  writeFileSync(`${OUT}/report_list.txt`, await list.innerText());
  await press(list.locator("tbody tr", { hasText: "가상특강일" }).getByRole("button", { name: "가상특강일 리포트 보기", exact: true }));
  const pv = page.locator("dialog.pv");
  await expect(pv.locator(".namebox")).toHaveText("가상특강일", LOAD);
  await page.waitForTimeout(800);
  writeFileSync(`${OUT}/report_pv.txt`, await pv.innerText());
  await shot(page, "23_리포트_보기창");
  await page.keyboard.press("Escape");
  await expect(pv).toHaveCount(0, LOAD);
  done("23. 학생 리포트(A반 1차 목록 · 보기 창)");

  // 24. 특이사항 · 요청: 특이사항 [+ 특이사항 쓰기] → 요청·건의 [+ 요청 쓰기] → 열어 상태 · 답글
  await press(side(page, "특이사항·요청"));
  await press(page.getByRole("button", { name: "+ 특이사항 쓰기" }));
  const inc = page.getByRole("dialog", { name: "특이사항 쓰기" });
  await pick(inc.getByRole("combobox", { name: "반", exact: true }), { label: CLS[0] });
  // 찾은 것(막힘): 창을 연 뒤 반 학생 명부가 늦게 오면 창이 다시 그려지지 않아 학생 칸이 '해당 학생 없음' 하나뿐 — 반을 다시 골라야 나온다(고침은 따로 PR)
  const stu = inc.getByRole("combobox", { name: "학생", exact: true });
  if (!(await stu.locator("option", { hasText: "가상특강삼" }).count())) {
    STALL.push("특이사항 쓰기: 반을 고른 뒤 학생 칸이 비어 있음(명부 늦게 옴) — 반을 다시 골라 이어 감");
    await page.waitForTimeout(1_500);
    await pick(inc.getByRole("combobox", { name: "반", exact: true }), { value: "0" });
    await pick(inc.getByRole("combobox", { name: "반", exact: true }), { label: CLS[0] });
  }
  await pick(stu, { label: "가상특강삼" });
  await type(inc.getByLabel("내용", { exact: true }), "가상: 2주차 두 회차 모두 결석 — 보충 안내");
  await press(inc.getByRole("button", { name: "특이사항 쓰기" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await expect(page.locator(".content table")).toContainText("2주차 두 회차 모두 결석", LOAD);
  await page.reload();
  await expect(page.locator(".content table")).toContainText("2주차 두 회차 모두 결석", LOAD);
  await shot(page, "24_특이사항");
  done("24a. 특이사항 쓰기(A반 · 학생)", "남음");
  await press(tab(page, "요청·건의"));
  await press(page.getByRole("button", { name: "+ 요청 쓰기" }));
  const rqd = page.getByRole("dialog", { name: "요청·건의 쓰기" });
  await type(rqd.getByLabel("제목", { exact: true }), "가상 요청: 교실 프린터 토너");
  await type(rqd.getByLabel("내용", { exact: true }), "가상: 토너가 떨어졌습니다");
  await press(rqd.getByRole("button", { name: "요청 쓰기" }));
  await expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
  await press(page.getByRole("link", { name: "가상 요청: 교실 프린터 토너" }));
  await pick(dlg(page).getByRole("combobox", { name: "상태", exact: true }), "done");
  await type(dlg(page).getByLabel("답글", { exact: true }), "가상 답: 내일 넣겠습니다");
  await press(dlg(page).getByRole("button", { name: "저장", exact: true }));
  // 옆 창은 저장 뒤 닫히지 않고 다시 읽어 답글을 보여 준다(설계)
  await expect(dlg(page)).toContainText("답글 1개", LOAD);
  await expect(dlg(page)).toContainText("가상 답: 내일 넣겠습니다", LOAD);
  await shot(page, "24_요청_옆창");
  await page.reload();
  const rq = page.locator(".content table tbody tr", { hasText: "가상 요청: 교실 프린터 토너" });
  await expect(rq).toContainText("처리 완료", LOAD);
  const kst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const rqHd = (await page.locator(".content table thead th").allInnerTexts()).map((t) => t.trim());
  const rqText = (await rq.locator("td").allInnerTexts())[rqHd.indexOf("마지막 답")].trim(); // 마지막 답 칸만(날짜 칸과 섞이지 않게)
  await shot(page, "24_요청건의");
  done("24b. 요청·건의 쓰기 → 상태 처리 완료 · 답글", "남음", `마지막 답 칸 = ${rqText === kst ? "오늘(한국)" : `${rqText} — 오늘(한국 ${kst})이 아님`}`);
});
