// 관리(admin) 서버 보안·동시수정·로그 성능 시험 (SV1·SV2·SV3·SV5·SV6)
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const assert = (v: unknown, m?: string) => ok(v, m);
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8097);
Deno.env.set("SUPABASE_DB_URL", Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres");
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io,http://localhost:5173");

const jwks = serveJwks(JWKS_PORT);
const handle = watch((await import("../../supabase/functions/api/handler.ts")).handle);

const ORIGIN = "https://ai-aca.github.io";
type J = Record<string, unknown>;
async function call(body: Record<string, unknown>) {
  const res = await handle(new Request("http://x/api", {
    method: "POST",
    headers: { origin: ORIGIN, "x-forwarded-for": "1.1.1.1", "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}
const login = async (email: string, name?: string) =>
  await call({ action: "login", credential: await googleToken({ email, name }) });

const opts = { sanitizeOps: false, sanitizeResources: false };
let owner = "";
const C: Record<string, number> = {};

Deno.test({ name: "준비: 원장 로그인 및 기본 센터·사용자 생성", ...opts, fn: async () => {
  const r = await login("owner@test.kr", "원장");
  assert(r.json.ok && r.json.token);
  owner = r.json.token;
  const me = (await call({ action: "me", token: owner })).json;
  for (const c of me.centers) C[c.workspace_id + ":" + c.name] = c.id;
  eq((await call({ action: "userSave", token: owner, email: "t1@test.kr", name: "일선생", status: "approved", memberships: [] })).status, 200);
  eq((await call({ action: "userSave", token: owner, email: "t2@test.kr", name: "이선생", status: "approved", memberships: [] })).status, 200);
}});

Deno.test({ name: "SV1: userSave 잘못된 status 는 무음 approved 폴백 없이 400 거절", ...opts, fn: async () => {
  const badStatuses: unknown[] = [undefined, null, "", "   ", "admin", "active", "APPROVED", "abc", true, false, 0, 1, 1.5, [], {}];
  for (const st of badStatuses) {
    const body: J = { action: "userSave", token: owner, email: "nostatus@test.kr", name: "무상태", memberships: [] };
    if (st !== undefined) body.status = st;
    const r = await call(body);
    eq(r.status, 400, `status=${JSON.stringify(st)} → ${r.status} ${JSON.stringify(r.json)}`);
  }
  const list = (await call({ action: "userList", token: owner })).json.users as J[];
  eq(list.some((u) => u.email === "nostatus@test.kr"), false, "거절된 계정이 approved 로 생성되지 않음");

  // 허용 3값만 정상 저장
  for (const st of ["pending", "blocked", "approved"] as const) {
    const r = await call({ action: "userSave", token: owner, email: "okstatus@test.kr", name: "정상상태", status: st, memberships: [] });
    eq(r.status, 200, st);
    const u = ((await call({ action: "userList", token: owner })).json.users as J[]).find((x) => x.email === "okstatus@test.kr")!;
    eq(u.status, st);
  }
  eq((await call({ action: "userDelete", token: owner, email: "okstatus@test.kr" })).status, 200);
}});

Deno.test({ name: "SV1: 모든 관리 액션 경계·비정상 인자 → 400 이고 500 은 0", ...opts, fn: async () => {
  const badTypes: unknown[] = [true, false, [], {}, 1.5, "abc", 1e20, -1, 0, 2147483648, -2147483649, "1.5", ""];
  const badIds: unknown[] = [...badTypes, "not-a-uuid", "12345678-1234-1234-1234-12345678901z"];
  const checks: [string, J][] = [];

  // staffSave 비정상 UUID id → 400 (PG 22P02 500 차단)
  for (const id of badIds) checks.push([`staffSave.id=${JSON.stringify(id)}`, { action: "staffSave", token: owner, ws: "weiz", id, name: "강사" }]);
  // centerSave / schoolSave 비정상 id → 400
  for (const id of badIds) {
    checks.push([`centerSave.id=${JSON.stringify(id)}`, { action: "centerSave", token: owner, ws: "weiz", id, name: "센터경계" }]);
    checks.push([`schoolSave.id=${JSON.stringify(id)}`, { action: "schoolSave", token: owner, ws: "weiz", id, name: "학교경계", level: "고" }]);
  }
  // centerSave / schoolSave 비정상 sort → 400 (PG 22003 500 차단)
  for (const sort of [true, false, [], {}, 1.5, "abc", 1e20, 2147483648, -2147483649, 100001, -10001, "1.5", "1e5"]) {
    checks.push([`centerSave.sort=${JSON.stringify(sort)}`, { action: "centerSave", token: owner, ws: "weiz", name: "순서센터", sort }]);
    checks.push([`schoolSave.sort=${JSON.stringify(sort)}`, { action: "schoolSave", token: owner, ws: "weiz", name: "순서학교", level: "고", sort }]);
  }
  // center_id 비정상 값 → 400
  for (const cid of [true, false, [], {}, 1.5, "abc", 1e20, 0, -1, 2147483648]) {
    checks.push([`schoolSave.center_id=${JSON.stringify(cid)}`, { action: "schoolSave", token: owner, ws: "weiz", name: "센터학교", level: "중", center_id: cid }]);
    checks.push([`staffSave.center_id=${JSON.stringify(cid)}`, { action: "staffSave", token: owner, ws: "weiz", name: "센터강사", center_id: cid }]);
  }
  // 기타 비정상 타입: name·active·level·stamp·subjects·phone·memo·email
  for (const v of [true, false, [], {}, 123]) {
    checks.push([`centerSave.name=${JSON.stringify(v)}`, { action: "centerSave", token: owner, ws: "weiz", name: v }]);
    checks.push([`schoolSave.name=${JSON.stringify(v)}`, { action: "schoolSave", token: owner, ws: "weiz", name: v, level: "고" }]);
    checks.push([`staffSave.name=${JSON.stringify(v)}`, { action: "staffSave", token: owner, ws: "weiz", name: v }]);
    checks.push([`schoolSave.level=${JSON.stringify(v)}`, { action: "schoolSave", token: owner, ws: "weiz", name: "레벨학교", level: v }]);
    checks.push([`centerSave.stamp=${JSON.stringify(v)}`, { action: "centerSave", token: owner, ws: "weiz", name: "스탬프센터", stamp: v }]);
    checks.push([`staffSave.email=${JSON.stringify(v)}`, { action: "staffSave", token: owner, ws: "weiz", name: "메일강사", email: v }]);
    checks.push([`staffSave.phone=${JSON.stringify(v)}`, { action: "staffSave", token: owner, ws: "weiz", name: "폰강사", phone: v }]);
    checks.push([`staffSave.memo=${JSON.stringify(v)}`, { action: "staffSave", token: owner, ws: "weiz", name: "메모강사", memo: v }]);
    checks.push([`userSave.email=${JSON.stringify(v)}`, { action: "userSave", token: owner, email: v, status: "approved" }]);
    checks.push([`userSave.name=${JSON.stringify(v)}`, { action: "userSave", token: owner, email: "t1@test.kr", name: v, status: "approved" }]);
    checks.push([`userSave.stamp=${JSON.stringify(v)}`, { action: "userSave", token: owner, email: "t1@test.kr", status: "approved", stamp: v }]);
    checks.push([`userDelete.email=${JSON.stringify(v)}`, { action: "userDelete", token: owner, email: v }]);
    checks.push([`userDelete.stamp=${JSON.stringify(v)}`, { action: "userDelete", token: owner, email: "t1@test.kr", stamp: v }]);
  }
  for (const v of [1, "true", [], {}]) {
    checks.push([`centerSave.active=${JSON.stringify(v)}`, { action: "centerSave", token: owner, ws: "weiz", name: "활성센터", active: v }]);
    checks.push([`schoolSave.active=${JSON.stringify(v)}`, { action: "schoolSave", token: owner, ws: "weiz", name: "활성학교", level: "고", active: v }]);
    checks.push([`staffSave.active=${JSON.stringify(v)}`, { action: "staffSave", token: owner, ws: "weiz", name: "활성강사", active: v }]);
    checks.push([`userSave.is_owner=${JSON.stringify(v)}`, { action: "userSave", token: owner, email: "t1@test.kr", status: "approved", is_owner: v }]);
  }
  for (const s of [true, false, {}, "수학", 123, [123], [null], [true]]) {
    checks.push([`staffSave.subjects=${JSON.stringify(s)}`, { action: "staffSave", token: owner, ws: "weiz", name: "과목강사", subjects: s }]);
  }
  for (const ws of [true, false, [], ["weiz"], {}, 123, "unknown", ""]) {
    checks.push([`orgList.ws=${JSON.stringify(ws)}`, { action: "orgList", token: owner, ws }]);
  }
  // userSave memberships & center_ids 비정상 타입 (null 요소 TypeError 500·boolean 1 변환 방지)
  for (const m of [true, false, {}, "abc", 123, [null], [true], [[]], [{ workspace_id: 1, area: "students", role: "viewer" }],
    [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: true }],
    [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: [true] }],
    [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: [1.5] }],
    [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: ["abc"] }],
    [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: [1e20] }],
    [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: [0] }]]) {
    checks.push([`userSave.memberships=${JSON.stringify(m)}`, { action: "userSave", token: owner, email: "t1@test.kr", status: "approved", memberships: m }]);
  }
  // logList 비정상 인자
  for (const v of [true, false, [], {}, 1.5, "abc", 1e20, 0, -1, 2147483648, ""]) {
    checks.push([`logList.before_id=${JSON.stringify(v)}`, { action: "logList", token: owner, before_id: v }]);
    checks.push([`logList.limit=${JSON.stringify(v)}`, { action: "logList", token: owner, limit: v }]);
  }
  checks.push(["logList.limit=501", { action: "logList", token: owner, limit: 501 }]);
  for (const v of [true, false, [], ["weiz"], {}, 123, "badws"]) {
    checks.push([`logList.workspace_id=${JSON.stringify(v)}`, { action: "logList", token: owner, workspace_id: v }]);
  }
  for (const v of [true, false, [], {}, 123, "2026-13-01", "2026-02-29", "2026-00-10", "2026-1-5", "2026/12/01", "abc"]) {
    checks.push([`logList.from_date=${JSON.stringify(v)}`, { action: "logList", token: owner, from_date: v }]);
    checks.push([`logList.to_date=${JSON.stringify(v)}`, { action: "logList", token: owner, to_date: v }]);
  }
  for (const v of [true, false, {}, "abc", 123, [123], [null], Array.from({ length: 13 }, (_, i) => `t${i}`)]) {
    checks.push([`logList.terms=${JSON.stringify(v)}`, { action: "logList", token: owner, terms: v }]);
  }
  for (const v of [1, "false", [], {}]) {
    checks.push([`logList.with_actions=${JSON.stringify(v)}`, { action: "logList", token: owner, with_actions: v }]);
  }
  for (const v of [true, false, 1, [], {}]) {
    checks.push([`logList.q=${JSON.stringify(v)}`, { action: "logList", token: owner, q: v }]);
    checks.push([`logList.filter_action=${JSON.stringify(v)}`, { action: "logList", token: owner, filter_action: v }]);
  }

  for (const [label, body] of checks) {
    const r = await call(body);
    assert(r.status !== 500, `500 발생: ${label} → ${JSON.stringify(r.json)}`);
    eq(r.status, 400, `400 기대: ${label} → ${r.status} ${JSON.stringify(r.json)}`);
  }

  // 유효한 sort 경계값(-10000, 100000, "", 문자열 숫자) 정상 통과 확인
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "경계센터A", sort: -10000 })).status, 200);
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "경계센터B", sort: 100000 })).status, 200);
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "경계센터C", sort: "" })).status, 200);
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "경계센터D", sort: "42" })).status, 200);
}});

