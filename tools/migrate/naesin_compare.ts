// 옛 내신(문항 분석·학생 성적) → W-HUB 옮긴 뒤 전수 대조(문서 46·47 방식, 53번 19절).
//   원본 쪽: 옮기기 작업이 원본에서 뽑은 자료(naesin_papers·naesin_results extract 결과) 그대로 + 원본 wnaesin 계산 함수
//            (tests/server/wnaesin/calc_original.js — 원본 줄을 손대지 않고 떼어 온 것: rStat·rBand·rValid·maskName·f1·rHonorData)
//   W-HUB 쪽: 옮긴 DB 를 읽기 전용으로 읽어 서버·화면과 같은 계산 파일(lib/naesin_calc.ts: stat·band·honorGroups·maskName·f1)로 다시 계산
//   비교: ① 센터 표시 이름·학교(이름·학교급·사용·순서)·과목(형식·사용·순서)·선택 목록 ② 시험마다 열쇠·작성자·총평·비고·옛 저장자·문항 하나하나의 10칸·
//         문항 지문(sha256) ③ 직전 저장본 ④ 성적 줄마다 시험 단위·학교·학년·상세 과목·점수·성취도·등급·상태·담당자·비고·옛 입력자·삭제 표시·
//         학생(명부 학생 이름·번호 또는 보존용 이름·번호)·같은 옛 키는 같은 학생 ⑤ 변경 기록 ⑥ 시험 단위·학교·학년별 요약(응시·평균·만점·90점 이상·최고·최저)·
//         점수 범위 분포·우수자 명단(90점·만점, 이름 가림) — 원본 함수와 W-HUB 계산 파일.
//   새 사이트에서 사람이 바꾼 것은 차이가 아니라 notes 에 센다: 고쳐서 건너뛴 시험·성적 단위(값을 견주지 않음), 이름을 바꾼 학교·학생, 확인 목록에 답해 이은 줄.
//   차이는 유형별 건수로만 낸다(이름은 내지 않음, 예시는 옛 번호·회차만).
// 사용: deno run -A tools/migrate/naesin_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import * as O0 from "../../tests/server/wnaesin/calc_original.js";
import { origRound } from "../../tests/server/wnaesin/tie.ts";
import * as W from "../../supabase/functions/api/lib/naesin_calc.ts";
import { parseExtract, sha256 } from "./lib.ts";
import { assertDifferent, assertWhub, explain, extract, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";
import { type CenterHit, matchCenters, oneCenter } from "./centers.ts";
import { LOGS } from "./removed.ts";
import papersJob, { BY, UNMEMO, YONSEI_REGIONS } from "./jobs/naesin_papers.ts";
import resultsJob from "./jobs/naesin_results.ts";

// deno-lint-ignore no-explicit-any
const O: any = O0; // 원본은 타입 없는 JS
// deno-lint-ignore no-explicit-any
type J = any;

export interface CompareResult {
  exams: number; questions: number; backups: number; results: number; logs: number; values: number;
  diffs: Record<string, number>;
  /** 일부러 다른 것(차이 아님): W-HUB 에서 이미 정한 표시 이름, 옮기기 전부터 있던 학교의 사용·순서 */
  notes: Record<string, number>;
  /** 차이 예: 옛 번호·회차·유형만(이름 없음) */
  examples: string[];
}
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const wsOf = (region: string) => (YONSEI_REGIONS.includes(region) ? "yonsei" : "weiz");

export async function compareAll(sql: postgres.Sql | postgres.TransactionSql, papersRaw: unknown, resultsRaw: unknown): Promise<CompareResult> {
  const P = parseExtract(papersRaw), R = parseExtract(resultsRaw);
  const res: CompareResult = { exams: 0, questions: 0, backups: 0, results: 0, logs: 0, values: 0, diffs: {}, notes: {}, examples: [] };
  const note = (type: string) => { res.notes[type] = (res.notes[type] ?? 0) + 1; };
  const bad = (where: string, type: string) => {
    res.diffs[type] = (res.diffs[type] ?? 0) + 1;
    if (res.examples.length < 30) res.examples.push(`${where} ${type}`);
  };
  const chk = (where: string, type: string, a: unknown, b: unknown) => { res.values++; if (!same(a, b)) bad(where, type); };

  // 센터: 옛 글자 → W-HUB 센터(옮기기와 같은 DB 함수 org.center_match(0021), 지금 운영 센터 한 곳일 때만 — 과거 자료용만 맞거나 둘 이상이면 없음)
  const regions = [...(P.rows as J[]), ...(R.rows as J[])].map((x) => x.region).filter((x): x is string => typeof x === "string");
  const centers = await matchCenters(sql, regions.map((r): [string, string] => [wsOf(r), r]));
  const centerOf = (region: string): CenterHit | null => oneCenter(centers.get(`${wsOf(region)}|${region}`), true);
  const regionOfCenter = new Map<number, string>();
  const rows = P.rows as J[];
  for (const r of rows.filter((x) => x.t === "region")) {
    const c = centerOf(r.region);
    if (!c) { bad(`센터 ${r.region}`, "센터 없음"); continue; }
    regionOfCenter.set(c.id, r.region);
    if (r.cn && c.display_name !== r.cn && c.display_name !== "") note("표시 이름은 W-HUB 에서 이미 정한 것");
    else if (r.cn) chk(`센터 ${r.region}`, "학원 표시 이름", c.display_name, r.cn);
  }
  // 학교·과목·선택 목록
  const schools = await sql`select id::int as id, workspace_id as ws, center_id::int as center_id, name, level, active, sort from org.schools` as unknown as J[];
  const schoolBy = new Map(schools.map((s) => [`${s.center_id}|${s.name}`, s]));
  // 옮기기가 남긴 표(옛 학교 번호 → W-HUB 번호)가 먼저 — W-HUB 에서 이름을 바꿨어도 같은 학교(jobs/naesin_papers.ts SCHOOL_FIND 와 같은 차례)
  const schoolById = new Map(schools.map((s) => [s.id, s]));
  const [mapRow] = await sql`select detail->'report'->'school_map' as m from core.migration_runs where result = 'ok' and detail->>'job' = 'naesin_papers'
                             and jsonb_typeof(detail->'report'->'school_map') = 'object' order by id desc limit 1`;
  const schoolMap = (mapRow?.m ?? {}) as Record<string, number>;
  const made = new Set((await sql`select jsonb_array_elements_text(detail->'report'->'new_school_ids')::int as id from core.migration_runs where result = 'ok' and detail->>'job' = 'naesin_papers'`).map((x) => x.id as number));
  // 새 사이트에서 삭제한 학교(removed.ts SCHOOL_REMOVED 와 같은 규칙): 옛 시험 · 저장본 · 성적이 쓰지 않는 것만
  const cut = await sql`select workspace_id as ws, detail->>'center_id' as c, detail->>'name' as name from core.audit_log where action = ${LOGS.school}` as unknown as J[];
  const cutSchool = (s: J, c: J) => !s.scored && !rows.some((x) => (x.t === "exam" || x.t === "backup") && x.school === s.id)
    && cut.some((l) => l.ws === wsOf(s.region) && l.c === String(c.id) && (l.name === s.name
      || (schoolMap[s.id] && !schoolById.has(Number(schoolMap[s.id])) && !rows.some((x) => x.t === "school" && x.region === s.region && x.name === l.name))));
  const oldSchool = new Map<number, J>();
  for (const s of rows.filter((x) => x.t === "school")) {
    const c = centerOf(s.region), m = schoolById.get(Number(schoolMap[s.id])), w = c && (m?.center_id === c.id ? m : schoolBy.get(`${c.id}|${s.name}`));
    oldSchool.set(s.id, { ...s, w });
    if (!w && c && cutSchool(s, c)) { note("새 사이트에서 삭제한 학교(다시 만들지 않음)"); continue; }
    if (!w) { bad(`학교 #${s.id}`, "학교 없음"); continue; }
    chk(`학교 #${s.id}`, "학교급", w.level, s.level);
    if (w.name !== s.name) note("학교 이름이 옛 사이트와 다름(같은 학교로 이어짐)");
    if (!made.has(w.id)) { note("옮기기 전부터 있던 학교(사용·순서는 W-HUB 것)"); continue; }
    chk(`학교 #${s.id}`, "학교 사용", w.active, s.active); chk(`학교 #${s.id}`, "학교 순서", w.sort, s.sort);
  }
  // 새 사이트에서 지운 것(removed.ts 와 같은 규칙): 과목을 지운 센터 · 사람이 저장한 선택 목록
  const gone = new Set((await sql`select action, workspace_id as ws, detail as d from core.audit_log where (action = ${LOGS.subject} and detail->>'delete' = 'true') or action = ${LOGS.codes}` as unknown as J[])
    .map((l) => (l.action === LOGS.subject ? `center|${l.d.center_id}` : `${l.ws}|${l.d.kind}|${l.d.subject}|${l.d.level}`)));
  const usedSubject = new Set(rows.filter((x) => x.t === "exam").map((x) => `${x.region}|${x.subject}`));
  const subjects = await sql`select center_id::int as center_id, name, layout, sort, active from exam_analysis.subjects` as unknown as J[];
  for (const s of rows.filter((x) => x.t === "subject")) {
    const c = centerOf(s.region), w = c && subjects.find((x) => x.center_id === c.id && x.name === s.name);
    if (!w && c && gone.has(`center|${c.id}`) && !usedSubject.has(`${s.region}|${s.name}`)) { note("새 사이트에서 지운 과목(다시 넣지 않음)"); continue; }
    if (!w) { bad(`과목 ${s.region}`, "과목 없음"); continue; }
    chk(`과목 ${s.region}`, "과목 형식", w.layout, s.layout); chk(`과목 ${s.region}`, "과목 사용", w.active, s.active); chk(`과목 ${s.region}`, "과목 순서", w.sort, s.sort);
  }
  const codes = new Set((await sql`select workspace_id, kind, subject, level, name, sort from exam_analysis.codes`).map((c) => `${c.workspace_id}|${c.kind}|${c.subject}|${c.level}|${c.name}`));
  for (const c of rows.filter((x) => x.t === "code")) {
    const k = `${wsOf(c.region)}|${c.kind}|${c.subject}|${c.level}`;
    res.values++;
    if (!codes.has(`${k}|${c.name}`)) { if (gone.has(k)) note("새 사이트에서 다시 저장한 선택 목록에 없는 줄(다시 넣지 않음)"); else bad(`선택 목록 ${c.region}`, "목록 줄 없음"); }
  }

  // 시험·문항
  const papers = await sql`select id::int as id, workspace_id as ws, school_id::int as school_id, school_year, subject, grade, semester, period, author, comment, memo,
                                  legacy_by, legacy_ref, updated_at, ver, updated_by from exam_analysis.papers where legacy_ref like 'naesin.exams:%'` as unknown as J[];
  const byRef = new Map(papers.map((p) => [`${p.ws}|${p.legacy_ref}`, p]));
  const qs = await sql`select q.paper_id::int as paper_id, q.seq, q.no, q.form, q.source, q.qtype, q.unit, q.difficulty, q.variant, ${sql.unsafe(UNMEMO("q", "p"))} as content, q.note
                       from exam_analysis.paper_questions q join exam_analysis.papers p on p.id = q.paper_id where p.legacy_ref like 'naesin.exams:%' order by q.paper_id, q.seq` as unknown as J[];
  const qBy = new Map<number, J[]>();
  for (const q of qs) (qBy.get(q.paper_id) ?? qBy.set(q.paper_id, []).get(q.paper_id)!).push([q.seq, q.no, q.form, q.source, q.qtype, q.unit, q.difficulty, q.variant, q.content, q.note]);
  const backups = await sql`select school_id::int as school_id, school_year, subject, grade, semester, period, data, backup_by from exam_analysis.paper_backups` as unknown as J[];
  const backupOf = (b: J) => backups.find((x) => x.school_id === oldSchool.get(b.school)?.w?.id && x.school_year === b.year && x.subject === b.subject && x.grade === b.grade && x.semester === b.semester && x.period === b.term);
  for (const e of rows.filter((x) => x.t === "exam")) {
    const where = `시험 ${e.ref}`;
    const p = byRef.get(`${wsOf(e.region)}|${e.ref}`);
    if (!p && (backupOf(e)?.backup_by ?? BY) !== BY) { note("새 사이트에서 지운 시험(다시 넣지 않음)"); continue; }
    if (!p) { bad(where, "시험 없음"); continue; }
    if (p.updated_by !== BY) { note("새 사이트에서 고쳐 건너뛴 시험"); continue; }
    res.exams++;
    chk(where, "학교", p.school_id, oldSchool.get(e.school)?.w?.id);
    chk(where, "시험 열쇠", [p.school_year, p.subject, p.grade, p.semester, p.period], [e.year, e.subject, e.grade, e.semester, e.term]);
    chk(where, "작성자·총평·비고", [p.author, p.comment, p.memo], [e.author, e.comment, e.memo]);
    chk(where, "옛 저장자", p.legacy_by, e.by);
    chk(where, "저장 시각", new Date(p.updated_at).getTime(), new Date(e.at).getTime());
    const wq = qBy.get(p.id) ?? [];
    chk(where, "문항 수", wq.length, e.q.length);
    for (let i = 0; i < e.q.length; i++) { res.questions++; chk(`${where} 문항 ${i + 1}`, "문항 칸", wq[i], e.q[i]); }
    chk(where, "문항 지문", await sha256(JSON.stringify(wq)), await sha256(JSON.stringify(e.q)));
  }
  for (const b of rows.filter((x) => x.t === "backup")) {
    const w = backupOf(b);
    const where = `직전 저장본 ${b.year}-${b.semester} ${b.term} ${b.grade}학년`;
    if (!w) { bad(where, "저장본 없음"); continue; }
    if (w.backup_by !== BY) { note("새 사이트에서 새로 저장된 직전 저장본"); continue; }
    res.backups++;
    chk(where, "저장본 내용", w.data, b.data);
  }

  // 성적 줄
  const atts = await sql`
    select t.id::int as id, t.legacy_ref, a.legacy_ref as unit_ref, a.center_id::int as center_id, a.school_year, a.semester, a.period, a.subject, a.workspace_id as ws,
           t.school_id::int as school_id, sc.name as school_name, sc.level as school_level, t.school_name_at, t.grade_at, t.detail_subject, t.score::float8 as score,
           t.achievement, t.rank_grade, t.status, t.teacher_name, t.memo, t.legacy_created_by, t.legacy_updated_by, t.deleted_at is not null as deleted, t.source,
           t.student_id::text as sid, s.name as sname, s.name_no, s.ver as sver, t.assessment_id::int as aid, t.updated_by, t.taker_name, t.taker_no, t.created_at, t.updated_at
    from assess.attempts t join assess.assessments a on a.id = t.assessment_id left join org.schools sc on sc.id = t.school_id left join people.students s on s.id = t.student_id
    where t.kind = 'naesin' and t.legacy_ref like 'naesin.results:%'
    order by t.legacy_ref collate "C"` as unknown as J[]; // 옛 줄과 같은 차례(우수자 명단은 점수·학교·이름이 모두 같으면 들어온 차례 — 양쪽 정렬 식이 같음)
  // 사람이 남긴 변경 기록: 학생만 이은 줄(linked), 다른 칸까지 고친 단위(edited — 옮기기가 건너뛴 단위, jobs/naesin_results.ts 의 clean 과 같은 규칙)
  const human = await sql`select l.assessment_id::int as aid, l.attempt_id::int as id, l.field, l.before->>'id' as was, l.after->>'id' as became from assess.attempt_log l join assess.assessments a on a.id = l.assessment_id
                           where a.kind = 'naesin' and l.email <> ${BY}` as unknown as J[];
  const linked = new Set(human.filter((l) => l.field === "student_id").map((l) => l.id)), touched = new Set(human.map((l) => l.id));
  // 사람이 한 학생에서 다른 학생으로 줄을 옮긴 두 학생: 남은 줄만으로는 명부 칸(입학연도·학교)을 다시 셈할 수 없다
  const movedStu = new Set(human.filter((l) => l.field === "student_id" && l.was && l.became).flatMap((l) => [l.was, l.became]));
  const linkedStu = new Set(atts.filter((t) => t.sid && linked.has(t.id)).map((t) => t.sid));
  const added = await sql`select distinct t.assessment_id::int as aid from assess.attempts t where t.kind = 'naesin' and t.source <> 'legacy'`;
  const edited = new Set<number>([...human.filter((l) => l.field !== "student_id").map((l) => l.aid), ...added.map((x) => x.aid),
    ...atts.filter((t) => t.updated_by !== BY && !touched.has(t.id)).map((t) => t.aid)]);
  const skipUnits = new Set<string>(atts.filter((t) => edited.has(t.aid)).map((t) => t.unit_ref.slice("naesin.results:".length)));
  for (const _ of skipUnits) note("새 사이트에서 고쳐 건너뛴 성적 단위");
  const unitOf = (r: J) => `${r.region}|${r.year}|${r.semester}|${r.term}|${r.subject}`;
  const attBy = new Map(atts.map((t) => [t.legacy_ref, t]));
  const keyStudent = new Map<string, Set<string>>(), handKeys = new Set<string>();
  const rrows = (R.rows as J[]).filter((x) => x.t === "r");
  for (const r of rrows) {
    const where = `성적 ${r.id}`;
    if (skipUnits.has(unitOf(r))) continue;
    const t = attBy.get(`naesin.results:${r.id}`);
    if (!t) { bad(where, "성적 줄 없음"); continue; }
    res.results++;
    const c = centerOf(r.region);
    chk(where, "시험 단위", [t.ws, t.center_id, t.school_year, t.semester, t.period, t.subject], [wsOf(r.region), c?.id, r.year, r.semester, r.term, r.subject]);
    const w = oldSchool.get(r.school)?.w;
    chk(where, "학교", [t.school_id, t.school_level, t.school_name_at], [w?.id, r.level, r.sname]);
    t.school_name = r.sname; // 아래 요약·명단은 같은 학교로 이어진 것을 확인한 뒤 옛 이름으로 견준다
    chk(where, "학년", t.grade_at, `${r.level}${r.grade}`);
    chk(where, "상세 과목", t.detail_subject, r.detail);
    chk(where, "점수", t.score, r.score === null ? null : Number(r.score));
    chk(where, "성취도·등급", [t.achievement, t.rank_grade], [r.ach, r.rank]);
    chk(where, "상태", t.status, r.status);
    chk(where, "담당자", t.teacher_name, r.teacher);
    chk(where, "비고", t.memo, r.memo);
    chk(where, "옛 입력자", [t.legacy_created_by, t.legacy_updated_by], [r.cb, r.ub]);
    chk(where, "삭제 표시", t.deleted, !!r.deleted);
    chk(where, "옛 시각", [new Date(t.created_at).getTime(), new Date(t.updated_at).getTime()], [new Date(r.ca).getTime(), new Date(r.ua).getTime()]);
    chk(where, "출처", t.source, "legacy");
    const byHand = t.sid && (linked.has(t.id) || linkedStu.has(t.sid)); // 답한 묶음에 따라온 새 줄도
    if (byHand) note("새 사이트에서 사람이 학생을 이은 줄");
    else if (t.sid && t.sver > 1 && (t.sname !== r.name || t.name_no !== r.no)) note("새 사이트에서 이름·번호를 고친 학생의 줄");
    else chk(where, "학생(이름·번호)", t.sid ? [t.sname, t.name_no] : [t.taker_name, t.taker_no], [r.name, r.no]);
    if (t.sid) t.sname = r.name;
    if (t.sid) chk(where, "명부 학생 줄의 보존용 칸 비움", [t.taker_name, t.taker_no], ["", 0]);
    const k = [r.region, r.school, r.name, r.no, r.entry].join("|");
    if (byHand) { handKeys.add(k); continue; }
    (keyStudent.get(k) ?? keyStudent.set(k, new Set()).get(k)!).add(t.sid ?? "keep");
  }
  for (const [k, v] of keyStudent) {
    if (handKeys.has(k) && v.size > 1 && v.delete("keep")) note("사람이 학생을 일부만 바꿔 누구 것인지 정하지 못한 옛 학생(보존용 줄)");
    res.values++; if (v.size !== 1) bad("옛 학생 키", "같은 옛 키가 여러 학생으로 갈림");
  }
  // 이 작업이 새로 만든 학생(검수 PR #30): 센터·입학연도(중1 입학 = 중 +1, 고 −2)·학교(가장 최근 시험의 학교)를 그 학생의 옛 줄로 다시 계산해 비교
  const madeRows = new Map<string, J[]>();
  for (const r of rrows) { const t = attBy.get(`naesin.results:${r.id}`); if (t?.sid) (madeRows.get(t.sid) ?? madeRows.set(t.sid, []).get(t.sid)!).push(r); }
  const studs = await sql`select id::text as id, workspace_id as ws, center_id::int as center_id, name, name_no, entry_year, school_name, ver, created_at, created_by = ${BY} as made
                          from people.students where status = 'active'` as unknown as J[];
  const ord = (r: J) => r.year * 100 + r.semester * 10 + (r.term === "기말" ? 1 : 0);
  for (const s of studs.filter((x) => x.made)) {
    const rows = madeRows.get(s.id) ?? [];
    if (!rows.length) continue; // 이 작업 밖에서 만든 줄 없는 학생은 대조 대상 아님
    const where = `새 학생 ${s.id}`;
    chk(where, "새 학생 센터", [s.ws, s.center_id], [wsOf(rows[0].region), centerOf(rows[0].region)?.id]);
    if (movedStu.has(s.id)) { note("새 사이트에서 성적 줄을 주고받은 학생(명부의 입학연도·학교는 견주지 않음)"); continue; }
    const gs = [...new Set(rows.map((r) => (r.level === "고" ? r.entry - 2 : r.entry + 1)))];
    chk(where, "새 학생 입학연도", s.entry_year, gs.length === 1 ? gs[0] : null);
    const last = [...rows].sort((a, b) => ord(b) - ord(a))[0];
    // 옮긴 뒤 옛 사이트에서 학교가 바뀐 학생: 이미 이어진 학생의 명부 칸은 옮기기가 고치지 않는다 — 옛 줄의 학교 가운데 하나면 알리기만
    if (s.school_name !== last.sname && rows.some((r) => r.sname === s.school_name)) note("명부의 학교가 가장 최근 시험의 학교와 다름(명부는 고치지 않음)");
    else if (s.school_name !== last.sname && s.ver > 1) note("새 사이트에서 학교를 고친 학생");
    else chk(where, "새 학생 학교", s.school_name, last.sname);
  }
  // 같은 센터·이름 중복: 새 학생이 기존 학생(이 작업이 만들지 않은 학생)과 같은 센터·이름이면 차이(번호가 달라도 — 확인 목록으로 가야 함),
  // 같은 센터·이름·번호가 둘이면 차이. 새 학생끼리 번호만 다른 것은 옛 사이트도 다른 사람이라 차이가 아님(개수만 notes)
  const oldNos = new Set(rrows.map((r) => `${wsOf(r.region)}|${centerOf(r.region)?.id}|${r.name}|${r.no}`));
  const byName = new Map<string, J[]>();
  for (const s of studs) { const k = `${s.ws}|${s.center_id}|${s.name}`; (byName.get(k) ?? byName.set(k, []).get(k)!).push(s); }
  for (const [k, all] of byName) {
    if (!all.some((s) => s.made)) continue;
    // 옮긴 뒤 새 사이트에서 사람이 만든 학생(확인 목록에 '다른 사람'으로 답함 등)은 옮기기 잘못이 아니다 — 도구가 만들 때 이미 있던 학생만 견준다
    const list = all.filter((s) => s.made || all.some((m) => m.made && new Date(m.created_at) >= new Date(s.created_at)));
    res.values++;
    // 기존 학생의 번호를 쓰는 옛 사람이 옛 자료에 따로 있으면 그 학생은 그 사람(옛 사이트도 번호로 다른 사람) — 차이 아님
    if (list.some((s) => !s.made && !oldNos.has(`${k}|${s.name_no}`))) bad(`같은 센터·이름 ${k.split("|").slice(0, 2).join("|")}`, "기존 학생과 같은 센터·이름인 새 학생");
    if (new Set(list.map((s) => s.name_no)).size !== list.length) bad(`같은 센터·이름 ${k.split("|").slice(0, 2).join("|")}`, "같은 센터·이름·번호 학생 둘 이상");
    else if (list.length > 1) note("새 학생끼리 같은 센터·이름(번호가 다름 — 옛 자료도 다른 사람)");
  }
  // 변경 기록
  const logs = await sql`select l.attempt_id::int as attempt_id, t.legacy_ref, l.field, l.before, l.after, l.at, l.legacy_by, l.action, l.email
                         from assess.attempt_log l join assess.attempts t on t.id = l.attempt_id where t.legacy_ref like 'naesin.results:%' and l.legacy_by <> ''` as unknown as J[];
  for (const l of (R.rows as J[]).filter((x) => x.t === "log")) {
    const where = `변경 기록 #${l.id}`;
    const old = rrows.find((r) => r.id === l.rid);
    if (old && skipUnits.has(unitOf(old))) continue;
    const w = logs.find((x) => x.legacy_ref === `naesin.results:${l.rid}` && new Date(x.at).getTime() === new Date(l.at).getTime());
    if (!w) { bad(where, "기록 없음"); continue; }
    res.logs++;
    // 빈 글자는 점수 칸에서만 '없음'이 된다(다른 칸은 빈 글자 그대로 옮김)
    const val = (v: unknown) => (v === null ? null : l.field !== "score" ? v : v === "" ? null : /^\d{1,3}(\.\d+)?$/.test(String(v)) ? Number(v) : v);
    chk(where, "칸·이전·이후", [w.field, w.before === null ? null : Number.isFinite(Number(w.before)) && l.field === "score" ? Number(w.before) : w.before,
      w.after === null ? null : Number.isFinite(Number(w.after)) && l.field === "score" ? Number(w.after) : w.after],
      [({ teacher: "teacher_name", detail: "detail_subject", student_name: "student_id", school_name: "school_id", grade: "grade_at" } as Record<string, string>)[l.field] ?? l.field, val(l.before), val(l.after)]);
    chk(where, "입력자 글자", w.legacy_by, l.by);
  }

  // 요약·점수 범위·우수자: 원본 함수(옛 줄) ↔ W-HUB 계산 파일(옮긴 줄)
  const live = rrows.filter((r) => !r.deleted);
  const units = new Map<string, J[]>();
  for (const r of live) (units.get(unitOf(r)) ?? units.set(unitOf(r), []).get(unitOf(r))!).push(r);
  const wUnits = new Map<string, J[]>();
  for (const t of atts.filter((x) => !x.deleted)) {
    const k = `${t.unit_ref.slice("naesin.results:".length)}`;
    (wUnits.get(k) ?? wUnits.set(k, []).get(k)!).push(t);
  }
  const fmt = (s: J) => [s.n, s.all, s.avg == null ? "-" : String(origRound(s.avg)) /* .x5 평균만 손셈처럼(일부러 다름 C-05) */, s.full, s.p90, s.max, s.min];
  const fmtW = (s: W.Stat) => [s.n, s.all, W.f1(s.avg), s.full, s.p90, s.max, s.min];
  for (const [k, list] of units) {
    if (skipUnits.has(k)) continue;
    const wl = wUnits.get(k) ?? [];
    const where = `시험 단위 ${k.split("|").slice(1).join("-")}`;
    const orow = list.map((r) => ({ ...r, score: r.score === null ? null : Number(r.score), student_name: r.name, school_name: r.sname }));
    const wrow = wl.map((t) => ({ score: t.score, status: t.status, semester: t.semester, period: t.period, level: t.grade_at[0], grade: Number(t.grade_at[1]),
      school_name: t.school_name, name: t.sid ? t.sname : t.taker_name }));
    chk(where, "요약(응시·평균·만점·90점 이상·최고·최저)", fmtW(W.stat(wrow)), fmt(O.rStat(orow)));
    const bands = (a: string[]) => Object.fromEntries(["만점", "90점대", "80점대", "70점대", "70점 미만", ""].map((b) => [b, a.filter((x) => x === b).length]));
    chk(where, "점수 범위 분포", bands(wrow.filter((r) => W.isValid(r)).map((r) => W.band(r.score))), bands(orow.filter((r) => O.rValid(r)).map((r) => O.rBand(r.score))));
    const sg = new Map<string, [J[], J[]]>();
    for (const r of orow) (sg.get(`${r.sname}|${r.level}${r.grade}`) ?? sg.set(`${r.sname}|${r.level}${r.grade}`, [[], []]).get(`${r.sname}|${r.level}${r.grade}`)!)[0].push(r);
    for (const r of wrow) (sg.get(`${r.school_name}|${r.level}${r.grade}`) ?? sg.set(`${r.school_name}|${r.level}${r.grade}`, [[], []]).get(`${r.school_name}|${r.level}${r.grade}`)!)[1].push(r);
    for (const [, [a, b]] of sg) chk(where, "학교·학년별 요약", fmtW(W.stat(b)), fmt(O.rStat(a)));
    const [, , sem, term] = k.split("|");
    for (const cut of [90, 100]) {
      O.R.yearRows = orow; O.R.sem = Number(sem); O.R.term = term; O.HO.cut = cut; O.HO.groups = { 중1: true, 중2: true, 중3: true, 고등: true };
      const og = (O.rHonorData() as [string, J[]][]).map(([g, v]) => [g, v.map((r) => [r.level === "고" ? `${r.school_name} ${r.grade}학년` : r.school_name, O.maskName(r.student_name), O.f1(Number(r.score))])]);
      const wg = W.honorGroups(wrow, Number(sem), term, cut, { 중1: true, 중2: true, 중3: true, 고등: true })
        .map(([g, v]) => [g, v.map((r) => [r.level === "고" ? `${r.school_name} ${r.grade}학년` : r.school_name, W.maskName(r.name), W.f1(Number(r.score))])]);
      chk(where, `우수자 명단(${cut === 100 ? "만점" : "90점"})`, wg, og);
    }
  }
  return res;
}

if (import.meta.main) {
  // 원본: --source=cli:<ref>(supabase CLI 읽기 전용 질의) · SOURCE_DB_URL. 대상: --target=cli:<ref>(임시 로그인 역할) · TARGET_DB_URL.
  // 읽기만 한다(대상도 읽기 전용 트랜잭션). 출력은 개수·유형만.
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tgt || !src) { console.log("사용: deno run -A tools/migrate/naesin_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL)"); Deno.exit(2); }
  try { assertDifferent(src, tgt); } catch (e) { console.error("멈춤:", explain(e)); Deno.exit(1); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  const pRaw = await extract(papersJob, src).catch(fail), rRaw = await extract(resultsJob, src).catch(fail);
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const r = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await compareAll(tx, pRaw, rRaw);
    }).catch(fail);
    console.log(JSON.stringify(r, null, 1));
    if (Object.keys(r.diffs).length) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
