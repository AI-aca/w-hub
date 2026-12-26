// 5-D 서버 시험: 분석 › 문항(영역 analysis) — anaList·anaGet·anaStamp·anaSave·anaRestore·anaDelete·anaCodes·anaStats·anaCodesSave·anaCounts·anaCenterSave·anaImport·anaSpell.
// 권한(열람·입력·관리·영역 꺼짐·영역 없음·센터 범위·다른 작업공간), 저장 표시 충돌(ver)·동시 저장(같은 열쇠 한 줄로), 직전 저장본 맞바꿈·삭제 뒤 되살리기,
// 빈 줄 빼기·단원 개정 표시·한도 거절, 가져오기(명부에 없는 학교는 거절·선택 목록 끝에 붙임·같은 시험이면 백업 뒤 교체), 통계 조건, AI 키 없으면 분석 꺼짐,
// 존칭·오타 분석 한도(동시 호출·실패한 호출도 셈)·바깥 호출을 기다리는 동안 DB 연결을 잡지 않음(검수 M-3), 선택 목록은 센터 한정 관리 못 고침(검수 L-3).
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { race, same, watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { testPort } from "../local/ports.mjs";
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8095);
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
const W = (token: string, action: string, b: J = {}, ws = "weiz") => call({ action, token, ws, ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json)); return r.json; };
const T: Record<string, string> = {}, C: Record<string, number> = {}, SC: Record<string, number> = {};
const Y = 2026;
const key = (school: string, o: J = {}) => ({ school_id: SC[school], school_year: Y, subject: "수학", grade: 2, semester: 1, period: "중간", ...o });
const q = (no: string, o: J = {}) => ({ no, form: "객관식", source: "", qtype: "계산", unit: "[중2] 일차함수", difficulty: "중", variant: "", content: `내용${no}`, note: "", ...o });

