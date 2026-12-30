// 권한 막이 훑기 둘째(scope_sweep_test 다음, 로컬 Postgres, db_reset 후). 동작이 받은 번호가 정말 그 사람 · 그 작업공간 · 그 과정 것인지 본다.
//   ① 센터 범위: 한 센터만 맡은 계정이 다른 센터 학생 번호를 직접 넣으면 학생 동작 9개 모두 막히고(목록 · 홈에도 안 섞임), 센터로 나뉘지 않는 영역은 권한에 센터가 저장되지 않는다.
//   ② 다른 곳 번호 일반 훑기: 실전특강 · 주간 · 모의고사 · 문제은행 · 진단 동작 전부에 다른 작업공간의 과정 · 학기 · 반 · 시험 · 시험지 · 문항 · 응시 · 학생 번호를 넣으면
//      그 자료가 응답에 나오지 않고 DB 에 아무것도 써지지 않는다(번호는 제 자료 번호와 겹치지 않게 900001 부터).
//   ③ 다른 과정: 학기는 과정 1 것, 반 · 학생은 과정 2 것이면 막히고, 같은 몸통에 제 과정 번호면 된다.
//   ④ 보기(viewer) 선언 동작이 실제로 쓰는지: 모든 영역을 보기만 하는 계정이 제 자료 번호로 보기 동작 전부를 불러, 쓴 줄을 센다(보는 사람 표시만 허용).
// 쓴 줄 세기: 이 시험이 시험 DB 의 모든 표(로그인 기록 빼고)에 줄 단위 트리거를 달아 core.zz_writes 에 표 이름을 남긴다. 실패해 되돌린 거래의 줄은 남지 않는다(= 실제로 바뀐 것만).
// 이름 · 학교는 모두 지어낸 가상 자료. 다른 곳 자료 이름에는 표지 글 '외부표지'를 넣어 응답에 섞였는지 찾는다.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual as eq, ok } from "node:assert";
import { type J, no, ok200, opts, world } from "./diag_world.ts";
import { asReport } from "./as_report.ts";

const { sql, call, T, W, login, accounts, paper, begin } = await world(8115, 8116);
const api = new URL("../../supabase/functions/api/", import.meta.url);
const MARK = "외부표지";

interface Act { name: string; who: "public" | "user" | "owner" | { area: string | string[]; need: string } }
async function allActions(): Promise<Act[]> {
  const src = await Deno.readTextFile(new URL("handler.ts", api));
  const out: Act[] = [];
  for (const m of src.matchAll(/^import \w+ from "(\.\/areas\/[^"]+)";/gm)) out.push(...(await import(new URL(m[1], api).href)).default as Act[]);
  return out;
}
const areasOf = (a: Act) => (typeof a.who === "object" ? (Array.isArray(a.who.area) ? a.who.area : [a.who.area]) : []);
/** 쓴 줄 표지: 지금까지 남은 줄 번호 */
const mark = async () => Number((await sql`select coalesce(max(id), 0)::int as n from core.zz_writes`)[0].n);
const wrote = async (from: number) => (await sql`select distinct tbl from core.zz_writes where id > ${from} order by 1`).map((r) => r.tbl as string);

const A: Act[] = [];
const AREAS: Record<string, string[]> = {};
const I: J = {};
const C: Record<string, number> = {};

