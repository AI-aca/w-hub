// 일일보고서 옛 자료 옮기기 — 시험 DB 에서 끝까지(가상 엑셀만). 대조표 65 6-1~6-6, 총괄 기본값 12-15.
//   bash tests/local/db_reset.sh && cd tests/migrate && deno test -A daily_test.ts
// 미리 보기(쓰지 않음) → 시험 실행(되돌림) → 넣기 → 전수 대조(이음·마감·주간 변화 탭 포함 — 탭이 있으면 '같음', 주 이름을 못 찾으면 '부분') → 다시 넣어도 그대로 →
// 엑셀 한 칸 고침·한 줄 없앰 → 사람이 고친 줄·사람이 마감한 달은 건너뜀(미리 보기에 줄로) · 달을 이름으로 적어야 덮음 →
// 범위(--from·--to) · 잇기·마감 끄기 → 실서버 막기(--live-ok) → 되돌리기(사람이 손댄 줄은 남기고 목록). 넣은 줄로 다시 센 학생수 = 엑셀 탭 숫자.
import "../local/guard_first.ts"; // 맨 앞: 어느 폴더에서 돌려도 시험 DB 지킴이를 거침(#169 N1)
import { deepStrictEqual, ok, rejects, throws } from "node:assert";
import postgres from "postgres";
import { DailyCalc } from "../../supabase/functions/api/lib/daily_calc.ts";
import { prepare } from "../../tools/migrate/daily.ts";
import { compareDaily, readDb, WEEKLY_NOT_CHECKED } from "../../tools/migrate/daily_compare.ts";
import { parseWeekly } from "../../tools/migrate/daily_weekly.ts";
import { entryText, type LegacyEntry, LEGACY_BY, parseAll, parseMonth, planOf } from "../../tools/migrate/daily_sheet.ts";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import job, { LIVE_OK, undoFor } from "../../tools/migrate/jobs/daily.ts";
import preActs from "../../supabase/functions/api/areas/daily/pre.ts";
import { assertLiveOk, load, preview, undo } from "../../tools/migrate/run.ts";
import { type Day, genDays, monthFile, rng, weeklyTab, weeksOf, xlsxBytesOf } from "./daily_kit.ts";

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
/** DB 전부(지운 줄 빼고)로 센 그 날 끝 학생수 */
const curAt = async (day: string) => {
  const b = await sql`select day::text as day, regular, special, separate from daily.baselines where workspace_id = 'yonsei'`;
  const e = await sql`select day::text as day, kind, course, amount from daily.entries where workspace_id = 'yonsei' and deleted_at is null`;
  return new DailyCalc(b as J, e as J).countsAt(day);
};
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
  const P = planOf(all, { today: TODAY });
  const cmp = async (plan = true) => await compareDaily(all, await readDb(sql, F, T), F, T, plan ? { links: P.links, close: P.close } : undefined);
  const c0 = await cmp();
  deepStrictEqual([c0.result, c0.ok, c0.entries.sheet, c0.entries.db, c0.expenses.sheet === c0.expenses.db, c0.days, c0.tabs, c0.months, c0.month_diffs],
    ["부분", false, n, n, true, all.tabs.length, [], 3, []]);
  deepStrictEqual(c0.not_checked, [WEEKLY_NOT_CHECKED], "주 이름을 못 찾은 주간 변화 탭만 대조 안 함(총계 탭·이음·마감은 대조함)");
  deepStrictEqual([c0.links!.sheet, c0.links!.db, c0.links!.missing_n, c0.closes!.missing], [P.links.size, P.links.size, 0, []]);
  ok(c0.summary.startsWith("대조한 것은 모두 같음"), c0.summary);
  // 주간 변화 탭까지(달마다 그 달에 걸친 주를 적은 파일) → 대조 안 한 것 없이 '같음'(명령 줄 끝 코드 0) · DB 퇴원 줄 하나를 지우면 그 날 칸과 주 끝 학생수가 '다름'
  const wks = weeksOf(ds.flat(), [120, 12, 6]);
  let st = [120, 12, 6];
  const wf = ds.map((d, i) => { const m = `2026-0${i + 1}`, f = monthFile(m, d, st, { weekly: weeklyTab(wks.filter((w) => [0, 5].some((k) => new Date(Date.parse(w.mon) + k * 86400000).toISOString().startsWith(m))), "down") }); st = f.end; return xlsxBytesOf(f.sheets); });
  const wb = (await Promise.all(wf.map(async (b, i) => parseWeekly(`2026-0${i + 1}`, await readXlsx(b))))).flat();
  const withW = async () => await compareDaily(all, await readDb(sql, F, T), F, T, { links: P.links, close: P.close }, wb);
  const w0 = await withW();
  deepStrictEqual([w0.result, w0.ok, w0.week_diffs, w0.not_checked], ["같음", true, [], []]);
  ok(w0.weeks >= 12, "석 달의 모든 주");
  const dir = await Deno.makeTempDir({ prefix: "whub-daily-weekly-" });
  const cli = async () => {
    const o = await new Deno.Command(Deno.execPath(), { args: ["run", "-A", "--config", "tools/migrate/deno.json", "tools/migrate/daily_compare.ts", `--source=${dir}`, `--target=${URL}`], cwd: new globalThis.URL("../../", import.meta.url), stdout: "piped", stderr: "piped" }).output();
    return { code: o.code, out: new TextDecoder().decode(o.stdout) + new TextDecoder().decode(o.stderr) };
  };
  const o1 = rows.find((r) => r.kind === "out" && r.day > "2026-01-20")!;
  try {
    for (const [i, b] of wf.entries()) await Deno.writeFile(`${dir}/${i + 1}.xlsx`, b);
    const c = await cli();
    ok(c.code === 0 && c.out.startsWith("전부 같음"), c.out.slice(0, 800));
    await sql`update daily.entries set deleted_at = now() where legacy_key = ${o1.legacy_key}`;
    const w1 = await withW();
    ok(w1.week_diffs.some((t) => t.startsWith(`${o1.day} 주간 변화 퇴원/휴원 ${o1.course}`)) && w1.week_diffs.some((t) => t.includes(`주 끝 학생수 ${o1.course}`)), w1.week_diffs.join("\n"));
    ok(w1.summary.includes("주간 변화 탭 숫자") && !JSON.stringify(w1).includes("가상학생"), w1.summary);
    deepStrictEqual((await cli()).code, 1);
  } finally {
    await sql`update daily.entries set deleted_at = null where legacy_key = ${o1.legacy_key}`;
    await Deno.remove(dir, { recursive: true });
  }
  // 이음을 모두 끊고 2월 마감을 지우면 ok 가 아님(#159 검수 중간 2) — 잇기·마감 선택을 안 주면 그 둘은 '대조 안 함'
  const linked = await sql`select id, pre_id from daily.entries where workspace_id = 'yonsei' and pre_id is not null`;
  await sql`update daily.entries set pre_id = null where workspace_id = 'yonsei'`;
  await sql`delete from daily.month_close where workspace_id = 'yonsei' and month = '2026-02-01'`;
  const cx = await cmp();
  deepStrictEqual([cx.result, cx.ok, cx.links!.missing_n, cx.closes!.missing], ["다름", false, P.links.size, ["2026-02-01"]]);
  ok(cx.summary.includes("가등록 잇기") && cx.summary.includes("마감 빠짐 1달"), cx.summary);
  const cn = await cmp(false);
  deepStrictEqual([cn.result, cn.links, cn.closes, cn.not_checked.length], ["부분", null, null, 2]);
  for (const l of linked) await sql`update daily.entries set pre_id = ${l.pre_id} where id = ${l.id}`;
  await sql`insert into daily.month_close (workspace_id, month, closed_by) values ('yonsei', '2026-02-01', ${LEGACY_BY})`;
  deepStrictEqual((await cmp()).result, "부분");
  const dg = rows.find((r) => r.kind === "diag")!, k1 = rows[3].legacy_key;
  const gone = rows.find((r) => r.kind === "out" && r.day !== dg.day)!, k2 = gone.legacy_key; // 다른 날 퇴원 줄 하나를 지움 → 그 날부터 당일 학생수 차이
  await sql`update daily.entries set memo = memo || ' 가상' where legacy_key = ${k1}`;
  await sql`update daily.entries set deleted_at = now() where legacy_key = ${k2}`;
  const [extra] = await sql`insert into daily.entries (workspace_id, day, kind, student_name, amount, created_by, updated_by)
    values ('yonsei', ${dg.day}, 'diag', '가상더함', 20000, 'ad@test.kr', 'ad@test.kr') returning id`;
  const c1 = await cmp();
  deepStrictEqual([c1.result, c1.entries.differ, c1.entries.missing, c1.entries.extra, c1.entries.differ_n], ["다름", [k1], [k2], [], 1]);
  ok(c1.month_diffs.length > 0, "지운 퇴원 줄·더한 진단 줄 → 총계 탭 달 숫자 차이");
  ok(c1.tabs.some((t) => t.startsWith(`${dg.day} 진단수`)), "W-HUB 에서 더한 진단 줄 → 그 날 진단수 차이");
  ok(c1.tabs.some((t) => t.startsWith(`${gone.day} 당일`)), "지운 퇴원 줄 → 그 날 당일 학생수 차이");
  ok(!JSON.stringify(c1).includes("가상학생") && !JSON.stringify(c1).includes("가상중"), "출력에 이름·학교 없음");
  await sql`update daily.entries set memo = ${rows[3].memo} where legacy_key = ${k1}`;
  await sql`update daily.entries set deleted_at = null where legacy_key = ${k2}`;
  await sql`delete from daily.entries where id = ${extra.id}`;
  deepStrictEqual((await cmp()).result, "부분");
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
  // 사람이 고친 옛 줄(#159 검수 중간 1): 엑셀과 달라도 덮지 않고 건너뜀 — 미리 보기·결과에 '건너뜀(사람이 고침)' 줄, 나머지는 넣음
  const k = after[0].legacy_key, k0 = after[0].memo;
  await sql`update daily.entries set memo = '가상 W-HUB 고침', updated_by = 'ad@test.kr' where legacy_key = ${k}`;
  const pv1 = await preview(job, URL, (await prepare(files(ds), [], TODAY)).data, (await prepare(files(ds), [], TODAY)).opts) as J;
  deepStrictEqual([pv1.entries_changed, pv1.skipped["사람이 고침"], pv1.lines], [0, 1, [`${k} 바뀜: 기록 → 건너뜀(사람이 고침)`]]);
  const h1 = await run(files(ds));
  deepStrictEqual([(h1.r.report as J).skipped["사람이 고침"], (await sql`select memo from daily.entries where legacy_key = ${k}`)[0].memo], [1, "가상 W-HUB 고침"]);
  // 사람이 마감한 달(검수 예): 1~3월을 사람이 마감한 것으로 → 엑셀 2월 신규 줄 하나를 퇴원으로 고침 → 미리 보기는 '바뀜'으로 세고 줄로 보이며 건너뜀(2·3월)
  await sql`update daily.entries set memo = ${k0}, updated_by = ${LEGACY_BY} where legacy_key = ${k}`;
  await sql`update daily.month_close set closed_by = 'ad@test.kr' where workspace_id = 'yonsei'`;
  const fi = ds[1].findIndex((d) => d.lines.some((l) => l.kind === "in")), li = ds[1][fi].lines.findIndex((l) => l.kind === "in");
  const fk = `daily:${ds[1][fi].day}:${14 + li}`, mEnd = ds[2].at(-1)!.day, cur0 = await curAt(mEnd);
  const L0 = { ...ds[1][fi].lines[li] };
  Object.assign(ds[1][fi].lines[li], { kind: "out", fout: L0.fin, fin: null }); // 금액은 그대로(수강료IN → OUT 칸)
  const pvOf = async (args: string[] = []) => { const q = await prepare(files(ds), args, TODAY); return await preview(job, URL, q.data, q.opts) as J; };
  const pv2 = await pvOf();
  const co = ["정규", "특강", "별도"][ds[1][fi].lines[li].course!];
  deepStrictEqual([pv2.entries_changed, pv2.entries_same, pv2.skipped["사람이 마감한 달"], pv2.skipped_months], [0, n - 2, 1, ["2026-02", "2026-03"]]);
  ok(pv2.lines.includes(`${fk} 바뀜: 구분 신규/재등록→퇴원/휴원 → 건너뜀(사람이 마감한 달 2026-02·2026-03)`), JSON.stringify(pv2.lines));
  ok(!JSON.stringify(pv2).includes("가상학생") && !JSON.stringify(pv2).includes("가상중"), "미리 보기에 이름·학교 없음");
  const h2 = await run(files(ds));
  deepStrictEqual([(h2.r.report as J).skipped["사람이 마감한 달"], await curAt(mEnd)], [1, cur0], "사람이 마감한 3월 숫자 그대로");
  // 달을 이름으로 적어야 덮음 — 2월만 적으면 3월(뒤 달 학생수가 바뀜) 때문에 여전히 건너뜀, 둘 다 적으면 넣음
  deepStrictEqual((await pvOf(["--overwrite-closed=2026-02"])).skipped_months, ["2026-03"]);
  await rejects(prepare(files(ds), ["--overwrite-closed=2026-2"], TODAY), /YYYY-MM/);
  const pv3 = await pvOf(["--overwrite-closed=2026-02,2026-03"]);
  deepStrictEqual([pv3.entries_changed, pv3.skipped["사람이 마감한 달"]], [1, 0]);
  ok(pv3.changed_in_closed.includes("2026-03(사람이 마감 — 덮기로 적음)"), JSON.stringify(pv3.changed_in_closed));
  deepStrictEqual(pv3.lines, [`${fk} 바뀜: 구분 신규/재등록→퇴원/휴원`]);
  await run(files(ds), ["--overwrite-closed=2026-02,2026-03"]);
  const c3 = await curAt(mEnd), ci = ({ 정규: "regular", 특강: "special", 별도: "separate" } as Record<string, "regular" | "special" | "separate">)[co];
  deepStrictEqual(c3![ci], cur0![ci] - 2, "덮기로 적은 뒤에는 3월 말 그 유형 학생수 −2(신규 하나가 퇴원으로)");
  // 옮긴 표시로 닫은 달은 덮지만 미리 보기가 그 달을 적음: 되돌려 넣기(마감을 옮긴 표시로)
  await sql`update daily.month_close set closed_by = ${LEGACY_BY} where workspace_id = 'yonsei'`;
  ds[1][fi].lines[li] = L0;
  const pv4 = await pvOf();
  deepStrictEqual([pv4.entries_changed, pv4.skipped["사람이 마감한 달"]], [1, 0]);
  ok(pv4.changed_in_closed.includes("2026-02(옮긴 표시로 마감)"), JSON.stringify(pv4.changed_in_closed));
  await run(files(ds));
  deepStrictEqual(await curAt(mEnd), cur0);
  // 범위: 3월만 · 잇기·마감 끔 → 앞 달 줄·기준값은 그대로 두고 3월 범위만 대조
  const mar = await run(files(ds), ["--from=2026-03-01", "--to=2026-03-31", "--no-link-pre", "--no-close"]);
  deepStrictEqual([mar.data.check.bases, mar.data.check.closes, mar.data.check.links], [0, 0, 0]);
  deepStrictEqual(await count("baselines"), 1);
  // 실서버로 보이는 곳: --apply 에 --live-ok 가 맞아야만
  throws(() => assertLiveOk(job, "postgres://u@db.example.com:5432/x", ["--apply"]), /실서버/);
  assertLiveOk(job, "postgres://u@db.example.com:5432/x", ["--apply", `--live-ok=${LIVE_OK}`]);
  assertLiveOk(job, URL, ["--apply"]); // 내 컴퓨터 시험 DB 는 확인 글자 없이
  // 되돌리기: 시험 실행은 그대로, 실제는 도구가 넣고 사람이 손대지 않은 것만 지움(#159 검수 낮음 2).
  // 사람이 손댄 줄('오지 않음' · 고침)과 W-HUB 등록 줄이 이어진 옛 가등록은 남기고 목록으로
  const u0 = await undo(job, URL, false) as J;
  deepStrictEqual([u0.entries, u0.kept, u0.kept_lines], [n - 1, 0, []]);
  deepStrictEqual(await count("entries"), n - 1);
  const [p1] = await sql`select id, legacy_key from daily.entries where student_name = '가상혼자'`;
  const [mine] = await sql`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, pre_id, amount, created_by, updated_by)
    values ('yonsei', '2026-04-01', 'in', 'new', 'regular', '가상혼자', ${p1.id}, 300000, 'ad@test.kr', 'ad@test.kr') returning id`;
  const [p2] = await sql`update daily.entries set pre_closed = true, updated_by = 'ad@test.kr' where id = (select id from daily.entries where workspace_id = 'yonsei'
    and kind = 'pre' and legacy_key is not null and pre_closed = false and student_name <> '가상혼자' and not exists (select 1 from daily.entries l where l.pre_id = daily.entries.id) limit 1) returning legacy_key`;
  const [e3] = await sql`update daily.entries set memo = '가상 고침', updated_by = 'ad@test.kr' where id = (select id from daily.entries where workspace_id = 'yonsei' and kind = 'diag' and legacy_key is not null limit 1) returning legacy_key`;
  const u1 = await undo(job, URL, true) as J;
  deepStrictEqual([u1.entries, u1.bases, u1.closes, u1.kept], [n - 4, 1, 3, 3]);
  deepStrictEqual(u1.kept_lines, [`${p1.legacy_key} 남김(이어진 W-HUB 줄)`, `${p2.legacy_key} 남김(사람이 고침)`, `${e3.legacy_key} 남김(사람이 고침)`].sort());
  deepStrictEqual([await count("entries"), await count("expenses"), await count("baselines"), await count("month_close")], [4, 0, 0, 0], "남긴 옛 줄 셋 + W-HUB 등록 줄");
  await sql`delete from daily.entries where id = ${mine.id}`;
  await clean();
}});


