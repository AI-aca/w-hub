// 실전특강 수학 반 · 과학 반 따로 두기(0060, 짜임 문서 13절) 서버 시험. 가상 자료(class_world.ts: 과정 2 · 반 8 · 학생 160).
//   지금 반(class_id) = 수학 반 = 대표 반, 과학 반(sci_class_id)은 비면 지금 반을 따른다.
//   ① 꺼진 과정의 응답에는 새 칸이 하나도 없다 ② 켰지만 과학 반이 빈 과정은 새 칸(빈 값)만 빼면 꺼진 때와 글자까지 같다
//   ③ 과학 반이 다른 학생은 과학 과목의 명단 · 분모 · 석차 · 평균 · 낮은 3명 · 경보 · 선생님만 과학 반으로, 과목 없는 값은 수학 반으로 — 옮긴 날 앞뒤
//   ④ 반 옮기기 · 반편성 표 · 되돌리기 · 끄기 막음 · 담당 강사 · 새 학기
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { buildWorld, type World } from "./class_world.ts";
import { fill0052 } from "./fill_0052.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const JWKS_PORT = testPort("WHUB_TEST_JWKS_PORT", 8103);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
Deno.env.set("SUPABASE_DB_URL", DB_URL);
Deno.env.set("WHUB_GOOGLE_JWKS_URL", `http://localhost:${JWKS_PORT}/certs`);
Deno.env.set("WHUB_GOOGLE_ISSUER", TEST_ISSUER);
Deno.env.set("WHUB_GOOGLE_CLIENT_ID", TEST_CLIENT_ID);
Deno.env.set("WHUB_OWNER_EMAILS", "owner@test.kr");
Deno.env.set("WHUB_ALLOWED_ORIGINS", "https://ai-aca.github.io");
const jwks = serveJwks(JWKS_PORT);
const { handle } = await import("../../supabase/functions/api/handler.ts");
const { classFor, membersOf } = await import("../../supabase/functions/api/lib/class_on.ts");
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
async function call(body: J): Promise<{ status: number; json: J }> {
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const login = async (email: string) => (await call({ action: "login", credential: await googleToken({ email, name: email }) })).json.token as string;
const opts = { sanitizeOps: false, sanitizeResources: false };
const T: Record<string, string> = {};
const W = (u: string, action: string, b: J = {}) => call({ action, token: T[u], ws: "weiz", ...b });
const ok200 = (r: { status: number; json: J }) => { eq(r.status, 200, JSON.stringify(r.json).slice(0, 400)); return r.json; };
const O = async (action: string, b: J = {}) => ok200(await W("owner", action, b));
const why = async (p: Promise<{ status: number; json: J }>) => { const r = await p; return [r.status, r.json.code]; };
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const today = day(0);
let w: World;
const I: J = {};
const enr = async (sid: string, course = I.P) => (await sql`select class_id::int as class_id, sci_class_id::int as sci, status, ver::int as ver from class.enrollments where course_id = ${course} and student_id = ${sid}`)[0];
/** 과학 반 이력 [날짜, 옛, 새, 종류] */
const sciRows = async (sid: string, course = I.P) => (await sql`select on_date::text as d, from_class::int as f, to_class::int as t, kind from class.class_moves where course_id = ${course} and student_id = ${sid} and track = '과학' order by on_date, id`).map((m) => [m.d, m.f, m.t, m.kind]);
const move = async (sid: string, b: J, u = "owner", course = I.P) => W(u, "classMove", { course_id: course, student_id: sid, from_ver: (await enr(sid, course)).ver, ...b });
const at = async (course: number) => (await enr(I.a, course));

/** 새로 생긴 칸(13절). 꺼진 과정의 응답에는 하나도 없어야 한다 */
const NEW = ["split_sci", "sci_class_id", "track", "now_sci_class", "next_sci_class", "sci_count", "from_sci", "to_sci", "sci_move"];
const hasNew = (v: unknown): string[] => [...new Set([...JSON.stringify(v).matchAll(/"([a-z_]+)":/g)].map((m) => m[1]).filter((k) => NEW.includes(k)))];
/** 켰지만 과학 반이 빈 과정: 새 칸이 모두 빈 값인지 보고 뺀다 */
function strip(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strip);
  if (!v || typeof v !== "object") return v;
  const o = v as J;
  for (const k of NEW) if (k in o) ok(o[k] === null || o[k] === "" || (k === "split_sci" && o[k] === true) || (k === "sci_count" && o[k] === o.count), `${k} = ${JSON.stringify(o[k])}`);
  return Object.fromEntries(Object.entries(o).filter(([k]) => !NEW.includes(k)).map(([k, x]) => [k, strip(x)]));
}
/** 맡은 반 번호(own)는 차례 없는 묶음이라(lib/class_change.ts teacherScope 의 읽기에 차례가 없음) 차례만 맞춘다 */
const sameOwn = (j: J): J => (Array.isArray(j.own) ? { ...j, own: [...j.own].sort((a, b) => a - b) } : j);
/** 처음 다른 자리와 두 값(글자까지 같으면 빈 글) */
function firstDiff(a: unknown, b: unknown): string {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x === y) return "";
  let i = 0;
  while (x[i] === y[i]) i++;
  return `${x.slice(Math.max(0, i - 40), i + 40)} ≠ ${y.slice(Math.max(0, i - 40), i + 40)}`;
}
/** 화면이 쓰는 조회(과학 반이 닿는 것 모두) */
function reads(): [string, string, J][] {
  const t = w.terms[0], c = I.P, [k1, k2] = w.classes[0], [alg, , , phy, chem] = w.subjects[0], out: [string, string, J][] = [
    ["owner", "classMeta", {}], ["owner", "classTerm", { term_id: t }], ["owner", "weeklyStatus", { term_id: t }], ["owner", "weekStatus", { term_id: t }], ["t1", "weekStatus", { term_id: t, mine: true }],
    ["owner", "rosterList", { course_id: c }], ["t1", "rosterList", { course_id: c, term_id: t }], ["owner", "rosterHistory", { course_id: c }], ["owner", "classLog", { course_id: c }],
    ["owner", "classHistory", { course_id: c, student_id: w.students[3] }], ["owner", "classHistory", { course_id: c, student_id: I.a }], ["owner", "homeroomList", { course_id: c, term_id: t }],
    ["owner", "classBoard", { term_id: t, view: "now", on_date: "2025-07-01" }], ["owner", "classBoard", { term_id: t, view: "next", next_term_id: I.t2 }], ["owner", "nextPreview", { next_term_id: I.t2 }],
    ["owner", "alertsTerm", { term_id: t }], ["t2", "alertsTerm", { term_id: t }], ["owner", "focusData", { term_id: t }], ["t3", "focusData", { term_id: t, k: 1 }],
    ["owner", "homeData", {}], ["t2", "homeData", {}], ["owner", "weeklyBackup", { term_id: t }], ["owner", "evalRounds", { term_id: t }], ["owner", "syllabusList", { term_id: t }], ["owner", "reportSets", { term_id: t }],
    ["owner", "studentGet", { id: I.a }], ["owner", "studentClass", { id: I.a }], ["owner", "mockSheet", { term_id: t, round: 3, class_id: k2 }], ["owner", "evalScores", { term_id: t, round_no: 3 }],
  ];
  for (const k of [k1, k2]) {
    out.push(["owner", "evalClass", { term_id: t, class_id: k, on_date: "2025-07-01" }], ["owner", "reportData", { term_id: t, class_id: k, k: 1 }], ["owner", "reportData", { term_id: t, class_id: k, k: 3 }]);
    for (const view of ["class", "group", "mock"]) out.push(["owner", "evalResult", { term_id: t, view, class_id: k, rank_grp: "", on_date: "2025-07-01" }]);
    for (const s of [alg, phy, chem]) {
      for (const d of ["2025-04-20", "2025-06-01"]) out.push(["owner", "reviewScores", { term_id: t, subject_id: s, class_id: k, on_date: d }]);
      for (const wk of [I.weeks[6], I.weeks[12]]) out.push(["owner", "weekSheet", { term_id: t, class_id: k, subject_id: s, week_id: wk }]);
      for (const item of ["hw", "act_g", "review"]) out.push(["owner", "weekItemGrid", { term_id: t, class_id: k, subject_id: s, item }]);
    }
    for (const s of [w.sessions[0][24], w.sessions[0][25]]) out.push(["t1", "weeklySheet", { session_id: s, class_id: k }]);
  }
  return out;
}
const run = async () => {
  const got: [string, J][] = [];
  for (const [u, a, b] of reads()) {
    const r = await W(u, a, b), key = `${u} ${a} ${JSON.stringify(b)}`;
    eq(r.status, 200, `${key}: ${JSON.stringify(r.json).slice(0, 300)}`);
    got.push([key, r.json]);
  }
  return got;
};
const split = async (on: boolean, course = I.P) => { await sql`update class.courses set split_sci = ${on} where id = ${course}`; };