Deno.test({ name: "SV2: orgList stamp 및 centerSave·schoolSave·staffSave 동시 수정 보호(409) + 생략 호환(200)", ...opts, fn: async () => {
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "스탬프센터", sort: 1 })).status, 200);
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", name: "스탬프고", level: "고", center_id: C["weiz:송도"], sort: 1 })).status, 200);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "스탬프강사", subjects: ["수학"], memo: "초기" })).status, 200);

  const getOrg = async () => (await call({ action: "orgList", token: owner, ws: "weiz" })).json as { centers: J[]; schools: J[]; staff: J[] };
  const o0 = await getOrg();
  const c0 = o0.centers.find((x) => x.name === "스탬프센터")!;
  const s0 = o0.schools.find((x) => x.name === "스탬프고")!;
  const st0 = o0.staff.find((x) => x.name === "스탬프강사")!;
  for (const row of [c0, s0, st0]) {
    assert(typeof row.stamp === "string" && row.stamp.length === 24, "24자 hex stamp 포함");
  }

  // 1) 센터: 일치 200 → 옛 stamp 409 → 동시 저장 [200, 409] → stamp 생략 200 → 없는 id + stamp 409 / 생략 404
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", id: c0.id, name: "스탬프센터", sort: 2, active: true, stamp: c0.stamp })).status, 200);
  const cOld = await call({ action: "centerSave", token: owner, ws: "weiz", id: c0.id, name: "덮어쓰기센터", sort: 3, active: true, stamp: c0.stamp });
  eq([cOld.status, cOld.json.code], [409, "conflict"]);
  const c1 = (await getOrg()).centers.find((x) => x.id === c0.id)!;
  eq(c1.sort, 2, "옛 stamp 저장이 덮지 않음");
  assert(c1.stamp !== c0.stamp, "내용 변경 후 stamp 변경");
  // 센터 동시 수정 → 하나만 통과(같은 stamp 로 둘, 5회 — 매 회 지금 stamp 를 새로 읽고, 두 값 모두 지금 값과 다르게: 이미 그 값인 저장은 아무것도 안 바꾸므로 통과가 맞다)
  const stampOf = async (k: "centers" | "schools" | "staff", id: unknown) => ({ i: 0, stamp: (await getOrg())[k].find((x) => x.id === id)!.stamp as string });
  const fresh = (k: "centers" | "schools" | "staff", id: unknown) => async (i: number) => ({ ...(await stampOf(k, id)), i });
  await race(["centerSave"], { rounds: 5, setup: fresh("centers", c0.id), statuses: [200, 409],
    calls: [10, 11].map((sort) => ({ i, stamp }: { i: number; stamp: string }) => call({ action: "centerSave", token: owner, ws: "weiz", id: c0.id, name: "스탬프센터", sort: sort + 2 * i, active: true, stamp })) });
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", id: c0.id, name: "스탬프센터", sort: 5, active: true })).status, 200, "stamp 생략 호환");
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", id: 999999, name: "없는센터", stamp: c1.stamp })).status, 409);
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", id: 999999, name: "없는센터" })).status, 404);

  // 2) 학교: 일치 200 → 옛 stamp 409 → 동시 저장 [200, 409] → stamp 생략 200
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", id: s0.id, name: "스탬프고", level: "고", center_id: C["weiz:송도"], sort: 2, active: true, stamp: s0.stamp })).status, 200);
  const sOld = await call({ action: "schoolSave", token: owner, ws: "weiz", id: s0.id, name: "덮어쓰기고", level: "고", center_id: C["weiz:송도"], sort: 3, active: true, stamp: s0.stamp });
  eq([sOld.status, sOld.json.code], [409, "conflict"]);
  const s1 = (await getOrg()).schools.find((x) => x.id === s0.id)!;
  eq(s1.sort, 2);
  await race(["schoolSave"], { rounds: 5, setup: fresh("schools", s0.id), statuses: [200, 409],
    calls: [30, 31].map((sort) => ({ i, stamp }: { i: number; stamp: string }) => call({ action: "schoolSave", token: owner, ws: "weiz", id: s0.id, name: "스탬프고", level: "고", center_id: C["weiz:송도"], sort: sort + 2 * i, active: true, stamp })) });
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", id: s0.id, name: "스탬프고", level: "고", center_id: C["weiz:송도"], sort: 7, active: true })).status, 200, "stamp 생략 호환");
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", id: 999999, name: "없는학교", level: "고", stamp: s1.stamp })).status, 409);
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", id: 999999, name: "없는학교", level: "고" })).status, 404);
  // 낮음-1: 옛 stamp 는 상태 의존 검사(다른 작업공간 센터 400)보다 먼저 409 conflict 반환
  const sStaleCenter = await call({ action: "schoolSave", token: owner, ws: "weiz", id: s0.id, name: "스탬프고", level: "고", center_id: C["yonsei:세종"], sort: 2, active: true, stamp: s0.stamp });
  eq([sStaleCenter.status, sStaleCenter.json.code], [409, "conflict"], "schoolSave 옛 stamp > usableCenter 400");

  // 3) 강사: 일치 200 → 옛 stamp 409 → 동시 저장 [200, 409] → stamp 생략 200
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: st0.id, name: "스탬프강사", subjects: ["수학"], memo: "변경1", stamp: st0.stamp })).status, 200);
  const stOld = await call({ action: "staffSave", token: owner, ws: "weiz", id: st0.id, name: "스탬프강사", subjects: ["수학"], memo: "덮어쓰기", stamp: st0.stamp });
  eq([stOld.status, stOld.json.code], [409, "conflict"]);
  const st1 = (await getOrg()).staff.find((x) => x.id === st0.id)!;
  eq(st1.memo, "변경1");
  await race(["staffSave"], { rounds: 5, setup: fresh("staff", st0.id), statuses: [200, 409],
    calls: ["동시A", "동시B"].map((memo) => ({ i, stamp }: { i: number; stamp: string }) => call({ action: "staffSave", token: owner, ws: "weiz", id: st0.id, name: "스탬프강사", subjects: ["수학"], memo: memo + i, stamp })) });
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: st0.id, name: "스탬프강사", subjects: ["수학"], memo: "생략호환" })).status, 200, "stamp 생략 호환");
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: "00000000-0000-0000-0000-000000000000", name: "없는강사", stamp: st1.stamp })).status, 409);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: "00000000-0000-0000-0000-000000000000", name: "없는강사" })).status, 404);
  // 낮음-1: 옛 stamp 는 상태 의존 검사(미등록 이메일·타 작업공간 센터 400)보다 먼저 409 conflict 반환
  const stStaleUnreg = await call({ action: "staffSave", token: owner, ws: "weiz", id: st0.id, name: "스탬프강사", email: "nobody@test.kr", stamp: st0.stamp });
  eq([stStaleUnreg.status, stStaleUnreg.json.code], [409, "conflict"], "staffSave 옛 stamp > 미등록 이메일 400");
  const stStaleCenter = await call({ action: "staffSave", token: owner, ws: "weiz", id: st0.id, name: "스탬프강사", center_id: C["yonsei:세종"], stamp: st0.stamp });
  eq([stStaleCenter.status, stStaleCenter.json.code], [409, "conflict"], "staffSave 옛 stamp > usableCenter 400");
}});

