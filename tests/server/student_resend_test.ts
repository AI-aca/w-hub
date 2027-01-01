// 새 학생 · 새 입시 등록: 답만 잃은 뒤 고쳐서 다시 넣어도 하나(lib/student_resend.ts, 2027-01-01). 자료는 모두 가상
//   그대로 다시 = 이미 있음 · 고쳐 다시 = 앞서 들어간 학생/등록 줄을 고침 · 늦게 온 앞 것 · 그사이 바뀜은 덮지 않음 · 남의 열쇠 · 다른 학생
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
const S: J = {};
/** 등록 창의 한 줄 */
const add = async (row: J, top: J = {}, u = "one") => ok(await W("studentBulkSave", { rows: [{ key: "0", ...row }], ...top }, u)).results[0] as J;
const kids = async () => (await sql`select name, school_name, memo from people.students where name like '가상다시%' and status = 'active' order by name`).map((r) => [r.name, r.school_name, r.memo].filter(Boolean).join(" "));
const regs = async (id: string) => (await sql`select t.school_year, coalesce(p.work_manage, true) as m, coalesce(p.gifted_school, '') as g, coalesce(p.teacher_name, '') as t,
    coalesce((select string_agg(x.school_name, ',') from admission.targets x where x.track_id = t.id), '') as target
  from people.student_tracks t left join admission.profiles p on p.track_id = t.id where t.student_id = ${id} order by 1`).map((r) => [r.school_year, r.m ? "관리" : "진단만", r.g, r.target, r.t].filter(Boolean).join(" "));
const clear = async () => {
  const ids = (await sql`select id from people.students where name like '가상다시%'`).map((r) => r.id);
  await sql`delete from admission.targets where track_id in (select id from people.student_tracks where student_id = any(${ids}))`; await sql`delete from admission.profiles where track_id in (select id from people.student_tracks where student_id = any(${ids}))`;
  await sql`delete from people.student_tracks where student_id = any(${ids})`; await sql`delete from people.students where id = any(${ids})`;
};
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, ...opts, fn: async () => { await fn(); await clear(); } });
Deno.test({ name: "준비: 원장 계정 둘", ...opts, fn: async () => { T.one = await login("owner@test.kr"); T.two = await login("owner2@test.kr"); } });

