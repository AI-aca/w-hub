// 4-B 서버 시험: 성적 › 모의고사(영역 scores_mock). 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
//   권한(Q-03: 열람 = 보기, 입력 = 점수 입력, 관리 = 만들기·설정·삭제·되돌리기) · 작업공간 · 센터 범위 · 보존용 기록 이름 가림 ·
//   칸 저장·만점 초과 거절(Q-05)·같은 칸 충돌·동시에 다른 칸 · 붙여넣기 전부 아니면 없음 · 배점 줄이기 거절 · 과목 변경 번호 충돌 ·
//   한 곳 입력(문서 61: 실전특강 연결 없음, 수업 화면 읽기 mockScoresOf) · 종류 바꾸기 트리거 · 삭제 표시 · RLS · 0013 다시 실행.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { cutLimit, overCuts } from "../../supabase/functions/api/lib/mock_dup.ts";
import { dayOut, newOut } from "../../supabase/functions/api/lib/mock_year.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import type { Tx } from "../../supabase/functions/api/lib/db.ts";
import { examOf, loadSheet, toCalc } from "../../supabase/functions/api/lib/mock_data.ts";
import { calc } from "../../supabase/functions/api/lib/mock_calc.ts";
import { cutBySchool } from "../../supabase/functions/api/lib/weekly_admit.ts";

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

Deno.test({ name: "준비: 계정(열람·입력·관리·소라만 입력·수업만·작업공간 B)과 학생, 시험 하나", ...opts, fn: async () => {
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

Deno.test({ name: "권한: 만들기·설정은 입력부터, 삭제는 관리만, 보기는 열람부터, 다른 작업공간·권한 없는 계정은 거절", ...opts, fn: async () => {
  eq((await W(T.vw, "mockCreate", { school_year: 2028, round: 1 })).status, 403, "열람은 만들기 못 함");
  const mine = ok200(await W(T.ed, "mockCreate", { school_year: 2031, round: 1, title: "가상 입력선생 시험" })).id; // 옛 사이트처럼 입력 권한도 만들기·설정(지우기는 관리)
  const mg = ok200(await W(T.ed, "mockGet", { id: mine }));
  eq(ok200(await W(T.ed, "mockConfigSave", { id: mine, ...cfg(mg), memo: "입력이 고침" })).exam.memo, "입력이 고침", "입력 권한의 설정 저장");
  eq((await W(T.ed, "mockDelete", { id: mine, ver: ok200(await W(T.ed, "mockGet", { id: mine })).exam.ver })).status, 403, "자기가 만든 시험도 입력은 삭제 못 함");
  ok200(await W(T.adm, "mockDelete", { id: mine, ver: ok200(await W(T.adm, "mockGet", { id: mine })).exam.ver }));
  eq((await W(T.wk, "mockList")).status, 403, "실전특강 권한만으로는 모의고사 못 봄");
  eq((await call({ action: "mockList", token: T.adm, ws: "yonsei" })).status, 403, "작업공간 B에는 영역 권한 없음");
  eq((await call({ action: "mockList", token: T.ys, ws: "yonsei" })).status, 403);
  I.e = ok200(await W(T.adm, "mockCreate", { school_year: 2028, round: 1, title: "가상 11.07 모의고사" })).id;
  eq((await W(T.adm, "mockCreate", { school_year: 2028, round: 1 })).status, 409, "같은 학년도·차수 거절");
  const l = ok200(await W(T.vw, "mockList")).rows;
  eq(l.map((x: J) => [x.round, x.title, x.takers]), [[1, "가상 11.07 모의고사", 0]]);
  const g = ok200(await W(T.vw, "mockGet", { id: I.e }));
  eq(g.cutoffs.map((c: J) => c.name), ["서울, 경기, KSA", "인천, 대구, 대전", "광주, 세종"], "새 시험 기본 커트라인 3줄(원본)");
  eq([g.exam.conv, g.exam.areas.math, g.items.math.length], [{ math: "1.2", sci: "2/3" }, ["기하", "조합", "대수"], 0]);
  eq((await call({ action: "mockGet", token: T.adm, ws: "yonsei", id: I.e })).status, 403);
  eq((await W(T.vw, "mockConfigSave", { id: I.e, ...cfg(g), title: "x" })).status, 403, "열람은 설정 못 함");
  for (const u of ["vw", "ed"]) eq((await W(T[u], "mockDelete", { id: I.e, ver: g.exam.ver })).status, 403, `${u} 삭제`);
}});

/** 설정 저장 몸통: 지금 값 그대로 + 고칠 것 */
function cfg(g: J, o: J = {}) {
  return {
    ver: g.exam.ver, revs: g.exam.revs, school_year: g.exam.school_year, round: g.exam.round, title: g.exam.title, date: g.exam.date,
    conv: g.exam.conv, memo: g.exam.memo, areas: g.exam.areas, in_mock_total: g.exam.in_mock_total,
    cutoffs: g.cutoffs, items: g.items, ...o,
  };
}

Deno.test({ name: "설정: 영역·문항·배점·환산 비율·커트라인·시행일 저장과 검사", ...opts, fn: async () => {
  let g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  const items = {
    math: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }, { no: "3", area: "기하", max: 5.5 }],
    sci: [{ no: "1", area: "물리", max: 10 }, { no: "1-1", area: "화학", max: 10 }],
  };
  const cutoffs = [{ name: "서울, 경기, KSA", math: 30, sci: 15.5 }, { name: "광주", math: 20, sci: null }, { name: "", math: 1, sci: 1 }];
  for (const [bad, what] of [[{ conv: { math: "0", sci: "2/3" } }, "환산 0"], [{ conv: { math: "1.2a", sci: "2/3" } }, "환산 글자"],
    [{ items: { math: [{ no: "1.1", area: "대수", max: 1 }], sci: [] } }, "문항번호 형식"], [{ items: { math: [{ no: "1", area: "없는영역", max: 1 }], sci: [] } }, "영역 밖"],
    [{ round: 0 }, "차수"], [{ date: "2028-13-01" }, "날짜"], [{ areas: { math: [], sci: ["물리"] } }, "빈 영역"]] as [J, string][]) {
    eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), ...bad })).status, 400, what);
  }
  g = ok200(await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), items, cutoffs, date: "2026-11-07", memo: "메모" }));
  eq(g.items.math.map((x: J) => [x.no, x.area, x.max]), [["1", "대수", 10], ["2", "대수", 10], ["3", "기하", 5.5]]);
  eq(g.cutoffs.map((c: J) => [c.name, c.math, c.sci, c.total]), [["서울, 경기, KSA", 30, 15.5, 45.5], ["광주", 20, null, 20]], "이름 없는 줄은 버림, 총점 = 수학+과학");
  eq([g.exam.date, g.exam.memo, g.exam.revs], ["2026-11-07", "메모", { math: 1, sci: 1 }]);
  eq((await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), ver: g.exam.ver - 1 })).status, 409, "다른 관리가 먼저 저장하면 거절");
  I.g = g;
}});