Deno.test({ name: "학교 이름 바꾸기: 그 이름으로 적힌 학생이 있으면 한 번 묻고 함께 · 센터마다 따로 있는 같은 이름 학교는 그 센터 학생만 · 겹치면 막음 · 바뀐 내역", ...opts, fn: async () => {
  const [c1, c2] = Object.entries(C).filter(([k]) => k.startsWith("weiz:")).map(([, v]) => v), W = (action: string, b: J = {}) => call({ action, token: owner, ws: "weiz", ...b });
  const save = (b: J) => W("schoolSave", { level: "중", active: true, ...b }), one = async (name: string, c: number | null) => ((await W("orgList")).json.schools as J[]).find((x) => x.name === name && x.center_id === c)!;
  const kid = async (name: string, center_id: number, school_name: string, x: J = {}) => { const r = await W("studentSave", { name, center_id, school_name, ...x }); eq(r.status, 200, JSON.stringify(r.json)); return r.json.id as string; };
  const at = async (id: string) => (await W("studentGet", { id })).json.student as J;
  for (const c of [c1, c2]) eq((await save({ name: "가상따라중", center_id: c })).status, 200);
  const a = await kid("가상따라하나", c1, "가상따라중"), b = await kid("가상따라둘", c1, "가상따라중학교"), o = await kid("가상따라셋", c2, "가상따라중"), z = await kid("가상따라넷", c1, "가상따라중");
  eq((await W("studentArchive", { id: z, archived: true })).status, 200);
  const s1 = await one("가상따라중", c1), body = { id: s1.id, name: "가상새길중", center_id: c1, stamp: s1.stamp };
  const q = await save(body); eq([q.status, q.json.code], [409, "ask_records"]); eq(q.json.error, "학교가 '가상따라중'으로 적힌 학생이 3명 있습니다(명단에서 뺀 학생 1명 포함). 학교 이름을 바꾸면 이 학생들의 학교도 '가상새길중'으로 바뀝니다.");
  eq([(await one("가상따라중", c1)).id, (await at(a)).school_name], [s1.id, "가상따라중"], "묻는 동안은 아무것도 바뀌지 않음");
  const v0 = Number((await at(a)).ver); eq((await save({ ...body, with_records: true })).status, 200);
  eq([await one("가상따라중", c1), (await at(a)).school_name, (await at(b)).school_name, (await at(z)).school_name, (await at(o)).school_name], [undefined, "가상새길중", "가상새길중", "가상새길중", "가상따라중"]);
  eq((await at(a)).ver, v0 + 1, "열어 둔 고치기 창은 409 를 받음");
  const h = ((await W("studentGet", { id: a })).json.history as J[])[0]; eq([h.action, (h.detail as J).changes], ["학교 이름 함께 바꾸기", { 학교: ["가상따라중", "가상새길중"] }]);
  const l = ((await W("logList", { filter_action: "학교 저장", q: "가상새길중" })).json.rows as J[])[0]; eq([(l.detail as J).was, (l.detail as J).students], ["가상따라중", 3]);
  // 묻지 않는 것: 이름이 그대로 · 적힌 학생이 없음
  const s2 = await one("가상새길중", c1); eq((await save({ id: s2.id, name: "가상새길중", center_id: c1, sort: 5 })).status, 200);
  eq((await save({ name: "가상빈길중", center_id: c1 })).status, 200); eq((await save({ id: (await one("가상빈길중", c1)).id, name: "가상빈새중", center_id: c1 })).status, 200);
  // 바꾸면 이름 · 센터 · 학교가 같은 학생이 둘이 될 때는 막고 아무것도 바꾸지 않음
  const w = await kid("가상따라하나", c1, "가상저쪽중"); const no = await save({ id: s2.id, name: "가상저쪽중", center_id: c1, with_records: true }); eq([no.status, no.json.code, /가상따라하나/.test(no.json.error)], [409, "same_student", true]);
  eq([(await one("가상새길중", c1)).id, (await at(a)).school_name], [s2.id, "가상새길중"]);
  for (const id of [a, b, o, w]) await W("studentArchive", { id, archived: true });
}});

