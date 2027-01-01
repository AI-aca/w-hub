// 모의고사의 같은 이름 학생: 응시 줄 · 학생 고르기 · 바뀐 내역 · 성적 추이의 구별 글(lib/same_name.ts), 엑셀의 학생 번호 칸(내보낸 것을 다시 가져옴), 이름 글로 찾기.
//   사람들 = same_name_people.ts(모두 지어낸 이름). 학년도 2031 · 새 계정(twin-*)만 쓴다. mock_test.ts 다음에 같은 DB 에서 돌아도 되게.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT2", 8093);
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
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: J = {}, S: J = {}, C: J = {}, I: J = {};
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
import { nowOf, seedTwins, TWINS } from "./same_name_people.ts";
const Y = 2031;
const items = { math: [{ no: "1", area: "대수", max: 10 }], sci: [{ no: "1", area: "물리", max: 10 }] };
const file = (rows: J[], round: number) => ({ file: "가상.xlsx", school_year: Y, round, title: "가상 쌍둥 모의", items, cutoffs: [], rows, subj: "both", center: "" });
const run = async (rows: J[], round: number) => {
  const c = ok200(await W(T.adm, "mockImportCheck", file(rows, round)));
  if (c.errors.length) return { errors: c.errors as string[] };
  return ok200(await W(T.adm, "mockImport", { ...file(rows, round), expect: { exists: c.exists, exam_id: c.exam_id, ver: c.ver, revs: c.revs } }));
};
const label = (t: J) => [t.name, t.tag].filter(Boolean).join(" ");
let names: [string, string];

Deno.test({ name: "준비: 계정 · 같은 이름 학생들", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) if (c.workspace_id === "weiz") C[c.name] = c.id;
  names = Object.keys(C).slice(0, 2) as [string, string];
  await login("twin-adm@test.kr");
  ok200(await call({ action: "userSave", token: T.owner, email: "twin-adm@test.kr", status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role: "admin" }] }));
  T.adm = await login("twin-adm@test.kr");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  Object.assign(S, await seedTwins([C[names[0]], C[names[1]]], async (r) =>
    (await sql`insert into people.students (workspace_id, name, name_no, school_name, center_id, status, created_by) values ('weiz', ${r.name}, ${r.name_no}, ${r.school_name}, ${r.center_id}, ${r.status}, 'owner@test.kr') returning id::text as id`)[0].id));
}});

Deno.test({ name: "응시 줄의 이름: 첫째도 (1) · 명부 전체에서 센 차례 · 학교 · 센터 — 고르기 목록과 성적 추이도 같은 글", ...opts, fn: async () => {
  I.e = ok200(await W(T.adm, "mockCreate", { school_year: Y, round: 1, title: "가상 쌍둥 모의" })).id;
  const live = TWINS.filter((t) => !t.status);
  const add = ok200(await W(T.adm, "mockTakerAdd", { id: I.e, student_ids: live.map((t) => S[t.key]) }));
  const want = Object.fromEntries(live.map((t) => [S[t.key], nowOf(t, names)]));
  eq(Object.fromEntries(add.takers.map((t: J) => [t.student_id, label(t)])), want);
  eq(Object.fromEntries(ok200(await W(T.adm, "mockTrend", { school_year: Y })).students.map((s: J) => [s.id, label(s)])), want);
  // 하나를 빼면 고르기 목록에 그 학생이 같은 글로 나온다(이미 넣은 같은 이름 학생과 함께 놓고)
  const e0 = add.takers.find((t: J) => t.student_id === S.e0);
  ok200(await W(T.adm, "mockTakerDelete", { id: I.e, attempt_id: e0.id }));
  eq(ok200(await W(T.adm, "mockStudents", { id: I.e, q: "쌍학교" })).rows.map(label), [want[S.e0]]);
}});

