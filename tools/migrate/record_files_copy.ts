// 옛 사이트 저장소 파일 → W-HUB 저장소. --job=record(기본, 6-7 생기부분석): 생기부 PDF(옛 'records' → 'records')·합격 사례 원본(옛 'exemplar-pdfs' → 'exemplars').
//   --job=sci(6-12 과학고): 생기부 PDF(옛 'sci_student_records' → 'records')·입학요강·기출(옛 'sci_school_materials' → 'materials'). 짝 규칙은 FILE_JOBS 한 곳.
//   --job=ysie(7-C-2 외고·국제고, 작업공간 B): 생기부 PDF(옛 'student_records' → 'records')·입학요강(옛 'school_materials' → 'materials', 종류 guide — 기출 없음).
//   어느 파일을 어디로: 옮기기 작업(jobs/record.ts·sci.ts·ysie.ts)이 원본에서 뽑은 줄(옛 저장 위치)과 W-HUB 에 넣은 줄(legacy_key 로 찾은 새 저장 위치)을 짝짓는다.
//   check(기본): 아무것도 쓰지 않는다. 짝마다 옛 파일을 내려받아 크기·sha256 을 재고, W-HUB 쪽에 같은 파일이 있는지(same) · 없는지(missing) · 다른지(differs) 센다.
//   copy: 없는 것만 올린다(있는 파일은 덮지 않음 — 다르면 differs 로 알리고 멈추지 않음). 올린 뒤 다시 내려받아 크기·sha256 이 옛 파일과 같은지 본다.
//   결과 칸은 겹치지 않는다: same+differs+old_missing+too_big+not_pdf+failed + (check 면 missing, copy 면 copied) = pairs. verified 는 copied 와 같다(맞춰 본 것만 copied).
//   올리기 전에 W-HUB 저장소의 한도(크기·종류 — 저장소 설정, 없으면 서버 규칙 18MB·PDF)를 먼저 보고, 못 올리는 파일은 건너뛰어 too_big·not_pdf 로 센다
//   (check 에서도 같은 수). 한 파일이 실패해도 멈추지 않고 끝까지 간 뒤 failed 와 서버가 준 오류 글(경로·키 없이)을 errors 에 적고 exit 1.
//   옮기기·대조는 옛 표의 줄 기준이다. 옛 저장소에 있지만 어느 줄에도 이어지지 않은 파일은 옮기지 않고 저장소마다 건수만 낸다(old_unlinked, 목록 읽기만).
//   옛 DB 의 크기 칸과 실제 파일 크기가 다르면 size_note 로 센다. 저장소 주소·서비스 키는 실행할 때 사람이 넘긴다
//   (SOURCE_STORAGE_URL·SOURCE_STORAGE_KEY·TARGET_STORAGE_URL·TARGET_STORAGE_KEY, 없으면 묻는다 — 화면·셸 기록에 안 남음). 코드에 주소·키 없음.
//   W-HUB 저장소가 없으면 서버와 같은 규칙(비공개·PDF·18MB)으로 만들고, 공개로 되어 있으면 쓰지 않고 멈춘다.
//   copy 를 실서버로 보이는 곳(localhost 가 아닌 주소)에 하려면 --live-ok=<그 작업 파일의 LIVE_OK> 가 있어야 한다.
//   출력은 개수와 옛 번호 앞 8자리만(파일 이름·학생 이름 없음).
// 사용: deno run -A tools/migrate/record_files_copy.ts check|copy [--job=record|sci|ysie] --source=<옛 DB> --target=<W-HUB DB> [--live-ok=…]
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
import { RECORD_BUCKET } from "../../supabase/functions/api/lib/admission_scope.ts";
import { EXEMPLAR_BUCKET } from "../../supabase/functions/api/lib/admission_exemplar.ts";