Deno.test({ name: "SV2-2: 센터를 정하지 않은 학교끼리도 같은 이름은 하나만(틀60) · 센터가 있으면 전처럼 · 있던 겹친 줄은 정리할 수 있음", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const cid = Object.entries(C).find(([k]) => k.startsWith("weiz:"))![1];
  const save = (b: J, ws = "weiz") => call({ action: "schoolSave", token: owner, ws, level: "중", active: true, ...b });
  const rows = async (name: string, ws = "weiz") => await db`select id::int as id, center_id::int as c, active from org.schools where workspace_id = ${ws} and name = ${name} order by id` as unknown as { id: number; c: number | null; active: boolean }[];
  try {
    for (const ws of ["weiz", "yonsei"]) {
      eq((await save({ name: "가상겹침중" }, ws)).status, 200);
      const no = await save({ name: "가상겹침중" }, ws);
      eq([no.status, /센터를 정하지 않은 학교 가운데 같은 이름/.test(no.json.error)], [400, true], ws);
      eq((await rows("가상겹침중", ws)).length, 1, `${ws}: 한 줄만`);
    }
    // 동시에 넣어도 하나만
    eq((await Promise.all([1, 2, 3].map(() => save({ name: "가상동시중" })))).map((r) => r.status).sort(), [200, 400, 400]);
    // 원래 되던 길: 센터가 있으면 같은 이름이라도 따로 넣고, 같은 센터끼리는 전처럼 거절
    eq((await save({ name: "가상겹침중", center_id: cid })).status, 200);
    eq((await save({ name: "가상겹침중", center_id: cid })).status, 400);
    const [none, mine] = await rows("가상겹침중");
    // 이름을 바꾸거나 센터를 비워 겹치게 하는 것도 막고, 자기 줄을 그대로 저장하는 것은 됨
    eq((await save({ id: mine.id, name: "가상겹침중", center_id: null })).status, 400, "센터를 비워 겹침");
    eq((await save({ name: "가상다른중" })).status, 200);
    eq((await save({ id: (await rows("가상다른중"))[0].id, name: "가상겹침중" })).status, 400, "이름을 바꿔 겹침");
    eq((await save({ id: none.id, name: "가상겹침중", sort: 3 })).status, 200, "자기 줄 저장");
    // 고치기 전에 이미 둘이 된 줄: 사용 안 함으로 정리할 수 있음
    const [old] = await db`insert into org.schools (workspace_id, name, level) values ('weiz', '가상겹침중', '중') returning id::int as id`;
    eq((await save({ id: old.id, name: "가상겹침중", active: false })).status, 200, "있던 겹친 줄 정리");
    eq((await rows("가상겹침중")).find((x) => x.id === old.id)!.active, false);
  } finally {
    await db`delete from org.schools where name in ('가상겹침중', '가상동시중', '가상다른중')`;
    await db.end();
  }
}});

Deno.test({ name: "SV3: logList 같은 시각 커서 넘기기(누락·중복 0)·필터 조합·terms 1회 검색·with_actions", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  try {
    // 격리된 테스트 날짜(2025-03-10 KST)에 같은 시각 7건 + 경계 앞뒤 2건 + 역순 시각 1건 삽입
    const inserted: number[] = [];
    const ins = async (at: string, ws: string | null, action: string, detail: J, email = "owner@test.kr") => {
      const [r] = await db`insert into core.audit_log (at, email, workspace_id, action, detail)
                           values (${at}::timestamptz, ${email}, ${ws}, ${action}, ${db.json(detail as never)}) returning id::int as id`;
      inserted.push(r.id);
      return r.id as number;
    };
    const idBeforeDay = await ins("2025-03-09 23:59:59+09", "weiz", "시험기록", { tag: "전날" });
    const sameIds: number[] = [];
    for (let i = 1; i <= 7; i++) {
      sameIds.push(await ins("2025-03-10 12:00:00.123456+09", i % 2 === 0 ? "yonsei" : "weiz", "시험기록",
        i === 2 ? { questions: 25, seq: i } : i === 5 ? { n: 10, center_id: C["weiz:송도"], seq: i } : { note: `동일시각${i}`, seq: i }));
    }
    // id 는 더 크지만 시각은 1초 이른 행(동시 트랜잭션 역순 커밋 상황)
    const idOutOfOrder = await ins("2025-03-10 11:59:59+09", "weiz", "시험기록", { note: "역순시각" });
    const idAfterDay = await ins("2025-03-11 00:00:00+09", "weiz", "시험기록", { tag: "다음날" });

    // 1) 같은 시각 7건 + 역순 1건 = 총 8건을 limit=3 으로 커서 넘기기 → 누락 0, 중복 0, (at desc, id desc) 순서 완벽 일치
    const expectedOrder = [...sameIds.slice().reverse(), idOutOfOrder];
    const collected: number[] = [];
    let beforeId: number | undefined = undefined;
    let pages = 0;
    while (true) {
      pages++;
      const body: J = { action: "logList", token: owner, filter_action: "시험기록", from_date: "2025-03-10", to_date: "2025-03-10", limit: 3, with_actions: false };
      if (beforeId !== undefined) body.before_id = beforeId;
      const r = await call(body);
      eq(r.status, 200);
      eq(r.json.actions, [], "with_actions: false 면 actions 빈 배열");
      const rows = r.json.rows as { id: number }[];
      for (const row of rows) collected.push(row.id);
      if (!r.json.has_more) break;
      assert(rows.length === 3, "has_more=true 이면 요청 개수만큼 반환");
      beforeId = rows[rows.length - 1].id;
      assert(pages < 10, "무한 루프 방지");
    }
    eq(collected, expectedOrder, "같은 시각·역순 시각 모두 누락 0·중복 0");
    eq(pages, 3, "8건을 3개씩 → 3페이지");
    assert(!collected.includes(idBeforeDay) && !collected.includes(idAfterDay), "KST 날짜 경계 정확");

    // 2) workspace_id 필터 조합
    const wOnly = await call({ action: "logList", token: owner, filter_action: "시험기록", workspace_id: "weiz", from_date: "2025-03-10", to_date: "2025-03-10" });
    eq(wOnly.status, 200);
    eq((wOnly.json.rows as J[]).length, 5, "weiz 5건(홀수 4 + 역순 1)");
    assert((wOnly.json.rows as J[]).every((x) => x.workspace_id === "weiz"));
    const yOnly = await call({ action: "logList", token: owner, filter_action: "시험기록", workspace_id: "yonsei", from_date: "2025-03-10", to_date: "2025-03-10" });
    eq((yOnly.json.rows as J[]).length, 3, "yonsei 3건(짝수 3)");

    // 3) terms 1회 OR 검색 (한국어 매핑 시나리오: "문항 수" → '"questions":' OR '"n":' OR '역순시각')
    const tRes = await call({
      action: "logList", token: owner, filter_action: "시험기록", from_date: "2025-03-10", to_date: "2025-03-10",
      terms: ['"questions":', `"center_id": ${C["weiz:송도"]}`, "역순시각"],
      with_actions: false,
    });
    eq(tRes.status, 200);
    const tIds = (tRes.json.rows as { id: number }[]).map((x) => x.id).sort((a, b) => a - b);
    eq(tIds, [sameIds[1], sameIds[4], idOutOfOrder].sort((a, b) => a - b), "terms 3개 OR 1회 검색 일치");

    // terms 최대 12개 허용 확인
    const t12 = await call({ action: "logList", token: owner, terms: Array.from({ length: 12 }, (_, i) => `없는검색어${i}`), with_actions: false });
    eq(t12.status, 200);
    eq(t12.json.rows.length, 0);

    // 4) 기본 호출 하위 호환 ({} / { q, filter_action }) + with_actions 기본 true
    const def = await call({ action: "logList", token: owner });
    eq(def.status, 200);
    assert(Array.isArray(def.json.rows) && Array.isArray(def.json.actions) && def.json.actions.includes("시험기록"));
    eq(typeof def.json.has_more, "boolean");

    // before_id 만 주면 기본 limit 100 적용 확인(105건 삽입해 확인)
    const manyIds: number[] = [];
    for (let i = 0; i < 105; i++) {
      manyIds.push(await ins("2025-02-01 10:00:00+09", "weiz", "대량기록", { idx: i }));
    }
    const p100 = await call({ action: "logList", token: owner, filter_action: "대량기록", before_id: manyIds[manyIds.length - 1] + 1, with_actions: false });
    eq(p100.status, 200);
    eq(p100.json.rows.length, 100, "before_id 전달·limit 미전달 시 기본 100건");
    eq(p100.json.has_more, true);

    // limit·before_id 모두 미전달 시 105건 모두(최대 500) 반환 — 기존 화면 호환
    const pAll = await call({ action: "logList", token: owner, filter_action: "대량기록", with_actions: false });
    eq(pAll.status, 200);
    eq(pAll.json.rows.length, 105, "기존 호출 호환: 500까지 유지");
    eq(pAll.json.has_more, false);
  } finally {
    await db.end();
  }
}});

