// D-1 구조 시험: migration 0024(일일보고서 묶음 daily)의 표·칸·제약·외래 키·권한이 기대와 같은지, 영역을 꺼진 채로 만들었는지,
// 다른 묶음을 고치지 않았는지, 다시 실행해도 자료가 그대로인지. 서버 동작은 부르지 않는다(이번 조각에 서버 동작 없음).
// 로컬 Postgres :5433(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL 로 바꿀 수 있다. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
const MIG = new URL("../../supabase/migrations/0024_daily_report.sql", import.meta.url);
const WS = "yonsei"; // 작업공간 B(시험용 작업공간 키)

const TABLES: Record<string, string[]> = {
  "daily.entries": ["id", "workspace_id", "day", "kind", "sub", "course", "student_name", "student_id", "school_name", "grade", "class_name", "amount", "memo",
    "pre_id", "pre_closed", "sort", "deleted_at", "ver", "created_by", "updated_by", "created_at", "updated_at", "legacy_key", "client_key"],
  "daily.expenses": ["id", "workspace_id", "day", "method", "amount", "note", "sort", "deleted_at", "ver", "created_by", "updated_by", "created_at", "updated_at", "legacy_key", "client_key"],
  "daily.baselines": ["id", "workspace_id", "day", "regular", "special", "separate", "memo", "ver", "created_by", "updated_by", "created_at", "updated_at", "legacy_key"],
  "daily.month_close": ["workspace_id", "month", "closed_by", "closed_at"],
  "daily.settings": ["workspace_id", "diag_fee", "expense_methods", "type_help", "ver", "updated_by", "updated_at"],
  "daily.change_log": ["id", "workspace_id", "target", "ref_id", "day", "field", "kind", "before", "after", "email", "at"],
};
/** 같은 정보를 두 곳에 두지 않는다: 학생수(전일·당일)는 계산(lib/daily_calc.ts)하고 저장하지 않는다. 학생 연락처·센터도 두지 않는다 */
const FORBIDDEN = ["prev_count", "cur_count", "prev_regular", "cur_regular", "total", "student_phone", "parent_phone", "center_id", "paid_count", "unpaid_count"];

/** 가상 줄 넣기(기본값 + 바꿀 칸) */
type Row = Record<string, unknown>;
const ins = (o: Row) => {
  const r: Row = { workspace_id: WS, day: "2030-03-02", kind: "in", sub: "new", course: "regular", student_name: "가상학생", ...o };
  return sql`insert into daily.entries ${sql(r as Record<string, string>)} returning id`;
};

Deno.test({ name: "표·칸: daily 6개, 칸 이름이 기대와 같고 학생수·연락처·완납 칸 없음", ...opts, fn: async () => {
  const rows = await sql`select table_schema || '.' || table_name as t, array_agg(column_name::text order by column_name) as cols
                         from information_schema.columns where table_schema = 'daily' group by 1 order by 1`;
  eq(rows.map((r) => r.t), Object.keys(TABLES).sort());
  for (const r of rows) {
    eq(r.cols, [...TABLES[r.t]].sort(), r.t);
    for (const f of FORBIDDEN) ok(!r.cols.includes(f), `${r.t} 에 ${f} 칸이 있음`);
  }
}});

Deno.test({ name: "영역: 작업공간 B 에 '일일보고서'(daily) 한 줄, 꺼진 채·센터 안 씀. 작업공간 A 에는 없음", ...opts, fn: async () => {
  const a = await sql`select workspace_id, name, ready, uses_centers from core.workspace_areas where area = 'daily' order by 1`;
  eq(a.map((r) => [r.workspace_id, r.name, r.ready, r.uses_centers]), [[WS, "일일보고서", false, false]]);
}});

Deno.test({ name: "외래 키: 작업공간·학생(지우면 비움, 줄은 남음)·가등록 잇기(같은 작업공간 두 칸 짝)", ...opts, fn: async () => {
  const fk = await sql`select tc.table_name as t, kcu.column_name as col, ccu.table_schema || '.' || ccu.table_name as ref, rc.delete_rule as del
                       from information_schema.table_constraints tc
                       join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
                       join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
                       join information_schema.referential_constraints rc on rc.constraint_name = tc.constraint_name and rc.constraint_schema = tc.table_schema
                       where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'daily'`;
  eq([...new Set(fk.map((r) => `${r.t}.${r.col} → ${r.ref} (${r.del})`))].sort(), [
    "baselines.workspace_id → core.workspaces (NO ACTION)",
    "change_log.workspace_id → core.workspaces (NO ACTION)",
    "entries.pre_id → daily.entries (NO ACTION)",
    "entries.student_id → people.students (SET NULL)",
    "entries.workspace_id → core.workspaces (NO ACTION)",
    "entries.workspace_id → daily.entries (NO ACTION)",
    "expenses.workspace_id → core.workspaces (NO ACTION)",
    "month_close.workspace_id → core.workspaces (NO ACTION)",
    "settings.workspace_id → core.workspaces (NO ACTION)",
  ]);
}});

