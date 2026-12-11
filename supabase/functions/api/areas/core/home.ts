// 첫 화면(홈) 조회 하나(homeData): ① 오늘 챙길 숫자 카드(최대 4개) ② 지금 바로 할 일 ③ 이어서 하기(최근 내가 고친 것 3건).
// 규칙(총괄 확정, docs/홈화면_조회.md):
//   - 사용자 유형을 따로 두지 않는다. 카드·할 일마다 '어느 영역 권한이 있어야 보이는가'가 정해져 있고(아래 CARDS 의 area),
//     볼 수 있는 것 가운데 정해진 차례대로 앞에서 4개를 카드로 준다. 0 도 준다.
//   - 권한·열림은 lib/area_open.ts menuAreas 한 곳(영역마다 권한 + 열림, 원장도 닫힌 영역은 없음 — 왼쪽 메뉴와 같음).
//   - 숫자는 그 화면이 그 사람에게 보여 주는 범위와 같게(센터 범위·내 담당), 그 화면의 계산 함수를 그대로 불러 센다.
//   - 화면이 처음 고르는 기본값(학기·학년도·시험·연도)은 화면 코드(web)의 규칙을 그대로 옮겨 적었다(함수마다 출처를 적음).
//   - 사람 이름은 계정 이름만(이메일은 주지 않음). 학생 이름은 그 화면이 보여 주는 것과 같은 범위에서만.
import type { Tx } from "../../lib/db.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { inCenters } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { menuAreas } from "../../lib/area_open.ts";
import { fail, str } from "../../lib/util.ts";
import { naesinCenters } from "../../lib/naesin_scope.ts";
import { thisSchoolYear } from "../../lib/naesin_calc.ts";
import { statusRows } from "../weekly/actions.ts";
import { alertsCalc, assignOf, focusCalc, meStaff, mineOf } from "../weekly/focus.ts";
import { mockRows } from "../mock/exams.ts";
import { naesinExams, naesinYears } from "../naesin/exams.ts";
import { paperList } from "../analysis/papers.ts";
import { studentRows } from "../students/actions.ts";
import { admRows } from "../admission/students.ts";

export interface Go { menu: string; screen?: string; params?: Record<string, string | number> }
interface Card { key: string; label: string; value: number; unit: string; note: string; go: Go }
interface Item { text: string; sub: string; go: Go }
interface Todo { key: string; title: string; total: number; items: Item[]; more: Go }
interface Recent { what: string; did: string; at: string; go: Go }

const AREAS = ["scores_weekly", "scores_mock", "scores_naesin", "analysis", "students", "admission"];
const MAX_ITEMS = 5, MAX_CARDS = 4, MAX_RECENT = 3;
const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const label = (name: unknown, no: unknown) => `${name ?? ""}${Number(no) > 0 ? String(no) : ""}`; // 화면 labelOf 와 같은 모양(김가1)

/** 실전특강 기본 학기 — web class/view.ts pickTerm 과 같은 규칙: 사용 중인 첫 과정(없으면 첫 과정)의 학기 중
 *  오늘이 들어 있는 학기 → 이미 시작한 학기 중 가장 늦은 것 → 마지막 학기. 과정·학기 순서는 classMeta 와 같음(sort, id). */
async function weeklyTerm(tx: Tx, ws: string, today: string) {
  const courses = await tx`select id::int as id, name, active from class.courses where workspace_id = ${ws} order by sort, id`;
  const first = courses.find((c) => c.active) ?? courses[0];
  if (!first) return null;
  const ts = await tx`select id::int as id, course_id::int as course_id, name, starts_on::text as starts_on, ends_on::text as ends_on
                      from class.terms where course_id = ${first.id} order by sort, id`;
  const t = ts.find((x) => x.starts_on && x.ends_on && x.starts_on <= today && today <= x.ends_on)
    ?? ts.filter((x) => x.starts_on && x.starts_on <= today).at(-1) ?? ts.at(-1);
  return t ? { id: t.id as number, course_id: t.course_id as number, name: String(t.name), course: String(first.name) } : null;
}

