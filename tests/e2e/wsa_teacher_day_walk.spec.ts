// 작업공간 A 선생님의 하루(총괄 task_88e7af50d67c): 센터 하나만 맡은 편집 선생님 계정으로 홈 → 학생 등록 · 고치기 → 내신 성적 입력
//   → 모의고사 성적 입력 · 성적표 → 생기부 올리기 · 진단 결과표 → 자소서 → 면접(예상질문 · 모의면접 일정) → 지원·합격 → 실전특강 주간 기록.
//   이미 걸은 A 차례는 원장 · 모든 센터 계정이었다(stu_walk · mock_walk · lecture_walk = 원장, adm_walk = 모든 센터 입시 관리,
//   naesin_walk_a = 센터 둘 관리, teacher_walk = 센터 하나 선생님은 홈 · 입시 할 일만). 여기서는 센터 하나(달빛)만 맡은 편집 선생님으로 끝까지 누르고
//   둘째 센터(물빛) 학생이 학생 · 내신 · 모의고사 · 입시 · 실전특강 화면에 새어 나오지 않는지 · 홈의 수와 화면의 수가 같은지를 본다.
//   볼 것: 새로 고친 뒤 값 · 눌러도 아무 일 없는 단추 · 권한 없는 단추 · 500/NaN/undefined.
// AI 는 시험 서버 안의 가짜(tests/local/fake_ai.ts — 실제 키 없음). 자료는 모두 가상. 사진은 작업공간 · 씨앗 센터 이름을 가린다(1707).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect as baseExpect, test, type Locator, type Page } from "@playwright/test";
import { apiCall, type J, token } from "./daily_kit";
import { loginAs, prepare, resetDb } from "./fixtures";
import { calYear } from "./naesin_year";
const kstDay = (t = Date.now()) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);

const expect = baseExpect.configure({ timeout: 15_000 });
test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });
const WS = "weiz";
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/wsa_teacher_day_walk`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
const S: J = {};
const T = { email: "wa-day@test.kr", name: "가상에이쌤" };
const SCH = "가상에이중학교", SCI = "가상에이과학고";
const MINE = ["가상에이갑", "가상에이을", "가상에이병"], OTHER = "가상에이정"; // 앞 셋 = 달빛(선생님 센터) · 정 = 물빛(둘째 센터)
const year = calYear;
const call = (rq: Parameters<typeof token>[0], action: string, body: J = {}) => apiCall(rq, action, body, S.owner, WS);
const addDays = (d: string, k: number) => new Date(Date.parse(d) + k * 864e5).toISOString().slice(0, 10);
/** fake_ai.ts 표지(adm_walk 와 같은 글) */
const PROMPTS: Record<string, string> = { pdf: "PDF 지시문", common: "공통 지시문", area1: "<<A1>>", area2: "<<A2>>", area3: "<<A3>>", gate: "<<GATE>>", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}",
  iq_ps: "<<IQ>>", iq_record: "<<IQ>>", essay_help: "<<ESSAY>>", essay_check: "<<ESSAY>>" };

// ---- 걸음 기록 ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v as never); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); console.log(`[걸음] ${step} | ${clicks} | ${typed} | ${kept} | ${note}`); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const idle = (page: Page) => expect(page.locator(".loading, main.main[aria-busy=true]")).toHaveCount(0, { timeout: 30_000 });
const top = (page: Page, name: string) => page.locator(".top .menu").getByRole("link", { name, exact: true });
const toast = (page: Page) => page.locator("#toasts .toast").last();
const rows = (page: Page) => page.locator(".content table.t tbody tr");
const row = (page: Page, who: string) => rows(page).filter({ has: page.getByText(who, { exact: true }) });
const maskWs = (page: Page) => page.addStyleTag({ content: ".top .ws-switch [role=tab]{font-size:0}.top .ws-switch [role=tab]::after{font-size:13px}.top .ws-switch [role=tab]:nth-child(1)::after{content:'작업공간 A'}.top .ws-switch [role=tab]:nth-child(2)::after{content:'작업공간 B'}.top .chip.wsname{font-size:0 !important}.top .chip.wsname::after{content:'작업공간 A';font-size:12px !important}" });
let n = 0;
async function shot(page: Page, name: string, full = false) {
  mkdirSync(OUT, { recursive: true });
  n++;
  await maskWs(page);
  // 시드 센터 이름은 실제 이름처럼 보여 사진에서 가린다(가상 센터 달빛 · 물빛만 보이게)
  await page.evaluate((hide: string[]) => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let t = w.nextNode(); t; t = w.nextNode()) for (const h of hide) if (t.nodeValue?.includes(h)) t.nodeValue = t.nodeValue.split(h).join("센터"); }, (S.hide ?? []) as string[]);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/${String(n).padStart(2, "0")}_${name}.png`, fullPage: full });
}
/** 화면 본문에 깨진 값이 없는가 */
async function clean(page: Page, where: string, other = false) {
  const t = await page.locator(".content, .main").first().innerText();
  expect.soft(t, `${where}: NaN · undefined · null · Infinity`).not.toMatch(/NaN|undefined|\bnull\b|Infinity|\[object Object\]/);
  if (!other) expect.soft(t, `${where}: 둘째 센터 학생`).not.toContain(OTHER);
}
const BAD: string[] = [];
async function teacher(page: Page) {
  await prepare(page);
  page.on("response", async (r) => { if (r.status() >= 500) BAD.push(`${r.status()} ${(r.request().postData() ?? "").replace(/"token":"[^"]+"/, "").slice(0, 120)}`); });
  page.on("pageerror", (e) => BAD.push(`pageerror ${e.message.slice(0, 160)}`));
  await page.setViewportSize({ width: 1707, height: 960 });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
  await loginAs(page, T.email, T.name);
  await page.goto(`/#/${WS}/home`);
  await idle(page);
}
async function homeKey(page: Page, sel: string): Promise<string> {
  await page.goto(`/#/${WS}/home`);
  await expect(page.locator(".pg, .home-todo, .ht-g").first()).toBeVisible({ timeout: 30_000 });
  await idle(page);
  const g = page.locator(sel);
  return (await g.count()) ? (await g.first().innerText()).replace(/\s+/g, " ") : "";
}
const num = (s: string, re: RegExp) => Number((s.match(re)?.[1] ?? "-1").replace(/,/g, ""));

