// 서버 바탕 4 시험: 새 [모의고사] 화면이 부를 서버(영역 scores_mock). 로컬 Postgres(db_reset 후), 가상 자료만. 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
//   S1 시험 설정 칸 단위 저장(기본 정보·문항·커트라인·표 붙여넣기) · S2 바뀐 내역에 남기기 · S3 mockLog 보강 · S4 칸 충돌 응답 · 속도 1 mockChanged · 속도 2 mockTrend.
//   동작마다 권한 조합(열람·입력·관리·다른 영역·다른 작업공간) · 센터 범위 · 닫힌 영역 · 동시 수정(나란히 보낸 요청) · 0건 · 잘못된 입력 · 거절 세 가지.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { examOf, sheetOut } from "../../supabase/functions/api/lib/mock_data.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8092);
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
async function call(body: J): Promise<{ status: number; json: J; bytes: number }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text), bytes: new TextEncoder().encode(text).length };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: J = {}, S: J = {}, C: J = {}, I: J = {};
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const code = (r: { status: number; json: J }) => [r.status, r.json.code];
const get = async (u = "adm", id = I.e) => ok200(await W(T[u], "mockGet", { id }));
const taker = (sh: J, n: string) => sh.takers.find((t: J) => t.name === `설${n}`); // 학생 이름은 설가·설나…(같이 도는 mock_test 의 가·나와 겹치지 않게)
const logs = async (id = I.e) => await sql`select field, before, after, attempt_id::int as attempt_id, item_id::int as item_id from assess.attempt_log where assessment_id = ${id} order by id`;

/** 새 설정 동작(입력부터) — 권한·닫힌 영역 시험에 같이 씀 */
const SETUP_ACTIONS: [string, () => J][] = [
  ["mockExamCell", () => ({ id: I.e, field: "memo", value: "x", from: "" })],
  ["mockItemCell", () => ({ id: I.e, item_id: I.m[0], field: "max", value: 10, from: 10 })],
  ["mockItemAdd", () => ({ id: I.e, subject: "math", items: [{ no: "99" }] })],
  ["mockItemDelete", () => ({ id: I.e, item_id: I.m[0] })],
  ["mockItemMove", () => ({ id: I.e, item_id: I.m[0], dir: "down", over: I.m[1] })],
  ["mockCutoffCell", () => ({ id: I.e, cutoff_id: I.c[0], field: "math", value: 1, from: null })],
  ["mockCutoffAdd", () => ({ id: I.e, rows: [{ name: "새 줄" }] })],
  ["mockCutoffDelete", () => ({ id: I.e, cutoff_id: I.c[0] })],
  ["mockCutoffMove", () => ({ id: I.e, cutoff_id: I.c[0], dir: "down", over: I.c[1] })],
  ["mockSetupPaste", () => ({ id: I.e, cells: [{ table: "item", row_id: I.m[0], field: "max", value: 10, from: 10 }] })],
];

