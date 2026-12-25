// 온라인 진단 옛 자료 옮기기 — 실제 시험 DB(0001~0031)에서 SQL 어댑터(tools/migrate/diag_store_sql.ts) 끝까지. 가상 14종 자료만.
//   WHUB_TEST_SLOT=1 bash -c 'source tests/local/slot.sh && bash tests/local/db_reset.sh' && cd tests/migrate && WHUB_TEST_SLOT=1 deno test -A diag_db_test.ts
// ① plan → run(시험 실행, 되돌림) → run --apply → compare(같음) → 다시 run(넣기·고치기·지우기 0) → undo(옮긴 줄 0 남음) → run → compare(같음)
// ② 원본 한 칸 바뀜(고치기 1) · 원본에서 줄 빠짐(지우기) · 사람이 고친 줄(건너뜀, 되돌리기에서 그 줄과 부모 시험지를 남김) · 사람이 만든 문항(부모 시험지 남김)
//   남긴 시험지는 그 아래 옮긴 문항·묶음·미디어도 함께 남김(Rv272 M1)
// ③ 소수 둘째 자리 값 반올림·개수(Rv272 M2) · 운영 응시 문항(bank_question_id)이 가리키는 옮긴 문항 → 시험지 통째로 남김, 번호 빈틈 없음(Rv272 M1)
// ⑤ AI 지시문 같은 key 가 이미 있으면 건너뜀(개수) · 사람이 새 판을 낸 key 는 덮지도 되돌리기로 지우지도 않음 · 응시 코드만 발급된 시험지는 되돌리기가 남김(Rv274 낮음 5)
// ⑥ 옛 시트에서 응시·문항 줄을 지운 뒤 다시 돌려도 학생ID·문항번호로 같은 줄을 찾음
// ⑦ 학생과 이은 응시는 되돌리기·다시 돌리기가 지우지 않음(관리 › 같은 학생 확인에서 이은 것)
// ④ 같은 이관 둘을 동시에 돌려도 응시가 두 벌 들어가지 않음(Rv272 L1 — 권고 잠금)
// 끝나면 옮긴 줄·사람 흉내 줄을 지워 빈 DB 로 돌려 둔다.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import postgres from "postgres";
import { compareDiag, sha256 } from "../../tools/migrate/diag_compare.ts";
import { breakdown8b, parentKey, projectDiag, ROUND1, round1 } from "../../tools/migrate/diag_project.ts";
import { type DiagSource, KINDS, parseDiag, type Records } from "../../tools/migrate/diag_sheet.ts";
import { type DiagStore, planDiag, runDiag, undoDiag } from "../../tools/migrate/diag_store.ts";
import { splitWarning } from "../../tools/migrate/diag.ts";
import { sqlStore } from "../../tools/migrate/diag_store_sql.ts";
import { BY, WS } from "../../tools/migrate/diag_sql_write.ts";
import { fakeSource, studentNames } from "./diag_kit.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const T = { sanitizeResources: false, sanitizeOps: false };

/** 가상 받은 것. 미디어 지문은 DB 가 받는 꼴(64자 16진수)로 바꾼다 */
async function source(): Promise<DiagSource> {
  const src = fakeSource(7);
  const all = [...src.folders, ...src.backups].flatMap((f) => [...f.images, ...f.audios]);
  for (const m of [...all, ...src.brand]) m.sha256 = await sha256(`가상 ${m.drive_id} ${m.name}`);
  return src;
}
const records = async (): Promise<Records> => projectDiag(parseDiag(await source()).records, 2026).records;
const readAll = (store: DiagStore) => store.transaction(async (tx) => {
  const t = {} as Records;
  for (const k of KINDS) t[k] = await tx.read(k);
  return t;
}, false);
const count = async (q: string) => Number((await sql.unsafe(q))[0].n);
const migrated = () => count("select count(*) as n from core.migration_rows where job like 'diag\\_%'");
const total = (rs: Records) => KINDS.reduce((a, k) => a + rs[k].length, 0);
const TABLES = ["bank.papers", "bank.questions", "bank.bundles", "bank.media", "assess.diag_classes", "assess.diag_class_avg", "assess.attempt_comments", "assess.item_scores", "assess.items"];
/** 옮긴 것이 하나도 없는지(표마다) */
async function empty() {
  strictEqual(await migrated(), 0);
  for (const t of TABLES) strictEqual(await count(`select count(*) as n from ${t}`), 0, t);
  strictEqual(await count("select count(*) as n from assess.assessments where kind = 'diag'"), 0);
  strictEqual(await count("select count(*) as n from assess.attempts where kind = 'diag'"), 0);
  strictEqual(await count("select count(*) as n from ai.prompts where area = 'diag'"), 0);
}
/** 옮긴 줄 수가 원본과 같은지(표마다) */
async function counts(src: Records) {
  strictEqual(await count("select count(*) as n from bank.papers where deleted_at is null"), src.papers.length);
  strictEqual(await count("select count(*) as n from bank.papers where deleted_at is not null"), src.deleted_papers.length);
  strictEqual(await count("select count(*) as n from bank.questions"), src.questions.length);
  strictEqual(await count("select count(*) as n from bank.bundles"), src.bundles.length);
  strictEqual(await count("select count(*) as n from bank.media where kind <> 'brand'"), src.media.length);
  strictEqual(await count("select count(*) as n from bank.media where kind = 'brand'"), src.brand.length);
  strictEqual(await count("select count(*) as n from assess.attempts where kind = 'diag'"), src.attempts.length);
  strictEqual(await count("select count(*) as n from assess.attempt_comments"), src.comments.length);
  strictEqual(await count("select count(*) as n from assess.item_scores"), src.item_details.reduce((a, r) => a + (r.data.items as unknown[]).length, 0));
  strictEqual(await count("select count(*) as n from ai.prompts where area = 'diag'"), src.prompts.length);
  strictEqual(await migrated(), total(src));
}

