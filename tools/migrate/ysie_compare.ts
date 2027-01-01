// 옛 외고·국제고 → W-HUB 옮긴 뒤 전수 대조(7-C). sci_compare.ts 와 같은 방식: 원본 쪽은 옮기기 작업(jobs/ysie.ts)이 원본에서 뽑은 자료 그대로(derive 포함),
// W-HUB 쪽은 옮긴 DB 를 읽기 전용으로 읽어 줄마다 비교한다(한 줄도 빠짐없이).
//   ① 학생: 별칭('ysie' id:<번호>) · 새 학생(이름·학교·센터·연락처, 작업공간 B) · 등록 줄('foreign'·학년도·끝냄) · 입시 칸(담당 선생님·학급·합불·상태·메모·잠금) · 지원학교 · 옛 링크(9~15자)
//   ② 자소서 저장 이력(학교·라벨·글 sha256·쓴 사람·시각) · ③ 피드백·AI 결과(체크리스트 JSON 글 그대로)·첨삭·답 첨삭(0-based 위치)
//   ④ 예상질문(종류마다 질문·기준판)·학생 답 · ⑤ 생기부 파일(위치·이름·크기·학생)·글자 · 채점 결과(160점 칸 — 근거 JSON 을 W-HUB 계산으로 다시 계산한 값과 같아야 함)
//     · 입학요강 파일 줄(작업공간 B·종류 guide·학교·이름·크기·위치 — 7-C-2. 파일 내용은 record_files_copy.ts --job=ysie 가 크기·sha256 으로 대조)
//   ⑥ 학교별 문항(공백 포함·문항·세부 항목)·문자 문구(작업공간 B 키)·지시문(작업공간 B) · ⑦ 공통과제·답·공통면접질문·학교 표시·모의면접 날짜·칸(학생)·학교
//   차이는 유형별 건수로만(이름·글 없음, 예시는 옛 번호 앞 8자리만). 넣지 않은 줄(확인 필요·범위 밖·고아·모양 깨짐)과 사람이 고친 것(따라잡기 부딪힘)은 notes.
//   넣었어야 할 줄(옮기기 RES 와 같은 규칙으로 고른 줄 — 학생이 옮겨졌고 모양이 맞고 옮긴 학년도 안)이 W-HUB 에 없으면 차이(…없음).
//   옮긴 학년도 = 성공한 옮기기 실행 기록(core.migration_runs)의 --school-years 를 모두 합친 것.
// 사용: deno run -A tools/migrate/ysie_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL)
import { deepStrictEqual } from "node:assert";
import { purgedKeys } from "./purged.ts";
import { essayRemoved } from "./removed.ts";
import postgres from "postgres";
import { sha256 } from "./lib.ts";
import type { ExtractResult } from "./lib.ts";
import { assertDifferent, assertWhub, explain, extract, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";
import job, { BY, REF, SMS_KEY_B, WS_B } from "./jobs/ysie.ts";
import { PROMPT_MAP } from "./jobs/ysie_src.ts";
import { basisOf, OLD_MAT_BUCKET, resultOf, statusOf } from "./jobs/ysie_derive.ts";
import { latestBy, ms } from "./sci_compare.ts";

// deno-lint-ignore no-explicit-any
type J = any;
export interface YsieCompare {
  students: number; essays: number; feedback: number; ai: number; annotations: number; iv_annotations: number; interviews: number; answers: number; record_files: number; diags: number;
  schools: number; materials: number; assignments: number; assignment_answers: number; common_questions: number; flags: number; mock_days: number; mock_slots: number; mock_schools: number; values: number;
  diffs: Record<string, number>; notes: Record<string, number>; examples: string[];
}
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const fp = async (t: string | null | undefined) => (t == null ? null : [await sha256(t), [...t].length]);
const yearOf = (v: unknown) => { const m = String(v ?? "").match(/20\d{2}/); return m ? Number(m[0]) : null; };
const clen = (s: unknown) => [...String(s ?? "")].length;
const COLORS = ["red", "green", "blue"];
const quoteOk = (r: J) => COLORS.includes(r.color) && clen(r.quote) >= 1 && clen(r.quote) <= 5000 && clen(r.memo) <= 2000 && /^[0-9]{1,9}$/.test(String(r.occ));

export async function compareYsie(sql: postgres.Sql | postgres.TransactionSql, data: ExtractResult): Promise<YsieCompare> {
  const rows = data.rows as J[], of = (t: string) => rows.filter((r) => r.t === t);
  const res: YsieCompare = { students: 0, essays: 0, feedback: 0, ai: 0, annotations: 0, iv_annotations: 0, interviews: 0, answers: 0, record_files: 0, diags: 0, schools: 0, materials: 0,
    assignments: 0, assignment_answers: 0, common_questions: 0, flags: 0, mock_days: 0, mock_slots: 0, mock_schools: 0, values: 0, diffs: {}, notes: {}, examples: [] };
  const note = (t: string) => { res.notes[t] = (res.notes[t] ?? 0) + 1; };
  const bad = (where: string, t: string) => { res.diffs[t] = (res.diffs[t] ?? 0) + 1; if (res.examples.length < 30) res.examples.push(`${where} ${t}`); };
  const chk = (where: string, t: string, a: unknown, b: unknown) => { res.values++; if (!same(a, b)) bad(where, t); };
  /** 넣었어야 할 줄(ok)이 W-HUB 에 없으면 차이, 아니면 넣지 않은 줄(목록) */
  const gone = (ok: unknown, w: string, what: string, why: string) => { if (ok) bad(w, `${what} 없음`); else note(`넣지 않은 ${what}(${why})`); };
  const [lr] = await sql`select detail->'report'->'catchup' as c from core.migration_runs where detail->>'job' = 'ysie' and result = 'ok' order by id desc limit 1`;
  const held = new Set<string>([...(lr?.c?.conflicts ?? []), ...(lr?.c?.gone_whub ?? [])]);
  const isHeld = (k: string) => { if (!held.has(k)) return false; note("부딪힘(사람이 고친 줄·칸 — 덮지 않음)"); return true; };
  const years = new Set<number>((await sql`select detail->'opts'->'school_years' as y from core.migration_runs where detail->>'job' = 'ysie' and result = 'ok'`)
    .flatMap((r) => (Array.isArray(r.y) ? r.y.map(Number) : [])));
  const inRange = (y: unknown) => typeof y === "number" && years.has(y);

  // ① 학생
  const al = new Map((await sql`select source_key, student_id::text as sid from people.student_aliases where source = 'ysie'`).map((r) => [r.source_key as string, r.sid as string]));
  const sidOf = new Map<string, string>(), tidOf = new Map<string, number>();
  for (const s of of("student")) {
    const sid = al.get("id:" + s.id), w = `학생 ${String(s.id).slice(0, 8)}`;
    if (!sid) { note("넣지 않은 학생(확인 필요·범위 밖)"); continue; }
    res.students++; sidOf.set(s.id, sid);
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
  /** 옛 줄의 학생 고리(student_link 또는 학생 번호) → 학생 번호. 옮기기 LK 와 같이 한 학생에만 맞을 때 */
  const okOf = (l: string) => { if (!l) return null; const c = of("student").filter((s) => s.link === l || s.id === l); return c.length === 1 ? String(c[0].id) : null; };
  const tidL = (l: string) => { const k = okOf(l); return k ? tidOf.get(k) : undefined; };

  // ② 자소서 이력(옛 줄마다 마지막 판)
  const es = new Map((await sql`select distinct on (split_part(legacy_key, '@', 1)) split_part(legacy_key, '@', 1) as k, track_id::int as tid, school_name, question_label, content, writer,
      to_jsonb(saved_at) as at from admission.essays where legacy_key like ${REF.ps + "%"} order by split_part(legacy_key, '@', 1), id desc`).map((r) => [r.k as string, r]));
  const psOk = (r: J) => !!r.q && clen(r.q) <= 40 && clen(r.v) <= 60 && r.at != null && ["", "학생", "선생님"].includes(r.writer) && clen(r.content) <= 100000;
  for (const r of of("ps")) {
    const e = es.get(REF.ps + r.id), w = `자소서 ${String(r.id).slice(0, 8)}`, tid = tidL(r.link);
    if (isHeld(`ps:${r.id}`)) continue;
    if (!e) { gone(tid && psOk(r), w, "자소서 줄", "고아·범위 밖·모양"); continue; }
    res.essays++;
    chk(w, "자소서 칸", [e.tid, e.school_name, e.question_label, e.writer, ms(e.at)], [tid, r.v, r.q, r.writer, ms(r.at)]);
    chk(w, "자소서 글", await fp(e.content), await fp(r.content));
  }
  // ③ 피드백(옮기기와 같이: 모양이 맞는 줄 가운데 같은 칸의 가장 늦은 줄)·AI·첨삭·답 첨삭
  const fbOk = (f: J) => !!f.q && clen(f.q) <= 40 && clen(f.v) <= 60 && f.at != null && clen(f.feedback) <= 20000;
  const fbIn = latestBy(of("fb").filter(fbOk), (f) => { const tid = tidL(f.link); return tid ? JSON.stringify([tid, f.v, f.q]) : null; });
  for (const r of of("fb")) {
    const tid = tidL(r.link), w = `피드백 ${String(r.id).slice(0, 8)}`;
    if (!tid) { note("넣지 않은 피드백(고아·범위 밖)"); continue; }
    if (!fbOk(r)) { note("넣지 않은 피드백(모양·길이)"); continue; }
    if (!fbIn.has(r)) { note("같은 칸의 옛 피드백 가운데 옮기지 않은 것"); continue; }
    if (isHeld(`fb:${r.id}`)) continue;
    const [e] = await sql`select feedback, to_jsonb(updated_at) as at from admission.essay_feedback where track_id = ${tid} and school_name = ${r.v} and question_label = ${r.q}`;
    if (!e) { bad(w, "피드백 없음"); continue; }
    res.feedback++; chk(w, "피드백", [await fp(e.feedback), ms(e.at)], [await fp(r.feedback), ms(r.at)]);
  }
  const byKey = async (tbl: string, ref: string, more = "") =>
    new Map((await sql.unsafe(`select x.*, to_jsonb(x)->'created_at' as cat${more} from admission.${tbl} x where x.legacy_key like $1`, [ref + "%"])).map((r) => [String(r.legacy_key), r]));
  const ais = await byKey("ai_results", REF.ai);
  for (const r of of("ai")) {
    const e = ais.get(REF.ai + r.id), w = `AI ${String(r.id).slice(0, 8)}`, tid = tidL(r.link);
    if (isHeld(`ai:${r.id}`)) continue;
    if (!e) { gone(tid && r.kind && clen(r.label) >= 1 && clen(r.label) <= 40 && clen(r.school) <= 60 && r.at != null, w, "AI 결과", "모양·고아"); continue; }
    res.ai++; chk(w, "AI 결과", [Number(e.track_id), e.kind, e.school_name, e.question_label, ms(e.cat)], [tid, r.kind, r.school, r.label, ms(r.at)]);
    chk(w, "AI 결과 글(원문)", await fp(e.body), await fp(r.body));
  }
  const anns = await byKey("annotations", REF.ann);
  for (const r of of("ann")) {
    const e = anns.get(REF.ann + r.id), w = `첨삭 ${String(r.id).slice(0, 8)}`, tid = tidL(r.link);
    if (isHeld(`ann:${r.id}`)) continue;
    if (!e) { gone(tid && clen(r.q) >= 1 && clen(r.q) <= 40 && clen(r.v) <= 60 && quoteOk(r) && clen(r.by) <= 20, w, "첨삭", "고아·모양"); continue; }
    res.annotations++;
    chk(w, "첨삭", [Number(e.track_id), e.school_name, e.question_label, e.quote, e.occurrence, e.color, e.memo], [tid, r.v, r.q, r.quote, Number(r.occ), r.color, r.memo]);
  }
  const ivs = await byKey("interview_annotations", REF.ivn);
  for (const r of of("ivn")) {
    const e = ivs.get(REF.ivn + r.id), w = `답 첨삭 ${String(r.id).slice(0, 8)}`, tid = tidL(r.link);
    if (isHeld(`ivn:${r.id}`)) continue;
    if (!e) { gone(tid && r.kind && clen(r.title) >= 1 && clen(r.title) <= 1000 && quoteOk(r), w, "답 첨삭", "고아·모양"); continue; }
    res.iv_annotations++;
    chk(w, "답 첨삭", [e.workspace_id, Number(e.track_id), e.kind, e.question_title, e.quote, e.occurrence, e.color, e.memo],
      [WS_B, tid, r.kind, r.title, r.quote, Number(r.occ), r.color, r.memo]);
  }
  // ④ 예상질문·답(학생·학년도마다 가장 늦은 줄 하나 — 옮기기 RES 와 같음)
  const iqIn = latestBy(of("iq").filter((r) => clen(r.ps_base) <= 200 && (r.ps != null || r.rec != null)), (r) => { const t = tidL(r.link); return t ? String(t) : null; });
  for (const r of of("iq")) {
    const tid = tidL(r.link), w = `예상질문 ${String(r.id).slice(0, 8)}`, okey = okOf(r.link);
    if (!tid || !iqIn.has(r)) { note("넣지 않은 예상질문(고아·범위 밖·빈 줄·같은 학생의 이전 줄)"); continue; }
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
  // ⑤ 생기부 파일(옮긴 학생마다 한 줄 — 옛 PDF 위치 또는 글자가 있을 때) · 채점 결과(다시 계산)
  const gonePurged = await purgedKeys(sql);
  const recs = await byKey("record_files", REF.rec, ", x.student_id::text as sid, x.file_size::float8 as size"), diags = await byKey("diagnoses", REF.basis, ", x.student_id::text as sid");
  for (const s of of("student")) {
    const f = recs.get(REF.rec + s.id), sid = sidOf.get(s.id), w = `생기부 ${String(s.id).slice(0, 8)}`;
    if (!tidOf.has(s.id)) continue;
    const p = of("parsed").filter((x) => okOf(x.link) === String(s.id)).sort((a, b) => (ms(b.at) ?? 0) - (ms(a.at) ?? 0) || (b.id > a.id ? 1 : -1))[0];
    if (gonePurged.has(REF.rec + s.id)) { note("W-HUB 에서 완전히 삭제한 파일(다시 넣지 않음)"); continue; }
    if (!f) { if (s.rpath || p?.content != null) bad(w, "생기부 파일 줄 없음"); continue; }
    res.record_files++;
    chk(w, "생기부 파일", [f.sid, f.storage_path, f.file_name, f.size], [sid, s.rpath ? `${sid}/legacy-ysie-${s.id}.pdf` : null, s.rpath ? String(s.rpath).replace(/^.*\//, "") : "", Number(s.rsize ?? 0)]);
    if (!isHeld(`parsed:${s.id}`)) chk(w, "생기부 글자", await fp(f.parsed_text), await fp(p?.content ?? null));
  }
  for (const r of of("basis")) {
    const g = diags.get(REF.basis + r.id), w = `채점 ${String(r.id).slice(0, 8)}`;
    if (isHeld(`basis:${r.id}`)) continue;
    if (!g) { gone(tidL(r.link), w, "채점", "고아·범위 밖"); continue; }
    res.diags++;
    const b = basisOf(r.details_raw, r.total_raw, r.report);
    chk(w, "채점 학생", g.sid, sidOf.get(okOf(r.link) ?? ""));
    chk(w, "채점 160점 칸", [g.engine, g.total === null ? null : Number(g.total), g.tb_string, g.alert], ["foreign", b.total, b.tb_string, b.alert]);
    chk(w, "채점 근거·보고서", [g.extracted_json, await fp(g.report_md)], [b.details, await fp(r.report)]);
    if (b.score_differs) note("옛 표시 글과 다시 계산한 160점이 다름(목록 score_differs)");
    // 성적 누락: 어느 방법으로 정했는지 수로 남김(근거 JSON 으로 다시 계산 / 근거가 없어 옛 보고서 경고 글로)
    chk(w, "채점 성적 누락", g.missing_terms, b.missing);
    note(`성적 누락 ${b.missing ? "있음" : "없음"} — ${b.missing_by === "details" ? "근거 JSON 으로 다시 계산" : "근거 없음 → 옛 보고서 경고 글"}`);
  }
  const mats = new Map((await sql`select legacy_key, workspace_id, kind, school_name, file_name, file_size::float8 as size, storage_bucket, storage_path
    from admission.materials where legacy_key like ${REF.mat + "%"}`).map((r) => [r.legacy_key as string, r]));
  for (const o of of("obj").filter((x) => x.bucket === OLD_MAT_BUCKET)) {
    const x = mats.get(REF.mat + o.id), w = `입학요강 ${String(o.id).slice(0, 8)}`;
    if (gonePurged.has(REF.mat + o.id)) { note("W-HUB 에서 완전히 삭제한 파일(다시 넣지 않음)"); continue; }
    if (!x) { gone(!o.folder && o.pdf && o.kind === "guide" && clen(o.dname) <= 200, w, "입학요강", "옛 목록에 안 보임·종류·길이"); continue; }
    res.materials++;
    chk(w, "입학요강 칸", [x.workspace_id, x.kind, x.school_name, x.file_name, x.size, x.storage_bucket, x.storage_path],
      [WS_B, "guide", o.school, o.dname, Number(o.size), "materials", `legacy-ysie-${o.id}.pdf`]);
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
  for (const c of set("schools")?.schools ?? []) {
    const [e] = await sql`select id::int as id, include_spaces, updated_by from admission.essay_schools where workspace_id = ${WS_B} and school_name = ${c.name}
      and coalesce(school_year, 0) = ${c.year ?? 0}`;
    if (!e && await essayRemoved(sql, WS_B, c)) { note("W-HUB 에서 지운 학교 설정(다시 넣지 않음)"); continue; }
    if (!e) { bad("학교 설정", "학교별 문항 없음"); continue; }
    if (e.updated_by !== BY) { note("학교 설정은 사람이 만든 것(덮지 않음)"); continue; }
    res.schools++;
    const qs = await sql`select q.label, q.content, q.limit_chars, coalesce((select json_agg(json_build_object('title', d.title, 'limit', d.limit_chars) order by d.sort)
        from admission.essay_question_details d where d.question_id = q.id), '[]') as details from admission.essay_questions q where q.school_id = ${e.id} order by q.sort`;
    chk("학교 설정", "학교 문항", [e.include_spaces, qs.map((q) => ({ label: q.label, content: q.content, limit: q.limit_chars, details: q.details }))], [c.spaces, c.questions]);
  }
  // ⑦ 새 표
  for (const a of set("common_assignments")?.asg ?? []) {
    if (isHeld(`asg:${a.year}:${await md5(a.label)}`)) continue;
    const [e] = await sql`select content, sort from admission.assignments where workspace_id = ${WS_B} and school_year = ${a.year} and label = ${a.label}`;
    if (!e) { bad("공통과제", "공통과제 없음"); continue; }
    res.assignments++; chk(`공통과제 ${a.year}`, "공통과제", [e.content, e.sort], [a.content, a.sort]);
  }
  const asgaKey = (r: J) => { const k = okOf(r.link), tid = k && tidOf.get(k); return tid ? String(tid) : null; };
  const asgaIn = latestBy(of("asga").filter((r) => { const k = okOf(r.link), s = of("student").find((x) => String(x.id) === k);
    return !r.ans_long && s && r.year != null && r.year === yearOf(s.year_raw) && r.answers.length > 0; }), asgaKey);
  for (const r of of("asga")) {
    const tid = asgaKey(r), w = `공통과제 답 ${String(r.id).slice(0, 8)}`;
    if (!tid || !asgaIn.has(r)) { note("넣지 않은 공통과제 답(고아·범위 밖·학년도 다름·길이·빈 답·같은 학생의 이전 줄)"); continue; }
    if (r.ans_single) note("옛 단일 글 답(첫 과제의 답으로)");
    for (const a of r.answers) {
      if (isHeld(`asga:${r.id}:${await md5(a.label)}`)) continue;
      const [x] = await sql`select answer from admission.assignment_answers where track_id = ${Number(tid)} and label = ${a.label}`;
      res.assignment_answers++; chk(w, "공통과제 답", x?.answer, a.answer);
    }
  }
  const okFree = (r: J) => !r.bad && inRange(r.year);
  const ciqs = await byKey("common_interview_questions", REF.ciq);
  for (const r of of("ciq")) {
    const e = ciqs.get(REF.ciq + r.id), w = `공통면접질문 ${String(r.id).slice(0, 8)}`;
    if (isHeld(`ciq:${r.id}`)) continue;
    if (!e) { gone(okFree(r), w, "공통면접질문", "모양·범위 밖"); continue; }
    res.common_questions++; chk(w, "공통면접질문", [e.workspace_id, e.school_year, e.school_name, e.sort_order, e.question], [WS_B, r.year, r.school, Number(r.sort), r.question]);
  }
  for (const [t, tbl, col, label] of [["cif", "common_interview_flags", "exclude_common", "학교 표시"], ["mss", "mock_interview_schools", "actual_date", "모의면접 학교"]] as const) {
    for (const r of of(t)) {
      const w = `${label} ${String(r.id).slice(0, 8)}`;
      if (isHeld(`${t}:${r.id}`)) continue;
      const [e] = okFree(r)
        ? await sql.unsafe(`select ${col} as v, updated_by from admission.${tbl} where workspace_id = $1 and school_year = $2 and school_name = $3`, [WS_B, r.year, r.school]) : [];
      if (!e) { gone(okFree(r), w, label, "모양·범위 밖"); continue; }
      if (e.updated_by !== BY) { note(`${label}은 사람이 먼저 만든 것(덮지 않음)`); continue; }
      if (t === "cif") res.flags++; else res.mock_schools++;
      chk(w, label, String(e.v), String(r.val));
    }
  }
  const days = await byKey("mock_interview_days", REF.mid, ", x.day_date::text as dd");
  const dayOk = new Set(of("mid").filter(okFree).map((r) => String(r.id)));
  for (const r of of("mid")) {
    const e = days.get(REF.mid + r.id), w = `모의면접 날짜 ${String(r.id).slice(0, 8)}`;
    if (isHeld(`mid:${r.id}`)) continue;
    if (!e) { gone(dayOk.has(String(r.id)), w, "모의면접 날짜", "모양·범위 밖"); continue; }
    res.mock_days++;
    chk(w, "모의면접 날짜", [e.workspace_id, e.school_year, e.dd, e.category, e.start_time, e.end_time, e.slot_minutes, e.breaks, e.interviewers],
      [WS_B, r.year, r.day_date, r.category, r.start_time, r.end_time, Number(r.slot_minutes), r.breaks, r.interviewers]);
  }
  const slots = await byKey("mock_interview_slots", REF.mis);
  for (const r of of("mis")) {
    const e = slots.get(REF.mis + r.id), w = `모의면접 칸 ${String(r.id).slice(0, 8)}`, d = days.get(REF.mid + r.day_id), sid = sidOf.get(okOf(r.link) ?? "");
    if (isHeld(`mis:${r.id}`)) continue;
    if (!e) {
      const want = !!tidL(r.link) && !r.bad && dayOk.has(String(r.day_id)) && !!d;
      const taken = want && (await sql`select 1 from admission.mock_interview_slots where day_id = ${d.id} and slot_time = ${r.slot_time} and interviewer = ${r.interviewer}`).length > 0;
      if (taken) note("같은 칸이 W-HUB 에 이미 있어 넣지 않은 모의면접 칸(목록 exists)"); else gone(want, w, "모의면접 칸", "고아·날짜 없음·모양");
      continue;
    }
    res.mock_slots++;
    chk(w, "모의면접 칸", [String(e.day_id), e.slot_time, e.interviewer, String(e.student_id), e.round], [String(d?.id), r.slot_time, r.interviewer, sid, Number(r.round)]);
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
