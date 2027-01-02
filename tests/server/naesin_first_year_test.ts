// 내신 정할 것 넷(총괄 결정 01-01) 서버 시험 — ① 처음 열리는 학년도 = 성적 줄이 있는 가장 최근 해(성적 화면 · 홈 카드 · 학생 목록의 '내신' 구분이 같은 해, 센터 범위 안에서) ·
//   ③ 같은 학생이 그 시험에 다른 학년으로 이미 있으면 넣지 않고 그 줄을 알려 줌(ask_grade) · 따로 넣기는 그대로 들어감 · 옛 화면은 전과 같음 ·
//   ④ 명단에서 뺀 학생의 빈 점수 줄은 '점수 안 넣은 학생' 셈에서 빠지고 줄은 남음.
// 가상 자료만. 로컬 Postgres(db_reset 후), 주소는 SUPABASE_DB_URL.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import { watch } from "./race.ts";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);

import { thisSchoolYear } from "../../supabase/functions/api/lib/naesin_calc.ts";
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
const T: Record<string, string> = {}, C: Record<string, number> = {}, SC: Record<string, number> = {}, I: J = {};
const NY = thisSchoolYear(), LY = NY - 1;

const exam = async (c: string, year: number, period = "중간", subject = "수학", semester = 1) => ok200(await W("owner", "naesinExamEnsure", { center_id: C[c], school_year: year, semester, period, subject })).id as number;
const add = (u: string, id: number, st: string, o: J = {}) => W(u, "naesinRowAdd", { id, school_id: SC["S1"], grade_at: "중2", student_id: I[st], ...o });
/** 화면이 처음 여는 해를 고르는 데 쓰는 것(성적 화면 · 기출) */
const filled = async (u: string, area = "scores_naesin") => ok200(await W(u, "naesinPick", { area })).filled as number[];
const naesinCard = async (u: string) => (ok200(await W(u, "homeData")).cards as J[]).find((x) => x.key === "naesin")!;
/** 학생 목록의 '내신' 구분에 든 학생 */
const inTrack = async (u: string) => (ok200(await W(u, "studentList", { track: "naesin" })).rows as J[]).map((r) => r.name).sort();

