// 옛 생기부분석 저장소 파일 → W-HUB 저장소(6-7). 생기부 PDF(옛 'records' → W-HUB 'records')·합격 사례 원본(옛 'exemplar-pdfs' → W-HUB 'exemplars').
//   어느 파일을 어디로: 옮기기 작업(jobs/record.ts)이 원본에서 뽑은 줄(옛 저장 위치)과 W-HUB 에 넣은 줄(legacy_key 로 찾은 새 저장 위치)을 짝짓는다.
//   check(기본): 아무것도 쓰지 않는다. 짝마다 옛 파일을 내려받아 크기·sha256 을 재고, W-HUB 쪽에 같은 파일이 있는지(same) · 없는지(missing) · 다른지(differs) 센다.
//   copy: 없는 것만 올린다(있는 파일은 덮지 않음 — 다르면 differs 로 알리고 멈추지 않음). 올린 뒤 다시 내려받아 크기·sha256 이 옛 파일과 같은지 본다.
//   옮기기·대조는 옛 표의 줄 기준이다. 옛 저장소에 있지만 어느 줄에도 이어지지 않은 파일은 옮기지 않고 저장소마다 건수만 낸다(old_unlinked, 목록 읽기만).
//   옛 DB 의 크기 칸과 실제 파일 크기가 다르면 size_note 로 센다. 저장소 주소·서비스 키는 실행할 때 사람이 넘긴다
//   (SOURCE_STORAGE_URL·SOURCE_STORAGE_KEY·TARGET_STORAGE_URL·TARGET_STORAGE_KEY, 없으면 묻는다 — 화면·셸 기록에 안 남음). 코드에 주소·키 없음.
//   W-HUB 저장소가 없으면 서버와 같은 규칙(비공개·PDF·18MB)으로 만들고, 공개로 되어 있으면 쓰지 않고 멈춘다.
//   copy 를 실서버로 보이는 곳(localhost 가 아닌 주소)에 하려면 --live-ok=<jobs/record.ts LIVE_OK> 가 있어야 한다.
//   출력은 개수와 옛 번호 앞 8자리만(파일 이름·학생 이름 없음).
// 사용: deno run -A tools/migrate/record_files_copy.ts check|copy --source=<옛 DB> --target=<W-HUB DB> [--live-ok=…]
import postgres from "postgres";
import { pgOptions } from "./conn.ts";
import { assertDifferent, assertWhub, explain, extract, looksLive, resolveTarget } from "./run.ts";
import { parseExtract } from "./lib.ts";
import job, { LIVE_OK, REF } from "./jobs/record.ts";
import { RECORD_BUCKET } from "../../supabase/functions/api/lib/admission_scope.ts";
import { EXEMPLAR_BUCKET } from "../../supabase/functions/api/lib/admission_exemplar.ts";

export interface Store { url: string; key: string }
export interface Pair { kind: "file" | "xfile"; old_id: string; from: [string, string]; to: [string, string]; size: number }
export interface CopyResult { pairs: number; same: number; missing: number; differs: number; copied: number; verified: number; old_missing: number; size_note: number; examples: string[] }
/** 옛 저장소 이름(52번 8-2) */
export const OLD_BUCKET = { file: "records", xfile: "exemplar-pdfs" };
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
async function putFile(s: Store, bucket: string, path: string, bytes: Uint8Array): Promise<void> {
  const r = await fetch(`${s.url}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${enc(path)}`, { method: "POST", headers: head(s) });
  const d = await r.json().catch(() => ({})) as { url?: string };
  if (!r.ok || !d.url) throw new Error(`올릴 주소를 받지 못했습니다(${r.status}).`);
  const up = await fetch(`${s.url}/storage/v1${d.url}`, { method: "PUT", headers: { "content-type": "application/pdf" }, body: bytes as Uint8Array<ArrayBuffer> });
  await up.body?.cancel();
  if (!up.ok) throw new Error(`파일을 올리지 못했습니다(${up.status}).`);
}

/** 짝 만들기: 원본 줄(옛 위치) + W-HUB 줄(legacy_key → 새 위치). W-HUB 에 줄이 없는 것(확인 필요 학생 등)은 짝이 없다 */
export async function pairsOf(sql: postgres.Sql | postgres.TransactionSql, raw: unknown): Promise<Pair[]> {
  const rows = parseExtract(raw).rows as { t: string; id: string; path: string | null; size: number }[];
  const w = new Map((await sql`select legacy_key, storage_bucket, storage_path from admission.record_files where legacy_key like ${REF.file + "%"} and storage_path is not null
    union all select legacy_key, storage_bucket, storage_path from admission.exemplar_files where legacy_key like ${REF.xfile + "%"}`).map((r) => [r.legacy_key, [r.storage_bucket, r.storage_path]]));
  const out: Pair[] = [];
  for (const r of rows) {
    if ((r.t !== "file" && r.t !== "xfile") || !r.path) continue;
    const to = w.get((r.t === "file" ? REF.file : REF.xfile) + r.id) as [string, string] | undefined;
    if (to) out.push({ kind: r.t, old_id: r.id, from: [OLD_BUCKET[r.t], r.path], to, size: Number(r.size) });
  }
  return out;
}

