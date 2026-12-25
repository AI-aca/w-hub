// 선생님 일 차례 걷기(PC 1707, 총괄 지시 12-23) — 앞 걷기(lecture_walk · click_audit_fix 10 · home_admtodo · home_admwait)가 안 걸은 곳만:
//   1 홈: 할 일 수 = 닿은 목록 수(작업공간 A · B, 원장 · 센터 하나만 맡은 선생님), 줄을 누르면 그 자리, 일을 끝내면 수가 줄어듦
//     (실전특강 미입력 → 출결 넣기 · 과목 경보 → 조치 기록 · 합불 미입력 → 최종 합불 넣기)
//   2 실전특강 › 시간표(요일 틀 · 날짜별 회차) · 진도·계획 · 수업 현황 달력: 넣기 → 고치기 → 지우기, 새로 고친 뒤 그대로, 학기 · 과정을 바꿨을 때
//   3 주간 기록: 출결 · 과제 · 태도(100 − 지적 × 3) · 발표(횟수 × 5) · 테스트(넣은 칸 평균)를 넣고 평가 › 학생 상세 항목별 점수 = 손 계산
//   4 보고·요청: 선생님이 올림 → 원장이 답하고 끝냄 → 선생님 화면에 답 · 상태, 홈 할 일과 맞는지
// 준비(다른 메뉴의 일)는 서버 기능으로: 누름 점검 보통 자료(click_audit_seed) + 셈 방식이 다른 걷기 과정 하나 + 센터 하나만 맡은 선생님.
// 자료는 모두 가상(가명). 사진은 SHOTS_DIR 아래 teacher_walk/ — 작업공간 · 씨앗 센터 이름은 칠해서 가림.
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { call, type J, OWNER, ROLES, seedBase, seedNormal, sql, token } from "./click_audit_seed";

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1707, height: 960 }, actionTimeout: 15_000 });
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/teacher_walk`;
const LOAD = { timeout: 20_000 };
const S: J = {};
const CT = { email: "walk-ct@test.kr", name: "가상센터강사" }; // 센터 하나만 맡은 선생님
const ED = ROLES[1]; // 모든 영역 입력 권한(센터 제한 없음)
const kstDay = (t = Date.now()) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 864e5).toISOString().slice(0, 10);

// ---- 걸음 기록(lecture_walk 와 같은 꼴) ----
interface Step { step: string; clicks: number; typed: number; kept: string; note: string }
const steps: Step[] = [], STALL: string[] = [];
let clicks = 0, typed = 0;
const press = async (l: Locator) => { clicks++; await l.click(); };
const pick = async (l: Locator, v: string | { label: string }) => { clicks++; await l.selectOption(v); };
const type = async (l: Locator, v: string) => { typed++; await l.fill(v); };
const typeTab = async (l: Locator, v: string) => { typed++; await l.fill(v); await l.press("Tab"); };
const done = (step: string, kept = "-", note = "") => { steps.push({ step, clicks, typed, kept, note }); clicks = 0; typed = 0; writeFileSync(`${OUT}/steps.json`, JSON.stringify(steps, null, 1)); };
const dlg = (page: Page) => page.locator("dialog[open]").last();
const noDlg = (page: Page) => expect(page.locator("dialog[open]")).toHaveCount(0, LOAD);
const idle = (page: Page) => expect(page.locator(".loading")).toHaveCount(0, { timeout: 30_000 });
const side = (page: Page, name: string) => page.getByRole("navigation", { name: "실전특강 화면" }).getByRole("link", { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).or(page.getByRole("link", { name, exact: true })).first();
const saved = (page: Page) => expect(page.locator(".hsave .savest")).toHaveText("저장됨", LOAD);
/** 확인 창(ask)의 [삭제] */
const confirmDel = async (page: Page) => { await press(page.locator("dialog[open]").last().getByRole("button", { name: "삭제", exact: true })); };

/** 사진: 작업공간 · 씨앗 센터 이름(시험 DB 값 — 실제처럼 보일 수 있음)이 든 칸은 칠해서 가린다 */
async function shot(page: Page, name: string, full = false) {
  mkdirSync(OUT, { recursive: true });
  await idle(page);
  await page.mouse.move(1, 1);
  const hide = (S.hide ?? []) as string[];
  const mask = [page.locator(".top .ws-switch"), ...hide.map((n) => page.locator("th, td, button, b, h3, h4, span, option, .note, label, select, a").filter({ hasText: n }))];
  await page.screenshot({ path: `${OUT}/${name}.png`, mask, maskColor: "#c9d1dd", fullPage: full });
}
async function login(page: Page, who: { email: string; name: string }) {
  await prepare(page);
  await page.goto("/");
  await loginAs(page, who.email, who.name);
}
/** 홈 할 일 묶음: 머리의 수 · 묶음 전체 목록 주소(data-more). 없으면 0 */
async function todo(page: Page, ws: string, key: string): Promise<{ n: number; href: string }> {
  await page.goto(`/#/${ws}/home`);
  await expect(page.getByRole("region", { name: "진행" }).or(page.locator(".home-todo")).first()).toBeVisible(LOAD)
    .catch(async (e) => { await page.screenshot({ path: `${OUT}/zz_홈_안뜸.png` }); throw e; });
  await idle(page);
  const g = page.locator(`.ht-g[data-key="${key}"]`);
  if (!(await g.count())) return { n: 0, href: "" };
  return { n: Number((await g.locator(".ht-n b").innerText()).replace(/[^0-9]/g, "")), href: String(await g.getAttribute("data-more")) };
}

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));
test.afterAll(() => { if (STALL.length) writeFileSync(`${OUT}/stall.txt`, STALL.join("\n"), "utf8"); });

