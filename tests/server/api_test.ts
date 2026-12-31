// 서버 함수 api 통합 시험 (로컬 Postgres :5433 필요 — tests/local/db_up.sh)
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
async function call(body: Record<string, unknown>, opt: { ip?: string; origin?: string; method?: string } = {}) {
  const res = await handle(new Request("http://x/api", {
    method: opt.method ?? "POST",
    headers: { origin: opt.origin ?? ORIGIN, "x-forwarded-for": opt.ip ?? "1.1.1.1", "content-type": "application/json" },
    body: opt.method === "OPTIONS" ? undefined : JSON.stringify(body),
  }));
  const text = await res.text();
  return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
}
const login = async (email: string, name?: string, ip?: string) =>
  await call({ action: "login", credential: await googleToken({ email, name }) }, { ip });

const opts = { sanitizeOps: false, sanitizeResources: false };
let owner = "", teacher = "";
const C: Record<string, number> = {};
let studentId = "";

Deno.test({ name: "설정: 클라이언트 ID 공개", ...opts, fn: async () => {
  eq((await call({ action: "config" })).json.google_client_id, TEST_CLIENT_ID);
}});

Deno.test({ name: "구글 토큰 위조·만료·대상 불일치·미인증 메일 거부", ...opts, fn: async () => {
  for (const o of [
    { email: "x@test.kr", wrongKey: true }, { email: "x@test.kr", expired: true },
    { email: "x@test.kr", aud: "other-client" }, { email: "x@test.kr", verified: false },
  ]) eq((await call({ action: "login", credential: await googleToken(o) }, { ip: "9.9.9.1" })).status, 401, JSON.stringify(o));
  eq((await call({ action: "login", credential: "not-a-jwt" }, { ip: "9.9.9.1" })).status, 401);
}});

Deno.test({ name: "처음 보는 계정은 승인 대기, 원장은 바로 로그인", ...opts, fn: async () => {
  eq((await login("t1@test.kr", "김선생")).json.state, "pending");
  eq((await login("t1@test.kr")).json.state, "pending");
  const r = await login("owner@test.kr", "원장");
  assert(r.json.ok && r.json.token);
  owner = r.json.token;
  const me = (await call({ action: "me", token: owner })).json;
  eq(me.user.is_owner, true);
  eq(me.workspaces.map((w: { id: string }) => w.id), ["weiz", "yonsei"]);
  assert(me.areas.some((a: { workspace_id: string; area: string }) => a.workspace_id === "yonsei" && a.area === "bank"));
  assert(!me.areas.some((a: { workspace_id: string; area: string }) => a.workspace_id === "yonsei" && a.area === "class"), "작업공간 B에는 수업 없음");
  for (const c of me.centers) C[c.workspace_id + ":" + c.name] = c.id;
}});

Deno.test({ name: "한 선생님에게 여러 영역 권한(학생+내신+실전특강) — 센터 범위", ...opts, fn: async () => {
  const r = await call({ action: "userSave", token: owner, email: "t1@test.kr", name: "김선생", status: "approved", memberships: [
    { workspace_id: "weiz", area: "students", role: "editor", center_ids: [C["weiz:송도"]] },
    { workspace_id: "weiz", area: "scores_naesin", role: "editor", center_ids: [C["weiz:송도"]] },
    { workspace_id: "weiz", area: "scores_weekly", role: "editor" },
  ] });
  eq(r.json.ok, true, JSON.stringify(r.json));
  const bad = await call({ action: "userSave", token: owner, email: "t1@test.kr", status: "approved", memberships: [
    { workspace_id: "weiz", area: "students", role: "editor", center_ids: [C["yonsei:세종"]] }] });
  eq(bad.status, 400, "다른 작업공간 센터는 거부");
  teacher = (await login("t1@test.kr")).json.token;
  const me = (await call({ action: "me", token: teacher })).json;
  eq(me.workspaces.map((w: { id: string }) => w.id), ["weiz"], "작업공간 B는 안 보임");
  eq(me.areas.map((a: { area: string }) => a.area).sort(), ["scores_naesin", "scores_weekly", "students"]);
}});

Deno.test({ name: "원장 전용 작업은 선생님이 못 함", ...opts, fn: async () => {
  for (const action of ["userList", "userSave", "logList", "orgList", "centerSave"]) {
    eq((await call({ action, token: teacher, ws: "weiz" })).status, 403, action);
  }
  eq((await call({ action: "userList" })).status, 401);
}});