Deno.test({ name: "SV5: org.staff 같은 작업공간 이메일 중복 연결 방지 · 자기 수정·비우기·타 작업공간 허용", ...opts, fn: async () => {
  // weiz 강사 A 에 t1@test.kr 연결
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "중복강사A", email: "t1@test.kr" })).status, 200);

  // 같은 작업공간 새 강사에 같은 이메일 → 400 + 연결된 강사 이름 안내
  const dupNew = await call({ action: "staffSave", token: owner, ws: "weiz", name: "중복강사B", email: "t1@test.kr" });
  eq(dupNew.status, 400);
  assert(String(dupNew.json.error).includes("중복강사A"), JSON.stringify(dupNew.json));

  // 같은 작업공간 다른 기존 강사에 같은 이메일 수정 → 400
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "중복강사B" })).status, 200);
  const wStaff = (await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff as J[];
  const stA = wStaff.find((x) => x.name === "중복강사A")!;
  const stB = wStaff.find((x) => x.name === "중복강사B")!;
  const dupEdit = await call({ action: "staffSave", token: owner, ws: "weiz", id: stB.id, name: "중복강사B", email: "t1@test.kr" });
  eq(dupEdit.status, 400);
  assert(String(dupEdit.json.error).includes("중복강사A"), JSON.stringify(dupEdit.json));

  // 자기 자신 수정(같은 이메일 유지) → 200
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: stA.id, name: "중복강사A", email: "t1@test.kr", memo: "본인수정" })).status, 200);

  // 다른 작업공간(yonsei)에서는 같은 이메일 연결 허용 → 200
  eq((await call({ action: "staffSave", token: owner, ws: "yonsei", name: "B중복강사", email: "t1@test.kr" })).status, 200);

  // 이메일 비우기 → 200, 비운 뒤 다른 강사에 연결 → 200
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: stA.id, name: "중복강사A", email: "" })).status, 200);
  const stAAfter = ((await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff as J[]).find((x) => x.id === stA.id)!;
  eq(stAAfter.email, null, "이메일 비우기 반영");
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: stB.id, name: "중복강사B", email: "t1@test.kr" })).status, 200, "해제 후 다른 강사 연결 허용");

  // 동시 중복 연결 경합 → 하나만 200, 하나는 400
  await race(["staffSave"], { statuses: [200, 400], calls: ["경합강사1", "경합강사2"].map((name) => () => call({ action: "staffSave", token: owner, ws: "weiz", name, email: "t2@test.kr" })) });

  // 낮음-1: 옛 stamp + SV5 중복 이메일 → 400 대신 409 conflict 우선
  const stBNow = ((await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff as J[]).find((x) => x.id === stB.id)!;
  const stStaleDup = await call({ action: "staffSave", token: owner, ws: "weiz", id: stB.id, name: "중복강사B", email: "t2@test.kr", stamp: stB.stamp });
  assert(stBNow.stamp !== stB.stamp);
  eq([stStaleDup.status, stStaleDup.json.code], [409, "conflict"], "staffSave 옛 stamp > SV5 중복 이메일 400");

  // staffSave × userDelete 동시 경합 10회: 교착·500 오류 0건
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "교착확인강사" })).status, 200);
  const dlStaff = ((await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff as J[]).find((x) => x.name === "교착확인강사")!;
  await race(["staffSave", "userDelete"], {
    rounds: 10,
    setup: async (i) => {
      const em = `race-del-${i}@test.kr`;
      eq((await call({ action: "userSave", token: owner, email: em, name: `경합계정${i}`, status: "approved", memberships: [] })).status, 200);
      return em;
    },
    calls: [(em) => call({ action: "staffSave", token: owner, ws: "weiz", id: dlStaff.id, name: "교착확인강사", email: em }), (em) => call({ action: "userDelete", token: owner, email: em })],
    check: ([rSave, rDel]) => assert([200, 400].includes(rSave.status) && rDel.status === 200),
  });
}});

