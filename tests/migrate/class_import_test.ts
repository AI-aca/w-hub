/// <reference lib="dom" />
// 실전특강 지난 기록 · 새 학기 자료 넣기 — 시험 DB 에서 끝까지(이름 · 점수 모두 가상). tools/migrate/class_import.ts
//   bash tests/local/db_reset.sh && cd tests/migrate && deno test -A class_import_test.ts
// 미리 보기(쓰지 않음) → 시험 실행(되돌림) → 넣기 → 엑셀 전수 대조 → 다시 넣어도 0줄 → 사람이 넣은 값 · 고친 줄은 그대로 → 나중에 채워진 칸 → 막힘 → 실서버 막기 → 되돌리기.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects, strictEqual, throws } from "node:assert";
import postgres from "postgres";
import { type Sheet, xlsxBytes } from "../../web/src/shared/core/xlsx.ts";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { mocksOpt, type PlanFile, readPlan, readRecordSheets, type Row, tnm, toExtract } from "../../tools/migrate/class_sheet.ts";
import { cells, check, defaultRuleDiff } from "../../tools/migrate/class_check.ts";
import { EXCEL_RULE, glance, namesOk, placeOf, prepare, shown } from "../../tools/migrate/class_import.ts";
import job, { BY, namesPlan } from "../../tools/migrate/jobs/class_import.ts";
import { whubTmp, whubTmpBase } from "../../tools/tmp.mjs";
import { assertLiveOk, load, preview, undo } from "../../tools/migrate/run.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
// deno-lint-ignore no-explicit-any
type J = any;
type V = string | number;
const COURSE = "가상 넣기 과정", TA = "[1차] 가상", TB = "[2차] 가상", SUBJ = ["대수", "기하", "조합"];
const opts = { course: COURSE, record_term: TA, plan_term: TB, add_staff: false, mismatch: undefined as string | undefined, no_center: undefined as string | undefined, dated: undefined as string | undefined };

/** 가상 엑셀: 반마다 학생 여섯, 4~7주차, 5주차 기하는 빔 */
const NAMES: Record<string, string[]> = { P: ["가상하나", "가상두리", "가상세찬", "가상네온", "가상다솜", "가상여름"], Q: ["나라하나", "나라두리", "나라세찬", "나라네온", "나라다솜", "나라여름"] };
const WEEKS = [4, 5, 6, 7];
/** 모의고사 평균(엑셀에만 있는 값) */
const MOCK = 70;
interface Rec { typed?: { hw: number }; hw: V[]; act: V[]; r1: V; r2: V; avg: V; tot: V[] }
const hwOf = (i: number, s: number, w: number) => "ABCD"[(i + s + w) % 4], actOf = (i: number, s: number, w: number) => "ABC"[(i * 2 + s + w) % 3];
function recOf(i: number, s: number): Rec {
  const off = (w: number) => (s === 1 && w === 5) || (i === 3 && w === 6);
  const r1 = 40 + i * 5 + s, r2 = i === 4 ? "" : 60 + i + s;
  // 셋째 학생 = 2차만 반영
  return { hw: WEEKS.map((w) => (off(w) ? "" : hwOf(i, s, w))), act: WEEKS.map((w) => (off(w) ? "" : actOf(i, s, w))), r1, r2, avg: i === 2 ? r2 : r2 === "" ? r1 : (r1 + (r2 as number)) / 2, tot: [i === 0 ? 2 : 0, i === 1 ? 1 : 0, 0, i === 5 ? 3 : 0] };
}
function excel(change?: (cls: string, subject: string, name: string, r: Rec) => void, names = NAMES, noCenter: string[] = [], center: (name: string) => string = () => "넣기시험센터1"): Uint8Array {
  const sheets: Sheet[] = [{ name: "안내", rows: [["가상 기록"]] }];
  for (const cls of Object.keys(names)) for (const [s, subject] of SUBJ.entries()) {
    const head = ["", "결석횟수", "지각횟수", "출결점수", "미지참\n횟수", "교재점수", "저해사례횟수", "수업태도\n점수", ...WEEKS.map((w, k) => `과제${k + 1}\n(${w}주차)`), "과제평균", ...WEEKS.map((w, k) => `적극성${k + 1}\n(${w}주차)`), "적극성평균", "복습1", "복습2", "복습TEST\n평균", "과제환산점수", "적극성환산점수", "모의고사\n평균", ""];
    const rows: V[][] = [[...head.map((_, j) => (j === 0 ? "학생명" : j === 1 ? "출결" : "")).slice(0, -1), `${subject} 종합점수`], head]; // 종합점수 머리글만 첫 줄
    names[cls].forEach((name, i) => {
      const r = recOf(i, s);
      change?.(cls, subject, name, r);
      // 셈한 점수: 기록 엑셀의 식 그대로(빈 항목 0점, 결석 −5 · 지각 −2 · 미지참 −5 · 저해 −3)
      const T = r.tot.map(Number), P = { A: 100, B: 60, C: 20, D: 0 } as Record<string, number>, avg = (vs: V[]) => { const g = vs.filter((v) => v !== "").map((v) => P[v]); return g.length ? g.reduce((a, b) => a + b, 0) / g.length : 0; };
      const s7 = [100 - T[0] * 5 - T[1] * 2, 100 - T[2] * 5, 100 - T[3] * 3, r.typed?.hw ?? avg(r.hw), avg(r.act), Number(r.avg || 0), MOCK];
      rows.push([name, T[0], T[1], s7[0], T[2], s7[1], T[3], s7[2], ...r.hw, 3, ...r.act, 3, r.r1, r.r2, r.avg, s7[3], s7[4], s7[6], s7.reduce((a, v, k) => a + v * [5, 5, 10, 15, 5, 25, 35][k], 0) / 100]);
    });
    rows.push(["평균", 0, 0, 100]);
    sheets.push({ name: `${cls}반 ${subject}`, rows });
  }
  sheets.push({ name: "P반 종합", rows: [["P반"], ["학생명", "종합"]] });
  sheets.push({ name: "석차원본", rows: [["이름", "반", "센터"], ...Object.entries(names).flatMap(([c, ns]) => ns.map((n) => [n, `${c}반`, noCenter.includes(n) ? "" : center(n)]))] });
  return xlsxBytes(sheets);
}

const PLAN: PlanFile = {
  slots: [{ weekday: 6, start: "10:00", end: "11:30", cells: [{ class: "W1", subject: "대수", staff: "강사가온" }, { class: "W2", subject: "기하", staff: "강사없음" }] }],
  sessions: [
    { date: "2027-01-09", start: "10:00", end: "11:30", week: 1, cells: [{ class: "W1", subject: "대수", staff: "강사가온" }, { class: "W2", subject: "기하", staff: "강사없음" }] },
    { date: "2027-01-10", start: "10:00", end: "12:30", week: 1, note: "1구간", cells: [{ class: "W1", subject: "생명", staff: "강사없음" }, { class: "W2", subject: "물리", staff: "강사가온" }] },
    { date: "2027-02-06", kind: "holiday", note: "가상 휴강(가안)" },
  ],
  curriculum: [{ no: 1, category: "과학", subject: "생명", class: "W1", content: "가상 단원 1" }],
  syllabus: [{ subject: "대수", goal: "목표", content: "내용", diff: "다른 점", summary: "요약" }],
  letters: [{ part: "tt_rules", body: "가상 원칙" }],
  next: [{ name: "가상하나", cls: "P", center: "넣기시험센터1", to: "W2" }, { name: "나라두리", cls: "Q", center: "넣기시험센터1", to: "W1" }],
  homeroom: [{ name: "가상하나", cls: "P", center: "넣기시험센터1", staff: "강사가온" }, { name: "나라두리", cls: "Q", center: "넣기시험센터1", staff: "강사없음" }],
  events: [{ date: "2027-03-27", title: "가상 특강" }],
  mocks: [{ no: 1, school_year: 2098, round: 1, on_date: "2027-01-09" }],
};