Deno.test({ name: "준비: 쓴 줄 트리거 · 계정 · 제 자료(학생 · 과정 둘 · 모의고사 · 시험지 · 진단 응시) · 다른 작업공간 자료(번호 900001~)", ...opts, fn: async () => {
  A.push(...await allActions());
  await sql`update core.workspace_areas set ready = true`;
  for (const { workspace_id: w, area } of await sql`select workspace_id, area from core.workspace_areas order by 1, 2`) (AREAS[w] ??= []).push(area);
  await accounts("ids"); // 원장 · 진단 편집(de) 등 — 시험지 · 응시 만들기에 씀
  const cs = await sql`select id::int as id, workspace_id as w from org.centers where kind = 'current' order by id`;
  [I.c1, I.c2] = cs.filter((c) => c.w === "weiz").map((c) => c.id);
  C.yonsei = cs.find((c) => c.w === "yonsei")!.id;
  ok(I.c1 && I.c2 && I.c1 !== I.c2, "작업공간 A 운영 센터 둘");
  const O = (action: string, b: J = {}, ws = "weiz") => call({ action, token: T.owner, ws, ...b });
  // 학생: Y = 센터 1, X = 센터 2(센터 밖 — 이름에 표지)
  I.Y = ok200(await O("studentSave", { name: "가상센터안", center_id: I.c1 })).id;
  I.X = ok200(await O("studentSave", { name: `가상${MARK}센터밖`, center_id: I.c2 })).id;
  // 실전특강: 과정 1(반 K1 · 학기 T1 · 학생 S1) · 과정 2(반 K2 · 학기 T2 · 학생 S2)
  for (const n of [1, 2]) {
    ok200(await O("classSetup", { kind: "course", name: `가상 과정${n}` }));
    const cid = ok200(await O("classMeta")).courses.find((c: J) => c.name === `가상 과정${n}`).id;
    ok200(await O("classSetup", { kind: "class", course_id: cid, name: `가상${n}반` }));
    ok200(await O("classSetup", { kind: "term", course_id: cid, name: `가상 학기${n}`, starts_on: "2096-03-01", ends_on: "2096-06-30" }));
    const m = ok200(await O("classMeta"));
    const s = ok200(await O("studentSave", { name: `가상수강${n}`, center_id: I.c1 })).id;
    const k = m.classes.find((x: J) => x.course_id === cid).id;
    ok200(await O("rosterAdd", { course_id: cid, student_ids: [s] }));
    ok200(await O("rosterSave", { course_id: cid, student_id: s, field: "class_id", value: k }));
    Object.assign(I, { [`C${n}`]: cid, [`K${n}`]: k, [`T${n}`]: m.terms.find((x: J) => x.course_id === cid).id, [`S${n}`]: s });
  }
  // 모의고사(작업공간 A): 문항 하나 · 응시 S1
  I.EA = (await sql`insert into assess.assessments (workspace_id, kind, school_year, round, title, date, config)
    values ('weiz', 'mock', 2096, 1, '가상 모의', '2096-04-01', ${sql.json({ conv: { math: "1" }, areas: { math: ["대수"] } })}) returning id::int as id`)[0].id;
  const [{ id: sec }] = await sql`insert into assess.sections (assessment_id, key, name, sort) values (${I.EA}, 'math', '수학', 0) returning id::int as id`;
  I.EAitem = (await sql`insert into assess.items (assessment_id, section_id, no, area, max, sort) values (${I.EA}, ${sec}, '1', '대수', 100, 0) returning id::int as id`)[0].id;
  I.EAatt = (await sql`insert into assess.attempts (assessment_id, center_id, student_id) values (${I.EA}, ${I.c1}, ${I.S1}) returning id::int as id`)[0].id;
  // 문제은행 · 진단(작업공간 B): 시험지 하나 · 진단 응시 하나
  const p = await paper("가상 시험지");
  I.P = p.pid; I.Q = p.q[0]; I.bundle = p.bundle;
  I.D = (await begin(p.pid, "가상응시", "중2", "10.9.9.41")).attempt;
  // 다른 작업공간 자료(직접 넣음 — 화면에서는 만들 수 없는 자리). 번호는 제 자료와 겹치지 않게 900001 부터
  await sql`insert into class.courses (id, workspace_id, name) overriding system value values (900001, 'yonsei', ${`가상${MARK}과정`})`;
  await sql`insert into class.classes (id, course_id, name) overriding system value values (900002, 900001, ${`${MARK}반`})`;
  await sql`insert into class.terms (id, course_id, name, starts_on, ends_on) overriding system value values (900003, 900001, ${`${MARK}학기`}, '2096-03-01', '2096-06-30')`;
  await sql`insert into assess.assessments (id, workspace_id, kind, school_year, round, title, date, config) overriding system value
    values (900004, 'yonsei', 'mock', 2096, 9, ${`가상${MARK}모의`}, '2096-04-01', ${sql.json({})})`;
  await sql`insert into assess.attempts (id, assessment_id, taker_name, center_id) overriding system value values (900005, 900004, ${`${MARK}응시자`}, ${C.yonsei})`;
  await sql`insert into bank.papers (id, workspace_id, name, classification) overriding system value values (900006, 'weiz', ${`가상${MARK}시험지`}, 'A')`;
  await sql`insert into bank.questions (id, paper_id, no, section, title_html) overriding system value values (900007, 900006, 1, 'Reading', ${`${MARK} 문항`})`;
  I.SY = ok200(await O("studentSave", { name: `가상${MARK}학생` }, "yonsei")).id;
  // 쓴 줄 트리거(이 시험 DB 에만. 다음 시험 전 db_reset 이 스키마째 지운다). 서버는 앱 역할로 돌아 이 표에 쓸 권한이 없으므로 함수 주인 권한(security definer)으로 남긴다
  await sql.unsafe(`create table core.zz_writes (id bigint generated always as identity primary key, tbl text not null);
    create function core.zz_wrote() returns trigger language plpgsql security definer set search_path = pg_catalog as $f$ begin insert into core.zz_writes (tbl) values (tg_table_schema || '.' || tg_table_name); return null; end $f$;`);
  const ts = await sql`select table_schema as s, table_name as t from information_schema.tables
    where table_type = 'BASE TABLE' and table_schema in ('admission', 'ai', 'assess', 'bank', 'calendar', 'class', 'core', 'daily', 'exam_analysis', 'org', 'people')
      and not (table_schema = 'core' and table_name in ('sessions', 'login_fails', 'zz_writes'))`;
  for (const { s, t } of ts) await sql.unsafe(`create trigger zz_wrote after insert or update or delete on "${s}"."${t}" for each row execute function core.zz_wrote()`);
  const m0 = await mark();
  await sql`update people.students set memo = memo where id = ${I.Y}`;
  eq(await wrote(m0), ["people.students"], "트리거가 쓴 줄을 센다");
}});

