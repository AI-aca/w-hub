// 4-B 서버 시험: 성적 › 모의고사(영역 scores_mock). 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
//   권한(Q-03: 열람 = 보기, 입력 = 점수 입력, 관리 = 만들기·설정·삭제·되돌리기) · 작업공간 · 센터 범위 · 보존용 기록 이름 가림 ·
//   칸 저장·만점 초과 거절(Q-05)·같은 칸 충돌·동시에 다른 칸 · 붙여넣기 전부 아니면 없음 · 배점 줄이기 거절 · 과목 변경 번호 충돌 ·
//   실전특강 연결(Q-01: 실전특강 쪽 읽기 전용, 서버·DB 거절, 값이 같음, 커트라인 그룹) · 종류 바꾸기 트리거 · 삭제 표시 · RLS · 0013 다시 실행.
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8092);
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
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (token: string, action: string, b: J = {}) => call({ action, token, ws: "weiz", ...b });
const T: J = {}, S: J = {}, C: J = {}, I: J = {};
const ok200 = (r: { status: number; json: J }, m = "") => { eq(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
const taker = (sh: J, n: string) => sh.takers.find((t: J) => t.name === n);

Deno.test({ name: "준비: 계정(열람·입력·관리·송도만 입력·수업만·연세)과 학생, 시험 하나", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.name] = c.id;
  const users: [string, J[]][] = [
    ["vw", [{ workspace_id: "weiz", area: "scores_mock", role: "viewer" }]],
    ["ed", [{ workspace_id: "weiz", area: "scores_mock", role: "editor" }]],
    ["ed2", [{ workspace_id: "weiz", area: "scores_mock", role: "editor" }]],
    ["adm", [{ workspace_id: "weiz", area: "scores_mock", role: "admin" }]],
    ["sed", [{ workspace_id: "weiz", area: "scores_mock", role: "editor", center_ids: [C["송도"]] }]],
    ["wk", [{ workspace_id: "weiz", area: "scores_weekly", role: "admin" }, { workspace_id: "weiz", area: "class", role: "admin" }]],
    ["ys", [{ workspace_id: "yonsei", area: "students", role: "admin" }]],
  ];
  for (const [u, memberships] of users) {
    await login(`${u}@test.kr`);
    ok200(await call({ action: "userSave", token: T.owner, email: `${u}@test.kr`, status: "approved", memberships }), u);
    T[u] = await login(`${u}@test.kr`);
  }
  // scores_mock 은 센터를 나누지 않는 영역(uses_centers=false)이라 관리 화면으로는 센터 범위를 못 준다. 서버 방어를 보려고 직접 넣는다.
  await sql`update core.memberships set center_ids = ${[C["송도"]]} where email = 'sed@test.kr' and area = 'scores_mock'`;
  for (const [n, c] of [["가", "송도"], ["나", "송도"], ["다", "청라"], ["라", "청라"]]) S[n] = ok200(await W(T.owner, "studentSave", { name: n, center_id: C[c] })).id;
  S.Y = ok200(await call({ action: "studentSave", token: T.owner, ws: "yonsei", name: "연", center_id: C["세종"] })).id;
  // 영역은 아직 켜지 않음(배포 때 원장님 승인 뒤)
  const me = (await call({ action: "me", token: T.adm })).json;
  eq(me.areas.find((a: J) => a.area === "scores_mock").ready, false, "scores_mock 영역은 ready=false 그대로");
}});