test.beforeAll(() => {
  resetDb();
  mkdirSync(OUT, { recursive: true });
  sql(`update core.workspace_areas set ready = true where workspace_id = '${WS}'`);
  sql(`insert into core.settings (key, value) values ('gemini_key', '"test-fake"'::jsonb), ('gemini_model', '"test-model"'::jsonb) on conflict (key) do update set value = excluded.value`);
  sql(`insert into ai.prompts (workspace_id, area, key, version, content) values ${Object.entries(PROMPTS).map(([k, c]) => `('${WS}', 'admission', '${k}', 1000, '${c}')`).join(", ")}`);
});
test.afterAll(() => {
  writeFileSync(`${OUT}/bad.txt`, BAD.join("\n"), "utf8");
  sql(`delete from ai.prompts where area = 'admission' and version = 1000`);
  sql(`delete from core.settings where key in ('gemini_key', 'gemini_model')`);
});

test("준비(다른 메뉴의 일): 센터 하나(달빛)만 맡은 편집 선생님 · 가상 학생 넷(달빛 셋 + 물빛 하나) · 내신 과목 · 모의고사 한 회 · 실전특강 반 · 회차", async ({ request }) => {
  test.setTimeout(240_000);
  S.owner = await token(request, "owner@test.kr", "원장");
  const cs = ((await call(request, "me")).centers as J[]).filter((c) => c.workspace_id === WS);
  S.c1 = cs.find((c) => c.name === "달빛(지역)")!.id; S.c2 = cs.find((c) => c.name === "물빛(지역)")!.id;
  S.hide = cs.map((c) => String(c.name)).filter((x) => !/달빛|물빛/.test(x));
  await token(request, T.email, T.name);
  const m = (area: string, role: string, center_ids: number[] | null) => ({ workspace_id: WS, area, role, center_ids });
  await call(request, "userSave", { email: T.email, name: T.name, status: "approved", memberships: [
    m("students", "editor", [S.c1]), m("scores_naesin", "editor", [S.c1]), m("scores_mock", "editor", [S.c1]), m("admission", "editor", [S.c1]),
    m("scores_weekly", "editor", [S.c1]), m("class", "viewer", [S.c1])] });
  S.ids = {} as Record<string, string>;
  for (const [nm, c] of [...MINE.map((x) => [x, S.c1] as const), [OTHER, S.c2] as const]) {
    const sid = (await call(request, "studentSave", { name: nm, center_id: c, school_name: SCH, entry_year: year - 1 })).id as string;
    S.ids[nm] = sid;
    await call(request, "studentTrackSave", { student_id: sid, school_year: year + 2 });
  }
  // 입시: 지원 학교(과학고) · 자소서 문항
  const adm = (await call(request, "admList", { y: "all" })).rows as J[];
  for (const nm of [...MINE, OTHER]) {
    const t = adm.find((x) => x.student_id === S.ids[nm]);
    if (t) await call(request, "admProfileSave", { track_id: t.track_id, ver: t.ver, target_school: SCI });
  }
  await call(request, "admEssaySchoolSave", { school_name: SCI, school_year: "", include_spaces: true, questions: [{ label: "지원 동기", content: "가상 문항: 지원 동기를 쓰세요.", limit_chars: 800, details: [] }] });
  // 내신: 두 센터 모두 같은 학교 · 수학 과목
  for (const c of [S.c1, S.c2]) {
    sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${WS}', ${c}, '${SCH}', '중') on conflict do nothing`);
    await call(request, "naesinSubjectSave", { center_id: c, name: "수학", layout: "basic" });
  }
  // 모의고사 한 회(문항 둘) · 응시 학생 넷(원장이 넣음 — 둘째 센터 학생이 선생님 화면에 새지 않는지)
  const aid = (await call(request, "mockCreate", { school_year: year + 1, round: 1, title: "가상에이 모의 1회" })).id as number;
  let g = await call(request, "mockGet", { id: aid });
  await call(request, "mockConfigSave", { id: aid, ver: g.exam.ver, revs: g.exam.revs, school_year: year + 1, round: 1, title: g.exam.title, date: addDays(kstDay(), -3), conv: { math: "120/40", sci: "80/40" }, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: [{ id: null, no: "1", area: "대수", max: 40 }], sci: [{ id: null, no: "1", area: "물리", max: 40 }] }, cutoffs: [] });
  g = await call(request, "mockTakerAdd", { id: aid, student_ids: [...MINE, OTHER].map((x) => S.ids[x]) });
  S.mock = aid;
  // 실전특강: 과정 · 학기 · 과목 · 반 · 이 선생님 강사 줄 · 지난 회차 하나(이 선생님 칸) · 반에 넷
  const c = (action: string, body: J = {}) => call(request, action, body);
  await c("staffSave", { name: T.name, email: T.email });
  await c("classSetup", { kind: "course", name: "가상에이 과정" });
  let mm = await c("classMeta");
  const course = (mm.courses as J[]).find((x) => x.name === "가상에이 과정").id;
  const today = kstDay();
  await c("classSetup", { kind: "term", course_id: course, name: "가상에이 학기", starts_on: addDays(today, -30), ends_on: addDays(today, 60) });
  await c("classSetup", { kind: "subject", course_id: course, name: "대수", category: "수학" });
  await c("classSetup", { kind: "class", course_id: course, name: "가상에이반" });
  mm = await c("classMeta", { course_id: course });
  const term = (mm.terms as J[]).find((t) => t.name === "가상에이 학기").id, sub = (mm.subjects as J[])[0].id, cls = (mm.classes as J[])[0].id;
  const stf = (mm.staff as J[]).find((s) => s.name === T.name).id;
  await c("sessionSave", { term_id: term, on_date: addDays(today, -2), start_t: "18:00", end_t: "20:00", week_label: "1주", mock: false, cells: [{ class_id: cls, subject_id: sub, staff_id: stf }] });
  await c("rosterAdd", { course_id: course, student_ids: [...MINE, OTHER].map((x) => S.ids[x]) });
  for (const r of (await c("rosterList", { course_id: course })).rows as J[]) await c("rosterSave", { course_id: course, student_id: r.student_id, ver: r.ver, class_id: cls });
  Object.assign(S, { course, term, cls });
});