Deno.test({ name: "입력 줄 제약: 구분·유형·세부 구분·금액·학년·이름 규칙(옛 시트 안내를 DB 가 지킴)", ...opts, fn: async () => {
  await sql`delete from daily.entries`;
  // 맞는 줄
  for (const o of [{}, { sub: "re", course: "special", amount: 330000, grade: 3, class_name: "9A(1)화", school_name: "가상중" },
    { kind: "out", sub: "quit", amount: 330000 }, { kind: "out", sub: "pause", course: "separate" },
    { kind: "diag", sub: null, course: null, amount: 20000 }, { kind: "diag", sub: null, course: null, amount: 0 },
    { kind: "pre", sub: null, course: "regular" }, { kind: "pre", sub: null, pre_closed: true },
    { sub: null, legacy_key: "가상파일:탭:14" }]) await ins(o); // 옛 자료는 신규/재등록이 묶여 있어 세부 구분을 비울 수 있음
  // 틀린 줄
  const bad: [Row, RegExp][] = [
    [{ kind: "diag", sub: null }, /entries_course_diag/], // 진단에 유형
    [{ course: null }, /entries_course_diag/], // 신규에 유형 없음
    [{ sub: null }, /entries_sub_needed/], // 새 줄은 세부 구분 반드시
    [{ sub: "quit" }, /entries_sub_kind/], [{ kind: "out", sub: "re" }, /entries_sub_kind/], [{ kind: "diag", sub: "new", course: null }, /entries_sub_kind/],
    [{ sub: "zz" }, /check/], [{ kind: "move" }, /check/], [{ course: "weekend" }, /check/],
    [{ kind: "pre", sub: null, amount: 1000 }, /entries_pre_amount/], [{ pre_closed: true }, /entries_pre_closed/],
    [{ amount: -1 }, /check/], [{ amount: 10000001 }, /check/], [{ grade: 0 }, /check/], [{ grade: 7 }, /check/],
    [{ student_name: "" }, /check/], [{ student_name: "   " }, /check/], [{ student_name: " 가상학생 " }, /entries_name_trim/], [{ student_name: "가상학생 " }, /entries_name_trim/], [{ student_name: "가".repeat(41) }, /check/],
    [{ school_name: "가".repeat(41) }, /check/], [{ class_name: "가".repeat(61) }, /check/], [{ memo: "가".repeat(301) }, /check/],
    [{ day: "1999-12-31" }, /check/], [{ ver: 0 }, /check/], [{ workspace_id: "nowhere" }, /foreign key/],
  ];
  for (const [o, re] of bad) await rejects(ins(o), re, JSON.stringify(o));
  await rejects(ins({ sub: null, legacy_key: "가상파일:탭:14" }), /unique/); // 옛 자료 다시 옮겨도 같은 줄
}});

Deno.test({ name: "학생 잇기: 같은 작업공간 학생만, 학생을 지우면 잇기만 비우고 줄(이름 글자)은 남음", ...opts, fn: async () => {
  await sql`delete from daily.entries`;
  const [b] = await sql`insert into people.students (workspace_id, name, school_name) values (${WS}, '가상잇기', '가상중') returning id`;
  const [a] = await sql`insert into people.students (workspace_id, name, school_name) values ('weiz', '가상다른곳', '가상중') returning id`;
  await rejects(ins({ student_id: a.id }), /다른 작업공간의 학생/);
  const [e] = await ins({ student_id: b.id, student_name: "가상잇기" });
  const [e2] = await ins({});
  await rejects(sql`update daily.entries set student_id = ${a.id} where id = ${e2.id}`, /다른 작업공간의 학생/);
  await rejects(sql`update daily.entries set workspace_id = 'weiz' where id = ${e.id}`, /다른 작업공간의 학생/); // 검수 #4: 줄의 작업공간을 바꿔도 막힘
  await sql`update daily.entries set memo = '다른 칸 고침' where id = ${e.id}`; // 잇기를 안 바꾸는 저장은 검사하지 않음
  await sql`delete from people.students where id = ${b.id}`;
  const [after] = await sql`select student_id, student_name from daily.entries where id = ${e.id}`;
  eq([after.student_id, after.student_name], [null, "가상잇기"]);
  await sql`delete from daily.entries`;
  await sql`delete from people.students where id = ${a.id}`;
}});