Deno.test({ name: "명부: 학교·강사 저장, 강사는 등록된 계정만 연결", ...opts, fn: async () => {
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", name: "소라고", level: "고", center_id: C["weiz:송도"] })).json.ok, true);
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", name: "소라고", level: "고", center_id: C["weiz:송도"] })).status, 400);
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", name: "X", level: "대" })).status, 400);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "김선생", email: "t1@test.kr", subjects: ["물리"] })).json.ok, true);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "남선생", email: "nobody@test.kr" })).status, 400);
  // 소속 센터: 같은 작업공간 센터만
  const cens = (await call({ action: "orgList", token: owner, ws: "weiz" })).json.centers;
  const ycen = (await call({ action: "orgList", token: owner, ws: "yonsei" })).json.centers;
  const kim = (await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff.find((x: { name: string }) => x.name === "김선생");
  eq(kim.center_id, null);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", ...kim, center_id: cens[0].id })).json.ok, true);
  const kim2 = (await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff.find((x: { name: string }) => x.name === "김선생");
  eq(kim2.center_id, cens[0].id);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", ...kim2, center_id: ycen[0].id })).status, 400, "다른 작업공간 센터");
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", ...kim2, center_id: "" })).json.ok, true);
  eq((await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff.find((x: { name: string }) => x.name === "김선생").center_id, null, "비우면 없음");
  const o = (await call({ action: "orgList", token: owner, ws: "weiz" })).json;
  eq(o.schools.length, 1);
  eq(o.staff[0].subjects, ["물리"]);
  eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "송도" })).status, 400, "센터 중복");
}});

Deno.test({ name: "학생: 담당 센터 안에서만 등록·조회, 작업공간 분리", ...opts, fn: async () => {
  let r = await call({ action: "studentSave", token: teacher, ws: "weiz", name: "홍길동", center_id: C["weiz:송도"], school_name: "소라고", entry_year: 2026 });
  eq(r.json.ok, true, JSON.stringify(r.json));
  studentId = r.json.id;
  r = await call({ action: "studentSave", token: teacher, ws: "weiz", name: "이몽룡", center_id: C["weiz:청라"] });
  eq(r.status, 403, "담당 센터 아님");
  r = await call({ action: "studentSave", token: owner, ws: "weiz", name: "이몽룡", center_id: C["weiz:청라"] });
  eq(r.json.ok, true);
  r = await call({ action: "studentSave", token: owner, ws: "weiz", name: "홍길동", center_id: C["weiz:송도"], school_name: "소라고" });
  eq(r.status, 400, "동명이인은 번호로 구분");
  r = await call({ action: "studentSave", token: owner, ws: "weiz", name: "홍길동", name_no: 2, center_id: C["weiz:송도"], school_name: "소라고" });
  eq(r.json.ok, true);
  r = await call({ action: "studentSave", token: owner, ws: "yonsei", name: "홍길동", center_id: C["weiz:송도"] });
  eq(r.status, 400, "작업공간 B 학생에 작업공간 A 센터 불가");
  const list = (await call({ action: "studentList", token: teacher, ws: "weiz" })).json.rows;
  eq(list.map((s: { name: string }) => s.name).sort(), ["홍길동", "홍길동"]);
  eq((await call({ action: "studentList", token: owner, ws: "weiz" })).json.rows.length, 3);
  eq((await call({ action: "studentList", token: owner, ws: "yonsei" })).json.rows.length, 0);
  eq((await call({ action: "studentList", token: teacher, ws: "yonsei" })).status, 403);
}});

Deno.test({ name: "학생: 동시 수정 막기·변경 이력·보관은 관리 권한", ...opts, fn: async () => {
  const g = (await call({ action: "studentGet", token: teacher, ws: "weiz", id: studentId })).json.student;
  let r = await call({ action: "studentSave", token: teacher, ws: "weiz", ...g, school_name: "소라고", memo: "물리 강함" });
  eq(r.json.ok, true);
  r = await call({ action: "studentSave", token: owner, ws: "weiz", ...g, memo: "옛 화면에서 저장" });
  eq(r.status, 409, "옛 ver 로 저장하면 거부");
  const d = (await call({ action: "studentGet", token: owner, ws: "weiz", id: studentId })).json;
  eq(d.history[0].action, "학생 고치기", "저장은 '학생 변경', 보일 때 지금 이름");
  eq(d.history[0].detail.changes["메모"], ["", "물리 강함"]);
  // 같은 번호(ver)로 동시에 둘: 하나만 저장, 뒤 것은 409(번호 비교와 고치기가 한 문장 — #185·#186 검수 확인 6-①). 회마다 두 값 모두 지금 값과 다르게
  await race(["studentSave"], { rounds: 5, statuses: [200, 409],
    setup: async (i) => ({ i, s: (await call({ action: "studentGet", token: owner, ws: "weiz", id: studentId })).json.student }),
    calls: ["가", "나"].map((w) => ({ i, s }: { i: number; s: Record<string, unknown> }) => call({ action: "studentSave", token: owner, ws: "weiz", ...s, memo: `동시${i}${w}` })) });
  eq((await call({ action: "studentArchive", token: teacher, ws: "weiz", id: studentId })).status, 403);
  eq((await call({ action: "studentArchive", token: owner, ws: "weiz", id: studentId })).json.ok, true);
  eq((await call({ action: "studentList", token: owner, ws: "weiz" })).json.rows.length, 2);
}});