Deno.test({
  ...T, name: "① plan → run(시험) → run --apply → compare 같음 → 다시 run 멱등 → undo 0 남음 → run → compare 같음",
  async fn() {
    await empty();
    const src = await records(), store = sqlStore(URL), n = total(src);
    ok(n > 100, `가상 줄 수 ${n}`);
    strictEqual(src.settings.length, 0); // 설정은 옮기지 않음(diag_project.ts EXCLUDED)

    deepStrictEqual((await planDiag(store, src)).total, { insert: n, update: 0, same: 0, remove: 0, skip: 0 });
    await empty();

    const dry = await runDiag(store, src, false);
    strictEqual(dry.applied, false);
    strictEqual(dry.compare.result, "같음", dry.compare.summary);
    await empty(); // 시험 실행은 되돌림

    const r1 = await runDiag(store, src, true);
    strictEqual(r1.compare.result, "같음", r1.compare.summary);
    deepStrictEqual(r1.plan.total, { insert: n, update: 0, same: 0, remove: 0, skip: 0 });
    await counts(src);
    // 8-B 가 읽는 꼴(대조 Mx8B X1·X2·X3): 제출함 · 확정 · score_breakdown {sections: {K: {s, m}}, difficulties, mode}
    strictEqual(await count(`select count(*) as n from assess.attempts where kind = 'diag' and (status <> 'submitted' or grade_status <> 'confirmed' or source <> 'legacy'
      or jsonb_typeof(score_breakdown->'sections'->'Grammar'->'s') <> 'number' or jsonb_typeof(score_breakdown->'difficulties') <> 'object')`), 0);

    // compare: DB 에서 직접 다시 읽어 개수·sha256 전수 대조
    const c1 = await compareDiag(src, await readAll(store));
    ok(c1.ok, c1.summary);
    // 보고 글에 학생 이름이 없음
    const names = studentNames(await source());
    for (const nm of names) ok(!JSON.stringify(c1).includes(nm));

    // 다시 run: 넣기·고치기·지우기 0(중복 0)
    const r2 = await runDiag(store, src, true);
    deepStrictEqual(r2.plan.total, { insert: 0, update: 0, same: n, remove: 0, skip: 0 });
    await counts(src);

    // undo 시험 실행은 아무것도 지우지 않음 → undo 는 옮긴 줄을 모두 지움(0 남음)
    const u0 = await undoDiag(store, false);
    strictEqual(Object.values(u0.removed).reduce((a, x) => a + x, 0), n);
    await counts(src);
    const u1 = await undoDiag(store, true);
    strictEqual(Object.values(u1.removed).reduce((a, x) => a + x, 0), n);
    deepStrictEqual(u1.kept_touched, {});
    await empty();

    // 다시 run → compare 같음
    const r3 = await runDiag(store, src, true);
    strictEqual(r3.plan.total.insert, n);
    ok((await compareDiag(src, await readAll(store))).ok);
    await counts(src);
  },
});