Deno.test({ name: "SV6: 마지막 승인 원장은 어떤 경로로도 0명이 되지 않음(해제·차단·대기·삭제 모두 차단)", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const admin = (await import("../../supabase/functions/api/areas/admin/actions.ts")).default;
  const userSave = admin.find((a) => a.name === "userSave")!;
  const userDelete = admin.find((a) => a.name === "userDelete")!;
  const { db: appDb } = await import("../../supabase/functions/api/lib/db.ts");
  try {
    // 승인되지 않은 원장(차단 상태)이 있어도 '승인된 원장'은 owner@test.kr 1명뿐이어야 함
    eq((await call({ action: "userSave", token: owner, email: "blkowner@test.kr", name: "차단원장", status: "blocked", is_owner: true, memberships: [] })).status, 200);

    // 1) HTTP 경로(자기 자신 보호)
    for (const patch of [
      { status: "approved", is_owner: false },
      { status: "blocked", is_owner: true },
      { status: "pending", is_owner: true },
    ]) {
      eq((await call({ action: "userSave", token: owner, email: "owner@test.kr", ...patch })).status, 400);
    }
    eq((await call({ action: "userDelete", token: owner, email: "owner@test.kr" })).status, 400);

    // 2) 자기 보호 우회 경로(직접 run 호출): 원장 해제 · 차단 · 대기 · 삭제 모두 마지막 승인 원장 조건에 막혀야 함
    const ghost = { email: "ghost@test.kr", name: "", is_owner: true };
    const cases: [string, () => Promise<void>][] = [
      ["원장 해제", async () => {
        await appDb(async (tx) => {
          await userSave.run({ tx, body: { email: "owner@test.kr", status: "approved", is_owner: false }, ctx: { ip: "", ua: "" }, me: ghost, ws: "", access: null });
          throw new Error("막히지 않음");
        });
      }],
      ["원장 차단", async () => {
        await appDb(async (tx) => {
          await userSave.run({ tx, body: { email: "owner@test.kr", status: "blocked", is_owner: true }, ctx: { ip: "", ua: "" }, me: ghost, ws: "", access: null });
          throw new Error("막히지 않음");
        });
      }],
      ["원장 대기 전환", async () => {
        await appDb(async (tx) => {
          await userSave.run({ tx, body: { email: "owner@test.kr", status: "pending", is_owner: true }, ctx: { ip: "", ua: "" }, me: ghost, ws: "", access: null });
          throw new Error("막히지 않음");
        });
      }],
      ["마지막 원장 삭제", async () => {
        await appDb(async (tx) => {
          await userDelete.run({ tx, body: { email: "owner@test.kr" }, ctx: { ip: "", ua: "" }, me: ghost, ws: "", access: null });
          throw new Error("막히지 않음");
        });
      }],
    ];
    for (const [label, fn] of cases) {
      let err: unknown = null;
      try { await fn(); } catch (e) { err = e; }
      assert(err && String((err as Error).message).includes("원장 계정이 최소 1개"), `${label}: ${String(err)}`);
    }
    const [cur] = await db`select is_owner, status from core.users where email = 'owner@test.kr'`;
    eq(cur, { is_owner: true, status: "approved" });

    // 3) 승인 원장이 2명일 때는 다른 승인 원장을 차단/대기/해제/삭제 가능 → 남은 1명은 다시 차단 불가
    eq((await call({ action: "userSave", token: owner, email: "o2@test.kr", name: "둘째원장", status: "approved", is_owner: true, memberships: [] })).status, 200);
    eq((await call({ action: "userSave", token: owner, email: "o2@test.kr", name: "둘째원장", status: "blocked", is_owner: true, memberships: [] })).status, 200);
    eq((await call({ action: "userDelete", token: owner, email: "o2@test.kr" })).status, 200);
    eq((await call({ action: "userDelete", token: owner, email: "blkowner@test.kr" })).status, 200);
  } finally {
    await db.end();
  }
}});

Deno.test({ name: "SV6 동시 경합: 승인 원장 2명 상호 해제·차단·대기·삭제 각 5회 Write Skew·교착 0건", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const ensureTwoOwners = async () => {
    await db`insert into core.users (email, name, is_owner, status) values ('owner@test.kr', '원장', true, 'approved'), ('o2@test.kr', '둘째원장', true, 'approved')
             on conflict (email) do update set is_owner = true, status = 'approved'`;
    const t1 = (await login("owner@test.kr", "원장")).json.token as string;
    const t2 = (await login("o2@test.kr", "둘째원장")).json.token as string;
    assert(t1 && t2, "두 원장 로그인");
    return [t1, t2] as const;
  };
  const scenarios: [string, (tok: string, target: string) => Promise<{ status: number; json: J }>][] = [
    ["상호 원장 해제", (tok, target) => call({ action: "userSave", token: tok, email: target, status: "approved", is_owner: false, memberships: [] })],
    ["상호 차단", (tok, target) => call({ action: "userSave", token: tok, email: target, status: "blocked", is_owner: true, memberships: [] })],
    ["상호 승인 대기", (tok, target) => call({ action: "userSave", token: tok, email: target, status: "pending", is_owner: true, memberships: [] })],
    ["상호 삭제", (tok, target) => call({ action: "userDelete", token: tok, email: target })],
  ];
  try {
    for (const [label, op] of scenarios) {
      // 동작 이름은 시나리오마다 다름(userSave 또는 userDelete) — 위에서 두 동작 모두 race([...]) 로 선언됨
      // 상호 차단·상호 승인 대기: 먼저 끝난 저장이 상대를 승인 밖으로 바꾸며 그 세션을 지우므로, 늦게 출발한 쪽의 401 no_session(로그인 확인에서 막힘)도 의도된 답
      const dropsSession = label === "상호 차단" || label === "상호 승인 대기";
      // 상호 원장 해제: 이긴 쪽이 먼저 상대의 원장을 풀면 늦게 출발한 쪽은 권한 확인(원장 계정만)에서 403 forbidden 으로 막힌다 — 이것도 의도된 답
      const dropsOwner = label === "상호 원장 해제";
      await race([label === "상호 삭제" ? "userDelete" : "userSave"], {
        rounds: 5, setup: ensureTwoOwners,
        // 둘 다 200 이 되는 일은 없다: 하나만 성공. 진 쪽은 400(마지막 원장 지킴), 위 두 시나리오만 401 no_session, 원장 해제만 403 forbidden 도 받음(그 밖의 답은 실패)
        ...(dropsSession || dropsOwner ? { ok: 1 } : { statuses: [200, 400] }),
        calls: [([t1]) => op(t1, "o2@test.kr"), ([, t2]) => op(t2, "owner@test.kr")],
        check: async (rs) => {
          if (dropsSession) {
            const lost = rs.find((r) => r.status !== 200)!;
            assert(lost.status === 400 || (lost.status === 401 && lost.json?.code === "no_session"),
              `${label}: 진 쪽 응답 ${lost.status}/${lost.json?.code ?? ""} — 400 또는 401 no_session 만 받음`);
          }
          if (dropsOwner) {
            const won = rs.findIndex((r) => r.status === 200), lost = rs[1 - won];
            assert(lost.status === 400 || (lost.status === 403 && lost.json?.code === "forbidden"),
              `${label}: 진 쪽 응답 ${lost.status}/${lost.json?.code ?? ""} — 400 또는 403 forbidden 만 받음`);
            // 이긴 쪽 계정은 그대로 승인 원장(진 쪽의 해제가 적용되지 않음) · 진 쪽 계정은 원장이 풀림
            const own = await db`select email, is_owner and status = 'approved' as y from core.users where email in ('owner@test.kr', 'o2@test.kr')`;
            const is = (email: string) => own.find((u) => u.email === email)?.y === true;
            const [winner, loser] = won === 0 ? ["owner@test.kr", "o2@test.kr"] : ["o2@test.kr", "owner@test.kr"];
            assert(is(winner) && !is(loser), `${label}: 이긴 쪽 원장 ${is(winner)} · 진 쪽 원장 ${is(loser)}`);
          }
          const [{ n }] = await db`select count(*)::int as n from core.users where is_owner and status = 'approved'`;
          assert(n >= 1, `${label}: 남은 승인 원장 ${n}명`);
        },
      });
    }
    // 정리: owner@test.kr 복원 및 o2@test.kr 삭제
    await db`insert into core.users (email, name, is_owner, status) values ('owner@test.kr', '원장', true, 'approved')
             on conflict (email) do update set is_owner = true, status = 'approved'`;
    await db`delete from core.users where email = 'o2@test.kr'`;
    owner = (await login("owner@test.kr", "원장")).json.token as string;
  } finally {
    await db.end();
  }
}});

