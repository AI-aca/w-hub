// 온라인 진단 옛 미디어(이미지창고·오디오창고·로고/배너) → 비공개 저장소 bank-media 로 옮기는 계획·올리기·대조·되돌리기. 설계 Dg8 4-4·4-5 ①7·8·⑤, 대조표 55 7-1·7-3.
//   scanMedia(받은 루트 폴더) → 받은 파일 목록(폴더·상자·이름·크기·sha256·md5). 파일 읽기는 FsLike 로 받아 시험에서는 가짜 폴더를 쓴다.
//   attachIds(파일, 짝표) → 드라이브 파일 ID 를 붙인 MediaFile(diag_sheet.ts DiagSource 에 넣는 꼴). 내려받은 파일에는 드라이브 ID 가 없어서
//     짝표(folder·box·name·drive_id, 있으면 bytes·md5 — 드라이브 목록이 주는 크기·md5Checksum)로 잇는다. 짝짓기 규칙(짐작하지 않음):
//       ① 같은 폴더·상자·이름의 짝표 줄이 하나(크기·md5 가 적혀 있으면 그것도 맞아야 함)면 그 줄.
//       ② 이름으로 못 찾으면 같은 폴더·상자에서 md5(+크기)가 같은 줄이 하나일 때만(옛 사이트는 올린 사람의 파일 이름을 그대로 써서 —
//          API script.gs saveImg·saveAudio — 한 폴더에 같은 이름이 여럿일 수 있고, 내려받을 때 이름이 바뀔 수 있다).
//       ③ 후보가 둘 이상이거나 짝표 한 줄을 두 파일이 가리키면 '애매'로 알리고 잇지 않는다(drive_id 빈칸). 후보가 없으면 '짝 없음'.
//     짝이 없으면 drive_id 빈칸(사진 주소와 못 이음 → 끊어진 연결로 드러남). 빈칸 파일이 한 폴더에 여럿이어도 멈추지 않는다(경로는 내용 지문, 같은 내용이면 한 경로로 합침).
//   mediaPlan(parseDiag 결과 줄, 받은 파일) → 올릴 것(저장 경로·mime·크기·sha256·받은 파일 경로). 경로는 다시 돌려도 같은 값:
//     시험지 미디어 '{시험지 key}/{img|audio}/{드라이브 ID 또는 n-<sha256 앞 16자>}.{확장자}', 로고·배너 'brand/{logo|banner}.{확장자}'.
//     (설계 초안의 '{paper_id}/…/{media_id}' 는 DB 줄이 생긴 뒤에야 정해지는 값이라, 옮기기 전에 정할 수 있는 옛 key 로 둔다 — bank.media.storage_path 에 그대로 적는다)
//   ruleOf(계획 한 줄, 내용) → 화면에서 올릴 때와 같은 규칙(lib/bank_media_rules.ts: 30MB · 머리 바이트로 본 종류가 그림 PNG·JPG·GIF·WebP / 소리 MP3·M4A·WAV·OGG ·
//     이름 확장자의 종류와 같음)을 어기면 그 까닭. 어긴 파일은 올리지 않고 목록으로 알린다.
//   uploadPlan(계획, 저장소, 읽기, apply) → 올리기(apply 가 아니면 무엇을 할지만 셈). 같은 경로에 같은 크기·sha256 이 있으면 건너뜀, 다른 내용이 있으면 덮지 않고 '다름'.
//     한 파일이 실패해도 멈추지 않고 끝까지 간 뒤 실패 수·오류 글(경로·키 없이)을 따로 센다. 올린 뒤 다시 받아 크기·sha256 을 맞춰 본다.
//   compareMedia(계획, 저장소) → 경로마다 크기·sha256 전수 대조 + 저장소에만 있는 옮기기 모양 경로. '같음'일 때만 ok.
//   missingMedia(옮길 줄, 저장소) → diag.ts run --apply 가 DB 줄을 넣기 전에 보는 것: 줄이 가리킬 파일이 저장소에 없거나 크기가 다른 수(종류별). 순서는 파일 먼저, DB 줄 나중.
//   undoMedia(저장소, 쓰는 경로, apply) → 이 도구가 올린 모양(MIGRATED_PATH_RE — 화면이 올린 '<작업공간>/<번호>/<종류>/…' 와 겹치지 않음) 가운데
//     bank.media 의 어느 줄도 가리키지 않는 파일만 지운다. DB 줄 되돌리기(diag.ts undo)를 먼저 한 뒤에 쓴다.
// 실제 저장소(Supabase Storage REST — storage_rest.ts, record_files_copy.ts 와 같은 길)는 restStore, 시험은 memoryStore·가짜 저장소(tests/server/fake_storage.ts).
// 명령 줄은 diag_media_cli.ts(plan · run [--apply] · compare · undo [--apply]). 이 파일은 DB 에 닿지 않는다(DB 없는 시험이 가져옴).
import { createHash } from "node:crypto";
import { KIND_MIME, MEDIA_BUCKET, sniff } from "../../supabase/functions/api/lib/bank_media_rules.ts";
import { getFile, head, listSized, putFile, redact, removeFiles, sha256Bytes as sha256Of, type Store } from "./storage_rest.ts";
import type { MediaFile, Records } from "./diag_sheet.ts";