Deno.test({ name: "학생 고르기: 새 꼴 · 옛 꼴 · 이름만으로 찾음", ...opts, fn: async () => {
  I.e3 = ok200(await W(T.adm, "mockCreate", { school_year: Y, round: 9, title: "가상 빈 모의" })).id;
  const find = async (q: string) => ok200(await W(T.adm, "mockStudents", { id: I.e3, q })).rows.map((r: J) => r.id).sort();
  const ids = (...k: string[]) => k.map((x) => S[x]).sort();
  eq([await find("쌍영일"), await find("쌍영일 (1)"), await find("쌍영일(2)"), await find("쌍영일1")], [ids("a0", "a1"), ids("a0"), ids("a1"), ids("a1")]);
  eq([await find("셋영일이 (2)"), await find("셋영일이2"), await find("쌍학교 (가상나중)"), await find("쌍영일 (9)")], [ids("c1"), ids("c2"), ids("e1"), []]);
}});

Deno.test({ name: "엑셀: 학생 번호 칸이 있으면 이름 꼴과 상관없이 그 학생 — 내보낸 이름 · 옛 꼴 · 이름만", ...opts, fn: async () => {
  const live = TWINS.filter((t) => !t.status), row = (t: typeof TWINS[number], name: string, v: number) => ({ name, center: names[t.at], sid: S[t.key], m: [v], s: [null] });
  for (const [round, of] of [[2, (t: typeof TWINS[number]) => nowOf(t, names)], [3, (t: typeof TWINS[number]) => t.old], [4, (t: typeof TWINS[number]) => t.name]] as const) {
    const r = await run(live.map((t, i) => row(t, of(t), i % 10)), round);
    eq(r.errors ?? [], [], `${round}차`);
    const g = ok200(await W(T.adm, "mockGet", { id: r.exam_id }));
    eq(Object.fromEntries(g.takers.map((t: J) => [t.student_id, t.m[0]])), Object.fromEntries(live.map((t, i) => [S[t.key], i % 10])), `${round}차`);
  }
}});

Deno.test({ name: "엑셀: 번호와 이름이 어긋난 줄 · 없는 번호 · 보관한 학생 · 괄호 숫자만 있는 이름은 까닭과 함께 막고 아무것도 넣지 않음 · 옛 엑셀은 옛 규칙", ...opts, fn: async () => {
  const c = names[0], good = { name: "홀로가상", center: c, m: [5], s: [null] };
  const why = async (x: J) => (await run([good, { center: c, m: [3], s: [null], ...x }], 5)).errors?.join(" ") ?? "";
  ok((await why({ name: "쌍영일 (2)", sid: S.a0 })).includes("그 학생 번호는 쌍영일 (1) 학생입니다"));
  ok((await why({ name: "쌍영이", sid: S.a0 })).includes("그 학생 번호는 쌍영일 (1) 학생입니다"));
  ok((await why({ name: "쌍영일", sid: "00000000-0000-4000-8000-000000000000" })).includes("명부에 없습니다"));
  ok((await why({ name: "쌍영일", sid: "망가진 번호" })).includes("명부에 없습니다"));
  ok((await why({ name: "쌍보관 (1)", sid: S.d0 })).includes("명단에서 뺀 학생"));
  ok((await why({ name: "쌍영일 (2)" })).includes("괄호 숫자"));
  ok((await why({ name: "숫자이름1" })).includes("정할 수 없는"));
  ok((await why({ name: "쌍영일 (1)", sid: S.a0 })) === "" , "맞는 줄은 들어감");
  eq((await sql`select count(*)::int as n from assess.assessments where workspace_id = 'weiz' and school_year = ${Y} and round = 5`)[0].n, 1, "막힌 여러 번은 시험을 만들지 않고 마지막 한 번만");
  const r = await run([{ name: "쌍영일", center: c, m: [1], s: [null] }, { name: "쌍영일1", center: c, m: [2], s: [null] }, { name: "숫자끝13", center: c, m: [3], s: [null] }], 6);
  eq(Object.fromEntries(ok200(await W(T.adm, "mockGet", { id: r.exam_id })).takers.map((t: J) => [t.student_id, t.m[0]])), { [S.a0]: 1, [S.a1]: 2, [S.g13]: 3 }, "번호 칸이 없으면 괄호 없는 숫자 = 저장된 번호");
}});