Deno.test({ name: "준비: 분석 영역 켜기·계정(열람·입력·관리·소라만 입력·영역 없음·작업공간 B 열람)·과목·학교", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  for (const c of (await call({ action: "me", token: T.owner })).json.centers) C[c.workspace_id + ":" + c.name] = c.id;
  await sql`update core.workspace_areas set ready = true where area = 'analysis'`;
  const m = (role: string, ws = "weiz", cids: number[] | null = null, area = "analysis") => ({ workspace_id: ws, area, role, center_ids: cids });
  for (const [u, ms] of [["vw", [m("viewer")]], ["ed", [m("editor")]], ["ed2", [m("editor")]], ["ed3", [m("editor")]], ["ed4", [m("editor")]], ["ad", [m("admin")]],
    ["sed", [m("editor", "weiz", [C["weiz:송도"]])]], ["sad", [m("admin", "weiz", [C["weiz:송도"]])]],
    ["no", [m("viewer", "weiz", null, "students")]], ["yvw", [m("viewer", "yonsei")]]] as [string, J[]][]) {
    await login(`a${u}@test.kr`, `분석${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `a${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`a${u}@test.kr`, `분석${u}`);
  }
  for (const [c, n, l] of [["송도", "수학", "basic"], ["송도", "영어", "english"], ["송도", "옛과목", "basic"], ["청라", "수학", "basic"]]) {
    ok200(await W(T.owner, "naesinSubjectSave", { center_id: C["weiz:" + c], name: n, layout: l }));
  }
  ok200(await W(T.owner, "naesinSubjectSave", { center_id: C["yonsei:세종"], name: "영어", layout: "english" }, "yonsei"));
  for (const [ws, c, n, l] of [["weiz", "송도", "소라중", "중"], ["weiz", "송도", "소라고", "고"], ["weiz", "송도", "소라초", "초"], ["weiz", "청라", "다래중", "중"], ["yonsei", "세종", "별빛중", "중"]]) {
    const [s] = await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values (${ws}, ${C[ws + ":" + c]}, ${n}, ${l}, 1) returning id::int as id`;
    SC[n] = s.id;
  }
  const [old] = await sql`select s.id::int as id, s.sort from exam_analysis.subjects s where s.center_id = ${C["weiz:송도"]} and s.name = '옛과목'`;
  const subs = ok200(await W(T.owner, "naesinSubjectSave", { center_id: C["weiz:송도"], id: old.id, sort: old.sort, active: false })).subjects as J[];
  eq(subs.find((s) => s.name === "옛과목")?.active, false);
}});

Deno.test({ name: "저장·열기: 빈 줄(번호만) 빼기·단원 개정 표시·앞뒤 공백, 저장자는 계정 이름, 목록·저장 표시", ...opts, fn: async () => {
  const k = key("소라중");
  const g0 = ok200(await W(T.vw, "anaGet", k));
  eq([g0.paper, g0.questions, g0.backup, g0.ver, g0.layout, g0.level], [null, [], null, 0, "basic", "중"]);
  const s1 = ok200(await W(T.ed, "anaSave", { ...k, base: 0, author: " 김T ", comment: "총평", memo: "메모", questions: [q("1"), q("2", { unit: "[중2] 연립방정식 (15개정)" }), { no: "3" }, { no: "" }] }));
  eq([s1.n, s1.ver], [2, 1]);
  const g1 = ok200(await W(T.vw, "anaGet", k));
  eq(g1.questions.map((x: J) => x.unit), ["[중2] 일차함수 (22개정)", "[중2] 연립방정식 (15개정)"], "2026-2 = 2024 → 22개정, 이미 붙은 표시는 그대로");
  eq([g1.paper.author, g1.paper.comment, g1.paper.memo, g1.paper.by_name, g1.ver], ["김T", "총평", "메모", "분석ed", 1]);
  const st = ok200(await W(T.vw, "anaStamp", k));
  eq([st.exists, st.ver, st.by, st.n], [true, 1, "분석ed", 2]);
  const l = ok200(await W(T.vw, "anaList", { center_id: C["weiz:송도"], school_year: Y, subject: "수학" })).papers as J[];
  eq(l.map((p) => [p.school, p.level, p.grade, p.semester, p.period, p.author, p.has_comment, p.by_name, p.n]), [["소라중", "중", 2, 1, "중간", "김T", true, "분석ed", 2]]);
  eq(ok200(await W(T.vw, "anaList", { center_id: C["weiz:송도"], school_year: Y + 1, subject: "수학" })).papers, [], "다른 학년도");
  // 같은 내용 다시 저장 = 바뀐 것 없음(직전 저장본도 안 생김)
  const s2 = ok200(await W(T.ed, "anaSave", { ...k, base: 1, author: "김T", comment: "총평", memo: "메모", questions: g1.questions }));
  eq([s2.unchanged, s2.ver], [true, 1]);
  eq(ok200(await W(T.vw, "anaGet", k)).backup, null);
}});

Deno.test({ name: "충돌: 연 뒤 다른 분이 저장하면 conflict(덮어쓰지 않음), force 면 덮어씀 · 동시 저장 둘은 한 줄로(ver 1씩)", ...opts, fn: async () => {
  const k = key("소라중");
  const a = ok200(await W(T.ed, "anaSave", { ...k, base: 1, comment: "가 저장", questions: [q("1")] }));
  eq(a.ver, 2);
  const b = ok200(await W(T.ed2, "anaSave", { ...k, base: 1, comment: "나 저장", questions: [q("1")] }));
  eq([b.conflict, b.ver, b.by, b.n], [true, 2, "분석ed", 1]);
  eq(ok200(await W(T.vw, "anaGet", k)).paper.comment, "가 저장", "충돌이면 그대로");
  const f = ok200(await W(T.ed2, "anaSave", { ...k, base: 1, force: true, comment: "나 덮어씀", questions: [q("1"), q("2")] }));
  eq(f.ver, 3);
  // 동시 저장(base 없이): 둘 다 성공하고 ver 는 4·5, 마지막 내용 하나만 남음(문항이 섞이지 않음)
  await race(["anaSave"], { ok: 2, calls: [1, 2].map((i) => () => W(i === 1 ? T.ed : T.ed2, "anaSave", { ...k, comment: `동시${i}`, questions: Array.from({ length: 10 * i }, (_, j) => q(String(j + 1))) })),
    check: (rs) => eq(rs.map((r) => r.json.ver).sort(), [4, 5]) });
  const g = ok200(await W(T.vw, "anaGet", k));
  eq(g.questions.length, g.paper.comment === "동시1" ? 10 : 20);
  eq(g.ver, 5);
  const [{ n }] = await sql`select count(*)::int as n from exam_analysis.papers where school_id = ${SC.소라중}`;
  eq(n, 1, "같은 시험 줄은 하나");
}});

Deno.test({ name: "직전 저장본: 저장마다 바로 전 내용, 되돌리기는 맞바꿈(두 번이면 원래대로), 삭제(관리만) 뒤 되돌리기로 되살리고 저장본은 비움", ...opts, fn: async () => {
  const k = key("소라중", { period: "기말" });
  ok200(await W(T.ed, "anaSave", { ...k, base: 0, comment: "첫", questions: [q("1")] }));
  ok200(await W(T.ed, "anaSave", { ...k, base: 1, comment: "둘", questions: [q("1"), q("2")] }));
  const g = ok200(await W(T.vw, "anaGet", k));
  eq([g.backup.n, g.backup.saved_by, g.ver], [1, "분석ed", 2]);
  eq((await W(T.ed, "anaRestore", { ...k, base: 1 })).json.conflict, true, "되돌리기도 저장 표시 확인");
  ok200(await W(T.ed, "anaRestore", { ...k, base: 2 }));
  let x = ok200(await W(T.vw, "anaGet", k));
  eq([x.paper.comment, x.questions.length, x.backup.n], ["첫", 1, 2]);
  ok200(await W(T.ed, "anaRestore", { ...k, base: 3 }));
  x = ok200(await W(T.vw, "anaGet", k));
  eq([x.paper.comment, x.questions.length, x.backup.n], ["둘", 2, 1]);
  eq((await W(T.ed, "anaDelete", { ...k, base: 4 })).status, 403, "삭제는 관리만");
  eq((await W(T.ad, "anaDelete", { ...k, base: 3 })).json.conflict, true);
  ok200(await W(T.ad, "anaDelete", { ...k, base: 4 }));
  x = ok200(await W(T.vw, "anaGet", k));
  eq([x.paper, x.backup.n, x.ver], [null, 2, 0]);
  eq(ok200(await W(T.vw, "anaSheet", k)).backup.n, 2, "문항 입력 화면도 되살릴 저장본을 앎");
  eq((await W(T.ad, "anaDelete", k)).status, 404);
  ok200(await W(T.ed, "anaRestore", { ...k, base: 0 }));
  x = ok200(await W(T.vw, "anaGet", k));
  eq([x.paper.comment, x.questions.length, x.backup], ["둘", 2, null]);
  eq(ok200(await W(T.vw, "anaSheet", k)).backup ?? null, null, "시험이 있으면 저장본 없음");
  eq((await W(T.ed, "anaRestore", { ...k, base: 1 })).status, 404, "저장본 없음");
  const [{ n }] = await sql`select count(*)::int as n from core.audit_log where action = '문항 분석 시험 삭제'`;
  eq(n, 1, "삭제 감사 기록");
}});

Deno.test({ name: "한도·틀린 값: 칸 글자 수 넘으면 자르지 않고 400, 문항 200개, 학교급(초)·학년·학기·시험·과목, 쓰지 않는 과목은 새 시험 못 만듦", ...opts, fn: async () => {
  const k = key("소라고", { grade: 1 });
  const bad: [J, string][] = [
    [{ comment: "가".repeat(10001), questions: [] }, "총평 1만 자"], [{ author: "가".repeat(41), questions: [] }, "작성자"], [{ memo: "가".repeat(2001), questions: [] }, "비고"],
    [{ questions: [q("1", { content: "가".repeat(2001) })] }, "문항 내용"], [{ questions: [q("1", { no: "1".repeat(21) })] }, "번호"],
    [{ questions: Array.from({ length: 201 }, (_, i) => q(String(i))) }, "201문항"], [{ questions: "x" }, "문항 모양"],
    [{ grade: 4, questions: [] }, "학년"], [{ semester: 3, questions: [] }, "학기"], [{ period: "모의", questions: [] }, "시험"], [{ school_year: "2026; drop", questions: [] }, "학년도"],
    [{ subject: "국어", questions: [] }, "센터에 없는 과목"], [{ subject: "옛과목", questions: [q("1")] }, "쓰지 않는 과목 새 시험"], [{ school_id: SC.소라초, questions: [] }, "초등학교"],
    [{ school_id: "1 or 1=1", questions: [] }, "학교 값"], [{ base: -1, questions: [] }, "저장 표시"],
  ];
  for (const [b, m] of bad) eq((await W(T.ed, "anaSave", { ...k, ...b })).status, 400, m);
  ok200(await W(T.ed, "anaSave", { ...k, comment: "가".repeat(10000), questions: Array.from({ length: 200 }, (_, i) => q(String(i + 1))) }));
  eq(ok200(await W(T.vw, "anaStamp", k)).n, 200);
  eq((await W(T.ed, "anaSave", { ...k, subject: "영어", questions: [q("1", { source: "교과서" })] })).status, 200, "영어(출처형)");
}});

Deno.test({ name: "권한: 열람은 보기만, 입력은 저장·되돌리기, 센터 범위·다른 작업공간·영역 없음·영역 꺼짐(원장만)", ...opts, fn: async () => {
  const k = key("소라중");
  eq((await W(T.vw, "anaSave", { ...k, questions: [] })).status, 403, "열람은 저장 못 함");
  eq((await W(T.vw, "anaRestore", k)).status, 403);
  eq((await W(T.no, "anaGet", k)).status, 403, "영역 없음");
  eq((await W(T.sed, "anaGet", key("다래중"))).json.code, "forbidden", "소라만 → 다래 학교");
  eq((await W(T.sed, "anaSave", { ...key("다래중"), questions: [q("1")] })).json.code, "forbidden");
  eq((await W(T.sed, "anaList", { center_id: C["weiz:청라"], school_year: Y, subject: "수학" })).json.code, "forbidden");
  ok200(await W(T.sed, "anaSave", { ...key("소라중", { grade: 3 }), questions: [q("1")] }));
  eq((await W(T.vw, "anaGet", key("별빛중", { subject: "영어" }))).status, 404, "다른 작업공간 학교");
  eq((await W(T.yvw, "anaGet", key("별빛중", { subject: "영어" }), "yonsei")).status, 200, "작업공간 B는 작업공간 B에서");
  eq((await W(T.yvw, "anaGet", k, "yonsei")).status, 404);
  for (const a of ["anaCodesSave", "anaCounts", "anaCenterSave", "anaImport"]) eq((await W(T.ed, a, { center_id: C["weiz:송도"] })).status, 403, `${a} 는 관리만`);
  await sql`update core.workspace_areas set ready = false where workspace_id = 'weiz' and area = 'analysis'`;
  eq((await W(T.ad, "anaGet", k)).status, 403, "영역 꺼짐(운영 지금 상태)");
  eq((await W(T.owner, "anaGet", k)).status, 200, "원장은 꺼진 영역도 시험할 수 있음");
  await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = 'analysis'`;
}});

Deno.test({ name: "선택 목록·센터 이름·기록 수: 한 종류 통째로(빈 줄·겹침 뺌, 순서), 300줄·60자 한도, 작업공간마다 따로", ...opts, fn: async () => {
  const c = ok200(await W(T.ad, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: [" 상 ", "중", "", "중", "하"] })).codes as J[];
  eq(c.filter((x) => x.kind === "difficulty").map((x) => [x.name, x.sort]), [["상", 10], ["중", 20], ["하", 30]]);
  eq((await W(T.ad, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: Array.from({ length: 301 }, (_, i) => `v${i}`) })).status, 400);
  eq((await W(T.ad, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["가".repeat(61)] })).status, 400);
  eq((await W(T.ad, "anaCodesSave", { kind: "grade", subject: "수학", level: "중", names: [] })).status, 400, "종류");
  const s = await W(T.sad, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: ["바꿈"] });
  eq([s.status, s.json.code], [403, "forbidden"], "센터 한정 관리는 작업공간 전체 목록을 못 고침(검수 L-3)");
  ok200(await W(T.sad, "anaCenterSave", { center_id: C["weiz:송도"], display_name: "송도" }));
  const v = ok200(await W(T.vw, "anaCodes"));
  eq([v.codes.length, v.ai], [3, false], "AI 키 없음");
  eq(ok200(await W(T.yvw, "anaCodes", {}, "yonsei")).codes, [], "작업공간 B 목록은 따로");
  eq(ok200(await W(T.ad, "anaCenterSave", { center_id: C["weiz:송도"], display_name: " 송도 학원 " })).display_name, "송도 학원");
  eq((await W(T.ad, "anaCenterSave", { center_id: C["weiz:송도"], display_name: "가".repeat(61) })).status, 400);
  const n = ok200(await W(T.ad, "anaCounts", { center_id: C["weiz:송도"] }));
  eq(n.schools.find((x: J) => x.id === SC.소라중)?.n, 3);
  eq(n.subjects.find((x: J) => x.name === "수학")?.n, 4);
}});