Deno.test({ name: "① 센터 범위: 센터 1 만 맡은 계정 — 센터 2 학생 번호로 학생 동작 9개 모두 막힘 · 목록 · 홈에 안 섞임 · 센터로 안 나뉘는 영역은 센터가 저장 안 됨", ...opts, fn: async () => {
  const em = "ids-c1@test.kr";
  await login(em);
  const ms = AREAS.weiz.map((area) => ({ workspace_id: "weiz", area, role: "admin", center_ids: [I.c1] }));
  ok200(await call({ action: "userSave", token: T.owner, email: em, name: "가상센터1", status: "approved", memberships: ms }));
  T.c1 = await login(em);
  const saved = await sql`select m.area, m.center_ids from core.memberships m where m.email = ${em} order by 1`;
  const uses = new Set((await sql`select area from core.workspace_areas where workspace_id = 'weiz' and uses_centers`).map((r) => r.area as string));
  for (const r of saved) eq([r.area, r.center_ids === null], [r.area, !uses.has(r.area)], `${r.area}: 센터로 나뉘는 영역만 센터가 저장됨`);
  const U = (action: string, b: J = {}) => call({ action, token: T.c1, ws: "weiz", ...b });
  const m0 = await mark();
  const tries: [string, (s: string) => J, number][] = [
    ["studentGet", (s) => ({ id: s }), 403],
    ["studentScores", (s) => ({ id: s }), 403],
    ["studentClass", (s) => ({ id: s }), 403],
    ["studentAdmission", (s) => ({ id: s }), 403],
    ["studentSave", (s) => ({ id: s, ver: 1, name: "가상고침", center_id: I.c2 }), 403],
    ["studentSave", (s) => ({ id: s, ver: 1, name: "가상고침", center_id: I.c1 }), 403], // 센터 밖 학생을 제 센터로 옮기기
    ["studentTrackSave", (s) => ({ student_id: s, school_year: 2028 }), 403],
    ["studentArchive", (s) => ({ id: s }), 403],
  ];
  const seen: string[] = [];
  for (const [act, body, st] of tries) {
    const r = await U(act, body(I.X));
    seen.push(`${act} ${r.status}`);
    eq([act, r.status], [act, st], JSON.stringify(r.json));
    ok(!JSON.stringify(r.json).includes(MARK), `${act}: 센터 밖 학생 이름이 응답에 없음`);
  }
  eq(await wrote(m0), [], "막힌 요청 뒤 쓴 줄");
  // 여러 명 등록: '이미 있는 학생으로'에 센터 밖 학생 · 센터 2 로 새 학생 → 그 줄만 실패. 묶음 기록(숫자만 — 몇 줄 · 몇 줄 실패)은 남는다
  const m1 = await mark();
  const b = ok200(await U("studentBulkSave", { rows: [{ key: "a", name: "가상", existing_id: I.X }, { key: "b", name: "가상새학생", center_id: I.c2 }] }));
  eq((b.results as J[]).map((x) => x.result), ["failed", "failed"], "센터 밖 줄은 실패");
  ok(!JSON.stringify(b).includes(MARK));
  eq(await wrote(m1), ["core.audit_log"], "여러 명 등록은 숫자만 남는 묶음 기록만");
  const m2 = await mark();
  // 제 센터 학생을 센터 2 로 옮기기 · 센터 2 에 새 학생
  const y = ok200(await U("studentGet", { id: I.Y })).student;
  no(await U("studentSave", { ...y, center_id: I.c2 }), 403, "센터 밖으로 옮기기");
  no(await U("studentSave", { name: "가상새학생", center_id: I.c2 }), 403, "센터 밖에 새 학생");
  eq(await wrote(m2), [], "막힌 요청 뒤 쓴 줄");
  // 목록 · 홈: 센터 밖 학생이 섞이지 않음(제 센터 학생은 나옴)
  const list = ok200(await U("studentList")).rows as J[];
  ok(list.some((r) => r.id === I.Y) && !list.some((r) => r.id === I.X), "목록은 제 센터만");
  ok(!JSON.stringify(ok200(await call({ action: "homeData", token: T.c1, ws: "weiz" }))).includes(MARK), "홈에 센터 밖 학생 없음");
  ok(!JSON.stringify(ok200(await call({ action: "homeWeekly", token: T.c1, ws: "weiz" }))).includes(MARK), "홈 주간에 센터 밖 학생 없음");
  // 대조: 같은 동작이 제 센터 학생에게는 됨
  for (const act of ["studentGet", "studentScores", "studentClass", "studentAdmission"]) ok200(await U(act, { id: I.Y }), act);
  // 여러 학생의 학부모 연락처: 센터 밖 학생은 줄이 없음(제 센터 학생은 줄이 있음) · 학생 영역이 없으면 막힘
  eq((ok200(await U("studentPhones", { ids: [I.X, I.Y] })).rows as J[]).map((r) => r.id), [I.Y], "연락처는 제 센터만");
  console.log(`  센터 밖 학생: ${seen.join(" · ")}`);
}});