test("준비(다른 메뉴의 일): 보통 자료 · 센터 하나만 맡은 선생님 · 셈 방식이 다른 걷기 과정", async ({ request }) => {
  test.setTimeout(600_000);
  resetDb();
  const { owner, me } = await seedBase(request);
  const n = await seedNormal(request, owner, me);
  Object.assign(S, { owner, wsA: n.wsA, wsB: n.wsB, cA: n.cA, cB: n.cB, term: n.term, ids: n.ids });
  S.hide = [...(me.workspaces as J[]).map((w) => String(w.name)), ...(me.centers as J[]).map((c) => String(c.name))];
  const cen = (ws: string) => (me.centers as J[]).filter((c) => c.workspace_id === ws).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0)).map((c) => c.id as number);
  S.cA2 = cen(n.wsA)[1];
  // 입시 학생 셋 중 하나를 둘째 센터로(센터 하나만 맡은 선생님에게는 둘만 보이게)
  sql(`update people.students set center_id = ${S.cA2} where id = '${n.ids[2]}'`);
  // 센터 하나만 맡은 선생님: A = 입시 입력(첫 센터) · 학생 열람(첫 센터) · 실전특강 성적 입력, B = 입시 입력(센터 하나)
  await token(request, CT.email, CT.name);
  await call(request, owner, "userSave", { email: CT.email, status: "approved", memberships: [
    { workspace_id: n.wsA, area: "admission", role: "editor", center_ids: [n.cA] },
    { workspace_id: n.wsA, area: "students", role: "viewer", center_ids: [n.cA] },
    { workspace_id: n.wsA, area: "scores_weekly", role: "editor", center_ids: null },
    { workspace_id: n.wsA, area: "class", role: "viewer", center_ids: null },
    { workspace_id: n.wsB, area: "admission", role: "editor", center_ids: [n.cB] },
    { workspace_id: n.wsB, area: "students", role: "viewer", center_ids: [n.cB] }] });
  // 셈 방식이 다른 걷기 과정(발표 = 횟수 × 5 · 테스트 = 수업마다 넣은 칸 평균). 학기는 지난 날(홈의 '이번 학기'는 보통 자료 과정 그대로)
  const c = (action: string, body: J = {}) => call(request, owner, action, body, n.wsA);
  await c("classSetup", { kind: "course", name: "가상 걷기 셈과정" });
  // 보통 자료의 미입력 칸은 이번(지난) 토 · 일 수업 하나뿐이라, 토요일 18:30 전에 돌리면 아직 시작 전이라 홈에 없다 → 오늘 수업은 0시에 시작한 것으로(시험 DB 만)
  sql(`update class.sessions set start_t = '00:00' where on_date = (now() at time zone 'Asia/Seoul')::date`);
  let m = await c("classMeta");
  const course = (m.courses as J[]).find((x) => x.name === "가상 걷기 셈과정").id;
  const today = kstDay();
  await c("classSetup", { kind: "term", course_id: course, name: "가상 셈학기", starts_on: addDays(today, -60), ends_on: addDays(today, -20) });
  await c("classSetup", { kind: "subject", course_id: course, name: "가상대수", category: "수학" });
  await c("classSetup", { kind: "class", course_id: course, name: "가상셈반", short: "셈", sort: 1 });
  await c("classMeta", { course_id: course });
  m = await c("classMeta", { course_id: course });
  const term = (m.terms as J[]).find((t) => t.name === "가상 셈학기").id;
  const sub = (m.subjects as J[]).find((s) => s.name === "가상대수").id;
  const cls = (m.classes as J[]).find((k) => k.name === "가상셈반").id;
  const stf = (m.staff as J[]).find((s) => s.name === "가상수학").id;
  const R = (await c("rulesGet", { course_id: course })).rules;
  await c("rulesSave", { course_id: course, weights: R.weights, cat_weights: R.cat_weights, hw_scale: R.hw_scale, note_penalty: 0, alert: R.alert ?? { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: {}, act_mode: "count", test_mode: "week" });
  const cells = [{ class_id: cls, subject_id: sub, staff_id: stf }];
  S.calcDates = [addDays(today, -50), addDays(today, -43)];
  for (const [i, d] of S.calcDates.entries()) await c("sessionSave", { term_id: term, on_date: d, start_t: "18:00", end_t: "20:00", week_label: `셈${i + 1}주`, mock: false, cells });
  for (const nm of ["가상셈가", "가상셈나", "가상셈다"]) {
    const s = await c("studentSave", { name: nm, center_id: n.cA, school_name: "가상중학교", entry_year: 2025 });
    await c("rosterAdd", { course_id: course, student_ids: [s.id] });
    const r = (await c("rosterList", { course_id: course })).rows.find((x: J) => x.student_id === s.id);
    await c("rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id: cls });
  }
  Object.assign(S, { calcCourse: course, calcTerm: term, rules: (await c("rulesGet", { course_id: course })).rules });
  expect([S.rules.act_mode, S.rules.test_mode]).toEqual(["count", "week"]);
});