test("1 홈 → 학생 목록: 기록 학생 = 목록 줄 = 달빛 셋 · 물빛 학생 없음", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await clean(page, "홈");
  await shot(page, "홈_선생님");
  const roster = await homeKey(page, '.pg[data-key="students"]');
  const rN = num(roster, /기록 학생\s*([\d,]+)/);
  await press(top(page, "학생"));
  await idle(page);
  await expect(row(page, MINE[0])).toHaveCount(1);
  const stu = await rows(page).allInnerTexts();
  await clean(page, "학생 목록");
  await shot(page, "학생목록_선생님");
  done("1. 홈 → 학생 목록", "-", `홈 재원 ${rN} · 목록 ${stu.length}줄 · 홈 글 ${roster.slice(0, 60)}`);
  expect.soft(rN, "홈 기록 학생 = 학생 목록 줄").toBe(stu.length);
  expect.soft(stu.length, "달빛 셋").toBe(MINE.length);
});

test("2 학생 등록 한 명(센터는 달빛뿐) → 정보 고치기(학교 · 연락처) → 새로 고침", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await press(top(page, "학생"));
  await idle(page);
  await press(page.locator("main").getByRole("button", { name: "+ 학생 등록" }));
  const d = page.getByRole("dialog", { name: "학생 등록" });
  await type(d.getByLabel("1번째 줄 이름"), "가상에이무");
  await type(d.getByLabel("1번째 줄 학교"), SCH);
  await pick(d.getByLabel("1번째 줄 학년"), { label: "중2" });
  const cSel = d.getByLabel("센터");
  const centers = (await cSel.count()) ? await cSel.locator("option").allTextContents() : [];
  await shot(page, "학생등록_창");
  await type(d.getByLabel("학생 연락처"), "010-0000-3333");
  await press(d.getByRole("button", { name: "등록", exact: true }));
  await expect(d).toHaveCount(0);
  await expect(row(page, "가상에이무")).toHaveCount(1);
  done("2a. 학생 등록 한 명", "-", `센터 고르기: ${centers.join(" / ") || "(칸 없음)"}`);
  expect.soft(centers.filter((x) => x.trim() && !/고르|선택/.test(x)), "센터는 달빛뿐").toEqual(["달빛(지역)"]);
  await press(row(page, "가상에이무").getByRole("link", { name: "가상에이무" }));
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "정보 고치기" }));
  const e = page.getByRole("dialog", { name: "학생 정보 고치기" });
  const eCenters = await e.getByRole("combobox", { name: "센터", exact: true }).locator("option").allTextContents().catch(() => [] as string[]);
  await type(e.getByLabel("학교", { exact: true }), "가상에이새중학교");
  await type(e.getByLabel("학부모 연락처", { exact: true }), "010-0000-4444");
  await press(e.getByRole("button", { name: "저장", exact: true }));
  await expect(e).toHaveCount(0);
  await page.reload(); await idle(page);
  const facts = (await page.locator(".content").innerText()).replace(/\s+/g, " ");
  expect.soft(facts).toContain("가상에이새중");
  expect.soft(facts).toContain("010-0000-4444");
  await clean(page, "학생 한 명");
  await shot(page, "학생_고친뒤");
  done("2b. 정보 고치기(학교 · 학부모 연락처)", "새로 고친 뒤 남음", `고치기 창 센터: ${eCenters.join(" / ") || "(칸 없음)"}`);
  expect.soft(eCenters.filter((x) => x.trim()), "고치기 창 센터도 달빛뿐").toEqual(["달빛(지역)"]);
});

