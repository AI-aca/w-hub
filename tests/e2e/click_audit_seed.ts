// 누름 점검(click_audit.spec.ts)의 가상 자료 세 가지: 학생 0명(empty) · 보통(normal) · 많음(many, 작업공간마다 학생 500명).
// 모두 지어낸 자료다(이름·학교 '가상…'). 센터·작업공간은 이름이 아니라 서버가 준 번호로 고른다(이름을 코드에 적지 않는다).
// 보통 자료의 모양은 uiux.spec.ts 의 준비 단계를 줄여서 따랐다(수업 학기·반 2개·학생 6명·모의고사·내신·문항 분석·입시).
import { execFileSync } from "node:child_process";
import type { APIRequestContext } from "@playwright/test";
import { API, SIGN, WEB } from "./urls";

export type J = Record<string, any>;
export const sql = (q: string) => execFileSync("node", [`${import.meta.dirname}/../local/sql.mjs`, "-c", q], { stdio: "inherit" });

export async function token(rq: APIRequestContext, email: string, name = email): Promise<string> {
  const cred = await (await rq.get(`${SIGN}?email=${encodeURIComponent(email)}&name=${encodeURIComponent(name)}`)).text();
  return (await (await rq.post(API, { headers: { origin: WEB }, data: { action: "login", credential: cred } })).json()).token;
}
export async function call(rq: APIRequestContext, tk: string, action: string, body: J = {}, ws = ""): Promise<J> {
  const j = await (await rq.post(API, { headers: { origin: WEB }, data: { action, token: tk, ...(ws ? { ws } : {}), ...body }, timeout: 120_000 })).json();
  if (j.ok === false) throw new Error(`${action}: ${j.error}`);
  return j;
}

/** 계정: 원장(보통 자료에서만 — 관리 메뉴용) + 역할 셋(관리·입력·열람). 모든 작업공간·모든 영역에 같은 역할, 센터 제한 없음 */
export const ROLES = [
  { key: "관리", role: "admin", email: "ca-admin@test.kr", name: "가상관리" },
  { key: "입력", role: "editor", email: "ca-editor@test.kr", name: "가상입력" },
  { key: "열람", role: "viewer", email: "ca-viewer@test.kr", name: "가상열람" },
] as const;
export const OWNER = { key: "원장", role: "owner", email: "owner@test.kr", name: "가상원장" } as const;