let cid = 0, ta = 0, tb = 0;
const ids = new Map<string, string>();
async function clean() {
  await sql`delete from class.courses where workspace_id = 'weiz' and name = ${COURSE}`;
  await sql`delete from assess.assessments where workspace_id = 'weiz' and school_year = 2099`;
  await sql`delete from people.students where created_by = 'test:class_import'`;
  await sql`delete from org.centers where workspace_id = 'weiz' and name like '%넣기시험센터%'`;
  await sql`delete from org.staff where workspace_id = 'weiz' and name in ('강사가온', '강사없음')`;
  await sql`delete from core.migration_runs where detail->>'job' = 'class_import'`;
}
/** 실제와 같은 틀: 반 이름은 P · Q 에서 W1반 · W2반으로 바뀌어 있고, 주마다 반 × 과목 한 칸 */
async function seed() {
  await clean();
  cid = (await sql`insert into class.courses (workspace_id, name) values ('weiz', ${COURSE}) returning id`)[0].id;
  ta = (await sql`insert into class.terms (course_id, name, sort, starts_on, ends_on) values (${cid}, ${TA}, 1, '2026-08-01', '2026-12-31') returning id`)[0].id;
  tb = (await sql`insert into class.terms (course_id, name, sort, starts_on, ends_on) values (${cid}, ${TB}, 2, '2027-01-01', '2027-07-31') returning id`)[0].id;
  const cls: number[] = [], sub: number[] = [];
  for (const [i, n] of ["W1반", "W2반"].entries()) cls.push((await sql`insert into class.classes (course_id, name, sort) values (${cid}, ${n}, ${i}) returning id`)[0].id);
  for (const [i, [n, c]] of [["대수", "수학"], ["기하", "수학"], ["조합", "수학"], ["물리", "과학"], ["생명과학", "과학"]].entries()) sub.push((await sql`insert into class.subjects (course_id, name, category, sort) values (${cid}, ${n}, ${c}, ${i}) returning id`)[0].id);
  await sql`insert into org.staff (workspace_id, name) values ('weiz', '강사가온')`;
  const [ce] = await sql`insert into org.centers (workspace_id, name) values ('weiz', '넣기시험센터1점') returning id`; // 엑셀에는 앞 글자만 적혀 있다
  for (const [i, c] of ["P", "Q"].entries()) for (const n of NAMES[c]) {
    const [s] = await sql`insert into people.students (workspace_id, name, center_id, created_by) values ('weiz', ${n}, ${ce.id}, 'test:class_import') returning id`;
    ids.set(n, s.id);
    await sql`insert into class.enrollments (course_id, student_id, class_id) values (${cid}, ${s.id}, ${cls[i]})`;
  }
  for (let w = 1; w <= 8; w++) for (let k = 0; k < 3; k++) {
    const day = new Date(Date.UTC(2026, 7, 22 + (w - 1) * 7 + (k ? 1 : 0))).toISOString().slice(0, 10);
    const [s] = await sql`insert into class.sessions (term_id, on_date, start_t, end_t, week_label) values (${ta}, ${day}, ${["18:30", "15:00", "19:00"][k]}, '21:00', ${`${w}주차`}) returning id`;
    for (const i of [0, 1]) await sql`insert into class.session_cells (session_id, class_id, subject_id) values (${s.id}, ${cls[i]}, ${sub[(k + i) % 3]})`;
  }
  for (const [r, d] of [[1, "2099 1차"], [2, "2099 2차"]] as const) await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title) values ('weiz', 'mock', 2099, ${r}, ${d})`;
}
const rowsOf = async (x: Uint8Array | null, plan: PlanFile | null, mocks = "1:2099-1:2026-11-07,2:2099-2:2026-11-21"): Promise<Row[]> =>
  [...(x ? readRecordSheets(await readXlsx(x)).rows : []), ...(x ? mocksOpt(mocks).map((m) => ({ t: "mock", term: "record", ...m })) : []), ...(plan ? readPlan(plan) : [])];
const go = async (x: Uint8Array | null, plan: PlanFile | null, o: Partial<typeof opts> = {}, apply = true): Promise<J> => ((await load(job, URL, toExtract(await rowsOf(x, plan)), { apply, runBy: "test", opts: { ...opts, ...o } })) as J).report;
const look = async (x: Uint8Array | null, plan: PlanFile | null, o: Partial<typeof opts> = {}): Promise<J> => await preview(job, URL, toExtract(await rowsOf(x, plan)), { ...opts, ...o });
const n = async (t: string, where = "true") => Number((await sql.unsafe(`select count(*) as n from class.${t} where ${where}`))[0].n);
const recs = async () => (await sql`select st.name, j.name as subject, s.week_label, r.hw, r.act_g, r.att, r.updated_by from class.records r join class.sessions s on s.id = r.session_id
  join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id join class.subjects j on j.id = c.subject_id join people.students st on st.id = r.student_id where s.term_id = ${ta} order by r.session_id, r.class_id, r.student_id`) as J[];
/** 두 모의고사에 모든 학생의 점수: 수학 70/100 · 과학 84/120 */
async function seedScores() {
  for (const a of await sql`select id::int as id from assess.assessments where workspace_id = 'weiz' and kind = 'mock' and school_year = 2099`) {
    const item: number[] = [];
    for (const [k, [key, name, area, max]] of ([["math", "수학", "대수", 100], ["sci", "과학", "물리", 120]] as const).entries()) {
      const [q] = await sql`insert into assess.sections (assessment_id, key, name, sort) values (${a.id}, ${key}, ${name}, ${k}) returning id::int as id`;
      item.push((await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${a.id}, ${q.id}, '1', ${area}, ${max}, ${k}) returning id::int as id`)[0].id);
    }
    for (const s of new Set(ids.values())) {
      const [t] = await sql`insert into assess.attempts (assessment_id, student_id) values (${a.id}, ${s}) returning id::int as id`;
      await sql`insert into assess.item_scores (attempt_id, item_id, score, updated_by) values (${t.id}, ${item[0]}, 70, ''), (${t.id}, ${item[1]}, 84, '')`;
    }
  }
}
/** 넣을 것이 모두 0 인가 */
const nothing = (r: J) => Object.values(r.counts as Record<string, Record<string, number>>).every((c) => !c["넣음"] && !c["빈칸 채움"]);
const T = (name: string, fn: () => Promise<void>) => Deno.test({ name, sanitizeResources: false, sanitizeOps: false, fn });

T("엑셀 읽기: 주차 · 등급 · 복습 · 2차만 반영 · 날짜 없는 횟수, 머리글이 다르면 멈춤", async () => {
  const { rows, summary } = readRecordSheets(await readXlsx(excel()));
  strictEqual(summary.sheets, 6);
  strictEqual(summary.students, 12);
  deepStrictEqual([summary.no_date, summary.no_date_rows], [{ 결석: 12, 지각: 6, 미지참: 0, 저해: 18 }, 18]);
  strictEqual(readRecordSheets(await readXlsx(excel((_c, s, name, r) => { if (name === "가상하나" && s === "대수") r.tot[0] = 1.5; }))).summary.odd, 1, "정수가 아닌 횟수는 넣지 않고 셈");
  deepStrictEqual(summary.dropped, [6, 0], "2차만 반영: 반마다 한 학생 × 세 과목");
  const skip2 = readRecordSheets(await readXlsx(excel((_c, _s, name, r) => { if (name === "가상두리") { r.r2 = 0; r.avg = r.r1; } if (name === "가상다솜") r.avg = ""; })));
  deepStrictEqual([skip2.summary.dropped, skip2.summary.avg_differs], [[9, 3], 0], "안 본 2차를 0 으로 적고 1차만 셈 → 2차 빼기, 평균 칸이 빔 → 1차 빼기");
  deepStrictEqual(skip2.rows.filter((r) => r.t === "rev" && r.no === 2 && r.state === "빼기").map((r) => r.score), [0, 0, 0]);
  deepStrictEqual(summary.review, [36, 30]);
  strictEqual(summary.avg_differs, 0);
  strictEqual(rows.filter((r) => r.t === "rec" && r.subject === "기하" && r.week === 5).length, 0, "빈칸은 줄을 만들지 않음");
  const odd = readRecordSheets(await readXlsx(excel((_c, s, name, r) => { if (name === "가상하나" && s === "대수") { r.hw[0] = "E"; r.avg = 1; } }))).summary;
  deepStrictEqual([odd.odd, odd.avg_differs], [1, 1]);
  throws(() => readRecordSheets([{ name: "P반 대수", rows: [["학생명"], ["", "모르는 칸"]] }]), /머리글/);
  throws(() => readRecordSheets([{ name: "안내", rows: [] }]), /시트가 없습니다/);
  throws(() => mocksOpt("1:2099:2026-11-07"), /모양/);
  throws(() => readPlan({ sessions: [{ date: "2027-1-9", start: "10:00", end: "11:00", week: 1 }] }), /회차 1번째/);
});

