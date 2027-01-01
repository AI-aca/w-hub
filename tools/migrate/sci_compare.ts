// 옛 과학고 → W-HUB 옮긴 뒤 전수 대조(6-12). record_compare.ts 와 같은 방식: 원본 쪽은 옮기기 작업(jobs/sci.ts)이 원본에서 뽑은 자료 그대로(derive 포함),
// W-HUB 쪽은 옮긴 DB 를 읽기 전용으로 읽어 줄마다 비교한다(한 줄도 빠짐없이).
//   ① 학생: 옛 학생마다 별칭('sci' id:<번호>) · 새 학생의 이름·학교·센터·연락처 · 등록 줄(학년도·끝냄) · 입시 칸(이 프로그램이 만든/채운 것) · 지원 학교
//      · 옛 링크(모양이 맞으면 별칭, 끝낸·참고용 학생에게는 이 프로그램이 만든 essay 줄 없음)
//   ② 자소서 저장 이력: 줄마다 학교·라벨·글(sha256·글자 수)·쓴 사람·시각, 등록 줄마다 순서(시각·옛 번호 순)까지. 넣을 수 있는 줄이 빠졌으면 차이
//   ③ 피드백·AI 결과·첨삭: 값 하나하나 · ④ 예상질문: 종류마다 질문 목록·학생 답(제목·글) — 원본 질문 글을 W-HUB 와 같은 함수로 다시 풀어 견줌
//   ⑤ 생기부 파일(위치 모양·크기·글자 지문) · 옛 채점 결과(총점·🚨·근거 JSON·보고서 지문)
//      + W-HUB 계산(scoreByStage '전체' = 옛 calculateRecordScore)으로 다시 계산한 총점이 옛 총점과 다른 것을 목록으로(고치지 않음)
//   ⑥ 문항 설정·문자 문구·지시문·입학요강/기출 파일
//   차이는 유형별 건수로만(이름·글 없음, 예시는 옛 번호 앞 8자리만). 넣지 않은 줄(확인 필요·범위 밖·모양 깨짐)과 사람이 고친 것은 notes.
//   다시 옮기기 '따라잡기'(12-09): 마지막 넣기가 '부딪힘'(사람이 고친 줄·칸 — 덮지 않음)·'W-HUB 에서 지움'으로 낸 줄은 notes 로 센다(report.catchup).
//   자소서는 옛 줄마다 마지막 판(열쇠 '<옛 번호>' 또는 '<옛 번호>@<차례>' 가운데 번호가 가장 큰 줄)을 견준다. 입시 칸은 칸마다(부딪힘인 칸만 빼고).
// 사용: deno run -A tools/migrate/sci_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref>   (또는 SOURCE_DB_URL·TARGET_DB_URL)
import { deepStrictEqual } from "node:assert";
import { purgedKeys } from "./purged.ts";
import { essayRemoved } from "./removed.ts";
import postgres from "postgres";
import { scoreByStage, toSciShape } from "../../supabase/functions/api/lib/admission_score.ts";
import { sha256 } from "./lib.ts";
import type { ExtractResult } from "./lib.ts";
import { assertDifferent, assertWhub, explain, extract, resolveTarget } from "./run.ts";
import { pgOptions } from "./conn.ts";
import job, { BY, PROMPT_MAP, REF } from "./jobs/sci.ts";
import { giftedBad, giftedOf, interviewOf, resultOf, schoolsOf, statusOf } from "./jobs/sci_derive.ts";

