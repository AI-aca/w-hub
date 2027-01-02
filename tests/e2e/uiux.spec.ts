// 화면 구성(UI)·쓰기 편함(UX) 반복 점검: 같은 가짜 자료로 지금 있는 화면 전부를 원장·관리자·선생님 계정으로 띄워
//   (1) 화면 사진(넓은 1440px 전부 + 원장은 좁은 768px·휴대폰 390px 도 — 화면_기준 6-2 ⑤, 검사는 세 계정 모두 1440·1280·390·360 4폭 — 보강 7번), (2) 접근성·화면 기준 자동 검사(uiux_audit.ts), (3) 권한 없는 화면이 열리지 않는지를 본다.
// 기준 문서: docs/화면_기준.md. 지금 있는 위반은 tests/e2e/uiux_baseline.json 에 적혀 있고, 거기 없는 '새' 위반이 생기면 빨강이다(줄이는 것만 허용).
//   위반을 고쳤으면: UIUX_WRITE_BASELINE=1 로 이 시험만 돌려 기준 파일을 새로 쓴다(늘어난 줄이 없는지 git diff 로 확인).
//   단, CI(Linux) 글꼴에서만 나는 24px 미만 2줄(17_수업_status)은 Windows 에서 다시 쓰면 지워지므로 되살린다(docs/화면_기준.md 6-2).
// 사진·결과 JSON 은 SHOTS_DIR(없으면 test-results/shots) 아래 uiux/ 에 둔다. 자료는 모두 지어낸 가짜(실제 학생 아님). 화면 사진 비교(픽셀)는 하지 않는다
//   — CI(Linux)와 PC(Windows)의 글꼴 그리기가 달라 흔들리므로, 대신 위 (2)·(3) 의 글자·구조 검사로 막는다.
// 넓게 점검(첫 전체 점검용, CI 에서는 끔): UIUX_FULL=1 이면 선생님·관리자도 좁은 화면, 원장은 390px(휴대폰)·1360px 150% 확대(큰 글씨)까지 찍는다.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { loginAs, prepare, resetDb } from "./fixtures";
import { API, SIGN, WEB } from "./urls";
import { audit, STRICT, type Finding } from "./uiux_audit";
import { assertGeo, BASE_WIDTHS, measure } from "./uiux_layout";

test.describe.configure({ mode: "serial" });
test.beforeAll(resetDb);
const FULL = !!process.env.UIUX_FULL;
const OUT = `${process.env.SHOTS_DIR ?? `${import.meta.dirname}/../../test-results/shots`}/uiux`;
const BASELINE = `${import.meta.dirname}/uiux_baseline.json`;
const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const S: J = {};
// 화면의 '오늘'에 따라 고르는 회차가 요일마다 달라진다(수업 › 성적 입력은 오늘 이전 가장 최근 회차를 먼저 연다). 그래서 이 시험에서는
// 오늘을 '가장 최근 수요일 12시'로 고정한다: 가상 회차 날짜도, 브라우저 시계(page.clock.setFixedTime)도 이 날을 쓴다.
const NOW = (() => { const t = new Date(); t.setHours(12, 0, 0, 0); t.setDate(t.getDate() - ((t.getDay() - 3 + 7) % 7)); return t; })();
const year = NOW.getFullYear();
const ymd = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
const sat = (n: number) => { const t = new Date(NOW); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() + 3 + n * 7); return t; };
const plus = (t: Date, d: number) => { const x = new Date(t); x.setDate(x.getDate() + d); return x; };

async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
async function call(rq: APIRequestContext, action: string, body: J = {}, ws = "weiz", tk = S.owner): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ws, ...body } })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

/** 계정 세 가지: 원장(owner) · 관리자(모든 영역 관리, 원장 아님) · 선생님(수업 열람, 성적 입력, 학생 열람, 분석 입력) */
const ROLES = [
  { key: "원장", email: "owner@test.kr", name: "원장" },
  { key: "관리자", email: "uiux-adm@test.kr", name: "관리선생" },
  { key: "선생님", email: "uiux-t@test.kr", name: "수업선생" },
] as const;
const AREAS = ["students", "class", "scores_weekly", "scores_mock", "scores_naesin", "analysis"];
const TEACHER: Record<string, string> = { students: "viewer", class: "viewer", scores_weekly: "editor", scores_mock: "editor", scores_naesin: "editor", analysis: "editor" };

