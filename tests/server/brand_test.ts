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
  eq((await save(T.owner, "weiz", "footer", png(10, 10))).status, 400); // 없는 자리(banner 는 0036 에서 생김)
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

// 센터별 출력물 로고(0029, 총괄 결정 2)
Deno.test({ name: "센터 로고: 올리기·덮어쓰기·지우기(공통과 따로) · doc 자리만 · 다른 작업공간 센터 거절 · 권한 · 받기는 로그인하면 공통 + 센터 한 번에", ...opts, fn: async () => {
  const cs = await sql`select id::int as id, workspace_id from org.centers order by id`;
  const [a1, a2] = cs.filter((c) => c.workspace_id === "weiz").map((c) => c.id as number), b1 = cs.find((c) => c.workspace_id === "yonsei")!.id as number;
  const csave = (tk: string, ws: string, slot: string, center: unknown, data: Uint8Array) => call({ action: "brandSave", token: tk, ws, slot, center, data: b64(data) });
  eq((await save(T.owner, "weiz", "doc", png(600, 115))).status, 200, "공통 출력물 로고");
  eq((await csave(T.owner, "weiz", "doc", a1, png(416, 80))).status, 200);
  eq((await csave(T.owner, "weiz", "doc", a2, png(416, 81))).status, 200);
  eq((await csave(T.owner, "weiz", "doc", a1, webp(420, 80))).status, 200, "같은 센터는 덮어씀");
  const rows = async () => (await sql`select slot, center_id::int as c, width, height from core.brand_assets where workspace_id = 'weiz' and slot = 'doc' order by center_id nulls first`)
    .map((r) => [r.c, r.width, r.height]);
  eq(await rows(), [[null, 600, 115], [a1, 420, 80], [a2, 416, 81]], "공통 한 줄 + 센터마다 한 줄");
  // 거절: 다른 작업공간 센터 · 없는 센터 · 이상한 값 · doc 밖의 자리 · 원장 아님 · 로그인 없음
  const r1 = await csave(T.owner, "weiz", "doc", b1, png(10, 10));
  eq([r1.status, r1.json.code], [400, "brand_center"], "다른 작업공간의 센터");
  eq((await csave(T.owner, "weiz", "doc", 99999999, png(10, 10))).status, 400, "없는 센터");
  eq((await csave(T.owner, "weiz", "doc", "x", png(10, 10))).status, 400, "숫자 아님");
  eq((await csave(T.owner, "weiz", "top", a1, png(10, 10))).status, 400, "센터 로고는 출력물 로고 자리만");
  eq((await csave(T.t, "weiz", "doc", a1, png(10, 10))).status, 403);
  eq((await call({ action: "brandSave", ws: "weiz", slot: "doc", center: a1, data: b64(png(10, 10)) })).status, 401);
  eq((await call({ action: "brandClear", token: T.t, ws: "weiz", slot: "doc", center: a1 })).status, 403);
  eq((await call({ action: "brandClear", token: T.owner, ws: "yonsei", slot: "doc", center: a1 })).status, 400, "지우기도 다른 작업공간 센터 거절");
  eq(await rows(), [[null, 600, 115], [a1, 420, 80], [a2, 416, 81]], "거절 뒤 그대로");
  // DB 도 막음: 같은 센터·자리 두 줄 · 센터 줄의 doc 밖 자리
  await sql`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height) values ('weiz', 'doc', ${a2}, 'image/png', ${png(1, 1)}, 1, 1)`.then(() => ok(false, "겹침이 들어감"), () => {});
  await sql`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height) values ('weiz', 'top', ${a2}, 'image/png', ${png(1, 1)}, 1, 1)`.then(() => ok(false, "센터 top 이 들어감"), () => {});
  await sql`insert into core.brand_assets (workspace_id, slot, mime, data, width, height) values ('weiz', 'doc', 'image/png', ${png(1, 1)}, 1, 1)`.then(() => ok(false, "공통 두 줄이 들어감"), () => {});
  // 받기
  const pub = await call({ action: "brandGet" });
  eq(pub.json.items.filter((x: J) => x.slot === "doc").map((x: J) => [x.ws, x.center ?? null]), [["weiz", null]], "로그인 없이: 공통 출력물 로고만(센터 것 없음)");
  const all = await call({ action: "brandGet", token: T.t });
  const docs = all.json.items.filter((x: J) => x.slot === "doc");
  eq(docs.map((x: J) => [x.ws, x.center ?? null, x.w]), [["weiz", null, 600], ["weiz", a1, 420], ["weiz", a2, 416]], "로그인: 공통 + 센터 한 번에");
  const again = await call({ action: "brandGet", token: T.t, have: { [`weiz/doc/${a1}`]: docs[1].v } });
  eq(again.json.items.filter((x: J) => x.slot === "doc").map((x: J) => "b64" in x), [true, false, true], "센터 열쇠도 판이 같으면 내용 뺌");
  // 지우기: 그 센터 것만, 공통·다른 센터 그대로 · 기록에 센터 번호
  const c = await call({ action: "brandClear", token: T.owner, ws: "weiz", slot: "doc", center: a1 });
  eq([c.status, c.json.cleared], [200, true]);
  eq(await rows(), [[null, 600, 115], [a2, 416, 81]]);
  const lg = await sql`select action, detail from core.audit_log where action like 'brand%' and detail ? 'center_id' order by id`;
  eq(lg.map((l) => [l.action, l.detail.center_id]), [["brandSave", a1], ["brandSave", a2], ["brandSave", a1], ["brandClear", a1]]);
  // 센터가 지워지면 그 로고도 사라짐(on delete cascade) — 시험용 센터를 새로 만들어 확인
  const [nc] = await sql`insert into org.centers (workspace_id, name) values ('weiz', '가상센터로고') returning id::int as id`;
  eq((await csave(T.owner, "weiz", "doc", nc.id, png(5, 5))).status, 200);
  await sql`delete from org.centers where id = ${nc.id}`;
  eq((await sql`select count(*)::int as n from core.brand_assets where center_id = ${nc.id}`)[0].n, 0);
}});

