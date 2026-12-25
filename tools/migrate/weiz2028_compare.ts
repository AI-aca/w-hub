// 옛 2028 영재학교반(2028win) → W-HUB 옮긴 뒤 전수 대조(문서 46·47 방식). record_compare.ts 와 같은 방식:
//   원본 쪽은 옮기기 작업(jobs/weiz2028.ts)이 원본에서 뽑은 자료 그대로(글 다듬기·날짜 풀기가 같은 SQL), W-HUB 쪽은 옮긴 DB 를 읽기만 한다.
//   시간표·회차·진도·일정에는 옛 번호를 남기지 않았으므로 자리로 짝을 짓는다:
//     시간표 = 학기·요일·시각 / 회차·휴강 = 학기·날짜·시각 / 칸 = 그 줄 안의 반 / 진도 = 학기·수학과학·주차·과목·반 / 일정 = 학기·날짜·제목
//     같은 자리에 줄이 둘 이상이면 내용이 같은 것끼리 먼저 짝짓는다.
//   사람이 고친 줄(고친 사람이 이 작업이 아님, 시간표는 ver > 1)의 다른 값은 차이가 아니라 notes 로 센다. 고친 표시가 없는 표(학기·과목·반 설정)는 그대로 차이로 낸다.
//   결과는 유형별 개수만(이름·글 없음, 예시는 날짜·요일·주차·옛 번호 앞 8자리만).
// 사용: deno run -A tools/migrate/weiz2028_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL)
//   대상도 'cli:' 면 읽기 전용 질의(--read-only)로만 읽는다 — 다른 대조 도구와 달리 실서버에 임시 로그인 역할을 만들지 않는다.
import postgres from "postgres";
import { parseExtract } from "./lib.ts";
import { assertDifferent, explain, extract } from "./run.ts";
import { cliReadOnlyQuery } from "./cli.ts";
import job from "./jobs/weiz2028.ts";

// deno-lint-ignore no-explicit-any
type J = any;
/** 조회 하나(매개변수 없음)를 돌려 줄들을 JSON 값으로 받는다. 두 길(주소·CLI)의 값 모양이 같게 DB 가 JSON 으로 만든다 */
export type ReadRows = (select: string) => Promise<J[]>;
const asJson = (q: string) => `select coalesce(json_agg(row_to_json(q)), '[]'::json) as data from (${q}) q`;
const parsed = (d: unknown): J[] => (typeof d === "string" ? JSON.parse(d) : d) as J[];
export const readByCli = (ref: string): ReadRows => async (q) => parsed((await cliReadOnlyQuery(ref, asJson(q))).data);
export const readBySql = (sql: postgres.Sql | postgres.TransactionSql): ReadRows => async (q) => parsed((await sql.unsafe(asJson(q)))[0].data);

export interface Weiz2028Compare {
  students: number; staff: number; slots: number; sessions: number; cells: number; curriculum: number; events: number; values: number;
  diffs: Record<string, number>;
  /** 차이 아님: 사람이 고친 줄, 옮기기 전부터 있던 학생·강사, W-HUB 에서 새로 만든 줄 */
  notes: Record<string, number>;
  examples: string[];
}

const BY = "migrate:weiz2028", COURSE = "2028 영재학교반";
const CO = `(select id from class.courses where workspace_id = 'weiz' and name = '${COURSE}')`;
const TE = `(select id from class.terms where course_id in ${CO})`;
const CELLS = (t: string, fk: string) => `coalesce((select json_agg(json_build_object('class', k.name, 'subject', s.name, 'staff', f.name, 'note', c.note)) from class.${t} c
  join class.classes k on k.id = c.class_id left join class.subjects s on s.id = c.subject_id left join org.staff f on f.id = c.staff_id where c.${fk} = x.id), '[]'::json) as cells`;