Deno.test({ name: "원장 자기 보호·차단하면 세션 끊김·로그아웃", ...opts, fn: async () => {
  eq((await call({ action: "userSave", token: owner, email: "owner@test.kr", status: "approved", is_owner: false })).status, 400);
  eq((await call({ action: "userDelete", token: owner, email: "owner@test.kr" })).status, 400);
  await call({ action: "userSave", token: owner, email: "t1@test.kr", status: "blocked", memberships: [] });
  eq((await call({ action: "me", token: teacher })).status, 401);
  eq((await login("t1@test.kr")).json.state, "blocked");
  const logs = (await call({ action: "logList", token: owner })).json;
  assert(logs.actions.includes("학생 등록") && logs.actions.includes("사용자 고치기") && !logs.actions.includes("사용자 변경"));
  const t = (await login("owner@test.kr")).json.token;
  await call({ action: "logout", token: t });
  eq((await call({ action: "me", token: t })).status, 401);
}});

// 위 시험은 검사 두 쌍이 서로를 가려 준다(승인 확인 ↔ 차단 때 세션 지우기, 자기 보호 ↔ 마지막 원장).
// 아래는 다섯 검사를 하나씩 따로 잡는다: 하나만 꺼도 여기서 실패해야 한다.
Deno.test({ name: "로그인 검사 다섯 가지를 하나씩: 승인 상태·만료·차단 때 세션 지우기·자기 원장 권한·마지막 원장", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const { sha256 } = await import("../../supabase/functions/api/lib/util.ts");
  const sessionsOf = async (email: string) => (await db`select count(*)::int as n from core.sessions where email = ${email}`)[0].n;
  const liveOf = async (email: string) => (await db`select count(*)::int as n from core.sessions where email = ${email} and expires_at > now()`)[0].n;
  const approve = (email: string) => call({ action: "userSave", token: owner, email, name: "가상선생", status: "approved", memberships: [] });
  try {
    // ① 이미 로그인한 사람의 승인 상태: 세션은 그대로 두고 계정만 대기로 바꾸면 다음 요청은 401
    eq((await login("t2@test.kr", "가상선생")).json.state, "pending");
    eq((await approve("t2@test.kr")).json.ok, true);
    const t2 = (await login("t2@test.kr")).json.token;
    eq((await call({ action: "me", token: t2 })).status, 200);
    await db`update core.users set status = 'pending' where email = 't2@test.kr'`;
    eq(await sessionsOf("t2@test.kr"), 1, "세션은 남아 있음(승인 상태만으로 막아야 함)");
    eq((await call({ action: "me", token: t2 })).status, 401, "승인 아닌 계정의 남은 세션");
    await db`update core.users set status = 'approved' where email = 't2@test.kr'`;
    eq((await call({ action: "me", token: t2 })).status, 200);

    // ② 로그인 만료: 기한이 지난 세션은 401
    await db`update core.sessions set expires_at = now() - interval '1 minute' where token_hash = ${await sha256(t2)}`;
    eq((await call({ action: "me", token: t2 })).status, 401, "기한 지난 세션");

    // ③ 차단·대기로 바꾸면 그 사람의 세션을 DB 에서 지운다(승인 확인과 별개로)
    await login("t2@test.kr");
    await login("t2@test.kr");
    eq(await sessionsOf("t2@test.kr") >= 2, true);
    eq((await call({ action: "userSave", token: owner, email: "t2@test.kr", status: "pending", memberships: [] })).json.ok, true);
    eq(await sessionsOf("t2@test.kr"), 0, "대기로 바꾸면 세션 0");
    eq((await approve("t2@test.kr")).json.ok, true);
    const t2b = (await login("t2@test.kr")).json.token;
    eq((await call({ action: "userSave", token: owner, email: "t2@test.kr", status: "blocked", memberships: [] })).json.ok, true);
    eq(await liveOf("t2@test.kr"), 0, "차단하면 살아 있는 세션 0");
    // 쓰던 창에는 만료가 아니라 차단이라고 알린다. 다른 사람이 로그인해 끝난 세션을 치워도 그대로 · 모르는 토큰에는 알리지 않음 · 다시 승인해도 옛 세션은 살아나지 않음
    const why = async (t: string) => { const r = await call({ action: "me", token: t }); return [r.status, r.json.code, r.json.blocked ?? "", r.json.error]; };
    const BLOCKED = [401, "no_session", "t2@test.kr", "차단된 계정입니다. 다시 쓰려면 관리자에게 요청하세요."], EXPIRED = [401, "no_session", "", "로그인이 만료되었습니다. 다시 로그인해 주세요."];
    eq(await why(t2b), BLOCKED, "차단된 계정의 창");
    await login("owner@test.kr");
    eq(await why(t2b), BLOCKED, "끝난 세션을 치운 뒤에도");
    eq(await why("없는토큰"), EXPIRED, "모르는 토큰");
    eq((await approve("t2@test.kr")).json.ok, true);
    eq(await why(t2b), EXPIRED, "다시 승인해도 옛 세션은 끝난 채");

    // ④ 자기 원장 권한·승인 상태는 못 바꿈 — 다른 원장이 있어 '마지막 원장' 검사가 걸리지 않는 때에도
    eq((await call({ action: "userSave", token: owner, email: "o2@test.kr", name: "가상원장", status: "approved", is_owner: true, memberships: [] })).json.ok, true);
    const selfDemote = await call({ action: "userSave", token: owner, email: "owner@test.kr", status: "approved", is_owner: false });
    eq(selfDemote.status, 400);
    assert(String(selfDemote.json.error).includes("자기 자신"), JSON.stringify(selfDemote.json));
    eq((await call({ action: "userSave", token: owner, email: "owner@test.kr", status: "blocked", is_owner: true })).status, 400, "자기 차단");
    eq((await db`select is_owner, status from core.users where email = 'owner@test.kr'`)[0], { is_owner: true, status: "approved" });
    eq((await call({ action: "me", token: owner })).status, 200, "내 세션도 그대로");
    // 다른 원장의 권한은 뺄 수 있음(원장이 남으므로)
    eq((await call({ action: "userSave", token: owner, email: "o2@test.kr", status: "approved", is_owner: false, memberships: [] })).json.ok, true);

    // ⑤ 마지막 원장 지키기: 요청자 검사(자기 보호)를 거치지 않는 경로로 마지막 승인 원장의 권한을 빼려 하면 막힘.
    //    화면·요청으로는 자기 보호가 먼저 막으므로, 저장 함수를 직접 불러 이 검사만 본다(되돌려지는 트랜잭션 안).
    const admin = (await import("../../supabase/functions/api/areas/admin/actions.ts")).default;
    const userSave = admin.find((a) => a.name === "userSave")!;
    const { db: appDb } = await import("../../supabase/functions/api/lib/db.ts");
    let err: unknown = null;
    try {
      await appDb(async (tx) => {
        await userSave.run({ tx, body: { email: "owner@test.kr", status: "approved", is_owner: false }, ctx: { ip: "", ua: "" },
          me: { email: "ghost@test.kr", name: "", is_owner: true }, ws: "", access: null });
        throw new Error("막히지 않음(되돌림)"); // 검사가 꺼져도 DB 는 되돌려 다음 시험이 흔들리지 않게
      });
    } catch (e) { err = e; }
    assert(err && String((err as Error).message).includes("원장 계정이 최소 1개"), "마지막 원장: " + String(err));
    eq((await db`select is_owner from core.users where email = 'owner@test.kr'`)[0].is_owner, true, "원장 그대로");
  } finally {
    await db.end();
  }
}});

