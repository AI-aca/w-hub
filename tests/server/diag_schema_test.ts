// 8-A·8-B 구조 시험(0035 코멘트 바뀐 내역 표도 같은 방식 — 칸·제약·권한·다시 실행·더하기만): migration 0031(문제은행 묶음 bank · assess 진단 칸 · 진단 학급 목록·학급 평균 · 코멘트)의 표·칸·제약·권한이 기대와 같은지,
// 영역(scores_diag·bank)을 켜지 않았는지, 기존 표는 칸 더하기만 했는지, 다시 실행해도 자료가 그대로인지. 서버 동작은 부르지 않는다.
// 로컬 Postgres(db_reset 후). 시험 DB 주소는 SUPABASE_DB_URL. 자료는 모두 지어낸 가상 자료.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects } from "node:assert";
import postgres from "postgres";
const eq = (a: unknown, b: unknown, m?: string) => deepStrictEqual(a, b, m);
const DB_URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
const opts = { sanitizeOps: false, sanitizeResources: false };
const MIG = new URL("../../supabase/migrations/0031_online_diag.sql", import.meta.url);
const MIG35 = new URL("../../supabase/migrations/0035_diag_comment_history.sql", import.meta.url);
const WS = "yonsei"; // 작업공간 B(시험용 작업공간 키)

const BANK: Record<string, string[]> = {
  "bank.papers": ["id", "workspace_id", "assessment_id", "name", "classification", "target_grade", "time_limit_min", "sort", "legacy_id", "deleted_at", "deleted_by", "ver", "created_by", "updated_by", "created_at", "updated_at"],
  "bank.media": ["id", "workspace_id", "paper_id", "kind", "storage_path", "mime", "bytes", "sha256", "file_name", "legacy_drive_id", "legacy_url", "created_by", "created_at"],
  "bank.bundles": ["id", "paper_id", "legacy_id", "title", "body_html", "image_media_id", "audio_media_id", "audio_max_play", "linked_nos", "sort", "ver", "created_by", "updated_by", "created_at", "updated_at"],
  "bank.questions": ["id", "paper_id", "no", "section", "sub_type", "qtype", "difficulty", "score", "title_html", "passage_html", "image_media_id", "choices", "answer", "model_answer",
    "bundle_id", "label_type", "legacy_row", "ver", "created_by", "updated_by", "created_at", "updated_at"],
  "bank.settings": ["workspace_id", "proper_nouns", "sub_types", "ver", "updated_by", "updated_at"],
  // 0034(되살리기 상자 — 같은 bank 묶음이라 권한 시험도 함께)
  "bank.trash": ["id", "workspace_id", "paper_id", "kind", "label", "data", "deleted_by", "deleted_at", "restored_at", "restored_by"],
};
const NEW_ASSESS: Record<string, string[]> = {
  "assess.attempt_comments": ["id", "attempt_id", "kind", "section", "body", "source", "model", "ver", "updated_by", "updated_at"],
  "assess.diag_classes": ["id", "workspace_id", "grade", "name", "sort", "is_below", "deleted_at", "ver", "created_by", "updated_by", "created_at", "updated_at"],
  "assess.diag_class_avg": ["id", "workspace_id", "grade", "class_name", "listening", "reading", "writing", "vocab", "grammar", "total", "ver", "updated_by", "updated_at"],
  // 0035(성적표 코멘트 바뀐 내역)
  "assess.attempt_comment_history": ["id", "attempt_id", "kind", "section", "body", "source", "model", "ver", "why", "replaced_by", "replaced_at"],
};
const ADDED: Record<string, string[]> = {
  "assess.items": ["bank_question_id", "difficulty"],
  "assess.attempts": ["class_name", "test_date", "total_score", "max_score", "score_breakdown", "grade_status", "legacy_row", /* 0034 */ "deleted_batch"],
  "assess.diag_sessions": [/* 0034 */ "cleared_at"],
  "assess.item_scores": ["answer", "correct", "ai_graded", "ai_failed", "feedback"],
};
const cols = async (schema: string) => Object.fromEntries((await sql`select table_schema || '.' || table_name as t, array_agg(column_name::text order by column_name) as c
  from information_schema.columns where table_schema = ${schema} group by 1`).map((r) => [r.t, r.c as string[]]));