T("미리 보기 · 시험 실행은 쓰지 않음 → 넣기 → 엑셀 전수 대조 → 다시 넣으면 0줄", async () => {
  await seed();
  const x = excel(), p = await look(x, PLAN);
  deepStrictEqual(p.blocked, {});
  deepStrictEqual(p.match["반"], { P: "W1반 (6/6명)", Q: "W2반 (6/6명)" }, "이름이 바뀐 반을 학생으로 찾음");
  strictEqual(p.match["강사 없이 넣는 칸"], 3);
  await go(x, PLAN, {}, false);
  strictEqual(await n("records", "updated_by like 'migrate:%'"), 0);
  strictEqual(await n("sessions", `term_id = ${tb}`), 0, "시험 실행은 되돌림");
  const r = await go(x, PLAN);
  deepStrictEqual(r.counts, p.counts, "미리 보기와 넣기의 수가 같음");
  deepStrictEqual(r.not_in, [{ 무엇: "담임", 까닭: "강사 목록에 그 선생님이 없거나 여럿", 줄: 1 }, { 무엇: "모의고사 잇기", 까닭: "모의고사 메뉴에 그 시험이 없음", 줄: 1 }]);
  // 전수 대조: 엑셀에서 다시 셈한 값 = DB
  const db = new Map((await recs()).map((v) => [`${v.name}|${v.subject}|${v.week_label}`, `${v.hw}/${v.act_g}/${v.att}`]));
  let cells = 0;
  for (const c of ["P", "Q"]) NAMES[c].forEach((name, i) => SUBJ.forEach((subject, s) => { const e = recOf(i, s); WEEKS.forEach((w, k) => { if (!e.hw[k]) return; cells++; strictEqual(db.get(`${name}|${subject}|${w}주차`), `${e.hw[k]}/${e.act[k]}/null`); }); }));
  strictEqual(db.size, cells);
  const rev = await sql`select st.name, j.name as subject, v.no, v.score::float as score, v.state from class.review_scores v join people.students st on st.id = v.student_id join class.subjects j on j.id = v.subject_id where v.term_id = ${ta}` as J[];
  strictEqual(rev.length, 66);
  for (const v of rev) { const e = recOf([...NAMES.P, ...NAMES.Q].indexOf(v.name) % 6, SUBJ.indexOf(v.subject)); strictEqual(v.score, v.no === 1 ? e.r1 : e.r2); strictEqual(v.state, v.no === 1 && e.avg === e.r2 && e.r1 !== e.r2 ? "빼기" : "응시"); }
  deepStrictEqual((await sql`select no::int as no, on_date::text as d from class.term_mocks where term_id = ${ta} order by no`).map((m) => [m.no, m.d]), [[1, "2026-11-07"], [2, "2026-11-21"]]);
  const cnt = await sql`select st.name, j.name as subject, v.abs, v.late, v.book, v.beh from class.carried_counts v join people.students st on st.id = v.student_id join class.subjects j on j.id = v.subject_id where v.term_id = ${ta}` as J[];
  strictEqual(cnt.length, 18, "옮겨 온 횟수: 0 이 아닌 학생 × 과목만");
  for (const v of cnt) deepStrictEqual([v.abs, v.late, v.book, v.beh], recOf([...NAMES.P, ...NAMES.Q].indexOf(v.name) % 6, SUBJ.indexOf(v.subject)).tot);
  // 새 학기: 회차 · 주차 이음 · 강사 · 휴강 · 예정 · 담임(지금 반은 그대로)
  const ss = await sql`select s.on_date::text as d, s.kind, s.week_label, s.week_id is not null as w, s.note, (select string_agg(k.name || ' ' || j.name || ' ' || coalesce(f.name, '-'), ', ' order by k.sort) from class.session_cells c
    join class.classes k on k.id = c.class_id join class.subjects j on j.id = c.subject_id left join org.staff f on f.id = c.staff_id where c.session_id = s.id) as cells from class.sessions s where s.term_id = ${tb} order by 1` as J[];
  deepStrictEqual(ss.map((s) => ({ ...s })), [
    { d: "2027-01-09", kind: "class", week_label: "1주차", w: true, note: "", cells: "W1반 대수 강사가온, W2반 기하 -" },
    { d: "2027-01-10", kind: "class", week_label: "1주차", w: true, note: "1구간", cells: "W1반 생명과학 -, W2반 물리 강사가온" },
    { d: "2027-02-06", kind: "holiday", week_label: "", w: false, note: "가상 휴강(가안)", cells: null }]);
  deepStrictEqual((await sql`select k.name from class.next_places p join class.classes k on k.id = p.class_id where p.term_id = ${tb} and p.student_id = ${ids.get("가상하나")!}`)[0].name, "W2반");
  strictEqual((await sql`select k.name from class.enrollments e join class.classes k on k.id = e.class_id where e.course_id = ${cid} and e.student_id = ${ids.get("가상하나")!}`)[0].name, "W1반", "지금 반은 안 바뀜");
  strictEqual(await n("enrollments", `course_id = ${cid} and homeroom_staff_id is not null`), 1);
  const before = await recs(), again = await go(x, PLAN);
  ok(nothing(again), "다시 넣으면 넣을 것이 없음");
  deepStrictEqual(await recs(), before);
  strictEqual(await n("sessions", `term_id = ${tb}`), 3);
  ok(!JSON.stringify([p, shown({ report: again })]).match(/가상하나|나라두리|강사가온|강사없음/), "결과 글에 이름이 없음");
});

T("사람이 넣은 값은 그대로 두고 세기만, 엑셀에 나중에 채워진 칸 · 나중에 생긴 강사는 채움", async () => {
  await seed();
  const at = async (name: string, week: string, subject: string) => (await sql`select s.id, c.class_id from class.sessions s join class.session_cells c on c.session_id = s.id join class.subjects j on j.id = c.subject_id
    join class.enrollments e on e.class_id = c.class_id and e.student_id = ${ids.get(name)!} where s.term_id = ${ta} and s.week_label = ${week} and j.name = ${subject}`)[0];
  const h = await at("가상하나", "4주차", "대수");
  await sql`insert into class.records (session_id, class_id, student_id, att, updated_by) values (${h.id}, ${h.class_id}, ${ids.get("가상하나")!}, '결석', 'teacher@example.com')`;
  const early = excel((_c, _s, _n, r) => { r.hw[3] = ""; r.act[3] = ""; }), half = excel((_c, _s, _n, r) => { r.act[3] = ""; });
  let r = await go(early, PLAN, { dated: "put" }); // 결석이 날짜로 이미 있는 학생(아래 '두 번 셀 수 있는' 시험)
  strictEqual(r.counts["주간 기록"]["이미 있음(값이 다름 — 그대로 둠)"], 1);
  deepStrictEqual(r.differs, ["주간 기록: 2026-09-13 19:00 P 대수"].map((d) => (r.differs[0].startsWith("주간 기록: 2026-09-1") ? r.differs[0] : d)));
  deepStrictEqual((await sql`select att, hw, updated_by from class.records where session_id = ${h.id} and student_id = ${ids.get("가상하나")!}`).map((v) => ({ ...v })), [{ att: "결석", hw: null, updated_by: "teacher@example.com" }]);
  r = await go(half, null);
  strictEqual(r.counts["주간 기록"]["넣음"], 36, "나중에 채워진 주차");
  r = await go(excel(), null);
  strictEqual(r.counts["주간 기록"]["빈칸 채움"], 36, "이 도구가 넣은 줄의 빈칸만 채움");
  // 강사가 나중에 생기면 빈 강사 칸만 채운다
  await sql`insert into org.staff (workspace_id, name) values ('weiz', '강사없음')`;
  await go(null, PLAN);
  strictEqual(Number((await sql`select count(*) as n from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${tb} and c.staff_id is null`)[0].n), 0);
  strictEqual(Number((await sql`select count(*) as n from class.slot_cells c join class.slots s on s.id = c.slot_id where s.term_id = ${tb} and c.staff_id is null`)[0].n), 0);
});

