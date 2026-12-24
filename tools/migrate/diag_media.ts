// 온라인 진단 옛 미디어(이미지창고·오디오창고·로고/배너) → 비공개 저장소 bank-media 로 옮기는 계획·올리기·대조·되돌리기. 설계 Dg8 4-4·4-5 ①7·8·⑤, 대조표 55 7-1·7-3.
//   scanMedia(받은 루트 폴더) → 받은 파일 목록(폴더·상자·이름·크기·sha256·md5). 파일 읽기는 FsLike 로 받아 시험에서는 가짜 폴더를 쓴다.
//   attachIds(파일, 짝표) → 드라이브 파일 ID 를 붙인 MediaFile(diag_sheet.ts DiagSource 에 넣는 꼴). 내려받은 파일에는 드라이브 ID 가 없어서
//     짝표(folder·box·name·drive_id, 있으면 bytes·md5 — 드라이브 목록이 주는 크기·md5Checksum)로 잇는다. 짝짓기 규칙(짐작하지 않음):
//       ① 같은 폴더·상자·이름(NFC 로 맞춤)의 짝표 줄이 하나(크기·md5 가 적혀 있으면 그것도 맞아야 함)면 그 줄. 그 줄에 md5 가 없으면(이름만으로 잇는 것)
//          그 폴더·상자에 그 이름이 대소문자를 가리지 않고 받은 파일·짝표 모두 하나뿐일 때만 잇고 name_only 로 따로 센다.
//          md5 가 없어도 크기가 적혀 있고, 그 이름(대소문자 무시)인 받은 파일·짝표 줄 가운데 그 크기가 하나씩뿐이면 크기로 잇고 by_size 로 센다
//          (옛 창고에 이름은 같고 크기가 다른 그림이 5쌍 — 드라이브 목록에는 md5 가 없고 크기만 있음).
//       ② 이름으로 못 찾으면 같은 폴더·상자에서 md5(+크기)가 같은 줄이 하나일 때만(옛 사이트는 올린 사람의 파일 이름을 그대로 써서 —
//          API script.gs saveImg·saveAudio — 한 폴더에 같은 이름이 여럿일 수 있고, 내려받을 때 이름이 바뀔 수 있다).
//       ②-2 그래도 없으면 내려받을 때 붙은 '(1)' 을 뗀 이름의 줄 가운데 크기가 같은 것이 하나이고, 그 이름 무리의 받은 파일 가운데 그 크기도 하나뿐일 때만(by_size).
//       ③ 후보가 둘 이상이거나 짝표 한 줄을 두 파일이 가리키면 '애매'로 알리고 잇지 않는다(drive_id 빈칸). 후보가 없으면 '짝 없음'.
//     짝이 없으면 drive_id 빈칸(사진 주소와 못 이음 → 끊어진 연결로 드러남). 빈칸 파일이 한 폴더에 여럿이어도 멈추지 않는다(경로는 내용 지문, 같은 내용이면 한 경로로 합침).
//   mediaTarget(줄) → 저장 경로·mime(mediaPlan·diag_sql_write·missingMedia 가 모두 이것만 씀). 경로는 다시 돌려도 같은 값:
//     시험지 미디어 '{시험지 key}/{img|audio}/{드라이브 ID 또는 n-<sha256 앞 16자>}.{확장자}', 로고·배너 'brand/{logo|banner}.{확장자}'.
//     종류(mime)는 머리 바이트로 본 실제 종류가 그 자리(그림·소리, 로고·배너는 그림)에 허용되면 그것(realMime), 아니면 이름 확장자의 종류.
//     이름은 .png 인데 속은 JPEG 인 옛 파일은 버리지 않고 .jpg · image/jpeg 로 올리고 DB 줄도 그 경로를 가리킨다(plan notes 에 수).
//   mediaPlan(parseDiag 결과 줄, 받은 파일) → 올릴 것(저장 경로·mime·크기·sha256·받은 파일 경로).
//     (설계 초안의 '{paper_id}/…/{media_id}' 는 DB 줄이 생긴 뒤에야 정해지는 값이라, 옮기기 전에 정할 수 있는 옛 key 로 둔다 — bank.media.storage_path 에 그대로 적는다)
//   ruleOf(계획 한 줄, 내용) → 화면에서 올릴 때와 같은 규칙(lib/bank_media_rules.ts: 30MB · 머리 바이트로 본 종류가 그림 PNG·JPG·GIF·WebP / 소리 MP3·M4A·WAV·OGG)을
//     어기면 그 까닭. 어긴 파일(허용 종류가 아니거나 읽지 못함)은 올리지 않고 목록으로 알린다. 30MB 를 넘는 파일은 읽지 않는다(크기만 봄).
//   uploadPlan(계획, 저장소, 읽기, apply) → 올리기(apply 가 아니면 무엇을 할지만 셈). 같은 경로에 같은 크기·sha256 이 있으면 건너뜀, 다른 내용이 있으면 덮지 않고 '다름'.
//     한 파일이 실패해도 멈추지 않고 끝까지 간 뒤 실패 수·오류 글(경로·키 없이)을 따로 센다. 올린 뒤 다시 받아 크기·sha256 을 맞춰 본다.
//   compareMedia(계획, 저장소) → 경로마다 크기·sha256 전수 대조 + 저장소에만 있는 옮기기 모양 경로. '같음'일 때만 ok.
//   missingMedia(옮길 줄, 저장소) → diag.ts run --apply 가 DB 줄을 넣기 전에 보는 것: 줄이 가리킬 파일이 저장소에 없거나 크기·sha256 이 다른 수(종류별). 순서는 파일 먼저, DB 줄 나중.
//   짝 표시(pairVerdict): 이 도구가 처음 올릴 때 DB(core.migration_rows job diagmedia_pair)와 저장소(whub-pair/<표시>.png 1×1 그림) 양쪽에 같은 표시를 남긴다.
//     run --apply 는 양쪽이 같거나(이어 올림) 양쪽 모두 처음일 때만, undo 와 diag.ts run --apply 는 양쪽이 같을 때만 돈다 — 다른 프로젝트의 DB·저장소 짝으로 지우거나 넣지 않게.
//   undoMedia(저장소, 쓰는 경로·받은 파일 지문, apply) → 이 도구가 올린 모양(MIGRATED_PATH_RE — 화면이 올린 '<작업공간>/<번호>/<종류>/…' 와 겹치지 않음) 가운데
//     bank.media 의 어느 줄도 가리키지 않고, 받은 폴더에 같은 sha256 파일이 있어 다시 올릴 수 있는 것만 지운다. 지우기 직전에 옮기기 잠금을 잡고 쓰는 경로를 다시 읽는다.
//     DB 줄 되돌리기(diag.ts undo)를 먼저 한 뒤에 쓴다.
// 실제 저장소(Supabase Storage REST — storage_rest.ts, record_files_copy.ts 와 같은 길)는 restStore, 시험은 memoryStore·가짜 저장소(tests/server/fake_storage.ts).
// 명령 줄은 diag_media_cli.ts(plan · run [--apply] · compare · undo [--apply]). 이 파일은 DB 에 닿지 않는다(DB 없는 시험이 가져옴).
import { createHash } from "node:crypto";
import { EXT, KIND_MIME, MEDIA_BUCKET, sniff } from "../../supabase/functions/api/lib/bank_media_rules.ts";
import { MAX_BYTES as BANNER_MAX } from "../../supabase/functions/api/lib/brand_rules.ts";
import { getFile, head, listLevel, putFile, redact, removeFiles, sha256Bytes as sha256Of, sizeOf, type Store } from "./storage_rest.ts";
import type { MediaFile, Records } from "./diag_sheet.ts";

