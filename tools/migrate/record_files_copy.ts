// 옛 사이트 저장소 파일 → W-HUB 저장소. --job=record(기본, 6-7 생기부분석): 생기부 PDF(옛 'records' → 'records')·합격 사례 원본(옛 'exemplar-pdfs' → 'exemplars').
//   --job=sci(6-12 과학고): 생기부 PDF(옛 'sci_student_records' → 'records')·입학요강·기출(옛 'sci_school_materials' → 'materials'). 짝 규칙은 FILE_JOBS 한 곳.
//   --job=ysie(7-C-2 외고·국제고, 작업공간 B): 생기부 PDF(옛 'student_records' → 'records')·입학요강(옛 'school_materials' → 'materials', 종류 guide — 기출 없음).
//   어느 파일을 어디로: 옮기기 작업(jobs/record.ts·sci.ts·ysie.ts)이 원본에서 뽑은 줄(옛 저장 위치)과 W-HUB 에 넣은 줄(legacy_key 로 찾은 새 저장 위치)을 짝짓는다.
//   check(기본): 아무것도 쓰지 않는다. 짝마다 옛 파일을 내려받아 크기·sha256 을 재고, W-HUB 쪽에 같은 파일이 있는지(same) · 없는지(missing) · 다른지(differs) 센다.
//   copy: 없는 것만 올린다(있는 파일은 덮지 않음 — 다르면 differs 로 알리고 멈추지 않음). 올린 뒤 다시 내려받아 크기·sha256 이 옛 파일과 같은지 본다.
//   결과 칸은 겹치지 않는다: same+differs+old_missing+too_big+not_pdf+failed + (check 면 missing, copy 면 copied) = pairs. verified 는 copied 와 같다(맞춰 본 것만 copied).
//   올리기 전에 W-HUB 저장소의 한도(크기·종류 — 저장소 설정과 서버 규칙 가운데 좁은 쪽)를 먼저 보고, 못 올리는 파일은 건너뛰어 too_big·not_pdf 로 센다
//   (check 에서도 같은 수). 한 파일이 실패해도 멈추지 않고 끝까지 간 뒤 failed 와 서버가 준 오류 글(경로·키 없이)을 errors 에 적고 exit 1.
//   옮기기·대조는 옛 표의 줄 기준이다. 옛 저장소에 있지만 어느 줄에도 이어지지 않은 파일은 옮기지 않고 저장소마다 건수만 낸다(old_unlinked, 목록 읽기만).
//   옛 DB 의 크기 칸과 실제 파일 크기가 다르면 size_note 로 센다. 저장소 주소·서비스 키는 실행할 때 사람이 넘긴다
//   (SOURCE_STORAGE_URL·SOURCE_STORAGE_KEY·TARGET_STORAGE_URL·TARGET_STORAGE_KEY, 없으면 묻는다 — 화면·셸 기록에 안 남음). 코드에 주소·키 없음.
//   --storage=cli 면 주소·키를 넘기지 않는다: 로그인된 supabase CLI 로 받고 올린다(storage_cli.ts). --source=cli:<옛 DB> · --target=cli:<W-HUB> 와 같은 프로젝트의 저장소를 연다.
//   W-HUB 저장소가 없으면 서버와 같은 규칙(비공개·PDF·크기 한도)으로 만들고, 공개로 되어 있으면 쓰지 않고 멈춘다. 이미 있는 저장소의 설정은 바꾸지 않는다.
//   --widen-bucket(copy · --storage=cli 만): 생기부 저장소(records)의 크기 한도가 서버 규칙(RECORD_BUCKET, 30MB)보다 좁으면 올리기 전에 서버 규칙으로 넓힌다.
//   copy 를 실서버로 보이는 곳(localhost 가 아닌 주소)에 하려면 --live-ok=<그 작업 파일의 LIVE_OK> 와
//   --confirm-prod=<W-HUB ref> · --approval="<승인 근거>" 가 모두 있어야 한다(접속하기 전에 봄).
//   undo: 이 도구가 올린 파일을 지운다(기본은 지울 수만 셈, --apply 일 때만 지움). 먼저 자료를 되돌린 뒤(run.ts undo <작업> --apply) 쓴다. 지우는 것은 아래가 모두 맞는 파일뿐:
//     ① 이 도구가 올리는 자리와 이름 모양이고(FILE_JOBS newBucket·newPrefix — 화면에서 올린 파일은 이 모양이 아님) 이름 속 옛 번호가 원본 줄에 있음
//     ② W-HUB 의 어느 표도 그 파일을 가리키지 않음(저장소 칸이 있는 표를 모두 찾아 봄 — 되돌리기가 남긴 줄·자동 합격 사례의 파일은 남음)
//     ③ 옛 저장소에 크기·sha256 이 같은 파일이 있어 다시 올릴 수 있음(없거나 다르면 남김)
//     지울 때는 W-HUB 파일 표를 잠근 채 ②를 다시 보고, 지운 뒤 정말 없는지 하나씩 확인한다. 실서버로 보이는 곳은 copy 와 같은 세 가지가 있어야 한다.
//     --list=<새 파일> 이면 지울 파일의 종류와 새 저장소 위치(학생 번호·옛 번호, 이름 없음)를 적는다(이미 있는 파일이면 멈춤) — 지우기 전에 보여 드릴 목록(문서 63 의 5단계).
//   출력은 개수와 옛 번호 앞 8자리만(파일 이름·학생 이름 없음).
// 사용: deno run -A tools/migrate/record_files_copy.ts check|copy|undo [--apply(undo 만)] [--list=…(undo 만)] [--job=record|sci|ysie] --source=<옛 DB> --target=<W-HUB DB> [--storage=cli] [--live-ok=… --confirm-prod=… --approval=…]
import postgres from "postgres";
import { pgOptions } from "./conn.ts";
import { assertDifferent, assertWhub, explain, extract, looksLive, resolveTarget } from "./run.ts";
import type { ExtractResult } from "./lib.ts";
import recordJob, { LIVE_OK as RECORD_OK, REF } from "./jobs/record.ts";
import sciJob, { LIVE_OK as SCI_OK, REF as SCI_REF } from "./jobs/sci.ts";
import { OLD_MAT_BUCKET, OLD_REC_BUCKET } from "./jobs/sci_derive.ts";
import ysieJob, { LIVE_OK as YSIE_OK, REF as YSIE_REF } from "./jobs/ysie.ts";
import { OLD_MAT_BUCKET as YSIE_MAT_BUCKET, OLD_REC_BUCKET as YSIE_REC_BUCKET } from "./jobs/ysie_derive.ts";
import { MAT_BUCKET } from "../../supabase/functions/api/lib/admission_mat.ts";
import type { Job } from "./lib.ts";
import { approveStore, cliStore, cliWidenBucket, wantsCli } from "./storage_cli.ts";
import { assertProdMark } from "./run_opts.ts";
import { ask, bucketInfo, ensurePrivate, getFile, listAll, putFile, redact, removeFiles, sha256Bytes, sizeOf, type Store } from "./storage_rest.ts";
// 저장소 REST 조각은 storage_rest.ts 로 옮겼다(diag_media 와 같이 씀). 예전 이름으로 가져오던 시험을 위해 그대로 내보낸다
export { redact, sha256Bytes, type Store };
import { RECORD_BUCKET } from "../../supabase/functions/api/lib/admission_scope.ts";
import { EXEMPLAR_BUCKET } from "../../supabase/functions/api/lib/admission_exemplar.ts";

