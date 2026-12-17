// 온라인 진단 옛 자료 옮기기 — 실제 시험 DB(0001~0031)에서 SQL 어댑터(tools/migrate/diag_store_sql.ts) 끝까지. 가상 13종 자료만.
//   WHUB_TEST_SLOT=1 bash -c 'source tests/local/slot.sh && bash tests/local/db_reset.sh' && cd tests/migrate && WHUB_TEST_SLOT=1 deno test -A diag_db_test.ts
// ① plan → run(시험 실행, 되돌림) → run --apply → compare(같음) → 다시 run(넣기·고치기·지우기 0) → undo(옮긴 줄 0 남음) → run → compare(같음)
// ② 원본 한 칸 바뀜(고치기 1) · 원본에서 줄 빠짐(지우기) · 사람이 고친 줄(건너뜀, 되돌리기에서 그 줄과 부모 시험지를 남김) · 사람이 만든 문항(부모 시험지 남김)
// 끝나면 옮긴 줄·사람 흉내 줄을 지워 빈 DB 로 돌려 둔다.
import "../local/guard_first.ts"; // 맨 앞: 시험 DB 지킴이
import { deepStrictEqual, ok, strictEqual } from "node:assert";
import postgres from "postgres";
import { compareDiag, sha256 } from "../../tools/migrate/diag_compare.ts";
import { projectDiag } from "../../tools/migrate/diag_project.ts";
import { type DiagSource, KINDS, parseDiag, type Records } from "../../tools/migrate/diag_sheet.ts";
import { type DiagStore, planDiag, runDiag, undoDiag } from "../../tools/migrate/diag_store.ts";
import { sqlStore } from "../../tools/migrate/diag_store_sql.ts";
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
const records = async (): Promise<Records> => projectDiag(parseDiag(await source()).records, "2026-12-17").records;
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
    strictEqual(await count("select count(*) as n from bank.questions"), 2); // 고친 문항 + 사람이 만든 문항
    strictEqual(await count("select count(*) as n from bank.papers"), 2);
    strictEqual(await count("select count(*) as n from assess.attempts"), 0);
    strictEqual(await count("select count(*) as n from bank.bundles"), 1);
    strictEqual(await count("select count(*) as n from bank.media"), 1);
    strictEqual(await migrated(), 5);
    ok(!JSON.stringify(u).includes(gone.data.body as string));

    // 정리: 사람 흉내 줄·남긴 시험지·장부 지움 → 빈 DB
    await sql`delete from bank.questions`;
    await sql`delete from bank.bundles`;
    await sql`delete from bank.media`;
    const as = await sql`delete from bank.papers returning assessment_id`;
    await sql`delete from assess.assessments where id = any(${as.map((x) => x.assessment_id)}::bigint[])`;
    await sql`delete from core.migration_rows where job like 'diag\\_%'`;
    await empty();
    await sql.end({ timeout: 5 });
  },
});