export interface Store { url: string; key: string }
/** 옮기기 작업마다 파일 짝 규칙: 원본 줄 종류(t) → 옛 저장소 · W-HUB 표 · 옛 번호 열쇠 앞머리 · 원본 줄의 위치·크기 칸 */
export interface FileRule { t: string; oldBucket: string; table: "record_files" | "exemplar_files" | "materials"; ref: string; pathKey: string; sizeKey: string; label: string; keep?: (r: Record<string, unknown>) => boolean }
export interface FileJob { job: Job; liveOk: string; rules: FileRule[] }
export const FILE_JOBS: Record<string, FileJob> = {
  record: { job: recordJob, liveOk: RECORD_OK, rules: [
    { t: "file", oldBucket: "records", table: "record_files", ref: REF.file, pathKey: "path", sizeKey: "size", label: "생기부" },
    { t: "xfile", oldBucket: "exemplar-pdfs", table: "exemplar_files", ref: REF.xfile, pathKey: "path", sizeKey: "size", label: "사례 원본" }] },
  // 6-12 과학고: 생기부 PDF 는 학생 줄의 record_link 에서 푼 위치(rpath), 입학요강·기출은 옛 저장소 목록 줄(obj) 그대로
  sci: { job: sciJob, liveOk: SCI_OK, rules: [
    { t: "student", oldBucket: OLD_REC_BUCKET, table: "record_files", ref: SCI_REF.rec, pathKey: "rpath", sizeKey: "rsize", label: "생기부" },
    { t: "obj", oldBucket: OLD_MAT_BUCKET, table: "materials", ref: SCI_REF.mat, pathKey: "name", sizeKey: "size", label: "입학요강·기출", keep: (r) => r.bucket === OLD_MAT_BUCKET }] },
  // 7-C-2 외고·국제고: 생기부는 과학고와 같은 모양(rpath), 입학요강은 옛 저장소 목록 줄(obj) 가운데 school_materials 것 — W-HUB 줄은 legacy_key 'ysie.rec:'·'ysie.mat:' 로만 찾는다
  ysie: { job: ysieJob, liveOk: YSIE_OK, rules: [
    { t: "student", oldBucket: YSIE_REC_BUCKET, table: "record_files", ref: YSIE_REF.rec, pathKey: "rpath", sizeKey: "rsize", label: "생기부" },
    { t: "obj", oldBucket: YSIE_MAT_BUCKET, table: "materials", ref: YSIE_REF.mat, pathKey: "name", sizeKey: "size", label: "입학요강", keep: (r) => r.bucket === YSIE_MAT_BUCKET }] },
};
export interface Pair { kind: string; old_id: string; from: [string, string]; to: [string, string]; size: number }
export interface CopyResult { pairs: number; same: number; missing: number; differs: number; copied: number; verified: number; old_missing: number; size_note: number;
  too_big: number; not_pdf: number; failed: number; errors: string[]; examples: string[] }