/** 옮기기 작업마다 파일 짝 규칙: 원본 줄 종류(t) → 옛 저장소 · W-HUB 표 · 옛 번호 열쇠 앞머리 · 원본 줄의 위치·크기 칸 */
export interface FileRule { t: string; oldBucket: string; table: "record_files" | "exemplar_files" | "materials"; ref: string; pathKey: string; sizeKey: string; label: string;
  /** 새 자리: 저장소 · 파일 이름 앞머리('<앞머리><옛 번호>.pdf') · 학생 폴더 안인지. 옮기기 작업의 넣기 SQL(storage_path)과 같아야 한다(시험이 견줌) */
  newBucket: string; newPrefix: string; perStudent: boolean; keep?: (r: Record<string, unknown>) => boolean }
export interface FileJob { job: Job; liveOk: string; rules: FileRule[] }
export const FILE_JOBS: Record<string, FileJob> = {
  record: { job: recordJob, liveOk: RECORD_OK, rules: [
    { t: "file", oldBucket: "records", table: "record_files", ref: REF.file, pathKey: "path", sizeKey: "size", label: "생기부", newBucket: RECORD_BUCKET.id, newPrefix: "legacy-", perStudent: true },
    { t: "xfile", oldBucket: "exemplar-pdfs", table: "exemplar_files", ref: REF.xfile, pathKey: "path", sizeKey: "size", label: "사례 원본", newBucket: EXEMPLAR_BUCKET.id, newPrefix: "legacy-", perStudent: false }] },
  // 6-12 과학고: 생기부 PDF 는 학생 줄의 record_link 에서 푼 위치(rpath), 입학요강·기출은 옛 저장소 목록 줄(obj) 그대로
  sci: { job: sciJob, liveOk: SCI_OK, rules: [
    { t: "student", oldBucket: OLD_REC_BUCKET, table: "record_files", ref: SCI_REF.rec, pathKey: "rpath", sizeKey: "rsize", label: "생기부", newBucket: RECORD_BUCKET.id, newPrefix: "legacy-sci-", perStudent: true },
    { t: "obj", oldBucket: OLD_MAT_BUCKET, table: "materials", ref: SCI_REF.mat, pathKey: "name", sizeKey: "size", label: "입학요강·기출", newBucket: MAT_BUCKET.id, newPrefix: "legacy-sci-", perStudent: false, keep: (r) => r.bucket === OLD_MAT_BUCKET }] },
  // 7-C-2 외고·국제고: 생기부는 과학고와 같은 모양(rpath), 입학요강은 옛 저장소 목록 줄(obj) 가운데 school_materials 것 — W-HUB 줄은 legacy_key 'ysie.rec:'·'ysie.mat:' 로만 찾는다
  ysie: { job: ysieJob, liveOk: YSIE_OK, rules: [
    { t: "student", oldBucket: YSIE_REC_BUCKET, table: "record_files", ref: YSIE_REF.rec, pathKey: "rpath", sizeKey: "rsize", label: "생기부", newBucket: RECORD_BUCKET.id, newPrefix: "legacy-ysie-", perStudent: true },
    { t: "obj", oldBucket: YSIE_MAT_BUCKET, table: "materials", ref: YSIE_REF.mat, pathKey: "name", sizeKey: "size", label: "입학요강", newBucket: MAT_BUCKET.id, newPrefix: "legacy-ysie-", perStudent: false, keep: (r) => r.bucket === YSIE_MAT_BUCKET }] },
};
export interface Pair { kind: string; old_id: string; from: [string, string]; to: [string, string]; size: number }
export interface CopyResult { pairs: number; same: number; missing: number; differs: number; copied: number; verified: number; old_missing: number; size_note: number;
  too_big: number; not_pdf: number; failed: number; errors: string[]; examples: string[] }