Deno.test({ name: "출제 통계: 센터·학년도·과목·학교급 + 학교·학년·학기·시험 조건, 칸 값별 개수(빈 값은 (미입력))", ...opts, fn: async () => {
  // 소라중: 2학년 중간 4문항(상2·중1·빈값1) · 2학년 기말 2문항(되살린 것, 중) · 3학년 중간 1문항(중) / 소라고 1학년 200문항(고) / 다래중 없음
  ok200(await W(T.ed, "anaSave", { ...key("소라중"), questions: [q("1", { difficulty: "상" }), q("2", { difficulty: "상", form: "서술형" }), q("3"), q("4", { difficulty: "" })] }));
  const st = (b: J, t = T.vw) => W(t, "anaStats", { center_id: C["weiz:송도"], school_year: Y, subject: "수학", level: "중", ...b });
  const all = ok200(await st({}));
  eq([all.exams, all.total], [3, 7]);
  eq(all.by.difficulty, [{ name: "중", n: 4 }, { name: "상", n: 2 }, { name: "(미입력)", n: 1 }]);
  eq(all.by.form, [{ name: "객관식", n: 6 }, { name: "서술형", n: 1 }]);
  eq(Object.keys(all.by).sort(), ["difficulty", "form", "qtype", "source", "unit", "variant"]);
  const pick = async (b: J) => { const r = ok200(await st(b)); return [r.exams, r.total]; };
  eq(await pick({ grade: 2 }), [2, 6]);
  eq(await pick({ grade: 2, term: "기말" }), [1, 2]);
  eq(await pick({ semester: 2 }), [0, 0]);
  eq(await pick({ school_id: SC.소라중, grade: 3, semester: 1, term: "중간" }), [1, 1]);
  eq(await pick({ level: "고" }), [1, 200]);
  eq(await pick({ school_year: Y + 1 }), [0, 0]);
  eq(await pick({ grade: "", semester: null, term: "" }), [3, 7], "빈 조건 = 전체");
  for (const b of [{ level: "초" }, { grade: 4 }, { semester: 3 }, { term: "모의" }, { school_id: "x" }]) eq((await st(b)).status, 400, JSON.stringify(b));
  eq((await st({}, T.sed)).status, 200);
  eq((await W(T.sed, "anaStats", { center_id: C["weiz:청라"], school_year: Y, subject: "수학", level: "중" })).json.code, "forbidden");
}});

