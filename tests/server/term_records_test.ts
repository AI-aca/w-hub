// 학기 기록 읽기(weekly/dashboard.ts termRows, lib/term_records.ts)가 과목 잇기와 차례 맞추기를 서버 코드로 옮긴 뒤에도 값이 같은지 본다. 모두 가상 자료.
//   앞 꼴(DB 가 수업 칸을 잇고 줄을 세우던 질의)을 여기 그대로 두고 ① 기록 줄을 차례까지 ② 그 기록으로 센 반 평가 · 석차, 경보, 관리 대상을 ③ 홈의 세 숫자를 견준다.
//   학기 기록 엑셀(lib/term_export.ts)도 같은 식으로 앞 꼴 질의와 줄마다 견준다.
//   일부러 넣는 경우: 휴강에 남은 기록 · 과목을 정하지 않은 칸 · 나중에 넣은 앞 날짜 수업(번호 차례와 날짜 차례가 다름) · 같은 날 수업 둘(시각 없음 · 있음).
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok } from "node:assert";
import postgres from "postgres";
import { testPort } from "../local/ports.mjs";
import { buildWorld, type World } from "./class_world.ts";
import { googleToken, serveJwks, TEST_CLIENT_ID, TEST_ISSUER } from "./fake_google.ts";
import { fill0052 } from "./fill_0052.ts";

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
const { db } = await import("../../supabase/functions/api/lib/db.ts");
const { defaulted, evalData, termPre, termRows } = await import("../../supabase/functions/api/areas/weekly/dashboard.ts");
const { exportRecords } = await import("../../supabase/functions/api/lib/term_export.ts");
const { alertsCalc, focusCalc, focusLight } = await import("../../supabase/functions/api/areas/weekly/focus.ts");
type Tx = Parameters<Parameters<typeof db>[0]>[0];
type Rows = Awaited<ReturnType<typeof termRows>>;

const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
let w: World;
const X = { early: 0, noTime: 0, noSub: 0, holiday: 0 };

/** 앞 꼴: DB 가 수업 칸을 잇고 날짜 · 시각 · 수업 · 반 · 학생 차례로 줄을 세움 */
const oldRecords = async (tx: Tx, termId: number): Promise<Rows["records"]> => [...await tx`select r.session_id::int as session_id, r.class_id::int as class_id, r.student_id, c.subject_id::int as subject_id, c.session_id is not null as hc,
    r.att, r.book, r.beh, r.nt, r.hw, r.act_g, r.act, r.test::float as test
  from class.records r join class.sessions s on s.id = r.session_id left join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id where s.term_id = ${termId}
  order by s.on_date, s.start_t, r.session_id, r.class_id, r.student_id`].map((r) => ({ ...r })) as unknown as Rows["records"];
/** 지금 읽은 자료에서 기록만 앞 꼴로 바꾼 것 */
async function both(tx: Tx, t: { id: number; course_id: number }) {
  const now = await termPre(tx, t), rows = await termRows(tx, t.id);
  return { now, old: { ...now, records: defaulted({ ...rows, records: await oldRecords(tx, t.id) }, now.world) } };
}
const terms = () => w.terms.map((id, i) => ({ id, course_id: w.courses[i] }));

Deno.test({ name: "준비: 과정 둘의 한 학기 기록 · 휴강에 남은 기록 · 과목 없는 칸 · 번호와 날짜 차례가 다른 수업", ...opts, fn: async () => {
  w = await buildWorld(sql, []);
  await fill0052(sql);
  const t = w.terms[0], [k1, k2] = w.classes[0], sub = w.subjects[0];
  await sql`update class.terms set ends_on = current_date + 30 where id = ${t}`; // 홈이 고르는 지금 학기
  const ses = async (d: string, st: string) => (await sql`insert into class.sessions (term_id, on_date, start_t, week_label) values (${t}, ${d}, ${st}, '가상 더함') returning id::int as id`)[0].id as number;
  X.early = await ses("2025-03-01", "09:00"); X.noTime = await ses("2025-03-08", ""); X.noSub = await ses("2025-03-08", "18:30");
  X.holiday = (await sql`select id::int as id from class.sessions where term_id = ${t} and kind = 'holiday'`)[0].id as number;
  for (const [s, c, u] of [[X.early, k1, sub[0]], [X.noTime, k1, sub[1]], [X.noSub, k1, null], [X.noSub, k2, sub[3]], [X.holiday, k2, sub[4]]] as const) {
    await sql`insert into class.session_cells (session_id, class_id, subject_id) values (${s}, ${c}, ${u})`;
    await sql`insert into class.records (session_id, class_id, student_id, att, hw, test) select ${s}, ${c}, e.student_id, '지각', 'C', 51.5 from class.enrollments e where e.class_id = ${c}`;
  }
} });

