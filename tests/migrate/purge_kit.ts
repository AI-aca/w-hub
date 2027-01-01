// 옮기기 시험용: W-HUB 화면의 [완전히 삭제]가 남기는 모습(서버 areas/admission/purge.ts — 서버 시험 admission_purge_test.ts ⑧이 진짜 기록을 봄)을 흉내 내고,
//   옮기기를 다시 돌려도 그 줄이 되살아나지 않는지 본다. 자료는 부르는 시험의 가상 자료뿐.
import type postgres from "postgres";
import { extract, load, preview, type LoadOpt, type Target } from "../../tools/migrate/run.ts";
import type { ExtractResult, Job } from "../../tools/migrate/lib.ts";
import { type FileRule, pairsOf } from "../../tools/migrate/record_files_copy.ts";
import { loadOver } from "./conflict_kit.ts";

const TABLES = ["record_files", "exemplar_files", "materials"] as const;
/** 지문(core.migration_rows)이 없는 옛 줄로 만든다 */
export const dropPrints = (sql: postgres.Sql, job: string, keys: string[]) => sql`delete from core.migration_rows where job = ${job} and key in ${sql(keys)}`;
/** 줄을 삭제한 모습: 진단 · 저장한 사례가 있으면 줄이 '원본 삭제됨'으로 남고, 없으면 줄까지 사라진다. log = 시작 기록도 남김 */
export async function purgeLike(sql: postgres.Sql, keys: string[], log: boolean): Promise<void> {
  for (const k of keys) {
    if (log) await sql`insert into core.audit_log (email, action, detail, workspace_id, area) values ('test-human', '가상 완전히 삭제 시작', ${sql.json({ legacy_key: k })}, 'weiz', 'admission')`;
    await sql`update admission.record_files f set status = 'archived', storage_path = null, parsed_text = '', sha256 = '', file_size = 0 where legacy_key = ${k} and exists (select 1 from admission.diagnoses d where d.record_file_id = f.id)`;
    await sql`update admission.exemplar_files f set status = 'archived', storage_path = 'purged/' || id, parsed_text = null, sha256 = '', file_size = 0 where legacy_key = ${k} and exists (select 1 from admission.exemplars e where e.file_id = f.id)`;
    await sql`delete from admission.record_files f where legacy_key = ${k} and not exists (select 1 from admission.diagnoses d where d.record_file_id = f.id)`;
    await sql`delete from admission.exemplar_files f where legacy_key = ${k} and not exists (select 1 from admission.exemplars e where e.file_id = f.id)`;
    await sql`delete from admission.materials where legacy_key = ${k}`;
  }
}
/** 그 열쇠의 줄들이 지금 어떤 모습인지(없으면 빠짐) */
export async function rowsOf(sql: postgres.Sql, keys: string[]): Promise<Record<string, [string, string | null]>> {
  const out: Record<string, [string, string | null]> = {};
  for (const t of TABLES) for (const r of await sql`select legacy_key, status, storage_path from ${sql(`admission.${t}`)} where legacy_key in ${sql(keys)}`) out[r.legacy_key] = [r.status, r.storage_path];
  return out;
}
/** 앞 시험들이 남긴 부딪힘 수를 미리 보기에서 읽어 그만큼만 넘기고 넣는다 */
export async function loadAsIs(job: Job, url: Target, data: ExtractResult, opt: LoadOpt) {
  // deno-lint-ignore no-explicit-any
  const n = Number(((await preview(job, url, data, opt.opts)) as any).catchup.total.conflict ?? 0);
  return n ? await loadOver(n, job, url, data, opt) : await load(job, url, data, opt);
}
export const dropPurgeLogs = (sql: postgres.Sql) => sql`delete from core.audit_log where email = 'test-human' and action = '가상 완전히 삭제 시작'`;

