// 입시 › 설정 › 학교별 자소서 문항 한 번에 저장(admEssaySchoolsSave): 모두 저장되거나 하나도 저장되지 않음 · 틀린 학교와 문항을 모두 알림 · 그사이 다른 분이 고친 학교는 덮지 않음 ·
// 학년도를 한 해씩 미는 것도 됨 · 답만 잃고 다시 · 고쳐 다시 보냄 · 동시에 저장 · 권한. 자료는 모두 가상
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { testPort } from "../local/ports.mjs";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { race, watch } from "./race.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8096), DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT), handle = watch((await import("../../supabase/functions/api/handler.ts")).handle), sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
const call = async (body: J): Promise<{ status: number; json: J }> => {
  const r = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: r.status, json: await r.json() };
};
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false }, T: Record<string, string> = {};
const W = (action: string, b: J = {}, u = "owner", ws = "weiz") => call({ action, token: T[u], ws, ...b });
const ok = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const key = () => crypto.randomUUID();
const q = (label: string, limit = 500, content = "가상 문항 내용") => ({ label, content, limit_chars: limit, details: [] as J[] });
const all = (schools: J[], u = "owner", ws = "weiz") => W("admEssaySchoolsSave", { schools }, u, ws);
/** 지금 표에 있는 것: '학교 학년도 문항(글자 수)+…' */
const now = async () => (await sql`select s.school_name, s.school_year, coalesce(string_agg(q.label || '(' || q.limit_chars || ')', '+' order by q.sort), '') as qs
  from admission.essay_schools s left join admission.essay_questions q on q.school_id = s.id where s.workspace_id = 'weiz' group by s.id order by s.id`).map((x) => `${x.school_name} ${x.school_year ?? "기본"} ${x.qs}`);
/** 학교들을 처음부터: 번호와 판 */
const fresh = async (...xs: [string, number | null][]) => {
  await sql`delete from admission.essay_schools where workspace_id = 'weiz'`;
  const out: J[] = [];
  for (const [school_name, school_year] of xs) { const r = ok(await W("admEssaySchoolSave", { school_name, school_year, questions: [q("가상 동기")] })); out.push({ id: r.id, ver: r.ver, school_name, school_year, include_spaces: true, questions: [q("가상 동기")] }); }
  return out;
};

Deno.test({ name: "준비: 원장님 · 관리 · 센터 하나만 맡은 관리 · 입력 권한", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  await sql`update core.workspace_areas set ready = true where area = 'admission'`;
  const c = (ok(await call({ action: "me", token: T.owner })).centers as J[]).find((x) => x.workspace_id === "weiz")!.id;
  for (const [u, m] of [["ad", { role: "admin" }], ["one", { role: "admin", center_ids: [c] }], ["ed", { role: "editor" }]] as [string, J][]) {
    const email = `sa${u}@test.kr`; await login(email);
    ok(await call({ action: "userSave", token: T.owner, email, status: "approved", memberships: [{ workspace_id: "weiz", area: "admission", ...m }] }));
    T[u] = await login(email);
  }
}});

Deno.test({ name: "고친 학교 셋이 한 번에 저장됨 · 안 보낸 학교는 그대로 · 바뀐 내역은 학교마다 한 줄", ...opts, fn: async () => {
  const [a, b, c] = await fresh(["가상갑과고", null], ["가상을과고", 2028], ["가상병과고", 2028], ["가상정과고", null]);
  const n0 = (await sql`select count(*)::int as n from core.audit_log where action = '자소서 문항 저장'`)[0].n;
  const r = ok(await all([{ ...c, questions: [q("가상 동기", 700), { ...q("가상 탐구"), details: [{ title: "가상 소문항", limit_chars: 300 }] }] }, { ...a, include_spaces: false }, { ...b, school_name: "가상을둘과고" }], "ad"));
  eq((r.saved as J[]).map((x) => x.ver), [a.ver + 1, b.ver + 1, c.ver + 1]);
  eq(await now(), ["가상갑과고 기본 가상 동기(500)", "가상을둘과고 2028 가상 동기(500)", "가상병과고 2028 가상 동기(700)+가상 탐구(500)", "가상정과고 기본 가상 동기(500)"]);
  eq((await sql`select include_spaces, updated_by from admission.essay_schools where id = ${a.id}`)[0], { include_spaces: false, updated_by: "saad@test.kr" });
  eq((await sql`select d.title from admission.essay_question_details d join admission.essay_questions q on q.id = d.question_id where q.school_id = ${c.id}`).map((x) => x.title), ["가상 소문항"]);
  eq((await sql`select count(*)::int as n from core.audit_log where action = '자소서 문항 저장'`)[0].n - n0, 3);
}});