test("1 홈: 할 일 수 = 목록 수 · 누르면 그 자리 · 끝내면 줄어듦(A · B, 원장 · 센터 하나만 맡은 선생님)", async ({ page, browser }) => {
  test.setTimeout(600_000);
  const A = S.wsA, B = S.wsB;
  await login(page, OWNER);
  // 1a. 실전특강 성적 미입력: 홈 수 = 입력 현황 '미입력' 칩 → 첫 줄을 누르면 그 수업 · 반의 입력 화면 → 출결을 모두 넣고 홈으로 → 하나 줄어듦
  const m0 = await todo(page, A, "weekly_missing");
  expect(m0.n, "보통 자료에 미입력 수업 칸이 있어야 뜻이 있다").toBeGreaterThan(0);
  await page.goto(`/${m0.href}`);
  // 입력 현황(원장 = 모든 칸): 오늘 이전 주의 칸 중 다 넣지 못한 칸 수(칸 글 'x/y', x < y)
  const stTable = page.getByRole("table", { name: "주간 기록 입력 현황" });
  // 홈은 시작한 수업만 센다(총괄 결정 12-26) — 아직 시작하지 않은 수업의 칸(칸 이름 앞부분)을 빼고 견준다. 토 · 일 어느 시각에 돌려도 같음
  const k0 = new Date(Date.now() + 9 * 3600_000).toISOString(), now0 = `${k0.slice(0, 10)} ${k0.slice(11, 16)}`;
  const m00 = await call(page.request, S.owner, "classMeta", {}, A), term0 = Number(/class\/(\d+)/.exec(m0.href)![1]);
  const nm = (xs: J[], id: number) => String(xs.find((x) => x.id === id)?.name ?? "");
  const notYet = ((await call(page.request, S.owner, "classTerm", { term_id: term0 }, A)).sessions as J[]).filter((s) => `${s.on_date} ${s.start_t}` > now0)
    .flatMap((s) => (s.cells as J[]).map((c) => `${s.week_label} ${nm(m00.classes, c.class_id)} ${nm(m00.subjects, c.subject_id)} `));
  const missCount = async () => {
    await expect(stTable.locator("tbody a").first()).toBeVisible(LOAD);
    await idle(page);
    return await stTable.evaluate((t, skip) => {
      const now = new Date(), today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      let n = 0;
      for (const tr of Array.from(t.querySelectorAll("tbody tr"))) {
        const m = /(\d{2})-(\d{2})/.exec(tr.querySelector("td,th")?.textContent ?? "");
        if (!m) continue;
        const d = new Date(now.getFullYear(), Number(m[1]) - 1, Number(m[2]));
        if (d.getTime() - today > 183 * 864e5) d.setFullYear(d.getFullYear() - 1);
        if (d.getTime() - today < -183 * 864e5) d.setFullYear(d.getFullYear() + 1);
        if (d.getTime() > today) continue;
        for (const a of Array.from(tr.querySelectorAll("a"))) {
          if (skip.some((x) => (a.getAttribute("aria-label") ?? "").startsWith(x))) continue;
          const r = /(\d+)\/(\d+)/.exec(a.textContent ?? "");
          if (r && Number(r[1]) === 0 && Number(r[2]) > 0) n++; // 미입력 = 아무도 넣지 않은 칸(home.ts filled === 0)
        }
      }
      return n;
    }, notYet);
  };
  const stN = await missCount();
  await shot(page, "00_입력현황_원장");
  expect(stN, `홈 미입력 ${m0.n} = 입력 현황의 지난 주 아무도 넣지 않은 칸 수`).toBe(m0.n);
  await page.goto(`/#/${A}/home`);
  const first = page.locator('.ht-g[data-key="weekly_missing"] .ht-list a').first();
  const firstText = (await first.innerText()).replace(/\s+/g, " ").trim();
  await shot(page, "01_원장_홈_A");
  await press(first);
  await expect(page).toHaveURL(/\/class\/\d+\/week\//, LOAD);
  // 판단 3(총괄 12-23): 홈 줄의 주 글 = 주 고르기에서 골라진 글('4주 · 12-19 (토)')
  const wkPick = (await page.getByLabel("주", { exact: true }).locator("option:checked").innerText()).trim();
  expect(firstText, "홈 줄의 주 = 주 고르기 글").toContain(wkPick);
  const att = page.locator('select[aria-label$=" 출결"]');
  await expect(att.first()).toBeVisible(LOAD);
  const nAtt = await att.count();
  // 판단 2(PR 397): 빈 출결에 '출석'만 골라도 기록이 남는다 → 'n/n명 입력' · 홈 미입력 · 입력 현황이 하나 줄어듦
  for (let i = 0; i < nAtt; i++) await pick(att.nth(i), "출석");
  await saved(page);
  await expect(page.getByTestId("week-note")).toContainText(`${nAtt}/${nAtt}명 입력`, LOAD);
  await shot(page, "02_미입력_칸_출석만넣음");
  const m1 = await todo(page, A, "weekly_missing");
  expect(m1.n, `출석만 넣은 뒤 홈 미입력 ${m0.n} → ${m0.n - 1}`).toBe(m0.n - 1);
  await page.goto(`/${m1.href}`);
  await expect.poll(missCount, { ...LOAD, message: "입력 현황도 하나 줄어듦" }).toBe(stN - 1);
  const stN1 = await missCount();
  done("1a. 홈 실전특강 미입력 → 그 칸(주 글 같음) → 출석만 넣기 → 홈 · 입력 현황 줄어듦", "-", `홈 ${m0.n} = 입력 현황 ${stN} · 누른 줄 '${firstText}' · 주 고르기 '${wkPick}' · ${nAtt}명 출석 · 뒤 홈 ${m1.n} · 입력 현황 ${stN1}`);

  // 1b. 처리할 과목 경보: 홈 수 = 관리 대상 처리할 줄 → 줄의 [기록 남기기] → 저장 → 홈 하나 줄어듦
  const a0 = await todo(page, A, "weekly_alerts");
  if (!a0.n) STALL.push("보통 자료에 처리할 과목 경보가 없어 1b 를 걷지 못함");
  else {
    await page.goto(`/${a0.href}`);
    const open = page.locator('main table.fu > tbody > tr[data-kind="alert"]:is([data-st="over"],[data-st="wait"],[data-st="pend"])');
    await expect(page.locator("main table.fu").first()).toBeVisible(LOAD);
    await expect(open).toHaveCount(a0.n);
    await press(open.first().getByRole("button", { name: "기록 남기기" }));
    const fu = dlg(page);
    await pick(fu.locator("select").nth(1), { label: "가상수학" });
    await type(fu.locator("input.fu-body"), "가상: 오답 보충 30분");
    await press(fu.getByRole("button", { name: "저장", exact: true }));
    await noDlg(page);
    await expect(open).toHaveCount(a0.n - 1, LOAD);
    const a1 = await todo(page, A, "weekly_alerts");
    expect(a1.n, "조치 기록 뒤 경보").toBe(a0.n - 1);
    done("1b. 홈 과목 경보 → 관리 대상 → 기록 남기기 → 홈 수 줄어듦", "-", `${a0.n} → ${a1.n}`);
  }

  // 1c. 합불 미입력(입시): 원장(모든 센터) · 센터 하나만 맡은 선생님 — 홈 수 = 지원·합격 목록 '합불 미입력' 줄
  const passList = async (p: Page, ws: string) => {
    await p.goto(`/#/${ws}/apply?y=all&f=nr`);
    await idle(p);
    const c = p.locator(".qchips button.qc", { hasText: "합불 미입력" });
    await expect(c).toHaveAttribute("aria-pressed", "true", LOAD);
    return p.locator(".content table.t tbody tr").count();
  };
  const p0 = await todo(page, A, "adm_pass");
  const p0list = await passList(page, A);
  expect(p0list, "원장 A 합불 미입력 홈 수 = 목록 줄").toBe(p0.n);
  const ctx = await browser.newContext({ viewport: { width: 1707, height: 960 } });
  const tp = await ctx.newPage();
  try {
    await login(tp, CT);
    const t0 = await todo(tp, A, "adm_pass");
    const t0list = await passList(tp, A);
    expect(t0list, "센터 하나만 맡은 선생님 홈 수 = 목록 줄").toBe(t0.n);
    expect(t0.n, "센터 하나만 → 원장보다 적음(둘째 센터 학생 하나 빠짐)").toBe(p0.n - 1);
    await tp.goto(`/#/${A}/home`);
    await idle(tp);
    await shot(tp, "03_센터하나_선생님_홈_A");
    // 줄을 누르면 그 학생의 지원·합격 화면 → 최종 합불 '불' → 홈 하나 줄어듦(원장도)
    const row = tp.locator('.ht-g[data-key="adm_pass"] .ht-list a').first();
    const who = (await row.locator(".ht-t, b, strong").first().innerText().catch(() => row.innerText())).split(/\s|·/)[0].trim();
    await press(row);
    await expect(tp).toHaveURL(new RegExp(`#/${A}/apply[?].*s=`), LOAD);
    const fin = tp.getByLabel(/과학고 최종 합불$/).first();
    await expect(fin).toBeVisible(LOAD);
    await pick(fin, "불");
    await expect(tp.locator(".head")).toContainText("저장됨", { timeout: 15_000 });
    await shot(tp, "04_센터하나_지원합격_최종합불");
    const t1 = await todo(tp, A, "adm_pass");
    expect(t1.n, `${who} 최종 합불을 넣은 뒤`).toBe(t0.n - 1);
    const p1 = await todo(page, A, "adm_pass");
    expect(p1.n, "원장 홈도 같이 줄어듦").toBe(p0.n - 1);
    done("1c. 합불 미입력: 원장 · 센터 하나 선생님 수 = 목록 → 줄 누름 → 최종 합불 → 둘 다 줄어듦", "-", `원장 ${p0.n} · 선생님 ${t0.n} → 선생님 ${t1.n} · 원장 ${p1.n}`);
    // 1d. 작업공간 B: 진단 전 입시 학생 — 원장 = 센터 하나 선생님(B 는 센터 하나) = 생기부 목록 '진단 전'
    const b0 = await todo(page, B, "admission");
    const bt = await todo(tp, B, "admission");
    expect(bt.n, "B 센터 하나 선생님 = 원장(센터 하나)").toBe(b0.n);
    await tp.goto(`/#/${B}/home`);
    await idle(tp);
    await shot(tp, "05_센터하나_선생님_홈_B");
    done("1d. B 진단 전 입시 학생: 원장 = 센터 하나 선생님", "-", `${b0.n} = ${bt.n}`);
    // 1e(총괄 판단 5 — 원장님께 여쭐 것, 사진만): 센터 하나만 맡은 선생님이 실전특강 › 평가 반 명단에서 둘째 센터 학생(가상학생13, 가1반)을 보는가.
    //   실전특강은 센터로 나누지 않는 짜임 — 고치지 않고 보이는 범위만 남긴다
    await tp.goto(`/#/${A}/class`);
    await press(side(tp, "평가"));
    await expect(tp.locator("main table").first()).toBeVisible(LOAD);
    await idle(tp);
    const other = await tp.locator("main table tbody tr", { hasText: "가상학생13" }).count();
    await shot(tp, "05b_센터하나_선생님_실전특강_평가_가1반");
    done("1e. 센터 하나 선생님 · 실전특강 평가 반 명단(사진만)", "-", other ? "둘째 센터 학생(가상학생13)이 보임" : "둘째 센터 학생이 보이지 않음");
  } finally { await ctx.close(); }
});

test("2 실전특강 › 시간표 · 진도·계획 · 수업 현황: 넣기 → 고치기 → 지우기 · 새로 고친 뒤 · 학기 · 과정 바꾸기", async ({ page }) => {
  test.setTimeout(600_000);
  await login(page, OWNER);
  await page.goto(`/#/${S.wsA}/class`);
  await expect(page.getByRole("heading", { name: "수업 현황" })).toBeVisible(LOAD);
  // 2a. 요일 틀: 수요일 19:00~21:00 시간대 넣기 → 가1반 칸 대수 · 가상수학 → 새로 고침 → 시간대 끝 21:30 으로 고치기 → 새로 고침 → 지우기
  await press(side(page, "시간표"));
  await press(tab(page, "요일 틀"));
  await press(page.getByRole("button", { name: "+ 시간대 추가" }));
  await pick(dlg(page).getByLabel("요일"), { label: "수요일" });
  await type(dlg(page).getByLabel("시작"), "19:00");
  await type(dlg(page).getByLabel("끝"), "21:00");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  await press(page.getByRole("button", { name: "수 19:00 가1반 칸 고치기" }));
  await pick(dlg(page).getByLabel("과목"), { label: "대수" });
  await pick(dlg(page).getByLabel("선생님"), (await dlg(page).getByLabel("선생님").locator("option", { hasText: "가상수학" }).first().getAttribute("value"))!);
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  await page.reload();
  const wed = page.locator("table.tt tbody tr").filter({ hasText: "19:00" });
  await expect(wed).toContainText("대수", LOAD);
  await press(page.getByRole("button", { name: /수 19:00.* 시간대 고치기|19:00.*시간대 고치기/ }).first());
  await type(dlg(page).getByLabel("끝"), "21:30");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  await page.reload();
  await expect(page.locator("table.tt tbody tr").filter({ hasText: "19:00~21:30" })).toHaveCount(1, LOAD);
  await expect(page.locator("table.tt tbody tr").filter({ hasText: "19:00~21:30" })).toContainText("대수");
  await shot(page, "06_요일틀_수요일_고침");
  await press(page.getByRole("button", { name: /19:00.*시간대 고치기/ }).first());
  await press(dlg(page).getByRole("button", { name: "삭제", exact: true }));
  await confirmDel(page);
  await noDlg(page);
  await page.reload();
  await expect(page.locator("table.tt tbody tr").filter({ hasText: "19:00" })).toHaveCount(0, LOAD);
  done("2a. 요일 틀: 시간대 넣기 → 칸 고치기 → 시간 고치기 → 지우기(새로 고침마다)", "넣은 값 · 고친 값 남음 · 지운 줄 없음");

  // 2b. 날짜별 회차: 사흘 뒤 19:00~21:00 회차 넣기 → 18:00 으로 고치기 → 새로 고침 → 지우기
  const d3 = addDays(kstDay(), 3), md = d3.slice(5);
  await press(tab(page, "날짜별 회차"));
  await press(page.getByRole("button", { name: "+ 회차 추가" }));
  await type(dlg(page).getByLabel("날짜"), d3);
  await type(dlg(page).getByLabel("주차"), "가상 보강주");
  await type(dlg(page).getByLabel("시작"), "19:00");
  await type(dlg(page).getByLabel("끝"), "21:00");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  const rowD = () => page.locator("table.tt tbody tr").filter({ hasText: md }).filter({ hasText: "가상 보강주" });
  await expect(rowD()).toHaveCount(1, LOAD);
  await press(rowD().getByRole("button", { name: /회차 고치기$/ }));
  await type(dlg(page).getByLabel("시작"), "18:00");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  await page.reload();
  await expect(rowD()).toContainText("18:00", LOAD);
  await shot(page, "07_날짜별회차_보강_고침");
  await press(rowD().getByRole("button", { name: /회차 고치기$/ }));
  await press(dlg(page).getByRole("button", { name: "삭제", exact: true }));
  await confirmDel(page);
  await noDlg(page);
  await page.reload();
  await expect(page.locator("table.tt tbody tr").filter({ hasText: "가상 보강주" })).toHaveCount(0, LOAD);
  done("2b. 날짜별 회차: 넣기 → 시작 고치기 → 지우기(새로 고침마다)", "고친 시작 남음 · 지운 줄 없음");

  // 2c. 진도·계획: 주차 넣기 → 가1반 진도 글 → 새로 고침 → 글 고치기 → 주차 이름 바꾸기 → 주차 지우기
  await press(side(page, "진도·계획"));
  await press(page.getByRole("button", { name: "+ 주차 추가" }));
  await type(dlg(page).locator("input").first(), "가상 걷기주");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  const pc = () => page.getByLabel("가상 걷기주 가1반", { exact: true });
  await typeTab(pc(), "가상 진도: 다항식 나눗셈");
  await saved(page);
  await page.reload();
  await expect(pc()).toHaveValue("가상 진도: 다항식 나눗셈", LOAD);
  await typeTab(pc(), "가상 진도: 다항식 나눗셈 · 나머지 정리");
  await saved(page);
  await press(page.getByRole("button", { name: "가상 걷기주 고치기" }));
  await type(dlg(page).locator("input").first(), "가상 걷기주2");
  await press(dlg(page).getByRole("button", { name: "저장" }));
  await noDlg(page);
  await page.reload();
  await expect(page.getByLabel("가상 걷기주2 가1반", { exact: true })).toHaveValue("가상 진도: 다항식 나눗셈 · 나머지 정리", LOAD);
  await shot(page, "08_진도_주차_고침");
  await press(page.getByRole("button", { name: "가상 걷기주2 고치기" }));
  await press(dlg(page).getByRole("button", { name: "삭제", exact: true }));
  await confirmDel(page);
  await noDlg(page);
  await page.reload();
  await expect(page.getByLabel("가상 걷기주2 가1반", { exact: true })).toHaveCount(0, LOAD);
  done("2c. 진도: 주차 넣기 → 진도 글 → 글 고치기 → 주차 이름 바꾸기 → 주차 지우기(새로 고침마다)", "고친 글 · 바꾼 이름 남음 · 지운 주차 없음");

  // 2d. 수업 현황 달력: 일정 넣기 → 제목 고치기 → 새로 고침 → 지우기
  const d5 = addDays(kstDay(), 5);
  await press(side(page, "수업 현황"));
  await press(tab(page, "달력"));
  await press(page.getByRole("button", { name: "+ 일정 추가" }));
  let ed = page.getByRole("dialog", { name: "일정 추가" });
  await type(ed.getByLabel("일정 날짜", { exact: true }), d5);
  await type(ed.getByLabel("일정 제목", { exact: true }), "가상 학부모 상담");
  await press(ed.getByRole("button", { name: "저장", exact: true }));
  await expect(ed).toHaveCount(0, LOAD);
  const mon = page.getByLabel("달", { exact: true });
  const toMonth = async () => { if (await mon.count()) await pick(mon, d5.slice(0, 7)); };
  await toMonth();
  const ev = () => page.locator(`.cal-day[data-date="${d5}"] [data-kind="event"]`);
  await expect(ev()).toHaveText("가상 학부모 상담", LOAD);
  await press(ev());
  ed = page.getByRole("dialog", { name: "일정 고치기" });
  await type(ed.getByLabel("일정 제목", { exact: true }), "가상 학부모 상담(시간 바뀜)");
  await press(ed.getByRole("button", { name: "저장", exact: true }));
  await expect(ed).toHaveCount(0, LOAD);
  await page.reload();
  await toMonth();
  await expect(ev()).toHaveText("가상 학부모 상담(시간 바뀜)", LOAD);
  await shot(page, "09_달력_일정_고침");
  await press(ev());
  await press(dlg(page).getByRole("button", { name: "삭제", exact: true }));
  await confirmDel(page);
  await noDlg(page);
  await page.reload();
  await toMonth();
  await expect(ev()).toHaveCount(0, LOAD);
  done("2d. 수업 현황 달력: 일정 넣기 → 제목 고치기 → 지우기(새로 고침마다)", "고친 제목 남음 · 지운 일정 없음");

  // 2e. 학기 · 과정 바꾸기: 지난 학기로 → 날짜별 회차가 그 학기 것 → 과정을 셈과정으로 → 그 과정 학기 · 반 → 다시 처음 과정
  const pickC = page.getByRole("group", { name: "실전특강 고르기" });
  await press(side(page, "시간표"));
  await press(tab(page, "날짜별 회차"));
  await expect(page.locator("table.tt tbody tr").filter({ hasText: "5주" }).first()).toBeVisible(LOAD); // 이번 학기 표가 다 그려진 뒤 센다
  await idle(page);
  const nowRows = await page.locator("table.tt tbody tr").count();
  await pick(pickC.getByLabel("학기", { exact: true }), { label: "가상 지난 학기1" });
  await expect(page.locator("table.tt tbody tr")).toHaveCount(1, LOAD); // 지난 학기1 = 회차 하나(준비)
  await page.reload();
  await expect(pickC.getByLabel("학기", { exact: true }).locator("option:checked")).toHaveText("가상 지난 학기1", LOAD);
  await pick(pickC.getByLabel("과정", { exact: true }), { label: "가상 걷기 셈과정" });
  await expect(pickC.getByLabel("학기", { exact: true }).locator("option:checked")).toHaveText("가상 셈학기", LOAD);
  await expect(page.locator("table.tt tbody tr")).toHaveCount(2, LOAD); // 셈과정 = 회차 둘
  await shot(page, "10_과정바꿈_셈과정_회차");
  await pick(pickC.getByLabel("과정", { exact: true }), { label: "가상 과정" });
  await pick(pickC.getByLabel("학기", { exact: true }), { label: "가상 학기" });
  await expect(page.locator("table.tt tbody tr")).toHaveCount(nowRows, LOAD);
  done("2e. 학기 바꾸기(지난 학기 · 새로 고친 뒤 그대로) · 과정 바꾸기(셈과정 → 처음 과정)", "고른 학기 남음", `이번 학기 회차 ${nowRows}줄 · 지난 학기1 1줄 · 셈과정 2줄`);
});

// 셈과정 주간 기록(두 주): [출결, 과제, 태도 지적, 발표, 테스트(빈칸 = 안 봄)]
type W = [string, string, number, number, number | null];
const REC: Record<string, [W | null, W]> = {
  가상셈가: [["출석", "A", 0, 2, 80], ["지각", "B", 2, 3, 90]],
  가상셈나: [["결석", "C", 1, 0, null], ["결석", "D", 0, 10, 60]],
  가상셈다: [null, ["출석", "A", 0, 25, 100]],
};
/** 손 계산(lib/weekly_eval.ts 머리 글의 규칙 그대로 — 코드를 가져오지 않고 따로 셈) */
function hand(nm: string, R: J): J {
  const ws = REC[nm].filter((w): w is W => !!w);
  const abs = ws.filter((w) => w[0] === "결석").length, late = ws.filter((w) => w[0] === "지각").length;
  const hw = ws.map((w) => Number(R.hw_scale[w[1]]));
  const tests = ws.map((w) => w[4]).filter((v): v is number => v != null);
  const c = {
    att: Math.max(0, 100 - 5 * abs - 2 * late), book: 100, beh: Math.max(0, 100 - 3 * ws.reduce((a, w) => a + w[2], 0)),
    hw: hw.reduce((a, b) => a + b, 0) / hw.length, act: Math.min(100, 5 * ws.reduce((a, w) => a + w[3], 0)),
    test: tests.length ? tests.reduce((a, b) => a + b, 0) / tests.length : 0, mock: 0,
  };
  const Wt = R.weights;
  // 모의고사는 보지 않은 과정: 엑셀 방식이 아니면 빈 항목(모의 · 안 본 테스트)은 빼고 남은 비율로 나눈다(항목 186)
  const on = ["att", "book", "beh", "hw", "act", ...(tests.length ? ["test"] : [])] as (keyof typeof c)[];
  const total = on.reduce((a, k) => a + c[k] * Wt[k], 0) / on.reduce((a, k) => a + Number(Wt[k]), 0);
  return { ...c, total };
}

test("3 주간 기록 → 평가 학생 상세 항목별 점수 = 손 계산(출결 · 과제 · 태도 · 발표 · 테스트)", async ({ page }) => {
  test.setTimeout(600_000);
  await login(page, ED);
  await page.goto(`/#/${S.wsA}/class`);
  const pickC = page.getByRole("group", { name: "실전특강 고르기" });
  await expect(pickC.getByLabel("과정", { exact: true })).toBeVisible(LOAD);
  await pick(pickC.getByLabel("과정", { exact: true }), { label: "가상 걷기 셈과정" });
  await expect(pickC.getByLabel("학기", { exact: true }).locator("option:checked")).toHaveText("가상 셈학기", LOAD);
  await press(side(page, "주간 기록"));
  const cond = page.locator(".head .cond");
  const pickStarts = async (l: Locator, start: string) => {
    const find = () => l.locator("option").evaluateAll((os, st) => (os as HTMLOptionElement[]).find((o) => o.textContent!.includes(st as string))?.value ?? "", start);
    await expect.poll(find, { ...LOAD, message: start }).not.toBe("");
    await pick(l, await find());
  };
  await pickStarts(cond.getByLabel("반", { exact: true }), "가상셈반");
  await pickStarts(cond.getByLabel("과목", { exact: true }), "가상대수");
  for (const wi of [0, 1]) {
    await pickStarts(cond.getByLabel("주", { exact: true }), `셈${wi + 1}주`);
    await expect(page.getByLabel("가상셈가 출결", { exact: true })).toBeVisible(LOAD);
    for (const [nm, ws] of Object.entries(REC)) {
      const w = ws[wi];
      if (!w) continue;
      await pick(page.getByLabel(`${nm} 출결`, { exact: true }), w[0]);
      await pick(page.getByLabel(`${nm} 과제`, { exact: true }), w[1]);
      if (w[2]) await typeTab(page.getByLabel(`${nm} 태도 지적`, { exact: true }), String(w[2]));
      if (w[3]) await typeTab(page.getByLabel(`${nm} 발표`, { exact: true }), String(w[3]));
      if (w[4] != null) await typeTab(page.getByLabel(`${nm} 테스트`, { exact: true }), String(w[4]));
    }
    await saved(page);
    await page.reload();
    await expect(page.getByLabel("가상셈가 과제", { exact: true })).toHaveValue(REC.가상셈가[wi]![1], LOAD);
    await expect(page.getByLabel("가상셈가 발표", { exact: true })).toHaveValue(String(REC.가상셈가[wi]![3]));
    await shot(page, `11_주간기록_셈${wi + 1}주`);
  }
  done("3a. 주간 기록 두 주(셋 × 출결 · 과제 · 태도 지적 · 발표 · 테스트)", "새로 고친 뒤 남음");

  // 3b. 평가 › 반 명단 → 학생 상세 [보기] → 항목별 점수 표(과목 가상대수 줄)
  await press(side(page, "평가"));
  await idle(page);
  const out: string[] = [];
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.05 + 1e-9;
  for (const nm of Object.keys(REC)) {
    const H = hand(nm, S.rules);
    await press(page.getByRole("link", { name: `${nm} 평가 상세 보기` }));
    const sh = page.locator(".sheet, [role=dialog]").filter({ hasText: "항목별 점수" }).last();
    await expect(sh).toBeVisible(LOAD);
    const t = sh.locator("table", { has: page.locator("th", { hasText: "과목 종합" }) });
    const hd = (await t.locator("thead th").allInnerTexts()).map((x) => x.trim());
    const td = (await t.locator("tbody tr").filter({ hasText: "가상대수" }).locator("td").allInnerTexts()).map((x) => x.trim());
    const col = (p: string) => { const i = hd.findIndex((h) => h.startsWith(p)); return i < 0 ? NaN : Number(td[i].replace(/[^0-9.\-]/g, "")); };
    const got = { att: col("출결"), beh: col("태도"), hw: col("과제"), act: col("발표") || col("적극성"), test: col("테스트"), total: col("과목 종합") };
    out.push(`${nm} 출결 ${got.att}/${H.att} · 태도 ${got.beh}/${H.beh} · 과제 ${got.hw}/${H.hw} · 발표 ${got.act}/${H.act} · 테스트 ${got.test}/${H.test} · 종합 ${got.total}/${H.total.toFixed(1)}`);
    if (nm === "가상셈가") await shot(page, "12_평가_학생상세_가상셈가");
    expect.soft([near(got.att, H.att), near(got.beh, H.beh), near(got.hw, H.hw), near(got.act, H.act), near(got.test, H.test), near(got.total, H.total)], out.at(-1)).toEqual([true, true, true, true, true, true]);
    if (!near(got.total, H.total)) writeFileSync(`${OUT}/eval_head_${nm}.txt`, `${hd.join(" | ")}\n${td.join(" | ")}`);
    await page.keyboard.press("Escape");
  }
  done("3b. 평가 학생 상세 항목별 점수 = 손 계산", "-", out.join(" | "));
});

test("4 보고·요청: 선생님이 올림 → 원장이 답하고 끝냄 → 선생님 화면 · 홈 할 일", async ({ page, browser }) => {
  test.setTimeout(400_000);
  const A = S.wsA;
  // 4a. 선생님(입력 권한): 요청·건의 쓰기
  const ctx = await browser.newContext({ viewport: { width: 1707, height: 960 } });
  const tp = await ctx.newPage();
  try {
    await login(tp, ED);
    await tp.goto(`/#/${A}/class`);
    await press(side(tp, "보고·요청"));
    await press(tab(tp, "요청·건의"));
    await press(tp.getByRole("button", { name: "+ 요청 쓰기" }));
    const rqd = tp.getByRole("dialog", { name: "요청·건의 쓰기" });
    await type(rqd.getByLabel("제목", { exact: true }), "가상 요청: 3주차 보강 교실");
    await type(rqd.getByLabel("내용", { exact: true }), "가상: 보강 교실이 필요합니다");
    await press(rqd.getByRole("button", { name: "요청 쓰기" }));
    await noDlg(tp);
    const trow = (p: Page) => p.locator(".content table tbody tr", { hasText: "가상 요청: 3주차 보강 교실" });
    await expect(trow(tp)).toBeVisible(LOAD);
    const st0 = (await trow(tp).innerText()).replace(/\s+/g, " ");
    done("4a. 선생님: 요청·건의 쓰기", "-", st0);

    // 4b. 원장 홈(총괄 판단 1): '답하지 않은 보고·요청' 수 = 보고·요청 화면의 처리 전 요청 + 확인 전 특이사항. 선생님(편집) 홈에는 없음
    await login(page, OWNER);
    const b0 = await todo(page, A, "board");
    expect(b0.n, "새 요청이 원장 홈 할 일에").toBeGreaterThan(0);
    await shot(page, "13_원장_홈_답하지않은_보고요청");
    const kpi = async (tabName: string, k: string) => {
      await press(tab(page, tabName));
      const v = page.locator(".kpis .kpi", { hasText: k }).first().locator(".v");
      await expect(v).toHaveText(/건$/, LOAD);
      return Number((await v.innerText()).replace(/[^0-9]/g, ""));
    };
    await page.goto(`/${b0.href}`);
    const listN = (await kpi("요청·건의", "처리 전")) + (await kpi("특이사항", "확인 전"));
    expect(listN, "홈 수 = 처리 전 요청 + 확인 전 특이사항").toBe(b0.n);
    expect((await todo(tp, A, "board")).n, "올린 선생님(편집) 홈에는 '답하지 않은' 묶음 없음").toBe(0);
    done("4b. 원장 홈 '답하지 않은 보고·요청' 수 = 화면 처리 전 + 확인 전 · 선생님 홈엔 없음", "-", `홈 ${b0.n} = 화면 ${listN}`);

    // 4c. 원장: 홈 줄을 누르면 그 요청 옆 창 → 답글 → 처리 완료(끝내기) → 홈 하나 줄어듦
    await page.goto(`/#/${A}/home`);
    const item = page.locator('.ht-g[data-key="board"] .ht-list a', { hasText: "가상 요청: 3주차 보강 교실" });
    await expect(item).toBeVisible(LOAD);
    await press(item);
    await expect(page).toHaveURL(/\/class\/\d+\/requests/, LOAD);
    await expect(dlg(page)).toContainText("가상 요청: 3주차 보강 교실", LOAD);
    await expect(dlg(page).getByRole("combobox", { name: "상태", exact: true }).locator("option").first()).toBeAttached(LOAD);
    const opts = await dlg(page).getByRole("combobox", { name: "상태", exact: true }).locator("option").allInnerTexts();
    await type(dlg(page).getByLabel("답글", { exact: true }), "가상 답: 302호를 씁니다");
    await press(dlg(page).getByRole("button", { name: "저장", exact: true }));
    await expect(dlg(page)).toContainText("가상 답: 302호를 씁니다", LOAD);
    await pick(dlg(page).getByRole("combobox", { name: "상태", exact: true }), "done");
    await press(dlg(page).getByRole("button", { name: "저장", exact: true }));
    await expect(dlg(page).locator(".note .chip")).toHaveText("처리 완료", LOAD); // 저장 뒤 창 머리 상태
    await expect(trow(page).filter({ hasNotText: "처리 완료" })).toHaveCount(0, LOAD); // 뒤 목록도 새로 고치지 않고 바뀜(처리 전으로 거른 채면 줄이 빠지고, 아니면 처리 완료)
    await shot(page, "14_원장_요청_답글_처리완료");
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(trow(page)).toContainText("처리 완료", LOAD);
    await expect(dlg(page)).toHaveCount(0); // 새로 고쳐도 창이 다시 열리지 않음(주소의 id 는 읽은 뒤 뺌)
    const b1 = await todo(page, A, "board");
    expect(b1.n, `처리 완료 뒤 홈 ${b0.n} → ${b0.n - 1}`).toBe(b0.n - 1);
    done("4c. 원장: 홈 줄 → 그 요청 → 답글 → 처리 완료 → 홈 줄어듦", "남음", `상태 고르기: ${opts.join(" · ")} · 홈 ${b0.n} → ${b1.n}`);

    // 4d. 선생님: 새로 고치면 처리 완료 · 답글이 보임
    await tp.goto(`/#/${A}/class`); await press(side(tp, "보고·요청")); await press(tab(tp, "요청·건의")); // 선생님 화면을 다시 엶(위에서 홈을 봄)
    await expect(trow(tp)).toContainText("처리 완료", LOAD);
    await press(tp.getByRole("link", { name: "가상 요청: 3주차 보강 교실" }));
    await expect(dlg(tp)).toContainText("가상 답: 302호를 씁니다", LOAD);
    await shot(tp, "15_선생님_요청_답_보임");
    done("4d. 선생님: 처리 완료 · 답글 보임");
  } finally { await ctx.close(); }
});

test("5 홈 '답하지 않은 보고·요청'의 특이사항 줄: 누르면 확인 전으로 거른 표에서 그 줄 표시 → [확인] → 홈 줄어듦", async ({ page, request }) => {
  test.setTimeout(300_000);
  const A = S.wsA;
  // 선생님(입력 권한)이 특이사항 하나를 남김(다른 메뉴의 일 — 서버 기능으로). 긴급 · 가1반
  const tk = await token(request, ED.email, ED.name);
  const meta = await call(request, tk, "classMeta", {}, A);
  const course = (meta.courses as J[]).find((c) => c.name === "가상 과정").id;
  const cls = (meta.classes as J[]).find((k) => k.name === "가1반").id;
  const inc = await call(request, tk, "incidentSave", { course_id: course, on_date: kstDay(), kind: "건강·안전", level: "urgent", class_id: cls, body: "가상 특이사항: 수업 중 어지럼", client_key: "tw-inc-1" }, A);
  await login(page, OWNER);
  const b0 = await todo(page, A, "board");
  const item = page.locator('.ht-g[data-key="board"] .ht-list a', { hasText: "특이사항 · 건강·안전 · 긴급" });
  await expect(item).toBeVisible(LOAD);
  await press(item);
  await expect(page).toHaveURL(new RegExp(`/class/\\d+/incidents`), LOAD);
  const here = page.locator("main table.t tbody tr.here");
  await expect(here).toHaveCount(1, LOAD);
  await expect(here).toContainText("가상 특이사항: 수업 중 어지럼");
  await expect(page.getByRole("combobox", { name: "상태", exact: true }).locator("option:checked")).toHaveText("확인 전");
  expect(new URL(page.url()).hash, "주소의 id 는 읽은 뒤 뺌").not.toContain(`id=${inc.id}`);
  await shot(page, "16_원장_홈에서_특이사항_줄");
  await press(here.getByRole("button", { name: /확인$/ }));
  await expect(page.locator("main table.t tbody tr", { hasText: "가상 특이사항: 수업 중 어지럼" })).toHaveCount(0, LOAD); // 확인 전으로 거른 표에서 빠짐
  const b1 = await todo(page, A, "board");
  expect(b1.n, `확인 뒤 홈 ${b0.n} → ${b0.n - 1}`).toBe(b0.n - 1);
  done("5. 홈 특이사항 줄 → 확인 전 표에서 그 줄 표시 → 확인 → 홈 줄어듦", "-", `홈 ${b0.n} → ${b1.n}`);
});