Deno.test({ name: "준비: 계정(열람·입력·입력2·관리·관리2·소라만 관리·소라만 입력·다른 영역·작업공간 B)·학생·시험(관리가 칸 단위로 문항 넣기)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.name] = c.id;
  const m = (role: string) => [{ workspace_id: "weiz", area: "scores_mock", role }];
  const users: [string, J[]][] = [["vw", m("viewer")], ["ed", m("editor")], ["ed2", m("editor")], ["adm", m("admin")], ["adm2", m("admin")], ["sadm", m("admin")], ["sed", m("editor")],
    ["wk", [{ workspace_id: "weiz", area: "scores_weekly", role: "admin" }]], ["ys", [{ workspace_id: "yonsei", area: "students", role: "admin" }]]];
  for (const [u, memberships] of users) {
    await login(`ms-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `ms-${u}@test.kr`, status: "approved", memberships }), u);
    T[u] = await login(`ms-${u}@test.kr`);
  }
  // scores_mock 은 센터를 나누지 않는 영역이라 관리 화면으로는 센터 범위를 못 준다. 서버 방어를 보려고 직접 넣는다(mock_test.ts 와 같음).
  await sql`update core.memberships set center_ids = ${[C["송도"]]} where email in ('ms-sed@test.kr', 'ms-sadm@test.kr') and area = 'scores_mock'`;
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  for (const [n, c] of [["가", "송도"], ["나", "송도"], ["다", "청라"], ["라", "청라"]]) S[n] = ok200(await W(T.owner, "studentSave", { name: `설${n}`, center_id: C[c] })).id;
  I.e = ok200(await W(T.adm, "mockCreate", { school_year: 2041, round: 1, title: "1차" })).id;
  I.e2 = ok200(await W(T.adm, "mockCreate", { school_year: 2041, round: 2, title: "2차" })).id;
  const r = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", items: [1, 2, 3].map((n) => ({ no: String(n), area: "대수", max: 10 })) }));
  eq([r.items.length, r.order.length, r.moved], [3, 3, false]);
  I.m = r.items.map((x: J) => x.id);
  I.s = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "sci", items: [{ no: "1", area: "물리", max: 5 }] })).items.map((x: J) => x.id);
  I.c = (await get()).cutoffs.map((c: J) => c.id);
  const sh = ok200(await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.가, S.나, S.다, S.라] }));
  for (const n of ["가", "나", "다", "라"]) I[n] = taker(sh, n).id;
}});

Deno.test({ name: "권한: 설정 칸 동작은 입력부터(열람·다른 영역·다른 작업공간 거절), 바뀐 줄 받기는 열람부터, 새 바뀐 내역은 입력부터", ...opts, fn: async () => {
  const before = JSON.stringify(await get());
  for (const [a, body] of SETUP_ACTIONS) {
    for (const u of ["vw", "wk"]) eq(code(await W(T[u], a, body())), [403, "forbidden"], `${a} ${u}`);
    eq((await call({ action: a, token: T.ys, ws: "yonsei", ...body() })).status, 403, `${a} 작업공간 B 계정`);
    eq((await call({ action: a, token: T.adm, ws: "yonsei", ...body() })).status, 403, `${a} 다른 작업공간 권한 없음`);
    eq(code(await call({ action: a, token: T.owner, ws: "yonsei", ...body() })), [403, "forbidden"], `${a} 원장도 작업공간 B에는 모의고사 영역이 없어 거절`);
  }
  eq(JSON.stringify(await get()), before, "거절된 요청은 아무것도 바꾸지 않음");
  ok200(await W(T.ed, "mockExamCell", { id: I.e, field: "memo", value: "입력 메모", from: "" }), "입력도 설정 칸 저장");
  ok200(await W(T.ed, "mockExamCell", { id: I.e, field: "memo", value: "", from: "입력 메모" }));
  ok200(await W(T.vw, "mockChanged", { id: I.e }), "열람은 바뀐 줄 받기 가능");
  eq((await W(T.wk, "mockChanged", { id: I.e })).status, 403);
  eq((await call({ action: "mockChanged", token: T.owner, ws: "yonsei", id: I.e })).status, 403);
  eq((await W(T.vw, "mockLog", { id: I.e, v: 2 })).status, 403, "바뀐 내역은 입력부터(지금과 같음)");
  ok200(await W(T.ed, "mockLog", { id: I.e, v: 2 }));
}});

Deno.test({ name: "닫힌 영역: 영역을 끄면 새 동작 모두 관리·입력·열람은 area_closed, 원장은 통과(지금 규칙 그대로)", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'scores_mock'`;
  try {
    for (const [a, body] of SETUP_ACTIONS) eq(code(await W(T.adm, a, body())), [403, "area_closed"], a);
    for (const [a, us] of [["mockChanged", ["vw", "ed", "adm"]], ["mockLog", ["ed", "adm"]]] as [string, string[]][]) for (const u of us) eq(code(await W(T[u], a, { id: I.e, v: 2 })), [403, "area_closed"], `${a} ${u}`);
    ok200(await W(T.owner, "mockExamCell", { id: I.e, field: "memo", value: "원장 메모", from: "" }), "원장은 꺼진 영역도");
  } finally {
    await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`;
  }
}});

Deno.test({ name: "S1 기본 정보 칸: 칸마다 저장·ver 올림·같은 값은 그대로·그사이 바뀜은 conflict(지금 값)·잘못된 값 400·차수 겹침 409", ...opts, fn: async () => {
  const cell = (field: string, value: unknown, from: unknown) => W(T.adm, "mockExamCell", { id: I.e, field, value, from });
  let v0 = (await get()).exam.ver;
  const r = ok200(await cell("title", "  11월 모의고사 ", "1차"));
  eq([r.value, r.exam.title, r.ver, r.exam.ver], ["11월 모의고사", "11월 모의고사", v0 + 1, v0 + 1], "앞뒤 공백 정리, ver +1");
  const again = ok200(await cell("title", "11월 모의고사", "아무거나"));
  eq([again.value, again.exam.ver, "ver" in again], ["11월 모의고사", v0 + 1, false], "이미 그 값이면 from 이 달라도 그대로 성공(다시 보내기 안전), ver 그대로 · 올린 것이 없으면 번호를 주지 않음");
  const cf = ok200(await cell("title", "내 값", "1차"));
  eq([cf.conflict, cf.value, cf.exam.title], [true, "11월 모의고사", "11월 모의고사"], "그사이 바뀜 → 쓰지 않고 지금 값");
  ok200(await cell("date", "2041-11-07", ""));
  ok200(await cell("date", "", "2041-11-07"));
  ok200(await cell("conv.math", "3/2", "1.2"));
  ok200(await cell("in_mock_total", false, true));
  ok200(await cell("memo", "메모 둘", "원장 메모"));
  ok200(await cell("round", 5, 1));
  let g = await get();
  eq([g.exam.date, g.exam.conv, g.exam.in_mock_total, g.exam.memo, g.exam.round], ["", { math: "3/2", sci: "2/3" }, false, "메모 둘", 5]);
  for (const [f, v, why] of [["title", "", "빈 이름"], ["title", "가".repeat(101), "101자"], ["date", "2029-13-01", "날짜"], ["conv.sci", "0", "환산 0"],
    ["in_mock_total", "yes", "켬·끔이 아님"], ["school_year", 1999, "학년도"], ["round", 0, "차수"], ["memo", "가".repeat(2001), "메모 2001자"], ["areas.math", [], "빈 영역"],
    ["areas.math", ["a", "a"], "겹친 영역"], ["ver", 1, "없는 칸"], ["config", {}, "없는 칸"]] as [string, unknown, string][]) {
    eq((await cell(f, v, null)).status, 400, why);
  }
  eq(code(await cell("round", 2, 5)), [409, "conflict"], "다른 시험(2차)과 차수 겹침 → 409");
  eq(code(await cell("school_year", 2041, 2041)).slice(0, 1), [200], "같은 값");
  // 영역: 같은 자리 이름 바꾸기 = 그 영역 문항도 같이, 쓰는 문항이 있는 영역을 빼면 400
  v0 = (await get()).exam.ver;
  const ar = ok200(await cell("areas.math", ["기하", "조합", "대수학"], ["기하", "조합", "대수"]));
  g = await get();
  eq([ar.exam.areas.math, g.items.math.map((x: J) => x.area), g.exam.ver, g.exam.revs.math > 0], [["기하", "조합", "대수학"], ["대수학", "대수학", "대수학"], v0 + 1, true]);
  eq(code(await cell("areas.math", ["기하", "조합"], ["기하", "조합", "대수학"])), [400, "area_in_use"], "쓰는 문항이 있는 영역은 못 뺌");
  ok200(await cell("areas.math", ["기하", "조합", "대수학", "확률"], ["기하", "조합", "대수학"]));
  eq((await get()).exam.areas.math, ["기하", "조합", "대수학", "확률"]);
  ok200(await cell("round", 1, 5));
  ok200(await cell("in_mock_total", true, false));
  const kinds = (await logs()).map((l: J) => l.field).filter((f: string) => f.startsWith("exam."));
  ok(["exam.title", "exam.date", "exam.conv.math", "exam.in_mock_total", "exam.memo", "exam.round", "exam.areas.math"].every((k) => kinds.includes(k)), kinds.join());
  eq(kinds.includes("exam.school_year"), false, "같은 값은 기록 안 함");
}});

Deno.test({ name: "S1 문항: 더하기(+ 10문항·자리·client_key 한 번만)·칸 고치기·배점 줄여 넘치면 그 칸만 400·삭제(점수 있으면 확인 뒤)·옮기기", ...opts, fn: async () => {
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.가, item_id: I.m[2], value: 8, from: null }));
  // + 10문항(맨 끝), 같은 client_key 로 다시 보내면 한 번만
  const ten = Array.from({ length: 10 }, (_, i) => ({ no: String(4 + i), area: "", max: 5 }));
  const a1 = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", items: ten, client_key: "k-10" }));
  const a2 = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", items: ten, client_key: "k-10" }));
  eq([a1.items.length, a2.exists, a2.items.map((x: J) => x.id), (await get()).items.math.length], [10, true, a1.items.map((x: J) => x.id), 13]);
  // 앞서 더한 문항이 그사이 모두 지워졌으면 같은 열쇠로 다시 보내도 '이미 있음'으로 끝나지 않고 새로 더한다(#168 확인 검수 N4 와 같은 흠)
  const one = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", items: [{ no: "14" }], client_key: "k-del" }));
  ok200(await W(T.adm, "mockItemDelete", { id: I.e, item_id: one.items[0].id }));
  const two = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", items: [{ no: "14" }], client_key: "k-del" }));
  eq([two.exists ?? false, two.items.length, two.items[0].id !== one.items[0].id], [false, 1, true], "지운 뒤 다시 = 새 문항 하나");
  ok200(await W(T.adm, "mockItemDelete", { id: I.e, item_id: two.items[0].id }));
  eq((await get()).items.math.length, 13);
  // 가운데(1번 다음)·맨 위·지워진 위 줄(맨 끝 + moved)
  const mid = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", after_id: I.m[0], items: [{ no: "1-1", area: "기하", max: 3 }] }));
  eq(mid.order.slice(0, 3), [I.m[0], mid.items[0].id, I.m[1]]);
  const top = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", after_id: 0, items: [{ no: "0" }] }));
  eq([top.order[0], top.items[0].max, top.items[0].area], [top.items[0].id, 0, ""]);
  const lost = ok200(await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", after_id: 987654, items: [{ no: "99" }] }));
  eq([lost.moved, lost.order.at(-1)], [true, lost.items[0].id]);
  for (const [b, why] of [[{ items: [] }, "빈 목록"], [{ items: [{ no: "1.5" }] }, "번호 형식"], [{ items: [{ no: "1", area: "없는영역" }] }, "영역 밖"], [{ items: [{ no: "1", max: 1000 }] }, "배점"],
    [{ items: [{ no: "1", max: true }] }, "배점 참거짓"], [{ subject: "eng", items: [{ no: "1" }] }, "과목"], [{ after_id: "abc", items: [{ no: "1" }] }, "위 줄 번호 글자"], [{ after_id: true, items: [{ no: "1" }] }, "위 줄 번호 참거짓"],
    [{ after_id: -1, items: [{ no: "1" }] }, "음수"], [{ items: Array.from({ length: 190 }, () => ({ no: "1" })) }, "200개 넘음"]] as [J, string][]) {
    eq((await W(T.adm, "mockItemAdd", { id: I.e, subject: "math", ...b })).status, 400, why);
  }
  // 칸 고치기
  const icell = (item: number, field: string, value: unknown, from: unknown) => W(T.adm, "mockItemCell", { id: I.e, item_id: item, field, value, from });
  let v0 = (await get()).exam;
  const c1 = ok200(await icell(I.m[2], "max", 12, 10));
  eq([c1.value, c1.item.max, c1.ver, (await get()).exam.revs.math], [12, 12, v0.ver + 1, v0.revs.math + 1], "배점 올리기, ver·과목 rev +1");
  eq(code(await icell(I.m[2], "max", 7, 12)), [400, "over_max"], "넣은 점수 8 이 배점 7 을 넘음 → 그 칸만 거절");
  eq((await get()).items.math.find((x: J) => x.id === I.m[2]).max, 12, "거절이면 그대로");
  // 화면(cap): 넘는 점수 목록을 먼저 받고(쓰지 않음), 본 목록을 그대로 보내면 만점으로 맞추며 저장. 목록이 다르면 새 목록만
  const cap = (list: unknown, value = 7, u = "adm") => W(T[u], "mockItemCell", { id: I.e, item_id: I.m[2], field: "max", value, from: 12, cap: list });
  const ov = ok200(await cap([]));
  eq([ov.over.length, ov.over[0].score, ov.item.max], [1, 8, 12], "누구의 몇 점");
  eq(ov.need_ack, true, "쓰지 않고 먼저 묻는 답 = 저장 안 됨");
  eq(ok200(await cap([{ a: ov.over[0].a, score: 9 }])).over, ov.over, "본 목록과 다르면 쓰지 않음");
  eq([(await get()).items.math.find((x: J) => x.id === I.m[2]).max, (await get()).takers.find((t: J) => t.id === ov.over[0].a).m.includes(8)], [12, true]);
  const cp = ok200(await cap(ov.over));
  eq([cp.value, cp.over, cp.need_ack], [7, undefined, undefined]);
  const at = async () => { const g = await get(); return g.takers.find((t: J) => t.id === ov.over[0].a).m[g.items.math.findIndex((x: J) => x.id === I.m[2])]; };
  eq(await at(), 7, "넘던 점수가 새 만점으로");
  const lg = ok200(await W(T.adm, "mockLog", { id: I.e, v: 2, kind: "score", limit: 1 })).rows[0];
  eq([lg.before, lg.after, lg.item_id], [8, 7, I.m[2]], "맞춘 칸이 바뀐 내역에 남음");
  // 뒤 시험이 쓰는 자리로 되돌려 둔다
  ok200(await icell(I.m[2], "max", 12, 7)); ok200(await W(T.adm, "mockRevert", { id: I.e, log_id: lg.id })); eq(await at(), 8);
  eq(ok200(await icell(I.m[2], "max", 8, 12)).value, 8, "점수와 같은 배점까지는 됨");
  const cf = ok200(await icell(I.m[2], "no", "33", "999"));
  eq([cf.conflict, cf.value], [true, "3"]);
  eq(ok200(await icell(I.m[2], "area", "기하", "대수학")).item.area, "기하");
  eq(ok200(await icell(987654, "max", 1, 1)), { ok: true, conflict: true, deleted: true, item: null, ver: (await get()).exam.ver }, "없어진 문항");
  for (const [it, f, v, why] of [[I.m[2], "sort", 1, "없는 칸"], [I.m[2], "no", "a", "번호 형식"], [I.m[2], "area", "없는영역", "영역 밖"], [I.m[2], "max", -1, "음수 배점"],
    ["1.5", "max", 1, "문항 번호 소수"], [true, "max", 1, "문항 번호 참거짓"], [[I.m[2]], "max", 1, "문항 번호 배열"]] as [unknown, string, unknown, string][]) {
    eq((await icell(it as number, f, v, null)).status, 400, why);
  }
  // 옮기기
  v0 = await get();
  const ids = v0.items.math.map((x: J) => x.id);
  const mv = ok200(await W(T.adm, "mockItemMove", { id: I.e, item_id: ids[2], dir: "up", over: ids[1] }));
  eq(mv.order.slice(0, 3), [ids[0], ids[2], ids[1]]);
  eq(ok200(await W(T.adm, "mockItemMove", { id: I.e, item_id: ids[2], dir: "up", over: ids[1] })).ver, mv.ver, "다시 보내기 = 이미 옮겨짐, 그대로");
  eq(code(await W(T.adm, "mockItemMove", { id: I.e, item_id: ids[2], dir: "down", over: ids[5] })), [409, "order_changed"]);
  eq((await W(T.adm, "mockItemMove", { id: I.e, item_id: ids[2], dir: "left", over: ids[1] })).status, 400);
  ok200(await W(T.adm, "mockItemMove", { id: I.e, item_id: ids[2], dir: "down", over: ids[1] }));
  // 삭제: 점수 있으면 확인 뒤, 지워지는 점수를 기록에
  eq(code(await W(T.adm, "mockItemDelete", { id: I.e, item_id: I.m[2] })), [409, "has_scores"], "점수가 있는 문항");
  eq((await get()).items.math.some((x: J) => x.id === I.m[2]), true, "확인 전에는 안 지움");
  eq(code(await W(T.adm, "mockItemDelete", { id: I.e, item_id: I.m[2], confirm: true, scores: 0 })), [409, "has_scores"], "물은 뒤 점수가 늘었으면 다시 묻게 함");
  eq((await get()).items.math.some((x: J) => x.id === I.m[2]), true, "다시 묻는 동안 안 지움");
  const d = ok200(await W(T.adm, "mockItemDelete", { id: I.e, item_id: I.m[2], confirm: true, scores: 1 }));
  eq([d.deleted_scores, d.order.includes(I.m[2])], [1, false]);
  const del = (await logs()).filter((l: J) => l.field === "item_delete").at(-1)!;
  eq([del.item_id, del.before.no, del.before.area, del.before.max, del.before.scores], [null, "3", "기하", 8, [{ a: I.가, v: 8 }]], "지운 문항의 번호·영역·배점·점수(문항 번호 칸은 비워짐)");
  eq(ok200(await W(T.adm, "mockItemDelete", { id: I.e, item_id: I.m[2] })).deleted_scores, 0, "이미 없으면 그대로 성공");
  ok200(await W(T.adm, "mockItemDelete", { id: I.e, item_id: lost.items[0].id }), "점수 없는 문항은 확인 없이");
  const sorts = await sql`select i.sort from assess.items i join assess.sections s on s.id = i.section_id where i.assessment_id = ${I.e} and s.key = 'math' order by i.sort`;
  eq(sorts.map((r) => r.sort), sorts.map((_, i) => i), "순서는 0·1·2… 빈틈·겹침 없음");
}});

Deno.test({ name: "S1 커트라인: 더하기·칸(총점 다시 계산)·이름 비우기 400·삭제·옮기기·20줄", ...opts, fn: async () => {
  const add = ok200(await W(T.adm, "mockCutoffAdd", { id: I.e, after_id: I.c[0], rows: [{ name: "세종", math: 30, sci: "" }], client_key: "c1" }));
  eq([add.cutoffs[0].total, add.order[1]], [30, add.cutoffs[0].id]);
  eq(ok200(await W(T.adm, "mockCutoffAdd", { id: I.e, rows: [{ name: "세종" }], client_key: "c1" })).exists, true, "client_key 같으면 한 번만");
  const cc = (id: number, field: string, value: unknown, from: unknown) => W(T.adm, "mockCutoffCell", { id: I.e, cutoff_id: id, field, value, from });
  const sj = add.cutoffs[0].id;
  eq(ok200(await cc(sj, "sci", 2.5, null)).cutoff, { id: sj, name: "세종", math: 30, sci: 2.5, total: 32.5 });
  eq(ok200(await cc(sj, "math", "", 30)).cutoff.total, 2.5, "수학 비우면 총점 = 과학");
  eq(ok200(await cc(sj, "name", "세종2", "다른 이름")).conflict, true);
  eq((await cc(sj, "name", "", "세종")).status, 400, "이름 비우기는 줄 삭제로");
  eq((await cc(sj, "math", -1, null)).status, 400);
  eq((await cc(sj, "total", 1, null)).status, 400, "총점은 고칠 수 없음(계산)");
  const mv = ok200(await W(T.adm, "mockCutoffMove", { id: I.e, cutoff_id: sj, dir: "up", over: I.c[0] }));
  eq(mv.order[0], sj);
  eq(code(await W(T.adm, "mockCutoffMove", { id: I.e, cutoff_id: sj, dir: "down", over: I.c[2] })), [409, "order_changed"]);
  const cn = (await get()).cutoffs.find((c: J) => c.id === sj), from = { name: cn.name, math: cn.math, sci: cn.sci };
  const cd = ok200(await W(T.adm, "mockCutoffDelete", { id: I.e, cutoff_id: sj, from: { ...from, math: 30 } }));
  eq([cd.conflict, cd.cutoff.math], [true, null], "화면이 본 값과 다르면 지우지 않고 지금 줄");
  ok((await get()).cutoffs.some((c: J) => c.id === sj), "남음");
  ok200(await W(T.adm, "mockCutoffDelete", { id: I.e, cutoff_id: sj, from }));
  ok((await get()).cutoffs.every((c: J) => c.id !== sj), "같으면 지움");
  ok200(await W(T.adm, "mockCutoffDelete", { id: I.e, cutoff_id: sj }), "이미 없으면 그대로 성공");
  eq((await W(T.adm, "mockCutoffAdd", { id: I.e, rows: Array.from({ length: 18 }, (_, i) => ({ name: `줄${i}` })) })).json.code, "too_many", "20줄까지");
  eq((await W(T.adm, "mockCutoffAdd", { id: I.e, rows: [{ name: "" }] })).status, 400);
  eq((await get()).cutoffs.map((c: J) => c.id), I.c, "처음 3줄 그대로");
  const lg = (await logs()).filter((l: J) => l.field.startsWith("cutoff")).map((l: J) => l.field);
  eq(lg, ["cutoff_add", "cutoff.sci", "cutoff.math", "cutoff_move", "cutoff_delete"]);
  // 앞서 더한 줄이 그사이 지워졌으면 같은 열쇠로 다시 보내도 새로 더한다(#168 확인 검수 N4 와 같은 흠)
  const cx = ok200(await W(T.adm, "mockCutoffAdd", { id: I.e, rows: [{ name: "가상줄" }], client_key: "c-del" }));
  ok200(await W(T.adm, "mockCutoffDelete", { id: I.e, cutoff_id: cx.cutoffs[0].id }));
  const cy = ok200(await W(T.adm, "mockCutoffAdd", { id: I.e, rows: [{ name: "가상줄" }], client_key: "c-del" }));
  eq([cy.exists ?? false, cy.cutoffs.length, cy.cutoffs[0].id !== cx.cutoffs[0].id], [false, 1, true], "지운 뒤 다시 = 새 줄 하나");
  ok200(await W(T.adm, "mockCutoffDelete", { id: I.e, cutoff_id: cy.cutoffs[0].id }));
  eq((await get()).cutoffs.map((c: J) => c.id), I.c);
}});

Deno.test({ name: "S1 표 붙여넣기: 전부 아니면 없음(틀린 칸·배점 넘침 400 bad_value, 남이 바꾼 칸·없어진 줄 409 cell_conflict), 2,000칸 한도", ...opts, fn: async () => {
  const g = await get(), byId = (id: number) => g.items.math.find((x: J) => x.id === id);
  const m = [byId(I.m[0]), byId(I.m[1]), g.items.math.find((x: J) => x.no === "4")]; // 1번(배점 10)·2번·4번
  const it = (i: number, field: string, value: unknown, from: unknown) => ({ table: "item", row_id: m[i].id, field, value, from });
  const before = JSON.stringify((await get()).items);
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.나, item_id: m[0].id, value: 4, from: null }));
  for (const [cells, c, why] of [
    [[it(0, "max", 9, m[0].max), it(1, "no", "x", m[1].no)], "bad_value", "번호 형식"],
    [[it(1, "max", 9, m[1].max), it(0, "max", 3, m[0].max)], "bad_value", "배점 줄여 넘침(나 4점)"],
    [[it(0, "max", 9, m[0].max), it(1, "area", "기하", "다른 값")], "cell_conflict", "남이 바꾼 칸"],
    [[{ table: "cutoff", row_id: 987654, field: "name", value: "x", from: "" }], "cell_conflict", "없어진 줄"],
  ] as [J[], string, string][]) eq(code(await W(T.adm, "mockSetupPaste", { id: I.e, cells })), [c === "bad_value" ? 400 : 409, c], why);
  eq(JSON.stringify((await get()).items), before, "아무것도 안 들어감");
  eq((await W(T.adm, "mockSetupPaste", { id: I.e, cells: [] })).status, 400, "0칸");
  eq(code(await W(T.adm, "mockSetupPaste", { id: I.e, cells: Array.from({ length: 2001 }, () => it(0, "max", 1, 1)) })), [400, "too_many"]);
  eq((await W(T.adm, "mockSetupPaste", { id: I.e, cells: [{ table: "x", row_id: 1, field: "max", value: 1 }] })).status, 400, "없는 표");
  eq((await W(T.adm, "mockSetupPaste", { id: I.e, cells: [{ table: "item", row_id: "a", field: "max", value: 1 }] })).status, 400, "줄 번호 글자");
  const r = ok200(await W(T.adm, "mockSetupPaste", { id: I.e, cells: [it(0, "max", 6, m[0].max), it(1, "area", "조합", m[1].area), it(1, "area", "기하", m[1].area),
    { table: "cutoff", row_id: I.c[0], field: "math", value: 30, from: null }, it(2, "max", m[2].max, 0)] }));
  const got = (id: number) => r.items.math.find((x: J) => x.id === id);
  eq([r.changed, got(m[0].id).max, got(m[1].id).area, r.cutoffs[0].total, r.ver], [3, 6, "조합", 30, g.exam.ver + 1], "같은 칸 두 번은 처음 것만, 이미 그 값은 그대로");
  const pl = (await logs()).slice(-3);
  eq(pl.map((l: J) => [l.field, l.after.p]), [["item.max", 1], ["item.area", 1], ["cutoff.math", 1]], "붙여넣기 표시");
}});

Deno.test({ name: "동시 수정(나란히 보낸 요청): 같은 칸은 하나만, 설정 고치는 동안 들어온 점수도 둘 다 남음, 줄 더하기 겹침도 순서 망가지지 않음", ...opts, fn: async () => {
  await race(["mockExamCell"], {
    rounds: 10, ok: 2,
    setup: async (n) => ({ n, now: (await get()).exam.memo }),
    calls: [["adm", "가"], ["adm2", "나"]].map(([u, v]) => ({ n, now }: { n: number; now: unknown }) => W(T[u], "mockExamCell", { id: I.e, field: "memo", value: `${v}${n}`, from: now })),
    check: async (rs) => {
      eq(rs.filter((r) => r.json.conflict).length, 1, "한쪽은 conflict(덮지 않음)");
      eq((await get()).exam.memo, rs.find((r) => !r.json.conflict)!.json.value);
    },
  });
  const g = await get(), m = g.items.math.filter((x: J) => x.max >= 2 && [I.가, I.다, I.라].every((a) => g.takers.find((t: J) => t.id === a).m[g.items.math.indexOf(x)] == null));
  ok(m.length >= 6);
  const jobs = [
    ...m.slice(0, 6).map((x: J) => () => W(T.adm, "mockItemCell", { id: I.e, item_id: x.id, field: "max", value: x.max + 1, from: x.max })),
    () => W(T.adm2, "mockExamCell", { id: I.e, field: "conv.sci", value: "3/4", from: g.exam.conv.sci }),
    ...["다", "라"].flatMap((n) => m.slice(0, 3).map((x: J) => () => W(T.ed, "mockCell", { id: I.e, attempt_id: I[n], item_id: x.id, value: 1, from: null }))),
    () => W(T.ed2, "mockPaste", { id: I.e, cells: m.slice(3, 6).map((x: J) => ({ attempt_id: I.가, item_id: x.id, value: 1, from: null })) }),
  ];
  await race(["mockItemCell", "mockExamCell", "mockCell", "mockPaste"], { calls: jobs, ok: jobs.length }); // 모두 저장
  const h = await get();
  const at = (x: J) => h.items.math.findIndex((y: J) => y.id === x.id);
  eq([m.slice(0, 6).map((x: J) => h.items.math[at(x)].max), h.exam.conv.sci], [m.slice(0, 6).map((x: J) => x.max + 1), "3/4"], "설정 칸 모두 남음");
  eq([m.slice(0, 3).map((x: J) => taker(h, "다").m[at(x)]), m.slice(0, 3).map((x: J) => taker(h, "라").m[at(x)]), m.slice(3, 6).map((x: J) => taker(h, "가").m[at(x)])],
    [[1, 1, 1], [1, 1, 1], [1, 1, 1]], "점수도 모두 남음");
  // 줄 더하기 여럿이 겹쳐도 각자 한 번, 순서 번호 겹침 없음
  await race(["mockItemAdd"], { ok: 4, calls: [1, 2, 3, 4].map((k) => () => W(T[k % 2 ? "adm" : "adm2"], "mockItemAdd", { id: I.e, subject: "sci", after_id: I.s[0], items: [{ no: `9${k}` }], client_key: `p${k}` })) });
  const sci = (await get()).items.sci;
  eq([sci.length, new Set(sci.map((x: J) => x.id)).size, sci[0].id], [5, 5, I.s[0]]);
  // 옛 화면의 통째 저장은 칸 저장으로 ver 가 올라갔으면 거절(옛 동작 그대로), 새 ver 로는 저장됨
  const old = h.exam.ver;
  ok200(await W(T.adm, "mockExamCell", { id: I.e, field: "memo", value: "통째 앞", from: (await get()).exam.memo }));
  eq(code(await W(T.adm, "mockConfigSave", { id: I.e, ...cfgOf(h), ver: old })), [409, "conflict"]);
  const f = await get();
  eq(ok200(await W(T.adm, "mockConfigSave", { id: I.e, ...cfgOf(f), title: "통째 저장" })).exam.title, "통째 저장");
}});
function cfgOf(g: J) {
  return { ver: g.exam.ver, revs: g.exam.revs, school_year: g.exam.school_year, round: g.exam.round, title: g.exam.title, date: g.exam.date, conv: g.exam.conv, memo: g.exam.memo,
    areas: g.exam.areas, in_mock_total: g.exam.in_mock_total, cutoffs: g.cutoffs, items: g.items };
}

Deno.test({ name: "S2 바뀐 내역: 응시자 넣기(학생마다 한 줄)·삭제(응시 줄 한 줄 + 점수 칸마다)·시험 만들기·삭제·통째 저장", ...opts, fn: async () => {
  const l0 = await logs();
  eq(l0.filter((l: J) => l.field === "taker_add").length, 4, "넣은 학생 4명 = 4줄");
  eq(l0.filter((l: J) => l.field === "exam_create").length, 1);
  eq(l0.filter((l: J) => l.field === "config_save").length, 1, "통째 저장도 한 줄");
  const n = (await get()).takers.length;
  ok200(await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.가] }));
  eq((await logs()).filter((l: J) => l.field === "taker_add").length, 4, "이미 있는 학생은 기록 없음");
  eq((await get()).takers.length, n);
  const sc = (await get()).takers.find((t: J) => t.id === I.다);
  const filled = [...sc.m, ...sc.s].filter((v: unknown) => v != null).length;
  const g0 = await get(), seen = (["math", "sci"] as const).flatMap((sb) => g0.items[sb].flatMap((it: J, i: number) => { const v = sc[sb === "math" ? "m" : "s"][i]; return v == null ? [] : [{ item_id: it.id, score: v }]; }));
  eq(seen.length, filled);
  for (const bad of [seen.slice(1), seen.map((x: J, i: number) => (i ? x : { ...x, score: x.score + 0.5 }))]) {
    eq(code(await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: I.다, seen: bad })), [409, "conflict"], "못 본 점수 · 고쳐진 점수가 있으면 지우지 않음");
  }
  eq((await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: I.다, seen: "x" })).status, 400);
  eq((await get()).takers.length, n, "그대로");
  ok200(await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: I.다, seen: [...seen].reverse() }));
  const l1 = await logs();
  const rm = l1.find((l: J) => l.field === "taker_remove")!;
  eq([rm.attempt_id, rm.before.id, rm.before.student_id, rm.before.keep, rm.before.n], [null, I.다, S.다, false, filled], "응시 줄 번호는 비워지고 기록 안에 남음");
  eq(l1.filter((l: J) => l.field === "taker_delete").length, filled, "점수 칸마다(지금처럼)");
  eq(code(await W(T.sed, "mockTakerDelete", { id: I.e, attempt_id: I.라 })), [403, "forbidden"], "소라만 입력은 다래 줄 삭제 못 함");
  ok200(await W(T.adm, "mockDelete", { id: I.e2, ver: (await get("adm", I.e2)).exam.ver }));
  const [d] = await sql`select before from assess.attempt_log where assessment_id = ${I.e2} and field = 'exam_delete'`;
  eq([d.before.round, d.before.title], [2, "2차"]);
  const [au] = await sql`select count(*)::int as n from core.audit_log where action in ('모의 시험 만들기', '모의 시험 삭제', '모의 응시자 빼기', '모의 응시자 넣기')`;
  ok(au.n >= 4, "관리 › 변경 기록(core.audit_log)도 그대로");
}});

Deno.test({ name: "S3 mockLog: 인자 없으면 지금 응답 그대로(옛 기록만), v: 2 = 한국어 종류·칸 이름·can_undo·넘기기·학생·종류 거르기", ...opts, fn: async () => {
  const old = ok200(await W(T.ed, "mockLog", { id: I.e }));
  eq(Object.keys(old), ["ok", "rows"]);
  eq(Object.keys(old.rows[0]), ["id", "attempt_id", "item_id", "field", "before", "after", "at", "email", "by_name", "who", "no", "subject"], "옛 칸 그대로");
  ok(old.rows.every((r: J) => ["score", "paste", "revert", "import", "grade", "taker_delete"].includes(r.field)), "옛 화면이 모르는 새 기록은 안 줌");
  const all = ok200(await W(T.adm, "mockLog", { id: I.e, v: 2, limit: 500 }));
  eq(all.next_before_id, null);
  ok(all.rows.length > 40);
  for (const r of all.rows) {
    // 칸 이름에는 커트라인 이름(기본 'KSA')처럼 사람이 적은 글자가 들어갈 수 있어, 기록 이름(영어 코드)이 없는지만 본다
    ok(r.kind_ko && r.field_ko && !/[A-Za-z]/.test(r.kind_ko + r.group_ko) && !/\b(item|cutoff|exam|score|paste|import|taker|undefined|null)\b/.test(r.field_ko), `영어 없음: ${JSON.stringify(r)}`);
    ok(["score", "taker", "setup"].includes(r.group));
  }
  const by = (k: string) => all.rows.find((r: J) => r.kind === k);
  eq([by("taker_remove").who, by("taker_delete").who], ["설다", "설다"], "지운 응시자 이름은 기록으로");
  ok(/^점수 \d+칸$/.test(by("taker_remove").before), by("taker_remove").before);
  const d3 = all.rows.find((r: J) => r.kind === "item_delete" && r.field_ko === "수학 3번");
  eq(d3.before, "영역 기하 · 배점 8 · 점수 1칸", "지운 문항: 번호·영역·배점·지운 점수 수");
  eq([by("exam.title").kind_ko, by("exam.title").field_ko, by("exam.in_mock_total").after], ["시험 설정", "시험 이름", "반영"]);
  eq(by("exam_create").after, "2041학년도 1차 1차");
  // 넘기기: 5줄씩 끝까지 = 한 번에 받은 것과 같음
  const seen: number[] = [];
  let cur: number | null = null;
  do {
    const p = ok200(await W(T.adm, "mockLog", { id: I.e, limit: 5, ...(cur ? { before_id: cur } : {}) }));
    seen.push(...p.rows.map((r: J) => r.id)); cur = p.next_before_id;
  } while (cur);
  eq(seen, all.rows.map((r: J) => r.id));
  // 거르기
  const s1 = ok200(await W(T.adm, "mockLog", { id: I.e, student_id: S.다 }));
  ok(s1.rows.length > 1 && s1.rows.every((r: J) => r.who === "설다"), "지운 학생도 학생으로 거름");
  eq(ok200(await W(T.adm, "mockLog", { id: I.e, attempt_id: I.가 })).rows.every((r: J) => r.attempt_id === I.가), true);
  for (const g of ["score", "taker", "setup"]) eq(ok200(await W(T.adm, "mockLog", { id: I.e, kind: g })).rows.every((r: J) => r.group === g), true, g);
  const e3 = ok200(await W(T.adm, "mockCreate", { school_year: 2043, round: 1 })).id;
  eq(ok200(await W(T.adm, "mockLog", { id: e3, kind: "score" })), { ok: true, rows: [], next_before_id: null }, "0건");
  for (const [b, why] of [[{ kind: "import" }, "종류"], [{ limit: 0 }, "0줄"], [{ limit: 501 }, "501줄"], [{ student_id: "x" }, "학생 번호"], [{ before_id: "a" }, "앞 번호 글자"],
    [{ before_id: true }, "앞 번호 참거짓"], [{ attempt_id: 1.5 }, "응시 줄 소수"]] as [J, string][]) eq((await W(T.adm, "mockLog", { id: I.e, ...b })).status, 400, why);
  // can_undo: 점수 칸 기록 · 지금 값 = 이후 값 · 입력 권한 · 담당 센터
  const g = await get(), xi = g.items.math.findIndex((it: J, i: number) => it.max >= 3 && taker(g, "라").m[i] == null), x = g.items.math[xi].id;
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.라, item_id: x, value: 2, from: null }));
  const one = async (u: string) => ok200(await W(T[u], "mockLog", { id: I.e, attempt_id: I.라, limit: 1 })).rows[0];
  eq([(await one("adm")).can_undo, (await one("ed")).can_undo, (await one("sadm")).can_undo], [true, true, false], "점수를 넣을 수 있는 분(입력 권한부터), 담당 센터(다래 아님)만");
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.라, item_id: x, value: 3, from: 2 }));
  const two = ok200(await W(T.adm, "mockLog", { id: I.e, attempt_id: I.라, limit: 2 })).rows;
  eq(two.map((r: J) => r.can_undo), [true, false], "그 뒤 또 바뀐 칸은 되돌릴 수 없음");
  ok200(await W(T.adm, "mockRevert", { id: I.e, log_id: two[0].id }));
  const imp = ok200(await W(T.adm, "mockLog", { id: I.e, kind: "setup" })).rows;
  ok(imp.every((r: J) => r.can_undo === false), "시험 설정 기록은 보기만");
}});

Deno.test({ name: "S4 칸 충돌: soft 를 주면 200 { conflict, 지금 값, 누가·언제 }, 안 주면 지금처럼 409 cell_conflict", ...opts, fn: async () => {
  const g = await get(), xi = g.items.math.findIndex((it: J, i: number) => it.max >= 6 && taker(g, "나").m[i] == null), x = g.items.math[xi].id;
  ok200(await W(T.ed2, "mockCell", { id: I.e, attempt_id: I.나, item_id: x, value: 5, from: null }));
  const r = ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.나, item_id: x, value: 6, from: null, soft: true }));
  eq([r.conflict, r.value, r.by, r.by_name, typeof r.at, Object.keys(r.revs)], [true, 5, "ms-ed2@test.kr", "ms-ed2@test.kr", "string", ["math", "sci"]]);
  eq(code(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.나, item_id: x, value: 6, from: null })), [409, "cell_conflict"], "soft 없으면 그대로");
  eq(code(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.나, item_id: x, value: 6, from: null, soft: "yes" })), [409, "cell_conflict"], "soft 는 true 일 때만");
  eq(ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.나, item_id: x, value: 6, from: 5, soft: true })).value, 6);
  eq(code(await W(T.sed, "mockCell", { id: I.e, attempt_id: I.라, item_id: x, value: 1, from: null, soft: true })), [403, "forbidden"], "센터 범위는 그대로");
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: I.나, item_id: x, value: 7, from: 5, soft: true }), "충돌");
  eq(taker(await get(), "나").m[xi], 6, "충돌 응답은 쓰지 않음");
}});

/** 받은 바뀐 줄을 화면 시험에 합치기(화면이 할 일과 같음) */
function merge(sh: J, c: J): J {
  if (c.full) { const { full: _f, at: _a, people: _p, ...rest } = c; return rest; }
  const out: J = { ...sh, takers: sh.takers.filter((t: J) => !c.removed.includes(t.id)) };
  for (const t of c.takers) { const i = out.takers.findIndex((x: J) => x.id === t.id); if (i < 0) out.takers.push(t); else out.takers[i] = t; }
  out.takers.sort((a: J, b: J) => a.id - b.id);
  if (c.exam) Object.assign(out, { exam: c.exam, items: c.items, cutoffs: c.cutoffs });
  else out.exam = { ...out.exam, revs: c.revs };
  return out;
}
const comparable = (s: J) => ({ ...s, exam: { ...s.exam, updated_at: null, updated_by: null, updated_by_name: null } });

Deno.test({ name: "속도 1 mockChanged: 처음 = 시험 한 장(full) · 바뀐 응시 줄만 · 지운 줄 removed · 설정은 ver 가 다를 때만 · 문항 줄 바뀜 = full · 합치면 mockGet 과 같음", ...opts, fn: async () => {
  for (const u of ["vw", "ed"]) {
    const first = ok200(await W(T[u], "mockChanged", { id: I.e }));
    eq([first.full, typeof first.at], [true, "string"]);
    const g = ok200(await W(T[u], "mockGet", { id: I.e }));
    eq(comparable(merge({}, first)), comparable(g), `${u}: 처음 받기 = mockGet`);
  }
  // 앞 시험들의 기록은 1분 전 일로 돌려 둔다(시간이 지난 것과 같음 — 30초 겹쳐 보기에 앞 시험의 문항 더하기 등이 걸리지 않게)
  await sql`update assess.attempt_log set at = at - interval '1 minute' where assessment_id = ${I.e}`;
  const f0 = ok200(await W(T.ed, "mockChanged", { id: I.e }));
  let sh = merge({}, f0), at = f0.at;
  const none = ok200(await W(T.ed, "mockChanged", { id: I.e, since: at, ver: sh.exam.ver }));
  eq([none.full, none.takers, none.removed, none.exam, none.items, none.cutoffs], [false, [], [], null, null, null], "0건");
  const xi = sh.items.math.findIndex((it: J) => it.max >= 2), x = sh.items.math[xi].id;
  ok200(await W(T.ed2, "mockCell", { id: I.e, attempt_id: I.가, item_id: x, value: taker(sh, "가").m[xi] === 2 ? 1 : 2, from: taker(sh, "가").m[xi] }));
  let c = ok200(await W(T.ed, "mockChanged", { id: I.e, since: at, ver: sh.exam.ver }));
  eq([c.full, c.takers.map((t: J) => t.id), c.exam], [false, [I.가], null], "바뀐 줄 하나, 설정은 안 줌");
  sh = merge(sh, c); at = c.at;
  eq(comparable(sh), comparable(await get("ed")), "합친 결과 = 새로 받은 시험");
  ok200(await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: I.나, ver: taker(sh, "나").ver, grade: "중2" }));
  ok200(await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: I.라 }));
  ok200(await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.다] }));
  const k1 = sh.cutoffs[1];
  eq(ok200(await W(T.adm, "mockCutoffCell", { id: I.e, cutoff_id: k1.id, field: "sci", value: 3, from: k1.sci })).value, 3);
  c = ok200(await W(T.ed, "mockChanged", { id: I.e, since: at, ver: sh.exam.ver }));
  eq([c.full, c.removed, c.takers.map((t: J) => t.name).sort(), c.cutoffs.find((k: J) => k.id === k1.id).sci, c.exam.ver], [false, [I.라], ["설가", "설나", "설다"], 3, sh.exam.ver + 1],
    "학년 바꾼 줄·새 줄·30초 겹쳐 본 앞 줄, 지운 줄, 설정(ver 다름)");
  sh = merge(sh, c); at = c.at;
  eq(comparable(sh), comparable(await get("ed")));
  ok200(await W(T.adm, "mockItemMove", { id: I.e, item_id: sh.items.math[1].id, dir: "up", over: sh.items.math[0].id }));
  c = ok200(await W(T.ed, "mockChanged", { id: I.e, since: at, ver: sh.exam.ver }));
  eq(c.full, true, "문항 자리가 바뀌면 시험 한 장 전체");
  eq(comparable(merge(sh, c)), comparable(await get("ed")));
  eq((await W(T.ed, "mockChanged", { id: I.e, since: "어제" })).status, 400);
  eq((await W(T.ed, "mockChanged", { id: I.e, since: at, ver: "a" })).status, 400);
  // 열람에게는 보존용 기록 이름을 주지 않음(mockGet 과 같음)
  await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past') on conflict (workspace_id, name) do nothing`; // 같이 도는 mock_test 가 먼저 만들었을 수 있음
  const [pc] = await sql`select id from org.centers where workspace_id = 'weiz' and name = '대치'`;
  const [k] = await sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${I.e}, ${pc.id}, '옛응시자') returning id::int as id`;
  ok200(await W(T.adm, "mockCell", { id: I.e, attempt_id: k.id, item_id: x, value: 1, from: null }));
  const kv = ok200(await W(T.vw, "mockChanged", { id: I.e, since: at, ver: (await get()).exam.ver })).takers.find((t: J) => t.id === k.id);
  eq([kv.name, kv.taker_name, kv.keep], ["", "", true]);
}});

Deno.test({ name: "명부에서 이름 · 학교를 고침: 5초 확인(mockRev)의 people 이 달라지고, 그 수를 보낸 화면에만 그 학생의 줄을 준다 · 안 보내는 옛 화면은 전과 같음", ...opts, fn: async () => {
  await sql`update assess.attempt_log set at = at - interval '1 minute' where assessment_id = ${I.e}`; await sql`update people.students set updated_at = updated_at - interval '1 minute' where id in (select student_id from assess.attempts where assessment_id = ${I.e})`;
  const f0 = ok200(await W(T.vw, "mockChanged", { id: I.e })), rev = async (id = I.e) => ok200(await W(T.vw, "mockRev", { id })), at = f0.at, ver = f0.exam.ver, t0 = taker(f0, "나");
  const r0 = await rev(); eq(typeof f0.people, "number"); eq(r0.people, f0.people, "그대로면 같은 수");
  eq(ok200(await W(T.vw, "mockChanged", { id: I.e, since: at, ver, people: f0.people })).takers, [], "고친 것이 없으면 줄도 없음");
  const st = ok200(await W(T.owner, "studentGet", { id: t0.student_id })).student, save = async (v: J) => { const now = ok200(await W(T.owner, "studentGet", { id: st.id })).student; ok200(await W(T.owner, "studentSave", { ...now, ...v })); };
  await save({ name: "설나새", school_name: "가상새중" });
  const r1 = await rev(); eq([r1.ver, r1.revs], [r0.ver, r0.revs], "시험의 변경 번호는 그대로"); ok(r1.people !== f0.people, "명부를 고친 것을 앎");
  const c = ok200(await W(T.vw, "mockChanged", { id: I.e, since: at, ver, people: f0.people }));
  eq([c.full, c.people, c.removed, c.exam, c.takers.map((t: J) => [t.id, t.name, t.school, t.m, t.s, t.ver])], [false, r1.people, [], null, [[t0.id, "설나새", "가상새중", t0.m, t0.s, t0.ver]]], "그 학생의 줄만 · 점수는 그대로");
  eq(ok200(await W(T.vw, "mockChanged", { id: I.e, since: at, ver })).takers, [], "people 을 안 보내는 옛 화면");
  await save({ name: st.name, school_name: st.school_name });
}});

Deno.test({ name: "mockChanged 도중 끝난 저장: 이번에 값이 빠졌으면 변경 번호도 옛것이라 다음 확인에서 받는다(12-29 검수 768)", ...opts, fn: async () => {
  await sql`update assess.attempt_log set at = at - interval '1 minute' where assessment_id = ${I.e}`;
  const f0 = ok200(await W(T.ed, "mockChanged", { id: I.e }));
  let sh = merge({}, f0);
  const xi = sh.items.math.findIndex((it: J) => it.max >= 2), x = sh.items.math[xi].id, flip = (n: string) => (taker(sh, n).m[xi] === 2 ? 1 : 2);
  const one = (u: string, n: string) => W(T[u], "mockCell", { id: I.e, attempt_id: taker(sh, n).id, item_id: x, value: flip(n), from: taker(sh, n).m[xi] });
  ok200(await one("ed2", "가")); // 바뀐 줄이 있어야 줄을 읽으러 간다
  // 받기가 바뀐 줄 목록을 읽은 뒤 커트라인 읽기에서 잠깐 멈추게 하고, 그사이 다른 분이 다른 줄을 저장한다
  const hold = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  let go = () => {}; const gate = new Promise<void>((f) => { go = f; }); let held = () => {}; const locked = new Promise<void>((f) => { held = f; });
  const lock = hold.begin(async (tx) => { await tx`lock table assess.cutoffs in access exclusive mode`; held(); await gate; });
  let c: J;
  try {
    await locked;
    const got = W(T.ed, "mockChanged", { id: I.e, since: f0.at, ver: sh.exam.ver });
    for (let i = 0; ; i++) { if ((await sql`select 1 from pg_locks where not granted and relation = 'assess.cutoffs'::regclass`).length) break; ok(i < 200, "받기가 멈춤"); await new Promise((f) => setTimeout(f, 25)); }
    ok200(await one("ed2", "다"));
    go(); c = ok200(await got);
  } finally { go(); await lock; await hold.end(); }
  const want = flip("다"); sh = merge(sh, c);
  eq(taker(sh, "다").m[xi] === want, false, "이번 받기에는 빠짐");
  const now = ok200(await W(T.ed, "mockRev", { id: I.e }));
  ok(now.revs.math > sh.exam.revs.math, "그래서 다음 확인에서 번호가 다름");
  sh = merge(sh, ok200(await W(T.ed, "mockChanged", { id: I.e, since: c.at, ver: sh.exam.ver })));
  eq(taker(sh, "다").m[xi], want);
}});

Deno.test({ name: "저장의 답에는 그 저장이 올린 변경 번호만: 다른 과목 번호 · 이미 그 값인 저장의 번호는 주지 않음(12-29 검수 768)", ...opts, fn: async () => {
  const g = await get(), xi = g.items.math.findIndex((it: J) => it.max >= 2), t = taker(g, "가"), v = t.m[xi] === 2 ? 1 : 2, b = { id: I.e, attempt_id: t.id, item_id: g.items.math[xi].id, value: v };
  eq(ok200(await W(T.ed, "mockCell", { ...b, from: t.m[xi] })).revs, { math: g.exam.revs.math + 1 });
  eq(ok200(await W(T.ed, "mockCell", { ...b, from: t.m[xi] })), { ok: true, value: v }, "다시 보내기 = 그대로 성공");
  eq(ok200(await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: t.id, ver: t.ver, grade: "중3" })).revs, { math: g.exam.revs.math + 2 });
  const it = g.items.math[xi], k = g.cutoffs[0];
  eq("ver" in ok200(await W(T.ed, "mockItemCell", { id: I.e, item_id: it.id, field: "max", value: it.max, from: it.max })), false, "문항");
  eq("ver" in ok200(await W(T.ed, "mockCutoffCell", { id: I.e, cutoff_id: k.id, field: "math", value: k.math, from: k.math })), false, "커트라인");
}});

/** 바꾸기 전 mockTrend(시험마다 차례로 읽기)를 그대로 */
async function trendOld(tx: Tx, ws: string, year: number, seeKeep: boolean) {
  const ids = await tx`select id::int as id from assess.assessments where workspace_id = ${ws} and kind = 'mock' and status = 'active' and school_year = ${year} order by round, id`;
  const exams = [];
  for (const r of ids) exams.push(await sheetOut(tx, await examOf(tx, ws, r.id), seeKeep));
  return exams.map((x) => ({ exam: x.exam, items: x.items, cutoffs: x.cutoffs, takers: x.takers }));
}

Deno.test({ name: "속도 2 mockTrend: 한꺼번에 읽어도 응답이 글자 그대로 같음(열람·입력), 그리고 걸린 시간", ...opts, fn: async () => {
  for (const r of [3, 4, 5]) {
    const id = ok200(await W(T.adm, "mockCreate", { school_year: 2041, round: r, copy_from: I.e })).id;
    const sh = ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: [S.가, S.나] }));
    const cells = sh.takers.flatMap((t: J) => sh.items.math.map((x: J, i: number) => ({ attempt_id: t.id, item_id: x.id, value: Math.min(x.max, (i + r) % 7), from: null })));
    ok200(await W(T.ed, "mockPaste", { id, cells }));
  }
  for (const [u, seeKeep] of [["vw", false], ["ed", true]] as [string, boolean][]) {
    const t0 = performance.now();
    const now = ok200(await W(T[u], "mockTrend", { school_year: 2041 }));
    const ms = performance.now() - t0;
    const old = await sql.begin(async (tx) => { await tx`set local role whub_app`; return await trendOld(tx as unknown as Tx, "weiz", 2041, seeKeep); });
    eq(JSON.stringify(now.exams), JSON.stringify(JSON.parse(JSON.stringify(old))), `${u}: 글자 그대로 같음`);
    eq(now.exams.map((x: J) => x.exam.round), [1, 3, 4, 5]);
    console.log(`  mockTrend(${u}, 시험 4개) 화면 요청 ${ms.toFixed(0)}ms`);
  }
  // 같은 트랜잭션 안에서 읽기만 견줌(5번 중 가운데 값): 차례로(옛) vs 한꺼번에(새). 로컬 DB 는 왕복이 짧아 차이가 작다(실서버는 왕복이 길어 차이가 커질 수 있음 — 재지 않음)
  const med = async (fn: (tx: Tx) => Promise<unknown>) => {
    const ms: number[] = [];
    for (let n = 0; n < 5; n++) { const t0 = performance.now(); await sql.begin(async (tx) => { await tx`set local role whub_app`; await fn(tx as unknown as Tx); }); ms.push(performance.now() - t0); }
    return ms.sort((p, q) => p - q)[2];
  };
  const ids = (await sql`select id::int as id from assess.assessments where workspace_id = 'weiz' and kind = 'mock' and status = 'active' and school_year = 2041 order by round, id`).map((r) => r.id as number);
  const oldMs = await med(async (tx) => { for (const id of ids) await sheetOut(tx, await examOf(tx, "weiz", id), true); });
  const newMs = await med(async (tx) => await Promise.all(ids.map(async (id) => await sheetOut(tx, await examOf(tx, "weiz", id), true))));
  console.log(`  mockTrend 읽기(시험 ${ids.length}개): 차례로 ${oldMs.toFixed(1)}ms · 한꺼번에 ${newMs.toFixed(1)}ms`);
}});

Deno.test({ name: "속도 1 재기: 응시 150명 × 문항 400개(수학 200·과학 200) — mockGet 전체 vs mockChanged(한 칸 바뀜) 응답 크기·시간", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2042, round: 1 })).id;
  for (const s of ["math", "sci"]) ok200(await W(T.adm, "mockItemAdd", { id, subject: s, items: Array.from({ length: 200 }, (_, i) => ({ no: String(i + 1), max: 5 })) }));
  const [pc] = await sql`select id from org.centers where workspace_id = 'weiz' and kind = 'past' limit 1`;
  await sql`insert into assess.attempts (assessment_id, center_id, taker_name) select ${id}, ${pc.id}, '가상' || g from generate_series(1, 150) g`;
  await sql`insert into assess.item_scores (attempt_id, item_id, score) select a.id, i.id, (a.id + i.id) % 6 from assess.attempts a cross join assess.items i
            where a.assessment_id = ${id} and i.assessment_id = ${id}`;
  await sql`update assess.attempt_log set at = at - interval '1 minute' where assessment_id = ${id}`; // 문항 더하기는 1분 전 일로(위 mockChanged 시험과 같은 까닭)
  const full = await W(T.ed, "mockGet", { id });
  eq([full.json.takers.length, full.json.items.math.length + full.json.items.sci.length], [150, 400]);
  const at = ok200(await W(T.ed, "mockChanged", { id })).at;
  const a0 = full.json.takers[0], it0 = full.json.items.math[0];
  ok200(await W(T.adm, "mockCell", { id, attempt_id: a0.id, item_id: it0.id, value: a0.m[0] === 5 ? 4 : 5, from: a0.m[0] }));
  const time = async (b: J, action: string) => {
    const ms: number[] = [];
    let bytes = 0;
    for (let n = 0; n < 5; n++) { const t0 = performance.now(); const r = await W(T.ed, action, b); ms.push(performance.now() - t0); bytes = r.bytes; eq(r.status, 200); }
    ms.sort((p, q) => p - q);
    return { bytes, ms: ms[2] };
  };
  const g = await time({ id }, "mockGet");
  const c = await time({ id, since: at, ver: full.json.exam.ver }, "mockChanged");
  const cj = ok200(await W(T.ed, "mockChanged", { id, since: at, ver: full.json.exam.ver }));
  eq([cj.full, cj.takers.length], [false, 1]);
  ok(c.bytes * 50 < g.bytes, `바뀐 줄만 받기가 훨씬 작음 ${c.bytes} vs ${g.bytes}`);
  console.log(`  150명×400문항: mockGet ${g.bytes.toLocaleString()}바이트 ${g.ms.toFixed(0)}ms · mockChanged(한 칸) ${c.bytes.toLocaleString()}바이트 ${c.ms.toFixed(0)}ms (5번 중 가운데 값, 로컬 DB)`);
}});

// ---- 검수 K5wP 고침(고치기 전에는 실패, 고친 뒤 통과). 시험은 2044학년도(위 시험들과 겹치지 않게) ----
const BAD_NUMS: unknown[] = [true, false, [], [1], {}, 1.5, "abc", -1, 0, 1e20];
const allVer = async () => JSON.stringify(await sql`select id::int as id, ver, config, school_year, round from assess.assessments where kind = 'mock' order by id`);
const logCount = async () => (await sql`select count(*)::int as n from assess.attempt_log`)[0].n as number;

Deno.test({ name: "검수 K5wP 중간-1: 시험 번호(그리고 응시 줄·문항·기록 번호)가 참·거짓·배열·객체·소수·글자·0·음수·1e20 이면 모든 동작 400(500 없음, 아무것도 안 바뀜), 숫자 글자는 그대로 받음", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2044, round: 1, title: "번호 검사" })).id;
  I.k = id;
  const it = ok200(await W(T.adm, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] })).items[0].id;
  const att = taker(ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: [S.가] })), "가").id;
  ok200(await W(T.adm, "mockCell", { id, attempt_id: att, item_id: it, value: 3, from: null }));
  const [lg] = await sql`select id::int as id from assess.attempt_log where assessment_id = ${id} and field = 'score' order by id desc limit 1`;
  const g = await get("adm", id);
  const withId: [string, (x: unknown) => J][] = [
    ["mockGet", (x) => ({ id: x })], ["mockRev", (x) => ({ id: x })], ["mockStudents", (x) => ({ id: x })],
    ["mockLog", (x) => ({ id: x })], ["mockLog", (x) => ({ id: x, v: 2 })], ["mockChanged", (x) => ({ id: x })],
    ["mockCell", (x) => ({ id: x, attempt_id: att, item_id: it, value: 4, from: 3 })],
    ["mockPaste", (x) => ({ id: x, cells: [{ attempt_id: att, item_id: it, value: 4, from: 3 }] })],
    ["mockTakerAdd", (x) => ({ id: x, student_ids: [S.나] })],
    ["mockTakerSave", (x) => ({ id: x, attempt_id: att, ver: taker(g, "가").ver, grade: "중1" })],
    ["mockTakerDelete", (x) => ({ id: x, attempt_id: att })],
    ["mockRevert", (x) => ({ id: x, log_id: lg.id })],
    ["mockConfigSave", (x) => ({ id: x, ...cfgOf(g), memo: "바뀌면 안 됨" })],
    ["mockDelete", (x) => ({ id: x, ver: g.exam.ver })],
    ["mockCreate", (x) => ({ school_year: 2044, round: 9, copy_from: x })],
    ...SETUP_ACTIONS.map(([a, b]) => [a, (x: unknown) => ({ ...b(), id: x })] as [string, (x: unknown) => J]),
  ];
  // 다른 번호 인자(시험 번호는 맞게): 응시 줄·문항·기록 번호, 붙여넣기 칸 번호, 통째 저장의 문항 번호
  const other: [string, (x: unknown) => J][] = [
    ["mockCell", (x) => ({ id, attempt_id: x, item_id: it, value: 4, from: 3 })], ["mockCell", (x) => ({ id, attempt_id: att, item_id: x, value: 4, from: 3 })],
    ["mockPaste", (x) => ({ id, cells: [{ attempt_id: x, item_id: it, value: 4, from: 3 }] })], ["mockPaste", (x) => ({ id, cells: [{ attempt_id: att, item_id: x, value: 4, from: 3 }] })],
    ["mockTakerSave", (x) => ({ id, attempt_id: x, ver: taker(g, "가").ver, grade: "중1" })], ["mockTakerDelete", (x) => ({ id, attempt_id: x })],
    ["mockRevert", (x) => ({ id, log_id: x })],
    ["mockConfigSave", (x) => ({ id, ...cfgOf(g), items: { ...g.items, math: g.items.math.map((m: J) => ({ ...m, id: x })) } })],
  ];
  const v0 = await allVer(), n0 = await logCount();
  let n = 0;
  for (const [a, b] of [...withId, ...other]) {
    for (const x of BAD_NUMS) {
      const r = await W(T.adm, a, b(x));
      eq(r.status, 400, `${a} ${JSON.stringify(b(x)).slice(0, 80)} → ${r.status} ${JSON.stringify(r.json)}`);
      n++;
    }
  }
  for (const [a, x] of [["mockPaste", null], ["mockPaste", "칸"], ["mockPaste", [1]]] as [string, unknown][]) eq((await W(T.adm, a, { id, cells: [x] })).status, 400, `붙여넣기 칸 모양 ${JSON.stringify(x)}`);
  eq([await allVer(), await logCount()], [v0, n0], `거절된 ${n}개 요청은 어느 시험도(1번 시험 포함) 바꾸지 않음`);
  // 지금 화면 호환: 숫자 글자 번호는 그대로
  eq(ok200(await W(T.vw, "mockGet", { id: String(id) })).exam.id, id);
  eq(ok200(await W(T.ed, "mockCell", { id: String(id), attempt_id: String(att), item_id: String(it), value: 4, from: 3 })).value, 4);
  eq(code(await W(T.adm, "mockGet", {})), [400, "bad_request"], "시험 번호 없음은 지금처럼 400");
}});

Deno.test({ name: "검수 K5wP 중간-2: can_undo 와 되돌리기가 같은 검사 — 배점을 줄여 '이전' 값이 넘치면 둘 다 안 됨, 배점을 되돌리면 둘 다 됨, 지운 문항 기록도 둘 다 안 됨", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2044, round: 2, title: "되돌리기" })).id;
  const its = ok200(await W(T.adm, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] })).items.map((x: J) => x.id);
  const att = taker(ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: [S.가] })), "가").id;
  ok200(await W(T.ed, "mockCell", { id, attempt_id: att, item_id: its[0], value: 10, from: null }));
  ok200(await W(T.ed, "mockCell", { id, attempt_id: att, item_id: its[0], value: 5, from: 10 }));
  const last = async (item: number) => (ok200(await W(T.adm, "mockLog", { id, v: 2, kind: "score", attempt_id: att })).rows as J[]).find((r) => r.item_id === item && r.kind === "score")!;
  let r = await last(its[0]);
  eq([r.before, r.after, r.can_undo], [10, 5, true], "배점 10: 10 → 5 기록은 되돌릴 수 있음");
  ok200(await W(T.adm, "mockItemCell", { id, item_id: its[0], field: "max", value: 8, from: 10 }));
  r = await last(its[0]);
  eq(r.can_undo, false, "배점을 8로 줄이면 '이전' 10 이 넘치므로 can_undo false");
  eq(code(await W(T.adm, "mockRevert", { id, log_id: r.id })), [400, "bad_score"], "되돌리기도 같은 까닭으로 거절");
  ok200(await W(T.adm, "mockItemCell", { id, item_id: its[0], field: "max", value: 10, from: 8 }));
  r = await last(its[0]);
  eq(r.can_undo, true, "배점을 10으로 되돌리면 다시 true");
  eq(ok200(await W(T.adm, "mockRevert", { id, log_id: r.id })).value, 10, "되돌리기도 됨");
  // 지운 문항의 기록: 둘 다 안 됨
  ok200(await W(T.ed, "mockCell", { id, attempt_id: att, item_id: its[1], value: 7, from: null }));
  const r2 = await last(its[1]);
  eq(r2.can_undo, true);
  ok200(await W(T.adm, "mockItemDelete", { id, item_id: its[1], confirm: true }));
  const gone = (ok200(await W(T.adm, "mockLog", { id, v: 2, kind: "score" })).rows as J[]).find((x) => x.id === r2.id)!;
  eq(gone.can_undo, false, "지운 문항 기록은 can_undo false");
  eq((await W(T.adm, "mockRevert", { id, log_id: r2.id })).status, 400, "되돌리기도 거절(문항을 지우면 기록의 문항 번호가 비어 되돌릴 칸 기록이 아님)");
  // 한 시험의 모든 점수 기록: can_undo 가 true 인 줄은 모두 되돌리기 전 검사를 통과하는 상태(배점 넘침 없음)
  for (const x of (ok200(await W(T.adm, "mockLog", { id, v: 2, kind: "score" })).rows as J[]).filter((x) => x.can_undo)) {
    const [it] = await sql`select max::float as max from assess.items where id = ${x.item_id}`;
    ok(x.before == null || Number(x.before) <= it.max, `can_undo 인 기록 ${x.id} 의 이전 값이 지금 배점 안`);
  }
}});

Deno.test({ name: "검수 K5wP 낮음-1: 학년도·차수·커트라인 값이 참·거짓·배열이면 400(시험 칸·커트라인 칸·줄 더하기·표 붙여넣기·통째 저장·만들기), 숫자·숫자 글자·빈 값은 그대로", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: "2044", round: "3", title: "값 검사" })).id; // 숫자 글자 그대로 받음(지금 만들기 화면은 숫자)
  let g = await get("adm", id);
  eq([g.exam.school_year, g.exam.round], [2044, 3]);
  const cut = g.cutoffs[0].id;
  const v0 = await allVer(), n0 = await logCount();
  const bad: [string, J][] = [];
  for (const x of [true, false, [3], [2047], {}]) {
    bad.push(["mockExamCell", { id, field: "round", value: x, from: 3 }], ["mockExamCell", { id, field: "school_year", value: x, from: 2044 }]);
    bad.push(["mockCutoffCell", { id, cutoff_id: cut, field: "math", value: x, from: null }], ["mockCutoffCell", { id, cutoff_id: cut, field: "sci", value: x, from: null }]);
    bad.push(["mockCutoffAdd", { id, rows: [{ name: "불린", math: x, sci: null }] }], ["mockCutoffAdd", { id, rows: [{ name: "불린", math: null, sci: x }] }]);
    bad.push(["mockSetupPaste", { id, cells: [{ table: "cutoff", row_id: cut, field: "math", value: x, from: null }] }]);
    bad.push(["mockConfigSave", { id, ...cfgOf(g), cutoffs: [{ name: "불린", math: x, sci: null }] }], ["mockConfigSave", { id, ...cfgOf(g), round: x }], ["mockConfigSave", { id, ...cfgOf(g), school_year: x }]);
    bad.push(["mockCreate", { school_year: x, round: 8 }], ["mockCreate", { school_year: 2044, round: x }]);
    bad.push(["mockTrend", { school_year: x }]);
  }
  for (const [a, b] of bad) eq((await W(T.adm, a, b)).status, 400, `${a} ${JSON.stringify(b).slice(0, 120)}`);
  eq([await allVer(), await logCount()], [v0, n0], `거절된 ${bad.length}개 요청은 아무것도 바꾸지 않음`);
  // 지금 화면이 보내는 모양: 숫자, 숫자 글자, 빈 값(→ 빈칸)
  eq(ok200(await W(T.adm, "mockCutoffCell", { id, cutoff_id: cut, field: "math", value: 12.5, from: null })).value, 12.5);
  eq(ok200(await W(T.adm, "mockCutoffCell", { id, cutoff_id: cut, field: "math", value: "13", from: 12.5 })).value, 13);
  eq(ok200(await W(T.adm, "mockCutoffCell", { id, cutoff_id: cut, field: "math", value: "", from: 13 })).value, null);
  eq(ok200(await W(T.adm, "mockExamCell", { id, field: "round", value: "4", from: 3 })).value, 4);
  g = await get("adm", id);
  const saved = ok200(await W(T.adm, "mockConfigSave", { id, ...cfgOf(g), school_year: 2044, round: 4, cutoffs: [{ name: "가", math: 10, sci: null }, { name: "나", math: "", sci: "20.5" }] }));
  eq(saved.cutoffs.map((c: J) => [c.math, c.sci, c.total]), [[10, null, 10], [null, 20.5, 20.5]]);
}});

Deno.test({ name: "검수 K5wP 낮음-2: 홈 '이어서 하기' — 시험 만들기·설정 저장·응시자 넣기 직후 이름이 99cfe4e 그대로, 새 설정 칸 동작은 '성적 입력'으로 안 나옴, 점수 칸은 '성적 입력'", ...opts, fn: async () => {
  const top = async () => { const r = ok200(await W(T.adm2, "homeData")).recent as J[]; return r[0] ? { did: r[0].did, id: r[0].go?.params?.id } : null; };
  const id = ok200(await W(T.adm2, "mockCreate", { school_year: 2044, round: 5, title: "홈" })).id;
  eq(await top(), { did: "모의고사 시험 만들기", id });
  ok200(await W(T.adm2, "mockConfigSave", { id, ...cfgOf(await get("adm2", id)), memo: "설정" }));
  eq(await top(), { did: "모의고사 시험 설정", id });
  ok200(await W(T.adm2, "mockTakerAdd", { id, student_ids: [S.가] }));
  eq(await top(), { did: "모의고사 응시자 넣기", id });
  // 새 설정 동작 11개(바뀐 줄 받기 포함)는 core.audit_log 에 남기지 않으므로 홈에 새 줄을 만들지 않고, '성적 입력'으로도 바뀌지 않음
  const it = ok200(await W(T.adm2, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] })).items.map((x: J) => x.id);
  const cut = (await get("adm2", id)).cutoffs;
  ok200(await W(T.adm2, "mockExamCell", { id, field: "memo", value: "칸", from: "설정" }));
  ok200(await W(T.adm2, "mockItemCell", { id, item_id: it[0], field: "max", value: 9, from: 10 }));
  ok200(await W(T.adm2, "mockItemMove", { id, item_id: it[0], dir: "down", over: it[1] }));
  ok200(await W(T.adm2, "mockItemDelete", { id, item_id: it[1] }));
  ok200(await W(T.adm2, "mockCutoffCell", { id, cutoff_id: cut[0].id, field: "math", value: 1, from: null }));
  const nc = ok200(await W(T.adm2, "mockCutoffAdd", { id, rows: [{ name: "홈 줄" }] })).cutoffs;
  ok200(await W(T.adm2, "mockCutoffMove", { id, cutoff_id: cut[0].id, dir: "down", over: cut[1].id }));
  ok200(await W(T.adm2, "mockCutoffDelete", { id, cutoff_id: nc[nc.length - 1].id }));
  ok200(await W(T.adm2, "mockSetupPaste", { id, cells: [{ table: "item", row_id: it[0], field: "max", value: 8, from: 9 }] }));
  ok200(await W(T.adm2, "mockChanged", { id }));
  eq(await top(), { did: "모의고사 응시자 넣기", id }, "설정 칸 동작 뒤에도 '성적 입력'이 아님");
  const att = taker(await get("adm2", id), "가").id;
  ok200(await W(T.adm2, "mockCell", { id, attempt_id: att, item_id: it[0], value: 3, from: null }));
  eq(await top(), { did: "성적 입력", id }, "점수 칸은 지금처럼 '성적 입력'");
}});

Deno.test({ name: "과목 되돌리기: 손으로 친 바로 뒤에 붙여넣거나 되돌려도 그 바로 앞으로 갈 수 있음(한 번이 한 줄)", ...opts, fn: async () => {
  const e = ok200(await W(T.adm, "mockCreate", { school_year: 2045, round: 1, title: "바로 앞으로" })).id as number;
  const m = (ok200(await W(T.adm, "mockItemAdd", { id: e, subject: "math", items: [1, 2].map((n) => ({ no: String(n), area: "대수", max: 10 })) })).items as J[]).map((x) => x.id as number);
  ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.가] }));
  const a = taker(await get("adm", e), "가").id as number, now = async () => taker(await get("adm", e), "가").m;
  for (const [i, v] of [[0, 3], [1, 4]]) ok200(await W(T.ed, "mockCell", { id: e, attempt_id: a, item_id: m[i], value: v, from: null }));
  ok200(await W(T.ed, "mockPaste", { id: e, cells: [{ attempt_id: a, item_id: m[0], value: "8", from: 3 }, { attempt_id: a, item_id: m[1], value: "9", from: 4 }] }));
  const points = async () => ok200(await W(T.ed, "mockLog", { id: e, restore: "points", subj: "math" })).rows as J[];
  const go = async (log_id: unknown) => { const sig = ok200(await W(T.ed, "mockLog", { id: e, restore: "preview", subj: "math", log_id })).sig; ok200(await W(T.ed, "mockRevert", { id: e, subj: "math", log_id, sig })); };
  const p = await points();
  eq(p.map((r) => [r.by, r.cells]), [["paste", 2], ["", 2]], "붙여넣기는 따로 한 줄");
  await go(p[1].id); eq(await now(), [3, 4], "잘못 붙여넣기 바로 앞으로");
  const q = await points();
  eq(q.map((r) => [r.by, r.cells]), [["revert", 2], ["paste", 2], ["", 2]]);
  await go(q[1].id); eq(await now(), [8, 9], "되돌린 것을 바로 다시 되돌림");
  ok200(await W(T.ed, "mockCell", { id: e, attempt_id: a, item_id: m[0], value: 1, from: 8 })); ok200(await W(T.ed, "mockCell", { id: e, attempt_id: a, item_id: m[1], value: 2, from: 9 }));
  eq((await points()).map((r) => [r.by, r.cells]), [["", 2], ["revert", 2], ["revert", 2], ["paste", 2], ["", 2]], "이어 친 둘은 한 줄");
}});

// 한 과목을 고른 시점으로 되돌리기(옛 '저장 기록' 되돌리기): 시점 목록 → 미리 보기 → 되돌리기. 다른 과목은 그대로, 삭제한 응시자는 점수와 함께, 다시 되돌리기도 됨.
Deno.test({ name: "과목 되돌리기: 시점 목록·미리 보기·다른 분 칸·삭제한 응시자·배점보다 큰 점수·그사이 바뀜·권한·동시", ...opts, fn: async () => {
  const e = ok200(await W(T.adm, "mockCreate", { school_year: 2048, round: 1, title: "과목 되돌리기" })).id as number;
  const add = async (subject: string) => (ok200(await W(T.adm, "mockItemAdd", { id: e, subject, items: [1, 2].map((n) => ({ no: String(n), area: subject === "math" ? "대수" : "물리", max: 10 })) })).items as J[]).map((x) => x.id as number);
  const mi = await add("math"), si = await add("sci");
  ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.가, S.나] }));
  const g = () => get("adm", e), row = async (n: string) => { const t = taker(await g(), n) as J | undefined; return t ? [t.m, t.s] : null; };
  const g0 = await g(), a = taker(g0, "가").id as number, b = taker(g0, "나").id as number;
  const set = async (u: string, at: number, it: number, value: unknown, from: unknown) => ok200(await W(T[u], "mockCell", { id: e, attempt_id: at, item_id: it, value, from }));
  for (const [at, it, v] of [[a, mi[0], 5], [a, mi[1], 9], [b, mi[0], 0], [a, si[0], 4], [b, si[1], 3]]) await set("ed", at, it, v, null);
  const points = async (u = "ed", subj = "math") => ok200(await W(T[u], "mockLog", { id: e, restore: "points", subj })).rows as J[];
  const p1 = await points();
  eq([p1.length, p1[0].cells], [1, 3], "같은 분이 이어 넣은 수학 칸은 한 줄, 과학 칸은 세지 않음");
  // 그 뒤: 다른 분이 수학 칸을 고치고 비우고, 과학도 고치고, 응시자 '나'를 삭제
  await set("ed2", a, mi[0], 7, 5); await set("ed2", a, mi[1], "", 9); await set("ed2", a, si[0], 8, 4);
  ok200(await W(T.ed2, "mockTakerDelete", { id: e, attempt_id: b, ver: taker(await g(), "나").ver }));
  const p2 = await points();
  eq([p2.length, p2[0].cells, p2[0].removed, p2[1].cells], [2, 2, 1, 2], "삭제한 응시자의 칸은 앞 시점에서도 세지 않음");
  eq((await W(T.ed, "mockLog", { id: e, restore: "preview", subj: "math", log_id: p2[1].id })).json?.total ?? null, (await W(T.ed, "mockLog", { id: e, restore: "preview", subj: "math", log_id: p1[0].id })).json?.total ?? null);
  const look = async (u = "ed", log_id = p1[0].id as number, subj = "math") => ok200(await W(T[u], "mockLog", { id: e, restore: "preview", subj, log_id }));
  const pre = await look();
  eq([pre.total, pre.others, pre.cells.map((c: J) => [c.who, c.no, c.now, c.to]), pre.back.map((x: J) => [x.name, x.scores])],
    [2, 2, [["설가", "1", 7, 5], ["설가", "2", null, 9]], [["설나", 2]]], "무엇이 덮이는지");
  eq([(await look("ed2")).others], [0], "자기가 넣은 칸은 '다른 분'이 아님");
  eq(await row("가"), [[7, null], [8, null]], "미리 보기는 아무것도 바꾸지 않음");
  // 그사이 또 바뀌면 거절(아무것도 바꾸지 않음)
  await set("ed2", a, mi[0], 6, 7);
  const back = (u: string, sig: string, log_id = p1[0].id as number, subj = "math") => W(T[u], "mockRevert", { id: e, subj, log_id, sig });
  eq(code(await back("ed", pre.sig)), [409, "stale"]);
  eq(await row("가"), [[6, null], [8, null]]);
  const last = (await points())[0].id as number;
  // 권한: 열람은 목록·미리 보기·되돌리기 모두 안 됨
  eq([(await W(T.vw, "mockLog", { id: e, restore: "points", subj: "math" })).status, (await back("vw", pre.sig)).status], [403, 403]);
  eq((await W(T.ed, "mockLog", { id: e, restore: "points", subj: "eng" })).status, 400, "없는 과목");
  const ok1 = ok200(await back("ed", (await look()).sig));
  eq([ok1.changed, ok1.back], [2, 1]);
  eq([await row("가"), await row("나")], [[[5, 9], [8, null]], [[0, null], [null, 3]]], "수학만 그때로(0점도 그대로), 과학은 그대로, 삭제한 응시자는 두 과목 점수와 함께");
  // 되돌린 것도 다시 되돌릴 수 있음
  ok200(await back("ed", (await look("ed", last)).sig, last));
  eq([await row("가"), await row("나")], [[[6, null], [8, null]], [[null, null], [null, 3]]], "되돌리기 전 수학으로(그때 없던 응시자는 빈칸)");
  eq(code(await back("ed", (await look("ed", (await points())[0].id)).sig, (await points())[0].id)), [400, "bad_request"], "바뀌는 칸이 없으면 하지 않음");
  // 그때 점수가 지금 배점보다 크면 그 칸은 그대로 두고 알린다
  ok200(await W(T.adm, "mockItemCell", { id: e, item_id: mi[1], field: "max", value: 8, from: 10 }));
  const ov = await look();
  eq([ov.over.length, ov.cells.some((c: J) => c.i === mi[1])], [1, false]);
  // 과학은 따로
  const sp = await points("ed", "sci"), s1 = await look("ed", sp[sp.length - 1].id, "sci");
  eq(s1.cells.map((c: J) => [c.who, c.no, c.now, c.to]), [["설가", "1", 8, 4]]);
  // 둘이 같은 순간에: 하나만 되돌리고 하나는 다시 확인
  await race(["mockRevert"], { ok: 1, statuses: [200, 409], setup: async () => (await look()).sig as string,
    calls: ["ed", "ed2"].map((u) => (sig: string) => back(u, sig)), check: async () => eq((await row("가"))![0], [5, null]) });
}});

// 그 뒤에 삭제한 문항 되살리기: 고른 시점의 점수(기록 번호가 남은 삭제)·삭제할 때의 점수(예전 삭제)·들어가는 자리와 번호·만점과 합계·바뀐 문항 설정은 고를 때만.
Deno.test({ name: "과목 되돌리기 — 삭제한 문항: 점수·자리·번호 겹침·만점과 합계·문항 설정 고르기·예전 삭제 기록·응시자도 삭제·다시 되돌리기·권한", ...opts, fn: async () => {
  const make = async (round: number) => {
    const e = ok200(await W(T.adm, "mockCreate", { school_year: 2049, round, title: "문항 되살리기" })).id as number;
    const m = (ok200(await W(T.adm, "mockItemAdd", { id: e, subject: "math", items: [1, 2, 3, 4].map((n) => ({ no: String(n), area: "대수", max: 10 })) })).items as J[]).map((x) => x.id as number);
    ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.가, S.나] }));
    const g0 = await get("adm", e), a = taker(g0, "가").id as number, b = taker(g0, "나").id as number;
    const set = async (u: string, at: number, it: number, value: unknown, from: unknown) => ok200(await W(T[u], "mockCell", { id: e, attempt_id: at, item_id: it, value, from }));
    for (const [i, it] of m.entries()) { await set("ed", a, it, i + 1, null); await set("ed", b, it, i + 5, null); }
    const points = async () => ok200(await W(T.ed, "mockLog", { id: e, restore: "points", subj: "math" })).rows as J[];
    const look = async (log_id: number, setup = false, u = "ed") => ok200(await W(T[u], "mockLog", { id: e, restore: "preview", subj: "math", log_id, setup }));
    const go = async (log_id: number, setup = false, u = "ed") => ok200(await W(T[u], "mockRevert", { id: e, subj: "math", log_id, setup, sig: (await look(log_id, setup, u)).sig }));
    /** 화면이 셈하는 바탕: 문항(번호:배점) · 학생 점수 · 만점 · 합계 */
    const now = async () => {
      const g = await get("adm", e), its = g.items.math as J[], sc = (n: string) => (taker(g, n)?.m ?? null) as (number | null)[] | null, add = (l: (number | null)[] | null) => l && l.reduce((x: number, y) => x + (y ?? 0), 0);
      return { items: its.map((x) => `${x.no}:${x.max}`), 가: sc("가"), 나: sc("나"), full: its.reduce((x, y) => x + y.max, 0), sum: [add(sc("가")), add(sc("나"))] };
    };
    const del = async (it: number, u = "ed2") => ok200(await W(T[u], "mockItemDelete", { id: e, item_id: it, confirm: true }));
    return { e, m, a, b, set, points, look, go, now, del };
  };
  const start = { items: ["1:10", "2:10", "3:10", "4:10"], 가: [1, 2, 3, 4], 나: [5, 6, 7, 8], full: 40, sum: [10, 26] };
  // 1) 같은 사람이 점수를 고치고 곧바로 문항을 삭제해도 삭제 바로 앞으로 돌아갈 수 있고, 더 앞 시점이면 그 시점의 점수로
  const x = await make(1), p0 = (await x.points())[0].id as number;
  eq(await x.now(), start);
  await x.set("ed2", x.a, x.m[1], 9, 2);
  await x.del(x.m[1]); await x.del(x.m[2]);
  const p1 = await x.points();
  eq(p1.map((r) => [r.cells, r.items]), [[0, 2], [1, 0], [8, 0]], "문항 삭제는 점수 입력과 다른 줄, 삭제한 문항에 넣은 점수도 셈");
  const l0 = await x.look(p0), l1 = await x.look(p1[1].id);
  eq(l0.items.map((i: J) => [i.no, i.max, i.after, i.dup, i.exact, i.scores]), [["2", 10, "1", false, true, 2], ["3", 10, "2", false, true, 2]], "어느 번호로 어디에");
  eq([l0.full, l0.total, l0.changes, l0.later], [[20, 40], 0, [], 0]);
  eq((await x.now()).items, ["1:10", "4:10"], "미리 보기는 아무것도 바꾸지 않음");
  ok(l0.sig !== l1.sig, "점수가 다르면 지문도 다름");
  const r1 = await x.go(p1[1].id);
  eq([r1.items, r1.changed, r1.setup], [2, 0, 0]);
  eq(await x.now(), { ...start, 가: [1, 9, 3, 4], sum: [17, 26] }, "삭제 바로 앞: 고친 점수 그대로");
  await x.go(p0);
  eq(await x.now(), start, "되살린 문항도 더 앞 시점의 점수로(2번 문항이 두 번 생기지 않음)");
  const p2 = await x.points();
  ok(p2.some((r) => r.revived === 2), "되살린 것도 시점에 보임");
  // 되살린 문항을 다시 삭제하고 처음 시점으로: 이어진 기록을 끝까지 따라감
  const again = (await get("adm", x.e)).items.math[1].id as number;
  await x.set("ed", x.b, again, 1, 6); await x.del(again);
  await x.go(p0);
  eq(await x.now(), start, "두 번 삭제한 문항도 그 시점 점수로");
  // 삭제돼 있던 시점으로 가면 문항은 남고 점수만 빈칸
  const lx = await x.look(p1[0].id);
  eq([lx.later, lx.items.length], [2, 0]);
  await x.go(p1[0].id);
  eq((await x.now()).가, [1, null, null, 4]);
  await x.go(p0);
  eq(await x.now(), start);
  const h = ok200(await W(T.adm, "mockLog", { id: x.e, v: 2, kind: "setup" })).rows as J[];
  ok(h.some((r) => r.kind_ko === "문항 되살리기"), "바뀐 내역에 남음");

  // 2) 번호가 겹치고 차례·배점이 바뀐 뒤: 어디에 어떤 번호로 들어가는지, 설정은 고를 때만
  const y = await make(2), q0 = (await y.points())[0].id as number;
  await y.del(y.m[1]);
  const cellOf = (it: number, field: string, value: unknown, from: unknown) => W(T.ed2, "mockItemCell", { id: y.e, item_id: it, field, value, from });
  ok200(await cellOf(y.m[2], "no", "2", "3")); ok200(await cellOf(y.m[3], "max", 20, 10));
  ok200(await W(T.ed2, "mockItemMove", { id: y.e, item_id: y.m[3], dir: "up", over: y.m[2] }));
  await y.set("ed2", y.a, y.m[3], 15, 4);
  eq((await y.now()).items, ["1:10", "4:20", "2:10"]);
  const s0 = await y.look(q0);
  eq(s0.items.map((i: J) => [i.no, i.after, i.dup]), [["2", "1", true]], "지금 2번과 겹침을 알림");
  eq(s0.changes.map((c: J) => [c.no, c.what, c.now, c.to]), [["2", "문항번호", "2", "3"], ["4", "배점", 20, 10], ["", "차례", "1, 2, 4, 2", "1, 2, 3, 4"]]);
  eq(s0.full, [40, 50]);
  const s1 = await y.look(q0, true);
  eq([s1.items.map((i: J) => [i.no, i.after, i.dup]), s1.full, s1.kept], [[["2", "1", false]], [40, 40], []], "설정도 고르면 겹치지 않음");
  eq(code(await W(T.ed, "mockRevert", { id: y.e, subj: "math", log_id: q0, setup: true, sig: s0.sig })), [409, "stale"], "본 것과 다른 고름은 되돌리지 않음");
  await y.go(q0);
  eq(await y.now(), { items: ["1:10", "2:10", "4:20", "2:10"], 가: [1, 2, 4, 3], 나: [5, 6, 8, 7], full: 50, sum: [10, 26] }, "설정은 지금 그대로, 점수는 그때로");
  await y.go(q0, true);
  eq(await y.now(), start, "설정까지 고르면 번호·배점·차례도 그때로");

  // 3) 예전 삭제 기록(logs 없음)은 삭제할 때의 점수로. 그 뒤 처음 넣은 문항은 되살리지 않음
  const z = await make(3), z0 = (await z.points())[0].id as number;
  await z.set("ed2", z.a, z.m[1], 9, 2);
  const nw = ok200(await W(T.ed2, "mockItemAdd", { id: z.e, subject: "math", items: [{ no: "9", area: "대수", max: 5 }] })).items[0].id as number;
  await z.del(nw); await z.del(z.m[1]);
  await sql`update assess.attempt_log set before = before - 'logs' where assessment_id = ${z.e} and field = 'item_delete'`;
  const zl = await z.look(z0);
  eq(zl.items.map((i: J) => [i.no, i.exact, i.scores]), [["2", false, 2]]);
  await z.go(z0);
  eq(await z.now(), { ...start, 가: [1, 9, 3, 4], sum: [17, 26] });

  // 4) 문항과 응시자를 함께 삭제(두 차례 모두): 둘 다 돌아옴
  for (const [round, first] of [[4, "item"], [5, "taker"]] as [number, string][]) {
    const w = await make(round), w0 = (await w.points())[0].id as number;
    const out = async () => ok200(await W(T.ed2, "mockTakerDelete", { id: w.e, attempt_id: w.b, ver: taker(await get("adm", w.e), "나").ver }));
    if (first === "item") { await w.del(w.m[1]); await out(); } else { await out(); await w.del(w.m[1]); }
    const r = await w.go(w0);
    eq([r.items, r.back], [1, 1], first);
    eq(await w.now(), start, `${first} 먼저 삭제`);
  }

  // 5) 열람 권한은 안 됨
  eq((await W(T.vw, "mockLog", { id: x.e, restore: "preview", subj: "math", log_id: p0, setup: true })).status, 403);
  // 둘이 같은 순간에: 문항이 두 번 생기지 않음
  await race(["mockRevert"], { ok: 1, statuses: [200, 409], setup: async () => { await x.del((await get("adm", x.e)).items.math[0].id); return (await x.look(p0)).sig as string; },
    calls: ["ed", "ed2"].map((u) => (sig: string) => W(T[u], "mockRevert", { id: x.e, subj: "math", log_id: p0, sig })), check: async () => eq(await x.now(), start) });
}});

// 동시 저장 시험 틀(race.ts)로 [모의고사] 저장 동작마다: 같은 줄·같은 칸을 같은 순간에 → 하나만 쓰고 다른 쪽은 충돌·없음, 500·멈춤 0, 남은 자료가 이긴 쪽과 맞음.
// 새 시험(2046학년도)에서만 — 앞 시험들이 보는 2041학년도 자료는 건드리지 않는다. 회마다 잠금(시험 줄) 한 번이라 결과가 정해져 있다(확률에 기대지 않음).
Deno.test({ name: "되돌리기를 다시 보냄: 내가 방금 그 기록을 되돌린 칸이면 이미 됨(again) — 다른 분이 되돌렸거나 그 뒤에 또 바뀐 칸은 전처럼 거절", ...opts, fn: async () => {
  const e = ok200(await W(T.adm, "mockCreate", { school_year: 2055, round: 1, title: "다시 되돌리기" })).id as number;
  const it = ok200(await W(T.adm, "mockItemAdd", { id: e, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] })).items[0].id as number;
  const a = taker(ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.가] })), "가").id as number;
  const put = async (u: string, value: unknown, from: unknown) => ok200(await W(T[u], "mockCell", { id: e, attempt_id: a, item_id: it, value, from }));
  const top = async () => ok200(await W(T.adm, "mockLog", { id: e, attempt_id: a, limit: 1 })).rows[0].id as number;
  const now = async () => taker(ok200(await W(T.adm, "mockGet", { id: e })), "가").m[0];
  const logs = async () => (await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${e}`)[0].n;
  await put("ed", 3, null); await put("ed", 7, 3);
  const l = await top(), undo = (u: string, log_id = l) => W(T[u], "mockRevert", { id: e, log_id });
  eq(ok200(await undo("ed")).value, 3);
  const n = await logs();
  const again = ok200(await undo("ed"), "답만 끊긴 뒤 다시 누름");
  eq([again.again, again.value, await now(), await logs()], [true, 3, 3, n], "이미 되돌려짐 — 점수도 기록도 그대로");
  eq(code(await undo("adm")), [409, "cell_conflict"], "다른 분이 되돌린 칸은 알린다");
  // 되돌린 뒤 다른 분이 같은 값으로 오간 칸 · 다른 값이 된 칸: 마지막 기록이 내 되돌리기가 아니면 거절
  await put("adm", 9, 3);
  eq(code(await undo("ed")), [409, "cell_conflict"], "그 뒤에 바뀐 칸은 덮지 않음"); eq(await now(), 9);
  await put("adm", 3, 9);
  eq(code(await undo("ed")), [409, "cell_conflict"], "값은 같아도 그 뒤에 다른 분이 고침");
  // 빈칸으로 되돌린 것도 같다
  await put("ed", "", 3); await put("ed", 5, null);
  const l2 = await top();
  eq(ok200(await undo("ed", l2)).value, null); eq([ok200(await undo("ed", l2)).again, await now()], [true, null]);
}});