Deno.test({ name: "하나라도 틀리면 아무것도 저장하지 않고 어느 학교의 몇 번째 문항인지 모두 알림", ...opts, fn: async () => {
  const [a, b, c] = await fresh(["가상갑과고", null], ["가상을과고", 2028], ["가상병과고", 2028]), was = await now();
  const r = await all([{ ...a, questions: [q("가상 바뀜")] }, { ...b, questions: [q("가상 동기"), q("")] }, { ...c, questions: [q("가상 동기", 500, " ")] }]);
  eq([r.status, r.json.error, await now()], [400, "아무것도 저장하지 않았습니다.\n가상을과고 2028학년도: 2번째 문항의 항목명을 넣으세요.\n가상병과고 2028학년도: 1번째 문항의 내용을 넣으세요.", was]);
  eq([(await all([])).status, (await all([a, a])).status, (await all([{ ...a, id: "x" }])).status, await now()], [400, 400, 400, was]);
  const same = await all([a, { ...b, school_name: a.school_name, school_year: null }]);
  eq([same.status, /'가상갑과고 기본'이 두 번 있습니다/.test(same.json.error), await now()], [400, true, was]);
  const dup = await all([{ ...a, school_name: "가상병과고", school_year: 2028 }, { ...b, questions: [q("가상 바뀜")] }]);
  eq([dup.status, dup.json.error, await now()], [409, "아무것도 저장하지 않았습니다.\n가상병과고 2028학년도 문항이 이미 있습니다.", was], "안 보낸 학교와 같은 이름");
}});

Deno.test({ name: "그사이 다른 분이 고치거나 삭제한 학교가 있으면 덮지 않고 어느 학교인지 알림 — 나머지도 저장하지 않음", ...opts, fn: async () => {
  const [a, b, c] = await fresh(["가상갑과고", null], ["가상을과고", 2028], ["가상병과고", 2028]);
  const b2 = ok(await W("admEssaySchoolSave", { ...b, questions: [q("가상 다른 분")] }, "ad")); ok(await W("admEssaySchoolDelete", { id: c.id, ver: c.ver }, "ad"));
  const was = await now(), mine = (x: J) => ({ ...x, questions: [q("가상 내 것")] });
  const r = await all([a, b, c].map(mine));
  eq([r.status, r.json.code, r.json.sent_changed, r.json.error, await now()], [409, "conflict", undefined, "아무것도 저장하지 않았습니다.\n가상을과고 2028학년도: 다른 분이 먼저 고쳤습니다.\n가상병과고 2028학년도: 그사이 삭제됐습니다.", was]);
  ok(await all([mine(a), { ...mine(b), ver: b2.ver }]));
  eq(await now(), ["가상갑과고 기본 가상 내 것(500)", "가상을과고 2028 가상 내 것(500)"], "새로 받은 판으로 다시 보내면 저장됨");
}});