export type Box = "image" | "audio" | "brand";
export interface LocalFile { folder: string; backup: boolean; box: Box; name: string; path: string; bytes: number; sha256: string; md5: string }
export interface DirEntry { name: string; isFile: boolean; isDirectory: boolean }
export interface FsLike { readDir(p: string): Promise<DirEntry[]>; readFile(p: string): Promise<Uint8Array> }
/** 짝표 한 줄. bytes·md5 는 있으면 짝짓기에 쓴다(드라이브 목록의 size·md5Checksum) */
export interface ManifestRow { folder: string; box: Box; name: string; drive_id: string; bytes?: number; md5?: string }
export interface PlanItem { key: string; kind: Box; path: string; mime: string; bytes: number; sha256: string; local: string }
export interface MediaPlan { items: PlanItem[]; missing_local: string[]; notes: Record<string, number> }
export interface MediaStore {
  head(path: string): Promise<{ bytes: number; sha256: string } | null>;
  /** 새 경로에만 쓴다: 그 경로에 이미 파일이 있으면 덮지 않고 실패해야 한다(실제 저장소는 upsert 끔 — head 와 put 사이 경합 대비) */
  put(path: string, data: Uint8Array, mime: string): Promise<void>;
  /** 옮기기 모양(MIGRATED_PATH_RE) 경로와 크기(알면, 모르면 -1) */
  list(): Promise<[string, number][]>;
  /** 지우기. 지운 수 */
  remove(paths: string[]): Promise<number>;
}

export const BOX_DIR: Record<"image" | "audio", string> = { image: "이미지창고", audio: "오디오창고" };
const BACKUP_DIR = "백업", SKIP_DIRS = ["System_Assets"];
const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm", aac: "audio/aac",
};
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

export const sha256Bytes = sha256Of;
/** md5(16진) — 드라이브 목록의 md5Checksum 과 맞춰 보는 용도로만(지문 대조는 sha256) */
export const md5Bytes = (b: Uint8Array): string => createHash("md5").update(b).digest("hex");
/** 확장자(소문자, 영숫자만). 없으면 'bin' */
export function extOf(name: string): string {
  const m = name.match(/\.([A-Za-z0-9]{1,8})$/);
  return m ? m[1].toLowerCase() : "bin";
}
export const mimeOf = (name: string) => MIME[extOf(name)] ?? "application/octet-stream";
/** 루트 로고·배너 파일인지(academy_logo.* · academy_banner.*) */
export const brandRole = (name: string): "logo" | "banner" | null => (/^academy_logo\./i.test(name) ? "logo" : /^academy_banner\./i.test(name) ? "banner" : null);

