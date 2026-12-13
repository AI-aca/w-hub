// 가짜 홈페이지 수신(whub-ingest 흉내, 메모리): lib/homepage_push.ts 의 postToHomepage 가 보내는 요청만 받는다.
//   서명(HMAC-SHA256 hex, "시각.본문")·시각(앞뒤 5분)·멱등 키(머리 = 본문)를 실제처럼 검사하고, 같은 키는 idempotent: true 로 같은 post_id 를 돌려준다.
//   응답 꼴은 실제 whub-ingest 와 같게: { ok, idempotent, post_id: 숫자, status: "pending", warnings } (+ 시험용 review_url). 거절은 { ok: false, error }.
//   기출 분석의 unit_weights 는 실제처럼 weight(0~100 숫자) 필수 — 없으면 400 invalid_payload.
//   nextFail 로 다음 한 번만 실패(상태 번호·받는 쪽 error)나 지연(delayMs: 머리 전, bodyDelayMs: 머리는 보내고 본문만 늦게)·검토 주소 바꾸기(reviewUrl)·
//   422 guard_blocked(guard: 걸린 칸·규칙)·옛 꼴 응답(legacy: post_id 글자 + deduplicated)을 넣는다.
export interface FakeFail {
  status?: number; code?: string; delayMs?: number; bodyDelayMs?: number; reviewUrl?: string; redirect?: boolean;
  guard?: { field: unknown; rule: unknown }[]; legacy?: boolean;
}
export interface FakeHomepage {
  url: string;
  received: { key: string; body: Record<string, unknown>; headers: Record<string, string> }[];
  posts: Map<string, number>;
  nextFail: FakeFail | null;
  close: () => Promise<void>;
}

async function hmacHex(secret: string, msg: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(msg))), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function serveHomepage(port: number, secret: string): FakeHomepage {
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });
  const ac = new AbortController(), timers = new Map<ReturnType<typeof setTimeout>, () => void>();
  const sleep = (ms: number) => new Promise<void>((r) => { const t = setTimeout(() => { timers.delete(t); r(); }, ms); timers.set(t, r); });
  const me: FakeHomepage = { url: `http://127.0.0.1:${port}/functions/v1/whub-ingest`, received: [], posts: new Map(), nextFail: null, close: async () => {} };
  let seq = 0;
  const server = Deno.serve({ port, hostname: "127.0.0.1", signal: ac.signal, onListen: () => {} }, async (req) => {
    const raw = await req.text();
    if (req.method !== "POST" || new URL(req.url).pathname !== "/functions/v1/whub-ingest") return json({ ok: false, code: "not_found" }, 404);
    const ts = req.headers.get("x-whub-timestamp") ?? "", sig = req.headers.get("x-whub-signature") ?? "", key = req.headers.get("x-idempotency-key") ?? "";
    if (!/^\d+$/.test(ts) || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return json({ ok: false, code: "stale_timestamp" }, 401);
    if (sig !== await hmacHex(secret, `${ts}.${raw}`)) return json({ ok: false, code: "bad_signature" }, 401);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return json({ ok: false, code: "bad_json" }, 400); }
    if (!key || body.idempotency_key !== key) return json({ ok: false, code: "key_mismatch" }, 400);
    me.received.push({ key, body, headers: Object.fromEntries(req.headers) });
    if (body.kind === "exam_analysis") {
      const uw = (body.analysis as Record<string, unknown> | undefined)?.unit_weights;
      const okW = Array.isArray(uw) && uw.every((x) => {
        const w = (x as Record<string, unknown> | null)?.weight;
        return typeof w === "number" && Number.isFinite(w) && w >= 0 && w <= 100;
      });
      if (!okW) return json({ ok: false, error: "invalid_payload" }, 400);
    }
    const f = me.nextFail;
    if (f) {
      me.nextFail = null;
      if (f.delayMs) await sleep(f.delayMs);
      if (f.guard) return json({ ok: false, error: "guard_blocked", blocks: f.guard }, 422);
      if (f.status) return json({ ok: false, error: f.code ?? "server_error", message: "fail injected" }, f.status);
      if (f.redirect) return new Response(null, { status: 307, headers: { location: me.url } }); // 같은 주소로 다시 보내라 — 따라가면 received 가 2번
      if (f.reviewUrl) return json({ ok: true, post_id: "post-odd", deduplicated: false, review_url: f.reviewUrl });
      if (f.bodyDelayMs) {
        const ms = f.bodyDelayMs, enc = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          async start(c) { c.enqueue(enc.encode('{"ok":true,')); await sleep(ms); try { c.enqueue(enc.encode('"post_id":"late"}')); c.close(); } catch { /* 받는 쪽이 이미 끊음 */ } },
        });
        return new Response(stream, { headers: { "content-type": "application/json" } });
      }
    }
    const old = me.posts.get(key), id = old ?? ++seq;
    if (old == null) me.posts.set(key, id);
    const review_url = `http://127.0.0.1:${port}/review/${id}`;
    if (f?.legacy) return json({ ok: true, post_id: String(id), deduplicated: old != null, review_url }); // 옛 꼴(글자 post_id·deduplicated)
    return json({ ok: true, idempotent: old != null, post_id: id, status: "pending", warnings: { name_suspect_count: 0, tone_warn_count: 0 }, review_url });
  });
  me.close = async () => {
    for (const [t, r] of timers) { clearTimeout(t); r(); } // 지연 중인 응답도 바로 끝내 서버가 닫히게
    timers.clear();
    ac.abort();
    await server.finished;
  };
  return me;
}