Deno.test({ name: "준비: 가상 자료 · 주차 · 다음 학기와 예정 · 담당 강사 여섯", ...opts, fn: async () => {
  T.owner = await login("owner@test.kr");
  const emails = Array.from({ length: 6 }, (_, i) => `sci_t${i + 1}@test.kr`);
  for (const e of emails) await login(e);
  w = await buildWorld(sql, emails);
  await fill0052(sql);
  for (const [i, e] of emails.entries()) {
    ok200(await call({ action: "userSave", token: T.owner, email: e, status: "approved", memberships: [
      { workspace_id: "weiz", area: "scores_weekly", role: "editor" }, { workspace_id: "weiz", area: "class", role: "editor" }] }));
    T[`t${i + 1}`] = await login(e);
  }
  [I.P, I.Q] = w.courses; [I.W1, I.W2, I.W3, I.W4] = w.classes[0]; [I.alg, I.geo, , I.phy, I.chem, I.bio] = w.subjects[0];
  I.a = w.students[2]; I.b = w.students[25];
  const t = w.terms[0];
  await sql`insert into class.weeks (term_id, category, no, label) select ${t}, '수학', n, n || '주차' from generate_series(1, 20) n`;
  await sql`update class.sessions s set week_id = k.id from class.weeks k where k.term_id = s.term_id and k.category = '수학' and k.label = s.week_label`;
  I.weeks = (await sql`select id::int as id from class.weeks where term_id = ${t} and category = '수학' order by no`).map((r) => r.id);
  I.t2 = (await sql`insert into class.terms (course_id, name, starts_on, ends_on, sort) values (${I.P}, '2차', ${day(-1)}, ${day(90)}, 2) returning id::int as id`)[0].id;
  await sql`insert into class.next_places (term_id, student_id, class_id, from_term_id) values (${I.t2}, ${w.students[4]}, ${I.W2}, ${t}), (${I.t2}, ${w.students[5]}, ${I.W1}, ${t})`;
}});

Deno.test({ name: "꺼진 과정: 응답에 새 칸이 하나도 없음 · 켰지만 과학 반이 빈 과정: 새 칸(모두 빈 값)만 빼면 꺼진 때와 글자까지 같음", ...opts, fn: async () => {
  const off = await run();
  for (const [k, v] of off) eq(hasNew(v), [], `꺼진 과정인데 새 칸: ${k}`);
  await split(true);
  const on = await run();
  const diff = off.flatMap(([k, v], i) => { const d = firstDiff(strip(sameOwn(on[i][1])), sameOwn(v)); return d ? [`${k} → ${d}`] : []; });
  eq(diff, [], `켰지만 빈 과정의 응답이 달라짐: ${diff.join(" / ")}`);
  ok(on.some(([, v]) => hasNew(v).length), "켜진 과정에는 새 칸이 있음");
}});

Deno.test({ name: "꺼진 과정에 과학 반을 보내면 막음 · 켜기는 설정에서 · 수학 반이 없으면 과학 반도 못 정함", ...opts, fn: async () => {
  const q = w.students[82];
  eq(await why(move(q, { what: "sci", to_class: w.classes[1][1], kind: "기타" }, "owner", I.Q)), [400, "not_split"]);
  eq((await W("owner", "rosterSave", { course_id: I.Q, student_id: q, field: "sci_class_id", value: w.classes[1][1] })).status, 400, "꺼진 과정에는 칸이 없음");
  // 꺼진 과정의 반 옮기기는 전과 같은 응답
  const r = ok200(await move(q, { to_class: w.classes[1][1], kind: "기타" }, "owner", I.Q));
  eq(Object.keys(r).sort(), ["class_id", "move", "ok", "ver"]);
  ok200(await move(q, { kind: "바로잡음" }, "owner", I.Q));
  await O("setupCell", { kind: "course", id: I.Q, field: "split_sci", value: true, from: false });
  eq((await O("classMeta")).courses.find((c: J) => c.id === I.Q).split_sci, true);
  const none = w.students[83];
  ok200(await W("owner", "rosterSave", { course_id: I.Q, student_id: none, field: "class_id", value: null }));
  eq(await why(move(none, { what: "sci", to_class: w.classes[1][1], kind: "기타" }, "owner", I.Q)), [400, "no_math"]);
  eq(await why(W("owner", "rosterSave", { course_id: I.Q, student_id: none, field: "sci_class_id", value: w.classes[1][1] })), [400, "no_math"]);
}});

