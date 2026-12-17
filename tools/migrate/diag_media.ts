// 온라인 진단 옛 미디어(이미지창고·오디오창고·로고/배너) → 비공개 저장소 bank-media 로 옮기는 계획·올리기·대조. 설계 Dg8 4-4·4-5 ①7·8·⑤, 대조표 55 7-1·7-3.
//   scanMedia(받은 루트 폴더) → 받은 파일 목록(폴더·상자·이름·크기·sha256). 파일 읽기는 FsLike 로 받아 시험에서는 가짜 폴더를 쓴다.
//   attachIds(파일, 짝표) → 드라이브 파일 ID 를 붙인 MediaFile(diag_sheet.ts DiagSource 에 넣는 꼴). 내려받은 파일에는 드라이브 ID 가 없어서
//     짝표(folder·box·name·drive_id, 원장님이 받을 때 함께 받는 것 — 받는 방법 미확인 G-04)로 잇는다. 짝이 없으면 drive_id 빈칸(사진 주소와 못 이음 → 끊어진 연결로 드러남).
//     빈칸 파일이 한 폴더에 여럿이어도 멈추지 않는다(경로는 내용 지문, 같은 내용이면 한 경로로 합침).
//   mediaPlan(parseDiag 결과 줄, 받은 파일) → 올릴 것(저장 경로·mime·크기·sha256·받은 파일 경로). 경로는 다시 돌려도 같은 값:
//     시험지 미디어 '{시험지 key}/{img|audio}/{드라이브 ID 또는 n-<sha256 앞 16자>}.{확장자}', 로고·배너 'brand/{logo|banner}.{확장자}'.
//     (설계 초안의 '{paper_id}/…/{media_id}' 는 DB 줄이 생긴 뒤에야 정해지는 값이라, 옮기기 전에 정할 수 있는 옛 key 로 둔다 — bank.media.storage_path 에 그대로 적는다)
//   uploadPlan(계획, 저장소, 읽기) → 올리기. 같은 경로에 같은 sha256 이 있으면 건너뜀, 다른 내용이 있으면 덮지 않고 '다름'. 읽은 내용의 sha256 이 계획과 다르면 멈춤.
//   compareMedia(계획, 저장소) → 경로마다 크기·sha256 전수 대조 + 저장소에만 있는 것. '같음'일 때만 ok.
// 실제 Supabase Storage 에 올리는 저장소는 아직 없다(MediaStore 를 채우는 것은 8-A 표·버킷이 생긴 뒤). 시험은 memoryStore 로 한다.
// 명령 줄(뼈대): npx deno run -A tools/migrate/diag_media.ts plan --source=<받은 옛 진단 루트 폴더> [--manifest=<짝표 JSON>]
//   받은 파일의 상자별 개수·합계 바이트·같은 내용 파일 수·드라이브 ID 없는 파일 수만 출력한다(파일 이름·학생 정보 없음). 아무것도 쓰지 않는다.
import type { MediaFile, Records } from "./diag_sheet.ts";

export type Box = "image" | "audio" | "brand";
export interface LocalFile { folder: string; backup: boolean; box: Box; name: string; path: string; bytes: number; sha256: string }
export interface DirEntry { name: string; isFile: boolean; isDirectory: boolean }
export interface FsLike { readDir(p: string): Promise<DirEntry[]>; readFile(p: string): Promise<Uint8Array> }
export interface ManifestRow { folder: string; box: Box; name: string; drive_id: string }
export interface PlanItem { key: string; path: string; mime: string; bytes: number; sha256: string; local: string }
export interface MediaPlan { items: PlanItem[]; missing_local: string[]; notes: Record<string, number> }
export interface MediaStore {
  head(path: string): Promise<{ bytes: number; sha256: string } | null>;
  /** 새 경로에만 쓴다: 그 경로에 이미 파일이 있으면 덮지 않고 실패해야 한다(실제 저장소는 upsert 끔 — head 와 put 사이 경합 대비) */
  put(path: string, data: Uint8Array, mime: string): Promise<void>;
  list(): Promise<string[]>;
}

export const BOX_DIR: Record<"image" | "audio", string> = { image: "이미지창고", audio: "오디오창고" };
const BACKUP_DIR = "백업", SKIP_DIRS = ["System_Assets"];
const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", webm: "audio/webm", aac: "audio/aac",
};
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };

export async function sha256Bytes(b: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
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
    files.push({ folder, backup, box, name, path, bytes: b.length, sha256: await sha256Bytes(b) });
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

/** 받은 파일 + 짝표 → 폴더마다 images·audios 와 로고·배너(MediaFile). 짝 없는 파일은 drive_id 빈칸.
 *  no_id 는 시험지 미디어만 센다(로고·배너는 드라이브 ID 가 필요 없음). unused = 어떤 받은 파일과도 안 맞은 짝표 줄 수, dup = 같은 파일을 두 번 적은 짝표 줄 수 */
export function attachIds(files: LocalFile[], manifest: ManifestRow[]): {
  folders: Map<string, { images: MediaFile[]; audios: MediaFile[] }>; brand: MediaFile[]; no_id: number; unused: number; dup: number;
} {
  const id = new Map<string, string>();
  let dup = 0;
  for (const m of manifest) {
    const k = `${m.folder}\u0000${m.box}\u0000${m.name}`;
    if (id.has(k)) dup++;
    else id.set(k, m.drive_id);
  }
  const used = new Set<string>();
  const folders = new Map<string, { images: MediaFile[]; audios: MediaFile[] }>(), brand: MediaFile[] = [];
  let no_id = 0;
  for (const f of files) {
    const k = `${f.folder}\u0000${f.box}\u0000${f.name}`;
    if (id.has(k)) used.add(k);
    const drive_id = id.get(k) ?? "";
    if (drive_id === "" && f.box !== "brand") no_id++;
    const m: MediaFile = { name: f.name, drive_id, bytes: f.bytes, sha256: f.sha256 };
    if (f.box === "brand") { brand.push(m); continue; }
    const g = folders.get(f.folder) ?? { images: [], audios: [] };
    (f.box === "image" ? g.images : g.audios).push(m);
    folders.set(f.folder, g);
  }
  return { folders, brand, no_id, unused: id.size - used.size, dup };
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
      items.push({ key: r.key, path, mime: mimeOf(String(d.name)), bytes, sha256: sha, local: lp });
    }
  }
  return { items, missing_local, notes };
}

/** 계획대로 올리기. 같은 내용은 건너뛰고, 다른 내용이 이미 있으면 덮지 않는다 */
export async function uploadPlan(plan: MediaPlan, store: MediaStore, read: (p: string) => Promise<Uint8Array>) {
  const res = { put: 0, same: 0, conflict: [] as string[], bytes: 0 };
  for (const it of plan.items) {
    const h = await store.head(it.path);
    if (h && h.sha256 === it.sha256 && h.bytes === it.bytes) { res.same++; continue; }
    if (h) { res.conflict.push(it.key); continue; }
    const b = await read(it.local);
    if (b.length !== it.bytes || (await sha256Bytes(b)) !== it.sha256) throw new Error(`미디어 올리기: 받은 파일 내용이 계획과 다릅니다(${it.key}).`);
    await store.put(it.path, b, it.mime);
    res.put++;
    res.bytes += b.length;
  }
  return res;
}

export interface MediaCompare {
  result: "같음" | "다름"; ok: boolean; planned: number; bytes: number;
  missing: string[]; differ: string[]; extra: string[]; missing_local: string[];
}
/** 계획 ↔ 저장소 전수 대조(경로마다 크기·sha256, 저장소에만 있는 경로, 받은 파일이 없던 줄) */
export async function compareMedia(plan: MediaPlan, store: MediaStore): Promise<MediaCompare> {
  const missing: string[] = [], differ: string[] = [];
  for (const it of plan.items) {
    const h = await store.head(it.path);
    if (!h) missing.push(it.key);
    else if (h.sha256 !== it.sha256 || h.bytes !== it.bytes) differ.push(it.key);
  }
  const want = new Set(plan.items.map((i) => i.path));
  const extra = (await store.list()).filter((p) => !want.has(p)).sort();
  const bad = missing.length + differ.length + extra.length + plan.missing_local.length > 0;
  return {
    result: bad ? "다름" : "같음", ok: !bad, planned: plan.items.length, bytes: plan.items.reduce((a, i) => a + i.bytes, 0),
    missing, differ, extra, missing_local: plan.missing_local,
  };
}

/** 메모리 저장소(시험·미리 보기용). 내용은 지문만 다시 계산해 둔다 */
export function memoryStore(): MediaStore & { data: Map<string, { bytes: Uint8Array; mime: string; sha256: string }> } {
  const data = new Map<string, { bytes: Uint8Array; mime: string; sha256: string }>();
  return {
    data,
    head: (p) => Promise.resolve(data.has(p) ? { bytes: data.get(p)!.bytes.length, sha256: data.get(p)!.sha256 } : null),
    put: async (p, b, mime) => { data.set(p, { bytes: b.slice(), mime, sha256: await sha256Bytes(b) }); },
    list: () => Promise.resolve([...data.keys()]),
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

async function main(args: string[]) {
  const val = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  if (cmd !== "plan") { console.log("지금은 plan(받은 파일 요약)만 있습니다. 올리기는 bank-media 버킷·bank.media 표가 생긴 뒤 붙입니다. 사용법은 파일 맨 위 주석."); Deno.exit(2); }
  const src = val("source");
  if (!src) throw new Error("--source=<받은 옛 진단 루트 폴더> 가 필요합니다.");
  const mf = val("manifest");
  const manifest: ManifestRow[] = mf ? JSON.parse(new TextDecoder().decode(await Deno.readFile(mf))) : [];
  const { files, notes } = await scanMedia(src);
  const { no_id, unused, dup } = attachIds(files, manifest);
  console.log("받은 미디어 요약(쓰지 않음):", JSON.stringify({ ...scanSummary(files, no_id), manifest_unused: unused, manifest_dup: dup, notes }, null, 1));
}

if (import.meta.main) {
  try { await main(Deno.args); } catch (e) { console.error(e instanceof Error ? e.message : String(e)); Deno.exit(1); }
}