T("정할 수 없는 학생은 넣지 않고 까닭으로, 정할 수 없는 반 · 과목이면 전부 멈춤", async () => {
  await seed();
  // 같은 이름이 두 반에 있으면 엑셀 반과 같은 반인 학생, 같은 반에 둘이면 정하지 않음
  const twin = async (name: string, k: string) => { const [s] = await sql`insert into people.students (workspace_id, name, name_no, created_by) values ('weiz', ${name}, 1, 'test:class_import') returning id`; await sql`insert into class.enrollments (course_id, student_id, class_id) select ${cid}, ${s.id}, id from class.classes where course_id = ${cid} and name = ${k}`; return s.id as string; };
  const other = await twin("가상두리", "W2반");
  await twin("가상세찬", "W1반");
  await sql`delete from class.enrollments where course_id = ${cid} and student_id = ${ids.get("가상네온")!}`;
  const r = await go(excel(), null);
  strictEqual(Number((await sql`select count(*) as n from class.records where student_id = ${other}`)[0].n), 0);
  ok(Number((await sql`select count(*) as n from class.records where student_id = ${ids.get("가상두리")!}`)[0].n) > 0);
  deepStrictEqual(r.match["못 찾은 학생"], [{ 반: "P", 센터: "넣기시험센터1", 까닭: "같은 이름 여럿" }, { 반: "P", 센터: "넣기시험센터1", 까닭: "명부에는 있으나 이 과정 수강생이 아님" }]);
  await undo(job, URL, true);
  // 반이 갈리면(다섯에 넷이 안 됨) 멈춤 · 모르는 과목 · 모르는 새 반 · 없는 학기
  await sql`update class.enrollments set class_id = (select id from class.classes where course_id = ${cid} and name = 'W2반') where course_id = ${cid} and student_id in ${sql(["가상하나", "가상다솜"].map((x) => ids.get(x)!))}`;
  await rejects(() => go(excel(), null), /엑셀 반을 정하지 못함/);
  await rejects(() => go(null, { sessions: [{ date: "2027-01-09", start: "10:00", end: "11:00", week: 1, cells: [{ class: "W9", subject: "없는과목" }] }] }), /새 학기 반을 정하지 못함/);
  ok((await look(null, { events: [{ date: "2027-01-09", title: "가상" }] }, { plan_term: "없는 학기" })).blocked["새 학기를 찾지 못함"]);
  strictEqual(await n("records", `updated_by = '${BY}'`), 0);
});

T("규칙 넣기(옵션) · 못 이음 두 쪽 · 대조: 엑셀 종합점수 = 서버 셈, 손으로 친 평균은 맞추지 않고 셈 · 쓰지 않음", async () => {
  await seed();
  // 엑셀에만 있는 학생 하나(수강 등록 없음) · 사이트에만 있는 학생 하나 · 한 줄은 과제 평균을, 한 줄은 복습 평균을 손으로 침
  await sql`delete from class.enrollments where course_id = ${cid} and student_id = ${ids.get("가상네온")!}`;
  const [extra] = await sql`insert into people.students (workspace_id, name, created_by) values ('weiz', '다라추가', 'test:class_import') returning id`;
  await sql`insert into class.enrollments (course_id, student_id, class_id) select ${cid}, ${extra.id}, id from class.classes where course_id = ${cid} and name = 'W1반'`;
  const typed = (s: string, name: string, r: Rec) => { if (name === "나라하나" && s === "대수") r.typed = { hw: 99 }; if (name === "나라두리" && s === "기하") r.avg = 88; };
  const x = excel((_c, s, name, r) => typed(s, name, r));
  const S = readRecordSheets(await readXlsx(x));
  deepStrictEqual(S.summary.typed, { 과제: 1, 적극성: 0, 복습: 1 });
  strictEqual(S.totals.length, 36);
  const D = toExtract([...S.rows, ...mocksOpt("1:2099-1:2026-11-07").map((m) => ({ t: "mock", term: "record", ...m })), EXCEL_RULE]);
  const p = await preview(job, URL, D, opts) as J, dump = async () => JSON.stringify([await sql`select * from class.records order by session_id, student_id`, await sql`select * from class.term_rules`, await sql`select * from class.carried_counts order by 1, 2, 3`]);
  deepStrictEqual([p.counts["기록 학기 평가 규칙"], p.match["학생"], p.match["사이트에만 있는 학생"]], [{ 넣음: 1 }, { 찾음: 11, "못 찾음": 1 }, 1]);
  strictEqual(await n("term_rules"), 0, "미리 보기는 쓰지 않음");
  const names = await preview({ ...job, plan: namesPlan }, URL, D, opts) as J;
  deepStrictEqual([names["엑셀에만"].map((v: J) => v.이름), names["사이트에만"].map((v: J) => v.이름)], [["가상네온"], ["다라추가"]]);
  const before = await check(URL, D, opts, S.totals) as J;
  strictEqual(before["모의 몫만 엑셀 값으로 바꾸면"].같음 < 33, true, "넣기 전에는 다름");
  await load(job, URL, D, { apply: true, runBy: "test", opts });
  const was = await dump(), c = await check(URL, D, opts, S.totals) as J;
  strictEqual(await dump(), was, "대조는 쓰지 않음");
  deepStrictEqual(c["과목 종합점수(학생 × 과목)"], { 견준_줄: 33, 같음: 0, 다름: 33, 못_이은_학생의_줄: 3 }, "모의 점수를 넣지 않았으므로 모의 몫만큼 다름");
  deepStrictEqual(c["모의 몫만 엑셀 값으로 바꾸면"], { 같음: 29, 다름: 4, 다른_까닭: { 과제: 3, 복습: 1 }, 다른_반_과목: { "Q반 대수": 2, "Q반 기하": 2 } }, "손으로 친 두 줄 + 6주차 과제가 빈 나라네온 두 줄(엑셀은 빼고 셈, 서버는 빈 과제를 B 로 셈 — lib/week_default.ts. 조합은 평균이 B 와 같아 안 갈림)");
  const filled = readRecordSheets(await readXlsx(excel((_c, s, name, r) => { typed(s, name, r); if (name === "나라네온") r.hw[2] = "B"; })));
  deepStrictEqual((await check(URL, D, opts, filled.totals) as J)["모의 몫만 엑셀 값으로 바꾸면"], { 같음: 31, 다름: 2, 다른_까닭: { 과제: 1, 복습: 1 }, 다른_반_과목: { "Q반 대수": 1, "Q반 기하": 1 } }, "엑셀의 그 빈칸을 B 로 적으면 손으로 친 두 줄만 다름");
  deepStrictEqual([c["항목마다"].출결, c["항목마다"].태도, c["항목마다"].과제, c["평가 규칙 줄"].이_학기], [{ 같음: 33, 다름: 0 }, { 같음: 33, 다름: 0 }, { 같음: 30, 다름: 3 }, 1]);
  deepStrictEqual(defaultRuleDiff(), [], "새 사이트 기본 규칙 = 지금 사이트 식");
  strictEqual(defaultRuleDiff({ weights: { mock: 40, test: 20, hw: 10, att: 5, book: 5, beh: 5, act: 5 }, note_penalty: 2, cat_weights: { 수학: 60, 과학: 40 } }).length, 1);
  ok(!JSON.stringify([{ ...p, 어디에: null }, c]).match(/가상|나라|다라/), "결과 글에 이름이 없음(과정 · 학기 이름은 적음)");
  // 모의고사: 모의고사 메뉴의 시험을 잇기만 해도 그 점수가 모의 몫으로 들어와 엑셀 종합점수와 견줄 수 있다(수학 70/100 → 84 · 과학 84/120 → 56, 합 140 ÷ 2 = 70)
  await seedScores();
  const E = toExtract([...S.rows, ...mocksOpt("1:2099-1:2026-11-07,2:2099-2:2026-11-21,3:2099-9:2026-12-05").map((m) => ({ t: "mock", term: "record", ...m })), EXCEL_RULE]);
  deepStrictEqual((await preview(job, URL, E, opts) as J)["모의고사 잇기"], { "고른 시험": ["2099학년도 1차 → 1회", "2099학년도 2차 → 2회", "2099학년도 9차 → 3회"], "잇는 시험": 1, "이미 이어짐": 1, "다르게 이어져 있어 그대로 둠": 0, "찾지 못함": 1 });
  await load(job, URL, E, { apply: true, runBy: "test", opts });
  const m = await check(URL, E, opts, S.totals) as J;
  deepStrictEqual([m["이은 모의고사"], m["항목마다"].모의], [{ 시험: 2, 점수_있는_시험: 2 }, { 같음: 33, 다름: 0 }]);
  deepStrictEqual(m["과목 종합점수(학생 × 과목)"], { 견준_줄: 33, 같음: 29, 다름: 4, 못_이은_학생의_줄: 3 }, "잇고 나면 손으로 친 두 줄과 빈 과제 두 줄만 다름");
  // 다시 넣어도 0줄 · 되돌리면 규칙도 빠짐 · 규칙 줄이 이미 있으면 넣지 않음
  ok(nothing((await load(job, URL, D, { apply: true, runBy: "test", opts }) as J).report));
  await undo(job, URL, true);
  strictEqual(await n("term_rules", `term_id = ${ta}`), 0);
  await sql`insert into class.rules (course_id, updated_by) values (${cid}, 'teacher@example.com')`;
  const rule = async () => { const v = await preview(job, URL, D, opts) as J; return [v.counts["기록 학기 평가 규칙"], v["평가 규칙"]]; };
  deepStrictEqual(await rule(), [{ "이미 있음": 1 }, "과정 규칙 줄이 있어 넣지 않음 — 넣으려던 값과 같음"]);
  await sql`update class.rules set weights = weights || '{"mock": 50}', note_penalty = 2 where course_id = ${cid}`;
  deepStrictEqual(await rule(), [{ "이미 있음(값이 다름 — 그대로 둠)": 1 }, "과정 규칙 줄이 있어 넣지 않음 — 넣으려던 값과 다름: 비중, 노트 감점"], "과정 규칙이 있으면 넣지 않고 다른 칸을 알림");
  await load(job, URL, D, { apply: true, runBy: "test", opts });
  strictEqual(await n("term_rules", `term_id = ${ta}`), 0);
  await sql`delete from class.rules where course_id = ${cid}`;
  await load(job, URL, D, { apply: true, runBy: "test", opts });
  deepStrictEqual(await rule(), [{ "이미 있음": 1 }, "이 학기 규칙 줄이 있어 넣지 않음 — 넣으려던 값과 같음"]);
  await sql`update class.term_rules set points = '{"abs": 7}' where term_id = ${ta}`;
  strictEqual((await rule())[1], "이 학기 규칙 줄이 있어 넣지 않음 — 넣으려던 값과 다름: 감점 · 가점");
  await sql`update class.term_rules set term_id = ${tb} where term_id = ${ta}`;
  strictEqual((await rule())[1], "다른 학기의 규칙 줄만 있어 넣지 않음 — 기록 학기는 기본 규칙으로 셈함");
});