Deno.test({ name: "요청 형식·출처 검사", ...opts, fn: async () => {
  eq((await call({ action: "config" }, { origin: "https://evil.example" })).status, 403);
  eq((await call({ action: "nope" })).status, 400);
  eq((await call({ action: "hasOwnProperty" })).status, 400);
  eq((await call({}, { method: "OPTIONS" })).status, 204);
  eq((await call({ action: "config" }, { method: "PUT" })).status, 405);
}});

Deno.test({ name: "같은 IP 로그인 실패 20회 넘으면 잠시 차단", ...opts, fn: async () => {
  for (let i = 0; i < 20; i++) await call({ action: "login", credential: "bad" }, { ip: "7.7.7.7" });
  eq((await call({ action: "login", credential: "bad" }, { ip: "7.7.7.7" })).status, 429);
}});

Deno.test({ name: "500 서버 기록: 오류 종류·번호·표/제약/칸 이름·위치 줄만, 오류 글·칸 값은 남기지 않음", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const got: unknown[][] = [];
  const orig = console.error;
  // 실제 DB 오류를 일부러: 이 이름만 막는 제약을 잠깐 걸고 학생 저장 → 23514(오류 글·detail 에 이름 값이 들어감)
  const SECRET = "기록금지값가나다";
  await db.unsafe(`alter table people.students add constraint zz_errlog_test check (name <> '${SECRET}')`);
  console.error = (...a: unknown[]) => { got.push(a); };
  let r;
  try {
    r = await call({ action: "studentSave", token: owner, ws: "weiz", name: SECRET, center_id: C["weiz:송도"] });
  } finally {
    console.error = orig;
    await db.unsafe("alter table people.students drop constraint zz_errlog_test");
    await db.end();
  }
  eq(r.status, 500);
  eq(got.length, 1, "한 줄만");
  const text = JSON.stringify(got);
  assert(!text.includes(SECRET), "이름 값이 기록에 없음: " + text);
  assert(!/Failing row|violates/.test(text), "오류 글이 기록에 없음: " + text);
  eq(got[0][0], "api 오류");
  const o = JSON.parse(String(got[0][1]));
  eq([o.where, o.kind, o.code, o.table, o.constraint], ["studentSave", "PostgresError", "23514", "students", "zz_errlog_test"]);
  assert(Array.isArray(o.at) && o.at.every((x: string) => /^\S+:\d+:\d+$/.test(x)), "위치 줄은 파일:줄:칸만: " + text);
  console.log("500 기록 모양:", text);
}});