export type Box = "image" | "audio" | "brand";
/** 받은 파일. mime = 머리 바이트로 본 실제 종류(모르면 "") · 한도(30MB)를 넘는 파일은 읽지 않아 sha256·md5·mime 이 "" */
export interface LocalFile {
  folder: string; backup: boolean; box: Box; name: string; path: string; bytes: number; sha256: string; md5: string; mime: string;
  /** 성적표 배너(academy_banner.*)는 내용을 들고 다닌다(core.brand_assets banner 자리 — 400KB 이하만, diag_sheet.ts parseBanner) */
  data?: Uint8Array;
}
export interface DirEntry { name: string; isFile: boolean; isDirectory: boolean }
/** size 가 있으면 읽기 전에 크기를 보고 한도를 넘는 파일은 읽지 않는다 */
export interface FsLike { readDir(p: string): Promise<DirEntry[]>; readFile(p: string): Promise<Uint8Array>; size?(p: string): Promise<number> }
/** 짝표 한 줄. bytes·md5 는 있으면 짝짓기에 쓴다(드라이브 목록의 size·md5Checksum) */
export interface ManifestRow { folder: string; box: Box; name: string; drive_id: string; bytes?: number; md5?: string }
export interface PlanItem { key: string; kind: Box; path: string; mime: string; bytes: number; sha256: string; local: string }
export interface MediaPlan { items: PlanItem[]; missing_local: string[]; notes: Record<string, number>; renamed: string[] }
export interface MediaStore {
  /** 있으면 크기·sha256. bytes 를 주면 크기가 다를 때 내려받지 않고 sha256 "" 로 돌려준다 */
  head(path: string, bytes?: number): Promise<{ bytes: number; sha256: string } | null>;
  /** 새 경로에만 쓴다: 그 경로에 이미 파일이 있으면 덮지 않고 실패해야 한다(실제 저장소는 upsert 끔 — head 와 put 사이 경합 대비) */
  put(path: string, data: Uint8Array, mime: string): Promise<void>;
  /** 옮기기 모양(MIGRATED_PATH_RE) 경로와 크기(알면, 모르면 -1) */
  list(): Promise<[string, number][]>;
  /** 지우기. 지운 수 */
  remove(paths: string[]): Promise<number>;
  /** 저장소 쪽 짝 표시(whub-pair/<32자>.png) 목록 */
  pairs(): Promise<string[]>;
  /** 저장소 쪽 짝 표시 남기기(1×1 PNG, 이름이 표시값) */
  pairPut(fp: string): Promise<void>;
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
/** 실제로 쓸 종류: 머리 바이트로 본 종류(got)가 그 자리(그림·소리 — 로고·배너는 그림)에 허용되면 그것, 아니면 이름 확장자의 종류 */
export function realMime(box: Box | "media", kind: unknown, name: string, got: string): string {
  const allow = KIND_MIME[box === "audio" || (box === "media" && kind === "audio") ? "audio" : "image"];
  return allow.includes(got) ? got : mimeOf(name);
}
/** 루트 로고·배너 파일인지(academy_logo.* · academy_banner.*) */
export const brandRole = (name: string): "logo" | "banner" | null => (/^academy_logo\./i.test(name) ? "logo" : /^academy_banner\./i.test(name) ? "banner" : null);

export const denoFs: FsLike = {
  readDir: async (p) => { const out: DirEntry[] = []; for await (const e of Deno.readDir(p)) out.push({ name: e.name, isFile: e.isFile, isDirectory: e.isDirectory }); return out; },
  readFile: (p) => Deno.readFile(p),
  size: async (p) => (await Deno.stat(p)).size,
};

/** 받은 루트 폴더 → 받은 파일 목록. 루트: 로고·배너 파일 · 시험지 폴더({A|B}_…) · 백업/ 안 지운 시험지 폴더 */
export async function scanMedia(root: string, fs: FsLike = denoFs): Promise<{ files: LocalFile[]; notes: Record<string, number> }> {
  const files: LocalFile[] = [], notes: Record<string, number> = {};
  const add = async (folder: string, backup: boolean, box: Box, name: string, path: string) => {
    const size = fs.size ? await fs.size(path) : -1;
    if (size > MEDIA_BUCKET.maxBytes) {
      bump(notes, "한도(30MB)를 넘는 파일(읽지 않음)");
      files.push({ folder, backup, box, name, path, bytes: size, sha256: "", md5: "", mime: "" });
      return;
    }
    const b = await fs.readFile(path);
    const keep = box === "brand" && brandRole(name) === "banner" && b.length <= BANNER_MAX;
    files.push({ folder, backup, box, name, path, bytes: b.length, sha256: await sha256Bytes(b), md5: md5Bytes(b), mime: sniff(b), ...(keep ? { data: b } : {}) });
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
 *  dup = 같은 파일(같은 폴더·상자·이름·드라이브 ID)을 두 번 적은 짝표 줄 수 · ambiguous·unmatched = 애매한·짝 없는 시험지 미디어('폴더/상자/이름') ·
 *  name_only = md5 없이 이름만으로 이은 시험지 미디어(그 폴더·상자에 그 이름이 대소문자 무시하고 받은 파일·짝표 모두 하나뿐일 때만).
 *  by_size = md5 없이 이름(또는 '(1)' 을 뗀 이름)과 크기로 이은 시험지 미디어 ·
 *  missing = 짝표에 있는데 받은 파일이 없는 줄('폴더/상자/이름', 같은 이름이 짝표에 여럿이면 뒤에 '#크기'). 같은 이름 무리의 애매한 파일이 있으면 그쪽(ambiguous)으로만 셈 ·
 *  이름·폴더는 NFC 로 맞춰 견준다(맥·윈도에서 받은 한글 이름의 자모 분리 차이) */
export function attachIds(files: LocalFile[], manifest: ManifestRow[]): {
  folders: Map<string, { images: MediaFile[]; audios: MediaFile[] }>; brand: MediaFile[]; no_id: number; unused: number; dup: number;
  ambiguous: string[]; unmatched: string[]; name_only: string[]; by_size: string[]; missing: string[];
} {
  const Z = "\u0000", N = (t: string) => String(t ?? "").normalize("NFC"), L = (t: string) => N(t).toLowerCase();
  const rows: ManifestRow[] = [], byName = new Map<string, number[]>(), byMd5 = new Map<string, number[]>(), seen = new Set<string>();
  const lowRows = new Map<string, number>(), lowFiles = new Map<string, number>();
  let dup = 0;
  for (const m of manifest) {
    const same = [N(m.folder), m.box, N(m.name), m.drive_id].join(Z);
    if (seen.has(same)) { dup++; continue; }
    seen.add(same);
    const i = rows.push(m) - 1;
    const kn = [N(m.folder), m.box, N(m.name)].join(Z), kl = [N(m.folder), m.box, L(m.name)].join(Z);
    byName.set(kn, [...(byName.get(kn) ?? []), i]);
    lowRows.set(kl, (lowRows.get(kl) ?? 0) + 1);
    if (m.md5) { const km = [N(m.folder), m.box, m.md5.toLowerCase()].join(Z); byMd5.set(km, [...(byMd5.get(km) ?? []), i]); }
  }
  for (const f of files) { const kl = [N(f.folder), f.box, L(f.name)].join(Z); lowFiles.set(kl, (lowFiles.get(kl) ?? 0) + 1); }
  const fits = (m: ManifestRow, f: LocalFile) => (m.bytes == null || Number(m.bytes) === f.bytes) && (!m.md5 || m.md5.toLowerCase() === f.md5);
  const nameOnly = new Set<number>(), bySize = new Set<number>();
  // 내려받을 때 같은 이름에 붙는 '(1)'·' (1)' 을 뗀 이름(소문자). 안 붙었으면 그대로
  const bare = (t: string) => L(t).replace(/\s*\(\d+\)(?=\.[^.]*$|$)/, "");
  /** 같은 폴더·상자의 이름 무리(like)에서 크기로 하나를 고른다: 크기가 같거나 안 적힌 짝표 줄이 하나(크기가 적힌 것)이고 받은 파일도 그 크기가 하나뿐일 때만 */
  const sized = (f: LocalFile, rowLike: (name: string) => boolean, fileLike: (name: string) => boolean): number | "many" | null => {
    const near = (x: { folder: string; box: Box }) => N(x.folder) === N(f.folder) && x.box === f.box;
    const cand = rows.map((_, i) => i).filter((i) => near(rows[i]) && rowLike(rows[i].name) && fits(rows[i], f));
    if (!cand.some((i) => rows[i].bytes != null)) return null;
    return cand.length === 1 && files.filter((x) => near(x) && fileLike(x.name) && x.bytes === f.bytes).length === 1 ? cand[0] : "many";
  };
  // 파일마다 후보(①이름 → ②내용). 둘 이상이면 애매
  const pick = files.map((f, n): number | "many" | null => {
    const named = (byName.get([N(f.folder), f.box, N(f.name)].join(Z)) ?? []).filter((i) => fits(rows[i], f));
    if (named.length > 1) return "many";
    if (named.length === 1) {
      if (rows[named[0]].md5) return named[0];
      // md5 없는 짝표 줄: 이름만으로는 그 이름이 폴더·상자에 하나뿐일 때만(대소문자만 다른 이름이 있으면 애매)
      const kl = [N(f.folder), f.box, L(f.name)].join(Z);
      if (lowRows.get(kl) === 1 && lowFiles.get(kl) === 1) { nameOnly.add(n); return named[0]; }
      const p = sized(f, (t) => L(t) === L(f.name), (t) => L(t) === L(f.name) || bare(t) === L(f.name));
      if (typeof p === "number") bySize.add(n);
      return p ?? "many";
    }
    if (!f.md5) return null;
    const byContent = (byMd5.get([N(f.folder), f.box, f.md5].join(Z)) ?? []).filter((i) => fits(rows[i], f));
    if (byContent.length) return byContent.length === 1 ? byContent[0] : "many";
    const base = bare(f.name);
    if (base === L(f.name)) return null;
    const p = sized(f, (t) => L(t) === base, (t) => bare(t) === base);
    if (typeof p === "number") bySize.add(n);
    return p;
  });
  // 짝표 한 줄을 두 파일이 가리키면 둘 다 애매
  const claims = new Map<number, number>();
  for (const p of pick) if (typeof p === "number") claims.set(p, (claims.get(p) ?? 0) + 1);
  const folders = new Map<string, { images: MediaFile[]; audios: MediaFile[] }>(), brand: MediaFile[] = [], ambiguous: string[] = [], unmatched: string[] = [];
  const name_only: string[] = [], by_size: string[] = [];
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
    if (ok && nameOnly.has(n) && f.box !== "brand") name_only.push(label);
    if (ok && bySize.has(n) && f.box !== "brand") by_size.push(label);
    const m: MediaFile = { name: f.name, drive_id, bytes: f.bytes, sha256: f.sha256, mime: realMime(f.box, null, f.name, f.mime), ...(f.data ? { data: f.data } : {}) };
    if (f.box === "brand") { brand.push(m); return; }
    const g = folders.get(f.folder) ?? { images: [], audios: [] };
    (f.box === "image" ? g.images : g.audios).push(m);
    folders.set(f.folder, g);
  });
  const used = new Set([...claims].filter(([, c]) => c === 1).map(([i]) => i));
  // 짝표에 있는데 없는 파일(로고·배너 포함)
  const group = (x: { folder: string; box: Box; name: string }) => [N(x.folder), x.box, bare(x.name)].join(Z);
  const unsure = new Set(files.filter((_, n) => pick[n] === "many" || (typeof pick[n] === "number" && claims.get(pick[n] as number) !== 1)).map(group));
  const labels = rows.map((m) => `${N(m.folder)}/${m.box}/${N(m.name)}`);
  const missing = rows.flatMap((m, i) => used.has(i) || unsure.has(group(m)) ? [] : [labels.filter((l) => l === labels[i]).length > 1 ? `${labels[i]}#${m.bytes ?? ""}` : labels[i]]);
  return { folders, brand, no_id, unused: rows.length - used.size, dup, ambiguous, unmatched, name_only, by_size, missing };
}

/** 시험지 key → 경로 조각('paper:cat_1' → 'cat_1', 'bak:2026…' → 'bak_2026…'). 영숫자·_·- 만 */
export const paperSeg = (key: string) => key.replace(/^paper:/, "").replace(/[^A-Za-z0-9_-]/g, "_");

/** 미디어·로고/배너 줄 하나 → 저장 경로와 종류. 올리기(mediaPlan)·DB 줄(diag_sql_write)·넣기 전 확인(missingMedia)이 모두 이것만 쓴다.
 *  종류는 줄의 mime(받은 파일 머리 바이트로 본 실제 종류 — realMime), 없으면 이름 확장자의 종류. 확장자는 그 종류가 이름 확장자의 종류와 같으면 이름 그대로,
 *  다르면(이름은 .png 인데 속은 JPEG) 실제 종류의 확장자. 한도를 넘어 읽지 않은 파일(sha256 없음)은 'big<크기>' 로 경로를 정한다(올리지 않음) */
export function mediaTarget(kind: "media" | "brand", d: Record<string, unknown>): { path: string; mime: string } {
  const name = String(d.name ?? ""), byName = mimeOf(name), sha = String(d.sha256 ?? "");
  const mime = String(d.mime ?? "") || byName;
  const ext = mime === byName ? extOf(name) : (EXT[mime] ?? extOf(name));
  const fp = sha.slice(0, 16) || `big${Number(d.bytes) || 0}`;
  if (kind === "brand") return { path: `brand/${brandRole(name) ?? `other-${fp}`}.${ext}`, mime };
  const id = String(d.drive_id ?? "");
  const stem = /^[A-Za-z0-9_-]+$/.test(id) ? id : `n-${fp}`;
  return { path: `${paperSeg(String(d.paper))}/${d.kind === "audio" ? "audio" : "img"}/${stem}.${ext}`, mime };
}
export const storagePath = (kind: "media" | "brand", d: Record<string, unknown>): string => mediaTarget(kind, d).path;

/** parseDiag 결과(미디어·로고/배너 줄) + 받은 파일 → 올릴 계획. 받은 파일은 sha256·크기·이름이 같은 것으로 찾는다.
 *  renamed = 확장자와 실제 종류가 달라 실제 종류의 확장자로 올리는 줄 key */
export function mediaPlan(records: Pick<Records, "media" | "brand">, files: LocalFile[]): MediaPlan {
  const local = new Map<string, string>(), notes: Record<string, number> = {};
  for (const f of files) local.set(`${f.sha256}\u0000${f.bytes}\u0000${f.name}`, f.path);
  const items: PlanItem[] = [], missing_local: string[] = [], renamed: string[] = [], seen = new Map<string, PlanItem>();
  for (const kind of ["media", "brand"] as const) {
    for (const r of records[kind]) {
      const d = r.data, { path, mime } = mediaTarget(kind, d), sha = String(d.sha256), bytes = Number(d.bytes);
      const lp = local.get(`${sha}\u0000${bytes}\u0000${d.name}`);
      if (lp == null) { missing_local.push(r.key); continue; }
      const prev = seen.get(path);
      if (prev) {
        // 같은 내용 파일은 parseBank 가 한 줄로 합친다 — 여기서 겹치면 다른 내용이 같은 경로(예: 로고 .png·.jpg 둘이 모두 JPEG)라 멈춤
        if (prev.sha256 === sha && prev.bytes === bytes) { bump(notes, "같은 내용 파일(한 경로로 합침)"); continue; }
        throw new Error(`미디어 계획: 저장 경로가 겹칩니다(${prev.key} · ${r.key}).`);
      }
      if (String(d.drive_id ?? "") === "" && kind === "media") bump(notes, "드라이브 ID 없는 파일(내용 지문으로 경로)");
      if (mime !== mimeOf(String(d.name))) { bump(notes, "확장자와 실제 종류가 달라 실제 종류로 올림"); renamed.push(r.key); }
      const it: PlanItem = { key: r.key, kind: kind === "brand" ? "brand" : d.kind === "audio" ? "audio" : "image", path, mime, bytes, sha256: sha, local: lp };
      seen.set(path, it);
      items.push(it);
    }
  }
  return { items, missing_local, notes, renamed };
}

/** 이 도구가 만드는 저장 경로 모양(mediaTarget). 화면이 올린 '<작업공간>/<번호>/<image|audio>/<시각>_<난수>.<확장자>'(네 조각)와 겹치지 않는다 */
export const MIGRATED_PATH_RE = /^(brand\/[A-Za-z0-9_-]+|[A-Za-z0-9_-]+\/(img|audio)\/[A-Za-z0-9_-]+)\.[a-z0-9]{1,8}$/;
/** 저장소 쪽 짝 표시 경로(옮기기 모양·화면 모양 어느 쪽과도 겹치지 않음) */
export const PAIR_DIR = "whub-pair";
const PAIR_RE = /^whub-pair\/([0-9a-f]{32})\.png$/;
/** 짝 표시 파일 내용: 1×1 투명 PNG(저장소가 그림 종류만 받으므로 진짜 PNG 로 — 뜻은 파일 이름의 표시값에만 있음) */
const PAIR_PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

/** 화면에서 올릴 때와 같은 규칙을 어긴 까닭(없으면 null). 로고·배너는 그림 규칙 */
export interface RuleIssue { key: string; local: string; why: "too_big" | "bad_type"; detail: string }
const tooBig = (it: PlanItem, n: number): RuleIssue | null =>
  n > MEDIA_BUCKET.maxBytes ? { key: it.key, local: it.local, why: "too_big", detail: `${n}바이트 > 한도 ${MEDIA_BUCKET.maxBytes}바이트` } : null;
export function ruleOf(it: PlanItem, b: Uint8Array): RuleIssue | null {
  const big = tooBig(it, b.length);
  if (big) return big;
  const kind = it.kind === "audio" ? "audio" : "image", got = sniff(b);
  if (!KIND_MIME[kind].includes(got) || got !== it.mime) {
    return { key: it.key, local: it.local, why: "bad_type", detail: `${kind === "image" ? "그림" : "소리"} 파일이 아님(머리 바이트: ${got || "알 수 없음"})` };
  }
  return null;
}
/** 계획 전체의 규칙 검사(받은 파일을 읽음 — 저장소에 닿지 않음). 한도를 넘는 파일은 읽지 않는다 */
export async function checkPlan(plan: MediaPlan, read: (p: string) => Promise<Uint8Array>): Promise<RuleIssue[]> {
  const out: RuleIssue[] = [];
  for (const it of plan.items) { const r = tooBig(it, it.bytes) ?? ruleOf(it, await read(it.local)); if (r) out.push(r); }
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
      const big = tooBig(it, it.bytes);
      if (big) { res.skipped.push(big); continue; }
      const h = await store.head(it.path, it.bytes);
      if (h && h.sha256 === it.sha256 && h.bytes === it.bytes) { res.same++; continue; }
      if (h) { res.conflict.push(it.key); continue; }
      const b = await read(it.local);
      if (b.length !== it.bytes || (await sha256Bytes(b)) !== it.sha256) throw new Error("받은 파일 내용이 계획과 다릅니다(계획을 만든 뒤 바뀜).");
      const bad = ruleOf(it, b);
      if (bad) { res.skipped.push(bad); continue; }
      if (apply) {
        await store.put(it.path, b, it.mime);
        const back = await store.head(it.path, it.bytes);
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
    const h = await store.head(it.path, it.bytes);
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

/** DB 줄을 넣기 전 확인: 옮길 미디어·로고/배너 줄이 가리킬 파일이 저장소에 있고 크기·sha256 이 같은지(종류별 없는 수·다른 수). 모두 0 이어야 넣는다.
 *  다른 내용의 두 줄이 같은 경로를 가리키면 멈춘다(bank.media.storage_path 는 하나뿐) */
/** quick = 있는지·크기만(내려받지 않음 — head 에 -1 을 주면 크기가 늘 달라 지문을 재지 않는다). diag.ts 넣기가 잠금 안에서 다시 볼 때(검수 Rv284 B·7) */
export async function missingMedia(records: Pick<Records, "media" | "brand">, store: MediaStore, quick = false) {
  const out = { total: 0, missing: { image: 0, audio: 0, brand: 0 }, differ: { image: 0, audio: 0, brand: 0 } };
  const done = new Map<string, string>();
  for (const kind of ["media", "brand"] as const) {
    for (const r of records[kind]) {
      const { path } = mediaTarget(kind, r.data), k = kind === "brand" ? "brand" : r.data.kind === "audio" ? "audio" : "image";
      const sha = String(r.data.sha256 ?? ""), bytes = Number(r.data.bytes);
      const prev = done.get(path);
      if (prev != null) {
        if (prev === `${sha}:${bytes}`) continue; // 같은 내용 파일이 한 경로로 합쳐진 것
        throw new Error(`미디어 줄 두 개가 내용이 다른데 같은 저장 경로를 가리킵니다(${r.key}).`);
      }
      done.set(path, `${sha}:${bytes}`);
      out.total++;
      const h = await store.head(path, quick ? -1 : bytes);
      if (!h) out.missing[k]++;
      else if (h.bytes !== bytes || (!quick && (!sha || h.sha256 !== sha))) out.differ[k]++;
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
  return [...part(m.missing, "없음"), ...part(m.differ, "크기·지문 다름")].join(" · ");
}

/** 짝 표시 판정. db = DB 쪽 표시(없으면 null) · store = 저장소 쪽 표시들 · fresh = 저장소에 옮기기 모양 파일이 없고 DB 에도 그 모양 경로가 없음.
 *  처음 올리기(allowCreate)면 양쪽 모두 없고 fresh 일 때 'create'(저장소에만 하나 있고 fresh 면 그것을 DB 에 적는 'adopt' — 앞서 DB 쓰기만 실패한 경우).
 *  그 밖에는 양쪽이 하나로 같을 때만 ok. 아니면 까닭 글 */
//   adopt: DB 에 표시가 없고 저장소에만 하나 있을 때(앞서 올리다 끊김 · 또는 다른 DB 와 짝지은 저장소) 저절로 잇지 않는다 — 사람이 그 값을 확인 글자(--adopt-pair)로 줄 때만 잇는다(검수 Rv284 A2)
export function pairVerdict(db: string | null, store: string[], fresh: boolean, allowCreate: boolean, adopt = ""):
  { ok: true; fp: string } | { create: true; fp: string | null } | { stop: string } {
  if (db && store.length === 1 && store[0] === db) return { ok: true, fp: db };
  if (allowCreate && !db && fresh && !store.length) return { create: true, fp: null };
  if (allowCreate && !db && fresh && store.length === 1) {
    if (adopt === store[0]) return { create: true, fp: store[0] };
    return { stop: `DB 에는 짝 표시가 없고 저장소에만 하나(${store[0]}) 있습니다(앞서 올리다 끊겼거나, 다른 DB 와 짝지은 저장소입니다). 이 DB 가 맞으면 --adopt-pair=${store[0]} 를 함께 넘기세요.` };
  }
  if (!db && !store.length) {
    return { stop: allowCreate ? "DB·저장소 어느 쪽에도 짝 표시가 없는데 옮긴 모양의 파일이나 줄이 이미 있습니다(이 도구가 처음 올린 짝인지 확인할 수 없음)."
      : "DB·저장소에 짝 표시가 없습니다(이 도구로 아직 올리지 않았거나 다른 프로젝트입니다). 먼저 diag_media_cli.ts run --apply 로 올리세요." };
  }
  if (store.length > 1) {
    // 사람이 푸는 법(검수 Rv284 A1): DB 표시와 같은 것 하나만 남기고 나머지 whub-pair/<값>.png 를 저장소에서 지운다
    const keep = db && store.includes(db) ? `DB 표시(${db})와 같은 whub-pair/${db}.png 만 남기고 ` : "어느 DB 와 짝지을지 정해 그 표시 하나만 남기고 ";
    return { stop: `저장소에 짝 표시가 ${store.length}개 있습니다(${store.join(", ")} — 첫 올리기 둘이 겹쳤거나 여러 DB 와 짝지어 올림). ${keep}나머지를 저장소 bank-media 의 whub-pair 폴더에서 지운 뒤 다시 돌리세요.` };
  }
  return { stop: `DB 와 저장소의 짝 표시가 다릅니다(DB ${db ? "있음" : "없음"} · 저장소 ${store.length ? "있음" : "없음"}${db && store.length ? " · 값 다름" : ""}) — 같은 프로젝트의 DB·저장소인지 확인하세요.` };
}
export const newPairFp = () => crypto.randomUUID().replace(/-/g, "");

/** 되돌리기: 이 도구가 올린 모양의 파일 가운데 쓰는 곳(bank.media.storage_path)이 없고, 받은 폴더에 같은 sha256 이 있어(다시 올릴 수 있음) 지워도 되는 것만.
 *  apply 가 아니면 셈만. apply 면 locked(옮기기 잠금을 잡고 쓰는 경로를 다시 읽어 넘김) 안에서 그 사이 쓰이게 된 것은 빼고 지운다 */
export async function undoMedia(store: MediaStore, o: {
  inUse: Set<string>; local: Set<string>; apply: boolean;
  locked?: <T>(fn: (inUseNow: Set<string>) => Promise<T>) => Promise<T>; onPlan?: (n: number) => void;
}) {
  const mine = (await store.list()).map(([p]) => p).filter((p) => MIGRATED_PATH_RE.test(p)).sort();
  const free = mine.filter((p) => !o.inUse.has(p)), gone: string[] = [];
  let noLocal = 0;
  for (const p of free) {
    const h = await store.head(p);
    if (h && o.local.has(h.sha256)) gone.push(p);
    else noLocal++;
  }
  o.onPlan?.(gone.length);
  let removed = 0, nowInUse = 0;
  if (o.apply && gone.length) {
    const locked = o.locked ?? ((fn) => fn(o.inUse));
    removed = await locked(async (now) => {
      const go = gone.filter((p) => !now.has(p));
      nowInUse = gone.length - go.length;
      return go.length ? await store.remove(go) : 0;
    });
  }
  return {
    listed: mine.length, kept_in_use: mine.length - free.length, kept_no_local: noLocal,
    ...(o.apply ? { removed, kept_now_in_use: nowInUse } : { would_remove: gone.length }),
  };
}

/** 메모리 저장소(시험·미리 보기용). 내용은 지문만 다시 계산해 둔다 */
export function memoryStore(): MediaStore & { data: Map<string, { bytes: Uint8Array; mime: string; sha256: string }> } {
  const data = new Map<string, { bytes: Uint8Array; mime: string; sha256: string }>();
  const put = async (p: string, b: Uint8Array, mime: string) => {
    if (data.has(p)) throw new Error("이미 있는 경로입니다(덮지 않음).");
    data.set(p, { bytes: b.slice(), mime, sha256: await sha256Bytes(b) });
  };
  return {
    data,
    head: (p) => Promise.resolve(data.has(p) ? { bytes: data.get(p)!.bytes.length, sha256: data.get(p)!.sha256 } : null),
    put,
    list: () => Promise.resolve([...data].filter(([p]) => MIGRATED_PATH_RE.test(p)).map(([p, v]) => [p, v.bytes.length] as [string, number])),
    remove: (ps) => Promise.resolve(ps.filter((p) => data.delete(p)).length),
    pairs: () => Promise.resolve([...data.keys()].map((p) => p.match(PAIR_RE)?.[1]).filter((x): x is string => !!x)),
    pairPut: (fp) => put(`${PAIR_DIR}/${fp}.png`, PAIR_PNG, "image/png"),
  };
}

/** 실제 저장소(Supabase Storage REST, 서비스 키). head 는 HEAD 로 크기를 먼저 보고, 같을 때만 내려받아 sha256 을 잰다(저장소에 지문 칸이 없음).
 *  목록은 맨 위 → 옮기기 모양 폴더(brand · <시험지>/img · <시험지>/audio)만 내려간다(화면이 올린 '<작업공간>/<번호>/…' 는 훑지 않음) */
export function restStore(s: Store, bucket = MEDIA_BUCKET.id): MediaStore {
  const exists = async () => {
    // 저장소가 아직 없으면(처음 올리기 전) 빈 목록
    const r = await fetch(`${s.url}/storage/v1/bucket/${encodeURIComponent(bucket)}`, { headers: head(s) });
    await r.body?.cancel();
    if (r.status === 400 || r.status === 404) return false;
    if (!r.ok) throw new Error(`저장소 ${bucket} 를 읽지 못했습니다(${r.status}).`);
    return true;
  };
  const files = async (prefix: string) => (await listLevel(s, bucket, prefix)).filter((e) => !e.folder).map((e) => [`${prefix}/${e.name}`, e.size] as [string, number]);
  return {
    head: async (p, bytes) => {
      const n = await sizeOf(s, bucket, p);
      if (n == null) return null;
      if (bytes != null && n !== bytes) return { bytes: n, sha256: "" };
      const b = await getFile(s, bucket, p);
      return b ? { bytes: b.length, sha256: await sha256Bytes(b) } : null;
    },
    put: (p, b, mime) => putFile(s, bucket, p, b, mime),
    list: async () => {
      if (!(await exists())) return [];
      const out: [string, number][] = [];
      for (const top of (await listLevel(s, bucket, "")).filter((e) => e.folder && /^[A-Za-z0-9_-]+$/.test(e.name))) {
        if (top.name === "brand") { out.push(...await files("brand")); continue; }
        for (const sub of (await listLevel(s, bucket, top.name)).filter((e) => e.folder && (e.name === "img" || e.name === "audio"))) {
          out.push(...await files(`${top.name}/${sub.name}`));
        }
      }
      return out.filter(([p]) => MIGRATED_PATH_RE.test(p));
    },
    remove: (ps) => removeFiles(s, bucket, ps),
    pairs: async () => {
      if (!(await exists())) return [];
      return (await files(PAIR_DIR)).map(([p]) => p.match(PAIR_RE)?.[1]).filter((x): x is string => !!x);
    },
    pairPut: (fp) => putFile(s, bucket, `${PAIR_DIR}/${fp}.png`, PAIR_PNG, "image/png"),
  };
}

/** 미리 보기 요약(개수·바이트만) */
export function scanSummary(files: LocalFile[], no_id: number) {
  const by: Record<string, { files: number; bytes: number }> = {};
  for (const f of files) { const k = f.backup ? `${f.box}(백업)` : f.box; by[k] ??= { files: 0, bytes: 0 }; by[k].files++; by[k].bytes += f.bytes; }
  const shas = new Map<string, number>();
  for (const f of files) if (f.sha256) shas.set(f.sha256, (shas.get(f.sha256) ?? 0) + 1);
  return { by_box: by, total: files.length, same_content: [...shas.values()].filter((n) => n > 1).reduce((a, n) => a + n - 1, 0), no_drive_id: no_id };
}