const year = Number(new Intl.DateTimeFormat("en", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
const ymd = (t: Date) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
const NOW = (() => { const t = new Date(); t.setHours(12, 0, 0, 0); return t; })();
const sat = (n: number) => { const t = new Date(NOW); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - ((t.getDay() + 1) % 7) + n * 7); return t; };
const plus = (t: Date, d: number) => { const x = new Date(t); x.setDate(x.getDate() + d); return x; };

/** 공통: 모든 영역 켜기(시험 DB 에서만) · 계정 */
export async function seedBase(rq: APIRequestContext): Promise<{ owner: string; me: J }> {
  sql(`update core.workspace_areas set ready = true`);
  const owner = await token(rq, OWNER.email, OWNER.name);
  const me = await call(rq, owner, "me");
  const wss = (me.workspaces as J[]).map((w) => w.id as string);
  const areas = me.areas as J[];
  for (const r of ROLES) {
    await token(rq, r.email, r.name);
    await call(rq, owner, "userSave", { email: r.email, status: "approved",
      memberships: areas.filter((a) => wss.includes(a.workspace_id)).map((a) => ({ workspace_id: a.workspace_id, area: a.area, role: r.role, center_ids: null })) });
  }
  return { owner, me: await call(rq, owner, "me") };
}

/** 보통: 수업(진도 주차·경보 하나 포함)·모의고사·내신·문항 분석(A·B)·입시(A·B) */
export async function seedNormal(rq: APIRequestContext, owner: string, me: J): Promise<J> {
  const [wsA, wsB] = (me.workspaces as J[]).map((w) => w.id as string);
  const cen = (ws: string) => (me.centers as J[]).filter((c) => c.workspace_id === ws).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))[0].id as number;
  const cA = cen(wsA), cB = cen(wsB);
  const c = (action: string, body: J = {}, ws = wsA) => call(rq, owner, action, body, ws);
  for (const n of ["가상수학", "가상과학"]) await c("staffSave", { name: n });
  await c("classSetup", { kind: "course", name: "가상 과정" });
  const course = (await c("classMeta")).courses[0].id;
  await c("classSetup", { kind: "term", course_id: course, name: "가상 학기", starts_on: ymd(sat(-6)), ends_on: ymd(sat(10)) });
  for (const [name, category] of [["대수", "수학"], ["기하", "수학"], ["물리", "과학"], ["화학", "과학"]]) await c("classSetup", { kind: "subject", course_id: course, name, category });
  for (const [i, name] of ["가1반", "가2반"].entries()) await c("classSetup", { kind: "class", course_id: course, name, short: name.slice(0, 2), sort: i + 1 });
  const m = await c("classMeta");
  const term = m.terms[0].id, cls: number[] = m.classes.map((k: J) => k.id);
  const sub = (x: string) => m.subjects.find((s: J) => s.name === x).id;
  const stf = (x: string) => m.staff.find((s: J) => s.name === x).id;
  await c("rulesSave", { course_id: course, weights: { att: 5, book: 5, beh: 5, act: 5, hw: 10, test: 20, mock: 50 }, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
    note_penalty: 2, alert: { drop: 15, gap: 20, rep: 2, days: 7 }, mock_default: { [sub("대수")]: 40, [sub("물리")]: 30 } });
  const satCells = cls.map((k, i) => ({ class_id: k, subject_id: sub(["대수", "기하"][i]), staff_id: stf("가상수학") }));
  const sunCells = cls.map((k, i) => ({ class_id: k, subject_id: sub(["물리", "화학"][i]), staff_id: stf("가상과학") }));
  await c("slotSave", { term_id: term, weekday: 6, start_t: "18:30", end_t: "21:30", cells: satCells });
  await c("slotSave", { term_id: term, weekday: 0, start_t: "10:00", end_t: "13:00", cells: sunCells });
  const past: J[] = [];
  for (let w = -3; w <= 1; w++) {
    const d = sat(w), label = `${w + 4}주`;
    const a = await c("sessionSave", { term_id: term, on_date: ymd(d), start_t: "18:30", end_t: "21:30", week_label: label, mock: w < 0, cells: satCells });
    const b = await c("sessionSave", { term_id: term, on_date: ymd(plus(d, 1)), start_t: "10:00", end_t: "13:00", week_label: label, mock: w < 0, cells: sunCells });
    if (w < 0) past.push({ math: a.sessions.find((x: J) => x.on_date === ymd(d)).id, sci: b.sessions.find((x: J) => x.on_date === ymd(plus(d, 1))).id });
  }
  // 지난 학기 둘(학기를 빠르게 바꾸는 시험용 — 조건 줄 학기 단추가 셋이 되게)
  for (const [i, [s0, s1]] of [[-30, -20], [-19, -7]].entries()) {
    await c("classSetup", { kind: "term", course_id: course, name: `가상 지난 학기${i + 1}`, starts_on: ymd(sat(s0)), ends_on: ymd(sat(s1)) });
    const t2 = (await c("classMeta")).terms.find((x: J) => x.name === `가상 지난 학기${i + 1}`).id;
    await c("sessionSave", { term_id: t2, on_date: ymd(sat(s0 + 1)), start_t: "18:30", end_t: "21:30", week_label: "1주", mock: false, cells: satCells });
  }
  const stu: Record<number, string[]> = {};
  const ids: string[] = [];
  for (const [ci, k] of cls.entries()) {
    stu[k] = [];
    for (let j = 0; j < 3; j++) {
      const s = await c("studentSave", { name: `가상학생${ci + 1}${j + 1}`, center_id: cA, school_name: "가상중학교", entry_year: year - 1 });
      await c("rosterAdd", { course_id: course, student_ids: [s.id] });
      const r = (await c("rosterList", { course_id: course })).rows.find((x: J) => x.student_id === s.id);
      await c("rosterSave", { course_id: course, student_id: s.id, ver: r.ver, class_id: k });
      stu[k].push(s.id); ids.push(s.id);
    }
  }
  // 경보 하나: 첫 반 첫 학생의 실전 모의(수학)를 마지막 지난 회차에 뚝 떨어뜨린다(30 → 5, 반 평균 대비 위치가 기준 15점보다 크게 내려감 — 찾기 시험 4-1 cl-alerts)
  const drop = (xi: number, ci: number, j: number, v: number) => (xi === past.length - 1 && ci === 0 && j === 0 ? 5 : v);
  for (const [xi, x] of past.entries()) for (const [ci, k] of cls.entries()) {
    await c("recordsPaste", { session_id: x.math, class_id: k, field: "mock", rows: stu[k].map((sid, j) => ({ student_id: sid, value: drop(xi, ci, j, 30 - ci * 3 - j * 4) })) });
    await c("recordsPaste", { session_id: x.sci, class_id: k, field: "mock", rows: stu[k].map((sid, j) => ({ student_id: sid, value: 25 - ci * 2 - j * 3 })) });
    await c("recordsPaste", { session_id: x.math, class_id: k, field: "test", rows: stu[k].map((sid, j) => ({ student_id: sid, value: 90 - ci * 7 - j * 10 })) });
    // 수학 수업 출결(출석): 새 경보 계산은 학생의 과목을 주간 기록 줄(출결·과제 등이 있는 줄)로 정하고 시험 경보를 그 과목에 단다 — 수학 칸에만 넣어 시험 경보가 '가상수학' 담당에만 생기게(과학 담당 경보 0 은 그대로)
    await c("recordsPaste", { session_id: x.math, class_id: k, field: "att", rows: stu[k].map((sid) => ({ student_id: sid, value: "출석" })) });
  }
  // 같은 모의 점수를 시험 회차로도(평가·리포트 차수·커트라인·모의 경보는 시험 회차 표 eval_rounds 를 읽는다 — 짜임 문서 3절). 회차 날 = 지난 토요일, 칸 = 기록표처럼 수학 100 · 과학 120(수업 칸 점수 40·30 만점을 같은 비율로 늘림 — 환산은 원점수로 셈)
  // 시험 회차 = 모의고사 영역의 시험을 학기에 잇는다(termMockSave — 옛 evalRoundSave · evalScoresPaste 는 서버에서 빠짐, PR 310).
  //   회마다 가상 모의고사 하나(수학 1문항 100점 · 과학 1문항 120점, 날 = 그 주 토요일), 점수는 옛 씨앗과 같은 값
  const at = new Map<string, [number, number]>();
  for (const [ci, k] of cls.entries()) stu[k].forEach((sid, j) => at.set(sid, [ci, j]));
  for (const [xi] of past.entries()) {
    const mk = (await c("mockCreate", { school_year: year, round: 11 + xi, title: `가상 실전특강 시험 ${xi + 1}회` })).id;
    let h = await c("mockGet", { id: mk });
    h = await c("mockConfigSave", { id: mk, ver: h.exam.ver, revs: h.exam.revs, school_year: year, round: 11 + xi, title: h.exam.title, date: ymd(sat(xi - past.length)), conv: h.exam.conv, memo: "",
      areas: h.exam.areas, in_mock_total: true, class_session_id: null,
      items: { math: [{ id: null, no: "1", area: "대수", max: 100 }], sci: [{ id: null, no: "1", area: "물리", max: 120 }] }, cutoffs: [] });
    h = await c("mockTakerAdd", { id: mk, student_ids: ids });
    for (const t of h.takers) await c("mockTakerSave", { id: mk, attempt_id: t.id, ver: t.ver, grade: "중2" });
    const mc: J[] = [];
    for (const t of h.takers as J[]) {
      const [ci, j] = at.get(t.student_id as string) ?? [0, 0];
      mc.push({ attempt_id: t.id, item_id: h.items.math[0].id, value: drop(xi, ci, j, 30 - ci * 3 - j * 4) * 2.5, from: null });
      mc.push({ attempt_id: t.id, item_id: h.items.sci[0].id, value: (25 - ci * 2 - j * 3) * 4, from: null });
    }
    await c("mockPaste", { id: mk, cells: mc });
    await c("termMockSave", { term_id: term, assessment_id: mk, no: xi + 1 });
  }
  // 진도 주차(수학·과학 하나씩 — 찾기 시험 4-1 cl-plan: 주차가 없어 진도 표가 그려지지 않던 것)
  for (const category of ["수학", "과학"]) await c("weekSave", { term_id: term, category, label: "가상 1주차" });
  // 모의고사 1개(문항 4개씩), 응시 6명
  const mid = (await c("mockCreate", { school_year: year, round: 1, title: "가상 모의고사" })).id;
  let g = await c("mockGet", { id: mid });
  const it = (a: (string | number)[][]) => a.map(([no, area, max]) => ({ id: null, no, area, max }));
  g = await c("mockConfigSave", { id: mid, ver: g.exam.ver, revs: g.exam.revs, school_year: year, round: 1, title: g.exam.title, date: ymd(sat(-1)), conv: g.exam.conv, memo: "",
    areas: g.exam.areas, in_mock_total: true, class_session_id: null,
    items: { math: it([["1", "대수", 10], ["2", "기하", 10], ["3", "조합", 5], ["4", "대수", 5]]), sci: it([["1", "물리", 10], ["2", "화학", 10], ["3", "생명과학", 5], ["4", "지구과학", 5]]) },
    cutoffs: [{ name: "가상 영재학교", math: 20, sci: 15, grp: null }] });
  g = await c("mockTakerAdd", { id: mid, student_ids: ids });
  for (const t of g.takers) await c("mockTakerSave", { id: mid, attempt_id: t.id, ver: t.ver, grade: "중2" });
  const cells: J[] = [];
  g.takers.forEach((t: J, i: number) => { for (const s of ["math", "sci"]) g.items[s].forEach((x: J, j: number) => cells.push({ attempt_id: t.id, item_id: x.id, value: Math.max(0, x.max - ((i + j) % 4) * 2.5), from: null })); });
  await c("mockPaste", { id: mid, cells });
  // 내신: 수학, 가상중(중)·가상고(고)
  await c("naesinSubjectSave", { center_id: cA, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${wsA}', ${cA}, '가상중', '중'), ('${wsA}', ${cA}, '가상고', '고')`);
  const ex = async (y: number, sem: number, per: string) => (await c("naesinExamEnsure", { center_id: cA, school_year: y, semester: sem, period: per, subject: "수학" })).id;
  const e0 = await ex(year - 1, 2, "기말"), e1 = await ex(year, 1, "중간");
  const sid = (n: string) => `(select id from org.schools where name = '${n}' and workspace_id = '${wsA}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by) values
    (${e0}, '${ids[0]}', ${cA}, ${sid("가상중")}, '중1', 70, '정상', '담당A', 'owner@test.kr'), (${e1}, '${ids[0]}', ${cA}, ${sid("가상중")}, '중2', 100, '정상', '담당A', 'owner@test.kr'),
    (${e1}, '${ids[1]}', ${cA}, ${sid("가상중")}, '중2', 85, '정상', '담당A', 'owner@test.kr'), (${e1}, '${ids[3]}', ${cA}, ${sid("가상고")}, '고1', 93.5, '정상', '담당B', 'owner@test.kr')`);
  // 문항 분석: 선택 목록 + 가상중 2학년 1학기 중간 3문항
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["qtype", ["계산", "추론"]], ["difficulty", ["상", "중", "하"]], ["unit", ["[중2] 수와 식 (22개정)"]]] as [string, string[]][]) {
    await c("anaCodesSave", { kind, subject: "수학", level: "중", names });
  }
  const boot = await c("naesinBoot", { area: "analysis" });
  const key = { school_id: (boot.schools as J[]).find((s) => s.name === "가상중")!.id, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" };
  const st = await c("anaStamp", key);
  await c("anaSave", { ...key, base: st.ver, author: "가상T", comment: "가상 총평", questions: [
    { no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: "가상 문항 1" },
    { no: "2", form: "서술형", qtype: "추론", unit: "[중2] 수와 식", difficulty: "상", content: "가상 문항 2" }] });
  // 입시 A: 학생 3명 영재학교·과학고 등록(입시 학년도 = 올해 + 2) · 지원학교 문항 · 예상질문
  sql(`insert into people.student_tracks (student_id, track, school_year, status) select id, 'sci', ${year + 2}, 'active' from people.students where id in ('${ids[0]}', '${ids[1]}', '${ids[2]}')`);
  await c("admEssaySchoolSave", { school_name: "가상과고", school_year: null, include_spaces: true, questions: [
    { label: "가상 동기", content: "가상 지원 동기 문항입니다.", limit_chars: 100, details: [] }] });
  const rowsA = (await c("admList", { school_year: year + 2 })).rows as J[];
  for (const r of rowsA) await c("admProfileSave", { track_id: r.track_id, ver: 0, target_school: "가상과고", math_teacher: "가상수학", science_teacher: "가상과학" });
  const iq = JSON.stringify([1, 2].map((i) => ({ qNum: String(i), mainCategory: "가상 대분류", subCategory: `가상 중분류 ${i}`, subTitle: `가상 소제목 ${i}`,
    mainQuestion: `가상 면접 질문 ${i} 입니다?`, intention: `가상 출제 의도 ${i}`, tailQuestions: [`가상 꼬리 질문 ${i}`] })));
  sql(`insert into admission.interviews (track_id, kind, questions_json, model, created_by) values (${rowsA[0].track_id}, 'ps', '${iq}'::jsonb, 'test-model', 'owner@test.kr')`);
  // 작업공간 B: 학생 3명 + 외고·국제고 등록(입시 학년도 = 올해 + 1)
  const idsB: string[] = [];
  for (let j = 1; j <= 3; j++) idsB.push((await c("studentSave", { name: `가상B학생${j}`, center_id: cB, school_name: "가상중학교", entry_year: year - 1 }, wsB)).id);
  sql(`insert into people.student_tracks (student_id, track, school_year, status) select id, 'foreign', ${year + 1}, 'active' from people.students where id in (${idsB.map((x) => `'${x}'`).join(",")})`);
  // 작업공간 B 내신·문항 분석: A 와 같은 모양을 작게(찾기 시험 4-1 ns-input-b·ns-honor-b·qa-list — 과목·학교·점수가 없어 일 칸이 그려지지 않던 것)
  const cb = (action: string, body: J = {}) => c(action, body, wsB);
  await cb("naesinSubjectSave", { center_id: cB, name: "수학", layout: "basic" });
  sql(`insert into org.schools (workspace_id, center_id, name, level) values ('${wsB}', ${cB}, '가상B중', '중')`);
  const eB = (await cb("naesinExamEnsure", { center_id: cB, school_year: year, semester: 1, period: "중간", subject: "수학" })).id;
  const sidB = `(select id from org.schools where name = '가상B중' and workspace_id = '${wsB}')`;
  sql(`insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by) values
    (${eB}, '${idsB[0]}', ${cB}, ${sidB}, '중2', 95, '정상', '담당C', 'owner@test.kr'), (${eB}, '${idsB[1]}', ${cB}, ${sidB}, '중2', 80, '정상', '담당C', 'owner@test.kr'),
    (${eB}, '${idsB[2]}', ${cB}, ${sidB}, '중2', 72.5, '정상', '담당C', 'owner@test.kr')`);
  for (const [kind, names] of [["form", ["객관식", "서술형"]], ["qtype", ["계산", "추론"]], ["difficulty", ["상", "중", "하"]], ["unit", ["[중2] 수와 식 (22개정)"]]] as [string, string[]][]) {
    await cb("anaCodesSave", { kind, subject: "수학", level: "중", names });
  }
  const bootB = await cb("naesinBoot", { area: "analysis" });
  const keyB = { school_id: (bootB.schools as J[]).find((x) => x.name === "가상B중")!.id, school_year: year, subject: "수학", grade: 2, semester: 1, period: "중간" };
  const stB = await cb("anaStamp", keyB);
  await cb("anaSave", { ...keyB, base: stB.ver, author: "가상T", comment: "가상 총평", questions: [{ no: "1", form: "객관식", qtype: "계산", unit: "[중2] 수와 식", difficulty: "중", content: "가상 문항 1" }] });
  return { wsA, wsB, cA, cB, ids, idsB, term, mock: mid };
}

