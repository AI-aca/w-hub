// 일일보고서 옛 자료를 넣은 뒤 전수 대조(대조표 65 6-5). 엑셀(받은 파일)을 다시 읽고, W-HUB DB 를 읽기 전용으로 다시 읽어 견준다.
//   ① 개수·줄 내용 지문: 범위 안 옛 줄·옛 비용(legacy_key)마다 칸을 이은 글자(daily_sheet.ts entryText·expenseText)의 sha256.
//      엑셀에만 있음(missing) · DB 에만 있음(extra) · 지문 다름(differ) — 지운 줄(deleted_at)은 DB 에 없는 것으로 본다. 목록은 50개까지, 개수는 전부(*_n).
//   ② 가등록 잇기: 옮길 때와 같은 선택(--no-link-pre)으로 엑셀에서 정한 잇기(등록 줄 → 가등록 줄) ↔ DB 의 pre_id(옛 줄끼리).
//   ③ 마감: 옮길 때와 같은 선택(--no-close)으로 마감할 달 ↔ daily.month_close.
//   ④ 날마다 숫자: DB 의 기준값·줄·비용 전부(W-HUB 에서 넣은 줄 포함)로 lib/daily_calc.ts 계산기를 만들어
//      하루 탭의 전일·당일(정규·특강·별도·계)·진단수·가등록생수와 견준다(compareTabsWith). 시트 계 칸이 세 유형 합과 다르면 4절 ①(설명된 차이).
//      진단수가 시트보다 많고 시트 칸이 빈칸(0 으로 읽음)이면 4절 ②(설명된 차이).
//   ⑤ 달마다 숫자: 총계 탭(전월 말일·당월 변화·당월 학생수·진단수·진단비·월별 수강료 가감액)과 같은 계산기의 달 보고. 못 찾은 칸은 '대조 안 함'.
//      진단수·진단비 차이가 그 달 4절 ② 날(빈칸) 차이의 합과 같으면 설명된 차이.
//   ⑥ 주마다 숫자: 주간 변화 탭(요일마다 신규/재등록·퇴원/휴원 × 유형·계, 주 끝 학생수)과 같은 계산기. 자리는 글자로 찾는다(daily_weekly.ts — 실제 짜임 미확인).
//   대조 안 함(not_checked): 주간 변화 탭에서 못 읽은 주·못 찾은 칸(까닭과 자리), 총계 탭에서 못 찾은 칸, 잇기·마감 선택을 받지 못한 경우.
// 결과(result): 다름(설명 안 된 차이가 하나라도) · 부분(차이는 없지만 대조 안 한 것이 있음) · 같음(전부 대조했고 전부 같음). ok 는 '같음'일 때만 true.
// 출력에는 개수·날짜·옛 줄 표시(legacy_key = 날짜·탭 안 행)만(학생 이름·학교·금액 없음). 아무것도 쓰지 않는다.
// 사용: deno run -A tools/migrate/daily_compare.ts --source=<엑셀 폴더 또는 파일,파일> --target=<W-HUB 주소 | cli:<ref>> [--from=YYYY-MM-DD --to=YYYY-MM-DD]
//       [--no-link-pre] [--no-close](옮길 때 준 것과 같게) (또는 TARGET_DB_URL). 범위를 안 주면 파일에 있는 날 전부. 끝 코드: 같음 0 · 다름 1 · 부분 3.
import postgres from "postgres";
import { DailyCalc } from "../../supabase/functions/api/lib/daily_calc.ts";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { pgOptions } from "./conn.ts";
import { readSource, todayKst } from "./daily.ts";
import {
  type AllResult, compareTabsWith, compareTotalsWith, type Diff, entryText, expenseText, type LegacyEntry, type LegacyExpense, notCheckedTotals, parseAll, parseMonth, planOf,
} from "./daily_sheet.ts";
import { compareWeeks, parseWeekly, type WeekBlock } from "./daily_weekly.ts";
import { sha256 } from "./lib.ts";
import { assertWhub, explain, resolveTarget } from "./run.ts";

