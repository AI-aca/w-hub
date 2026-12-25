// Supabase 저장소(Storage) REST 를 서비스 키로 직접 부르는 옮기기 도구 공용 조각. DB·postgres 에 닿지 않는다(DB 없는 시험이 가져와도 됨).
//   record_files_copy.ts(생기부·사례 PDF)와 diag_media.ts(옛 진단 그림·소리)가 같은 길로 받고·올리고·목록을 읽고·지운다.
//   키 없이 로그인된 supabase CLI 로 하는 길(--storage=cli)은 storage_cli.ts — store.cli 가 있으면 아래 함수들이 그쪽을 부른다(쓰는 쪽은 같은 함수).
//   올리기는 서명 주소로만(덮어쓰기 없음 — 같은 경로에 파일이 있으면 저장소가 거절). 오류 글에는 키·주소·파일 경로를 남기지 않는다(redact).
import { cliBucket, cliGet, cliMakeBucket, cliPut, cliRemove, cliSizes } from "./storage_cli.ts";

/** cli 가 있으면(프로젝트 번호) 키 없이 CLI 로 — url 은 'cli:<번호>', key 는 빈 글 */
export interface Store { url: string; key: string; cli?: string }
export const head = (s: Store) => ({ authorization: `Bearer ${s.key}`, apikey: s.key });
/** 파일 지문(sha256, 16진) */
export async function sha256Bytes(b: Uint8Array): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, "0")).join("");
}
export const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