T("이름만 맞는 학생(센터 · 반 · 수강 상태가 다름)은 막고, 골라야만 빼거나 넣음 · 다듬어 같아지는 이름은 늘 막음", async () => {
  await seed();
  const [c2] = await sql`insert into org.centers (workspace_id, name) values ('weiz', '넣기시험센터2') returning id`;
  await sql`update people.students set center_id = ${c2.id} where id = ${ids.get("가상하나")!}`;
  await sql`update class.enrollments set class_id = (select id from class.classes where course_id = ${cid} and name = 'W2반') where course_id = ${cid} and student_id = ${ids.get("가상두리")!}`;
  await sql`update class.enrollments set status = 'left' where course_id = ${cid} and student_id = ${ids.get("가상세찬")!}`;
  await sql`update class.enrollments set status = 'paused' where course_id = ${cid} and student_id = ${ids.get("나라하나")!}`;
  const MIS = ["가상하나", "가상두리", "가상세찬", "나라하나"], count = async (names: string[]) => Number((await sql`select count(*) as n from class.records where student_id in ${sql(names.map((x) => ids.get(x)!))}`)[0].n);
  const x = excel(), S = readRecordSheets(await readXlsx(x)), p = await look(x, null);
  deepStrictEqual(p.blocked, { "센터 글자가 다른 학생": 1, "지금 반이 엑셀 반과 다른 학생": 1, "그만두었거나 휴회인 학생": 2 });
  deepStrictEqual(p.match["엑셀 학생"], { 줄: 12, 찾음: 8, "못 찾음": 4 });
  strictEqual(p.match["사이트에만 있는 학생"], 0);
  deepStrictEqual(p.match["못 찾은 학생"].map((v: J) => `${v.반} ${v.까닭}`), ["P 그만두었거나 휴회", "P 센터 글자가 다름", "P 지금 반이 엑셀 반과 다름", "Q 그만두었거나 휴회"]);
  const g = glance(p, S.summary, S.rows);
  deepStrictEqual([g["막힌 까닭 수(0 이어야 함)"], g["엑셀 학생 수"], g["평균에서 뺀 복습(dropped)"], g["새 학기 자료의 담임 줄(homeroom)"]], [3, "12 = 찾음 8 + 못 찾음 4 (맞음)", "1차 6(평균 칸이 빈 줄 0) · 2차 0", 0]);
  ok(!JSON.stringify([p, g]).match(/가상하나|가상두리|가상세찬|나라하나/), "이름은 나오지 않음");
  await rejects(() => go(x, null), /센터 글자가 다른 학생/);
  strictEqual(await n("records", `updated_by = '${BY}'`), 0, "막히면 아무것도 넣지 않음");
  const skip = await look(x, null, { mismatch: "skip" });
  deepStrictEqual([skip.blocked, skip.match["센터 글자가 다른 학생"]], [{}, 1], "빼고 넣어도 수는 보임");
  await go(x, null, { mismatch: "skip" });
  strictEqual(await count(MIS), 0);
  ok(await count(["가상다솜"]) > 0);
  await go(x, null, { mismatch: "put" });
  for (const name of MIS) ok(await count([name]) > 0, "고르면 넣음");
  await undo(job, URL, true);
  // 다듬으면 같아지는 이름: 엑셀 두 줄이 한 학생으로 모이지 않게 막음(put 이어도)
  const same = await look(excel(undefined, { P: [...NAMES.P.slice(0, 5), "가상다솜2"], Q: NAMES.Q }), null, { mismatch: "put" });
  deepStrictEqual(same.blocked, { "다듬은 이름이 같은 엑셀 학생 줄": 2 });
  strictEqual(glance(same, null, [])["엑셀 학생 수"], "12 = 찾음 11 + 못 찾음 0 (맞지 않음)");
  const next = [{ name: "나라두리1", cls: "Q", center: "넣기시험센터1", to: "W1" }, { name: "나라두리2", cls: "Q", center: "넣기시험센터1", to: "W2" }];
  deepStrictEqual((await look(null, { next })).blocked, { "새 학기 자료에서 같은 학생이 겹친 줄": 2 });
});

