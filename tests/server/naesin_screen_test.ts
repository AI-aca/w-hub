// 서버 바탕 3(새 [내신] 메뉴 화면용) 서버 시험 — naesinPick · naesinSubjectMove · anaSheet · anaEnsure · anaCell · anaCells · anaRowAdd · anaRowDelete ·
//   anaRowMove · anaUpload · anaLog · anaUndo · anaCodesSave(from) · anaCenterSave(from) · 첫 화면 '이어서 하기'의 문항 입력.
// 동작마다: 권한 조합(열람·입력·관리·한쪽 영역만) · 센터 범위(성적내신과 분석의 센터 범위가 다른 계정) · 닫힌 영역 · 동시 수정 충돌 · 0건 · 잘못된 입력.
// 옛 동작(anaGet·anaSave·naesinBoot)의 응답 모양이 그대로인지도 본다. 가상 자료만. 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8101);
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
  const res = await handle(new Request("http://x/api", {
    method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body),
  }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string, name = email) => (await call({ action: "login", credential: await googleToken({ email, name }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const code = (r: { status: number; json: J }) => [r.status, r.json.code ?? "ok"];
const ready = async (area: string, on: boolean) => { await sql`update core.workspace_areas set ready = ${on} where workspace_id = 'weiz' and area = ${area}`; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, SC: Record<string, number> = {}, I: J = {};
const Y = 2026;
const key = (school: string, o: J = {}) => ({ school_id: SC[school], school_year: Y, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });
const ids = (qs: J[]) => qs.map((q) => q.id);

Deno.test({ name: "준비: 계정(영역·단계·센터 범위 조합)·과목·학교·내신 성적·문항 분석", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) if (c.workspace_id === "weiz") C[c.name] = c.id;
  await ready("analysis", true); await ready("scores_naesin", true);
  const m = (area: string, role: string, cids: number[] | null = null) => ({ workspace_id: "weiz", area, role, center_ids: cids });
  const users: [string, J[]][] = [
    ["av", [m("analysis", "viewer")]], ["ae", [m("analysis", "editor")]], ["ae2", [m("analysis", "editor")]], ["aa", [m("analysis", "admin")]],
    ["as", [m("analysis", "editor", [C["송도"]])]], // 분석 입력, 소라만
    ["nv", [m("scores_naesin", "viewer")]], ["na", [m("scores_naesin", "admin")]],
    ["bv", [m("scores_naesin", "viewer"), m("analysis", "viewer")]], // 둘 다 열람
    // 두 영역 센터 범위가 다름: 성적내신 = 소라(관리), 분석 = 다래(관리)
    ["x", [m("scores_naesin", "admin", [C["송도"]]), m("analysis", "admin", [C["청라"]])]],
    ["none", [m("students", "viewer")]],
  ];
  for (const [u, ms] of users) {
    await login(`s3${u}@test.kr`, `바탕${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `s3${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`s3${u}@test.kr`, `바탕${u}`);
  }
  for (const [c, n, l] of [["송도", "수학", "basic"], ["송도", "영어", "english"], ["송도", "과학", "basic"], ["청라", "수학", "basic"]]) {
    ok200(await W("owner", "naesinSubjectSave", { center_id: C[c], name: n, layout: l }));
  }
  for (const [c, n, l] of [["송도", "가상소라중", "중"], ["송도", "가상소라고", "고"], ["청라", "가상다래중", "중"]]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C[c]}, ${n}, ${l}, 1) returning id::int as id`;
    SC[n] = s.id;
  }
  // 성적 기록: 소라 수학 1학기 중간(가상소라중 중2 두 명, 한 명은 점수 없음)
  const st: string[] = [];
  for (const n of ["가상하나", "가상두리"]) {
    st.push(ok200(await W("owner", "naesinStudentAdd", { center_id: C["송도"], school_year: Y, school_id: SC.가상소라중, grade_at: "중2", name: n })).student.id);
  }
  const e = ok200(await W("owner", "naesinExamEnsure", { center_id: C["송도"], school_year: Y, semester: 1, period: "중간", subject: "수학" }));
  I.exam = e.id;
  ok200(await W("owner", "naesinRowAdd", { id: e.id, school_id: SC.가상소라중, grade_at: "중2", student_id: st[0], score: "88" }));
  ok200(await W("owner", "naesinRowAdd", { id: e.id, school_id: SC.가상소라중, grade_at: "중2", student_id: st[1] }));
  // 배포 순서: 0019(바뀐 내역 표) 전에 서버 함수가 나가도 첫 화면(이어서 하기)·옛 화면의 저장은 멈추지 않음.
  //   서버는 '0019 있음'만 기억하므로 이 시험 파일에서 바뀐 내역 표를 처음 쓰기 전에 본다
  await sql`alter table exam_analysis.paper_log rename to paper_log_before0019`; // 0019 를 아직 안 넣은 실서버와 같은 상태
  try {
    const h = await call({ action: "homeData", token: T.ae, ws: "weiz" });
    eq(h.status, 200, JSON.stringify(h.json));
    const sv = await W("owner", "anaSave", { ...key("가상다래중", { school_year: 2025 }), base: 0, questions: [{ no: "1", form: "객관식" }] });
    eq(sv.status, 200, `0019 전에도 옛 저장(통째 바뀜 기록은 건너뜀): ${JSON.stringify(sv.json)}`);
  } finally { await sql`alter table exam_analysis.paper_log_before0019 rename to paper_log`; }
  // 문항 기록: 소라 가상소라중 2학년 1학기 기말(옛 통째 저장), 다래 가상다래중 2학년 1학기 중간
  ok200(await W("owner", "anaSave", { ...key("가상소라중", { period: "기말" }), base: 0, comment: "가상 총평", questions: [{ no: "1", form: "객관식", unit: "가상 단원" }] }));
  ok200(await W("owner", "anaSave", { ...key("가상다래중"), base: 0, questions: [{ no: "1", form: "서술형" }, { no: "2", form: "객관식" }] }));
}});

Deno.test({ name: "naesinPick: 목록은 naesinBoot 와 같고, 기록 표시는 성적·문항 따로 — 그 영역 권한·열림·센터 범위가 있을 때만(없으면 null)", ...opts, fn: async () => {
  for (const [u, area] of [["owner", "scores_naesin"], ["bv", "analysis"], ["x", "scores_naesin"], ["x", "analysis"]]) {
    const boot = ok200(await W(u, "naesinBoot", { area }));
    const pick = ok200(await W(u, "naesinPick", { area }));
    eq({ ...pick, marks: undefined, push_ready: undefined }, { ...boot, marks: undefined, push_ready: undefined }, `${u} ${area}: 목록이 naesinBoot 와 같음`);
    eq(typeof pick.push_ready, "boolean", "홈페이지 연결이 되어 있는지");
    eq(pick.marks, null, "센터·학년도·과목이 없으면 기록 표시 없음");
  }
  const at = (center: string, o: J = {}) => ({ center_id: C[center], school_year: Y, subject: "수학", ...o });
  const here = at("송도"), own = ok200(await W("owner", "naesinPick", here)).marks;
  eq(own.scores, [{ semester: 1, period: "중간", school_id: SC.가상소라중, grade_at: "중2", rows: 2, scored: 1 }], "성적 기록: 학교·학년별 줄 수·점수 넣은 수");
  // 옛 화면(rValid)과 같이 상태가 정상인 점수만: 미응시로 바꾸면 빠지고, 정상으로 되돌리면 다시 듦
  const [r1] = await sql`select id::int as id from assess.attempts where assessment_id = ${I.exam} and score is not null and deleted_at is null`;
  for (const [v, from, n] of [["미응시", "정상", 0], ["정상", "미응시", 1]]) {
    ok200(await W("owner", "naesinCell", { id: I.exam, attempt_id: r1.id, field: "status", value: v, from }));
    eq(ok200(await W("owner", "naesinPick", here)).marks.scores.map((x: J) => [x.rows, x.scored]), [[2, n]], `상태 ${v}: 점수 수 ${n}`);
  }
  eq(own.papers.map((p: J) => [p.semester, p.period, p.school_id, p.grade, p.n, p.has_comment]), [[1, "기말", SC.가상소라중, 2, 1, true]], "문항 기록: 학교·학년별 문항 수·총평");
  // 성적만 / 분석만 / 둘 다
  eq(ok200(await W("nv", "naesinPick", at("송도"))).marks.papers, null, "성적 권한만: 문항 기록은 null");
  eq(ok200(await W("av", "naesinPick", { area: "analysis", ...at("송도") })).marks.scores, null, "분석 권한만: 성적 기록은 null");
  eq(code(await W("av", "naesinPick", at("송도"))), [403, "forbidden"], "분석 권한만인데 성적 영역으로 물으면 권한 없음");
  const both = ok200(await W("bv", "naesinPick", at("송도"))).marks;
  eq([both.scores.length, both.papers.length], [1, 1], "둘 다 열람: 둘 다");
  // 센터 범위가 영역마다 다른 계정(성적 = 소라, 분석 = 다래)
  const xs = ok200(await W("x", "naesinPick", at("송도"))).marks;
  eq([xs.scores.length, xs.papers], [1, null], "x 소라: 성적은 보이고 문항은 null(분석 범위는 다래)");
  eq(code(await W("x", "naesinPick", at("청라"))), [403, "forbidden"], "x 성적 화면에서 다래: 담당 센터 아님");
  const xc = ok200(await W("x", "naesinPick", { area: "analysis", ...at("청라") })).marks;
  eq([xc.scores, xc.papers.length], [null, 1], "x 기출 화면에서 다래: 문항은 보이고 성적은 null(성적 범위는 소라)");
  // 닫힌 영역: 그 영역 화면이 못 열리면 다른 화면에서도 표시 없음
  await ready("analysis", false);
  eq(ok200(await W("bv", "naesinPick", at("송도"))).marks.papers, null, "분석이 닫히면 성적 화면에서도 문항 기록 null");
  eq(code(await W("av", "naesinPick", { area: "analysis" })), [403, "area_closed"], "분석만 가진 계정: 닫힌 영역");
  eq(ok200(await W("owner", "naesinPick", at("송도"))).marks.papers.length, 1, "원장은 닫힌 영역도(registry 와 같은 규칙)");
  await ready("analysis", true);
  // 0건 · 잘못된 입력
  eq(ok200(await W("owner", "naesinPick", at("송도", { subject: "영어" }))).marks, { scores: [], papers: [] }, "기록 없는 과목: 빈 목록(null 아님)");
  eq(ok200(await W("owner", "naesinPick", at("송도", { school_year: 2030 }))).marks, { scores: [], papers: [] }, "기록 없는 학년도");
  eq(code(await W("owner", "naesinPick", { area: "모름" })), [400, "bad_request"], "영역 이름");
  eq((await W("owner", "naesinPick", at("송도", { subject: "없는과목" }))).status, 400, "센터에 없는 과목");
  eq((await W("owner", "naesinPick", at("송도", { school_year: "x" }))).status, 400, "학년도");
  eq((await W("owner", "naesinPick", { ...at("송도"), center_id: true })).status, 400, "센터 번호(참·거짓)");
  eq(code(await W("none", "naesinPick", {})), [403, "forbidden"], "두 영역 다 권한 없음");
  // 지운 줄은 세지 않음
  const sh = ok200(await W("owner", "naesinExamGet", { id: I.exam }));
  ok200(await W("owner", "naesinRowDelete", { id: I.exam, attempt_id: sh.rows[1].id }));
  eq(ok200(await W("owner", "naesinPick", at("송도"))).marks.scores[0].rows, 1, "삭제한 줄은 빠짐");
  ok200(await W("owner", "naesinRowRestore", { id: I.exam, attempt_id: sh.rows[1].id }));
}});

Deno.test({ name: "naesinSubjectMove: ↑·↓ 맞바꾸고 10·20·30 으로 다시 매김 · 끝은 그대로 · 다시 보내기 안전 · 순서가 바뀌었으면 409 · 범위는 과목 저장과 같음", ...opts, fn: async () => {
  const names = (s: J[]) => s.map((x) => x.name);
  const sub = async (n: string) => (ok200(await W("owner", "naesinBoot", {}))).subjects.find((s: J) => s.center_id === C["송도"] && s.name === n);
  await sql`update exam_analysis.subjects set sort = 0 where center_id = ${C["송도"]}`; // 순서 값이 모두 같아도(이름 순) 정해진 순서로
  const m1 = ok200(await W("na", "naesinSubjectMove", { center_id: C["송도"], id: (await sub("수학")).id, dir: "up" }));
  eq([names(m1.subjects), m1.subjects.map((s: J) => s.sort), m1.changed], [["수학", "과학", "영어"], [10, 20, 30], true]);
  const top = ok200(await W("na", "naesinSubjectMove", { center_id: C["송도"], id: (await sub("수학")).id, dir: "up" }));
  eq([names(top.subjects), top.changed], [["수학", "과학", "영어"], false], "맨 위에서 ↑ 는 그대로");
  const over = (await sub("영어")).id, me = (await sub("과학")).id;
  ok200(await W("aa", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "down", over })); // 분석 관리도
  const again = ok200(await W("aa", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "down", over }));
  eq([names(again.subjects), again.changed], [["수학", "영어", "과학"], false], "같은 요청 다시 보내기: 한 번만 옮김");
  eq(code(await W("na", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up", over: (await sub("수학")).id })), [409, "order_changed"], "보던 옆 과목이 이제 옆이 아님");
  // 권한·범위
  { // [사용]이 화면에 있던 옛 순서를 함께 보내도 그사이 바뀐 순서를 되돌리지 않는다(틀347)
    const [{ center_id }] = await sql`select center_id::int as center_id from exam_analysis.subjects where id = ${me}`;
    const now = async () => (await sql`select id::int as id, sort, active from exam_analysis.subjects where center_id = ${center_id} order by id`).map((r) => [r.id, r.sort, r.active]), was = await now();
    ok200(await W("na", "naesinSubjectSave", { center_id, id: me, sort: 999, active: true }));
    eq(await now(), was, "켜기에 실려 온 순서는 쓰지 않는다");
  }
  eq(code(await W("nv", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up" })), [403, "forbidden"], "열람은 못 함");
  eq(code(await W("ae", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up" })), [403, "forbidden"], "입력도 못 함");
  const cl = (ok200(await W("owner", "naesinBoot", {}))).subjects.find((s: J) => s.center_id === C["청라"]);
  ok200(await W("x", "naesinSubjectMove", { center_id: C["청라"], id: cl.id, dir: "up" })); // x: 분석 관리 범위(다래)로
  ok200(await W("x", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up" })); // x: 성적 관리 범위(소라)로
  await ready("analysis", false);
  eq(code(await W("x", "naesinSubjectMove", { center_id: C["청라"], id: cl.id, dir: "up" })), [403, "forbidden"], "분석이 닫히면 x 의 다래 범위는 빠짐");
  await ready("analysis", true);
  // 잘못된 입력
  eq((await W("na", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "left" })).status, 400, "방향");
  eq((await W("na", "naesinSubjectMove", { center_id: C["송도"], id: "x", dir: "up" })).status, 400, "과목 번호");
  eq(code(await W("na", "naesinSubjectMove", { center_id: C["송도"], id: cl.id, dir: "up" })), [404, "not_found"], "다른 센터의 과목");
}});

Deno.test({ name: "문항 입력 자동 저장: 시험 만들기 · 줄 더하기 · 칸 하나(충돌·이미 그 값·빈 줄 지움·시험 칸) · 권한·센터·닫힌 영역", ...opts, fn: async () => {
  const k = key("가상소라중");
  const empty = ok200(await W("av", "anaSheet", k));
  eq([empty.paper, empty.questions, empty.ver, empty.layout, empty.level], [null, [], 0, "basic", "중"], "아직 없는 시험(0건)");
  eq(code(await W("av", "anaEnsure", k)), [403, "forbidden"], "열람은 만들지 못함");
  const e = ok200(await W("ae", "anaEnsure", k));
  eq(e.created, true);
  eq(ok200(await W("ae2", "anaEnsure", k)), { ok: true, id: e.id, ver: e.ver, created: false }, "같은 열쇠는 같은 시험");
  I.p = e.id;
  // 줄 더하기
  eq(code(await W("ae", "anaRowAdd", { id: e.id, values: { no: "1" } })), [400, "empty_row"], "번호만 있는 줄은 저장하지 않음");
  const a1 = ok200(await W("ae", "anaRowAdd", { id: e.id, values: { no: "1", form: "객관식", unit: "[중2] 가상 단원" }, client_key: "k1" }));
  eq([a1.row.no, a1.row.unit, a1.row.seq], ["1", "[중2] 가상 단원 (22개정)", 1], "단원 개정 표시(옛 저장과 같은 규칙)");
  const again = ok200(await W("ae", "anaRowAdd", { id: e.id, values: { no: "1", form: "객관식" }, client_key: "k1" }));
  eq([again.exists, again.row.id], [true, a1.row.id], "같은 client_key 다시 보내기: 한 줄만");
  const a3 = ok200(await W("ae", "anaRowAdd", { id: e.id, values: { no: "3", form: "서술형" } }));
  const a2 = ok200(await W("ae", "anaRowAdd", { id: e.id, after_id: a1.row.id, values: { no: "2", form: "객관식" } }));
  eq(a2.order, [a1.row.id, a2.row.id, a3.row.id], "after_id 바로 뒤에");
  const a0 = ok200(await W("ae", "anaRowAdd", { id: e.id, after_id: 0, values: { no: "0", content: "맨 위" } }));
  eq(a0.order[0], a0.row.id, "after_id 0 = 맨 위");
  const gone = ok200(await W("ae", "anaRowAdd", { id: e.id, after_id: 999999999, values: { no: "9", content: "끝" } }));
  eq([gone.moved, gone.order.at(-1)], [true, gone.row.id], "위 줄이 없으면 맨 끝 + moved");
  const stale = ok200(await W("ae", "anaRowDelete", { id: e.id, q_id: gone.row.id, from: { no: "9", content: "옛 글" } }));
  eq([stale.conflict, stale.row.content, stale.ver], [true, "끝", gone.ver], "화면이 본 글과 다르면 지우지 않고 지금 줄");
  const rd = ok200(await W("ae", "anaRowDelete", { id: e.id, q_id: gone.row.id, from: { no: "9", content: "끝", note: "" } }));
  eq([rd.conflict, rd.prev_ver, rd.ver], [undefined, gone.ver, gone.ver + 1]);
  ok200(await W("ae", "anaRowDelete", { id: e.id, q_id: a0.row.id }));
  // 칸 하나
  const s0 = ok200(await W("av", "anaSheet", k));
  eq(ids(s0.questions), [a1.row.id, a2.row.id, a3.row.id]);
  const c1 = ok200(await W("ae", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "  가상 내용  ", from: "" }));
  eq([c1.row.content, c1.ver, c1.conflict], ["가상 내용", s0.ver + 1, undefined], "앞뒤 공백 정리 · 저장 표시 +1");
  const same = ok200(await W("ae", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "가상 내용", from: "옛 값" }));
  eq([same.conflict, same.ver], [undefined, c1.ver], "이미 그 값이면 from 이 달라도 성공(다시 보내기) · 표시 그대로");
  const cf = ok200(await W("ae2", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "다른 분 값", from: "" }));
  eq([cf.conflict, cf.row.content, cf.ver], [true, "가상 내용", c1.ver], "보던 값과 지금 값이 다르면 쓰지 않고 지금 값");
  eq(ok200(await W("av", "anaStamp", k)).ver, c1.ver, "옛 화면의 30초 확인(anaStamp)도 같은 표시");
  // 시험 칸(총평·작성자·비고)
  const pc = ok200(await W("ae", "anaCell", { id: e.id, field: "comment", value: "가상 총평입니다.", from: "" }));
  eq([pc.paper.comment, pc.paper.by_name], ["가상 총평입니다.", "바탕ae"]);
  eq(ok200(await W("ae2", "anaCell", { id: e.id, q_id: null, field: "comment", value: "x", from: "" })).conflict, true, "시험 칸도 충돌 검사");
  // 빈 줄이 되면 지움
  const rm = ok200(await W("ae", "anaCell", { id: e.id, q_id: a3.row.id, field: "form", value: "", from: "서술형" }));
  eq([rm.removed, rm.row], [true, null], "번호 말고 모두 빈 줄 → 지움");
  eq(ids(ok200(await W("av", "anaSheet", k)).questions), [a1.row.id, a2.row.id]);
  const dl = ok200(await W("ae", "anaCell", { id: e.id, q_id: a3.row.id, field: "form", value: "x", from: "" }));
  eq([dl.conflict, dl.deleted], [true, true], "없어진 줄: conflict + deleted");
  // 잘못된 입력
  eq((await W("ae", "anaCell", { id: e.id, q_id: a1.row.id, field: "score", value: "1", from: "" })).status, 400, "없는 칸");
  eq((await W("ae", "anaCell", { id: e.id, field: "content", value: "1", from: "" })).status, 400, "줄 번호 없이 문항 칸");
  eq((await W("ae", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "가".repeat(2001), from: "가상 내용" })).status, 400, "한도(자르지 않고 거절)");
  eq((await W("ae", "anaCell", { id: true, q_id: a1.row.id, field: "content", value: "1", from: "" })).status, 400, "시험 번호(참·거짓)");
  eq(code(await W("ae", "anaCell", { id: 999999999, q_id: a1.row.id, field: "content", value: "1", from: "" })), [404, "not_found"], "없는 시험");
  // 권한 · 센터 범위 · 닫힌 영역
  eq(code(await W("av", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "1", from: "가상 내용" })), [403, "forbidden"], "열람은 못 고침");
  eq(code(await W("nv", "anaSheet", k)), [403, "forbidden"], "성적 권한만: 문항 못 봄");
  const cp = ok200(await W("owner", "anaSheet", key("가상다래중")));
  eq(code(await W("as", "anaCell", { id: cp.paper.id, q_id: cp.questions[0].id, field: "content", value: "1", from: "" })), [403, "forbidden"], "소라만 입력: 다래 시험");
  eq(code(await W("as", "anaSheet", key("가상다래중"))), [403, "forbidden"], "소라만: 다래 열기");
  eq(code(await W("x", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "1", from: "가상 내용" })), [403, "forbidden"], "x: 분석 범위(다래) 밖의 소라 시험");
  ok200(await W("x", "anaCell", { id: cp.paper.id, q_id: cp.questions[0].id, field: "content", value: "x 가 씀", from: "" })); // x: 다래는 됨
  await ready("analysis", false);
  eq(code(await W("ae", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "1", from: "가상 내용" })), [403, "area_closed"], "닫힌 영역");
  eq(code(await W("av", "anaLog", { id: e.id })), [403, "area_closed"], "닫힌 영역(바뀐 내역)");
  await ready("analysis", true);
  // 옛 화면의 열기(anaGet) 응답 모양은 그대로(번호 없음·직전 저장본 정보 있음)
  const old = ok200(await W("av", "anaGet", k));
  eq(Object.keys(old).sort(), ["backup", "layout", "level", "ok", "paper", "questions", "ver"]);
  eq(Object.keys(old.questions[0]).sort(), ["content", "difficulty", "form", "no", "note", "qtype", "source", "unit", "variant"], "옛 열기의 문항에는 번호가 없음(그대로)");
}});

Deno.test({ name: "문항 입력: 같은 칸 동시 저장은 하나만 · 여러 칸(붙여넣기·정정)은 전부 아니면 없음 · 줄 옮기기 · 줄 삭제", ...opts, fn: async () => {
  const pid = I.p as number;
  const s = ok200(await W("av", "anaSheet", key("가상소라중")));
  const [q1, q2] = s.questions;
  const rs = (await race(["anaCell"], { ok: 2, calls: [["ae", "가"], ["ae2", "나"]].map(([u, v]) => () => W(u, "anaCell", { id: pid, q_id: q2.id, field: "content", value: v, from: q2.content })),
    check: (rs) => {
      eq(rs.filter((r) => r.json.conflict).length, 1, "같은 칸 동시 저장: 하나는 충돌");
      eq(rs.find((r) => r.json.conflict)!.json.row.content, rs.find((r) => !r.json.conflict)!.json.row.content, "충돌 쪽은 이긴 값을 받음");
    } })).last;
  const win = rs.find((r) => !r.json.conflict)!.json.row.content;
  // 여러 칸: 틀린 칸 → 아무것도 안 넣음
  const ver0 = ok200(await W("av", "anaSheet", key("가상소라중"))).ver;
  eq(code(await W("ae", "anaCells", { id: pid, cells: [{ q_id: q1.id, field: "qtype", value: "계산", from: "" }, { q_id: q2.id, field: "no", value: "1".repeat(21), from: "2" }] })), [400, "bad_value"]);
  eq(code(await W("ae", "anaCells", { id: pid, cells: [{ q_id: q1.id, field: "qtype", value: "계산", from: "" }, { q_id: q2.id, field: "content", value: "x", from: "다른 값" }] })), [409, "cell_conflict"]);
  eq(code(await W("ae", "anaCells", { id: pid, cells: [{ q_id: 999999999, field: "qtype", value: "계산", from: "" }] })), [409, "cell_conflict"], "없어진 줄");
  eq(ok200(await W("av", "anaSheet", key("가상소라중"))).ver, ver0, "실패하면 저장 표시도 그대로");
  eq(code(await W("ae", "anaCells", { id: pid, cells: [] })), [400, "bad_request"], "빈 목록");
  eq(code(await W("ae", "anaCells", { id: pid, cells: Array.from({ length: 2001 }, () => ({ q_id: q1.id, field: "qtype", value: "", from: "" })) })), [400, "too_many"]);
  const ok1 = ok200(await W("ae", "anaCells", { id: pid, why: "spell", cells: [
    { q_id: q1.id, field: "qtype", value: "계산", from: "" }, { q_id: q1.id, field: "qtype", value: "겹친 칸은 처음 것만", from: "" },
    { field: "author", value: "가상작성자", from: "" }, { q_id: q2.id, field: "form", value: "", from: "객관식" }, { q_id: q2.id, field: "content", value: "", from: win },
  ] }));
  eq([ok1.changed, ok1.removed, ok1.paper.author, ids(ok1.questions)], [4, [q2.id], "가상작성자", [q1.id]], "바뀐 칸 수 · 빈 줄 지움 · 시험 칸");
  eq(ok1.ver, ver0 + 1, "여러 칸은 저장 표시 +1 한 번");
  // 줄 옮기기
  const b = ok200(await W("ae", "anaRowAdd", { id: pid, values: { no: "B", form: "객관식" } })).row;
  const c = ok200(await W("ae", "anaRowAdd", { id: pid, values: { no: "C", form: "객관식" } })).row;
  const mv = ok200(await W("ae", "anaRowMove", { id: pid, q_id: c.id, dir: "up", over: b.id }));
  eq(mv.order, [q1.id, c.id, b.id]);
  eq(ok200(await W("ae", "anaRowMove", { id: pid, q_id: c.id, dir: "up", over: b.id })).order, [q1.id, c.id, b.id], "다시 보내기: 한 번만");
  eq(code(await W("ae2", "anaRowMove", { id: pid, q_id: b.id, dir: "up", over: q1.id })), [409, "order_changed"], "보던 위 줄이 이제 위가 아님");
  eq(ok200(await W("ae", "anaRowMove", { id: pid, q_id: q1.id, dir: "down", over: c.id })).order, [c.id, q1.id, b.id], "↓");
  eq((await W("ae", "anaRowMove", { id: pid, q_id: q1.id, dir: "left", over: c.id })).status, 400, "방향");
  eq(code(await W("ae", "anaRowMove", { id: pid, q_id: 999999999, dir: "up", over: c.id })), [409, "order_changed"], "없는 줄");
  const s2 = ok200(await W("av", "anaSheet", key("가상소라중")));
  eq([ids(s2.questions), s2.questions.map((q: J) => q.seq)], [[c.id, q1.id, b.id], [1, 2, 3]], "줄 번호(id)는 그대로, 순서(seq)만 1·2·3");
  eq(s2.questions[1].content, "가상 내용", "옮겨도 내용 그대로");
  // 줄 삭제(이미 없으면 그대로 성공)
  ok200(await W("ae", "anaRowDelete", { id: pid, q_id: b.id }));
  eq(ok200(await W("ae", "anaRowDelete", { id: pid, q_id: b.id })).order, [c.id, q1.id], "다시 보내기 안전");
  eq(code(await W("av", "anaRowDelete", { id: pid, q_id: c.id })), [403, "forbidden"], "열람은 못 지움");
  // 200줄 한도
  const full = Array.from({ length: 198 }, (_, i) => ({ no: String(i + 10), form: "객관식" }));
  const base = ok200(await W("av", "anaSheet", key("가상소라중"))).ver;
  ok200(await W("ae", "anaUpload", { id: pid, base, questions: [{ no: "C", form: "객관식" }, { no: "1", form: "객관식", content: "가상 내용" }, ...full] }));
  eq(code(await W("ae", "anaRowAdd", { id: pid, values: { no: "x", form: "x" } })), [400, "too_many"], "200줄이면 더 못 넣음");
}});

Deno.test({ name: "엑셀로 올리기 · 바뀐 내역 · 한 건 되돌리기(최근 기록부터 · 되돌림도 되돌림) · 옛 통째 저장과 함께", ...opts, fn: async () => {
  const pid = I.p as number, k = key("가상소라중");
  const s0 = ok200(await W("av", "anaSheet", k));
  eq(code(await W("ae", "anaUpload", { id: pid, base: s0.ver - 1, questions: [{ no: "1", form: "객관식" }] })), [409, "conflict"], "그사이 바뀌었으면 409");
  eq(code(await W("ae", "anaUpload", { id: pid, base: s0.ver })), [400, "bad_request"], "올릴 내용 없음");
  eq(code(await W("av", "anaUpload", { id: pid, base: s0.ver, comment: "x" })), [403, "forbidden"], "열람은 못 올림");
  const up = ok200(await W("ae", "anaUpload", { id: pid, base: s0.ver - 1, force: true, comment: "올린 총평", questions: [{ no: "1", form: "객관식", content: "올린 1" }, { no: "2", form: "서술형" }, { no: "", form: "" }] }));
  eq([up.questions.length, up.paper.comment, up.paper.author], [2, "올린 총평", "가상작성자"], "force 로 적용 · 빈 줄 뺌 · 주지 않은 칸(작성자)은 그대로");
  const [u1, u2] = up.questions;
  ok200(await W("ae", "anaCell", { id: pid, q_id: u1.id, field: "content", value: "고친 1", from: "올린 1" }));
  ok200(await W("ae2", "anaCell", { id: pid, q_id: u1.id, field: "content", value: "또 고친 1", from: "고친 1" }));
  ok200(await W("ae", "anaRowDelete", { id: pid, q_id: u2.id }));
  const lg = ok200(await W("av", "anaLog", { id: pid })).rows as J[];
  eq(lg.slice(0, 4).map((r) => [r.kind, r.field, r.q_id, r.by_name]), [["delete", "", u2.id, "바탕ae"], ["edit", "content", u1.id, "바탕ae2"], ["edit", "content", u1.id, "바탕ae"], ["upload", "*", null, "바탕ae"]]);
  eq([lg[1].before, lg[1].after, lg[1].label], ["고친 1", "또 고친 1", "1번째 줄(번호 1)"], "무엇을·무엇에서 무엇으로");
  eq([lg[3].before.n, lg[3].after], [200, { n: 2, comment_chars: 5, author: "가상작성자" }], "올리기는 수만(내용 전체는 보내지 않음)");
  ok(lg.some((r) => r.kind === "spell") && lg.some((r) => r.kind === "move") && lg.some((r) => r.kind === "add"), "정정·옮기기·더하기도 남음");
  // 최근 기록부터
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: lg[2].id })), [409, "not_latest"], "같은 칸에 더 나중 기록이 있으면 거절");
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: lg[3].id })), [409, "not_latest"], "올리기 뒤에 기록이 있으면 올리기는 못 되돌림");
  const un1 = ok200(await W("ae", "anaUndo", { id: pid, log_id: lg[1].id }));
  eq(un1.questions[0].content, "고친 1", "칸 되돌리기");
  const un2 = ok200(await W("ae", "anaUndo", { id: pid, log_id: lg[0].id }));
  eq([ids(un2.questions), un2.questions[1].form], [[u1.id, u2.id], "서술형"], "줄 삭제 되돌리기: 같은 번호·같은 자리");
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: lg[0].id })), [409, "not_latest"], "되돌린 기록을 또: 더 나중 기록(되돌림)이 있음");
  const lg2 = ok200(await W("av", "anaLog", { id: pid })).rows as J[];
  eq([lg2[0].kind, lg2[0].before, lg2[0].after === null], ["undo", null, false], "되돌림도 바뀐 내역에(이전·이후가 뒤바뀜)");
  const re = ok200(await W("ae", "anaUndo", { id: pid, log_id: lg2[0].id }));
  eq(ids(re.questions), [u1.id], "되돌림을 되돌림 = 다시 지움");
  ok200(await W("ae", "anaUndo", { id: pid, log_id: (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0].id })); // 다시 살림
  // 시험 칸 · 자리 되돌리기
  ok200(await W("ae", "anaCell", { id: pid, field: "memo", value: "가상 비고", from: "" }));
  ok200(await W("ae", "anaRowMove", { id: pid, q_id: u2.id, dir: "up", over: u1.id }));
  const lg3 = ok200(await W("av", "anaLog", { id: pid })).rows as J[];
  eq([lg3[0].kind, lg3[0].before, lg3[0].after], ["move", u1.id, 0], "자리: 위 줄 번호(0 = 맨 위)");
  eq(ids(ok200(await W("ae", "anaUndo", { id: pid, log_id: lg3[0].id })).questions), [u1.id, u2.id], "자리 되돌리기");
  eq(ok200(await W("ae", "anaUndo", { id: pid, log_id: lg3[1].id })).paper.memo, "", "시험 칸 되돌리기");
  // 지금 값이 그 기록의 '이후'가 아니면 거절(다른 길로 바뀜 — 예: 손으로 DB 를 고친 경우와 같은 상태)
  const c9 = ok200(await W("ae", "anaCell", { id: pid, q_id: u2.id, field: "content", value: "가상 메모", from: u2.content ?? "" }));
  await sql`update exam_analysis.paper_questions set content = '딴 값' where id = ${u2.id}`;
  const l9 = (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0];
  eq([l9.after, c9.row.content], ["가상 메모", "가상 메모"]);
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: l9.id })), [409, "cell_conflict"]);
  // 올리기 되돌리기: 올린 직후 그대로일 때만
  const s1 = ok200(await W("av", "anaSheet", k));
  ok200(await W("ae", "anaUpload", { id: pid, base: s1.ver, questions: [{ no: "Z", form: "객관식" }] }));
  const lu = (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0];
  const back = ok200(await W("ae", "anaUndo", { id: pid, log_id: lu.id }));
  eq([ids(back.questions), back.questions.map((q: J) => q.content)], [ids(s1.questions), s1.questions.map((q: J) => q.content)], "올리기 전 내용·같은 번호");
  // 잘못된 입력 · 권한
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: 999999999 })), [404, "not_found"]);
  eq((await W("ae", "anaUndo", { id: pid, log_id: "x" })).status, 400);
  eq(code(await W("av", "anaUndo", { id: pid, log_id: lu.id })), [403, "forbidden"], "열람은 못 되돌림");
  const other = ok200(await W("owner", "anaSheet", key("가상다래중"))).paper.id;
  eq(code(await W("owner", "anaUndo", { id: other, log_id: lu.id })), [404, "not_found"], "다른 시험의 기록 번호");
  // 옛 통째 저장(anaSave)과 함께: 줄 번호가 바뀌므로 옛 번호 칸 저장은 '없어진 줄', 바뀐 내역에는 되돌리기 없이 보임
  const s3 = ok200(await W("av", "anaSheet", k));
  const old = ok200(await W("ae", "anaSave", { ...k, base: s3.ver, base_id: pid, comment: "옛 저장", questions: [{ no: "1", form: "객관식" }] }));
  eq(old.id, pid, "옛 저장도 같은 시험");
  eq(ok200(await W("ae", "anaCell", { id: pid, q_id: s3.questions[0].id, field: "content", value: "x", from: s3.questions[0].content })).deleted, true);
  const lo = (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0];
  eq([lo.kind, lo.undoable], ["save", false]);
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: l9.id })), [409, "not_latest"], "옛 통째 저장보다 앞선 기록은 못 되돌림");
  // 시험을 지우면(관리) 번호로 오는 요청은 404
  ok200(await W("aa", "anaDelete", { ...k, base: old.ver, base_id: pid }));
  eq(code(await W("ae", "anaCell", { id: pid, field: "memo", value: "x", from: "" })), [404, "not_found"]);
  eq(code(await W("av", "anaLog", { id: pid })), [404, "not_found"]);
  // 바뀐 내역은 따로 된 표(0019)에 — 시험이 지워져도 딸려 지워지지 않음, 관리 › 변경 기록에는 사람·시험·날짜마다 한 줄
  const [{ n: kept }] = await sql`select count(*)::int as n from exam_analysis.paper_log where paper_id = ${pid}`;
  ok(kept > 20, `시험을 지워도 기록이 남음(${kept}줄)`);
  const audit = await sql`select email, detail from core.audit_log where action = '문항 입력' and detail->>'paper_id' = ${String(pid)} order by id`;
  eq(audit.map((a) => a.email).sort(), ["s3ae2@test.kr", "s3ae@test.kr"], "칸을 수십 번 고쳐도 사람마다 한 줄");
  eq(audit[0].detail.key, "2026학년도 가상소라중 2학년 1학기 중간 수학", "어느 시험인지 글자로");
}});

Deno.test({ name: "설정 자동 저장: 선택 목록·학원 표시 이름에 from(보던 값) — 그사이 바뀌면 conflict, 이미 그 값이면 성공, from 없으면 전과 같음", ...opts, fn: async () => {
  const cs = { kind: "form", subject: "수학", level: "중" };
  const now = async () => ok200(await W("aa", "anaCodes", {})).codes.filter((c: J) => c.kind === "form" && c.subject === "수학" && c.level === "중").map((c: J) => c.name);
  const before = await now();
  const r1 = ok200(await W("aa", "anaCodesSave", { ...cs, names: ["가상가", "가상나"], from: before }));
  eq([r1.conflict, await now()], [undefined, ["가상가", "가상나"]]);
  const r2 = ok200(await W("aa", "anaCodesSave", { ...cs, names: ["가상다"], from: before }));
  eq([r2.conflict, r2.names, await now()], [true, ["가상가", "가상나"], ["가상가", "가상나"]], "보던 목록이 옛 것: 쓰지 않고 지금 목록");
  eq(ok200(await W("aa", "anaCodesSave", { ...cs, names: ["가상가", "가상나"], from: before })).conflict, undefined, "이미 그 목록이면 성공");
  const r3 = ok200(await W("aa", "anaCodesSave", { ...cs, names: [] }));
  eq([Object.keys(r3).sort(), await now()], [["codes", "ok"], []], "from 없으면 전과 같은 응답");
  eq((await W("aa", "anaCodesSave", { ...cs, names: [], from: "x" })).status, 400, "from 모양");
  const cn = async () => ok200(await W("owner", "naesinBoot", { area: "analysis" })).centers.find((c: J) => c.id === C["송도"]).display_name;
  const d0 = await cn();
  eq(ok200(await W("aa", "anaCenterSave", { center_id: C["송도"], display_name: "가상학원", from: d0 })), { ok: true, display_name: "가상학원" });
  eq(ok200(await W("aa", "anaCenterSave", { center_id: C["송도"], display_name: "딴 이름", from: d0 })), { ok: true, conflict: true, display_name: "가상학원" });
  eq(ok200(await W("aa", "anaCenterSave", { center_id: C["송도"], display_name: "가상학원", from: d0 })), { ok: true, display_name: "가상학원" }, "이미 그 값");
  eq(await cn(), "가상학원");
  eq(code(await W("x", "anaCenterSave", { center_id: C["송도"], display_name: "x", from: "가상학원" })), [403, "forbidden"], "x 의 분석 관리 범위는 다래");
}});

Deno.test({ name: "첫 화면 '이어서 하기': 문항 입력 자동 저장도 시험 하나로 나옴(칸이 많아도 한 줄) · 분석이 닫히면 빠짐", ...opts, fn: async () => {
  const k = key("가상소라고", { grade: 1 });
  const e = ok200(await W("ae2", "anaEnsure", k));
  const r = ok200(await W("ae2", "anaRowAdd", { id: e.id, values: { no: "1", form: "객관식" } })).row;
  let from = "";
  for (let i = 0; i < 5; i++) { ok200(await W("ae2", "anaCell", { id: e.id, q_id: r.id, field: "content", value: `메모${i}`, from })); from = `메모${i}`; }
  const home = async () => ok200(await call({ action: "homeData", token: T.ae2, ws: "weiz" })).recent as J[];
  const rec = await home();
  eq(rec.filter((x) => x.did === "문항 입력").length, 1, "칸 다섯 번 = 한 줄");
  eq(rec[0].did, "문항 입력");
  const [sch] = await sql`select center_id::int as c from org.schools where id = ${k.school_id}`;
  eq(rec[0].go, { menu: "naesin", screen: "qinput", params: { center_id: sch.c, school_year: k.school_year, subject: k.subject, level: "고", school_id: k.school_id, grade: k.grade, exam: `${k.semester}-${k.period}` } }, "그 시험의 문항 입력으로(전에는 시험을 뺀 목록)");
  await ready("analysis", false);
  eq((await home()).filter((x) => x.did === "문항 입력").length, 0, "닫힌 영역은 빠짐");
  await ready("analysis", true);
}});

// ── 검수 Z7mK(PR #88) 지적마다 검수가 되살린 방법 그대로: 고치기 전 실패 · 고친 뒤 통과 ──
const logOf = async (pid: number) => ok200(await W("av", "anaLog", { id: pid })).rows as J[];
const contents = async (k: J) => (ok200(await W("av", "anaSheet", k)).questions as J[]).map((q) => q.content);

Deno.test({ name: "검수 중간-1: 통째 바꾸기(일괄 가져오기·옛 저장·직전 저장본 되돌리기)는 바뀐 내역에 남고, 그 앞 기록은 못 되돌림", ...opts, fn: async () => {
  const k = key("가상소라중", { semester: 2 });
  const e = ok200(await W("ae", "anaEnsure", k));
  const r = ok200(await W("ae", "anaRowAdd", { id: e.id, values: { no: "1", content: "가져오기전삭제된문항" } })).row;
  ok200(await W("ae", "anaRowDelete", { id: e.id, q_id: r.id }));
  const del = (await logOf(e.id))[0];
  eq([del.kind, del.q_id], ["delete", r.id]);
  // 일괄 가져오기(관리)로 같은 시험을 덮어씀
  ok200(await W("aa", "anaImport", { center_id: C["송도"], subject: "수학", groups: [{ school: "가상소라중", year: Y, grade: 2, semester: 2, term: "중간", questions: [{ no: "1", form: "서술형", content: "가져온새문항" }] }] }));
  const lg = await logOf(e.id);
  eq([lg[0].kind, lg[0].field, lg[0].undoable, lg[0].label], ["import", "*", false, "일괄 가져오기"], "바뀐 내역에 일괄 가져오기가 보임");
  eq([lg[0].before, lg[0].after], [{ n: 0, comment_chars: 0, author: "" }, { n: 1, comment_chars: 0, author: "" }], "이전·이후는 수만");
  eq(code(await W("ae", "anaUndo", { id: e.id, log_id: del.id })), [409, "not_latest"], "가져오기 앞의 줄 삭제는 못 되돌림");
  eq(await contents(k), ["가져온새문항"], "지운 문항이 되살아나지 않음");
  eq(code(await W("ae", "anaUndo", { id: e.id, log_id: lg[0].id })), [400, "not_undoable"], "통째 바꾸기 기록 자체는 되돌리기 없음(직전 저장본 되돌리기로)");
  // 옛 통째 저장 · 직전 저장본 되돌리기도 같은 막이(바뀐 내역에 한 번만 보임 — 변경 기록 줄과 겹치지 않음)
  const s1 = ok200(await W("av", "anaSheet", k));
  ok200(await W("ae", "anaCell", { id: e.id, q_id: s1.questions[0].id, field: "content", value: "칸 고침", from: s1.questions[0].content }));
  const cell = (await logOf(e.id))[0];
  const sv = ok200(await W("ae", "anaSave", { ...k, base: s1.ver + 1, base_id: e.id, questions: [{ no: "1", form: "객관식", content: "옛 저장" }] }));
  ok200(await W("ae", "anaRestore", { ...k, base: sv.ver, base_id: e.id }));
  const lg2 = await logOf(e.id);
  eq(lg2.slice(0, 3).map((x) => [x.kind, x.field, x.undoable]), [["restore", "*", false], ["save", "*", false], ["edit", "content", true]], "저장·되돌리기가 한 번씩");
  ok(lg2.every((x) => x.id > 0), "모두 새 표의 기록(옛 변경 기록에서 온 음수 번호 없음)");
  eq(code(await W("ae", "anaUndo", { id: e.id, log_id: cell.id })), [409, "not_latest"]);
  // 0019 전(또는 옛 서버로 되돌려 배포한 동안)의 통째 저장 — 변경 기록에만 있는 줄 — 앞의 기록도 계속 못 되돌림, 바뀐 내역에는 음수 번호로
  const s2 = ok200(await W("av", "anaSheet", k));
  ok200(await W("ae", "anaCell", { id: e.id, q_id: s2.questions[0].id, field: "content", value: "또 고침", from: s2.questions[0].content }));
  const c2 = (await logOf(e.id))[0];
  await sql`insert into core.audit_log (email, workspace_id, area, action, detail, at) values ('s3ae@test.kr', 'weiz', 'analysis', '문항 분석 저장', ${sql.json({ paper_id: e.id })}, now() + interval '1 second')`;
  const lg3 = await logOf(e.id);
  eq([lg3[0].kind, lg3[0].id < 0, lg3[0].undoable], ["save", true, false]);
  eq(code(await W("ae", "anaUndo", { id: e.id, log_id: c2.id })), [409, "not_latest"], "옛 통째 저장 앞의 기록");
}});

Deno.test({ name: "검수 중간-2: 줄이 생긴(되살아난) 기록은 그 줄에 더 나중 기록(칸·자리, 누가 했든)이 있으면 못 되돌림 — 기록 종류 × 뒤 기록 표", ...opts, fn: async () => {
  const k = key("가상소라중", { semester: 2, period: "기말" });
  const e = ok200(await W("ae", "anaEnsure", k)), pid = e.id;
  const last = async () => (await logOf(pid))[0];
  // 줄 더하기 → 다른 분이 칸 고침 → 줄 더하기 되돌리기
  const a = ok200(await W("ae", "anaRowAdd", { id: pid, values: { no: "1", form: "객관식" } })).row;
  const addA = await last();
  ok200(await W("ae2", "anaCell", { id: pid, q_id: a.id, field: "content", value: "다른선생님이적은중요한해설", from: "" }));
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: addA.id })), [409, "not_latest"], "줄 더하기 뒤 칸 고침");
  eq(await contents(k), ["다른선생님이적은중요한해설"], "나중에 적은 내용이 지워지지 않음");
  // 줄 더하기 → 그 줄 자리 옮김 → 줄 더하기 되돌리기
  const b = ok200(await W("ae", "anaRowAdd", { id: pid, values: { no: "2", form: "객관식" } })).row;
  const addB = await last();
  ok200(await W("ae2", "anaRowMove", { id: pid, q_id: b.id, dir: "up", over: a.id }));
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: addB.id })), [409, "not_latest"], "줄 더하기 뒤 자리 옮김");
  // 줄 삭제 → 되돌림(되살림) → 다른 분이 칸 고침 → 되살림을 되돌리기(= 다시 지움)
  ok200(await W("ae", "anaRowDelete", { id: pid, q_id: a.id }));
  ok200(await W("ae", "anaUndo", { id: pid, log_id: (await last()).id }));
  const back = await last();
  eq([back.kind, back.before, back.q_id], ["undo", null, a.id], "되살림 기록(줄 생김)");
  ok200(await W("ae2", "anaCell", { id: pid, q_id: a.id, field: "content", value: "되살린 뒤 적음", from: "다른선생님이적은중요한해설" }));
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: back.id })), [409, "not_latest"], "되살린 뒤 칸 고침");
  // 줄 삭제 → 그 줄을 지운 뒤 다른 줄 자리 옮김 → 삭제 되돌리기는 됨(지운 줄 내용 그대로, 위 줄 다음)
  const c = ok200(await W("ae", "anaRowAdd", { id: pid, values: { no: "3", form: "객관식" } })).row;
  ok200(await W("ae", "anaRowDelete", { id: pid, q_id: c.id }));
  const delC = await last();
  ok200(await W("ae2", "anaRowMove", { id: pid, q_id: a.id, dir: "up", over: b.id }));
  ok(ids(ok200(await W("ae", "anaUndo", { id: pid, log_id: delC.id })).questions).includes(c.id), "삭제 뒤 다른 줄의 기록은 막지 않음");
  // 칸 고침 → 같은 줄 자리 옮김 → 칸 되돌리기는 됨(자리는 그대로) / 자리 옮김 → 같은 줄 칸 고침 → 자리 되돌리기는 됨(내용은 그대로)
  ok200(await W("ae", "anaCell", { id: pid, q_id: b.id, field: "qtype", value: "계산", from: "" }));
  const editB = await last();
  const ord = ids(ok200(await W("av", "anaSheet", k)).questions);
  const upB = ord.indexOf(b.id) > 0 ? ord[ord.indexOf(b.id) - 1] : null;
  if (upB) ok200(await W("ae2", "anaRowMove", { id: pid, q_id: b.id, dir: "up", over: upB }));
  else ok200(await W("ae2", "anaRowMove", { id: pid, q_id: b.id, dir: "down", over: ord[1] }));
  const moveB = await last();
  eq(ok200(await W("ae", "anaUndo", { id: pid, log_id: editB.id })).questions.find((q: J) => q.id === b.id).qtype, "", "칸 고침 뒤 자리 옮김: 칸 되돌리기 됨");
  ok200(await W("ae", "anaCell", { id: pid, q_id: b.id, field: "unit", value: "가상 단원", from: "" }));
  ok200(await W("ae", "anaUndo", { id: pid, log_id: moveB.id }));
  eq(ids(ok200(await W("av", "anaSheet", k)).questions), ord, "자리 옮김 뒤 칸 고침: 자리 되돌리기 됨");
  // 칸 고침 → 그 줄 삭제 → 칸 되돌리기: 최근 기록부터(전에는 row_deleted)
  ok200(await W("ae", "anaCell", { id: pid, q_id: c.id, field: "content", value: "지울 줄", from: c.content ?? "" }));
  const editC = await last();
  ok200(await W("ae2", "anaRowDelete", { id: pid, q_id: c.id }));
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: editC.id })), [409, "not_latest"], "칸 고침 뒤 줄 삭제");
}});

Deno.test({ name: "검수 낮음-1: 이어서 하기의 문항 입력은 지금 있는 시험·내 센터로 거른 뒤 자름", ...opts, fn: async () => {
  const em = "s3as@test.kr";
  const home = async () => (ok200(await call({ action: "homeData", token: T.as, ws: "weiz" })).recent as J[]).map((x) => [x.did, x.what]);
  const k = key("가상소라중", { semester: 2, period: "중간" }), pid = ok200(await W("av", "anaSheet", k)).paper.id;
  const q = ok200(await W("av", "anaSheet", k)).questions[0];
  await sql`delete from core.audit_log where email = ${em}`;
  ok200(await W("as", "anaCell", { id: pid, q_id: q.id, field: "variant", value: "변형", from: "" }));
  await sql`delete from core.audit_log where email = ${em}`;
  const what = (await home())[0];
  eq(what[0], "문항 입력");
  // 지운(없는) 시험 30개의 기록이 더 최근이어도 밀리지 않음
  await sql`insert into exam_analysis.paper_log (workspace_id, paper_id, field, kind, email, at) select 'weiz', 990000 + g, 'note', 'edit', ${em}, now() + g * interval '1 second' from generate_series(1, 30) g`;
  eq((await home())[0], what, "없는 시험 기록 30개가 앞에 있어도 보임");
  await sql`delete from exam_analysis.paper_log where email = ${em}`;
}});

Deno.test({ name: "검수 낮음-2(PR #87 M6tK 낮음-1): 이어서 하기 250줄 경계 — 같은 1/1000초 안의 다음 쪽 줄을 건너뛰지 않음", ...opts, fn: async () => {
  const em = "s3as@test.kr";
  const home = async () => (ok200(await call({ action: "homeData", token: T.as, ws: "weiz" })).recent as J[]).map((x) => [x.did, x.what]);
  const k = key("가상소라중", { semester: 2, period: "중간" }), pid = ok200(await W("av", "anaSheet", k)).paper.id;
  // 250줄 경계: 같은 1/1000초 안(마이크로초만 다름)의 다음 쪽 줄을 건너뛰지 않음(PR #87 검수 M6tK 낮음-1)
  const cp = ok200(await W("owner", "anaSheet", key("가상다래중"))).paper.id; // as 는 다래를 못 봄
  await sql`insert into core.audit_log (email, workspace_id, area, action, detail, at) values (${em}, 'weiz', 'analysis', '문항 분석 저장', ${sql.json({ paper_id: pid })}, date_trunc('second', now()) - interval '1 hour' + interval '0.123200 second')`;
  await sql`insert into core.audit_log (email, workspace_id, area, action, detail, at) select ${em}, 'weiz', 'analysis', '문항 분석 저장', ${sql.json({ paper_id: cp })}, date_trunc('second', now()) - interval '1 hour' + interval '0.123456 second' from generate_series(1, 259)`;
  eq((await home()).map((x) => x[0]), ["문항 분석 저장"], "251번째 이후의 소라 시험이 보임");
  await sql`delete from core.audit_log where email = ${em}`;
}});

Deno.test({ name: "검수 낮음-2: 되돌리기의 시각 비교는 DB 안의 값끼리(같은 1/1000초 안에서 먼저 끝난 옛 저장을 '더 나중'으로 보지 않음)", ...opts, fn: async () => {
  const k = key("가상소라중", { semester: 2, period: "중간" }), pid = ok200(await W("av", "anaSheet", k)).paper.id;
  // 되돌리기: 같은 1/1000초 안에서 칸 저장보다 먼저 끝난 옛 저장이 '더 나중'으로 잘못 걸리지 않음
  const s = ok200(await W("av", "anaSheet", k));
  ok200(await W("ae", "anaSave", { ...k, base: s.ver, base_id: pid, questions: [{ no: "1", form: "객관식", content: "같은 1/1000초" }] }));
  const r = ok200(await W("av", "anaSheet", k)).questions[0];
  ok200(await W("ae", "anaCell", { id: pid, q_id: r.id, field: "content", value: "직후 칸", from: r.content }));
  const l = (await logOf(pid)).find((x) => x.kind === "edit")!;
  eq(l.after, "직후 칸");
  await sql`update core.audit_log set at = '2026-12-11T09:00:00.123200+00' where area = 'analysis' and action in ('문항 분석 저장', '문항 분석 직전 저장본 되돌리기') and detail->>'paper_id' = ${String(pid)}`;
  await sql`update exam_analysis.paper_log set at = '2026-12-11T09:00:00.123800+00' where id = ${l.id}`;
  eq(ok200(await W("ae", "anaUndo", { id: pid, log_id: l.id })).questions[0].content, "같은 1/1000초", "되돌리기 됨");
}});

Deno.test({ name: "검수 낮음-3: 번호를 받는 인자(없어도 되는 것 포함)는 참·거짓·배열·소수·글자를 400 으로", ...opts, fn: async () => {
  const k = key("가상소라중", { semester: 2 }), s = ok200(await W("av", "anaSheet", k)), pid = s.paper.id, q = s.questions[0];
  const sub = (ok200(await W("owner", "naesinBoot", {}))).subjects.filter((x: J) => x.center_id === C["송도"]);
  const lid = (await logOf(pid))[0].id;
  const BAD = [true, false, [1], 1.5, "abc"];
  const cases: [string, string, J, string][] = [
    ["ae", "anaRowAdd", { id: pid, values: { no: "9", form: "객관식" } }, "after_id"],
    ["ae", "anaUpload", { id: pid, comment: "x" }, "base"],
    ["ae", "anaCell", { q_id: q.id, field: "content", value: "x", from: "" }, "id"],
    ["ae", "anaCell", { id: pid, field: "content", value: "x", from: "" }, "q_id"],
    ["ae", "anaRowDelete", { id: pid }, "q_id"],
    ["ae", "anaRowMove", { id: pid, q_id: q.id, dir: "up" }, "over"],
    ["av", "anaLog", {}, "id"],
    ["ae", "anaUndo", { id: pid }, "log_id"],
    ["av", "anaSheet", { ...k }, "school_id"], ["av", "anaSheet", { ...k }, "school_year"], ["av", "anaSheet", { ...k }, "grade"], ["av", "anaSheet", { ...k }, "semester"],
    ["ae", "anaEnsure", { ...k }, "school_year"], ["ae", "anaEnsure", { ...k }, "grade"],
    ["owner", "naesinPick", { school_year: Y, subject: "수학" }, "center_id"], ["owner", "naesinPick", { center_id: C["송도"], subject: "수학" }, "school_year"],
    ["na", "naesinSubjectMove", { center_id: C["송도"], id: sub[0].id, dir: "down" }, "over"],
    ["na", "naesinSubjectMove", { center_id: C["송도"], dir: "down" }, "id"], ["na", "naesinSubjectMove", { id: sub[0].id, dir: "down" }, "center_id"],
  ];
  const wrong: string[] = [];
  for (const [u, act, b, f] of cases) {
    for (const v of BAD) {
      const r = await W(u, act, { ...b, [f]: v });
      if (r.status !== 400) wrong.push(`${act}.${f}=${JSON.stringify(v)} → ${r.status}`);
    }
  }
  eq(wrong, [], `모두 400: ${wrong.join(" | ")}`);
  eq(ok200(await W("av", "anaSheet", k)).ver, s.ver, "아무것도 바뀌지 않음");
  void lid;
}});

Deno.test({ name: "0019 바뀐 내역 표: RLS·정책 whub_app_all 하나·공개 키 권한 0·시험에 외래 키 없음(딸려 지워지지 않음)·이어서 하기 색인", ...opts, fn: async () => {
  eq((await sql`select has_sequence_privilege('whub_app', 'exam_analysis.paper_log_id_seq', 'usage') as u`)[0].u, true, "번호표 권한도 0014 의 다른 표와 같게(검수 낮음-4)");
  eq((await sql`select indexname from pg_indexes where indexname = 'audit_log_paper_save_idx'`).length, 1, "옛 통째 저장 기록 찾기 색인");
  const plan = await sql.begin(async (t) => {
    await t`set local enable_seqscan = off`;
    return (await t.unsafe(`explain select id from core.audit_log where workspace_id = 'weiz' and area = 'analysis'
      and action in ('문항 분석 저장', '문항 분석 직전 저장본 되돌리기') and detail->>'paper_id' = '1' order by at desc, id desc limit 300`)).map((r) => Object.values(r)[0]).join("\n");
  });
  ok(plan.includes("audit_log_paper_save_idx") && !plan.includes("Seq Scan"), `바뀐 내역의 옛 저장 찾기가 변경 기록 표를 통째로 훑지 않음:\n${plan}`);
  eq((await sql`select relrowsecurity as on from pg_class where oid = 'exam_analysis.paper_log'::regclass`)[0].on, true);
  eq((await sql`select policyname, roles from pg_policies where schemaname = 'exam_analysis' and tablename = 'paper_log'`).map((r) => [r.policyname, r.roles]), [["whub_app_all", ["whub_app"]]]);
  eq((await sql`select grantee from information_schema.role_table_grants where table_schema = 'exam_analysis' and table_name = 'paper_log' and grantee in ('anon', 'authenticated')`).length, 0);
  eq((await sql`select confrelid::regclass::text as t from pg_constraint where conrelid = 'exam_analysis.paper_log'::regclass and contype = 'f'`).map((r) => r.t), ["core.workspaces"], "외래 키는 작업공간 하나뿐");
  eq((await sql`select indexname from pg_indexes where indexname in ('paper_log_paper_idx', 'paper_log_email_idx', 'audit_log_email_idx', 'attempt_log_email_idx', 'audit_log_paper_save_idx') order by 1`).map((r) => r.indexname),
    ["attempt_log_email_idx", "audit_log_email_idx", "audit_log_paper_save_idx", "paper_log_email_idx", "paper_log_paper_idx"]);
}});

Deno.test({ name: "기록 2만 줄: 바뀐 내역 조회·되돌리기 시간(같은 시험 2만 줄 + 다른 시험 2만 줄)", ...opts, fn: async () => {
  const k = key("가상소라고", { grade: 2 });
  const e = ok200(await W("ae", "anaEnsure", k));
  const r = ok200(await W("ae", "anaRowAdd", { id: e.id, values: { no: "1", form: "객관식" } })).row;
  for (const pid of [e.id, 999999]) {
    await sql`insert into exam_analysis.paper_log (workspace_id, paper_id, q_id, field, kind, before, after, label, email, at)
             select 'weiz', ${pid}, ${r.id}, 'content', 'edit', to_jsonb('옛' || g), to_jsonb('옛' || (g + 1)), '1번째 줄', 's3ae@test.kr', now() - interval '1 day' + g * interval '1 ms'
             from generate_series(1, 20000) g`;
  }
  await sql`analyze exam_analysis.paper_log`;
  ok200(await W("ae", "anaCell", { id: e.id, q_id: r.id, field: "content", value: "새 메모", from: "" }));
  let t = performance.now();
  const lg = ok200(await W("av", "anaLog", { id: e.id })).rows as J[];
  const tLog = performance.now() - t;
  eq([lg.length, lg[0].after], [300, "새 메모"]);
  t = performance.now();
  const un = ok200(await W("ae", "anaUndo", { id: e.id, log_id: lg[0].id }));
  const tUndo = performance.now() - t;
  eq(un.questions[0].content, "");
  t = performance.now();
  eq(code(await W("ae", "anaUndo", { id: e.id, log_id: lg[5].id })), [409, "not_latest"]);
  const tLater = performance.now() - t;
  console.log(`  2만 줄: 바뀐 내역 ${tLog.toFixed(0)}ms · 되돌리기 ${tUndo.toFixed(0)}ms · 최근 아님 거절 ${tLater.toFixed(0)}ms`);
  ok(tLog < 3000 && tUndo < 3000 && tLater < 3000, "3초 안(넉넉한 상한 — 시험 PC 차이)");
}});

// 동시 저장 시험 틀(race.ts)로 [기출 분석] 문항 입력 저장 동작마다: 같은 시험·같은 줄을 같은 순간에 → 시험·줄이 하나씩만, 순서 번호 겹침 없음, 500·멈춤 0.
// 새 시험(기말)에서만. 시험 줄 잠금 한 번이라 결과가 정해져 있다(확률에 기대지 않음).
Deno.test({ name: "동시 저장(틀): 시험 만들기·줄 더하기(같은 열쇠·다른 줄)·줄 지우기↔칸·여러 칸·줄 옮기기·되돌리기", ...opts, fn: async () => {
  const k = key("가상소라중", { grade: 3, semester: 2, period: "기말" });
  const [e] = (await race(["anaEnsure"], { ok: 2, calls: ["ae", "ae2"].map((u) => () => W(u, "anaEnsure", k)),
    check: (rs) => { eq(rs[0].json.id, rs[1].json.id, "같은 시험"); eq(rs.filter((r) => r.json.created).length, 1, "만든 것은 하나"); } })).last.map((r) => r.json);
  const pid = e.id as number;
  const qs = async () => ok200(await W("av", "anaSheet", k)).questions as J[];
  await race(["anaRowAdd"], { rounds: 3, ok: 2, setup: async (i) => ({ i, n: (await qs()).length }),
    calls: ["ae", "ae"].map((u) => ({ i }: { i: number; n: number }) => W(u, "anaRowAdd", { id: pid, values: { no: `k${i}`, form: "객관식" }, client_key: `race${i}` })),
    check: async (_, { n }) => eq((await qs()).length, n + 1, "같은 열쇠는 줄 하나") });
  await race(["anaRowAdd"], { ok: 3, setup: async () => (await qs()).length,
    calls: [1, 2, 3].map((j) => () => W(j % 2 ? "ae" : "ae2", "anaRowAdd", { id: pid, values: { no: `n${j}`, form: "서술형" } })),
    check: async (_, n) => { const q = await qs(); eq([q.length, new Set(q.map((x) => x.id)).size], [n + 3, n + 3], "셋 다 남고 겹침 없음"); } });
  // 줄 지우기 ↔ 그 줄 칸 저장: 어느 쪽이 먼저든 줄은 지워져 있고 500 없음
  await race(["anaRowDelete", "anaCell"], { rounds: 4,
    setup: async (i) => ok200(await W("ae", "anaRowAdd", { id: pid, values: { no: `d${i}`, form: "객관식" } })).row.id as number,
    calls: [(q) => W("ae", "anaRowDelete", { id: pid, q_id: q }), (q) => W("ae2", "anaCell", { id: pid, q_id: q, field: "content", value: "지우는 중", from: "" })],
    check: async ([del], q) => { eq(del.status, 200); eq((await qs()).some((x) => x.id === q), false, "줄 지워짐"); } });
  // 여러 칸(붙여넣기·정정): 같은 칸을 같은 from 으로 둘 → 하나 200, 하나 409(전부 아니면 없음)
  const [q1, q2] = await qs();
  await race(["anaCells"], { rounds: 3, statuses: [200, 409],
    setup: async (i) => { const q = await qs(); return { i, a: q.find((x) => x.id === q1.id)!.content ?? "", b: q.find((x) => x.id === q2.id)!.content ?? "" }; },
    calls: ["ae", "ae2"].map((u) => ({ i, a, b }: { i: number; a: string; b: string }) => W(u, "anaCells", { id: pid, cells: [{ q_id: q1.id, field: "content", value: `가${i}${u}`, from: a }, { q_id: q2.id, field: "content", value: `나${i}${u}`, from: b }] })) }); // 값은 회차마다 새로(지금 값과 같으면 "바뀐 것 없음" 200 이 되어 시험이 흔들림)
  // 줄 옮기기: 같은 두 줄을 서로 반대로 → 줄이 겹치거나 빠지지 않음
  const all = (await qs()).map((x) => x.id as number);
  await race(["anaRowMove"], { rounds: 4, ok: [1, 2],
    calls: [() => W("ae", "anaRowMove", { id: pid, q_id: q2.id, dir: "up", over: q1.id }), () => W("ae2", "anaRowMove", { id: pid, q_id: q1.id, dir: "down", over: q2.id })],
    check: async () => eq((await qs()).map((x) => x.id as number).sort(), [...all].sort(), "줄이 겹치거나 빠지지 않음") });
  // 되돌리기 둘(같은 기록) → 하나만
  await race(["anaUndo"], { rounds: 3, ok: 1,
    setup: async (i) => {
      const from = (await qs()).find((x) => x.id === q1.id)!.content ?? "";
      ok200(await W("ae", "anaCell", { id: pid, q_id: q1.id, field: "content", value: `되돌릴 ${i}`, from }));
      return { from, log: (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0].id as number };
    },
    calls: ["ae", "ae2"].map((u) => ({ log }: { from: string; log: number }) => W(u, "anaUndo", { id: pid, log_id: log })),
    check: async (_, { from }) => eq((await qs()).find((x) => x.id === q1.id)!.content ?? "", from, "한 번만 되돌림") });
  // 엑셀로 올리기 두 창(같은 base) → 하나 200, 다른 쪽 409 · 남은 문항은 이긴 쪽 묶음 그대로(섞이지 않음)
  const nos = async () => (await qs()).map((x) => String(x.no));
  await race(["anaUpload"], { rounds: 3, statuses: [200, 409],
    setup: async (i) => ({ i, base: ok200(await W("av", "anaSheet", k)).ver as number }),
    calls: ["가", "나"].map((v, j) => ({ i, base }: { i: number; base: number }) => W(j ? "ae2" : "ae", "anaUpload", { id: pid, base, comment: `올린 총평 ${i}${v}`,
      questions: [{ no: `${v}${i}1`, form: "객관식" }, { no: `${v}${i}2`, form: "서술형" }] })),
    check: async (rs, { i }) => {
      const v = rs[0].status === 200 ? "가" : "나";
      eq(await nos(), [`${v}${i}1`, `${v}${i}2`], "이긴 쪽 문항만");
    } });
  // 일괄 가져오기 두 창(같은 시험, 다른 문항 묶음) → 시험 열쇠 잠금으로 차례로: 둘 다 200, 남은 문항은 둘 중 하나의 묶음 그대로
  const [{ center }] = await sql`select center_id::int as center from org.schools where id = ${SC["가상소라중"]}`;
  await race(["anaImport"], { rounds: 3, ok: 2,
    calls: ["가", "나"].map((v) => (_s: undefined, k2: number) => W("aa", "anaImport", { center_id: center, subject: "수학",
      groups: [{ school: "가상소라중", year: Y, grade: 3, semester: 2, term: "기말", questions: [{ no: `가져${v}1`, form: "객관식" }, { no: `가져${v}2`, form: "객관식" }, { no: `가져${v}${k2}3`, form: "서술형" }] }] })),
    check: async () => {
      const n = await nos();
      ok(["가", "나"].some((v) => JSON.stringify(n.slice(0, 2)) === JSON.stringify([`가져${v}1`, `가져${v}2`]) && n.length === 3 && n[2].startsWith(`가져${v}`)), `섞이지 않음: ${n}`);
    } });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