Deno.test({ name: "응시자: 명부 학생 넣기(기본 목록 = 영재학교·과학고 ∪ 실전특강, 검색은 전체), 다른 작업공간 학생 거절, 보존용 기록 이름은 열람에게 가림", ...opts, fn: async () => {
  await sql`insert into people.student_tracks (student_id, track, school_year) values (${S.가}, 'sci', 2028)`;
  eq(ok200(await W(T.ed, "mockStudents", { id: I.e })).rows.map((r: J) => r.name), ["가"], "기본 목록은 지금 구분(영재학교·과학고·실전특강) 학생만");
  eq(ok200(await W(T.ed, "mockStudents", { id: I.e, q: "다" })).rows.map((r: J) => r.name), ["다"], "찾으면 명부 전체");
  eq((await W(T.ed, "mockTakerAdd", { id: I.e, student_ids: [S.Y] })).status, 400, "작업공간 B 학생 거절");
  eq((await W(T.vw, "mockTakerAdd", { id: I.e, student_ids: [S.가] })).status, 403);
  eq((await W(T.sed, "mockTakerAdd", { id: I.e, student_ids: [S.다] })).status, 403, "소라만 입력 계정은 다래 학생 못 넣음");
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
  await race(["mockCell"], { statuses: [200, 409], calls: [() => cell("ed", 나, it("sci", 0), 3), () => cell("ed2", 나, it("sci", 0), 4)],
    check: (both) => ok(both.find((r) => r.status === 409)!.json.error.includes("다른 분이")) });
  // 다른 칸 여러 개를 동시에
  await race(["mockCell"], { ok: 5, flip: false, calls: [0, 1, 2].flatMap((i) => [() => cell("ed", 다, it("math", i), i + 1), () => cell("ed2", 다, it("sci", Math.min(i, 1)), i === 2 ? null : 2)]) }); // 다른 칸은 모두 저장(같은 과학 칸 두 번째 것만 충돌)
  const g = ok200(await W(T.ed, "mockGet", { id: I.e }));
  eq(taker(g, "다").m, [1, 2, 3], "동시에 넣은 수학 칸 셋 모두 남음");
  eq(taker(g, "가").m, [10, 7.6, 0]);
  // 센터 범위: 소라만 입력 계정은 다래 줄을 못 고침, 보존용 기록은 관리만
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
  for (const [v, why] of [["7점", "숫자가 아닙니다"], [-1, "음수입니다"], [11, "만점(10) 초과"]]) { // 칸 하나의 거절 글도 온전한 문장(틀88)
    const x = await W(T.ed, "mockCell", { id: I.e, attempt_id: 라, item_id: sh.items.sci[0].id, value: v, from: null });
    eq([x.status, String(x.json.error).endsWith(`: ${why}. 저장하지 않았습니다.`)], [400, true], x.json.error);
  }
  const r = await W(T.ed, "mockPaste", { id: I.e, cells });
  eq(r.status, 400);
  ok(r.json.error.includes("라 1-1번") && r.json.error.includes("만점(10) 초과"), r.json.error);
  eq(taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").s, [null, null], "앞의 맞는 칸도 안 들어감");
  // 새 화면(skip_bad): 틀린 칸만 빼고 넣고, 뺀 칸이 누구 · 몇 번 · 왜인지 돌려준다(원본 onGridPaste 와 같음). 이미 있던 점수는 그대로
  const some = ok200(await W(T.ed, "mockPaste", { id: I.e, cells, skip_bad: true }));
  eq([taker(some, "라").s, some.changed, some.skipped], [[8, null], 1, [{ attempt_id: cells[1].attempt_id, item_id: cells[1].item_id, who: "라", subj: "sci", no: sh.items.sci[1].no, value: String(cells[1].value), why: "만점(10) 초과" }]]);
  const odd = [{ ...cells[0], value: "여덟", from: 8 }, { ...cells[1], value: -1 }];
  const none = ok200(await W(T.ed, "mockPaste", { id: I.e, cells: odd, skip_bad: true }));
  eq([taker(none, "라").s, none.changed, none.skipped.map((x: J) => [x.value, x.why])], [[8, null], 0, [["여덟", "숫자가 아닙니다"], ["-1", "음수입니다"]]], "모두 틀리면 아무 칸도 안 바뀌고 있던 점수도 그대로");
  eq((await W(T.ed2, "mockPaste", { id: I.e, cells: [{ ...cells[0], value: 3, from: 1 }, cells[1]], skip_bad: true })).json.code, "cell_conflict", "그사이 바뀐 칸이 섞이면 전처럼 아무것도 안 넣음");
  ok200(await W(T.ed, "mockPaste", { id: I.e, cells: [{ ...cells[0], value: "", from: 8 }] }));
  cells[1].value = 9.5;
  eq(taker(ok200(await W(T.ed, "mockPaste", { id: I.e, cells })), "라").s, [8, 9.5]);
}});

Deno.test({ name: "검수 C: 같은 칸 동시 저장 40회 — 매번 한쪽만 저장되고 다른 쪽은 충돌 알림(서버가 응시 줄을 잠금)", ...opts, fn: async () => {
  const sh = ok200(await W(T.ed, "mockGet", { id: I.e })), 라 = taker(sh, "라").id, item = sh.items.math[2].id;
  const rep = await race(["mockCell"], {
    rounds: 40, statuses: [200, 409],
    setup: async () => {
      const now = taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").m[2];
      if (now != null) ok200(await W(T.adm, "mockCell", { id: I.e, attempt_id: 라, item_id: item, value: "", from: now }));
    },
    calls: [3, 4].map((v, i) => () => W(i ? T.ed2 : T.ed, "mockCell", { id: I.e, attempt_id: 라, item_id: item, value: v, from: null })),
    check: async (rs) => eq(taker(ok200(await W(T.ed, "mockGet", { id: I.e })), "라").m[2], rs.find((r) => r.status === 200)!.json.value, "저장된 값 = 이긴 쪽 값"),
  });
  eq(rep.count.ok, 40);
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

Deno.test({ name: "칸 기록과 되돌리기(입력부터 · 보존용 기록은 관리만): 그 뒤 또 바뀐 칸은 거절", ...opts, fn: async () => {
  const lg = ok200(await W(T.ed, "mockLog", { id: I.e })).rows;
  ok(lg.length > 5);
  const last = lg.find((x: J) => x.field === "score" && x.who === "가" && x.after === 1);
  eq((await W(T.vw, "mockRevert", { id: I.e, log_id: last.id })).status, 403, "열람은 되돌리기 못 함");
  const undo = async (u: string, id: number) => ok200(await W(T[u], "mockLog", { id: I.e, v: 2 })).rows.find((x: J) => x.id === id)?.can_undo;
  eq([await undo("ed", last.id), await undo("adm", last.id)], [true, true], "바뀐 내역의 되돌리기 표시도 같음");
  // 보존용 기록 칸은 점수처럼 관리만
  const g0 = ok200(await W(T.adm, "mockGet", { id: I.e })), kid = g0.items.math[0].id, k0 = taker(g0, "보존용 기록")?.m?.[0] ?? g0.takers.find((x: J) => x.id === I.keep).m[0];
  ok200(await W(T.adm, "mockCell", { id: I.e, attempt_id: I.keep, item_id: kid, value: k0 === 1 ? 2 : 1, from: k0 }));
  const kl = ok200(await W(T.ed, "mockLog", { id: I.e, v: 2 })).rows.find((x: J) => x.attempt_id === I.keep && x.item_id === kid).id;
  eq([await undo("ed", kl), await undo("adm", kl)], [false, true], "보존용 기록 되돌리기 표시는 관리만");
  eq((await W(T.ed, "mockRevert", { id: I.e, log_id: kl })).status, 403, "보존용 기록 되돌리기는 관리만");
  ok200(await W(T.adm, "mockRevert", { id: I.e, log_id: kl }));
  eq(ok200(await W(T.ed, "mockRevert", { id: I.e, log_id: last.id })).value, null);
  eq((await W(T.adm, "mockRevert", { id: I.e, log_id: last.id })).status, 409, "이미 바뀐 칸");
}});

Deno.test({ name: "학년·응시자 빼기, 시험 종류는 응시 줄이 있으면 못 바꿈(트리거)", ...opts, fn: async () => {
  const g = ok200(await W(T.ed, "mockGet", { id: I.e })), 라 = taker(g, "라");
  eq(ok200(await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver, grade: "중1" })).grade, "중1");
  eq(ok200(await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver + 1, grade: "중3" })).grade, "중3");
  // 바뀐 내역의 앞 학년: 새 기록은 적힌 값 · 앞 학년이 없는 옛 기록은 바로 앞 기록에서
  const hist = async () => ok200(await W(T.ed, "mockLog", { id: I.e, v: 2, kind: "taker", attempt_id: 라.id })).rows.filter((x: J) => x.kind === "grade").slice(0, 2).map((x: J) => [x.before, x.after]);
  const want = [["중1", "중3"], [라.grade || null, "중1"]];
  eq(await hist(), want);
  await sql`update assess.attempt_log set before = null where assessment_id = ${I.e} and attempt_id = ${라.id} and field = 'grade'`;
  eq((await hist())[0], want[0], "옛 기록");
  eq((await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver, grade: "중2" })).status, 409);
  eq((await W(T.ed, "mockTakerSave", { id: I.e, attempt_id: 라.id, ver: 라.ver + 2, grade: "고1" })).status, 400);
  eq((await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: I.keep })).status, 403, "보존용 기록 빼기는 관리만");
  eq(ok200(await W(T.ed, "mockTakerDelete", { id: I.e, attempt_id: 라.id })).takers.length, 4);
  await rejects(sql`update assess.assessments set kind = 'naesin' where id = ${I.e}`, /종류를 바꿀 수 없습니다/);
  const [x] = await sql`insert into assess.assessments (workspace_id, kind, school_year, round) values ('weiz', 'mock', 2030, 1) returning id`;
  // 응시 줄이 없으면 바꿀 수 있다(0014 부터 내신은 센터·학기·시험·과목이 있어야 함)
  await sql`update assess.assessments set kind = 'naesin', semester = 1, period = '중간', subject = '수학',
              center_id = (select id from org.centers where workspace_id = 'weiz' and kind = 'current' order by id limit 1) where id = ${x.id}`;
  await sql`delete from assess.assessments where id = ${x.id}`;
}});

