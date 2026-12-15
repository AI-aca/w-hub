// 일일보고서 옛 자료 옮기기 — 시험 DB 에서 끝까지(가상 엑셀만). 대조표 65 6-1~6-6, 총괄 기본값 12-15.
//   bash tests/local/db_reset.sh && cd tests/migrate && deno test -A daily_test.ts
// 미리 보기(쓰지 않음) → 시험 실행(되돌림) → 넣기 → 다시 넣어도 그대로 → 엑셀 한 칸 고침·한 줄 없앰 → W-HUB 에서 고친 줄은 덮지 않고 멈춤 →
// 범위(--from·--to) · 잇기·마감 끄기 → 실서버 막기(--live-ok) → 되돌리기. 넣은 줄로 다시 센 학생수 = 엑셀 탭 숫자.
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import postgres from "postgres";
import { DailyCalc } from "../../supabase/functions/api/lib/daily_calc.ts";
import { prepare } from "../../tools/migrate/daily.ts";
import { compareDaily, readDb } from "../../tools/migrate/daily_compare.ts";
import { entryText, type LegacyEntry, LEGACY_BY, parseAll, parseMonth } from "../../tools/migrate/daily_sheet.ts";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import job, { LIVE_OK } from "../../tools/migrate/jobs/daily.ts";
import preActs from "../../supabase/functions/api/areas/daily/pre.ts";
import { assertLiveOk, load, preview, undo } from "../../tools/migrate/run.ts";
import { type Day, genDays, monthFile, rng, xlsxBytesOf } from "./daily_kit.ts";

const URL = Deno.env.get("SUPABASE_DB_URL") ?? "postgres://postgres@localhost:5433/postgres";
const sql = postgres(URL, { prepare: false, max: 1, onnotice: () => {} });
const TODAY = "2026-04-10";
// deno-lint-ignore no-explicit-any
type J = any;

/** 가상 석 달(1~3월). 잇기 시험용: 가등록 → 뒤 등록(이어짐) · 같은 이름 가등록 둘 → 등록 하나(못 정함) · 가등록만(뒤 등록 없음) */
function months() {
  const rand = rng(21);
  const ds = ["2026-01", "2026-02", "2026-03"].map((m, i) => genDays(m, rand, i === 0 ? "2026-01-05" : null));
  const L = (kind: "in" | "pre", name: string) => ({ kind, course: 0, name, school: "가상중", grade: 2, cls: "8A월", fin: kind === "in" ? 300000 : null, fout: null, memo: "" });
  ds[0][2].lines.push(L("pre", "가상잇기1")); ds[1][3].lines.push(L("in", "가상잇기1"));
  ds[0][4].lines.push(L("pre", "가상둘")); ds[0][6].lines.push(L("pre", "가상둘")); ds[1][5].lines.push(L("in", "가상둘"));
  ds[2][1].lines.push(L("pre", "가상혼자"));
  return ds;
}
function files(ds: Day[][]): Uint8Array[] {
  let start = [120, 12, 6];
  return ds.map((d, i) => { const f = monthFile(`2026-0${i + 1}`, d, start); start = f.end; return xlsxBytesOf(f.sheets); });
}
const run = async (fs: Uint8Array[], args: string[] = [], apply = true) => {
  const { data, opts, summary } = await prepare(fs, args, TODAY);
  return { r: await load(job, URL, data, { apply, runBy: "daily_test", opts }), data, summary };
};
const dbEntries = async () => (await sql`select legacy_key, day::text as day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort, pre_id, ver
  from daily.entries where workspace_id = 'yonsei' and legacy_key like 'daily:%' order by legacy_key`) as J[];
const count = async (t: string) => Number((await sql.unsafe(`select count(*) as n from daily.${t} where workspace_id = 'yonsei'`))[0].n);

async function clean() {
  await sql`update daily.entries set pre_id = null where workspace_id = 'yonsei'`;
  for (const t of ["entries", "expenses", "baselines", "month_close", "change_log"]) await sql.unsafe(`delete from daily.${t} where workspace_id = 'yonsei'`);
}

