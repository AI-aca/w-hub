// 온라인 진단 그림 짝표 만들기: 옛 진단 드라이브의 파일 목록(JSON) + 받은 루트 폴더 → ① 짝표(diag_media_cli.ts·diag.ts 의 --manifest) ② 옛 파일 ↔ 새 저장소 파일 표.
//   왜 필요한가: 옛 문항의 그림 주소는 드라이브 파일 ID 인데, 내려받은 파일에는 ID 가 없다. 목록의 이름·크기로 이어야 문항에 그림이 붙는다(짝짓기 규칙은 diag_media.ts attachIds 한 곳).
//   이 도구는 인터넷·드라이브·DB·저장소에 접속하지 않는다. 목록 파일은 사람이 미리 받아 둔다. 받은 폴더는 읽기만 하고, 결과 두 파일은 받은 폴더 옆에 새로 만든다(있으면 덮지 않고 멈춤).
//   npx deno run -A tools/migrate/diag_manifest.ts --source=<받은 루트 폴더> --settings=<설정 시트> --listing=<드라이브 목록 JSON> [--root-id=<루트 폴더 ID>] [--class-avg=…] [--out=<결과 앞 이름>]
//     결과: <받은 폴더>.diag-manifest.json(짝표) · <받은 폴더>.diag-pairs.json(표). --out=<경로> 면 <경로>.diag-manifest.json · <경로>.diag-pairs.json
//   목록 JSON: [줄…] · {"files": [줄…]} · 쪽마다 나뉜 [{"files": […]}, …]. 한 줄의 칸 —
//     id(또는 fileId·drive_id) · name(또는 title) · size(또는 fileSize·bytes, 숫자나 숫자 글자) · 있으면 md5Checksum(또는 md5) · mimeType · trashed
//     자리: parents(목록)·parentId — 폴더 줄도 목록에 함께 있어야 함 · 또는 path('A_시험지/이미지창고/1.png', 루트 폴더부터)
//   읽는 자리: <루트>/{A|B}_시험지/{이미지창고|오디오창고}/파일 · <루트>/백업/시험지/{…}/파일 · <루트>/academy_logo.*·academy_banner.* (scanMedia 와 같음). 그 밖은 개수만 알린다.
//   ② 표 한 줄: 받은 파일 하나 → 옛 드라이브 ID · 새 저장소(bank-media) 위치 · 어떻게 이었는지(이름+지문 · 이름과 크기 · 이름만 · 애매 · 짝 없음) · 올리지 않으면 그 까닭.
//   출력에는 개수만(파일 이름은 결과 파일에만 — 저장소·문서에 넣지 않음). 끝 코드: 애매·짝 없음·목록에만 있는 파일이 있으면 1(결과 파일은 만듦), 멈추면 1.
import { parseDiag } from "./diag_sheet.ts";
import { attachIds, type Box, BOX_DIR, brandRole, checkPlan, denoFs, type FsLike, type LocalFile, type ManifestRow, mediaPlan, type MediaPlan, type RuleIssue } from "./diag_media.ts";
import { loadSourceFull } from "./diag_source.ts";
import { MEDIA_BUCKET } from "../../supabase/functions/api/lib/bank_media_rules.ts";

type J = Record<string, unknown>;
interface Entry { id: string; name: string; parent: string; folder: boolean; bytes?: number; md5?: string; path?: string[] }
const N = (v: unknown) => String(v ?? "").normalize("NFC");
const bump = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const FOLDER = "application/vnd.google-apps.folder", BACKUP = "백업";
const STOP = "아무것도 만들지 않았습니다.";