// #181 검수 3·5: 센터 줄은 그 사람이 들어갈 수 있는 작업공간 것만 · 지난 센터 목록(원장만)과 지난 센터 로고
Deno.test({ name: "센터 로고 받기: 들어갈 수 있는 작업공간의 센터 것만 · 지난 센터 목록은 원장에게만 · 지난 센터에도 로고를 올림", ...opts, fn: async () => {
  const [a2] = (await sql`select center_id::int as c from core.brand_assets where workspace_id = 'weiz' and center_id is not null`).map((r) => r.c as number);
  ok(a2, "앞 시험이 남긴 작업공간 A 센터 로고");
  await login("brand-y@test.kr", "가상다른");
  eq((await call({ action: "userSave", token: T.owner, email: "brand-y@test.kr", name: "가상다른", status: "approved", is_owner: false,
    memberships: [{ workspace_id: "yonsei", area: "students", role: "admin", center_ids: null }] })).status, 200);
  T.y = await login("brand-y@test.kr", "가상다른");
  const docs = async (tk: string) => (await call({ action: "brandGet", token: tk })).json;
  const y = await docs(T.y);
  eq(y.items.filter((x: J) => x.slot === "doc").map((x: J) => [x.ws, x.center ?? null]), [["weiz", null]], "다른 작업공간 사람: 공통 줄만(센터 줄 0)");
  eq(y.items.filter((x: J) => x.center).length, 0);
  ok(!("past_centers" in y), "원장 아니면 지난 센터 목록 없음");
  const t = await docs(T.t);
  eq(t.items.filter((x: J) => x.center).map((x: J) => [x.ws, x.center]), [["weiz", a2]], "그 작업공간 사람은 센터 줄도");
  ok(!("past_centers" in t));
  // 지난 센터: 과거 자료용(kind past) · 운영 중이지 않은(active false) 센터 — 원장 목록에만, 운영 중 센터는 목록에 없음
  const [p1] = await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', '가상지난센터', 'past') returning id::int as id`;
  const [p2] = await sql`insert into org.centers (workspace_id, name, active) values ('weiz', '가상닫은센터', false) returning id::int as id`;
  const o = await docs(T.owner);
  const past = (o.past_centers as J[]).filter((c) => c.ws === "weiz").map((c) => [c.id, c.name]);
  ok(past.some(([id]) => id === p1.id) && past.some(([id]) => id === p2.id), JSON.stringify(past));
  const cur = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' and active and kind = 'current'`).map((r) => r.id as number);
  eq(past.filter(([id]) => cur.includes(id as number)), [], "운영 중 센터는 지난 센터 목록에 없음");
  eq(Object.keys((o.past_centers as J[])[0]).sort(), ["id", "name", "ws"]);
  eq((await call({ action: "brandSave", token: T.owner, ws: "weiz", slot: "doc", center: p1.id, data: b64(png(30, 6)) })).status, 200, "지난 센터에도 로고");
  eq((await docs(T.owner)).items.filter((x: J) => x.center === p1.id).map((x: J) => [x.w, x.h]), [[30, 6]]);
  await sql`delete from org.centers where id = any(${[p1.id, p2.id]})`;
}});

