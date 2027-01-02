// 서버 동작 전체의 권한 막이 훑기(로컬 Postgres, db_reset 후). 영역별 훑기(admission_access · daily_access · naesin_access)가 없는 동작까지 모두 본다.
//   ① 중앙 막이: handler.ts 에 든 모든 동작(공개 동작 빼고)을 승인 안 된 계정 · 권한 단계가 모자란 계정 · 영역이 없는 계정 · 다른 작업공간 계정으로 부르면
//      선언(who)대로 401/403 이 나고, 그동안 DB 가 한 글자도 바뀌지 않는다. 동작 목록은 handler.ts 의 가져오기 줄에서 읽으므로 새 동작이 생기면 저절로 들어간다.
//   ② 다른 곳의 번호: 진단 응시 번호 자리에 다른 작업공간 · 다른 종류(모의고사 · 내신)의 응시 번호를, 실전특강 학생 자리에 다른 작업공간 학생을 넣으면 막힌다(원장 계정 — 영역 권한이 모두 있어 번호 확인만 남음).
//   ③ 진단 · 문제은행 단계 표: ① 은 코드에 적힌 단계대로 막히는지만 보므로, 적힌 단계 자체가 낮아지면 모른다. 명령마다 있어야 할 단계를 여기 따로 적어 견준다
//      (일일보고는 daily_access_test 의 표가 같은 일을 한다). 새 명령이 생기거나 단계를 바꾸면 이 표도 고쳐야 통과한다.
// 이름 · 학교 · 문항은 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import { type J, no, ok200, opts, world } from "./diag_world.ts";
import { asReport } from "./as_report.ts";

const { sql, call, T, W, login, accounts, paper, begin } = await world(8113, 8114);
const api = new URL("../../supabase/functions/api/", import.meta.url);
const RANK: Record<string, number> = { viewer: 1, editor: 2, admin: 3 };

interface Act { name: string; who: "public" | "user" | "owner" | { area: string | string[]; need: string } }
/** handler.ts 의 `import x from "./areas/…"` 줄을 따라 모든 동작 선언을 읽는다 */
async function allActions(): Promise<Act[]> {
  const src = await Deno.readTextFile(new URL("handler.ts", api));
  const out: Act[] = [];
  for (const m of src.matchAll(/^import \w+ from "(\.\/areas\/[^"]+)";/gm)) out.push(...(await import(new URL(m[1], api).href)).default as Act[]);
  return out;
}
/** 시험이 바꾸면 안 되는 모든 표의 지문(로그인 기록 core.sessions · core.login_fails 빼고) */
async function fingerprint(): Promise<Record<string, string>> {
  const ts = await sql`select table_schema as s, table_name as t from information_schema.tables
    where table_type = 'BASE TABLE' and table_schema in ('admission', 'ai', 'assess', 'bank', 'calendar', 'class', 'core', 'daily', 'exam_analysis', 'org', 'people')
      and not (table_schema = 'core' and table_name in ('sessions', 'login_fails'))
    order by 1, 2`;
  const out: Record<string, string> = {};
  for (const { s, t } of ts) {
    const [r] = await sql.unsafe(`select count(*)::int as n, md5(coalesce(string_agg(x::text, '|' order by x::text), '')) as h from "${s}"."${t}" x`);
    out[`${s}.${t}`] = `${r.n}:${r.h}`;
  }
  return out;
}

const A: Act[] = [];
/** 계정별 권한: 작업공간 → 영역 → 단계 */
const M: Record<string, Record<string, Record<string, string>>> = {};
const AREAS: Record<string, string[]> = {};

