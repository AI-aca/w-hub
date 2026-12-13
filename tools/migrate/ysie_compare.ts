// 옛 외고·국제고 → W-HUB 옮긴 뒤 전수 대조(7-C). sci_compare.ts 와 같은 방식: 원본 쪽은 옮기기 작업(jobs/ysie.ts)이 원본에서 뽑은 자료 그대로(derive 포함),
// W-HUB 쪽은 옮긴 DB 를 읽기 전용으로 읽어 줄마다 비교한다(한 줄도 빠짐없이).
//   ① 학생: 별칭('ysie' id:<번호>) · 새 학생(이름·학교·센터·연락처, 작업공간 B) · 등록 줄('foreign'·학년도·끝냄) · 입시 칸(담당 선생님·학급·합불·상태·메모·잠금) · 지원학교 · 옛 링크(9~15자)
//   ② 자소서 저장 이력(학교·라벨·글 sha256·쓴 사람·시각) · ③ 피드백·AI 결과(체크리스트 JSON 글 그대로)·첨삭·답 첨삭(0-based 위치)
//   ④ 예상질문(종류마다 질문·기준판)·학생 답 · ⑤ 생기부 글자 · 채점 결과(160점 칸 — 근거 JSON 을 W-HUB 계산으로 다시 계산한 값과 같아야 함)
//   ⑥ 학교별 문항·문자 문구(작업공간 B 키)·지시문(작업공간 B) · ⑦ 공통과제·답·공통면접질문·학교 표시·모의면접 날짜·칸(학생)·학교
//   차이는 유형별 건수로만(이름·글 없음, 예시는 옛 번호 앞 8자리만). 넣지 않은 줄(확인 필요·범위 밖·고아·모양 깨짐)과 사람이 고친 것(따라잡기 부딪힘)은 notes.
// 사용: deno run -A tools/migrate/ysie_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { sha256 } from "./lib.ts";
import type { ExtractResult } from "./lib.ts";
import { assertDifferent, assertWhub, explain, extract, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";
import job, { BY, REF, SMS_KEY_B, WS_B } from "./jobs/ysie.ts";
import { PROMPT_MAP } from "./jobs/ysie_src.ts";
import { basisOf, resultOf, statusOf } from "./jobs/ysie_derive.ts";
import { ms } from "./sci_compare.ts";

// deno-lint-ignore no-explicit-any
type J = any;
export interface YsieCompare {
  students: number; essays: number; feedback: number; ai: number; annotations: number; iv_annotations: number; interviews: number; answers: number; record_files: number; diags: number;
  assignments: number; assignment_answers: number; common_questions: number; flags: number; mock_days: number; mock_slots: number; mock_schools: number; values: number;
  diffs: Record<string, number>; notes: Record<string, number>; examples: string[];
}
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const fp = async (t: string | null | undefined) => (t == null ? null : [await sha256(t), [...t].length]);
const yearOf = (v: unknown) => { const m = String(v ?? "").match(/20\d{2}/); return m ? Number(m[0]) : null; };

export async function compareYsie(sql: postgres.Sql | postgres.TransactionSql, data: ExtractResult): Promise<YsieCompare> {
  const rows = data.rows as J[], of = (t: string) => rows.filter((r) => r.t === t);
  const res: YsieCompare = { students: 0, essays: 0, feedback: 0, ai: 0, annotations: 0, iv_annotations: 0, interviews: 0, answers: 0, record_files: 0, diags: 0,
    assignments: 0, assignment_answers: 0, common_questions: 0, flags: 0, mock_days: 0, mock_slots: 0, mock_schools: 0, values: 0, diffs: {}, notes: {}, examples: [] };
  const note = (t: string) => { res.notes[t] = (res.notes[t] ?? 0) + 1; };
  const bad = (where: string, t: string) => { res.diffs[t] = (res.diffs[t] ?? 0) + 1; if (res.examples.length < 30) res.examples.push(`${where} ${t}`); };
  const chk = (where: string, t: string, a: unknown, b: unknown) => { res.values++; if (!same(a, b)) bad(where, t); };
  const [lr] = await sql`select detail->'report'->'catchup' as c from core.migration_runs where detail->>'job' = 'ysie' and result = 'ok' order by id desc limit 1`;
  const held = new Set<string>([...(lr?.c?.conflicts ?? []), ...(lr?.c?.gone_whub ?? [])]);
  const isHeld = (k: string) => { if (!held.has(k)) return false; note("부딪힘(사람이 고친 줄·칸 — 덮지 않음)"); return true; };

  // ① 학생
  const al = new Map((await sql`select source_key, student_id::text as sid from people.student_aliases where source = 'ysie'`).map((r) => [r.source_key as string, r.sid as string]));
  const sidOf = new Map<string, string>(), tidOf = new Map<string, number>();
  for (const s of of("student")) {
    const sid = al.get("id:" + s.id), w = `학생 ${String(s.id).slice(0, 8)}`;
    if (!sid) { note("넣지 않은 학생(확인 필요·범위 밖)"); continue; }
    res.students++; sidOf.set(s.id, sid);
    for (const k of [s.id, s.link]) if (k) sidOf.set(k, sid);
    const y = yearOf(s.year_raw);
    const [p] = await sql`select s.workspace_id, s.name, s.school_name, s.student_phone, s.parent_phone, s.created_by, c.name as center, coalesce(c.aliases, '{}') as ca
      from people.students s left join org.centers c on c.id = s.center_id where s.id = ${sid}`;
    chk(w, "작업공간", p.workspace_id, WS_B);
    if (p.created_by === BY) {
      chk(w, "새 학생 이름", p.name, s.name); chk(w, "새 학생 학교", p.school_name, s.school); chk(w, "새 학생 연락처", [p.student_phone, p.parent_phone], [s.phone, s.parent]);
      res.values++; if (s.center && !(p.center === s.center || (p.ca as string[]).includes(s.center))) bad(w, "새 학생 센터");
    }
    const [t] = await sql`select t.id::int as id, t.status, t.created_by, p.updated_by as pu, p.is_reference, p.teacher_name, p.class_group, p.result_1st, p.result_2nd,
        p.result_final, p.essay_status, p.student_memo, p.essay_teacher_lock, p.essay_lock_note
      from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.student_id = ${sid} and t.track = 'foreign' and t.school_year = ${y}`;
    if (!t) { bad(w, "등록 줄 없음"); continue; }
    tidOf.set(s.id, t.id);
    if (t.created_by === BY) chk(w, "등록 줄 끝냄", t.status, s.hidden || new Date(`${y}-03-01T00:00:00+09:00`).getTime() <= Date.now() ? "done" : "active");
    else note("이미 있던 등록 줄에 이음");
    if (t.pu !== BY) note("입시 칸은 사람이 만든·고친 것(칸마다 대조)");
    const pf: [string, string, unknown, unknown][] = [["is_reference", "입시 칸 참고용", t.is_reference, s.ref], ["teacher_name", "담당 선생님", t.teacher_name, s.teacher],
      ["class_group", "학급", t.class_group, s.cls], ["result_1st", "서류 1단계", t.result_1st, resultOf(s.r1)], ["result_2nd", "2차", t.result_2nd, resultOf(s.r2)],
      ["result_final", "최종", t.result_final, resultOf(s.rf)], ["student_memo", "학생 메모", t.student_memo, s.smemo],
      ["lock", "잠금", [t.essay_teacher_lock, t.essay_lock_note], [s.lock, s.lock_note]], ["essay_status", "자소서 상태", t.essay_status, statusOf(s.status)]];
    for (const [f, label, a, b] of pf) if (!isHeld(`pf:${s.id}:${f}`)) chk(w, label, a, b);
    if (s.target && !isHeld(`pf:${s.id}:target`)) {
      res.values++;
      if (!(await sql`select 1 from admission.targets where track_id = ${t.id} and school_name = ${s.target}`).length) bad(w, "지원 학교");
    } else if (!s.target) note("지원학교 미정");
    if (s.link_ok) { res.values++; const o = al.get(s.link); if (o !== sid) o ? note("옛 링크 값이 다른 학생 것") : bad(w, "옛 링크 별칭 없음"); if (s.link9) note("9자 옛 링크"); }
    else if (s.link) note("옛 링크 모양 다름(옮기지 않음 — 새 링크를 보냄)");
  }
  const tidByLink = (l: string) => { const sid = sidOf.get(l); if (!sid) return undefined; for (const s of of("student")) if (sidOf.get(s.id) === sid && tidOf.has(s.id)) return tidOf.get(s.id); };

  // ② 자소서 이력(옛 줄마다 마지막 판)
  const es = new Map((await sql`select distinct on (split_part(legacy_key, '@', 1)) split_part(legacy_key, '@', 1) as k, track_id::int as tid, school_name, question_label, content, writer,
      to_jsonb(saved_at) as at from admission.essays where legacy_key like ${REF.ps + "%"} order by split_part(legacy_key, '@', 1), id desc`).map((r) => [r.k as string, r]));
  for (const r of of("ps")) {
    const e = es.get(REF.ps + r.id), w = `자소서 ${String(r.id).slice(0, 8)}`;
    if (!e) { note("넣지 않은 자소서 줄(고아·범위 밖·모양)"); continue; }
    if (isHeld(`ps:${r.id}`)) continue;
    res.essays++;
    chk(w, "자소서 칸", [e.tid, e.school_name, e.question_label, e.writer, ms(e.at)], [tidByLink(r.link), r.v, r.q, r.writer, ms(r.at)]);
    chk(w, "자소서 글", await fp(e.content), await fp(r.content));
  }
  // ③ 피드백·AI·첨삭·답 첨삭
  for (const r of of("fb")) {
    const tid = tidByLink(r.link), w = `피드백 ${String(r.id).slice(0, 8)}`;
    if (!tid) { note("넣지 않은 피드백(고아·범위 밖)"); continue; }
    if (isHeld(`fb:${r.id}`)) continue;
    const [e] = await sql`select feedback, to_jsonb(updated_at) as at from admission.essay_feedback where track_id = ${tid} and school_name = ${r.v} and question_label = ${r.q}`;
    if (!e) { bad(w, "피드백 없음"); continue; }
    res.feedback++; chk(w, "피드백", [await fp(e.feedback), ms(e.at)], [await fp(r.feedback), ms(r.at)]);
  }
  const byKey = async (tbl: string, ref: string) => new Map((await sql.unsafe(`select x.*, to_jsonb(x)->'created_at' as cat from admission.${tbl} x where x.legacy_key like $1`, [ref + "%"]))
    .map((r) => [String(r.legacy_key), r]));
  const ais = await byKey("ai_results", REF.ai);
  for (const r of of("ai")) {
    const e = ais.get(REF.ai + r.id), w = `AI ${String(r.id).slice(0, 8)}`;
    if (!e) { note("넣지 않은 AI 결과(모양·고아)"); continue; }
    res.ai++; chk(w, "AI 결과", [e.kind, e.school_name, e.question_label, ms(e.cat)], [r.kind, r.school, r.label, ms(r.at)]); chk(w, "AI 결과 글(원문)", await fp(e.body), await fp(r.body));
  }
  const anns = await byKey("annotations", REF.ann);
  for (const r of of("ann")) {
    const e = anns.get(REF.ann + r.id), w = `첨삭 ${String(r.id).slice(0, 8)}`;
    if (!e) { note("넣지 않은 첨삭(고아·모양)"); continue; }
    if (isHeld(`ann:${r.id}`)) continue;
    res.annotations++; chk(w, "첨삭", [e.school_name, e.question_label, e.quote, e.occurrence, e.color, e.memo], [r.v, r.q, r.quote, Number(r.occ), r.color, r.memo]);
  }
  const ivs = await byKey("interview_annotations", REF.ivn);
  for (const r of of("ivn")) {
    const e = ivs.get(REF.ivn + r.id), w = `답 첨삭 ${String(r.id).slice(0, 8)}`;
    if (!e) { note("넣지 않은 답 첨삭"); continue; }
    if (isHeld(`ivn:${r.id}`)) continue;
    res.iv_annotations++;
    chk(w, "답 첨삭", [e.workspace_id, e.kind, e.question_title, e.quote, e.occurrence, e.color, e.memo], [WS_B, r.kind, r.title, r.quote, Number(r.occ), r.color, r.memo]);
  }
  // ④ 예상질문·답
  for (const r of of("iq")) {
    const tid = tidByLink(r.link), w = `예상질문 ${String(r.id).slice(0, 8)}`, okey = of("student").find((x) => x.link === r.link || x.id === r.link)?.id;
    if (!tid) { note("넣지 않은 예상질문"); continue; }
    for (const [kind, qs] of [["ps", r.ps], ["record", r.rec]] as const) {
      if (!qs || isHeld(`iq:${okey}:${kind}`)) continue;
      const [i] = await sql`select questions_json, base_version, created_by from admission.interviews where track_id = ${tid} and kind = ${kind}`;
      if (!i) { bad(w, "예상질문 없음"); continue; }
      if (i.created_by !== BY) { note("사람이 다시 만든 예상질문"); continue; }
      res.interviews++; chk(w, "예상질문", [i.questions_json, i.base_version], [qs, (kind === "ps" ? r.ps_base : r.rec_base) || (kind === "ps" ? "자소서 최신버전" : "생기부 분석 기준")]);
    }
    for (const a of r.answers ?? []) {
      if (isHeld(`ia:${okey}:${a.kind}:${await md5(a.title)}`)) continue;
      const [x] = await sql`select answer from admission.interview_answers where track_id = ${tid} and kind = ${a.kind} and question_title = ${a.title}`;
      res.answers++; chk(w, "학생 답", x?.answer, a.answer);
    }
  }
  // ⑤ 생기부 글자 · 채점 결과(다시 계산)
  const recs = await byKey("record_files", REF.rec), diags = await byKey("diagnoses", REF.basis);
  for (const s of of("student")) {
    const f = recs.get(REF.rec + s.id);
    if (!f) continue;
    res.record_files++;
    const p = of("parsed").filter((x) => x.link === s.link || x.link === s.id).sort((a, b) => (ms(b.at) ?? 0) - (ms(a.at) ?? 0) || (b.id > a.id ? 1 : -1))[0];
    if (!isHeld(`parsed:${s.id}`)) chk(`생기부 ${String(s.id).slice(0, 8)}`, "생기부 글자", await fp(f.parsed_text), await fp(p?.content ?? null));
  }
  for (const r of of("basis")) {
    const g = diags.get(REF.basis + r.id), w = `채점 ${String(r.id).slice(0, 8)}`;
    if (!g) { note("넣지 않은 채점(고아·범위 밖)"); continue; }
    if (isHeld(`basis:${r.id}`)) continue;
    res.diags++;
    const b = basisOf(r.details_raw, r.total_raw);
    chk(w, "채점 160점 칸", [g.engine, g.total === null ? null : Number(g.total), g.tb_string, g.alert], ["foreign", b.total, b.tb_string, b.alert]);
    chk(w, "채점 근거·보고서", [g.extracted_json, await fp(g.report_md)], [b.details, await fp(r.report)]);
    if (b.score_differs) note("옛 표시 글과 다시 계산한 160점이 다름(목록 score_differs)");
  }
  // ⑥ 설정
  const set = (k: string) => of("set").find((x) => x.key === k && !x.dup && !x.tie);
  const sms = set("sms_notice");
  if (sms) {
    const [v] = await sql`select value from core.settings where key = ${SMS_KEY_B}`;
    res.values++; if (!v) bad("설정", "문자 문구(작업공간 B 키) 없음"); else if (v.value !== sms.value) note("문자 문구가 이미 있어 덮지 않음");
  }
  for (const [o, n] of Object.entries(PROMPT_MAP)) {
    const r = set(o);
    if (!r || !r.value) continue;
    const [p] = await sql`select content, created_by from ai.prompts where workspace_id = ${WS_B} and area = 'admission' and key = ${n} order by version desc limit 1`;
    res.values++; if (!p) bad("설정", "지시문 없음"); else if (p.created_by !== BY) note("지시문을 사람이 새로 넣음"); else if (p.content !== r.value) bad("설정", "지시문 글");
  }
  const sc = set("schools");
  for (const s of sc?.schools ?? []) {
    const [e] = await sql`select id from admission.essay_schools where workspace_id = ${WS_B} and school_name = ${s.name} and coalesce(school_year, 0) = ${s.year ?? 0}`;
    res.values++; if (!e) bad("설정", "학교별 문항 없음");
  }
  // ⑦ 새 표
  for (const a of set("common_assignments")?.asg ?? []) {
    const [e] = await sql`select content, sort from admission.assignments where workspace_id = ${WS_B} and school_year = ${a.year} and label = ${a.label}`;
    if (!e) { bad("공통과제", "공통과제 없음"); continue; }
    if (isHeld(`asg:${a.year}:${await md5(a.label)}`)) continue;
    res.assignments++; chk(`공통과제 ${a.year}`, "공통과제", [e.content, e.sort], [a.content, a.sort]);
  }
  for (const r of of("asga")) {
    const s = of("student").find((x) => x.link === r.link), tid = s ? tidOf.get(s.id) : undefined, w = `공통과제 답 ${String(r.id).slice(0, 8)}`;
    if (!tid || (s && r.year !== yearOf(s.year_raw)) || r.ans_long) { note("넣지 않은 공통과제 답(고아·범위 밖·학년도 다름·길이)"); continue; }
    if (r.ans_single) note("옛 단일 글 답(첫 과제의 답으로)");
    for (const a of r.answers) {
      if (isHeld(`asga:${r.id}:${await md5(a.label)}`)) continue;
      const [x] = await sql`select answer from admission.assignment_answers where track_id = ${tid} and label = ${a.label}`;
      res.assignment_answers++; chk(w, "공통과제 답", x?.answer, a.answer);
    }
  }
  const okYear = (r: J) => !r.bad;
  const ciqs = await byKey("common_interview_questions", REF.ciq);
  for (const r of of("ciq").filter(okYear)) {
    const e = ciqs.get(REF.ciq + r.id);
    if (!e) { note("넣지 않은 공통면접질문(범위 밖)"); continue; }
    if (isHeld(`ciq:${r.id}`)) continue;
    res.common_questions++; chk(`공통면접질문 ${String(r.id).slice(0, 8)}`, "공통면접질문", [e.workspace_id, e.school_year, e.school_name, e.sort_order, e.question], [WS_B, r.year, r.school, Number(r.sort), r.question]);
  }
  for (const [t, tbl, col, label] of [["cif", "common_interview_flags", "exclude_common", "학교 표시"], ["mss", "mock_interview_schools", "actual_date", "모의면접 학교"]] as const) {
    for (const r of of(t).filter(okYear)) {
      const [e] = await sql.unsafe(`select ${col} as v from admission.${tbl} where workspace_id = $1 and school_year = $2 and school_name = $3`, [WS_B, r.year, r.school]);
      if (!e) { note(`넣지 않은 ${label}(범위 밖)`); continue; }
      if (isHeld(`${t}:${r.id}`)) continue;
      if (t === "cif") res.flags++; else res.mock_schools++;
      chk(`${label} ${String(r.id).slice(0, 8)}`, label, String(e.v), String(r.val));
    }
  }
  const days = await byKey("mock_interview_days", REF.mid);
  for (const r of of("mid").filter(okYear)) {
    const e = days.get(REF.mid + r.id);
    if (!e) { note("넣지 않은 모의면접 날짜(범위 밖)"); continue; }
    if (isHeld(`mid:${r.id}`)) continue;
    res.mock_days++;
    chk(`모의면접 날짜 ${String(r.id).slice(0, 8)}`, "모의면접 날짜", [e.workspace_id, e.school_year, e.category, e.start_time, e.end_time, e.slot_minutes, e.breaks, e.interviewers],
      [WS_B, r.year, r.category, r.start_time, r.end_time, Number(r.slot_minutes), r.breaks, r.interviewers]);
  }
  const slots = await byKey("mock_interview_slots", REF.mis);
  for (const r of of("mis")) {
    const e = slots.get(REF.mis + r.id);
    if (!e) { note("넣지 않은 모의면접 칸(고아·날짜 없음·모양·같은 칸)"); continue; }
    if (isHeld(`mis:${r.id}`)) continue;
    res.mock_slots++;
    const d = days.get(REF.mid + r.day_id);
    chk(`모의면접 칸 ${String(r.id).slice(0, 8)}`, "모의면접 칸", [String(e.day_id), e.slot_time, e.interviewer, String(e.student_id), e.round],
      [String(d?.id), r.slot_time, r.interviewer, sidOf.get(r.link), Number(r.round)]);
  }
  for (const r of of("sq")) note(`옛 문항 표(대응 표 없음 — 옮기지 않음) ${r.t}`);
  return res;
}
const md5 = async (s: string) => {
  const { createHash } = await import("node:crypto");
  return createHash("md5").update(s, "utf8").digest("hex");
};

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tgt || !src) { console.log("사용: deno run -A tools/migrate/ysie_compare.ts --source=… --target=…   (또는 SOURCE_DB_URL·TARGET_DB_URL)"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  try { assertDifferent(src, tgt); } catch (e) { fail(e); }
  const data = await extract(job, src).catch(fail);
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const r = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await compareYsie(tx, data);
    }).catch(fail);
    console.log(JSON.stringify(r, null, 1));
    if (Object.keys(r.diffs).length) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