Deno.test({ name: "500 서버 기록: DB 밖 오류(TypeError)는 위치 줄이 남고 오류 글은 없음", ...opts, fn: async () => {
  const { errInfo } = await import("../../supabase/functions/api/lib/errlog.ts");
  let e: unknown;
  try { (null as unknown as { x: () => void }).x(); } catch (x) { e = x; }
  const o = errInfo("evalClass", e);
  eq([o.where, o.kind, o.code, o.table], ["evalClass", "TypeError", "", ""]);
  assert(o.at.length > 0 && o.at[0].startsWith("server/api_test.ts:"), JSON.stringify(o.at));
  assert(!JSON.stringify(o).includes("null"), "오류 글(Cannot read properties of null…) 없음");
  eq(errInfo("x y", "문자열 오류 값").where, "?", "이상한 이름은 남기지 않음");
  eq(JSON.stringify(errInfo("config", "문자열 오류 값")).includes("문자열"), false);
}});

Deno.test({ name: "품질 97 재검수 6-1: 두 창에서 같은 계정을 저장하면 뒤 것은 덮지 않고 409(다른 창이 먼저 바꿈), 새 계정 중복 등록도 거절", ...opts, fn: async () => {
  const email = "twowin@test.kr";
  const stampOf = async () => (await call({ action: "userList", token: owner })).json.users.find((u: { email: string }) => u.email === email)?.stamp as string | undefined;
  const mem = (role: string) => [{ workspace_id: "weiz", area: "students", role }];
  // 새 계정(stamp "")
  eq((await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: mem("viewer"), stamp: "" })).json.ok, true);
  const again = await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: mem("admin"), stamp: "" });
  eq([again.status, again.json.code], [409, "user_changed"], "같은 이메일 새 계정 두 번 → 뒤는 거절");
  // 창 A·B 가 같은 지문으로 연다
  const s0 = await stampOf();
  assert(s0 && s0.length >= 16, "목록에 지문");
  const a = await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: mem("editor"), stamp: s0 });
  eq(a.json.ok, true, "창 A 저장");
  const b = await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: mem("admin"), stamp: s0 });
  eq([b.status, b.json.code], [409, "user_changed"], "창 B(옛 지문) → 거절");
  assert(String(b.json.error).includes("먼저 바꿨습니다"), b.json.error);
  const list = (await call({ action: "userList", token: owner })).json.users.find((u: { email: string }) => u.email === email);
  eq(list.memberships.map((m: { role: string }) => m.role), ["editor"], "창 A 값이 남음(B 가 덮지 않음)");
  // 새로 불러온 지문이면 저장됨
  eq((await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: mem("admin"), stamp: list.stamp })).json.ok, true);
  // 동시에 두 창: 하나만 저장
  // 회마다 두 값 모두 지금 값과 다르게(이미 그 값인 저장은 아무것도 바꾸지 않아 통과가 맞다)
  await race(["userSave"], { rounds: 5, setup: async (i) => ({ i, s1: await stampOf() }), statuses: [200, 409],
    calls: ["viewer", "editor"].map((r) => ({ i, s1 }: { i: number; s1: unknown }) => call({ action: "userSave", token: owner, email, name: `두창선생${i}${r}`, status: "approved", memberships: mem(r), stamp: s1 })) });
  // 지운 계정을 옛 지문으로 저장 → 다시 만들지 않고 거절
  const s2 = await stampOf();
  eq((await call({ action: "userDelete", token: owner, email })).json.ok, true);
  eq((await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: [], stamp: s2 })).status, 409);
  eq(await stampOf(), undefined, "지운 계정이 되살아나지 않음");
  // stamp 를 보내지 않는 옛 화면은 예전처럼 저장(서버를 먼저 배포하는 동안)
  eq((await call({ action: "userSave", token: owner, email, name: "두창선생", status: "approved", memberships: [] })).json.ok, true);
  eq((await call({ action: "userDelete", token: owner, email })).json.ok, true);
}});