export async function copyFiles(pairs: Pair[], src: Store, dst: Store, apply: boolean): Promise<CopyResult> {
  const res: CopyResult = { pairs: pairs.length, same: 0, missing: 0, differs: 0, copied: 0, verified: 0, old_missing: 0, size_note: 0, examples: [] };
  const ex = (p: Pair, what: string) => { if (res.examples.length < 30) res.examples.push(`${p.kind === "file" ? "생기부" : "사례 원본"} ${p.old_id.slice(0, 8)} ${what}`); };
  if (apply) for (const b of [RECORD_BUCKET, EXEMPLAR_BUCKET]) if (pairs.some((p) => p.to[0] === b.id)) await ensurePrivate(dst, b);
  for (const p of pairs) {
    const old = await getFile(src, ...p.from);
    if (!old) { res.old_missing++; ex(p, "옛 저장소에 파일 없음"); continue; }
    if (old.length !== p.size) { res.size_note++; ex(p, "옛 DB 크기 칸과 실제 크기 다름"); }
    const fp = await sha256Bytes(old), now = await getFile(dst, ...p.to);
    if (now) {
      if (now.length === old.length && await sha256Bytes(now) === fp) res.same++;
      else { res.differs++; ex(p, "W-HUB 에 다른 파일이 있음(덮지 않음)"); }
      continue;
    }
    res.missing++;
    if (!apply) continue;
    await putFile(dst, ...p.to, old);
    res.copied++;
    const back = await getFile(dst, ...p.to);
    if (back && back.length === old.length && await sha256Bytes(back) === fp) res.verified++;
    else ex(p, "올린 뒤 크기·지문이 다름");
  }
  return res;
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
export async function unlinkedOf(raw: unknown, src: Store): Promise<Record<string, number>> {
  const rows = parseExtract(raw).rows as { t: string; path: string | null }[], out: Record<string, number> = {};
  for (const [t, bucket] of Object.entries(OLD_BUCKET)) {
    const linked = new Set(rows.filter((r) => r.t === t && r.path).map((r) => r.path!));
    out[bucket] = (await listAll(src, bucket)).filter((p) => !linked.has(p)).length;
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
  if (cmd !== "check" && cmd !== "copy") { console.log("사용: deno run -A tools/migrate/record_files_copy.ts check|copy --source=… --target=… [--live-ok=…]"); Deno.exit(2); }
  const srcDb = arg("source") ?? Deno.env.get("SOURCE_DB_URL"), tgtDb = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!srcDb || !tgtDb) fail(new Error("--source·--target(또는 SOURCE_DB_URL·TARGET_DB_URL)이 필요합니다."));
  try { assertDifferent(srcDb!, tgtDb!); } catch (e) { fail(e); }
  const src = { url: (await ask("SOURCE_STORAGE_URL").catch(fail)).replace(/\/+$/, ""), key: await ask("SOURCE_STORAGE_KEY").catch(fail) };
  const dst = { url: (await ask("TARGET_STORAGE_URL").catch(fail)).replace(/\/+$/, ""), key: await ask("TARGET_STORAGE_KEY").catch(fail) };
  if (cmd === "copy" && (looksLive(tgtDb!) || looksLive(dst.url)) && arg("live-ok") !== LIVE_OK) fail(new Error("넣는 곳이 실서버로 보입니다. 원장님 승인 뒤 --live-ok=<확인 글자> 를 함께 넘기세요. 아무것도 올리지 않았습니다."));
  const raw = await extract(job, srcDb!).catch(fail);
  const t = await resolveTarget(tgtDb!).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const pairs = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await pairsOf(tx, raw);
    }).catch(fail);
    const r = await copyFiles(pairs, src, dst, cmd === "copy").catch(fail);
    const unlinked = await unlinkedOf(raw, src).catch(fail);
    console.log(JSON.stringify({ ...r, old_unlinked: unlinked }, null, 1));
    if (r.differs || r.old_missing || (cmd === "copy" && r.verified !== r.copied)) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
