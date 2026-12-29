// 생기부 합격 사례 자동 등록(항목 169, 짜임 docs/화면짜임/생기부_합격사례.md · migration 0039).
//   원천은 지원·합격(admission.profiles) 한 곳: 영재학교 최종(gifted_final) 또는 과학고 최종(result_final)이 '합'이면 그 트랙의 자동 사례가 있다.
//   - 합격이면: 그 학생의 생기부(보관 아님·PDF·글자 있음, 영재학교 = C · 과학고 = ALL 우선, 없으면 가장 최근)를 가리키는 사례 파일 줄을 만든다.
//     파일·글자는 복사하지 않는다(저장소 칸 = 학생 생기부 파일, 글자 = record_files.parsed_text). 이름도 복사하지 않는다(화면이 학생 번호로 이어 보임).
//     AI 키·뽑기 지시문이 있으면 뽑기 작업(ex_extract → ex_save)을 건다. 없으면 '뽑기 대기'로 남는다(합격 저장이 AI 때문에 늦거나 실패하지 않게).
//   - 최종 '합'이 빠지면: 자동 사례를 보관(archived)으로 돌린다 — 그 사례의 문장은 진단 묶음(advise·report)에서 빠진다. 다시 '합'이면 되살린다.
//   - 생기부가 아직 없으면 아무것도 만들지 않는다(목록은 profiles 에서 '생기부 없음'으로 보임). 생기부가 글자로 바뀌면(admission_job.ts parse) 다시 부른다.
//   - 자동 사례의 원본 생기부를 완전히 삭제했으면(areas/admission/purge.ts, 위치 칸 'purged/…'): 쓸 생기부가 있을 때 같은 줄을 그 파일로 다시 잇는다. 저장한 문장은 남는다.
//   트랙마다 자동 사례 하나(0039 고유 색인 + 트랙 잠금). 작업공간 A(영재학교·과학고)만 — 작업공간 B 는 합격 사례가 없다.
//   기록에는 번호·구분만 남긴다(이름·생기부 글 없음).
import { ownerCols, ownerNow, type OwnerRow } from "./admission_owner.ts";
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { AREA, isForeign } from "./admission_scope.ts";
import { type Claim, exBlock, newExJob } from "./admission_job.ts";
import { EX_DOC_MIN, isPurged } from "./admission_exemplar.ts";
import { findSchool } from "./admission_exwords.ts";

export type AutoOutcome = "gifted_final" | "sci_final";
/** 결과: added 새로 등록 · revived 보관에서 되살림 · changed 합격 구분만 바뀜 · archived 합격이 빠져 보관 · kept 그대로 ·
 *  relinked 원본을 완전히 삭제한 사례를 다른 생기부로 다시 이음 · none 합격 아님(자동 사례 없음) · no_record 합격인데 쓸 생기부가 없음 · shared 같은 생기부 파일을 이미 다른 트랙의 자동 사례가 가리킴 */
export type AutoState = "added" | "revived" | "changed" | "archived" | "kept" | "relinked" | "none" | "no_record" | "shared";
export interface AutoResult { state: AutoState; file_id?: number; claim: Claim | null }

/** 트랙의 최종 합격 → 사례 합격 구분. 영재학교 최종 합격이 먼저(그러면 과학고는 지원하지 않음 — admPassSave 잠금) */
export function autoOutcome(p: { gifted_final?: unknown; result_final?: unknown } | undefined | null): AutoOutcome | null {
  if (p?.gifted_final === "합") return "gifted_final";
  if (p?.result_final === "합") return "sci_final";
  return null;
}
/** 고를 생기부 반영 학기: 영재학교 = C(2학년 2학기까지) · 과학고 = ALL(3학년 1학기까지) */
export const autoStage = (o: AutoOutcome): "C" | "ALL" => (o === "gifted_final" ? "C" : "ALL");