/** 옛 줄·비용·기준값 전부(모든 칸) — 넣기 전후로 견주어 실제로 바뀐 줄 수를 센다 */
async function snap(): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const t of ["entries", "expenses", "baselines"]) {
    for (const r of await sql.unsafe(`select legacy_key, to_jsonb(x) - 'updated_at' - 'created_at' as j from daily.${t} x where workspace_id = 'yonsei' and legacy_key is not null`)) {
      m.set(`${t}:${r.legacy_key}`, JSON.stringify(r.j));
    }
  }
  return m;
}
const diffN = (a: Map<string, string>, b: Map<string, string>) => {
  let n = 0;
  for (const [k, v] of a) if (b.get(k) !== v) n++;
  for (const k of b.keys()) if (!a.has(k)) n++;
  return n;
};
/** 미리 보기가 '넣는다'고 센 줄 수(새로·바뀜·지움, 건너뜀 빼고) */
const planN = (p: J) => p.entries_new + p.entries_changed + p.entries_gone + p.expenses_new + p.expenses_changed + p.expenses_gone + p.bases_new + p.bases_changed;

Deno.test({ name: "미리 보기 = 실제(#159 확인 검수 중간 1): 이음만 바뀌는 다시 넣기도 '바뀜'으로 세고 사람이 마감한 달·사람이 고친 줄은 건너뜀 — 선택지 조합 16가지", sanitizeResources: false, sanitizeOps: false, fn: async () => {
  const base = months();
  // 바꾼 엑셀: 2월 기록 한 칸 · 2월 신규 하나를 퇴원으로 · 3월 줄 하나 없앰 · 1월 가등록(이어진 것)을 없앰 → 뒤 등록 줄의 이음이 바뀜
  const alt = months();
  alt[1][2].lines[0].memo = "가상 고친 기록";
  const fi = alt[1].findIndex((d) => d.lines.some((l) => l.kind === "in")), li = alt[1][fi].lines.findIndex((l) => l.kind === "in");
  Object.assign(alt[1][fi].lines[li], { kind: "out", fout: alt[1][fi].lines[li].fin, fin: null });
  alt[2].find((d) => d.lines.length > 1 && d.lines.at(-1)!.name !== "가상혼자")!.lines.pop();
  alt[0][2].lines = alt[0][2].lines.filter((l) => l.name !== "가상잇기1");
  let combos = 0;
  for (const variant of ["같은 엑셀", "바꾼 엑셀"])
    for (const humanClosed of [false, true])
      for (const overwrite of [false, true])
        for (const linkOff of [false, true]) {
          await clean();
          await run(files(base));
          // 사람이 고친 옛 줄 하나(2월 진단 줄)
          await sql`update daily.entries set memo = '가상 W-HUB 고침', updated_by = 'ad@test.kr' where id = (select id from daily.entries
            where workspace_id = 'yonsei' and kind = 'diag' and day >= '2026-02-01' and day < '2026-03-01' order by legacy_key limit 1)`;
          if (humanClosed) await sql`update daily.month_close set closed_by = 'ad@test.kr' where workspace_id = 'yonsei'`;
          const args = [...(linkOff ? ["--no-link-pre"] : []), ...(overwrite ? ["--overwrite-closed=2026-01,2026-02,2026-03"] : [])];
          const fs = files(variant === "같은 엑셀" ? base : alt);
          const q = await prepare(fs, args, TODAY);
          const pv = await preview(job, URL, q.data, q.opts) as J;
          const s0 = await snap();
          const r = await run(fs, args);
          const s1 = await snap();
          const at = `${variant} · 사람이 마감 ${humanClosed} · 덮기 ${overwrite} · 잇기 끔 ${linkOff}`;
          deepStrictEqual(diffN(s0, s1), planN(pv), `${at}: 미리 보기 수 = 실제로 바뀐 줄 수 (${JSON.stringify(pv.lines.slice(0, 5))})`);
          deepStrictEqual(planN(r.r.report as J), planN(pv), `${at}: 넣기 결과 = 미리 보기`);
          deepStrictEqual(pv.skipped["사람이 고침"], variant === "같은 엑셀" ? 1 : 1, `${at}: 사람이 고친 줄 건너뜀`);
          if (humanClosed && !overwrite) deepStrictEqual(diffN(s0, s1), 0, `${at}: 사람이 마감한 달(1~3월 전부)은 아무것도 바뀌지 않음`);
          if (variant === "같은 엑셀" && !linkOff) deepStrictEqual(planN(pv), 0, `${at}: 같은 엑셀 다시 넣기는 바뀜 0`);
          // 검수 예: 사람이 마감 + 잇기 끔 → 이음만 바뀌는 줄이 '건너뜀(사람이 마감한 달)'으로 보이고 DB 이음 그대로
          if (variant === "같은 엑셀" && humanClosed && !overwrite && linkOff) {
            const lk = pv.lines.filter((l: string) => l.includes("가등록 이음"));
            ok(lk.length >= 1 && lk.every((l: string) => /바뀜: 가등록 이음 → 건너뜀\(사람이 마감한 달 2026-0[1-3]\)$/.test(l)), JSON.stringify(lk));
            deepStrictEqual(pv.skipped["사람이 마감한 달"], lk.length);
          }
          if (variant === "같은 엑셀" && !humanClosed && linkOff) ok(planN(pv) >= 1 && pv.lines.every((l: string) => l.includes("가등록 이음") || l.includes("건너뜀")), JSON.stringify(pv.lines));
          combos++;
        }
  deepStrictEqual(combos, 16);
}});