Deno.test({ name: "가등록 → 등록 잇기: 등록(in) 줄만, 가등록 줄만 가리킴, 살아 있는 등록 줄은 하나, 다른 작업공간 줄 못 가리킴, 이어진 가등록은 지울 수 없음", ...opts, fn: async () => {
  await sql`delete from daily.entries`;
  const [p] = await ins({ kind: "pre", sub: null, day: "2030-03-02" });
  const [x] = await ins({ kind: "diag", sub: null, course: null });
  const [pw] = await sql`insert into daily.entries (workspace_id, day, kind, course, student_name) values ('weiz', '2030-03-02', 'pre', 'regular', '가상') returning id`;
  const [n] = await ins({ day: "2030-03-07", pre_id: p.id });
  await rejects(ins({ pre_id: p.id }), /entries_pre_live_idx/); // 한 가등록에 살아 있는 등록 줄은 하나
  await rejects(ins({ pre_id: x.id }), /가등록 줄만/);
  await rejects(ins({ kind: "out", sub: "quit", pre_id: p.id }), /entries_pre_link|entries_pre_live_idx/);
  await rejects(ins({ pre_id: pw.id }), /foreign key|가등록 줄만/); // 다른 작업공간 가등록
  await rejects(sql`delete from daily.entries where id = ${p.id}`, /foreign key/);
  await sql`update daily.entries set pre_id = null where id = ${n.id}`;
  await sql`delete from daily.entries`;
}});

Deno.test({ name: "검수 #1: 지운 등록 줄은 잇기를 붙잡지 않음 — 다시 바꾸기 됨, 되살릴 때 살아 있는 등록 줄이 있으면 막힘", ...opts, fn: async () => {
  await sql`delete from daily.entries`;
  const [p] = await ins({ kind: "pre", sub: null });
  const [n1] = await ins({ day: "2030-03-07", pre_id: p.id });
  await sql`update daily.entries set deleted_at = now() where id = ${n1.id}`;
  const [n2] = await ins({ day: "2030-03-08", pre_id: p.id }); // 지운 줄이 있어도 다시 이음
  await rejects(sql`update daily.entries set deleted_at = null where id = ${n1.id}`, /entries_pre_live_idx/); // 되살리면 둘 → 막힘
  await sql`update daily.entries set deleted_at = now() where id = ${n2.id}`;
  await sql`update daily.entries set deleted_at = null where id = ${n1.id}`; // 살아 있는 것이 없으면 되살림 됨
  eq((await sql`select count(*)::int as n from daily.entries where pre_id = ${p.id} and deleted_at is null`)[0].n, 1);
  await sql`update daily.entries set pre_id = null`;
  await sql`delete from daily.entries`;
}});

Deno.test({ name: "검수 #2·#7: 이어진 가등록 줄은 구분 바꾸기·오지 않음 막힘, 지운·오지 않음 가등록에는 잇기·되살리기 막힘", ...opts, fn: async () => {
  await sql`delete from daily.entries`;
  const [p] = await ins({ kind: "pre", sub: null });
  const [n] = await ins({ day: "2030-03-07", pre_id: p.id });
  await rejects(sql`update daily.entries set kind = 'in', sub = 'new' where id = ${p.id}`, /이어진 가등록/); // #2
  await rejects(sql`update daily.entries set pre_closed = true where id = ${p.id}`, /이어진 가등록/); // #7
  await sql`update daily.entries set deleted_at = now() where id = ${n.id}`; // 등록 줄을 지우면 이제 이어진 것이 아님
  await sql`update daily.entries set pre_closed = true where id = ${p.id}`;
  await rejects(sql`update daily.entries set deleted_at = null where id = ${n.id}`, /가등록 줄만/); // 오지 않음 가등록에 되살려 잇기 막힘
  await rejects(ins({ pre_id: p.id }), /가등록 줄만/); // 오지 않음 가등록에 새로 잇기 막힘
  await sql`update daily.entries set pre_closed = false, deleted_at = now() where id = ${p.id}`;
  await rejects(ins({ pre_id: p.id }), /가등록 줄만/); // 지운 가등록에 잇기 막힘
  await sql`update daily.entries set deleted_at = null where id = ${p.id}`;
  const [q] = await ins({ kind: "pre", sub: null });
  await sql`update daily.entries set kind = 'in', sub = 'new', pre_closed = false where id = ${q.id}`; // 잇기 없는 가등록은 구분을 바꿀 수 있음
  await sql`update daily.entries set pre_id = null`;
  await sql`delete from daily.entries`;
}});