/** W-HUB 저장소의 한도. 저장소 설정과 서버 규칙 가운데 더 좁은 쪽(서버가 파일을 받을 때도 서버 규칙을 씀).
 *  저장소가 아직 없음(400·404)이면 서버 규칙, 그 밖의 오류(401·500 등)는 조용히 넘기지 않고 멈춘다(검수 K7 PR #78 낮음 2). 읽기만 */
async function limitOf(s: Store, b: { id: string; maxBytes: number; mime: string[] }): Promise<{ max: number; pdfOnly: boolean }> {
  const r = await bucketInfo(s, b.id), info = r.info;
  if (!info) {
    if (r.status !== 400 && r.status !== 404) throw new Error(`W-HUB 저장소 ${b.id} 의 한도를 읽지 못했습니다(${r.status}). 아무것도 올리지 않았습니다.`);
    return { max: b.maxBytes, pdfOnly: b.mime.every((m) => m === "application/pdf") };
  }
  const set = Number(info.file_size_limit), max = set > 0 ? Math.min(set, b.maxBytes) : b.maxBytes;
  const mime = info.allowed_mime_types?.length ? info.allowed_mime_types : b.mime;
  return { max, pdfOnly: b.mime.every((m) => m === "application/pdf") || (mime.length > 0 && mime.every((m) => m === "application/pdf")) };
}
/** PDF 인지: 서버(lib/admission_job.ts — 진단 전에 확인)와 똑같이, 앞 1024바이트 안에 '%PDF-' 가 통째로 있는지(검수 K7 PR #78 낮음 1).
 *  서버가 PDF 로 보지 않는 파일은 올려도 진단할 수 없으므로 같은 기준으로 거른다 */
export const isPdf = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 1024)).indexOf("%PDF-") >= 0;

