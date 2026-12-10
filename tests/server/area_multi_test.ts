// 영역을 둘 이상 받는 액션의 권한 검사(lib/registry.ts) — 권한과 열림을 같은 영역에서 함께 확인하는지.
//   classMeta·classTerm(수업·성적주말반) · naesinBoot·naesinSubjectSave(성적내신·분석)
//   계정(한쪽만 권한·둘 다) × 영역 열림(둘 다·한쪽만·둘 다 닫힘) 표 전부. 원장은 열림과 상관없이 통과(지금 규칙 그대로).
// 가상 자료만. 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8099);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, I: J = {};
const m = (area: string, role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area, role, center_ids: cids });
const ready = async (area: string, on: boolean) => { await sql`update core.workspace_areas set ready = ${on} where workspace_id = 'weiz' and area = ${area}`; };
const STATES: [boolean, boolean][] = [[true, true], [true, false], [false, true], [false, false]];
const ko = (on: boolean) => (on ? "열림" : "닫힘");

async function users(list: [string, J[]][]) {
  for (const [u, ms] of list) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships: [m("students", "viewer"), ...ms] }));
    T[u] = await login(`${u}@test.kr`);
  }
}

Deno.test({ name: "준비: 계정·과정·학기·센터", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) if (c.workspace_id === "weiz") C[c.name] = c.id;
  ok200(await W(T.owner, "classSetup", { kind: "course", name: "가상과정" }));
  I.course = (await W(T.owner, "classMeta")).json.courses[0].id;
  ok200(await W(T.owner, "classSetup", { kind: "term", course_id: I.course, name: "가상학기" }));
  I.term = (await W(T.owner, "classMeta")).json.terms[0].id;
  await users([
    ["cC", [m("class", "viewer")]], ["cW", [m("scores_weekly", "viewer")]], ["cB", [m("class", "viewer"), m("scores_weekly", "viewer")]],
    ["nN", [m("scores_naesin", "admin")]], ["nA", [m("analysis", "admin")]], ["nB", [m("scores_naesin", "admin"), m("analysis", "admin")]],
    // 두 영역 센터 범위가 다름: 성적내신은 송도, 분석은 청라
    ["nX", [m("scores_naesin", "admin", [C["송도"]]), m("analysis", "admin", [C["청라"]])]],
  ]);
}});

Deno.test({ name: "classMeta·classTerm(수업·성적주말반): 권한 있는 영역이 열려 있어야 통과 — 권한은 한쪽, 열린 것은 다른 쪽이면 '아직 열지 않은 영역'", ...opts, fn: async () => {
  const acc: [string, string[]][] = [["cC", ["class"]], ["cW", ["scores_weekly"]], ["cB", ["class", "scores_weekly"]]];
  for (const [c, w] of STATES) {
    await ready("class", c); await ready("scores_weekly", w);
    for (const [u, areas] of acc) {
      const pass = (areas.includes("class") && c) || (areas.includes("scores_weekly") && w);
      for (const [a, b] of [["classMeta", {}], ["classTerm", { term_id: I.term }]] as [string, J][]) {
        const r = await W(T[u], a, b);
        eq([r.status, r.json.code ?? "ok"], pass ? [200, "ok"] : [403, "area_closed"], `${a} ${u} 수업${ko(c)} 주말반${ko(w)}`);
      }
    }
    for (const a of ["classMeta", "classTerm"]) eq((await W(T.owner, a, { term_id: I.term })).status, 200, `${a} 원장 수업${ko(c)} 주말반${ko(w)}`);
  }
  eq((await W(T.nN, "classMeta")).json.code, "forbidden", "두 영역 다 권한 없음 = 권한 없음(전과 같음)");
  await ready("class", true); await ready("scores_weekly", true);
}});

Deno.test({ name: "naesinBoot·naesinSubjectSave(성적내신·분석): 권한 있는 영역이 열려 있어야 통과, 쓰는 센터 범위도 열린 영역 것", ...opts, fn: async () => {
  const acc: [string, string[]][] = [["nN", ["scores_naesin"]], ["nA", ["analysis"]], ["nB", ["scores_naesin", "analysis"]]];
  let k = 0;
  for (const [n, an] of STATES) {
    await ready("scores_naesin", n); await ready("analysis", an);
    for (const [u, areas] of acc) {
      const tag = `${u} 내신${ko(n)} 분석${ko(an)}`;
      const pass = (areas.includes("scores_naesin") && n) || (areas.includes("analysis") && an);
      const r = await W(T[u], "naesinSubjectSave", { center_id: C["송도"], name: `가상과목${k++}`, layout: "basic" });
      eq([r.status, r.json.code ?? "ok"], pass ? [200, "ok"] : [403, "area_closed"], `naesinSubjectSave ${tag}`);
      // naesinBoot 는 화면이 보낸 영역(area) 하나만 본다(run 안에서 그 영역의 권한·열림 — 전부터 같은 영역 확인)
      for (const area of areas) {
        const on = area === "scores_naesin" ? n : an;
        const b = await W(T[u], "naesinBoot", { area });
        eq([b.status, b.json.code ?? "ok"], on ? [200, "ok"] : [403, "area_closed"], `naesinBoot(${area}) ${tag}`);
      }
    }
    eq((await W(T.owner, "naesinSubjectSave", { center_id: C["송도"], name: `가상과목${k++}`, layout: "basic" })).status, 200, `원장 내신${ko(n)} 분석${ko(an)}`);
  }
  // 센터 범위: 성적내신(송도)이 닫히고 분석(청라)만 열리면, 쓰는 권한은 분석 것 → 송도 과목은 못 고치고 청라는 됨
  await ready("scores_naesin", false); await ready("analysis", true);
  eq((await W(T.nX, "naesinSubjectSave", { center_id: C["송도"], name: "가상과목송도", layout: "basic" })).status, 403, "닫힌 영역(성적내신)의 센터 범위로 통과하지 않음");
  ok200(await W(T.nX, "naesinSubjectSave", { center_id: C["청라"], name: "가상과목청라", layout: "basic" }));
  await ready("scores_naesin", true); await ready("analysis", false);
  ok200(await W(T.nX, "naesinSubjectSave", { center_id: C["송도"], name: "가상과목송도2", layout: "basic" }));
  eq((await W(T.nX, "naesinSubjectSave", { center_id: C["청라"], name: "가상과목청라2", layout: "basic" })).status, 403, "닫힌 영역(분석)의 센터 범위로 통과하지 않음");
  await ready("analysis", false);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