Deno.test({ name: "준비: 동작 목록 = 서버가 받는 동작 전부 · 계정(승인 안 됨 · A 보기 · A 편집 · B 관리) · 모든 영역 켬", ...opts, fn: async () => {
  A.push(...await allActions());
  const { actionNames } = await import(new URL("handler.ts", api).href);
  eq(A.map((a) => a.name).sort(), (actionNames() as string[]).sort(), "handler.ts 가져오기 줄로 읽은 동작이 서버 동작 전부와 같아야 함");
  await sql`update core.workspace_areas set ready = true`;
  for (const { workspace_id: w, area } of await sql`select workspace_id, area from core.workspace_areas order by 1, 2`) (AREAS[w] ??= []).push(area);
  ok(AREAS.weiz?.length && AREAS.yonsei?.length, "작업공간 A · B 영역");
  T.owner = await login("owner@test.kr");
  const all = (ws: string, role: string) => AREAS[ws].map((area) => ({ workspace_id: ws, area, role, center_ids: null }));
  for (const [u, ms] of [["pend", all("weiz", "viewer")], ["va", all("weiz", "viewer")], ["ea", all("weiz", "editor")], ["ab", all("yonsei", "admin")]] as [string, J[]][]) {
    const em = `sweep-${u}@test.kr`;
    await login(em);
    ok200(await call({ action: "userSave", token: T.owner, email: em, name: `가상${u}`, status: "approved", memberships: ms }), u);
    T[u] = await login(em);
    M[u] = {};
    for (const m of ms) (M[u][m.workspace_id] ??= {})[m.area] = m.role;
  }
  await sql`update core.users set status = 'pending' where email = 'sweep-pend@test.kr'`; // 로그인한 뒤 승인을 거둔 계정(가진 토큰은 그대로)
}});

/** 선언대로라면 이 계정 · 작업공간에서 막혀야 하는지: [상태, 코드] 또는 null(통과 — 부르지 않음) */
function blocked(u: string, a: Act, ws: string): [number, string] | null {
  if (u === "pend") return [401, "no_session"];
  if (a.who === "user") return null;
  if (a.who === "owner") return [403, "forbidden"];
  if (a.who === "public") return null;
  const mine = M[u][ws] ?? {};
  const need = RANK[a.who.need];
  const areas = Array.isArray(a.who.area) ? a.who.area : [a.who.area];
  return areas.some((x) => mine[x] && RANK[mine[x]] >= need) ? null : [403, "forbidden"];
}

Deno.test({ name: "① 중앙 막이: 모든 동작 × (승인 안 됨 · 원장 전용 · 다른 작업공간 · 단계/영역 모자람) → 401/403, 작업공간 빠짐 → 400, DB 그대로", ...opts, fn: async () => {
  const before = await fingerprint();
  // 동작마다: 승인 안 됨 1번 · 다른 작업공간(영역 동작) 또는 원장 아닌 계정(원장 전용) 1번 · 같은 작업공간인데 단계나 영역이 모자란 계정 1번(있으면)
  const jobs: { a: Act; u: string; ws: string; kind: string; want: [number, string] }[] = [];
  for (const a of A) {
    if (a.who === "public") continue;
    jobs.push({ a, u: "pend", ws: "weiz", kind: "승인 안 됨", want: blocked("pend", a, "weiz")! });
    if (a.who === "owner") jobs.push({ a, u: "ea", ws: "weiz", kind: "원장 전용", want: blocked("ea", a, "weiz")! });
    if (typeof a.who !== "object") continue;
    const cross = blocked("ab", a, "weiz");
    ok(cross, `${a.name}: 작업공간 B 계정이 작업공간 A 에서 막혀야 함`);
    jobs.push({ a, u: "ab", ws: "weiz", kind: "다른 작업공간", want: cross });
    const low = ["va", "ea"].find((u) => blocked(u, a, "weiz")) ?? (blocked("ab", a, "yonsei") ? "ab" : "");
    if (low) jobs.push({ a, u: low, ws: low === "ab" ? "yonsei" : "weiz", kind: "단계/영역 모자람", want: blocked(low, a, low === "ab" ? "yonsei" : "weiz")! });
  }
  const bad: string[] = [];
  const count: Record<string, number> = {};
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { // 넷씩 함께(서버 연결 묶음 안에서) — 막힌 요청은 아무것도 쓰지 않으므로 순서가 상관없다
    while (next < jobs.length) {
      const j = jobs[next++];
      const r = await call({ action: j.a.name, token: T[j.u], ws: j.ws });
      count[j.kind] = (count[j.kind] ?? 0) + 1;
      if (r.status !== j.want[0] || r.json.code !== j.want[1]) bad.push(`${j.a.name} ${j.u}@${j.ws}(${j.kind}): ${r.status} ${r.json.code ?? ""} (기대 ${j.want.join(" ")})`);
    }
  }));
  // 작업공간 빠짐은 중앙 한 곳(registry.ts inTx)이라 영역 동작 몇 개만
  for (const a of A.filter((x) => typeof x.who === "object").filter((_, i) => i % 40 === 0)) {
    const r = await call({ action: a.name, token: T.ea });
    count["작업공간 빠짐"] = (count["작업공간 빠짐"] ?? 0) + 1;
    if (r.status !== 400 || r.json.error !== "작업공간이 없습니다.") bad.push(`${a.name} 작업공간 없음: ${r.status} ${r.json.error}`);
  }
  eq(bad, [], "선언과 다르게 지나간 동작");
  console.log(`  동작 ${A.length}개(공개 ${A.filter((a) => a.who === "public").length} · 로그인만 ${A.filter((a) => a.who === "user").length} · 원장 전용 ${A.filter((a) => a.who === "owner").length}) · 부름 ${JSON.stringify(count)}`);
  const after = await fingerprint();
  eq(Object.keys(after).filter((k) => after[k] !== before[k]), [], "막힌 요청 뒤 바뀐 표");
}});