Deno.test({ name: "옮기기: 미리 보기 · 시험 실행 · 넣기 · 다시 넣기 · 고침 · 없앰 · 멈춤 · 범위 · 실서버 막기 · 되돌리기", sanitizeResources: false, sanitizeOps: false, fn: async () => {
  await clean();
  const ds = months(), fs = files(ds);
  // 미리 보기(쓰지 않음)
  const pre = await prepare(fs, [], TODAY);
  const n = pre.data.check.entries;
  ok(n > 300, "석 달 가상 줄");
  deepStrictEqual(pre.summary.pre.ambiguous, 2, "같은 이름 가등록 둘 → 못 정함");
  ok(pre.summary.pre.linked >= 1);
  deepStrictEqual(pre.summary.close, ["2026-01-01", "2026-02-01", "2026-03-01"]);
  deepStrictEqual(pre.summary.tab_diffs, []);
  ok(pre.summary.missing_days.length > 0, "쉬는 날(탭 없음)이 날짜로 나옴");
  const pv = await preview(job, URL, pre.data, pre.opts) as J;
  deepStrictEqual([pv.entries_new, pv.entries_same, pv.closes_new], [n, 0, 3]);
  deepStrictEqual(await count("entries"), 0, "미리 보기는 쓰지 않음");
  // 시험 실행(되돌림)
  const dry = await run(fs, [], false);
  deepStrictEqual(dry.r.target_check, pre.data.check);
  deepStrictEqual(await count("entries"), 0, "시험 실행은 되돌림");
  // 넣기
  const a = await run(fs);
  deepStrictEqual(a.r.target_check, a.data.check);
  const rows = await dbEntries();
  deepStrictEqual(rows.length, n);
  // 줄 내용 지문: DB 에서 다시 읽은 줄 = 엑셀에서 바꾼 줄
  const back = rows.map((r): LegacyEntry => ({ legacy_key: r.legacy_key, day: r.day, kind: r.kind, course: r.course, student_name: r.student_name, school_name: r.school_name,
    grade: r.grade, class_name: r.class_name, amount: r.amount, memo: r.memo, sort: r.sort }));
  const want = (pre.data.rows as J[]).filter((x) => x.t === "entry").map((x): LegacyEntry => ({ legacy_key: x.k, day: x.day, kind: x.kind, course: x.course, student_name: x.name,
    school_name: x.school, grade: x.grade, class_name: x.cls, amount: x.amount, memo: x.memo, sort: x.sort })).sort((p, q) => p.legacy_key.localeCompare(q.legacy_key));
  deepStrictEqual(back.map(entryText), want.map(entryText));
  // 넣은 줄로 다시 센 학생수 = 엑셀 탭(시트 방식) 숫자: 3월 말 당일
  const [b] = await sql`select day::text as day, regular, special, separate from daily.baselines where workspace_id = 'yonsei'`;
  const calc = new DailyCalc([b as J], rows.map((r) => ({ day: r.day, kind: r.kind, course: r.course, amount: r.amount })));
  const lastTab = ds[2][ds[2].length - 1].day;
  const s = [120, 12, 6];
  for (const d of ds.flat()) for (const l of d.lines) if (l.course != null && (l.kind === "in" || l.kind === "out")) s[l.course] += l.kind === "in" ? 1 : -1;
  deepStrictEqual([calc.countsAt(lastTab)!.regular, calc.countsAt(lastTab)!.special, calc.countsAt(lastTab)!.separate], s);
  // 전수 대조(daily_compare.ts): 넣은 직후 차이 0 → DB 한 칸 고침·한 줄 지움·진단 줄 하나 더함이 그대로 드러남 → 되돌리면 다시 0
  const all = parseAll(await Promise.all(fs.map(async (b) => parseMonth(await readXlsx(b)))));
  const F = all.tabs[0].day, T = all.tabs.at(-1)!.day;
  const cmp = async () => await compareDaily(all, await readDb(sql, F, T), F, T);
  const c0 = await cmp();
  deepStrictEqual([c0.ok, c0.entries.sheet, c0.entries.db, c0.expenses.sheet === c0.expenses.db, c0.days, c0.tabs], [true, n, n, true, all.tabs.length, []]);
  const dg = rows.find((r) => r.kind === "diag")!, k1 = rows[3].legacy_key;
  const gone = rows.find((r) => r.kind === "out" && r.day !== dg.day)!, k2 = gone.legacy_key; // 다른 날 퇴원 줄 하나를 지움 → 그 날부터 당일 학생수 차이
  await sql`update daily.entries set memo = memo || ' 가상' where legacy_key = ${k1}`;
  await sql`update daily.entries set deleted_at = now() where legacy_key = ${k2}`;
  const [extra] = await sql`insert into daily.entries (workspace_id, day, kind, student_name, amount, created_by, updated_by)
    values ('yonsei', ${dg.day}, 'diag', '가상더함', 20000, 'ad@test.kr', 'ad@test.kr') returning id`;
  const c1 = await cmp();
  deepStrictEqual([c1.ok, c1.entries.differ, c1.entries.missing, c1.entries.extra], [false, [k1], [k2], []]);
  ok(c1.tabs.some((t) => t.startsWith(`${dg.day} 진단수`)), "W-HUB 에서 더한 진단 줄 → 그 날 진단수 차이");
  ok(c1.tabs.some((t) => t.startsWith(`${gone.day} 당일`)), "지운 퇴원 줄 → 그 날 당일 학생수 차이");
  ok(!JSON.stringify(c1).includes("가상학생") && !JSON.stringify(c1).includes("가상중"), "출력에 이름·학교 없음");
  await sql`update daily.entries set memo = ${rows[3].memo} where legacy_key = ${k1}`;
  await sql`update daily.entries set deleted_at = null where legacy_key = ${k2}`;
  await sql`delete from daily.entries where id = ${extra.id}`;
  deepStrictEqual((await cmp()).ok, true);
  // 잇기 · 마감 · 바뀐 내역
  const [lk] = await sql`select count(*)::int as n from daily.entries l join daily.entries p on p.id = l.pre_id where p.student_name = '가상잇기1'`;
  deepStrictEqual(lk.n, 1);
  const [two] = await sql`select count(*)::int as n from daily.entries l join daily.entries p on p.id = l.pre_id where p.student_name = '가상둘'`;
  deepStrictEqual(two.n, 0, "못 정한 것은 잇지 않음");
  deepStrictEqual((await sql`select month::text as m from daily.month_close where workspace_id = 'yonsei' and closed_by = ${LEGACY_BY} order by 1`).map((r) => r.m), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  deepStrictEqual((await sql`select kind from daily.change_log where workspace_id = 'yonsei'`).map((r) => r.kind), ["import"]);
  // 옮긴 달이 모두 마감이어도 가등록 정리('오지 않음'·되돌리기)는 됨(12-15 확인 검수 중간 1). 서버 동작을 거래 안에서 불러 보고 되돌린다(뒤 '다시 넣기'가 ver 1 에 기댐)
  const [alone] = await sql`select id::int as id, ver, day::text as day from daily.entries where workspace_id = 'yonsei' and kind = 'pre' and student_name = '가상혼자'`;
  ok((await sql`select 1 from daily.month_close where workspace_id = 'yonsei' and month = ${alone.day.slice(0, 8) + "01"}::date`).length, "가등록한 달이 마감");
  const act = (name: string) => preActs.find((a) => a.name === name)!;
  await rejects(sql.begin(async (tx) => {
    const me = { email: "daily-migrate-test@test.kr" };
    const c = await act("dailyPreClose").run({ tx, ws: "yonsei", body: { id: alone.id, ver: alone.ver }, me } as never) as J;
    ok(c.row.pre_closed && !c.conflict, "마감한 달의 가등록 오지 않음");
    const r = await act("dailyPreReopen").run({ tx, ws: "yonsei", body: { id: alone.id, ver: c.row.ver }, me } as never) as J;
    ok(!r.row.pre_closed, "되돌리기");
    throw new Error("시험 되돌림");
  }), /시험 되돌림/);
  // 다시 넣어도 그대로(ver 모두 1)
  await run(fs);
  deepStrictEqual(await count("entries"), n);
  ok((await dbEntries()).every((r) => r.ver === 1 || r.pre_id != null), "고친 것 없음(잇기 줄만 처음 넣을 때 ver 2)");
  const vers = new Map((await dbEntries()).map((r) => [r.legacy_key, r.ver]));
  // 엑셀 한 칸 고침 → 그 줄만 ver + 1 / 한 줄 없앰 → 지움
  const d0 = ds[1][2];
  d0.lines[0].memo = "가상 고친 기록";
  const gd = ds[2].find((d) => d.lines.length > 0 && d.lines.at(-1)!.name !== "가상혼자")!;
  gd.lines.pop();
  const goneKey = `daily:${gd.day}:${14 + gd.lines.length}`;
  await run(files(ds));
  const after = await dbEntries();
  deepStrictEqual(after.length, n - 1);
  deepStrictEqual(after.filter((r) => r.ver !== vers.get(r.legacy_key)).map((r) => r.memo), ["가상 고친 기록"]);
  ok(!after.some((r) => r.legacy_key === goneKey), "없앤 줄 지움");
  // W-HUB 에서 고친 옛 줄이 엑셀과 다르면 덮지 않고 멈춤(아무것도 넣지 않음)
  const k = after[0].legacy_key;
  await sql`update daily.entries set memo = '가상 W-HUB 고침', updated_by = 'ad@test.kr' where legacy_key = ${k}`;
  await rejects(run(files(ds)), /W-HUB 에서 고치거나 지운 옛 줄 1개/);
  await rejects(undo(job, URL, false), /W-HUB 에서 고친 옛 줄 1개/);
  await sql`update daily.entries set memo = (select memo from daily.entries where legacy_key = ${k}), updated_by = ${LEGACY_BY} where legacy_key = ${k}`;
  // 범위: 3월만 · 잇기·마감 끔 → 앞 달 줄·기준값은 그대로 두고 3월 범위만 대조
  const mar = await run(files(ds), ["--from=2026-03-01", "--to=2026-03-31", "--no-link-pre", "--no-close"]);
  deepStrictEqual([mar.data.check.bases, mar.data.check.closes, mar.data.check.links], [0, 0, 0]);
  deepStrictEqual(await count("baselines"), 1);
  // 실서버로 보이는 곳: --apply 에 --live-ok 가 맞아야만
  throws(() => assertLiveOk(job, "postgres://u@db.example.com:5432/x", ["--apply"]), /실서버/);
  assertLiveOk(job, "postgres://u@db.example.com:5432/x", ["--apply", `--live-ok=${LIVE_OK}`]);
  assertLiveOk(job, URL, ["--apply"]); // 내 컴퓨터 시험 DB 는 확인 글자 없이
  // 되돌리기: 시험 실행은 그대로, 실제는 옮긴 것만 지움. W-HUB 등록 줄이 옛 가등록에 이어져 있으면 멈춤
  const u0 = await undo(job, URL, false) as J;
  deepStrictEqual(u0.entries, n - 1);
  deepStrictEqual(await count("entries"), n - 1);
  const [p1] = await sql`select id from daily.entries where student_name = '가상혼자'`;
  const [mine] = await sql`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, pre_id, amount, created_by, updated_by)
    values ('yonsei', '2026-04-01', 'in', 'new', 'regular', '가상혼자', ${p1.id}, 300000, 'ad@test.kr', 'ad@test.kr') returning id`;
  await rejects(undo(job, URL, true), /W-HUB 에서 넣은 등록 줄 1개/);
  await sql`delete from daily.entries where id = ${mine.id}`;
  const u1 = await undo(job, URL, true) as J;
  deepStrictEqual([u1.entries, u1.bases, u1.closes], [n - 1, 1, 3]);
  deepStrictEqual([await count("entries"), await count("expenses"), await count("baselines"), await count("month_close")], [0, 0, 0, 0]);
  await clean();
}});


Deno.test({ name: "정리", sanitizeResources: false, sanitizeOps: false, fn: async () => { await clean(); await sql.end(); } });