Deno.test({ name: "준비: 두 센터의 과목 · 학교 · 학생, 지난 학년도 성적(S1 둘 · S2 하나)", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  [C.S1, C.S2] = ((await call({ action: "me", token: T.owner })).json.centers as J[]).filter((c) => c.workspace_id === "weiz").map((c) => c.id as number); // 센터 1 · 센터 2
  for (const area of ["analysis", "scores_naesin"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${area}`;
  for (const [u, cids] of [["all", null], ["cr", [C["S2"]]]] as [string, number[] | null][]) {
    const ms = ["scores_naesin", "analysis", "students"].map((area) => ({ workspace_id: "weiz", area, role: "editor", center_ids: cids }));
    await login(`fy${u}@test.kr`, `첫해${u}`);
    ok200(await call({ action: "userSave", token: T.owner, email: `fy${u}@test.kr`, status: "approved", memberships: ms }));
    T[u] = await login(`fy${u}@test.kr`, `첫해${u}`);
  }
  for (const c of ["S1", "S2"]) {
    ok200(await W("owner", "naesinSubjectSave", { center_id: C[c], name: "수학", layout: "basic" }));
    SC[c] = (await sql`insert into org.schools (workspace_id, center_id, name, level, sort) values ('weiz', ${C[c]}, ${c === "S1" ? "가상소라중" : "가상다래중"}, '중', 1) returning id::int as id`)[0].id;
  }
  // 성적이 하나도 없으면 오늘의 학년도: 시험만 만들어 둔 해가 있어도
  eq([await filled("all"), (await naesinCard("all")).go.params.school_year], [[], NY], "아무것도 없음 → 오늘의 학년도");
  await exam("S1", LY);
  eq([await filled("all"), (await naesinCard("all")).go.params.school_year], [[], NY], "줄 없는 시험만 있는 해는 세지 않음");
  for (const [n, c] of [["가하나", "S1"], ["가두리", "S1"], ["가세나", "S1"], ["나하나", "S2"]]) {
    I[n] = ok200(await W("owner", "naesinStudentAdd", { center_id: C[c], school_year: LY, school_id: SC[c], grade_at: "중1", name: n })).student.id;
  }
  const s = await exam("S1", LY), q = await exam("S2", LY);
  for (const [n, sc] of [["가하나", 90], ["가두리", ""]]) ok200(await add("all", s, n as string, { grade_at: "중1", score: sc }));
  ok200(await add("all", q, "나하나", { school_id: SC["S2"], grade_at: "중1", score: 70 }));
  I.old = s;
}});

Deno.test({ name: "① 처음 열리는 학년도: 새 학년도에 시험만 만들면 지난 해 그대로, 첫 줄이 들어가면 새 해 — 성적 화면 · 홈 카드 · 학생 목록이 같은 해, 센터 범위 안에서", ...opts, fn: async () => {
  const id = I.now = await exam("S1", NY);
  const b = ok200(await W("all", "naesinPick", { area: "scores_naesin" }));
  eq([b.years, b.filled], [[NY, LY], [LY]], "고르는 칸에는 새 해가 있고, 처음 여는 해는 지난 해");
  eq(ok200(await W("all", "naesinBoot", { area: "scores_naesin" })).filled, [LY], "옛 동작 naesinBoot 도 같은 값");
  eq(await filled("all", "analysis"), [LY], "기출도 시험만 만든 해로 열리지 않음");
  const c = await naesinCard("all");
  eq([c.value, c.note, c.go.params.school_year], [3, `${LY}학년도 · 점수 넣은 줄 2건`, LY], "홈 카드: 0건이 아니라 지난 해의 것");
  eq(await inTrack("all"), ["가두리", "가하나", "나하나"], "학생 목록의 '내신'도 지난 해");
  eq(ok200(await W("all", "studentGet", { id: I.가하나 })).student.name, "가하나");
  // 첫 줄
  const r = ok200(await add("all", id, "가세나", { score: 80 }));
  eq([await filled("all"), await filled("all", "analysis")], [[NY, LY], [NY, LY]]);
  const c2 = await naesinCard("all");
  eq([c2.value, c2.go.params.school_year, await inTrack("all")], [1, NY, ["가세나"]], "첫 줄이 들어가면 새 해");
  // S2만 맡은 분은 자기 센터의 줄로 고른다: 다른 센터에 새 줄이 있어도 지난 해
  eq([await filled("cr"), (await naesinCard("cr")).go.params.school_year, await inTrack("cr")], [[LY], LY, ["나하나"]], "센터 범위");
  // 그 줄을 지우면 다시 지난 해
  ok200(await W("all", "naesinRowDelete", { id, attempt_id: r.row.id }));
  eq([await filled("all"), (await naesinCard("all")).go.params.school_year, await inTrack("all")], [[LY], LY, ["가두리", "가하나", "나하나"]], "삭제한 줄은 세지 않음");
  ok200(await W("all", "naesinRowRestore", { id, attempt_id: r.row.id }));
  // 문항 분석만 있는 해: 기출은 그 해로, 성적은 그대로
  await sql`insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period) values ('weiz', ${SC["S2"]}, ${NY}, '수학', 1, 1, '중간')`;
  eq([await filled("cr"), await filled("cr", "analysis")], [[LY], [NY, LY]], "기출은 문항 분석이 있는 해도 셈");
}});

Deno.test({ name: "③ 같은 학생이 그 시험에 다른 학년으로 이미 있으면 넣지 않고 그 줄을 알려 줌 · 따로 넣기는 두 줄 · 옛 화면은 전과 같음", ...opts, fn: async () => {
  const id = await exam("S1", NY, "기말"), n = async () => (ok200(await W("all", "naesinExamGet", { id })).rows as J[]).filter((r) => r.student_id === I.가하나).map((r) => [r.grade_at, r.score]);
  const one = ok200(await add("all", id, "가하나", { score: 88, ask_grade: true }));
  eq([one.other, one.need_ack, one.row.grade_at], [undefined, undefined, "중2"], "처음에는 묻지 않음");
  const rev = async () => Number((await sql`select rev from assess.assessments where id = ${id}`)[0].rev), was = await rev();
  const two = ok200(await add("all", id, "가하나", { grade_at: "중3", score: 77, ask_grade: true }));
  eq([two.row, two.other.id, two.other.grade_at, two.other.score], [undefined, one.row.id, "중2", 88], "다른 학년으로 이미 있는 줄을 알려 줌");
  eq(two.need_ack, true, "넣지 않고 먼저 묻는 답 = 저장 안 됨(화면 공용 notSaved)");
  eq([await n(), await rev()], [[["중2", 88]], was], "아무것도 넣지 않음");
  const same = ok200(await add("all", id, "가하나", { score: 77, ask_grade: true }));
  eq([same.exists, same.need_ack, same.other, same.row.id], [true, undefined, undefined, one.row.id], "같은 학년이면 전처럼 합치기");
  // 이름이 같아도 다른 학생이면 묻지 않음
  eq(ok200(await add("all", id, "가두리", { grade_at: "중3", ask_grade: true })).other, undefined, "다른 학생");
  // 따로 넣기 = 표시 없이 다시 보냄(옛 화면도 이 길)
  const apart = ok200(await add("all", id, "가하나", { grade_at: "중3", score: 77 }));
  ok(apart.row && !apart.other && !apart.need_ack, "따로 넣기");
  eq((await n()).sort(), [["중2", 88], ["중3", 77]]);
  // 이미 두 줄인 학생을 셋째 학년으로: 상세 과목이 같은 줄 가운데 먼저 넣은 줄을 알려 줌, 지운 줄은 세지 않음
  eq(ok200(await add("all", id, "가하나", { grade_at: "중1", ask_grade: true })).other.id, one.row.id);
  ok200(await W("all", "naesinRowDelete", { id, attempt_id: one.row.id }));
  eq(ok200(await add("all", id, "가하나", { grade_at: "중1", ask_grade: true })).other.id, apart.row.id, "지운 줄 말고 남은 줄");
  ok200(await W("all", "naesinRowDelete", { id, attempt_id: apart.row.id }));
  ok(ok200(await add("all", id, "가하나", { grade_at: "중1", ask_grade: true })).row, "남은 줄이 없으면 바로 들어감");
}});

Deno.test({ name: "④ 명단에서 뺀 학생의 빈 점수 줄은 '점수 안 넣은 학생' 셈에서 빠지고, 성적 화면의 줄과 이미 넣은 점수는 그대로", ...opts, fn: async () => {
  const id = await exam("S1", NY, "중간"), blank = async () => { const b = ok200(await W("all", "naesinPick", { area: "scores_naesin", blank_year: NY })).blank; return [b.n, b.need, b.scored, b.blank, b.kids]; };
  ok200(await add("all", id, "가하나")); ok200(await add("all", id, "가두리"));
  const was = await blank(), prog = async () => (ok200(await W("all", "homeData")).progress as J[]).find((x) => x.key === "naesin")!;
  const p0 = await prog();
  await sql`update people.students set status = 'archived' where id in (${I.가두리}::uuid, ${I.가세나}::uuid)`; // 가두리 = 빈 줄 둘(중간 · 기말), 가세나 = 80점
  const now = await blank(), p1 = await prog();
  eq(now, [was[0], was[1] - 2, was[2], was[3] - 2, was[4] - 1], "빈 줄 둘 · 학생 하나가 빠지고 응시 줄 수와 넣은 점수는 그대로");
  eq([p1.total, p1.done], [p0.total - 2, p0.done], "홈 진행 판도 같은 셈");
  const rows = ok200(await W("all", "naesinExamGet", { id })).rows as J[];
  eq(rows.map((r) => [r.name, r.score, r.off ?? false]).sort(), [["가두리", null, true], ["가세나", 80, true], ["가하나", null, false]], "성적 화면의 줄은 그대로(명단에서 뺀 표시만)");
  await sql`update people.students set status = 'active' where id in (${I.가두리}::uuid, ${I.가세나}::uuid)`;
  eq(await blank(), was, "다시 명단에 넣으면 전과 같음");
}});

Deno.test({ name: "③ · 다시 보내기: 답만 잃은 내 줄의 학년을 고쳐 다시 넣으면 묻지 않고 한 줄 · 다른 학생으로 고쳤는데 그 학생이 다른 학년으로 있으면 묻고 앞 줄은 그대로", ...opts, fn: async () => {
  const id = await exam("S1", NY, "기말", "수학", 2), n = async () => (ok200(await W("all", "naesinExamGet", { id })).rows as J[]).map((r) => [r.student_id === I.가하나 ? "하나" : "두리", r.grade_at, r.score]).sort();
  const K = (i: number) => `fourkey-${i}-${NY}`, first = ok200(await add("all", id, "가하나", { score: 88, ask_grade: true, client_key: K(1) })).row.id; // 들어갔지만 답을 잃음
  const fix = ok200(await add("all", id, "가하나", { grade_at: "중3", score: 88, ask_grade: true, client_key: K(2), was_keys: [K(1)] }));
  eq([fix.other, fix.row.id, await n()], [undefined, first, [["하나", "중3", 88]]], "앞서 들어간 내 줄은 다른 학년 줄로 치지 않음");
  ok200(await add("all", id, "가두리", { score: 60 }));
  const ask = { grade_at: "중3", score: 70, client_key: K(3), was_keys: [K(1), K(2)] };
  eq(ok200(await add("all", id, "가두리", { ...ask, ask_grade: true })).other.grade_at, "중2", "고친 학생이 다른 학년으로 있으면 물음");
  eq(await n(), [["두리", "중2", 60], ["하나", "중3", 88]], "묻는 동안 아무것도 바뀌지 않음");
  eq(ok200(await add("all", id, "가두리", ask)).row.id, first, "따로 넣기 = 앞서 들어간 줄을 고침"); eq(await n(), [["두리", "중2", 60], ["두리", "중3", 70]]);
}});

Deno.test({ name: "정리", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
