// 다음 학기 반 예정 · 학생 담임을 더하는 문장(tools/migrate/sql/next_term_put.sql)이 화면 저장과 같은 줄을 만드는가(가상 자료).
//   같은 학생이 다니는 과정 셋: 화면 = 액션으로 저장 · 문장 = 틀로 넣음 · 되돌림 = 틀로 넣고 되돌리기. 시작하기 전 상태는 셋이 같다(42명은 반 예정이 이미 있고, 새 학생 한 명은 과정에 없음).
import "../local/guard_first.ts";
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { watch } from "./race.ts";
import { testPort } from "../local/ports.mjs";

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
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
  const res = await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
}
const opts = { sanitizeOps: false, sanitizeResources: false };
let token = "";
const W = async (action: string, b: J = {}): Promise<J> => { const r = await call({ action, token, ws: "weiz", ...b }); eq(r.status, 200, `${action} ${JSON.stringify(r.json)}`); return r.json; };
const day = (n: number) => new Date(Date.now() + 9 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const uid = (i: number) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, stf = (i: number) => `00000000-0000-4000-9000-${String(i + 1).padStart(12, "0")}`;

/** 학생 0~41 = 반 예정 있음, 42~47 = 예정 없음(2차를 안 듣는 학생), 48 = 새 학생. 담임 = 0~41 과 48 */
const NEW = uid(48), HOME = [...Array(42).keys(), 48].map((i) => [uid(i), stf(i % 8)] as const);
interface C { id: number; t1: number; t2: number; cls: number[]; week: number; sub: number }
const K: Record<"화면" | "문장" | "되돌림", C> = {} as never;
const names = new Map<number, string>();

/** 값 목록 자리에 시험 값을 넣은 틀 */
const text = Deno.readTextFileSync(new URL("../../tools/migrate/sql/next_term_put.sql", import.meta.url));
const filled = (term: number, cls: (readonly [string, string])[], home: (readonly [string, string])[], n = [cls.length, home.length]) => {
  const at = text.indexOf("-- [값 시작]"), end = text.indexOf("-- [값 끝]");
  ok(at > 0 && end > at, "값 자리 표시가 있다");
  const v = (L: (readonly [string, string])[]) => L.map(([a, b]) => `('${a}', '${b}')`).join(", ");
  return `${text.slice(0, at)}insert into _put values (${term}, ${n[0]}, ${n[1]});${cls.length ? `insert into _cls values ${v(cls)};` : ""}${home.length ? `insert into _home values ${v(home)};` : ""}${text.slice(end)}`;
};
const put = async (...a: Parameters<typeof filled>): Promise<unknown[][]> => {
  const r = await sql.unsafe(filled(...a)).simple() as unknown as J[][];
  return r.find((x) => x.length && "무엇" in x[0])!.map((x) => [x.무엇, Number(x.더함), Number(x.건너뜀), Number(x.값이_다름), Number(x.넣은_뒤_전체)]);
};
/** 맨 아래 주석으로 적어 둔 되돌리기 문장 */
const undo = text.split("-- 되돌리기")[1].split("\n").slice(1).map((l) => l.replace(/^--\s{3}/, "")).join("\n");

/** 그 과정의 줄 전부. 과정마다 다른 번호는 이름으로 바꾸고, 사람 · 때는 뺀다 */
async function rows(c: C, o: { ver?: boolean } = {}): Promise<J> {
  const nm = (v: unknown) => (v == null ? null : names.get(Number(v)) ?? v), tm = (v: unknown) => (Number(v) === c.t1 ? "1차" : Number(v) === c.t2 ? "2차" : v);
  const all: J = {
    등록: await sql`select student_id::text as s, class_id::int as class_id, sci_class_id, scores, note, status, prev_class, homeroom_staff_id::text as home, ver from class.enrollments where course_id = ${c.id} order by 1`,
    예정: await sql`select term_id::int as term_id, student_id::text as s, class_id::int as class_id, sci_class_id, paused, from_term_id::int as from_term_id, note, applied_at is not null as applied, ver from class.next_places where term_id = any(${[c.t1, c.t2]}) order by 2`,
    담임: await sql`select term_id::int as term_id, student_id::text as s, staff_id::text as home from class.term_student_homerooms where term_id = any(${[c.t1, c.t2]}) order by 2`,
    반담임: await sql`select term_id from class.term_class_homerooms where term_id = any(${[c.t1, c.t2]})`,
    이력: await sql`select student_id::text as s, on_date::text as d, from_class::int as from_class, to_class::int as to_class, kind, note, track from class.class_moves where course_id = ${c.id} order by 1, 2, id`,
    내역: await sql`select workspace_id, term_id::int as term_id, target, kind, field, student_id::text as s, session_id, class_id, subject_id, ref_id, before, after, row_new, label from class.change_log where course_id = ${c.id} and target = 'roster' order by student_id, id`,
    감사: await sql`select workspace_id, area, action, detail from core.audit_log where area = 'class' and (detail->>'course_id' = ${String(c.id)} or detail->>'term' = any(${[c.t1, c.t2].map(String)})) and action <> '실전특강 설정' order by coalesce(detail->>'student_id', ''), id`,
  };
  const fix = (v: unknown, k = ""): unknown => Array.isArray(v) ? v.map((x) => fix(x)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, a === "before" || a === "after" ? cell(b) : fix(b, a)]))
    : k === "class_id" || k === "from_class" || k === "to_class" ? nm(v) : k === "term_id" || k === "term" || k === "from_term" || k === "from_term_id" ? tm(v) : k === "course_id" ? "과정" : k === "ver" && o.ver === false ? 0 : v;
  const cell = (v: unknown) => (v && typeof v === "object" && "id" in v ? { id: typeof v.id === "number" ? nm(v.id) : v.id, name: (v as J).name } : v === "가상 " + key(c) ? "과정" : v);
  return JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, fix([...v as J[]])]))).replaceAll(`가상 ${key(c)}`, "과정"));
}
const key = (c: C) => Object.entries(K).find(([, x]) => x.id === c.id)![0];
/** 1차 화면들이 받는 답(과정마다 다른 번호는 이름으로, 줄 판과 때는 뺌) */
async function views(c: C): Promise<J> {
  const t = { term_id: c.t1 };
  const out: J = {
    "지금 반": await W("rosterList", { course_id: c.id, ...t }), "지금 반 석차": await W("classBoard", { ...t, view: "now" }), "주간 기록 칸": await W("weekSheet", { ...t, week_id: c.week, subject_id: c.sub, class_id: c.cls[2] }),
    "안 쓴 곳": await W("weekStatus", t), "관리 대상": await W("focusData", t), 경보: await W("alertsTerm", t), 담임: await W("homeroomList", { course_id: c.id, ...t }),
    홈: await W("homeData"), "홈 지금 바로 할 일": await W("homeWeekly"),
  };
  for (const [i, k] of c.cls.entries()) out[`평가 W${i + 1}반`] = await W("evalClass", { ...t, class_id: k });
  return out;
}
/** 두 답에서 다른 자리 이름(배열은 길이와 학생 번호만) */
function diff(a: unknown, b: unknown, at = ""): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (Array.isArray(a) && Array.isArray(b)) return a.length !== b.length ? [`${at}: ${a.length}줄 → ${b.length}줄`] : a.flatMap((x, i) => diff(x, b[i], `${at}[${i}]`));
  if (a && b && typeof a === "object" && typeof b === "object") return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diff((a as J)[k], (b as J)[k], at ? `${at}.${k}` : k));
  return [`${at}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
}

Deno.test({ name: "준비: 같은 학생이 다니는 과정 셋 · 1차에 기록과 점수 · 42명 반 예정은 화면으로 저장", ...opts, fn: async () => {
  token = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "가상 원장" }) })).json.token;
  for (const a of ["class", "scores_weekly"]) await sql`update core.workspace_areas set ready = true where workspace_id = 'weiz' and area = ${a}`;
  const [{ id: center }] = await sql`select id::int as id from org.centers where workspace_id = 'weiz' order by id limit 1`;
  await sql`insert into org.staff ${sql([...Array(8).keys()].map((i) => ({ id: stf(i), workspace_id: "weiz", name: `가상강사${i + 1}`, center_id: center })))}`;
  await sql`insert into people.students ${sql([...Array(49).keys()].map((i) => ({ id: uid(i), workspace_id: "weiz", name: `가상학생${String(i + 1).padStart(2, "0")}`, name_no: 0, center_id: center, school_name: "가상중", entry_year: 2024 })))}`;
  for (const n of ["화면", "문장", "되돌림"] as const) {
    await W("classSetup", { kind: "course", name: `가상 ${n}` });
    const id = (await W("classMeta")).courses.find((x: J) => x.name === `가상 ${n}`).id;
    for (const [name, s, e] of [["1차", day(-100), day(2)], ["2차", day(3), day(150)]]) await W("classSetup", { kind: "term", course_id: id, name, starts_on: s, ends_on: e });
    await W("classSetup", { kind: "subject", course_id: id, name: "대수", category: "수학" });
    for (const k of ["W1반", "W2반", "W3반"]) await W("classSetup", { kind: "class", course_id: id, name: k });
    const m = await W("classMeta"), of = (L: J[], name: string) => L.find((x) => x.course_id === id && x.name === name)!.id as number;
    const cls = ["W1반", "W2반", "W3반"].map((k) => of(m.classes, k)), t1 = of(m.terms, "1차"), sub = of(m.subjects, "대수");
    cls.forEach((c, i) => names.set(c, `W${i + 1}반`));
    await W("rosterAdd", { course_id: id, student_ids: [...Array(48).keys()].map(uid) });
    for (let i = 0; i < 48; i++) await W("rosterSave", { course_id: id, student_id: uid(i), field: "class_id", value: cls[i % 3] });
    for (let i = 0; i < 48; i++) await W("rosterSave", { course_id: id, student_id: uid(i), field: "alg", value: 50 + i }); // 점수 칸이 있는 줄
    await W("sessionSave", { term_id: t1, on_date: day(-10), start_t: "10:00", end_t: "12:00", week_label: "1주차", cells: cls.map((c) => ({ class_id: c, subject_id: sub, staff_id: stf(0) })) });
    const [{ id: session, week }] = await sql`select id::int as id, week_id::int as week from class.sessions where term_id = ${t1}`;
    await sql`insert into class.records ${sql([...Array(40).keys()].map((i) => ({ session_id: session, class_id: cls[i % 3], student_id: uid(i), att: i % 7 ? "출석" : "결석", hw: "A", test: 60 + i })))}`;
    K[n] = { id, t1, t2: of(m.terms, "2차"), cls, week, sub };
    // 담임 이어받기 세 갈래: 과정에 적힌 담임(0번은 이번에 넣을 분과 같음 · 1번은 다름) · 앞 학기에 적은 담임(2번은 같음 · 3번은 다름)
    await sql`update class.enrollments set homeroom_staff_id = ${stf(0)} where course_id = ${id} and student_id in (${uid(0)}, ${uid(1)}, ${uid(3)})`;
    await sql`insert into class.term_student_homerooms (term_id, student_id, staff_id) values (${t1}, ${uid(2)}, ${stf(2)}), (${t1}, ${uid(3)}, ${stf(5)}), (${t1}, ${uid(4)}, null)`;
    const from = (await W("classBoard", { term_id: t1, view: "next", next_term_id: K[n].t2 })).from;
    const r = await W("nextPlace", { term_id: t1, next_term_id: K[n].t2, from, rows: [...Array(42).keys()].map((i) => ({ student_id: uid(i), class_id: cls[(i + 1) % 3] })) });
    eq(r.saved, 42);
  }
  await sql`update class.change_log set at = at - interval '90 days'`; // 1차 학생은 1차 때 등록한 것으로(오늘 등록한 학생은 새 학기에서 빼지 않는다)
  eq(await rows(K.문장), await rows(K.화면), "시작하기 전에는 같다");
}});

Deno.test({ name: "되돌리기: 틀이 더한 줄만 지워 넣기 전과 같다(등록 줄 판만 오름)", ...opts, fn: async () => {
  const c = K.되돌림, was = await rows(c, { ver: false });
  eq(await put(c.t2, [[NEW, "W3반"]], [...HOME]), [["과정 등록", 1, 0, 0, 49], ["반 예정", 1, 0, 0, 43], ["학생 담임", 43, 0, 0, 43]]);
  await sql.unsafe(undo).simple();
  const now = await rows(c, { ver: false });
  for (const k of ["등록", "예정", "담임", "이력"]) eq(now[k], was[k], k);
}});

let seen: string[] = [];
Deno.test({ name: "화면 길: 학생 넣기 → 임시 저장 → 담임 43명. 등록 줄이 없으면 임시 저장도 담임 저장도 받지 않는다", ...opts, fn: async () => {
  const c = K.화면, board = async () => await W("classBoard", { term_id: c.t1, view: "next", next_term_id: c.t2 });
  const place = async () => await call({ action: "nextPlace", token, ws: "weiz", term_id: c.t1, next_term_id: c.t2, from: (await board()).from, rows: [{ student_id: NEW, class_id: c.cls[2] }] });
  eq((await place()).json.error, "이번 학기 과정의 수강생이 아닌 학생이 있습니다.");
  eq((await call({ action: "rosterSave", token, ws: "weiz", course_id: c.id, term_id: c.t2, student_id: NEW, field: "homeroom_staff_id", value: stf(0) })).status, 404);
  const before = await views(c);
  await W("rosterAdd", { course_id: c.id, student_ids: [NEW], term_id: c.t1 });
  seen = diff(before, await views(c));
  eq((await board()).rows.filter((r: J) => r.student.id === NEW).map((r: J) => [r.now_class, r.next_class]), [[null, null]], "새 학기 반 표에 보인다");
  eq((await place()).json.saved, 1);
  for (const [s, h] of HOME) await W("rosterSave", { course_id: c.id, term_id: c.t2, student_id: s, field: "homeroom_staff_id", value: h });
}});

Deno.test({ name: "틀 한 번 = 화면 길과 줄마다 같다(등록 · 반 예정 · 담임 · 반 이력 · 바뀐 내역 · 감사 기록)", ...opts, fn: async () => {
  const c = K.문장, before = await views(c);
  eq(await put(c.t2, [[NEW, "W3반"]], [...HOME]), [["과정 등록", 1, 0, 0, 49], ["반 예정", 1, 0, 0, 43], ["학생 담임", 43, 0, 0, 43]]);
  const a = await rows(K.화면), b = await rows(c);
  for (const k of Object.keys(a)) eq(b[k], a[k], k);
  eq([b.담임.filter((x: J) => x.term_id === "2차").length, b.예정.length, b.반담임.length], [43, 43, 0]);
  // [적용] 전의 1차 화면: 학생 명단에 '반 없음'으로 한 줄 늘 뿐, 반 인원 · 석차 · 평가 · 관리 대상 · 안 쓴 곳 · 홈은 그대로다. 화면의 [+ 학생 넣기]와 같다
  eq(diff(before, await views(c)), seen);
  eq(seen, ["지금 반.rows: 48줄 → 49줄", `지금 반.schools.${NEW}: undefined → "가상중"`, "지금 반 석차.rows: 48줄 → 49줄", "담임.students: 48줄 → 49줄"]);
}});

Deno.test({ name: "한 번 더 돌려도 늘거나 바뀌지 않는다 · 값이 다른 줄은 건드리지 않고 수로 알린다", ...opts, fn: async () => {
  const c = K.문장, snap = async () => JSON.stringify([await sql`select * from class.enrollments where course_id = ${c.id} order by student_id`, await sql`select * from class.next_places where term_id = ${c.t2} order by student_id`,
    await sql`select * from class.term_student_homerooms where term_id = ${c.t2} order by student_id`, await sql`select count(*) from class.change_log`, await sql`select count(*) from core.audit_log`]);
  const was = await snap();
  eq(await put(c.t2, [[NEW, "W3반"]], [...HOME]), [["과정 등록", 0, 1, 0, 49], ["반 예정", 0, 1, 0, 43], ["학생 담임", 0, 43, 0, 43]]);
  eq(await snap(), was);
  eq(await put(c.t2, [[NEW, "W1반"]], HOME.map(([s], i) => [s, i === 0 ? stf(7) : HOME[i][1]] as const)), [["과정 등록", 0, 1, 0, 49], ["반 예정", 0, 1, 1, 43], ["학생 담임", 0, 43, 1, 43]]);
  eq(await snap(), was);
}});

Deno.test({ name: "맞지 않는 목록은 까닭을 알리고 아무것도 넣지 않는다", ...opts, fn: async () => {
  const c = K.되돌림, was = await rows(c), H = [...HOME];
  const bad: [RegExp, Parameters<typeof filled>][] = [
    [/다음 학기를 찾지 못했습니다/, [999999, [[NEW, "W3반"]], H]],
    [/줄 수가 적어 둔 수와 다릅니다/, [c.t2, [[NEW, "W3반"]], H.slice(1), [1, 43]]],
    [/한 학생이 두 줄에/, [c.t2, [[NEW, "W3반"]], [...H.slice(1), H[1]]]],
    [/이번 학기가 하나가 아닙니다/, [c.t1, [[NEW, "W3반"]], H]],
    [/보관한 학생이 1명/, [c.t2, [[uid(900), "W3반"]], H.slice(0, 42)]],
    [/반 이름을 찾지 못한 줄이 1줄/, [c.t2, [[NEW, "W9반"]], H]],
    [/없는 선생님이 적힌 줄이 1줄/, [c.t2, [[NEW, "W3반"]], [...H.slice(1), [uid(0), stf(99)]]]],
    [/반 예정이 없는 학생이 1명/, [c.t2, [[NEW, "W3반"]], [...H, [uid(45), stf(0)]]]],
  ];
  for (const [why, a] of bad) { await rejects(() => put(...a), why); await sql`rollback`.catch(() => {}); eq(await rows(c), was, String(why)); }
  await sql`update class.enrollments set status = 'left' where course_id = ${c.id} and student_id = ${uid(5)}`;
  await rejects(() => put(c.t2, [[NEW, "W3반"]], H), /그만둔 학생이 1명/); await sql`rollback`;
  await sql`update class.enrollments set status = 'active' where course_id = ${c.id} and student_id = ${uid(5)}`;
  eq(await rows(c), was);
}});

Deno.test({ name: "[새 학기에 넣기] 적용: 43명과 담임 43명이 남고, 새 학생은 2차에만 나온다. 화면 길과 줄마다 같다", ...opts, fn: async () => {
  for (const c of [K.화면, K.문장]) {
    await sql`update class.terms set ends_on = ${day(-2)} where id = ${c.t1}`;
    await sql`update class.terms set starts_on = ${day(-1)} where id = ${c.t2}`;
    const p = await W("nextPreview", { next_term_id: c.t2, term_id: c.t1 });
    eq(p.changes.filter((x: J) => x.student_id === NEW).map((x: J) => [x.action, x.from_class, x.to_class]), [["반 바꿈", null, c.cls[2]]]);
    const r = await W("nextApply", { next_term_id: c.t2, term_id: c.t1, seen: p.print });
    eq([r.made, r.moved, r.dropped, r.skipped], [0, 43, 6, []]);
    const kids = (await W("homeroomList", { course_id: c.id, term_id: c.t2 })).students as J[];
    eq(kids.map((k) => [k.student_id, k.homeroom_staff_id, k.home_inh]).sort(), HOME.map(([s, h]) => [s, h, false]).sort(), "담임 43명");
    const at = async (on_date: string) => ((await W("classBoard", { term_id: c.t2, view: "now", on_date })).rows as J[]).find((x) => x.student.id === NEW)!.class_id;
    eq([await at(day(-1)), await at(day(-2)), await at(day(-10))], [c.cls[2], null, null], "2차 첫날부터 W3반, 1차에는 반이 없다");
    const sheet = await W("weekSheet", { term_id: c.t1, week_id: c.week, subject_id: c.sub, class_id: c.cls[2] });
    ok(sheet.rows.length > 0 && !JSON.stringify(sheet).includes(NEW), "1차 주간 기록 W3반에 없음");
    for (const k of c.cls) ok(!JSON.stringify(await W("evalClass", { term_id: c.t1, class_id: k, on_date: day(-2) })).includes(NEW), "1차 마지막 날 기준의 1차 평가에 없음");
  }
  const a = await rows(K.화면), b = await rows(K.문장);
  for (const k of Object.keys(a)) eq(b[k], a[k], k);
}});

Deno.test({ name: "끝", ...opts, fn: async () => { await sql.end(); await jwks.shutdown(); } });