Deno.test({ name: "문서 61: 모의고사는 성적 › 모의고사 한 곳에서만 넣는다 — 실전특강 회차 연결 없음(보내도 무시), 실전특강 평가는 따로 입력, 수업 화면은 mockScoresOf 로 읽기만", ...opts, fn: async () => {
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
  ok200(await mk("2026-11-07", "대수", true, "11월 1주")); ok200(await mk("2026-11-08", "물리", true, "11월 1주"));
  const ct = ok200(await W(wk, "classTerm", { term_id: I.term }));
  const ss = ct.sessions.sort((a: J, b: J) => a.on_date.localeCompare(b.on_date));
  I.s1 = ss[0].id; I.s2 = ss[1].id;
  for (const n of ["가", "다"]) {
    await W(wk, "rosterAdd", { course_id: I.course, student_ids: [S[n]] });
    const r = ok200(await W(wk, "rosterList", { course_id: I.course })).rows.find((x: J) => x.student_id === S[n]);
    ok200(await W(wk, "rosterSave", { course_id: I.course, student_id: S[n], ver: r.ver, class_id: I.A }));
  }
  // 옛 화면이 class_session_id 를 보내도 잇지 않는다(칸은 늘 비움). 지운 액션은 없음.
  let g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  g = ok200(await W(T.adm, "mockConfigSave", { id: I.e, ...cfg(g), class_session_id: I.s1 }));
  ok(!("link" in g.exam) && !("class_session_id" in g.exam), "시험 설정에 연결 칸 없음");
  const [a0] = await sql`select class_session_id from assess.assessments where id = ${I.e}`;
  eq(a0.class_session_id, null, "보내도 무시");
  eq((await W(T.adm, "mockLinkOptions")).status, 400, "연결 회차 목록 액션은 없앰");
  // 실전특강의 시험 = 모의고사(원장님 확정 2026-12-19): 학기에 이 모의고사를 잇고(term_mocks), 점수는 모의고사 영역 값을 그대로 읽는다. 커트라인 = 이 모의고사의 커트라인 줄(학교 단위, 총괄 결정 12-19).
  //   수업 권한만 있는 분(wk — 성적·모의고사 권한 없음)도 평가 셈에는 모의 몫이 들어간다(서버 안에서 권한 검사 없는 lib 로 읽음). 모의고사 영역 자료는 건드리지 않는다.
  const fp = async () => (await sql`select coalesce(string_agg(attempt_id || ':' || item_id || ':' || score, ',' order by attempt_id, item_id), '') as v from assess.item_scores`)[0].v;
  const fp0 = await fp();
  await sql`insert into class.term_mocks (term_id, no, assessment_id, on_date) values (${I.term}, 1, ${I.e}, '2026-11-07')`;
  const sheet = ok200(await W(wk, "weeklySheet", { session_id: I.s1, class_id: I.A }));
  ok(!("linked" in sheet.info), "입력표에 연결 표시 없음");
  const es = ok200(await W(wk, "evalScores", { term_id: I.term, round_no: 1 })).sheet;
  const e0 = await examOf(sql as unknown as Tx, "weiz", I.e), sh0 = await loadSheet(sql as unknown as Tx, I.e), k0 = calc(toCalc(e0, sh0));
  const kOf = (sid: string) => k0.rows[sh0.takers.findIndex((t) => t.student_id === sid)];
  const rg = es.rows.find((r: J) => r.student.student_id === S.가);
  ok(rg.conv != null && Math.abs(rg.conv - kOf(S.가).conv!) < 1e-9, `실전특강 회차 환산 = 모의고사 종합성적 환산(${rg.conv} · ${kOf(S.가).conv})`);
  ok200(await W(wk, "cutSave", { term_id: I.term, round: 1, grp: 1, value: 100 }), "옛 실전특강 커트라인 칸: 이은 회차 번호로 저장은 되지만 셈은 읽지 않음");
  const ev = ok200(await W(wk, "evalClass", { term_id: I.term, class_id: I.A }));
  const row = ev.rows.find((r: J) => r.student_id === S.가);
  // 그 회 환산 만점(문항 배점 합 × 환산 비율, 수학 + 과학)을 따로 셈해 만점 대비 100점과 견준다
  const mxs = await sql`select s.key, sum(i.max)::float as mx from assess.items i join assess.sections s on s.id = i.section_id where i.assessment_id = ${I.e} group by s.key`;
  const [{ conv: cv }] = await sql`select config->'conv' as conv from assess.assessments where id = ${I.e}`;
  const ratio = (v: string | number) => { const [a, b] = String(v).split("/").map(Number); return b ? a / b : a; };
  const full = mxs.reduce((a, x) => a + (x.mx as number) * ratio((cv as J)[x.key as string]), 0);
  ok(full > 0 && Math.abs(row.mock100 - kOf(S.가).conv! / full * 100) < 1e-9, `평가 모의 몫 = 그 회 환산 ÷ 만점(${full}) × 100`);
  const cr = await sql`select name, math::float as math, sci::float as sci, total::float as total from assess.cutoffs where assessment_id = ${I.e} order by sort, id`;
  ok(cr.length > 0, "이 모의고사에 커트라인 줄이 있음");
  eq(ev.cut[1], cutBySchool(cr as unknown as Parameters<typeof cutBySchool>[0]), "평가 커트라인 = 모의고사 커트라인 줄");
  ok(ev.cut[1][1] !== 100, "옛 칸 값(100)은 읽지 않음");
  eq(await fp(), fp0, "모의고사 점수는 그대로");
  // 수업 화면이 읽는 모의고사(가): 권한·입력 검사
  eq((await W(wk, "mockScoresOf", { student_ids: [S.가] })).status, 403, "성적·모의고사 권한이 없으면 못 봄(수업 화면은 '권한 없음' 안내)");
  eq((await W(T.vw, "mockScoresOf", { student_ids: ["x"] })).status, 400, "학생 번호 형식");
  eq((await W(T.vw, "mockScoresOf", { student_ids: Array.from({ length: 61 }, () => crypto.randomUUID()) })).status, 400, "61명은 거절");
  eq(ok200(await W(T.vw, "mockScoresOf", { student_ids: [] })).exams, []);
  eq((await call({ action: "mockScoresOf", token: T.vw, ws: "yonsei", student_ids: [S.Y] })).status, 403, "다른 작업공간");
  // 값 = 성적 › 모의고사 종합성적과 같은 계산(석차·백분위 = 시험 전체 응시자, 보존용 기록 포함)
  const got = ok200(await W(T.vw, "mockScoresOf", { student_ids: [S.가, S.다, crypto.randomUUID()] }));
  eq(got.exams.map((x: J) => x.id), [I.e], "본 시험만");
  ok(got.rows.every((r: J) => r.student_id === S.가 || r.student_id === S.다), "고른 학생 줄만(이름·다른 학생 없음)");
  const e = await examOf(sql as unknown as Tx, "weiz", I.e), sh = await loadSheet(sql as unknown as Tx, I.e), k = calc(toCalc(e, sh));
  for (const sid of [S.가, S.다]) {
    const i = sh.takers.findIndex((t) => t.student_id === sid), r = got.rows.find((x: J) => x.student_id === sid);
    eq([r.mt, r.st, r.tot, r.conv, r.rank, r.pct], [k.rows[i].mt, k.rows[i].st, k.rows[i].tot, k.rows[i].conv, k.cols.conv.rk[i], k.cols.conv.pct[i]], `계산 파일과 같음 ${sid === S.가 ? "가" : "다"}`);
  }
  eq(got.exams[0].n, k.cols.conv.n);
  ok(sh.takers.some((t) => t.keep) && k.cols.conv.n === sh.takers.filter((_, i) => k.rows[i].conv != null).length, "응시자 수 = 점수 있는 응시 줄 모두(보존용 기록 포함)");
  // '정수'처럼 과목(영역)이 비어도 합이 비지 않는다: 가 = 수학만(10 + 7.6), 과학 없음 → 총점 17.6, 환산 17.6 × 1.2
  const 가 = got.rows.find((x: J) => x.student_id === S.가);
  eq([가.mt, 가.st, 가.tot, Math.round(가.conv * 1e6) / 1e6], [17.6, null, 17.6, 21.12]);
  // 시험 삭제(표시만) → 수업 화면에서도 안 보임, 실전특강 평가 입력은 그대로
  const e2 = ok200(await W(T.adm, "mockCreate", { school_year: 2028, round: 2, copy_from: I.e })).id;
  const g2 = ok200(await W(T.adm, "mockGet", { id: e2 }));
  eq([g2.items.math.length, g2.cutoffs.map((c: J) => c.math), g2.exam.date], [4, [null, null], ""], "앞 차수 복사: 문항 복사, 커트라인 값·시행일 비움");
  eq((await W(T.adm, "mockDelete", { id: e2, ver: g2.exam.ver })).status, 200);
  g = ok200(await W(T.adm, "mockGet", { id: I.e }));
  ok200(await W(T.adm, "mockDelete", { id: I.e, ver: g.exam.ver }));
  eq((await W(T.vw, "mockGet", { id: I.e })).status, 404);
  eq(ok200(await W(T.vw, "mockScoresOf", { student_ids: [S.가] })).exams, [], "삭제 표시한 시험은 안 보임");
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
  const rep = await race(["mockConfigSave", "mockPaste", "mockCell"], { // 서버 오류(교착 500) 0 은 틀이 늘 막음
    rounds: 15,
    setup: async (n) => {
      g = ok200(await W(T.adm, "mockGet", { id }));
      const items = { // 두 과목 모두: 첫 문항 지우고 새 문항 하나 더함(점수도 같이 지워짐)
        math: [...g.items.math.slice(1), { no: String(100 + n), area: "대수", max: 10 }],
        sci: [...g.items.sci.slice(1), { no: String(100 + n), area: "물리", max: 10 }],
      };
      const cells = g.takers.flatMap((t: J) => (["math", "sci"] as const).flatMap((sb) => g.items[sb].map((it: J, i: number) => ({ attempt_id: t.id, item_id: it.id, value: (n + i) % 10, from: (sb === "math" ? t.m : t.s)[i] }))));
      return { g, items, cells, t0: g.takers[0] as J };
    },
    calls: [
      ({ g, items }) => W(T.adm, "mockConfigSave", { id, ...cfg(g), items }),
      ({ cells }) => W(T.ed, "mockPaste", { id, cells }),
      ({ cells }) => W(T.ed2, "mockPaste", { id, cells: [...cells].reverse() }),
      ({ g, t0 }) => W(T.ed2, "mockCell", { id, attempt_id: t0.id, item_id: g.items.sci.at(-1).id, value: 1, from: t0.s.at(-1) }),
    ],
    check: (rs) => { for (const r of rs) ok([200, 404, 409].includes(r.status), `${r.status} ${JSON.stringify(r.json).slice(0, 200)}`); },
  });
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
  ok(rep.count.ok >= 15, `성공 ${rep.count.ok}`);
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

Deno.test({ name: "문서 61 3절(검수 H-1): 남은 연결 값은 설정 저장·삭제 때 비우고, DB 정리 SQL(supabase/pending/mock_link_drop.sql) 뒤에도 모의고사·실전특강 평가가 그대로 동작", ...opts, fn: async () => {
  const wk = T.wk;
  const linkOf = async (id: number) => (await sql`select to_jsonb(a) -> 'class_session_id' as v from assess.assessments a where a.id = ${id}`)[0].v;
  const mockRec = (v: number) => W(wk, "recordSave", { session_id: I.s1, class_id: I.A, student_id: S.가, field: "mock", value: v });
  // 칸이 있을 때: 옛 코드가 남긴 연결 값(직접 넣음)이 있으면 그 회차 실전특강 평가 저장을 DB 트리거가 막는다 → 설정 저장 한 번으로 풀림
  const e3 = ok200(await W(T.adm, "mockCreate", { school_year: 2031, round: 1, title: "남은 연결" })).id;
  await sql`update assess.assessments set class_session_id = ${I.s1} where id = ${e3}`;
  ok((await mockRec(5)).status !== 200, "연결 값이 남아 있으면 트리거가 막음(정리 전 상태 재현)");
  let g = ok200(await W(T.adm, "mockGet", { id: e3 }));
  g = ok200(await W(T.adm, "mockConfigSave", { id: e3, ...cfg(g), in_mock_total: false }));
  eq(await linkOf(e3), null, "설정 저장이 남은 연결 값을 먼저 비움(반영 안 함으로 바꿔도 트리거에 안 걸림)");
  ok200(await mockRec(5), "풀린 뒤 실전특강 평가 저장");
  await sql`update assess.assessments set in_mock_total = true, class_session_id = ${I.s1} where id = ${e3}`;
  // 목록이 준 판 · 응시 수를 보내면 견주고(다르면 409, 그대로 남음), 옛 화면처럼 ver 만 보내면 응시 수는 보지 않는다
  const row = ok200(await W(T.adm, "mockList")).rows.find((x: J) => x.id === e3);
  eq(row.ver, (await W(T.adm, "mockGet", { id: e3 })).json.exam.ver, "목록에 시험 판");
  for (const bad of [{ ver: row.ver - 1 }, { ver: row.ver, takers: row.takers + 1 }]) {
    const r = await W(T.adm, "mockDelete", { id: e3, ...bad });
    eq([r.status, r.json.code], [409, "conflict"]);
  }
  eq((await W(T.adm, "mockDelete", { id: e3, ver: row.ver, takers: "가상" })).status, 400);
  ok200(await W(T.adm, "mockDelete", { id: e3, ver: row.ver }));
  eq(await linkOf(e3), null, "삭제도 비움");
  // DB 정리 SQL 실행 → 칸·트리거가 없어도 같은 동작
  await sql.file(new URL("../../supabase/pending/mock_link_drop.sql", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
  const cols = await sql`select table_name, column_name from information_schema.columns where table_schema = 'assess' and column_name in ('class_session_id', 'grp')`;
  eq(cols.length, 0, "두 칸 지워짐");
  const e4 = ok200(await W(T.adm, "mockCreate", { school_year: 2031, round: 2, title: "정리 뒤" })).id;
  ok(ok200(await W(T.vw, "mockList")).rows.some((x: J) => x.id === e4));
  g = ok200(await W(T.adm, "mockGet", { id: e4 }));
  g = ok200(await W(T.adm, "mockConfigSave", { id: e4, ...cfg(g), items: { math: [{ no: "1", area: "대수", max: 10 }], sci: [{ no: "1", area: g.exam.areas.sci[0], max: 10 }] }, cutoffs: [{ name: "서울", math: 5, sci: 5 }] }));
  eq(g.cutoffs.map((c: J) => [c.name, c.total]), [["서울", 10]]);
  g = ok200(await W(T.ed, "mockTakerAdd", { id: e4, student_ids: [S.가] }));
  const t = taker(g, "가");
  eq(ok200(await W(T.ed, "mockCell", { id: e4, attempt_id: t.id, item_id: g.items.math[0].id, value: 7, from: null })).value, 7);
  const so = ok200(await W(T.vw, "mockScoresOf", { student_ids: [S.가] }));
  eq(so.rows.find((r: J) => r.exam_id === e4).mt, 7);
  ok200(await W(T.vw, "mockTrend", { school_year: 2031 }));
  ok200(await mockRec(6), "실전특강 평가 점수 저장(트리거 없음)");
  ok200(await W(wk, "mockMaxSave", { term_id: I.term, session_id: I.s1, subject_id: (await W(wk, "classMeta")).json.subjects.find((x: J) => x.name === "대수").id, max_score: 30 }));
  g = ok200(await W(T.adm, "mockGet", { id: e4 }));
  // 확인 창이 센 점수 칸 수(scores): 그사이 점수가 들어갔으면 지우지 않고, 글이면 400, 안 보내는 옛 화면은 전처럼
  const d4 = (x: J) => W(T.adm, "mockDelete", { id: e4, ver: g.exam.ver, takers: 1, ...x }), no = await d4({ scores: 0 });
  eq([no.status, no.json.code], [409, "conflict"]); eq((await d4({ scores: "가상" })).status, 400);
  ok(ok200(await W(T.vw, "mockList")).rows.some((x: J) => x.id === e4), "막힌 시험은 그대로 남음");
  ok200(await d4({ scores: 1 }));
}});

Deno.test({ name: "제목을 비우면 작업공간 이름(서버 DB) + 전국 모의고사 — 코드에 기관 이름 없음", ...opts, fn: async () => {
  const [w] = await sql`select name from core.workspaces where id = 'weiz'`;
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2031, round: 1 })).id;
  const [e] = await sql`select title from assess.assessments where id = ${id}`;
  eq(e.title, `${String(w.name).trim()} 전국 모의고사`);
  // 다른 시험 파일(mock_import_test)이 2031 학년도 빈 목록을 보므로 만든 시험을 지운다(옆 시험들과 같은 방식)
  ok200(await W(T.adm, "mockDelete", { id, ver: (await W(T.adm, "mockGet", { id })).json.exam.ver }));
} });
Deno.test({ name: "시험 만들기의 답만 잃은 뒤 다시: 그대로면 앞서 만든 시험 · 차수나 이름을 고치면 그 시험을 고침(둘이 되지 않음) · 그사이 다른 분이 손댔으면 409 · 지워졌으면 새로", ...opts, fn: async () => {
  const Y = 2032, k = (n: number) => `mock-create-${n}`, mk = (b: J, u = T.adm) => W(u, "mockCreate", { school_year: Y, ...b });
  const list = async () => (ok200(await W(T.adm, "mockList", {})).rows as J[]).filter((x) => x.school_year === Y).map((x) => `${x.round} ${x.title}`);
  const p1 = ok200(await mk({ round: 1, title: "가상 앞" })).id;
  await W(T.adm, "mockItemAdd", { id: p1, subject: "math", items: [{ no: "1", area: "대수", max: 7 }] });
  const a = ok200(await mk({ round: 2, title: "가상", copy_from: p1, client_key: k(1) }));
  eq(ok200(await mk({ round: 2, title: "가상", copy_from: p1, client_key: k(1) })).id, a.id, "그대로 다시 = 앞서 만든 시험");
  const b = ok200(await mk({ round: 3, title: "가상 고침", copy_from: p1, client_key: k(2), was_keys: [k(1)] }));
  eq([b.id, await list()], [a.id, ["1 가상 앞", "3 가상 고침"]], "차수 · 이름을 고쳐 다시 = 그 시험을 고침");
  let g = ok200(await W(T.adm, "mockGet", { id: a.id }));
  eq([g.items.math.map((x: J) => x.max), g.cutoffs.length], [[7], ok200(await W(T.adm, "mockGet", { id: p1 })).cutoffs.length], "복사한 문항 · 커트라인 줄이 겹쳐 놓이지 않음");
  ok200(await mk({ round: 3, title: "가상 고침", copy_from: null, client_key: k(3), was_keys: [k(1), k(2)] }));
  g = ok200(await W(T.adm, "mockGet", { id: a.id }));
  eq(g.items.math.length, 0, "복사를 끄고 다시 = 문항 없음");
  eq((await mk({ round: 1, title: "가상", client_key: k(4), was_keys: [k(3)] })).status, 409, "다른 시험이 있는 차수로는 못 고침");
  eq((await mk({ round: 5, title: "남", client_key: k(5), was_keys: [k(3)] }, T.ed)).status, 200, "남의 열쇠로는 내 시험을 고치지 않고 새로 만듦");
  eq(await list(), ["1 가상 앞", "3 가상 고침", "5 남"]);
  // 그사이 응시자가 들어옴 → 고치지 않고 알림
  ok200(await W(T.ed, "mockTakerAdd", { id: a.id, student_ids: [S.가] }));
  const c = await mk({ round: 4, title: "가상 또", client_key: k(6), was_keys: [k(3)] });
  eq([c.status, c.json.code], [409, "conflict"]); ok(String(c.json.error).includes("다른 곳에서 바뀌었습니다"));
  eq(await list(), ["1 가상 앞", "3 가상 고침", "5 남"]);
  // 지워졌으면 새로 만듦
  const del = async (id: number) => ok200(await W(T.adm, "mockDelete", { id, ver: ok200(await W(T.adm, "mockGet", { id })).exam.ver }));
  await del(a.id);
  const n = ok200(await mk({ round: 4, title: "가상 또", client_key: k(6), was_keys: [k(3)] }));
  ok(n.id !== a.id); eq(await list(), ["1 가상 앞", "4 가상 또", "5 남"]);
  for (const x of (ok200(await W(T.adm, "mockList", {})).rows as J[]).filter((x) => x.school_year === Y)) await del(x.id);
} });
Deno.test({ name: "응시자 넣기 학년 = 시험 본 날의 학교 학년(원장님 결정 12-30): 2월 28일은 오르기 전 · 3월 1일은 오른 학년 · 시행일 없는 시험과 입학 연도 모르는 학생은 빈칸 · 이미 있는 학년은 그대로", ...opts, fn: async () => {
  const [{ cid }] = await sql`select center_id as cid from people.students where id = ${S.가}`; // 첫 시험 학생(가)과 같은 센터
  // 갑 2041 입학 · 을 2042 입학 · 병 입학 연도 모름 · 정 2038 입학(2042년 3월이면 고2 = 모의고사 학년 아님)
  const st: string[] = [];
  for (const [n, entry] of [["가상학년채움갑", 2041], ["가상학년채움을", 2042], ["가상학년채움병", null], ["가상학년채움정", 2038]] as const) st.push(ok200(await W(T.owner, "studentSave", { name: n, center_id: cid, ...(entry ? { entry_year: entry } : {}) })).id);
  const mk = async (round: number, date: string | null) => {
    const id = ok200(await W(T.owner, "mockCreate", { school_year: 2041, round, title: `가상 학년 ${round}차` })).id;
    if (date) await sql`update assess.assessments set date = ${date} where id = ${id}`;
    return id as number;
  };
  const gradesOf = (sh: J) => st.map((id) => sh.takers.find((t: J) => t.student_id === id)?.grade);
  // 1차(시행일 없음): 모두 빈칸. 화면이 학년을 보내도(옛 화면) 쓰지 않는다
  const e1 = await mk(1, null);
  let sh = ok200(await W(T.ed, "mockTakerAdd", { id: e1, student_ids: st, grades: { [st[0]]: "중3" } }));
  eq(gradesOf(sh), ["", "", "", ""], "시행일 없는 시험");
  // 손으로 적은 학년은 다음 차수로 넘어가지 않는다(3월에 학년이 오르면 틀린 값이 됨)
  for (const [i, g] of [[0, "중3"], [2, "중1"]] as const) { const t = sh.takers.find((x: J) => x.student_id === st[i]); ok200(await W(T.ed, "mockTakerSave", { id: e1, attempt_id: t.id, ver: t.ver, grade: g })); }
  const e2 = await mk(2, "2042-02-28"), e3 = await mk(3, "2042-03-01");
  eq(gradesOf(ok200(await W(T.ed, "mockTakerAdd", { id: e2, student_ids: st }))), ["중1", "초6", "", ""], "2월 28일: 아직 오르기 전");
  eq(gradesOf(ok200(await W(T.ed, "mockTakerAdd", { id: e3, student_ids: st }))), ["중2", "중1", "", ""], "3월 1일: 한 학년 오름");
  const lg = ok200(await W(T.ed, "mockLog", { id: e3, v: 2, kind: "taker" })).rows.filter((r: J) => r.field_ko === "응시 줄").map((r: J) => String(r.after));
  ok(lg.some((x: string) => x.includes("학년 중2")) && lg.some((x: string) => x.includes("학년 중1")), `기록에 학년: ${lg.join(" | ")}`);
  // 이미 있는 줄: 시행일이 생긴 뒤 다시 넣어도 적힌 학년 · 빈칸 그대로
  await sql`update assess.assessments set date = '2042-03-01' where id = ${e1}`;
  sh = ok200(await W(T.ed, "mockTakerAdd", { id: e1, student_ids: st }));
  eq(gradesOf(sh), ["중3", "", "중1", ""], "이미 있는 학년은 건드리지 않음");
  // 시행일을 넣거나 고쳐 저장하면 학년이 빈칸인 줄만 채운다(원장님 결정 12-30). 채운 수를 돌려주고 바뀐 내역에 '학년' 한 줄씩
  const e4 = await mk(4, null);
  sh = ok200(await W(T.ed, "mockTakerAdd", { id: e4, student_ids: st }));
  const t0 = sh.takers.find((x: J) => x.student_id === st[0]);
  ok200(await W(T.ed, "mockTakerSave", { id: e4, attempt_id: t0.id, ver: t0.ver, grade: "중3" }));
  const day = async (value: string, from: string) => ok200(await W(T.ed, "mockExamCell", { id: e4, field: "date", value, from }));
  const get4 = async () => ok200(await W(T.ed, "mockGet", { id: e4 }));
  const rev0 = (await get4()).exam.revs.math;
  eq((await day("2042-02-28", "")).filled, 1, "을만 채움(갑은 값이 있음 · 병은 입학 연도 모름 · 정은 모의고사 학년 밖)");
  sh = await get4();
  eq([gradesOf(sh), sh.exam.revs.math], [["중3", "초6", "", ""], rev0 + 1]);
  eq(ok200(await W(T.ed, "mockLog", { id: e4, v: 2, kind: "taker" })).rows.filter((r: J) => r.field_ko === "학년").map((r: J) => String(r.after)).sort(), ["중3", "초6"], "바뀐 내역");
  eq("filled" in await day("2042-03-01", "2042-02-28"), false, "시행일을 고쳐도 이미 채워진 학년은 그대로");
  eq("filled" in await day("", "2042-03-01"), false, "시행일을 비우면 아무것도 안 함");
  eq(gradesOf(await get4()), ["중3", "초6", "", ""]);
  // 설정을 통째로 저장해도 같음
  const t1 = (await get4()).takers.find((x: J) => x.student_id === st[1]);
  ok200(await W(T.ed, "mockTakerSave", { id: e4, attempt_id: t1.id, ver: t1.ver, grade: "" }));
  eq(gradesOf(ok200(await W(T.adm, "mockConfigSave", { id: e4, ...cfg(await get4()), date: "2042-03-01" }))), ["중3", "중1", "", ""]);
  // 다른 시험 파일이 학년도 목록을 보므로 만든 시험을 지운다
  for (const id of [e1, e2, e3, e4]) ok200(await W(T.adm, "mockDelete", { id, ver: (await W(T.adm, "mockGet", { id })).json.exam.ver }));
} });

Deno.test({ name: "시행일을 고치면 저절로 채워진 학년만 따라 바뀜(총괄 2027-01-01): 묻기 전에는 쓰지 않음 · 손으로 고친 학년과 가를 수 없는 줄은 그대로 · 바뀐 내역에 앞 학년과 새 학년", ...opts, fn: async () => {
  const [{ cid }] = await sql`select center_id as cid from people.students where id = ${S.가}`;
  // 넣을 때 채움 · 시행일로 채움 · 손으로 고침 · 저절로와 같은 값을 손으로 다시 적음 · 기록 없음(옮겨 온 것) · 3월이면 고1(모의고사 학년 밖) · 옛 기록(action 없음)
  const who = ["넣기", "채움", "손", "손같음", "옮김", "졸업", "옛"], st: string[] = [];
  for (const n of who) st.push(ok200(await W(T.owner, "studentSave", { name: `가상따라${n}`, center_id: cid, entry_year: n === "졸업" ? 2042 : 2043 })).id);
  const id = ok200(await W(T.ed, "mockCreate", { school_year: 2046, round: 1, title: "가상 따라 바뀜" })).id;
  const get = async () => ok200(await W(T.ed, "mockGet", { id })), of = (sh: J) => who.map((_, i) => sh.takers.find((t: J) => t.student_id === st[i])?.grade);
  const day = async (value: string, from: string, more: J = {}) => ok200(await W(T.ed, "mockExamCell", { id, field: "date", value, from, ...more }));
  const add = async (l: number[]) => ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: l.map((i) => st[i]) }));
  const hand = async (i: number, grade: string) => { const t = (await get()).takers.find((x: J) => x.student_id === st[i]); ok200(await W(T.ed, "mockTakerSave", { id, attempt_id: t.id, ver: t.ver, grade })); };
  await add([1, 6]);
  eq((await day("2044-01-09", "", { regrade: 0 })).filled, 2, "해를 옛 해로 잘못 침: 빈칸 둘은 묻지 않고 채움");
  await add([0, 2, 3, 4, 5]);
  await sql`update assess.attempt_log set action = '' where assessment_id = ${id} and field = 'grade' and attempt_id = (select id from assess.attempts where assessment_id = ${id} and student_id = ${st[6]})`; // 12-31 까지의 채움 기록
  await sql`delete from assess.attempt_log where assessment_id = ${id} and attempt_id = (select id from assess.attempts where assessment_id = ${id} and student_id = ${st[4]})`; // 옮겨 온 시험에는 기록이 없다
  await hand(2, "중3"); await hand(3, ""); await hand(3, "중1");
  eq(of(await get()), ["중1", "중1", "중3", "중1", "중1", "중2", "중1"], "처음(2044-01-09)");
  // 바른 날로: 묻기 전에는 아무것도 쓰지 않는다
  const a = await day("2045-01-09", "2044-01-09", { regrade: 0 });
  eq([a.value, a.exam.date, a.regrade.n, a.regrade.list.map((x: J) => `${x.was} → ${x.to}`).sort()], ["2044-01-09", "2044-01-09", 4, ["중1 → 중2", "중1 → 중2", "중1 → 중2", "중2 → 중3"]], "넣기 · 졸업 · 채움 · 옛 넷");
  eq([(await get()).exam.date, of(await get())], ["2044-01-09", ["중1", "중1", "중3", "중1", "중1", "중2", "중1"]], "쓰지 않음");
  eq(a.need_ack, true, "쓰지 않고 먼저 묻는 답 = 저장 안 됨");
  // 본 수가 다르면 다시 묻고, 옛 화면(regrade 없음)은 전처럼 시행일만
  eq((await day("2045-01-09", "2044-01-09", { regrade: 3 })).regrade.n, 4, "그사이 달라지면 다시 물음");
  const rev = (await get()).exam.revs.math, b = await day("2045-01-09", "2044-01-09", { regrade: 4 });
  eq([b.value, b.regraded, "regrade" in b, "need_ack" in b], ["2045-01-09", 4, false, false]);
  let sh = await get();
  eq([of(sh), sh.exam.revs.math], [["중2", "중2", "중3", "중1", "중1", "중3", "중2"], rev + 1], "손으로 고친 둘과 기록 없는 줄은 그대로");
  const lg = ok200(await W(T.ed, "mockLog", { id, v: 2, kind: "taker" })).rows.filter((r: J) => r.field_ko === "학년").slice(0, 4).map((r: J) => `${r.before} → ${r.after}`).sort();
  eq(lg, ["중1 → 중2", "중1 → 중2", "중1 → 중2", "중2 → 중3"], "바뀐 내역에 앞 학년과 새 학년");
  // 3월로: 고1 은 모의고사 학년이 아니라 빈칸. 시행일을 비웠다 다시 넣어도 따라감
  const c = await day("2045-03-06", "2045-01-09", { regrade: 0 });
  eq([c.regrade.n, c.regrade.list.map((x: J) => x.to).sort()], [4, ["", "중3", "중3", "중3"]]);
  eq((await day("", "2045-01-09", { regrade: 0 })).value, "", "비울 때는 묻지 않고 학년도 그대로");
  eq((await day("2045-03-06", "", { regrade: 4 })).regraded, 4);
  eq(of(await get()), ["중3", "중3", "중3", "중1", "중1", "", "중3"]);
  const d = await day("2045-01-09", "2045-03-06", { regrade: 3 });
  eq([d.filled, d.regraded, of(await get())], [1, 3, ["중2", "중2", "중3", "중1", "중1", "중3", "중2"]], "되돌리면 빈칸은 채우고 셋은 따라감");
  eq([(await day("2045-03-06", "2045-01-09")).value, of(await get())], ["2045-03-06", ["중2", "중2", "중3", "중1", "중1", "중3", "중2"]], "옛 화면은 시행일만");
  ok200(await W(T.adm, "mockDelete", { id, ver: (await get()).exam.ver }));
} });
Deno.test({ name: "모의고사 학년도 기간 글 · 받지 않는 세 가지(총괄 2027-01-01): 같은 문항번호 · 같은 이름 커트라인 · 만점보다 큰 커트라인 — 이미 저장된 시험은 열리고 다른 칸도 고쳐짐", ...opts, fn: async () => {
  eq([dayOut(2028, "2026-09-01"), dayOut(2028, "2027-07-31"), dayOut(2028, "2026-08-20"), dayOut(2028, "")], ["", "", "", ""], "기간 안 · 말씀에 없는 8월 · 시행일 없음");
  ok(dayOut(2028, "2026-01-09").includes("2028학년도는 2026년 9월 ~ 2027년 7월") && !!dayOut(2028, "2027-09-04"), "밖");
  eq([newOut(2028, new Date("2027-01-01T00:10:00+09:00")), !!newOut(2027, new Date("2027-01-01T00:10:00+09:00"))], ["", true]);
  const id = ok200(await W(T.ed, "mockCreate", { school_year: 2046, round: 2, title: "가상 겹침" })).id;
  const add = (subject: string, items: J[], more: J = {}) => W(T.ed, "mockItemAdd", { id, subject, items, ...more });
  const get = async () => ok200(await W(T.ed, "mockGet", { id })), no = (r: J, code: string, ...words: string[]) => { eq([r.status, r.json.code], [400, code]); for (const w of words) ok(String(r.json.error).includes(w), `${w} <- ${r.json.error}`); };
  ok200(await add("math", [{ no: "1", area: "대수", max: 60 }, { no: "2", area: "기하", max: 40 }]));
  no(await add("math", [{ no: "3", area: "대수", max: 1 }, { no: "2", area: "대수", max: 1 }]), "dup_no", "수학 문항번호 2가 겹칩니다(2 · 4번째 줄)");
  no(await add("math", [{ no: "5", max: 1 }, { no: "05", max: 1 }]), "dup_no", "3 · 4번째 줄");
  ok200(await add("sci", [{ no: "1", area: "물리", max: 120 }])); // 다른 과목의 같은 번호는 됨
  let g = await get(); const [m1, m2] = g.items.math, cell = (item_id: number, field: string, value: unknown, from: unknown) => W(T.ed, "mockItemCell", { id, item_id, field, value, from });
  no(await cell(m2.id, "no", "1", "2"), "dup_no", "수학 문항번호 1이 겹칩니다(1 · 2번째 줄)");
  // 서로 바꾸는 붙여넣기는 되고, 겹치게 되는 붙여넣기는 하나도 넣지 않음
  const paste = (cells: J[]) => W(T.ed, "mockSetupPaste", { id, cells }), it = (row_id: number, value: string, from: string) => ({ table: "item", row_id, field: "no", value, from });
  ok200(await paste([it(m1.id, "2", "1"), it(m2.id, "1", "2")])); no(await paste([it(m1.id, "7", "2"), it(m2.id, "7", "1")]), "dup_no", "7이 겹칩니다");
  eq((await get()).items.math.map((x: J) => x.no), ["2", "1"]);
  // 커트라인: 수학 만점 100 × 1.2 = 120, 과학 120 × 2/3 = 80
  const cuts = (await get()).cutoffs, cut = (i: number, field: string, value: unknown, from: unknown = null) => W(T.ed, "mockCutoffCell", { id, cutoff_id: cuts[i].id, field, value, from });
  ok200(await cut(0, "math", 120)); ok200(await cut(0, "sci", 80)); no(await cut(1, "math", 120.1), "bad_cutoff", `'${cuts[1].name}'(2번째 줄)의 수학 120.1이 수학 환산 만점 120점보다 큽니다`); no(await cut(1, "sci", 9999), "bad_cutoff", "과학 9999가");
  no(await cut(1, "name", " " + cuts[0].name.replace(/ /g, ""), cuts[1].name), "bad_cutoff", "겹칩니다(1 · 2번째 줄)");
  no(await W(T.ed, "mockCutoffAdd", { id, rows: [{ name: cuts[2].name }] }), "bad_cutoff", "3 · 4번째 줄"); no(await W(T.ed, "mockCutoffAdd", { id, rows: [{ name: "가상고", math: 500 }] }), "bad_cutoff", "4번째 줄");
  no(await paste([{ table: "cutoff", row_id: cuts[2].id, field: "sci", value: 81, from: null }]), "bad_cutoff", "과학 81이");
  g = await get();
  // 이미 그렇게 저장된 시험: 열리고, 다른 칸 · 문항 배점 · 다른 커트라인을 고칠 수 있다
  await sql`update assess.items set no = '1' where assessment_id = ${id}`; await sql`update assess.cutoffs set name = '가상고', math = 9999 where assessment_id = ${id}`;
  eq((await get()).cutoffs.length, 3); ok200(await cell(m1.id, "max", 50, 60)); ok200(await cell(m1.id, "no", "9", "1")); ok200(await cut(1, "sci", 10)); ok200(await cut(2, "math", 90, 9999)); ok200(await add("math", [{ no: "4", max: 1 }]));
  // 막는 것은 새로 어기거나 더 나빠질 때만(총괄 2027-01-01): 셋 → 둘 → 하나로 하나씩 줄이는 저장 · 넘친 줄의 다른 칸 · 점수를 낮추는 저장은 받고, 개수가 늘거나 점수가 커지면 막는다
  await sql`update assess.items set no = '1', max = 10 where assessment_id = ${id}`; await sql`update assess.cutoffs set name = '가상고', math = 9999, sci = null where assessment_id = ${id}`;
  const m4 = (await get()).items.math[2]; eq((await get()).items.math.length, 3);
  no(await add("math", [{ no: "01", max: 1 }]), "dup_no", "1이 겹칩니다(1 · 2 · 3 · 4번째 줄)"); // 셋 → 넷
  ok200(await paste([it(m4.id, "5", "1")])); no(await cell(m4.id, "no", "1", "5"), "dup_no", "1 · 2 · 3번째 줄"); ok200(await cell(m2.id, "no", "6", "1")); no(await cell(m2.id, "no", "5", "6"), "dup_no", "5가 겹칩니다"); // 셋 → 둘 → 하나, 거꾸로는 막힘
  no(await W(T.ed, "mockCutoffAdd", { id, rows: [{ name: "가상 고" }] }), "bad_cutoff", "1 · 2 · 3 · 4번째 줄");
  ok200(await cut(2, "name", "나상고", "가상고")); no(await cut(2, "name", "가상고", "나상고"), "bad_cutoff", "1 · 2 · 3번째 줄"); ok200(await paste([{ table: "cutoff", row_id: cuts[1].id, field: "name", value: "다상고", from: "가상고" }])); // 이름 셋 → 둘 → 하나(셋 다 만점을 넘은 채)
  no(await cut(1, "math", 10000, 9999), "bad_cutoff", "'다상고'(2번째 줄)의 수학 10000이"); no(await cut(1, "sci", 9999), "bad_cutoff", "과학 9999가"); ok200(await cut(1, "math", 5000, 9999)); no(await cut(1, "math", 5001, 5000), "bad_cutoff", "수학 5001이");
  eq((await get()).cutoffs.map((x: J) => [x.name, x.math, x.sci]), [["가상고", 9999, null], ["다상고", 5000, null], ["나상고", 9999, null]]); eq((await get()).items.math.map((x: J) => x.no), ["1", "6", "5"]);
  // 배점이 아직 없으면 만점을 모르므로 견주지 않는다
  eq(overCuts([{ name: "가", math: 300, sci: null }], cutLimit({ math: [], sci: [] }, g.exam.areas, g.exam.conv)), []);
  eq(cutLimit({ math: [{ area: "대수", max: 50 }], sci: [] }, g.exam.areas, g.exam.conv), { math: 60, sci: null }, "한 과목 시험도 그 과목 만점 × 비율");
  // 과학 문항을 모두 지운 한 과목 시험: 수학 커트라인은 수학 환산 만점까지만(전에는 200 까지 받았다)
  for (const x of (await get()).items.sci) ok200(await W(T.ed, "mockItemDelete", { id, item_id: x.id }));
  g = await get(); const top = cutLimit(g.items, g.exam.areas, g.exam.conv).math as number; ok(top > 0 && top < 200, String(top));
  ok200(await cut(1, "math", null, 5000)); ok200(await cut(1, "math", top)); no(await cut(1, "math", 200, top), "bad_cutoff", `수학 200이 수학 환산 만점 ${top}점보다 큽니다`);
  ok200(await W(T.adm, "mockDelete", { id, ver: (await get()).exam.ver }));
} });
Deno.test({ name: "0056 시행일 채우기: 비어 있는 2028학년도 셋만 · 적힌 날 · 다른 학년도 · 다른 작업공간은 그대로 · 다시 실행해도 같음 · impact.sql 이 새로 들어올 학기를 미리 알려 줌", ...opts, fn: async () => {
  const file = (p: string) => Deno.readTextFile(new URL(`../../supabase/${p}`, import.meta.url));
  const run = async (p: string) => [...(await sql.unsafe(await file(p)))] as J[];
  // 0056 은 0059(학기 시작 날 뒤에 본 시험만)보다 먼저 넣으므로, 그때의 보기(0055)로 돌려놓고 본 뒤 끝에서 0059 · 0064 를 다시 넣는다
  const v55 = (await file("migrations/0055_mock_total_default.sql")).split("\ncreate or replace view class.term_rounds ")[1].split(";\n")[0];
  await sql.unsafe(`create or replace view class.term_rounds ${v55}`);
  const mk = async (ws: string, year: number, round: number, ref: string, date: string | null) => Number((await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, legacy_ref)
    values (${ws}, 'mock', ${year}, ${round}, ${`가상 시행일 ${round}`}, ${date}, ${ref}) returning id`)[0].id);
  const ids = [await mk("weiz", 2028, 71, "mock.exams:7", null), await mk("weiz", 2028, 72, "mock.exams:8", null), await mk("weiz", 2028, 73, "mock.exams:9", "2026-11-28"),
    await mk("weiz", 2027, 76, "mock.exams:6", null), await mk("yonsei", 2028, 71, "mock.exams:7", null)];
  const read = async () => { const m = new Map((await sql`select id::int as id, date::text as date, ver, updated_by from assess.assessments where id = any(${ids}::bigint[])`).map((r) => [r.id as number, r])); return ids.map((i) => m.get(i)!.date); };
  // 2028학년도 과정: 앞 학기는 11-10 에, 뒤 학기는 12-31 에 끝남. 시행일이 없어 지금은 어느 학기에도 들어가지 않는다
  const [c] = await sql`insert into class.courses (workspace_id, name, sort, school_year) values ('weiz', '가상 시행일 과정', 99, 2028) returning id`;
  const terms: number[] = [];
  for (const [n, a, b] of [["앞 학기", "2026-09-01", "2026-11-10"], ["뒤 학기", "2026-11-11", "2026-12-31"]]) terms.push(Number((await sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${c.id}, ${n}, ${a}, ${b}) returning id`)[0].id));
  const rounds = async () => (await sql`select term_id::int as t, assessment_id::int as a from class.term_rounds where term_id = any(${terms}::bigint[]) and assessment_id = any(${ids}::bigint[]) order by 1, 2`).map((r) => [terms.indexOf(r.t), ids.indexOf(r.a)]);
  eq(await rounds(), [[1, 2]], "넣기 전: 날이 적힌 셋째만 뒤 학기에");
  const tell = async () => (await run("checks/0056/impact.sql")).filter((r) => r.course === "가상 시행일 과정").map((r) => [r.term, r.round, r.in_now, r.in_after]);
  // 종합 반영을 꺼 둔 시험은 넣기 줄이 없으면 알리지 않고(0055 뒤의 규칙), 과정에서 넣기로 해 두었으면 알린다
  await sql`update assess.assessments set in_mock_total = false where id = ${ids[1]}`;
  eq(await tell(), [["앞 학기", 71, false, true], ["뒤 학기", 71, false, true]], "종합 반영을 끈 시험");
  await sql`insert into class.course_mocks (course_id, assessment_id, included) values (${c.id}, ${ids[1]}, true)`;
  eq((await tell()).at(-1), ["뒤 학기", 72, false, true], "반영을 꺼도 넣기로 해 두었으면 들어감");
  await sql`delete from class.course_mocks where course_id = ${c.id}`;
  await sql`update assess.assessments set in_mock_total = true where id = ${ids[1]}`;
  eq(await tell(), [["앞 학기", 71, false, true], ["뒤 학기", 71, false, true], ["뒤 학기", 72, false, true]], "새로 들어올 학기 · 회차");
  const list = async (p: string) => (await run(`checks/0056/${p}.sql`)).filter((r) => r.round > 70);
  eq((await list("before")).map((r) => Object.keys(r).join()), Array(4).fill("legacy_ref,school_year,round,title,date"), "옛 자료 번호 · 회차 · 제목 · 시행일만 · 작업공간 A 만");
  for (const n of [1, 2]) {
    await sql.unsafe(await file("migrations/0056_mock_dates.sql"));
    eq(await read(), ["2026-11-07", "2026-11-21", "2026-11-28", null, null], `${n}번째 실행`);
  }
  eq((await list("after")).map((r) => [r.school_year, r.round, r.date != null]), [[2027, 76, false], [2028, 71, true], [2028, 72, true], [2028, 73, true]]);
  eq(await rounds(), [[0, 0], [1, 0], [1, 1], [1, 2]], "넣은 뒤 들어간 회차 = 미리 알려 준 것 + 전부터 있던 것");
  eq((await run("checks/0056/impact.sql")).filter((r) => r.course === "가상 시행일 과정"), [], "넣은 뒤에는 알릴 것이 없음");
  await sql.unsafe(await file("migrations/0059_term_mock_range.sql"));
  eq(await rounds(), [[0, 0], [1, 1], [1, 2]], "0059 까지 넣으면 앞 학기에 본 회차는 뒤 학기에서 빠짐");
  // 0064: 과정 학생의 점수가 없는 시험은 평가 회차(term_rounds)에서 빠지고, 아직 아무도 점수가 없으면 term_mock_plan 에는 남는다
  await sql.unsafe(await file("migrations/0064_eval_mocks.sql"));
  const plan = (await sql`select term_id::int as t, assessment_id::int as a, taken from class.term_mock_plan where term_id = any(${terms}::bigint[]) and assessment_id = any(${ids}::bigint[]) order by 1, 2`).map((r) => [terms.indexOf(r.t), ids.indexOf(r.a), r.taken]);
  eq([await rounds(), plan], [[], [[0, 0, false], [1, 1, false], [1, 2, false]]], "0064 까지");
  await sql`delete from class.courses where id = ${c.id}`; // 다른 시험 파일이 과정 · 학년도 목록을 보므로 만든 것만 지운다
  await sql`delete from assess.assessments where id = any(${ids}::bigint[])`;
} });

