// 관리 › 센터 · 학교 · 선생님 추가: 저장은 들어갔는데 답을 못 받은 화면이 값을 고쳐 다시 넣어도 하나로(2027-01-01, lib/org_add.ts). 자료는 모두 가상
import "../local/guard_first.ts";
import { deepStrictEqual } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095), DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr,owner2@test.kr");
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
const W = (action: string, b: J = {}, u = "one") => call({ action, token: T[u], ws: "weiz", ...b });
const ok = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
let k = 0; const key = () => `test-key-${String(++k).padStart(6, "0")}`;
Deno.test({ name: "준비: 원장 계정 둘", ...opts, fn: async () => { T.one = await login("owner@test.kr"); T.two = await login("owner2@test.kr"); } });

const list = async (l: string) => (ok(await W("orgList"))[l] as J[]).filter((x) => x.name.startsWith("가상넣기"));
const CASES: { name: string; action: string; list: string; a: J; b: J; show: (x: J) => string; clear: () => Promise<unknown> }[] = [
  { name: "학교", action: "schoolSave", list: "schools", a: { name: "가상넣기중", level: "중", active: true }, b: { name: "가상넣기고", level: "고", active: true, sort: 3 }, show: (x) => `${x.name} ${x.level} ${x.sort}`, clear: () => sql`delete from org.schools where name like '가상넣기%'` },
  { name: "센터", action: "centerSave", list: "centers", a: { name: "가상넣기일", active: true }, b: { name: "가상넣기이", active: true, sort: 7 }, show: (x) => `${x.name} ${x.sort}`, clear: () => sql`delete from org.centers where name like '가상넣기%'` },
  { name: "선생님", action: "staffSave", list: "staff", a: { name: "가상넣기갑", subjects: [], memo: "", title: "", active: true }, b: { name: "가상넣기을", subjects: ["대수", "기하"], memo: "가상 메모", title: "강사", active: true }, show: (x) => `${x.name} ${x.subjects.join("·")} ${x.memo} ${x.title}`.trim(), clear: () => sql`delete from org.staff where name like '가상넣기%'` },
];
for (const c of CASES) {
  const t = (name: string, fn: () => Promise<void>) => Deno.test({ name: `${c.name}: ${name}`, ...opts, fn: async () => { await fn(); await c.clear(); } });
  const A = (b: J = {}, u = "one") => W(c.action, { ...c.a, ...b }, u), B = (b: J = {}, u = "one") => W(c.action, { ...c.b, ...b }, u);
  const rows = async () => (await list(c.list)).map(c.show).sort(), full = (x: J) => c.show({ sort: 0, subjects: [], memo: "", title: "", ...x }), wa = full(c.a), wb = full(c.b);
  t("열쇠를 안 보내면(옛 화면) 전처럼 둘 · 열쇠만 있고 일부러 하나 더 넣은 것도 둘", async () => { ok(await A()); ok(await B({ client_key: key() })); eq(await rows(), [wa, wb].sort()); });
  t("답만 잃고 그대로 다시 넣으면 '이미 있습니다'로 막지 않고 끝남 · 고쳐 다시 넣으면 그 줄을 고침", async () => {
    const k1 = key(), k2 = key(); ok(await A({ client_key: k1 })); eq(ok(await A({ client_key: k1 })).again, true); eq(await rows(), [wa]);
    const [x] = await list(c.list); ok(await B({ client_key: k2, was_keys: [k1] })); const [y] = await list(c.list);
    eq([await rows(), y.id], [[wb], x.id]); eq(ok(await B({ client_key: k2, was_keys: [k1] })).again, true);
    ok(await A({ client_key: key(), was_keys: [k1, k2] })); eq(await rows(), [wa], "처음 값으로 되돌려 넣기");
  });
  t("고친 것보다 늦게 온 앞 것은 '이미 있음' · 같은 순간에 와도 하나", async () => {
    const [k1, k2] = [key(), key()]; ok(await B({ client_key: k2, was_keys: [k1] })); eq([ok(await A({ client_key: k1 })).again, await rows()], [true, [wb]]); await c.clear();
    for (let n = 0; n < 4; n++) {
      const [q1, q2] = [key(), key()], two = [() => A({ client_key: q1 }), () => B({ client_key: q2, was_keys: [q1] })];
      for (const r of await Promise.all((n % 2 ? two : two.reverse()).map((f) => f()))) ok(r);
      eq(await rows(), [wb], `${n}번째`); await c.clear();
    }
  });
  t("그사이 다른 분이 고쳤으면 409 — 덮지 않고 새로 만들지도 않음 · 지웠으면 새로 하나(학교는 지울 수 있어 되살리지 않고 알린 뒤 새 열쇠로)", async () => {
    const [k1, k2] = [key(), key()]; ok(await A({ client_key: k1 })); const [x] = await list(c.list);
    ok(await W(c.action, { ...x, ...(c.action === "staffSave" ? { memo: "다른 분" } : { sort: 9 }) }, "two")); const now = await rows();
    const r = await B({ client_key: k2, was_keys: [k1] }); eq([r.status, r.json.code, await rows()], [409, "conflict", now]);
    await c.clear(); const again = await B({ client_key: k2, was_keys: [k1] });
    if (c.action === "schoolSave") { eq([again.status, again.json.code, again.json.sent_changed, await rows()], [404, "not_found", true, []], "들어갔던 것을 알림 — 화면의 '알 수 없습니다' 띠가 걷힘"); ok(await B({ client_key: key() })); } else ok(again);
    eq(await rows(), [wb]);
  });
  t("다른 분이 보낸 열쇠는 쓰지 않음 · 고치기에는 열쇠가 아무 일도 안 함", async () => {
    const [k1, k2] = [key(), key()]; ok(await A({ client_key: k1 }, "two")); ok(await B({ client_key: k2, was_keys: [k1] })); eq(await rows(), [wa, wb].sort());
    const x = (await list(c.list)).find((r) => c.show(r) === wa)!; ok(await W(c.action, { ...x, active: false, client_key: k2, was_keys: [k1] })); eq((await list(c.list)).map((r) => `${c.show(r)} ${r.active}`).sort(), [`${wa} false`, `${wb} true`].sort());
  });
}
Deno.test({ name: "학교: 앞서 들어간 이름과 같은 학교로 적힌 학생이 있어도, 고쳐 다시 넣는 것은 이름 바꾸기가 아니라 추가 — 학생의 학교를 묻지도 바꾸지도 않음", ...opts, fn: async () => {
  const s = ok(await W("studentSave", { name: "가상학생", school_name: "가상넣기중" })).id, [k1, k2] = [key(), key()];
  ok(await W("schoolSave", { ...CASES[0].a, client_key: k1 })); ok(await W("schoolSave", { ...CASES[0].b, client_key: k2, was_keys: [k1] }));
  eq((await sql`select school_name from people.students where id = ${s}`)[0].school_name, "가상넣기중"); eq((await list("schools")).map((x) => x.name), ["가상넣기고"]); await CASES[0].clear();
}});
Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