const students = async (cls: number, sub: number, d: string) => (await O("reviewScores", { term_id: w.terms[0], subject_id: sub, class_id: cls, on_date: d })).rows.filter((r: J) => r.class_id === cls).map((r: J) => r.student.student_id) as string[];
const D = "2025-05-01"; // 과학 반을 옮긴 날
Deno.test({ name: "과학 반만 옮김: 옮긴 날 앞뒤로 과학 과목의 명단만 바뀜 · 수학 과목과 입력 현황 분모", ...opts, fn: async () => {
  const t = w.terms[0], stat = async () => (await O("weeklyStatus", { term_id: t })).rows as J[], before = await stat();
  I.off = await run(); // 옮기기 전(켰지만 빈 상태)
  const r = ok200(await move(I.a, { what: "sci", to_class: I.W2, on_date: D, kind: "기타", note: "가상 과학" }));
  eq([r.class_id, r.sci_class_id, r.move, r.sci_move.from_class, r.sci_move.to_class], [I.W1, I.W2, null, null, I.W2]);
  for (const [d, moved] of [["2025-04-30", false], [D, true], ["2025-06-01", true]] as [string, boolean][]) {
    eq([(await students(I.W1, I.phy, d)).includes(I.a), (await students(I.W2, I.phy, d)).includes(I.a)], [!moved, moved], `물리 ${d}`);
    eq([(await students(I.W1, I.alg, d)).includes(I.a), (await students(I.W2, I.alg, d)).includes(I.a)], [true, false], `대수 ${d}`);
  }
  // 분모: 5-01 뒤의 과학 수업만 W1 하나 줄고 W2 하나 늘어남
  const key = (x: J) => `${x.session_id}|${x.class_id}`, was = new Map(before.map((x) => [key(x), x.total])), s = await sql`select s.id::int as id, s.on_date::text as d, c.class_id::int as k, b.category from class.sessions s join class.session_cells c on c.session_id = s.id join class.subjects b on b.id = c.subject_id where s.term_id = ${t}`;
  const info = new Map(s.map((x) => [`${x.id}|${x.k}`, x])), step: Record<string, number> = {};
  for (const x of await stat()) {
    const c = info.get(key(x))!, d = x.total - (was.get(key(x)) as number), far = c.category === "과학" && (c.d as string) >= D;
    eq(d, far && x.class_id === I.W1 ? -1 : far && x.class_id === I.W2 ? 1 : 0, `${c.d} ${c.category} 반 ${c.k}`);
    if (d) step[String(d)] = (step[String(d)] ?? 0) + 1;
  }
  ok(step["1"] > 5 && step["-1"] > 5, "달라진 칸이 정말 있음");
  // 주간 기록 장 명단
  const cells = s.filter((x) => x.category === "과학" && x.k === I.W2), sub = async (d0: string, d1: string) => {
    const [c] = await sql`select c.subject_id::int as sub, s.week_id::int as wk from class.sessions s join class.session_cells c on c.session_id = s.id join class.subjects b on b.id = c.subject_id where s.term_id = ${t} and c.class_id = ${I.W2} and b.category = '과학' and s.on_date between ${d0} and ${d1} order by s.on_date limit 1`;
    return (await O("weekSheet", { term_id: t, class_id: I.W2, subject_id: c.sub, week_id: c.wk })).rows.find((x: J) => x.student.student_id === I.a || x.student.id === I.a);
  };
  ok(cells.length > 10);
  eq([!!await sub("2025-04-01", "2025-04-30"), !!await sub("2025-05-01", "2025-05-31")], [false, true], "W2 과학 장");
}});

Deno.test({ name: "주간 기록 저장: 과학 칸은 과학 반 장에만 · 막을 때 알려 주는 반도 과학 반 · 과목 조치는 그 과목의 반으로 남음", ...opts, fn: async () => {
  const [s] = await sql`select s.id::int as id, c.subject_id::int as sci, c1.subject_id::int as own from class.sessions s join class.session_cells c on c.session_id = s.id and c.class_id = ${I.W2} join class.session_cells c1 on c1.session_id = s.id and c1.class_id = ${I.W1}
    join class.subjects b on b.id = c.subject_id where s.term_id = ${w.terms[0]} and b.category = '과학' and s.on_date > ${D} order by s.on_date limit 1`;
  const save = (class_id: number) => W("owner", "recordSave", { session_id: s.id, class_id, student_id: I.a, field: "hw", value: "A" });
  const own = (sub: number) => sql`update class.session_cells set subject_id = ${sub} where session_id = ${s.id} and class_id = ${I.W1}`;
  await own(s.sci); // 두 반이 그날 같은 과학 과목을 할 때만 막는다(새 반에 그 수업이 없으면 앞 반 칸에 남은 기록을 고칠 수 있다 — lib/class_follow.ts)
  const bad = await save(I.W1); await own(s.own);
  eq([bad.status, bad.json.code, bad.json.class_id], [400, "not_in_class", I.W2]);
  ok200(await save(I.W2));
  await sql`delete from class.records where session_id = ${s.id} and class_id = ${I.W2} and student_id = ${I.a}`; // 아래 셈 견주기에 남지 않게
  const kls: number[] = [];
  for (const subject_id of [I.phy, I.alg, null]) {
    const r = await O("followupSave", { term_id: w.terms[0], student_id: I.a, subject_id, staff_id: w.staff[0], on_date: "2025-06-02", kind: "기타", body: "가상 과학 반 조치" });
    kls.push((await sql`select class_id::int as k from class.followups where id = ${r.id}`)[0].k);
    await sql`delete from class.followups where id = ${r.id}`;
  }
  eq(kls, [I.W2, I.W1, I.W1], "물리 · 대수 · 담임");
}});

const mean = (L: number[]) => L.reduce((a, b) => a + b, 0) / L.length;
const near = (a: number, b: number, m: string) => ok(Math.abs(a - b) < 1e-9, `${m}: ${a} ≠ ${b}`);
const rank = (all: number[], v: number) => 1 + all.filter((x) => x - v > 1e-9).length;
Deno.test({ name: "평가: 최종 석차 · 반 평균은 수학 반끼리, 과학 과목의 평균 · 석차 · 낮은 3명은 과학 반끼리(손셈 대조)", ...opts, fn: async () => {
  const t = w.terms[0], on_date = "2025-07-01", ev: Record<number, J> = {};
  for (const k of w.classes[0]) ev[k] = await O("evalClass", { term_id: t, class_id: k, on_date });
  const old = (k: number): J => I.off.find(([n]: [string]) => n === `owner evalClass ${JSON.stringify({ term_id: t, class_id: k, on_date })}`)[1];
  // 반 명단은 수학 반 그대로, a 를 뺀 학생의 점수는 그대로
  for (const k of [I.W1, I.W2]) {
    eq(ev[k].rows.map((r: J) => r.student_id).sort(), old(k).rows.map((r: J) => r.student_id).sort(), "명단 = 수학 반");
    for (const r of ev[k].rows) if (r.student_id !== I.a) { const o = old(k).rows.find((x: J) => x.student_id === r.student_id); eq([r.final, r.sub], [o.final, o.sub], "다른 학생의 점수는 그대로"); }
    const fin = ev[k].rows.filter((r: J) => r.final != null && r.nrec).map((r: J) => r.final);
    near(ev[k].st.final, mean(fin), "최종 반 평균 = 수학 반 학생");
  }
  const all = w.classes[0].flatMap((k) => ev[k].rows.map((r: J) => ({ ...r, home: k }))), sciOf = (r: J) => (r.student_id === I.a ? I.W2 : r.home);
  const ra = all.find((r) => r.student_id === I.a)!;
  ok(ra.sub[I.phy] != null, "a 의 물리 점수가 있음");
  for (const k of [I.W1, I.W2]) {
    for (const s of [I.phy, I.chem, I.bio]) near(ev[k].st.sub[s], mean(all.filter((r) => sciOf(r) === k && r.nrec && r.sub[s] != null).map((r) => r.sub[s])), `과학 과목 반 평균 ${k}`);
    for (const s of [I.alg, I.geo]) near(ev[k].st.sub[s], mean(all.filter((r) => r.home === k && r.nrec && r.sub[s] != null).map((r) => r.sub[s])), `수학 과목 반 평균 ${k}`);
  }
  const g = await O("evalResult", { term_id: t, view: "group", class_id: I.W1, rank_grp: "", on_date }), ga = g.rows.find((r: J) => (r.student.student_id ?? r.student.id) === I.a);
  const pool = (s: number, sci: boolean) => all.filter((r) => (sci ? sciOf(r) : r.home) === (sci ? I.W2 : I.W1) && r.nrec && r.sub[s] != null).map((r) => r.sub[s] as number);
  eq(ga.sub[I.phy].rank, rank(pool(I.phy, true), ra.sub[I.phy]), "물리 석차 = 과학 반 W2 끼리");
  eq(ga.sub[I.alg].rank, rank(pool(I.alg, false), ra.sub[I.alg]), "대수 석차 = 수학 반 W1 끼리");
  eq(ga.rank, rank(all.filter((r) => r.home === I.W1 && r.nrec).map((r) => r.final), ra.final), "최종 석차 = 수학 반 W1 끼리");
}});