Deno.test({ name: "비용·기준값·마감·설정 제약", ...opts, fn: async () => {
  const x = (o: Row) => sql`insert into daily.expenses ${sql({ workspace_id: WS, day: "2030-03-02", method: "법인카드", amount: 105000, ...o } as unknown as Record<string, string>)}`;
  await x({});
  for (const o of [{ amount: 0 }, { amount: 100000001 }, { method: "" }, { method: " " }, { method: "가".repeat(21) }, { note: "가".repeat(201) }]) await rejects(x(o), /check/, JSON.stringify(o));
  const b = (o: Row) => sql`insert into daily.baselines ${sql({ workspace_id: WS, day: "2030-03-01", regular: 300, special: 10, separate: 20, ...o } as unknown as Record<string, string>)}`;
  await b({});
  await rejects(b({}), /unique/); // 같은 날 기준값 둘
  for (const o of [{ day: "2030-03-03", regular: -1 }, { day: "2030-03-03", special: 10000 }]) await rejects(b(o), /check/);
  await sql`insert into daily.month_close (workspace_id, month) values (${WS}, '2030-03-01')`;
  await rejects(sql`insert into daily.month_close (workspace_id, month) values (${WS}, '2030-04-02')`, /check/); // 달 첫날만
  await rejects(sql`insert into daily.month_close (workspace_id, month) values (${WS}, '2030-03-01')`, /duplicate key|unique/);
  await sql`insert into daily.settings (workspace_id) values (${WS})`;
  const [s] = await sql`select diag_fee, expense_methods, type_help from daily.settings where workspace_id = ${WS}`;
  eq([s.diag_fee, s.expense_methods, s.type_help], [20000, ["법인카드"], ""]); // 진단비 기본 2만 원(총괄 결정 12-14)
  await rejects(sql`update daily.settings set diag_fee = 1000001 where workspace_id = ${WS}`, /check/);
  await rejects(sql`update daily.settings set expense_methods = '{}' where workspace_id = ${WS}`, /check/);
  await rejects(sql`insert into daily.change_log (workspace_id, target, kind) values (${WS}, 'student', 'edit')`, /check/);
  await sql`insert into daily.change_log (workspace_id, target, ref_id, day, kind, before, after, email) values (${WS}, 'entry', 1, '2030-03-02', 'edit', '{"amount": 1}', '{"amount": 2}', 'owner@test.kr')`;
}});

Deno.test({ name: "권한: 6개 표 RLS 켜짐·정책 whub_app_all 하나, 공개 키(anon·authenticated) 권한 0, whub_app 읽기·쓰기, 실제로 anon 은 못 읽음", ...opts, fn: async () => {
  const t = await sql`select c.relname as t, c.relrowsecurity as rls,
                        has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon,
                        has_table_privilege('authenticated', c.oid, 'select,insert,update,delete,truncate,references,trigger') as auth,
                        has_table_privilege('whub_app', c.oid, 'select') and has_table_privilege('whub_app', c.oid, 'insert')
                          and has_table_privilege('whub_app', c.oid, 'update') and has_table_privilege('whub_app', c.oid, 'delete') as app,
                        (select array_agg(policyname::text || ':' || array_to_string(roles, ',')) from pg_policies p where p.schemaname = n.nspname and p.tablename = c.relname) as pol
                      from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname = 'daily' order by 1`;
  eq(t.length, 6);
  for (const r of t) eq([r.t, r.rls, r.anon, r.auth, r.app, r.pol], [r.t, true, false, false, true, ["whub_app_all:whub_app"]]);
  const [sch] = await sql`select has_schema_privilege('anon', 'daily', 'usage') as anon, has_schema_privilege('authenticated', 'daily', 'usage') as auth,
                                 has_schema_privilege('whub_app', 'daily', 'usage') as app`;
  eq([sch.anon, sch.auth, sch.app], [false, false, true]);
  const seq = await sql`select c.relname, has_sequence_privilege('anon', c.oid, 'usage,select,update') as anon,
                               has_sequence_privilege('authenticated', c.oid, 'usage,select,update') as auth, has_sequence_privilege('whub_app', c.oid, 'usage') as app
                        from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'S' and n.nspname = 'daily' order by 1`;
  eq(seq.map((r) => r.relname), ["baselines_id_seq", "change_log_id_seq", "entries_id_seq", "expenses_id_seq"]);
  for (const r of seq) eq([r.relname, r.anon, r.auth, r.app], [r.relname, false, false, true]);
  const [fn] = await sql`select has_function_privilege('anon', 'daily.check_entry_links()', 'execute') as anon,
                                has_function_privilege('authenticated', 'daily.check_entry_links()', 'execute') as auth`;
  eq([fn.anon, fn.auth], [false, false]);
  // 실제 역할로: whub_app 은 넣고 읽고(학생 잇기 검사 함수도 돎), anon 은 묶음조차 못 봄
  await sql.begin(async (tx) => {
    await tx`set local role whub_app`;
    const [r] = await tx`insert into daily.entries (workspace_id, day, kind, sub, course, student_name) values (${WS}, '2030-05-01', 'in', 'new', 'regular', '가상역할') returning id`;
    ok((await tx`select 1 from daily.entries where id = ${r.id}`).length === 1);
    await tx`delete from daily.entries where id = ${r.id}`;
  });
  await rejects(sql.begin(async (tx) => { await tx`set local role anon`; await tx`select 1 from daily.entries limit 1`; }), /permission denied/);
}});