const WS = "yonsei";
const MAX_KEYS = 50;
/** 주간 변화 탭에서 주 이름('11/30(월)~12/5(토)' 꼴)을 하나도 못 찾았거나 탭을 받지 않았을 때 */
export const WEEKLY_NOT_CHECKED = "주간 변화 탭: 주 이름 칸을 하나도 찾지 못해 견주지 않음(실제 짜임 미확인 — 대조표 6-1). 날마다 숫자(④)가 같으면 같은 줄에서 나온 주 합도 같다";
// deno-lint-ignore no-explicit-any
type J = any;

/** DB 에서 다시 읽은 것(대조에 쓰는 칸만) */
export interface DbSide {
  entries: LegacyEntry[]; expenses: LegacyExpense[];
  baselines: { day: string; regular: number; special: number; separate: number }[];
  calcEntries: { day: string; kind: J; course: J; amount: number | null }[]; calcExpenses: { day: string; amount: number }[];
  /** 범위 안 옛 등록 줄 → 이어진 옛 가등록 줄(옛 줄끼리) */
  links: { k: string; pre_k: string }[];
  /** 마감한 달(그 달 1일) */
  closes: string[];
}
export interface KeyDiff { sheet: number; db: number; missing: string[]; extra: string[]; differ: string[]; missing_n: number; extra_n: number; differ_n: number }
export interface CompareReport {
  result: "같음" | "부분" | "다름"; ok: boolean; summary: string; from: string; to: string;
  entries: KeyDiff; expenses: KeyDiff; links: KeyDiff | null; closes: { want: string[]; missing: string[] } | null;
  days: number; tabs: string[]; months: number; month_diffs: string[]; weeks: number; week_diffs: string[]; explained: string[]; not_checked: string[];
}
/** 옮길 때의 선택(잇기·마감). 주지 않으면 잇기·마감은 '대조 안 함' */
export interface PlanSide { links: Map<string, string>; close: string[] }

/** 범위 안 옛 줄·비용·잇기와 계산용 전부·마감을 읽는다(읽기만) */
export async function readDb(tx: postgres.Sql | postgres.TransactionSql, from: string, to: string): Promise<DbSide> {
  const entries = (await tx`select legacy_key, day::text as day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort
    from daily.entries where workspace_id = ${WS} and legacy_key like 'daily:%' and deleted_at is null and day between ${from}::date and ${to}::date`) as J[];
  const expenses = (await tx`select legacy_key, day::text as day, method, amount, note, sort
    from daily.expenses where workspace_id = ${WS} and legacy_key like 'daily-x:%' and deleted_at is null and day between ${from}::date and ${to}::date`) as J[];
  const baselines = (await tx`select day::text as day, regular, special, separate from daily.baselines where workspace_id = ${WS}`) as J[];
  const calcEntries = (await tx`select day::text as day, kind, course, amount from daily.entries where workspace_id = ${WS} and deleted_at is null`) as J[];
  const calcExpenses = (await tx`select day::text as day, amount from daily.expenses where workspace_id = ${WS} and deleted_at is null`) as J[];
  const links = (await tx`select e.legacy_key as k, p.legacy_key as pre_k from daily.entries e join daily.entries p on p.id = e.pre_id
    where e.workspace_id = ${WS} and e.legacy_key like 'daily:%' and e.deleted_at is null and e.day between ${from}::date and ${to}::date and p.legacy_key like 'daily:%'`) as J[];
  const closes = ((await tx`select month::text as m from daily.month_close where workspace_id = ${WS} order by month`) as J[]).map((r) => r.m as string);
  return { entries, expenses, baselines, calcEntries, calcExpenses, links, closes };
}

