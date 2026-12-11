// 서버 바탕 3(새 [내신] 메뉴 화면용) 서버 시험 — naesinPick · naesinSubjectMove · anaSheet · anaEnsure · anaCell · anaCells · anaRowAdd · anaRowDelete ·
//   anaRowMove · anaUpload · anaLog · anaUndo · anaCodesSave(from) · anaCenterSave(from) · 첫 화면 '이어서 하기'의 문항 입력.
// 동작마다: 권한 조합(열람·입력·관리·한쪽 영역만) · 센터 범위(성적내신과 분석의 센터 범위가 다른 계정) · 닫힌 영역 · 동시 수정 충돌 · 0건 · 잘못된 입력.
// 옛 동작(anaGet·anaSave·naesinBoot)의 응답 모양이 그대로인지도 본다. 가상 자료만. 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

const JWKS_PORT = Number(Deno.env.get("WHUB_TEST_JWKS_PORT") ?? 8101);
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
    ["as", [m("analysis", "editor", [C["송도"]])]], // 분석 입력, 송도만
    ["nv", [m("scores_naesin", "viewer")]], ["na", [m("scores_naesin", "admin")]],
    ["bv", [m("scores_naesin", "viewer"), m("analysis", "viewer")]], // 둘 다 열람
    // 두 영역 센터 범위가 다름: 성적내신 = 송도(관리), 분석 = 청라(관리)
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
  for (const [c, n, l] of [["송도", "가상송도중", "중"], ["송도", "가상송도고", "고"], ["청라", "가상청라중", "중"]]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C[c]}, ${n}, ${l}, 1) returning id::int as id`;
    SC[n] = s.id;
  }
  // 성적 기록: 송도 수학 1학기 중간(가상송도중 중2 두 명, 한 명은 점수 없음)
  const st: string[] = [];
  for (const n of ["가상하나", "가상두리"]) {
    st.push(ok200(await W("owner", "naesinStudentAdd", { center_id: C["송도"], school_year: Y, school_id: SC.가상송도중, grade_at: "중2", name: n })).student.id);
  }
  const e = ok200(await W("owner", "naesinExamEnsure", { center_id: C["송도"], school_year: Y, semester: 1, period: "중간", subject: "수학" }));
  I.exam = e.id;
  ok200(await W("owner", "naesinRowAdd", { id: e.id, school_id: SC.가상송도중, grade_at: "중2", student_id: st[0], score: "88" }));
  ok200(await W("owner", "naesinRowAdd", { id: e.id, school_id: SC.가상송도중, grade_at: "중2", student_id: st[1] }));
  // 문항 기록: 송도 가상송도중 2학년 1학기 기말(옛 통째 저장), 청라 가상청라중 2학년 1학기 중간
  ok200(await W("owner", "anaSave", { ...key("가상송도중", { period: "기말" }), base: 0, comment: "가상 총평", questions: [{ no: "1", form: "객관식", unit: "가상 단원" }] }));
  ok200(await W("owner", "anaSave", { ...key("가상청라중"), base: 0, questions: [{ no: "1", form: "서술형" }, { no: "2", form: "객관식" }] }));
}});

Deno.test({ name: "배포 순서: 0019(바뀐 내역 표) 전에 서버 함수가 나가도 첫 화면(이어서 하기)은 멈추지 않음", ...opts, fn: async () => {
  await sql`alter table exam_analysis.paper_log rename to paper_log_before0019`; // 0019 를 아직 안 넣은 실서버와 같은 상태
  try {
    const h = await call({ action: "homeData", token: T.ae, ws: "weiz" });
    eq(h.status, 200, JSON.stringify(h.json));
  } finally { await sql`alter table exam_analysis.paper_log_before0019 rename to paper_log`; }
}});

Deno.test({ name: "naesinPick: 목록은 naesinBoot 와 같고, 기록 표시는 성적·문항 따로 — 그 영역 권한·열림·센터 범위가 있을 때만(없으면 null)", ...opts, fn: async () => {
  for (const [u, area] of [["owner", "scores_naesin"], ["bv", "analysis"], ["x", "scores_naesin"], ["x", "analysis"]]) {
    const boot = ok200(await W(u, "naesinBoot", { area }));
    const pick = ok200(await W(u, "naesinPick", { area }));
    eq({ ...pick, marks: undefined }, { ...boot, marks: undefined }, `${u} ${area}: 목록이 naesinBoot 와 같음`);
    eq(pick.marks, null, "센터·학년도·과목이 없으면 기록 표시 없음");
  }
  const at = (center: string, o: J = {}) => ({ center_id: C[center], school_year: Y, subject: "수학", ...o });
  const own = ok200(await W("owner", "naesinPick", at("송도"))).marks;
  eq(own.scores, [{ semester: 1, period: "중간", school_id: SC.가상송도중, grade_at: "중2", rows: 2, scored: 1 }], "성적 기록: 학교·학년별 줄 수·점수 넣은 수");
  eq(own.papers.map((p: J) => [p.semester, p.period, p.school_id, p.grade, p.n, p.has_comment]), [[1, "기말", SC.가상송도중, 2, 1, true]], "문항 기록: 학교·학년별 문항 수·총평");
  // 성적만 / 분석만 / 둘 다
  eq(ok200(await W("nv", "naesinPick", at("송도"))).marks.papers, null, "성적 권한만: 문항 기록은 null");
  eq(ok200(await W("av", "naesinPick", { area: "analysis", ...at("송도") })).marks.scores, null, "분석 권한만: 성적 기록은 null");
  eq(code(await W("av", "naesinPick", at("송도"))), [403, "forbidden"], "분석 권한만인데 성적 영역으로 물으면 권한 없음");
  const both = ok200(await W("bv", "naesinPick", at("송도"))).marks;
  eq([both.scores.length, both.papers.length], [1, 1], "둘 다 열람: 둘 다");
  // 센터 범위가 영역마다 다른 계정(성적 = 송도, 분석 = 청라)
  const xs = ok200(await W("x", "naesinPick", at("송도"))).marks;
  eq([xs.scores.length, xs.papers], [1, null], "x 송도: 성적은 보이고 문항은 null(분석 범위는 청라)");
  eq(code(await W("x", "naesinPick", at("청라"))), [403, "forbidden"], "x 성적 화면에서 청라: 담당 센터 아님");
  const xc = ok200(await W("x", "naesinPick", { area: "analysis", ...at("청라") })).marks;
  eq([xc.scores, xc.papers.length], [null, 1], "x 기출 화면에서 청라: 문항은 보이고 성적은 null(성적 범위는 송도)");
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
  eq(code(await W("nv", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up" })), [403, "forbidden"], "열람은 못 함");
  eq(code(await W("ae", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up" })), [403, "forbidden"], "입력도 못 함");
  const cl = (ok200(await W("owner", "naesinBoot", {}))).subjects.find((s: J) => s.center_id === C["청라"]);
  ok200(await W("x", "naesinSubjectMove", { center_id: C["청라"], id: cl.id, dir: "up" })); // x: 분석 관리 범위(청라)로
  ok200(await W("x", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "up" })); // x: 성적 관리 범위(송도)로
  await ready("analysis", false);
  eq(code(await W("x", "naesinSubjectMove", { center_id: C["청라"], id: cl.id, dir: "up" })), [403, "forbidden"], "분석이 닫히면 x 의 청라 범위는 빠짐");
  await ready("analysis", true);
  // 잘못된 입력
  eq((await W("na", "naesinSubjectMove", { center_id: C["송도"], id: me, dir: "left" })).status, 400, "방향");
  eq((await W("na", "naesinSubjectMove", { center_id: C["송도"], id: "x", dir: "up" })).status, 400, "과목 번호");
  eq(code(await W("na", "naesinSubjectMove", { center_id: C["송도"], id: cl.id, dir: "up" })), [404, "not_found"], "다른 센터의 과목");
}});

Deno.test({ name: "문항 입력 자동 저장: 시험 만들기 · 줄 더하기 · 칸 하나(충돌·이미 그 값·빈 줄 지움·시험 칸) · 권한·센터·닫힌 영역", ...opts, fn: async () => {
  const k = key("가상송도중");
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
  ok200(await W("ae", "anaRowDelete", { id: e.id, q_id: gone.row.id }));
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
  const cp = ok200(await W("owner", "anaSheet", key("가상청라중")));
  eq(code(await W("as", "anaCell", { id: cp.paper.id, q_id: cp.questions[0].id, field: "content", value: "1", from: "" })), [403, "forbidden"], "송도만 입력: 청라 시험");
  eq(code(await W("as", "anaSheet", key("가상청라중"))), [403, "forbidden"], "송도만: 청라 열기");
  eq(code(await W("x", "anaCell", { id: e.id, q_id: a1.row.id, field: "content", value: "1", from: "가상 내용" })), [403, "forbidden"], "x: 분석 범위(청라) 밖의 송도 시험");
  ok200(await W("x", "anaCell", { id: cp.paper.id, q_id: cp.questions[0].id, field: "content", value: "x 가 씀", from: "" })); // x: 청라는 됨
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
  const s = ok200(await W("av", "anaSheet", key("가상송도중")));
  const [q1, q2] = s.questions;
  const rs = await Promise.all([
    W("ae", "anaCell", { id: pid, q_id: q2.id, field: "note", value: "가", from: "" }),
    W("ae2", "anaCell", { id: pid, q_id: q2.id, field: "note", value: "나", from: "" }),
  ]);
  eq(rs.map((r) => r.status), [200, 200]);
  eq(rs.filter((r) => r.json.conflict).length, 1, "같은 칸 동시 저장: 하나는 충돌");
  const win = rs.find((r) => !r.json.conflict)!.json.row.note;
  eq(rs.find((r) => r.json.conflict)!.json.row.note, win, "충돌 쪽은 이긴 값을 받음");
  // 여러 칸: 틀린 칸 → 아무것도 안 넣음
  const ver0 = ok200(await W("av", "anaSheet", key("가상송도중"))).ver;
  eq(code(await W("ae", "anaCells", { id: pid, cells: [{ q_id: q1.id, field: "qtype", value: "계산", from: "" }, { q_id: q2.id, field: "no", value: "1".repeat(21), from: "2" }] })), [400, "bad_value"]);
  eq(code(await W("ae", "anaCells", { id: pid, cells: [{ q_id: q1.id, field: "qtype", value: "계산", from: "" }, { q_id: q2.id, field: "note", value: "x", from: "다른 값" }] })), [409, "cell_conflict"]);
  eq(code(await W("ae", "anaCells", { id: pid, cells: [{ q_id: 999999999, field: "qtype", value: "계산", from: "" }] })), [409, "cell_conflict"], "없어진 줄");
  eq(ok200(await W("av", "anaSheet", key("가상송도중"))).ver, ver0, "실패하면 저장 표시도 그대로");
  eq(code(await W("ae", "anaCells", { id: pid, cells: [] })), [400, "bad_request"], "빈 목록");
  eq(code(await W("ae", "anaCells", { id: pid, cells: Array.from({ length: 2001 }, () => ({ q_id: q1.id, field: "qtype", value: "", from: "" })) })), [400, "too_many"]);
  const ok1 = ok200(await W("ae", "anaCells", { id: pid, why: "spell", cells: [
    { q_id: q1.id, field: "qtype", value: "계산", from: "" }, { q_id: q1.id, field: "qtype", value: "겹친 칸은 처음 것만", from: "" },
    { field: "author", value: "가상작성자", from: "" }, { q_id: q2.id, field: "form", value: "", from: "객관식" }, { q_id: q2.id, field: "note", value: "", from: win },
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
  const s2 = ok200(await W("av", "anaSheet", key("가상송도중")));
  eq([ids(s2.questions), s2.questions.map((q: J) => q.seq)], [[c.id, q1.id, b.id], [1, 2, 3]], "줄 번호(id)는 그대로, 순서(seq)만 1·2·3");
  eq(s2.questions[1].content, "가상 내용", "옮겨도 내용 그대로");
  // 줄 삭제(이미 없으면 그대로 성공)
  ok200(await W("ae", "anaRowDelete", { id: pid, q_id: b.id }));
  eq(ok200(await W("ae", "anaRowDelete", { id: pid, q_id: b.id })).order, [c.id, q1.id], "다시 보내기 안전");
  eq(code(await W("av", "anaRowDelete", { id: pid, q_id: c.id })), [403, "forbidden"], "열람은 못 지움");
  // 200줄 한도
  const full = Array.from({ length: 198 }, (_, i) => ({ no: String(i + 10), form: "객관식" }));
  const base = ok200(await W("av", "anaSheet", key("가상송도중"))).ver;
  ok200(await W("ae", "anaUpload", { id: pid, base, questions: [{ no: "C", form: "객관식" }, { no: "1", form: "객관식", content: "가상 내용" }, ...full] }));
  eq(code(await W("ae", "anaRowAdd", { id: pid, values: { no: "x", form: "x" } })), [400, "too_many"], "200줄이면 더 못 넣음");
}});

Deno.test({ name: "엑셀로 올리기 · 바뀐 내역 · 한 건 되돌리기(최근 기록부터 · 되돌림도 되돌림) · 옛 통째 저장과 함께", ...opts, fn: async () => {
  const pid = I.p as number, k = key("가상송도중");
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
  const c9 = ok200(await W("ae", "anaCell", { id: pid, q_id: u2.id, field: "note", value: "가상 메모", from: "" }));
  await sql`update exam_analysis.paper_questions set note = '딴 값' where id = ${u2.id}`;
  const l9 = (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0];
  eq([l9.after, c9.row.note], ["가상 메모", "가상 메모"]);
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: l9.id })), [409, "cell_conflict"]);
  // 올리기 되돌리기: 올린 직후 그대로일 때만
  const s1 = ok200(await W("av", "anaSheet", k));
  ok200(await W("ae", "anaUpload", { id: pid, base: s1.ver, questions: [{ no: "Z", form: "객관식" }] }));
  const lu = (ok200(await W("av", "anaLog", { id: pid })).rows as J[])[0];
  const back = ok200(await W("ae", "anaUndo", { id: pid, log_id: lu.id }));
  eq([ids(back.questions), back.questions.map((q: J) => q.note)], [ids(s1.questions), s1.questions.map((q: J) => q.note)], "올리기 전 내용·같은 번호");
  // 잘못된 입력 · 권한
  eq(code(await W("ae", "anaUndo", { id: pid, log_id: 999999999 })), [404, "not_found"]);
  eq((await W("ae", "anaUndo", { id: pid, log_id: "x" })).status, 400);
  eq(code(await W("av", "anaUndo", { id: pid, log_id: lu.id })), [403, "forbidden"], "열람은 못 되돌림");
  const other = ok200(await W("owner", "anaSheet", key("가상청라중"))).paper.id;
  eq(code(await W("owner", "anaUndo", { id: other, log_id: lu.id })), [404, "not_found"], "다른 시험의 기록 번호");
  // 옛 통째 저장(anaSave)과 함께: 줄 번호가 바뀌므로 옛 번호 칸 저장은 '없어진 줄', 바뀐 내역에는 되돌리기 없이 보임
  const s3 = ok200(await W("av", "anaSheet", k));
  const old = ok200(await W("ae", "anaSave", { ...k, base: s3.ver, base_id: pid, comment: "옛 저장", questions: [{ no: "1", form: "객관식" }] }));
  eq(old.id, pid, "옛 저장도 같은 시험");
  eq(ok200(await W("ae", "anaCell", { id: pid, q_id: s3.questions[0].id, field: "note", value: "x", from: "" })).deleted, true);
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
  eq(audit[0].detail.key, "2026학년도 가상송도중 2학년 1학기 중간 수학", "어느 시험인지 글자로");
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
  eq(code(await W("x", "anaCenterSave", { center_id: C["송도"], display_name: "x", from: "가상학원" })), [403, "forbidden"], "x 의 분석 관리 범위는 청라");
}});

Deno.test({ name: "첫 화면 '이어서 하기': 문항 입력 자동 저장도 시험 하나로 나옴(칸이 많아도 한 줄) · 분석이 닫히면 빠짐", ...opts, fn: async () => {
  const k = key("가상송도고", { grade: 1 });
  const e = ok200(await W("ae2", "anaEnsure", k));
  const r = ok200(await W("ae2", "anaRowAdd", { id: e.id, values: { no: "1", form: "객관식" } })).row;
  let from = "";
  for (let i = 0; i < 5; i++) { ok200(await W("ae2", "anaCell", { id: e.id, q_id: r.id, field: "note", value: `메모${i}`, from })); from = `메모${i}`; }
  const home = async () => ok200(await call({ action: "homeData", token: T.ae2, ws: "weiz" })).recent as J[];
  const rec = await home();
  eq(rec.filter((x) => x.did === "문항 입력").length, 1, "칸 다섯 번 = 한 줄");
  eq(rec[0].did, "문항 입력");
  eq(rec[0].go, { menu: "naesin", screen: "papers" });
  await ready("analysis", false);
  eq((await home()).filter((x) => x.did === "문항 입력").length, 0, "닫힌 영역은 빠짐");
  await ready("analysis", true);
}});

Deno.test({ name: "0019 바뀐 내역 표: RLS·정책 whub_app_all 하나·공개 키 권한 0·시험에 외래 키 없음(딸려 지워지지 않음)·이어서 하기 색인", ...opts, fn: async () => {
  eq((await sql`select relrowsecurity as on from pg_class where oid = 'exam_analysis.paper_log'::regclass`)[0].on, true);
  eq((await sql`select policyname, roles from pg_policies where schemaname = 'exam_analysis' and tablename = 'paper_log'`).map((r) => [r.policyname, r.roles]), [["whub_app_all", ["whub_app"]]]);
  eq((await sql`select grantee from information_schema.role_table_grants where table_schema = 'exam_analysis' and table_name = 'paper_log' and grantee in ('anon', 'authenticated')`).length, 0);
  eq((await sql`select confrelid::regclass::text as t from pg_constraint where conrelid = 'exam_analysis.paper_log'::regclass and contype = 'f'`).map((r) => r.t), ["core.workspaces"], "외래 키는 작업공간 하나뿐");
  eq((await sql`select indexname from pg_indexes where indexname in ('paper_log_paper_idx', 'paper_log_email_idx', 'audit_log_email_idx', 'attempt_log_email_idx') order by 1`).map((r) => r.indexname),
    ["attempt_log_email_idx", "audit_log_email_idx", "paper_log_email_idx", "paper_log_paper_idx"]);
}});

Deno.test({ name: "기록 2만 줄: 바뀐 내역 조회·되돌리기 시간(같은 시험 2만 줄 + 다른 시험 2만 줄)", ...opts, fn: async () => {
  const k = key("가상송도고", { grade: 2 });
  const e = ok200(await W("ae", "anaEnsure", k));
  const r = ok200(await W("ae", "anaRowAdd", { id: e.id, values: { no: "1", form: "객관식" } })).row;
  for (const pid of [e.id, 999999]) {
    await sql`insert into exam_analysis.paper_log (workspace_id, paper_id, q_id, field, kind, before, after, label, email, at)
             select 'weiz', ${pid}, ${r.id}, 'note', 'edit', to_jsonb('옛' || g), to_jsonb('옛' || (g + 1)), '1번째 줄', 's3ae@test.kr', now() - interval '1 day' + g * interval '1 ms'
             from generate_series(1, 20000) g`;
  }
  await sql`analyze exam_analysis.paper_log`;
  ok200(await W("ae", "anaCell", { id: e.id, q_id: r.id, field: "note", value: "새 메모", from: "" }));
  let t = performance.now();
  const lg = ok200(await W("av", "anaLog", { id: e.id })).rows as J[];
  const tLog = performance.now() - t;
  eq([lg.length, lg[0].after], [300, "새 메모"]);
  t = performance.now();
  const un = ok200(await W("ae", "anaUndo", { id: e.id, log_id: lg[0].id }));
  const tUndo = performance.now() - t;
  eq(un.questions[0].note, "");
  t = performance.now();
  eq(code(await W("ae", "anaUndo", { id: e.id, log_id: lg[5].id })), [409, "not_latest"]);
  const tLater = performance.now() - t;
  console.log(`  2만 줄: 바뀐 내역 ${tLog.toFixed(0)}ms · 되돌리기 ${tUndo.toFixed(0)}ms · 최근 아님 거절 ${tLater.toFixed(0)}ms`);
  ok(tLog < 3000 && tUndo < 3000 && tLater < 3000, "3초 안(넉넉한 상한 — 시험 PC 차이)");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