/** 실전특강 세 숫자(미입력·과목 경보·집중관리)와 할 일. 한 번만 계산해 카드·할 일이 같이 쓴다.
 *  내 담당: 계정이 강사로 연결되어 있고 그 학기에 맡은 칸이 있으면 그 칸·과목만(화면 과목 경보 메뉴 숫자와 같은 규칙 mineOf). */
async function weekly(tx: Tx, ws: string, me: Me, today: string) {
  const t = await weeklyTerm(tx, ws, today);
  if (!t) return null;
  const mine = mineOf(await assignOf(tx, t.id), await meStaff(tx, ws, me.email));
  const cls = new Map((await tx`select id::int as id, name from class.classes where course_id = ${t.course_id}`).map((r) => [r.id as number, String(r.name)]));
  const sub = new Map((await tx`select id::int as id, name from class.subjects where course_id = ${t.course_id}`).map((r) => [r.id as number, String(r.name)]));
  const P = { term_id: t.id };
  // ① 입력 현황 화면의 '미입력' = 오늘까지의 수업 칸 중 수강생이 있고 아무도 입력하지 않은 칸(web class/status.ts 와 같은 조건)
  const rows = (await statusRows(tx, t)).filter((r) => (!mine || r.staff_id === mine) && r.on_date <= today && r.total > 0);
  const none = rows.filter((r) => r.filled === 0).sort((a, b) => `${b.on_date}${b.start_t}`.localeCompare(`${a.on_date}${a.start_t}`));
  const part = rows.filter((r) => r.filled > 0 && r.filled < r.total).length;
  // ② 과목 경보: 처리할 경보(대응 대기·기한 경과). 순서는 전체 현황 화면과 같게(기한 경과 먼저, 기한 빠른 것 먼저)
  const al = (await alertsCalc(tx, t)).alerts.filter((a) => (a.st === "wait" || a.st === "over") && (!mine || a.staff_id === mine))
    .sort((a, b) => (a.st === "over" ? 0 : 1) - (b.st === "over" ? 0 : 1) || a.due.localeCompare(b.due));
  // ③ 집중관리(가장 최근 리포트 구간): 내 담당이면 교사별(맡은 반·과목의 과목 하위 3명), 아니면 반별(반마다 최종 하위 5명). 조치 기록이 없으면 미조치
  const f = await focusCalc(tx, t, null);
  const fo = mine
    ? f.classes.flatMap((c) => c.subjects.filter((s) => s.staff_id === mine).flatMap((s) => s.items.map((i) => ({
      student_id: String(i.student_id), name: String(i.name), cls: c.name as string, sub: sub.get(s.subject_id) ?? "",
      done: f.follows.some((x) => x.student_id === i.student_id && x.subject_id === s.subject_id) }))))
    : f.classes.flatMap((c) => c.focus.map((i) => ({
      student_id: String(i.student_id), name: String(i.name), cls: c.name as string, sub: "",
      done: f.follows.some((x) => x.student_id === i.student_id) })));
  const pend = fo.filter((x) => !x.done);
  return {
    t, mine: !!mine,
    missing: { n: none.length, part, items: none.slice(0, MAX_ITEMS).map((r): Item => ({
      text: `${cls.get(r.class_id) ?? ""} ${sub.get(r.subject_id) ?? ""}`.trim(), sub: `${t.course} · ${r.week_label || r.on_date} (${r.on_date})`,
      go: { menu: "class", screen: "input", params: { ...P, session_id: r.session_id, class_id: r.class_id } } })) },
    alerts: { n: al.length, over: al.filter((a) => a.st === "over").length, items: al.slice(0, MAX_ITEMS).map((a): Item => ({
      text: `${a.name} · ${sub.get(a.subject_id) ?? ""}`, sub: `${cls.get(a.class_id) ?? ""} · ${a.st === "over" ? "기한 경과" : "대응 대기"}`,
      go: { menu: "class", screen: "alerts", params: P } })) },
    focus: { n: fo.length, pend: pend.length, items: pend.slice(0, MAX_ITEMS).map((x): Item => ({
      text: x.sub ? `${x.name} · ${x.sub}` : x.name, sub: `${x.cls} · 미조치`, go: { menu: "class", screen: "focus", params: P } })) },
    go: (screen: string): Go => ({ menu: "class", screen, params: P }),
  };
}