export const denoFs: FsLike = {
  readDir: async (p) => { const out: DirEntry[] = []; for await (const e of Deno.readDir(p)) out.push({ name: e.name, isFile: e.isFile, isDirectory: e.isDirectory }); return out; },
  readFile: (p) => Deno.readFile(p),
};

/** 받은 루트 폴더 → 받은 파일 목록. 루트: 로고·배너 파일 · 시험지 폴더({A|B}_…) · 백업/ 안 지운 시험지 폴더 */
export async function scanMedia(root: string, fs: FsLike = denoFs): Promise<{ files: LocalFile[]; notes: Record<string, number> }> {
  const files: LocalFile[] = [], notes: Record<string, number> = {};
  const add = async (folder: string, backup: boolean, box: Box, name: string, path: string) => {
    const b = await fs.readFile(path);
    files.push({ folder, backup, box, name, path, bytes: b.length, sha256: await sha256Bytes(b), md5: md5Bytes(b) });
  };
  const paper = async (dir: string, folder: string, backup: boolean) => {
    const names = new Set((await fs.readDir(dir)).filter((e) => e.isDirectory).map((e) => e.name));
    for (const box of ["image", "audio"] as const) {
      if (!names.has(BOX_DIR[box])) { bump(notes, `${BOX_DIR[box]} 없는 시험지 폴더`); continue; }
      for (const e of await fs.readDir(`${dir}/${BOX_DIR[box]}`)) {
        if (e.isFile) await add(folder, backup, box, e.name, `${dir}/${BOX_DIR[box]}/${e.name}`);
        else bump(notes, "창고 안 하위 폴더(읽지 않음)");
      }
    }
  };
  for (const e of await fs.readDir(root)) {
    if (e.isFile) { if (brandRole(e.name)) await add("", false, "brand", e.name, `${root}/${e.name}`); continue; }
    if (!e.isDirectory || SKIP_DIRS.includes(e.name)) continue;
    if (e.name === BACKUP_DIR) { for (const b of await fs.readDir(`${root}/${e.name}`)) if (b.isDirectory) await paper(`${root}/${e.name}/${b.name}`, b.name, true); continue; }
    if (/^[AB]_/.test(e.name)) await paper(`${root}/${e.name}`, e.name, false);
    else bump(notes, "시험지 폴더 꼴이 아닌 폴더(읽지 않음)");
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files, notes };
}

/** 받은 파일 + 짝표 → 폴더마다 images·audios 와 로고·배너(MediaFile). 짝 없는·애매한 파일은 drive_id 빈칸(규칙은 머리 주석 ①~③).
 *  no_id = 드라이브 ID 를 못 붙인 시험지 미디어 수(로고·배너는 드라이브 ID 가 필요 없어 세지 않음) · unused = 어떤 받은 파일과도 안 맞은 짝표 줄 수 ·
 *  dup = 같은 파일(같은 폴더·상자·이름·드라이브 ID)을 두 번 적은 짝표 줄 수 · ambiguous·unmatched = 애매한·짝 없는 시험지 미디어('폴더/상자/이름') */