Deno.test({ name: "② 다른 곳 번호 일반 훑기: 실전특강 · 주간 · 모의고사 · 문제은행 · 진단 동작 전부 × 다른 작업공간 번호 → 응답에 안 나오고 쓴 줄 0", ...opts, fn: async () => {
  const F = { course: 900001, cls: 900002, term: 900003, exam: 900004, att: 900005, paper: 900006, question: 900007 };
  const base = { term_id: F.term, course_id: F.course, class_id: F.cls, paper_id: F.paper, question_id: F.question, attempt_id: F.att, assessment_id: F.exam,
    mock_id: F.exam, item_id: F.question, student_id: I.SY, student_ids: [I.SY], ids: [F.question], ver: 1 };
  const targets = A.filter((a) => areasOf(a).some((x) => ["class", "scores_weekly", "scores_mock", "bank", "scores_diag"].includes(x)));
  // 'id' 자리에 넣을 번호: 그 영역 동작의 id 가 가리킬 만한 것만(시간을 줄이려고)
  const IDS: Record<string, number[]> = { class: [F.term, F.course, F.cls], scores_weekly: [F.term, F.course, F.cls], scores_mock: [F.exam, F.att],
    bank: [F.paper, F.question], scores_diag: [F.att, F.exam, F.paper] };
  const bad: string[] = [];
  let n = 0;
  for (const a of targets) {
    const ws = ["weiz", "yonsei"].find((w) => areasOf(a).some((x) => AREAS[w].includes(x)))!;
    for (const id of [...new Set(areasOf(a).flatMap((x) => IDS[x] ?? []))]) {
      const m0 = await mark();
      const r = await call({ action: a.name, token: T.owner, ws, ...base, id });
      n++;
      const w = await wrote(m0);
      if (r.status >= 500) bad.push(`${a.name} id=${id}: 서버 오류`);
      if (JSON.stringify(r.json).includes(MARK)) bad.push(`${a.name} id=${id}: 다른 곳 자료가 응답에 나옴 (${r.status})`);
      if (w.length) bad.push(`${a.name} id=${id}: 씀 ${w.join(",")} (${r.status})`);
    }
  }
  eq(bad, [], "다른 곳 번호로 새거나 쓴 동작");
  console.log(`  동작 ${targets.length}개, ${n}번`);
  // 다른 곳 자료는 그대로
  eq((await sql`select count(*)::int as n from assess.attempts where assessment_id = 900004`)[0].n, 1);
  eq((await sql`select count(*)::int as n from bank.questions where paper_id = 900006`)[0].n, 1);
}});