Deno.test({ name: "바뀐 내역 · 틀린 칸 알림 · 5초 확인: 적힌 기록은 그대로 두고 지금의 구별 글로 · 응시자가 늘면 다른 줄의 글도 함께 옴", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: Y, round: 7, title: "가상 내역 모의" })).id;
  ok200(await W(T.adm, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] }));
  const one = ok200(await W(T.adm, "mockTakerAdd", { id, student_ids: [S.e1] })), t = one.takers[0], item_id = one.items.math[0].id;
  eq(label(t), "쌍학교", "명단에 하나뿐이면 학교를 붙이지 않음");
  const at = ok200(await W(T.adm, "mockChanged", { id })).at;
  ok200(await W(T.adm, "mockCell", { id, attempt_id: t.id, item_id, value: 4, from: null }));
  const logs = async () => ok200(await W(T.adm, "mockLog", { id, v: 2 })).rows.filter((r: J) => r.kind === "score").map((r: J) => r.who);
  eq(await logs(), ["쌍학교"]);
  const raw = async () => JSON.stringify(await sql`select id, before, after from assess.attempt_log where assessment_id = ${id} and field = 'score' order by id`), kept = await raw();
  ok200(await W(T.adm, "mockTakerAdd", { id, student_ids: [S.e0, S.a1] }));
  const ch = ok200(await W(T.adm, "mockChanged", { id, since: at, ver: one.exam.ver }));
  if (!ch.full) eq(ch.same, { [S.e0]: "(가상가중)", [S.e1]: "(가상나중)", [S.a1]: "(2)" });
  eq([await logs(), await raw()], [["쌍학교 (가상나중)"], kept]);
  eq(ok200(await W(T.adm, "mockLog", { id })).rows.filter((r: J) => r.field === "score").map((r: J) => r.who), ["쌍학교 (가상나중)"]);
  const bad = await W(T.adm, "mockCell", { id, attempt_id: t.id, item_id, value: 99, from: 4 });
  ok(bad.status === 400 && bad.json.error.startsWith("쌍학교 (가상나중) 1번"), JSON.stringify(bad.json));
  const over = ok200(await W(T.adm, "mockItemCell", { id, item_id, field: "max", value: 3, from: 10, cap: [] }));
  eq(over.over?.map((o: J) => o.who), ["쌍학교 (가상나중)"]);
}});