// 성적표 배너 자리(0036, 총괄 결정): 다른 로고와 같은 권한 · 공통 한 줄만(센터 줄 없음) · 로그인 없이는 주지 않음 · 0036 은 두 번 넣어도 같고 옛 값 셋은 그대로
Deno.test({ name: "성적표 배너: 원장만 올리기·바꾸기·삭제 · 센터 배너 거절 · 로그인 없이 받지 않음 · 0036 다시 넣어도 같음", ...opts, fn: async () => {
  const MIG36 = new URL("../../supabase/migrations/0036_brand_banner.sql", import.meta.url);
  await sql.unsafe(await Deno.readTextFile(MIG36));
  await sql.unsafe(await Deno.readTextFile(MIG36));
  const [ck] = await sql`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'core.brand_assets'::regclass and conname = 'brand_assets_slot_check'`;
  for (const s of ["top", "doc", "icon", "banner"]) ok(ck.d.includes(`'${s}'`), `${s} 를 받음: ${ck.d}`);
  await sql`insert into core.brand_assets (workspace_id, slot, mime, data, width, height) values ('weiz', 'footer', 'image/png', ${png(1, 1)}, 1, 1)`.then(() => ok(false, "없는 자리가 들어감"), () => {});
  const [a1] = (await sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1`).map((r) => r.id as number);
  eq((await save(T.t, "weiz", "banner", png(800, 120))).status, 403, "원장 아님");
  eq((await call({ action: "brandSave", ws: "weiz", slot: "banner", data: b64(png(800, 120)) })).status, 401, "로그인 없음");
  eq((await save(T.owner, "weiz", "banner", png(800, 120))).status, 200);
  eq((await save(T.owner, "weiz", "banner", webp(900, 150))).status, 200, "바꾸기 = 덮어씀");
  eq((await call({ action: "brandSave", token: T.owner, ws: "weiz", slot: "banner", center: a1, data: b64(png(10, 10)) })).status, 400, "센터 배너는 없음");
  await sql`insert into core.brand_assets (workspace_id, slot, center_id, mime, data, width, height) values ('weiz', 'banner', ${a1}, 'image/png', ${png(1, 1)}, 1, 1)`.then(() => ok(false, "DB 에 센터 배너가 들어감"), () => {});
  eq((await sql`select width, height, center_id from core.brand_assets where workspace_id = 'weiz' and slot = 'banner'`).map((r) => [r.width, r.height, r.center_id]), [[900, 150, null]]);
  eq((await call({ action: "brandGet" })).json.items.filter((x: J) => x.slot === "banner").length, 0, "로그인 없이는 배너를 주지 않음");
  eq((await call({ action: "brandGet", token: T.t })).json.items.filter((x: J) => x.slot === "banner").map((x: J) => [x.ws, x.w, x.h]), [["weiz", 900, 150]], "로그인하면 받음");
  eq((await call({ action: "brandClear", token: T.t, ws: "weiz", slot: "banner" })).status, 403);
  const c = await call({ action: "brandClear", token: T.owner, ws: "weiz", slot: "banner" });
  eq([c.status, c.json.cleared], [200, true]);
  const lg = await sql`select action, detail->>'slot_ko' as k from core.audit_log where action like 'brand%' and detail->>'slot' = 'banner' order by id`;
  eq(lg.map((l) => [l.action, l.k]), [["brandSave", "성적표 배너"], ["brandSave", "성적표 배너"], ["brandClear", "성적표 배너"]]);
}});

Deno.test({ name: "끝", ...opts, fn: async () => { await sql`delete from core.brand_assets`; await sql.end(); jwks.shutdown(); } });
