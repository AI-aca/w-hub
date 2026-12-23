// 요청마다 정해진 질의 줄이기(lib/db.ts · lib/auth.ts · lib/perm.ts wsAccess · lib/area_open.ts)가 권한 · 세션 판정을 바꾸지 않았는지. 로컬 Postgres(db_reset 후), 가상 자료만.
//   ① 거래 첫 문장(set_config 한 번): 거래마다 역할은 whub_app · 문장 시간 한도 20s, 낮춘 역할로는 표를 만들 수 없음
//   ② 최근 접속(last_seen)은 5분 넘게 지났을 때만 쓴다. 만료(expires_at)는 요청으로 바뀌지 않고, 만료 판정은 last_seen 과 상관없다
//      (막 쓴 last_seen 이어도 기한 지난 세션은 401 · 오래된 last_seen 이어도 기한 안 세션은 200). 승인 아닌 계정 · 기한 지난 세션은 last_seen 을 쓰지 않는다
//   ③ 권한 · 열림을 한 질의로 읽어도 판정은 같다: 권한 없음 403 forbidden · 단계 모자람 403 · 닫힌 영역 403 area_closed(원장은 통과) · 여러 영역 중 권한과 열림이 같은 영역이어야 통과
//   ④ 요청 사이에 기억하지 않는다: 권한을 빼거나 영역을 닫은 바로 다음 요청부터 막힘, 다시 주면 바로 다음 요청부터 통과
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8121);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const { db } = await import("../../supabase/functions/api/lib/db.ts");
const { sha256 } = await import("../../supabase/functions/api/lib/util.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: J = {};
const seenOf = async (t: string) => (await sql`select last_seen, expires_at from core.sessions where token_hash = ${await sha256(t)}`)[0] as { last_seen: Date; expires_at: Date };
const ago = (t: string, min: number) => sql`update core.sessions set last_seen = now() - make_interval(mins => ${min}) where token_hash = ${t}`;
const save = (memberships: J[]) => call({ action: "userSave", token: T.owner, email: "rq-t@test.kr", status: "approved", memberships });
/** classMeta: 영역 class · scores_weekly 가운데 하나(보기 이상) */
const meta = (tok: string) => call({ action: "classMeta", token: tok, ws: "weiz" });

Deno.test({ name: "준비: 원장 · 선생 계정(권한 없음)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await login("rq-t@test.kr");
  eq((await save([])).status, 200);
  T.t = await login("rq-t@test.kr");
  // 시험 영역 둘의 열림을 정해 둔다: class 켬 · scores_weekly 끔
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'class'`;
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_weekly'`;
} });

Deno.test({ name: "① 거래 첫 문장: 역할 whub_app · 문장 시간 한도 20s(거래마다)", ...opts, fn: async () => {
  for (let i = 0; i < 2; i++) {
    const [r] = await db((tx) => tx`select current_user::text as who, current_setting('statement_timeout') as st`);
    eq([r.who, r.st], ["whub_app", "20s"]);
  }
  // 낮춘 역할로는 시험 표지 같은 관리용 표를 고칠 수 없다(역할이 정말 바뀜 — 이름만 같은 것이 아님)
  let denied = "";
  try { await db((tx) => tx`create table core.zz_rq_probe (x int)`); } catch (e) { denied = String((e as { code?: string }).code ?? ""); }
  eq(denied, "42501", "whub_app 은 표를 만들 수 없음");
} });

