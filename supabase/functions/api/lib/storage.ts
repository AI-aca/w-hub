// 파일 저장소(Supabase Storage) — 서버만 쓴다. 저장소는 늘 비공개(public false)이고, 파일은 짧은 유효 주소로만 내준다.
//   주소·서비스 키는 서버 함수 기본 환경 변수(SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY). 키 값은 어디에도 남기지 않는다(오류 글에도 넣지 않음).
//   시험은 같은 두 변수를 가짜 저장소 주소로 바꿔 쓴다(tests/server/fake_storage.ts).
//   저장소(버킷)는 migration 이 아니라 처음 쓸 때 서버가 비공개로 만든다(총괄 결정 12-07, 6-3). 이미 있는데 공개로 되어 있으면 쓰지 않고 멈춘다.
//   이미 비공개로 있는데 크기·형식 제한이 다르면 이 규칙(BucketRule)으로 맞춘다(검수 낮음 4).
import { fail } from "./util.ts";

export interface BucketRule { id: string; maxBytes: number; mime: string[] }

const env = () => {
  const url = (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/+$/, ""), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !key) fail("파일 저장소 설정이 없습니다. 원장님께 알려 주세요.", 503, "storage_off");
  return { url, key };
};
const auth = (key: string) => ({ authorization: `Bearer ${key}`, apikey: key });
const enc = (path: string) => path.split("/").map(encodeURIComponent).join("/");
/** 파일 위치 규칙: 글자·숫자·_·-·.·/ 만(사람 이름 등이 위치에 들어가지 않게 서버가 만든다) */
export const safePath = (p: string): boolean => /^[A-Za-z0-9_-][A-Za-z0-9_./-]{0,298}$/.test(p) && !p.includes("..");

const ready = new Set<string>();
/** 저장소가 없으면 비공개로 만들고, 있으면 공개가 아닌지 확인하고 크기·형식 제한을 맞춘다(한 번 확인하면 이 서버가 살아 있는 동안 다시 묻지 않음) */
export async function ensureBucket(b: BucketRule): Promise<void> {
  if (ready.has(b.id)) return;
  const { url, key } = env();
  const got = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(b.id)}`, { headers: auth(key) });
  if (got.ok) {
    const info = await got.json().catch(() => ({})) as { public?: boolean; file_size_limit?: number | null; allowed_mime_types?: string[] | null };
    if (info.public !== false) fail("파일 저장소가 공개로 되어 있어 쓰지 않습니다. 원장님께 알려 주세요.", 503, "storage_public");
    const mime = [...(info.allowed_mime_types ?? [])].sort().join(","), want = [...b.mime].sort().join(",");
    if (Number(info.file_size_limit ?? 0) !== b.maxBytes || mime !== want) {
      const put = await fetch(`${url}/storage/v1/bucket/${encodeURIComponent(b.id)}`, {
        method: "PUT", headers: { ...auth(key), "content-type": "application/json" },
        body: JSON.stringify({ id: b.id, name: b.id, public: false, file_size_limit: b.maxBytes, allowed_mime_types: b.mime }),
      });
      await put.body?.cancel();
      if (!put.ok) fail(`파일 저장소의 크기·형식 제한을 맞추지 못했습니다(${put.status}). 원장님께 알려 주세요.`, 502, "storage_failed");
    }
  } else {
    await got.body?.cancel();
    const made = await fetch(`${url}/storage/v1/bucket`, {
      method: "POST", headers: { ...auth(key), "content-type": "application/json" },
      body: JSON.stringify({ id: b.id, name: b.id, public: false, file_size_limit: b.maxBytes, allowed_mime_types: b.mime }),
    });
    await made.body?.cancel();
    if (!made.ok && made.status !== 409) fail(`파일 저장소를 만들지 못했습니다(${made.status}).`, 502, "storage_failed");
  }
  ready.add(b.id);
}

/** 브라우저가 바로 올릴 짧은 주소(올리기 한 번용). 돌려줌 = 전체 주소 */
export async function signUpload(bucket: string, path: string): Promise<string> {
  const { url, key } = env();
  const r = await fetch(`${url}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${enc(path)}`, { method: "POST", headers: auth(key) });
  const d = await r.json().catch(() => ({})) as { url?: string };
  if (!r.ok || !d.url) fail(`올릴 주소를 만들지 못했습니다(${r.status}).`, 502, "storage_failed");
  return `${url}/storage/v1${d.url}`;
}

/** 보기용 짧은 주소(초 단위 유효). 돌려줌 = 전체 주소 */
export async function signView(bucket: string, path: string, seconds: number, download = ""): Promise<string> {
  const { url, key } = env();
  const r = await fetch(`${url}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${enc(path)}`, {
    method: "POST", headers: { ...auth(key), "content-type": "application/json" }, body: JSON.stringify({ expiresIn: seconds }),
  });
  const d = await r.json().catch(() => ({})) as { signedURL?: string };
  if (r.status === 404 || r.status === 400 && !d.signedURL) fail("원본 파일을 찾지 못했습니다.", 404, "not_found");
  if (!r.ok || !d.signedURL) fail(`보기 주소를 만들지 못했습니다(${r.status}).`, 502, "storage_failed");
  return `${url}/storage/v1${d.signedURL}${download ? `&download=${encodeURIComponent(download)}` : ""}`;
}

/** 파일 크기(없으면 null) */
export async function fileSize(bucket: string, path: string): Promise<number | null> {
  const { url, key } = env();
  const r = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${enc(path)}`, { method: "HEAD", headers: auth(key) });
  await r.body?.cancel();
  if (r.status === 404 || r.status === 400) return null;
  if (!r.ok) fail(`파일을 확인하지 못했습니다(${r.status}).`, 502, "storage_failed");
  return Number(r.headers.get("content-length") ?? 0);
}

/** 파일 내려받기(서버 안에서만). maxBytes 를 넘으면 멈춘다 */
export async function download(bucket: string, path: string, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const { url, key } = env();
  const r = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${enc(path)}`, { headers: auth(key) });
  if (!r.ok) { await r.body?.cancel(); fail(r.status === 404 || r.status === 400 ? "업로드한 파일을 찾지 못했습니다." : `파일을 읽지 못했습니다(${r.status}).`, 502, "storage_failed"); }
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.length > maxBytes) fail(`파일이 ${Math.round(maxBytes / 1024 / 1024)}MB를 넘습니다. 용량을 줄여 주세요.`);
  return buf;
}

/** 파일 지문(sha256, 16진수 64자) */
export async function sha256Bytes(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", b);
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, "0")).join("");
}

/** 파일을 아주 삭제한다. 돌려줌 = 저장소가 정말 삭제했다고 답한 파일 수(위치가 안 맞거나 이미 없으면 0 — 저장소는 이때도 성공으로 답한다). 못 삭제하면 멈춘다 */
export async function removeFile(bucket: string, path: string): Promise<number> {
  const { url, key } = env();
  const r = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}`, {
    method: "DELETE", headers: { ...auth(key), "content-type": "application/json" }, body: JSON.stringify({ prefixes: [path] }),
  });
  const gone = await r.json().catch(() => null) as unknown;
  if (!r.ok || !Array.isArray(gone)) fail(`저장소에서 파일을 삭제하지 못했습니다(${r.status}).`, 502, "storage_failed");
  return (gone as unknown[]).length;
}