Deno.test({ name: "평가의 과목: 과학 반에서만 하는 과학 과목은 들고, 그 반의 수학 과목은 들지 않음(수학 반이 다른 학생)", ...opts, fn: async () => {
  const t = w.terms[0], on_date = "2025-07-01", made: number[] = [], subs: number[] = [];
  // W2 에서만 한 번 수업한 과목 둘(과학 · 수학). 기록은 없다 — 듣는 과목이면 0점 항목으로라도 나온다
  for (const [name, category] of [["가상지학", "과학"], ["가상정수", "수학"]]) {
    const id = (await sql`insert into class.subjects (course_id, name, category, sort) values (${I.P}, ${name}, ${category}, 90) returning id::int as id`)[0].id as number; subs.push(id);
    const s = (await sql`insert into class.sessions (term_id, on_date, start_t, end_t, kind, week_label) values (${t}, '2025-06-10', ${`2${subs.length}:00`}, ${`2${subs.length}:50`}, 'class', '') returning id::int as id`)[0].id as number; made.push(s);
    await sql`insert into class.session_cells (session_id, class_id, subject_id) values (${s}, ${I.W2}, ${id})`;
  }
  const [sci, math] = subs, rows = async (k: number) => (await O("evalClass", { term_id: t, class_id: k, on_date })).rows as J[], has = (r: J) => [sci, math].map((x) => x in r.sub);
  const [r1, r2] = [await rows(I.W1), await rows(I.W2)];
  eq(has(r1.find((r) => r.student_id === I.a)!), [true, false], "수학 반 W1 · 과학 반 W2");
  ok(r2.some((r) => has(r).every(Boolean)), "W2 학생은 둘 다"); ok(r1.filter((r) => r.student_id !== I.a).every((r) => !has(r).some(Boolean)), "W1 의 다른 학생은 둘 다 아님");
  await sql`delete from class.session_cells where session_id = any(${made})`; await sql`delete from class.sessions where id = any(${made})`; await sql`delete from class.subjects where id = any(${subs})`;
}});

Deno.test({ name: "과목에서 낮은 3명 · 과목 경보: 과학은 과학 반으로, 최종 낮은 5명은 수학 반으로", ...opts, fn: async () => {
  const t = w.terms[0], S: Record<string, number> = {};
  // a 의 과학 기록을 모두 낮추어 W2 과학에서 낮은 3명에 들게 한다
  await sql`update class.review_scores set score = 0, state = '응시' where student_id = ${I.a} and subject_id = any(${[I.phy, I.chem, I.bio]})`;
  await sql`update class.records r set hw = 'D', act_g = 'C', test = 0 from class.sessions s join class.session_cells c on c.session_id = s.id join class.subjects b on b.id = c.subject_id and b.category = '과학'
            where r.session_id = s.id and r.class_id = c.class_id and r.student_id = ${I.a}`;
  const f = await O("focusData", { term_id: t });
  for (const k of f.classes as J[]) {
    for (const s of k.subjects as J[]) if ((s.items as J[]).some((x) => x.student_id === I.a)) S[`${k.id}|${s.subject_id}`] = 1;
    const mine = (k.focus as J[]).find((x) => x.student_id === I.a);
    if (mine) eq([k.id, mine.sci_class_id], [I.W1, I.W2], "관리 대상(과목 없음)은 수학 반 칸에, 과학 반을 함께");
  }
  const sci = new Set([I.phy, I.chem, I.bio].map(String));
  ok(Object.keys(S).some((x) => sci.has(x.split("|")[1])), `과학 과목에서 낮은 3명에 듦: ${Object.keys(S)}`);
  for (const x of Object.keys(S)) eq(Number(x.split("|")[0]), sci.has(x.split("|")[1]) ? I.W2 : I.W1, `낮은 3명 ${x}`);
  const al = (await O("alertsTerm", { term_id: t })).alerts.filter((x: J) => x.student_id === I.a) as J[];
  ok(al.some((x) => sci.has(String(x.subject_id))), "a 의 과학 경보가 있음");
  for (const x of al) eq(x.class_id, sci.has(String(x.subject_id)) ? I.W2 : I.W1, `경보 ${x.id}`);
}});

Deno.test({ name: "리포트: 과학 과목의 반 평균 · 선생님은 과학 반 것 · 옮기기 전 기간은 그대로 · 다른 학생은 새 칸 없음", ...opts, fn: async () => {
  const t = w.terms[0], rep = async (class_id: number, k: number) => O("reportData", { term_id: t, class_id, k });
  const [w1, w2, early] = [await rep(I.W1, 3), await rep(I.W2, 3), await rep(I.W1, 1)];
  const a = w1.reports.find((r: J) => r.student_id === I.a), z = w1.reports.find((r: J) => r.student_id !== I.a), y = w2.reports[0], bar = (r: J, n: string) => r.bars.find((x: J) => x.name === n)?.avg;
  eq([a.sci_class_id, "sci_class_id" in z, w1.students.find((s: J) => s.student_id === I.a).sci_class_id], [I.W2, false, I.W2]);
  for (const n of ["물리", "화학", "생명"]) if (bar(a, n) != null && bar(y, n) != null) eq(bar(a, n), bar(y, n), `${n} 반 평균 = W2 의 것`);
  eq(bar(a, "대수"), bar(z, "대수"), "대수 반 평균 = W1 의 것");
  ok(bar(z, "물리") !== bar(a, "물리"), "W1 학생의 물리 반 평균은 W1 의 것");
  eq("sci_class_id" in early.reports.find((r: J) => r.student_id === I.a), false, "옮기기 전 기간");
  // 과목 선생님(가상 자료: W1 물리 = 가상강사4 · W2 물리 = 가상강사5, 과목마다 한 명씩 밀림)
  const nth = { 물리: 5, 화학: 6, 생명: 1 } as J, plans = (r: J) => (r.plan as J[]).filter((x) => /^(물리|화학|생명) /.test(x.t));
  ok(plans(a).length > 0, "a 의 실행 계획에 과학 과목이 있음");
  for (const x of plans(a)) { const who = JSON.stringify(x).match(/가상강사\d/g) ?? []; for (const n of who) eq(n, `가상강사${nth[x.t.split(" ")[0]]}`, x.t); ok(who.length, x.t); }
  // 만든 리포트(날짜 범위 · 모의고사만)도 과학 반을 함께 보냄
  const ids = (await sql`select id::int as id from assess.assessments where school_year = 2090 order by round desc limit 3`).map((x) => x.id);
  const made = async (b: J) => { const no = (await O("reportSetSave", { term_id: t, target: "all", class_ids: [], student_ids: [], mock_ids: ids, ...b })).made.no; return await rep(I.W1, no); };
  for (const b of [{ name: "가상 범위", mocks_only: false, from: { term_id: t, on: "2025-06-07" }, to: { term_id: t, on: "2025-07-13" } }, { name: "가상 모의만", mocks_only: true }]) {
    const m = await made(b), of = (L: J[], id: string) => L.find((x) => x.student_id === id)!;
    eq([of(m.students, I.a).sci_class_id, of(m.reports, I.a).sci_class_id, m.students.filter((x: J) => "sci_class_id" in x).length], [I.W2, I.W2, 1], b.name);
    if (!b.mocks_only) { const m2 = await rep(I.W2, m.k); for (const n of ["물리", "화학", "생명"]) if (bar(of(m.reports, I.a), n) != null && bar(m2.reports[0], n) != null) eq(bar(of(m.reports, I.a), n), bar(m2.reports[0], n), `만든 리포트 ${n}`); }
  }
  await sql`delete from class.report_sets`;
}});

