// 실전특강 › 평가 › 학생 상세의 모의고사 회차 표: [이 회차 빼기](까닭 한 줄) · [다시 넣기] — 총괄 결정 12-22(PC 1707, 손 계산 대조).
//   빼면: 그 회가 흐리게 · 까닭 · 뺀 분이 보이고, 모의 몫 · 최종 · 석차가 바로 다시 셈되고, 새로 고쳐도 남고, [바뀐 내역]에 '모의고사 빼기'로 남는다.
//   다시 넣으면 처음 값으로. 옛 빼기 기록(학생 · 까닭이 없는 모양 · 객체가 아닌 detail)은 '적지 않음' · '까닭 없음'으로 보이고 화면이 깨지지 않는다.
//   학생 상세 머리글의 모의 몫 안내는 셈 방식(회 환산 평균 / 과목마다)에 맞는다. 결시 회는 그대로 셈에서 뺀다.
// 준비(다른 메뉴의 일)는 서버 기능으로: 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 두 회(학기에 이음).
// 모의고사 칸: 수학 한 문항(대수, 만점 40) · 과학 한 문항(물리, 만점 30) · 환산 = 수학 × 120/40 + 과학 × 80/30(200점).
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 이름을 가린다. SHOT_TAG=전 이면 '전' 사진만 찍는다(고치기 전 화면).
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { API, SIGN, WEB } from "./urls";
import { SHEET_RULES } from "./sheet_rules";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const TAG = process.env.SHOT_TAG ?? "후";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_skip_ui`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 회차과정", TERM = "가상 회차학기", CLS = "가상회차반", MOCK = ["가상 회차모의 1회", "가상 회차모의 2회"];
const WHY = "시험 날 몸이 아팠음(가상)";
/** [이름, 1회(대수 · 물리), 2회(대수 · 물리) — null = 안 봄(결시)] */
const STU: [string, [number, number], [number, number] | null][] = [
  ["가상회차갑", [40, 15], [20, 15]], ["가상회차을", [30, 30], null], ["가상회차병", [10, 0], [40, 30]],
];

// ---- 손 계산: 기록 없음 = 출결 · 교재 · 태도 100 → 과목 = 20 + 0.35 × 모의 몫, 최종 = 대수 × 0.6 + 물리 × 0.4. 빼거나 결시한 회는 셈에서 뺌 ----
const comp = ([m, s]: [number, number]) => m * 120 / 40 + s * 80 / 30;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
/** out = 뺀 회 [학생, 회(0 · 1)] */
function hand(out: [string, number][] = []) {
  const rows = STU.map(([nm, a, b]) => {
    const t = [a, b].map((v, i) => (v && !out.some(([o, k]) => o === nm && k === i) ? v : null)).filter((v): v is [number, number] => !!v);
    const mock = t.length ? mean(t.map(comp)) / 2 : 0, s = 20 + 0.35 * mock;
    return { nm, mock, final: s * 0.6 + s * 0.4 };
  });
  const finals = rows.map((r) => r.final);
  return Object.fromEntries(rows.map((r) => [r.nm, { ...r, rank: 1 + finals.filter((f) => f > r.final + 1e-9).length }]));
}
const near = (a: number, b: number) => Math.abs(a - b) <= 0.05 + 1e-9;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: "weiz", ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
let n = 0;
async function shot(page: Page, name: string, at?: Locator) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await at?.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${TAG}_${String(n).padStart(2, "0")}_${name}.png` });
}
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "실전특강 화면" }).getByRole("link", { name, exact: true });
const sheet = (page: Page) => page.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
async function openDetail(page: Page, nm: string): Promise<Locator> {
  await page.getByRole("link", { name: `${nm} 평가 상세 보기` }).click();
  const sh = sheet(page);
  await expect(sh).toBeVisible();
  await expect(sh.locator(".dh")).toContainText(nm);
  return sh;
}
/** 반 명단의 최종 · 석차 = 손 계산 */
async function listIs(page: Page, H: ReturnType<typeof hand>, why: string) {
  const ev = page.locator("table.ev");
  const hd = (await ev.locator("thead th").allInnerTexts()).map((t) => t.replace(/[▲▼]/g, "").trim());
  for (const [nm, w] of Object.entries(H)) {
    const td = await ev.locator("tbody tr").filter({ hasText: nm }).locator("td").allInnerTexts();
    const got = { final: Number(td[hd.indexOf("최종")]), rank: Number(td[hd.indexOf("석차")]) };
    expect([near(got.final, w.final), got.rank], `${why}: ${nm} 최종 ${got.final}/${w.final} · 석차 ${got.rank}/${w.rank}`).toEqual([true, w.rank]);
  }
}