const A = { name: "가상다시갑", school_name: "가상중", memo: "하나" }, B = { name: "가상다시을", school_name: "나라중", memo: "둘" };
t("새 학생: 그대로 다시 = 이미 있음(같은 학생) · 고쳐 다시 = 그 학생을 고침(이름 · 학교 · 메모 · 바뀐 내역) · 처음 값으로 되돌려도 하나", async () => {
  const [k1, k2, k3] = [key(), key(), key()], a = await add({ ...A, client_key: k1 }); eq(await add({ ...A, client_key: k1 }), a); eq(await kids(), ["가상다시갑 가상중 하나"]);
  eq(await add({ ...B, client_key: k2, was_keys: [k1] }), { ...a, fixed: "가상다시갑" }); eq(await kids(), ["가상다시을 나라중 둘"]);
  eq((await sql`select detail->'changes' as c from core.audit_log where action = '학생 변경' and detail->>'id' = ${a.id}`).map((r) => r.c), [{ 이름: ["가상다시갑", "가상다시을"], 학교: ["가상중", "나라중"], 메모: ["하나", "둘"] }]);
  eq((await add({ ...B, client_key: k2, was_keys: [k1] })).id, a.id); eq((await add({ ...A, client_key: k3, was_keys: [k1, k2] })).id, a.id); eq(await kids(), ["가상다시갑 가상중 하나"]);
});
t("새 학생: 열쇠가 없거나(옛 화면) 답을 받은 뒤 새로 넣은 것은 전처럼 둘 · 같은 내용이면 '같은 학생'으로 물음", async () => {
  await add(A); await add({ ...B, client_key: key() }); eq(await kids(), ["가상다시갑 가상중 하나", "가상다시을 나라중 둘"]); eq((await add({ ...A, client_key: key() })).result, "same");
});
t("새 학생: 앞 것이 늦게 와도 · 같은 순간에 와도 하나", async () => {
  const [k1, k2] = [key(), key()]; await add({ ...B, client_key: k2, was_keys: [k1] }); eq((await add({ ...A, client_key: k1 })).result, "saved"); eq(await kids(), ["가상다시을 나라중 둘"]); await clear();
  for (let n = 0; n < 4; n++) {
    const [q1, q2] = [key(), key()], two = [() => add({ ...A, client_key: q1 }), () => add({ ...B, client_key: q2, was_keys: [q1] })];
    eq((await Promise.all((n % 2 ? two : two.reverse()).map((f) => f()))).map((r) => r.result), ["saved", "saved"]); eq(await kids(), ["가상다시을 나라중 둘"], `${n}번째`); await clear();
  }
});
t("새 학생: 그사이 다른 분이 고쳤으면 그 줄만 실패 — 덮지도 새로 만들지도 않음 · 남의 열쇠는 쓰지 않음 · 고친 이름이 이미 있는 다른 학생이면 물음", async () => {
  const [k1, k2] = [key(), key()], a = await add({ ...A, client_key: k1 }); ok(await W("studentSave", { ...A, id: a.id, ver: 1, memo: "다른 분" }, "two"));
  const r = await add({ ...B, client_key: k2, was_keys: [k1] }); eq([r.result, r.message.startsWith("앞서 보낸 것이 이미 들어갔고"), await kids()], ["failed", true, ["가상다시갑 가상중 다른 분"]]); await clear();
  const k3 = key(); await add({ ...A, client_key: k3 }, {}, "two"); eq((await add({ ...B, client_key: key(), was_keys: [k3] })).fixed, undefined); eq((await kids()).length, 2);
  const k4 = key(); await add({ ...A, name: "가상다시병", client_key: k4 }); const x = await add({ ...B, client_key: key(), was_keys: [k4] }); eq([x.result, x.same.name, (await kids()).length], ["same", "가상다시을", 3]);
});
const SCI = { via: "admission", sci: true, school_year: 2028, adm_work: "manage" };
t("새 학생 + 입시 등록: 학년도 · 지원학교 · 구분을 고쳐 다시 넣으면 학생도 등록도 하나", async () => {
  const [k1, k2, k3, k4] = [key(), key(), key(), key()], a = await add({ ...A, client_key: k1, adm: { target_school: "가상과고", gifted_school: "가상영재", is_reference: false } }, SCI);
  eq([a.sci, await regs(a.id)], [true, ["2028 관리 가상영재 가상과고"]]); eq(await add({ ...A, client_key: k1, adm: { target_school: "가상과고", gifted_school: "가상영재", is_reference: false } }, SCI), a);
  eq((await add({ ...A, client_key: k2, was_keys: [k1], adm: { target_school: "나라과고", gifted_school: "", is_reference: false } }, { ...SCI, school_year: 2029 })).sci, true); eq(await regs(a.id), ["2029 관리 나라과고"]);
  await add({ ...A, client_key: k3, was_keys: [k1, k2], adm: { target_school: "", gifted_school: "", is_reference: false } }, { ...SCI, school_year: 2029 }); eq(await regs(a.id), ["2029 관리"]);
  await add({ ...A, client_key: k4, was_keys: [k1, k2, k3] }, { ...SCI, school_year: 2029, adm_work: "record" }); eq([await regs(a.id), await kids()], [["2029 진단만"], ["가상다시갑 가상중 하나"]]);
  const r = await add({ ...A, client_key: key(), was_keys: [k1, k2, k3, k4] }); eq([r.result, r.message.includes("입시 2029학년도에도 등록되어 있습니다")], ["failed", true]); // 입시 등록을 끄고 다시: 이미 들어간 등록을 말없이 두지 않음
});
t("여러 명: 답만 잃고 그대로 다시 보내면 줄마다 이미 들어간 학생 · 하나도 더 생기지 않음", async () => {
  const [k1, k2] = [key(), key()], rows = [{ key: "a", ...A, client_key: k1 }, { key: "b", ...B, client_key: k2 }], one = ok(await W("studentBulkSave", { rows, ...SCI })).results;
  eq(ok(await W("studentBulkSave", { rows, ...SCI })).results, one); eq([(await kids()).length, await regs(one[0].id), await regs(one[1].id)], [2, ["2028 관리"], ["2028 관리"]]);
});
t("이미 있는 학생을 입시 명단에(학생 등록 창 셋째 탭): 그대로 다시 = 넣은 것 · 학년도를 고쳐 다시 = 그 등록을 고침 · 다른 학생에게는 닿지 않음", async () => {
  const a = await add(A), b = await add(B), [k1, k2] = [key(), key()], put = (id: string, y: number, x: J) => add({ existing_id: id, name: "가상", ...x }, { ...SCI, school_year: y });
  eq([(await put(a.id, 2028, { client_key: k1 })).sci, (await put(a.id, 2028, { client_key: k1 })).sci, (await put(a.id, 2028, { client_key: key() })).sci], [true, true, false]);
  eq((await put(a.id, 2029, { client_key: k2, was_keys: [k1] })).sci, true); eq(await regs(a.id), ["2029 관리"]);
  await put(b.id, 2030, { client_key: key(), was_keys: [k1, k2] }); eq([await regs(a.id), await regs(b.id)], [["2029 관리"], ["2030 관리"]]);
});
t("학생 화면 [입시 등록]: 그대로 다시 = 200 · 고쳐 다시 = 하나 · 그 학년도에 이미 있거나 그사이 입시 칸이 바뀌었으면 409(덮지 않음) · 늦게 온 앞 것", async () => {
  const a = (await add(A)).id, reg = (y: number, x: J, u = "one") => W("studentTrackSave", { student_id: a, school_year: y, status: "active", adm_work: "manage", ...x }, u), [k1, k2, k3] = [key(), key(), key()];
  ok(await reg(2028, { client_key: k1 })); ok(await reg(2028, { client_key: k1 })); eq((await reg(2028, { client_key: key() })).status, 409);
  eq(ok(await reg(2029, { client_key: k2, was_keys: [k1], adm_work: "record" })).tracks.sci_regs.map((r: J) => [r.school_year, r.work_manage]), [[2029, false]]); ok(await reg(2028, { client_key: k1 })); eq(await regs(a), ["2029 진단만"]);
  ok(await reg(2031, {})); eq((await reg(2031, { client_key: k3, was_keys: [k1, k2] })).status, 409); eq(await regs(a), ["2029 진단만", "2031 관리"]);
  const id = (await sql`select id::int as id from people.student_tracks where student_id = ${a} and school_year = 2029`)[0].id; ok(await W("admProfileSave", { track_id: id, ver: 1, work_manage: true }, "two"));
  const r = await reg(2030, { client_key: k3, was_keys: [k1, k2] }); eq([r.status, r.json.code, await regs(a)], [409, "conflict", ["2029 관리", "2031 관리"]]);
  const h = ok(await W("studentGet", { id: a })).history.map((x: J) => x.detail.changes?.["영재학교·과학고"]).filter(Boolean); eq(h.some((x: string[]) => x[0] === "입시 2028학년도 관리 중" && x[1] === "입시 2029학년도 관리 중 · 생기부 진단만"), true);
});
t("여러 명: 고치거나 뺀 줄의 앞 열쇠를 past_keys 로 물으면 이미 들어간 학생 이름만 알림(고치지 않음) · 안 들어간 것 · 이번 줄 · 남의 것 · 명단에서 뺀 학생은 안 나옴", async () => {
  const [k1, k2, k3, k4] = [key(), key(), key(), key()], many = (rows: J[], top: J = {}, u = "one") => W("studentBulkSave", { rows: rows.map((r, i) => ({ key: String(i), ...r })), ...top }, u);
  const first = ok(await many([{ ...A, client_key: k1 }, { ...B, client_key: k2 }, { ...A, name: "가상다시병", client_key: k3 }])).results as J[], before = await kids();
  const r = ok(await many([{ ...A, client_key: k1 }, { ...B, name: "가상다시정", client_key: key() }], { past_keys: [k2, k3, k4] }));
  eq([r.results.map((x: J) => x.result), r.past], [["saved", "saved"], [{ id: first[1].id, name: "가상다시을" }, { id: first[2].id, name: "가상다시병" }].sort((a, b) => (a.name < b.name ? -1 : 1))]);
  eq((await kids()).length, before.length + 1);
  eq("past" in ok(await many([{ ...A, client_key: k1 }], { past_keys: [k1, k4] })), false); // 이번 줄의 학생 · 안 들어간 열쇠
  eq("past" in ok(await many([{ ...A, client_key: k1 }])), false);
  eq("past" in ok(await many([{ ...A, name: "가상다시무", client_key: key() }], { past_keys: [k2] }, "two")), false); // 남의 열쇠
  await sql`update people.students set status = 'archived' where id = ${first[1].id}`;
  eq(ok(await many([{ ...A, client_key: k1 }], { past_keys: [k2, k3] })).past.map((x: J) => x.name), ["가상다시병"]);
  eq((await many([{ ...A, client_key: k1 }], { past_keys: "x" })).status, 400);
});
Deno.test({ name: "작업공간 B: 새 학생 + 외고·국제고 등록(담당 · 지원학교)도 고쳐 다시 넣으면 하나", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'yonsei'`; const Y = { ...SCI, ws: "yonsei" }, [k1, k2] = [key(), key()], adm = (s: string, w: string) => ({ target_school: s, teacher_name: w, class_group: "", is_reference: false });
  const a = await add({ ...A, client_key: k1, adm: adm("가상외고", "가상담당") }, Y); eq(await regs(a.id), ["2028 관리 가상외고 가상담당"]);
  eq((await add({ ...B, client_key: k2, was_keys: [k1], adm: adm("나라외고", "") }, { ...Y, school_year: 2029 })).id, a.id); eq([await regs(a.id), await kids()], [["2029 관리 나라외고"], ["가상다시을 나라중 둘"]]); await clear();
} });
// 여러 명 등록은 한 번에 100명까지 — 101명 이상은 화면이 100명씩 나눠 차례로 보낸다(옛 생기부분석은 줄 수를 막지 않음)
t("여러 명 251줄을 100명씩 나눠: 가운데 묶음의 답을 잃고 다시 보내도 · 다음 묶음과 같은 순간에 와도 학생마다 하나 · 묶음이 달라도 같은 학생은 알아봄 · 입시 등록도 하나", async () => {
  const rows = Array.from({ length: 251 }, (_, i) => ({ key: `n${i}`, name: `가상다시${String(i).padStart(3, "0")}`, school_name: "가상중", client_key: key() }));
  rows[250] = { ...rows[3]!, key: "n250", client_key: key() }; // 첫 묶음의 넷째와 같은 학생
  const top = { sci: true, school_year: 2028, adm_work: "manage" }, go = (L: typeof rows, x: J = {}) => W("studentBulkSave", { rows: L, ...top, ...x });
  const n = async () => (await sql`select count(*)::int as n, count(distinct s.name)::int as u, (select count(*)::int from people.student_tracks t join people.students k on k.id = t.student_id where k.name like '가상다시%') as r from people.students s where s.name like '가상다시%'`).map((r) => [r.n, r.u, r.r])[0];
  eq((await go(rows)).status, 400, "한 번에는 100명까지"); eq(await n(), [0, 0, 0]);
  const t0 = performance.now(), a = ok(await go(rows.slice(0, 100))); console.log(`100명 한 묶음 ${Math.round(performance.now() - t0)}ms`);
  eq(a.results.every((r: J) => r.result === "saved"), true);
  const lost = ok(await go(rows.slice(100, 200))); // 들어갔는데 답을 잃음
  const [again, last] = await Promise.all([go(rows.slice(100, 200)), go(rows.slice(200))]);
  eq(ok(again).results, lost.results, "같은 학생을 그대로 돌려줌"); const z = ok(last).results as J[];
  eq(z.slice(0, 50).every((r) => r.result === "saved"), true); eq([z[50]!.key, z[50]!.result, z[50]!.same.id], ["n250", "same", a.results[3].id]);
  eq(await n(), [250, 250, 250]);
  // 답을 잃은 묶음에서 한 줄을 뺐으면 남은 99줄과 함께 past_keys 로 물음 → 이미 들어간 그 학생을 알림
  const p = ok(await go(rows.slice(100, 199), { past_keys: [rows[199]!.client_key] })); eq(p.past.map((x: J) => x.name), ["가상다시199"]); eq(await n(), [250, 250, 250]);
});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