Deno.test({
  ...T, name: "② 원본 바뀜(고치기)·빠짐(지우기) · 사람이 고친 줄과 사람이 만든 문항은 건너뛰고 되돌리기에서 부모와 함께 남김",
  async fn() {
    const store = sqlStore(URL), base = await records(), n = total(base);
    if (await migrated() === 0) await runDiag(store, base, true);

    // 원본 한 칸 바뀜 + 코멘트 한 줄 빠짐 → 고치기 1 · 지우기 1
    const src = structuredClone(base);
    src.questions[0].data.title = "가상 질문 바뀜";
    const gone = src.comments.pop()!;
    const r = await runDiag(store, src, true);
    deepStrictEqual(r.plan.total, { insert: 0, update: 1, same: n - 2, remove: 1, skip: 0 });
    ok(r.compare.ok, r.compare.summary);
    strictEqual(await count("select count(*) as n from assess.attempt_comments"), src.comments.length);

    // 사람이 옮긴 문항 하나를 고침(다른 시험지의 문항) → 원본이 그 줄을 바꿔도 건너뜀
    const q = src.questions.find((x) => String(x.data.paper) !== String(src.questions[0].data.paper))!;
    const [{ wid }] = await sql`select wid::float8 as wid from core.migration_rows where job = 'diag_questions' and key = ${q.key}`;
    await sql`update bank.questions set title_html = '선생님이 고침', ver = ver + 1, updated_by = 'teacher' where id = ${wid}`;
    const src2 = structuredClone(src);
    src2.questions.find((x) => x.key === q.key)!.data.title = "원본도 바뀜";
    const r2 = await runDiag(store, src2, true);
    deepStrictEqual(r2.plan.total, { insert: 0, update: 0, same: total(src2) - 1, remove: 0, skip: 1 });
    deepStrictEqual(r2.plan.kinds.find((k) => k.kind === "questions")!.skip_keys, [q.key]);
    strictEqual(r2.skipped_diff, 1);
    strictEqual((await sql`select title_html from bank.questions where id = ${wid}`)[0].title_html, "선생님이 고침");

    // 사람이 화면에서 만든 문항(장부 밖)이 붙은 시험지도 남김
    const p0 = String(src.questions[0].data.paper);
    const [{ wid: pid }] = await sql`select wid::float8 as wid from core.migration_rows where key = ${p0} and job in ('diag_papers', 'diag_deleted_papers')`;
    await sql`insert into bank.questions (paper_id, no, section, title_html) values (${pid}, 999, 'Grammar', '선생님이 만든 문항')`;

    const u = await undoDiag(store, true);
    // 고친 문항 → 그 문항의 묶음 → 묶음 오디오 미디어 → 두 시험지(고친 문항의 것 · 사람이 만든 문항이 붙은 것)
    deepStrictEqual(u.kept_touched, { 문항: 1, 묶음: 1, 미디어: 1, 시험지: 2 });
    ok(u.kept_keys.includes(q.key) && u.kept_keys.includes(p0) && u.kept_keys.includes(String(q.data.paper)));
    // 남긴 두 시험지는 시험지 단위로 남김: 그 아래 옮긴 문항·묶음·미디어도 모두 남는다(Rv272 M1). 응시는 지운다
    const kp = new Set([p0, String(q.data.paper)]), inKp = (r: { data: Record<string, unknown> }) => kp.has(String(r.data.paper));
    const [kq, kb, km] = [src2.questions.filter(inKp).length, src2.bundles.filter(inKp).length, src2.media.filter(inKp).length];
    deepStrictEqual(u.kept_with_paper, Object.fromEntries(([["미디어", km - 1], ["묶음", kb - 1], ["문항", kq - 1]] as const).filter(([, v]) => v > 0)));
    strictEqual(await count("select count(*) as n from bank.questions"), kq + 1); // 두 시험지의 옮긴 문항 + 사람이 만든 문항
    strictEqual(await count("select count(*) as n from bank.papers"), 2);
    strictEqual(await count("select count(*) as n from assess.attempts"), 0);
    strictEqual(await count("select count(*) as n from bank.bundles"), kb);
    strictEqual(await count("select count(*) as n from bank.media"), km); // 로고·배너는 시험지 것이 아니라 지움
    strictEqual(await migrated(), 2 + kq + kb + km);
    ok(!JSON.stringify(u).includes(gone.data.body as string));

    // 정리: 사람 흉내 줄·남긴 시험지·장부 지움 → 빈 DB
    await sql`delete from bank.questions`;
    await sql`delete from bank.bundles`;
    await sql`delete from bank.media`;
    const as = await sql`delete from bank.papers returning assessment_id`;
    await sql`delete from assess.assessments where id = any(${as.map((x) => x.assessment_id)}::bigint[])`;
    await sql`delete from core.migration_rows where job like 'diag\\_%'`;
    await empty();
  },
});

/** 시험지 key → 그 시험지에 옮긴 문항 번호(정렬) */
const nosOf = async (paperKey: string) => {
  const [{ wid }] = await sql`select wid::float8 as wid from core.migration_rows where key = ${paperKey} and job in ('diag_papers', 'diag_deleted_papers')`;
  return { pid: wid as number, nos: (await sql`select no from bank.questions where paper_id = ${wid} order by no`).map((r) => Number(r.no)) };
};