test("3 내신: 성적 입력 둘 → 새로 고침 · 이름 고르기에 물빛 학생 없음 · 센터 고르기", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await press(top(page, "내신"));
  await expect(page.getByLabel("학년도")).toBeVisible({ timeout: 30_000 });
  await idle(page);
  const cSel = page.locator(".head").getByLabel("센터");
  const centers = (await cSel.count()) ? await cSel.locator("option").allTextContents() : [];
  await shot(page, "내신_첫화면");
  const sc: Record<string, string> = { [MINE[0]]: "91", [MINE[2]]: "87.5" };
  let offered = "";
  for (const [nm, v] of Object.entries(sc)) {
    await pick(page.getByLabel("새 줄 학교").first(), { label: SCH.replace(/학교$/, "") }).catch(async () => pick(page.getByLabel("새 줄 학교").first(), { label: SCH }));
    await pick(page.getByLabel("새 줄 학년").first(), "2");
    await type(page.getByLabel("새 줄 이름").first(), "가상에이");
    await expect(page.getByRole("option", { name: /^가상에이[갑을병정무]/ }).first()).toBeVisible();
    offered = (await page.getByRole("option", { name: /^가상에이[갑을병정무]/ }).evaluateAll((os) => os.map((x) => (x.textContent ?? "").trim().split(/\s+/)[0]))).join(" / ");
    await type(page.getByLabel("새 줄 이름").first(), nm);
    await press(page.getByRole("option", { name: new RegExp(`^${nm}`) }).first());
    const cell = page.getByLabel(new RegExp(`중2 ${nm} 점수$`));
    await type(cell, v);
    await cell.blur();
    await expect(page.locator(".hsave .savest")).toHaveText("저장됨");
  }
  expect.soft(offered, "이름 고르기에 물빛 학생 없음").not.toContain(OTHER);
  await page.reload(); await idle(page);
  for (const [nm, v] of Object.entries(sc)) await expect(page.getByLabel(new RegExp(`중2 ${nm} 점수$`))).toHaveValue(v);
  await clean(page, "내신 성적 입력");
  await shot(page, "내신_입력_새로고침뒤");
  done("3. 내신 → 새 줄 × 2(학교 · 학년 · 이름 · 점수)", "새로 고친 뒤 남음", `센터 고르기: ${centers.join(" / ") || "(칸 없음)"} · 이름 고르기: ${offered}`);
});

