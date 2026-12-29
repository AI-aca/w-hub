// 모의고사 두 회를 실전특강 종합 점수의 '모의고사 몫'까지 선생님이 하는 일 차례로 화면에서 걷는다(PC 1707) — 손 계산 대조.
//   앞 걷기(모의고사 메뉴 · 실전특강 걷기)가 안 걸은 곳만: 모의고사 [순위별 정리] · 종합성적 [두 시험 합산 · 비교] →
//   [실전특강 설정 › 평가·경보 기준] 학기에 두 회 잇기 → [평가] 반 명단(과목 종합 · 최종 · 최근 모의 평균(3회)) · 학생 상세 항목별 점수(모의고사 몫) →
//   셈 방식 '모의고사 몫 = 과목마다'로 바꿔 저장 → 같은 화면 값.
//   준비(다른 메뉴의 일 — 모의고사 만들기 · 점수 넣기는 앞 걷기가 화면으로 봄)만 서버 기능으로: 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 두 회(학기에는 잇지 않음).
// 모의고사 칸: 수학 한 문항(대수, 만점 40) · 과학 한 문항(물리, 만점 30) · 환산 = 수학 × 120/40 + 과학 × 80/30(200점).
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page, type Route } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { SHEET_RULES } from "./sheet_rules";
import { seedTermMock } from "./term_mock_seed";
import { okIfAsked } from "./ask_ok";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/mock_share_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const C1 = "달빛(지역)", COURSE = "가상 몫과정", TERM = "가상 몫학기", CLS = "가상몫반", MOCK = ["가상 몫모의 1회", "가상 몫모의 2회"];
/** [이름, 1회(대수 · 물리), 2회(대수 · 물리) — null = 안 봄] */
const STU: [string, [number, number], [number, number] | null][] = [
  ["가상몫갑", [40, 15], [20, 15]], ["가상몫을", [30, 30], null], ["가상몫병", [10, 0], [40, 30]],
];

// ---- 손 계산 ----
const comp = ([m, s]: [number, number]) => m * 120 / 40 + s * 80 / 30; // 환산(200)
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const took = (r: (typeof STU)[number]) => [r[1], ...(r[2] ? [r[2]] : [])];
/** 기본 비율(출결 5 · 교재 5 · 태도 10 · 과제 15 · 적극성 5 · 복습 25 · 모의 35): 기록 없음 = 출결 · 교재 · 태도 100, 과제 · 적극성 · 복습 0 → 20 + 0.35 × 모의 */
//   셈 방식을 과목마다로 바꾸면 빈 과제 · 적극성 · 복습은 빼고 남은 비율(5 + 5 + 10 + 35 = 55)로 나눈다(항목 186)
const sub = (mock: number, mode: "avg" | "subject") => (20 + 0.35 * mock) / (mode === "avg" ? 1 : 0.55);
function hand(mode: "avg" | "subject") {
  return Object.fromEntries(STU.map((r) => {
    const t = took(r);
    const avg = mean(t.map(comp)) / 2; // 모의 몫 = 본 회 환산 ÷ 2 의 평균
    const mAlg = mode === "avg" ? avg : mean(t.map(([m]) => m / 40 * 100)), mPhy = mode === "avg" ? avg : mean(t.map(([, s]) => s / 30 * 100));
    const alg = sub(mAlg, mode), phy = sub(mPhy, mode);
    return [r[0], { mAlg, mPhy, alg, phy, final: alg * 0.6 + phy * 0.4, conv: mean(t.map(comp)) }];
  }));
}
const f1 = (x: number) => String(Math.round(x * 10) / 10);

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
interface Step { step: string; clicks: number; typed: number; kept: string; note: string; ms: number }
const steps: Step[] = [];
let clicks = 0, typed = 0, tStep = Date.now();
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const done = (step: string, kept = "-", note = "") => {
  steps.push({ step, clicks, typed, kept, note, ms: Date.now() - tStep });
  console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`);
  clicks = 0; typed = 0; tStep = Date.now();
};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png` });
}
const cells = (row: Locator) => row.locator("td").evaluateAll((tds) => tds.map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim()));
const side = (page: Page, nav: string, name: string) => page.getByRole("navigation", { name: nav }).getByRole("link", { name, exact: true });

test.beforeAll(() => { resetDb(); });