/** 짝 만들기: 원본 줄(옛 위치) + W-HUB 줄(legacy_key → 새 위치). W-HUB 에 줄이 없는 것(확인 필요 학생 등)은 짝이 없다. W-HUB 에서 완전히 삭제한 파일의 남은 줄('purged/<번호>')도 짝이 아니다 — 다시 올리면 삭제한 PDF 가 되살아난다 */
export async function pairsOf(sql: postgres.Sql | postgres.TransactionSql, data: ExtractResult, rules = FILE_JOBS.record.rules): Promise<Pair[]> {
  const rows = data.rows as Record<string, unknown>[], out: Pair[] = [];
  for (const u of rules) {
    const w = new Map((await sql.unsafe(`select legacy_key, storage_bucket, storage_path from admission.${u.table} where legacy_key like $1 and storage_path is not null and storage_path not like 'purged/%'`, [u.ref + "%"]))
      .map((r) => [r.legacy_key as string, [r.storage_bucket, r.storage_path] as [string, string]]));
    for (const r of rows) {
      const path = r[u.pathKey] as string | null;
      if (r.t !== u.t || !path || (u.keep && !u.keep(r))) continue;
      const to = w.get(u.ref + r.id);
      if (to) out.push({ kind: u.label, old_id: String(r.id), from: [u.oldBucket, path], to, size: Number(r[u.sizeKey] ?? 0) });
    }
  }
  return out;
}

export async function copyFiles(pairs: Pair[], src: Store, dst: Store, apply: boolean): Promise<CopyResult> {
  const res: CopyResult = { pairs: pairs.length, same: 0, missing: 0, differs: 0, copied: 0, verified: 0, old_missing: 0, size_note: 0,
    too_big: 0, not_pdf: 0, failed: 0, errors: [], examples: [] };
  const ex = (p: Pair, what: string) => { if (res.examples.length < 30) res.examples.push(`${p.kind} ${p.old_id.slice(0, 8)} ${what}`); };
  const limits = new Map<string, { max: number; pdfOnly: boolean }>();
  for (const b of [RECORD_BUCKET, EXEMPLAR_BUCKET, MAT_BUCKET]) if (pairs.some((p) => p.to[0] === b.id)) {
    if (apply) await ensurePrivate(dst, b);
    limits.set(b.id, await limitOf(dst, b));
  }
  for (const p of pairs) {
    // 한 파일이 실패해도 멈추지 않는다: 실패 수·오류 글을 남기고 다음 파일로
    try { await one(p); } catch (e) {
      res.failed++;
      const m = redact(String((e as Error)?.message ?? e), [dst.key, src.key, dst.url, src.url], [p.from[1], p.to[1]]);
      if (!res.errors.includes(m) && res.errors.length < 10) res.errors.push(m);
      ex(p, `실패: ${m}`);
    }
  }
  return res;

  async function one(p: Pair): Promise<void> {
    const old = await getFile(src, ...p.from);
    if (!old) { res.old_missing++; ex(p, "옛 저장소에 파일 없음"); return; }
    if (old.length !== p.size) { res.size_note++; ex(p, "옛 DB 크기 칸과 실제 크기 다름"); }
    const fp = await sha256Bytes(old), now = await getFile(dst, ...p.to);
    if (now) {
      if (now.length === old.length && await sha256Bytes(now) === fp) res.same++;
      else { res.differs++; ex(p, "W-HUB 에 다른 파일이 있음(덮지 않음 — 옛 쪽에서 PDF 가 바뀌었으면 옮기기 결과 pdf_changed 와 맞춰 봄)"); }
      return;
    }
    // 못 올리는 파일은 올려 보지 않고 따로 셈(옛 번호 앞 8자리·크기만 — 이름·경로 없음)
    const lim = limits.get(p.to[0]);
    if (lim && old.length > lim.max) { res.too_big++; ex(p, `크기 ${old.length}바이트 > 한도 ${lim.max}바이트(건너뜀)`); return; }
    if (lim?.pdfOnly && !isPdf(old)) { res.not_pdf++; ex(p, `PDF 가 아님 · 크기 ${old.length}바이트(건너뜀)`); return; }
    // 결과 칸은 겹치지 않는다(검수 K7 PR #78 중간 1): check 는 missing(올릴 것), copy 는 올리고 다시 받아 맞으면 copied·verified,
    // 올리기·다시 받기·맞추기 가운데 하나라도 실패하면 failed 하나로만 센다 → same+differs+old_missing+too_big+not_pdf+failed+(missing|copied) = pairs
    if (!apply) { res.missing++; return; }
    await putFile(dst, ...p.to, old);
    const back = await getFile(dst, ...p.to);
    if (!back || back.length !== old.length || await sha256Bytes(back) !== fp) throw new Error("올린 뒤 다시 받은 파일의 크기·지문이 옛 파일과 다릅니다.");
    res.copied++; res.verified++;
  }
}