export function attachIds(files: LocalFile[], manifest: ManifestRow[]): {
  folders: Map<string, { images: MediaFile[]; audios: MediaFile[] }>; brand: MediaFile[]; no_id: number; unused: number; dup: number;
  ambiguous: string[]; unmatched: string[];
} {
  const Z = "\u0000";
  const rows: ManifestRow[] = [], byName = new Map<string, number[]>(), byMd5 = new Map<string, number[]>(), seen = new Set<string>();
  let dup = 0;
  for (const m of manifest) {
    const same = [m.folder, m.box, m.name, m.drive_id].join(Z);
    if (seen.has(same)) { dup++; continue; }
    seen.add(same);
    const i = rows.push(m) - 1;
    const kn = [m.folder, m.box, m.name].join(Z);
    byName.set(kn, [...(byName.get(kn) ?? []), i]);
    if (m.md5) { const km = [m.folder, m.box, m.md5.toLowerCase()].join(Z); byMd5.set(km, [...(byMd5.get(km) ?? []), i]); }
  }
  const fits = (m: ManifestRow, f: LocalFile) => (m.bytes == null || Number(m.bytes) === f.bytes) && (!m.md5 || m.md5.toLowerCase() === f.md5);
  // 파일마다 후보(①이름 → ②내용). 둘 이상이면 애매
  const pick = files.map((f): number | "many" | null => {
    const named = (byName.get([f.folder, f.box, f.name].join(Z)) ?? []).filter((i) => fits(rows[i], f));
    if (named.length === 1) return named[0];
    if (named.length > 1) return "many";
    const byContent = (byMd5.get([f.folder, f.box, f.md5].join(Z)) ?? []).filter((i) => fits(rows[i], f));
    return byContent.length === 1 ? byContent[0] : byContent.length > 1 ? "many" : null;
  });
  // 짝표 한 줄을 두 파일이 가리키면 둘 다 애매
  const claims = new Map<number, number>();
  for (const p of pick) if (typeof p === "number") claims.set(p, (claims.get(p) ?? 0) + 1);
  const folders = new Map<string, { images: MediaFile[]; audios: MediaFile[] }>(), brand: MediaFile[] = [], ambiguous: string[] = [], unmatched: string[] = [];
  let no_id = 0;
  files.forEach((f, n) => {
    const p = pick[n], ok = typeof p === "number" && claims.get(p) === 1;
    const drive_id = ok ? rows[p as number].drive_id : "";
    const label = `${f.folder}/${f.box}/${f.name}`;
    if (f.box !== "brand" && drive_id === "") {
      no_id++;
      if (p === "many" || (typeof p === "number" && !ok)) ambiguous.push(label);
      else unmatched.push(label);
    }
    const m: MediaFile = { name: f.name, drive_id, bytes: f.bytes, sha256: f.sha256 };
    if (f.box === "brand") { brand.push(m); return; }
    const g = folders.get(f.folder) ?? { images: [], audios: [] };
    (f.box === "image" ? g.images : g.audios).push(m);
    folders.set(f.folder, g);
  });
  const used = new Set([...claims].filter(([, c]) => c === 1).map(([i]) => i));
  return { folders, brand, no_id, unused: rows.length - used.size, dup, ambiguous, unmatched };
}

/** 시험지 key → 경로 조각('paper:cat_1' → 'cat_1', 'bak:2026…' → 'bak_2026…'). 영숫자·_·- 만 */
export const paperSeg = (key: string) => key.replace(/^paper:/, "").replace(/[^A-Za-z0-9_-]/g, "_");

/** 미디어 줄 하나 → 저장 경로 */
export function storagePath(kind: "media" | "brand", d: Record<string, unknown>): string {
  const name = String(d.name ?? ""), ext = extOf(name), sha = String(d.sha256 ?? "");
  if (kind === "brand") return `brand/${brandRole(name) ?? `other-${sha.slice(0, 16)}`}.${ext}`;
  const id = String(d.drive_id ?? "");
  const stem = /^[A-Za-z0-9_-]+$/.test(id) ? id : `n-${sha.slice(0, 16)}`;
  return `${paperSeg(String(d.paper))}/${d.kind === "audio" ? "audio" : "img"}/${stem}.${ext}`;
}