test("준비(다른 메뉴의 일): 과정 · 학기 · 과목 둘 · 반 · 수업 두 칸 · 학생 셋 · 모의고사 두 회(학기에 잇지 않음)", async ({ request }) => {
  test.setTimeout(90_000); // 서버 기능 40여 번
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('class', 'scores_weekly', 'scores_mock')`); // 실전특강 · 주간 성적 · 모의고사(이 시험 DB 만)
  S.cid = ((await call(request, "me")).centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === C1)!.id;
  await call(request, "staffSave", { name: "가상몫강사" });
  await call(request, "classSetup", { kind: "course", name: COURSE });
  let m = await call(request, "classMeta");
  S.course = m.courses.find((c: J) => c.name === COURSE).id;
  await call(request, "rulesSave", { course_id: S.course, ...SHEET_RULES }); // 엑셀 방식 과정(항목 186 — 새 과정 기본은 구성 정리 방식)
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: TERM, starts_on: "2026-03-01", ends_on: "2026-12-31" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: CLS });
  m = await call(request, "classMeta");
  S.term = m.terms.find((t: J) => t.name === TERM).id;
  S.cls = m.classes.find((c: J) => c.name === CLS).id;
  const sj = (nm: string) => m.subjects.find((x: J) => x.name === nm && x.course_id === S.course).id;
  const tch = m.staff.find((x: J) => x.name === "가상몫강사").id;
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: "10:00", end_t: "12:00", week_label: "1주", mock: true,
    cells: [{ class_id: S.cls, subject_id: sj("대수"), staff_id: tch }] });
  await call(request, "sessionSave", { term_id: S.term, on_date: "2026-03-07", start_t: "13:00", end_t: "15:00", week_label: "1주", mock: true,
    cells: [{ class_id: S.cls, subject_id: sj("물리"), staff_id: tch }] });
  S.stu = {};
  for (const [nm] of STU) {
    const s = await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상몫중학교" });
    await call(request, "rosterAdd", { course_id: S.course, student_ids: [s.id] });
    const r = (await call(request, "rosterList", { course_id: S.course })).rows.find((x: J) => x.student_id === s.id);
    await call(request, "rosterSave", { course_id: S.course, student_id: s.id, ver: r.ver, class_id: S.cls });
    S.stu[nm] = s.id;
  }
  S.mock = [];
  for (const k of [0, 1]) {
    const rows = STU.filter((r) => (k ? r[2] : r[1])).map((r) => { const v = (k ? r[2] : r[1])!; return { student_id: S.stu[r[0]], m: v[0], s: v[1] }; });
    S.mock.push((await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: k ? "2026-03-14" : "2026-03-07",
      mathMax: 40, sciMax: 30, rows, title: MOCK[k], link: false })).aid);
  }
});

test("모의고사 순위별 정리 · 두 시험 합산 · 비교 → 실전특강 학기에 잇기 → 평가(모의고사 몫) → 셈 방식 과목마다", async ({ page }) => {
  test.setTimeout(300_000);
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");

  // 1. 모의고사 › 순위별 정리(1회, 기준 = 환산 석차 · 수학 석차): 손 계산 차례
  await page.goto(`/#/weiz/mock/${S.mock[0]}/rank`);
  await idle(page);
  const rk = page.getByRole("table", { name: "순위별 정리" }).locator("tbody tr");
  await pick(page.getByLabel("기준", { exact: true }), { label: "환산 석차" });
  const order = (key: (r: (typeof STU)[number]) => number) => [...STU].sort((a, b) => key(b) - key(a)).map((r) => r[0]);
  await expect(rk).toHaveCount(3);
  const names = async () => Promise.all([0, 1, 2].map(async (i) => (await cells(rk.nth(i)))[2]));
  await expect.poll(names, { message: "환산 석차 차례" }).toEqual(order((r) => comp(r[1])));
  const c0 = await cells(rk.nth(0));
  await shot(page, "모의_순위별정리_환산");
  await pick(page.getByLabel("기준", { exact: true }), { label: "수학 석차" });
  await expect.poll(names, { message: "수학 석차 차례" }).toEqual(order((r) => r[1][0]));
  done("1. 모의고사 순위별 정리(1회: 환산 석차 → 수학 석차)", "-", `환산 1위 ${c0[2]}(${f1(comp(STU[1][1]))}) · 수학 1위 가상몫갑(40)`);

  // 2. 종합성적 → 머리 탭 [두 시험 합산 · 비교](2회 고름 — 견줄 시험 = 1회): 두 시험을 다 본 학생만(갑 · 병) · 합계 · 변화 · 합계 석차
  await page.goto(`/#/weiz/mock/${S.mock[1]}/total`);
  await idle(page);
  await press(page.locator(".head").getByRole("tab", { name: "두 시험 합산 · 비교" }));
  const pr = page.getByRole("table", { name: "두 시험 합산 · 비교" }).locator("tbody tr");
  await expect(pr).toHaveCount(2);
  const both = STU.filter((r) => r[2]).map((r) => ({ nm: r[0], a: comp(r[1]), b: comp(r[2]!) })).sort((x, y) => (y.a + y.b) - (x.a + x.b));
  for (const [i, x] of both.entries()) {
    const c = await cells(pr.nth(i));
    // 합계 석차 · 이름 · … · 1회 환산 총점(6) · 2회 환산 총점(9) · 합계(10) · 변화(11)
    const num = (t: string) => Number(t.replace(/[−–]/g, "-").replace(/[+\s]/g, "")); // 모의고사 화면은 소수 한 자리(160.0) · 변화는 +/− 붙음
    expect([c[0], c[1], num(c[6]), num(c[9]), num(c[10]), num(c[11])], `${x.nm} 두 시험 합산 · 비교 · 변화`).toEqual([String(i + 1), x.nm, x.a, x.b, x.a + x.b, x.b - x.a]);
  }
  await expect(page.locator(".main")).toContainText("1차만 1명"); // 을은 1회만 봄
  const kp = async () => (await page.locator(".main .kpis").innerText()).replace(/\s+/g, "");
  const avgA = both.reduce((t, x) => t + x.a, 0) / both.length, avgB = both.reduce((t, x) => t + x.b, 0) / both.length;
  expect(await kp(), "위 숫자 = 손 계산").toContain(`두시험응시${both.length}명1차환산총점평균${avgA.toFixed(1)}2차환산총점평균${avgB.toFixed(1)}합계평균(만점400)${(avgA + avgB).toFixed(1)}오른학생1명내린학생1명`);
  await shot(page, "모의_시험둘합계");
  done("2. 종합성적 [두 시험 합산 · 비교](2회 + 1회)", "-", `두 시험 본 ${both.length}명: ${both.map((x) => `${x.nm} ${f1(x.a)}+${f1(x.b)}=${f1(x.a + x.b)}`).join(" · ")} · 1회만 본 1명(가상몫을)은 뺌`);

  // 3. 실전특강 설정 › 평가·경보 기준: 이을 모의고사 고르기 → [학기에 잇기] × 2
  await page.goto("/");
  await press(page.locator(".top .menu").getByRole("link", { name: "실전특강", exact: true }));
  await idle(page);
  await press(side(page, "실전특강 화면", "실전특강 설정"));
  await press(page.getByRole("tab", { name: "평가·경보 기준" }).or(page.getByRole("link", { name: "평가·경보 기준", exact: true })).first());
  const tbl = page.getByRole("table", { name: "이 학기 평가에 넣는 모의고사 표" });
  // 잇기 뒤 이어 부르는 읽기(집중관리 · 경보)를 붙잡아 둔 채 둘째 [학기에 잇기]를 누른다 — 그 단추가 바쁨(aria-busy)이어도 누름이 서버에 가야 한다
  //   (전에는 net.ts 가 이어받은 읽기에도 다시 누름 막기를 걸어 둘째 누름이 말없이 버려졌다 — 12-22 이 걷기에서 찾음)
  let hold = false, free!: () => void;
  const gate = new Promise<void>((ok) => { free = ok; });
  await page.route(API, async (r: Route) => {
    const a = String((JSON.parse(r.request().postData() ?? "{}") as J).action ?? "");
    if (hold && (a === "focusData" || a === "alertsTerm")) await gate;
    await r.fallback();
  });
  let asked = false;
  for (const [k, t] of MOCK.entries()) {
    const mk = page.getByLabel("평가에 넣을 모의고사");
    await expect(mk).toBeEnabled();
    await pick(mk, (await mk.locator("option", { hasText: t }).getAttribute("value"))!);
    const btn = page.getByRole("button", { name: "평가에 넣기" });
    // 앞 잇기가 확인 창을 거쳤으면 그 뒤 읽기는 창의 [잇기] 누름에 묶인다(net.ts '확인 창의 [확인]') — 이 단추는 바쁘지 않다
    if (k && !asked) await expect(btn, "앞 잇기 뒤 읽기가 도는 중(바쁜 모양)").toHaveAttribute("aria-busy", "true");
    const sent = page.waitForRequest((q) => (q.postData() ?? "").includes("\"termMockSave\"") && (q.postData() ?? "").includes(`"assessment_id":${S.mock[k]}`), { timeout: 10_000 });
    hold = true;
    await press(btn);
    asked = await okIfAsked(page, "평가에 넣기", "넣기"); // 응시가 있는 모의고사를 이으면 묻는다(12-23)
    await sent;
    if (k) { hold = false; free(); }
    await expect(tbl).toContainText(t);
  }
  await expect(page.getByRole("table", { name: "이 학기 평가에 넣는 모의고사 표" }).locator("tbody tr")).toHaveCount(2);
  await shot(page, "설정_학기모의고사_둘");
  done("3. 학기에 모의고사 두 회 잇기", "-", "모의고사에 날짜가 있어 시험 날은 넣지 않음");

  // 4. 평가 › 반 명단: 대수 · 물리 · 최종 · 최근 모의 평균(3회) = 손 계산(엑셀 방식 = 회 환산 평균)
  const ev = page.locator("table.ev");
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.05 + 1e-9;
  const check = async (mode: "avg" | "subject") => {
    const H = hand(mode);
    for (const [nm] of STU) await expect(ev.locator("tbody tr").filter({ hasText: nm })).toBeVisible();
    const hd = (await ev.locator("thead th").allInnerTexts()).map((t) => t.replace(/[▲▼]/g, "").trim());
    const at = (h: string) => hd.indexOf(h);
    const out: string[] = [];
    for (const [nm] of STU) {
      const td = await ev.locator("tbody tr").filter({ hasText: nm }).locator("td").allInnerTexts();
      const got = { alg: Number(td[at("대수")]), phy: Number(td[at("물리")]), final: Number(td[at("최종")]), conv: Number(td[at("최근 모의 평균(3회)")]) };
      const w = H[nm];
      out.push(`${nm} 대수 ${got.alg}/${f1(w.alg)} · 물리 ${got.phy}/${f1(w.phy)} · 최종 ${got.final}/${f1(w.final)} · 환산 ${got.conv}/${f1(w.conv)}`);
      expect([near(got.alg, w.alg), near(got.phy, w.phy), near(got.final, w.final), near(got.conv, w.conv)], out[out.length - 1]).toEqual([true, true, true, true]);
    }
    return out;
  };
  const detailMock = async (nm: string) => {
    await press(page.getByRole("link", { name: `${nm} 평가 상세 보기` })); // 평가 상세 칸의 [보기]
    const sh = page.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
    await expect(sh).toBeVisible();
    const t = sh.locator("table", { has: page.locator("th", { hasText: "과목 종합" }) });
    const hd = (await t.locator("thead th").allInnerTexts()).map((x) => x.trim());
    const mi = hd.findIndex((h) => h.startsWith("모의고사"));
    const v = async (s: string) => Number((await t.locator("tbody tr").filter({ hasText: s }).locator("td").allInnerTexts())[mi]);
    return { sh, alg: await v("대수"), phy: await v("물리"), head: hd[mi] };
  };
  await press(side(page, "실전특강 화면", "평가"));
  await expect(page.locator("main h1")).toHaveText("평가");
  await idle(page);
  const avgOut = await check("avg");
  await shot(page, "평가_반명단_회환산평균");
  let d = await detailMock("가상몫을");
  const Ha = hand("avg");
  expect([near(d.alg, Ha["가상몫을"].mAlg), near(d.phy, Ha["가상몫을"].mPhy)], `가상몫을 항목별 ${d.head}: ${d.alg} · ${d.phy} / ${Ha["가상몫을"].mAlg}`).toEqual([true, true]);
  expect(d.head, "모의고사 비율 35%").toBe("모의고사 35%");
  await shot(page, "평가_학생상세_가상몫을_회환산평균");
  await page.keyboard.press("Escape");
  done("4. 평가 반 명단 · 학생 상세(셈 방식 기본)", "-", avgOut.join(" | "));

  // 5. 셈 방식 '모의고사 몫 = 과목마다' → [저장] → 평가(대수 · 물리가 갈림, 최종은 이 자료에서 같음: 120:80 = 60:40)
  await press(side(page, "실전특강 화면", "실전특강 설정"));
  await press(page.getByRole("tab", { name: "평가·경보 기준" }).or(page.getByRole("link", { name: "평가·경보 기준", exact: true })).first());
  await pick(page.getByLabel("모의고사 몫", { exact: true }), "subject");
  await press(page.getByRole("button", { name: "저장", exact: true }).first());
  await okIfAsked(page, "평가·경보 기준 바꾸기", "바꾸기");
  await expect(page.locator(".main")).toContainText("마지막 저장");
  await page.reload();
  await idle(page);
  await expect(page.getByLabel("모의고사 몫", { exact: true }), "새로 고친 뒤 과목마다").toHaveValue("subject");
  await shot(page, "설정_셈방식_과목마다");
  await press(side(page, "실전특강 화면", "평가"));
  await idle(page);
  const subOut = await check("subject");
  d = await detailMock("가상몫을");
  const Hs = hand("subject");
  expect([near(d.alg, Hs["가상몫을"].mAlg), near(d.phy, Hs["가상몫을"].mPhy)], `가상몫을 과목마다: ${d.alg} · ${d.phy}`).toEqual([true, true]);
  await shot(page, "평가_학생상세_가상몫을_과목마다");
  await page.keyboard.press("Escape");
  done("5. 셈 방식 모의고사 몫 = 과목마다 → 평가", "남음(셈 방식)", subOut.join(" | "));
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["| 걸음 | 누름 | 새로 고친 뒤 | 메모 |", "|---|---|---|---|", ...steps.map((s) => `| ${s.step} | ${s.clicks} | ${s.kept} | ${s.note} |`)].join("\n"));
});