// 영역 열기·닫기(areas/admin/areas.ts): 원장만 · 닫으면 원장 아닌 계정은 그 영역 동작이 막힘 · 권한 줄은 남아 다시 열면 그대로 · 낡은 값 409 · 동시 두 번 → 하나만
Deno.test({ name: "영역 열기·닫기: 원장만 · 닫으면 막힘 · 다시 열면 그대로 · 동시 누름 하나만", ...opts, fn: async () => {
  const set = (ready: boolean, from: boolean, tk = owner) => call({ action: "areaReadySet", token: tk, workspace_id: "weiz", area: "students", ready, from });
  eq((await call({ action: "userSave", token: owner, email: "ar1@test.kr", name: "영역선생", status: "approved",
    memberships: [{ workspace_id: "weiz", area: "students", role: "viewer", center_ids: null }] })).status, 200);
  const t = (await login("ar1@test.kr", "영역선생")).json.token as string;
  eq((await call({ action: "areaList", token: t })).status, 403, "원장 아닌 계정은 목록도 못 받음");
  eq((await set(false, true, t)).status, 403, "원장 아닌 계정은 못 바꿈");
  const list = (await call({ action: "areaList", token: owner })).json;
  const row = (list.areas as J[]).find((a) => a.workspace_id === "weiz" && a.area === "students")!;
  eq(row.ready, true);
  assert((row.members as number) >= 1, "가려질 계정 수에 영역선생이 들어감");
  try {
    eq((await call({ action: "studentList", token: t, ws: "weiz" })).status, 200);
    eq((await set(false, true)).json.changed, true);
    eq((await call({ action: "studentList", token: t, ws: "weiz" })).status, 403, "닫으면 같은 토큰으로 바로 막힘");
    eq((await call({ action: "studentList", token: owner, ws: "weiz" })).status, 200, "원장은 서버 동작이 막히지 않음(관리 화면에서 다시 열 수 있게)");
    eq((await set(false, true)).status, 409, "낡은 값(다른 창이 이미 닫음) 409");
    eq((await set(true, false)).json.changed, true);
    eq((await call({ action: "studentList", token: t, ws: "weiz" })).status, 200, "다시 열면 권한 그대로");
    const logs = (await call({ action: "logList", token: owner, terms: ["영역선생"], filter_action: "영역 닫기" })).json;
    assert(Array.isArray(logs.rows), "기록 목록");
    const all = (await call({ action: "logList", token: owner, filter_action: "영역 닫기" })).json.rows as J[];
    assert(all.some((r) => r.area === "students" && r.workspace_id === "weiz"), "영역 닫기 기록");
    // 같은 지금 값으로 두 창이 동시에 닫기 → 하나만 바뀌고 다른 하나는 409(뒤집혀 다시 열리지 않음)
    await race(["areaReadySet"], { rounds: 3, statuses: [200, 409],
      setup: async (i) => { if ((await call({ action: "areaList", token: owner })).json.areas.find((a: J) => a.workspace_id === "weiz" && a.area === "students").ready === false) await set(true, false); return i; },
      calls: [() => set(false, true), () => set(false, true)],
      check: async () => {
        const r = (await call({ action: "areaList", token: owner })).json.areas.find((a: J) => a.workspace_id === "weiz" && a.area === "students");
        eq(r.ready, false, "동시 닫기 뒤 닫힌 채");
      } });
  } finally {
    const r = (await call({ action: "areaList", token: owner })).json.areas.find((a: J) => a.workspace_id === "weiz" && a.area === "students");
    if (r.ready === false) eq((await set(true, false)).status, 200, "다시 열어 둠");
  }
}});

Deno.test({ name: "변경 기록: 옛 이름으로 저장된 동작은 지금 이름으로 보이고 거르며, 표에 없는 이름은 저장된 그대로(DB 값은 그대로)", ...opts, fn: async () => {
  const { ACTION_ALIAS, actionName, actionNames } = await import("../../supabase/functions/api/lib/action_names.ts");
  // 지금 이름이 다시 옛 이름이면 두 번 바꿔야 하는 이름이 생긴다 · 종류 거르기 칸은 30자까지
  for (const now of Object.values(ACTION_ALIAS)) assert(!Object.hasOwn(ACTION_ALIAS, now) && now.length <= 30, now);
  eq([actionName("가상 새 동작"), actionName("constructor"), actionNames("가상 새 동작")], ["가상 새 동작", "constructor", ["가상 새 동작"]], "표에 없으면 그대로");
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const olds = ["실전특강 평가 회차 지우기", "모의고사 회차 지우기", "모의고사 회차 삭제", "brandSave", "가상 새 동작"];
  try {
    for (const [i, a] of olds.entries()) await db`insert into core.audit_log (at, email, workspace_id, action, detail)
      values (${`2025-04-10 12:00:0${i}+09`}::timestamptz, 'owner@test.kr', 'weiz', ${a}, '{"tag":"이름시험"}'::jsonb)`;
    const day = { action: "logList", token: owner, from_date: "2025-04-10", to_date: "2025-04-10" };
    const names = async (more: J = {}) => { const r = await call({ ...day, ...more }); eq(r.status, 200); return r.json.rows.map((x: J) => x.action); };
    eq(await names(), ["가상 새 동작", "로고 올리기", "모의고사 회차 삭제", "모의고사 회차 삭제", "모의고사 회차 삭제"]);
    eq((await names({ filter_action: "모의고사 회차 삭제" })).length, 3, "지금 이름 하나로 걸러도 옛 이름 줄이 다 나옴");
    const { actions } = (await call(day)).json;
    assert(actions.includes("가상 새 동작") && actions.includes("로고 올리기") && !actions.some((a: string) => Object.hasOwn(ACTION_ALIAS, a)), "종류 목록에 옛 이름이 없음");
    eq((await db`select action from core.audit_log where detail->>'tag' = '이름시험' order by at`).map((r) => r.action), olds, "저장된 값은 그대로");
  } finally {
    await db`delete from core.audit_log where detail->>'tag' = '이름시험'`;
    await db.end();
  }
}});

Deno.test({ name: "변경 기록: 번호로 남은 학생 · 선생님의 이름을 같이 주고, 이름으로 찾아도 그 줄이 나온다", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const gone = crypto.randomUUID(), tag = "번호이름시험";
  const [st] = await db`insert into org.staff (workspace_id, name) values ('weiz', '가상번호선생') returning id::text as id`;
  try {
    await db`insert into core.audit_log (at, email, workspace_id, action, detail) values ('2025-04-11 12:00:00+09', 'owner@test.kr', 'weiz', '가상 동작', ${db.json({ tag, staff: [st.id], id: gone })})`;
    const day = { action: "logList", token: owner, from_date: "2025-04-11", to_date: "2025-04-11" };
    const r = (await call(day)).json;
    eq([r.rows.length, r.names], [1, { [st.id]: "가상번호선생" }], "없는 번호는 빠짐");
    eq((await call({ ...day, q: "가상번호선생" })).json.rows.length, 1, "이름으로 찾기");
    eq((await call({ ...day, q: "가상번호없음" })).json.rows.length, 0);
    eq((await call({ ...day, token: undefined })).status, 401);
  } finally {
    await db`delete from core.audit_log where detail->>'tag' = ${tag}`;
    await db`delete from org.staff where id = ${st.id}`;
    await db.end();
  }
}});