test("준비: 영역 켜기(시험에서만)·계정 3종·수업·모의고사·내신·문항 분석 가짜 자료", async ({ request }) => {
  test.setTimeout(180_000);
  sql(`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('scores_mock', 'scores_naesin', 'analysis', 'admission')`);
  S.owner = await token(request, "owner@test.kr", "원장");
  const centers = (await call(request, "me")).centers as J[];
  const cid = (ws: string, n: string) => centers.find((c) => c.workspace_id === ws && c.name === n).id;
  const song = cid("weiz", "송도");
  for (const r of ROLES.slice(1)) {
    await token(request, r.email, r.name);
    await call(request, "userSave", { email: r.email, status: "approved", memberships: AREAS.map((a) => ({ workspace_id: "weiz", area: a, role: r.key === "관리자" ? "admin" : TEACHER[a], center_ids: null })) });
  }
  // 수업(실전특강): look.spec.ts 와 같은 모양을 줄여서(반 2개)
  for (const n of ["김수학", "이과학"]) await call(request, "staffSave", { name: n });
  await call(request, "classSetup", { kind: "course", name: "2028 영재학교반" });
  const c = (await call(request, "classMeta")).courses[0].id;
  await call(request, "classSetup", { kind: "term", course_id: c, name: "[1차] 시험 학기", starts_on: ymd(sat(-6)), ends_on: ymd(sat(10)) });
  for (const [name, category] of [["대수", "수학"], ["기하", "수학"], ["물리", "과학"], ["화학", "과학"]]) await call(request, "classSetup", { kind: "subject", course_id: c, name, category });
  for (const [i, name] of ["W1반", "W2반"].entries()) await call(request, "classSetup", { kind: "class", course_id: c, name, short: name.slice(0, 2), sort: i + 1 });
  const m = await call(request, "classMeta");
  const term = m.terms[0].id, cls: number[] = m.classes.map((k: J) => k.id);
  const sub = (x: string) => m.subjects.find((s: J) => s.name === x).id;
  const stf = (x: string) => m.staff.find((s: J) => s.name === x).id;
  await call(request, "rulesSave", { course_id: c, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
    note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: { [sub("대수")]: 40, [sub("물리")]: 30 } });
  const satCells = cls.map((k, i) => ({ class_id: k, subject_id: sub(["대수", "기하"][i]), staff_id: stf("김수학") }));
  const sunCells = cls.map((k, i) => ({ class_id: k, subject_id: sub(["물리", "화학"][i]), staff_id: stf("이과학") }));
  await call(request, "slotSave", { term_id: term, weekday: 6, start_t: "18:30", end_t: "21:30", cells: satCells });
  await call(request, "slotSave", { term_id: term, weekday: 0, start_t: "10:00", end_t: "13:00", cells: sunCells });
  const past: J[] = [];
  // 평가 회차는 지난 3주(학생 리포트는 평가 3회마다 한 차수라 3회가 있어야 리포트와 그 아래 '작업공간 A 모의고사' 칸이 보임)
  for (let w = -3; w <= 2; w++) {
    const d = sat(w), label = `${w + 4}주`;
    if (w === 2) { await call(request, "sessionSave", { term_id: term, kind: "holiday", on_date: ymd(d), note: "학교 시험 휴강" }); continue; }
    const a = await call(request, "sessionSave", { term_id: term, on_date: ymd(d), start_t: "18:30", end_t: "21:30", week_label: label, mock: w < 0, cells: satCells });
    const b = await call(request, "sessionSave", { term_id: term, on_date: ymd(plus(d, 1)), start_t: "10:00", end_t: "13:00", week_label: label, mock: w < 0, cells: sunCells });
    if (w < 0) past.push({ math: a.sessions.find((x: J) => x.on_date === ymd(d)).id, sci: b.sessions.find((x: J) => x.on_date === ymd(plus(d, 1))).id });
  }
  const wk = (await call(request, "weekSave", { term_id: term, category: "수학" })).weeks.find((x: J) => x.category === "수학").id;
  for (const [i, k] of cls.entries()) await call(request, "currSave", { week_id: wk, subject_id: sub("대수"), class_id: k, content: ["S-Core 1 (Sec.1)", "기본 개념 복습"][i], ver: 0, important: i === 0 }); // 별표 켜짐(W1반)·꺼짐(W2반)이 한 화면에(14)
  const FAM = ["김", "이", "박", "최", "정", "강"];
  const stu: Record<number, string[]> = {};
  S.ids = [];
  for (const [ci, k] of cls.entries()) {
    stu[k] = [];
    for (let j = 0; j < 3; j++) {
      const s = await call(request, "studentSave", { name: `${FAM[ci * 3 + j]}학생${ci + 1}${j + 1}`, center_id: song, school_name: "가상중학교", entry_year: year - 1 });
      await call(request, "rosterAdd", { course_id: c, student_ids: [s.id] });
      const r = (await call(request, "rosterList", { course_id: c })).rows.find((x: J) => x.student_id === s.id);
      await call(request, "rosterSave", { course_id: c, student_id: s.id, ver: r.ver, class_id: k });
      stu[k].push(s.id); S.ids.push(s.id);
    }
  }
  for (const [w, x] of past.entries()) for (const [ci, k] of cls.entries()) {
    const pct = (j: number) => Math.max(25, 92 - ci * 7 - j * 14 - (j === 2 ? w * 6 : 0));
    // 마지막 평가 회차 W1반 과학: 둘째 학생은 비워 둠('입력 전'), 셋째 학생은 결석('안 봄') — 실전특강 평가 성적표·성적 입력의 새 표시(PR #44)를 화면 점검에 넣음
    const last = w === past.length - 1 && ci === 0;
    await call(request, "recordsPaste", { session_id: x.math, class_id: k, field: "mock", rows: stu[k].map((sid, j) => ({ student_id: sid, value: Math.round(40 * pct(j) / 100) })) });
    await call(request, "recordsPaste", { session_id: x.sci, class_id: k, field: "mock", rows: stu[k].map((sid, j) => ({ student_id: sid, value: Math.round(30 * pct(j) / 100) })).filter((_, j) => !last || j === 0) });
    await call(request, "recordsPaste", { session_id: x.math, class_id: k, field: "test", rows: stu[k].map((sid, j) => ({ student_id: sid, value: pct(j) })) });
    if (last) await call(request, "recordSave", { session_id: x.sci, class_id: k, student_id: stu[k][2], field: "att", value: "결석" });
  }
  await call(request, "eventSave", { term_id: term, on_date: ymd(sat(0)), title: "학부모 상담 일정 안내", status: "todo", important: true });
  await call(request, "eventSave", { term_id: term, on_date: ymd(sat(1)), title: "교재 주문 확인", status: "todo", important: false }); // 별표 켜짐·꺼짐이 한 화면에(11)
  S.term = term;
  // 모의고사: 시험 1개(문항 4개씩), 응시 6명
  const mid = (await call(request, "mockCreate", { school_year: year, round: 1, title: "가상 전국 모의고사" })).id;
  let g = await call(request, "mockGet", { id: mid });
  const it = (a: (string | number)[][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
  g = await call(request, "mockConfigSave", { id: mid, ver: g.exam.ver, revs: g.exam.revs, school_year: year, round: 1, title: g.exam.title, date: ymd(sat(-1)), conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: it([["1", "대수", 10], ["2", "기하", 10], ["3", "조합", 5], ["4", "대수", 5]]), sci: it([["1", "물리", 10], ["2", "화학", 10], ["3", "생명과학", 5], ["4", "지구과학", 5]]) },
    cutoffs: [{ name: "가상 영재학교", math: 20, sci: 15, grp: null }] });
  g = await call(request, "mockTakerAdd", { id: mid, student_ids: S.ids });
  for (const t of g.takers) await call(request, "mockTakerSave", { id: mid, attempt_id: t.id, ver: t.ver, grade: "중2" });
  const cells: J[] = [];
  g.takers.forEach((t: J, i: number) => { for (const s of ["math", "sci"]) g.items[s].forEach((x: J, j: number) => cells.push({ attempt_id: t.id, item_id: x.id, value: Math.max(0, x.max - ((i + j) % 4) * 2.5), from: null })); });
  await call(request, "mockPaste", { id: mid, cells });
  S.mock = mid;
  // 내신: 소라 수학, 가상중(중)·가상고(고), 지난 학년도·이번 학년도. 입력자는 4글자 이름(관리선생·수업선생)도 넣어 '입력자' 칸 너비를 본다(검수 낮음)
  await call(request, "naesinSubjectSave", { center_id: song, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('weiz', ${song}, '가상중', '중'), ('weiz', ${song}, '가상고', '고')`);
  const ex = async (y: number, sem: number, per: string) => (await call(request, "naesinExamEnsure", { center_id: song, school_year: y, semester: sem, period: per, subject: "수학" })).id;
  const e0 = await ex(year - 1, 2, "기말"), e1 = await ex(year, 1, "중간");
  const sid = (n: string) => `(select id from org.schools where name = '${n}')`;
  sql(`update core.users set name = case email when 'uiux-adm@test.kr' then '관리선생' else '수업선생' end where email in ('uiux-adm@test.kr', 'uiux-t@test.kr')`);
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by) values
    (${e0}, '${S.ids[0]}', ${song}, ${sid("가상중")}, '중1', 70, '정상', '담당A', 'owner@test.kr'), (${e0}, '${S.ids[1]}', ${song}, ${sid("가상중")}, '중1', 90, '정상', '담당A', 'owner@test.kr'),
    (${e1}, '${S.ids[0]}', ${song}, ${sid("가상중")}, '중2', 100, '정상', '담당A', 'uiux-adm@test.kr'), (${e1}, '${S.ids[1]}', ${song}, ${sid("가상중")}, '중2', 85, '정상', '담당A', 'uiux-t@test.kr'),
    (${e1}, '${S.ids[2]}', ${song}, ${sid("가상중")}, '중2', 92.5, '정상', '담당B', 'uiux-adm@test.kr'), (${e1}, '${S.ids[3]}', ${song}, ${sid("가상고")}, '고1', 93.5, '정상', '담당B', 'uiux-t@test.kr'),
    (${e1}, '${S.ids[4]}', ${song}, ${sid("가상고")}, '고1', 98, '특강신청', '', 'owner@test.kr')`);
  // 세 구분(영재학교·과학고 + 실전특강 + 내신)을 가진 학생 하나: 입시 ${year + 2}학년도 관리 → 올해 왼쪽 명단에 칩 셋(검수 낮음: 줄바꿈 확인)
  sql(`insert into people.student_tracks (student_id, track, school_year, status) values ('${S.ids[1]}', 'sci', ${year + 2}, 'active')`);
  // 입시(6-C): 위 학생의 지원학교 문항 둘 · 입시 정보 · 학생 링크 · 가상 예상질문 → 입시 상세·자소서·예상질문·학생 링크 화면 점검(모두 지어낸 자료)
  await call(request, "admEssaySchoolSave", { school_name: "가상점검과고", school_year: null, include_spaces: true, questions: [
    { label: "가상 동기", content: "가상 지원 동기 문항입니다.", limit_chars: 100, details: [] }, { label: "가상 탐구", content: "가상 탐구 문항입니다.", limit_chars: 100, details: [] }] });
  S.adm = S.ids[1];
  S.admT = ((await call(request, "admList", { school_year: year + 2 })).rows as J[]).find((r) => r.student_id === S.adm).track_id;
  await call(request, "admProfileSave", { track_id: S.admT, ver: 0, target_school: "가상점검과고", math_teacher: "가상수학", science_teacher: "가상과학" });
  S.admLink = (await call(request, "admLink", { track_id: S.admT })).token;
  const iq = JSON.stringify([1, 2].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`,
    mainQuestion: `가상 면접 질문 ${i} 입니다?`, intention: `가상 출제 의도 ${i}`, tailQuestions: [`가상 꼬리 질문 ${i}`] })));
  sql(`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${S.admT}, 'ps', '${iq}'::jsonb, 'test-model', 'owner@test.kr')`);
  // 문항 분석: 선택 목록 + 가상중 2학년 1학기 중간 문항 3개
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["qtype", ["계산", "추론", "개념"]], ["difficulty", ["상", "중", "하"]],
    ["unit", ["[중2] 수와 식 (22개정)", "[중2] 일차함수 (22개정)"]]] as [string, string[]][]) await call(request, "anaCodesSave", { kind, subject: "수학", level: "중", names });
  const boot = await call(request, "naesinBoot", { area: "analysis" });
  const key = { school_id: (boot.schools as J[]).find((s) => s.name === "가상중")!.id, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" };
  const st = await call(request, "anaStamp", key);
  await call(request, "anaSave", { ...key, base: st.ver, author: "가상T", comment: "기본 개념 위주의 시험입니다.", questions: [
    { no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: "지수법칙" },
    { no: "2", form: "서술형", qtype: "추론", unit: "[중2] 일차함수", difficulty: "상", content: "그래프 해석" },
    { no: "3", form: "객관식", qtype: "개념", unit: "[중2] 일차함수", difficulty: "하", content: "기울기" }] });
  // 작업공간 B: 학생 1명
  await call(request, "studentSave", { name: "B학생01", center_id: cid("yonsei", "세종") }, "yonsei");
  // 작업공간 A: 수업·성적 자료가 없는 새 학생 1명(학생 › 연도 '연도 없음' 명단 점검용)
  await call(request, "studentSave", { name: "새학생01", center_id: song, school_name: "가상중학교", entry_year: year });
});

/** 점검할 화면 전부. pick = 그 영역에 처음 들어갈 때 왼쪽에서 고르기(같은 창에서는 기억됨). act = 화면을 연 뒤 사진 전에 할 일(고르기·굴리기) */
type Screen = { key: string; path: () => string; area?: "naesin" | "analysis"; act?: (page: Page) => Promise<void> };
const T = () => `/#/weiz/class/${S.term}`;
const MK = () => `/#/weiz/mock/${S.mock}`;
/** 좁은 화면은 조건 줄이 요약 한 줄로 접혀 있다: 펼친다 */
const openCond = async (page: Page) => { const b = page.locator(".cond-sum"); if (await b.isVisible() && (await b.getAttribute("aria-expanded")) === "false") await b.click(); };
/** 학생 › 조건 줄 연도 고르기(PR #32). 같은 창에서는 고른 연도가 남으므로 02 는 늘 올해로 되돌린 뒤 찍는다 */
const pickYear = (v: string) => async (page: Page) => { await openCond(page); await page.locator(".cond").getByLabel("연도", { exact: true }).selectOption(v); await settle(page); };
/** 평가 대시보드 학생 상세·학생 리포트 아래의 '작업공간 A 모의고사' 칸(문서 61, 읽기만)을 화면 안으로 굴림. 학생 리포트는 목록 첫 학생의 보기 창 아래 */
const toMockRead = async (page: Page) => {
  const first = page.locator(".rp-list button.pv-open").first();
  if (await first.count()) { await first.click(); await expect(page.locator("dialog.pv .rp-page").first()).toBeVisible({ timeout: 15_000 }); }
  // 평가 › 반 명단: 모의고사 칸은 학생 상세 옆 창 안 — 첫 줄 종합 [보기]를 Enter 로 연다(글 링크).
  //   누르기(click)는 쓰지 않는다: 이 시험은 시계를 멈춰 알림이 사라지지 않고, 390 폭에서는 앞 화면의 알림이 첫 줄을 가려
  //   누르기가 끝없이 기다렸다(동작 시간 제한이 없어 시험 시간 10분 × 다시 하기 — CI 가 멈춘 것처럼 보임)
  const ev = page.locator("main table.ev tbody tr").first().locator('[data-act="detail"]');
  if (await ev.count()) { await ev.press("Enter", { timeout: 15_000 }); await expect(page.locator("dialog.ev-sheet")).toBeVisible({ timeout: 15_000 }); }
  const box = page.locator(".mr").first();
  if (!(await box.count())) return; // 모의고사 열람 권한이 없는 계정은 칸이 없다
  await expect(box.locator("table, p.note").first()).toBeVisible({ timeout: 15_000 });
  await box.scrollIntoViewIfNeeded();
};
/** 학생 리포트 2쪽 실전특강 평가 성적표 머리: 결석 과목이 있는 학생(박학생13)으로 바꿔 '회차 · 날짜' + '일부 과목' 칩을 화면 안으로(검수 낮음) */
const toRepMock = async (page: Page) => {
  const pick = page.locator(".rp-list").getByRole("button", { name: "박학생13 리포트 보기", exact: true }); // 학생은 목록 → 보기 창(덧붙임 8)
  if (!(await pick.count())) return;
  await pick.click();
  const t = page.locator("dialog.pv table.rk").first();
  await expect(t).toBeVisible({ timeout: 15_000 });
  await t.scrollIntoViewIfNeeded();
};
const SCREENS: Screen[] = [
  { key: "01_홈", path: () => "/#/weiz/home" },
  { key: "02_학생_목록", path: () => "/#/weiz/students", act: (page) => pickYear(String(year))(page) },
  { key: "03_학생_상세", path: () => `/#/weiz/students/${S.ids[0]}` },
  { key: "04_학생_등록", path: () => "/#/weiz/students/new" },
  { key: "05_학생_연도없음", path: () => "/#/weiz/students", act: pickYear("none") },
  { key: "06_학생_연도전체", path: () => "/#/weiz/students", act: pickYear("all") },
  ...["overview", "tasks", "summary", "detail", "math", "science", "input", "status", "dash", "mock", "report", "focus", "alerts", "rules", "roster", "setup"]
    .map((k, i) => ({ key: `${10 + i}_수업_${k}`, path: () => `${T()}/${k}` })).filter((x) => !x.key.endsWith("_tasks")), // 업무 일정은 없앰(원장님 2026-12-10) — 번호는 그대로
  { key: "18b_수업_dash_모의고사칸", path: () => `${T()}/dash`, act: toMockRead },
  { key: "20b_수업_report_모의고사칸", path: () => `${T()}/report`, act: toMockRead },
  { key: "20c_수업_report_성적표머리", path: () => `${T()}/report`, act: toRepMock },
  ...["input", "total", "rank", "report", "trend", "manage", "settings", "log"].map((k, i) => ({ key: `3${i}_모의_${k}`, path: () => `${MK()}/${k}` })),
  ...["input", "stats", "school", "student", "honor", "log"].map((k, i) => ({ key: `4${i}_내신_${k}`, path: () => `/#/weiz/naesin/${k}`, area: "naesin" as const })),
  ...["input", "report", "stats", "list", "settings"].map((k, i) => ({ key: `5${i}_분석_${k}`, path: () => `/#/weiz/naesin/q${k}`, area: "analysis" as const })),
  ...["users", "org", "logs"].map((k, i) => ({ key: `6${i}_관리_${k}`, path: () => `/#/weiz/admin/${k}` })),
  // 입시(영재학교·과학고, 운영에서는 숨김 — 이 시험 DB 에서만 켬): 왼쪽 화면 목록 6개(6-2 ⑤)
  ...["", "bulk", "exemplars", "materials", "settings", "guide"].map((k, i) => ({ key: `8${i}_입시_${k || "list"}`, path: () => `/#/weiz/${k === "materials" ? "apply" : "record"}${k ? "/" + k : ""}` })),
  // 입시 한 학생(6-C): 상세 · 자소서 편집창 · 예상질문 · 학생 링크 화면(로그인 없이 여는 화면 — 로그인한 채로 열어도 같은 화면)
  { key: "86_입시_상세", path: () => `/#/weiz/record/${S.adm}` },
  { key: "87_입시_자소서", path: () => `/#/weiz/essay/${S.adm}/${S.admT}` },
  { key: "88_입시_예상질문", path: () => `/#/weiz/interview/${S.adm}/${S.admT}` },
  { key: "89_입시_학생링크", path: () => `/?student=${encodeURIComponent(S.admLink)}` },
  { key: "70_작업공간 B_홈", path: () => "/#/yonsei/home" },
  { key: "71_작업공간 B_학생", path: () => "/#/yonsei/students" },
  { key: "72_작업공간 B_내신", path: () => "/#/yonsei/naesin/input" },
  { key: "73_작업공간 B_기출", path: () => "/#/yonsei/naesin/qinput" },
  { key: "74_작업공간 B_관리", path: () => "/#/yonsei/admin/users" },
];

/** 화면이 다 그려질 때까지: 불러오는 중 없음 + 서버 요청이 잠잠함 */
async function settle(page: Page): Promise<void> {
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
}
/** 내신 조건 줄(성적·기출 분석이 같이 씀)에서 소라 · 올해 · 가상중 · 2학년 · 1학기 중간.
 *  시험 칸이 없는 화면(학교별·학생별 점수 변화 · 기출 시험 목록 — 효과 없는 칸은 숨김)이면 고르지 않고 false(다음 화면에서 다시 고른다) */
async function pick(page: Page, area: "naesin" | "analysis"): Promise<boolean> {
  await openCond(page);
  const cond = page.locator(".cond");
  if (!(await cond.getByRole("group", { name: "시험", exact: true }).count())) return false;
  const center = page.getByRole("combobox", { name: "센터", exact: true }); // 센터 고르기는 머리 제목 옆(항목 117 공용 틀) — 조건 줄 밖
  if (await center.count()) await center.selectOption({ label: "송도" });
  await settle(page);
  if (area === "analysis") {
    await cond.getByLabel("학년도", { exact: true }).selectOption(String(year));
    await settle(page);
    const sc = cond.getByLabel("학교", { exact: true });
    await sc.selectOption((await sc.locator("option", { hasText: "가상중" }).getAttribute("value"))!);
    await cond.getByLabel("학년", { exact: true }).selectOption({ label: "2학년" });
  }
  await cond.getByRole("group", { name: "시험", exact: true }).getByRole("button", { name: /^1학기 중간/ }).click();
  await settle(page);
  return true;
}
/** 지금 보이는 화면의 이름표: 제목 + 고른 탭 + 왼쪽에서 고른 항목(권한이 없어 다른 화면으로 넘어갔는지 보려고) */
const ident = (page: Page) => page.evaluate(() => [".head .title", ".tabs a.on", ".side .item.on .tx, .side a.item.on"]
  .map((s) => (document.querySelector(s)?.textContent ?? "").replace(/\s+/g, " ").trim()).join(" | "));

/** 총괄 확정(2026-12-10) 화면 자리 검사: ① 1366×768 에서 내신·실전특강 왼쪽 화면 목록이 굴리지 않고 다 보임
 *  ② 조건 줄이 1440px 에서 한 줄, 1280px 에서 두 줄 이하 ③ 390px 에서 위쪽 띠·왼쪽 화면 목록·조건 줄이 잘리거나 가려져 못 누르는 것이 없음 */
async function layoutChecks(page: Page): Promise<void> {
  const lines = () => page.evaluate(() => {
    // 칸 윗변이 앞 줄보다 16px 넘게 내려가면 새 줄(높이가 다른 칸이 세로 가운데 맞춤으로 몇 px 내려온 것은 같은 줄)
    const tops = [...document.querySelectorAll(".cond-f > *")].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.getBoundingClientRect().top).sort((a, b) => a - b);
    let n = tops.length ? 1 : 0, base = tops[0] ?? 0;
    for (const t of tops) if (t - base > 16) { n++; base = t; }
    return n;
  });
  const lastCut = () => page.evaluate(() => {
    const side = document.querySelector("aside.side");
    const last = [...(side?.querySelectorAll("nav a.item") ?? [])].at(-1);
    if (!side || !last) return "목록 없음";
    const lb = Math.round(last.getBoundingClientRect().bottom), sb = Math.round(Math.min(side.getBoundingClientRect().bottom, innerHeight));
    return lb > sb + 1 || side.scrollHeight > side.clientHeight + 1 ? `${(last.textContent ?? "").trim()} (아래 끝 ${lb}px > 왼쪽 칸 ${sb}px, 높이 ${side.scrollHeight}/${side.clientHeight}, ${side.className})` : "";
  });
  const targets = [["실전특강", `${T()}/overview`], ["내신", "/#/weiz/naesin/input"], ["모의고사", `${MK()}/input`]] as const;
  // 왼쪽이 있는 모든 메뉴(두 번째 화면까지)에서 왼쪽 너비·본문 시작·경로·제목 자리가 같다(화면_기준 3장, 12-11 총괄 지적). 재어 본 값은 보고서용으로 남긴다.
  const sided = [...targets, ["실전특강2", `${T()}/summary`], ["내신2", "/#/weiz/naesin/stats"], ["기출", "/#/weiz/naesin/qinput"], ["모의고사2", `${MK()}/total`],
    ["관리", "/#/weiz/admin/users"], ["관리2", "/#/weiz/admin/org"]] as const;
  const at = () => page.evaluate(() => {
    const b = (s: string) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width) }; };
    return { side: b("aside.side")?.w ?? 0, main: b("main.main")?.x ?? 0, crumb: b(".head .crumb"), h1: b(".head h1"), cond: b(".head .cond") };
  });
  const measured: Record<string, unknown> = {};
  for (const [w, h] of [[1440, 900], [1366, 768]] as const) {
    await page.setViewportSize({ width: w, height: h });
    const rows: [string, Awaited<ReturnType<typeof at>>][] = [];
    for (const [n, p] of sided) { await page.goto(p); await settle(page); rows.push([n, await at()]); }
    measured[`${w}x${h}`] = Object.fromEntries(rows);
    // 조건 줄 자리는 조건 줄이 있는 첫 화면과 견준다 — 첫 화면(실전특강 개요)에 조건 줄이 없으면 전에는 모든 화면의 이 검사가 꺼졌다(1366 기출 180 ≠ 132 를 못 잡음, 항목 117 총괄 msg_55b547242b48)
    const condBase = rows.find(([, r]) => r.cond)?.[1].cond;
    expect(condBase, `${w}px: 조건 줄이 있는 화면이 하나는 있어야 함`).toBeTruthy();
    for (const [n, r] of rows) {
      expect(r.side, `${w}px ${n}: 왼쪽 너비 252px`).toBe(252);
      expect(r.main, `${w}px ${n}: 본문 시작 자리`).toBe(rows[0][1].main);
      expect([r.crumb?.x, r.crumb?.y, r.h1?.x, r.h1?.y], `${w}px ${n}: 경로·제목 자리`).toEqual([rows[0][1].crumb?.x, rows[0][1].crumb?.y, rows[0][1].h1?.x, rows[0][1].h1?.y]);
      if (r.cond && condBase) expect([r.cond.x, r.cond.y], `${w}px ${n}: 조건 줄 자리`).toEqual([condBase.x, condBase.y]);
    }
  }
  writeFileSync(`${OUT}/93_자리_재기.json`, JSON.stringify(measured, null, 1));
  await page.setViewportSize({ width: 1366, height: 768 });
  for (const [n, p] of targets) {
    await page.goto(p); await settle(page);
    await page.screenshot({ path: `${OUT}/90_왼쪽목록_1366x768_${n}.png` });
    await expect.poll(lastCut, { message: `1366×768 ${n}: 왼쪽 화면 목록이 굴려야 다 보임` }).toBe("");
  }
  for (const [w, max] of [[1440, 1], [1280, 2]] as const) {
    await page.setViewportSize({ width: w, height: 900 });
    for (const [n, p] of targets) {
      await page.goto(p); await settle(page);
      await expect.poll(lines, { message: `${w}px ${n}: 조건 줄 줄 수` }).toBeLessThanOrEqual(max);
    }
    await page.goto("/#/weiz/students"); await settle(page);
    await expect.poll(lines, { message: `${w}px 학생: 조건 줄 줄 수` }).toBeLessThanOrEqual(max);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [n, p] of [...targets, ["학생", "/#/weiz/students"], ["입시", "/#/weiz/record"]] as const) {
    await page.goto(p); await settle(page);
    // 위쪽 띠: 메뉴 하나하나가 화면 안(가로로 굴려 닿는 것은 됨 — 잘린 채 못 누르는 것만 안 됨)
    const top = await page.evaluate(() => [...document.querySelectorAll(".top a, .top button")].filter((e) => {
      const r = e.getBoundingClientRect(); if (!r.width) return false;
      // 밀리는 상자는 메뉴 목록(.mlist)이나 390 의 메뉴 칸 전체(.menu — 항목 117 M1) 어느 쪽이든
      const sc = [e.closest(".mlist"), e.closest(".menu"), e.closest("nav")].some((x) => !!x && x.scrollWidth > x.clientWidth);
      return sc ? false : r.right > innerWidth + 1 || r.left < -1;
    }).map((e) => (e.textContent ?? "").trim()));
    expect(top, `390px ${n}: 위쪽 띠 잘림`).toEqual([]);
    // 조건 줄: 요약 한 줄 → 펼치면 칸마다 화면 안
    await openCond(page);
    const cond = await page.evaluate(() => [...document.querySelectorAll(".cond-f select, .cond-f input, .cond-f button")].filter((e) => {
      const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1);
    }).map((e) => e.getAttribute("aria-label") || (e.textContent ?? "").trim()));
    expect(cond, `390px ${n}: 조건 줄 칸이 화면 밖`).toEqual([]);
    await page.screenshot({ path: `${OUT}/91_390_조건줄_${n}.png` });
    // 왼쪽 화면 목록: [화면 목록] 단추로 펼치면 항목마다 화면 안·24px 이상
    const btn = page.getByRole("button", { name: "화면 목록", exact: true });
    if (await btn.count()) {
      await btn.click();
      const bad = await page.evaluate(() => [...document.querySelectorAll("aside.side nav a.item")].filter((e) => {
        const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.height < 24;
      }).map((e) => (e.textContent ?? "").trim()));
      expect(bad, `390px ${n}: 왼쪽 화면 목록 항목이 잘림`).toEqual([]);
      await page.screenshot({ path: `${OUT}/92_390_화면목록_${n}.png` });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

type Row = { screen: string; role: string; width: number; ident: string; findings: Finding[]; texts: J };
const results: Row[] = [];
const VIEWS: Record<string, { w: number; h: number }> = { wide: { w: 1440, h: 900 }, wide1280: { w: 1280, h: 800 }, narrow: { w: 768, h: 1000 }, phone: { w: 390, h: 844 }, phone360: { w: 360, h: 800 }, zoom150: { w: 960, h: 600 } };
// 보강 7번(4폭 1440·1280·390·360): 묶음마다 첫 폭에서 화면을 한 번 열고(goto·settle) 사진을 찍은 뒤, 같은 화면에서 창 너비만 바꿔(1440→1280, 390→360) 다시 잰다.
//   화면을 다시 열지 않으므로 늘어나는 시간은 너비 바꾸기 + 검사뿐이다. 뒤 폭 사진은 첫 폭에 없던 위반이 나왔을 때만 남긴다.
//   두 폭은 같은 화면 배치 구간(layout.ts 의 1099px 경계 같은 쪽)이라 너비만 바꿔도 처음 연 것과 같은 화면이 된다.
const PASSES = (role: string): string[][] => role === "원장"
  ? (FULL ? [["wide", "wide1280"], ["narrow"], ["phone", "phone360"], ["zoom150"]] : [["wide", "wide1280"], ["narrow"], ["phone", "phone360"]])
  : FULL ? [["wide", "wide1280"], ["narrow"], ["phone", "phone360"]] : [["wide", "wide1280"], ["phone", "phone360"]];
/** 기본 규격 좌표(uiux_layout.ts): 메뉴마다 대표 화면(홈 · 목록 · 대시보드 · 넓은 입력 표)을 1440·1024·390 에서 재고 사진(base_*)을 남긴다 */
const BASE = ["01_홈", "02_학생_목록", "03_학생_상세", "16_수업_input", "18_수업_dash", "30_모의_input", "31_모의_total", "40_내신_input", "41_내신_stats", "53_분석_list", "60_관리_users", "70_작업공간 B_홈", "71_작업공간 B_학생", "74_작업공간 B_관리", "80_입시_list"];
test("기본 규격: 카드 줄 · 표 정렬 · 줄 단추 · 머리·조건 줄 좌표(1440·1024·390)", async ({ page }) => {
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  await page.clock.setFixedTime(NOW);
  await prepare(page);
  await page.goto("/");
  await loginAs(page, "owner@test.kr", "원장");
  const picked = new Set<string>();
  for (const [w, h] of BASE_WIDTHS) {
    await page.setViewportSize({ width: w, height: h });
    for (const s of SCREENS.filter((x) => BASE.includes(x.key))) {
      await page.goto(s.path());
      await settle(page);
      if (s.area && !picked.has(s.area) && (await page.locator(".cond").count())) { if (await pick(page, s.area)) picked.add(s.area); }
      if (s.act) await s.act(page);
      if (w < 768) await openCond(page);
      await page.mouse.move(1, 1);
      await page.screenshot({ path: `${OUT}/base_${s.key}_${w}.png`, fullPage: true });
      assertGeo(await measure(page), `${s.key} ${w}px`);
    }
  }
});
/** 창 너비를 바꾼 뒤 배치가 다시 그려질 때까지(두 프레임) */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
// 폭을 바꾼 뒤: 두 그림 차례 + 표 상자 맞춤(table_fit.ts — 크기 감시가 다음 그림 차례에 돈다)이 지금 폭으로 끝날 때까지. 맞춘 폭 표(data-fit-w)가 있는 상자만 본다.
//   두 그림 차례만 기다리면 맞춤 전에 재는 회차가 있다(uiux 453: 54 분석 설정 · 25 실전특강 설정, 관리자 1280 표 카드 밖 143 · 150px — 바로 뒤 사진에서는 카드 안)
//   맞춤은 늘 끝나지만 느린 컴퓨터에서는 5초를 넘길 때가 있다(12-28 되풀이: 화면을 40배 느리게 하면 5.2초 뒤에 맞춰짐). 그래서 30초까지 기다리고, 5초를 넘기면 걸린 시간을 기록에 남긴다. 30초 뒤에도 다르면 화면 흠이다
const fitted = async (page: Page, where: string) => {
  await frames(page);
  const off = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".tbox[data-fit-w]")].filter((b) => b.dataset.fitW !== String(b.clientWidth)).map((b) => `${b.querySelector("table")?.getAttribute("aria-label") ?? b.className}: 맞춘 폭 ${b.dataset.fitW} · 지금 폭 ${b.clientWidth}`));
  const t0 = Date.now();
  await expect.poll(off, { message: `${where}: 표 상자가 지금 폭으로 맞춰지지 않음`, timeout: 30_000 }).toEqual([]);
  if (Date.now() - t0 > 5000) console.log(`표 폭 맞춤이 늦음: ${where} ${Date.now() - t0}ms`);
};