type Row = Record<string, unknown>;
const paper = async (o: Row = {}) => (await sql`insert into bank.papers ${sql({ workspace_id: WS, name: `가상 시험지 ${Math.random()}`, ...o } as Record<string, string>)} returning id`)[0].id;
const q = (o: Row) => sql`insert into bank.questions ${sql({ section: "Reading", ...o } as Record<string, string>)} returning id`;

Deno.test({ name: "표·칸: bank 6표(0034 되살리기 상자 포함) · assess 새 표 4개(0035 코멘트 내역 포함) · 기존 assess 표에 더한 칸", ...opts, fn: async () => {
  const b = await cols("bank");
  eq(Object.keys(b).sort(), Object.keys(BANK).sort());
  for (const [t, c] of Object.entries(BANK)) eq(b[t], [...c].sort(), t);
  const a = await cols("assess");
  for (const [t, c] of Object.entries(NEW_ASSESS)) eq(a[t], [...c].sort(), t);
  for (const [t, c] of Object.entries(ADDED)) for (const x of c) ok(a[t].includes(x), `${t}.${x} 없음`);
}});

Deno.test({ name: "영역: 작업공간 B 의 성적·온라인 진단(scores_diag)·문제은행(bank)은 꺼진 채, 작업공간 A 에는 없음", ...opts, fn: async () => {
  const r = await sql`select workspace_id, area, ready from core.workspace_areas where area in ('scores_diag', 'bank') order by 1, 2`;
  eq(r.map((x) => [x.workspace_id, x.area, x.ready]), [[WS, "bank", false], [WS, "scores_diag", false]]);
}});

Deno.test({ name: "문항 제약: 영역·유형·난이도 목록 · 번호(시험지 안 하나, 거래 끝에 확인) · 묶음은 같은 시험지 것만 · 보기는 배열", ...opts, fn: async () => {
  const p = await paper(), p2 = await paper();
  await q({ paper_id: p, no: 1 });
  await q({ paper_id: p, no: 2, section: "Listening", qtype: "주관형", difficulty: "최상", score: 2.5, choices: sql.json(["가", "나"]) });
  const bad: [Row, RegExp][] = [
    [{ paper_id: p, no: 3, section: "Speaking" }, /questions_section_check/],
    [{ paper_id: p, no: 3, qtype: "객관식" }, /questions_qtype_check/], // 원본의 다른 글자는 옮길 때 '객관형'으로(C-04)
    [{ paper_id: p, no: 3, difficulty: "특상" }, /questions_difficulty_check/],
    [{ paper_id: p, no: 0 }, /questions_no_check/],
    [{ paper_id: p, no: 3, choices: sql.json({ a: 1 }) }, /questions_choices_check/],
    [{ paper_id: p, no: 3, label_type: "roman" }, /questions_label_type_check/],
  ];
  for (const [o, re] of bad) await rejects(q(o), re, JSON.stringify(o));
  await rejects(sql.begin(async (tx) => { await tx`insert into bank.questions (paper_id, no, section) values (${p}, 1, 'Reading')`; }), /questions_paper_no_key/);
  // 번호 맞바꾸기는 거래 안에서 잠시 겹쳐도 된다(deferrable)
  await sql.begin(async (tx) => {
    await tx`update bank.questions set no = 2 where paper_id = ${p} and no = 1 and section = 'Reading'`;
    await tx`update bank.questions set no = 1 where paper_id = ${p} and section = 'Listening'`;
  });
  const [b] = await sql`insert into bank.bundles (paper_id, title) values (${p2}, '가상 묶음') returning id`;
  await rejects(q({ paper_id: p, no: 9, bundle_id: b.id }), /foreign key/);
  await q({ paper_id: p2, no: 1, bundle_id: b.id });
}});