/** parseDiag 결과(미디어·로고/배너 줄) + 받은 파일 → 올릴 계획. 받은 파일은 sha256·크기·이름이 같은 것으로 찾는다 */
export function mediaPlan(records: Pick<Records, "media" | "brand">, files: LocalFile[]): MediaPlan {
  const local = new Map<string, string>(), notes: Record<string, number> = {};
  for (const f of files) local.set(`${f.sha256}\u0000${f.bytes}\u0000${f.name}`, f.path);
  const items: PlanItem[] = [], missing_local: string[] = [], seen = new Map<string, string>();
  for (const kind of ["media", "brand"] as const) {
    for (const r of records[kind]) {
      const d = r.data, path = storagePath(kind, d), sha = String(d.sha256), bytes = Number(d.bytes);
      const lp = local.get(`${sha}\u0000${bytes}\u0000${d.name}`);
      if (lp == null) { missing_local.push(r.key); continue; }
      const prev = seen.get(path);
      if (prev) {
        // 드라이브 ID 없는 같은 내용 파일은 내용 지문 경로가 같다 — 한 번만 올린다. 다른 내용이 겹치면 멈춤
        const same = items.find((i) => i.key === prev);
        if (kind === "media" && String(d.drive_id ?? "") === "" && same && same.sha256 === sha && same.bytes === bytes) { bump(notes, "같은 내용 파일(한 경로로 합침)"); continue; }
        throw new Error(`미디어 계획: 저장 경로가 겹칩니다(${prev} · ${r.key}).`);
      }
      seen.set(path, r.key);
      if (String(d.drive_id ?? "") === "" && kind === "media") bump(notes, "드라이브 ID 없는 파일(내용 지문으로 경로)");
      items.push({ key: r.key, kind: kind === "brand" ? "brand" : d.kind === "audio" ? "audio" : "image", path, mime: mimeOf(String(d.name)), bytes, sha256: sha, local: lp });
    }
  }
  return { items, missing_local, notes };
}

/** 이 도구가 만드는 저장 경로 모양(storagePath). 화면이 올린 '<작업공간>/<번호>/<image|audio>/<시각>_<난수>.<확장자>'(네 조각)와 겹치지 않는다 */
export const MIGRATED_PATH_RE = /^(brand\/[A-Za-z0-9_-]+|[A-Za-z0-9_-]+\/(img|audio)\/[A-Za-z0-9_-]+)\.[a-z0-9]{1,8}$/;

/** 화면에서 올릴 때와 같은 규칙을 어긴 까닭(없으면 null). 로고·배너는 그림 규칙 */
export interface RuleIssue { key: string; local: string; why: "too_big" | "bad_type" | "ext_mismatch"; detail: string }
export function ruleOf(it: PlanItem, b: Uint8Array): RuleIssue | null {
  const at = { key: it.key, local: it.local };
  if (b.length > MEDIA_BUCKET.maxBytes) return { ...at, why: "too_big", detail: `${b.length}바이트 > 한도 ${MEDIA_BUCKET.maxBytes}바이트` };
  const kind = it.kind === "audio" ? "audio" : "image", got = sniff(b);
  if (!KIND_MIME[kind].includes(got)) return { ...at, why: "bad_type", detail: `${kind === "image" ? "그림" : "소리"} 파일이 아님(머리 바이트: ${got || "알 수 없음"})` };
  if (got !== it.mime) return { ...at, why: "ext_mismatch", detail: `이름 확장자는 ${it.mime}, 실제 내용은 ${got}` };
  return null;
}
/** 계획 전체의 규칙 검사(받은 파일을 읽음 — 저장소에 닿지 않음) */
export async function checkPlan(plan: MediaPlan, read: (p: string) => Promise<Uint8Array>): Promise<RuleIssue[]> {
  const out: RuleIssue[] = [];
  for (const it of plan.items) { const r = ruleOf(it, await read(it.local)); if (r) out.push(r); }
  return out;
}

export interface UploadResult {
  /** apply: 올리고 다시 받아 맞춘 수 · apply 아님: 올릴 수 */
  put: number; same: number; conflict: string[]; skipped: RuleIssue[]; failed: string[]; errors: string[]; bytes: number;
}
/** 계획대로 올리기. 같은 내용은 건너뛰고, 다른 내용이 이미 있으면 덮지 않는다. 규칙을 어긴 파일은 올리지 않고 skipped 로.
 *  결과 칸은 겹치지 않는다: put + same + conflict + skipped + failed = 계획 수. 한 파일이 실패해도 끝까지 간다 */
