// 일일보고서 옛 자료를 넣은 뒤 전수 대조(대조표 65 6-5). 엑셀(받은 파일)을 다시 읽고, W-HUB DB 를 읽기 전용으로 다시 읽어 견준다.
//   ① 개수·줄 내용 지문: 범위 안 옛 줄·옛 비용(legacy_key)마다 칸을 이은 글자(daily_sheet.ts entryText·expenseText)의 sha256.
//      엑셀에만 있음(missing) · DB 에만 있음(extra) · 지문 다름(differ) — 지운 줄(deleted_at)은 DB 에 없는 것으로 본다.
//   ② 날마다 숫자: DB 의 기준값·줄·비용 전부(W-HUB 에서 넣은 줄 포함)로 lib/daily_calc.ts 계산기를 만들어
//      하루 탭의 전일·당일(정규·특강·별도)·진단수·가등록생수와 견준다(compareTabsWith). 계 칸은 보지 않는다(4절 ①).
//      진단수가 시트보다 많고 시트 칸이 빈칸(0 으로 읽음)이면 4절 ② 로 적는다.
//   월 총계·주간 변화 탭은 아직 대조하지 않는다: 두 탭의 정확한 칸 자리를 실제 파일로 확인하지 못했다(6-2 미확인).
//      두 탭의 숫자는 날짜 탭 합과 같다고 D-0 에서 확인했으므로(1절) ②가 차이 0 이면 같은 숫자에서 나온다.
// 출력에는 개수·날짜·옛 줄 표시(legacy_key = 날짜·탭 안 행)만(학생 이름·학교·금액 없음). 아무것도 쓰지 않는다.
// 사용: deno run -A tools/migrate/daily_compare.ts --source=<엑셀 폴더 또는 파일,파일> --target=<W-HUB 주소 | cli:<ref>> [--from=YYYY-MM-DD --to=YYYY-MM-DD]
//       (또는 TARGET_DB_URL). 범위를 안 주면 파일에 있는 날 전부. 차이가 있으면 끝 코드 1.
import postgres from "postgres";
import { DailyCalc } from "../../supabase/functions/api/lib/daily_calc.ts";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { pgOptions } from "./conn.ts";
import { readSource } from "./daily.ts";
import { type AllResult, compareTabsWith, entryText, expenseText, type LegacyEntry, type LegacyExpense, parseAll, parseMonth } from "./daily_sheet.ts";
import { sha256 } from "./lib.ts";
import { assertWhub, explain, resolveTarget } from "./run.ts";

const WS = "yonsei";
const MAX_KEYS = 50;
// deno-lint-ignore no-explicit-any
type J = any;

/** DB 에서 다시 읽은 것(대조에 쓰는 칸만) */
export interface DbSide {
  entries: LegacyEntry[]; expenses: LegacyExpense[];
  baselines: { day: string; regular: number; special: number; separate: number }[];
  calcEntries: { day: string; kind: J; course: J; amount: number | null }[]; calcExpenses: { day: string; amount: number }[];
}
export interface KeyDiff { sheet: number; db: number; missing: string[]; extra: string[]; differ: string[] }
export interface CompareReport { from: string; to: string; entries: KeyDiff; expenses: KeyDiff; days: number; tabs: string[]; ok: boolean }

/** 범위 안 옛 줄·비용과 계산용 전부를 읽는다(읽기만) */
export async function readDb(tx: postgres.Sql | postgres.TransactionSql, from: string, to: string): Promise<DbSide> {
  const entries = (await tx`select legacy_key, day::text as day, kind, course, student_name, school_name, grade, class_name, amount, memo, sort
    from daily.entries where workspace_id = ${WS} and legacy_key like 'daily:%' and deleted_at is null and day between ${from}::date and ${to}::date`) as J[];
  const expenses = (await tx`select legacy_key, day::text as day, method, amount, note, sort
    from daily.expenses where workspace_id = ${WS} and legacy_key like 'daily-x:%' and deleted_at is null and day between ${from}::date and ${to}::date`) as J[];
  const baselines = (await tx`select day::text as day, regular, special, separate from daily.baselines where workspace_id = ${WS}`) as J[];
  const calcEntries = (await tx`select day::text as day, kind, course, amount from daily.entries where workspace_id = ${WS} and deleted_at is null`) as J[];
  const calcExpenses = (await tx`select day::text as day, amount from daily.expenses where workspace_id = ${WS} and deleted_at is null`) as J[];
  return { entries, expenses, baselines, calcEntries, calcExpenses };
}