Deno.test({ name: "기록 줄: 앞 꼴과 값 · 차례가 모두 같음, 수업과 칸 목록에는 휴강이 없음", ...opts, fn: async () => {
  for (const t of terms()) await db(async (tx) => {
    const now = await termRows(tx, t.id), old = await oldRecords(tx, t.id);
    ok(old.length > 300, `기록 ${old.length}줄`);
    eq(now.records, old);
    const days = (await tx`select id::int as id, on_date::text as on_date, start_t, week_label from class.sessions where term_id = ${t.id} and kind = 'class' order by on_date, start_t, id`).map((x) => ({ ...x }));
    eq(now.sessions, days, "수업 목록");
    eq(now.cells, (await tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id, s.on_date::text as on_date
      from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${t.id} and s.kind = 'class' order by c.session_id, c.class_id, c.subject_id, c.staff_id`).map((x) => ({ ...x })), "수업 칸");
    if (t.id !== w.terms[0]) return;
    const of = (s: number) => now.records.filter((r) => r.session_id === s);
    ok(of(X.holiday).length > 0 && of(X.holiday).every((r) => r.subject_id === w.subjects[0][4]), "휴강에 남은 기록도 과목이 붙음");
    ok(of(X.noSub).some((r) => r.subject_id === null && r.hc) && !now.sessions.some((s) => s.id === X.holiday), "과목 없는 칸 · 휴강은 수업 목록에 없음");
    ok(now.records.findIndex((r) => r.session_id === X.early) < now.records.findIndex((r) => r.session_id === w.sessions[0][2]), "나중에 넣은 앞 날짜 수업이 앞에 옴");
  });
} });

Deno.test({ name: "그 기록으로 센 값: 반마다 평가 · 석차, 경보, 관리 대상(자세한 길 · 홈의 가벼운 길)이 모두 같음", ...opts, fn: async () => {
  let rows = 0, alerts = 0, kids = 0;
  for (const [i, t] of terms().entries()) await db(async (tx) => {
    const { now, old } = await both(tx, t);
    eq(now.records, old.records, "기본값을 채운 기록");
    for (const k of w.classes[i]) {
      const a = await evalData(tx, t.id, t.course_id, k, { pre: now });
      eq(a, await evalData(tx, t.id, t.course_id, k, { pre: old }), `반 ${k}`);
      rows += a.rows.filter((r) => r.rank > 0).length;
    }
    const al = await alertsCalc(tx, t, now), fo = await focusCalc(tx, t, now);
    eq(al, await alertsCalc(tx, t, old), "경보"); eq(fo, await focusCalc(tx, t, old), "관리 대상"); eq(await focusLight(tx, t, now), await focusLight(tx, t, old), "홈의 관리 대상");
    alerts += al.alerts.length; kids += fo.classes.flatMap((c) => c.focus).length;
  });
  console.log(`  석차가 있는 학생 ${rows}명 · 경보 ${alerts}건 · 관리 대상 ${kids}명`);
  ok(rows > 100 && alerts > 10 && kids > 10, "견줄 값이 있음");
} });

Deno.test({ name: "학기 기록 엑셀: 앞 꼴 질의와 값 · 차례가 모두 같음(같은 이름 학생 · 과목 없는 칸 · 휴강 · 같은 시각 두 반)", ...opts, fn: async () => {
  // 같은 이름 셋: 번호 2 · 1 · 0(기본값) — 번호 차례
  const same = (await sql`select e.student_id as id from class.enrollments e where e.class_id = ${w.classes[0][0]} order by e.student_id limit 3`).map((x) => x.id as string);
  for (const [i, id] of same.entries()) await sql`update people.students set name = '가상같은이름', name_no = ${2 - i} where id = ${id}`;
  for (const t of terms()) await db(async (tx) => {
    // 앞 꼴 질의 그대로. 앞 꼴이 차례를 정하지 않은 줄(같은 시각 · 같은 반 차례 · 같은 이름)만 번호로 마저 정해 견준다
    const old = (await tx`select s.on_date::text as on_date, s.week_label, k.name as class_name, r.student_id::text as student_id, st.name as student, c.subject_id::int as subject_id, r.att, r.book, r.beh, r.nt, r.hw, r.act_g, r.act, r.test
      from class.records r join class.sessions s on s.id = r.session_id join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
      join class.classes k on k.id = r.class_id join people.students st on st.id = r.student_id
      where s.term_id = ${t.id} order by s.on_date, s.start_t, k.sort, st.name, st.name_no, c.subject_id, r.session_id, r.class_id, r.student_id`).map((x) => ({ ...x }));
    const now = await exportRecords(tx, t.id);
    ok(old.length > 300, `기록 ${old.length}줄`);
    eq(now, old);
    if (t.id !== w.terms[0]) return;
    const first = now.filter((x) => x.student === "가상같은이름" && x.on_date === now.find((y) => y.student === "가상같은이름")!.on_date).map((x) => x.student_id);
    eq([...new Set(first)], [same[2], same[1], same[0]], "같은 이름은 번호 차례");
    ok(now.some((x) => x.subject_id === null) && now.some((x) => x.test === "51.5"), "과목 없는 칸 · 테스트 점수");
  });
} });

Deno.test({ name: "홈: 처리할 경보 · 관리 대상 숫자가 앞 꼴 기록으로 센 값과 같음", ...opts, fn: async () => {
  // deno-lint-ignore no-explicit-any
  const call = async (body: Record<string, unknown>): Promise<Record<string, any>> => (await handle(new Request("http://x/api", { method: "POST", headers: { origin: "https://ai-aca.github.io", "content-type": "application/json" }, body: JSON.stringify(body) }))).json();
  const token = (await call({ action: "login", credential: await googleToken({ email: "owner@test.kr", name: "가상 원장" }) })).token;
  const h = await call({ action: "homeData", token, ws: "weiz" });
  const card = (k: string) => (h.cards as { key: string; value: number; note: string }[]).find((c) => c.key === k)!;
  await db(async (tx) => {
    const t = terms()[0], { old } = await both(tx, t);
    const al = (await alertsCalc(tx, t, old)).alerts.filter((a) => a.st === "wait" || a.st === "over"), fo = (await focusLight(tx, t, old)).classes.flatMap((c) => c.focus);
    ok(al.length > 0 && fo.length > 0, `경보 ${al.length} · 관리 대상 ${fo.length}`);
    eq([card("weekly_alerts").value, card("weekly_focus").value], [al.length, fo.length]);
  });
  await sql.end(); await jwks.shutdown();
} });
