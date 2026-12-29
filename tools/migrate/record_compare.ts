// 옛 생기부분석 → W-HUB 옮긴 뒤 전수 대조(6-7). 문서 46·47 방식: 원본 쪽은 옮기기 작업(jobs/record.ts)이 원본에서 뽑은 자료 그대로,
// W-HUB 쪽은 옮긴 DB 를 읽기 전용으로 읽어 줄마다 비교한다(한 줄도 빠짐없이).
//   ① 학생: 옛 학생마다 별칭('record')이 있는지 · 새로 만든 학생은 이름·학교·센터·선생님 메모·숨김(보관) · 등록 줄(그 학년도 'sci')·입시 칸(담당 교사 글자)
//   ② 생기부 파일: 학생·단계·파일 이름·크기·일괄 올림·변환 글자(sha256·글자 수)·저장 위치 모양
//   ③ 진단: 학생·파일 연결·단계·모델·만든 역할·총점·관문·AI 근거(extracted)·점수(scores_json — 30항목 포함)·처방(advice) 하나하나 같은지
//      + 새 계산 모듈(lib/admission_score.ts scoreByStage·gateByStage, W-HUB 의 지금 목표·구간)로 다시 계산해 옛 점수와 다른 진단을 목록으로(고치지 않음)
//   ④ 합격 사례 원본·사례: 구분·보관 이름·학교·크기·변환 글자 지문 / 원본 연결·분류·이름형·문장형·구분·글
//   ⑤ AI 지시문(지금 판·직전 판)·목표 점수와 구간
//   차이는 유형별 건수로만 낸다(이름·글 없음, 예시는 옛 번호만). 원본에 없거나 W-HUB 에서 사람이 고친 것은 차이가 아니라 notes 로 센다.
//   다시 옮기기 '따라잡기'(12-09): 마지막 넣기가 '부딪힘'(사람이 고친 줄 — 덮지 않음)으로 낸 줄은 notes('부딪힘')로 센다(report.catchup.conflicts).
//   학년도: 이미 이어진 학생은 W-HUB 등록 줄 학년도(jobs/record.ts YEAR_WHUB 와 같은 규칙), 아니면 --years 표.
// 사용: deno run -A tools/migrate/record_compare.ts --source=cli:<옛 ref> --target=cli:<W-HUB ref> --years=<파일>   (또는 SOURCE_DB_URL·TARGET_DB_URL)
import { deepStrictEqual } from "node:assert";
import { purgedKeys } from "./purged.ts";
import postgres from "postgres";
import { gateByStage, normalizeScoring, scoreByStage, type Stage } from "../../supabase/functions/api/lib/admission_score.ts";
import { parseExtract, sha256 } from "./lib.ts";
import { assertDifferent, assertWhub, explain, extract, resolveTarget, yearsOpt } from "./run.ts";
import { pgOptions } from "./conn.ts";
import job, { BY, REF } from "./jobs/record.ts";

// deno-lint-ignore no-explicit-any
type J = any;
export interface RecordCompare {
  students: number; files: number; diags: number; xfiles: number; exemplars: number; prompts: number; values: number;
  diffs: Record<string, number>;
  /** 차이 아님: 확인 필요로 넣지 않은 학생·이미 있던 학생의 메모·사람이 고친 사례 등 */
  notes: Record<string, number>;
  /** 새 계산과 옛 점수가 다른 진단(옛 번호·다른 칸 이름만) — 고치지 않는다 */
  recalc: { old_id: string; fields: string[] }[];
  examples: string[];
}
const same = (a: unknown, b: unknown) => { try { deepStrictEqual(a, b); return true; } catch { return false; } };
const textFp = async (t: string | null | undefined) => (t == null ? null : [await sha256(t), t.length]);