Deno.test({ name: "글로 적는 자리: '수학 W1반 · 과학 W2반' · 같은 학생은 그대로 · 반편성 판 · 이력의 구분", ...opts, fn: async () => {
  const both = "수학 W1반 · 과학 W2반";
  eq((await O("studentGet", { id: I.a })).active_classes.map((c: J) => c.class_name), [both]);
  eq((await O("studentGet", { id: w.students[1] })).active_classes.map((c: J) => c.class_name), ["W1반"]);
  eq((await O("studentClass", { id: I.a })).courses.map((c: J) => c.class_name), [both]);
  const stu = (await O("weeklyBackup", { term_id: w.terms[0] })).sheets.flatMap((s: J) => s.rows).filter((r: unknown[]) => r.includes(both));
  ok(stu.length === 1, `엑셀 학생 시트 한 줄: ${stu.length}`);
  const now = async (on_date: string) => (await O("classBoard", { term_id: w.terms[0], view: "now", on_date })).rows.find((r: J) => r.student.id === I.a);
  eq([(await now("2025-04-30")).sci_class_id, (await now(D)).sci_class_id, (await now(D)).class_id], [null, I.W2, I.W1]);
  eq((await now(D)).moves.map((m: J) => [m.track, m.to_class]), [["과학", I.W2]]);
  const h = await O("classHistory", { course_id: I.P, student_id: I.a });
  eq([h.split_sci, h.class_id, h.sci_class_id, h.moves.map((m: J) => m.track)], [true, I.W1, I.W2, ["과학"]]);
  // 안내장을 보낸 날의 과학 반
  for (const [sent, far] of [["2025-04-01", null], ["2025-06-01", I.W2]]) {
    await sql`insert into class.sends (term_id, student_id, kind, k, sent_on) values (${w.terms[0]}, ${I.a}, 'letter', 0, ${sent}) on conflict (term_id, student_id, kind, k) do update set sent_on = excluded.sent_on`;
    eq((await O("syllabusList", { term_id: w.terms[0] })).sends.filter((s: J) => s.student_id === I.a).map((s: J) => [s.sent_on, s.sci_class_id]), [[sent, far]]);
  }
  await sql`delete from class.sends`;
}});

Deno.test({ name: "과학 반을 '수학 반과 같게': 그날부터 수학 반을 따르고 앞 날은 그대로 · 첫 과학 줄 앞 날은 그때의 수학 반", ...opts, fn: async () => {
  const r = ok200(await move(I.a, { what: "sci", to_class: null, on_date: "2025-06-01", kind: "기타" }));
  eq([r.sci_class_id, r.sci_move.to_class], [null, null]);
  const inW2 = async (d: string) => (await students(I.W2, I.phy, d)).includes(I.a);
  eq([await inW2("2025-04-30"), await inW2(D), await inW2("2025-05-31"), await inW2("2025-06-01")], [false, true, true, false]);
  eq((await why(move(I.a, { what: "sci", to_class: I.W1, on_date: "2025-06-02", kind: "기타" }))), [400, "bad_request"], "이미 수학 반과 같음");
  // 3번 학생은 4-05 에 W4 → W1. 과학 반을 6-01 에 W3 으로 → 3월의 과학 반은 그때의 수학 반 W4
  const c = w.students[3];
  ok200(await move(c, { what: "sci", to_class: I.W3, on_date: "2025-06-01", kind: "기타" }));
  const where = async (d: string) => (await Promise.all(w.classes[0].map(async (k) => ((await students(k, I.phy, d)).includes(c) ? k : 0)))).filter(Boolean);
  eq([await where("2025-03-20"), await where("2025-04-20"), await where("2025-06-01")], [[I.W4], [I.W1], [I.W3]]);
}});

Deno.test({ name: "반 옮기기 세 가지: 수학 반만(옛 반을 과학 칸에) · 둘 다(비움) · 안 보내면 따라감 · 같아지면 비움 · 바로잡음은 갈래마다", ...opts, fn: async () => {
  const s = w.students[12], st = async () => { const e = await enr(s); return [e.class_id, e.sci]; };
  let r = ok200(await move(s, { what: "math", to_class: I.W2, kind: "승급", on_date: "2025-05-01" }));
  eq([r.class_id, r.sci_class_id, r.move.to_class, r.sci_move.to_class], [I.W2, I.W1, I.W2, I.W1]); eq(await st(), [I.W2, I.W1]);
  r = ok200(await move(s, { what: "sci", kind: "바로잡음", on_date: "2025-05-02" }));
  eq([r.class_id, r.sci_class_id], [I.W2, null], "과학 줄만 바로잡음 → 수학 반을 따름");
  eq(await why(move(s, { what: "both", kind: "바로잡음" })), [400, "no_fix"]);
  r = ok200(await move(s, { what: "sci", to_class: I.W3, kind: "기타", on_date: "2025-05-10" })); eq(await st(), [I.W2, I.W3]);
  r = ok200(await move(s, { to_class: I.W4, kind: "기타", on_date: "2025-05-11" })); eq([await st(), r.sci_move], [[I.W4, I.W3], null], "안 보냄 + 과학 반에 값이 있음 → 그대로");
  r = ok200(await move(s, { what: "math", to_class: I.W3, kind: "기타", on_date: "2025-05-12" })); eq([await st(), r.sci_move.to_class], [[I.W3, null], null], "수학 반이 과학 반과 같아지면 비움");
  r = ok200(await move(s, { to_class: I.W1, kind: "기타", on_date: "2025-05-13" })); eq([await st(), r.sci_move], [[I.W1, null], null], "안 보냄 + 비어 있음 → 따라감");
  ok200(await move(s, { what: "sci", to_class: I.W2, kind: "기타", on_date: "2025-05-14" }));
  r = ok200(await move(s, { what: "both", to_class: I.W4, kind: "기타", on_date: "2025-05-15" })); eq([await st(), r.sci_move.to_class], [[I.W4, null], null], "둘 다");
  ok200(await move(s, { what: "sci", to_class: I.W2, kind: "기타", on_date: "2025-05-16" }));
  r = ok200(await move(s, { what: "both", to_class: I.W4, kind: "기타", on_date: "2025-05-17" })); eq([await st(), r.move], [[I.W4, null], null], "둘 다인데 수학 반은 이미 그 반");
  const old = ok200(await W("owner", "classMove", { course_id: I.P, student_id: s, what: "sci", to_class: I.W1, kind: "기타", from_ver: 0 }));
  eq([old.conflict, old.sci_class_id], [true, null], "다른 사람이 먼저 고침");
  eq((await move(s, { what: "가", to_class: I.W1, kind: "기타" })).status, 400);
}});

