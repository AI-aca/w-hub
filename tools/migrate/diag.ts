// 온라인 진단 옛 자료 옮기기 명령 줄(8-C). 원본은 DB 가 아니라 원장님이 내려받은 옛 진단 루트 폴더라 run.ts 의 명령 줄 대신 이것을 쓴다(daily.ts 와 같은 꼴).
//   npx deno run -A tools/migrate/diag.ts plan    --source=<받은 루트 폴더> --settings=<설정 시트> [옵션]   미리 보기(쓰지 않음)
//   npx deno run -A tools/migrate/diag.ts run     --source=... --settings=... [옵션]                        시험 실행(넣고 전수 대조한 뒤 되돌림)
//   npx deno run -A tools/migrate/diag.ts run     --source=... --settings=... --apply [--live-ok=<글자>]   실제 넣기(전수 대조가 맞을 때만 반영)
//   npx deno run -A tools/migrate/diag.ts compare --source=... --settings=...                               전수 대조만(읽기)
//   npx deno run -A tools/migrate/diag.ts undo    [--apply] [--live-ok=<글자>]                              되돌리기(기본은 시험 실행). 사람이 고친 옮긴 줄은 남기고 개수로
// 옵션: --class-avg=<ClassAverageConfig 시트> · --prompts=<AI 지시문 JSON [{key,text}] — key 는 common·grade·overall·section 또는 옛 출처 이름(diag_sheet.ts PROMPT_KEYS), 이미 있는 key 는 건너뜀> · --manifest=<미디어 짝표 JSON(diag_media.ts)>
//       --target=<W-HUB 주소> 또는 환경 변수 TARGET_DB_URL · --statement-timeout=<분>(기본 60)
//   시트 파일은 .xlsx(구글에서 받은 그대로) 또는 .json([{name, rows}] · {탭 이름: rows}). 시험지 폴더({A|B}_…, 백업/ 안)마다 이름에 '통합DB'·'학생DB' 가 든 파일 하나씩.
//   (실제 받은 파일 이름은 미확인 — 둘 이상 맞거나 짜임이 다르면 멈춘다)
// 실서버로 보이는 곳에 run --apply · undo --apply 는 --live-ok=<LIVE_OK> 가 같아야만 돈다(원장님 승인 뒤 총괄만, 접속하기 전에 본다).
//   짝표에 있는데 받은 폴더에 없는 파일이 있으면 run · compare 는 멈춘다. 빼고 넣으려면 파일마다 --allow-missing=<폴더/상자/이름> 을 하나씩(미디어 명령과 같은 규칙).
//   --school-year=<연도>(plan · run · compare 에 꼭): 옮기는 시험지의 학년도. 옛 자료에 없는 값이라 짐작하지 않는다(다시 돌릴 때도 같은 연도를 넘긴다).
// DB 는 diag_store.ts 의 어댑터(DiagStore)로만 만난다. SQL 어댑터는 diag_store_sql.ts(8-A 0031 표 · 장부 core.migration_rows).
//   원본 14종은 diag_project.ts 로 0031 이 담는 칸만 남긴 꼴로 바꿔 견준다(총괄 결정 B안). 옮기지 않는 칸은 '옮기지 않는 칸'으로 출력한다.
// 출력에는 개수·key·합계만(학생 이름·점수·코멘트 글 없음). 미디어 파일 올리기는 diag_media_cli.ts(같은 받은 폴더·짝표).
// 순서는 파일 먼저, DB 줄 나중: run --apply 는 넣기 전에 DB·저장소 짝 표시가 같은지(diag_media_db.ts — 미디어 올리기가 남김) 보고,
//   옮길 미디어·로고/배너 줄이 가리킬 파일이 저장소(bank-media)에 크기·sha256 까지 모두 같은지 본다. 하나라도 없거나 다르면 종류별 개수를 알리고 넣지 않는다
//   (저장소 주소·키 = TARGET_STORAGE_URL·TARGET_STORAGE_KEY, 또는 키 없이 --storage=cli — --target=cli:<ref> 와 같은 프로젝트). 미디어 짝짓기가 애매한 파일이 있으면 --accept-ambiguous 없이는 넣지 않는다.
//   짝 표시가 저장소에만 남아(DB 없음 · 저장소 있음) 멈추면: 이 DB 가 맞는지 확인한 뒤 diag_media_cli.ts run --apply 를 다시 돌리고,
//   그 멈춤 안내에 나온 값을 그대로 --adopt-pair=<값> 으로 넣어 잇는다(검수 Rv284 N2). 그다음 이 run --apply 를 다시 돌린다.
//   잠금 밖 확인은 빨리 멈추는 용도이고, 넣기 트랜잭션이 옮기기 잠금(미디어 undo 가 지울 때 잡는 것과 같은 열쇠)을 잡은 뒤 짝 표시와 파일(있는지·크기)을 다시 보고
//   어긋나면 통째로 되돌린다(검수 Rv284 B — 확인과 넣기 사이에 미디어 undo 가 파일을 지우면 깨진 그림 줄이 들어가던 틈).
// 받은 폴더 읽기·실서버 안전장치는 diag_source.ts, 넣기·대조·되돌리기 핵심은 diag_store.ts(둘 다 DB 없이 시험).
import { type DiagParsed, parseDiag } from "./diag_sheet.ts";
import { type MediaStore, type ManifestRow, missingMedia, missingText, pairVerdict, restStore } from "./diag_media.ts";
import { type DetailImpact, type DiagStore, planDiag, runDiag, type SplitLeft, undoDiag } from "./diag_store.ts";
import { compareDiag } from "./diag_compare.ts";
import { assertDiagLiveOk, loadSourceFull, sourceSummary, storeFrom, missingLeft, missingStop } from "./diag_source.ts";
import { checkPair, pairOf } from "./diag_media_db.ts";
import { EXCLUDED, projectDiag } from "./diag_project.ts";
import { sqlStore } from "./diag_store_sql.ts";
import { explain, resolveTarget, type Target, timeoutOpt } from "./run.ts";