export async function compareRecord(sql: postgres.Sql | postgres.TransactionSql, raw: unknown, years: Record<string, number>): Promise<RecordCompare> {
  const X = parseExtract(raw), rows = X.rows as J[];
  const of = (t: string) => rows.filter((r) => r.t === t);
  const res: RecordCompare = { students: 0, files: 0, diags: 0, xfiles: 0, exemplars: 0, prompts: 0, values: 0, diffs: {}, notes: {}, recalc: [], examples: [] };
  const note = (type: string) => { res.notes[type] = (res.notes[type] ?? 0) + 1; };
  const bad = (where: string, type: string) => {
    res.diffs[type] = (res.diffs[type] ?? 0) + 1;
    if (res.examples.length < 30) res.examples.push(`${where} ${type}`);
  };
  const chk = (where: string, type: string, a: unknown, b: unknown) => { res.values++; if (!same(a, b)) bad(where, type); };

  // ① 학생
  const al = new Map((await sql`select source_key, student_id::text as sid from people.student_aliases where source = 'record'` as unknown as J[]).map((r) => [r.source_key, r.sid]));
  const st = new Map((await sql`select s.id::text as id, s.name, s.school_name, s.memo, s.status, s.created_by, c.name as center, coalesce(c.aliases, '{}') as center_aliases
    from people.students s left join org.centers c on c.id = s.center_id where s.workspace_id = 'weiz'` as unknown as J[]).map((r) => [r.id, r]));
  const tr = await sql`select t.student_id::text as sid, t.school_year, t.created_by as tby, coalesce(p.teacher_name, '') as teacher, p.created_by as pby, p.ver as pver,
      p.diag_hidden_at is not null as hidden
    from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.track = 'sci'` as unknown as J[];
  // 마지막 넣기의 부딪힘·W-HUB 에서 지움(열쇠 '종류:옛 번호')
  const [lr] = await sql`select detail->'report'->'catchup' as c from core.migration_runs where detail->>'job' = 'record' and result = 'ok' order by id desc limit 1` as unknown as J[];
  const held = new Set<string>([...(lr?.c?.conflicts ?? []), ...(lr?.c?.gone_whub ?? [])]);
  const isHeld = (k: string) => { if (!held.has(k)) return false; note("부딪힘(사람이 고친 줄 — 덮지 않음)"); return true; };
  /** 이미 이어진 학생: W-HUB 등록 줄 하나면 그 학년도, 여럿이면 옮기기가 만든 줄 하나 */
  const yearOf = (okey: string, sid: string | undefined) => {
    const ts = tr.filter((x) => x.sid === sid), mine = ts.filter((x) => x.tby === BY);
    return ts.length === 1 ? ts[0].school_year : mine.length === 1 ? mine[0].school_year : years[okey];
  };
  // 옛 학생 둘 이상이 W-HUB 학생 한 명에 이어졌으면 차이(맞추기가 막아야 함 — PR #60 검수 중간 1)
  const perSid = new Map<string, number>();
  for (const s of of("student")) { const sid = al.get(s.id); if (sid) perSid.set(sid, (perSid.get(sid) ?? 0) + 1); }
  for (const s of of("student")) {
    res.students++;
    if ((perSid.get(al.get(s.id) ?? "") ?? 0) > 1) bad(`옛 학생 ${String(s.id).slice(0, 8)}`, "옛 학생 여럿이 한 학생에 이어짐");
    const where = `옛 학생 ${String(s.id).slice(0, 8)}`, sid = al.get(s.id);
    if (!sid) { note(years[s.id] ? "확인 필요로 넣지 않은 학생(이름·센터)" : "확인 필요로 넣지 않은 학생(학년도 없음)"); continue; }
    if (!years[s.id]) note("학년도는 W-HUB 등록 줄에서(이미 이어진 학생)");
    const w = st.get(sid);
    if (!w) { bad(where, "별칭의 학생이 없음"); continue; }
    chk(where, "이름", w.name, s.name);
    if (w.created_by === BY) {
      chk(where, "학교", w.school_name, s.school);
      chk(where, "센터", w.center === s.center || (w.center_aliases as string[]).includes(s.center) ? s.center : w.center, s.center); // 이름 또는 옛 이름 목록(0021)
      chk(where, "선생님 메모", w.memo, s.memo);
      chk(where, "학생 상태(옛 숨김도 보관하지 않음 — 0030)", w.status, "active");
    } else if (s.memo && w.memo !== s.memo) note("이미 있던 학생이라 옛 메모를 넣지 않음");
    const t = tr.find((x) => x.sid === sid && x.school_year === yearOf(s.id, sid));
    if (!t) { bad(where, "등록 줄(그 학년도) 없음"); continue; }
    // 옛 숨김 = 생기부 목록에서만 숨김(입시 칸 diag_hidden_at, 0030 · 항목 116 71번) — 옮기기가 만든 입시 칸만 대조(이미 있던 칸은 사람이 정함)
    if (t.pby === BY) chk(where, "생기부 목록에서 숨김", t.hidden, s.archived);
    if (isHeld(`pf:${s.id}:teacher_name`)) continue;
    if (t.teacher === s.teacher.slice(0, 40)) res.values++;
    else if (t.pby === BY) bad(where, "담당 교사 글자");
    else note("입시 칸을 사람이 먼저 정함(담당 교사 글자 다름)");
  }
  const migrated = (okey: string) => al.has(okey);

  const gonePurged = await purgedKeys(sql);
  // ② 생기부 파일
  const wf = new Map((await sql`select legacy_key, id::int as id, student_id::text as sid, stage, storage_bucket, storage_path, file_name, file_size::int as size,
    parsed_text, via_bulk, status from admission.record_files where legacy_key like ${REF.file + "%"}` as unknown as J[]).map((r) => [r.legacy_key, r]));
  const fileIdOf = new Map<string, number>();
  for (const f of of("file")) {
    if (!migrated(f.sid)) { note("확인 필요 학생의 생기부 파일(넣지 않음)"); continue; }
    res.files++;
    const where = `옛 파일 ${String(f.id).slice(0, 8)}`, w = wf.get(REF.file + f.id);
    if (gonePurged.has(REF.file + f.id)) { if (w) fileIdOf.set(f.id, w.id); note("W-HUB 에서 완전히 삭제한 파일(다시 넣지 않음)"); continue; }
    if (!w) { bad(where, "생기부 파일 없음"); continue; }
    fileIdOf.set(f.id, w.id);
    // 부딪힘 줄도 어느 학생에 붙었는지는 견주고 값만 건너뜀(검수 #73 7번)
    chk(where, "파일 학생", w.sid, al.get(f.sid));
    if (isHeld("file:" + f.id)) continue;
    chk(where, "단계", w.stage, f.stage);
    chk(where, "파일 이름", w.file_name, String(f.name).slice(0, 200));
    chk(where, "파일 크기", w.size, Number(f.size));
    chk(where, "일괄 올림", w.via_bulk, f.bulk);
    chk(where, "변환 글자(지문·글자 수)", await textFp(w.parsed_text), await textFp(f.text));
    chk(where, "저장 위치", [w.storage_bucket, w.storage_path], ["records", f.path == null ? null : `${al.get(f.sid)}/legacy-${f.id}.pdf`]);
    if (w.status !== "active") note("사람이 숨긴 생기부 파일");
  }

  // ③ 진단 + 새 계산과 비교
  const scoring = normalizeScoring((await sql`select value from core.settings where key = 'admission_scoring'`)[0]?.value);
  const wd = new Map((await sql`select legacy_key, student_id::text as sid, record_file_id::int as fid, engine, stage, total::float8 as total, gate_status,
    extracted_json, scores_json, advice_json, model, created_by_role from admission.diagnoses where legacy_key like ${REF.diag + "%"}` as unknown as J[]).map((r) => [r.legacy_key, r]));
  for (const g of of("diag")) {
    if (!migrated(g.sid)) { note("확인 필요 학생의 진단(넣지 않음)"); continue; }
    res.diags++;
    const where = `옛 진단 ${String(g.id).slice(0, 8)}`, w = wd.get(REF.diag + g.id);
    if (!w) { bad(where, "진단 없음"); continue; }
    chk(where, "진단 학생", w.sid, al.get(g.sid));
    if (isHeld("diag:" + g.id)) continue;
    chk(where, "파일 연결", w.fid ?? null, g.fid ? fileIdOf.get(g.fid) ?? null : null);
    chk(where, "단계·엔진", [w.stage, w.engine], [g.stage, "record"]);
    chk(where, "모델·만든 역할", [w.model, w.created_by_role], [String(g.model).slice(0, 80), String(g.role).slice(0, 20)]);
    chk(where, "AI 근거(extracted)", w.extracted_json, g.ex);
    chk(where, "점수(scores_json)", w.scores_json, g.sc);
    chk(where, "30항목", (w.scores_json?.items ?? []).map((i: J) => [i.no, i.current, i.max, i.status]), (g.sc?.items ?? []).map((i: J) => [i.no, i.current, i.max, i.status]));
    chk(where, "처방(advice)", w.advice_json, g.adv ?? null);
    chk(where, "총점", w.total, typeof g.sc?.currentTotal === "number" ? g.sc.currentTotal : null);
    chk(where, "관문", w.gate_status, ["pass", "warn", "fail"].includes(g.sc?.gate?.status) ? g.sc.gate.status : "");
    // 새 계산(고치지 않음): 단계가 W-HUB 단계이면 다시 계산해 옛 값과 다른 칸을 적는다
    if (!["A", "B", "C", "ALL"].includes(g.stage)) { res.recalc.push({ old_id: g.id, fields: ["단계를 알 수 없음"] }); continue; }
    try {
      // 저장되는 모양(JSON)으로 맞춘다(-0 → 0)
      const n = JSON.parse(JSON.stringify({ ...scoreByStage(g.ex, g.stage as Stage, scoring), gate: gateByStage(g.ex, g.stage as Stage) })) as J;
      const fields = [["currentTotal", "총점"], ["areaCurrent", "영역 점수"], ["bestCaseTotal", "최대 가능 점수"]].filter(([k]) => !same(n[k], g.sc?.[k])).map(([, l]) => l);
      if (!same(n.items?.map((i: J) => [i.no, i.current]), g.sc?.items?.map((i: J) => [i.no, i.current]))) fields.push("30항목 점수");
      if (n.gate?.status !== g.sc?.gate?.status) fields.push("관문");
      if (fields.length) res.recalc.push({ old_id: g.id, fields });
    } catch { res.recalc.push({ old_id: g.id, fields: ["새 계산이 이 근거를 읽지 못함"] }); }
  }

  // ④ 합격 사례 원본·사례
  const wx = new Map((await sql`select legacy_key, id::int as id, outcome, display_name, school_name, storage_bucket, storage_path, file_size::int as size, parsed_text, status
    from admission.exemplar_files where legacy_key like ${REF.xfile + "%"}` as unknown as J[]).map((r) => [r.legacy_key, r]));
  const xIdOf = new Map<string, number>();
  for (const f of of("xfile")) {
    res.xfiles++;
    const where = `옛 사례 파일 ${String(f.id).slice(0, 8)}`, w = wx.get(REF.xfile + f.id);
    if (gonePurged.has(REF.xfile + f.id)) { if (w) xIdOf.set(f.id, w.id); note("W-HUB 에서 완전히 삭제한 파일(다시 넣지 않음)"); continue; }
    if (!w) { bad(where, "사례 원본 없음"); continue; }
    xIdOf.set(f.id, w.id);
    if (isHeld("xfile:" + f.id)) continue;
    chk(where, "합격 구분", w.outcome, f.outcome);
    chk(where, "보관 이름·학교", [w.display_name, w.school_name], [String(f.dname).slice(0, 200), String(f.school).slice(0, 60)]);
    chk(where, "크기", w.size, Number(f.size));
    chk(where, "변환 글자(지문·글자 수)", await textFp(w.parsed_text), await textFp(f.text));
    chk(where, "저장 위치", [w.storage_bucket, w.storage_path], ["exemplars", `legacy-${f.id}.pdf`]);
  }
  const we = new Map((await sql`select legacy_key, file_id::int as fid, category, kind, outcome, content, ver from admission.exemplars
    where legacy_key like ${REF.ex + "%"}` as unknown as J[]).map((r) => [r.legacy_key, r]));
  for (const e of of("ex")) {
    res.exemplars++;
    const where = `옛 사례 ${String(e.id).slice(0, 8)}`, w = we.get(REF.ex + e.id);
    if (!w) { bad(where, "사례 없음"); continue; }
    if (isHeld("ex:" + e.id)) continue;
    if (w.ver > 1) { note("사람이 고친 사례(대조하지 않음)"); continue; }
    chk(where, "사례 원본 연결", w.fid ?? null, e.fid ? xIdOf.get(e.fid) ?? null : null);
    chk(where, "분류·이름형/문장형·구분", [w.category, w.kind, w.outcome], [e.cat, e.kind, e.outcome]);
    chk(where, "사례 글", w.content, e.content);
  }

  // ⑤ 지시문·목표 점수
  const wp = await sql`select key, version, content, note, created_by from ai.prompts where workspace_id = 'weiz' and area = 'admission' order by key, version` as unknown as J[];
  for (const p of of("prompt").concat(of("backup"))) {
    res.prompts++;
    const where = `지시문 ${p.key}`, mine = wp.filter((x) => x.key === p.key && x.created_by === BY);
    if (!mine.length) { note(wp.some((x) => x.key === p.key) ? "W-HUB 에 이미 있던 지시문(넣지 않음)" : "W-HUB 에 없는 키(넣지 않음)"); continue; }
    const want = p.t === "backup" ? mine.find((x) => x.note.startsWith("옛 생기부분석 직전 판")) : mine.find((x) => x.note.startsWith("옛 생기부분석 지금 판"));
    chk(where, p.t === "backup" ? "직전 판 글" : "지금 판 글", want?.content ?? null, p.content);
    if (p.t === "prompt" && wp.some((x) => x.key === p.key && x.created_by !== BY)) note("사람이 그 뒤 새 판을 넣은 지시문");
  }
  const sc = of("scoring")[0];
  if (sc) {
    const [w] = await sql`select value from core.settings where key = 'admission_scoring'`;
    if (same(w?.value, sc.value)) res.values++;
    else note("목표 점수·구간이 W-HUB 에 이미 있었거나 모양이 달라 넣지 않음");
  }
  return res;
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL"), yf = arg("years");
  if (!tgt || !src || !yf) { console.log("사용: deno run -A tools/migrate/record_compare.ts --source=… --target=… --years=<파일>   (또는 SOURCE_DB_URL·TARGET_DB_URL)"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  try { assertDifferent(src, tgt); } catch (e) { fail(e); }
  const years = (() => { try { return yearsOpt(JSON.parse(Deno.readTextFileSync(yf))); } catch (e) { return fail(e); } })();
  const raw = await extract(job, src).catch(fail);
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const r = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await compareRecord(tx, raw, years);
    }).catch(fail);
    console.log(JSON.stringify(r, null, 1));
    if (Object.keys(r.diffs).length) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