Deno.test({ name: "시행일은 2000 ~ 2100년만(검수 2027-01-01): 0612년은 칸 저장 · 통째 저장 모두 막고 앞 값 그대로 · 이미 0612년으로 든 시험은 열리고 다른 칸도 고쳐짐", ...opts, fn: async () => {
  const mk = async (round: number, more: J = {}) => ok200(await W(T.ed, "mockCreate", { school_year: 2031, round, title: `가상 시행일 ${round}`, ...more })).id as number;
  const day = async (id: number) => (await sql`select date::text as d from assess.assessments where id = ${id}`)[0].d as string | null;
  const cell = (id: number, value: unknown, from: unknown, field = "date", t = T.ed) => W(t, "mockExamCell", { id, field, value, from });
  const no = (r: { status: number; json: J }, m: string) => { eq(r.status, 400, `${m} ${JSON.stringify(r.json)}`); ok(/2000년부터 2100년 사이만/.test(r.json.error), r.json.error); };
  const id = await mk(1, { date: "0612-02-02" });
  eq(await day(id), null, "새 시험 만들기는 시행일을 받지 않음(보내도 빈칸)");
  for (const d of ["0612-02-02", "0027-01-09", "1999-12-31", "2101-01-01"]) no(await cell(id, d, ""), `빈칸에 ${d}`);
  for (const d of ["2000-01-01", "2100-12-31", "2030-11-07"]) { const was = await day(id) ?? ""; eq(ok200(await cell(id, d, was)).value, d); }
  no(await cell(id, "0612-02-02", "2030-11-07"), "있던 값을 고칠 때");
  for (const t of [T.vw, T.wk]) eq((await cell(id, "2030-11-08", "2030-11-07", "date", t)).status, 403, "열람 · 모의고사 권한 없음");
  eq(await day(id), "2030-11-07", "막힌 뒤 앞 값 그대로");
  const all = async (date: string, title: string) => { const g = ok200(await W(T.ed, "mockGet", { id })); return await W(T.ed, "mockConfigSave", { id, ver: g.exam.ver, revs: g.exam.revs, school_year: 2031, round: 1, title, date, conv: g.exam.conv, areas: g.exam.areas, in_mock_total: true, cutoffs: g.cutoffs, items: g.items }); };
  no(await all("0612-02-02", "가상 막힐 이름"), "통째 저장");
  // 이미 잘못 든 시험(고침 앞에 저장된 것)
  await sql`update assess.assessments set date = '0612-02-02' where id = ${id}`;
  eq(ok200(await W(T.vw, "mockGet", { id })).exam.date, "0612-02-02", "열람도 열림");
  ok(ok200(await W(T.vw, "mockList")).rows.some((x: J) => x.id === id), "목록에도 있음");
  eq(ok200(await cell(id, "가상 새 이름", "가상 시행일 1", "title")).exam.title, "가상 새 이름", "다른 칸은 고쳐짐");
  eq(ok200(await all("0612-02-02", "가상 통째 이름")).exam.title, "가상 통째 이름", "시행일을 건드리지 않은 통째 저장");
  no(await cell(id, "0612-02-03", "0612-02-02"), "잘못된 해 안에서 날만 고치기");
  eq(ok200(await cell(id, "2030-11-07", "0612-02-02")).value, "2030-11-07", "바른 날짜로 고침");
  eq(ok200(await cell(id, "", "2030-11-07")).value, "", "비우기");
  eq(await day(id), null);
  await sql`delete from assess.assessments where id = ${id}`;
} });