export async function uploadPlan(plan: MediaPlan, store: MediaStore, read: (p: string) => Promise<Uint8Array>, apply = true, secrets: string[] = []): Promise<UploadResult> {
  const res: UploadResult = { put: 0, same: 0, conflict: [], skipped: [], failed: [], errors: [], bytes: 0 };
  for (const it of plan.items) {
    try {
      const h = await store.head(it.path);
      if (h && h.sha256 === it.sha256 && h.bytes === it.bytes) { res.same++; continue; }
      if (h) { res.conflict.push(it.key); continue; }
      const b = await read(it.local);
      if (b.length !== it.bytes || (await sha256Bytes(b)) !== it.sha256) throw new Error("받은 파일 내용이 계획과 다릅니다(계획을 만든 뒤 바뀜).");
      const bad = ruleOf(it, b);
      if (bad) { res.skipped.push(bad); continue; }
      if (apply) {
        await store.put(it.path, b, it.mime);
        const back = await store.head(it.path);
        if (!back || back.bytes !== it.bytes || back.sha256 !== it.sha256) throw new Error("올린 뒤 다시 받은 파일의 크기·지문이 받은 파일과 다릅니다.");
      }
      res.put++;
      res.bytes += b.length;
    } catch (e) {
      res.failed.push(it.key);
      const m = redact(String((e as Error)?.message ?? e), secrets, [it.path, it.local]);
      if (!res.errors.includes(m) && res.errors.length < 10) res.errors.push(m);
    }
  }
  return res;
}

export interface MediaCompare {
  result: "같음" | "다름"; ok: boolean; planned: number; bytes: number;
  missing: string[]; differ: string[]; extra: string[]; missing_local: string[];
}
/** 계획 ↔ 저장소 전수 대조(경로마다 크기·sha256, 저장소에만 있는 옮기기 모양 경로, 받은 파일이 없던 줄) */
export async function compareMedia(plan: MediaPlan, store: MediaStore): Promise<MediaCompare> {
  const missing: string[] = [], differ: string[] = [];
  for (const it of plan.items) {
    const h = await store.head(it.path);
    if (!h) missing.push(it.key);
    else if (h.sha256 !== it.sha256 || h.bytes !== it.bytes) differ.push(it.key);
  }
  const want = new Set(plan.items.map((i) => i.path));
  const extra = (await store.list()).map(([p]) => p).filter((p) => MIGRATED_PATH_RE.test(p) && !want.has(p)).sort();
  const bad = missing.length + differ.length + extra.length + plan.missing_local.length > 0;
  return {
    result: bad ? "다름" : "같음", ok: !bad, planned: plan.items.length, bytes: plan.items.reduce((a, i) => a + i.bytes, 0),
    missing, differ, extra, missing_local: plan.missing_local,
  };
}

/** DB 줄을 넣기 전 확인: 옮길 미디어·로고/배너 줄이 가리킬 파일이 저장소에 있는지(목록의 크기로 — 내용 지문 대조는 compareMedia).
 *  종류별(그림·듣기·로고/배너) 없는 수·크기 다른 수. 모두 0 이어야 넣는다 */
export async function missingMedia(records: Pick<Records, "media" | "brand">, store: MediaStore) {
  const have = new Map(await store.list());
  const out = { total: 0, missing: { image: 0, audio: 0, brand: 0 }, differ: { image: 0, audio: 0, brand: 0 } };
  const done = new Set<string>();
  for (const kind of ["media", "brand"] as const) {
    for (const r of records[kind]) {
      const path = storagePath(kind, r.data), k = kind === "brand" ? "brand" : r.data.kind === "audio" ? "audio" : "image";
      if (done.has(path)) continue; // 같은 내용 파일이 한 경로로 합쳐진 것
      done.add(path);
      out.total++;
      const size = have.get(path);
      if (size == null) out.missing[k]++;
      else if (size >= 0 && size !== Number(r.data.bytes)) out.differ[k]++;
    }
  }
  const bad = Object.values(out.missing).reduce((a, n) => a + n, 0) + Object.values(out.differ).reduce((a, n) => a + n, 0);
  return { ...out, ok: bad === 0 };
}
/** missingMedia 결과 → 사람이 읽는 한 줄(개수만) */
export function missingText(m: Awaited<ReturnType<typeof missingMedia>>): string {
  const ko = { image: "그림", audio: "듣기", brand: "로고/배너" } as const;
  const part = (o: Record<"image" | "audio" | "brand", number>, what: string) =>
    (Object.keys(ko) as (keyof typeof ko)[]).filter((k) => o[k]).map((k) => `${ko[k]} ${o[k]}개 ${what}`);
  return [...part(m.missing, "없음"), ...part(m.differ, "크기 다름")].join(" · ");
}