for (const role of ROLES) {
  test(`화면 점검: ${role.key}`, async ({ page }) => {
    test.setTimeout(FULL ? 1_200_000 : 600_000);
    mkdirSync(OUT, { recursive: true });
    const errs: string[] = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.clock.setFixedTime(NOW);
    await prepare(page);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Google 계정으로 로그인" })).toBeVisible();
    if (role.key === "원장") {
      // 로그인 화면도 네 폭 + 768 모두 잰다(.gatebox 폭을 화면에 맞춘 뒤 390·360 점검 다시 켬)
      for (const v of ["wide", "wide1280", "narrow", "phone", "phone360"]) {
        await page.setViewportSize({ width: VIEWS[v].w, height: VIEWS[v].h });
        await frames(page);
        if (v === "wide" || v === "narrow" || v === "phone360") await page.screenshot({ path: `${OUT}/00_로그인_${v}.png` });
        results.push({ screen: "00_로그인", role: role.key, width: VIEWS[v].w, ident: "로그인", ...(await audit(page, true)) });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await loginAs(page, role.email, role.name);
    // 좁은 화면 표 꺾임(표_꺾임)·짧은 글 꺾임은 세 계정 모두 390·360 에서 본다
    const picked = new Set<string>();
    for (const [v, ...more] of PASSES(role.key)) {
      const vp = VIEWS[v];
      await page.setViewportSize({ width: vp.w, height: vp.h });
      for (const s of SCREENS) {
        await page.goto(s.path());
        await settle(page);
        if (s.area && !picked.has(s.area) && (await page.locator(".cond").count())) { if (await pick(page, s.area)) picked.add(s.area); }
        if (s.act) await s.act(page);
        await page.mouse.move(1, 1); // 마우스가 얹힌 줄의 hover 색이 검사·사진에 섞이지 않게(위쪽 띠 빈 곳)
        const id = await ident(page);
        // 큰 글씨(zoom150): CSS 가 px 이라 브라우저 글자 크기 설정은 듣지 않고 확대만 듣는다 → 150% 확대 = 1440px 화면이 960px 로 줄어든 배치와 같다.
        await page.screenshot({ path: `${OUT}/${s.key}_${role.key}_${v}.png` });
        const first = await audit(page, true);
        results.push({ screen: s.key, role: role.key, width: vp.w, ident: id, ...first });
        if (!more.length) continue;
        const seen = new Set(first.findings.map((f) => `${f.rule}|${f.sig}`));
        for (const v2 of more) {
          await page.setViewportSize({ width: VIEWS[v2].w, height: VIEWS[v2].h });
          await fitted(page, `${s.key} ${role.key} ${v} → ${v2}`);
          const next = await audit(page, true);
          results.push({ screen: s.key, role: role.key, width: VIEWS[v2].w, ident: id, ...next });
          if (next.findings.some((f) => !seen.has(`${f.rule}|${f.sig}`))) await page.screenshot({ path: `${OUT}/${s.key}_${role.key}_${v2}.png` });
        }
        await page.setViewportSize({ width: vp.w, height: vp.h });
      }
    }
    if (role.key === "원장") await layoutChecks(page);
    writeFileSync(`${OUT}/결과_${role.key}.json`, JSON.stringify(results.filter((r) => r.role === role.key), null, 1));
    expect(errs, "화면 오류(pageerror)가 없어야 함").toEqual([]);
  });
}

test("권한: 선생님에게 관리 화면이 열리지 않음(원장과 다른 화면으로 넘어감)", () => {
  expect(new Set(results.map((r) => r.role)).size, "앞의 화면 점검 세 개가 먼저 돌아야 함").toBe(3);
  const at = (role: string, screen: string) => results.find((r) => r.role === role && r.screen === screen && r.width === 1440)?.ident;
  // 선생님 = 수업 열람·평가 입력 → 평가 설정·수업 설정·분석 설정·관리 메뉴는 원장 화면과 달라야 한다. 모의고사 설정은 입력 권한부터 열린다(12-28)
  for (const s of ["23_수업_rules", "25_수업_setup", "54_분석_settings", "60_관리_users", "61_관리_org", "62_관리_logs"]) {
    expect(at("선생님", s), `${s}: 선생님에게 원장과 같은 화면이 열림`).not.toBe(at("원장", s));
  }
  expect(at("선생님", "36_모의_settings"), "모의고사 설정은 선생님(입력)에게도 열림").toBe(at("원장", "36_모의_settings"));
  // 관리자(원장 아님)도 관리 메뉴는 열리지 않는다
  for (const s of ["60_관리_users", "61_관리_org", "62_관리_logs"]) expect(at("관리자", s), `${s}: 관리자에게 관리 화면이 열림`).not.toBe(at("원장", s));
});

test("기준 대조: 기준 파일(uiux_baseline.json)에 없는 새 위반이 없어야 함", () => {
  expect(results.length, "앞의 화면 점검이 먼저 돌아야 함").toBeGreaterThan(SCREENS.length * 3);
  // 위반 하나 = '화면|규칙|요소 모양'. 같은 화면의 넓이·계정은 합친다(어느 계정에서든 처음 보이는 위반이면 새 것).
  const now = new Map<string, Set<string>>();
  for (const r of results) for (const f of r.findings) {
    if (!now.has(r.screen)) now.set(r.screen, new Set());
    now.get(r.screen)!.add(`${f.rule}|${f.sig}`);
  }
  // 글칸_손잡이·금지_문구·영어_낱말(6-2 ①④)은 기준 파일 예외 없이 0건이어야 한다
  const strict = [...now].flatMap(([k, v]) => [...v].filter((x) => STRICT.has(x.split("|")[0])).map((x) => `${k} :: ${x}`));
  const cur: Record<string, string[]> = Object.fromEntries([...now].sort().map(([k, v]) => [k, [...v].filter((x) => !STRICT.has(x.split("|")[0])).sort()]).filter(([, v]) => v.length));
  writeFileSync(`${OUT}/위반_지금.json`, JSON.stringify(cur, null, 1));
  expect(strict, "예외 없이 0건이어야 하는 위반(글 칸 손잡이·금지 문구)").toEqual([]);
  if (FULL) return; // 넓게 점검(휴대폰·확대 포함)은 보고서용: 기준 파일은 CI 와 같은 화면 묶음으로만 만들고 대조한다
  if (process.env.UIUX_WRITE_BASELINE) { writeFileSync(BASELINE, JSON.stringify(cur, null, 1) + "\n"); return; }
  const base: Record<string, string[]> = JSON.parse(readFileSync(BASELINE, "utf8"));
  const added: string[] = [];
  for (const [k, v] of Object.entries(cur)) for (const x of v) if (!(base[k] ?? []).includes(x)) added.push(`${k} :: ${x}`);
  const gone = Object.entries(base).flatMap(([k, v]) => v.filter((x) => !(cur[k] ?? []).includes(x)).map((x) => `${k} :: ${x}`));
  if (gone.length) console.log(`[화면 기준] 고쳐져서 사라진 위반 ${gone.length}건 — UIUX_WRITE_BASELINE=1 로 기준 파일을 줄여 주세요.\n  ${gone.join("\n  ")}`);
  expect(added, "새 화면 기준 위반(docs/화면_기준.md 를 보고 고치세요)").toEqual([]);
});

// 표 상자 검사(uiux_audit 19 ①②③ · 18-2)가 일부러 어긋난 표본을 잡고 바른 표본은 그냥 두는지(12-11 다시 검수 중간-1·2). 앱 없이 표본 글만 띄운다.
test("검사 표본: 본문 밀림 · 카드 밖 표 · 고정 칸 겹침 · 날짜 가운데 꺾임", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const row = (i: number) => `<tr><td class="f">가상${i}</td><td>송도</td><td>서울과학고 2학년 1반</td><td>합격</td><td>진단 완료</td><td>2026학년도</td></tr>`;
  const tbl = (cls: string) => `<table class="${cls}" style="width:700px;border-collapse:collapse"><thead><tr><th>이름</th><th>센터</th><th>학교</th><th>결과</th><th>상태</th><th>학년도</th></tr></thead><tbody>${[1, 2, 3].map(row).join("")}</tbody></table>`;
  const shell = (body: string, css: string) => `<html lang="ko"><style>body{margin:0;font-size:14px} .main{width:390px} .content{overflow:auto;padding:10px;height:800px} .card{border:1px solid #ccc;margin-bottom:10px} td,th{padding:6px 10px;white-space:nowrap} ${css}</style><body><div class="main"><div class="content">${body}</div></div></body></html>`;
  const rules = async () => (await audit(page, true)).findings.filter((f) => ["가로_넘침", "표_카드밖", "표_겹침", "표_꺾임"].includes(f.rule)).map((f) => `${f.rule} ${f.sig.replace(/^\S+ /, "")}`.trim());
  // 어긋난 표본 1: 카드에 상자가 없어 표가 카드 밖으로 나가 본문이 밀리고, 첫 칸 고정은 본문 기준·바탕 투명
  await page.setContent(shell(`<div class="card">${tbl("t bad1")}</div>`, `.bad1 td.f{position:sticky;left:0;background:transparent}`));
  const r1 = await rules();
  expect(r1.some((x) => x.startsWith("가로_넘침") && x.includes("본문 처음")), `본문 밀림 ${r1}`).toBe(true);
  expect(r1.some((x) => x.startsWith("표_카드밖")), `카드 밖 표 ${r1}`).toBe(true);
  expect(r1.some((x) => x.includes("고정 칸 바탕 투명")), `바탕 투명 ${r1}`).toBe(true);
  // 어긋난 표본 2: 상자는 있으나 다음 칸이 고정 칸 위에 그려짐(민 상태에서 겹침)
  await page.setContent(shell(`<div class="card"><div class="tbox" style="overflow-x:auto">${tbl("t bad2")}</div></div>`, `.bad2 td.f{position:sticky;left:0;background:#fff;z-index:1} .bad2 td:not(.f){position:relative;z-index:5;background:#fee}`));
  const r2 = await rules();
  expect(r2.some((x) => x.includes("고정 칸 위에 다른 칸")), `겹침 ${r2}`).toBe(true);
  // 어긋난 표본 3: 좁은 숫자 카드에서 날짜가 가운데서 꺾임(2026-12- / 12 (토), 리눅스·윈도우 글꼴 모두 꺾이도록 65px)
  await page.setContent(shell(`<div class="card" style="width:65px;font-size:19px">2026-12-12 (토)</div>`, ""));
  const r3 = await rules();
  expect(r3.some((x) => x.includes("날짜 가운데 꺾임")), `날짜 꺾임 ${r3}`).toBe(true);
  // 바른 표본: 표 상자 안에서만 밀리고, 첫 칸은 상자 안 고정·불투명, 날짜는 날짜 뒤에서만 줄바꿈
  await page.setContent(shell(`<div class="card"><div class="tbox" style="overflow-x:auto">${tbl("t ok")}</div></div><div class="card" style="width:120px;font-size:19px"><span style="white-space:nowrap">2026-12-12</span> (토)</div>`,
    `.ok td.f{position:sticky;left:0;background:#fff;z-index:1}`));
  expect(await rules(), "바른 표본은 0건").toEqual([]);
});

// 금지 문구(uiux_audit 14, 보강 8번)가 옛 화면 이름·개발 글자를 잡고, 표 본문 자료에 든 ID·true·false 는 그냥 두는지. 앱 없이 표본 글만 띄운다.
test("검사 표본: 금지 문구(옛 화면 이름 · 개발 글자 · 화면 글의 ID·true·false)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const forbid = async () => (await audit(page)).findings.filter((f) => f.rule === "금지_문구").map((f) => f.sig.split(" ").slice(1).join(" "));
  await page.setContent(`<html lang="ko"><body><h1>표본</h1><h3>칸 기록</h3><p>3단계 작업</p><p>시험지 분석</p><p>Choose Files</p><span>평균 NaN</span><b>값: undefined</b><i>null</i>` +
    `<button>ID 찾기</button><table><thead><tr><th>false</th></tr></thead></table><label>보기 true</label><input aria-label="학생 ID"></body></html>`);
  const bad = await forbid();
  for (const w of ["칸 기록", "3단계", "시험지 분석", "Choose Files", "NaN", "undefined", "null", "ID", "false", "true", "aria-label ID"]) expect(bad, `${w} 를 잡아야 함: ${bad}`).toContain(w);
  await page.setContent(`<html lang="ko"><body><h1>표본</h1><h3>바뀐 내역</h3><p>내신 기출 분석</p><p>최근 5개년 2단계 지필 통과 실적 기준</p><button>파일 고르기</button>` +
    `<div class="tbox"><table><thead><tr><th>이름</th><th>메모</th></tr></thead><tbody><tr><td>가상1</td><td title="true ID false">true ID false</td></tr></tbody></table></div></body></html>`);
  expect(await forbid(), "바른 표본(표 본문 자료·칸 속성의 ID·true·false)은 0건").toEqual([]);
});