Deno.test({ name: "수학 반만 지난 날짜로: 과학 반을 이미 옮긴 학생도 그 사이 과학 수업은 옛 반 · 비운 동안도 옛 반 · 바로잡으면 옛 반으로 · 바로잡음 짝 사이 날짜로도", ...opts, fn: async () => {
  const where = async (s: string, sub: number, d: string) => (await Promise.all(w.classes[0].map(async (k) => ((await students(k, sub, d)).includes(s) ? k : 0)))).filter(Boolean);
  const pick = async (i: number) => { const s = w.students[i], home = (await enr(s)).class_id as number, [x, y] = w.classes[0].filter((k) => k !== home); return { s, home, x, y }; };
  { // 과학 반을 5-20 에 옮긴 뒤, 수학 반만 5-01 날짜로
    const { s, home, x, y } = await pick(17);
    ok200(await move(s, { what: "sci", to_class: x, kind: "기타", on_date: "2025-05-20" }));
    const r = ok200(await move(s, { what: "math", to_class: y, kind: "승급", on_date: "2025-05-01" }));
    eq([r.class_id, r.sci_class_id, r.sci_move], [y, x, null], "지금 과학 반은 그대로");
    eq([await where(s, I.phy, "2025-04-30"), await where(s, I.phy, "2025-05-10"), await where(s, I.phy, "2025-05-20")], [[home], [home], [x]], "물리");
    eq([await where(s, I.alg, "2025-04-30"), await where(s, I.alg, "2025-05-10")], [[home], [y]], "대수");
    eq(await sciRows(s), [["2025-05-01", null, home, "승급"], ["2025-05-20", home, x, "기타"]]);
    const f = ok200(await move(s, { what: "sci", kind: "바로잡음", on_date: "2025-05-21" }));
    eq([f.sci_class_id, await where(s, I.phy, "2025-05-22")], [home, [home]], "과학 반 옮김을 바로잡으면 옛 반");
  }
  { // 과학 반을 옮겼다가 비우고 다시 옮긴 학생: 비운 동안도 옛 반(안 보내도 과학 반에 값이 있으면 같음)
    const { s, home, x, y } = await pick(18);
    for (const [to_class, on_date] of [[x, "2025-05-05"], [null, "2025-05-10"], [x, "2025-05-20"]]) ok200(await move(s, { what: "sci", to_class, kind: "기타", on_date }));
    ok200(await move(s, { to_class: y, kind: "승급", on_date: "2025-05-01" }));
    const got = []; for (const d of ["2025-04-30", "2025-05-02", "2025-05-06", "2025-05-12", "2025-05-21"]) got.push((await where(s, I.phy, d))[0]);
    eq(got, [home, home, x, home, x]); eq((await enr(s)).sci, x);
  }
  for (const [i, d] of [[19, "2025-05-07"], [21, "2025-05-01"], [22, "2025-05-11"]] as [number, string][]) { // 과학 반 바로잡음(5-05 옮김 · 5-10 바로잡음)의 사이 · 앞 · 뒤 날짜로 수학 반만
    const { s, home, x, y } = await pick(i);
    ok200(await move(s, { what: "sci", to_class: x, kind: "기타", on_date: "2025-05-05" })); ok200(await move(s, { what: "sci", kind: "바로잡음", on_date: "2025-05-10" }));
    const r = ok200(await move(s, { what: "math", to_class: y, kind: "승급", on_date: d }));
    eq([r.sci_class_id, r.sci_move.on_date, await where(s, I.phy, "2025-05-02"), await where(s, I.phy, "2025-05-07"), await where(s, I.phy, "2025-05-12"), await where(s, I.alg, "2025-05-12")], [home, d, [home], [home], [home], [y]], d);
  }
}});

Deno.test({ name: "반편성 표의 과학 반 칸: 저장 · 같은 반은 비움 · 이력 · 바뀐 내역과 되돌리기 · 수학 칸을 비우면 과학도 비움", ...opts, fn: async () => {
  const s = w.students[13], save = (field: string, value: unknown, from?: unknown) => W("owner", "rosterSave", { course_id: I.P, student_id: s, field, value, ...(from === undefined ? {} : { from }) });
  let r = ok200(await save("sci_class_id", I.W2, null)); eq(r.value, I.W2);
  eq(ok200(await save("sci_class_id", I.W3, null)).conflict, true, "내가 본 값이 아님");
  eq(await sciRows(s), [[today, null, I.W2, "기타"]]);
  const lg = (await O("classLog", { course_id: I.P })).rows.find((x: J) => x.student_id === s && x.field === "sci_class_id");
  eq([lg.before_ko, lg.after_ko, lg.can_undo], ["수학 반과 같음", "W2반", true]);
  ok200(await W("owner", "classUndo", { log_id: lg.id }));
  eq((await enr(s)).sci, null, "되돌림"); eq((await sciRows(s)).at(-1), [today, I.W2, null, "기타"]);
  r = ok200(await save("sci_class_id", I.W1, null)); eq(r.value, null, "수학 반과 같은 반은 비움");
  ok200(await save("sci_class_id", I.W3, null));
  r = ok200(await save("class_id", I.W3, I.W1)); eq([r.value, r.sci_class_id], [I.W3, null], "수학 반이 같아져 비워짐");
  ok200(await save("sci_class_id", I.W4, null));
  r = ok200(await save("class_id", null, I.W3)); eq([r.value, r.sci_class_id], [null, null], "수학 반을 비우면 과학 반도");
}});

Deno.test({ name: "담당 강사: 과학 반 옮기기는 지금 과학 반에 내 칸이 있는지로 · 끄기는 과학 반이 다른 학생이 있으면 막음", ...opts, fn: async () => {
  const s = w.students[14], t2 = I.t2;
  // t6 은 2차에 W2 의 물리만 맡는다
  const [{ id: ses }] = await sql`insert into class.sessions (term_id, on_date, start_t, end_t, kind, week_label) values (${t2}, ${day(3)}, '13:00', '16:00', 'class', '') returning id::int as id`;
  await sql`insert into class.session_cells (session_id, class_id, subject_id, staff_id, note) values (${ses}, ${I.W2}, ${I.phy}, ${w.staff[5]}, '')`;
  ok((await move(s, { what: "sci", to_class: I.W2, kind: "기타", term_id: t2 }, "t6")).status >= 400, "남의 반 학생");
  ok200(await move(s, { what: "sci", to_class: I.W2, kind: "기타", on_date: day(-3) }));
  ok200(await move(s, { what: "sci", to_class: I.W3, kind: "기타", term_id: t2 }, "t6"));
  ok((await move(s, { what: "math", to_class: I.W3, kind: "기타", term_id: t2 }, "t6")).status >= 400, "수학 반은 남의 반");
  eq((await enr(s)).sci, I.W3);
  eq(await why(W("owner", "setupCell", { kind: "course", id: I.P, field: "split_sci", value: false, from: true })), [400, "sci_students"]);
  await O("setupCell", { kind: "course", id: I.Q, field: "split_sci", value: false, from: true });
  eq("split_sci" in (await O("classMeta")).courses.find((c: J) => c.id === I.Q), false, "꺼진 과정");
}});