/** 목록 JSON → 줄들(버린 줄·겹친 줄은 notes 에 개수) */
function entriesOf(raw: unknown, notes: Record<string, number>): Entry[] {
  const pages = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : null;
  const list = pages?.flatMap((x) => x && typeof x === "object" && Array.isArray((x as J).files) ? (x as J).files as unknown[] : [x]);
  if (!list?.length || list.some((x) => !x || typeof x !== "object" || Array.isArray(x))) throw new Error(`드라이브 목록 모양을 읽지 못했습니다(쓰는 법은 diag_manifest.ts 머리말). ${STOP}`);
  const seen = new Map<string, string>(), out: Entry[] = [];
  for (const x of list as J[]) {
    if (x.trashed === true) { bump(notes, "휴지통에 있는 줄(뺌)"); continue; }
    const id = String(x.id ?? x.fileId ?? x.drive_id ?? ""), path = typeof x.path === "string" ? N(x.path).split("/").filter(Boolean) : undefined;
    const name = N(x.name ?? x.title ?? path?.at(-1)), mime = String(x.mimeType ?? ""), size = x.size ?? x.fileSize ?? x.bytes, md5 = x.md5Checksum ?? x.md5;
    if (!/^[A-Za-z0-9_-]+$/.test(id) || !name) throw new Error(`드라이브 목록에 파일 ID 나 이름이 없는 줄이 있습니다. ${STOP}`);
    if (size != null && size !== "" && !/^\d+$/.test(String(size))) throw new Error(`드라이브 목록의 크기 칸을 숫자로 읽지 못했습니다. ${STOP}`);
    const parent = String((Array.isArray(x.parents) ? x.parents[0] : undefined) ?? x.parentId ?? "");
    const e: Entry = { id, name, parent, folder: mime === FOLDER, ...(size != null && size !== "" ? { bytes: Number(size) } : {}), ...(md5 ? { md5: String(md5).toLowerCase() } : {}), ...(path ? { path } : {}) };
    const same = JSON.stringify(e), prev = seen.get(id);
    if (prev === same) { bump(notes, "두 번 적힌 줄(하나로 봄)"); continue; }
    if (prev !== undefined) throw new Error(`드라이브 목록에 같은 파일 ID 가 다른 내용으로 두 번 있습니다. ${STOP}`);
    seen.set(id, same);
    if (!e.folder && mime.startsWith("application/vnd.google-apps.")) { bump(notes, "구글 문서·시트·바로가기(그림·듣기 아님)"); continue; }
    out.push(e);
  }
  return out;
}

