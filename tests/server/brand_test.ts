// 로고 자리(brandGet · brandSave · brandClear) 시험 — 가상 로고(뜻 없는 바이트로 만든 PNG·WebP 머리)만. 실제 로고 파일은 쓰지 않는다.
//   받는 종류(PNG·WebP 머리 바이트) · 거절(SVG·JPEG·400KB 넘음·없는 자리·없는 작업공간) · 권한(원장만, 로그인 없이 저장 못 함) ·
//   로그인 없이 brandGet 이 로고 밖의 것을 주지 않음 · 판(have)이 같으면 내용을 빼고 줌 · 변경 기록 · 같은 순간 저장·지우기.
// 같은 순간 시험 10회: 한 자리 한 줄(primary key)에 upsert·delete 만 하므로 순서 두 가지(앞·뒤 출발)와 겹침을 넉넉히 지나게.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { race, watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8099);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const b64 = (u: Uint8Array) => { let t = ""; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(t); };
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
/** 가상 PNG 머리(서명 + IHDR) + 채움 바이트 */
const png = (w: number, h: number, fill = 32) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...u32(w), ...u32(h), 8, 6, 0, 0, 0, ...new Array(fill).fill(7)]);
/** 가상 WebP(VP8X 머리) */
const webp = (w: number, h: number) => {
  const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
  return new Uint8Array([...new TextEncoder().encode("RIFF"), 40, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8X"), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1), ...new Array(16).fill(0)]);
};
const save = (tk: string, ws: string, slot: string, data: Uint8Array | string) => call({ action: "brandSave", token: tk, ws, slot, data: typeof data === "string" ? data : b64(data) });

Deno.test({ name: "준비: 원장·선생님(승인, 원장 아님)", ...opts, fn: async () => {
  await sql`delete from core.brand_assets`;
  T.owner = await login("owner@test.kr", "원장");
  T.t = await login("brand-t@test.kr", "가상선생");
  eq((await call({ action: "userSave", token: T.owner, email: "brand-t@test.kr", name: "가상선생", status: "approved", is_owner: false, memberships: [{ workspace_id: "weiz", area: "students", role: "admin", center_ids: null }] })).status, 200);
  T.t = await login("brand-t@test.kr", "가상선생"); // 승인 뒤 다시 받은 열쇠
}});

Deno.test({ name: "받는 것: PNG·WebP(머리 바이트로 종류·가로·세로), 같은 자리는 덮어씀, 변경 기록", ...opts, fn: async () => {
  eq((await save(T.owner, "weiz", "top", png(300, 60))).status, 200);
  eq((await save(T.owner, "weiz", "doc", webp(1200, 400))).status, 200);
  eq((await save(T.owner, "yonsei", "icon", "data:image/png;base64," + b64(png(192, 192)))).status, 200); // data: 머리가 붙어도 됨
  eq((await save(T.owner, "weiz", "top", png(400, 80))).status, 200);
  const rows = await sql`select workspace_id, slot, mime, width, height, updated_by from core.brand_assets order by 1, 2`;
  eq(rows.map((r) => [r.workspace_id, r.slot, r.mime, r.width, r.height, r.updated_by]), [
    ["weiz", "doc", "image/webp", 1200, 400, "owner@test.kr"], ["weiz", "top", "image/png", 400, 80, "owner@test.kr"], ["yonsei", "icon", "image/png", 192, 192, "owner@test.kr"]]);
  const logs = await sql`select action, workspace_id, detail from core.audit_log where action like 'brand%' order by id`;
  eq(logs.map((l) => [l.action, l.workspace_id, l.detail.slot]), [["brandSave", "weiz", "top"], ["brandSave", "weiz", "doc"], ["brandSave", "yonsei", "icon"], ["brandSave", "weiz", "top"]]);
}});

Deno.test({ name: "거절: SVG·JPEG·글자·400KB 넘음·없는 자리·없는 작업공간 — 저장된 것은 그대로", ...opts, fn: async () => {
  const before = (await sql`select count(*)::int as n from core.brand_assets`)[0].n;
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...new TextEncoder().encode("JFIF"), ...new Array(40).fill(1)]);
  for (const [what, r, code] of [
    ["SVG", await save(T.owner, "weiz", "top", svg), "brand_type"],
    ["JPEG", await save(T.owner, "weiz", "top", jpeg), "brand_type"],
    ["base64 아님", await save(T.owner, "weiz", "top", "<svg>"), "brand_file"],
    ["400KB 넘음", await save(T.owner, "weiz", "doc", png(1000, 1000, 400 * 1024)), "brand_size"],
  ] as const) { eq([what, r.status, r.json.code], [what, 400, code]); }
  eq((await save(T.owner, "weiz", "banner", png(10, 10))).status, 400);
  eq((await save(T.owner, "nowhere", "top", png(10, 10))).status, 400);
  eq((await sql`select count(*)::int as n from core.brand_assets`)[0].n, before);
}});