// deno-lint-ignore no-explicit-any
type J = any;
export interface SciCompare {
  students: number; essays: number; feedback: number; ai: number; annotations: number; iv_annotations: number; interviews: number; answers: number; record_files: number; diags: number;
  schools: number; materials: number; values: number;
  diffs: Record<string, number>; notes: Record<string, number>;
  /** W-HUB 계산과 옛 총점이 다른 채점 결과(옛 번호만) — 고치지 않는다 */
  recalc: string[];
  examples: string[];
}
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
/** 글자 수를 DB(length, UTF-8 코드 포인트)와 같게 센다. JS .length 는 이모지 같은 글자를 2로 세어 옮기기와 다른 줄을 고름(PR #76 검수 1번) */
const clen = (t: unknown) => [...String(t ?? "")].length;
const fp = async (t: string | null | undefined) => (t == null ? null : [await sha256(t), t.length]);
/** 시각 글(JSON ISO 'T…+09:00' 또는 PG 글 ' …+09') → UTC 마이크로초(두 DB 의 시간대와 상관없이 같게). 모양이 다르면 글 그대로 */
export function ms(v: unknown): number | null {
  if (v == null) return null;
  const m = String(v).match(/^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d):(\d\d)(?:\.(\d{1,6}))?(Z|[+-]\d\d(?::?\d\d)?)?$/);
  if (!m) return NaN;
  const off = !m[8] || m[8] === "Z" ? 0 : (m[8][0] === "-" ? -1 : 1) * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(3).replace(":", "") || 0));
  return (Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - off * 60000) * 1000 + Number((m[7] ?? "").padEnd(6, "0"));
}
const padId = (id: string) => (/^\d{1,19}$/.test(id) ? id.padStart(20, "0") : id);
/** 같은 W-HUB 줄로 모이는 옛 줄 가운데 옮기기가 넣는 한 줄(옮기기 RES 와 같음: 시각이 가장 늦은 줄, 같으면 옛 번호가 큰 줄 — 검수 #73 2·3번) */
export function latestBy(list: J[], key: (r: J) => string | null): Set<J> {
  const m = new Map<string, J>();
  for (const r of list) {
    const k = key(r);
    if (k == null) continue;
    const c = m.get(k), a = ms(r.at) ?? -Infinity, b = c ? ms(c.at) ?? -Infinity : 0;
    if (!c || a > b || (a === b && padId(String(r.id)) > padId(String(c.id)))) m.set(k, r);
  }
  return new Set(m.values());
}