const I: J = {};

Deno.test({ name: "② 진단: 응시 번호 자리에 다른 작업공간 모의고사 · 같은 작업공간 다른 종류 응시 번호 → 404(아무것도 안 바뀜), 제 진단 응시는 됨", ...opts, fn: async () => {
  await accounts("sweep");
  const p = await paper("가상 훑기 시험지");
  I.mine = (await begin(p.pid, "가상훑기", "중2", "10.9.9.31")).attempt;
  const ctr = async (ws: string) => (await sql`select id::int as id from org.centers where workspace_id = ${ws} order by id limit 1`)[0].id as number;
  const stA = ok200(await call({ action: "studentSave", token: T.owner, ws: "weiz", name: "가상훑기A" }), "A 학생").id;
  const ex = async (ws: string, kind: string, title: string) => (await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values (${ws}, ${kind}, 2096, ${(await sql`select count(*)::int + 1 as n from assess.assessments where school_year = 2096`)[0].n}, ${title}, '2096-03-01', ${sql.json({})})
    returning id::int as id`)[0].id as number;
  const mockA = await ex("weiz", "mock", "가상 훑기 모의");
  I.mockA = (await sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${mockA}, ${await ctr("weiz")}, ${stA}) returning id::int as id`)[0].id;
  // 같은 작업공간 B 의 진단이 아닌 응시(종류만 다름)
  const otherB = await ex("yonsei", "mock", "가상 훑기 다른 종류");
  I.otherB = (await sql`insert into assess.attempts (assessment_id, taker_name, center_id) values (${otherB}, '가상훑기B', ${await ctr("yonsei")}) returning id::int as id`)[0].id;
  const tries: [string, (id: number) => J][] = [
    ["diagGradeGet", (id) => ({ attempt_id: id })],
    ["diagGradeSave", (id) => ({ attempt_id: id, ver: 1, scores: {} })],
    ["diagGradeAi", (id) => ({ attempt_id: id })],
    ["diagCommentSave", (id) => ({ attempt_id: id, kind: "note", body: "가상 메모" })],
    ["diagCommentAi", (id) => ({ attempt_id: id })],
    ["diagCommentHistory", (id) => ({ attempt_id: id, kind: "note" })],
    ["diagReport", (id) => ({ attempt_id: id })],
    ["diagAttemptSave", (id) => ({ id, ver: 1, values: { class_name: "가상반" } })],
    ["diagAttemptDelete", (id) => ({ id, ver: 1 })],
    ["diagAttemptDelete", (id) => ({ items: [{ id, ver: 1 }] })],
  ];
  const before = await fingerprint();
  for (const [act, body] of tries) {
    for (const id of [I.mockA, I.otherB]) no(await W("owner", act, body(id)), 404, `${act} ${id}`);
  }
  const after = await fingerprint();
  eq(Object.keys(after).filter((k) => after[k] !== before[k]), [], "다른 곳 번호로 바뀐 표");
  // 대조: 같은 동작이 제 진단 응시에는 된다(번호 막이가 모든 번호를 막는 것이 아님)
  eq(ok200(await W("owner", "diagGradeGet", { attempt_id: I.mine })).attempt.id, I.mine);
  ok200(await W("owner", "diagCommentSave", { attempt_id: I.mine, kind: "note", body: "가상 메모" }));
  // 작업공간 A 에는 진단 영역이 없어 원장도 막힌다(중앙 막이)
  no(await call({ action: "diagGradeGet", token: T.owner, ws: "weiz", attempt_id: I.mine }), 403, "작업공간 A 진단");
}});