/** SQL 어댑터: 대상(run.ts resolveTarget 결과 — 주소 글자 또는 임시 로그인) → DiagStore */
export const SQL_ADAPTER: { make: null | ((target: Target, timeoutMin?: number, o?: Parameters<typeof sqlStore>[2]) => Promise<DiagStore>) } = {
  make: (t, min, o) => Promise.resolve(sqlStore(t, min, o)),
};

/** 넣기 트랜잭션이 잠금을 잡은 뒤 부를 다시 보기: 그 거래에서 읽은 DB 짝 표시가 저장소와 같고, 옮길 파일이 모두 있고 크기가 같아야 함(내려받지 않음) */
export const mediaRecheck = (records: Parameters<typeof missingMedia>[0], media: MediaStore) => async (tx: Parameters<typeof pairOf>[0]) => {
  const v = pairVerdict(await pairOf(tx), await media.pairs(), false, false);
  if ("stop" in v) throw new Error(`잠금을 잡은 뒤 다시 보니 ${v.stop} 넣지 않았습니다(되돌림).`);
  const m = await missingMedia(records, media, true);
  if (!m.ok) throw new Error(`잠금을 잡은 뒤 다시 보니 저장소에 미디어 파일이 다 있지 않습니다(${missingText(m)}) — 그 사이 미디어 되돌리기(undo)가 지웠을 수 있습니다. 넣지 않았습니다(되돌림).`);
};

/** 문항별상세가 바꾸는 줄 수를 사람이 읽는 글로 */
export const detailText = (d: DetailImpact) => `문항별상세: 점수 줄 — 다른 문항 줄로 고쳐 이음 ${d.scores_relinked} · 값 바뀜 ${d.scores_changed} · 넣기 ${d.scores_inserted} · 지우기 ${d.scores_deleted}`
  + ` / 문항 줄 — 넣기 ${d.items_inserted} · 점수 줄이 없어 지우기(합쳐진 것) ${d.items_deleted}`;

/** 건너뛰는 응시 때문에 문항이 두 줄로 남으면 경고 글, 없으면 null */
export const splitWarning = (s?: SplitLeft): string | null => !s?.attempts ? null
  : `경고: 건너뛰는 응시 가운데 문항이 두 줄로 남는 것 ${s.attempts}건(학생과 이은 것 ${s.linked} · 사람이 고친 것 ${s.attempts - s.linked}) — 옛 문항 줄에 남는 점수 줄 ${s.scores} · 지우지 못하는 겹친 문항 줄 ${s.items}.`
    + (s.linked ? " 학생 잇기를 온라인 진단 고침보다 먼저 한 것입니다. 잇기를 풀고 미리 보기부터 다시 하면 고쳐집니다." : "");

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