Deno.test({ name: "적용 학년도를 한 해씩 밀거나 두 학교 이름을 서로 바꿔도 저장됨", ...opts, fn: async () => {
  const [a, b, c] = await fresh(["가상갑과고", 2027], ["가상갑과고", 2028], ["가상을과고", 2028]);
  ok(await all([{ ...a, school_year: 2028 }, { ...b, school_year: 2029 }]));
  eq(await now(), ["가상갑과고 2028 가상 동기(500)", "가상갑과고 2029 가상 동기(500)", "가상을과고 2028 가상 동기(500)"]);
  ok(await all([{ ...a, ver: a.ver + 1, school_name: "가상을과고", school_year: 2028 }, { ...c, school_name: "가상갑과고" }]));
  eq(await now(), ["가상을과고 2028 가상 동기(500)", "가상갑과고 2029 가상 동기(500)", "가상갑과고 2028 가상 동기(500)"]);
}});

Deno.test({ name: "답만 잃고 그대로 다시 · 고쳐서 다시 보내도 '다른 분이 먼저'로 막지 않음 — 그 뒤에 다른 분이 고쳤으면 409, 늦게 닿은 앞 저장은 덮지 않음", ...opts, fn: async () => {
  const [a, b] = await fresh(["가상갑과고", null], ["가상을과고", 2028]);
  const ka = key(), kb = key(), kb2 = key(), A = { ...a, questions: [q("가상 동기", 600)], client_key: ka }, B = { ...b, questions: [q("가상 동기", 600)], client_key: kb };
  const one = ok(await all([A, B])), two = ok(await all([A, B])); // 첫 답을 화면이 못 받음
  eq([two.saved, two.again, await now()], [one.saved, true, ["가상갑과고 기본 가상 동기(600)", "가상을과고 2028 가상 동기(600)"]]);
  const B2 = { ...B, questions: [q("가상 동기", 700)], client_key: kb2, was_keys: [kb] };
  ok(await all([A, B2]));
  eq(await now(), ["가상갑과고 기본 가상 동기(600)", "가상을과고 2028 가상 동기(700)"], "을만 고쳐 다시 보냄");
  ok(await all([A, B])); // 첫 저장이 이제야 한 번 더 닿음
  eq(await now(), ["가상갑과고 기본 가상 동기(600)", "가상을과고 2028 가상 동기(700)"], "고친 값을 되돌리지 않음");
  const v = (await sql`select ver from admission.essay_schools where id = ${b.id}`)[0].ver;
  ok(await W("admEssaySchoolSave", { ...b, ver: v, questions: [q("가상 다른 분")] }, "ad"));
  const r = await all([A, { ...B, questions: [q("가상 동기", 800)], client_key: key(), was_keys: [kb, kb2] }]);
  eq([r.status, r.json.sent_changed, await now()], [409, true, ["가상갑과고 기본 가상 동기(600)", "가상을과고 2028 가상 다른 분(500)"]]);
}});

Deno.test({ name: "두 분이 같은 학교들을 서로 다른 차례로 같은 순간에 저장: 한 분만 저장되고 섞이지 않음", ...opts, fn: async () => {
  await race<J[]>(["admEssaySchoolsSave"], { rounds: 5, statuses: [200, 409],
    setup: async () => await fresh(["가상갑과고", 2028], ["가상을과고", 2028], ["가상병과고", 2028]),
    calls: ["owner", "ad"].map((u, k) => (s: J[]) => all((k ? [...s].reverse() : s).map((x) => ({ ...x, questions: [q(`가상 ${u}`)] })), u)),
    check: async () => { const n = new Set((await now()).map((x) => x.split(" ").slice(2).join(" "))); eq(n.size, 1, [...n].join(" / ")); } });
}});

Deno.test({ name: "권한: 입력 · 센터 하나만 맡은 관리는 막힘 · 다른 작업공간의 학교는 못 고침", ...opts, fn: async () => {
  const [a] = await fresh(["가상갑과고", null]), was = await now(), x = { ...a, questions: [q("가상 바뀜")] };
  eq([(await all([x], "ed")).status, (await all([x], "one")).status, (await all([x], "owner", "yonsei")).status, await now()], [403, 403, 409, was]);
  await sql`delete from admission.essay_schools where workspace_id = 'weiz'`;
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