Deno.test({ name: "② 실전특강: 학생 자리에 다른 작업공간 학생 → 400(아무것도 안 바뀜), 제 과정 학생은 됨", ...opts, fn: async () => {
  const A_ = (action: string, b: J = {}) => call({ action, token: T.owner, ws: "weiz", ...b });
  ok200(await A_("classSetup", { kind: "course", name: "가상 훑기과정" }));
  I.c = ok200(await A_("classMeta")).courses.find((c: J) => c.name === "가상 훑기과정").id;
  ok200(await A_("classSetup", { kind: "class", course_id: I.c, name: "훑기반" }));
  I.cls = ok200(await A_("classMeta")).classes.find((x: J) => x.course_id === I.c && x.name === "훑기반").id;
  ok200(await A_("classSetup", { kind: "term", course_id: I.c, name: "가상 훑기학기", starts_on: "2096-03-01", ends_on: "2096-06-30" }));
  I.term = ok200(await A_("classMeta")).terms.find((x: J) => x.course_id === I.c && x.name === "가상 훑기학기").id;
  I.sa = ok200(await A_("studentSave", { name: "가상훑기수강" })).id;
  ok200(await A_("rosterAdd", { course_id: I.c, student_ids: [I.sa] }));
  ok200(await A_("rosterSave", { course_id: I.c, student_id: I.sa, field: "class_id", value: I.cls }));
  I.sb = ok200(await call({ action: "studentSave", token: T.owner, ws: "yonsei", name: "가상훑기B학생" })).id;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const tries: [string, (s: string) => J][] = [
    ["incidentSave", (s) => ({ course_id: I.c, on_date: today, kind: "학생 생활", level: "urgent", class_id: I.cls, student_id: s, body: "가상 특이사항" })],
    ["sendSave", (s) => ({ term_id: I.term, student_id: s, kind: "letter", field: "note", value: "가상 보냄", from: "" })],
    ["reportPlanSave", (s) => ({ term_id: I.term, student_id: s, k: 1, line: 1, field: "title", value: "가상 계획", from: "" })],
    ["rosterSave", (s) => ({ course_id: I.c, student_id: s, field: "class_id", value: I.cls })],
  ];
  const before = await fingerprint();
  for (const [act, body] of tries) {
    const r = await A_(act, body(I.sb));
    ok(r.status === 400 || r.status === 404, `${act} 다른 작업공간 학생: ${r.status} ${JSON.stringify(r.json)}`);
  }
  // rosterAdd: 다른 작업공간 학생을 과정에 넣을 수 없다
  const ra = await A_("rosterAdd", { course_id: I.c, student_ids: [I.sb] });
  ok(ra.status === 400 || ra.status === 404, `rosterAdd 다른 작업공간 학생: ${ra.status} ${JSON.stringify(ra.json)}`);
  const after = await fingerprint();
  eq(Object.keys(after).filter((k) => after[k] !== before[k]), [], "다른 작업공간 학생으로 바뀐 표");
  // 대조: 같은 동작이 제 과정 학생에게는 된다
  await asReport(sql, I.term, [1], async () => { for (const [act, body] of tries) ok200(await A_(act, body(I.sa)), `${act} 제 학생`); });
}});

