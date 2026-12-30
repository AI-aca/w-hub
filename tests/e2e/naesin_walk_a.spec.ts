// 작업공간 A 내신 성적을 선생님이 하는 일 차례로 화면에서 끝까지 걷는다(PC 1707) — 걸음마다 누른 수 · 새로 고친 뒤 값 · 손 계산 대조.
//   성적 입력(센터 고르기 · 시험 둘: 1학기 중간 · 1학기 기말) → 성적 통계 → 학교별 추이 → 학생별 추이(학교 표 → 한 학생) → 우수자 명단(90점 이상 · 학교 줄 거르기 · [홈페이지에 명단 보내기] 단추).
//   작업공간 B 걷기(wsb_naesin_walk)가 본 입력 · 통계 · 우수자와 겹치는 곳은 A 의 다른 점(센터 고르기 · 홈페이지 단추)과 두 시험 · 두 학교로 넓혀 본다.
// 자료는 모두 가상(가명 학생 · 가명 학교 · 가명 센터 '달빛(지역)' · '물빛(지역)'). 내신 영역은 이 시험 DB 에만 켜고 끝에 끈다. 사진은 작업공간 이름을 가린다.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { homepageOn } from "./homepage_on";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/naesin_walk_a`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, unknown>;
const S: Record<string, string> = {};
const WS = "weiz", C1 = "달빛(지역)", C2 = "물빛(지역)", SCH = "가상걷기중", SCH2 = "가상물결중";
const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
/** 가상 학생(모두 중2) — [이름, 학교, 1학기 중간, 1학기 기말] */
const STU: [string, string, number, number][] = [
  ["가상걷기갑", SCH, 100, 96], ["가상걷기을", SCH, 92, 100], ["가상걷기병", SCH, 85, 90], ["가상걷기정", SCH, 71, 78], ["가상물결무", SCH2, 60, 64],
];
const EXAMS = ["1학기 중간", "1학기 기말"] as const;

// ---- 손 계산(학교 표 · 통계는 점수 셈만 — 화면 계산 파일을 쓰지 않는다) ----
const r1 = (x: number) => String(Math.round(x * 10) / 10);
const pc = (a: number, b: number) => `${Math.round(a * 1000 / b) / 10}%`;
function hand(xs: number[]) {
  const n = xs.length, avg = xs.reduce((a, b) => a + b, 0) / n;
  const full = xs.filter((x) => x >= 100).length, p90 = xs.filter((x) => x >= 90).length;
  return { n, avg: r1(avg), full, p90, p90t: [`${p90}`, pc(p90, n)], max: Math.max(...xs), min: Math.min(...xs), fullPc: pc(full, n), p90Pc: pc(p90, n) };
}
const at = (k: 0 | 1, sch?: string) => STU.filter((s) => !sch || s[1] === sch).map((s) => s[2 + k]);

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws: WS, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

test.beforeAll(() => {
  resetDb();
  sql(`update core.workspace_areas set ready = true where area = 'scores_naesin' and workspace_id = '${WS}'`);
});
test.afterAll(() => {
  sql(`update core.workspace_areas set ready = false where area = 'scores_naesin'`);
});

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string; ms: number }
const steps: Step[] = [];
let clicks = 0, typed = 0, tStep = Date.now();
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => {
  steps.push({ step, clicks, typed, kept, note, ms: Date.now() - tStep });
  console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`);
  clicks = 0; typed = 0; tStep = Date.now();
};
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const nav = (page: Page) => page.getByRole("navigation", { name: "내신 화면" });
const exam = (page: Page, name: string) => page.getByRole("group", { name: "시험" }).getByRole("button", { name: new RegExp(`^${name}`) });
const flat = (page: Page) => async () => (await page.locator(".main").innerText()).replace(/\s+/g, "");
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
/** 표 한 줄의 칸 글자(공백 정리) */
const cells = (row: Locator) => row.locator("td").evaluateAll((tds) => tds.map((td) => (td.textContent ?? "").replace(/\s+/g, " ").trim()));

test("준비: 선생님 계정(작업공간 A 내신 관리 — 센터 둘 · 학생 열람) · 수학 과목 · 가상 학교 둘 · 가상 학생 다섯(중2)", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  const cs = (await call(request, "me")).centers as J[];
  const cid = (nm: string) => String(cs.find((c) => c.workspace_id === WS && c.name === nm)!.id);
  S.c1 = cid(C1); S.c2 = cid(C2);
  await token(request, "nwa-adm@test.kr", "가상내신선생");
  await call(request, "userSave", { email: "nwa-adm@test.kr", status: "approved", memberships: [
    { workspace_id: WS, area: "scores_naesin", role: "admin", center_ids: [Number(S.c1), Number(S.c2)] },
    { workspace_id: WS, area: "homepage_push", role: "admin", center_ids: [Number(S.c1), Number(S.c2)] }, // 보내기는 따로 준 권한(원장님 12-24)
    { workspace_id: WS, area: "students", role: "viewer", center_ids: [Number(S.c1), Number(S.c2)] }] });
  await call(request, "naesinSubjectSave", { center_id: Number(S.c1), name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${S.c1}, '${SCH}', '중'), ('${WS}', ${S.c1}, '${SCH2}', '중')`);
  for (const [nm, sch] of STU) await call(request, "studentSave", { name: nm, center_id: Number(S.c1), school_name: sch, entry_year: year - 1 });
});