Deno.test({ name: "학생 목록 · 입시 목록 · 변경 기록 · 홈: 모의고사와 같은 글(same_tag) · 저장된 번호는 그대로", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area in ('students', 'admission')`;
  const live = TWINS.filter((t) => !t.status), want = Object.fromEntries(live.map((t) => [S[t.key], nowOf(t, names)])), mine = new Set(Object.values(S));
  const shown = (rows: J[], k = "id") => Object.fromEntries(rows.filter((r) => mine.has(r[k])).map((r) => { ok(typeof r.same_tag === "string", "칸은 늘 있음(없으면 화면이 옛 꼴로 보임)"); return [r[k], [r.name, r.same_tag].filter(Boolean).join(" ")]; }));
  const all = ok200(await W(T.owner, "studentList")).rows;
  eq(shown(all), want, "학생 목록");
  eq(all.find((r: J) => r.id === S.b2).name_no, 2, "저장된 동명 번호는 바꾸지 않음");
  eq(shown(ok200(await W(T.owner, "studentList", { include_archived: true })).rows)[S.d0], "쌍보관 (1)");
  // 한 명의 답(학생 화면 제목 · 빼기 묻는 글 · 학생 요약 옆 창)도 명단과 같은 글 — 전에는 글이 없어 저장된 번호가 붙고 (2)가 (1)로 보였다
  const arch = shown(ok200(await W(T.owner, "studentList", { include_archived: true })).rows);
  const got = async (id: string, b: J = {}) => { const s = ok200(await W(T.owner, "studentGet", { id, ...b })).student; ok(typeof s.same_tag === "string"); return [s.name, s.same_tag].filter(Boolean).join(" "); };
  for (const id of Object.keys(want)) eq([await got(id), await got(id, { include_archived: true })], [want[id], arch[id]], `한 명 = 명단: ${want[id]}`);
  for (const id of Object.values(S).filter((x) => typeof x === "string" && arch[x] && !want[x])) eq(await got(id), arch[id], "명단에서 뺀 학생 = 뺀 학생도 보이는 명단");
  const pick = shown(ok200(await W(T.owner, "studentList", { via: "admission" })).rows);
  eq([pick[S.a0], pick[S.a1], pick[S.e0], pick[S.h0]], ["쌍영일 (1)", "쌍영일 (2)", "쌍학교", "홀로가상"], "학교 · 센터가 옆에 보이는 고르기에는 번호만");
  for (const id of Object.keys(want)) await sql`insert into people.student_tracks (student_id, track, school_year) values (${id}, 'sci', ${Y})`;
  eq(shown(ok200(await W(T.owner, "admList")).rows, "student_id"), want, "입시 목록");
  const one = async (k: string) => { const s = ok200(await W(T.owner, "admStudent", { student_id: S[k] })).student; return [s.name, s.same_tag].filter(Boolean).join(" "); };
  eq([await one("a0"), await one("c1"), await one("e0"), await one("h0")], ["쌍영일 (1)", "셋영일이 (2)", "쌍학교", "홀로가상"], "한 명만 보이면 학교를 붙이지 않음");
  // 변경 기록: 적힌 번호를 지금의 이름으로 · 보이는 이름 · 옛 꼴로 찾기
  const { idsNamed, namesIn } = await import("../../supabase/functions/api/lib/log_names.ts"), tx = sql as unknown as Parameters<typeof idsNamed>[0];
  eq(await namesIn(tx, [{ detail: { a: S.a0, b: S.e0, c: S.e1 } }]), { [S.a0]: want[S.a0], [S.e0]: want[S.e0], [S.e1]: want[S.e1] });
  eq([await idsNamed(tx, "쌍영일 (2)"), await idsNamed(tx, "쌍영일1"), await idsNamed(tx, "쌍영일 (9)"), (await idsNamed(tx, "쌍영일")).sort()], [[S.a1], [S.a1], [], [S.a0, S.a1].sort()]);
  // 홈 '최근 작업': 방금 고친 학생의 이름
  ok200(await W(T.owner, "studentSave", { ...ok200(await W(T.owner, "studentGet", { id: S.a1 })).student, memo: "가상 메모" }));
  ok(JSON.stringify(ok200(await W(T.owner, "homeData"))).includes("쌍영일 (2)"), "홈 최근 작업");
}});

Deno.test({ name: "가르는 글의 답: 둘 · 셋 · 없음 · 보관 · 합쳐진 줄 · 다른 작업공간 / 학생 300명 명단에 명부 3천 명이어도 0.1초 안", ...opts, fn: async () => {
  const { sameNamesOf, sameNumbers } = await import("../../supabase/functions/api/lib/same_name.ts");
  const undo = new Error("되돌림"), G = "가상갈중";
  await sql.begin(async (tx) => {
    const T0 = tx as unknown as Parameters<typeof sameNamesOf>[0];
    const [cb] = await tx`select id::int as id from org.centers where workspace_id = 'yonsei' order by id limit 1`;
    const add = async (name: string, name_no = 0, o: J = {}) => (await tx`insert into people.students (workspace_id, name, name_no, school_name, center_id, status) values (${o.ws ?? "weiz"}, ${name}, ${name_no}, ${o.school ?? G}, ${o.ws ? cb.id : C[names[0]]}, ${o.status ?? "active"}) returning id::text as id`)[0].id as string;
    const two = [await add("갈둘"), await add("갈둘", 1)], three = [await add("갈셋"), await add("갈셋", 2), await add("갈셋", 3)], solo = await add("갈혼자");
    const other = [await add("갈혼자", 0, { ws: "yonsei" }), await add("갈둘", 0, { ws: "yonsei" })];
    eq(await sameNamesOf(T0, two), { [two[0]]: "(1)", [two[1]]: "(2)" }, "둘");
    eq(await sameNamesOf(T0, [two[1]]), { [two[1]]: "(2)" }, "명단에 하나만 있어도 명부의 차례");
    eq(await sameNamesOf(T0, three), { [three[0]]: "(1)", [three[1]]: "(2)", [three[2]]: "(3)" }, "셋");
    eq([await sameNamesOf(T0, [solo]), await sameNamesOf(T0, []), await sameNumbers(T0, [solo])], [{}, {}, {}], "없음 · 다른 작업공간의 같은 이름은 세지 않음 · 빈 명단");
    eq(await sameNamesOf(T0, other), {}, "작업공간 B 의 명단: 작업공간 A 의 같은 이름은 세지 않음");
    eq(await sameNumbers(T0, [...two, solo]), { [two[0]]: 1, [two[1]]: 2 }, "번호만");
    // 보관한 학생은 세고, '같은 학생 확인'에서 합쳐져 보관된 줄은 세지 않는다
    const kept = [await add("갈보관", 0, { status: "archived" }), await add("갈보관", 1)], gone = [await add("갈합침", 0, { status: "archived" }), await add("갈합침", 1)];
    await tx`insert into people.merge_queue (workspace_id, source, source_key, status, payload) values ('weiz', 'test', 'gal-1', 'done', ${tx.json({ decision: { archived: gone[0] } })})`;
    eq(await sameNamesOf(T0, [kept[1], gone[1]]), { [kept[1]]: "(2)" }, "보관은 셈 · 합쳐진 줄은 안 셈");
    // 속도: 이름마다 색인을 훑던 때는 300명에 0.2초가 걸렸다(명부 3천 명). 세 번 가운데 값
    const many = (await tx`insert into people.students (workspace_id, name, school_name, center_id) select 'weiz', '갈많은' || g, ${G}, ${C[names[0]]} from generate_series(1, 3000) g returning id::text as id`).map((r) => r.id as string);
    await tx`analyze people.students`; // 통계가 없으면 DB 가 느린 길을 고르지 않아 옛 질의도 빨랐다(운영 DB 는 저절로 모은다)
    const ms: number[] = [];
    for (let i = 0; i < 3; i++) { const a = performance.now(); eq(await sameNamesOf(T0, [...many.slice(0, 298), ...two]), { [two[0]]: "(1)", [two[1]]: "(2)" }); ms.push(Math.round(performance.now() - a)); }
    console.log(`가르는 글 300명(명부 3천) ms=${JSON.stringify(ms)}`);
    ok(ms.sort((a, b) => a - b)[1] < 100, `가운데 ${ms[1]}ms`);
    throw undo;
  }).catch((e) => { if (e !== undo) throw e; });
}});

Deno.test({ name: "뒷정리: 이 시험이 만든 가상 시험 · 학생을 지움", ...opts, fn: async () => {
  await sql`delete from assess.attempts where assessment_id in (select id from assess.assessments where workspace_id = 'weiz' and school_year = ${Y})`;
  await sql`update assess.assessments set status = 'deleted' where workspace_id = 'weiz' and school_year = ${Y}`;
  await sql`delete from people.students where id = any(${Object.values(S)}::uuid[])`;
  await sql.end(); await jwks.shutdown();
}});