/** 모의고사: 화면이 처음 여는 시험 — web scores/view.ts 와 같은 규칙(학년도 = 올해와 시험이 있는 학년도 중 큰 것, 그 학년도의 가장 큰 차수). 숫자 = 시험 목록의 응시 인원 */
async function mockCard(tx: Tx, ws: string): Promise<Card> {
  const rows = await mockRows(tx, ws);
  const year = Math.max(thisSchoolYear(), ...rows.map((e) => Number(e.school_year)));
  const ex = rows.filter((e) => Number(e.school_year) === year).sort((a, b) => b.round - a.round)[0];
  return { key: "mock", label: "최근 모의고사 응시", value: ex ? Number(ex.takers) : 0, unit: "명",
    note: ex ? `${year}학년도 ${ex.round}차 · ${ex.title}` : `${year}학년도 시험 없음`,
    go: ex ? { menu: "mock", screen: "input", params: { id: ex.id } } : { menu: "mock" } };
}

/** 내신: 학년도 = 화면 기본값(web scores/naesin/view.ts: 올해와 자료가 있는 학년도 중 큰 것). 숫자 = 볼 수 있는 센터 모두의 시험 목록 응시 줄 합(화면 시험 칸 옆 'n명'의 합) */
async function naesinCard(tx: Tx, ws: string, acc: AreaAccess): Promise<Card> {
  const ids = await naesinCenters(tx, ws, acc);
  const year = Math.max(thisSchoolYear(), ...(await naesinYears(tx, ws, ids)));
  let n = 0, scored = 0;
  for (const cid of ids) for (const e of await naesinExams(tx, ws, cid, year)) { n += Number(e.rows); scored += Number(e.scored); }
  return { key: "naesin", label: "내신 성적 입력", value: n, unit: "건", note: `${year}학년도 · 점수 넣은 줄 ${scored}건`,
    go: { menu: "naesin", screen: "input", params: { school_year: year } } };
}

/** 기출 분석: 학년도 = 화면 기본값(web analysis/view.ts: 올해 학년도). 숫자 = 볼 수 있는 센터 모두의 기출 시험 수(모든 과목) */
async function analysisCard(tx: Tx, ws: string, acc: AreaAccess): Promise<Card> {
  const year = thisSchoolYear();
  let n = 0;
  for (const cid of await naesinCenters(tx, ws, acc)) n += (await paperList(tx, ws, cid, year, null)).length;
  return { key: "analysis", label: "기출 분석", value: n, unit: "건", note: `${year}학년도`, go: { menu: "naesin", screen: "papers", params: { school_year: year } } };
}

/** 학생: 화면이 처음 보이는 연도 — web students/tracks.ts firstYear 와 같은 규칙(올해 학생이 있으면 올해, 없으면 자료가 있는 가장 최근 해, 연도가 정해진 학생이 없으면 전체). 보관한 학생 빼고 */
async function studentsCard(tx: Tx, ws: string, acc: AreaAccess): Promise<Card> {
  const { rows, ym } = await studentRows(tx, ws, acc.center_ids, false);
  const now = String(thisSchoolYear()), by: Record<string, number> = {};
  let all = 0;
  for (const r of rows) {
    if (r.status !== "active") continue;
    all++;
    for (const k of Object.keys(ym.get(String(r.id)) ?? {})) by[k] = (by[k] ?? 0) + 1;
  }
  const ys = Object.keys(by).filter((y) => by[y] > 0).sort();
  const year = (by[now] ?? 0) > 0 || !all ? now : ys.filter((y) => y <= now).at(-1) ?? ys.at(-1) ?? "all";
  return { key: "students", label: "학생", value: year === "all" ? all : by[year] ?? 0, unit: "명",
    note: year === "all" ? "전체(연도가 정해진 학생 없음)" : year === now ? `${now}년(올해)` : `${year}년(올해 자료 없음)`,
    go: { menu: "students", params: { year } } };
}