/** 되돌리기: 이 도구가 올린 모양의 파일 가운데 쓰는 곳(bank.media.storage_path)이 없는 것만 지운다. apply 가 아니면 셈만 */
export async function undoMedia(store: MediaStore, inUse: Set<string>, apply: boolean) {
  const mine = (await store.list()).map(([p]) => p).filter((p) => MIGRATED_PATH_RE.test(p)).sort();
  const gone = mine.filter((p) => !inUse.has(p));
  const removed = apply && gone.length ? await store.remove(gone) : 0;
  return { listed: mine.length, kept_in_use: mine.length - gone.length, [apply ? "removed" : "would_remove"]: apply ? removed : gone.length };
}

/** 메모리 저장소(시험·미리 보기용). 내용은 지문만 다시 계산해 둔다 */
export function memoryStore(): MediaStore & { data: Map<string, { bytes: Uint8Array; mime: string; sha256: string }> } {
  const data = new Map<string, { bytes: Uint8Array; mime: string; sha256: string }>();
  return {
    data,
    head: (p) => Promise.resolve(data.has(p) ? { bytes: data.get(p)!.bytes.length, sha256: data.get(p)!.sha256 } : null),
    put: async (p, b, mime) => {
      if (data.has(p)) throw new Error("이미 있는 경로입니다(덮지 않음).");
      data.set(p, { bytes: b.slice(), mime, sha256: await sha256Bytes(b) });
    },
    list: () => Promise.resolve([...data].map(([p, v]) => [p, v.bytes.length] as [string, number])),
    remove: (ps) => Promise.resolve(ps.filter((p) => data.delete(p)).length),
  };
}

/** 실제 저장소(Supabase Storage REST, 서비스 키). head 는 내려받아 sha256 을 잰다(저장소에 지문 칸이 없음) */
export function restStore(s: Store, bucket = MEDIA_BUCKET.id): MediaStore {
  return {
    head: async (p) => { const b = await getFile(s, bucket, p); return b ? { bytes: b.length, sha256: await sha256Bytes(b) } : null; },
    put: (p, b, mime) => putFile(s, bucket, p, b, mime),
    list: async () => {
      // 저장소가 아직 없으면(처음 올리기 전) 빈 목록
      const r = await fetch(`${s.url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, { headers: head(s) });
      await r.body?.cancel();
      if (r.status === 400 || r.status === 404) return [];
      if (!r.ok) throw new Error(`저장소 ${bucket} 를 읽지 못했습니다(${r.status}).`);
      return (await listSized(s, bucket)).filter(([p]) => MIGRATED_PATH_RE.test(p));
    },
    remove: (ps) => removeFiles(s, bucket, ps),
  };
}

/** 미리 보기 요약(개수·바이트만) */
export function scanSummary(files: LocalFile[], no_id: number) {
  const by: Record<string, { files: number; bytes: number }> = {};
  for (const f of files) { const k = f.backup ? `${f.box}(백업)` : f.box; by[k] ??= { files: 0, bytes: 0 }; by[k].files++; by[k].bytes += f.bytes; }
  const shas = new Map<string, number>();
  for (const f of files) shas.set(f.sha256, (shas.get(f.sha256) ?? 0) + 1);
  return { by_box: by, total: files.length, same_content: [...shas.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0), no_drive_id: no_id };
}