/** 옛 저장소에 있지만 옛 표의 어느 줄에도 이어지지 않은 파일 수(옮기지 않음 — 건수만 보고). 옛 저장소마다 */
export async function unlinkedOf(data: ExtractResult, src: Store, rules = FILE_JOBS.record.rules): Promise<Record<string, number>> {
  const rows = data.rows as Record<string, unknown>[], out: Record<string, number> = {};
  for (const u of rules) {
    const linked = new Set(rows.filter((r) => r.t === u.t && r[u.pathKey] && (!u.keep || u.keep(r))).map((r) => String(r[u.pathKey])));
    out[u.oldBucket] = (await listAll(src, u.oldBucket)).filter((p) => !linked.has(p)).length;
  }
  return out;
}

/** 새 자리의 파일 위치 → 옛 번호(이 규칙의 자리·이름 모양이 아니면 null) */
export function oldIdOf(u: FileRule, path: string): string | null {
  const seg = path.split("/"), name = seg[seg.length - 1];
  if (seg.length !== (u.perStudent ? 2 : 1) || !name.startsWith(u.newPrefix) || !name.endsWith(".pdf")) return null;
  return name.slice(u.newPrefix.length, -4) || null;
}
/** W-HUB 가 가리키는 파일 전부('<저장소>/<위치>'). 저장소·위치 칸이 둘 다 있는 표를 모두 찾아 읽는다 — 앞으로 생길 표도(읽기만) */
export async function filesInUse(sql: postgres.Sql | postgres.TransactionSql): Promise<Set<string>> {
  const tabs = await sql`select format('%I.%I', n.nspname, c.relname) as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
      and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'storage_bucket' and not a.attisdropped)
      and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'storage_path' and not a.attisdropped) order by 1`;
  const names = tabs.map((r) => String(r.t));
  for (const need of LOCK_TABLES) if (!names.includes(need)) throw new Error(`W-HUB 의 파일 표 ${need} 를 찾지 못해 멈췄습니다. 아무것도 지우지 않았습니다.`);
  const out = new Set<string>();
  for (const t of names) for (const r of await sql.unsafe(`select storage_bucket as b, storage_path as p from ${t} where storage_path is not null`)) out.add(`${r.b}/${r.p}`);
  return out;
}
const LOCK_TABLES = ["admission.exemplar_files", "admission.materials", "admission.record_files"];
/** 지우는 동안 W-HUB 파일 표에 새 줄이 들어오지 않게 잠그고(읽기는 됨, 5초 안에 못 잠그면 멈춤) 쓰는 파일을 다시 읽어 넘긴다 */
export async function lockedFiles<T>(tx: postgres.TransactionSql, fn: (now: Set<string>) => Promise<T>): Promise<T> {
  await tx`set local lock_timeout = '5s'`;
  await tx.unsafe(`lock table ${LOCK_TABLES.join(", ")} in share mode`);
  return await fn(await filesInUse(tx));
}