Deno.test({ name: "영역 이름: DB 의 '일일보고서'는 그대로 두고 내 정보·계정·영역 목록·변경 기록에는 '일일보고'로 보냄(다른 영역 이름은 저장된 그대로)", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const at = { workspace_id: "yonsei", area: "daily" };
  const [was] = await db`select ready from core.workspace_areas where workspace_id = 'yonsei' and area = 'daily'`;
  try {
    const saved = Object.fromEntries((await db`select workspace_id || '/' || area as k, name from core.workspace_areas`).map((r) => [r.k, r.name]));
    eq(saved["yonsei/daily"], "일일보고서", "DB 값");
    const me = (await call({ action: "me", token: owner })).json;
    const lists: J = { me: me.areas, ws_areas: me.ws_areas,
      userList: (await call({ action: "userList", token: owner })).json.areas, areaList: (await call({ action: "areaList", token: owner })).json.areas };
    for (const [from, rows] of Object.entries(lists) as [string, J[]][]) {
      eq(rows.length, Object.keys(saved).length, from);
      for (const a of rows) { const k = `${a.workspace_id}/${a.area}`; eq(a.name, k === "yonsei/daily" ? "일일보고" : saved[k], `${from} ${k}`); }
    }
    for (const [ready, from] of [[!was.ready, was.ready], [was.ready, !was.ready]]) eq((await call({ action: "areaReadySet", token: owner, ...at, ready, from })).status, 200);
    const rows = (await call({ action: "logList", token: owner, workspace_id: "yonsei", limit: 2 })).json.rows;
    eq(rows.map((x: J) => x.detail), [{ name: "일일보고", ready: was.ready }, { name: "일일보고", ready: !was.ready }]);
    eq((await db`select detail->>'name' as n from core.audit_log where id = any(${rows.map((x: J) => x.id)})`).map((r) => r.n), ["일일보고서", "일일보고서"], "저장된 기록은 그대로");
  } finally {
    await db`update core.workspace_areas set ready = ${was.ready} where workspace_id = 'yonsei' and area = 'daily'`;
    await db.end();
  }
}});


Deno.test({ name: "AI 기능별 모델: 원장만 · 키 값은 안 보냄 · 저장 · 낡은 값 409 · 틀린 이름 · 비우기 · 동시 저장 하나만 · 있던 설정은 그대로", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const get = async () => (await call({ action: "aiModels", token: owner })).json;
  const feat = async (id: string) => ((await get()).features as J[]).find((f) => f.id === id)!;
  const save = (items: J[], tk = owner) => call({ action: "aiModelsSave", token: tk, items });
  const none = { models: [], no_temp: false };
  // 구글 모델 목록만 가짜로(실제로 부르지 않음). LIST = null 이면 조회 실패
  let LIST: string[] | null = null;
  const real = globalThis.fetch;
  globalThis.fetch = ((u: string | URL | Request, init?: RequestInit) => {
    if (!String(u instanceof Request ? u.url : u).includes("generativelanguage.googleapis.com/v1beta/models?")) return real(u, init);
    return Promise.resolve(LIST ? new Response(JSON.stringify({ models: [...LIST.map((n) => ({ name: `models/${n}`, supportedGenerationMethods: ["generateContent"] })), { name: "models/only-embed", supportedGenerationMethods: ["embedContent"] }] })) : new Response("{}", { status: 503 }));
  }) as typeof fetch;
  try {
    await db`delete from core.settings where key like 'gemini_%'`;
    await db`insert into core.settings (key, value) values ('gemini_key', '"secret-fake-key"'::jsonb), ('gemini_model', '"fake-common"'::jsonb)`;
    const t = (await login("ar1@test.kr", "영역선생")).json.token as string;
    eq([(await call({ action: "aiModels", token: t })).status, (await save([{ id: "iq", models: ["x"], from: none }], t)).status], [403, 403], "원장만");
    const d = await get();
    eq([d.has_key, d.common, d.features.length], [true, ["fake-common"], 20]);
    assert(!JSON.stringify(d).includes("secret-fake-key"), "키 값은 보내지 않음");
    eq((await feat("essay_help")).old, ["gemini-3.7-flash", "gemini-3.6-flash"]);
    eq((await save([{ id: "essay_help", models: ["m-1", "m-2"], no_temp: true, from: none }])).json.changed, 1);
    const f = await feat("essay_help");
    eq([f.models, f.no_temp], [["m-1", "m-2"], true]);
    eq((await save([{ id: "essay_help", models: ["m-3"], from: none }])).status, 409, "낡은 값");
    for (const bad of [["나쁜 이름"], ["a/b"], ["a", "b", "c", "d", "e", "f"], "a"]) assert((await save([{ id: "iq", models: bad, from: none }])).status === 400, String(bad));
    assert((await save([{ id: "gemini_key", models: ["x"], from: none }])).status === 400, "없는 기능");
    eq((await save([{ id: "essay_help", models: [], from: { models: ["m-1", "m-2"], no_temp: true } }])).json.changed, 1, "비우기");
    eq((await feat("essay_help")).models, []);
    eq((await db`select key, value from core.settings where key in ('gemini_key', 'gemini_model') order by key`).map((r) => r.value), ["secret-fake-key", "fake-common"], "있던 줄은 그대로");
    await db`insert into core.audit_log (email, action, detail) values ('', 'AI 호출', '{"feat":"iq","model":"m-9","ok":true,"moved":true,"limit":2,"busy":1}'::jsonb), ('', 'AI 호출', '{"feat":"iq","model":"","ok":false,"moved":false,"limit":1,"busy":0}'::jsonb)`;
    const s = (await feat("iq")).stat as J;
    eq([s.calls, s.failed, s.moved, s.limit, s.busy, s.last_model], [2, 1, 1, 3, 1, "m-9"]);
    const logs = (await call({ action: "logList", token: owner })).json;
    assert(!logs.rows.some((r: J) => r.action === "AI 호출") && !logs.actions.includes("AI 호출"), "변경 기록 목록에는 AI 호출이 섞이지 않음");
    assert(logs.rows.some((r: J) => r.action === "AI 기능별 모델 저장"));
    // 이름 확인: 목록에 없으면 저장하지 않고 그 이름을 알림 · 그래도 넣기(anyway) · 조회가 안 되면 막지 않음
    eq((await call({ action: "aiModelNames", token: owner })).json.names, null, "조회 실패");
    LIST = ["m-1", "m-2"];
    eq((await call({ action: "aiModelNames", token: owner })).json.names, ["m-1", "m-2"], "글을 만들 수 있는 모델만");
    eq((await call({ action: "aiModelNames", token: t })).status, 403);
    const no = await save([{ id: "spell", models: ["m-1", "m-gone"], from: none }]);
    eq([no.status, no.json.code, no.json.error], [409, "no_model", "구글의 지금 모델 목록에 없는 이름입니다: m-gone"]);
    eq((await feat("spell")).models, [], "저장되지 않음");
    const any = await call({ action: "aiModelsSave", token: owner, anyway: true, items: [{ id: "spell", models: ["m-1", "m-gone"], from: none }] });
    eq([any.status, (await feat("spell")).models], [200, ["m-1", "m-gone"]]);
    eq((await save([{ id: "spell", models: ["m-gone"], from: { models: ["m-1", "m-gone"], no_temp: false } }])).json, { ok: true, changed: 1, checked: true }, "이미 있던 이름은 다시 묻지 않음");
    LIST = null;
    eq((await save([{ id: "advice", models: ["m-new"], from: none }])).json, { ok: true, changed: 1, checked: false }, "조회가 안 되면 저장하고 확인 못 했다고 알림");
    let n = 0;
    await race(["aiModelsSave"], { rounds: 3, statuses: [200, 409],
      setup: async () => { await db`delete from core.settings where key = 'gemini_models_iq'`; n++; },
      calls: [() => save([{ id: "iq", models: ["left"], from: none }]), () => save([{ id: "iq", models: ["right"], from: none }])],
      check: async () => { const m = (await feat("iq")).models as string[]; assert(m.length === 1 && ["left", "right"].includes(m[0]), `${n}: ${m}`); } });
  } finally {
    globalThis.fetch = real;
    await db`delete from core.settings where key like 'gemini_%'`;
    await db`delete from core.audit_log where action = 'AI 호출'`;
    await db.end();
  }
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await jwks.shutdown(); } });