/** 사례로 쓸 학생 생기부(보관 아님·PDF 있음·글자 EX_DOC_MIN 이상). 그 합격의 반영 학기를 먼저, 없으면 가장 최근 것 */
export async function autoRecord(tx: Tx, studentId: string, o: AutoOutcome) {
  // 이름 확인이 필요한 파일(다른 학생의 생기부일 수 있음)은 사례로 쓰지 않는다 — lib/admission_owner.ts
  const rows = await tx`select f.id::int as id, f.storage_bucket, f.storage_path, f.file_size::bigint as file_size, f.sha256, left(f.parsed_text, 4000) as text_head, ${ownerCols(tx)}
    from admission.record_files f join people.students s on s.id = f.student_id
    where f.student_id = ${studentId} and f.status = 'active' and f.storage_path is not null and length(coalesce(f.parsed_text, '')) >= ${EX_DOC_MIN}
    order by (f.stage = ${autoStage(o)}) desc, f.uploaded_at desc, f.id desc limit 20`;
  const r = rows.find((x) => ownerNow(x as unknown as OwnerRow).check !== "ask");
  return r as unknown as { id: number; storage_bucket: string; storage_path: string; file_size: number; sha256: string; text_head: string } | undefined;
}

/** 트랙 하나를 원천(profiles)에 맞춘다. 같은 트랜잭션 안에서 부른다(합격 저장·생기부 글자 저장·채우기).
 *  start = 새로 등록하면 뽑기 작업을 걸지(채우기는 AI 요금을 사람이 정하게 걸지 않음). claim 은 트랜잭션이 끝난 뒤 startStep 으로 돌린다 */
export async function exAutoSync(tx: Tx, ws: string, trackId: number, by: string, start = true): Promise<AutoResult> {
  if (isForeign(ws)) return { state: "none", claim: null };
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-exauto|${trackId}`}))`;
  const [p] = await tx`select t.student_id::text as student_id, p.gifted_final, p.result_final
    from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.id = ${trackId}`;
  if (!p) return { state: "none", claim: null };
  const outcome = autoOutcome(p);
  const [f] = await tx`select id::int as id, outcome, status, storage_path from admission.exemplar_files where track_id = ${trackId} and source = 'auto' for update`;
  if (!outcome) {
    if (f?.status !== "active") return { state: "none", file_id: f?.id, claim: null };
    await tx`update admission.exemplar_files set status = 'archived' where id = ${f.id}`;
    await log(tx, by, "합격 사례 자동 보관", { file_id: f.id, track_id: trackId }, ws, AREA);
    return { state: "archived", file_id: f.id, claim: null };
  }
  const r = !f || isPurged(f.storage_path) ? await autoRecord(tx, p.student_id as string, outcome) : undefined;
  const extract = async (id: number) => (start && !(await exBlock(tx, ws, "ex_extract")) ? (await newExJob(tx, ws, by, id, "ex_extract")).claim : null);
  if (f && r) {
    const [n] = await tx`update admission.exemplar_files x set status = 'active', outcome = ${outcome}, record_file_id = ${r.id}, school_name = ${findSchool(r.text_head ?? "")},
        storage_bucket = ${r.storage_bucket}, storage_path = ${r.storage_path}, file_size = ${Number(r.file_size)}, sha256 = ${r.sha256 ?? ""}, parse_status = 'done'
      where x.id = ${f.id} and not exists (select 1 from admission.exemplar_files o where o.storage_bucket = ${r.storage_bucket} and o.storage_path = ${r.storage_path}) returning 1 as ok`;
    if (!n) return { state: "shared", claim: null };
    if (f.outcome !== outcome) await tx`update admission.exemplars set outcome = ${outcome}, updated_at = now() where file_id = ${f.id}`;
    await log(tx, by, "합격 사례 자동 다시 이음", { file_id: f.id, track_id: trackId, record_file_id: r.id, outcome }, ws, AREA);
    return { state: "relinked", file_id: f.id, claim: await extract(f.id) };
  }
  if (f) {
    const revive = f.status !== "active", change = f.outcome !== outcome;
    if (!revive && !change) return { state: "kept", file_id: f.id, claim: null };
    await tx`update admission.exemplar_files set status = 'active', outcome = ${outcome} where id = ${f.id}`;
    if (change) await tx`update admission.exemplars set outcome = ${outcome}, updated_at = now() where file_id = ${f.id}`;
    await log(tx, by, revive ? "합격 사례 자동 되살림" : "합격 사례 자동 구분 바꿈", { file_id: f.id, track_id: trackId, outcome }, ws, AREA);
    return { state: revive ? "revived" : "changed", file_id: f.id, claim: null };
  }
  if (!r) return { state: "no_record", claim: null };
  // 같은 생기부 파일(저장소 위치)을 다른 트랙의 자동 사례가 이미 가리키면(같은 학생이 두 학년도에 합격 — 드묾) 새 줄 없이 그 줄을 쓴다
  const [n] = await tx`insert into admission.exemplar_files (workspace_id, source, track_id, record_file_id, outcome, display_name, school_name,
      storage_bucket, storage_path, file_size, sha256, parse_status, created_by)
    values (${ws}, 'auto', ${trackId}, ${r.id}, ${outcome}, '', ${findSchool(r.text_head ?? "")}, ${r.storage_bucket}, ${r.storage_path}, ${Number(r.file_size)}, ${r.sha256 ?? ""}, 'done', ${by})
    on conflict do nothing returning id::int as id`;
  if (!n) return { state: "shared", claim: null };
  await log(tx, by, "합격 사례 자동 등록", { file_id: n.id, track_id: trackId, record_file_id: r.id, outcome }, ws, AREA);
  return { state: "added", file_id: n.id, claim: await extract(n.id) };
}