T("센터 글자: 이름의 앞이나 뒤와 같으면 이음 · 여러 센터에 맞거나 한 글자면 막음 · 정말 다르면 막음", async () => {
  await seed();
  const TAIL = "센터 글자가 이름의 뒤쪽으로 맞은 학생", DIFF = "센터 글자가 다른 학생", MANY = "센터 글자가 한 글자이거나 여러 센터에 맞는 학생";
  const mk = async (name: string, kind = "current") => (await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', ${name}, ${kind}) returning id`)[0].id;
  const move = (names: string[], id: unknown) => sql`update people.students set center_id = ${id as string} where id in ${sql(names.map((v) => ids.get(v)!))}`;
  const see = async (cen: Record<string, string>) => { const p = await look(excel(undefined, NAMES, [], (v) => cen[v] ?? "넣기시험센터1"), null); return { p, why: p.match["못 찾은 학생"].map((v: J) => `${v.반} ${v.까닭}`), g: glance(p, null, []) }; };
  // 앞쪽 맞춤만: 전과 같음
  const front = await see({});
  deepStrictEqual([front.p.blocked, front.p.match[TAIL], front.g[TAIL], front.p.match["엑셀 학생"]["찾음"]], [{}, [], "0", 12]);
  // 뒤쪽 맞춤: 이어지고 짝과 수가 보임(이름 없음). 온전히 같은 이름은 뒤쪽으로 세지 않음
  await move(["가상하나", "나라두리"], await mk("넣기시험센터가온나래")); await move(["가상두리"], await mk("넣기시험센터다온"));
  const cen = { 가상하나: "나래", 나라두리: "나래", 가상두리: "넣기시험센터다온" }, back = await see(cen);
  deepStrictEqual([back.p.blocked, back.why, back.p.match["엑셀 학생"]["찾음"]], [{}, [], 12]);
  deepStrictEqual(back.p.match[TAIL], [{ 엑셀: "나래", 사이트: "넣기시험센터가온나래", 학생: 2 }]);
  strictEqual(back.g[TAIL], "2 (나래 → 넣기시험센터가온나래 2)");
  ok(!JSON.stringify([back.p, back.g]).match(/가상하나|나라두리/), "이름은 나오지 않음");
  // 정말 다른 센터 · 가운데 글자만 같은 것은 여전히 막힘
  const other = await see({ ...cen, 가상두리: "나래", 나라두리: "가온" });
  deepStrictEqual([other.p.blocked, other.why, other.p.match[MANY]], [{ [DIFF]: 2 }, ["P 센터 글자가 다름", "Q 센터 글자가 다름"], 0]);
  // 한 글자
  const short = await see({ ...cen, 가상하나: "래" });
  deepStrictEqual([short.p.blocked, short.why, short.p.match[MANY]], [{ [DIFF]: 1 }, ["P 센터 글자가 한 글자"], 1]);
  // 센터가 하나 더 맞으면 막힘(앞뒤 어느 쪽으로 맞아도, 과거 자료용 센터여도)
  await mk("넣기시험센터옛나래", "past");
  deepStrictEqual((await see(cen)).p.blocked, { [DIFF]: 2 });
  await sql`delete from org.centers where workspace_id = 'weiz' and name = '넣기시험센터옛나래'`;
  await mk("나래넣기시험센터");
  const two = await see(cen);
  deepStrictEqual([two.p.blocked, two.why, two.p.match[MANY], two.p.match[TAIL], two.g[TAIL]], [{ [DIFF]: 2 }, ["P 센터 글자가 여러 센터에 맞음", "Q 센터 글자가 여러 센터에 맞음"], 2, [], "0"]);
  await rejects(() => go(excel(undefined, NAMES, [], (v) => (cen as Record<string, string>)[v] ?? "넣기시험센터1"), null), /센터 글자가 다른 학생/);
  strictEqual(await n("records", `updated_by = '${BY}'`), 0, "막히면 아무것도 넣지 않음");
  await sql`delete from org.centers where workspace_id = 'weiz' and name = '나래넣기시험센터'`;
  await go(excel(undefined, NAMES, [], (v) => (cen as Record<string, string>)[v] ?? "넣기시험센터1"), null);
  ok(Number((await sql`select count(*) as n from class.records where student_id = ${ids.get("가상하나")!}`)[0].n) > 0, "뒤쪽으로 맞은 학생의 기록이 들어감");
});

T("엑셀에 센터 글자가 없으면 막고, 골라야만 빼거나 넣음 · 보관한 학생은 찾지 않음", async () => {
  await seed();
  const count = async (name: string) => Number((await sql`select count(*) as n from class.records where student_id = ${ids.get(name)!}`)[0].n);
  const x = excel(undefined, NAMES, ["가상하나", "나라두리"]), KEY = "엑셀에 센터 글자가 없어 견주지 못한 학생", p = await look(x, null);
  deepStrictEqual([p.blocked, p.match[KEY]], [{ [KEY]: 2 }, 2]);
  deepStrictEqual(p.match["못 찾은 학생"].map((v: J) => `${v.반} ${v.까닭}`), ["P 엑셀에 센터 글자가 없음", "Q 엑셀에 센터 글자가 없음"]);
  await rejects(() => go(x, null), /센터 글자가 없어/);
  await rejects(() => go(x, null, { mismatch: "put" }), /센터 글자가 없어/, "다른 옵션으로는 풀리지 않음");
  strictEqual(await n("records", `updated_by = '${BY}'`), 0, "막히면 아무것도 넣지 않음");
  await go(x, null, { no_center: "skip" });
  deepStrictEqual([await count("가상하나"), await count("나라두리"), await count("가상다솜") > 0], [0, 0, true]);
  await go(x, null, { no_center: "put" });
  ok(await count("가상하나") > 0 && await count("나라두리") > 0, "고르면 넣음");
  await undo(job, URL, true);
  // 센터가 없는 줄이 다른 까닭(그만둠)에도 걸리면 두 옵션을 모두 골라야 넣음
  await sql`update class.enrollments set status = 'left' where course_id = ${cid} and student_id = ${ids.get("가상하나")!}`;
  deepStrictEqual((await look(x, null, { no_center: "put" })).blocked, { "그만두었거나 휴회인 학생": 1 });
  strictEqual((await look(x, null, { no_center: "skip", mismatch: "put" })).match["엑셀 학생"]["못 찾음"], 2);
  await sql`update class.enrollments set status = 'active' where course_id = ${cid}`;
  // 보관한 학생: 찾지 않고 수만. 같은 이름의 보관하지 않은 수강생이 있으면 그 학생에게 이음
  await sql`update people.students set status = 'archived' where id in ${sql(["가상두리", "가상세찬"].map((v) => ids.get(v)!))}`;
  const [live] = await sql`insert into people.students (workspace_id, name, name_no, center_id, created_by) select 'weiz', '가상세찬', 1, center_id, 'test:class_import' from people.students where id = ${ids.get("가상다솜")!} returning id`;
  await sql`insert into class.enrollments (course_id, student_id, class_id) select ${cid}, ${live.id}, id from class.classes where course_id = ${cid} and name = 'W1반'`;
  const a = await look(excel(), null);
  deepStrictEqual([a.blocked, a.match["보관한 학생이라 찾기에서 뺀 학생"], a.match["엑셀 학생"]], [{}, 2, { 줄: 12, 찾음: 11, "못 찾음": 1 }]);
  deepStrictEqual(a.match["못 찾은 학생"].map((v: J) => v.까닭), ["보관한 학생"]);
  await go(excel(), null);
  deepStrictEqual([await count("가상두리"), await count("가상세찬")], [0, 0]);
  ok(Number((await sql`select count(*) as n from class.records where student_id = ${live.id}`)[0].n) > 0);
  ok(!JSON.stringify([p, a]).match(/가상하나|가상두리|가상세찬|나라두리/), "이름은 나오지 않음");
});

T("옮겨 온 횟수: 날짜 있는 지각 · 결석 · 미지참 · 태도 지적이 그 학기에 이미 있으면 막음 · 다시 돌리면 걸리지 않음", async () => {
  await seed();
  const KEY = "옮겨 온 횟수를 넣을 학생 가운데 날짜 있는 기록이 이미 있는 학생", TW = "두 번 셀 수 있는 학생";
  const put = async (name: string, week: string, v: Record<string, unknown>) => { const [c] = await sql`select s.id, c.class_id from class.sessions s join class.session_cells c on c.session_id = s.id join class.enrollments e on e.class_id = c.class_id and e.student_id = ${ids.get(name)!}
    where s.term_id = ${ta} and s.week_label = ${week} order by s.id limit 1`; await sql`insert into class.records ${sql({ session_id: c.id, class_id: c.class_id, student_id: ids.get(name)!, updated_by: "teacher@example.com", ...v })}`; };
  // 걸리지 않는 것: 출석 · 지적 0 · 과제만 · 옮겨 온 횟수가 없는 학생(셋째)
  await put("가상하나", "1주차", { att: "출석", beh: 0, book: false, hw: "A" });
  await put("가상세찬", "1주차", { att: "결석" });
  const x = excel();
  deepStrictEqual([(await look(x, null)).blocked, (await look(x, null))[TW]], [{}, { 학생: 0, "날짜 있는 기록 줄": 0 }]);
  // 결석 두 줄(가상하나) · 미지참(가상두리) · 태도 지적(가상여름) · 지각(나라하나)
  await put("가상하나", "2주차", { att: "결석" });
  await put("가상하나", "3주차", { att: "결석" });
  await put("가상두리", "1주차", { book: true });
  await put("가상여름", "1주차", { beh: 1 });
  await put("나라하나", "1주차", { att: "지각" });
  const p = await look(x, null);
  deepStrictEqual([p.blocked, p[TW]], [{ [KEY]: 4 }, { 학생: 4, "날짜 있는 기록 줄": 5 }]);
  await rejects(() => go(x, null), /날짜 있는 기록이 이미 있는 학생/);
  deepStrictEqual([await n("carried_counts", `term_id = ${ta}`), await n("records", `updated_by = '${BY}'`)], [0, 0], "막히면 아무것도 넣지 않음");
  const s = await go(x, null, { dated: "skip" });
  deepStrictEqual(s.counts["옮겨 온 횟수"], { 넣음: 6, "못 넣음": 12 }, "네 학생 × 세 과목만 뺌");
  ok(s.not_in.some((v: J) => v.무엇 === "옮겨 온 횟수" && v.까닭 === "그 학기에 날짜 있는 기록이 이미 있음" && v.줄 === 12));
  strictEqual((await look(x, null, { dated: "skip" }))[TW].학생, 4, "빼고 넣어도 수는 보임");
  strictEqual((await go(x, null, { dated: "put" })).counts["옮겨 온 횟수"]["넣음"], 12);
  // 넣은 뒤에 선생님이 날짜로 더 적어도, 다시 돌리면 넣을 횟수가 없어 걸리지 않음
  await put("나라여름", "1주차", { beh: 2 });
  const again = await go(x, null);
  ok(nothing(again));
  deepStrictEqual(again.counts["옮겨 온 횟수"], { "이미 있음": 18 });
});

T("미리 보기: 과정 · 학기 · DB 를 되읽음 · 준 날짜와 모의고사 메뉴 날짜가 다르면 알림 · 옵션 값 검사", async () => {
  await seed();
  await sql`update assess.assessments set date = '2026-11-08' where workspace_id = 'weiz' and school_year = 2099 and round = 1`;
  const p = await look(excel(), PLAN);
  strictEqual(p["어디에"].DB, (await sql`select current_database() as d`)[0].d);
  deepStrictEqual([p["어디에"].과정, p["어디에"]["기록 학기"], p["어디에"]["새 학기"]], [COURSE, { 이름: TA, 기간: "2026-08-01 ~ 2026-12-31", 회차: 24, "이미 있는 주간 기록 줄": 0 }, { 이름: TB, 기간: "2027-01-01 ~ 2027-07-31", 회차: 0, "이미 있는 주간 기록 줄": 0 }]);
  deepStrictEqual([p["준 날짜가 모의고사 메뉴와 다른 시험"], p["모의고사 메뉴에 날짜가 없는 시험"], p.blocked], [["1회: 준 날짜 2026-11-07 · 메뉴 2026-11-08"], 1, {}], "알리기만 하고 막지 않음");
  await sql`update assess.assessments set date = '2026-11-07' where workspace_id = 'weiz' and school_year = 2099 and round = 1`;
  deepStrictEqual((await look(excel(), null))["준 날짜가 모의고사 메뉴와 다른 시험"], []);
  strictEqual((await look(excel(), null, { record_term: "없는 학기" }))["어디에"]["기록 학기"], null);
  deepStrictEqual([placeOf("cli:abc"), placeOf("postgres://postgres.abcd:pa%40ss@pool.example.com:6543/postgres"), placeOf("postgres://u:pw@127.0.0.1/x"), placeOf("??")], ["cli:abc", "pool.example.com:6543/postgres (abcd)", "127.0.0.1:5432/x", "읽을 수 없는 주소"], "비밀번호는 나오지 않음");
  const base = ["--course=x", "--record-term=y", "--record-mocks=1:2099-1:2026-11-07"];
  for (const k of ["mismatch", "no-center", "dated"]) for (const v of ["", "=", "=yes"]) await rejects(() => prepare([...base, `--${k}${v}`]), new RegExp(`--${k} 는`));
  const o = (await prepare([...base, "--no-center=skip", "--dated=put"])).opts;
  deepStrictEqual([o.mismatch, o.no_center, o.dated], [undefined, "skip", "put"]);
});

T("빈칸만 있는 점수 칸 · 글자 점수 · 없는 날짜 · 이름 파일 자리", async () => {
  const one = async (r2: V, avg: V | null) => { const { rows, summary: s } = readRecordSheets(await readXlsx(excel((_c, sub, name, r) => { if (name === "가상하나" && sub === "대수") { r.r2 = r2; r.avg = avg ?? r.r1; } }))), k = rows.find((r) => r.t === "person" && r.name === "가상하나")!.k;
    return [rows.filter((r) => r.t === "rev" && r.p === k && r.subject === "대수").map((r) => r.state), s.odd, s.dropped[0] - 6, s.avg_blank]; };
  deepStrictEqual(await one("  ", null), [["응시"], 0, 0, 0], "빈칸은 0점이 아니라 빈 것");
  deepStrictEqual(await one("미응시", null), [["응시"], 1, 0, 0], "글자는 넣지 않고 셈");
  deepStrictEqual(await one("", " "), [["빼기"], 0, 1, 1], "평균이 비었고 1차만 있음 → 1차 빼기(따로 셈)");
  deepStrictEqual(await one("", "확인"), [["응시"], 1, 0, 0], "평균 칸이 글자면 빼지 않음");
  throws(() => mocksOpt("1:2099-1:2026-02-31"), /있는 날짜/);
  throws(() => readPlan({ sessions: [{ date: "2027-02-31", kind: "holiday" }] }), /회차 1번째/);
  throws(() => readPlan({ events: [{ date: "2027-02-29", title: "가상" }] }), /달력 1번째/);
  throws(() => readPlan({ mocks: [{ no: 1, school_year: 2099, round: 1, on_date: "2027-04-31" }] }), /모의고사 잇기 1번째/);
  strictEqual(readPlan({ events: [{ date: "2028-02-29", title: "가상" }] }).length, 1);
  const dir = whubTmp("names"), away = whubTmp("away");
  try {
    deepStrictEqual([namesOk(`${dir}/n.json`), namesOk(`${away}/n.json`, dir), namesOk(`${dir}/../n.json`), namesOk(`${dir}/../../n.json`), namesOk(`${whubTmpBase()}/whub-none-here/n.json`)], [true, false, false, false, false]);
  } finally { Deno.removeSync(dir); Deno.removeSync(away); }
});

T("주차마다 칸 수 대조: 넣은 뒤 다른 곳 없음 · 못 이은 학생은 따로 · 사이트에서 지우거나 더하면 그 주차만 다름 · 쓰지 않음", async () => {
  await seed();
  await sql`update people.students set name = '다른이름하나' where id = ${ids.get("가상여름")!}`; // 이을 수 없는 학생
  const x = excel(), D = toExtract(await rowsOf(x, null)), see = async () => await cells(URL, D, opts) as J;
  await go(x, null);
  const r = await see(), P = r["반 · 과목 · 주차마다"]["P반(W1반) 대수"];
  strictEqual(r["수가 다른 곳"], "없음");
  strictEqual(P["4주차"], "엑셀 과제 6(못 이은 학생 1) · 적극성 6(못 이은 학생 1) | 사이트 5줄: 과제 5 · 적극성 5 · 출결 0");
  strictEqual(P["1주차"], "엑셀 과제 0 · 적극성 0 | 사이트 0줄: 과제 0 · 적극성 0 · 출결 0");
  strictEqual(P["복습 1"], "엑셀 6(못 이은 학생 1) | 사이트 5");
  const before = await recs();
  await sql`update class.records r set hw = null from class.sessions s where s.id = r.session_id and s.term_id = ${ta} and s.week_label = '7주차' and r.student_id = ${ids.get("가상하나")!}`;
  deepStrictEqual([...(await see())["수가 다른 곳"]].sort(), ["P반(W1반) 기하 7주차", "P반(W1반) 대수 7주차", "P반(W1반) 조합 7주차"]);
  strictEqual((await recs()).length, before.length);
  ok(!JSON.stringify(await see()).match(/가상|나라/), "결과 글에 이름이 없음");
});

T("다음 반 · 담임만 넣기: 이름 · 센터 · 지금 반이 모두 맞는 학생만 · 센터나 지금 반이 비면 막고, 골라야만 그 학생을 빼고 넣음", async () => {
  await seed();
  type P = { name: string; cls: string; center: string };
  const all: P[] = Object.entries(NAMES).flatMap(([cls, ns]) => ns.map((name) => ({ name, cls, center: "넣기시험센터1" })));
  const plan = (L: P[]): PlanFile => ({ next: L.map((x) => ({ ...x, to: "W2" })), homeroom: L.map((x) => ({ ...x, staff: "강사가온" })) });
  const edit = (name: string, x: Partial<P>) => plan(all.map((p) => (p.name === name ? { ...p, ...x } : p)));
  const put = async () => (await sql`select st.name, np.class_id is not null as nx, e.homeroom_staff_id is not null as hm from class.enrollments e join people.students st on st.id = e.student_id
    left join class.next_places np on np.student_id = e.student_id and np.term_id = ${tb} where e.course_id = ${cid} and (np.student_id is not null or e.homeroom_staff_id is not null) order by 1`) as J[];
  deepStrictEqual((await look(null, plan(all))).blocked, {});
  for (const [why, p, block] of [
    ["센터가 빔", edit("가상세찬", { center: "" }), { "엑셀에 센터 글자가 없어 견주지 못한 학생": 1 }], ["센터가 다름", edit("가상세찬", { center: "다른센터" }), { "센터 글자가 다른 학생": 1 }],
    ["지금 반이 빔", edit("가상세찬", { cls: "" }), { "지금 반이 엑셀 반과 다른 학생": 1 }], ["지금 반이 다름", edit("가상세찬", { cls: "Q" }), { "지금 반이 엑셀 반과 다른 학생": 1 }]] as [string, PlanFile, J][]) {
    deepStrictEqual((await look(null, p)).blocked, block, why);
    await rejects(go(null, p), /아무것도 넣지 않았습니다/, why);
    strictEqual((await put()).length, 0, why);
  }
  const before = await sql`select student_id, class_id, status from class.enrollments where course_id = ${cid} order by 1`;
  const r = await go(null, edit("가상세찬", { center: "" }), { mismatch: "skip", no_center: "skip" });
  deepStrictEqual([r.counts["새학기 예정"], r.counts["담임"]], [{ 넣음: 11, "못 넣음": 1 }, { 넣음: 11, "못 넣음": 1 }]);
  const got = await put();
  ok(got.length === 11 && got.every((x) => x.nx && x.hm) && !got.some((x) => x.name === "가상세찬"), "견주지 못한 학생만 빠짐");
  deepStrictEqual([...await sql`select student_id, class_id, status from class.enrollments where course_id = ${cid} order by 1`], [...before], "지금 반 · 수강 상태는 그대로");
  ok(nothing(await go(null, edit("가상세찬", { center: "" }), { mismatch: "skip", no_center: "skip" })));
});

T("강사 이름 견주기: T · 직함 · 띄어쓰기를 떼고 찾음 · 비슷한 이름이 있으면 만들지 않고 전부 막음 · 새 줄은 이름 · 과목만", async () => {
  deepStrictEqual(["가온솔T", "가온솔 선생님", "가온솔 팀장님", " 가 온 솔 부원장", "가온솔(국어)", "가님", "나원장"].map(tnm), ["가온솔", "가온솔", "가온솔", "가온솔", "가온솔국어", "가님", "나원장"]);
  await seed();
  const plan = (...staff: string[]): PlanFile => ({ slots: [{ weekday: 6, start: "10:00", end: "11:30", cells: staff.map((s, i) => ({ class: `W${i + 1}`, subject: ["대수", "생명"][i], staff: s })) }] });
  const names = async () => (await sql`select name, email, center_id, subjects, active, phone, memo from org.staff where workspace_id = 'weiz' and name like any(${["가온솔%", "다온%", "강사가온"]}) order by name`).map((r) => ({ ...r }));
  const set = async (...ns: [string, boolean][]) => { await sql`delete from org.staff where workspace_id = 'weiz' and name like any(${["%온솔%", "%온슬%", "%온들%", "%온빛%"]})`; for (const [n, a] of ns) await sql`insert into org.staff (workspace_id, name, active) values ('weiz', ${n}, ${a})`; };
  const W = "강사 목록의 사람과 헷갈리는 선생님", add = { add_staff: true };
  // 같은 사람: 목록의 이름에 T · 직함이 붙어 있어도 새로 만들지 않는다
  for (const n of ["가온솔T", "가온솔 팀장", "가온솔 선생님"]) {
    await set([n, true]);
    const p = await look(null, plan("가온솔", "다온빛T"), add);
    deepStrictEqual([p.blocked, p.match["강사"]], [{}, { 찾음: 1, "목록에 없음": 1, 여럿: 0, 모두: 2, "새로 만듦": 1, "목록의 사람과 헷갈림": 0 }], n);
  }
  // 헷갈림: 한 이름이 다른 이름에 들어 있음 · 한 글자만 다름 · 그만둔 줄 · 같은 이름 여럿 → 전부 막음(add_staff 가 아니면 만들지 않으므로 막지 않음)
  for (const [why, ns] of [["들어 있음", [["온솔", true]]], ["성이 붙음", [["국어 가온솔", true]]], ["한 글자 다름", [["가온슬", true]]], ["그만둔 줄", [["가온솔", false]]], ["여럿", [["가온솔T", true], ["가온솔 강사", true]]]] as [string, [string, boolean][]][]) {
    await set(...ns);
    const p = await look(null, plan("가온솔", "다온빛"), add), before = await names();
    deepStrictEqual([p.blocked[W], p.match["강사"]["목록의 사람과 헷갈림"], p.match["강사"]["새로 만듦"]], [1, 1, 1], why);
    ok(!JSON.stringify(p).match(/가온|다온/), "결과 글에 이름이 없음");
    await rejects(go(null, plan("가온솔", "다온빛"), add), /헷갈리는 선생님/, why);
    deepStrictEqual([await names(), await n("slots", `term_id = ${tb}`)], [before, 0], "아무것도 넣지 않음");
    strictEqual((await look(null, plan("가온솔", "다온빛"))).blocked[W], undefined);
  }
  // 다른 사람: 두 글자 이상 다르면 새로 만든다. 새 줄은 이름 · 과목만(센터 · 계정 · 전화 없음)
  await set(["가온들메", true]);
  const r = await go(null, plan("가온솔", "다온빛 선생님"), add);
  deepStrictEqual([r.match["강사"]["새로 만듦"], r.made.staff.length, r.match["강사 없이 넣는 칸"]], [2, 2, 0]);
  deepStrictEqual((await names()).filter((x) => x.name !== "강사가온" && x.name !== "가온들메"), [["가온솔", "대수"], ["다온빛", "생명과학"]].map(([name, s]) => ({ name, email: null, center_id: null, subjects: [s], active: true, phone: "", memo: "" })));
  ok(nothing(await go(null, plan("가온솔", "다온빛 선생님"), add)));
  strictEqual((await names()).length, 3, "다시 돌려도 더 만들지 않음");
  await set();
});

T("강사 줄 만들기(옵션, 계정에는 잇지 않음) · 되돌리기: 사람이 고친 것은 남김 · 실서버 막기", async () => {
  await seed();
  const p = await look(excel(), PLAN, { add_staff: true }), r = await go(excel(), PLAN, { add_staff: true });
  deepStrictEqual(r.counts, p.counts, "만들 강사의 담임도 미리 보기와 같은 수");
  strictEqual(r.counts["담임"]["넣음"], 2);
  strictEqual(r.made.staff.length, 1);
  strictEqual(r.match["강사 없이 넣는 칸"], 0);
  strictEqual((await sql`select email from org.staff where workspace_id = 'weiz' and name = '강사없음'`)[0].email, null);
  // 사람이 고친 것: 기록 한 줄 · 회차 한 줄 · 수업 계획서
  await sql`update class.records set hw = 'A', ver = ver + 1, updated_by = 'teacher@example.com' where (session_id, student_id) in (select session_id, student_id from class.records where updated_by = ${BY} limit 1)`;
  await sql`update class.sessions set note = '고침', ver = ver + 1, updated_by = 'teacher@example.com' where term_id = ${tb} and on_date = '2027-01-10'`;
  await sql`update class.syllabus set goal = '고침', updated_by = 'teacher@example.com' where term_id = ${tb}`;
  const total = await n("records", `updated_by = '${BY}'`), dry = await undo(job, URL, false) as J;
  strictEqual(await n("records", `updated_by = '${BY}'`), total, "시험 실행은 바뀌는 것 없음");
  deepStrictEqual(await undo(job, URL, true), dry);
  strictEqual(dry["뺀 것"]["주간 기록"], total);
  strictEqual(dry["뺀 것"]["옮겨 온 횟수"], 18);
  deepStrictEqual([await n("records", "updated_by = 'teacher@example.com'"), await n("sessions", `term_id = ${tb}`), await n("syllabus", `term_id = ${tb}`), await n("term_mocks", `term_id = ${ta}`), await n("review_scores", `term_id = ${ta}`), await n("slots", `term_id = ${tb}`), await n("next_places", `term_id = ${tb}`)], [1, 1, 1, 0, 0, 0, 0]);
  strictEqual(await n("enrollments", `course_id = ${cid} and homeroom_staff_id is not null`), 0);
  strictEqual(await n("sessions", `term_id = ${ta}`), 24, "원래 있던 시간표는 그대로");
  ok(await n("weeks", `term_id = ${tb}`) >= 1, "사람이 고친 회차가 쓰는 주차는 남김");
  throws(() => assertLiveOk(job, "postgres://x@db.example.com/postgres", ["--apply"]), /confirm-prod/);
  await clean();
});