Deno.test({ name: "동시 저장(틀): 응시자 넣기·고치기·빼기·커트라인 줄·칸·문항 지우기·옮기기·표 붙여넣기·되돌리기·시험 삭제", ...opts, fn: async () => {
  const e = ok200(await W(T.adm, "mockCreate", { school_year: 2046, round: 1, title: "동시" })).id as number;
  const its = (ok200(await W(T.adm, "mockItemAdd", { id: e, subject: "math", items: [1, 2, 3, 4].map((n) => ({ no: String(n), area: "대수", max: 10 })) })).items as J[]).map((x) => x.id as number);
  const g = () => get("adm", e);
  // 응시자 넣기: 같은 학생들을 둘이 같은 순간에 → 학생마다 응시 줄 하나
  await race(["mockTakerAdd"], { ok: 2, calls: [T.ed, T.ed2].map((t) => () => W(t, "mockTakerAdd", { id: e, student_ids: [S.가, S.나] })),
    check: async () => eq(((await g()).takers as J[]).map((t) => t.name).sort(), ["설가", "설나"], "학생마다 줄 하나") });
  // 응시 줄 고치기: 같은 ver 로 둘 → 하나 200, 하나 409
  await race(["mockTakerSave"], { rounds: 3, statuses: [200, 409], setup: async () => taker(await g(), "가") as J,
    calls: ["중1", "중2"].map((grade) => (t: J) => W(T.ed, "mockTakerSave", { id: e, attempt_id: t.id, ver: t.ver, grade })) });
  // 칸 저장 ↔ 응시 줄 빼기: 빼기가 먼저면 칸 저장은 404, 칸 저장이 먼저면 빼기가 그 점수까지 지움 — 남은 점수 줄 0
  await race(["mockTakerDelete", "mockCell"], { rounds: 4,
    setup: async () => {
      ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.다] }));
      return taker(await g(), "다").id as number;
    },
    calls: [(a) => W(T.ed, "mockTakerDelete", { id: e, attempt_id: a }), (a) => W(T.ed2, "mockCell", { id: e, attempt_id: a, item_id: its[0], value: 5, from: null })],
    check: async ([del, cell], a) => {
      eq(del.status, 200, "빼기는 늘 됨");
      ok([200, 404].includes(cell.status), `칸 저장 ${cell.status}`);
      eq((await sql`select count(*)::int as n from assess.item_scores where attempt_id = ${a}`)[0].n, 0, "뺀 줄의 점수 0");
    } });
  // 같은 줄 두 번 빼기 → 하나만 200, 다른 쪽은 없음(404)
  await race(["mockTakerDelete"], { rounds: 3, ok: 1,
    setup: async () => { ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.다] })); return taker(await g(), "다").id as number; },
    calls: [T.ed, T.ed2].map((t) => (a: number) => W(t, "mockTakerDelete", { id: e, attempt_id: a })),
    check: async (_, a) => eq((await sql`select count(*)::int as n from assess.attempt_log where attempt_id is null and field = 'taker_remove' and (before->>'id')::int = ${a}`)[0].n, 1, "빼기 기록 한 줄") });
  // 커트라인 줄 더하기: 같은 사람이 같은 client_key 로 둘(응답이 끊겨 다시 보냄) → 줄 하나. client_key 는 사람마다 따로라 같은 사람으로 보낸다
  await race(["mockCutoffAdd"], { rounds: 3, ok: 2,
    setup: async (i) => ({ i, n: ((await g()).cutoffs as J[]).length }),
    calls: [T.adm, T.adm].map((t) => ({ i }: { i: number }) => W(t, "mockCutoffAdd", { id: e, rows: [{ name: `동시줄${i}` }], client_key: `race${i}` })),
    check: async (_, { n }) => eq(((await g()).cutoffs as J[]).length, n + 1, "줄 하나만 더해짐") });
  // 커트라인 칸: 같은 from 으로 둘 → 하나만 쓰고 다른 쪽은 conflict, 남은 값 = 이긴 쪽
  const cut = ((await g()).cutoffs as J[])[0].id as number;
  await race(["mockCutoffCell"], { rounds: 4, ok: 2,
    setup: async (i) => ({ i, from: ((await g()).cutoffs as J[]).find((c) => c.id === cut)!.math ?? null }),
    calls: [1, 2].map((k) => ({ i, from }: { i: number; from: unknown }) => W(T[k === 1 ? "adm" : "adm2"], "mockCutoffCell", { id: e, cutoff_id: cut, field: "math", value: 10 * i + k, from })),
    check: async (rs) => {
      eq(rs.map((r) => r.json.conflict === true).sort(), [false, true], "하나만 씀");
      eq(((await g()).cutoffs as J[]).find((c) => c.id === cut)!.math, rs.find((r) => !r.json.conflict)!.json.cutoff.math, "남은 값 = 이긴 쪽");
    } });
  // 커트라인 줄 옮기기: 가운데 줄을 둘이 반대로 → 줄이 겹치거나 빠지지 않음(진 쪽은 409 order_changed)
  const ids = async () => ((await g()).cutoffs as J[]).map((c) => c.id as number);
  await race(["mockCutoffMove"], { rounds: 4, ok: [1, 2], setup: ids,
    calls: [["up", 0], ["down", 2]].map(([dir, o]) => (c: number[]) => W(T[dir === "up" ? "adm" : "adm2"], "mockCutoffMove", { id: e, cutoff_id: c[1], dir, over: c[o as number] })),
    check: async (rs, c) => {
      for (const r of rs) ok(r.status === 200 || r.json.code === "order_changed", `옮기기 ${r.status} ${r.json.code}`);
      eq([...await ids()].sort(), [...c].sort(), "줄이 겹치거나 빠지지 않음");
    } });
  // 커트라인 줄 두 번 지우기: 같은 줄 → 둘 다 200(이미 없으면 그대로), 줄은 하나만 줄어듦
  await race(["mockCutoffDelete"], { rounds: 3, ok: 2,
    setup: async (i) => { const r = ok200(await W(T.adm, "mockCutoffAdd", { id: e, rows: [{ name: `지울줄${i}` }] })); return { c: r.cutoffs.find((x: J) => x.name === `지울줄${i}`).id as number, n: (await ids()).length }; },
    calls: [T.adm, T.adm2].map((t) => ({ c }: { c: number; n: number }) => W(t, "mockCutoffDelete", { id: e, cutoff_id: c })),
    check: async (_, { n }) => eq((await ids()).length, n - 1, "한 줄만 줄어듦") });
  // 문항 옮기기: 같은 줄을 서로 반대로 → 순서 번호 겹침·빠짐 없음
  await race(["mockItemMove"], { rounds: 4, ok: [1, 2],
    calls: [["down", its[2]], ["up", its[0]]].map(([dir, over]) => () => W(T.adm, "mockItemMove", { id: e, item_id: its[1], dir, over })),
    check: async () => eq(((await g()).items.math as J[]).map((x) => x.id).sort(), [...its].sort(), "문항이 겹치거나 빠지지 않음") });
  // 표 붙여넣기: 같은 칸을 같은 from 으로 둘 → 하나 200, 하나 409(전부 아니면 없음)
  await race(["mockSetupPaste"], { rounds: 3, statuses: [200, 409],
    setup: async () => { const from = Number(((await g()).items.math as J[]).find((x) => x.id === its[3])!.max); return { from, vals: [4, 5, 6].filter((v) => v !== from) }; },
    calls: [0, 1].map((k) => ({ from, vals }: { from: number; vals: number[] }) => W(T[k ? "adm2" : "adm"], "mockSetupPaste", { id: e, cells: [{ table: "item", row_id: its[3], field: "max", value: vals[k], from }] })) });
  // 칸 저장 ↔ 문항 지우기(확인 없이): 점수가 먼저 들어가면 지우기는 409 has_scores, 지우기가 먼저면 칸 저장은 404 — 점수 있는 문항이 지워지지 않음
  ok200(await W(T.ed, "mockTakerAdd", { id: e, student_ids: [S.다] }));
  const 다 = taker(await g(), "다").id as number;
  await race(["mockItemDelete", "mockCell"], { rounds: 4, ok: 1,
    setup: async (i) => (ok200(await W(T.adm, "mockItemAdd", { id: e, subject: "math", items: [{ no: `${90 + i}`, area: "대수", max: 10 }] })).items as J[])[0].id as number,
    calls: [(it) => W(T.adm, "mockItemDelete", { id: e, item_id: it }), (it) => W(T.ed, "mockCell", { id: e, attempt_id: 다, item_id: it, value: 3, from: null })],
    check: async (_, it) => {
      const [{ n }] = await sql`select count(*)::int as n from assess.items where id = ${it}`;
      const [{ s }] = await sql`select count(*)::int as s from assess.item_scores where item_id = ${it}`;
      eq([n, s], n ? [1, 1] : [0, 0], "남은 문항에는 점수, 지운 문항에는 점수 없음");
    } });
  // 되돌리기 두 번: 같은 기록을 둘이 → 하나만 되돌림
  await race(["mockRevert"], { rounds: 3, ok: 1,
    setup: async (i) => {
      ok200(await W(T.ed, "mockCell", { id: e, attempt_id: 다, item_id: its[1], value: i + 1, from: null }));
      ok200(await W(T.ed, "mockCell", { id: e, attempt_id: 다, item_id: its[1], value: i + 5, from: i + 1 }));
      return ok200(await W(T.adm, "mockLog", { id: e, attempt_id: 다, limit: 1 })).rows[0].id as number;
    },
    calls: [T.adm, T.adm2].map((t) => (log: number) => W(t, "mockRevert", { id: e, log_id: log })),
    check: async (_, __, i) => {
      eq(taker(await g(), "다").m[((await g()).items.math as J[]).findIndex((x) => x.id === its[1])], i + 1, "한 번만 되돌림");
      ok200(await W(T.ed, "mockCell", { id: e, attempt_id: 다, item_id: its[1], value: "", from: i + 1 }));
    } });
  // 시험 삭제 ↔ 칸 저장: 지운 시험에 점수가 새로 들어가지 않음
  await race(["mockDelete", "mockCell"], { rounds: 3,
    setup: async (i) => {
      const x = ok200(await W(T.adm, "mockCreate", { school_year: 2046, round: 10 + i, title: "지울 시험" })).id as number;
      const it = (ok200(await W(T.adm, "mockItemAdd", { id: x, subject: "math", items: [{ no: "1", area: "대수", max: 10 }] })).items as J[])[0].id as number;
      const a = taker(ok200(await W(T.ed, "mockTakerAdd", { id: x, student_ids: [S.가] })), "가").id as number;
      return { x, it, a, ver: (await get("adm", x)).exam.ver };
    },
    calls: [({ x, ver }) => W(T.adm, "mockDelete", { id: x, ver }), ({ x, it, a }) => W(T.ed, "mockCell", { id: x, attempt_id: a, item_id: it, value: 7, from: null })],
    check: async ([del, cell], { x, a }) => {
      eq(del.status, 200, "지우기는 늘 됨");
      const [{ n }] = await sql`select count(*)::int as n from assess.item_scores where attempt_id = ${a}`;
      eq(n, cell.status === 200 ? 1 : 0, `칸 저장 ${cell.status} — 점수 줄 ${n}`);
      eq((await sql`select status from assess.assessments where id = ${x}`)[0].status, "deleted");
    } });
}});

