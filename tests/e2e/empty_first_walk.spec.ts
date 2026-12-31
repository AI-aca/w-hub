// 빈 DB 에서 처음 쓰는 차례(총괄 12-23): 실전특강 자료 0 · 학생 명부만 있는 상태에서 화면마다 빈 첫 화면을 본다.
//   단계(앞 단계를 서버 기능으로 하나씩 채움): 0 과정 없음 → 1 과정 · 학기만 → 2 반 · 과목 · 강사 → 3 학생 넣음 → 5 주차 · 기록 한 칸 → 6 학기 모의고사 셋.
//   0 단계는 실전특강 모든 화면, 뒤 단계는 빈 안내가 바뀌는 화면만 연다: 서버 500 없음 · 화면 글에 NaN · undefined 없음 · 페이지 오류 없음,
//   빈 안내에는 그 단계로 가는 링크(과목·반 → 실전특강 설정 · 회차 → 날짜별 수업 · 수강생 → 학생·반편성 · 성적 → 주간 기록 · 보낸 날 적기 → 학생 리포트).
//   (모든 단계 × 모든 화면 걷기는 로컬에서 한 번 — 2026-12-23 보고서. 시험 시간 때문에 CI 에는 줄인 것만)
//   같은 눈으로 모의고사 · 내신 · 입시(작업공간 A) · 온라인 진단 · 일일보고(작업공간 B)의 빈 첫 화면.
// 자료는 모두 가상(가명 학생 · 가명 강사 · 가명 센터 '달빛(지역)'). 사진은 작업공간 이름을 가린다(PC 1707).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { seedTermMock } from "./term_mock_seed";
import { seedReport } from "./report_seed";
import { API, SIGN, WEB } from "./urls";

const expect = baseExpect.configure({ timeout: 20_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/empty_first_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
type J = Record<string, any>; // deno-lint-ignore no-explicit-any
const S: J = {};
const day = (n: number) => new Date(Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date())) + n * 864e5).toISOString().slice(0, 10);
/** 실전특강 화면(주소 키) — 왼쪽 메뉴 · 안쪽 탭 모두 */
const CLASS_KEYS = ["overview", "calendar", "summary", "detail", "byteacher", "math", "science", "syllabus", "letter", "roster", "week", "dash", "care", "report", "reportsend", "incidents", "requests", "setup", "rules"];
const BAD_WORDS = /NaN|undefined|\[object Object\]|Infinity/;

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz"): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: S.owner, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}
const MASK = ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}"
  + ".top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}";