export async function compareSci(sql: postgres.Sql | postgres.TransactionSql, data: ExtractResult): Promise<SciCompare> {
  const rows = data.rows as J[], of = (t: string) => rows.filter((r) => r.t === t);
  const res: SciCompare = { students: 0, essays: 0, feedback: 0, ai: 0, annotations: 0, iv_annotations: 0, interviews: 0, answers: 0, record_files: 0, diags: 0, schools: 0, materials: 0, values: 0,
    diffs: {}, notes: {}, recalc: [], examples: [] };
  const note = (t: string) => { res.notes[t] = (res.notes[t] ?? 0) + 1; };
  const bad = (where: string, t: string) => { res.diffs[t] = (res.diffs[t] ?? 0) + 1; if (res.examples.length < 30) res.examples.push(`${where} ${t}`); };
  const chk = (where: string, t: string, a: unknown, b: unknown) => { res.values++; if (!same(a, b)) bad(where, t); };

  // ① 학생
  const al = new Map((await sql`select source_key, student_id::text as sid from people.student_aliases where source = 'sci'`).map((r) => [r.source_key as string, r.sid as string]));
  const sidOf = new Map<string, string>(), tidOf = new Map<string, number>();
  // 옛 영재학교 결과는 마지막 옮기기가 --gifted=column 이었을 때만 영재학교 최종으로 옮겨져 있다(skip 이면 빈 값). 합·불만 넣고 나머지는 빈 값(sci_derive giftedOf)
  const [gr] = await sql`select detail->'report'->>'gifted' as g from core.migration_runs where detail->>'job' = 'sci' and result = 'ok' order by id desc limit 1`;
  const giftedMoved = gr?.g === "column";
  const [lr] = await sql`select detail->'report'->'catchup' as c from core.migration_runs where detail->>'job' = 'sci' and result = 'ok' order by id desc limit 1`;
  const held = new Set<string>([...(lr?.c?.conflicts ?? []), ...(lr?.c?.gone_whub ?? [])]);
  const isHeld = (k: string) => { if (!held.has(k)) return false; note("부딪힘(사람이 고친 줄·칸 — 덮지 않음)"); return true; };
  for (const s of of("student")) {
    const sid = al.get("id:" + s.id), w = `학생 ${String(s.id).slice(0, 8)}`;
    if (!sid) { note("넣지 않은 학생(확인 필요·범위 밖)"); continue; }
    res.students++; sidOf.set(s.id, sid);
    const y = Number(String(s.year_raw ?? "").match(/20\d{2}/)?.[0]);
    const [p] = await sql`select s.name, s.school_name, s.student_phone, s.parent_phone, s.created_by, c.name as center, coalesce(c.aliases, '{}') as center_aliases from people.students s left join org.centers c on c.id = s.center_id where s.id = ${sid}`;
    if (p.created_by === BY) {
      chk(w, "새 학생 이름", p.name, s.name); chk(w, "새 학생 학교", p.school_name, s.school);
      chk(w, "새 학생 연락처", [p.student_phone, p.parent_phone], [s.phone, s.parent]);
      res.values++; if (!(p.center === s.center || (p.center_aliases as string[]).includes(s.center))) bad(w, "새 학생 센터"); // 이름 또는 옛 이름 목록(0021)
    }
    const [t] = await sql`select t.id::int as id, t.status, t.created_by, p.created_by as pc, p.updated_by as pu, p.is_reference, p.math_teacher, p.science_teacher,
        p.result_1st, p.result_2nd, p.result_final, p.gifted_school, p.gifted_1st, p.gifted_2nd, p.gifted_final, p.essay_status, p.student_memo, p.essay_teacher_lock, p.essay_lock_note
      from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.student_id = ${sid} and t.track = 'sci' and t.school_year = ${y}`;
    if (!t) { bad(w, "등록 줄 없음"); continue; }
    tidOf.set(s.id, t.id);
    if (t.created_by === BY) {
      const done = s.hidden || new Date(`${y}-03-01T00:00:00+09:00`).getTime() <= Date.now();
      chk(w, "등록 줄 끝냄", t.status, done ? "done" : "active");
    } else note("이미 있던 등록 줄(6-7 등)에 이음");
    // 입시 칸은 칸마다(따라잡기 sci.ts PF_FIELDS): 부딪힘인 칸(사람이 고침)은 notes, 나머지는 옛 값과 같아야 함(사람이 만든 칸도 — 다른 칸은 넣을 때 부딪힘이 됨)
    // 자르지 않음(길이를 넘는 학생은 넣지 않음). 합불·상태 바꾸기는 옮기기(sci.ts PV)와 같은 규칙(sci_derive RESULT_OK·STATUS_OK) — 바뀐 학생은 미리 보기 value_changed 목록
    if (t.pu !== BY) note("입시 칸은 사람이 만든·고친 것(칸마다 대조, 부딪힘 칸은 덮지 않음)");
    const pf: [string, string, unknown, unknown][] = [["is_reference", "입시 칸 참고용", t.is_reference, s.ref], ["math_teacher", "입시 칸 수학 선생님", t.math_teacher, s.math],
      ["science_teacher", "입시 칸 과학 선생님", t.science_teacher, s.sci], ["result_1st", "입시 칸 1차", t.result_1st, resultOf(s.r1)],
      ["result_2nd", "입시 칸 2차", t.result_2nd, resultOf(s.r2)], ["result_final", "입시 칸 최종", t.result_final, resultOf(s.rf)],
      ["student_memo", "입시 칸 학생 메모", t.student_memo, s.smemo], ["lock", "입시 칸 잠금", [t.essay_teacher_lock, t.essay_lock_note], [s.lock, s.lock_note]],
      ["essay_status", "자소서 상태", t.essay_status, statusOf(s.status)]];
    if (giftedMoved) pf.push(["gifted_final", "영재학교 최종", t.gifted_final, giftedOf(s.gifted)]);
    for (const [f, label, a, b] of pf) if (!isHeld(`pf:${s.id}:${f}`)) chk(w, label, a, b);
    if (t.pu === BY) chk(w, "영재학교 칸(지원학교·1차·2차)", [t.gifted_school, t.gifted_1st, t.gifted_2nd], ["", "", ""]);
    if (giftedMoved && giftedBad(s.gifted)) note("옛 영재학교 결과가 정한 값 밖이라 넣지 않음(미리 보기 목록 gifted_bad)");
    if (s.changed_fields?.length) note("합불·자소서 상태를 W-HUB 값으로 바꿔 넣은 학생(미리 보기 목록)");
    if (s.target && !isHeld(`pf:${s.id}:target`)) {
      res.values++;
      if (!(await sql`select 1 from admission.targets where track_id = ${t.id} and school_name = ${s.target}`).length) bad(w, "지원 학교");
    }
    if (s.link_ok) {
      res.values++;
      const o = al.get(s.link);
      if (o !== sid) o ? note("옛 링크 값이 다른 학생 것(옮기지 않음)") : bad(w, "옛 링크 별칭 없음");
    } else if (s.link) note("옛 링크 모양 다름(옮기지 않음 — 새 링크를 보냄)");
    const [ac] = await sql`select count(*)::int as n from people.student_access where student_id = ${sid} and created_by = ${BY}`;
    if (ac.n && (t.status !== "active" || t.is_reference)) bad(w, "끝낸·참고용 학생에게 링크 줄");
  }
  const okOf = (link: string) => { const c = of("student").filter((s) => s.link === link || s.id === link); return c.length === 1 ? c[0].id : null; };

  // ② 자소서 저장 이력(값 + 순서)
  // 옛 줄마다 마지막 판(따라잡기로 고친 줄은 '<옛 번호>@<차례>' 새 이력 줄)
  const ess = new Map((await sql`select distinct on (1) split_part(substr(legacy_key, ${REF.ps.length + 1}), '@', 1) as lid, track_id::int as tid, school_name, question_label,
      content, writer, saved_at::text as at, id::int as id from admission.essays where legacy_key like ${REF.ps + "%"} order by 1, id desc`).map((r) => [REF.ps + r.lid, r]));
  const byTrack = new Map<number, { src: J[]; w: J[] }>();
  for (const e of of("ps")) {
    const k = okOf(e.link), sid = k && sidOf.get(k), w = `자소서 ${String(e.id).slice(0, 8)}`, x = ess.get(REF.ps + e.id);
    const valid = e.q && clen(e.q) <= 40 && clen(e.v) <= 60 && e.at && ["", "학생", "선생님"].includes(e.writer) && clen(e.content) <= 100000;
    if (!x) { if (sid && valid) bad(w, "넣을 수 있는 자소서 줄이 없음"); else note("넣지 않은 자소서 줄(목록)"); continue; }
    // 부딪힘 줄도 어느 학생·등록 줄에 붙었는지는 견주고 값만 건너뜀(검수 #73 7번)
    chk(w, "자소서 줄 등록", x.tid, tidOf.get(k!));
    if (isHeld("ps:" + e.id)) continue;
    res.essays++;
    chk(w, "자소서 학교·라벨·쓴 사람", [x.school_name, x.question_label, x.writer], [e.v, e.q, e.writer]);
    chk(w, "자소서 글", await fp(x.content), await fp(e.content)); chk(w, "자소서 시각", ms(x.at), ms(e.at));
    const b = byTrack.get(x.tid) ?? { src: [], w: [] }; b.src.push(e); b.w.push(x); byTrack.set(x.tid, b);
  }
  for (const [tid, b] of byTrack) {
    const src = b.src.slice().sort((a, c) => (ms(a.at)! - ms(c.at)!) || (padId(a.id) < padId(c.id) ? -1 : 1)).map((e) => REF.ps + e.id);
    const w = b.w.slice().sort((a, c) => (ms(a.at)! - ms(c.at)!) || a.id - c.id).map((e) => REF.ps + e.lid);
    chk(`등록 ${tid}`, "자소서 저장 순서", w, src);
  }

  // ③ 피드백·AI 결과·첨삭(같은 등록 줄·학교·문항으로 모이는 옛 피드백은 가장 늦은 한 줄만 — 나머지는 '겹침')
  // 옮기기(RES)와 같이 넣을 수 있는 줄(라벨 1~40자·학교 60자 이하·시각 있음·글 20000자 이하)만 먼저 거른 뒤 고른다(재검수 낮음 1)
  const fbOk = (f: J) => !!f.q && clen(f.q) <= 40 && clen(f.v) <= 60 && f.at != null && clen(f.feedback) <= 20000;
  const fbIn = latestBy(of("fb").filter(fbOk), (f) => { const k = okOf(f.link), tid = k && tidOf.get(k); return tid ? JSON.stringify([tid, f.v, f.q]) : null; });
  for (const f of of("fb")) {
    const k = okOf(f.link), tid = k && tidOf.get(k), w = `피드백 ${String(f.id).slice(0, 8)}`;
    if (!tid) { note("넣지 않은 피드백"); continue; }
    if (!fbOk(f)) { note("넣지 않은 피드백"); continue; } // 옮기기도 넣지 않은 줄(모양·길이 — 목록). 같은 칸의 이긴 줄과 견주지 않음
    if (!fbIn.has(f)) { note("같은 칸으로 모이는 옛 줄 가운데 늦은 줄만 넣음(겹침 — 목록)"); continue; }
    const [x] = await sql`select feedback, updated_at::text as at, updated_by from admission.essay_feedback where track_id = ${tid} and school_name = ${f.v} and question_label = ${f.q}`;
    if (!x) { note("넣지 않은 피드백"); continue; }
    if (isHeld("fb:" + f.id)) continue;
    res.feedback++; chk(w, "피드백 글", await fp(x.feedback), await fp(f.feedback)); chk(w, "피드백 시각", ms(x.at), ms(f.at));
  }
  const ais = new Map((await sql`select legacy_key, track_id::int as tid, kind, school_name, question_label, body, created_at::text as at from admission.ai_results where legacy_key like ${REF.ai + "%"}`)
    .map((r) => [r.legacy_key as string, r]));
  for (const a of of("ai")) {
    const x = ais.get(REF.ai + a.id), w = `AI ${String(a.id).slice(0, 8)}`;
    if (x) chk(w, "AI 결과 등록 줄", x.tid, tidOf.get(okOf(a.link) ?? ""));
    if (isHeld("ai:" + a.id)) continue;
    if (!x) { note("넣지 않은 AI 결과"); continue; }
    res.ai++; chk(w, "AI 결과 칸", [x.kind, x.school_name, x.question_label], [a.kind, a.school, a.label]);
    chk(w, "AI 결과 글", await fp(x.body), await fp(a.body)); chk(w, "AI 결과 시각", ms(x.at), ms(a.at));
  }
  const anns = new Map((await sql`select legacy_key, track_id::int as tid, school_name, question_label, quote, occurrence, color, memo from admission.annotations where legacy_key like ${REF.ann + "%"}`)
    .map((r) => [r.legacy_key as string, r]));
  for (const a of of("ann")) {
    const x = anns.get(REF.ann + a.id), w = `첨삭 ${String(a.id).slice(0, 8)}`;
    if (x) chk(w, "첨삭 등록 줄", x.tid, tidOf.get(okOf(a.link) ?? ""));
    if (isHeld("ann:" + a.id)) continue;
    if (!x) { note("넣지 않은 첨삭"); continue; }
    res.annotations++; chk(w, "첨삭 칸", [x.school_name, x.question_label, x.occurrence, x.color], [a.v, a.q, Number(a.occ), a.color]);
    chk(w, "첨삭 글", [await fp(x.quote), await fp(x.memo)], [await fp(a.quote), await fp(a.memo)]);
  }
  // 예상질문 답 첨삭(6-14 후속): 종류 '자소서'→ps·'생기부'→record, 질문 제목·문장·몇 번째·색·메모 그대로
  const ivans = new Map((await sql`select legacy_key, track_id::int as tid, kind, question_title, quote, occurrence, color, memo from admission.interview_annotations
      where legacy_key like ${REF.ivn + "%"}`).map((r) => [r.legacy_key as string, r]));
  const IV_KIND: Record<string, string> = { "자소서": "ps", "생기부": "record" };
  for (const a of of("ivn")) {
    const x = ivans.get(REF.ivn + a.id), w = `답 첨삭 ${String(a.id).slice(0, 8)}`;
    if (x) chk(w, "답 첨삭 등록 줄", x.tid, tidOf.get(okOf(a.link) ?? ""));
    if (isHeld("ivn:" + a.id)) continue;
    if (!x) { note("넣지 않은 답 첨삭"); continue; }
    res.iv_annotations++; chk(w, "답 첨삭 칸", [x.kind, x.occurrence, x.color], [IV_KIND[String(a.mode ?? "").trim()], Number(a.occ), a.color]);
    chk(w, "답 첨삭 글", [await fp(x.question_title), await fp(x.quote), await fp(x.memo)], [await fp(a.title), await fp(a.quote), await fp(a.memo)]);
  }

  // ④ 예상질문·학생 답(원본 글을 다시 풀어 견줌). 한 등록 줄에 옛 예상질문이 여럿이면 질문이 있는 줄 가운데 가장 늦은 한 줄만(나머지는 '겹침')
  // 옮기기(RES)와 같이 넣을 수 있는 줄(기준판 이름 200자 이하·질문이 있음)만 먼저 거른 뒤 고른다(재검수 낮음 1)
  const iqOk = (q: J) => { const d = interviewOf(q); return clen(q.ps_base) <= 200 && clen(q.rec_base) <= 200 && !!(d.ps || d.rec); };
  const iqTid = (q: J) => { const k = okOf(q.link), tid = k && tidOf.get(k); return tid ? String(tid) : null; };
  const iqIn = latestBy(of("iq").filter(iqOk), iqTid);
  // 겹침에서 진 옛 줄의 답 제목(등록 줄·종류마다) — W-HUB 에 남은 '옛 줄에 없는 답'이 이것으로 설명되는지 본다(재검수 낮음 2, 미리 보기 iq_dup_answers 와 맞춰 봄)
  const dupT = new Map<string, Set<string>>();
  for (const q of of("iq").filter((q) => iqOk(q) && !iqIn.has(q))) {
    const t = iqTid(q);
    if (t) for (const a of interviewOf(q).answers) dupT.set(t, (dupT.get(t) ?? new Set()).add(a.kind + "\u0000" + a.title));
  }
  for (const q of of("iq")) {
    const k = okOf(q.link), tid = k && tidOf.get(k), w = `예상질문 ${String(q.id).slice(0, 8)}`;
    if (!tid) { note("넣지 않은 예상질문"); continue; }
    const d = interviewOf(q);
    if ((d.ps || d.rec) && !iqOk(q)) { note("넣지 않은 예상질문"); continue; } // 기준판 이름이 길어 옮기기도 넣지 않은 줄(목록). 이긴 줄과 견주지 않음
    if (iqOk(q) && !iqIn.has(q)) { note("같은 칸으로 모이는 옛 줄 가운데 늦은 줄만 넣음(겹침 — 목록)"); continue; }
    for (const [kind, qs] of [["ps", d.ps], ["record", d.rec]] as const) {
      if (!qs) continue;
      // 옮긴 묶음 = 첫 묶음(0025 뒤 다른 기준 묶음이 더 있어도 — jobs/sci.ts 와 같음)
      const [x] = await sql`select questions_json, created_by, basis from admission.interviews where track_id = ${tid} and kind = ${kind} order by id limit 1`;
      if (!x) { bad(w, "예상질문 없음"); continue; }
      if (x.created_by !== BY) { note("예상질문은 사람이 만든 것(덮지 않음)"); continue; }
      res.interviews++; chk(w, "예상질문 질문 목록", x.questions_json, JSON.parse(JSON.stringify(qs)));
      // 학생이 W-HUB 에서 고친 답(부딪힘)은 빼고 견줌
      const heldT = new Set((await sql`select t from unnest(${d.answers.filter((a) => a.kind === kind).map((a) => a.title)}::text[]) t
        where ${"ia:" + k + ":" + kind + ":"} || md5(t) = any(${[...held]}::text[])`).map((r) => r.t as string));
      heldT.forEach(() => note("부딪힘(사람이 고친 줄·칸 — 덮지 않음)"));
      const want = d.answers.filter((a) => a.kind === kind && !heldT.has(a.title)).map((a) => [a.title, a.answer]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      // 옛 줄에 없는 W-HUB 답(옮기기는 지우지 않음)은 견주지 않고 개수만. 겹침에서 진 옛 줄의 답이면 그 까닭으로, 아니면 따로 센다(확인할 것)
      const wantT = new Set(want.map((a) => a[0]));
      const all = await sql`select question_title, answer from admission.interview_answers where track_id = ${tid} and kind = ${kind} and basis = ${x.basis} order by question_title`;
      for (const r of all.filter((r) => !wantT.has(r.question_title) && !heldT.has(r.question_title))) {
        note(dupT.get(String(tid))?.has(kind + "\u0000" + r.question_title) ? "겹침에서 진 옛 줄의 학생 답(지우지 않음)" : "어느 옛 줄에도 없는 학생 답(지우지 않음 — 확인)");
      }
      const got = all.filter((r) => wantT.has(r.question_title)).map((r) => [r.question_title, r.answer]);
      res.answers += want.length; chk(w, "학생 답", got.slice().sort((a, b) => (a[0] < b[0] ? -1 : 1)), want);
    }
    if (d.ans_orphan) note("질문 제목이 없는 옛 답(옮길 곳 없음)");
  }

  // ⑤ 생기부 파일·옛 채점 결과
  const gonePurged = await purgedKeys(sql);
  for (const s of of("student")) {
    const sid = sidOf.get(s.id);
    if (!sid) continue;
    const [f] = await sql`select student_id::text as sid, storage_path, file_size::int as size, parsed_text from admission.record_files where legacy_key = ${REF.rec + s.id}`;
    // 옮기기와 같이: 만든 시각이 가장 늦은 것(같으면 번호가 큰 것)
    const parsed = of("parsed").filter((p) => okOf(p.link) === s.id)
      .sort((a, b) => (ms(b.at) ?? -Infinity) - (ms(a.at) ?? -Infinity) || (String(a.id) < String(b.id) ? 1 : -1))[0];
    if (gonePurged.has(REF.rec + s.id)) { note("W-HUB 에서 완전히 삭제한 파일(다시 넣지 않음)"); continue; }
    if (!f) { if (s.rpath || parsed) bad(`학생 ${String(s.id).slice(0, 8)}`, "생기부 파일 줄 없음"); continue; }
    res.record_files++;
    chk(`학생 ${String(s.id).slice(0, 8)}`, "생기부 파일 학생", f.sid, sid);
    chk(`학생 ${String(s.id).slice(0, 8)}`, "생기부 파일", [f.storage_path, f.size], [s.rpath ? `${sid}/legacy-sci-${s.id}.pdf` : null, s.rpath ? s.rsize : 0]);
    if (!isHeld("parsed:" + s.id)) chk(`학생 ${String(s.id).slice(0, 8)}`, "생기부 글자", await fp(f.parsed_text), await fp(parsed?.content ?? null));
  }
  for (const b of of("basis")) {
    const [x] = await sql`select student_id::text as sid, total::float8 as total, missing_terms, extracted_json, report_md from admission.diagnoses where legacy_key = ${REF.basis + b.id} and engine = 'sci'`;
    const w = `채점 ${String(b.id).slice(0, 8)}`;
    if (!x) { note("넣지 않은 채점 결과"); continue; }
    chk(w, "채점 학생", x.sid, sidOf.get(okOf(b.link) ?? ""));
    if (isHeld("basis:" + b.id)) continue;
    res.diags++; chk(w, "채점 총점·🚨", [x.total, x.missing_terms], [b.total, b.missing]);
    chk(w, "채점 근거 JSON", x.extracted_json, b.details); chk(w, "채점 보고서", await fp(x.report_md), await fp(b.report));
    let n: number | null = null;
    try { n = toSciShape(scoreByStage(b.details, "ALL")).totalScore; } catch { n = null; }
    if (b.total != null && (n == null || Math.abs(n - b.total) > 0.01)) res.recalc.push(String(b.id).slice(0, 8));
  }

  // ⑥ 설정·지시문·파일
  for (const s of of("set")) {
    if (s.dup || s.tie) { note("같은 키의 옛 설정 줄 가운데 옮기지 않은 것(목록)"); continue; }
    if (s.key === "schools") {
      for (const c of schoolsOf(s.value).schools) {
        const [e] = await sql`select id::int as id, include_spaces, updated_by from admission.essay_schools where workspace_id = 'weiz' and school_name = ${c.name} and coalesce(school_year, 0) = ${c.year ?? 0}`;
        if (!e && await essayRemoved(sql, "weiz", c)) { note("W-HUB 에서 지운 학교 설정(다시 넣지 않음)"); continue; }
        if (!e) { bad(`학교 설정`, "학교 설정 없음"); continue; }
        if (e.updated_by !== BY) { note("학교 설정은 사람이 만든 것(덮지 않음)"); continue; }
        res.schools++;
        const qs = await sql`select q.label, q.content, q.limit_chars, coalesce((select json_agg(json_build_object('title', d.title, 'limit', d.limit_chars) order by d.sort)
            from admission.essay_question_details d where d.question_id = q.id), '[]') as details from admission.essay_questions q where q.school_id = ${e.id} order by q.sort`;
        chk("학교 설정", "학교 문항", [e.include_spaces, qs.map((q) => ({ label: q.label, content: q.content, limit: q.limit_chars, details: q.details }))], [c.spaces, c.questions]);
      }
    } else if (s.key === "sms_notice") {
      const [v] = await sql`select value from core.settings where key = 'admission_sms_notice'`;
      res.values++; if (v?.value !== s.value) note("문자 문구가 W-HUB 에 이미 다른 값");
    } else if (PROMPT_MAP[s.key] && s.value) {
      const [p] = await sql`select content, created_by from ai.prompts where workspace_id = 'weiz' and area = 'admission' and key = ${PROMPT_MAP[s.key]} order by version desc limit 1`;
      if (!p) bad(s.key, "지시문 없음"); else if (p.created_by !== BY) note("지시문은 사람이 넣은 판(덮지 않음)"); else chk(s.key, "지시문 글", await fp(p.content), await fp(s.value));
    } else note("옮기지 않는 설정");
  }
  const mats = new Map((await sql`select legacy_key, kind, school_name, file_name, file_size::int as size, storage_path from admission.materials where legacy_key like ${REF.mat + "%"}`)
    .map((r) => [r.legacy_key as string, r]));
  for (const o of of("obj").filter((x) => x.bucket === "sci_school_materials")) {
    const x = mats.get(REF.mat + o.id);
    if (gonePurged.has(REF.mat + o.id)) { note("W-HUB 에서 완전히 삭제한 파일(다시 넣지 않음)"); continue; }
    if (!x) { if (o.pdf && o.kind) bad(`파일 ${o.id.slice(0, 8)}`, "입학요강·기출 파일 없음"); else note("옮기지 않는 파일(PDF 아님·종류 모름)"); continue; }
    res.materials++; chk(`파일 ${o.id.slice(0, 8)}`, "입학요강·기출 칸", [x.kind, x.school_name, x.file_name, x.size, x.storage_path], [o.kind, o.school, o.dname, Number(o.size), `legacy-sci-${o.id}.pdf`]);
  }
  return res;
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tgt || !src) { console.log("사용: deno run -A tools/migrate/sci_compare.ts --source=… --target=…   (또는 SOURCE_DB_URL·TARGET_DB_URL)"); Deno.exit(2); }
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
      return await compareSci(tx, data);
    }).catch(fail);
    console.log(JSON.stringify(r, null, 1));
    if (Object.keys(r.diffs).length) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