test.beforeAll(() => { resetDb(); });

test("준비(다른 메뉴의 일): 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 두 회(학기에 이음)", async ({ request }) => {
  test.setTimeout(90_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`);
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "staffSave", { name: "가상회차강사" });
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(손 계산 기준)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: CLS });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
  S.cls = m.classes.find((c: J) => c.name === CLS).id;
  const sj = (nm: string) => m.subjects.find((x: J) => x.name === nm && x.course_id === S.course).id;
  const tch = m.staff.find((x: J) => x.name === "가상회차강사").id;
  for (const [t, nm] of [["10:00", "대수"], ["13:00", "물리"]]) {
    await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: t, end_t: `${Number(t.slice(0, 2)) + 2}:00`, week_label: "1주", mock: true,
      cells: [{ class_id: S.cls, subject_id: sj(nm), staff_id: tch }] });
  }
  S.stu = {};
  for (const [nm] of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상회차중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu[nm] = s.id;
  }
  for (const k of [0, 1]) {
    const rows = STU.filter((r) => (k ? r[2] : r[1])).map((r) => { const v = (k ? r[2] : r[1])!; return { student_id: S.stu[r[0]], m: v[0], s: v[1] }; });
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: k ? "2026-03-14" : "2026-03-07",
      mathMax: 40, sciMax: 30, rows, title: MOCK[k] });
  }
});

test("학생 상세 회차 표: 이 회차 빼기(까닭) → 모의 몫 · 최종 · 석차 다시 셈 → 새로 고침 · 바뀐 내역 → 다시 넣기 · 옛 기록 · 셈 방식 안내", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await idle(page);
  await expect(page.locator("table.ev tbody tr")).toHaveCount(3);
  const H0 = hand();
  await listIs(page, H0, "처음");
  let sh = await openDetail(page, "가상회차병");
  if (TAG === "전") { await shot(page, "학생상세_가상회차병", sh.getByText("과목별 종합 점수")); return; } // 고치기 전 화면: 회차 표 · 단추가 없음

  // 1. 회차 표: 두 회 모두 '넣음' · 환산 = 손 계산. 머리글 안내 = 회 환산 평균
  const rt = sh.getByRole("table", { name: "가상회차병 모의고사 회차" });
  const row = (no: number) => rt.locator(`tbody tr[data-round="${no}"]`);
  await expect(row(1)).toContainText("넣음");
  await expect(row(1).locator("td").nth(2)).toHaveText(comp(STU[2][1]).toFixed(1));
  await expect(row(2).locator("td").nth(2)).toHaveText(comp(STU[2][2]!).toFixed(1));
  await expect(sh.locator("th", { hasText: /^모의고사 \d+%$/ })).toHaveAttribute("title", /회 환산 총점\(200점\) ÷ 2 의 평균/);
  await shot(page, "학생상세_회차표", rt);

  // 2. [1회 빼기] → 까닭 한 줄 → [빼기 저장]: 그 회 흐리게 · 까닭 · 뺀 분, 최종 · 석차 다시 셈(병 1회 30점을 빼면 200점 한 회 → 3위 → 1위)
  await row(1).getByRole("button", { name: "1회 빼기" }).click();
  await sh.getByLabel("1회 빼는 까닭").fill(WHY);
  const saved = page.waitForResponse((r) => r.url() === API && (r.request().postData() ?? "").includes("\"mockSkipSave\""));
  await sh.getByRole("button", { name: "빼기 저장" }).click();
  expect((await (await saved).json()).ok, "빼기 저장").toBe(true);
  const H1 = hand([["가상회차병", 0]]);
  await expect(row(1)).toHaveAttribute("data-skip", "1");
  await expect(row(1)).toContainText(`까닭: ${WHY}`);
  await expect(row(1)).toContainText("원장");
  await expect(row(1).locator("td").nth(2)).toHaveText("-");
  await expect(row(1).getByRole("button", { name: "1회 다시 넣기" })).toBeVisible();
  await expect(sh.locator(".mini4")).toContainText(H1["가상회차병"].final.toFixed(1));
  await expect(sh.locator(".dh"), "석차 다시 셈").toContainText(`${H1["가상회차병"].rank}위 / 3명`);
  const mockCell = async () => { const t = sh.locator("table", { has: page.locator("th", { hasText: "과목 종합" }) }); const hd = (await t.locator("thead th").allInnerTexts()).map((x) => x.trim());
    return Number((await t.locator("tbody tr").filter({ hasText: "대수" }).locator("td").allInnerTexts())[hd.findIndex((h) => h.startsWith("모의고사"))]); };
  expect(near(await mockCell(), H1["가상회차병"].mock), "항목별 모의고사 몫 = 손 계산(200 ÷ 2)").toBe(true);
  await shot(page, "학생상세_1회뺌_까닭", rt);
  await page.keyboard.press("Escape");
  await listIs(page, H1, "병 1회 뺀 뒤");
  await shot(page, "반명단_병1회뺀뒤_석차");

  // 3. 새로 고쳐도 남음 · [바뀐 내역]에 '모의고사 빼기'(빼기 · 까닭 · 학생 · 1회)
  await page.reload();
  await idle(page);
  await listIs(page, H1, "새로 고친 뒤");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  const lg = page.getByRole("table", { name: "바뀐 내역" });
  const lr = lg.locator("tbody tr").filter({ hasText: "모의고사 빼기" }).first();
  await expect(lr).toContainText("빼기");
  await expect(lr).toContainText("가상회차병");
  await expect(lr).toContainText("1회");
  await expect(lr).toContainText(`까닭: ${WHY}`);
  await shot(page, "바뀐내역_모의고사빼기");
  await page.keyboard.press("Escape");

  // 4. [다시 넣기] → 처음 값 · 석차
  sh = await openDetail(page, "가상회차병");
  await sh.getByRole("button", { name: "1회 다시 넣기" }).click();
  await expect(sh.getByRole("table", { name: "가상회차병 모의고사 회차" }).locator('tbody tr[data-round="1"]')).toHaveAttribute("data-skip", "0");
  await expect(sh.locator(".dh")).toContainText(`${H0["가상회차병"].rank}위 / 3명`);
  await page.keyboard.press("Escape");
  await listIs(page, H0, "다시 넣은 뒤");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").filter({ hasText: "모의고사 빼기" }).first()).toContainText("다시 넣기");
  await page.keyboard.press("Escape");

  // 5. 옛 빼기 기록(학생 · 회차 id · 까닭이 없는 모양, 객체가 아닌 detail): 갑 2회를 DB 로 뺌 → '적지 않음' · 최종 · 석차 다시 셈 · 바뀐 내역 '까닭 없음'
  sql(`insert into class.mock_skips (mock_id, student_id, updated_by) select m.id, '${S.stu["가상회차갑"]}'::uuid, 'owner@test.kr' from class.term_mocks m where m.term_id = ${S.term} and m.no = 2;
       insert into core.audit_log (email, workspace_id, area, action, detail) values
         ('owner@test.kr', 'weiz', 'scores_weekly', '모의고사 빼기', jsonb_build_object('term', ${S.term}, 'round', 2, 'skip', true)),
         ('owner@test.kr', 'weiz', 'scores_weekly', '모의고사 빼기', '"옛 모양"'::jsonb)`);
  await page.reload();
  await idle(page);
  const H2 = hand([["가상회차갑", 1]]);
  await listIs(page, H2, "옛 기록(갑 2회 뺌)");
  sh = await openDetail(page, "가상회차갑");
  const r2 = sh.getByRole("table", { name: "가상회차갑 모의고사 회차" }).locator('tbody tr[data-round="2"]');
  await expect(r2).toHaveAttribute("data-skip", "1");
  await expect(r2).toContainText("까닭: 적지 않음");
  await shot(page, "학생상세_옛기록_까닭없음", r2);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "바뀐 내역" }).click();
  await expect(page.getByRole("table", { name: "바뀐 내역" }).locator("tbody tr").filter({ hasText: "까닭 없음" }).first()).toContainText("2회");
  await page.keyboard.press("Escape");

  // 6. 을(2회 결시)은 결시 회가 그대로 셈에서 빠짐 · 셈 방식 '과목마다'면 머리글 안내도 과목마다
  sql(`insert into class.rules (course_id, mock_mode) values (${S.course}, 'subject') on conflict (course_id) do update set mock_mode = 'subject'`); // 규칙 줄은 처음 저장할 때 생김(이 시험 DB 만)
  await page.reload();
  await idle(page);
  sh = await openDetail(page, "가상회차을");
  await expect(sh.getByRole("table", { name: "가상회차을 모의고사 회차" }).locator('tbody tr[data-round="2"]')).toContainText("안 봄(미응시");
  await expect(sh.locator("th", { hasText: /^모의고사 \d+%$/ })).toHaveAttribute("title", /이 과목 칸 \(원점수 ÷ 만점 × 100\) 의 평균/);
  await shot(page, "학생상세_가상회차을_결시_과목마다", sh.getByRole("table", { name: "가상회차을 모의고사 회차" }));
  await page.keyboard.press("Escape");
});

test("한쪽만 본 회: 본 과목 백분율 × 2 로 환산 · '수학만' · '과학만' 표시 · 아무도 안 넣은 과목은 '입력 전'(원장님 12-06, 총괄 12-24)", async ({ page, request }) => {
  test.setTimeout(120_000);
  // 3회: 갑 대수 32/40 만 = 80% → 160 · 을 물리 15/30 만 = 50% → 100 · 병 둘 다 20/40 · 30/30 → 60 + 80 = 140. 4회: 물리를 아무도 안 넣음 — 갑 대수 20/40 = 50% → 100
  const add = (round: number, date: string, v: [string, number | null, number | null][]) => seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round, date,
    mathMax: 40, sciMax: 30, rows: v.map(([nm, m, s]) => ({ student_id: S.stu[nm], m, s })), title: `가상 회차모의 ${round}회` });
  await add(3, "2026-03-21", [["가상회차갑", 32, null], ["가상회차을", null, 15], ["가상회차병", 20, 30]]);
  await add(4, "2026-03-28", [["가상회차갑", 20, null]]);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 897 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  await page.goto(`/#/weiz/class/${S.term}/dash/${S.cls}`);
  await idle(page);
  const row = (sh: Locator, nm: string, no: number) => sh.getByRole("table", { name: `${nm} 모의고사 회차` }).locator(`tbody tr[data-round="${no}"]`);
  let sh = await openDetail(page, "가상회차갑");
  await shot(page, "학생상세_한쪽만본회", row(sh, "가상회차갑", 4));
  await expect(row(sh, "가상회차갑", 3)).toContainText("160.0");
  await expect(row(sh, "가상회차갑", 3)).toContainText("수학만");
  await expect(row(sh, "가상회차갑", 3)).toContainText("물리 안 봄 · 본 과목만으로 셈");
  await expect(row(sh, "가상회차갑", 4)).toContainText("100.0");
  await expect(row(sh, "가상회차갑", 4)).toContainText("물리 입력 전 · 본 과목만으로 셈");
  await page.keyboard.press("Escape");
  sh = await openDetail(page, "가상회차을");
  await expect(row(sh, "가상회차을", 3)).toContainText("100.0");
  await expect(row(sh, "가상회차을", 3)).toContainText("대수 안 봄");
  await expect(row(sh, "가상회차을", 3)).toContainText("과학만");
  await page.keyboard.press("Escape");
  sh = await openDetail(page, "가상회차병");
  await expect(row(sh, "가상회차병", 3)).toContainText("140.0");
  await expect(row(sh, "가상회차병", 3)).not.toContainText("본 과목만으로");
});