Deno.test({ name: "일괄 가져오기(관리): 명부에 없는 학교는 거절(학교는 원장만 만듦)·문항·총평만 묶음·같은 시험은 백업 뒤 교체·같으면 그대로·선택 목록 끝에 붙임·30개 한도", ...opts, fn: async () => {
  const here = C["weiz:송도"], imp = (groups: J[], t = T.ad) => W(t, "anaImport", { center_id: here, subject: "수학", groups });
  const g = (school: string, o: J = {}) => ({ school, year: Y, semester: 2, term: "중간", grade: 1, ...o });
  const groups = [
    g("새가람중", { questions: [q("1", { difficulty: "최상" }), q("2", { difficulty: "상", qtype: "새유형" })], comment: "가져온 총평", author: "박T" }),
    g("새바다고등학교", { questions: [q("1", { unit: "[고1] 다항식" })] }),
    g("소라중", { grade: 2, semester: 1, term: "기말", comment: "총평만 바꿈" }),
  ];
  // 검수 L-4: 명부에 없는 학교가 하나라도 있으면 아무것도 만들거나 바꾸지 않고 쉬운 말로 거절(다른 센터에 같은 이름이 있어도 없는 것)
  await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C["weiz:청라"]}, '새가람중', '중', 1)`;
  const no = await imp(groups);
  eq([no.status, no.json.error.includes("학교 명부에 없는 학교") && no.json.error.includes("새가람중, 새바다고등학교")], [400, true], no.json.error);
  eq((await sql`select count(*)::int as n from org.schools where name in ('새가람중', '새바다고등학교') and center_id = ${C["weiz:송도"]}`)[0].n, 0, "학교를 만들지 않음");
  eq(ok200(await W(T.vw, "anaGet", key("소라중", { period: "기말" }))).paper?.comment === "총평만 바꿈", false, "다른 시험도 바꾸지 않음");
  for (const [n, l] of [["새가람중", "중"], ["새바다고등학교", "고"]]) {
    await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C["weiz:송도"]}, ${n}, ${l}, 1)`;
  }
  const r1 = ok200(await imp(groups));
  eq([r1.exams, r1.questions, r1.new_schools], [3, 5, undefined]);
  const [{ id: ga }] = await sql`select id::int as id from org.schools where name = '새가람중' and center_id = ${C["weiz:송도"]}`;
  const x = ok200(await W(T.vw, "anaGet", { school_id: ga, school_year: Y, subject: "수학", grade: 1, semester: 2, period: "중간" }));
  eq([x.paper.comment, x.paper.author, x.paper.by_name, x.questions.map((q: J) => q.unit)], ["가져온 총평", "박T", "분석ad", ["[중2] 일차함수 (22개정)", "[중2] 일차함수 (22개정)"]]);
  const y = ok200(await W(T.vw, "anaGet", key("소라중", { period: "기말" })));
  eq([y.paper.comment, y.questions.length, y.backup.n], ["총평만 바꿈", 2, 2], "총평만 오면 문항은 그대로, 바뀌기 전은 직전 저장본");
  const codes = ok200(await W(T.vw, "anaCodes")).codes as J[];
  eq(codes.filter((c) => c.kind === "difficulty" && c.level === "중").map((c) => [c.name, c.sort]), [["상", 10], ["중", 20], ["하", 30], ["최상", 40]], "없는 값만 끝에");
  eq(codes.some((c) => c.kind === "qtype" && c.name === "새유형"), true);
  const r2 = ok200(await imp([g("소라중", { grade: 2, semester: 1, term: "기말", comment: "총평만 바꿈" })]));
  eq(r2.exams, 1);
  eq(ok200(await W(T.vw, "anaGet", key("소라중", { period: "기말" }))).ver, y.ver, "같으면 저장 안 함");
  // 두 창: 미리보기 때 보던 판(base · base_id)을 보내면 그사이 다른 분이 고친 시험만 빼고 나머지는 넣는다. 판을 안 보내면(옛 화면) 전처럼 덮어쓴다
  const list = async () => ok200(await W(T.vw, "anaList", { center_id: here, school_year: Y, subject: "수학" })).papers as J[];
  const pick = (l: J[], school: string) => l.find((p) => p.school === school && p.grade === 1 && p.semester === 2 && p.period === "중간");
  const ka = { school_id: ga, school_year: Y, subject: "수학", grade: 1, semester: 2, period: "중간" };
  const seen = await list(), a0 = pick(seen, "새가람중")!, b0 = pick(seen, "새바다고등학교")!;
  const two = [g("새가람중", { comment: "가져온 새 총평", base: a0.ver, base_id: a0.id }), g("새바다고등학교", { comment: "바다 총평", base: b0.ver, base_id: b0.id })];
  eq(ok200(await W(T.ed, "anaSave", { ...ka, author: "박T", comment: "다른 분이 고친 총평", memo: "", questions: x.questions, base: a0.ver, base_id: a0.id })).conflict, undefined);
  const r3 = ok200(await imp(two));
  eq([r3.exams, r3.questions, r3.blocked.map((v: J) => [v.at, v.by])], [1, 1, [[0, "분석ed"]]], "고친 시험만 막고 나머지는 저장");
  const now = ok200(await W(T.vw, "anaGet", ka));
  eq([now.paper.comment, now.ver], ["다른 분이 고친 총평", a0.ver + 1], "다른 분이 고친 시험은 그대로");
  eq(ok200(await W(T.vw, "anaGet", { ...ka, school_id: b0.school_id })).paper.comment, "바다 총평");
  const r4 = ok200(await imp(two));
  eq([r4.exams, r4.blocked.length], [1, 1], "답을 못 받아 다시 보내도 이미 넣은 시험은 막힌 것으로 세지 않음");
  const fresh = g("새가람중", { term: "기말", comment: "새 시험", base: 0, base_id: 0 });
  eq(ok200(await imp([fresh])).blocked, [], "볼 때 없던 시험은 새로 넣음");
  eq(ok200(await imp([{ ...fresh, comment: "또 새 시험" }])).blocked.length, 1, "그사이 생긴 시험은 막음");
  const r5 = ok200(await imp([g("새가람중", { comment: "가져온 새 총평" })]));
  eq([r5.exams, r5.blocked], [1, undefined], "판을 안 보내는 옛 화면은 전처럼");
  eq(ok200(await W(T.vw, "anaGet", ka)).paper.comment, "가져온 새 총평");
  eq((await imp([g("새가람중", { comment: "x", base: "x" })])).status, 400);
  eq((await imp(Array.from({ length: 31 }, (_, i) => g("소라중", { grade: (i % 3) + 1 })))).status, 400, "30개 한도");
  eq((await imp([])).status, 400);
  eq((await imp([g("", {})])).status, 400, "학교 이름 없음");
  eq((await imp([g("소라초")])).status, 400, "초등학교");
  eq((await imp([g("소라중", { grade: 5 })])).status, 400);
  eq((await imp([g("소라중", { questions: [q("1", { content: "가".repeat(2001) })] })])).status, 400, "칸 한도 → 전체 되돌림");
  eq((await imp([g("또새중")], T.ed)).status, 403);
  const [{ n }] = await sql`select count(*)::int as n from org.schools where name = '또새중'`;
  eq(n, 0);
}});