type Seen = { stage: string; url: string; landed: string; h1: string; text: string; bad: string[]; e5xx: string[]; errors: string[]; stuck: boolean };
const SEEN: Seen[] = [];
let n = 0;
async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  n++;
  // 시험 DB 의 씨앗 센터 이름은 사진에서 가린다(가상 센터 달빛 · 물빛만 보이게). 이름은 서버에서 받은 것(S.hide)
  await page.evaluate((hide: string[]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) for (const h of hide) if (x.nodeValue?.includes(h)) x.nodeValue = x.nodeValue.split(h).join("센터"); }, S.hide ?? []);
  await page.addStyleTag({ content: MASK });
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(3, "0")}_${name.replace(/[\\/:*?"<>|]/g, "_")}.png` });
}
/** 한 화면을 열고 본 것을 모은다 */
async function look(page: Page, stage: string, url: string, name: string, watch: { e5xx: string[]; errors: string[] }) {
  watch.e5xx.length = 0; watch.errors.length = 0;
  await page.goto(url);
  // 다 읽을 때까지(불러오는 중 · 화면 바쁨 · 위 띠) — 30초 넘게 도는 화면은 '멈춤'으로 적는다
  const busy = page.locator(".loading, main.main[aria-busy=true], .net-bar");
  let stuck = false;
  await page.waitForTimeout(500);
  await expect(busy).toHaveCount(0, { timeout: 30_000 }).catch(() => { stuck = true; });
  const text = (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ").trim();
  const h1 = (await page.locator("main .head h1").first().innerText().catch(() => "")).trim();
  const bad = [...new Set((text.match(new RegExp(BAD_WORDS, "g")) ?? []))];
  SEEN.push({ stage, url, landed: page.url().replace(/^.*#/, "#"), h1, text: text.slice(0, 600), bad, e5xx: [...watch.e5xx], errors: [...watch.errors], stuck });
  await shot(page, `${stage}_${name}`);
}
function watchOf(page: Page) {
  const w = { e5xx: [] as string[], errors: [] as string[] };
  page.on("response", (r) => { if (r.status() >= 500) w.e5xx.push(`${r.status()} ${(r.request().postData() ?? "").slice(0, 80)}`); });
  page.on("console", (m) => { if (m.type() === "error") w.errors.push(m.text().slice(0, 200)); });
  page.on("pageerror", (e) => w.errors.push(`pageerror ${e.message.slice(0, 200)}`));
  return w;
}
async function open(page: Page) {
  await prepare(page);
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
}
async function classAll(page: Page, stage: string, keys = CLASS_KEYS, links: [string, string, RegExp][] = []) {
  const w = watchOf(page);
  await open(page);
  if (keys === CLASS_KEYS) await look(page, stage, "/#/weiz/class", "실전특강_첫주소", w);
  const t = S.term ?? 0;
  for (const k of keys) {
    await look(page, stage, `/#/weiz/class/${t}/${k}`, k, w);
    // 빈 안내의 길: 링크 이름 · 가는 주소(그 단계 화면)
    for (const [kk, name, to] of links) if (kk === k) await expect.soft(page.locator("main .empty a, main .note a").filter({ hasText: name }).first(), `${stage} ${k} '${name}' 링크`).toHaveAttribute("href", to);
  }
  dump();
}
const dump = () => { mkdirSync(OUT, { recursive: true }); writeFileSync(`${OUT}/seen.json`, JSON.stringify(SEEN, null, 1)); };
/** 화면마다: 500 없음 · NaN/undefined 없음 · 페이지 오류 없음 — 다 모은 뒤 한 번에 견준다(어느 화면이 걸렸는지 다 보이게) */
const checkSeen = (stage: string) => {
  const bad = SEEN.filter((s) => s.stage === stage && (s.bad.length || s.e5xx.length || s.stuck || s.errors.some((e) => e.startsWith("pageerror"))));
  expect.soft(bad.map((s) => `${s.url} → ${s.landed} | ${s.bad.join(",")} | ${s.e5xx.join(",")} | ${s.errors.join(",")}${s.stuck ? " | 멈춤" : ""}`), `${stage} 빈 화면 흠`).toEqual([]);
};

test.beforeAll(() => { resetDb(); });

test("준비: 학생 명부만(가상 학생 여섯) · 영역 켜기", async ({ request }) => {
  S.owner = await token(request, "owner@test.kr", "원장");
  sql(`update core.workspace_areas set ready = true`);
  const me = await call(request, "me");
  S.cid = (me.centers as J[]).find((c) => c.workspace_id === "weiz" && c.name === "달빛(지역)")!.id;
  S.hide = (me.centers as J[]).map((c) => String(c.name)).filter((x) => !/달빛|물빛/.test(x));
  S.stu = [];
  for (const nm of ["가상첫갑", "가상첫을", "가상첫병", "가상첫정", "가상첫무", "가상첫기"]) S.stu.push((await call(request, "studentSave", { name: nm, center_id: S.cid, school_name: "가상첫중학교", entry_year: 2026 })).id);
});

test("다른 메뉴의 빈 첫 화면: 모의고사 · 내신 · 입시(A) · 온라인 진단 · 일일보고(B)", async ({ page }) => {
  test.setTimeout(400_000);
  const w = watchOf(page);
  await open(page);
  for (const [u, nm] of [["/#/weiz/mock", "모의고사"], ["/#/weiz/naesin", "내신"], ["/#/weiz/record", "입시_생기부"], ["/#/weiz/essay", "입시_자소서"], ["/#/weiz/interview", "입시_면접"], ["/#/weiz/apply", "입시_지원합격"],
    ["/#/yonsei/diag", "B_온라인진단"], ["/#/yonsei/daily", "B_일일보고"], ["/#/yonsei/naesin", "B_내신"], ["/#/yonsei/record", "B_입시"], ["/#/weiz/home", "A_홈"], ["/#/yonsei/home", "B_홈"]]) {
    await look(page, "다른메뉴", u, nm, w);
    // 시험이 없는 모의고사 · 과목이 없는 내신: 만드는 곳으로 가는 링크
    if (nm === "모의고사") await expect.soft(page.locator("main .empty a", { hasText: "시험 목록" })).toHaveAttribute("href", /#\/weiz\/mock\/.*manage/);
    if (nm === "내신") await expect.soft(page.locator("main a", { hasText: "내신 설정" }).first()).toHaveAttribute("href", /#\/weiz\/naesin\/qsettings\?c=\d+$/); // 보던 센터 그대로
  }
  dump();
  checkSeen("다른메뉴");
});

test("0 과정 없음: 실전특강 모든 화면", async ({ page }) => {
  test.setTimeout(400_000);
  await classAll(page, "0과정없음");
  checkSeen("0과정없음");
});

test("1 과정 · 학기만", async ({ page, request }) => {
  test.setTimeout(400_000);
  await call(request, "classSetup", { kind: "course", name: "가상 첫과정" });
  const m = await call(request, "classMeta");
  S.course = m.courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: S.course, name: "가상 첫학기", starts_on: day(-20), ends_on: day(80) });
  S.term = (await call(request, "classMeta")).terms[0].id;
  await classAll(page, "1과정학기", ["overview", "calendar", "math", "syllabus", "roster", "week", "dash", "report"],
    [["math", "실전특강 설정", /\/setup$/], ["syllabus", "실전특강 설정", /\/setup$/], ["dash", "실전특강 설정", /\/setup$/], ["report", "실전특강 설정", /\/setup$/]]);
  checkSeen("1과정학기");
});

test("2 반 · 과목 · 선생님", async ({ page, request }) => {
  test.setTimeout(400_000);
  await call(request, "staffSave", { name: "가상첫강사" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "대수", category: "수학" });
  await call(request, "classSetup", { kind: "subject", course_id: S.course, name: "물리", category: "과학" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상첫1반" });
  await call(request, "classSetup", { kind: "class", course_id: S.course, name: "가상첫2반" });
  await classAll(page, "2반과목", ["overview", "calendar", "byteacher", "math", "week", "dash", "report", "reportsend"],
    [["calendar", "날짜별 수업", /\/detail$/], ["byteacher", "날짜별 수업", /\/detail$/], ["dash", "학생·반편성", /\/roster$/], ["reportsend", "학생 리포트", /\/report$/]]);
  checkSeen("2반과목");
});

test("3 학생 넣음(반 둘에 셋씩)", async ({ page, request }) => {
  test.setTimeout(400_000);
  const m = await call(request, "classMeta");
  S.cls = m.classes.map((c: J) => c.id);
  await call(request, "rosterAdd", { course_id: S.course, student_ids: S.stu });
  const rows = (await call(request, "rosterList", { course_id: S.course })).rows as J[];
  for (const [i, id] of (S.stu as string[]).entries()) {
    const r = rows.find((x) => x.student_id === id)!;
    await call(request, "rosterSave", { course_id: S.course, student_id: id, ver: r.ver, class_id: S.cls[i < 3 ? 0 : 1] });
  }
  await classAll(page, "3학생", ["dash", "care", "week"], [["dash", "주간 기록", /\/week$/]]);
  checkSeen("3학생");
});

test("5 주차(회차에 주차 이름) · 주간 기록 한 칸", async ({ page, request }) => {
  test.setTimeout(400_000);
  const m = await call(request, "classMeta");
  const sub = m.subjects.map((s: J) => s.id), tch = m.staff[0].id;
  S.sess = [];
  for (const [d, w] of [[day(-6), "1주"], [day(-2), "2주"]]) {
    const r = await call(request, "sessionSave", { term_id: S.term, on_date: d, start_t: "14:00", end_t: "16:00", week_label: w,
      cells: [{ class_id: S.cls[0], subject_id: sub[0], staff_id: tch }, { class_id: S.cls[1], subject_id: sub[1], staff_id: tch }] });
    S.sess.push(r.sessions.find((x: J) => x.on_date === d && x.week_label === w).id);
  }
  await call(request, "recordSave", { session_id: S.sess[0], class_id: S.cls[0], student_id: S.stu[0], field: "hw", value: "A" });
  await classAll(page, "5주차기록", ["byteacher", "week", "dash", "care", "report"]);
  checkSeen("5주차기록");
});

test("6 학기 모의고사 셋 잇기 · 리포트 하나", async ({ page, request }) => {
  test.setTimeout(400_000);
  for (const [k, d] of [day(-12), day(-5), day(-1)].entries()) {
    const rows = (S.stu as string[]).slice(0, 4).map((id, i) => ({ student_id: id, m: 20 + i * 3, s: 15 + i }));
    await seedTermMock((a, b) => call(request, a, b), { term_id: S.term, school_year: 2026, round: k + 1, date: d, mathMax: 40, sciMax: 30, rows, title: `가상 첫모의 ${k + 1}회` });
  }
  await seedReport((a, b) => call(request, a, b), S.term);
  await classAll(page, "6모의고사", ["calendar", "dash", "care", "report", "reportsend"]);
  checkSeen("6모의고사");
});