Deno.test({ name: "진단 학급·학급 평균·코멘트 제약: 학년 꼴 · 이름 앞뒤 빈칸 · 살아 있는 같은 이름 하나 · total 빈 값·0·음수 · 코멘트 종류와 영역", ...opts, fn: async () => {
  const cls = (o: Row) => sql`insert into assess.diag_classes ${sql({ workspace_id: WS, grade: "중2", name: "가상A반", ...o } as Record<string, string>)} returning id`;
  const [a] = await cls({});
  await rejects(cls({}), /diag_classes_live_idx/);
  await sql`update assess.diag_classes set deleted_at = now() where id = ${a.id}`;
  await cls({}); // 뺀 학급과 같은 이름은 다시 넣을 수 있음
  await rejects(cls({ grade: "중 2" }), /diag_classes_grade_check/);
  await rejects(cls({ grade: "중2학년" }), /diag_classes_grade_check/);
  await rejects(cls({ name: " 가상B반" }), /diag_classes_name_check/);
  for (const total of [null, 0, -5, 87.5]) await sql`insert into assess.diag_class_avg (workspace_id, grade, class_name, total) values (${WS}, '중2', ${`가상반${total}`}, ${total})`;
  await rejects(sql`insert into assess.diag_class_avg (workspace_id, grade, class_name) values (${WS}, '중2', '가상반null')`, /diag_class_avg_workspace_id_grade_class_name_key/);
  const [as] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title) values (${WS}, 'diag', 2030, '가상 진단') returning id`;
  const [at] = await sql`insert into assess.attempts (assessment_id, taker_name, class_name, grade_status, legacy_row, score_breakdown) values (${as.id}, '가상응시자', '가상A반', 'ungraded', 3, ${sql.json({ Grammar: { s: 0, m: 10 } })}) returning id`;
  await rejects(sql`update assess.attempts set grade_status = 'done' where id = ${at.id}`, /attempts_diag_check/);
  const cm = (o: Row) => sql`insert into assess.attempt_comments ${sql({ attempt_id: at.id, ...o } as Record<string, string>)}`;
  await cm({ kind: "overall", body: "가상 종합" });
  await cm({ kind: "section", section: "Reading", body: "가상 독해" });
  await rejects(cm({ kind: "section", body: "영역 없음" }), /attempt_comments_kind_section/);
  await rejects(cm({ kind: "note", section: "Reading" }), /attempt_comments_kind_section/);
  await rejects(cm({ kind: "overall", body: "두 번째" }), /attempt_comments_attempt_id_kind_section_key/);
}});

Deno.test({ name: "권한: 새 표 모두 RLS 켬 + whub_app 정책 하나, anon·authenticated 는 표·묶음·차례 번호 모두 못 씀", ...opts, fn: async () => {
  const names = [...Object.keys(BANK), ...Object.keys(NEW_ASSESS)];
  const t = await sql`select n.nspname || '.' || c.relname as t, c.relrowsecurity as rls,
      has_table_privilege('anon', c.oid, 'select,insert,update,delete') as anon, has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') as auth,
      has_table_privilege('whub_app', c.oid, 'select') and has_table_privilege('whub_app', c.oid, 'insert') and has_table_privilege('whub_app', c.oid, 'update') and has_table_privilege('whub_app', c.oid, 'delete') as app,
      (select array_agg(policyname::text || ':' || array_to_string(roles, ',')) from pg_policies p where p.schemaname = n.nspname and p.tablename = c.relname) as pol
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'r' and n.nspname || '.' || c.relname = any(${names}) order by 1`;
  eq(t.length, names.length);
  for (const r of t) eq([r.t, r.rls, r.anon, r.auth, r.app, r.pol], [r.t, true, false, false, true, ["whub_app_all:whub_app"]]);
  const [s] = await sql`select has_schema_privilege('anon', 'bank', 'usage') as anon, has_schema_privilege('whub_app', 'bank', 'usage') as app`;
  eq([s.anon, s.app], [false, true]);
  const seq = await sql`select c.relname, has_sequence_privilege('anon', c.oid, 'usage,select,update') as anon, has_sequence_privilege('whub_app', c.oid, 'usage') as app
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind = 'S' and (n.nspname = 'bank' or c.relname in ('attempt_comments_id_seq', 'diag_classes_id_seq', 'diag_class_avg_id_seq', 'attempt_comment_history_id_seq'))`;
  ok(seq.length >= 8);
  for (const r of seq) eq([r.relname, r.anon, r.app], [r.relname, false, true]);
  await sql.begin(async (tx) => {
    await tx`set local role whub_app`;
    const [p] = await tx`insert into bank.papers (workspace_id, name) values (${WS}, '가상 역할 시험지') returning id`;
    await tx`insert into assess.diag_classes (workspace_id, grade, name) values (${WS}, '초6', '가상역할반')`;
    await tx`delete from bank.papers where id = ${p.id}`;
  });
  await rejects(sql.begin(async (tx) => { await tx`set local role anon`; await tx`select 1 from bank.papers limit 1`; }), /permission denied/);
  await rejects(sql.begin(async (tx) => { await tx`set local role anon`; await tx`select 1 from assess.diag_classes limit 1`; }), /permission denied/);
}});

Deno.test({ name: "다시 실행해도 같음: 자료·영역·제약 수 그대로", ...opts, fn: async () => {
  const p = await paper({ name: "가상 그대로" });
  const before = await sql`select count(*)::int as n from pg_constraint where connamespace in ('bank'::regnamespace, 'assess'::regnamespace)`;
  await sql.unsafe(await Deno.readTextFile(MIG)).simple();
  await sql.unsafe(await Deno.readTextFile(MIG)).simple();
  const after = await sql`select count(*)::int as n from pg_constraint where connamespace in ('bank'::regnamespace, 'assess'::regnamespace)`;
  eq(after[0].n, before[0].n, "제약 수 같음");
  eq((await sql`select name from bank.papers where id = ${p}`)[0].name, "가상 그대로");
  const r = await sql`select count(*)::int as n from core.workspace_areas where area in ('scores_diag', 'bank') and ready`;
  eq(r[0].n, 0);
}});

Deno.test({ name: "0035 코멘트 내역 제약: 종류·영역 짝 · 영역 목록 · 까닭(teacher·ai) · 글 길이 · 응시 줄을 정말 지우면 함께 지워짐 · whub_app 으로 쓰기, anon 은 못 읽음", ...opts, fn: async () => {
  const [as] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title) values (${WS}, 'diag', 2031, '가상 내역 진단') returning id`;
  const [at] = await sql`insert into assess.attempts (assessment_id, taker_name) values (${as.id}, '가상내역') returning id`;
  const h = (o: Row) => sql`insert into assess.attempt_comment_history ${sql({ attempt_id: at.id, kind: "overall", body: "가상 옛 글", ...o } as Record<string, string>)} returning id`;
  await h({});
  await h({ kind: "section", section: "Reading", why: "ai", source: "ai" });
  await rejects(h({ kind: "section" }), /attempt_comment_history_kind_section/);
  await rejects(h({ kind: "note", section: "Reading" }), /attempt_comment_history_kind_section/);
  await rejects(h({ kind: "section", section: "Speaking" }), /attempt_comment_history_section_check/);
  await rejects(h({ why: "auto" }), /attempt_comment_history_why_check/);
  await rejects(h({ source: "robot" }), /attempt_comment_history_source_check/);
  await rejects(h({ body: "가".repeat(10001) }), /attempt_comment_history_body_check/);
  await rejects(h({ kind: "memo" }), /attempt_comment_history_kind_check/);
  await sql.begin(async (tx) => {
    await tx`set local role whub_app`;
    await tx`insert into assess.attempt_comment_history (attempt_id, kind, body) values (${at.id}, 'note', '가상 역할 내역')`;
  });
  await rejects(sql.begin(async (tx) => { await tx`set local role anon`; await tx`select 1 from assess.attempt_comment_history limit 1`; }), /permission denied/);
  eq((await sql`select count(*)::int as n from assess.attempt_comment_history where attempt_id = ${at.id}`)[0].n, 3);
  await sql`delete from assess.attempts where id = ${at.id}`;
  eq((await sql`select count(*)::int as n from assess.attempt_comment_history where attempt_id = ${at.id}`)[0].n, 0, "응시 줄과 함께 지워짐");
}});