Deno.test({ name: "확인 검수 4: 영역이 꺼져 있으면(ready=false) 서버도 원장만 — 관리·입력·열람은 area_closed, 켜져 있는 영역은 그대로", ...opts, fn: async () => {
  for (const u of ["adm", "ed", "vw"]) {
    const r = await W(T[u], "mockList");
    eq([r.status, r.json.code], [403, "area_closed"], u);
  }
  eq((await W(T.adm, "mockCreate", { school_year: 2028, round: 1 })).json.code, "area_closed", "관리도 시험을 못 만듦");
  eq((await W(T.owner, "mockList")).status, 200, "원장은 꺼진 영역도 씀(켜기 전 확인용)");
  eq((await W(T.wk, "classMeta")).status, 200, "켜져 있는 영역(수업)은 그대로");
  eq((await W(T.wk, "rulesGet", { course_id: 0 })).json.code === "area_closed", false, "켜져 있는 영역(실전특강 평가)은 그대로");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'scores_mock'`; // 아래 시험은 켠 상태로
  eq((await W(T.vw, "mockList")).status, 200);
}});

Deno.test({ name: "권한: 만들기·설정·삭제는 관리만, 보기는 열람부터, 다른 작업공간·권한 없는 계정은 거절", ...opts, fn: async () => {
  for (const u of ["vw", "ed"]) eq((await W(T[u], "mockCreate", { school_year: 2028, round: 1 })).status, 403, `${u} 만들기`);
  eq((await W(T.wk, "mockList")).status, 403, "실전특강 권한만으로는 모의고사 못 봄");
  eq((await call({ action: "mockList", token: T.adm, ws: "yonsei" })).status, 403, "연세국제 작업공간에는 영역 권한 없음");
  eq((await call({ action: "mockList", token: T.ys, ws: "yonsei" })).status, 403);
  I.e = ok200(await W(T.adm, "mockCreate", { school_year: 2028, round: 1, title: "와이즈만 11.07 모의고사" })).id;
  eq((await W(T.adm, "mockCreate", { school_year: 2028, round: 1 })).status, 409, "같은 학년도·차수 거절");
  const l = ok200(await W(T.vw, "mockList")).rows;
  eq(l.map((x: J) => [x.round, x.title, x.takers]), [[1, "와이즈만 11.07 모의고사", 0]]);
  const g = ok200(await W(T.vw, "mockGet", { id: I.e }));
  eq(g.cutoffs.map((c: J) => c.name), ["서울, 경기, KSA", "인천, 대구, 대전", "광주, 세종"], "새 시험 기본 커트라인 3줄(원본)");
  eq([g.exam.conv, g.exam.areas.math, g.items.math.length], [{ math: "1.2", sci: "2/3" }, ["기하", "조합", "대수"], 0]);
  eq((await call({ action: "mockGet", token: T.adm, ws: "yonsei", id: I.e })).status, 403);
  for (const u of ["vw", "ed"]) eq((await W(T[u], "mockConfigSave", { id: I.e, ...cfg(g), title: "x" })).status, 403, `${u} 설정`);
  for (const u of ["vw", "ed"]) eq((await W(T[u], "mockDelete", { id: I.e, ver: g.exam.ver })).status, 403, `${u} 삭제`);
}});

/** 설정 저장 몸통: 지금 값 그대로 + 고칠 것 */
function cfg(g: J, o: J = {}) {
  return {
    ver: g.exam.ver, revs: g.exam.revs, school_year: g.exam.school_year, round: g.exam.round, title: g.exam.title, date: g.exam.date,
    conv: g.exam.conv, memo: g.exam.memo, areas: g.exam.areas, in_mock_total: g.exam.in_mock_total, class_session_id: g.exam.class_session_id,
    cutoffs: g.cutoffs, items: g.items, ...o,
  };
}

Deno.test({ name: "설정: 영역·문항·배점·환산 비율·커트라인·시행일 저장과 검사", ...opts, fn: async () => {
  let g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  const items = {
    math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }, { no: "3", area: "기하", max: 5.5 }],
    sci: [{ no: "1", area: "물리", max: 10 }, { no: "1-1", area: "화학", max: 10 }],
  };
  const cutoffs = [{ name: "서울, 경기, KSA", math: 30, sci: 15.5, grp: 0 }, { name: "광주", math: 20, sci: null, grp: 3 }, { name: "", math: 1, sci: 1 }];
  for (const [bad, what] of [[{ conv: { math: "0", sci: "2/3" } }, "환산 0"], [{ conv: { math: "1.2a", sci: "2/3" } }, "환산 글자"],
    [{ items: { math: [{ no: "1.1", area: "대수", max: 1 }], sci: [] } }, "문항번호 형식"], [{ items: { math: [{ no: "1", area: "없는영역", max: 1 }], sci: [] } }, "영역 밖"],
    [{ round: 0 }, "차수"], [{ date: "2028-13-01" }, "날짜"], [{ areas: { math: [], sci: ["물리"] } }, "빈 영역"]] as [J, string][]) {
    eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), ...bad })).status, 400, what);
  }
  g = ok200(await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), items, cutoffs, date: "2026-11-07", memo: "메모" }));
  eq(g.items.math.map((x: J) => [x.no, x.area, x.max]), [["1", "대수", 10], ["2", "대수", 10], ["3", "기하", 5.5]]);
  eq(g.cutoffs.map((c: J) => [c.name, c.math, c.sci, c.total, c.grp]), [["서울, 경기, KSA", 30, 15.5, 45.5, 0], ["광주", 20, null, 20, 3]], "이름 없는 줄은 버림, 총점 = 수학+과학");
  eq([g.exam.date, g.exam.memo, g.exam.revs], ["2026-11-07", "메모", { math: 1, sci: 1 }]);
  eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), ver: g.exam.ver - 1 })).status, 409, "다른 관리가 먼저 저장하면 거절");
  I.g = g;
}});

Deno.test({ name: "응시자: 명부 학생 넣기(기본 목록 = 영재학교·과학고 ∪ 실전특강, 검색은 전체), 다른 작업공간 학생 거절, 보존용 기록 이름은 열람에게 가림", ...opts, fn: async () => {
  await sql`insert into people.student_tracks (student_id, track, school_year) values (${S.가}, 'sci', 2028)`;
  eq(ok200(await W(T.ed, "mockStudents", { id: I.e })).rows.map((r: J) => r.name), ["가"], "기본 목록은 지금 구분(영재학교·과학고·실전특강) 학생만");
  eq(ok200(await W(T.ed, "mockStudents", { id: I.e, q: "다" })).rows.map((r: J) => r.name), ["다"], "찾으면 명부 전체");
  eq((await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.Y] })).status, 400, "연세국제 학생 거절");
  eq((await W(T.vw, "mockTakerAdd", { id: I.e, student_ids: [S.가] })).status, 403);
  eq((await W(T.sed, "mockTakerAdd", { id: I.e, student_ids: [S.다] })).status, 403, "송도만 입력 계정은 청라 학생 못 넣음");
  let sh = ok200(await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.가, S.나, S.다, S.라] }));
  sh = ok200(await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.가] }));
  eq(sh.takers.length, 4, "이미 있는 학생은 건너뜀");
  // 보존용 기록(다른 센터의 과거 응시자): 과거 자료용 센터 + 이름 글자만. 화면에서는 만들지 않으므로 직접 넣는다.
  const [pc] = await sql`insert into org.centers (workspace_id, name, kind) values ('weiz', '대치', 'past') returning id`;
  const [k] = await sql`insert into assess.attempts (assessment_id, center_id, taker_name) values (${I.e}, ${pc.id}, '옛응시자') returning id`;
  I.keep = Number(k.id); I.pastCenter = Number(pc.id);
  await rejects(sql`update people.students set center_id = ${pc.id} where id = ${S.가}`, /과거 자료용/);
  const v = ok200(await W(T.vw, "mockGet", { id: I.e })), e = ok200(await W(T.ed, "mockGet", { id: I.e }));
  const kv = v.takers.find((t: J) => t.keep), ke = e.takers.find((t: J) => t.keep);
  eq([kv.name, kv.taker_name, kv.center, kv.center_kind], ["", "", "대치", "past"], "열람에게는 보존용 기록 이름을 보내지 않음");
  eq([ke.name, ke.center_kind], ["옛응시자", "past"]);
  const tr = ok200(await W(T.owner, "studentList", {}));
  ok(!tr.rows.some((r: J) => r.name === "옛응시자"), "보존용 기록은 학생 명부·학생 탭에 없음");
  I.sh = e;
}});

Deno.test({ name: "칸 저장: 만점 초과·음수·글자 거절, 0·소수, 같은 칸 충돌 알림, 동시에 다른 칸은 서로 안 지움", ...opts, fn: async () => {
  const sh = I.sh, it = (s: string, i: number) => sh.items[s][i].id;
  const 가 = taker(sh, "가").id, 나 = taker(sh, "나").id, 다 = taker(sh, "다").id;
  const cell = (u: string, a: number, item: number, value: unknown, from: unknown = null) => W(T[u], "mockCell", { id: I.e, attempt_id: a, item_id: item, value, from });
  eq((await cell("vw", 가, it("math", 0), 5)).status, 403, "열람은 입력 못 함");
  for (const v of [10.5, -1, "abc"]) eq((await cell("ed", 가, it("math", 0), v)).status, 400, `값 ${v}`);
  eq(ok200(await cell("ed", 가, it("math", 0), 10)).value, 10, "만점 그대로는 통과");
  eq(ok200(await cell("ed", 가, it("math", 2), "0")).value, 0, "0점은 0");
  eq(ok200(await cell("ed", 가, it("math", 1), 7.55)).value, 7.6, "소수 첫째 자리");
  // 같은 칸: 두 사람이 빈칸을 보고 동시에 넣음 → 하나는 저장, 하나는 충돌(덮지 않음)
  const both = await Promise.all([cell("ed", 나, it("sci", 0), 3), cell("ed2", 나, it("sci", 0), 4)]);
  eq(both.map((r) => r.status).sort(), [200, 409], "같은 칸은 보호");
  ok(both.find((r) => r.status === 409)!.json.error.includes("다른 분이"));
  // 다른 칸 여러 개를 동시에
  const many = await Promise.all([0, 1, 2].flatMap((i) => [cell("ed", 다, it("math", i), i + 1), cell("ed2", 다, it("sci", Math.min(i, 1)), i === 2 ? null : 2)]));
  eq(many.filter((r) => r.status !== 200).length, 1, "다른 칸은 모두 저장(같은 과학 칸 두 번째 것만 충돌)");
  const g = ok200(await W(T.ed, "mockGet", { id: I.e }));
  eq(taker(g, "다").m, [1, 2, 3], "동시에 넣은 수학 칸 셋 모두 남음");
  eq(taker(g, "가").m, [10, 7.6, 0]);
  // 센터 범위: 송도만 입력 계정은 청라 줄을 못 고침, 보존용 기록은 관리만
  eq((await cell("sed", 다, it("math", 0), 1, 1)).status, 403);
  eq((await cell("ed", I.keep, it("math", 0), 1)).status, 403, "보존용 기록은 입력 권한으로 못 고침");
  eq(ok200(await cell("adm", I.keep, it("math", 0), 9)).value, 9);
  // 빈칸으로 지우기 = 행 삭제
  eq(ok200(await cell("ed", 가, it("math", 2), "", 0)).value, null);
  const [{ n }] = await sql`select count(*)::int as n from assess.item_scores where attempt_id = ${가} and item_id = ${it("math", 2)}`;
  eq(n, 0, "빈칸은 행 없음");
  eq(ok200(await W(T.vw, "mockRev", { id: I.e, ping: true })).revs.math > 0, true);
}});

Deno.test({ name: "붙여넣기: 하나라도 만점 초과면 아무것도 넣지 않고 목록으로 알림(Q-05)", ...opts, fn: async () => {
  const sh = ok200(await W(T.ed, "mockGet", { id: I.e })), 라 = taker(sh, "라").id;
  const cells = sh.items.sci.map((x: J, i: number) => ({ attempt_id: 라, item_id: x.id, value: i === 0 ? 8 : 11 }));
  const r = await W(T.ed, "mockPaste", { id: I.e, cells });
  eq(r.status, 400);
  ok(r.json.error.includes("라 1-1번") && r.json.error.includes("만점(10) 초과"), r.json.error);
  eq(taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").s, [null, null], "앞의 맞는 칸도 안 들어감");
  cells[1].value = 9.5;
  eq(taker(ok200(await W(T.ed, "mockPaste", { id: I.e, cells })), "라").s, [8, 9.5]);
}});

Deno.test({ name: "검수 C: 같은 칸 동시 저장 40회 — 매번 한쪽만 저장되고 다른 쪽은 충돌 알림(서버가 응시 줄을 잠금)", ...opts, fn: async () => {
  const sh = ok200(await W(T.ed, "mockGet", { id: I.e })), 라 = taker(sh, "라").id, item = sh.items.math[2].id;
  let wins = 0;
  for (let n = 0; n < 40; n++) {
    const now = taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").m[2];
    if (now != null) ok200(await W(T.adm, "mockCell", { id: I.e, attempt_id: 라, item_id: item, value: "", from: now }));
    const rs = await Promise.all([3, 4].map((v, i) => W(i ? T.ed2 : T.ed, "mockCell", { id: I.e, attempt_id: 라, item_id: item, value: v, from: null })));
    eq(rs.map((r) => r.status).sort(), [200, 409], `${n}번째: ${JSON.stringify(rs.map((r) => r.json))}`);
    const won = rs.find((r) => r.status === 200)!.json.value;
    eq(taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").m[2], won, "저장된 값 = 이긴 쪽 값");
    wins++;
  }
  eq(wins, 40);
  const last = taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").m[2];
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: 라, item_id: item, value: last, from: last }), "같은 값 다시 보내기는 그대로 통과(연결 끊김 뒤 다시 보내기)");
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: 라, item_id: item, value: "", from: last }));
}});

Deno.test({ name: "검수 A·B: 붙여넣기 5,000칸 넘으면 말없이 자르지 않고 전부 거절, 남이 그사이 바꾼 칸은 덮지 않고 전부 거절+목록, 빈칸 붙여넣기는 지움", ...opts, fn: async () => {
  const sh = ok200(await W(T.ed, "mockGet", { id: I.e })), 라 = taker(sh, "라").id, [s0, s1] = sh.items.sci.map((x: J) => x.id);
  const [{ n: logs0 }] = await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${I.e}`;
  const many = Array.from({ length: 5001 }, () => ({ attempt_id: 라, item_id: s0, value: 1, from: 8 }));
  const big = await W(T.ed, "mockPaste", { id: I.e, cells: many });
  eq([big.status, big.json.code], [400, "too_many"]);
  ok(big.json.error.includes("5000칸까지") && big.json.error.includes("5001"), big.json.error);
  const [{ n: logs1 }] = await sql`select count(*)::int as n from assess.attempt_log where assessment_id = ${I.e}`;
  eq([taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").s, logs1], [[8, 9.5], logs0], "하나도 안 들어감");
  // 다른 분(ed)이 라 과학 1번을 8 → 6 으로 바꾼 뒤, 옛 화면(8 을 보던)의 ed2 가 붙여넣기
  ok200(await W(T.ed, "mockCell", { id: I.e, attempt_id: 라, item_id: s0, value: 6, from: 8 }));
  const stale = await W(T.ed2, "mockPaste", { id: I.e, cells: [{ attempt_id: 라, item_id: s0, value: 1, from: 8 }, { attempt_id: 라, item_id: s1, value: 2, from: 9.5 }] });
  eq([stale.status, stale.json.code], [409, "cell_conflict"]);
  ok(stale.json.error.includes("라 1번(지금 6)"), stale.json.error);
  eq(taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").s, [6, 9.5], "충돌이 하나라도 있으면 다른 칸도 안 들어감");
  const r = ok200(await W(T.ed2, "mockPaste", { id: I.e, cells: [{ attempt_id: 라, item_id: s0, value: "", from: 6 }, { attempt_id: 라, item_id: s1, value: 2, from: 9.5 }] }));
  eq([taker(r, "라").s, r.changed], [[null, 2], 2], "빈칸 붙여넣기 = 지움(행 없음)");
  const [{ n }] = await sql`select count(*)::int as n from assess.item_scores where attempt_id = ${라} and item_id = ${s0}`;
  eq(n, 0);
  const lg = await sql`select before, after from assess.attempt_log where attempt_id = ${라} and field = 'paste' order by id desc limit 2`;
  eq(lg.map((x) => [x.before, x.after]).sort(), [[6, null], [9.5, 2]], "붙여넣기도 칸 기록");
  ok200(await W(T.ed, "mockPaste", { id: I.e, cells: [{ attempt_id: 라, item_id: s0, value: 8, from: null }, { attempt_id: 라, item_id: s1, value: 9.5, from: 2 }] }));
}});

Deno.test({ name: "설정 충돌: 배점을 줄여 넣은 점수가 넘치면 거절+목록, 그사이 다른 사람이 그 과목 점수를 넣었으면 거절", ...opts, fn: async () => {
  let g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  const lower = { math: g.items.math.map((x: J, i: number) => (i === 0 ? { ...x, max: 5 } : x)), sci: g.items.sci };
  const r = await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), items: lower });
  eq([r.status, r.json.code], [400, "over_max"]);
  ok(r.json.error.includes("수학 1번(배점 5) 2명"), r.json.error);
  // 관리가 설정 화면을 연 뒤 입력 선생님이 과학 점수를 넣음 → 과학 문항을 바꾼 저장은 거절, 수학만 바꾼 저장은 통과
  await W(T.ed, "mockCell", { id: I.e, attempt_id: taker(g, "가").id, item_id: g.items.sci[1].id, value: 1, from: null });
  const addSci = { math: g.items.math, sci: [...g.items.sci, { no: "2", area: "물리", max: 5 }] };
  eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), items: addSci })).status, 409, "과학 변경 번호 충돌");
  const addMath = { math: [...g.items.math, { no: "4", area: "조합", max: 4 }], sci: g.items.sci };
  g = ok200(await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), items: addMath }));
  eq(g.items.math.length, 4);
  eq(taker(g, "가").m, [10, 7.6, null, null], "문항을 더해도 넣은 점수는 그대로");
  I.g = g;
}});