test("4 모의고사: 성적 입력(모의는 센터 전체) → 새로 고침 → 종합성적 → 성적표 보기", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await press(top(page, "모의고사"));
  await idle(page);
  await page.goto(`/#/${WS}/mock/${S.mock}/input`);
  await idle(page);
  const trs = page.locator("table.mki tbody tr");
  await expect(trs.first()).toBeVisible({ timeout: 30_000 });
  const names = await trs.allInnerTexts();
  await shot(page, "모의_성적입력");
  const sc = (nm: string, sb: string) => page.getByLabel(`${nm} ${sb} 1번`, { exact: true });
  const tab = page.getByRole("tab", { name: "전체" });
  if (await tab.count()) await press(tab);
  await type(sc(MINE[0], "수학"), "30"); await type(sc(MINE[0], "과학"), "20");
  await type(sc(MINE[1], "수학"), "10");
  await sc(MINE[1], "수학").press("Tab");
  await expect(page.locator(".hsave .savest, .head .savest").first()).toHaveText("저장됨", { timeout: 20_000 });
  await page.reload(); await idle(page);
  await expect(sc(MINE[0], "수학")).toHaveValue("30");
  await expect(sc(MINE[0], "과학")).toHaveValue("20");
  await clean(page, "모의고사 성적 입력", true); // 모의는 센터 전체(계획서 537 결정) — 대신 물빛 줄 칸은 못 고쳐야 함
  const oth = sc(OTHER, "수학");
  const othEd = (await oth.count()) ? await oth.isEditable() : false;
  // scores_mock 은 센터 범위를 쓰지 않는 영역(uses_centers 꺼짐 · 계획서 537) — 칸이 열리는 것은 결정대로. 보고에 적기만 한다.
  done("4a. 모의고사 → 성적 입력 칸 셋", "새로 고친 뒤 남음", `줄 ${names.length}개 · 물빛 줄 ${names.some((x) => x.includes(OTHER)) ? "보임(결정대로)" : "없음"} · 물빛 칸 입력 ${othEd ? "됨" : "막힘"}`);
  // 학생 넣기 창: 물빛 학생은 후보에 없음
  const add = page.getByRole("button", { name: "+ 학생 넣기" }).first();
  if (await add.count()) {
    await press(add);
    const ad = page.getByRole("dialog", { name: "학생 넣기" });
    await type(ad.getByLabel("이름 검색"), "가상에이");
    await press(ad.getByRole("button", { name: "검색" }));
    await page.waitForTimeout(800);
    const cand = (await ad.locator("label.item").allInnerTexts()).join(" / ");
    await shot(page, "모의_학생넣기_찾기");
    done("4b. + 학생 넣기 → 이름 찾기", "-", cand || "(후보 없음)");
    expect.soft(cand, "학생 넣기 후보에 물빛 학생 없음").not.toContain(OTHER);
    await page.keyboard.press("Escape");
  }
  await page.goto(`/#/${WS}/mock/${S.mock}/total`); await idle(page);
  await clean(page, "종합성적", true);
  await shot(page, "모의_종합성적");
  const tot = (await page.locator(".content").innerText()).replace(/\s+/g, " ");
  done("4c. 종합성적", "-", tot.slice(0, 120));
  await page.goto(`/#/${WS}/mock/${S.mock}/report`); await idle(page);
  await clean(page, "성적표 목록", true);
  const see = page.locator(".content tbody tr").filter({ hasText: MINE[0] }).getByRole("button", { name: /보기/ });
  await press(see);
  const pv = page.getByRole("dialog").last();
  await expect(pv).toContainText(MINE[0]);
  await page.waitForTimeout(800);
  expect.soft(await pv.innerText()).not.toMatch(/NaN|undefined/);
  await shot(page, "모의_성적표_보기");
  await press(pv.getByRole("button", { name: "닫기" }));
  done("4d. 성적표 → 보기", "-");
});

