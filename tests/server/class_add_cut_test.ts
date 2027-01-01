// 실전특강 학생 넣기 창(rosterCandidates): 앞 100명만 주면서 모두 몇 명인지(total)도 알리는가 · 그 답으로 화면이 잘렸다는 한 줄을 만드는가(web/src/areas/class/add_cut.ts). 자료는 모두 가상.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { testPort } from "../local/ports.mjs";
import { addCut } from "../../web/src/areas/class/add_cut.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const handle = (await import("../../supabase/functions/api/handler.ts")).handle;
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}, ws = "weiz") => call({ action, token: T[u], ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };

const I: J = {};
const find = async (q = "", ws = "weiz") => ok200(await W("owner", "rosterCandidates", { course_id: I.course, q }, ws));
const kids = async (from: number, to: number, school: string) => { await sql`insert into people.students (workspace_id, name, school_name) select 'weiz', '가상' || lpad(i::text, 3, '0'), ${school} from generate_series(${from}::int, ${to}::int) i`; };

Deno.test({ name: "준비: 가상 과정 · 학생 100명(다른 작업공간에도 한 명)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'class'`;
  ok200(await W("owner", "classSetup", { kind: "course", name: "가상 과정" }));
  I.course = ok200(await W("owner", "classMeta")).courses[0].id;
  await kids(1, 97, "가상첫중"); await kids(98, 100, "가상둘중");
  await sql`insert into people.students (workspace_id, name, school_name) values ('yonsei', '가상000', '가상첫중')`;
}});
Deno.test({ name: "딱 100명이면 다 보이고 잘렸다는 줄이 없음 → 한 명 더 있으면 앞 100명과 '101명 중' 한 줄", ...opts, fn: async () => {
  const a = await find(); eq([a.rows.length, a.total, addCut(a.total, a.rows.length)], [100, 100, ""]);
  await kids(101, 101, "가상둘중");
  const b = await find(); eq([b.rows.length, b.total, b.rows[0].name, b.rows.at(-1).name], [100, 101, "가상001", "가상100"]);
  eq(addCut(b.total, b.rows.length), "학생 101명 중 이름 차례로 앞 100명만 보입니다. 맨 위 칸에 이름이나 학교를 넣어 찾으세요.");
  eq(Object.keys(b.rows[0]).sort(), ["center_id", "id", "name", "name_no", "same_no", "school_name"], "줄마다의 칸은 전과 같음");
}});
Deno.test({ name: "이름 · 학교로 찾으면 찾은 학생만 셈 · 없으면 0 · 이미 넣은 학생과 명단에서 뺀 학생은 셈에서도 빠짐", ...opts, fn: async () => {
  for (const [q, n] of [["가상101", 1], ["가상둘중", 4], ["없는이름", 0]] as [string, number][]) { const r = await find(q); eq([r.rows.length, r.total, addCut(r.total, r.rows.length)], [n, n, ""], q); }
  const all = (await find()).rows; ok200(await W("owner", "rosterAdd", { course_id: I.course, student_ids: [all[0].id] }));
  const r = await find(); eq([r.rows.length, r.total, addCut(r.total, r.rows.length)], [100, 100, ""], "한 명을 넣으면 100명");
  await sql`update people.students set status = 'archived' where id = ${all[1].id}`; eq((await find()).total, 99);
}});
Deno.test({ name: "화면의 한 줄: 서버가 수를 보내지 않으면 말하지 않음", ...opts, fn: () => {
  eq(addCut(1234, 100), "학생 1234명 중 이름 차례로 앞 100명만 보입니다. 맨 위 칸에 이름이나 학교를 넣어 찾으세요."); eq([addCut(undefined, 100), addCut(0, 0)], ["", ""]);
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
