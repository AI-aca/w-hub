// 가짜 파일 저장소(Supabase Storage 흉내, 메모리): 서버 함수 lib/storage.ts 가 부르는 주소만 흉내 낸다.
//   저장소 보기·만들기 · 올릴 주소 만들기 · 그 주소로 올리기(PUT, 폼 또는 그대로) · 크기 보기(HEAD) · 내려받기 · 보기 주소 만들기 · 목록 · 지우기.
//   서비스 키가 맞아야 한다(올리기는 주소의 token 만). 보기 주소의 유효 시간(expiresIn)을 기록해 시험이 10분인지 본다.
import { portFree } from "./port_free.ts";

export const FAKE_KEY = "fake-service-key";
export interface FakeStorage { url: string; buckets: Map<string, { public: boolean; limit: number; mime: string[] }>; files: Map<string, Uint8Array>; signs: { path: string; seconds: number }[]; close: () => Promise<void> }

export function serveStorage(port: number): FakeStorage {
  const buckets = new Map<string, { public: boolean; limit: number; mime: string[] }>(), files = new Map<string, Uint8Array>(), tokens = new Map<string, string>();
  const signs: { path: string; seconds: number }[] = [];
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*" } });
  portFree(port, "가짜 파일 저장소", "파일 올리기·내려받기가 엉뚱한 곳으로 갑니다");
  const ac = new AbortController();
  const server = Deno.serve({ port, signal: ac.signal, onListen: () => {} }, async (req) => {
    const u = new URL(req.url), p = decodeURIComponent(u.pathname.replace(/^\/storage\/v1/, ""));
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "*", "access-control-allow-headers": "*" } });
    // 올리기(브라우저): 주소의 token 만 본다
    let m = p.match(/^\/object\/upload\/sign\/([^/]+)\/(.+)$/);
    if (m && req.method === "PUT") {
      const key = `${m[1]}/${m[2]}`;
      if (tokens.get(u.searchParams.get("token") ?? "") !== key) return json({ error: "bad token" }, 400);
      const ct = req.headers.get("content-type") ?? "";
      let bytes: Uint8Array;
      if (ct.startsWith("multipart/form-data")) {
        const fd = await req.formData();
        const f = [...fd.values()].find((v) => v instanceof File) as File;
        bytes = new Uint8Array(await f.arrayBuffer());
      } else bytes = new Uint8Array(await req.arrayBuffer());
      const b = buckets.get(m[1]);
      if (b && bytes.length > b.limit) return json({ error: "too big" }, 413);
      if (files.has(key)) return json({ error: "exists" }, 409);
      files.set(key, bytes);
      return json({ Key: key });
    }
    // 보기 주소(signView 가 준 /object/sign/…?token=view-…)로 받기 — 실제 보관함처럼 파일을 돌려줌(점검 프로그램 시험)
    const v = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/);
    if (v && req.method === "GET" && (u.searchParams.get("token") ?? "").startsWith("view-")) {
      const f = files.get(`${v[1]}/${v[2]}`);
      // 쪽 그림(JPEG 머리 FF D8 FF)은 image/jpeg — 화면이 회전 보정 때 <img crossOrigin> 으로 읽는다(실제 저장소처럼 CORS 허용)
      const type = f && f[0] === 0xff && f[1] === 0xd8 && f[2] === 0xff ? "image/jpeg" : "application/pdf";
      return f ? new Response(f.slice(), { headers: { "content-type": type, "access-control-allow-origin": "*" } }) : json({ error: "not found" }, 400);
    }
    if (req.headers.get("authorization") !== `Bearer ${FAKE_KEY}` || req.headers.get("apikey") !== FAKE_KEY) return json({ error: "unauthorized" }, 401);
    if (m && req.method === "POST") {
      const t = crypto.randomUUID();
      tokens.set(t, `${m[1]}/${m[2]}`);
      return json({ url: `/object/upload/sign/${m[1]}/${m[2].split("/").map(encodeURIComponent).join("/")}?token=${t}` });
    }
    m = p.match(/^\/bucket\/([^/]+)$/);
    if (m && req.method === "GET") {
      const b = buckets.get(m[1]);
      return b ? json({ id: m[1], public: b.public, file_size_limit: b.limit, allowed_mime_types: b.mime }) : json({ error: "not found" }, 404);
    }
    if (m && req.method === "PUT") {
      const b = buckets.get(m[1]), n = await req.json();
      if (!b) return json({ error: "not found" }, 404);
      buckets.set(m[1], { public: n.public === true, limit: Number(n.file_size_limit), mime: n.allowed_mime_types });
      return json({ message: "updated" });
    }
    if (p === "/bucket" && req.method === "POST") {
      const b = await req.json();
      if (buckets.has(b.id)) return json({ error: "exists" }, 409);
      buckets.set(b.id, { public: b.public === true, limit: Number(b.file_size_limit), mime: b.allowed_mime_types });
      return json({ name: b.id });
    }
    // 목록(옮기기 파일 대조용): 한 단계씩 — 그 폴더의 파일(id 있음)과 하위 폴더(id null). Supabase 처럼 limit·offset
    m = p.match(/^\/object\/list\/([^/]+)$/);
    if (m && req.method === "POST") {
      const { prefix = "", limit = 100, offset = 0 } = await req.json();
      const pre = `${m[1]}/${prefix ? String(prefix).replace(/\/?$/, "/") : ""}`, seen = new Map<string, unknown>();
      for (const [k, v] of files) {
        if (!k.startsWith(pre)) continue;
        const rest = k.slice(pre.length), i = rest.indexOf("/");
        if (i < 0) seen.set(rest, { name: rest, id: crypto.randomUUID(), metadata: { size: v.length } });
        else if (!seen.has(rest.slice(0, i))) seen.set(rest.slice(0, i), { name: rest.slice(0, i), id: null, metadata: null });
      }
      return json([...seen.values()].sort((a, b) => String((a as { name: string }).name).localeCompare(String((b as { name: string }).name))).slice(offset, offset + limit));
    }
    m = p.match(/^\/object\/sign\/([^/]+)\/(.+)$/);
    if (m && req.method === "POST") {
      const key = `${m[1]}/${m[2]}`;
      if (!files.has(key)) return json({ error: "not found" }, 400);
      const { expiresIn } = await req.json();
      signs.push({ path: key, seconds: expiresIn });
      return json({ signedURL: `/object/sign/${m[1]}/${m[2]}?token=view-${crypto.randomUUID()}` });
    }
    // 지우기(여러 개): DELETE /object/<저장소> { prefixes: [위치…] } → 지운 것 목록(없는 위치는 건너뜀)
    m = p.match(/^\/object\/([^/]+)$/);
    if (m && req.method === "DELETE") {
      const { prefixes = [] } = await req.json();
      const gone = (prefixes as string[]).filter((x) => files.delete(`${m![1]}/${x}`)).map((name) => ({ name }));
      return json(gone);
    }
    m = p.match(/^\/object\/([^/]+)\/(.+)$/);
    if (m && (req.method === "HEAD" || req.method === "GET")) {
      const f = files.get(`${m[1]}/${m[2]}`);
      if (!f) return json({ error: "not found" }, 400);
      return new Response(req.method === "HEAD" ? null : f.slice(), { headers: { "content-length": String(f.length), "content-type": "application/pdf" } });
    }
    return json({ error: "no route" }, 404);
  });
  return { url: `http://localhost:${port}`, buckets, files, signs, close: async () => { ac.abort(); await server.finished; } };
}