Deno.test({ name: "새 학기: 과학 반 예정 · 인원 · 미리 보기 · 적용(과학만 바뀌는 학생 · 비우는 학생) · 두 번 적용해도 그대로", ...opts, fn: async () => {
  const [p, q] = [w.students[15], w.students[16]], next = { term_id: w.terms[0], next_term_id: I.t2 };
  ok200(await move(q, { what: "sci", to_class: I.W4, kind: "기타", on_date: day(-9) }));
  const g = w.students[17], gone = (await enr(g)).class_id as number, gsci = gone === I.W4 ? I.W3 : I.W4; // 예정을 넣지 않을 학생(과학 반이 다름)
  ok200(await move(g, { what: "sci", to_class: gsci, kind: "기타", on_date: day(-9) }));
  const view = () => O("classBoard", { ...next, view: "next" }), place = async (rows: J[]) => W("owner", "nextPlace", { ...next, rows, from: (await view()).from });
  eq(await why(place([{ student_id: p, class_id: null, sci_class_id: I.W2 }])), [400, "no_math"]);
  ok200(await place([{ student_id: p, class_id: I.W1, sci_class_id: I.W2 }, { student_id: q, class_id: I.W1 }]));
  ok200(await place([{ student_id: p, class_id: I.W1, note: "가상" }])); // 과학 반을 안 보냄 → 저장돼 있던 값 그대로
  const v = await view(), row = (x: string) => v.rows.find((r: J) => r.student.id === x), cnt = (k: number) => { const c = v.target.classes.find((x: J) => x.id === k); return [c.count, c.sci_count]; };
  eq([v.target.split_sci, row(p).next_class, row(p).next_sci_class, row(q).now_sci_class, row(q).next_sci_class], [true, I.W1, I.W2, I.W4, null]);
  eq([cnt(I.W1), cnt(I.W2)], [[3, 2], [1, 2]], "4번 → W2 · 5번 W1 · p 수학 W1 과학 W2 · q W1");
  const P0 = await O("nextPreview", { next_term_id: I.t2, term_id: w.terms[0] }), pv = P0.changes, ch = (x: string) => { const c = pv.find((y: J) => y.student_id === x); return [c.action, c.from_class, c.to_class, c.from_sci, c.to_sci]; };
  eq([ch(p), ch(q), ch(w.students[5])], [["반 바꿈", I.W1, I.W1, null, I.W2], ["반 바꿈", I.W1, I.W1, I.W4, null], ["그대로", I.W1, I.W1, null, null]]);
  // 예정이 없는 학생: 과학 반이 수학 반과 다른 학생에게만 과학 반을 함께 줌
  const un = P0.unplanned.find((y: J) => y.student_id === g); eq([un.what, un.class_id, un.sci_class_id], ["drop", gone, gsci]);
  const E = new Map((await sql`select student_id::text as sid, class_id::int as c, sci_class_id::int as s from class.enrollments where course_id = ${I.P}`).map((e) => [e.sid as string, e]));
  ok(P0.unplanned.length > 1); for (const y of P0.unplanned as J[]) { const e = E.get(y.student_id)!; eq(["sci_class_id" in y, y.sci_class_id ?? null], e.s != null && e.s !== e.c ? [true, e.s] : [false, null], y.name); }
  const r = await O("nextApply", { next_term_id: I.t2 }); eq([r.moved, r.same, r.skipped], [3, 1, []]);
  eq([(await enr(p)).sci, (await enr(q)).sci], [I.W2, null]);
  eq([await sciRows(p), (await sciRows(q)).at(-1)], [[[day(-1), null, I.W2, "새학기"]], [day(-1), I.W4, null, "새학기"]]);
  eq((await O("nextApply", { next_term_id: I.t2 })).moved, 0, "두 번째는 바뀌는 것 없음");
  for (const k of [I.W3, I.W2]) { ok200(await place([{ student_id: p, class_id: I.W1, sci_class_id: k }])); eq([(await O("nextApply", { next_term_id: I.t2 })).moved, (await enr(p)).sci, (await sciRows(p)).at(-1)!.slice(0, 1)], [1, k, [day(-1)]], "과학 반 예정을 고쳐 다시 적용"); }
  // 예정이 없는 학생은 새 학기에서 빠지며 과학 반도 비운다. 뒤늦게 예정을 넣으면 건너뛰지 않고 두 반 모두 들어간다
  eq([(await enr(g)).class_id, (await enr(g)).sci, (await sciRows(g)).at(-1)], [null, null, [day(-1), gsci, null, "새학기"]]);
  ok200(await place([{ student_id: g, class_id: gone, sci_class_id: gsci }])); eq((await O("nextApply", { next_term_id: I.t2 })).moved, 1); eq([(await enr(g)).class_id, (await enr(g)).sci], [gone, gsci]);
  // 과학 반은 그대로인데 수학 반이 바뀌는 학생: 학기 시작 뒤에 과학 반을 옮겼으면 건너뜀(그 사이 과학 수업이 새 수학 반으로 넘어가지 않게)
  const z = w.students[20], home = I.W1; ok200(await move(z, { what: "math", to_class: home, kind: "기타", on_date: today })); const [x, y] = w.classes[0].filter((k) => k !== home);
  ok200(await move(z, { what: "sci", to_class: x, kind: "기타", on_date: today }));
  ok200(await place([{ student_id: z, class_id: y, sci_class_id: x }]));
  const c = (await O("nextPreview", { next_term_id: I.t2 })).changes.find((k: J) => k.student_id === z); eq([c.action, /과학 반을 옮긴/.test(c.why)], ["건너뜀", true]);
}});

Deno.test({ name: "새 학기: 학기 시작 뒤 수학 반을 옮긴 학생에게 지금 반 그대로 과학 반만 · 휴회만 예정한 것을 적용해도 옮기기 전 날의 반은 그대로", ...opts, fn: async () => {
  const next = { term_id: w.terms[0], next_term_id: I.t2 };
  for (const [n, plan] of [[18, { sci_class_id: I.W4 }], [19, { paused: true }], [21, { class_id: null, paused: true }], [22, {}]] as [number, J][]) {
    const x = w.students[n], c = I.W1 as number, to = I.W2 as number, sci = "sci_class_id" in plan;
    await sql`delete from class.class_moves where course_id = ${I.P} and student_id = ${x}`; await sql`update class.enrollments set class_id = ${c}, sci_class_id = null, status = 'active' where course_id = ${I.P} and student_id = ${x}`; // 앞 시험에서 새 학기에 빠진 학생을 처음대로
    ok200(await move(x, { what: "both", to_class: to, kind: "승급", on_date: today }));
    const rows = async () => (await sql`select on_date::text as d, kind from class.class_moves where course_id = ${I.P} and student_id = ${x} and track is null order by on_date, id`).map((m) => [m.d, m.kind]);
    const on = async (d: string) => (await O("classBoard", { term_id: w.terms[0], view: "now", on_date: d })).rows.find((r: J) => r.student.id === x).class_id, was = await rows();
    ok200(await W("owner", "nextPlace", { ...next, rows: [{ student_id: x, class_id: to, ...plan }], from: (await O("classBoard", { ...next, view: "next" })).from }));
    eq(await on(day(-1)), c);
    const r = await O("nextApply", { next_term_id: I.t2 }), e = await enr(x);
    eq([n, await on(day(-1)), await on(today), e.class_id, e.sci, e.status], [n, c, to, to, sci ? I.W4 : null, plan.paused ? "paused" : "active"]);
    eq((await rows()).filter((m) => m[1] !== "휴회"), was, "수학 반 이력에 줄이 더 생기지 않음");
    eq([r.moved, r.paused], [sci ? 1 : 0, plan.paused ? 1 : 0]);
  }
}});