/** 입시(영재학교·과학고, 와이즈만만): 학생 목록 화면 처음(관리 중 전체, 학생마다 한 줄)의 '진단 전' 칸과 같은 조건 */
async function admission(tx: Tx, ws: string, acc: AreaAccess) {
  const seen = new Set<string>();
  const rows = (await admRows(tx, ws, acc.center_ids, false, null)).filter((r) => !seen.has(r.student_id) && !!seen.add(r.student_id));
  const none = rows.filter((r) => !r.diag_id);
  return { n: none.length, all: rows.length, items: none.slice(0, MAX_ITEMS).map((r): Item => ({
    text: label(r.name, r.name_no), sub: `입시 ${r.school_year}학년도 · 진단 전`, go: { menu: "admission", screen: "student", params: { student_id: r.student_id } } })) };
}

/** 이어서 하기: 최근 30일 내가 고친 것(변경 기록 core.audit_log + 모의고사·내신 칸 기록 assess.attempt_log) 중 서로 다른 대상 3건.
 *  그 영역 권한이 지금도 있고 열려 있을 때만, 센터 범위 밖이 된 학생·시험은 뺀다. 보기·복사·백업처럼 고치지 않은 기록은 뺀다. */
async function recent(tx: Tx, ws: string, me: Me, A: Record<string, AreaAccess>, hasClass: boolean): Promise<Recent[]> {
  const logs = await tx`select at, area, action, detail from core.audit_log where email = ${me.email} and workspace_id = ${ws}
                        and at > now() - interval '30 days' order by at desc, id desc limit 100`;
  const cells = await tx`select max(l.at) as at, x.id::int as id, x.kind from assess.attempt_log l join assess.assessments x on x.id = l.assessment_id
                         where l.email = ${me.email} and x.workspace_id = ${ws} and x.status = 'active' and l.at > now() - interval '30 days'
                         group by x.id, x.kind order by 1 desc limit 10`;
  type C = { at: string; area: string; action: string; d: Record<string, unknown> };
  const cand: C[] = [
    ...logs.filter((l) => !/보기$|복사|백업|되돌리기 보기/.test(String(l.action))).map((l) => ({ at: String(l.at instanceof Date ? l.at.toISOString() : l.at), area: String(l.area ?? ""), action: String(l.action), d: (l.detail ?? {}) as Record<string, unknown> })),
    ...cells.map((c) => ({ at: String(c.at instanceof Date ? c.at.toISOString() : c.at), area: c.kind === "mock" ? "scores_mock" : "scores_naesin", action: "성적 입력", d: { id: c.id } })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const out: Recent[] = [], seen = new Set<string>();
  for (const c of cand) {
    if (out.length >= MAX_RECENT) break;
    const r = await target(tx, ws, c, A, hasClass);
    if (!r || seen.has(r.key)) continue;
    seen.add(r.key);
    out.push({ what: r.what, did: c.action, at: c.at, go: r.go });
  }
  return out;
}

async function target(tx: Tx, ws: string, c: { area: string; d: Record<string, unknown> }, A: Record<string, AreaAccess>, hasClass: boolean):
  Promise<{ key: string; what: string; go: Go } | null> {
  const d = c.d, num = (v: unknown) => (Number.isSafeInteger(Number(v)) && v != null && v !== "" ? Number(v) : null);
  const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v.toLowerCase() : null);
  const stu = async (area: string, id: string | null, go: (id: string) => Go) => {
    if (!id) return null;
    const [s] = await tx`select id::text as id, name, name_no, center_id::int as center_id from people.students where id = ${id}::uuid and workspace_id = ${ws}`;
    return s && inCenters(A[area], s.center_id) ? { key: `${area}:${s.id}`, what: label(s.name, s.name_no), go: go(s.id) } : null;
  };
  if (c.area === "students" && A.students) return await stu("students", uuid(d.id), (id) => ({ menu: "students", params: { id } }));
  if (c.area === "admission" && A.admission) {
    let sid = uuid(d.student_id);
    if (!sid && num(d.track_id) != null) sid = ((await tx`select student_id::text as s from people.student_tracks where id = ${num(d.track_id)}`)[0]?.s as string) ?? null;
    return await stu("admission", sid, (id) => ({ menu: "admission", screen: "student", params: { student_id: id } }));
  }
  if ((c.area === "scores_mock" || c.area === "scores_naesin") && A[c.area] && num(d.id) != null) {
    const [x] = await tx`select id::int as id, kind, school_year, round, title, center_id::int as center_id from assess.assessments
                         where id = ${num(d.id)} and workspace_id = ${ws} and status = 'active'`;
    if (!x || (x.kind === "naesin" && !inCenters(A[c.area], x.center_id))) return null;
    return x.kind === "mock"
      ? { key: `mock:${x.id}`, what: `${x.school_year}학년도 ${x.round}차 모의고사`, go: { menu: "mock", screen: "input", params: { id: x.id } } }
      : { key: `naesin:${x.id}`, what: String(x.title), go: { menu: "naesin", screen: "input", params: { exam_id: x.id } } };
  }
  if (c.area === "analysis" && A.analysis) return { key: `analysis:${String(d.key ?? "")}`, what: String(d.key ?? "기출 분석"), go: { menu: "naesin", screen: "papers" } };
  if ((c.area === "scores_weekly" && A.scores_weekly) || (c.area === "class" && hasClass)) {
    const tid = num(d.term_id ?? d.term);
    if (num(d.session_id) != null && num(d.class_id) != null && c.area === "scores_weekly") {
      const [k] = await tx`select s.term_id::int as term_id, s.on_date::text as on_date, k.name from class.sessions s join class.classes k on k.id = ${num(d.class_id)}
                           join class.terms t on t.id = s.term_id join class.courses co on co.id = t.course_id where s.id = ${num(d.session_id)} and co.workspace_id = ${ws}`;
      if (k) return { key: `cell:${d.session_id}:${d.class_id}`, what: `${k.name} ${k.on_date} 수업`, go: { menu: "class", screen: "input", params: { term_id: k.term_id, session_id: Number(d.session_id), class_id: Number(d.class_id) } } };
    }
    if (tid != null) {
      const [t] = await tx`select t.id::int as id, t.name, co.name as course from class.terms t join class.courses co on co.id = t.course_id where t.id = ${tid} and co.workspace_id = ${ws}`;
      if (t) return { key: `term:${c.area}:${t.id}`, what: `${t.course} ${t.name}`, go: { menu: "class", params: { term_id: t.id } } };
    }
  }
  return null;
}

export default [
  defineAction({
    // 첫 화면 조회. 한 번 부르면 카드·할 일·이어서 하기를 다 준다. 권한이 하나도 없는 승인 계정이면 모두 빈 목록.
    name: "homeData", who: "user",
    run: async ({ tx, me, body }) => {
      const ws = str(body.ws, 20);
      if (!ws || !(await tx`select 1 from core.workspaces where id = ${ws}`).length) fail("없는 작업공간입니다.", 404, "not_found");
      const today = todayKST();
      const A = await menuAreas(tx, me, ws, AREAS);
      const hasClass = !!(await menuAreas(tx, me, ws, ["class"])).class;
      if (ws !== "weiz") delete A.admission; // 외고·국제고 입시는 아직 준비 중(lib/admission_scope.ts admWs)
      const W = A.scores_weekly ? await weekly(tx, ws, me, today) : null;
      const adm = A.admission ? await admission(tx, ws, A.admission) : null;
      const pending = me.is_owner ? await tx`select name, created_at from core.users where status = 'pending' order by created_at, name` : [];
      const wk = (key: string, lab: string, v: number, note: string, screen: string): Card =>
        ({ key, label: lab, value: v, unit: "건", note: W ? `${W.t.course} ${W.t.name}${W.mine ? " · 내 담당" : ""}${note}` : "학기 없음", go: W ? W.go(screen) : { menu: "class" } });
      // 카드 차례(와이즈만). 연세국제는 영역이 없는 것이 빠져 원장 1 · 내신 · 기출 · 학생 차례가 된다.
      const CARDS: { show: boolean; make: () => Promise<Card> | Card }[] = [
        { show: me.is_owner, make: () => ({ key: "pending", label: "승인 대기 계정", value: pending.length, unit: "개", note: "눌러서 승인", go: { menu: "admin", screen: "users" } }) },
        { show: !!A.scores_weekly, make: () => wk("weekly_missing", "실전특강 성적 미입력", W?.missing.n ?? 0, W ? ` · 일부만 ${W.missing.part}` : "", "status") },
        { show: !!A.scores_weekly, make: () => wk("weekly_alerts", "처리할 과목 경보", W?.alerts.n ?? 0, W ? ` · 기한 경과 ${W.alerts.over}` : "", "alerts") },
        { show: !!A.scores_weekly, make: () => ({ ...wk("weekly_focus", "집중관리 학생", W?.focus.n ?? 0, W ? ` · 미조치 ${W.focus.pend}` : "", "focus"), unit: "명" }) },
        { show: !!A.scores_mock, make: () => mockCard(tx, ws) },
        { show: !!A.scores_naesin, make: () => naesinCard(tx, ws, A.scores_naesin) },
        { show: !!A.analysis, make: () => analysisCard(tx, ws, A.analysis) },
        { show: !!A.students, make: () => studentsCard(tx, ws, A.students) },
        { show: !!adm, make: () => ({ key: "admission", label: "진단 전 입시 학생", value: adm!.n, unit: "명", note: `관리 중 ${adm!.all}명`, go: { menu: "admission", screen: "list" } }) },
      ];
      const cards: Card[] = [];
      for (const c of CARDS.filter((x) => x.show).slice(0, MAX_CARDS)) cards.push(await c.make());
      const todos: Todo[] = [];
      if (pending.length) todos.push({ key: "pending", title: "승인 대기 계정", total: pending.length, more: { menu: "admin", screen: "users" },
        items: pending.slice(0, MAX_ITEMS).map((u) => ({ text: String(u.name || "이름 없음"), sub: `신청 ${new Date(new Date(u.created_at).getTime() + 9 * 3600e3).toISOString().slice(0, 10)}`, go: { menu: "admin", screen: "users" } })) });
      if (W?.missing.n) todos.push({ key: "weekly_missing", title: "성적 미입력 반·과목", total: W.missing.n, items: W.missing.items, more: W.go("status") });
      if (W?.alerts.n) todos.push({ key: "weekly_alerts", title: "처리할 과목 경보", total: W.alerts.n, items: W.alerts.items, more: W.go("alerts") });
      if (W?.focus.pend) todos.push({ key: "weekly_focus", title: "집중관리 미조치", total: W.focus.pend, items: W.focus.items, more: W.go("focus") });
      if (adm?.n) todos.push({ key: "admission", title: "진단 전 입시 학생", total: adm.n, items: adm.items, more: { menu: "admission", screen: "list" } });
      return { ok: true, ws, today, cards, todos, recent: await recent(tx, ws, me, A, hasClass) };
    },
  }),
];