Deno.test({ name: "0035 다시 실행해도 같음 · 더하기만(새 표 하나, 있는 표·자료를 고치거나 지우지 않음, 영역 켜지 않음)", ...opts, fn: async () => {
  const [as] = await sql`insert into assess.assessments (workspace_id, kind, school_year, title) values (${WS}, 'diag', 2032, '가상 다시 실행') returning id`;
  const [at] = await sql`insert into assess.attempts (assessment_id, taker_name) values (${as.id}, '가상다시') returning id`;
  const [x] = await sql`insert into assess.attempt_comment_history (attempt_id, kind, body) values (${at.id}, 'overall', '가상 남는 글') returning id`;
  const before = await sql`select count(*)::int as n from pg_constraint where connamespace = 'assess'::regnamespace`;
  await sql.unsafe(await Deno.readTextFile(MIG35)).simple();
  await sql.unsafe(await Deno.readTextFile(MIG35)).simple();
  eq((await sql`select count(*)::int as n from pg_constraint where connamespace = 'assess'::regnamespace`)[0].n, before[0].n, "제약 수 같음");
  eq((await sql`select body from assess.attempt_comment_history where id = ${x.id}`)[0].body, "가상 남는 글");
  const pol = await sql`select count(*)::int as n from pg_policies where schemaname = 'assess' and tablename = 'attempt_comment_history'`;
  eq(pol[0].n, 1, "정책 하나(다시 실행해도 늘지 않음)");
  const body = (await Deno.readTextFile(MIG35)).split(/\r?\n/).filter((l) => !l.trimStart().startsWith("--")).join("\n");
  for (const m of body.matchAll(/\b(alter table|create table if not exists|drop table|insert into|update|delete from|truncate)\s+([a-z_]+)\.(\w+)/gi)) {
    ok(m[2] === "assess" && m[3] === "attempt_comment_history", `0035 가 다른 표를 건드림: ${m[0]}`);
  }
  ok(!/\bdrop\s+(table|column|schema|constraint)\b|\bdelete\s+from\b|\btruncate\b|\bupdate\s+\w+\.\w+\s+set\b|workspace_areas/i.test(body), "지우기·고치기·영역 줄 없음");
}});