Deno.test({ name: "다시 실행해도 같음: 자료·영역 켜짐·설정이 그대로, 표·제약이 겹치지 않음", ...opts, fn: async () => {
  await sql`update core.workspace_areas set ready = true where workspace_id = ${WS} and area = 'daily'`;
  await sql`update daily.settings set diag_fee = 15000, expense_methods = '{법인카드,현금}' where workspace_id = ${WS}`;
  const [e] = await ins({ day: "2030-06-01", memo: "가상 그대로" });
  const before = await sql`select count(*)::int as n from pg_constraint where connamespace = 'daily'::regnamespace`;
  await sql.unsafe(await Deno.readTextFile(MIG)).simple();
  await sql.unsafe(await Deno.readTextFile(MIG)).simple();
  const after = await sql`select count(*)::int as n from pg_constraint where connamespace = 'daily'::regnamespace`;
  eq(after[0].n, before[0].n, "제약 수 같음");
  const [a] = await sql`select ready, name from core.workspace_areas where workspace_id = ${WS} and area = 'daily'`;
  eq([a.ready, a.name], [true, "일일보고서"], "켠 영역을 다시 끄지 않음");
  const [s] = await sql`select diag_fee, expense_methods from daily.settings where workspace_id = ${WS}`;
  eq([s.diag_fee, s.expense_methods], [15000, ["법인카드", "현금"]]);
  const [r] = await sql`select memo from daily.entries where id = ${e.id}`;
  eq(r.memo, "가상 그대로");
  await sql`update core.workspace_areas set ready = false where workspace_id = ${WS} and area = 'daily'`;
}});

Deno.test({ name: "기존 것을 바꾸지 않음: 0024 는 daily 밖에는 영역 한 줄 더하기만, 지우기·고치기 없음", ...opts, fn: async () => {
  const body = (await Deno.readTextFile(MIG)).split(/\r?\n/).filter((l) => !l.trimStart().startsWith("--")).join("\n");
  for (const m of body.matchAll(/\b(alter table|create table if not exists|drop table|create index if not exists \w+ on|insert into|update|delete from|truncate)\s+([a-z_]+)\./gi)) {
    ok(m[2] === "daily" || (m[1].toLowerCase() === "insert into" && m[2] === "core"), `0024 가 ${m[2]} 스키마를 건드림: ${m[0]}`);
  }
  eq([...body.matchAll(/insert into core\.(\w+)/g)].map((m) => m[1]), ["workspace_areas"], "core 에는 영역 한 줄 넣기만");
  ok(/values \('yonsei', 'daily', '일일보고서', 8, false, false\)\s+on conflict \(workspace_id, area\) do nothing/.test(body), "영역은 꺼진 채, 있으면 그대로");
  ok(!/\bdrop\s+(table|column|schema)\b|\bdelete\s+from\b|\btruncate\b|\bupdate\s+\w+\.\w+\s+set\b/i.test(body), "지우기·고치기 없음");
  await sql.end();
}});