Deno.test({ name: "존칭·오타 분석: AI 키·모델이 없으면 disabled(저장은 그대로), 입력 권한만, 칸·글자 한도", ...opts, fn: async () => {
  eq(ok200(await W(T.ed, "anaSpell", { items: [{ id: "c", text: "총평 입니다", honor: true }] })).disabled, true);
  eq((await W(T.vw, "anaSpell", { items: [] })).status, 403);
  eq((await W(T.ed, "anaSpell", { items: "x" })).status, 400);
  eq((await W(T.ed, "anaSpell", { items: Array.from({ length: 601 }, (_, i) => ({ id: `r${i}`, text: "가" })) })).status, 400, "600칸");
  eq((await W(T.ed, "anaSpell", { items: Array.from({ length: 7 }, (_, i) => ({ id: `r${i}`, text: "가".repeat(10000) })) })).status, 400, "6만 자(칸마다 1만 자로 자른 뒤 합계, 원본과 같음)");
  // 키가 있으면: 가짜 모델 응답 → 보낸 칸·원문에 있는 것·바뀌는 것만, 키는 머리말로(주소에 없음), 1분 10번 한도
  await sql`insert into core.settings (key, value) values ('gemini_key', '"test-key"'::jsonb), ('gemini_model', '"test-model"'::jsonb)`;
  eq(ok200(await W(T.vw, "anaCodes")).ai, true);
  const real = globalThis.fetch;
  const seen: { url: string; key: string | null; body: J }[] = [];
  // 가짜 모델: mode 에 따라 정상 답·서버 오류(500)·읽을 수 없는 답, delay 만큼 늦게, gate 가 있으면 풀릴 때까지 붙잡음
  let mode: "ok" | "err" | "garbage" = "ok", delay = 0, gate: Promise<void> | null = null;
  globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
    const url = String(u);
    if (!url.startsWith("https://generativelanguage.googleapis.com/")) return real(u, init);
    seen.push({ url, key: new Headers(init?.headers).get("x-goog-api-key"), body: JSON.parse(String(init?.body)) });
    if (delay) await new Promise((ok) => setTimeout(ok, delay));
    if (gate) await gate;
    if (mode === "err") return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
    const fixes = [{ id: "c", wrong: "총평 입니다", right: "총평입니다", reason: "띄어쓰기" }, { id: "c", wrong: "없는 글", right: "x" }, { id: "zz", wrong: "가", right: "나" },
      { id: "c", wrong: "총평", right: "총평" }];
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: mode === "garbage" ? "고칠 것 없음" : JSON.stringify({ fixes }) }] } }] }));
  }) as typeof fetch;
  const sp = (t: string, text = "글") => W(t, "anaSpell", { items: [{ id: "c", text }] });
  const logs = async (who: string) => (await sql`select count(*)::int as n from core.audit_log where email = ${`a${who}@test.kr`} and action = '존칭·오타 분석'`)[0].n;
  try {
    const r = ok200(await W(T.ed, "anaSpell", { items: [{ id: "c", text: "총평 입니다", honor: true }, { id: "e", text: "abc 1+1=2" }] }));
    eq(r.fixes, [{ id: "c", wrong: "총평 입니다", right: "총평입니다", reason: "띄어쓰기" }]);
    eq([seen[0].url.includes("test-key"), seen[0].url.includes("/models/test-model:generateContent"), seen[0].key], [false, true, "test-key"]);
    const p = seen[0].body;
    eq([p.generationConfig, p.contents[0].parts[0].text.includes("띄어쓰기는 지적하지 마세요"), p.contents[0].parts[0].text.endsWith(`입력: ${JSON.stringify([{ id: "c", text: "총평 입니다", honor: true }])}`)],
      [{ responseMimeType: "application/json", temperature: 0, thinkingConfig: { thinkingLevel: "low" } }, true, true], "원본 지시문·요청 설정, 한글 없는 칸은 보내지 않음");
    eq([ok200(await sp(T.ed2, "abc 1+1=2")).fixes, seen.length, await logs("ed2")], [[], 1, 0], "한글이 없으면 바깥 호출 없이 빈 결과(한도에도 안 셈)");
    for (let i = 0; i < 9; i++) ok200(await sp(T.ed));
    eq((await sp(T.ed)).status, 429, "1분 10번");
    eq((await sp(T.ed2)).status, 200, "계정마다 따로");
    const [log] = await sql`select detail from core.audit_log where action = '존칭·오타 분석' order by id limit 1`;
    eq(log.detail, { items: 1, chars: 6 }, "보낸 글은 기록에 남기지 않음");
    // 검수 L-2·M-3: 바깥 서버 오류·읽을 수 없는 답은 502(빈 결과로 넘기지 않음), 실패한 호출도 한도에 셈
    mode = "err";
    for (let i = 0; i < 2; i++) { const e = await sp(T.ed3); eq([e.status, e.json.code, e.json.error, e.json.error.includes("boom") || e.json.error.includes("500")], [502, "ai_failed", "오타 점검을 하지 못했습니다. 잠시 뒤 다시 해 주세요.", false]); } // 화면 글에 AI 응답 번호·글을 넣지 않음(2절 표 18)
    mode = "garbage";
    const gb = await sp(T.ed3);
    eq([gb.status, gb.json.error], [502, "오타 점검 결과를 읽지 못했습니다."]);
    // 검수 M-3: 동시에 12번 → 남은 7번만 통과, 나머지 5번은 429(동시 호출로 한도를 넘지 못함)
    mode = "ok"; delay = 300;
    await race(["anaSpell"], { statuses: [...Array(7).fill(200), ...Array(5).fill(429)], calls: same(12, () => sp(T.ed3)) });
    eq(await logs("ed3"), 10, "실패 3번 + 통과 7번");
    // 검수 M-3: 바깥 응답을 기다리는 호출이 DB 연결 수(3)보다 많아도 다른 요청은 막히지 않음
    delay = 0;
    let open!: () => void;
    gate = new Promise((ok) => { open = ok; });
    const before = seen.length;
    const held = Array.from({ length: 4 }, () => sp(T.ed4));
    for (let i = 0; i < 100 && seen.length < before + 4; i++) await new Promise((ok) => setTimeout(ok, 50));
    eq(seen.length - before, 4, "4번 모두 바깥 호출까지 감(DB 연결을 잡고 있었다면 3번에서 멈춤)");
    ok200(await W(T.vw, "anaCodes"));
    open();
    eq((await Promise.all(held)).map((x) => x.status), [200, 200, 200, 200]);
    gate = null;
  } finally {
    globalThis.fetch = real;
    await sql`delete from core.settings where key in ('gemini_key', 'gemini_model')`;
  }
}});