/** 드라이브 목록 → 짝표 줄. 자리는 scanMedia 와 같은 규칙 */
export function manifestOf(raw: unknown, rootId = ""): { rows: ManifestRow[]; notes: Record<string, number> } {
  const notes: Record<string, number> = {}, all = entriesOf(raw, notes), by = new Map(all.filter((e) => e.folder).map((e) => [e.id, e]));
  const files = all.filter((e) => !e.folder), boxOf = (dir: string) => (Object.keys(BOX_DIR) as (keyof typeof BOX_DIR)[]).find((b) => BOX_DIR[b] === dir);
  // 루트 폴더: 창고를 품은 A_·B_ 시험지 폴더의 위. 둘 이상이면 사람이 정한다(짐작하지 않음)
  const roots = new Set(all.filter((e) => e.folder && boxOf(e.name) && /^[AB]_/.test(by.get(e.parent)?.name ?? "")).map((e) => by.get(e.parent)!.parent).filter((p) => by.get(p)?.name !== BACKUP));
  if (rootId && !by.has(rootId) && !all.some((e) => e.parent === rootId)) throw new Error(`--root-id 의 폴더가 드라이브 목록에 없습니다. ${STOP}`);
  if (!rootId && roots.size > 1) throw new Error(`드라이브 목록에 시험지 폴더를 품은 맨 위 폴더가 ${roots.size}개입니다. --root-id=<루트 폴더 ID> 로 하나를 정해 주세요. ${STOP}`);
  const root = rootId || [...roots][0];
  /** 루트부터의 자리(폴더 이름들 + 파일 이름). 루트 아래가 아니면 null */
  const pathOf = (e: Entry): string[] | null => {
    if (e.path) return e.path;
    const out = [e.name], seen = new Set<string>();
    for (let p = e.parent; ; ) {
      if (p === root) return out;
      const f = by.get(p);
      if (!f || seen.has(p)) return null;
      seen.add(p); out.unshift(f.name); p = f.parent;
    }
  };
  const rows: ManifestRow[] = [], homes = new Map<string, Set<string>>();
  for (const e of files) {
    const p = pathOf(e);
    if (!p) { bump(notes, "루트 폴더 아래가 아닌 파일(뺌)"); continue; }
    const q = p[0] === BACKUP ? p.slice(1) : p, box = q.length === 3 ? boxOf(q[1]) : undefined;
    let row: { folder: string; box: Box } | null = null;
    if (p.length === 1 && brandRole(e.name)) row = { folder: "", box: "brand" };
    else if (box && (p[0] === BACKUP || /^[AB]_/.test(q[0]))) row = { folder: q[0], box };
    if (!row) { bump(notes, "그림·듣기·로고 자리가 아닌 파일(뺌)"); continue; }
    if (e.bytes == null) bump(notes, "크기가 없는 줄(같은 이름이 여럿이면 가르지 못함)");
    if (row.box !== "brand") {
      const k = `${row.folder}/${row.box}`, home = e.path ? p.slice(0, -1).join("/") : e.parent;
      homes.set(k, (homes.get(k) ?? new Set()).add(home));
    }
    rows.push({ ...row, name: e.name, drive_id: e.id, ...(e.bytes != null ? { bytes: e.bytes } : {}), ...(e.md5 ? { md5: e.md5 } : {}) });
  }
  const twin = [...homes.values()].filter((s) => s.size > 1).length;
  if (twin) bump(notes, "이름이 같은 창고 폴더가 둘 이상(그 안 같은 이름은 크기로만 가름)", twin);
  if (!rows.length) throw new Error(`드라이브 목록에서 그림·듣기 파일을 하나도 찾지 못했습니다(폴더 줄이 빠졌는지 보세요). ${STOP}`);
  const key = (r: ManifestRow) => [r.folder, r.box, r.name, r.drive_id].join("\u0000");
  rows.sort((a, b) => (key(a) < key(b) ? -1 : 1));
  return { rows, notes };
}

/** 옛 파일 ↔ 새 저장소 파일 표 한 줄 */
export interface PairRow {
  folder: string; backup: boolean; box: Box; name: string; bytes: number; sha256: string; drive_id: string;
  how: "이름+지문" | "이름과 크기" | "이름만" | "애매" | "짝 없음" | "로고·배너"; bucket: string; path: string | null;
  /** 올리지 않는 까닭(규칙 위반) */
  skip?: string;
}
/** 받은 파일마다 새 저장소 위치. 같은 시험지 안 같은 내용 파일은 옮길 때 한 파일로 합쳐지므로 그 합친 위치를 적는다 */
export function pairRows(files: LocalFile[], att: ReturnType<typeof attachIds>, plan: MediaPlan, issues: RuleIssue[]): PairRow[] {
  const byLocal = new Map(plan.items.map((i) => [i.local, i])), bad = new Map(issues.map((i) => [i.key, i.detail]));
  const local = new Map(files.map((f) => [f.path, f])), dirOf = (p: string) => p.slice(0, p.lastIndexOf("/"));
  const byContent = new Map(plan.items.map((i) => [`${dirOf(i.local)}\u0000${local.get(i.local)?.sha256}`, i]));
  const sets = { by_size: new Set(att.by_size), name_only: new Set(att.name_only), ambiguous: new Set(att.ambiguous), unmatched: new Set(att.unmatched) };
  return files.map((f) => {
    const label = `${f.folder}/${f.box}/${f.name}`, g = att.folders.get(f.folder);
    const m = (f.box === "brand" ? att.brand : f.box === "image" ? g?.images : g?.audios)?.find((x) => x.name === f.name && x.sha256 === f.sha256 && x.bytes === f.bytes);
    const it = byLocal.get(f.path) ?? (f.sha256 ? byContent.get(`${dirOf(f.path)}\u0000${f.sha256}`) : undefined), skip = it ? bad.get(it.key) : undefined;
    const how = f.box === "brand" ? "로고·배너" : sets.ambiguous.has(label) ? "애매" : sets.unmatched.has(label) ? "짝 없음" : sets.by_size.has(label) ? "이름과 크기" : sets.name_only.has(label) ? "이름만" : "이름+지문";
    return { folder: f.folder, backup: f.backup, box: f.box, name: f.name, bytes: f.bytes, sha256: f.sha256, drive_id: m?.drive_id ?? "", how, bucket: MEDIA_BUCKET.id, path: it?.path ?? null, ...(skip ? { skip } : {}) };
  });
}