export async function getFile(s: Store, bucket: string, path: string): Promise<Uint8Array | null> {
  if (s.cli) return await cliGet(s, bucket, path);
  const r = await fetch(`${s.url}/storage/v1/object/${encodeURIComponent(bucket)}/${enc(path)}`, { headers: head(s) });
  if (!r.ok) { await r.body?.cancel(); if (r.status === 400 || r.status === 404) return null; throw new Error(`저장소에서 파일을 받지 못했습니다(${r.status}).`); }
  return new Uint8Array(await r.arrayBuffer());
}
/** 파일 크기(HEAD — 내려받지 않음). 없으면 null */
export async function sizeOf(s: Store, bucket: string, path: string): Promise<number | null> {
  if (s.cli) {
    const n = (await cliSizes(s, bucket)).get(path);
    if (n === undefined) return null;
    if (n < 0) throw new Error("저장소가 파일 크기를 알려 주지 않았습니다.");
    return n;
  }
  const r = await fetch(`${s.url}/storage/v1/object/${encodeURIComponent(bucket)}/${enc(path)}`, { method: "HEAD", headers: head(s) });
  await r.body?.cancel();
  if (r.status === 400 || r.status === 404) return null;
  if (!r.ok) throw new Error(`저장소에서 파일 크기를 보지 못했습니다(${r.status}).`);
  const n = r.headers.get("content-length");
  if (n == null || !/^\d+$/.test(n)) throw new Error("저장소가 파일 크기를 알려 주지 않았습니다.");
  return Number(n);
}
/** 저장소 설정. 없으면 info 가 null(status 는 저장소가 준 값 — 400·404 면 아직 없음) */
export async function bucketInfo(s: Store, id: string): Promise<{ status: number; info: { public?: boolean; file_size_limit?: number | null; allowed_mime_types?: string[] | null } | null }> {
  if (s.cli) { const info = await cliBucket(s, id); return { status: info ? 200 : 404, info }; }
  const r = await fetch(`${s.url}/storage/v1/bucket/${encodeURIComponent(id)}`, { headers: head(s) });
  if (!r.ok) { await r.body?.cancel(); return { status: r.status, info: null }; }
  return { status: r.status, info: await r.json().catch(() => ({})) };
}
export async function ensurePrivate(s: Store, b: { id: string; maxBytes: number; mime: string[] }): Promise<void> {
  const { info } = await bucketInfo(s, b.id);
  if (info) {
    if (info.public !== false) throw new Error(`W-HUB 저장소 ${b.id} 가 공개로 되어 있어 쓰지 않습니다. 아무것도 올리지 않았습니다.`);
    return;
  }
  if (s.cli) return await cliMakeBucket(s, b);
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
export async function errText(r: Response, s: Store, path: string): Promise<string> {
  const b = await r.json().catch(() => ({})) as { error?: unknown; message?: unknown };
  return redact([b.error, b.message].filter((x) => typeof x === "string" && x).join(" — "), [s.key, s.url], [path], 120);
}
export async function putFile(s: Store, bucket: string, path: string, bytes: Uint8Array, mime = "application/pdf"): Promise<void> {
  if (s.cli) return await cliPut(s, bucket, path, bytes, mime);
  const r = await fetch(`${s.url}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${enc(path)}`, { method: "POST", headers: head(s) });
  if (!r.ok) throw new Error(`올릴 주소를 받지 못했습니다(${r.status}${await errText(r, s, path).then((t) => (t ? " " + t : ""))}).`);
  const d = await r.json().catch(() => ({})) as { url?: string };
  if (!d.url) throw new Error("올릴 주소를 받지 못했습니다(주소 없음).");
  const up = await fetch(`${s.url}/storage/v1${d.url}`, { method: "PUT", headers: { "content-type": mime }, body: bytes as Uint8Array<ArrayBuffer> });
  if (!up.ok) throw new Error(`파일을 올리지 못했습니다(${up.status}${await errText(up, s, path).then((t) => (t ? " " + t : ""))}).`);
  await up.body?.cancel();
}
/** 저장소 한 곳의 파일 위치 전부(폴더를 따라 내려감, 100개씩). 읽기만 */
export async function listAll(s: Store, bucket: string, prefix = ""): Promise<string[]> {
  return (await listSized(s, bucket, prefix)).map(([p]) => p);
}
/** 한 단계만(내려가지 않음): 그 폴더의 파일과 하위 폴더. size 는 파일이면 목록이 알려 준 값(없으면 -1) */
export async function listLevel(s: Store, bucket: string, prefix: string): Promise<{ name: string; folder: boolean; size: number }[]> {
  if (s.cli) {
    const pre = prefix ? `${prefix}/` : "", got = new Map<string, { name: string; folder: boolean; size: number }>();
    for (const [p, size] of await cliSizes(s, bucket)) {
      if (!p.startsWith(pre)) continue;
      const rest = p.slice(pre.length), i = rest.indexOf("/"), name = i < 0 ? rest : rest.slice(0, i);
      got.set(`${i < 0}/${name}`, { name, folder: i >= 0, size: i < 0 ? size : -1 });
    }
    return [...got.values()];
  }
  const out: { name: string; folder: boolean; size: number }[] = [];
  for (let offset = 0; ; offset += 100) {
    const r = await fetch(`${s.url}/storage/v1/object/list/${encodeURIComponent(bucket)}`, { method: "POST", headers: { ...head(s), "content-type": "application/json" },
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }) });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`저장소 ${bucket} 목록을 받지 못했습니다(${r.status}).`); }
    const page = await r.json() as { name: string; id: string | null; metadata?: { size?: number } | null }[];
    for (const e of page) out.push({ name: e.name, folder: e.id === null, size: e.id === null ? -1 : Number(e.metadata?.size ?? -1) });
    if (page.length < 100) return out;
  }
}
/** 위와 같고 [위치, 크기(목록이 알려 준 값, 없으면 -1)] */
export async function listSized(s: Store, bucket: string, prefix = ""): Promise<[string, number][]> {
  if (s.cli) return [...await cliSizes(s, bucket)].filter(([p]) => !prefix || p.startsWith(`${prefix}/`));
  const out: [string, number][] = [];
  for (let offset = 0; ; offset += 100) {
    const r = await fetch(`${s.url}/storage/v1/object/list/${encodeURIComponent(bucket)}`, { method: "POST", headers: { ...head(s), "content-type": "application/json" },
      body: JSON.stringify({ prefix, limit: 100, offset, sortBy: { column: "name", order: "asc" } }) });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`저장소 ${bucket} 목록을 받지 못했습니다(${r.status}).`); }
    const page = await r.json() as { name: string; id: string | null; metadata?: { size?: number } | null }[];
    for (const e of page) {
      const path = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...await listSized(s, bucket, path));
      else out.push([path, Number(e.metadata?.size ?? -1)]);
    }
    if (page.length < 100) return out;
  }
}
/** 파일 지우기(한 번에 100개씩). 없는 파일은 저장소가 건너뛴다. 저장소가 지웠다고 알린 수를 돌려준다 */
export async function removeFiles(s: Store, bucket: string, paths: string[]): Promise<number> {
  if (s.cli) return await cliRemove(s, bucket, paths);
  let n = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const part = paths.slice(i, i + 100);
    const r = await fetch(`${s.url}/storage/v1/object/${encodeURIComponent(bucket)}`, { method: "DELETE", headers: { ...head(s), "content-type": "application/json" }, body: JSON.stringify({ prefixes: part }) });
    if (!r.ok) throw new Error(`저장소 ${bucket} 에서 파일을 지우지 못했습니다(${r.status}${await errText(r, s, part[0] ?? "").then((t) => (t ? " " + t : ""))}).`);
    const got = await r.json().catch(() => []) as unknown[];
    n += Array.isArray(got) ? got.length : 0;
  }
  return n;
}
/** 저장소 주소·서비스 키 같은 값은 실행할 때 사람이 환경 변수로 넘긴다(코드·셸 기록에 남지 않게). 없으면 넣는 법을 알리고 멈춤 */
export function ask(name: string): Promise<string> {
  const v = Deno.env.get(name);
  if (v) return Promise.resolve(v);
  return Promise.reject(new Error(`${name} 이 필요합니다. Git Bash 에서는 먼저 'read -rs ${name} && export ${name}' 로 넣으세요(입력이 안 보이고 셸 기록에 값이 남지 않음).`));
}