Deno.test({ name: "품질 97 재검수 6-6: 긴 이름·메모는 자르지 않고 몇 자까지인지 알려 거절", ...opts, fn: async () => {
  const long = (n: number) => "가".repeat(n);
  const u = await call({ action: "userSave", token: owner, email: "longname@test.kr", name: long(200), status: "approved", memberships: [] });
  eq(u.status, 400);
  eq(u.json.error, "이름은 60자까지입니다(지금 200자). 줄여서 다시 저장해 주세요.");
  eq((await call({ action: "userList", token: owner })).json.users.some((x: { email: string }) => x.email === "longname@test.kr"), false, "잘린 이름으로 만들어지지 않음");
  eq((await call({ action: "userSave", token: owner, email: "longname@test.kr", name: long(60), status: "approved", memberships: [] })).json.ok, true, "60자는 그대로");
  eq((await call({ action: "userList", token: owner })).json.users.find((x: { email: string }) => x.email === "longname@test.kr").name, long(60));
  eq((await call({ action: "userDelete", token: owner, email: "longname@test.kr" })).json.ok, true);
  const c = await call({ action: "centerSave", token: owner, ws: "weiz", name: long(41) });
  eq([c.status, c.json.error], [400, "센터 이름은 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요."]);
  eq((await call({ action: "schoolSave", token: owner, ws: "weiz", name: long(41), level: "고" })).json.error, "학교 이름은 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요.");
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: long(41) })).status, 400);
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "긴메모", memo: long(501) })).json.error, "메모는 500자까지입니다(지금 501자). 줄여서 다시 저장해 주세요.");
  eq((await call({ action: "staffSave", token: owner, ws: "weiz", name: "과목많음", subjects: Array.from({ length: 11 }, (_, i) => `과목${i}`) })).json.error, "과목은 10개까지입니다(지금 11개). 줄여서 다시 저장해 주세요.");
  const o = (await call({ action: "orgList", token: owner, ws: "weiz" })).json;
  eq(o.centers.some((x: { name: string }) => x.name.length >= 40), false, "잘린 센터가 생기지 않음");
  eq(o.staff.some((x: { name: string }) => x.name === "긴메모" || x.name === "과목많음"), false, "거절한 강사는 만들지 않음");
}});