Deno.test({ name: "성적 ↔ 문항 연결(X-11): 같은 학교·학년·시험의 내신 성적 요약(이름 없음), 지운 줄·다른 학교·다른 학년·다른 시험은 빼고, 상태 정상만 점수에", ...opts, fn: async () => {
  const cid = C["weiz:송도"];
  const ex = async (sem: number, per: string) => ok200(await W(T.owner, "naesinExamEnsure", { center_id: cid, school_year: Y, semester: sem, period: per, subject: "수학" })).id as number;
  const e1 = await ex(1, "중간"), e2 = await ex(1, "기말");
  await sql`insert into assess.attempts (assessment_id, taker_name, taker_no, center_id, school_id, grade_at, score, status, source) values
    (${e1}, '연결가', 0, ${cid}, ${SC.소라중}, '중2', 100, '정상', 'legacy'), (${e1}, '연결나', 0, ${cid}, ${SC.소라중}, '중2', 92.5, '', 'legacy'),
    (${e1}, '연결다', 0, ${cid}, ${SC.소라중}, '중2', 71, '정상', 'legacy'), (${e1}, '연결라', 0, ${cid}, ${SC.소라중}, '중2', 99, '특강신청', 'legacy'),
    (${e1}, '연결마', 0, ${cid}, ${SC.소라중}, '중2', null, '미응시', 'legacy'), (${e1}, '연결바', 0, ${cid}, ${SC.소라중}, '중2', 50, '정상', 'legacy'),
    (${e1}, '다른학년', 0, ${cid}, ${SC.소라중}, '중3', 80, '정상', 'legacy'), (${e1}, '다른학교', 0, ${cid}, ${SC.소라고}, '고2', 80, '정상', 'legacy'),
    (${e2}, '다른시험', 0, ${cid}, ${SC.소라중}, '중2', 80, '정상', 'legacy')`;
  await sql`update assess.attempts set deleted_at = now(), deleted_by = 'owner@test.kr' where taker_name = '연결바'`;
  const r = ok200(await W(T.vw, "anaScores", key("소라중")));
  eq([r.linked, r.stat.n, r.stat.all, r.stat.full, r.stat.p90, r.stat.max, r.stat.min], [true, 3, 5, 1, 2, 100, 71]);
  eq(r.bands, [["만점", 1], ["90점대", 1], ["80점대", 0], ["70점대", 1], ["70점 미만", 0]]);
  eq(JSON.stringify(r).includes("연결"), false, "이름은 보내지 않음");
  eq(ok200(await W(T.vw, "anaScores", key("소라중", { grade: 1 }))).linked, false);
  eq(ok200(await W(T.vw, "anaScores", key("소라중", { semester: 2 }))).linked, false);
  eq(ok200(await W(T.vw, "anaScores", key("소라중", { period: "기말" }))).stat.n, 1);
  eq((await W(T.sed, "anaScores", key("다래중"))).json.code, "forbidden");
  eq((await W(T.no, "anaScores", key("소라중"))).status, 403);
}});

