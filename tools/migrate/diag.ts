// 온라인 진단 옛 자료 옮기기 명령 줄(8-C). 원본은 DB 가 아니라 원장님이 내려받은 옛 진단 루트 폴더라 run.ts 의 명령 줄 대신 이것을 쓴다(daily.ts 와 같은 꼴).
//   npx deno run -A tools/migrate/diag.ts plan    --source=<받은 루트 폴더> --settings=<설정 시트> [옵션]   미리 보기(쓰지 않음)
//   npx deno run -A tools/migrate/diag.ts run     --source=... --settings=... [옵션]                        시험 실행(넣고 전수 대조한 뒤 되돌림)
//   npx deno run -A tools/migrate/diag.ts run     --source=... --settings=... --apply [--live-ok=<글자>]   실제 넣기(전수 대조가 맞을 때만 반영)
//   npx deno run -A tools/migrate/diag.ts compare --source=... --settings=...                               전수 대조만(읽기)
//   npx deno run -A tools/migrate/diag.ts undo    [--apply] [--live-ok=<글자>]                              되돌리기(기본은 시험 실행). 사람이 고친 옮긴 줄은 남기고 개수로
// 옵션: --class-avg=<ClassAverageConfig 시트> · --prompts=<AI 지시문 JSON [{key,text}]> · --manifest=<미디어 짝표 JSON(diag_media.ts)>
//       --target=<W-HUB 주소> 또는 환경 변수 TARGET_DB_URL
//   시트 파일은 .xlsx(구글에서 받은 그대로) 또는 .json([{name, rows}] · {탭 이름: rows}). 시험지 폴더({A|B}_…, 백업/ 안)마다 이름에 '통합DB'·'학생DB' 가 든 파일 하나씩.
//   (실제 받은 파일 이름은 미확인 — 둘 이상 맞거나 짜임이 다르면 멈춘다)
// 실서버로 보이는 곳에 run --apply · undo --apply 는 --live-ok=<LIVE_OK> 가 같아야만 돈다(원장님 승인 뒤 총괄만, 접속하기 전에 본다).
// DB 는 diag_store.ts 의 어댑터(DiagStore)로만 만난다. 8-A 표가 생기기 전에는 SQL 어댑터가 없어 대상에 붙는 명령은 멈춘다(SQL_ADAPTER 를 채우면 그대로 돈다).
// 출력에는 개수·key·합계만(학생 이름·점수·코멘트 글 없음). 미디어 파일 올리기는 diag_media.ts(같은 받은 폴더·짝표).
// 받은 폴더 읽기·실서버 안전장치는 diag_source.ts, 넣기·대조·되돌리기 핵심은 diag_store.ts(둘 다 DB 없이 시험).
import { type DiagParsed, parseDiag } from "./diag_sheet.ts";
import type { ManifestRow } from "./diag_media.ts";
import { type DiagStore, planDiag, runDiag, undoDiag } from "./diag_store.ts";
import { compareDiag } from "./diag_compare.ts";
import { assertDiagLiveOk, loadSource, sourceSummary } from "./diag_source.ts";
import { explain, resolveTarget, type Target } from "./run.ts";

/** SQL 어댑터(8-A 표가 생긴 뒤 채운다): 대상(run.ts resolveTarget 결과 — 주소 글자 또는 임시 로그인) → DiagStore. 채우면 아래 명령이 그대로 돈다 */
export const SQL_ADAPTER: { make: null | ((target: Target) => Promise<DiagStore>) } = { make: null };

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

async function main(args: string[]) {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  if (!["plan", "run", "compare", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); Deno.exit(1); }
  const apply = args.includes("--apply");
  if (apply && cmd !== "run" && cmd !== "undo") throw new Error("--apply 는 run · undo 에만 씁니다.");
  const tRaw = argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tRaw) throw new Error("--target 또는 환경 변수 TARGET_DB_URL 이 필요합니다.");
  if (apply) assertDiagLiveOk(tRaw, args); // 접속하기 전에
  let parsed: DiagParsed | null = null;
  if (cmd !== "undo") {
    const src = argVal(args, "source"), settings = argVal(args, "settings");
    if (!src || !settings) throw new Error("--source=<받은 루트 폴더> 와 --settings=<설정 시트 파일> 이 필요합니다.");
    const mf = argVal(args, "manifest");
    const manifest = mf ? JSON.parse(await Deno.readTextFile(mf)) as ManifestRow[] : [];
    parsed = parseDiag(await loadSource(src, { settings, classAvg: argVal(args, "class-avg"), prompts: argVal(args, "prompts"), manifest }));
    console.log("받은 것 요약:", JSON.stringify(sourceSummary(parsed), null, 1));
  }
  if (!SQL_ADAPTER.make) throw new Error(`8-A 표가 아직 없어 W-HUB DB 어댑터(SQL)가 없습니다. ${parsed ? "받은 것 요약까지만 했고 " : ""}대상에는 붙지 않았습니다.`);
  const store = await SQL_ADAPTER.make(await resolveTarget(tRaw));
  if (cmd === "undo") { console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(되돌림):", JSON.stringify(await undoDiag(store, apply), null, 1)); return; }
  const rs = parsed!.records;
  if (cmd === "plan") console.log("미리 보기(쓰지 않음):", JSON.stringify(await planDiag(store, rs), null, 1));
  else if (cmd === "compare") {
    const r = await store.transaction(async (tx) => {
      const t = {} as typeof rs;
      for (const k of Object.keys(rs) as (keyof typeof rs)[]) t[k] = await tx.read(k);
      return await compareDiag(rs, t);
    }, false);
    console.log(JSON.stringify({ result: r.result, summary: r.summary, sums: r.sums.length, not_checked: r.not_checked }, null, 1));
  } else {
    const r = await runDiag(store, rs, apply);
    console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify({ total: r.plan.total, compare: r.compare.summary, skipped_diff: r.skipped_diff }, null, 1));
  }
}

if (import.meta.main) {
  try { await main(Deno.args); } catch (e) { console.error(explain(e)); Deno.exit(1); }
}