// 검수 Rv282 2: 앞선 판의 0034(kind 에 attempts 가 없던 제약)를 이미 넣은 DB 에 지금 0034 를 다시 넣으면 제약이 다섯 종류로 맞춰져야 한다(표가 있어 create 가 건너뛰어도)
const MIG34 = new URL("../../supabase/migrations/0034_diag_trash.sql", import.meta.url);
Deno.test({ name: "0034 다시 넣기: 옛 제약(attempts 없음)이 있던 DB 도 다섯 종류로 맞춤 · 두 번 넣어도 같음 · 자료 그대로", ...opts, fn: async () => {
  const def = async () => (await sql`select pg_get_constraintdef(oid) as d, convalidated as v from pg_constraint where conrelid = 'bank.trash'::regclass and conname = 'trash_kind_check'`)[0];
  const n0 = (await sql`select count(*)::int as n from bank.trash`)[0].n;
  await sql.begin(async (tx) => {
    await tx`alter table bank.trash drop constraint trash_kind_check`;
    await tx`alter table bank.trash add constraint trash_kind_check check (kind in ('question', 'bundle', 'clear', 'records')) not valid`; // 앞선 판의 제약 흉내(지금 자료에 attempts 가 있어도 들어가게)
  });
  ok(!(await def()).d.includes("attempts"), "옛 제약 흉내");
  await sql.unsafe(await Deno.readTextFile(MIG34)).simple();
  await sql.unsafe(await Deno.readTextFile(MIG34)).simple();
  const d = await def();
  for (const k of ["question", "bundle", "clear", "records", "attempts"]) ok(d.d.includes(`'${k}'`), `${k} 를 받음: ${d.d}`);
  eq(d.v, true, "모든 줄을 확인한 제약");
  eq((await sql`select count(*)::int as n from bank.trash`)[0].n, n0, "자료 그대로");
}});