async function keyDiff<T extends { legacy_key: string }>(sheet: T[], db: T[], text: (x: T) => string): Promise<KeyDiff> {
  const want = new Map<string, string>(), got = new Map<string, string>();
  for (const x of sheet) want.set(x.legacy_key, await sha256(text(x)));
  for (const x of db) got.set(x.legacy_key, await sha256(text(x)));
  return mapDiff(want, got);
}
function mapDiff(want: Map<string, string>, got: Map<string, string>): KeyDiff {
  const missing = [...want.keys()].filter((k) => !got.has(k)).sort();
  const extra = [...got.keys()].filter((k) => !want.has(k)).sort();
  const differ = [...want.keys()].filter((k) => got.has(k) && got.get(k) !== want.get(k)).sort();
  return { sheet: want.size, db: got.size, missing: missing.slice(0, MAX_KEYS), extra: extra.slice(0, MAX_KEYS), differ: differ.slice(0, MAX_KEYS),
    missing_n: missing.length, extra_n: extra.length, differ_n: differ.length };
}
const line = (d: Diff) => `${d.day} ${d.what} 시트 ${d.sheet} · DB 로 다시 셈 ${d.calc}${d.why ? ` (${d.why})` : ""}`;

/** 엑셀(parseAll 결과)과 DB 를 범위 안에서 견준다. 순수(DB 는 readDb 결과로 받음). plan = 옮길 때의 잇기·마감(없으면 그 둘은 대조 안 함) · weeks = 달마다 읽은 주간 변화 탭(parseWeekly) */
export async function compareDaily(all: AllResult, db: DbSide, from: string, to: string, plan?: PlanSide, weeks: WeekBlock[] = []): Promise<CompareReport> {
  const inR = (d: string) => d >= from && d <= to;
  const entries = await keyDiff(all.entries.filter((e) => inR(e.day)), db.entries, entryText);
  const expenses = await keyDiff(all.expenses.filter((x) => inR(x.day)), db.expenses, expenseText);
  const notChecked: string[] = [];
  let links: KeyDiff | null = null, closes: CompareReport["closes"] = null;
  if (plan) {
    links = mapDiff(new Map([...plan.links].filter(([k]) => inR(k.split(":")[1]))), new Map(db.links.map((l) => [l.k, l.pre_k])));
    const want = plan.close.filter((m) => m.slice(0, 7) >= from.slice(0, 7) && m.slice(0, 7) <= to.slice(0, 7));
    closes = { want, missing: want.filter((m) => !db.closes.includes(m)) };
  } else notChecked.push("가등록 잇기·달 마감: 옮길 때의 선택(잇기·마감)을 받지 않아 견주지 않음");
  const tabs = all.tabs.filter((t) => inR(t.day));
  const calc = new DailyCalc(db.baselines, db.calcEntries, db.calcExpenses);
  const dayDiffs = compareTabsWith(tabs, calc).map((d) => d.what === "진단수" && d.sheet === 0 && (d.calc ?? 0) > 0 ? { ...d, why: "4절 ②: 시트 진단수 칸 빈칸" } : d);
  // 달: 범위가 그 달 전체를 덮을 때만(일부만 옮긴 달은 달 숫자가 범위 밖 줄에 기댐)
  const lastDay = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const full = all.months.filter((m) => from <= `${m}-01` && lastDay(m) <= to);
  for (const m of all.months.filter((m) => !full.includes(m) && from <= lastDay(m) && to >= `${m}-01`)) notChecked.push(`${m} 총계 탭: 범위(${from} ~ ${to})가 그 달 일부만이라 견주지 않음`);
  const totals = all.totals.filter((t) => full.includes(t.month));
  notChecked.push(...notCheckedTotals(full, totals));
  const blank = new Map<string, number>();
  for (const d of dayDiffs) if (d.why?.startsWith("4절 ②")) blank.set(d.day.slice(0, 7), (blank.get(d.day.slice(0, 7)) ?? 0) + (d.calc ?? 0) - (d.sheet ?? 0));
  const start = db.baselines.map((b) => b.day).sort()[0];
  const monthDiffs = compareTotalsWith(totals, calc, start).map((d) => {
    const b = blank.get(d.day) ?? 0;
    if (b && d.what === "당월 진단수" && (d.calc ?? 0) - (d.sheet ?? 0) === b) return { ...d, why: "4절 ②: 그 달 날짜 탭 진단수 빈칸" };
    if (b && d.what === "진단비" && (d.calc ?? 0) - (d.sheet ?? 0) === b * 20000) return { ...d, why: "4절 ②: 그 달 날짜 탭 진단수 빈칸" };
    return d;
  });
  const wk = weeks.length ? compareWeeks(weeks, calc, all.tabs, from, to) : { weeks: 0, diffs: [], not_checked: [WEEKLY_NOT_CHECKED] };
  notChecked.push(...wk.not_checked);
  const badWeeks = wk.diffs.filter((d) => !d.why).map(line);
  const explained = [...dayDiffs, ...monthDiffs, ...wk.diffs].filter((d) => d.why).map(line);
  const badTabs = dayDiffs.filter((d) => !d.why).map(line), badMonths = monthDiffs.filter((d) => !d.why).map(line);
  const clean = (k: KeyDiff | null) => !k || (k.sheet === k.db && !k.missing_n && !k.extra_n && !k.differ_n);
  const bad: string[] = [];
  if (!clean(entries)) bad.push(`옛 줄(엑셀에만 ${entries.missing_n} · DB 에만 ${entries.extra_n} · 내용 다름 ${entries.differ_n})`);
  if (!clean(expenses)) bad.push(`옛 비용(엑셀에만 ${expenses.missing_n} · DB 에만 ${expenses.extra_n} · 내용 다름 ${expenses.differ_n})`);
  if (!clean(links)) bad.push(`가등록 잇기(엑셀에만 ${links!.missing_n} · DB 에만 ${links!.extra_n} · 다른 가등록 ${links!.differ_n})`);
  if (closes?.missing.length) bad.push(`마감 빠짐 ${closes.missing.length}달`);
  if (badTabs.length) bad.push(`날짜 탭 숫자 ${badTabs.length}`);
  if (badMonths.length) bad.push(`총계 탭 숫자 ${badMonths.length}`);
  if (badWeeks.length) bad.push(`주간 변화 탭 숫자 ${badWeeks.length}`);
  const result = bad.length ? "다름" : notChecked.length ? "부분" : "같음";
  const summary = result === "다름" ? `다름 — ${bad.join(" · ")}` : result === "부분"
    ? `대조한 것은 모두 같음(설명된 차이 ${explained.length}). 대조 안 함 ${notChecked.length}가지 — not_checked`
    : `전부 같음(설명된 차이 ${explained.length})`;
  return { result, ok: result === "같음", summary, from, to, entries, expenses, links, closes, days: tabs.length, tabs: badTabs, months: totals.length, month_diffs: badMonths, weeks: wk.weeks, week_diffs: badWeeks, explained, not_checked: notChecked };
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!src || !tgt) { console.log("사용: deno run -A tools/migrate/daily_compare.ts --source=<엑셀 폴더 또는 파일> --target=<W-HUB 주소 | cli:<ref>> [--from= --to=] [--no-link-pre] [--no-close]"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  const months = [], weeks: WeekBlock[] = [];
  for (const b of await readSource(src).catch(fail)) {
    const sheets = await readXlsx(b), m = parseMonth(sheets);
    months.push(m);
    weeks.push(...parseWeekly(m.month, sheets));
  }
  const all = parseAll(months);
  if (!all.tabs.length) fail(new Error("날짜 탭이 없습니다."));
  const from = arg("from") ?? all.tabs[0].day, to = arg("to") ?? all.tabs[all.tabs.length - 1].day;
  const p = planOf(all, { from, to, linkPre: !Deno.args.includes("--no-link-pre"), closeMonths: !Deno.args.includes("--no-close"), today: todayKst() });
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const r = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await compareDaily(all, await readDb(tx, from, to), from, to, { links: p.links, close: p.close }, weeks);
    }).catch(fail);
    console.log(r.summary);
    console.log(JSON.stringify(r, null, 1));
    Deno.exitCode = r.result === "같음" ? 0 : r.result === "다름" ? 1 : 3;
  } finally {
    await sql.end();
  }
}