/** 많음: 보통 + 작업공간마다 학생 500명(입시 등록·모의고사 응시 포함). 이름은 '가상대량000' 꼴 */
export function seedMany(n: J): void {
  const N = 500;
  sql(`insert into people.students (workspace_id, name, center_id, school_name, entry_year)
      select '${n.wsA}', '가상대량' || lpad(g::text, 3, '0'), ${n.cA}, '가상중학교', ${year - 1} from generate_series(1, ${N}) g;
    insert into people.students (workspace_id, name, center_id, school_name, entry_year)
      select '${n.wsB}', '가상B대량' || lpad(g::text, 3, '0'), ${n.cB}, '가상중학교', ${year - 1} from generate_series(1, ${N}) g;
    insert into people.student_tracks (student_id, track, school_year, status)
      select id, 'sci', ${year + 2}, 'active' from people.students where workspace_id = '${n.wsA}' and name like '가상대량%';
    insert into people.student_tracks (student_id, track, school_year, status)
      select id, 'foreign', ${year + 1}, 'active' from people.students where workspace_id = '${n.wsB}' and name like '가상B대량%';
    insert into class.enrollments (course_id, student_id, class_id)
      select (select course_id from class.terms where id = ${n.term}), s.id, (select min(id) from class.classes)
      from people.students s where s.workspace_id = '${n.wsA}' and s.name like '가상대량%';
    insert into assess.attempts (assessment_id, kind, center_id, student_id, grade_at)
      select ${n.mock}, 'mock', s.center_id, s.id, '중2' from people.students s where s.workspace_id = '${n.wsA}' and s.name like '가상대량%';
    insert into assess.item_scores (attempt_id, item_id, score)
      select t.id, i.id, (t.id + i.id) % 6 from assess.attempts t join assess.items i on i.assessment_id = t.assessment_id
      where t.assessment_id = ${n.mock} and not exists (select 1 from assess.item_scores z where z.attempt_id = t.id);`);
}