Deno.test({ name: "권한: 원장 아닌 선생님·로그인 없이는 저장·지우기 못 함", ...opts, fn: async () => {
  eq((await save(T.t, "weiz", "top", png(10, 10))).status, 403);
  eq((await call({ action: "brandClear", token: T.t, ws: "weiz", slot: "top" })).status, 403);
  eq((await call({ action: "brandSave", ws: "weiz", slot: "top", data: b64(png(10, 10)) })).status, 401);
  eq((await call({ action: "brandClear", ws: "weiz", slot: "top" })).status, 401);
  eq((await sql`select width from core.brand_assets where workspace_id = 'weiz' and slot = 'top'`)[0].width, 400);
}});

Deno.test({ name: "brandGet(로그인 없이): 로그인 화면 자리(doc)만 · 로그인하면 모든 자리 · 판이 같으면 내용 빼고 · 비밀 값·계정·작업공간 이름 없음", ...opts, fn: async () => {
  const r = await call({ action: "brandGet" });
  eq(r.status, 200);
  eq(Object.keys(r.json).sort(), ["items", "ok"]);
  for (const it of r.json.items) eq(Object.keys(it).sort(), ["b64", "h", "mime", "slot", "v", "w", "ws"]);
  eq(r.json.items.map((x: J) => `${x.ws}/${x.slot}`), ["weiz/doc"], "로그인 없이는 로그인 화면 자리만");
  eq((await call({ action: "brandGet", token: "가짜 열쇠" })).json.items.map((x: J) => x.slot), ["doc"], "맞지 않는 열쇠도 로그인 화면 자리만(오류 아님)");
  const all = await call({ action: "brandGet", token: T.t });
  eq(all.json.items.map((x: J) => `${x.ws}/${x.slot}`), ["weiz/doc", "weiz/top", "yonsei/icon"], "로그인한 선생님은 모든 자리");
  const top = all.json.items.find((x: J) => x.slot === "top");
  eq(top.b64, b64(png(400, 80)));
  const again = await call({ action: "brandGet", token: T.t, have: { "weiz/top": top.v, "weiz/doc": "0" } });
  const g = Object.fromEntries(again.json.items.map((x: J) => [`${x.ws}/${x.slot}`, x]));
  eq(["b64" in g["weiz/top"], "b64" in g["weiz/doc"], "b64" in g["yonsei/icon"]], [false, true, true]);
  const text = JSON.stringify(r.json);
  const names = (await sql`select name from core.workspaces`).map((w) => String(w.name)); // 작업공간 이름도 주지 않는다(DB 에서 읽어 비교 — 이름을 시험 글에 적지 않음)
  for (const no of ["owner@test.kr", "client", "secret", "token", ...names]) ok(!text.includes(no), `brandGet 에 '${no}' 없음`);
}});

Deno.test({ name: "지우기: 자리 하나만 지우고 기록, 없는 자리를 지워도 됨(기록 없음)", ...opts, fn: async () => {
  const r = await call({ action: "brandClear", token: T.owner, ws: "weiz", slot: "doc" });
  eq([r.status, r.json.cleared], [200, true]);
  const r2 = await call({ action: "brandClear", token: T.owner, ws: "weiz", slot: "doc" });
  eq([r2.status, r2.json.cleared], [200, false]);
  eq((await sql`select slot from core.brand_assets where workspace_id = 'weiz' order by 1`).map((x) => x.slot), ["top"]);
  eq((await sql`select count(*)::int as n from core.audit_log where action = 'brandClear'`)[0].n, 1);
}});

Deno.test({ name: "같은 순간: 같은 자리에 저장 둘 + 지우기 — 5xx 없음, 남은 줄은 0 또는 1이고 남았으면 저장한 것 중 하나", ...opts, fn: async () => {
  const sizes = [[111, 11], [222, 22]];
  await race(["brandSave", "brandClear"], {
    rounds: 10,
    calls: [() => save(T.owner, "weiz", "icon", png(sizes[0][0], sizes[0][1])), () => save(T.owner, "weiz", "icon", png(sizes[1][0], sizes[1][1])),
      () => call({ action: "brandClear", token: T.owner, ws: "weiz", slot: "icon" })],
    statuses: [200, 200, 200],
    check: async () => {
      const rows = await sql`select width, height from core.brand_assets where workspace_id = 'weiz' and slot = 'icon'`;
      ok(rows.length <= 1);
      if (rows.length) ok(sizes.some(([w, h]) => rows[0].width === w && rows[0].height === h), JSON.stringify(rows));
    },
  });
}});

Deno.test({ name: "끝", ...opts, fn: async () => { await sql`delete from core.brand_assets`; await sql.end(); jwks.shutdown(); } });