Deno.test({ name: "③ 다른 과정: 학기는 과정 1, 반 · 학생은 과정 2 → 막힘(쓴 줄 0 · 이름 안 나옴), 같은 몸통에 과정 1 번호면 됨", ...opts, fn: async () => {
  const O = (action: string, b: J) => call({ action, token: T.owner, ws: "weiz", ...b });
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const reads: [string, (k: number) => J][] = [
    ["evalClass", (k) => ({ term_id: I.T1, class_id: k })],
    ["reportData", (k) => ({ term_id: I.T1, class_id: k, k: 1 })], // 리포트 기간이 없어 제 반도 빈 목록 — 새지 않는지만
  ];
  const writes: [string, (s: string) => J][] = [
    ["reportTextSave", (s) => ({ term_id: I.T1, student_id: s, k: 0, body: "가상 총평" })],
    ["followupSave", (s) => ({ term_id: I.T1, student_id: s, on_date: today, kind: "기타", body: "가상 메모" })],
    ["sendSave", (s) => ({ term_id: I.T1, student_id: s, kind: "letter", field: "note", value: "가상 보냄", from: "" })],
    ["reportPlanSave", (s) => ({ term_id: I.T1, student_id: s, k: 1, line: 1, field: "title", value: "가상 계획", from: "" })],
    ["incidentSave", (s) => ({ course_id: I.C1, on_date: today, kind: "학생 생활", level: "urgent", class_id: I.K1, student_id: s, body: "가상 특이사항" })],
  ];
  const m0 = await mark();
  for (const [act, body] of reads) {
    const r = await O(act, body(I.K2));
    // 읽기는 막거나(400/404) 빈 결과(200) — 어느 쪽이든 과정 2 학생이 나오면 안 됨
    ok(r.status === 400 || r.status === 404 || r.status === 200, `${act} 과정 2 반: ${r.status}`);
    ok(!JSON.stringify(r.json).includes("가상수강2"), `${act}: 과정 2 학생 이름 없음 ${JSON.stringify(r.json).slice(0, 300)}`);
    console.log(`  ${act} 학기 1 + 과정 2 반: ${r.status}`);
  }
  for (const [act, body] of writes) {
    const r = await O(act, body(I.S2));
    ok(r.status === 400 || r.status === 404, `${act} 과정 2 학생: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`);
  }
  // 반은 과정 1, 학생은 과정 2(특이사항 — 반과 학생이 따로 오는 동작)
  const ic = await O("incidentSave", { course_id: I.C1, on_date: today, kind: "학생 생활", level: "urgent", class_id: I.K2, student_id: I.S1, body: "가상" });
  ok(ic.status === 400 || ic.status === 404, `incidentSave 과정 2 반: ${ic.status}`);
  eq(await wrote(m0), [], "막힌 요청 뒤 쓴 줄");
  // 대조
  ok(JSON.stringify(ok200(await O("evalClass", { term_id: I.T1, class_id: I.K1 }))).includes(I.S1), "evalClass: 과정 1 학생이 나옴");
  await asReport(sql, I.T1, [0, 1], async () => { for (const [act, body] of writes) ok200(await O(act, body(I.S1)), act); });
}});