// 보강 7번 새 규칙 3종(uiux_audit 20 표_잘림 · 21 짧은글_꺾임 · 22 조건본문_중복)과 면접 질문 번호(Q1) 영어 허용이 어긋난 표본을 잡고 바른 표본은 그냥 두는지. 앱 없이 표본 글만 띄운다.
test("검사 표본: 표 잘림 · 짧은 글 꺾임 · 조건 본문 중복 · 질문 번호", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const NEW = ["표_잘림", "짧은글_꺾임", "조건본문_중복", "영어_낱말"];
  const rules = async () => (await audit(page, true)).findings.filter((f) => NEW.includes(f.rule)).map((f) => `${f.rule} ${f.sig.replace(/^\S+ /, "")}`.trim());
  const tbl = `<table style="width:600px"><thead><tr><th>이름</th><th>센터</th><th>학교</th></tr></thead><tbody><tr><td>가상1</td><td>센터1</td><td>가상중</td></tr></tbody></table>`;
  const sel = (name: string, o: string[]) => `<select aria-label="${name}">${o.map((x) => `<option>${x}</option>`).join("")}</select>`;
  const YEARS = ["2027", "2026", "2025", "2024"];
  const cond = (h1: string) => `<div class="head">${h1}<div class="cond" role="group" aria-label="조건"><button class="cond-sum"><span class="cond-v">조건</span></button>` +
    `<div class="cond-f">${sel("센터", ["센터1", "센터2", "센터3"])}${sel("학년도", YEARS)}</div></div></div>`;
  const shell = (head: string, body: string) => `<html lang="ko"><style>body{margin:0;font-size:14px} .main{width:360px} .content{padding:10px} .card{border:1px solid #ccc}</style>` +
    `<body><div class="main">${head}<div class="content">${body}</div></div></body></html>`;
  // 어긋난 표본: 가림 상자(overflow hidden)에 잘린 표 · 좁은 칸의 '2026학년도'·칩 '달빛'·짧은 글 · 좁은 화면 두 줄 머리 제목 · 본문에 다시 놓인 센터(같은 이름)·연도(같은 선택지) 고르기
  await page.setContent(shell(cond(`<h1 style="width:40px">성적 입력</h1>`),
    `<div class="card" style="overflow:hidden">${tbl}</div><p style="width:50px">2026학년도</p><span class="chip" style="display:inline-block;width:16px">달빛</span>` +
    `<div class="card" style="width:30px"><b>학년도</b></div>${sel("센터", ["센터1", "센터2", "센터3"])}${sel("보는 해", YEARS)}`));
  const bad = await rules();
  for (const w of ["표_잘림 가림 상자에 잘림", "짧은글_꺾임 학년도 꺾임", "짧은글_꺾임 짧은 글 두 줄", "짧은글_꺾임 머리 제목 두 줄", "조건본문_중복 이름 센터", "조건본문_중복 선택지 같음"]) {
    expect(bad.some((x) => x.startsWith(w)), `${w} 를 잡아야 함: ${bad}`).toBe(true);
  }
  // 밀림 상자(.tbox)째 가림 상자에 잘린 표 · flex 줄에서 긴 꼬리말에 밀려 두 줄이 된 이름(25_수업_setup 반 목록 모양)도 잡는다
  await page.setContent(shell("", `<div class="card" style="overflow:hidden"><div class="tbox" style="overflow-x:auto;width:600px">${tbl}</div></div>` +
    `<a class="item" style="display:flex;gap:8px;width:200px">W1반<small style="margin-left:auto">가상 자료 12건 · 시간표 3건 · 담임 가상선생</small></a>`));
  const bad2 = await rules();
  expect(bad2, "밀림 상자가 잘림").toContain("표_잘림 밀림 상자가 잘림");
  expect(bad2, "flex 안 이름 두 줄").toContain("짧은글_꺾임 짧은 글 두 줄");
  // 바른 표본: 가림 카드 안 .tbox 에서만 밀리는 표 · 한 줄 '2026학년도'·칩 · 한 줄 머리 제목 · 본문에는 조건 줄에 없는 고르기와 저장용(form)·표 안 고르기만 · 면접 질문 번호 Q1·Q2
  await page.setContent(shell(cond("<h1>표본</h1>"),
    `<div class="card" style="overflow:hidden"><div class="tbox" style="overflow-x:auto;max-width:100%">${tbl}</div></div><p><span style="white-space:nowrap">2026학년도</span> 입시</p>` +
    `<span class="chip">달빛</span>${sel("보기", ["표", "그래프", "둘 다"])}<form>${sel("센터", ["센터1", "센터2", "센터3"])}</form>` +
    `<div class="tbox"><table><thead><tr><th>학년도</th></tr></thead><tbody><tr><td>${sel("학년도", YEARS)}</td></tr></tbody></table></div><button>Q1</button><h3>Q2</h3>` +
    // 안내 문장 속 낱말(<u>·<code>)이 문장과 함께 줄을 바꾸는 것과, 작은 꼬리말이 붙은 한 줄 카드 제목은 꺾임이 아니다
    `<p class="note" style="width:70px">이 칸은 <u>자세히</u> 보기와 <code>숨기기</code> 를 씁니다</p><div class="ch"><h3>엑셀 가져오기 <small style="font-size:11px">관리 전용</small></h3></div>`));
  expect(await rules(), "바른 표본은 0건").toEqual([]);
});