Deno.test({ name: "PR #80 검수 R-4·R-10·R-13: 이미 있는 긴 값은 다른 칸 고치기를 막지 않음 · 글자는 사람 눈대로 셈 · 이메일은 자르지 않음 · 바뀐 계정은 지우지 않음", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  const long = (n: number) => "가".repeat(n);
  const userOf = async (email: string) => (await call({ action: "userList", token: owner })).json.users.find((u: { email: string }) => u.email === email);
  try {
    // R-4 ① 예전에 들어간 70자 이름 계정: 이름은 그대로 두고 '차단'만 → 저장됨. 이름을 바꾸려면 한도 안으로
    const email = "oldlong@test.kr";
    eq((await call({ action: "userSave", token: owner, email, name: "옛긴이름", status: "approved", memberships: [] })).json.ok, true);
    await db`update core.users set name = ${long(70)} where email = ${email}`;
    const u0 = await userOf(email);
    const blk = await call({ action: "userSave", token: owner, email, name: long(70), status: "blocked", memberships: [], stamp: u0.stamp });
    eq(blk.json.ok, true, `긴 이름 그대로 차단: ${blk.json.error}`);
    eq((await userOf(email)).status, "blocked");
    const u1 = await userOf(email);
    eq((await call({ action: "userSave", token: owner, email, name: long(71), status: "blocked", memberships: [], stamp: u1.stamp })).json.error,
      "이름은 60자까지입니다(지금 71자). 줄여서 다시 저장해 주세요.", "바꾼 긴 이름은 거절");
    // R-13 창을 연 뒤 다른 창이 바꾼 계정은 옛 지문으로 지우지 않음 → 새 지문이면 지움
    const del = await call({ action: "userDelete", token: owner, email, stamp: u0.stamp });
    eq([del.status, del.json.code], [409, "user_changed"], "옛 지문 삭제 거절");
    assert(String(del.json.error).includes("삭제하지 않았습니다"), del.json.error);
    ok(await userOf(email), "계정이 남음");
    eq((await call({ action: "userDelete", token: owner, email, stamp: (await userOf(email)).stamp })).json.ok, true, "지금 지문이면 지움");
    eq(await userOf(email), undefined);

    // R-4 ② 메모 600자·과목 11개가 이미 있는 강사: 그대로 둔 채 '사용 안 함'으로 → 저장됨. 과목을 하나 더 넣으면 거절
    const subs = Array.from({ length: 11 }, (_, i) => `옛과목${i}`);
    const st = await call({ action: "staffSave", token: owner, ws: "weiz", name: "옛강사", memo: "", subjects: [] });
    eq(st.json.ok, true);
    const sid = (await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff.find((x: { name: string }) => x.name === "옛강사").id;
    await db`update org.staff set memo = ${long(600)}, subjects = ${subs} where id = ${sid}`;
    const off = await call({ action: "staffSave", token: owner, ws: "weiz", id: sid, name: "옛강사", memo: long(600), subjects: subs, active: false });
    eq(off.json.ok, true, `긴 메모·과목 11개 그대로 끄기: ${off.json.error}`);
    eq((await call({ action: "orgList", token: owner, ws: "weiz" })).json.staff.find((x: { id: string }) => x.id === sid).active, false);
    eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: sid, name: "옛강사", memo: long(600), subjects: [...subs, "새과목"], active: false })).json.error,
      "과목은 10개까지입니다(지금 12개). 줄여서 다시 저장해 주세요.", "과목을 늘리면 거절");
    eq((await call({ action: "staffSave", token: owner, ws: "weiz", id: sid, name: "옛강사", memo: long(601), subjects: subs, active: false })).status, 400, "메모를 늘리면 거절");

    // R-10 이모지·조합 한글은 사람 눈(=DB length)대로 센다
    const smile = "😀".repeat(21);
    const c = await call({ action: "centerSave", token: owner, ws: "weiz", name: smile });
    eq(c.json.ok, true, `이모지 21자 센터: ${c.json.error}`);
    const cen = (await call({ action: "orgList", token: owner, ws: "weiz" })).json.centers.find((x: { name: string }) => x.name === smile);
    ok(cen, "이모지 이름 그대로 저장");
    // R-4 ③ 이모지 40자(DB 로는 40자) 센터를 그대로 두고 끄기
    await db`update org.centers set name = ${"😀".repeat(40)} where id = ${cen.id}`;
    const coff = await call({ action: "centerSave", token: owner, ws: "weiz", id: cen.id, name: "😀".repeat(40), active: false });
    eq(coff.json.ok, true, `이모지 40자 센터 끄기: ${coff.json.error}`);
    eq((await call({ action: "centerSave", token: owner, ws: "weiz", name: "😀".repeat(41) })).json.error, "센터 이름은 40자까지입니다(지금 41자). 줄여서 다시 저장해 주세요.");
    const nfd = "가".normalize("NFD").repeat(31); // 맥에서 붙여넣은 한글(자모로 나뉨) 31자
    const s = await call({ action: "schoolSave", token: owner, ws: "weiz", name: nfd, level: "고" });
    eq(s.json.ok, true, `NFD 한글 31자 학교: ${s.json.error}`);
    ok((await call({ action: "orgList", token: owner, ws: "weiz" })).json.schools.some((x: { name: string }) => x.name === long(31)), "NFC 로 저장");
    // R-10 200자를 넘는 이메일은 잘라 다른 주소로 만들지 않고 거절
    const em = "a".repeat(190) + "@test.example.com";
    const e = await call({ action: "userSave", token: owner, email: em, name: "긴메일", status: "approved", memberships: [] });
    eq([e.status, e.json.error], [400, "이메일은 200자까지입니다(지금 207자). 줄여서 다시 저장해 주세요."]);
    eq((await call({ action: "userList", token: owner })).json.users.some((u: { email: string }) => u.email.startsWith("aaaa")), false, "잘린 주소로 만들지 않음");
  } finally { await db.end(); }
}});