const Q = {
  ok: `select to_regclass('class.sessions') is not null and to_regclass('people.student_aliases') is not null and to_regclass('core.migration_runs') is not null as ok`,
  runs: `select run_at from core.migration_runs where detail->>'job' = 'weiz2028' and result = 'ok'`,
  terms: `select id, name, sort, starts_on::text as starts_on, ends_on::text as ends_on from class.terms where course_id in ${CO}`,
  subjects: `select name, category, emoji, sort from class.subjects where course_id in ${CO}`,
  classes: `select name, sort from class.classes where course_id in ${CO}`,
  staff: `select name, phone, email, subjects, memo, active, updated_at > created_at as edited, created_at in (select run_at from core.migration_runs where detail->>'job' = 'weiz2028') as made
          from org.staff where workspace_id = 'weiz'`,
  centers: `select id, name, kind, aliases from org.centers where workspace_id = 'weiz' order by id`,
  students: `select a.source_key as key, s.name, s.center_id, s.school_name, s.entry_year, s.student_phone, s.parent_phone, s.memo, s.created_by, s.updated_by,
               e.student_id is not null as enrolled, k.name as class, e.scores, e.note, e.status, e.updated_by as eby
             from people.student_aliases a join people.students s on s.id = a.student_id
             left join class.enrollments e on e.student_id = s.id and e.course_id in ${CO} left join class.classes k on k.id = e.class_id where a.source = 'weiz2028'`,
  slots: `select x.id, x.term_id, x.weekday, x.start_t, x.end_t, x.ver, ${CELLS("slot_cells", "slot_id")} from class.slots x where x.term_id in ${TE} order by x.id`,
  sessions: `select x.id, x.term_id, x.on_date::text as date, x.start_t, x.end_t, x.kind, x.week_label, x.note, x.important, x.updated_by, ${CELLS("session_cells", "session_id")}
             from class.sessions x where x.term_id in ${TE} order by x.id`,
  curr: `select w.term_id, w.category as cat, w.no, w.label, s.name as subject, k.name as class, c.content, c.important, c.updated_by from class.curriculum c
         join class.weeks w on w.id = c.week_id join class.subjects s on s.id = c.subject_id join class.classes k on k.id = c.class_id where w.term_id in ${TE}`,
  events: `select id, term_id, on_date::text as date, title, status, note, important, updated_by from calendar.events where term_id in ${TE} order by id`,
};

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** 옛 센터 글자 → 센터 번호. 옮기기와 같은 규칙: org.center_match(0021 — 이름·옛 이름, 지금 운영 센터 먼저) → 없으면 앞부분이 같은 지금 운영 센터.
 *  읽기 전용 역할은 그 DB 함수를 부를 수 없어 여기서 푼다(시험이 DB 함수와 같은 답인지 본다). 하나로 정해지지 않으면 undefined */
export function centerOf(centers: J[], text: string): number | null | undefined {
  if (!text) return null;
  const m = centers.filter((c) => c.name === text || (c.aliases ?? []).includes(text)), cur = m.filter((c) => c.kind === "current");
  const hit = cur.length ? cur : m.length ? m : centers.filter((c) => c.kind === "current" && c.name.startsWith(text));
  return hit.length > 1 ? undefined : hit.length ? hit[0].id : null;
}
/** 반편성 점수 합(옮기기의 round(…, 1) — 셋 다 비면 빈 값) */
const total = (x: J) => x.alg == null && x.geo == null && x.com == null ? null
  : Math.round(((x.alg ?? 0) + (x.geo ?? 0) + (x.com ?? 0) + 1e-9) * 10) / 10;