test("작업공간 A 내신: 성적 입력(시험 둘) → 성적 통계 → 학교별 추이 → 학생별 추이 → 우수자 명단", async ({ browser }) => {
  test.setTimeout(300_000);
  const ctx = await browser.newContext({ baseURL: WEB, viewport: { width: 1707, height: 960 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  await prepare(page);
  await homepageOn(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, "nwa-adm@test.kr", "가상내신선생");
  await page.goto(`/#/${WS}/home`);
  await idle(page);

  // 1. 성적 입력: 위 메뉴 [내신] → 센터(둘 중 달빛) → 시험 [1학기 중간] → 새 줄마다 학교 · 학년 · 이름 · 점수
  await press(page.locator(".top .menu").getByRole("link", { name: "내신", exact: true }));
  await expect(page.locator(".main h1")).toHaveText("성적 입력");
  await expect(page.getByLabel("학년도")).toBeVisible();
  const center = page.getByLabel("센터");
  await expect(center, "작업공간 A · 센터 둘을 맡으면 센터 고르기").toBeVisible();
  if ((await center.inputValue()) !== S.c1) await pick(center, S.c1);
  await expect(page.getByLabel("과목")).toHaveValue("수학");
  for (const [k, ex] of EXAMS.entries()) {
    await press(exam(page, ex));
    await expect(exam(page, ex)).toHaveAttribute("aria-pressed", "true");
    await idle(page);
    for (const s of STU) {
      const [nm, sch] = s;
      await pick(page.getByLabel("새 줄 학교").first(), { label: sch });
      await pick(page.getByLabel("새 줄 학년").first(), "2");
      await type(page.getByLabel("새 줄 이름").first(), nm);
      await press(page.getByRole("option", { name: new RegExp(`^${nm}`) }).first());
      const cell = page.getByLabel(`${sch} 중2 ${nm} 점수`);
      await expect(cell).toBeVisible();
      await type(cell, String(s[2 + k]));
      await cell.blur();
      await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
    }
    if (k === 0) await shot(page, "성적입력_1학기중간");
  }
  await page.reload();
  await idle(page);
  await expect(exam(page, EXAMS[1]), "새로 고친 뒤에도 고른 시험").toHaveAttribute("aria-pressed", "true");
  for (const s of STU) await expect(page.getByLabel(`${s[1]} 중2 ${s[0]} 점수`), `새로 고친 뒤 ${s[0]} 기말`).toHaveValue(String(s[3]));
  await shot(page, "성적입력_1학기기말_새로고침뒤");
  done("1. 성적 입력(센터 · 시험 둘 × 새 줄 다섯: 학교 · 학년 · 이름 · 점수)", "남음(시험 · 점수 다섯)", "같은 학교 학생도 줄마다 학교 · 학년을 다시 고름");

  // 2. 성적 통계: 1학기 기말 — 위 요약 줄 · 학교·학년별 표(손 계산)
  await press(nav(page).getByRole("link", { name: "성적 통계" }));
  await expect(page.locator(".main h1")).toHaveText("성적 통계");
  await idle(page);
  const all1 = hand(at(1)), a1 = hand(at(1, SCH)), b1 = hand(at(1, SCH2));
  await expect.poll(flat(page)).toContain(`평균${all1.avg}점`);
  for (const t of [`최고${all1.max}·최저${all1.min}`, `만점${all1.full}명응시한학생의${all1.fullPc}`, `90점이상${all1.p90}명응시한학생의${all1.p90Pc}`]) expect(await flat(page)(), t).toContain(t);
  const bySch = page.locator(".card", { has: page.getByRole("heading", { name: "학교·학년별" }) }).locator("tbody tr");
  await expect(bySch).toHaveCount(2);
  const sRows = await Promise.all([0, 1].map(async (i) => cells(bySch.nth(i))));
  const want = [[SCH, "2", `${a1.n}`, a1.avg, `${a1.full}`, ...a1.p90t], [SCH2, "2", `${b1.n}`, b1.avg, `${b1.full}`, ...b1.p90t]];
  expect(sRows.map((r) => r.map((c) => c.replace(/학년$/, "").replace(/^중/, ""))).sort(), "학교·학년별 = 손 계산").toEqual(want.sort());
  await shot(page, "성적통계_1학기기말");
  done("2. 성적 통계(1학기 기말)", "-", `손 계산 평균 ${all1.avg} · 최고 ${all1.max} · 최저 ${all1.min} · 만점 ${all1.full} · 90점 이상 ${all1.p90}`);

  // 3. 학교별 추이: 학교를 안 고르면 센터 전체 회차별 표 → 학교 [가상걷기중] 을 고르면 그 학교 표(손 계산)
  await press(nav(page).getByRole("link", { name: "학교별 추이" }));
  await expect(page.locator(".main h1")).toHaveText("학교별 추이");
  await idle(page);
  const trendRows = page.locator(".card", { has: page.getByRole("heading", { name: "시험별 표" }) }).locator("tbody tr");
  const trendWant = (sch?: string) => [0, 1].map((k) => { const h = hand(at(k as 0 | 1, sch)); return [`${h.n}`, h.avg, `${h.full}`, ...h.p90t, `${h.max}`, `${h.min}`]; });
  await expect(trendRows).toHaveCount(2);
  const tAll = await Promise.all([0, 1].map(async (i) => (await cells(trendRows.nth(i))).slice(1)));
  expect(tAll, "센터 전체 회차별 = 손 계산").toEqual(trendWant());
  const tLabels = await Promise.all([0, 1].map(async (i) => (await cells(trendRows.nth(i)))[0]));
  await shot(page, "학교별추이_센터전체");
  const schSel = page.getByLabel("학교", { exact: true });
  await pick(schSel, { label: SCH });
  await expect.poll(async () => (await cells(trendRows.nth(0))).slice(1)).toEqual(trendWant(SCH)[0]);
  expect((await cells(trendRows.nth(1))).slice(1), `${SCH} 회차별 = 손 계산`).toEqual(trendWant(SCH)[1]);
  await shot(page, "학교별추이_가상걷기중");
  done("3. 학교별 추이(센터 전체 → 학교 고르기)", "-", `회차 ${tLabels.join(" · ")}: 응시 · 평균 · 만점 · 90점 이상 · 최고 · 최저 = 손 계산`);

  // 4. 학생별 추이: (학교는 조건 줄 그대로) 학교 표 = 학생 × 회차 · 직전 대비 → 이름을 눌러 한 학생(같은 학교·학년 평균)
  await press(nav(page).getByRole("link", { name: "학생별 추이" }));
  await expect(page.locator(".main h1")).toHaveText("학생별 추이");
  await idle(page);
  const st = page.locator("table.nr-st tbody tr");
  await expect(st).toHaveCount(4);
  const diffTxt = (a: number, b: number) => (b > a ? `↑${r1(b - a)}` : b < a ? `↓${r1(a - b)}` : "→");
  for (const [nm, , a, b] of STU.filter((s) => s[1] === SCH)) {
    const c = await cells(st.filter({ hasText: nm }));
    expect([c[0], c[1], c[2], c[3], c[5]], `${nm} 학교 표`).toEqual([nm, "2", String(a), String(b), diffTxt(a, b)]);
  }
  await shot(page, "학생별추이_학교표");
  await press(st.filter({ hasText: "가상걷기정" }).getByRole("link", { name: "가상걷기정" }));
  const pt = page.locator(".main table.nr-tbl").last().locator("tbody tr");
  await expect(pt).toHaveCount(2);
  for (const k of [0, 1] as const) {
    const c = await cells(pt.nth(k));
    // 회차 · 학년 · 점수 · 점수 범위 · 같은 학교·학년 평균(그 회차 · 가상걷기중 중2 넷)
    expect([c[1], c[2], c[4]], `가상걷기정 ${EXAMS[k]}`).toEqual(["2", String(STU[3][2 + k]), hand(at(k, SCH)).avg]);
  }
  await shot(page, "학생별추이_가상걷기정");
  done("4. 학생별 추이(학교 표 → 이름 누름 → 한 학생)", "-", "직전 대비(갑 ↓4 · 을 ↑8 · 병 ↑5 · 정 ↑7) · 같은 학교·학년 평균 = 손 계산");

  // 5. 우수자 명단(1학기 기말, 기준 90점 이상): 센터 전체 · 점수 → 학교 → 이름 차례 · 이름 가림 · 학교 줄을 누르면 그 학교만 · [홈페이지에 명단 보내기](작업공간 A · 보내기 권한)
  await press(nav(page).getByRole("link", { name: "우수자 명단" }));
  await expect(page.locator(".main h1")).toHaveText("우수자 명단");
  await idle(page);
  const list = page.getByRole("table", { name: "우수자 명단" }).locator("tbody tr");
  const top = STU.filter((s) => s[3] >= 90).sort((a, b) => b[3] - a[3]);
  await expect(list).toHaveCount(top.length);
  const got = await Promise.all(top.map(async (_, i) => cells(list.nth(i))));
  expect(got.map((c) => [c[1], c[3]]), "90점 이상 = 손 계산(점수 높은 차례)").toEqual(top.map((s) => [s[1], String(s[3])]));
  for (const [i, s] of top.entries()) expect(got[i][0], "이름 가림").toBe(`${s[0][0]}OOO${s[0].slice(-1)}`);
  await expect(page.getByRole("button", { name: /홈페이지에 명단 보내기/ }), "작업공간 A · 보내기 권한 = 보내기 단추 있음").toBeVisible();
  await shot(page, "우수자명단_90");
  const foot = page.getByRole("table", { name: "학교별 우수자 수" });
  await expect(foot.locator("tbody tr")).toHaveCount(1); // 90점 이상은 가상걷기중만(가상물결중 64)
  await press(foot.locator("tbody tr").first());
  await expect(list).toHaveCount(top.length);
  await type(page.getByLabel("기준 점수"), "100");
  await page.getByLabel("기준 점수").press("Enter");
  await expect(list).toHaveCount(1);
  await expect(page.getByRole("button", { name: /홈페이지에 명단 보내기/ }), "기준 100(만점) = 규격 값 → 보내기 단추 켜짐").toBeEnabled();
  await page.reload();
  await idle(page);
  await expect(page.getByLabel("기준 점수"), "새로 고친 뒤에도 기준 100").toHaveValue("100");
  await expect(list).toHaveCount(1);
  await shot(page, "우수자명단_만점_새로고침뒤");
  done("5. 우수자 명단(90점 이상 → 학교 줄 → 기준 100)", "기준 점수 남음(주소)", `90점 이상 ${top.length}명 · 만점 1명(가상걷기을)`);
  await ctx.close();
});

test("걸음 표 출력", () => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1));
  console.log(["| 걸음 | 누름 | 글자 칸 | 새로 고친 뒤 | 메모 |", "|---|---|---|---|---|", ...steps.map((s) => `| ${s.step} | ${s.clicks} | ${s.typed} | ${s.kept} | ${s.note} |`)].join("\n"));
});