/** 과학고 · 외고가 같이 쓰는 한 바퀴: 생기부 줄 하나(진단이 없게 만들어 줄까지 삭제) · 입학요강 줄 하나 */
export async function purgeStep(sql: postgres.Sql, eq: (a: unknown, b: unknown, m?: string) => void, o: { job: Job; url: string; opts: LoadOpt["opts"]; ref: { rec: string; mat: string }; fileRules: FileRule[];
  // deno-lint-ignore no-explicit-any
  compare: (d: ExtractResult) => Promise<any> }): Promise<void> {
  const d = await extract(o.job, o.url), go = () => loadAsIs(o.job, o.url, d, { apply: true, runBy: "test", opts: o.opts });
  await go();
  const pick = async (t: string, ref: string) => String((await sql`select legacy_key from ${sql(`admission.${t}`)} where legacy_key like ${ref + "%"} and storage_path is not null order by id limit 1`)[0].legacy_key);
  const rec = await pick("record_files", o.ref.rec), mat = await pick("materials", o.ref.mat), keys = [rec, mat], print = ["parsed:" + rec.slice(o.ref.rec.length)];
  const cut = () => sql`update admission.diagnoses set record_file_id = null where record_file_id = (select id from admission.record_files where legacy_key = ${rec})`;
  const diffs0 = (await o.compare(d)).diffs;
  await cut(); await purgeLike(sql, keys, false); await dropPrints(sql, o.job.id, print);
  await go();
  eq(Object.keys(await rowsOf(sql, keys)).length, 2, "재현: 삭제 기록이 없으면 둘 다 다시 들어옴");
  await cut(); await purgeLike(sql, keys, true); await dropPrints(sql, o.job.id, print);
  // deno-lint-ignore no-explicit-any
  const p = await preview(o.job, o.url, d, o.opts) as any;
  eq([p.record_pdf.purged, p.rows.obj.purged], [1, 1], "미리 보기 건수");
  await go();
  eq(await rowsOf(sql, keys), {}, "다시 돌려도 들어오지 않음");
  const ids = keys.map((k, i) => k.slice([o.ref.rec, o.ref.mat][i].length));
  eq((await pairsOf(sql, d, o.fileRules)).filter((x) => ids.includes(x.old_id)), [], "PDF 를 다시 올리지 않음");
  eq((await o.compare(d)).diffs, diffs0, "전수 대조가 '없음'으로 세지 않음");
  await dropPurgeLogs(sql);
}

/** 과학고 · 외고가 같이 쓰는 한 바퀴: 학교별 자소서 문항을 화면에서 지우면(서버 areas/admission/sciset.ts 의 기록) 다시 옮겨도 되살아나지 않는다. 기록이 없으면 전처럼 들어온다 */
export async function essaySchoolStep(sql: postgres.Sql, eq: (a: unknown, b: unknown, m?: string) => void, o: { job: Job; url: string; opts: LoadOpt["opts"]; ws: string; by: string;
  // deno-lint-ignore no-explicit-any
  compare: (d: ExtractResult) => Promise<any> }): Promise<void> {
  const d = await extract(o.job, o.url), go = () => loadAsIs(o.job, o.url, d, { apply: true, runBy: "test", opts: o.opts });
  const list = async () => (await sql`select school_name, school_year from admission.essay_schools where workspace_id = ${o.ws} and updated_by = ${o.by} order by 1, 2`).map((r) => [r.school_name, r.school_year]);
  await go();
  const all = await list(), [name, year] = all[0], diffs0 = (await o.compare(d)).diffs;
  const cut = () => sql`delete from admission.essay_schools where workspace_id = ${o.ws} and school_name = ${name} and school_year is not distinct from ${year} returning id::int as id`;
  await cut();
  await go();
  eq(await list(), all, "지운 기록이 없으면 전처럼 들어옴");
  const [{ id }] = await cut();
  const log = (school_year: number | null, ws: string) => sql`insert into core.audit_log (email, action, detail, workspace_id, area) values ('test-human', '자소서 문항 지우기', ${sql.json({ id, school: name, school_year })}, ${ws}, 'admission')`;
  await log((year ?? 2030) + 1, o.ws); // 다른 학년도 · 다른 작업공간의 기록은 상관없음
  await log(year, o.ws === "weiz" ? "yonsei" : "weiz");
  // deno-lint-ignore no-explicit-any
  const gone = async () => ((await preview(o.job, o.url, d, o.opts)) as any).removed_essay_schools;
  eq(await gone(), []);
  await log(year, o.ws);
  eq(await gone(), [{ school: name, year }], "미리 보기가 알림");
  await go();
  eq(await list(), all.slice(1), "다시 돌려도 들어오지 않음");
  eq((await o.compare(d)).diffs, diffs0, "전수 대조가 '없음'으로 세지 않음");
  await sql`delete from core.audit_log where email = 'test-human' and action = '자소서 문항 지우기'`;
}