// 입력 칸 테두리(uiux_audit 10-2, #154 확인 검수 L-2): 글자 검사가 못 보는 여러 줄 태그·다른 이름 클래스의 옅은 테두리를 실제 계산된 색으로 잡는지. 앱 없이 표본 글만 띄운다.
test("검사 표본: 입력 칸 테두리는 --input-line(초점·틀림 색 포함)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const found = async () => (await audit(page)).findings.filter((f) => f.rule === "입력_테두리").map((f) => f.sig);
  const shell = (body: string) => `<html lang="ko"><style>:root{--input-line:#7a879b;--input-focus:#0e2240;--input-bad:#b4232f} .faint{border:1px solid #e3e8f0}</style><body><h1>표본</h1>${body}</body></html>`;
  await page.setContent(shell(`<select\n  aria-label="여러 줄 태그"\n  style="border:1px solid #e3e8f0"><option>가</option></select><input class="faint" aria-label="다른 이름 클래스"><textarea aria-label="글" style="border:1px solid #eef2f8"></textarea>`));
  expect(await found(), "옅은 테두리 셋").toHaveLength(3);
  await page.setContent(shell(`<input aria-label="보통" style="border:1px solid var(--input-line)"><input aria-label="틀림" style="border:1px solid var(--input-bad)">` +
    `<input id="f" aria-label="초점" style="border:1px solid var(--input-line)" onfocus="this.style.borderColor='var(--input-focus)'"><table><tbody><tr><td><input aria-label="표 칸" style="border:0"></td></tr></tbody></table>` +
    `<input type="checkbox" aria-label="고르기" style="border:1px solid #e3e8f0">`));
  await page.focus("#f");
  expect(await found(), "바른 표본은 0건").toEqual([]);
});