Deno.test({ name: "④ 보기 선언 동작이 실제로 쓰는지: 모든 영역 보기 계정이 제 자료 번호로 보기 동작 전부(+ 로그인만 동작) → 보는 사람 표시 말고 쓴 줄 0", ...opts, fn: async () => {
  const em = "ids-viewer@test.kr";
  await login(em);
  const ms = ["weiz", "yonsei"].flatMap((w) => AREAS[w].map((area) => ({ workspace_id: w, area, role: "viewer", center_ids: null })));
  ok200(await call({ action: "userSave", token: T.owner, email: em, name: "가상보기", status: "approved", memberships: ms }));
  T.v = await login(em);
  // 영역마다 'id' 가 가리키는 제 자료
  const ID: Record<string, unknown> = { scores_mock: I.EA, bank: I.P, scores_diag: I.D, students: I.Y };
  const base = { term_id: I.T1, course_id: I.C1, class_id: I.K1, student_id: I.S1, student_ids: [I.S1], paper_id: I.P, attempt_id: I.D, k: 1, ping: true,
    school_year: 2096, round: 1, round_no: 1, on_date: "2096-04-01" };
  // 일부러 쓰는 보기 동작: 보는 사람 표시(같은 시험을 누가 보고 있는지 — 화면이 몇 초마다)
  const ALLOW: Record<string, string[]> = { mockRev: ["assess.viewers"], naesinPing: ["assess.viewers"] };
  const views = A.filter((a) => a.who === "user" || (typeof a.who === "object" && a.who.need === "viewer"));
  const got: string[] = [], bad: string[] = [], miss: string[] = [];
  let ok2 = 0, n = 0;
  for (const a of views) {
    const wss = a.who === "user" ? ["weiz", "yonsei"] : ["weiz", "yonsei"].filter((w) => areasOf(a).some((x) => AREAS[w].includes(x)));
    for (const ws of wss) {
      const id = areasOf(a).map((x) => ID[x]).find((x) => x !== undefined);
      const m0 = await mark();
      const r = await call({ action: a.name, token: T.v, ws, ...base, ...(id !== undefined ? { id } : {}) });
      n++;
      if (r.status === 200) ok2++;
      else miss.push(`${a.name}@${ws}:${r.status}`);
      if (r.status >= 500) bad.push(`${a.name}@${ws}: 서버 오류`);
      const w = await wrote(m0);
      if (!w.length) continue;
      got.push(`${a.name}@${ws}: ${w.join(",")}`);
      if (w.some((t) => !(ALLOW[a.name] ?? []).includes(t))) bad.push(`${a.name}@${ws}: ${w.join(",")} (${r.status})`);
    }
  }
  console.log(`  보기 · 로그인만 동작 ${views.length}개, ${n}번 불러 ${ok2}번 200. 쓴 것: ${got.join(" / ") || "없음"}`);
  console.log(`  200 이 아닌 것(몸통이 모자라 앞에서 멈춤 — 쓰는 곳까지 못 감): ${miss.join(" ")}`);
  eq(bad, [], "보기 권한 동작이 쓴 줄");
  ok(got.some((g) => g.startsWith("mockRev@")), "보는 사람 표시(mockRev)는 실제로 불려 썼어야 함 — 아니면 이 훑기가 동작을 제대로 못 부른 것");
}});

Deno.test({ name: "정리: 연결 닫기", ...opts, fn: async () => { await sql.end(); } });