export async function compareWeiz2028(read: ReadRows, raw: unknown): Promise<Weiz2028Compare> {
  const rows = parseExtract(raw).rows as J[], of = (t: string) => rows.filter((r) => r.t === t);
  const res: Weiz2028Compare = { students: 0, staff: 0, slots: 0, sessions: 0, cells: 0, curriculum: 0, events: 0, values: 0, diffs: {}, notes: {}, examples: [] };
  const note = (t: string, n = 1) => { if (n) res.notes[t] = (res.notes[t] ?? 0) + n; };
  const bad = (where: string, t: string) => { res.diffs[t] = (res.diffs[t] ?? 0) + 1; if (res.examples.length < 30) res.examples.push(`${where} ${t}`); };
  /** 값 하나. 사람이 고친 줄(edited)이면 다른 값도 차이가 아니라 notes */
  const chk = (where: string, t: string, whub: unknown, old: unknown, edited = false) => {
    res.values++;
    if (!same(whub, old)) edited ? note(`사람이 고친 값: ${t}`) : bad(where, t);
  };
  if (!(await read(Q.ok))[0]?.ok) throw new Error("접속한 DB 가 W-HUB 가 아닙니다(W-HUB 표가 없음). target 을 확인하세요.");
  if (!(await read(Q.runs)).length) throw new Error("이 DB 에 2028반을 옮긴 기록이 없습니다.");
  const [terms, subjects, classes, staff, centers, students, slots, sessions, curr, events] = await Promise.all(
    [Q.terms, Q.subjects, Q.classes, Q.staff, Q.centers, Q.students, Q.slots, Q.sessions, Q.curr, Q.events].map((q) => read(q)));

  // ① 학기·과목·반(고친 표시가 없는 표)
  const tid = new Map<number, number>();
  for (const x of of("term")) {
    const w = terms.find((t) => t.name === x.name);
    if (!w) { bad(`${x.term}학기`, "학기 없음"); continue; }
    tid.set(x.term, w.id); chk(`${x.term}학기`, "학기 차례·시작·끝(고친 표시 없는 칸)", [w.sort, w.starts_on, w.ends_on], [x.term, x.from, x.to]);
  }
  for (const [i, x] of of("subject").entries()) {
    const w = subjects.find((s) => s.name === x.name);
    if (!w) { bad(`과목 ${i + 1}번째`, "과목 없음"); continue; }
    chk(`과목 ${i + 1}번째`, "과목 구분·그림·차례(고친 표시 없는 칸)", [w.category, w.emoji, w.sort], [x.category, x.emoji, x.sort]);
  }
  // 반 이름은 새 사이트에서 바꿀 수 있다(0010). 이름이 없어진 반은 그 반 옛 학생의 절반 넘게가 지금 있는 (옛 이름에 없는) 반으로 잇는다.
  //   잘못 이으면 학생 반·시간표 칸·진도에서 차이로 드러난다
  const byKey = new Map(students.map((s) => [s.key, s])), oldNames = new Set(of("class").map((x) => x.name)), nowOf = new Map<string, string>();
  for (const x of of("class")) {
    if (classes.some((k) => k.name === x.name)) continue;
    const now = of("student").filter((s) => s.classes[0] === x.name).map((s) => byKey.get(s.key)?.class).filter(Boolean) as string[];
    const top = [...new Set(now)].find((n) => now.filter((v) => v === n).length * 2 > now.length);
    if (top && !oldNames.has(top) && ![...nowOf.values()].includes(top)) { nowOf.set(x.name, top); note("새 사이트에서 이름을 바꾼 반(학생 구성으로 이음)"); }
  }
  const cls = (n: string) => nowOf.get(n) ?? n;
  for (const [i, x] of of("class").entries()) {
    const w = classes.find((k) => k.name === cls(x.name));
    if (!w) { bad(`반 ${i + 1}번째`, "반 없음"); continue; }
    chk(`반 ${i + 1}번째`, "반 차례(고친 표시 없는 칸)", w.sort, x.sort);
  }

  // ② 강사: 이름으로. 옮기기 전부터 있던 강사는 덮지 않았으므로 다른 값은 notes
  for (const [i, x] of of("staff").entries()) {
    const w = staff.find((f) => f.name === x.name && f.active) ?? staff.find((f) => f.name === x.name), at = `강사 ${i + 1}번째`;
    if (!w) { bad(at, "강사 없음"); continue; }
    res.staff++;
    if (!w.made) note("옮기기 전부터 있던 강사(덮지 않음)");
    chk(at, "강사 연락처·과목·메모", [w.phone, w.subjects, w.memo], [x.phone, x.subjects, x.memo], w.edited || !w.made);
    if (x.email && w.email !== x.email) note("강사 계정이 이어지지 않음(계정이 없었거나 다른 강사에 이어짐)");
  }

  // ③ 학생과 반편성: 옛 번호(별칭)로
  for (const x of of("student")) {
    const w = byKey.get(x.key), at = `학생 ${String(x.key).slice(0, 8)}`;
    if (!w) { bad(at, "학생 없음(옮긴 뒤 옛 사이트에 새로 생겼을 수 있음)"); continue; }
    res.students++;
    if (w.created_by !== BY) note("옮기기 전부터 있던 학생에 이음(학생 칸은 덮지 않음)");
    else {
      const ed = w.updated_by !== BY, cen = centerOf(centers, x.center);
      chk(at, "학생 이름", w.name, x.name, ed); chk(at, "학생 학교", w.school_name, x.school, ed);
      chk(at, "학생 입학 연도", w.entry_year, x.grade >= 1 && x.grade <= 3 ? 2026 - x.grade + 1 : null, ed);
      chk(at, "학생 연락처", [w.student_phone, w.parent_phone], [x.sp, x.pp], ed); chk(at, "학생 메모", w.memo, x.note, ed);
      if (cen === undefined) note("옛 센터 글자가 지금 센터 하나로 정해지지 않음(센터를 맞추지 못함)"); else chk(at, "학생 센터", w.center_id, cen, ed);
    }
    if (!w.enrolled) { bad(at, "수강 줄 없음"); continue; }
    const ed = w.eby !== BY, sc = w.scores ?? {};
    chk(at, "반", w.class, x.classes.length ? cls(x.classes[0]) : null, ed);
    chk(at, "반편성 점수", [sc.alg, sc.geo, sc.com, sc.total].map((v) => v ?? null), [x.alg, x.geo, x.com, total(x)].map((v) => v ?? null), ed);
    chk(at, "수강 메모", w.note, x.classes.length > 1 ? `옛 반: ${x.classes.join(", ")}` : "", ed); chk(at, "수강 상태", w.status, "active", ed);
  }

  // ④ 시간표·회차·휴강과 그 칸
  const classSet = new Set(classes.map((k) => k.name)), subjSet = new Set(subjects.map((s) => s.name)), staffSet = new Set(staff.filter((f) => f.active).map((f) => f.name));
  /** 옛 칸 → 들어갔어야 할 칸(반마다 하나). 옮기기처럼 없는 반은 빼고, 명부에 없는 과목·강사는 빈 값. 같은 반이 둘이면 후보를 모두 둔다(어느 줄이 들어갔는지 정해져 있지 않음) */
  const wantCells = (cells: J[]): Map<string, string[]> => {
    const m = new Map<string, string[]>();
    for (const c of cells) if (classSet.has(cls(c.class))) m.set(cls(c.class), [...(m.get(cls(c.class)) ?? []),
      JSON.stringify([subjSet.has(c.subject) ? c.subject : null, staffSet.has(c.staff) ? c.staff : null, c.note ?? ""])]);
    return m;
  };
  const gotCells = (cells: J[]) => new Map<string, string>(cells.map((c) => [c.class, JSON.stringify([c.subject, c.staff, c.note])]));
  const cellGap = (x: J, w: J) => {
    const a = wantCells(x.cells ?? []), b = gotCells(w.cells);
    return [...a].filter(([k, v]) => !v.includes(b.get(k) ?? "")).length + [...b.keys()].filter((k) => !a.has(k)).length;
  };
  /** 자리가 같은 줄끼리 짝짓기. 같은 자리에 여럿이면 다른 칸이 적은 것부터 */
  const pair = (src: J[], dst: J[], keyS: (x: J) => string, keyD: (w: J) => string, gap: (x: J, w: J) => number) => {
    const left = new Set(dst), out: [J, J | null][] = src.map((x) => [x, null]);
    const cand = out.flatMap((o, i) => dst.filter((w) => keyD(w) === keyS(o[0])).map((w) => ({ i, w, g: gap(o[0], w) }))).sort((a, b) => a.g - b.g || a.i - b.i);
    for (const c of cand) if (!out[c.i][1] && left.has(c.w)) { out[c.i][1] = c.w; left.delete(c.w); }
    return { out, left: [...left] };
  };
  const cellsOf = (at: string, kind: string, x: J, w: J, ed: boolean) => {
    const a = wantCells(x.cells ?? []), b = gotCells(w.cells);
    note(`${kind} 칸: 반·과목·강사 이름이 W-HUB 명부에 없음(빈 값이거나 넣지 않음)`, (x.cells ?? []).filter((c: J) => !classSet.has(cls(c.class))
      || (c.subject && !subjSet.has(c.subject)) || (c.staff && !staffSet.has(c.staff))).length);
    for (const [k, v] of a) {
      res.cells++; res.values++;
      if (!v.includes(b.get(k) ?? "")) { const t = b.has(k) ? `${kind} 칸 내용(과목·강사·메모)` : `${kind} 칸 없음`; ed ? note(`사람이 고친 값: ${t}`) : bad(at, t); }
    }
    for (const k of b.keys()) if (!a.has(k)) ed ? note(`사람이 고친 값: ${kind} 칸 더함`) : bad(at, `${kind} 칸이 옛 자료에 없음`);
  };
  /** 짝이 없는 옛 줄. 같은 학기에 사람이 고친 짝 없는 줄이 남아 있으면(시각·날짜를 바꾼 것) 그것으로 본다 */
  const orphan = (at: string, t: string, left: J[], hit: (w: J) => boolean) => {
    const i = left.findIndex(hit);
    if (i >= 0) { left.splice(i, 1); note(`사람이 고친 값: ${t} 자리(날짜·시각·제목)`); } else bad(at, `${t} 없음`);
  };

  const sl = pair(of("slot"), slots, (x) => [tid.get(x.term), x.weekday, x.start, x.end].join("|"), (w) => [w.term_id, w.weekday, w.start_t, w.end_t].join("|"), cellGap);
  for (const [x, w] of sl.out) {
    const at = `${x.term}학기 요일 ${x.weekday} ${x.start}`;
    if (!w) { orphan(at, "시간표 줄", sl.left, (v) => v.ver > 1 && v.term_id === tid.get(x.term)); continue; }
    res.slots++; res.values++; cellsOf(at, "시간표", x, w, w.ver > 1);
  }
  for (const w of sl.left) w.ver > 1 ? note("W-HUB 에서 새로 만들거나 고친 시간표 줄") : bad(`요일 ${w.weekday} ${w.start_t}`, "옛 자료에 없는 시간표 줄(고친 표시 없음)");

  const label = (v: string) => (/^\d+$/.test(v ?? "") ? `${v}주차` : v ?? "");
  const head = (x: J) => [label(x.week), x.note ?? "", !!x.important], headW = (w: J) => [w.week_label, w.note, w.important];
  const se = pair([...of("session"), ...of("holiday")], sessions, (x) => [tid.get(x.term), x.date, x.start ?? "", x.end ?? "", x.t === "holiday" ? "holiday" : "class"].join("|"),
    (w) => [w.term_id, w.date, w.start_t, w.end_t, w.kind].join("|"), (x, w) => cellGap(x, w) + (same(head(x), headW(w)) ? 0 : 1));
  for (const [x, w] of se.out) {
    const kind = x.t === "holiday" ? "휴강" : "회차", at = `${kind} ${x.date} ${x.start ?? ""}`;
    if (!w) { orphan(at, kind, se.left, (v) => v.updated_by !== BY && v.term_id === tid.get(x.term) && v.date === x.date); continue; }
    const ed = w.updated_by !== BY;
    res.sessions++; chk(at, `${kind} 주차 이름`, w.week_label, label(x.week), ed); chk(at, `${kind} 메모·중요`, headW(w).slice(1), head(x).slice(1), ed);
    cellsOf(at, kind, x, w, ed);
  }
  for (const w of se.left) w.updated_by !== BY ? note("W-HUB 에서 새로 만든 회차·휴강") : bad(`회차 ${w.date} ${w.start_t}`, "옛 자료에 없는 회차·휴강(옮긴 뒤 옛 사이트에서 지웠거나 바꿨을 수 있음)");

  // ⑤ 진도: 주차는 처음 이름('N주차')이 남아 있으면 그것으로(사이에 주차를 넣으면 번호가 밀림), 아니면 번호로
  const cu = new Map<string, J>(), used = new Set<J>(), seen = new Map<string, J[]>();
  for (const w of curr) for (const k of [`L${w.label}`, `N${w.no}`]) cu.set([w.term_id, w.cat, k, w.subject, w.class].join("|"), w);
  for (const x of of("curr")) { const k = [x.term, x.cat, x.week, x.subject, x.class].join("|"); seen.set(k, [...(seen.get(k) ?? []), x]); }
  for (const list of seen.values()) {
    const x = list[0], at = `진도 ${x.term}학기 ${x.cat} ${x.week}주차`, k = (n: string) => cu.get([tid.get(x.term), x.cat, n, x.subject, cls(x.class)].join("|"));
    const w = k(`L${x.week}주차`) ?? k(`N${x.week}`);
    note("옛 자료에 같은 진도 칸이 둘 이상(하나만 들어감)", list.length - 1);
    if (!w) { bad(at, "진도 칸 없음"); continue; }
    used.add(w); res.curriculum++;
    const hit = list.find((y) => same([w.content, w.important], [y.content, y.important])) ?? x;
    chk(at, "진도 글", w.content, hit.content, w.updated_by !== BY); chk(at, "진도 중요 표시", w.important, hit.important, w.updated_by !== BY);
  }
  for (const w of curr) if (!used.has(w)) w.updated_by !== BY ? note("W-HUB 에서 새로 쓴 진도 칸") : bad(`진도 ${w.cat} ${w.no}주차`, "옛 자료에 없는 진도 칸(옮긴 뒤 옛 사이트에서 지웠을 수 있음)");

  // ⑥ 업무 일정
  const ev = pair(of("event"), events, (x) => [tid.get(x.term), x.date, x.title].join("|"), (w) => [w.term_id, w.date, w.title].join("|"),
    (x, w) => (same([x.status, x.note, x.important], [w.status, w.note, w.important]) ? 0 : 1));
  for (const [x, w] of ev.out) {
    const at = `일정 ${x.date}`;
    if (!w) { orphan(at, "일정", ev.left, (v) => v.updated_by !== BY && v.term_id === tid.get(x.term) && v.date === x.date); continue; }
    res.events++; chk(at, "일정 상태·메모·중요", [w.status, w.note, w.important], [x.status, x.note, x.important], w.updated_by !== BY);
  }
  for (const w of ev.left) w.updated_by !== BY ? note("W-HUB 에서 새로 만든 일정") : bad(`일정 ${w.date}`, "옛 자료에 없는 일정(옮긴 뒤 옛 사이트에서 지웠거나 바꿨을 수 있음)");
  return res;
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tgt || !src) { console.log("사용: deno run -A tools/migrate/weiz2028_compare.ts --source=… --target=…   (또는 SOURCE_DB_URL·TARGET_DB_URL)"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  try { assertDifferent(src, tgt); } catch (e) { fail(e); }
  const raw = await extract(job, src).catch(fail);
  let r: Weiz2028Compare;
  if (tgt.startsWith("cli:")) r = await compareWeiz2028(readByCli(tgt.slice(4)), raw).catch(fail);
  else {
    const sql = postgres(tgt, { prepare: false, max: 1, onnotice: () => {} });
    try {
      r = await sql.begin(async (tx) => { await tx`set transaction read only`; return await compareWeiz2028(readBySql(tx), raw); }).catch(fail) as Weiz2028Compare;
    } finally { await sql.end(); }
  }
  console.log(JSON.stringify(r, null, 1));
  if (Object.keys(r.diffs).length) Deno.exitCode = 1;
}