Deno.test({ name: "과학 반을 바로잡은 뒤: '둘 다'를 지난 날짜로 옮기면 과학 반도 그날부터 · 새 학기 적용이 건너뛰지 않음 · 과학 반을 그 뒤에 옮긴 학생의 '둘 다'는 막음", ...opts, fn: async () => {
  const x = w.students[23]; await sql`delete from class.class_moves where course_id = ${I.P} and student_id = ${x}`; await sql`update class.enrollments set class_id = ${I.W1}, sci_class_id = null, status = 'active' where course_id = ${I.P} and student_id = ${x}`;
  const next = { term_id: w.terms[0], next_term_id: I.t2 }, sciOf = async (d: string) => { const m = (await membersOf(sql as never, I.P)).get(x)!; return classFor(m, d, true); };
  ok200(await move(x, { what: "sci", to_class: I.W4, kind: "기타", on_date: day(-20) })); ok200(await move(x, { what: "sci", kind: "바로잡음", on_date: today }));
  ok200(await W("owner", "nextPlace", { ...next, rows: [{ student_id: x, class_id: I.W1, sci_class_id: I.W3 }], from: (await O("classBoard", { ...next, view: "next" })).from }));
  const c = (await O("nextPreview", { next_term_id: I.t2 })).changes.find((k: J) => k.student_id === x); eq([c.action, c.why], ["반 바꿈", ""]);
  ok200(await move(x, { what: "both", to_class: I.W2, kind: "승급", on_date: day(-15) })); eq([await sciOf(day(-16)), await sciOf(day(-15)), await sciOf(today)], [I.W1, I.W2, I.W2]);
  ok200(await move(x, { what: "sci", to_class: I.W4, kind: "기타", on_date: day(-10) })); ok200(await move(x, { what: "sci", kind: "바로잡음", on_date: today })); ok200(await move(x, { what: "sci", to_class: I.W3, kind: "기타", on_date: day(-8) }));
  eq(await why(move(x, { what: "both", to_class: I.W1, kind: "승급", on_date: day(-9) })), [400, "move_order"]);
  ok200(await move(x, { what: "both", to_class: I.W1, kind: "승급", on_date: day(-6) })); eq([await sciOf(day(-7)), await sciOf(day(-6)), await sciOf(today), (await enr(x)).sci], [I.W3, I.W1, I.W1, null]);
  // 수학 반만 오늘부터 그 반인 학생을 지난 날짜로 그 반에(둘 다 · 과학만): 그 사이 수학 반은 옛 반이라 '그날부터 이 반'이 되지 않는다 → 막음(전에는 됨이라고 답하고 사이 날이 옛 반으로 남았다)
  ok200(await move(x, { what: "sci", to_class: I.W3, kind: "기타", on_date: day(-5) })); ok200(await move(x, { what: "math", to_class: I.W2, kind: "승급", on_date: today }));
  for (const what of ["both", "sci"]) eq(await why(move(x, { what, to_class: I.W2, kind: "기타", on_date: day(-3) })), [400, "move_order"], what);
  eq((await enr(x)).sci, I.W3); ok200(await move(x, { what: "both", to_class: I.W2, kind: "기타", on_date: today })); eq([await sciOf(day(-1)), await sciOf(today), (await enr(x)).sci], [I.W3, I.W2, null]);
}});

Deno.test({ name: "한 번 바로잡은 뒤 지난 날짜로 다시 잘못 옮겨도 [바로잡기]가 됨 · 그 앞 이동도 이어서 바로잡음(수학 반 · 과학 반)", ...opts, fn: async () => {
  const x = w.students[23], M = async (d: string, sci: boolean) => { const m = (await membersOf(sql as never, I.P)).get(x)!; return classFor(m, d, sci); };
  for (const what of ["math", "sci"]) {
    const sci = what === "sci", go = (to: number | null, d: string) => move(x, { what: sci ? "sci" : "both", kind: "기타", to_class: to, on_date: d }), fix = () => move(x, { what: sci ? "sci" : "math", kind: "바로잡음", on_date: today });
    await sql`delete from class.class_moves where course_id = ${I.P} and student_id = ${x}`; await sql`update class.enrollments set class_id = ${I.W1}, sci_class_id = null, status = 'active' where course_id = ${I.P} and student_id = ${x}`;
    ok200(await go(I.W2, day(-20))); ok200(await go(I.W3, day(-12))); ok200(await fix()); eq(await M(day(-5), sci), I.W2);
    ok200(await go(I.W4, day(-8))); eq([await M(day(-9), sci), await M(day(-8), sci)], [I.W2, I.W4]);
    ok200(await fix()); eq([await M(day(-8), sci), await M(today, sci)], [I.W2, I.W2]);
    ok200(await fix()); eq([await M(day(-20), sci), await M(today, sci)], [I.W1, I.W1]);
    eq(await why(fix()), [400, "no_fix"]);
  }
}});

Deno.test({ name: "수학 반을 과학 반과 같은 반으로 잘못 옮긴 뒤 바로잡으면 비웠던 과학 반도 돌아옴 · 수학 반만 옮긴 뒤 바로잡으면 과학 반은 수학 반을 따름", ...opts, fn: async () => {
  const x = w.students[23], M = async (d: string) => { const m = (await membersOf(sql as never, I.P)).get(x)!; return [classFor(m, d, false), classFor(m, d, true)]; }, fix = (what: string) => move(x, { what, kind: "바로잡음", on_date: today });
  await sql`delete from class.class_moves where course_id = ${I.P} and student_id = ${x}`; await sql`update class.enrollments set class_id = ${I.W1}, sci_class_id = null, status = 'active' where course_id = ${I.P} and student_id = ${x}`;
  ok200(await move(x, { what: "sci", to_class: I.W3, kind: "기타", on_date: day(-20) })); ok200(await move(x, { what: "math", to_class: I.W3, kind: "기타", on_date: day(-12) })); eq([await M(today), (await enr(x)).sci], [[I.W3, I.W3], null]);
  const r = ok200(await fix("math")); eq([r.sci_class_id, r.sci_move.kind, (await enr(x)).sci], [I.W3, "바로잡음", I.W3]); eq([await M(day(-10)), await M(today)], [[I.W1, I.W3], [I.W1, I.W3]]);
  ok200(await fix("sci")); eq([await M(day(-10)), (await enr(x)).sci], [[I.W1, I.W1], null]);
  ok200(await move(x, { what: "math", to_class: I.W2, kind: "기타", on_date: day(-8) })); ok200(await fix("math")); eq([await M(day(-5)), await M(today), (await enr(x)).sci], [[I.W1, I.W1], [I.W1, I.W1], null]);
  eq((await sql`select kind from class.class_moves where course_id = ${I.P} and student_id = ${x} and track is not null order by id desc limit 1`)[0].kind, "바로잡음", "붙들어 둔 줄도 없던 것으로(오늘 날짜로 비우지 않음)");
}});

Deno.test({ name: "정리", ...opts, fn: async () => { void at; await sql.end(); await jwks.shutdown(); } });