Deno.test({
  ...T, name: "③ 소수 둘째 자리 값은 첫째 자리로 반올림해 세고 run 이 멈추지 않음(M2) · 운영 응시 문항이 가리키는 옮긴 문항의 시험지는 문항 번호 빈틈 없이 통째로 남김(M1)",
  async fn() {
    await empty();
    // 반올림 규칙: PostgreSQL numeric(n,1) 과 같게 10진 글자 기준·0.5 는 0 에서 먼 쪽
    let c = 0;
    const r1 = (v: unknown) => round1(v, () => c++);
    deepStrictEqual([r1(72.45), r1(1.25), r1(2.05), r1(0.04), r1(3), r1(7.5), r1(null), r1("가")], [72.5, 1.3, 2.1, 0, 3, 7.5, null, "가"]);
    strictEqual(c, 4);
    // 영역·난이도 점수 꼴 바꾸기(Mx8B X2): 값 그대로 · 둘 다 빈 키는 뺌 · 한쪽 빈 것은 0 으로 채우고 셈
    let h = 0;
    deepStrictEqual(breakdown8b({ section: { Grammar: [3, 5], Writing: [null, null], Reading: [2, null] }, difficulty: { 상: [1.5, 2] } }, () => h++),
      { sections: { Grammar: { s: 3, m: 5 }, Reading: { s: 2, m: 0 } }, difficulties: { 상: { s: 1.5, m: 2 } }, mode: "legacy" });
    strictEqual(h, 1);
    strictEqual(breakdown8b(null, () => h++), null);

    // 원본에 소수 둘째 자리 값: 학급 평균 · 문항 배점 · 응시 총점·만점 · 문항별 배점·점수
    const raw = parseDiag(await source()).records;
    raw.class_avg[0].data.listening = 72.45;
    raw.questions[0].data.score = 2.25;
    Object.assign(raw.attempts[0].data, { total: 10.05, max: 20.25 });
    const it = (raw.item_details[0].data.items as Record<string, unknown>[])[0];
    Object.assign(it, { max: 1.25, score: 1.25 });
    const { records: src, dropped } = projectDiag(raw, 2026);
    strictEqual(dropped[ROUND1], 6);
    strictEqual(src.class_avg[0].data.listening, 72.5);
    const store = sqlStore(URL);
    const r = await runDiag(store, src, true);
    ok(r.compare.ok, r.compare.summary); // 전에는 여기서 차이로 run 전체가 멈췄다
    strictEqual(Number((await sql`select listening from assess.diag_class_avg where grade = ${src.class_avg[0].data.grade} and class_name = ${src.class_avg[0].data.class_name}`)[0].listening), 72.5);
    deepStrictEqual((await runDiag(store, src, true)).plan.total.update, 0); // 다시 돌려도 같음

    // 운영(8-B) 응시의 시험 시점 문항이 옮긴 문항 하나를 가리킴 → 그 문항·시험지는 고친 것 → undo 가 시험지 단위로 남김
    const pk = String(src.questions[0].data.paper), before = await nosOf(pk);
    ok(before.nos.length >= 2, "문항이 둘 이상인 시험지");
    const mid = src.questions.filter((x) => String(x.data.paper) === pk)[1];
    const [{ wid: qid }] = await sql`select wid::float8 as wid from core.migration_rows where job = 'diag_questions' and key = ${mid.key}`;
    const [{ aid }] = await sql`select assessment_id::float8 as aid from bank.papers where id = ${before.pid}`;
    const [{ sec }] = await sql`select id::float8 as sec from assess.sections where assessment_id = ${aid} limit 1`;
    await sql`insert into assess.items (assessment_id, section_id, no, area, max, bank_question_id) values (${aid}, ${sec}, '운영1', 'Grammar', 1, ${qid})`;

    const plan = await planDiag(store, src);
    strictEqual(plan.total.skip, 0); // 원본과 같으니 건너뛸 것은 없음(고친 것 표시는 되돌리기·쓰기에서만 쓰임)
    const u = await undoDiag(store, true);
    strictEqual(u.kept_touched["시험지"], 1);
    ok(u.kept_keys.includes(pk) && u.kept_keys.includes(mid.key));
    const after = await nosOf(pk);
    deepStrictEqual(after.nos, before.nos); // 번호 빈틈 없음(전에는 가리킨 문항 하나만 남았다)
    deepStrictEqual(after.nos, after.nos.map((_, i) => i + 1));
    strictEqual(await count(`select count(*) as n from assess.items where bank_question_id = ${qid}`), 1); // 문제은행 연결 그대로
    strictEqual(await count("select count(*) as n from bank.papers"), 1);
    strictEqual(await count("select count(*) as n from bank.bundles"), src.bundles.filter((x) => String(x.data.paper) === pk).length);
    strictEqual(await count("select count(*) as n from assess.attempts"), 0);

    // 정리 → 빈 DB
    await sql`delete from assess.items`;
    await sql`delete from bank.questions`;
    await sql`delete from bank.bundles`;
    await sql`delete from bank.media`;
    const as = await sql`delete from bank.papers returning assessment_id`;
    await sql`delete from assess.assessments where id = any(${as.map((x) => x.assessment_id)}::bigint[])`;
    await sql`delete from core.migration_rows where job like 'diag\\_%'`;
    await empty();
  },
});