export interface UndoFiles { listed: number; kept_in_use: number; kept_no_old: number; kept_differs: number; would_remove?: number; removed?: number; kept_now_in_use?: number; failed: number; errors: string[]; examples: string[] }
/** 올린 파일 되돌리기(규칙은 머리말 undo ①②③). 결과 칸은 겹치지 않는다: kept_* + failed + (would_remove | removed) = listed */
export async function undoFiles(data: ExtractResult, src: Store, dst: Store, o: {
  rules: FileRule[]; inUse: Set<string>; apply: boolean; locked: <T>(fn: (now: Set<string>) => Promise<T>) => Promise<T>; onPlan?: (gone: string[]) => void | Promise<void>;
}): Promise<UndoFiles> {
  const rows = data.rows as Record<string, unknown>[];
  const res: UndoFiles = { listed: 0, kept_in_use: 0, kept_no_old: 0, kept_differs: 0, failed: 0, errors: [], examples: [] };
  const ex = (label: string, id: string, what: string) => { if (res.examples.length < 30) res.examples.push(`${label} ${id.slice(0, 8)} ${what}`); };
  const failOne = (label: string, id: string, e: unknown, paths: string[]) => {
    res.failed++;
    const m = redact(String((e as Error)?.message ?? e), [dst.key, src.key, dst.url, src.url], paths);
    if (!res.errors.includes(m) && res.errors.length < 10) res.errors.push(m);
    ex(label, id, `실패: ${m}`);
  };
  const gone: { u: FileRule; id: string; path: string }[] = [];
  for (const u of o.rules) {
    const old = new Map(rows.filter((r) => r.t === u.t && r[u.pathKey] && (!u.keep || u.keep(r))).map((r) => [String(r.id), String(r[u.pathKey])]));
    for (const path of await listAll(dst, u.newBucket)) {
      const id = oldIdOf(u, path), from = id == null ? undefined : old.get(id);
      if (id == null || from === undefined) continue; // 이 작업이 올린 것이 아님(화면에서 올린 파일·다른 작업 것)
      res.listed++;
      if (o.inUse.has(`${u.newBucket}/${path}`)) { res.kept_in_use++; continue; }
      try {
        const was = await getFile(src, u.oldBucket, from);
        if (!was) { res.kept_no_old++; ex(u.label, id, "옛 저장소에 파일이 없어 남김(다시 올릴 수 없음)"); continue; }
        const now = await getFile(dst, u.newBucket, path);
        if (!now || now.length !== was.length || await sha256Bytes(now) !== await sha256Bytes(was)) { res.kept_differs++; ex(u.label, id, "옛 파일과 내용이 달라 남김"); continue; }
        gone.push({ u, id, path });
      } catch (e) { failOne(u.label, id, e, [from, path]); }
    }
  }
  await o.onPlan?.(gone.map((g) => `${g.u.label} ${g.u.newBucket}/${g.path}`));
  if (!o.apply) return { ...res, would_remove: gone.length };
  let removed = 0, late = 0;
  if (gone.length) await o.locked(async (now) => {
    const go = gone.filter((g) => !now.has(`${g.u.newBucket}/${g.path}`));
    late = gone.length - go.length;
    // CLI 길은 한 번 부를 때마다 몇 초라 저장소마다 묶어 지운다(표를 잠그는 시간을 줄임). 지워졌는지는 어느 길이든 하나씩 본다
    const parts = dst.cli ? [...new Set(go.map((g) => g.u.newBucket))].map((b) => go.filter((g) => g.u.newBucket === b)) : go.map((g) => [g]);
    for (const part of parts) {
      let err: unknown;
      try { await removeFiles(dst, part[0].u.newBucket, part.map((g) => g.path)); } catch (e) { err = e; }
      for (const g of part) {
        try {
          if (await sizeOf(dst, g.u.newBucket, g.path) != null) throw err ?? new Error("지웠다고 했지만 파일이 아직 있습니다.");
          removed++;
        } catch (e) { failOne(g.u.label, g.id, e, part.map((x) => x.path)); }
      }
    }
  });
  return { ...res, removed, kept_now_in_use: late };
}

