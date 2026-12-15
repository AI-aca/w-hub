// 일일보고서 옛 자료 옮기기 명령 줄. 원본은 DB 가 아니라 받은 엑셀 파일이라 run.ts 의 명령 줄 대신 이것을 쓴다(넣기·미리 보기·되돌리기·안전장치는 run.ts 그대로).
//   npx deno run -A tools/migrate/daily.ts plan --source=<엑셀 폴더 또는 파일,파일> [옵션]   미리 보기(쓰지 않음)
//   npx deno run -A tools/migrate/daily.ts run  --source=... [옵션]                           시험 실행(넣고 대조한 뒤 되돌림)
//   npx deno run -A tools/migrate/daily.ts run  --source=... --apply [--live-ok=<글자>]       실제 넣기
//   npx deno run -A tools/migrate/daily.ts undo [--apply] [--live-ok=<글자>] [--overwrite-closed=YYYY-MM,…]  되돌리기(기본은 시험 실행). 사람이 손대지 않은 옮긴 것만 지우고,
//                                       손댄 줄은 남겨 목록으로. 사람이 마감한 달의 줄은 건너뛰고 '건너뜀(마감한 달)'로 — 지우려면 그 달을 이름으로
// 옵션(총괄 기본값 12-15):
//   --from=YYYY-MM-DD --to=YYYY-MM-DD  옮길 범위(기본: 파일에 있는 날 전부). 탭이 없는 날(월~토)은 건너뛰고 미리 보기에 날짜를 적는다
//   --no-link-pre                       가등록 → 같은 이름의 뒤 등록 줄 잇기를 끔(기본 켬. 어느 줄인지 못 정하는 것은 잇지 않고 개수만)
//   --no-close                          옮긴 지난 달 마감을 끔(기본: 오늘이 든 달보다 앞 달을 마감)
//   --overwrite-closed=YYYY-MM,…        사람이 마감한 달도 덮음(그 달 이름을 적어야만). 기본은 사람이 마감한 달 안의 줄과 그 달보다 앞 날의 학생수를 바꾸는 줄,
//                                       사람이 고친 옛 줄을 건너뛰고 미리 보기·결과에 '건너뜀' 개수와 옛 줄 표시로 보인다(#159 검수 중간 1)
//   --target=<W-HUB 주소> 또는 환경 변수 TARGET_DB_URL · --statement-timeout=<분>
// 실서버로 보이는 곳에 run --apply · undo --apply 는 --live-ok=<jobs/daily.ts LIVE_OK> 가 같아야만 돈다(원장님 승인 뒤 총괄만).
// 출력에는 개수·날짜·합계만(줄마다의 학생 이름·학교·금액 없음). 엑셀은 구글에서 받은 파일 경로만 받는다(구글에 접속하지 않음).
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { compareTabs, extractOf, LEGACY_BY, parseAll, parseMonth, planOf } from "./daily_sheet.ts";
import job, { undoFor } from "./jobs/daily.ts";
import { assertLiveOk, explain, load, preview, resolveTarget, timeoutOpt, undo } from "./run.ts";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
export const todayKst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);

/** 엑셀 경로(폴더면 그 안의 .xlsx 전부, 아니면 쉼표로 나눈 파일들) → 파일 내용 */
export async function readSource(src: string): Promise<Uint8Array[]> {
  const st = await Deno.stat(src).catch(() => null);
  const files = st?.isDirectory
    ? [...Deno.readDirSync(src)].filter((e) => e.isFile && /\.xlsx$/i.test(e.name)).map((e) => `${src}/${e.name}`).sort()
    : src.split(",").map((x) => x.trim()).filter(Boolean);
  if (!files.length) throw new Error("--source 에 엑셀(.xlsx) 파일이 없습니다.");
  return await Promise.all(files.map((f) => Deno.readFile(f)));
}

/** --overwrite-closed=YYYY-MM,… → 덮을 사람이 마감한 달(그 달 1일). 모양이 다르면 멈춤 */
export function overwriteOf(args: string[]): string[] {
  const v = argVal(args, "overwrite-closed");
  if (v == null) return [];
  const ms = v.split(",").map((x) => x.trim()).filter(Boolean);
  for (const m of ms) if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new Error(`--overwrite-closed 는 YYYY-MM 를 쉼표로 이은 것이어야 합니다(받은 값: ${m}).`);
  if (!ms.length) throw new Error("--overwrite-closed 에 달이 없습니다.");
  return [...new Set(ms)].sort().map((m) => `${m}-01`);
}

/** 엑셀 내용들 → 범위·잇기·마감을 정한 자료와 미리 보기용 요약(개수·날짜만) */
export async function prepare(files: Uint8Array[], args: string[], today = todayKst()) {
  const months = [];
  for (const b of files) months.push(parseMonth(await readXlsx(b)));
  const all = parseAll(months);
  const p = planOf(all, { from: argVal(args, "from"), to: argVal(args, "to"), linkPre: !args.includes("--no-link-pre"), closeMonths: !args.includes("--no-close"), today });
  const data = extractOf(p);
  const diffs = compareTabs(all).filter((d) => d.day >= p.from && d.day <= p.to);
  const summary = {
    months: all.months, from: p.from, to: p.to, check: data.check, notes: all.notes,
    pre: { linked: p.links.size, ambiguous: p.ambiguous, no_later_in: p.unlinked }, close: p.close, missing_days: p.missing,
    tab_diffs: diffs.map((d) => `${d.day} ${d.what} 시트 ${d.sheet} · 다시 셈 ${d.calc}`),
  };
  return { data, opts: { from: p.from, to: p.to, by: LEGACY_BY, overwrite: overwriteOf(args) }, summary };
}

async function main(args: string[]) {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  const apply = args.includes("--apply"), tmin = timeoutOpt(args);
  const tRaw = argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL");
  if (!["plan", "run", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); Deno.exit(1); }
  if (!tRaw) throw new Error("--target 또는 환경 변수 TARGET_DB_URL 이 필요합니다.");
  if (apply) assertLiveOk(job, tRaw, args); // 접속하기 전에
  if (cmd === "undo") {
    console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(rollback, 바뀌는 것 없음):", JSON.stringify(await undo({ ...job, undo: undoFor(overwriteOf(args)) }, await resolveTarget(tRaw), apply, undefined, tmin), null, 1));
    return;
  }
  const src = argVal(args, "source");
  if (!src) throw new Error("--source=<엑셀 폴더 또는 파일> 이 필요합니다.");
  const { data, opts, summary } = await prepare(await readSource(src), args);
  console.log("엑셀 요약:", JSON.stringify(summary, null, 1));
  const t = await resolveTarget(tRaw);
  if (cmd === "plan") console.log("미리 보기(쓰지 않음):", JSON.stringify(await preview(job, t, data, opts, undefined, tmin), null, 1));
  else console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify(await load(job, t, data, { apply, runBy: "daily.ts", opts, timeoutMin: tmin })));
}

if (import.meta.main) {
  try { await main(Deno.args); } catch (e) { console.error(explain(e)); Deno.exit(1); }
}