Deno.test({ name: "답만 잃은 뒤 고친 표를 다시 붙임(틀193): 지금 값이 내가 보냈던 값(was)이면 넣음 · 다른 분이 바꾼 값이면 전처럼 통째로 거절 — 점수 표 · 설정 표", ...opts, fn: async () => {
  const code = (r: J) => [r.status, r.json.code];
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2032, round: 7, title: "가상 붙임" })).id as number;
  const its = ok200(await W(T.adm, "mockItemAdd", { id, subject: "math", items: [{ no: "1", area: "대수", max: 10 }, { no: "2", area: "대수", max: 10 }] })).items.map((x: J) => x.id) as number[];
  const a = ok200(await W(T.ed, "mockTakerAdd", { id, student_ids: [S.가] })).takers[0].id as number, m = async () => ok200(await W(T.ed, "mockGet", { id })).takers[0].m;
  const paste = (v: [unknown, unknown[]?][], from: unknown = null) => W(T.ed, "mockPaste", { id, cells: v.map(([value, was], i) => ({ attempt_id: a, item_id: its[i], value, from, ...(was ? { was } : {}) })) });
  ok200(await paste([["3"], ["4.25"]])); eq(await m(), [3, 4.3]);
  eq(code(await paste([["5"], ["6"]])), [409, "cell_conflict"], "was 가 없으면 전처럼");
  eq(code(await paste([["5", ["3"]], ["6", ["9"]]])), [409, "cell_conflict"], "하나라도 다른 분의 값이면 통째로"); eq(await m(), [3, 4.3]);
  ok200(await paste([["5", ["1", "3"]], ["6", [4.25]]])); eq(await m(), [5, 6], "내가 보냈던 값이면(반올림해 저장된 값도) 넣음");
  const undo = (await sql`select before::text as b, after::text as a from assess.attempt_log where assessment_id = ${id} and field = 'paste' order by id desc limit 2`).map((x) => [Number(x.b), Number(x.a)]).reverse();
  eq(undo, [[3, 5], [4.3, 6]], "바뀐 내역의 앞 값은 정말 있던 값");
  eq((await paste([["7", "3" as unknown as unknown[]]])).status, 409, "모양이 다른 was 는 없는 것으로");
  // 설정 표
  const set = (value: unknown, from: unknown, was?: unknown[]) => W(T.adm, "mockSetupPaste", { id, cells: [{ table: "item", row_id: its[0], field: "max", value, from, ...(was ? { was } : {}) }] });
  const max = async () => ok200(await W(T.adm, "mockGet", { id })).items.math[0].max;
  ok200(await set(20, 10)); eq(code(await set(30, 10)), [409, "cell_conflict"]); eq(code(await set(30, 10, [25])), [409, "cell_conflict"]);
  ok200(await set(30, 10, [20])); eq(await max(), 30);
  ok200(await W(T.adm, "mockDelete", { id, ver: ok200(await W(T.adm, "mockGet", { id })).exam.ver }));
} });