if (import.meta.main) {
  const [cmd] = Deno.args.filter((a) => !a.startsWith("--"));
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  const apply = Deno.args.includes("--apply");
  if (cmd !== "check" && cmd !== "copy" && cmd !== "undo") { console.log("사용: deno run -A tools/migrate/record_files_copy.ts check|copy|undo [--apply(undo 만)] [--job=record|sci|ysie] --source=… --target=… [--storage=cli] [--live-ok=… --confirm-prod=… --approval=…]"); Deno.exit(2); }
  if (apply && cmd !== "undo") fail(new Error("--apply 는 undo 에만 씁니다(copy 는 그대로 올립니다). 아무것도 하지 않았습니다."));
  const widen = Deno.args.includes("--widen-bucket");
  if (widen && (cmd !== "copy" || !wantsCli(Deno.args))) fail(new Error("--widen-bucket 은 copy --storage=cli 에만 씁니다. 아무것도 하지 않았습니다."));
  const jobName = arg("job") ?? "record";
  const fj: FileJob = Object.hasOwn(FILE_JOBS, jobName) ? FILE_JOBS[jobName] : fail(new Error("--job 은 record·sci·ysie 가운데 하나입니다."));
  const srcDb = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgtDb = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!srcDb || !tgtDb) fail(new Error("--source·--target(또는 SOURCE_DB_URL·TARGET_DB_URL)이 필요합니다."));
  try { assertDifferent(srcDb!, tgtDb!); } catch (e) { fail(e); }
  const storeOf = async (side: "source" | "target", db: string | undefined): Promise<Store> => {
    if (wantsCli(Deno.args)) return cliStore(db, side);
    const n = side.toUpperCase();
    return { url: (await ask(`${n}_STORAGE_URL`)).replace(/\/+$/, ""), key: await ask(`${n}_STORAGE_KEY`) };
  };
  const src = await storeOf("source", srcDb).catch(fail), dst = await storeOf("target", tgtDb).catch(fail);
  if ((cmd === "copy" || apply) && (looksLive(tgtDb!) || looksLive(dst.url)) && arg("live-ok") !== fj.liveOk) fail(new Error(`넣는 곳이 실서버로 보입니다. 원장님 승인 뒤 --live-ok=<확인 글자> 를 함께 넘기세요. 아무것도 ${apply ? "지우지" : "올리지"} 않았습니다.`));
  if ((cmd === "copy" || apply) && (looksLive(tgtDb!) || looksLive(dst.url))) {
    try {
      const what = `파일 ${apply ? "지우기" : "올리기"}(${jobName})`;
      assertProdMark(what, tgtDb!, Deno.args);
      approveStore(dst, what, Deno.args);
    } catch (e) { fail(e); }
  }
  if (cmd === "undo" && src.url === dst.url) fail(new Error("옛 저장소와 W-HUB 저장소 주소가 같습니다. 아무것도 지우지 않았습니다."));
  const raw = await extract(fj.job, srcDb!).catch(fail);
  if (cmd === "undo") {
    // 접속은 볼 때와 지울 때 따로(임시 로그인 역할은 5분 — 파일을 견주는 동안 지날 수 있음)
    const session = async <T>(write: boolean, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> => {
      const t = await resolveTarget(tgtDb!), [url, o] = pgOptions(t), sql = url ? postgres(url, o) : postgres(o);
      try {
        return await sql.begin(async (tx) => {
          if (!write) await tx`set transaction read only`;
          if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
          await assertWhub(tx);
          return await fn(tx);
        }) as T;
      } finally { await sql.end(); }
    };
    const inUse = await session(false, (tx) => filesInUse(tx)).catch(fail);
    const r = await undoFiles(raw, src, dst, { rules: fj.rules, inUse, apply, locked: (fn) => session(true, (tx) => lockedFiles(tx, fn)),
      onPlan: async (gone) => {
        if (arg("list")) await Deno.writeTextFile(arg("list")!, gone.join("\n") + "\n", { createNew: true });
        console.log(`지울 파일 ${gone.length}개(이 도구가 올린 것 · 가리키는 줄 없음 · 옛 저장소에 같은 파일 있음)${apply ? " — 지웁니다." : ""}${arg("list") ? ` 목록: ${arg("list")}` : ""}`);
      } }).catch(fail);
    console.log(apply ? "되돌리기:" : "되돌리기 시험(지우지 않음):", JSON.stringify(r, null, 1));
    if (r.kept_in_use) console.log(`${r.kept_in_use}개는 W-HUB 줄이 아직 가리켜 남깁니다. 자료 되돌리기(run.ts undo ${fj.job.id} --apply)를 먼저 했는지 보세요.`);
    Deno.exit(r.failed ? 1 : 0);
  }
  const t = await resolveTarget(tgtDb!).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const pairs = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await pairsOf(tx, raw, fj.rules);
    }).catch(fail);
    if (widen) {
      const w = await cliWidenBucket(dst, RECORD_BUCKET).catch(fail);
      console.log(w ? `저장소 ${RECORD_BUCKET.id} 한도: ${w[0]} → ${w[1]}바이트` : `저장소 ${RECORD_BUCKET.id} 한도는 그대로입니다(이미 서버 규칙만큼 넓음).`);
    }
    const r = await copyFiles(pairs, src, dst, cmd === "copy").catch(fail);
    const unlinked = await unlinkedOf(raw, src, fj.rules).catch(fail);
    console.log(JSON.stringify({ ...r, old_unlinked: unlinked }, null, 1));
    // too_big·not_pdf 는 알고 건너뛴 것(수·예시로 보고) — 끝 코드는 실패·다름·옛 파일 없음·확인 안 맞음일 때만 1
    if (r.failed || r.differs || r.old_missing || (cmd === "copy" && r.verified !== r.copied)) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