// 동시 저장 시험 틀(race.ts)로 [기출 분석] 시험 통째 저장 동작: 같은 저장 표시(base)로 되돌리기·삭제를 둘이 → 하나만, 선택 목록·센터 이름 통째 저장 둘 → 둘 중 하나 그대로.
Deno.test({ name: "동시 저장(틀): 직전 저장본 되돌리기·시험 삭제·선택 목록·센터 이름", ...opts, fn: async () => {
  const k = key("소라중", { period: "기말", semester: 2 });
  const ver = async () => ok200(await W(T.vw, "anaGet", k)).ver as number;
  ok200(await W(T.ed, "anaSave", { ...k, base: 0, comment: "가", questions: [q("1")] }));
  // 되돌리기 둘(같은 base) → 하나는 맞바꾸고 다른 쪽은 conflict(덮지 않음)
  await race(["anaRestore"], { rounds: 3, ok: 2,
    setup: async (i) => { ok200(await W(T.ed, "anaSave", { ...k, base: await ver(), comment: `저장${i}`, questions: [q("1")] })); return await ver(); },
    calls: [T.ed, T.ed2].map((t) => (base: number) => W(t, "anaRestore", { ...k, base })),
    check: async (rs, base) => { eq(rs.filter((r) => r.json.conflict).length, 1, "하나만 되돌림"); eq(await ver(), base + 1); } });
  // 삭제 둘(같은 base) → 하나만 지우고 다른 쪽은 conflict 또는 없음(404)
  await race(["anaDelete"], { rounds: 2, ok: [1, 2],
    setup: async () => { if (!(await W(T.vw, "anaGet", k)).json.paper) ok200(await W(T.ed, "anaRestore", { ...k, base: 0 })); return await ver(); },
    calls: [T.ad, T.ad].map((t) => (base: number) => W(t, "anaDelete", { ...k, base })),
    check: async (rs) => {
      eq(rs.filter((r) => r.status === 200 && !r.json.conflict).length, 1, "지운 것은 하나");
    } });
  // 선택 목록·센터 이름 통째 저장: 둘 중 하나 그대로(섞이지 않음)
  const names = [["상", "중", "하"], ["쉬움", "보통", "어려움", "킬러"]];
  await race(["anaCodesSave"], { rounds: 3, ok: 2, calls: names.map((n) => () => W(T.ad, "anaCodesSave", { kind: "difficulty", subject: "수학", level: "중", names: n })),
    check: async () => {
      const now = (await sql`select name from exam_analysis.codes where workspace_id = 'weiz' and kind = 'difficulty' and subject = '수학' and level = '중' order by sort`).map((r) => r.name);
      ok(names.some((n) => JSON.stringify(n) === JSON.stringify(now)), `섞임: ${now}`);
    } });
  const c0 = (await sql`select center_id::int as c from exam_analysis.subjects where name = '옛과목'`)[0].c as number; // 센터 이름 열쇠 대신 가상 과목 줄에서(검수 PR #96 낮음-3)
  await race(["anaCenterSave"], { rounds: 3, ok: 2, calls: ["가상 하나", "가상 둘"].map((d) => () => W(T.ad, "anaCenterSave", { center_id: c0, display_name: d })) });
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); jwks.shutdown(); } });