// 동시 저장 시험 틀(race.ts): 처음 보는 계정이 로그인 단추를 여러 번 눌러 같은 순간에 들어와도 계정 줄·승인 요청 기록은 하나, 500 없음.
// 같은 표시(token)로 로그아웃 두 번 → 둘 다 성공, 기록 한 줄.
Deno.test({ name: "동시 저장(틀): 처음 로그인 겹침 · 로그아웃 겹침", ...opts, fn: async () => {
  const postgres = (await import("postgres")).default;
  const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, { max: 1, onnotice: () => {} });
  try {
    await race(["login"], { rounds: 3, ok: 3,
      setup: async (i) => ({ email: `race-first-${i}@test.kr`, cred: await googleToken({ email: `race-first-${i}@test.kr`, name: `가상첫${i}` }) }),
      calls: [1, 2, 3].map((k) => ({ cred }: { email: string; cred: string }) => call({ action: "login", credential: cred }, { ip: `7.7.7.${k}` })),
      check: async (rs, { email }) => {
        eq(rs.map((r) => r.json.state), ["pending", "pending", "pending"]);
        const [{ n }] = await db`select count(*)::int as n from core.users where email = ${email}`;
        const [{ l }] = await db`select count(*)::int as l from core.audit_log where email = ${email} and action = '승인 요청'`;
        eq([n, l], [1, 1], "계정 줄 하나 · 승인 요청 기록 하나");
      } });
    const t = (await login("owner@test.kr")).json.token as string;
    const [{ l0 }] = await db`select count(*)::int as l0 from core.audit_log where email = 'owner@test.kr' and action = '로그아웃'`;
    await race(["logout"], { ok: 2, calls: [1, 2].map(() => () => call({ action: "logout", token: t })),
      check: async () => {
        const [{ l }] = await db`select count(*)::int as l from core.audit_log where email = 'owner@test.kr' and action = '로그아웃'`;
        eq(l, l0 + 1, "로그아웃 기록 한 줄");
      } });
  } finally { await db.end(); }
}});

// 틀(race.ts) 자체 검사: 가짜 서버로 일부러 어겨 본다. 동작 이름을 변수로 넘겨 구조 검사(write-race)가 있음 시험으로 셈하지 않게 한다.
Deno.test({ name: "동시 시험 틀 자체 검사: 5xx 는 모두 불합격 · 동작 하나면 같은 회에 2번 이상 · 200 conflict 는 충돌로 셈(검수 PR #96 중간-2·4)", ...opts, fn: async () => {
  const fake = watch(async (req: Request) => {
    const b = await req.json();
    const body = b.conflict ? { ok: true, conflict: true } : b.status >= 400 ? { ok: false, code: "x" } : { ok: true };
    return new Response(JSON.stringify(body), { status: b.status ?? 200, headers: { "content-type": "application/json" } });
  });
  const F = async (b: Record<string, unknown>) => { const r = await fake(new Request("http://localhost/", { method: "POST", body: JSON.stringify(b) })); return { status: r.status, json: await r.json() }; };
  const A = "fakeSave", B = "fakeOther";
  const fails = async (p: Promise<unknown>, re: RegExp, m: string) => { let e: unknown = null; try { await p; } catch (x) { e = x; } assert(e instanceof Error && re.test(e.message), `${m}: ${e}`); };
  for (const st of [500, 502, 503, 599]) await fails(race([A], { calls: [() => F({ action: A }), () => F({ action: A, status: st })] }), new RegExp(`서버 오류 ${st}`), `${st} 막음`);
  await fails(race([A], { calls: [() => F({ action: A }), () => F({ action: B })] }), /2번 이상/, "동작 하나 + 다른 부름 막음");
  eq((await race([A], { rounds: 2, calls: [() => F({ action: A }), () => F({ action: A, conflict: true })] })).count, { ok: 2, conflict: 2, refused: 0 }, "200 conflict 는 충돌");
  eq((await race([A, B], { calls: [() => F({ action: A, status: 409 }), () => F({ action: B, status: 400 })] })).count, { ok: 0, conflict: 1, refused: 1 }, "409 충돌·400 거절");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await jwks.shutdown(); } });