export interface MakeOpts { source: string; settings: string; listing: string; rootId?: string; classAvg?: string }
/** 목록 + 받은 폴더 → 짝표 · 표 · 요약(개수만). 파일을 쓰지 않는다 */
export async function make(o: MakeOpts, fs: FsLike = denoFs) {
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(await fs.readFile(o.listing))); } catch { throw new Error(`드라이브 목록 파일(--listing)을 JSON 으로 읽지 못했습니다. ${STOP}`); }
  const { rows, notes } = manifestOf(raw, o.rootId);
  const { src, scan, att } = await loadSourceFull(o.source, { settings: o.settings, classAvg: o.classAvg, manifest: rows }, fs);
  const parsed = parseDiag(src), plan = mediaPlan(parsed.records, scan.files), issues = await checkPlan(plan, (p) => fs.readFile(p));
  const pairs = pairRows(scan.files, att, plan, issues), how: Record<string, number> = {};
  for (const p of pairs) bump(how, p.how);
  const summary = {
    짝표_줄: rows.length, 목록: notes, 받은_파일: scan.files.length, 이은_방법: how, 목록에만_있는_파일: att.missing.length,
    새_위치가_정해진_파일: pairs.filter((p) => p.path).length, 새_저장소_파일: plan.items.length, 규칙_위반이라_올리지_않을_파일: issues.length,
    그림_주소가_끊어진_문항: parsed.mismatches.filter((m) => m.what.includes("끊어진 연결")).length,
  };
  return { manifest: rows, pairs, summary, ok: !att.ambiguous.length && !att.unmatched.length && !att.missing.length };
}

export const manifestPath = (base: string) => `${base}.diag-manifest.json`;
export const pairsPath = (base: string) => `${base}.diag-pairs.json`;

if (import.meta.main) {
  try {
    const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
    const source = arg("source")?.replace(/[\\/]+$/, ""), settings = arg("settings"), listing = arg("listing");
    if (!source || !settings || !listing) { console.log("사용: deno run -A tools/migrate/diag_manifest.ts --source=<받은 루트 폴더> --settings=<설정 시트> --listing=<드라이브 목록 JSON> [--root-id=…] [--class-avg=…] [--out=…]"); Deno.exit(2); }
    const base = arg("out") ?? source, outs = [manifestPath(base), pairsPath(base)];
    for (const p of outs) if (await Deno.stat(p).then(() => true, () => false)) throw new Error(`결과 파일이 이미 있습니다(덮지 않음). 옮겨 두거나 --out=<다른 앞 이름> 을 주세요: ${p}`);
    const r = await make({ source, settings, listing, rootId: arg("root-id"), classAvg: arg("class-avg") });
    for (const [p, v] of [[outs[0], r.manifest], [outs[1], r.pairs]] as const) await Deno.writeTextFile(p, JSON.stringify(v, null, 1) + "\n", { createNew: true });
    console.log("짝표:", JSON.stringify(r.summary, null, 1));
    console.log(`만든 파일: ${outs[0]} (--manifest 로 씀) · ${outs[1]} (옛 파일 ↔ 새 저장소 파일). 파일 이름이 들어 있으니 저장소에 넣지 마세요.`);
    if (!r.ok) console.log("애매하거나 짝이 없는 파일, 목록에만 있는 파일이 있습니다. 표의 how 칸과 diag_media_cli.ts plan 의 목록 파일을 보세요.");
    Deno.exitCode = r.ok ? 0 : 1;
  } catch (e) { console.error("멈춤:", e instanceof Error ? e.message : String(e)); Deno.exit(1); }
}