// 검수 Rv285 3: 이미 다섯 종류 제약이면 다시 붙이지 않고(표 다시 검사 없음), 잠금을 5초 넘게 기다리면 멈추고 아무것도 바꾸지 않는다
Deno.test({ name: "0034 다시 넣기: 맞는 제약은 그대로(다시 붙이지 않음) · 표가 잠겨 있으면 5초 뒤 멈추고 바뀐 것 없음", ...opts, fn: async () => {
  const oid = async () => (await sql`select oid::int as o from pg_constraint where conrelid = 'bank.trash'::regclass and conname = 'trash_kind_check'`)[0].o as number;
  const o0 = await oid();
  await sql.unsafe(await Deno.readTextFile(MIG34)).simple();
  eq(await oid(), o0, "맞는 제약은 다시 붙이지 않음");
  const other = postgres(DB_URL, { prepare: false, max: 1, onnotice: () => {} });
  try {
    await sql.begin(async (tx) => { // 옛 제약 흉내(다시 붙여야 하는 상태)
      await tx`alter table bank.trash drop constraint trash_kind_check`;
      await tx`alter table bank.trash add constraint trash_kind_check check (kind in ('question', 'bundle', 'clear', 'records')) not valid`;
    });
    const o1 = await oid();
    let code = "";
    const t0 = Date.now();
    await other.begin(async (tx) => {
      await tx`lock table bank.trash in access share mode`; // 오래 읽는 거래 흉내
      await sql.unsafe(await Deno.readTextFile(MIG34)).simple().catch((e) => { code = String(e?.code ?? e); });
    });
    eq(code, "55P03", "잠금 기다림 한도");
    ok(Date.now() - t0 < 15_000, "오래 기다리지 않음");
    eq(await oid(), o1, "멈춘 판은 아무것도 바꾸지 않음");
    eq((await sql`show lock_timeout`)[0].lock_timeout, "0", "한도 설정도 되돌림");
    await sql.unsafe(await Deno.readTextFile(MIG34)).simple(); // 조용할 때 다시 넣으면 맞춰짐
    ok((await sql`select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'bank.trash'::regclass and conname = 'trash_kind_check'`)[0].d.includes("'attempts'"));
  } finally { await other.end(); }
}});

Deno.test({ name: "기존 것을 바꾸지 않음: 0031 은 bank 밖에는 assess 칸·제약·새 표 더하기만, 지우기·고치기·영역 켜기 없음", ...opts, fn: async () => {
  const body = (await Deno.readTextFile(MIG)).split(/\r?\n/).filter((l) => !l.trimStart().startsWith("--")).join("\n");
  for (const m of body.matchAll(/\b(alter table|create table if not exists|drop table|insert into|update|delete from|truncate)\s+([a-z_]+)\.(\w+)/gi)) {
    const [, verb, sch, t] = m;
    ok(sch === "bank" || (sch === "assess" && (/^create table/i.test(verb) ? ["attempt_comments", "diag_classes", "diag_class_avg"].includes(t) : /^alter table/i.test(verb) && ["items", "attempts", "item_scores", "attempt_comments", "diag_classes", "diag_class_avg"].includes(t))),
      `0031 이 ${sch}.${t} 를 건드림: ${m[0]}`);
  }
  for (const m of body.matchAll(/alter table assess\.(items|attempts|item_scores) (\w+ \w+)/g)) ok(["add column", "add constraint"].includes(m[2]), `기존 표는 더하기만: ${m[0]}`);
  ok(!/\bdrop\s+(table|column|schema|constraint)\b|\bdelete\s+from\b|\btruncate\b|\bupdate\s+\w+\.\w+\s+set\b|workspace_areas/i.test(body), "지우기·고치기·영역 줄 없음");
  await sql.end();
}});