async function main(args: string[]) {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  if (!["plan", "run", "compare", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); Deno.exit(1); }
  const apply = args.includes("--apply");
  if (apply && cmd !== "run" && cmd !== "undo") throw new Error("--apply 는 run · undo 에만 씁니다.");
  const tRaw = argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL");
  if (!tRaw) throw new Error("--target 또는 환경 변수 TARGET_DB_URL 이 필요합니다.");
  if (apply) assertDiagLiveOk(tRaw, args); // 접속하기 전에
  const yearRaw = argVal(args, "school-year") ?? "", year = /^\d{4}$/.test(yearRaw) ? Number(yearRaw) : 0;
  if (cmd !== "undo" && !(year >= 2000 && year <= 2100)) throw new Error("--school-year=<연도>(2000~2100)가 필요합니다 — 옛 시험지에는 학년도가 없어 짐작하지 않습니다. 아무것도 하지 않았습니다.");
  let parsed: DiagParsed | null = null, ambiguous = 0, inLock: ((tx: Parameters<typeof pairOf>[0]) => Promise<void>) | undefined;
  if (cmd !== "undo") {
    const src = argVal(args, "source"), settings = argVal(args, "settings");
    if (!src || !settings) throw new Error("--source=<받은 루트 폴더> 와 --settings=<설정 시트 파일> 이 필요합니다.");
    const mf = argVal(args, "manifest");
    const manifest = mf ? JSON.parse(await Deno.readTextFile(mf)) as ManifestRow[] : [];
    const full = await loadSourceFull(src, { settings, classAvg: argVal(args, "class-avg"), prompts: argVal(args, "prompts"), manifest });
    parsed = parseDiag(full.src);
    ambiguous = full.att.ambiguous.length;
    const lack = missingLeft(full.att.missing, args).length;
    if (lack && cmd !== "plan") throw new Error(missingStop(lack));
    if (lack) { console.log(missingStop(lack)); Deno.exitCode = 1; }
    console.log("받은 것 요약:", JSON.stringify(sourceSummary(parsed), null, 1));
  }
  if (cmd === "run" && apply && parsed && parsed.records.media.length + parsed.records.brand.length) {
    if (ambiguous && !args.includes("--accept-ambiguous")) throw new Error(`미디어 짝이 애매한 파일이 ${ambiguous}개 있습니다(diag_media_cli.ts plan 의 목록 파일 참고). 드라이브 ID 없이 넣어도 되면 --accept-ambiguous 를 함께 넘기세요. 넣지 않았습니다.`);
    // 파일 먼저: DB·저장소 짝 표시가 같고, 저장소에 없는·다른 미디어가 없어야 넣는다
    const media = restStore(await storeFrom(args, false));
    const m = await missingMedia(parsed.records, media);
    if (!m.ok) throw new Error(`저장소에 미디어 파일이 다 있지 않아 넣지 않았습니다(${missingText(m)} / 옮길 파일 ${m.total}개). 먼저 diag_media_cli.ts run --apply 로 올리고 compare 가 '같음'인지 보세요.`);
    await checkPair(tRaw, media, false); // 저장소가 다 갖춘 뒤에만 DB 에 붙어 짝 표시를 맞춰 봄
    console.log(`저장소 미디어 확인: 옮길 파일 ${m.total}개 모두 있음`);
    inLock = mediaRecheck(parsed.records, media);
  }
  if (!SQL_ADAPTER.make) throw new Error(`W-HUB DB 어댑터(SQL)가 없습니다. ${parsed ? "받은 것 요약까지만 했고 " : ""}대상에는 붙지 않았습니다.`);
  const store = await SQL_ADAPTER.make(await resolveTarget(tRaw), timeoutOpt(args), { inLock });
  if (cmd === "undo") { console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(되돌림):", JSON.stringify(await undoDiag(store, apply), null, 1)); return; }
  const proj = projectDiag(parsed!.records, year);
  console.log("옮기지 않는 칸(0031 에 칸 없음 — 일부러 다름):", JSON.stringify({ fields: EXCLUDED.map((e) => `${e.kind}.${e.field}`), values: proj.dropped }, null, 1));
  console.log("문항별상세의 빈 영역·난이도를 같은 시험지·같은 번호 문제은행 문항 값으로 채움:", JSON.stringify(proj.filled));
  const rs = proj.records;
  if (cmd === "plan") {
    const p = await planDiag(store, rs);
    console.log("미리 보기(쓰지 않음):", JSON.stringify(p, null, 1));
    if (p.details) console.log(detailText(p.details));
    const warn = splitWarning(p.left_split);
    if (warn) console.log(warn);
  }
  else if (cmd === "compare") {
    const r = await store.transaction(async (tx) => {
      const t = {} as typeof rs;
      for (const k of Object.keys(rs) as (keyof typeof rs)[]) t[k] = await tx.read(k);
      return await compareDiag(rs, t);
    }, false);
    console.log(JSON.stringify({ result: r.result, summary: r.summary, sums: r.sums.length, not_checked: r.not_checked }, null, 1));
  } else {
    const r = await runDiag(store, rs, apply);
    if (r.plan.details) console.log(detailText(r.plan.details));
    const warn = splitWarning(r.plan.left_split);
    if (warn) console.log(warn);
    const pr = r.plan.kinds.find((k) => k.kind === "prompts")!;
    console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify({ total: r.plan.total, compare: r.compare.summary, skipped_diff: r.skipped_diff }, null, 1));
    // 같은 key 가 이미 있는 AI 지시문(사람이 지시문 화면에서 저장)은 덮지도 겹치지도 않고 건너뜀
    if (pr.skip) console.log(`AI 지시문 건너뜀 ${pr.skip}개(이미 있는 key — 덮지 않음):`, pr.skip_keys.join(", "));
    // 성적표 배너 자리에 이미 배너가 있으면(원장님이 화면에서 올렸거나, 옮긴 뒤 화면에서 바꾸거나 지움) 덮지 않고 알림
    if (r.plan.kinds.find((k) => k.kind === "banner")!.skip) console.log("성적표 배너 건너뜀: 그 자리에 화면에서 올린(또는 옮긴 뒤 바꾼·지운) 배너가 있어 덮지 않았습니다.");
  }
}

if (import.meta.main) {
  try { await main(Deno.args); } catch (e) { console.error(explain(e)); Deno.exit(1); }
}