// 학년도는 사람이 고른 값이고 날짜가 바꾸지 않는다. 날짜가 하는 일은 둘: 기간 밖 알림(8월은 새 학년도 쪽) · 학기 기간 안의 시험을 그 학기에 넣기(0064)
Deno.test({ name: "학년도가 바뀌는 날(7월 31일 · 8월 1일 · 8월 31일 · 9월 1일): 시행일 · 보는 날을 넣고 고쳐도 학년도는 그대로 · 기간 밖 알림 · 드는 학기", ...opts, fn: async () => {
  const id = ok200(await W(T.adm, "mockCreate", { school_year: 2028, round: 77, title: "가상 바뀌는 날" })).id as number;
  const [c] = await sql`insert into class.courses (workspace_id, name, sort, school_year) values ('weiz', '가상 바뀌는 날 과정', 98, 2028) returning id::int as id`;
  const [t] = await sql`insert into class.terms (course_id, name, starts_on, ends_on) values (${c.id}, '한 해', '2026-09-01', '2027-07-31') returning id::int as id`;
  const get = async () => ok200(await W(T.ed, "mockGet", { id })).exam, inTerm = async () => (await sql`select 1 from class.term_mock_plan where term_id = ${t.id} and assessment_id = ${id}`).length === 1;
  const days: [string, boolean, boolean][] = [["2026-07-31", false, false], ["2026-08-01", true, false], ["2026-08-31", true, false], ["2026-09-01", true, true],
    ["2027-07-31", true, true], ["2027-08-01", false, false], ["2027-08-31", false, false], ["2027-09-01", false, false]];
  let from = "";
  for (const [day, inside, term] of days) {
    ok200(await W(T.ed, "mockExamCell", { id, field: "date", value: day, from })); from = day;
    const e = await get(); eq([e.date, e.school_year, dayOut(e.school_year, e.date) === "", await inTerm()], [day, 2028, inside, term], day);
  }
  ok(dayOut(2029, "2027-08-01") === "" && dayOut(2029, "2027-07-31") !== "" && dayOut(2027, "2026-07-31") === "" && dayOut(2027, "2026-08-01") !== "", "앞 · 뒤 학년도와 맞물림");
  // 시행일이 비었을 때 실전특강에서 적는 날(보는 날)도 같은 학기에 든다
  ok200(await W(T.ed, "mockExamCell", { id, field: "date", value: "", from })); eq(await inTerm(), false, "날이 없으면 들지 않음");
  let ver = 0;
  for (const [day, , term] of days) { ver = ok200(await W(T.wk, "termMockSave", { term_id: t.id, assessment_id: id, on_date: day, ver })).ver; eq([(await get()).school_year, await inTerm()], [2028, term], `보는 날 ${day}`); }
  await sql`delete from class.courses where id = ${c.id}`; ok200(await W(T.adm, "mockDelete", { id, ver: (await get()).ver }));
} });

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