async function keyDiff<T extends { legacy_key: string }>(sheet: T[], db: T[], text: (x: T) => string): Promise<KeyDiff> {
  const want = new Map<string, string>(), got = new Map<string, string>();
  for (const x of sheet) want.set(x.legacy_key, await sha256(text(x)));
  for (const x of db) got.set(x.legacy_key, await sha256(text(x)));
  const missing = [...want.keys()].filter((k) => !got.has(k)).sort();
  const extra = [...got.keys()].filter((k) => !want.has(k)).sort();
  const differ = [...want.keys()].filter((k) => got.has(k) && got.get(k) !== want.get(k)).sort();
  return { sheet: want.size, db: got.size, missing: missing.slice(0, MAX_KEYS), extra: extra.slice(0, MAX_KEYS), differ: differ.slice(0, MAX_KEYS) };
}

/** 엑셀(parseAll 결과)과 DB 를 범위 안에서 견준다. 순수(DB 는 readDb 결과로 받음) */
export async function compareDaily(all: AllResult, db: DbSide, from: string, to: string): Promise<CompareReport> {
  const inR = (d: string) => d >= from && d <= to;
  const entries = await keyDiff(all.entries.filter((e) => inR(e.day)), db.entries, entryText);
  const expenses = await keyDiff(all.expenses.filter((x) => inR(x.day)), db.expenses, expenseText);
  const tabs = all.tabs.filter((t) => inR(t.day));
  const calc = new DailyCalc(db.baselines, db.calcEntries, db.calcExpenses);
  const diffs = compareTabsWith(tabs, calc).map((d) => {
    const why = d.what === "진단수" && d.sheet === 0 && (d.calc ?? 0) > 0 ? " (4절 ②: 시트 진단수 칸 빈칸)" : "";
    return `${d.day} ${d.what} 시트 ${d.sheet} · DB 로 다시 셈 ${d.calc}${why}`;
  });
  const clean = (k: KeyDiff) => k.sheet === k.db && !k.missing.length && !k.extra.length && !k.differ.length;
  const okTabs = diffs.every((d) => d.includes("4절 ②"));
  return { from, to, entries, expenses, days: tabs.length, tabs: diffs, ok: clean(entries) && clean(expenses) && okTabs };
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const src = arg("source"), tgt = arg("target") ?? Deno.env.get("TARGET_DB_URL");
  if (!src || !tgt) { console.log("사용: deno run -A tools/migrate/daily_compare.ts --source=<엑셀 폴더 또는 파일> --target=<W-HUB 주소 | cli:<ref>> [--from= --to=]"); Deno.exit(2); }
  const fail = (e: unknown): never => { console.error("멈춤:", explain(e)); Deno.exit(1); };
  const months = [];
  for (const b of await readSource(src).catch(fail)) months.push(parseMonth(await readXlsx(b)));
  const all = parseAll(months);
  if (!all.tabs.length) fail(new Error("날짜 탭이 없습니다."));
  const from = arg("from") ?? all.tabs[0].day, to = arg("to") ?? all.tabs[all.tabs.length - 1].day;
  const t = await resolveTarget(tgt).catch(fail);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    const r = await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return await compareDaily(all, await readDb(tx, from, to), from, to);
    }).catch(fail);
    console.log(JSON.stringify(r, null, 1));
    if (!r.ok) Deno.exitCode = 1;
  } finally {
    await sql.end();
  }
}
