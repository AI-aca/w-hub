// 일일보고서 서버 시험이 같이 쓰는 준비: 로그인 가짜 구글 · 계정 7종 · 부르기 도구 · 가상 자료.
// 계정(작업공간 B = 'yonsei' 의 영역 daily): 원장 · 열람 · 입력 · 입력2 · 관리 · 영역 권한 없음(학생 명부 열람만) · 작업공간 A 관리자.
// 이름·학교는 모두 지어낸 것(가상학생01 · 가상중). 로컬 Postgres(db_reset 뒤), 주소는 SUPABASE_DB_URL.
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";

export const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8094);
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
export const jwks = serveJwks(JWKS_PORT);
const api = await import("../../supabase/functions/api/handler.ts");
export const handle = watch(api.handle);
export const sql = postgres(DB_URL, { prepare: false, max: 2, onnotice: () => {} });
export const opts = { sanitizeOps: false, sanitizeResources: false };
export const WS = "yonsei";

// deno-lint-ignore no-explicit-any
export type J = Record<string, any>;
export type R = { status: number; json: J };
export async function call(body: J): Promise<R> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
export const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email.split("@")[0] }) })).json.token as string;
/** 계정 토큰 */
export const T: Record<string, string> = {};
export const W = (who: string, action: string, b: J = {}, ws = WS) => call({ action, token: T[who], ws, ...b });
export const ok200 = (r: R, m = ""): J => { deepStrictEqual(r.status, 200, `${m} ${JSON.stringify(r.json).slice(0, 400)}`); return r.json; };
export const no = (r: R, status: number, m = ""): J => { deepStrictEqual(r.status, status, `${m} ${JSON.stringify(r.json).slice(0, 400)}`); return r.json; };

/** 계정 7종 + 영역 켜기(시험 안에서만 — 0024 는 꺼진 채로 만든다) */
export async function setupAccounts(): Promise<void> {
  T.owner = await login("owner@test.kr");
  const m = (ws: string, area: string, role: string) => ({ workspace_id: ws, area, role, center_ids: null });
  const list: [string, J[]][] = [
    ["vw", [m(WS, "daily", "viewer")]], ["ed", [m(WS, "daily", "editor")]], ["ed2", [m(WS, "daily", "editor")]], ["ad", [m(WS, "daily", "admin")]],
    ["noarea", [m(WS, "students", "viewer")]], ["wz", [m("weiz", "students", "admin"), m("weiz", "scores_naesin", "admin")]],
  ];
  for (const [u, ms] of list) {
    await login(`daily-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `daily-${u}@test.kr`, name: `가상${u}`, status: "approved", memberships: ms }), u);
    T[u] = await login(`daily-${u}@test.kr`);
  }
  await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area = 'daily'`;
}

/** 줄 값(새 줄) */
export const row = (type: string, course: string | null, name: string, o: J = {}): J => ({ type, course, student_name: name, school_name: "가상중", grade: 2, class_name: "9A(1)화", amount: type === "pre" || type === "diag" ? null : 300000, memo: "", ...o });
export const add = async (who: string, day: string, v: J) => ok200(await W(who, "dailyEntrySave", { day, values: v }), `줄 넣기 ${day}`).row as J;
export const dayView = async (day: string, who = "owner") => ok200(await W(who, "dailyDay", { day }), `하루 보기 ${day}`);

/** 오늘(한국 시각) — 서버와 같은 셈 */
export const todayKst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
export const addDays = (d: string, n: number) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/** 같은 씨앗이면 늘 같은 수열(mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function closeAll(): Promise<void> { await sql.end(); jwks.shutdown(); }