/** 이 학생 트랙들의 자동 사례 잠금(exAutoSync 와 같은 열쇠). 사례 줄 · 생기부 줄을 먼저 잡고 exAutoSync 를 부르면 합불 저장과 서로 기다리므로, 그런 곳은 이것을 맨 앞에 부른다 */
export async function lockExAuto(tx: Tx, studentId: string): Promise<void> {
  for (const t of await tx`select id from people.student_tracks where student_id = ${studentId} order by id`) await tx`select pg_advisory_xact_lock(hashtext(${`adm-exauto|${t.id}`}))`;
}

/** 이 학생의 트랙 가운데 최종 합격인데 자동 사례가 없는 것(원본을 완전히 삭제한 사례도 없는 것으로 봄. 손으로 숨긴 사례는 저절로 되살리지 않음 — 생기부가 늦게 글자로 바뀐 때 — admission_job.ts parse 가 부름) */
export async function exAutoForStudent(tx: Tx, ws: string, studentId: string, by: string): Promise<Claim[]> {
  if (isForeign(ws)) return [];
  const rows = await tx`select t.id::int as id from people.student_tracks t join admission.profiles p on p.track_id = t.id
    where t.student_id = ${studentId} and t.track = 'sci' and (p.gifted_final = '합' or p.result_final = '합')
      and not exists (select 1 from admission.exemplar_files f where f.track_id = t.id and f.source = 'auto' and not (f.storage_path like 'purged/%' and f.status = 'active'))
    order by t.id`;
  const out: Claim[] = [];
  for (const r of rows) { const x = await exAutoSync(tx, ws, Number(r.id), by); if (x.claim) out.push(x.claim); }
  return out;
}

/** 진단 묶음(조언 advise · 진단지 근거 창)에 넣는 사례 문장 조건(별칭 e = admission.exemplars): 합격이 빠져 보관된 자동 사례의 문장은 뺀다.
 *  초기·손으로 올린 사례는 파일을 숨겨도 문장을 계속 쓴다(admExFileArchive 의 지금 동작 그대로) */
export const inPool = (tx: Tx) =>
  tx`not exists (select 1 from admission.exemplar_files x where x.id = e.file_id and x.source = 'auto' and x.status = 'archived')`;