Deno.test({ name: "② last_seen 은 5분 넘게 지났을 때만 씀 · 만료는 last_seen 과 상관없음", ...opts, fn: async () => {
  const t = await login("owner@test.kr"), h = await sha256(t);
  const a0 = await seenOf(t);
  eq((await call({ action: "me", token: t })).status, 200);
  const a1 = await seenOf(t);
  eq(a1.last_seen.getTime(), a0.last_seen.getTime(), "로그인 직후(5분 안) — 쓰지 않음");
  eq(a1.expires_at.getTime(), a0.expires_at.getTime(), "만료는 요청으로 바뀌지 않음");
  await ago(h, 4);
  const b0 = await seenOf(t);
  eq((await call({ action: "me", token: t })).status, 200);
  eq((await seenOf(t)).last_seen.getTime(), b0.last_seen.getTime(), "4분 전 — 쓰지 않음");
  await ago(h, 6);
  const c0 = await seenOf(t);
  eq((await call({ action: "me", token: t })).status, 200);
  const c1 = await seenOf(t);
  eq(c1.last_seen.getTime() > c0.last_seen.getTime() + 5 * 60_000, true, "6분 전 — 지금으로 씀");
  eq(c1.expires_at.getTime(), a0.expires_at.getTime(), "쓴 뒤에도 만료 그대로");
  // 만료 판정은 expires_at 만: 막 쓴 last_seen 이어도 기한이 지나면 401, 그때 last_seen 은 쓰지 않음
  await sql`update core.sessions set expires_at = now() - interval '1 second', last_seen = now() - interval '1 hour' where token_hash = ${h}`;
  const d0 = await seenOf(t);
  eq((await call({ action: "me", token: t })).json.code, "no_session", "기한 지난 세션");
  eq((await seenOf(t)).last_seen.getTime(), d0.last_seen.getTime(), "기한 지난 세션은 last_seen 을 쓰지 않음");
  // 오래 쉰 세션(last_seen 3일 전)이어도 기한 안이면 통과
  const t2 = await login("owner@test.kr");
  await ago(await sha256(t2), 3 * 24 * 60);
  eq((await call({ action: "me", token: t2 })).status, 200, "last_seen 이 오래돼도 기한 안이면 통과");
  // 승인 아닌 계정의 남은 세션: 401 이고 last_seen 을 쓰지 않음
  const t3 = await login("rq-t@test.kr"), h3 = await sha256(t3);
  await ago(h3, 10);
  await sql`update core.users set status = 'pending' where email = 'rq-t@test.kr'`;
  const e0 = await seenOf(t3);
  eq((await call({ action: "me", token: t3 })).json.code, "no_session", "승인 아닌 계정");
  eq((await seenOf(t3)).last_seen.getTime(), e0.last_seen.getTime(), "승인 아닌 계정은 last_seen 을 쓰지 않음");
  // 막힌 계정(blocked)의 남은 세션도 401
  await sql`update core.users set status = 'blocked' where email = 'rq-t@test.kr'`;
  const b = await call({ action: "me", token: t3 });
  eq([b.status, b.json.code], [401, "no_session"], "막힌 계정");
  await sql`update core.users set status = 'approved' where email = 'rq-t@test.kr'`;
  eq((await call({ action: "me", token: "없는토큰" })).json.code, "no_session", "없는 세션");
} });

Deno.test({ name: "③ 권한 · 열림 판정 그대로(권한 없음 · 단계 모자람 · 닫힌 영역 · 여러 영역 중 같은 영역)", ...opts, fn: async () => {
  eq((await meta(T.t)).json.code, "forbidden", "권한 줄 없음");
  // 열린 class 보기 → 통과
  eq((await save([{ workspace_id: "weiz", area: "class", role: "viewer" }])).status, 200);
  eq((await meta(T.t)).status, 200, "열린 영역 보기");
  // 권한은 닫힌 scores_weekly 에만 → 닫힌 영역(원장은 닫혀도 통과)
  eq((await save([{ workspace_id: "weiz", area: "scores_weekly", role: "viewer" }])).status, 200);
  eq((await meta(T.t)).json.code, "area_closed", "권한은 닫힌 영역에만");
  eq((await meta(T.owner)).status, 200, "원장은 닫힌 영역도 통과");
  // 작업공간이 다르면 없음: 작업공간 A 의 열린 class 보기 권한만 있으면 A 는 통과, B 의 같은 이름 영역은 forbidden
  //   (권한이 닫힌 영역뿐이면 작업공간 거르기가 빠져도 area_closed 로 막혀 보이므로, 열린 영역 권한으로 본다 — 검수 msg_08f7a5bafcb0)
  eq((await save([{ workspace_id: "weiz", area: "class", role: "viewer" }])).status, 200);
  eq((await meta(T.t)).status, 200, "작업공간 A 열린 영역");
  const other = await call({ action: "classMeta", token: T.t, ws: "yonsei" });
  eq([other.status, other.json.code], [403, "forbidden"], "다른 작업공간");
  // 단계 모자람: 보기 권한으로 편집 동작 → 403
  eq((await save([{ workspace_id: "weiz", area: "class", role: "viewer" }])).status, 200);
  const r = await call({ action: "incidentSave", token: T.t, ws: "weiz" });
  eq([r.status, r.json.code], [403, "forbidden"], "보기 권한으로 고치기");
} });

Deno.test({ name: "④ 요청 사이에 기억하지 않음: 권한을 빼거나 영역을 닫은 바로 다음 요청부터 막힘", ...opts, fn: async () => {
  eq((await save([{ workspace_id: "weiz", area: "class", role: "viewer" }])).status, 200);
  eq((await meta(T.t)).status, 200);
  eq((await save([])).status, 200);
  eq((await meta(T.t)).json.code, "forbidden", "권한을 뺀 바로 다음 요청");
  eq((await save([{ workspace_id: "weiz", area: "class", role: "viewer" }])).status, 200);
  eq((await meta(T.t)).status, 200, "다시 준 바로 다음 요청");
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'class'`;
  eq((await meta(T.t)).json.code, "area_closed", "영역을 닫은 바로 다음 요청");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'class'`;
  eq((await meta(T.t)).status, 200, "다시 켠 바로 다음 요청");
} });

Deno.test({ name: "정리", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_weekly'`;
  await sql.end();
  await jwks.shutdown?.();
} });