Deno.test({ name: "칸 기록과 되돌리기(관리만): 그 뒤 또 바뀐 칸은 거절", ...opts, fn: async () => {
  const lg = ok200(await W(T.ed, "mockLog", { id: I.e })).rows;
  ok(lg.length > 5);
  const last = lg.find((x: J) => x.field === "score" && x.who === "가" && x.after === 1);
  eq((await W(T.ed, "mockRevert", { id: I.e, log_id: last.id })).status, 403, "입력은 되돌리기 못 함");
  eq(ok200(await W(T.adm, "mockRevert", { id: I.e, log_id: last.id })).value, null);
  eq((await W(T.adm, "mockRevert", { id: I.e, log_id: last.id })).status, 409, "이미 바뀐 칸");
}});

Deno.test({ name: "학년·응시자 빼기, 시험 종류는 응시 줄이 있으면 못 바꿈(트리거)", ...opts, fn: async () => {
  const g = ok200(await W(T.ed, "mockGet", { id: I.e })), 라 = taker(g, "라");
  eq(ok200(await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver, grade: "중1" })).grade, "중1");
  eq((await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver, grade: "중2" })).status, 409);
  eq((await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver + 1, grade: "고1" })).status, 400);
  eq((await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: I.keep })).status, 403, "보존용 기록 빼기는 관리만");
  eq(ok200(await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: 라.id })).takers.length, 4);
  await rejects(sql`update assess.assessments set kind = 'naesin' where id = ${I.e}`, /종류를 바꿀 수 없습니다/);
  const [x] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2030, 1) returning id`;
  // 응시 줄이 없으면 바꿀 수 있다(0014 부터 내신은 센터·학기·시험·과목이 있어야 함)
  await sql`update assess.assessments set kind = 'naesin', semester = 1, period = '중간', subject = '수학',
              center_id = (select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by id limit 1) where id = ${x.id}`;
  await sql`delete from assess.assessments where id = ${x.id}`;
}});

Deno.test({ name: "실전특강 연결(Q-01): 관리가 한 번 이으면 실전특강 쪽 모의 칸은 읽기 전용, 서버·DB 가 저장 거절, 값이 같음, 커트라인 그룹", ...opts, fn: async () => {
  const wk = T.wk;
  ok200(await W(wk, "classSetup", { kind: "course", name: "2028 영재학교반" }));
  I.course = ok200(await W(wk, "classMeta")).courses[0].id;
  ok200(await W(wk, "classSetup", { kind: "term", course_id: I.course, name: "1차" }));
  for (const [name, category] of [["대수", "수학"], ["물리", "과학"]]) ok200(await W(wk, "classSetup", { kind: "subject", course_id: I.course, name, category }));
  ok200(await W(wk, "classSetup", { kind: "class", course_id: I.course, name: "W1반" }));
  const m = ok200(await W(wk, "classMeta"));
  I.term = m.terms[0].id; I.A = m.classes[0].id;
  const sub = (n: string) => m.subjects.find((x: J) => x.name === n).id;
  const mk = (d: string, s: string, mock: boolean, week_label: string) => W(wk, "sessionSave", { term_id: I.term, on_date: d, start_t: "09:00", end_t: "12:00", mock, week_label, cells: [{ class_id: I.A, subject_id: sub(s) }] });
  // 모의 1회 = 11월 1주(대수 토·물리 일, 대수 회차만 시험에 잇는다), 2주 = 모의 아님, 모의 2회 = 11월 3주
  ok200(await mk("2026-11-07", "대수", true, "11월 1주")); ok200(await mk("2026-11-08", "물리", true, "11월 1주"));
  ok200(await mk("2026-11-14", "대수", false, "11월 2주")); ok200(await mk("2026-11-21", "대수", true, "11월 3주"));
  const ct = ok200(await W(wk, "classTerm", { term_id: I.term }));
  const ss = ct.sessions.sort((a: J, b: J) => a.on_date.localeCompare(b.on_date));
  I.s1 = ss[0].id; I.s2 = ss[1].id; I.plain = ss[2].id;
  for (const n of ["가", "다"]) {
    await W(wk, "rosterAdd", { course_id: I.course, student_ids: [S[n]] });
    const r = ok200(await W(wk, "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === S[n]);
    ok200(await W(wk, "rosterSave", { course_id: I.course, student_id: S[n], ver: r.ver, class_id: I.A }));
  }
  // 잇기 전 검사: 입력 권한은 못 잇고, 모의가 아닌 회차·반영 안 함 시험은 못 잇고, 실전특강 쪽에 이미 모의 점수가 있으면 못 이음
  let g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), class_session_id: I.plain })).status, 400, "모의 아닌 회차");
  eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), class_session_id: I.s1, in_mock_total: false })).status, 400, "형성평가(반영 안 함)");
  ok200(await W(wk, "recordSave", { session_id: I.s1, class_id: I.A, student_id: S.가, field: "mock", value: 5 }));
  const busy = await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), class_session_id: I.s1 });
  ok(busy.status === 400 && busy.json.error.includes("1칸"), JSON.stringify(busy.json));
  ok200(await W(wk, "recordSave", { session_id: I.s1, class_id: I.A, student_id: S.가, field: "mock", value: "" }));
  g = ok200(await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), class_session_id: I.s1 }));
  eq(g.exam.link.on_date, "2026-11-07");
  await rejects(sql`update assess.assessments set class_session_id = ${I.plain} where id = ${I.e}`, /모의 회차만/);
  // 실전특강 입력표: 모의 원점수 = 대수 영역 점수 합(가 10+7.6=17.6, 다 1+2=3), 만점 = 대수 영역 만점 20
  const sheet = ok200(await W(wk, "weeklySheet", { session_id: I.s1, class_id: I.A }));
  ok(sheet.info.linked.includes("2028학년도 1차"));
  eq(sheet.info.mock_max, 20);
  const v = (sid: string) => sheet.records.find((r: J) => r.student_id === sid)?.mock;
  eq([v(S.가), v(S.다)], [17.6, 3], "실전특강 쪽 값 = 모의고사 영역 점수 합");
  // 저장 거절: 서버(입력표·붙여넣기·만점) + DB 트리거(다른 경로)
  eq((await W(wk, "recordSave", { session_id: I.s1, class_id: I.A, student_id: S.가, field: "mock", value: 3 })).status, 400);
  eq((await W(wk, "recordsPaste", { session_id: I.s1, class_id: I.A, field: "mock", rows: [{ student_id: S.가, value: 3 }] })).status, 400);
  eq((await W(wk, "mockMaxSave", { term_id: I.term, session_id: I.s1, subject_id: sub("대수"), max_score: 40 })).status, 400);
  ok200(await W(wk, "recordSave", { session_id: I.s1, class_id: I.A, student_id: S.가, field: "test", value: 80 }), "모의 말고 다른 칸은 그대로 입력");
  await rejects(sql`update class.records set mock = 1 where session_id = ${I.s1}`, /연결된 회차/);
  await rejects(sql`insert into class.mock_max (session_id, subject_id, max_score) values (${I.s1}, ${sub("대수")}, 40)`, /연결된 회차/);
  const mx = ok200(await W(wk, "mockMaxList", { term_id: I.term })).rows.find((r: J) => r.session_id === I.s1);
  eq([mx.max_score, !!mx.linked], [20, true]);
  // 연결 안 된 회차(물리)는 지금처럼 입력
  ok200(await W(wk, "recordSave", { session_id: I.s2, class_id: I.A, student_id: S.가, field: "mock", value: 7 }));
  ok200(await W(wk, "mockMaxSave", { term_id: I.term, session_id: I.s2, subject_id: sub("물리"), max_score: 10 }));
  // 평가 계산(모의 종합)도 같은 값: 대수 17.6/20 → 88%
  const ev = ok200(await W(wk, "evalClass", { term_id: I.term, class_id: I.A }));
  const row = ev.rows.find((r: J) => r.student_id === S.가);
  eq(row.raw[1][sub("대수")], 17.6, `모의 1회 대수 원점수 = 모의고사 대수 영역 합 (${JSON.stringify(row.raw)})`);
  eq(row.raw[1][sub("물리")], 7, "연결 안 된 물리 회차는 실전특강 쪽 값");
  eq(Math.round(row.trend[0].math * 1e6) / 1e6, 88, `모의 수학 % = 17.6 ÷ 20 × 100 (${JSON.stringify(row.trend)})`);
  // 커트라인: 그룹 번호 줄(서울·경기·KSA = 0 → 45.5, 광주 = 3 → 20)이 그 모의 회차(1회)의 안전선, 실전특강 쪽 입력은 거절
  const cut = ev.cut;
  eq([cut[1][0], cut[1][3]], [45.5, 20]);
  eq((await W(wk, "cutSave", { term_id: I.term, round: 1, grp: 1, value: 100 })).status, 400);
  ok200(await W(wk, "cutSave", { term_id: I.term, round: 2, grp: 1, value: 100 }), "연결 안 된 회차는 지금처럼");
  // 다른 시험이 같은 회차에 이어지지 않음
  const e2 = ok200(await W(T.adm, "mockCreate", { school_year: 2028, round: 2, copy_from: I.e })).id;
  const g2 = ok200(await W(T.adm, "mockGet", { id: e2 }));
  eq([g2.items.math.length, g2.cutoffs.map((c: J) => c.math), g2.exam.date], [4, [null, null], ""], "앞 차수 복사: 문항 복사, 커트라인 값·시행일 비움");
  eq((await W(T.adm, "mockConfigSave", { id: e2, ...cfg(g2), class_session_id: I.s1 })).status, 409);
  // 시험 삭제(표시만) → 연결이 풀리고 실전특강 쪽은 다시 입력 가능
  eq((await W(T.adm, "mockDelete", { id: e2, ver: g2.exam.ver })).status, 200);
  g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  ok200(await W(T.adm, "mockDelete", { id: I.e, ver: g.exam.ver }));
  eq((await W(T.vw, "mockGet", { id: I.e })).status, 404);
  const [d] = await sql`select status, class_session_id from assess.assessments where id = ${I.e}`;
  eq([d.status, d.class_session_id], ["deleted", null], "지우지 않고 삭제 표시(응시 줄·점수는 남음)");
  ok200(await W(wk, "recordSave", { session_id: I.s1, class_id: I.A, student_id: S.가, field: "mock", value: 3 }));
}});

Deno.test({ name: "확인 검수 3: 시험 설정 저장(두 과목 문항 더하기·지우기)과 두 과목 붙여넣기·칸 저장이 겹쳐도 교착(500) 없이 차례로 처리", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2029, round: 1, title: "동시" })).id;
  let g = ok200(await W(T.adm, "mockGet", { id }));
  const mk = (n: number, area: string) => Array.from({ length: n }, (_, i) => ({ no: String(i + 1), area, max: 10 }));
  g = ok200(await W(T.adm, "mockConfigSave", { id, ...cfg(g), items: { math: mk(8, "대수"), sci: mk(8, "물리") } }));
  g = ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: [S.가, S.나, S.다, S.라] }));
  const codes: number[] = [];
  for (let n = 0; n < 15; n++) {
    g = ok200(await W(T.adm, "mockGet", { id }));
    const items = { // 두 과목 모두: 첫 문항 지우고 새 문항 하나 더함(점수도 같이 지워짐)
      math: [...g.items.math.slice(1), { no: String(100 + n), area: "대수", max: 10 }],
      sci: [...g.items.sci.slice(1), { no: String(100 + n), area: "물리", max: 10 }],
    };
    const cells = g.takers.flatMap((t: J) => (["math", "sci"] as const).flatMap((sb) => g.items[sb].map((it: J, i: number) => ({ attempt_id: t.id, item_id: it.id, value: (n + i) % 10, from: (sb === "math" ? t.m : t.s)[i] }))));
    const t0 = g.takers[0];
    const rs = await Promise.all([
      W(T.adm, "mockConfigSave", { id, ...cfg(g), items }),
      W(T.ed, "mockPaste", { id, cells }),
      W(T.ed2, "mockPaste", { id, cells: [...cells].reverse() }),
      W(T.ed2, "mockCell", { id, attempt_id: t0.id, item_id: g.items.sci.at(-1).id, value: 1, from: t0.s.at(-1) }),
    ]);
    for (const r of rs) { codes.push(r.status); ok([200, 404, 409].includes(r.status), `${n}번째: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); }
  }
  eq(codes.filter((c) => c >= 500).length, 0, "서버 오류(교착) 0");
  // 잠금 순서: 쓰기 액션은 맨 먼저 시험 줄을 잠근다 → 다른 쪽이 시험 줄을 잡고 있으면 칸 저장·붙여넣기·설정 저장 모두 거기서 기다린다
  g = ok200(await W(T.adm, "mockGet", { id }));
  const t1 = g.takers[1];
  let settled = 0;
  await sql.begin(async (tx) => {
    await tx`select id from assess.assessments where id = ${id} for no key update`;
    const pend = [
      W(T.ed, "mockCell", { id, attempt_id: t1.id, item_id: g.items.math[0].id, value: 9, from: t1.m[0] }),
      W(T.adm, "mockConfigSave", { id, ...cfg(g), memo: "잠금" }),
    ].map((p) => p.then((r) => { settled++; return r; }));
    await new Promise((ok) => setTimeout(ok, 700));
    eq(settled, 0, "시험 줄이 잠겨 있는 동안 쓰기는 기다림");
    // 기다리는 칸 저장은 아직 응시 줄을 잡지 않았어야 함(시험 줄 → 응시 줄 순서). 응시 줄을 먼저 잡았다면 nowait 가 실패한다
    await tx`select id from assess.attempts where id = ${t1.id} for update nowait`;
    pend.forEach((p) => void p);
    (globalThis as J).__pend = pend;
  });
  const after = await Promise.all((globalThis as J).__pend as Promise<{ status: number }>[]);
  eq(after.map((r) => r.status), [200, 200], "잠금이 풀리면 차례로 처리");
  ok(codes.filter((c) => c === 200).length >= 15, `성공 ${codes.filter((c) => c === 200).length}`);
}});

Deno.test({ name: "새 표 RLS·공개 키 권한 0, migration 0013 다시 실행해도 자료 그대로", ...opts, fn: async () => {
  const [r] = await sql`select relrowsecurity from pg_class where oid = 'assess.viewers'::regclass`;
  eq(r.relrowsecurity, true);
  const g = await sql`select grantee, privilege_type from information_schema.role_table_grants where table_schema = 'assess' and grantee in ('anon', 'authenticated')`;
  eq(g.length, 0);
  const before = await sql`select count(*)::int as n from assess.item_scores`;
  await sql.file(new URL("../../supabase/migrations/0013_mock_input.sql", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  eq(await sql`select count(*)::int as n from assess.item_scores`, before);
  const [w] = await sql`select ready from core.workspace_areas where workspace_id = 'weiz' and area = 'scores_mock'`;
  eq(w.ready, true, "migration 을 다시 실행해도 영역 켜기(ready)는 바꾸지 않음(위 시험에서 켠 값 그대로)");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