test("5 생기부 올리기 · 진단(가짜 AI) → 결과표 · 자소서 쓰기 → 면접 예상질문 · 모의면접 일정 → 지원·합격", async ({ page, browser }) => {
  test.setTimeout(600_000);
  await teacher(page);
  const who = MINE[0];
  await press(top(page, "생기부"));
  await idle(page);
  if (!(await row(page, who).count())) { await page.goto(`/#/${WS}/record?y=all`); await idle(page); }
  await expect(row(page, who)).toBeVisible();
  await clean(page, "생기부 목록");
  await shot(page, "생기부_목록");
  const [fc] = await Promise.all([page.waitForEvent("filechooser"), press(row(page, who).getByRole("button", { name: "생기부 올리기" }))]);
  await fc.setFiles({ name: "가상에이.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4 가상 에이 생기부 ${who} ${SCH}`) });
  const up = page.getByRole("dialog", { name: `${who} 생기부 올리기` });
  await pick(up.getByLabel("반영 학기"), "ALL");
  // 편집 선생님: [올리기]만(진단은 관리 권한 — upload.ts). [올리고 진단하기]는 보이지 않아야 함
  expect.soft(await up.getByRole("button", { name: "올리고 진단하기" }).count(), "편집 선생님에게 올리고 진단하기 없음").toBe(0);
  await press(up.getByRole("button", { name: "올리기", exact: true }));
  await expect(up).toHaveCount(0, { timeout: 60_000 });
  await page.reload(); await idle(page);
  const upTxt = (await row(page, who).innerText()).replace(/\s+/g, " ");
  const diagBtn = await row(page, who).getByRole("button", { name: "진단하기" }).count();
  expect.soft(diagBtn, "편집 선생님 줄에 진단하기 단추 없음").toBe(0);
  await shot(page, "생기부_올린뒤");
  done("5a. 생기부 올리기(전 학기) → 올리기", "새로 고친 뒤 남음", `줄: ${upTxt.slice(0, 100)} · 진단하기 단추 ${diagBtn ? "보임" : "없음"}`);
  // 진단은 관리 권한(원장)이 한다 — 같은 브라우저의 다른 창(가짜 AI)
  {
    const oc = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const op = await oc.newPage();
    await prepare(op);
    await op.goto("/");
    await expect(op.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeVisible({ timeout: 60_000 });
    await loginAs(op, "owner@test.kr", "원장");
    await op.goto(`/#/${WS}/record?y=all`); await idle(op);
    // [진단하기] → 학생 화면으로 옮겨 3초마다 작업 확인(admJobGet) — 끝날 때까지 그 화면에 둔다
    const fin = op.waitForResponse(async (r) => { if (!(r.request().postData() ?? "").includes("admJobGet")) return false; try { const j = (await r.json()).job; return ["done", "failed", "stopped"].includes(j?.status); } catch { return false; } }, { timeout: 180_000 });
    await row(op, who).getByRole("button", { name: "진단하기" }).click();
    // 가짜 AI 의 생기부 글은 1학년뿐인데 3-1까지로 골랐으므로 시작 전에 한 번 묻는다
    await op.getByRole("dialog", { name: "반영 학기 확인" }).getByRole("button", { name: "없는 학기는 만점으로 치고 진단하기" }).click({ timeout: 60_000 });
    const jr = await (await fin).json();
    expect(jr.job.status, `원장 진단 작업: ${jr.job.error ?? ""}`).toBe("done");
    await oc.close();
  }
  await page.reload(); await idle(page);
  await expect(row(page, who).getByRole("link", { name: "결과표 보기" }), "원장 진단 뒤 선생님 화면에 결과표").toBeVisible({ timeout: 30_000 });
  const scoreTxt = (await row(page, who).innerText()).replace(/\s+/g, " ");
  done("5a2. (원장이 진단한 뒤) 선생님 목록에 결과표 보기", "새로 고친 뒤 남음", scoreTxt.slice(0, 100));
  await press(row(page, who).getByRole("link", { name: "결과표 보기" }));
  const rep = page.getByRole("dialog", { name: "진단 결과표" });
  await expect(rep.locator(".dg-ring .c b").first()).toBeVisible();
  const tabs = await rep.getByRole("tab").allInnerTexts();
  expect(tabs, "선생님도 점수 근거 탭이 있음(점수는 없음)").toEqual(["학부모용", "선생님용", "점수 근거"]);
  expect.soft(await rep.innerText()).not.toMatch(/NaN|undefined/);
  await shot(page, "생기부_결과표");
  await press(rep.getByRole("button", { name: "닫기" }));
  done("5b. 결과표 보기", "-", `탭: ${tabs.join(" / ")}`);

  // 자소서
  await press(top(page, "자소서"));
  await idle(page);
  if (!(await row(page, who).count())) { await page.goto(`/#/${WS}/essay?y=all`); await idle(page); }
  await clean(page, "자소서 목록");
  await press(row(page, who).locator("td").first());
  await idle(page);
  const TXT = "가상 에이 학생이 쓴 지원 동기 첫 문단입니다.";
  await type(page.locator("textarea.ps-ta").first(), TXT);
  await press(page.getByRole("button", { name: "저장", exact: true }));
  await press(page.getByRole("dialog", { name: "자소서 저장" }).getByRole("button", { name: "저장", exact: true }));
  await expect(page.locator(".head .savest")).toHaveText("저장됨", { timeout: 15_000 });
  await page.reload(); await idle(page);
  await expect(page.locator("textarea.ps-ta").first(), "새로 고친 뒤 자소서 글").toHaveValue(TXT);
  await clean(page, "자소서 쓰기");
  await shot(page, "자소서_저장뒤");
  done("5c. 자소서 쓰기 → 저장", "새로 고친 뒤 남음");

  // 면접: 예상질문(가짜 AI) → 모의면접 일정
  await press(top(page, "면접"));
  await idle(page);
  if (!(await row(page, who).count())) {
    const t2 = page.locator(".head").getByRole("tab", { name: "과학고" });
    if (await t2.count()) { await press(t2); await idle(page); }
  }
  await clean(page, "면접 목록");
  await shot(page, "면접_목록");
  await press(row(page, who).locator("td").first());
  await idle(page);
  const kinds = page.getByRole("tablist", { name: "예상질문 종류" });
  await press(kinds.getByRole("tab", { name: /생기부로 만든/ }));
  // 질문 만들기는 관리 권한만(iqview.ts · 원장님 확정 12-19) — 편집 선생님에게는 단추가 없어야 하고, 빈 칸에 까닭이 보여야 한다
  await page.waitForTimeout(500);
  const mk = await page.getByRole("button", { name: /질문 만들기|^만들기$/ }).count();
  expect.soft(mk, "편집 선생님에게 질문 만들기 단추 없음").toBe(0);
  const iqTxt = (await page.locator(".content, .main").first().innerText()).replace(/\s+/g, " ");
  await clean(page, "면접 예상질문(편집)");
  await shot(page, "면접_예상질문_편집");
  const who2 = page.locator("[data-act=iq-make-who]");
  await expect(who2, "편집 선생님에게 누가 만드는지 한 줄").toHaveText("예상질문은 관리 권한 선생님이 만듭니다.");
  const emptyLine = (await who2.innerText()) + (iqTxt.includes("아직 없음") ? " (아직 없음)" : "");
  done("5d. 면접 → 학생 → 생기부 기반 예상질문(편집: 만들기 단추 없음)", "-", `단추 ${mk}개 · ${emptyLine}`);
  await page.goto(`/#/${WS}/interview/mock`);
  clicks++;
  await idle(page);
  await press(page.locator(".head").getByRole("button", { name: "+ 날짜 추가" }));
  const dd = page.getByRole("dialog", { name: "모의면접 날짜 추가" });
  await type(dd.getByLabel("날짜", { exact: true }), `${year + 2}-10-05`);
  await type(dd.getByLabel("시작", { exact: true }), "09:00");
  await type(dd.getByLabel("끝", { exact: true }), "10:00");
  await type(dd.getByLabel("면접관"), "가상면접관에이");
  await press(dd.getByRole("button", { name: "저장" }));
  await expect(dd).toHaveCount(0);
  const cell = page.getByLabel(/09:00 가상면접관에이 학생$/);
  await expect.poll(async () => (await cell.locator("option").allTextContents()).join(" / "), { timeout: 15_000 }).toContain(who);
  const opts = (await cell.locator("option").allTextContents()).join(" / ");
  expect.soft(opts, "모의면접 칸 고르기에 물빛 학생 없음").not.toContain(OTHER);
  await pick(cell, { label: (await cell.locator("option").allTextContents()).find((t) => t.startsWith(who))! });
  await expect(page.locator(".head .savest, .hsave .savest").first()).toHaveText("저장됨", { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(800);
  await page.reload(); await idle(page);
  await expect(page.getByLabel(/09:00 가상면접관에이 학생$/).locator("option:checked")).toContainText(who);
  await clean(page, "모의면접 일정");
  await shot(page, "면접_모의면접");
  done("5e. 모의면접 날짜 추가 → 칸에 학생", "새로 고친 뒤 남음", `칸 고르기: ${opts}`);

  // 지원·합격
  const p0 = await homeKey(page, '.ht-g[data-key="adm_pass"]');
  await press(top(page, "지원·합격"));
  await idle(page);
  if (!(await row(page, who).count())) { await page.goto(`/#/${WS}/apply?y=all`); await idle(page); }
  await clean(page, "지원·합격");
  const ks = page.getByLabel(new RegExp(`${who}.* 1차 합불$`));
  await pick(ks.first(), "합");
  await expect(page.locator(".head")).toContainText("저장됨", { timeout: 15_000 });
  await page.reload(); await idle(page);
  await expect(page.getByLabel(new RegExp(`${who}.* 1차 합불$`)).first()).toHaveValue("합");
  await shot(page, "지원합격_합");
  const p1 = await homeKey(page, '.ht-g[data-key="adm_pass"]');
  done("5f. 지원·합격 1차 합", "새로 고친 뒤 남음", `홈 결과 안 넣은 학생 앞: ${p0 || "없음"} / 뒤: ${p1 || "없음"}`);
});

test("6 실전특강 주간 기록: 이 선생님 칸 · 과제 넣기 → 새로 고침 · 평가 · 반편성 · 리포트(실전특강은 센터 범위 없음)", async ({ page }) => {
  test.setTimeout(300_000);
  await teacher(page);
  await press(top(page, "실전특강"));
  await idle(page);
  await page.goto(`/#/${WS}/class/${S.term}/week`);
  await idle(page);
  const hw = page.getByLabel(`${MINE[0]} 과제`, { exact: true });
  await expect(hw).toBeVisible({ timeout: 30_000 });
  const body = (await page.locator(".content").innerText()).replace(/\s+/g, " ");
  await shot(page, "주간기록_첫화면");
  await pick(hw, "A");
  await expect(page.locator(".head .savest, .hsave .savest").first()).toHaveText("저장됨", { timeout: 15_000 });
  await page.reload(); await idle(page);
  await expect(page.getByLabel(`${MINE[0]} 과제`, { exact: true })).toHaveValue("A");
  done("6a. 실전특강 → 주간 기록 → 과제 A", "새로 고친 뒤 남음", `물빛 학생 ${body.includes(OTHER) ? "보임" : "없음"}`);
  await clean(page, "주간 기록", true); // scores_weekly · class 는 센터 범위 없는 영역(결정대로)
  // 왼쪽 메뉴의 다른 화면(볼 수 있는 것만) — 물빛 학생 · 깨진 값
  const seen: string[] = [];
  for (const k of ["dash", "roster", "report", "overview"]) {
    await page.goto(`/#/${WS}/class/${S.term}/${k}`); await idle(page); await page.waitForTimeout(500);
    const t = (await page.locator(".content, .main").first().innerText()).replace(/\s+/g, " ");
    seen.push(`${k}: ${t.includes(OTHER) ? "물빛 보임" : "물빛 없음"}`);
    await clean(page, `실전특강 ${k}`, true);
    await shot(page, `실전특강_${k}`);
  }
  done("6b. 평가 · 학생·반편성 · 리포트 · 수업 현황", "-", seen.join(" | "));
  expect(BAD, "500 · 화면 오류").toEqual([]);
});