Deno.test({ name: "되돌리기도 사람이 마감한 달은 건너뜀(#159 확인 검수 낮음 1) — '건너뜀(마감한 달)' 개수·달, 이름으로 적어야 지움", sanitizeResources: false, sanitizeOps: false, fn: async () => {
  await clean();
  const ds = months();
  await run(files(ds));
  const feb = async () => Number((await sql`select count(*)::int as n from daily.entries where workspace_id = 'yonsei' and day >= '2026-02-01' and day < '2026-03-01'`)[0].n);
  const n2 = await feb(), febEnd = ds[1].at(-1)!.day, c2 = await curAt(febEnd);
  await sql`update daily.month_close set closed_by = 'ad@test.kr' where workspace_id = 'yonsei' and month = '2026-02-01'`;
  // 시험 실행: 2월 줄·비용, 2월보다 앞(1월)의 학생수 줄, 기준값은 건너뜀
  const u0 = await undo(job, URL, false) as J;
  ok(u0.skipped_closed > n2, `2월 줄 ${n2} + 1월 학생수 줄·기준값: ${u0.skipped_closed}`);
  deepStrictEqual(u0.skipped_closed_months, ["2026-02"]);
  ok(u0.kept_lines.some((l: string) => /^daily:2026-02-\d\d:\d+ 건너뜀\(사람이 마감한 달 2026-02\)$/.test(l)), JSON.stringify(u0.kept_lines.slice(0, 3)));
  deepStrictEqual(u0.bases, 0, "기준값(2월 학생수에 들어감)은 남김");
  // 이름으로 적으면 지움(시험 실행)
  const u1 = await undo({ ...job, undo: undoFor(["2026-02-01"]) }, URL, false) as J;
  deepStrictEqual([u1.skipped_closed, u1.skipped_closed_months, u1.bases], [0, [], 1]);
  throws(() => undoFor(["2026-02"]), /모양/);
  // 실제 되돌리기: 2월 숫자 그대로, 3월(옮긴 표시로 마감)은 지움
  const u2 = await undo(job, URL, true) as J;
  deepStrictEqual([await feb(), await curAt(febEnd)], [n2, c2], "사람이 마감한 2월 줄 수·2월 말 학생수 그대로");
  deepStrictEqual(Number((await sql`select count(*)::int as n from daily.entries where workspace_id = 'yonsei' and day >= '2026-03-01'`)[0].n), 0, "3월 줄은 지움");
  deepStrictEqual(u2.closes, 2, "옮긴 표시로 닫은 1·3월 마감만 지움");
  await clean();
}});

Deno.test({ name: "정리", sanitizeResources: false, sanitizeOps: false, fn: async () => { await clean(); await sql.end(); } });
