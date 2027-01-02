// 가짜 홈페이지 수신(whub-ingest 흉내, 메모리): lib/homepage_push.ts 의 postToHomepage 가 보내는 요청만 받는다.
//   서명(HMAC-SHA256 hex, "시각.본문")·시각(앞뒤 5분)·멱등 키(머리 = 본문)를 실제처럼 검사하고, 같은 키는 idempotent: true 로 같은 post_id 를 돌려준다.
//   응답 꼴은 실제 whub-ingest 와 같게: { ok, idempotent, post_id: 숫자, status: "pending", warnings } (+ 시험용 review_url). 거절은 { ok: false, error }.
//   기출 분석의 unit_weights 는 실제처럼 weight(0~100 숫자) 필수 — 없으면 400 invalid_payload.
//   기출 분석의 줄 수 · 글자 수도 실제처럼 본다(한 칸이라도 넘으면 글 전체를 400, field 는 걸린 칸 — analysisOver).
//   nextFail 로 다음 한 번만 실패(상태 번호·받는 쪽 error)나 지연(delayMs: 머리 전, bodyDelayMs: 머리는 보내고 본문만 늦게)·검토 주소 바꾸기(reviewUrl)·
//   422 guard_blocked(guard: 걸린 칸·규칙)·옛 꼴 응답(legacy: post_id 글자 + deduplicated)을 넣는다.
//   실패 응답 꼴은 받는 쪽 규격 6절과 같게: 400 `{ ok: false, error, field }`, 422 `{ ok: false, error: "guard_blocked", field, rule, blocks }`(field·rule = 첫 걸림).
//   명단 점수는 실제처럼 소수 둘째 자리까지만 받는다(넘으면 400 bad_score + field `groups[i].rows[j].score`).
export interface FakeFail {
  status?: number; code?: string; field?: unknown; delayMs?: number; bodyDelayMs?: number; reviewUrl?: string; redirect?: boolean;
  guard?: { field: unknown; rule: unknown }[]; legacy?: boolean;
  /** 하위 코드(받는 쪽 규격 6-3 의 401 `{ error: "unauthorized", code: "bad_signature" }` 꼴) */
  sub?: string;
}
/** 명단 점수가 소수 둘째 자리를 넘는 첫 칸 자리(없으면 null) — 받는 쪽 규격 3-3 rows[j].score */
export function scoreTooFine(b: Record<string, unknown>): string | null {
  for (const [i, g] of (Array.isArray(b.groups) ? b.groups : []).entries()) {
    for (const [j, x] of (Array.isArray(g?.rows) ? g.rows : []).entries()) {
      const s = (x as Record<string, unknown>)?.score;
      if (typeof s === "number" && Number(s.toFixed(2)) !== s) return `groups[${i}].rows[${j}].score`;
    }
  }
  return null;
}
/** 기출 분석에서 받는 쪽 한도를 넘는 첫 칸 자리(없으면 null): 총평 2000자 · 단원별 비중 30줄 · 나눔과 유형 분포 10줄 · 문항별 표의 글자 수와 번호(정수는 1~200) */
export function analysisOver(b: Record<string, unknown>): string | null {
  const a = (b.analysis ?? {}) as Record<string, unknown>, rows = (k: string) => (Array.isArray(a[k]) ? a[k] : []) as Record<string, unknown>[];
  if (String(a.overview ?? "").length > 2000) return "analysis.overview";
  for (const [k, n] of [["unit_weights", 30], ["form_dist", 10], ["difficulty_dist", 10], ["type_dist", 10]] as const) if (rows(k).length > n) return `analysis.${k}`;
  for (const [i, q] of rows("questions").entries()) {
    for (const [k, n] of [["no", 12], ["difficulty", 10], ["form", 30], ["type", 30], ["unit", 60], ["note", 300]] as const) if (String(q[k] ?? "").length > n) return `analysis.questions[${i}].${k}`;
    const m = /^(\d+)\s*번?$/.exec(String(q.no ?? ""));
    if (m && (Number(m[1]) < 1 || Number(m[1]) > 200)) return `analysis.questions[${i}].no`;
  }
  return null;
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

/** 우수자 명단(exam_honors_list) 받는 쪽 확정 규격(2026-12-14): 동의 true · 기준 1~40자 · 묶음 1~4(중1·중2·중3·고등, 겹침 없음) ·
 *  묶음당 1~200줄·모두 500줄 · 줄: 이름 2~20자(대문자 O 가림) · 학교 1~40자 · 학년 중1~고3 · 점수 90~100 · 점수↓ → 학교 → 이름 순 · image 칸 없음 */
export function honorsListOk(b: Record<string, unknown>): boolean {
  const len = (v: unknown, lo: number, hi: number) => typeof v === "string" && [...v].length >= lo && [...v].length <= hi;
  const gs = b.groups;
  if (b.consent_checked !== true || !len(b.criteria, 1, 40) || "image" in b || !Array.isArray(gs) || gs.length < 1 || gs.length > 4) return false;
  if (b.caption != null && !len(b.caption, 0, 300)) return false;
  const labels = gs.map((g) => (g as Record<string, unknown>)?.label);
  if (new Set(labels).size !== labels.length || !labels.every((l) => ["중1", "중2", "중3", "고등"].includes(l as string))) return false;
  let total = 0;
  for (const g of gs as { rows?: unknown }[]) {
    const rs = g.rows;
    if (!Array.isArray(rs) || rs.length < 1 || rs.length > 200) return false;
    total += rs.length;
    for (const [i, x] of (rs as Record<string, unknown>[]).entries()) {
      if (!len(x?.name, 2, 20) || !String(x.name).includes("O") || !len(x.school, 1, 40) || !["중1", "중2", "중3", "고1", "고2", "고3"].includes(x.grade as string)) return false;
      if (typeof x.score !== "number" || !(x.score >= 90 && x.score <= 100)) return false;
      if (i > 0 && (rs[i - 1] as { score: number }).score < x.score) return false; // 점수 내림차순(학교·이름 순은 정렬 규칙 차이가 있어 보지 않음)
    }
  }
  return total <= 500;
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
      const over = analysisOver(body);
      if (over) return json({ ok: false, error: "invalid_payload", field: over }, 400);
    }
    if (body.kind === "exam_honors_list") {
      const fine = scoreTooFine(body);
      if (fine) return json({ ok: false, error: "bad_score", field: fine }, 400);
      if (!honorsListOk(body)) return json({ ok: false, error: "invalid_payload" }, 400);
    }
    const f = me.nextFail;
    if (f) {
      me.nextFail = null;
      if (f.delayMs) await sleep(f.delayMs);
      if (f.guard) return json({ ok: false, error: "guard_blocked", ...(f.guard[0] ? { field: f.guard[0]?.field, rule: f.guard[0]?.rule } : {}), blocks: f.guard }, 422);
      if (f.status) return json({ ok: false, error: f.code ?? "server_error", ...(f.sub !== undefined ? { code: f.sub } : {}), ...(f.field !== undefined ? { field: f.field } : {}), message: "fail injected" }, f.status);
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