Deno.test({
  ...T, name: "⑦ 학생과 이은 응시: 다시 돌려도 그대로 두고, 되돌리기가 그 응시 · 문항 점수 · 코멘트 · 시험지를 남김. 잇기를 풀면 모두 지움",
  async fn() {
    await empty();
    const store = sqlStore(URL), src = await records();
    await runDiag(store, src, true);
    // 코멘트가 있는 응시 하나를 가상 학생과 잇는다(다른 칸은 그대로)
    const ak = parentKey("comments", src.comments[0].key)!, det = src.item_details.find((r) => parentKey("item_details", r.key) === ak)!;
    const cs = src.comments.filter((r) => parentKey("comments", r.key) === ak);
    const [{ wid }] = await sql`select wid::float8 as wid from core.migration_rows where job = 'diag_attempts' and key = ${ak}`;
    const [{ id: sid }] = await sql`insert into people.students (workspace_id, name, created_by, updated_by) values (${WS}, '가상이음', 'test', 'test') returning id::text as id`;
    await sql`update assess.attempts set student_id = ${sid}::uuid, ver = ver + 1 where id = ${wid}`;
    const kids = async () => [await count(`select count(*) as n from assess.item_scores where attempt_id = ${wid}`), await count(`select count(*) as n from assess.attempt_comments where attempt_id = ${wid}`)];
    const before = await kids();
    ok(before[0] > 0 && before[1] === cs.length);

    // 원본에서 그 응시가 빠져도 지우지 않고 건너뜀
    const less = structuredClone(src);
    less.attempts = less.attempts.filter((r) => r.key !== ak);
    less.item_details = less.item_details.filter((r) => r.key !== det.key);
    less.comments = less.comments.filter((r) => !cs.some((c) => c.key === r.key));
    const r = await runDiag(store, less, true);
    deepStrictEqual([r.plan.total.remove, r.plan.kinds.find((k) => k.kind === "attempts")!.skip_keys], [0, [ak]]);
    deepStrictEqual(await kids(), before);

    const u = await undoDiag(store, true);
    deepStrictEqual([u.kept_touched["응시 줄"], u.kept_touched["시험지"] ?? u.kept_touched["지운 시험지(백업)"]], [1, 1]);
    strictEqual((await sql`select student_id::text as s from assess.attempts`).map((x) => x.s).join(), sid); // 이은 응시만 남음
    deepStrictEqual(await kids(), before);

    // 잇기를 풀면 옮긴 그대로라 모두 지워짐
    await sql`update assess.attempts set student_id = null where id = ${wid}`;
    deepStrictEqual((await undoDiag(store, true)).kept_touched, {});
    await sql`delete from people.students where id = ${sid}::uuid`;
    await empty();
  },
});

Deno.test({
  ...T, name: "⑤ AI 지시문: 같은 key 가 이미 있으면 덮지도 겹치지도 않고 건너뜀(개수) · 응시 코드만 발급된 시험지는 되돌리기가 멈추지 않고 남김(Rv274 낮음 5)",
  async fn() {
    await empty();
    const store = sqlStore(URL), src = await records();
    const prompts = async () => (await sql`select key, version, content, created_by from ai.prompts where workspace_id = ${WS} and area = 'diag' order by key, version`)
      .map((x) => [x.key, x.version, x.created_by === BY ? "옮김" : x.content]);
    // 옮기기 전에 사람이 지시문 화면에서 종합 코멘트를 저장해 둠 → 그 key 는 건너뜀
    await sql`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${WS}, 'diag', 'overall', 1, '가상 사람 종합 지시문', '', 'teacher')`;
    const r1 = await runDiag(store, src, true);
    const k1 = r1.plan.kinds.find((k) => k.kind === "prompts")!;
    deepStrictEqual([k1.insert, k1.skip, k1.skip_keys, r1.skipped_diff], [3, 1, ["prompt:overall"], 1]);
    deepStrictEqual(await prompts(), [["common", 1, "옮김"], ["grade", 1, "옮김"], ["overall", 1, "가상 사람 종합 지시문"], ["section", 1, "옮김"]]);
    // 다시 돌려도 같음(넣기 0 · 건너뜀 1)
    const k2 = (await runDiag(store, src, true)).plan.kinds.find((k) => k.kind === "prompts")!;
    deepStrictEqual([k2.insert, k2.update, k2.same, k2.skip], [0, 0, 3, 1]);

    // 옮긴 key 에 사람이 새 판을 저장 → 원본이 바뀌어도 옮긴 판을 덮지 않음, 되돌리기도 그 key 는 남김(이력이 끊기지 않게)
    await sql`insert into ai.prompts (workspace_id, area, key, version, content, note, created_by) values (${WS}, 'diag', 'grade', 2, '가상 사람 채점 지시문 score', '', 'teacher')`;
    const src2 = structuredClone(src);
    src2.prompts.find((x) => x.key === "prompt:grade")!.data.text = "가상 원본 바뀜 score";
    const k3 = (await runDiag(store, src2, true)).plan.kinds.find((k) => k.kind === "prompts")!;
    deepStrictEqual([k3.update, k3.skip, k3.skip_keys], [0, 2, ["prompt:grade", "prompt:overall"]]);
    deepStrictEqual(await prompts(), [["common", 1, "옮김"], ["grade", 1, "옮김"], ["grade", 2, "가상 사람 채점 지시문 score"], ["overall", 1, "가상 사람 종합 지시문"], ["section", 1, "옮김"]]);

    // 응시 코드만 발급된 시험지(응시 줄 없음). 0032 표가 없는 DB 면 같은 모양으로 잠깐 만든다(시험 끝에 지움)
    const made = !(await sql`select to_regclass('assess.diag_sessions') is not null as ok`)[0].ok;
    if (made) await sql`create table assess.diag_sessions (id bigserial primary key, paper_id bigint not null references bank.papers(id))`;
    const p0 = src.papers[0].key;
    const [{ wid: pid }] = await sql`select wid::float8 as wid from core.migration_rows where job = 'diag_papers' and key = ${p0}`;
    // 0032 표가 이미 있으면 not null 칸(작업공간·코드 지문·응시자 이름·코드 끝 시각)까지 가상값으로 채운다
    if (made) await sql`insert into assess.diag_sessions (paper_id) values (${pid})`;
    else {
      await sql`insert into assess.diag_sessions (workspace_id, paper_id, code_hash, taker_name, code_expires_at)
        values (${WS}, ${pid}, ${"a".repeat(64)}, '가상응시자', now() + interval '1 day')`;
    }
    const u = await undoDiag(store, true); // 전에는 FK 오류로 되돌리기 전체가 멈췄다
    deepStrictEqual([u.kept_touched["시험지"], u.kept_touched["AI 지시문"]], [1, 1]);
    ok(u.kept_keys.includes(p0) && u.kept_keys.includes("prompt:grade"));
    strictEqual(await count("select count(*) as n from bank.papers"), 1);
    strictEqual(await count("select count(*) as n from assess.attempts"), 0);
    deepStrictEqual(await prompts(), [["grade", 1, "옮김"], ["grade", 2, "가상 사람 채점 지시문 score"], ["overall", 1, "가상 사람 종합 지시문"]]);

    // 정리 → 빈 DB
    if (made) await sql`drop table assess.diag_sessions`;
    else await sql`delete from assess.diag_sessions where paper_id = ${pid}`;
    await sql`delete from ai.prompts where workspace_id = ${WS} and area = 'diag'`;
    await sql`delete from assess.items`;
    await sql`delete from bank.questions`;
    await sql`delete from bank.bundles`;
    await sql`delete from bank.media`;
    const as = await sql`delete from bank.papers returning assessment_id`;
    await sql`delete from assess.assessments where id = any(${as.map((x) => x.assessment_id)}::bigint[])`;
    await sql`delete from core.migration_rows where job like 'diag\\_%'`;
    await empty();
  },
});