/** 진단 · 문제은행 명령(areas/diag · areas/bank)의 영역과 단계. 보기 = 열람 · 채점과 응시 = 입력 · 지시문과 문항 · 시험지 = 관리 */
const LEVELS: [string[], string, string][] = [
  [["scores_diag"], "viewer", "diagAttempts"],
  [["scores_diag"], "editor", `diagAttemptSave diagAttemptDelete diagAttemptBatchRestore diagClassAvg diagClassAvgSave diagCommentSave diagCommentAi diagCommentHistory
    diagGradeList diagGradeGet diagGradeSave diagGradeAi diagRegrade diagManualSave diagReport diagStats
    diagSessions diagSessionIssue diagSessionRevoke diagSessionResume diagSessionClose`],
  [["scores_diag"], "admin", "diagPrompts diagPromptGet diagPromptSave diagPromptRestore"],
  [["bank", "scores_diag"], "viewer", "bankPapers bankMediaUrl diagClasses"],
  [["bank"], "viewer", "bankQuestions"],
  [["bank"], "admin", `bankQuestionSave bankQuestionDelete bankQuestionMove bankQuestionBulk bankQuestionAi bankBundleSave bankBundleDelete
    bankPaperSave bankPaperCopy bankPaperDelete bankPaperRestore bankPaperClear bankMediaUploadUrl bankMediaAdd
    bankConfigGet bankConfigSave bankTrash bankTrashRestore bankRecordsClear diagClassesSave`],
];
/** 로그인 없이 부르는 것: 학생 응시(입장 코드와 응시 표로 막는다 — diag_exam_test) */
const OPEN = "diagEnter diagStart diagLoad diagSave diagAudioPlay diagSubmit";

Deno.test({ name: "③ 진단 · 문제은행: 명령마다 영역과 단계가 표와 같음 · 한 단계 낮은 계정은 403 이고 DB 그대로", ...opts, fn: async () => {
  const table = Object.fromEntries(LEVELS.flatMap(([area, need, names]) => names.split(/\s+/).map((x) => [x, `${[...area].sort().join("+")} ${need}`])));
  const code = Object.fromEntries(A.filter((a) => /^(diag|bank)[A-Z]/.test(a.name)).map((a) => [a.name, typeof a.who === "string" ? a.who : `${[a.who.area].flat().sort().join("+")} ${a.who.need}`]));
  for (const x of OPEN.split(/\s+/)) table[x] = "public";
  const names = [...new Set([...Object.keys(table), ...Object.keys(code)])].sort();
  eq(names.filter((x) => table[x] !== code[x]).map((x) => `${x}: 표 ${table[x] ?? "없음"} · 코드 ${code[x] ?? "없음"}`), [], "명령의 영역 · 단계가 표와 다름");
  // 표대로 실제로 막히는지: 작업공간 B 의 모든 영역을 한 단계 낮게 가진 계정으로 부른다(열람만이면 되는 명령은 낮은 단계가 없어 ① 의 다른 작업공간으로만 봄)
  for (const role of ["viewer", "editor"]) {
    const em = `sweep-low-${role}@test.kr`;
    await login(em);
    ok200(await call({ action: "userSave", token: T.owner, email: em, name: `가상낮은${role}`, status: "approved", memberships: AREAS.yonsei.map((area) => ({ workspace_id: "yonsei", area, role, center_ids: null })) }), role);
    T[`low_${role}`] = await login(em);
  }
  const before = await fingerprint(), bad: string[] = [];
  let n = 0;
  for (const [, need, list] of LEVELS) for (const name of list.split(/\s+/)) {
    if (need === "viewer") continue;
    const r = await call({ action: name, token: T[need === "admin" ? "low_editor" : "low_viewer"], ws: "yonsei" });
    n++;
    if (r.status !== 403 || r.json.code !== "forbidden") bad.push(`${name}(${need}): ${r.status} ${r.json.code ?? ""}`);
  }
  eq(bad, [], "한 단계 낮은 계정이 지나감");
  const after = await fingerprint();
  eq(Object.keys(after).filter((k) => after[k] !== before[k]), [], "막힌 요청 뒤 바뀐 표");
  console.log(`  진단 · 문제은행 명령 ${Object.keys(code).length}개 · 한 단계 낮은 계정으로 막힘 ${n}개`);
}});

Deno.test({ name: "정리: 연결 닫기", ...opts, fn: async () => { await sql.end(); } });