Deno.test({ name: "과목 선생님(실전특강 학기에 이은 시험): 자기 과목 칸만 · 남의 과목이 섞인 붙여넣기는 통째로 거절 · 응시자 삭제 거절 · 관리·원장·담당 없는 계정·잇지 않은 시험은 그대로", ...opts, fn: async () => {
  const mk = async (round: number) => {
    const id = ok200(await W(T.adm, "mockCreate", { school_year: 2047, round, title: "과목 시험" })).id as number;
    const m = ok200(await W(T.adm, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "기하", max: 10 }] })).items.map((x: J) => x.id) as number[];
    const p = ok200(await W(T.adm, "mockItemAdd", { id, subject: "sci", items: [{ no: "1", area: "물리", max: 10 }, { no: "2", area: "생명과학", max: 10 }, { no: "3", area: "", max: 10 }] })).items.map((x: J) => x.id) as number[];
    const a = taker(ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: [S.가] })), "가").id as number;
    return { id, m, p, a };
  };
  const x = await mk(1), y = await mk(2); // x 만 학기에 잇는다
  // 실전특강: 과정 · 학기 · 과목 셋 · 반 하나, 선생님 셋(물리 · 생물 + 수학 분야 전부 · 맡은 칸이 없는 선생님)
  const [{ id: course }] = await sql`insert into class.courses (workspace_id, name) values ('weiz', '가상 과목과정') returning id::int as id`;
  const [{ id: term }] = await sql`insert into class.terms (course_id, name) values (${course}, '가상 학기') returning id::int as id`;
  const [{ id: term2 }] = await sql`insert into class.terms (course_id, name) values (${course}, '가상 다음 학기') returning id::int as id`;
  const [{ id: cls }] = await sql`insert into class.classes (course_id, name) values (${course}, '가상반') returning id::int as id`;
  const sub = async (name: string, cat: string) => (await sql`insert into class.subjects (course_id, name, category) values (${course}, ${name}, ${cat}) returning id::int as id`)[0].id as number;
  const phy = await sub("물 리", "과학"), bio = await sub("생물", "과학"), math = await sub("수학", "수학"), com = await sub("조합", "수학"); // '물 리' = 빈칸이 끼어도 같은 이름
  for (const [u, role] of [["phy", "editor"], ["bio", "editor"], ["com", "editor"], ["none", "editor"], ["next", "editor"], ["chief", "editor"], ["boss", "admin"]]) {
    await login(`mo-${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `mo-${u}@test.kr`, status: "approved", memberships: [{ workspace_id: "weiz", area: "scores_mock", role },
      ...(u === "chief" ? [{ workspace_id: "weiz", area: "class", role: "admin" }] : [])] }), u);
    T[`o_${u}`] = await login(`mo-${u}@test.kr`);
    ok200(await call({ action: "staffSave", token: T.owner, ws: "weiz", name: `가상과목${u}`, email: `mo-${u}@test.kr` }));
  }
  const staff = async (u: string) => (await sql`select id from org.staff where email = ${`mo-${u}@test.kr`}`)[0].id as string;
  const slot = async (t: number, sid: number, u: string, n: number) => {
    const [{ id }] = await sql`insert into class.slots (term_id, weekday, start_t, end_t) values (${t}, 6, ${`${10 + n}:00`}, ${`${11 + n}:00`}) returning id::int as id`;
    await sql`insert into class.slot_cells (slot_id, class_id, subject_id, staff_id) values (${id}, ${cls}, ${sid}, ${await staff(u)})`;
  };
  await slot(term, phy, "phy", 0); await slot(term, bio, "bio", 1); await slot(term, math, "bio", 2); await slot(term, com, "com", 3);
  await slot(term, phy, "chief", 4); await slot(term, phy, "boss", 5); await slot(term2, phy, "next", 6);
  const cell = (u: string, item: number, value: unknown, from: unknown = null, e = x) => W(T[`o_${u}`], "mockCell", { id: e.id, attempt_id: e.a, item_id: item, value, from });
  // 아직 잇지 않은 시험: 물리 선생님도 전부 고친다
  eq(ok200(await W(T.o_phy, "mockGet", { id: x.id })).own, undefined);
  ok200(await cell("phy", x.m[0], 1)); ok200(await cell("phy", x.m[0], "", 1));
  await sql`insert into class.term_mocks (term_id, no, assessment_id) values (${term}, 1, ${x.id})`;
  // 물리 선생님: 물리만
  eq(ok200(await W(T.o_phy, "mockGet", { id: x.id })).own, [{ name: "물 리", key: "sci" }]);
  const ch = ok200(await W(T.o_phy, "mockChanged", { id: x.id }));
  eq(ch.own, [{ name: "물 리", key: "sci" }], "처음 받기");
  eq(ok200(await W(T.o_phy, "mockChanged", { id: x.id, since: ch.at, ver: ch.exam.ver })).own, [{ name: "물 리", key: "sci" }], "바뀐 줄만 받기");
  ok200(await cell("phy", x.p[0], 7));
  for (const it of [x.m[0], x.m[1], x.p[1], x.p[2]]) eq(code(await cell("phy", it, 5)), [403, "not_mine"], "남의 과목 · 영역이 빈 문항");
  eq((await cell("phy", x.p[1], 5)).json.error, "맡은 과목(물 리) 칸만 고칠 수 있습니다. 2번(생명과학)은 그 과목 선생님이나 모의고사 관리 선생님께 요청하세요.");
  // 붙여넣기: 남의 과목 칸을 바꾸면 통째로 거절, 값이 같은 남의 칸이 섞인 것은 됨
  const paste = (cells: [number, unknown, unknown][]) => W(T.o_phy, "mockPaste", { id: x.id, cells: cells.map(([i, value, from]) => ({ attempt_id: x.a, item_id: i, value, from })) });
  eq(code(await paste([[x.p[0], 8, 7], [x.p[1], 3, null]])), [403, "not_mine"]);
  const g1 = ok200(await W(T.adm, "mockGet", { id: x.id }));
  eq([g1.takers[0].m, g1.takers[0].s, g1.own], [[null, null], [7, null, null], undefined], "아무것도 들어가지 않음 · 관리는 제한 없음");
  const p1 = ok200(await paste([[x.p[0], 8, 7], [x.p[1], "", null]]));
  eq([p1.changed, p1.own], [1, [{ name: "물 리", key: "sci" }]]);
  // 응시자: 넣기 · 학년은 그대로, 삭제는 못 함
  const ad = ok200(await W(T.o_phy, "mockTakerAdd", { id: x.id, student_ids: [S.나] }));
  eq([ad.takers.length, ad.own?.length], [2, 1]);
  eq(code(await W(T.o_phy, "mockTakerDelete", { id: x.id, attempt_id: x.a })), [403, "not_mine"]);
  eq((await sql`select count(*)::int as n from assess.item_scores where attempt_id = ${x.a}`)[0].n, 1, "점수 그대로");
  // 생물(= 생명과학) + 과목 이름이 '수학'이면 수학 전부
  ok200(await cell("bio", x.p[1], 4)); ok200(await cell("bio", x.m[0], 4)); ok200(await cell("bio", x.m[1], 4));
  eq(code(await cell("bio", x.p[0], 1, 8)), [403, "not_mine"]);
  // 맞는 영역이 없는 과목(조합): 고칠 칸이 없음
  for (const it of [...x.m, ...x.p]) eq(code(await cell("com", it, 1)), [403, "not_mine"], "조합 영역이 없는 시험");
  // 같은 과정의 다른 학기만 맡은 선생님도 자기 과목만(그 학년도 시험 전부 — 총괄 결정 12-29)
  eq(ok200(await W(T.o_next, "mockGet", { id: x.id })).own, [{ name: "물 리", key: "sci" }]);
  eq(code(await cell("next", x.p[2], 2)), [403, "not_mine"]);
  // 그대로: 담당이 없는 입력 계정 · 실전특강 관리 · 모의고사 관리 · 원장
  for (const u of ["none", "chief", "boss"]) {
    eq(ok200(await W(T[`o_${u}`], "mockGet", { id: x.id })).own, undefined, u);
    ok200(await cell(u, x.p[2], 2), u); ok200(await cell(u, x.p[2], "", 2), u);
  }
  ok200(await W(T.owner, "mockCell", { id: x.id, attempt_id: x.a, item_id: x.m[0], value: 9, from: 4 }));
  // 문항: 점수가 든 남의 과목 문항은 삭제도 영역 바꾸기도 못 함(응시자 삭제 · 배점 줄이기와 같은 규칙) — 길 다섯 모두
  const sheet = async () => { const g = ok200(await W(T.adm, "mockGet", { id: x.id })); return [g.items.math.map((i: J) => [i.no, i.area]), g.items.sci.map((i: J) => [i.no, i.area]), g.takers.map((t: J) => [t.m, t.s]), g.exam.ver]; };
  const was = await sheet(), g2 = ok200(await W(T.o_phy, "mockGet", { id: x.id }));
  const say = (no: string, area: string) => [403, "not_mine", `맡은 과목(물 리) 칸만 고칠 수 있습니다. ${no}번(${area}) 점수는 그 과목 선생님이나 모의고사 관리 선생님께 요청하세요.`];
  const said = (r: { status: number; json: J }) => [r.status, r.json.code, r.json.error];
  const del = (u: string, item: number, confirm = false) => W(T[`o_${u}`], "mockItemDelete", { id: x.id, item_id: item, confirm });
  const area = (u: string, item: number, value: string, from: string) => W(T[`o_${u}`], "mockItemCell", { id: x.id, item_id: item, field: "area", value, from });
  eq(said(await del("phy", x.m[0])), say("1", "대수"), "삭제 — 묻기 전에 거절");
  eq(said(await del("phy", x.p[1], true)), say("2", "생명과학"), "삭제 — 확인을 보내도 거절");
  eq(said(await area("phy", x.p[1], "물리", "생명과학")), say("2", "생명과학"), "영역 칸");
  eq(said(await W(T.o_phy, "mockSetupPaste", { id: x.id, cells: [{ table: "item", row_id: x.p[2], field: "area", value: "물리", from: "" }, { table: "item", row_id: x.p[1], field: "area", value: "물리", from: "생명과학" }] })), say("2", "생명과학"), "표 붙여넣기 — 통째로");
  const cf = { id: x.id, ver: g2.exam.ver, revs: g2.exam.revs, school_year: g2.exam.school_year, round: g2.exam.round, title: g2.exam.title, date: g2.exam.date, conv: g2.exam.conv, areas: g2.exam.areas, in_mock_total: g2.exam.in_mock_total, cutoffs: [] };
  const its = (key: string) => g2.items[key].map((i: J) => ({ id: i.id, no: i.no, area: i.area, max: i.max }));
  eq(said(await W(T.o_phy, "mockConfigSave", { ...cf, items: { math: its("math").slice(0, 1), sci: its("sci") } })), say("2", "기하"), "통째 저장에서 뺀 문항");
  eq(said(await W(T.o_phy, "mockConfigSave", { ...cf, items: { math: its("math"), sci: its("sci").map((i: J) => ({ ...i, area: "물리" })) } })), say("2", "생명과학"), "통째 저장에서 바꾼 영역");
  const names = g2.exam.areas.sci as string[], ren = (to: string) => names.map((n) => (n === "생명과학" ? to : n));
  eq(said(await W(T.o_phy, "mockExamCell", { id: x.id, field: "areas.sci", value: ren("가상영역"), from: names })), say("2", "생명과학"), "영역 이름 바꾸기");
  eq(await sheet(), was, "문항 · 점수 · 판이 모두 그대로");
  // 그대로 되는 것: 점수가 없는 문항 · 남의 문항의 번호 칸 · 자기 과목 문항(점수가 들어도) · 제한이 없는 계정
  ok200(await area("phy", x.p[2], "물리", "")); ok200(await area("phy", x.p[2], "", "물리"));
  ok200(await W(T.o_phy, "mockItemCell", { id: x.id, item_id: x.p[1], field: "no", value: "2-1", from: "2" }));
  const add = async (no: string, ar: string) => { const i = ok200(await W(T.adm, "mockItemAdd", { id: x.id, subject: "sci", items: [{ no, area: ar, max: 10 }] })).items[0].id as number; ok200(await W(T.owner, "mockCell", { id: x.id, attempt_id: x.a, item_id: i, value: 3, from: null })); return i; };
  const mine = await add("7", "물리"), oth = await add("8", "생명과학");
  eq(code(await del("phy", mine)), [409, "has_scores"], "자기 과목은 전처럼 묻는다");
  eq(ok200(await del("phy", mine, true)).deleted_scores, 1);
  for (const u of ["none", "chief", "boss"]) { ok200(await area(u, oth, "물리", "생명과학"), u); ok200(await area(u, oth, "생명과학", "물리"), u); }
  eq(ok200(await del("none", oth, true)).deleted_scores, 1);
  // 평가에 넣지 않은 회도 같은 학년도면 자기 과목만 · 학년도가 다른 시험은 과목 선생님도 그대로(삭제까지)
  eq(code(await cell("phy", y.m[0], 3, null, y)), [403, "not_mine"], "같은 학년도");
  await sql`update assess.assessments set school_year = school_year - 20 where id = ${y.id}`;
  ok200(await cell("phy", y.m[0], 3, null, y));
  ok200(await W(T.o_phy, "mockTakerDelete", { id: y.id, attempt_id: y.a }));
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