Deno.test({
  ...T, name: "⑥ 옛 시트에서 줄을 지운 뒤 다시 돌리기: 응시·문항을 학생ID·문항번호로 찾아 새 사이트에서 고친 줄은 그대로, 뒤 줄은 빠지지 않음",
  async fn() {
    await empty();
    const store = sqlStore(URL), src = await source(), proj = () => projectDiag(parseDiag(src).records, 2026).records;
    await runDiag(store, proj(), true);
    const st = src.folders[0].students![0].rows, qs = src.folders[0].bank![0].rows;
    const [aid] = (await sql`select assessment_id::float8 as a from bank.papers p where exists (select 1 from assess.attempts x where x.assessment_id = p.assessment_id
      and x.taker_name = ${String(st[4][2])})`).map((r) => r.a);
    await sql`update assess.attempts set class_name = '사람이 고친 반' where assessment_id = ${aid} and legacy_ref = ${String(st[4][1])}`;
    await sql`update bank.questions q set model_answer = '사람이 고친 답' from bank.papers p where p.id = q.paper_id and p.assessment_id = ${aid} and q.no = ${Number(qs[8][0])}`;
    const scores = () => count(`select count(*) as n from assess.item_scores s join assess.attempts a on a.id = s.attempt_id where a.assessment_id = ${aid}`);
    const was = await scores(), per = JSON.parse(String(st[2][4])).length;
    st.splice(2, 1); qs.splice(7, 1); // 응시·문항 모두 고친 줄보다 앞의 한 줄
    const r = await runDiag(store, proj(), true);
    strictEqual(r.plan.total.insert, 0);
    deepStrictEqual((await sql`select legacy_ref, taker_name from assess.attempts where assessment_id = ${aid} order by legacy_ref`).map((x) => [x.legacy_ref, x.taker_name]),
      st.slice(1).map((x) => [String(x[1]), String(x[2])]).sort());
    strictEqual(await count(`select count(*) as n from assess.attempts where assessment_id = ${aid} and class_name = '사람이 고친 반'`), 1);
    deepStrictEqual((await sql`select q.no from bank.questions q join bank.papers p on p.id = q.paper_id where p.assessment_id = ${aid} order by q.no`).map((x) => Number(x.no)),
      qs.slice(1).map((x) => Number(x[0])));
    strictEqual(await count("select count(*) as n from bank.questions where model_answer = '사람이 고친 답'"), 1);
    strictEqual(await scores(), was - per);
    // 새 시트 줄 차례(회차 계산에 씀)도 따라옴 — 고치지 않은 줄만
    deepStrictEqual((await sql`select legacy_ref from assess.attempts where assessment_id = ${aid} and class_name <> '사람이 고친 반' order by legacy_row`).map((x) => x.legacy_ref),
      st.slice(1).map((x) => String(x[1])).filter((x) => x !== String(st[3][1])));
    // 정리: 옮긴 줄은 되돌리기로, 남은 것(사람이 고친 줄과 그 시험지)은 지워 빈 DB 로
    await undoDiag(store, true);
    await sql`delete from bank.questions`;
    await sql`delete from bank.bundles`;
    await sql`delete from bank.media`;
    const as = await sql`delete from bank.papers returning assessment_id`;
    await sql`delete from assess.assessments where id = any(${as.map((x) => x.assessment_id)}::bigint[])`;
    await sql`delete from core.migration_rows where job like 'diag\\_%'`;
    await empty();
  },
});