/** 옛 저장소 이름(52번 8-2) */
const head = (s: Store) => ({ authorization: `Bearer ${s.key}`, apikey: s.key });
/** 파일 지문(sha256, 16진) */
export async function sha256Bytes(b: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

async function getFile(s: Store, bucket: string, path: string): Promise<Uint8Array | null> {
  const r = await fetch(`${s.url}/storage/v1/object/${encodeURIComponent(bucket)}/${enc(path)}`, { headers: head(s) });
  if (!r.ok) { await r.body?.cancel(); if (r.status === 400 || r.status === 404) return null; throw new Error(`저장소에서 파일을 받지 못했습니다(${r.status}).`); }
  return new Uint8Array(await r.arrayBuffer());
}
async function ensurePrivate(s: Store, b: { id: string; maxBytes: number; mime: string[] }): Promise<void> {
  const got = await fetch(`${s.url}/storage/v1/bucket/${encodeURIComponent(b.id)}`, { headers: head(s) });
  if (got.ok) {
    const info = await got.json() as { public?: boolean };
    if (info.public !== false) throw new Error(`W-HUB 저장소 ${b.id} 가 공개로 되어 있어 쓰지 않습니다. 아무것도 올리지 않았습니다.`);
    return;
  }
  await got.body?.cancel();
  const made = await fetch(`${s.url}/storage/v1/bucket`, { method: "POST", headers: { ...head(s), "content-type": "application/json" },
    body: JSON.stringify({ id: b.id, name: b.id, public: false, file_size_limit: b.maxBytes, allowed_mime_types: b.mime }) });
  await made.body?.cancel();
  if (!made.ok && made.status !== 409) throw new Error(`W-HUB 저장소 ${b.id} 를 만들지 못했습니다(${made.status}).`);
}
/** 결과에 남길 오류 글에서 비밀값·주소·파일 경로를 지운다(검수 K7 PR #78 중간 2).
 *  경로는 통째·조각(2글자 이상 — 3글자 이름 포함)마다 날것·인코딩(경로식·encodeURIComponent) 모두, 주소(http…)·token= 은 모양으로 지운다 */
export function redact(text: string, secrets: string[], paths: string[], max = 160): string {
  const cut = new Set<string>();
  for (const s of secrets) if (s) cut.add(s);
  for (const p of paths) {
    if (!p) continue;
    for (const v of [p, enc(p), encodeURIComponent(p)]) cut.add(v);
    for (const seg of p.split("/")) if (seg.length >= 2) { cut.add(seg); cut.add(encodeURIComponent(seg)); }
  }
  let t = String(text ?? "");
  for (const c of [...cut].sort((a, b) => b.length - a.length)) t = t.split(c).join("…");
  return t.replace(/https?:\/\/[^\s"'()<>]+/gi, "…").replace(/token=[^\s&"']+/gi, "token=…").slice(0, max);
}
/** 저장소가 준 오류 글: error·message 칸만(지우기는 redact) */
async function errText(r: Response, s: Store, path: string): Promise<string> {
  const b = await r.json().catch(() => ({})) as { error?: unknown; message?: unknown };
  return redact([b.error, b.message].filter((x) => typeof x === "string" && x).join(" — "), [s.key, s.url], [path], 120);
}
async function putFile(s: Store, bucket: string, path: string, bytes: Uint8Array): Promise<void> {
  const r = await fetch(`${s.url}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${enc(path)}`, { method: "POST", headers: head(s) });
  if (!r.ok) throw new Error(`올릴 주소를 받지 못했습니다(${r.status}${await errText(r, s, path).then((t) => (t ? " " + t : ""))}).`);
  const d = await r.json().catch(() => ({})) as { url?: string };
  if (!d.url) throw new Error("올릴 주소를 받지 못했습니다(주소 없음).");
  const up = await fetch(`${s.url}/storage/v1${d.url}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes as Uint8Array<ArrayBuffer> });
  if (!up.ok) throw new Error(`파일을 올리지 못했습니다(${up.status}${await errText(up, s, path).then((t) => (t ? " " + t : ""))}).`);
  await up.body?.cancel();
}
/** W-HUB 저장소의 한도. 저장소 설정과 서버 규칙(18MB·PDF) 가운데 더 좁은 쪽(서버가 파일을 받을 때도 서버 규칙을 씀).
 *  저장소가 아직 없음(400·404)이면 서버 규칙, 그 밖의 오류(401·500 등)는 조용히 넘기지 않고 멈춘다(검수 K7 PR #78 낮음 2). 읽기만 */
async function limitOf(s: Store, b: { id: string; maxBytes: number; mime: string[] }): Promise<{ max: number; pdfOnly: boolean }> {
  const r = await fetch(`${s.url}/storage/v1/bucket/${encodeURIComponent(b.id)}`, { headers: head(s) });
  if (!r.ok) {
    await r.body?.cancel();
    if (r.status !== 400 && r.status !== 404) throw new Error(`W-HUB 저장소 ${b.id} 의 한도를 읽지 못했습니다(${r.status}). 아무것도 올리지 않았습니다.`);
    return { max: b.maxBytes, pdfOnly: b.mime.every((m) => m === "application/pdf") };
  }
  const info = await r.json().catch(() => ({})) as { file_size_limit?: number | null; allowed_mime_types?: string[] | null };
  const set = Number(info.file_size_limit), max = set > 0 ? Math.min(set, b.maxBytes) : b.maxBytes;
  const mime = info.allowed_mime_types?.length ? info.allowed_mime_types : b.mime;
  return { max, pdfOnly: b.mime.every((m) => m === "application/pdf") || (mime.length > 0 && mime.every((m) => m === "application/pdf")) };
}
/** PDF 인지: 서버(lib/admission_job.ts — 진단 전에 확인)와 똑같이, 앞 1024바이트 안에 '%PDF-' 가 통째로 있는지(검수 K7 PR #78 낮음 1).
 *  서버가 PDF 로 보지 않는 파일은 올려도 진단할 수 없으므로 같은 기준으로 거른다 */
export const isPdf = (b: Uint8Array) => new TextDecoder().decode(b.subarray(0, 1024)).indexOf("%PDF-") >= 0;

/** 짝 만들기: 원본 줄(옛 위치) + W-HUB 줄(legacy_key → 새 위치). W-HUB 에 줄이 없는 것(확인 필요 학생 등)은 짝이 없다 */
export async function pairsOf(sql: postgres.Sql | postgres.TransactionSql, data: ExtractResult, rules = FILE_JOBS.record.rules): Promise<Pair[]> {
  const rows = data.rows as Record<string, unknown>[], out: Pair[] = [];
  for (const u of rules) {
    const w = new Map((await sql.unsafe(`select legacy_key, storage_bucket, storage_path from admission.${u.table} where legacy_key like $1 and storage_path is not null`, [u.ref + "%"]))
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

/** 옛 저장소 한 곳의 파일 위치 전부(폴더를 따라 내려감, 100개씩). 읽기만 */
async function listAll(s: Store, bucket: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const r = await fetch(`${s.url}/storage/v1/object/list/${encodeURIComponent(bucket)}`, { method: "POST", headers: { ...head(s), "content-type": "application/json" },
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }) });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`옛 저장소 ${bucket} 목록을 받지 못했습니다(${r.status}).`); }
    const page = await r.json() as { name: string; id: string | null }[];
    for (const e of page) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...await listAll(s, bucket, path));
      else out.push(path);
    }
    if (page.length < 100) return out;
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

function ask(name: string): Promise<string> {
  const v = Deno.env.get(name);
  if (v) return Promise.resolve(v);
  return Promise.reject(new Error(`${name} 이 필요합니다. Git Bash 에서는 먼저 'read -rs ${name} && export ${name}' 로 넣으세요(입력이 안 보이고 셸 기록에 값이 남지 않음).`));
}

if (import.meta.main) {
  const [cmd] = Deno.args.filter((a) => !a.startsWith("--"));
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  if (cmd !== "check" && cmd !== "copy") { console.log("사용: deno run -A tools/migrate/record_files_copy.ts check|copy [--job=record|sci|ysie] --source=… --target=… [--live-ok=…]"); Deno.exit(2); }
  const jobName = arg("job") ?? "record";
  const fj: FileJob = Object.hasOwn(FILE_JOBS, jobName) ? FILE_JOBS[jobName] : fail(new Error("--job 은 record·sci·ysie 가운데 하나입니다."));
  const srcDb = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgtDb = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!srcDb || !tgtDb) fail(new Error("--source·--target(또는 SOURCE_DB_URL·TARGET_DB_URL)이 필요합니다."));
  try { assertDifferent(srcDb!, tgtDb!); } catch (e) { fail(e); }
  const src = { url: (await ask("SOURCE_STORAGE_URL").catch(fail)).replace(/\/+$/, ""), key: await ask("SOURCE_STORAGE_KEY").catch(fail) };
  const dst = { url: (await ask("TARGET_STORAGE_URL").catch(fail)).replace(/\/+$/, ""), key: await ask("TARGET_STORAGE_KEY").catch(fail) };
  if (cmd === "copy" && (looksLive(tgtDb!) || looksLive(dst.url)) && arg("live-ok") !== fj.liveOk) fail(new Error("넣는 곳이 실서버로 보입니다. 원장님 승인 뒤 --live-ok=<확인 글자> 를 함께 넘기세요. 아무것도 올리지 않았습니다."));
  const raw = await extract(fj.job, srcDb!).catch(fail);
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
    const r = await copyFiles(pairs, src, dst, cmd === "copy").catch(fail);
    const unlinked = await unlinkedOf(raw, src, fj.rules).catch(fail);
    console.log(JSON.stringify({ ...r, old_unlinked: unlinked }, null, 1));
    // too_big·not_pdf 는 알고 건너뛴 것(수·예시로 보고) — 끝 코드는 실패·다름·옛 파일 없음·확인 안 맞음일 때만 1
    if (r.failed || r.differs || r.old_missing || (cmd === "copy" && r.verified !== r.copied)) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