Deno.test({
  ...T, name: "⑧ 문항별상세의 빈 영역·난이도로 갈린 문항 줄: 다시 옮기면 점수 줄은 지우지 않고 고쳐 이음 · 미리보기 수 = 실제 수 · 문항마다 한 줄 · 사람이 고친 응시는 그대로",
  async fn() {
    await empty();
    const store = sqlStore(URL), raw = parseDiag(await source()).records;
    const papers = [...new Set(raw.item_details.map((r) => String(r.data.paper)))], of = (p: string) => raw.item_details.filter((r) => r.data.paper === p);
    // 시험지 0: 응시 둘만 빈칸(제 문항 줄이 따로 있음) · 시험지 1: 모든 응시가 빈칸(제 문항 줄이 아직 없음)
    const blank = [...of(papers[0]).slice(0, 2), ...of(papers[1])], n0 = (of(papers[0])[0].data.items as unknown[]).length, n1 = (of(papers[1])[0].data.items as unknown[]).length, a1 = of(papers[1]).length;
    for (const r of blank) for (const x of r.data.items as Record<string, unknown>[]) Object.assign(x, { section: "", difficulty: "" });
    const { records: src, filled } = projectDiag(raw, 2026);
    deepStrictEqual(filled, { attempts: 2 + a1, rows: 2 * n0 + a1 * n1, left_blank: 0 });
    // 고치기 전 도구가 넣은 꼴: 빈칸 그대로
    const old = structuredClone(src), bk = new Set(blank.map((r) => r.key));
    for (const r of old.item_details) if (bk.has(r.key)) for (const x of r.data.items as Record<string, unknown>[]) Object.assign(x, { section: "", difficulty: "" });
    await runDiag(store, old, true);
    const aidOf = async (p: string) => Number((await sql`select b.assessment_id::float8 as a from core.migration_rows m join bank.papers b on b.id = m.wid where m.key = ${p} and m.job in ('diag_papers', 'diag_deleted_papers')`)[0].a);
    const [x0, x1] = [await aidOf(papers[0]), await aidOf(papers[1])];
    const itemsN = (a: number) => count(`select count(*) as n from assess.items where assessment_id = ${a}`);
    const stat = (a: number) => sql`select i.no, count(distinct i.id)::int as lines, count(*)::int as n from assess.item_scores s join assess.items i on i.id = s.item_id where i.assessment_id = ${a} group by i.no`;
    const snap = async () => JSON.stringify(await sql`select s.attempt_id, i.no, s.score, s.answer, s.correct, s.ai_graded, s.feedback from assess.item_scores s join assess.items i on i.id = s.item_id order by 1, i.sort`);
    const before = await snap();
    deepStrictEqual([await itemsN(x0), await itemsN(x1), (await stat(x0)).every((r) => r.lines === 2)], [2 * n0, n1, true]); // 갈린 상태
    strictEqual((await compareDiag(src, await readAll(store))).kinds.find((k) => k.kind === "item_details")!.differ_n, 2 + a1); // 대조도 같은 규칙으로 봄

    // 미리보기: 쓰지 않고 수만
    const want = { scores_relinked: 2 * n0 + a1 * n1, scores_changed: 0, scores_inserted: 0, scores_deleted: 0, items_inserted: n1, items_deleted: n0 + n1 };
    const plan = await planDiag(store, src);
    deepStrictEqual(plan.details, want);
    deepStrictEqual([plan.total.insert, plan.total.update, plan.total.remove, plan.total.skip], [0, 2 + a1, 0, 0]);
    deepStrictEqual([await itemsN(x0), await itemsN(x1), await snap()], [2 * n0, n1, before]);
    deepStrictEqual((await runDiag(store, src, false)).plan.details, want); // 시험 실행도 되돌림
    deepStrictEqual([await itemsN(x0), await itemsN(x1), await snap()], [2 * n0, n1, before]);

    // 선생님이 응시 하나의 점수를 고쳤으면 그 응시는 건드리지 않음 → 그 응시만 갈린 채 남고 건너뜀으로 알림
    const tk = blank[0].key, [{ wid }] = await sql`select wid::float8 as wid from core.migration_rows where job = 'diag_item_details' and key = ${tk}`;
    const [t] = await sql`update assess.item_scores set feedback = '가상 선생님 글' where attempt_id = ${wid} and item_id = (select min(item_id) from assess.item_scores where attempt_id = ${wid}) returning item_id`;
    const p2 = await planDiag(store, src);
    deepStrictEqual([p2.kinds.find((k) => k.kind === "item_details")!.skip_keys, p2.details], [[tk], { ...want, scores_relinked: n0 + a1 * n1, items_deleted: n1 }]);
    await sql`update assess.item_scores set feedback = '' where attempt_id = ${wid} and item_id = ${t.item_id}`;

    // 건너뛰어 두 줄로 남는 수를 미리보기에서 알림: 고친 응시 1건(위) · 학생과 먼저 이은 응시(아래). 이미 옳은 응시를 이은 것은 세지 않음
    deepStrictEqual(p2.left_split, { attempts: 1, linked: 0, scores: n0, items: n0 });
    ok(/두 줄로 남는 것 1건\(학생과 이은 것 0 · 사람이 고친 것 1\)/.test(splitWarning(p2.left_split)!) && !/잇기를 풀고/.test(splitWarning(p2.left_split)!));
    const [stu] = await sql`insert into people.students (workspace_id, name, created_by) values ('yonsei', '가상잇기먼저', 'test') returning id`;
    const okKey = of(papers[0])[2].key, widOf = async (k: string) => Number((await sql`select wid::float8 as wid from core.migration_rows where job = 'diag_item_details' and key = ${k}`)[0].wid);
    const linkTo = async (k: string, v: string | null) => { await sql`update assess.attempts set student_id = ${v} where id = ${await widOf(k)}`; };
    await linkTo(okKey, stu.id);
    deepStrictEqual((await planDiag(store, src)).left_split, { attempts: 0, linked: 0, scores: 0, items: 0 });
    await linkTo(okKey, null);
    await linkTo(blank[1].key, stu.id);
    const p3 = await planDiag(store, src), r3 = await runDiag(store, src, false);
    deepStrictEqual([p3.left_split, r3.plan.left_split], [{ attempts: 1, linked: 1, scores: n0, items: n0 }, p3.left_split], "시험 실행도 같은 수");
    ok(new RegExp(`경고: .*두 줄로 남는 것 1건\\(학생과 이은 것 1 · 사람이 고친 것 0\\).*점수 줄 ${n0} · 지우지 못하는 겹친 문항 줄 ${n0}\\..*잇기를 풀고`).test(splitWarning(p3.left_split)!), splitWarning(p3.left_split)!);
    await linkTo(blank[1].key, null); // 잇기를 풀면 다시 고칠 수 있음
    await sql`delete from people.students where id = ${stu.id}`;
    const p4 = await planDiag(store, src);
    deepStrictEqual([p4.details, p4.left_split!.attempts, splitWarning(p4.left_split)], [want, 0, null]);

    // 실제: 점수·답은 그대로, 문항마다 한 줄. 다시 돌리면 바뀌는 것 0
    const r = await runDiag(store, src, true);
    deepStrictEqual([r.plan.details, r.compare.ok], [want, true]);
    deepStrictEqual([await itemsN(x0), await itemsN(x1), await snap()], [n0, n1, before]);
    ok((await stat(x0)).every((s) => s.lines === 1 && s.n === of(papers[0]).length));
    strictEqual(await count("select count(*) as n from assess.items where area = '' or difficulty = ''"), 0);
    const again = await runDiag(store, src, true);
    deepStrictEqual([again.plan.total.update, Object.values(again.plan.details!).reduce((a, x) => a + x, 0)], [0, 0]);

    // 점수 하나 바뀜 · 문항 하나 빠짐(뒤 문항 차례가 밀림) · 응시 하나 빠짐도 미리보기 수와 실제 수가 같음(다르면 runDiag 가 멈춤)
    const src2 = structuredClone(src), d0 = src2.item_details.filter((d) => d.data.paper === papers[0]);
    const first = (d0[0].data.items as Record<string, unknown>[])[0];
    first.score = Number(first.score) + 0.5;
    (d0[1].data.items as unknown[]).splice(3, 1);
    src2.item_details = src2.item_details.filter((d) => d !== d0[2]);
    const r2 = await runDiag(store, src2, true);
    ok(r2.compare.ok, r2.compare.summary);
    deepStrictEqual([r2.plan.details!.scores_changed, r2.plan.details!.scores_relinked], [1, 0]);
    strictEqual(r2.plan.details!.scores_deleted, n0 + 1 + (n0 - 4)); // 빠진 응시 · 빠진 문항 · 차례가 밀린 문항(새 줄로 넣음)
    strictEqual(r2.plan.details!.scores_inserted, n0 - 4);

    await undoDiag(store, true);
    await empty();
  },
});

Deno.test({
  ...T, name: "④ 같은 이관 둘이 겹쳐도 하나씩 돈다(Rv272 L1): 이미 옮긴 시험지에 새 응시 하나를 더하는 다시 돌리기 둘 → 응시 한 벌만 · 장부 밖 줄 0",
  async fn() {
    await empty();
    const store = sqlStore(URL), base = await records();
    await runDiag(store, base, true);
    const src = structuredClone(base), a0 = src.attempts[0];
    src.attempts.push({ key: a0.key.replace(/:\d+$/, ":9999"), data: structuredClone(a0.data) });
    const [r1, r2] = await Promise.all([runDiag(store, src, true), runDiag(store, src, true)]);
    deepStrictEqual([r1.plan.total.insert, r2.plan.total.insert].sort(), [0, 1]); // 뒤의 것은 앞 것의 장부를 보고 넣지 않음
    ok(r1.compare.ok && r2.compare.ok);
    strictEqual(await count("select count(*) as n from assess.attempts where kind = 'diag'"), src.attempts.length);
    strictEqual(await count("select count(*) as n from assess.attempts a where kind = 'diag' and not exists (select 1 from core.migration_rows m where m.job = 'diag_attempts' and m.wid = a.id)"), 0);
    strictEqual(await migrated(), total(src));

    // 정리 → 빈 DB
    await undoDiag(store, true);
    await empty();
    await sql.end({ timeout: 5 });
  },
});
