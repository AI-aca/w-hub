// 온라인 진단 옛 미디어(그림·듣기·로고/배너) → 비공개 저장소 bank-media 올리기 명령 줄. 핵심은 diag_media.ts(DB 없이 시험), 저장소 길은 storage_rest.ts, DB 쪽은 diag_media_db.ts.
//   순서는 파일 먼저, DB 줄 나중: 이 명령으로 올리고 대조가 '같음'이 된 뒤 diag.ts run --apply(넣기 전에 짝 표시와, 줄이 가리킬 파일이 저장소에 크기·sha256 까지 모두 같은지 봄).
//   npx deno run -A tools/migrate/diag_media_cli.ts plan    --source=<받은 루트 폴더> --settings=<설정 시트> [--manifest=<짝표 JSON>] [--class-avg=…]
//        미리 보기: 받은 파일 요약 · 짝짓기(애매·짝 없음·이름만으로 이음 수) · 올릴 계획(실제 종류로 올리는 수) · 화면 규칙(30MB·그림/소리 종류)을 어긴 수. 저장소·DB 에 닿지 않는다.
//   npx deno run -A tools/migrate/diag_media_cli.ts run     --source=… --settings=… [--manifest=…]                       시험: 저장소를 읽어 올릴 것·같은 것·다른 것만 셈
//   npx deno run -A tools/migrate/diag_media_cli.ts run     --source=… --settings=… [--manifest=…] --target=<W-HUB DB> --apply [--accept-ambiguous] [--accept-gaps] [--adopt-pair=<값>] [--live-ok=…]
//        올리기(덮지 않음, 올린 뒤 다시 받아 맞춤). 먼저 DB·저장소 짝 표시를 맞춘다(양쪽 모두 처음이면 새로 남김, 다르면 멈춤). 짝이 애매한 파일이 있으면 --accept-ambiguous 없이는 멈춤
//   npx deno run -A tools/migrate/diag_media_cli.ts compare --source=… --settings=… [--manifest=…]                       전수 대조(크기·sha256, 저장소에만 있는 옮기기 경로)
//   npx deno run -A tools/migrate/diag_media_cli.ts undo    --source=<받은 루트 폴더> --target=<W-HUB DB> [--apply] [--live-ok=…]
//        이 도구가 올린 것 가운데 bank.media 가 가리키지 않고 받은 폴더에 같은 sha256 이 있는 것만 지움. 짝 표시가 같아야 돈다. 지울 수를 먼저 보이고,
//        지우는 동안 옮기기 잠금(diag.ts 넣기와 같은 열쇠)을 잡고 쓰는 경로를 다시 읽는다. (DB 줄 되돌리기 diag.ts undo 를 먼저. --apply 가 없으면 지울 수만 셈)
//   저장소 주소·서비스 키는 환경 변수 TARGET_STORAGE_URL·TARGET_STORAGE_KEY(record_files_copy.ts 와 같은 이름 — 없으면 넣는 법을 알리고 멈춤). 코드에 주소·키 없음.
//   --storage=cli 면 주소·키를 넘기지 않는다: 로그인된 supabase CLI 로 읽고 올린다(storage_cli.ts). --target=cli:<W-HUB ref> 와 같은 프로젝트의 저장소를 열므로 compare 에도 --target 이 있어야 한다.
//   실서버로 보이는 곳(localhost 가 아닌 저장소·DB)에 run --apply · undo --apply 는 --live-ok=<LIVE_OK>(diag_source.ts, diag.ts 와 같은 확인 글자)와 --confirm-prod=<W-HUB ref> · --approval="<승인 근거>" 가 모두 있어야만 돈다. 접속하기 전에 본다.
//   출력: 화면에는 개수·합계와 옮길 줄 key 만. 파일 이름·받은 폴더 안 위치가 든 목록은 받은 폴더 옆 <받은 폴더>.diag-media-list.txt 에만 적는다(저장소·문서에 남기지 않음). 학생 이름·점수 없음.
//   run --apply 는 짝 없음·규칙 위반·받은 파일 없는 줄이 있으면 --accept-gaps 없이는 올리지 않는다(검수 Rv284 9 — 목록 파일을 보고 그대로 가도 되는지 사람이 정함).
//   DB 에는 짝 표시가 없고 저장소에만 하나 있으면(앞서 올리다 끊김 등) 저절로 잇지 않고 멈춘다 — 이 DB 가 맞으면 멈춤 안내에 나온 값을 그대로 --adopt-pair=<값> 으로(검수 Rv284 A2 · N2).
//   짝표에 있는데 받은 폴더에 없는 파일이 있으면 run · compare 는 멈춘다(--accept-gaps 로도 못 넘어감). 빼고 넣으려면 파일마다 --allow-missing=<목록 파일의 이름> 을 하나씩(diag.ts 도 같음).
//   undo 와 run(·diag.ts run --apply)은 같이 돌리지 않는다(검수 Rv284 8·C). 같이 돌아도 diag.ts 넣기는 잠금 안에서 다시 보고 멈추지만, 올리기가 '같음'으로 건너뛴 파일을 undo 가 지울 수는 있다.
//   끝 코드: 실패·다름·애매·규칙 위반·받은 파일 없음이 있으면 1.
import { parseDiag } from "./diag_sheet.ts";
import { checkPlan, compareMedia, denoFs, type ManifestRow, mediaPlan, restStore, scanMedia, scanSummary, undoMedia, uploadPlan } from "./diag_media.ts";
import { checkPair, lockedInUse, readDbSide } from "./diag_media_db.ts";
import { loadSourceFull, missingLeft, missingStop, storeFrom } from "./diag_source.ts";
import { explain } from "./run.ts";
import { ensurePrivate } from "./storage_rest.ts";
import { MEDIA_BUCKET } from "../../supabase/functions/api/lib/bank_media_rules.ts";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const rel = (root: string, p: string) => (p.startsWith(root) ? p.slice(root.length).replace(/^[\\/]+/, "") : p);
/** 파일 이름이 든 목록을 적는 곳: 받은 폴더 옆(받은 폴더 이름 + .diag-media-list.txt). 화면 출력에는 이름을 내지 않는다 */
export const listPath = (root: string) => `${root.replace(/[\\/]+$/, "")}.diag-media-list.txt`;

/** 받은 폴더 → 옮길 줄 · 계획 · 짝짓기 · 규칙 위반. 파일 이름이 든 목록은 lists(목록 파일에만 적음) */
export async function planOf(args: string[]) {
  const root = argVal(args, "source"), settings = argVal(args, "settings");
  if (!root || !settings) throw new Error("--source=<받은 루트 폴더> 와 --settings=<설정 시트 파일> 이 필요합니다.");
  const mf = argVal(args, "manifest");
  const manifest: ManifestRow[] = mf ? JSON.parse(new TextDecoder().decode(await Deno.readFile(mf))) : [];
  const { src, scan, att } = await loadSourceFull(root, { settings, classAvg: argVal(args, "class-avg"), manifest });
  const parsed = parseDiag(src), plan = mediaPlan(parsed.records, scan.files);
  const issues = await checkPlan(plan, (p) => denoFs.readFile(p));
  const local = new Map(plan.items.map((i) => [i.key, i.local]));
  const summary = {
    받은_파일: scanSummary(scan.files, att.no_id),
    짝짓기: { 짝표_줄: manifest.length, 안_맞은_짝표_줄: att.unused, 짝표에_있는데_없는_파일: att.missing.length, 겹친_짝표_줄: att.dup, 애매: att.ambiguous.length, 짝_없음: att.unmatched.length, 이름만으로_이음: att.name_only.length, 크기로_이음: att.by_size.length },
    계획: {
      올릴_파일: plan.items.length, 바이트: plan.items.reduce((a, i) => a + i.bytes, 0), 받은_파일_없는_줄: plan.missing_local.length,
      확장자와_실제_종류가_달라_실제_종류로_올림: plan.renamed.length, notes: { ...scan.notes, ...plan.notes },
    },
    규칙_위반: { 크기_초과: issues.filter((i) => i.why === "too_big").length, 종류_다름_또는_읽지_못함: issues.filter((i) => i.why === "bad_type").length },
  };
  const lists: Record<string, string[]> = {
    짝표에_있는데_없는_파일: att.missing,
    애매한_파일: att.ambiguous, 짝_없는_파일: att.unmatched, 이름만으로_이은_파일: att.name_only, 크기로_이은_파일: att.by_size, 받은_파일_없는_줄: plan.missing_local,
    실제_종류로_올리는_파일: plan.renamed.map((k) => `${k} · ${rel(root, local.get(k) ?? "")}`),
    규칙_위반_파일: issues.map((i) => `${i.why} · ${rel(root, i.local)} · ${i.detail}`),
  };
  const bad = att.ambiguous.length + issues.length + plan.missing_local.length;
  const gaps = { 짝_없음: att.unmatched.length, 규칙_위반: issues.length, 받은_파일_없는_줄: plan.missing_local.length };
  return { root, plan, summary, lists, bad, ambiguous: att.ambiguous.length, gaps, missing: att.missing };
}

/** 목록 파일 쓰기(받은 폴더 옆). 화면에는 개수와 이 파일 위치만 */
async function writeLists(root: string, lists: Record<string, string[]>): Promise<string | null> {
  const parts = Object.entries(lists).filter(([, v]) => v.length);
  if (!parts.length) return null;
  const p = listPath(root);
  await Deno.writeTextFile(p, parts.map(([k, v]) => `${k}(${v.length}):\n  ${v.join("\n  ")}\n`).join("\n"));
  return p;
}

async function main(args: string[]): Promise<number> {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  if (!["plan", "run", "compare", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); return 2; }
  const apply = args.includes("--apply");
  if (apply && cmd !== "run" && cmd !== "undo") throw new Error("--apply 는 run · undo 에만 씁니다.");
  const target = argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL");
  if (cmd === "undo") {
    const root = argVal(args, "source");
    if (!target) throw new Error("--target(또는 TARGET_DB_URL)이 필요합니다 — 쓰는 곳(bank.media)을 읽어 그 파일은 남깁니다.");
    if (!root) throw new Error("--source=<받은 루트 폴더> 가 필요합니다 — 받은 폴더에 같은 sha256 이 있어 다시 올릴 수 있는 파일만 지웁니다.");
    const s = await storeFrom(args, apply, [target]), store = restStore(s);
    await checkPair(target, store, false);
    const local = new Set((await scanMedia(root)).files.map((f) => f.sha256).filter(Boolean));
    const r = await undoMedia(store, {
      inUse: (await readDbSide(target)).inUse, local, apply, locked: lockedInUse(target),
      onPlan: (n) => console.log(`지울 파일 ${n}개(이 도구가 올린 것 · 쓰는 곳 없음 · 받은 폴더에 같은 지문 있음)${apply ? " — 지웁니다." : ""}`),
    });
    console.log(apply ? "되돌리기:" : "되돌리기 시험(지우지 않음):", JSON.stringify(r, null, 1));
    return 0;
  }
  const { root, plan, summary, lists, bad, ambiguous, gaps, missing } = await planOf(args);
  console.log("미리 보기:", JSON.stringify(summary, null, 1));
  const lp = await writeLists(root, lists);
  if (lp) console.log(`파일 이름이 든 목록: ${lp}(받은 폴더 옆에만 적음)`);
  const lack = missingLeft(missing, args).length;
  if (cmd === "plan") { if (lack) console.log(missingStop(lack)); return bad || lack ? 1 : 0; }
  if (lack) throw new Error(missingStop(lack));
  if (apply && !target) throw new Error("run --apply 는 --target(또는 TARGET_DB_URL)이 필요합니다 — DB·저장소 양쪽에 짝 표시를 남기거나 맞춰 봅니다. 아무것도 올리지 않았습니다.");
  if (apply && ambiguous && !args.includes("--accept-ambiguous")) {
    throw new Error(`짝이 애매한 파일이 ${ambiguous}개 있습니다(목록 파일 참고). 짝표를 고치거나, 그 파일들을 드라이브 ID 없이 올려도 되면 --accept-ambiguous 를 함께 넘기세요. 아무것도 올리지 않았습니다.`);
  }
  const gapN = Object.values(gaps).reduce((a, n) => a + n, 0);
  if (apply && gapN && !args.includes("--accept-gaps")) {
    throw new Error(`올리지 못하거나 짝을 모르는 파일이 있습니다(${Object.entries(gaps).filter(([, n]) => n).map(([k, n]) => `${k.replace(/_/g, " ")} ${n}`).join(" · ")} — 목록 파일 참고). 그대로 올려도 되면 --accept-gaps 를 함께 넘기세요(짝 없음은 내용 지문 경로로 올라가고, 규칙 위반·받은 파일 없는 줄은 올리지 않습니다). 아무것도 올리지 않았습니다.`);
  }
  const s = await storeFrom(args, apply, target && apply ? [target] : []);
  const store = restStore(s);
  if (cmd === "compare") {
    const c = await compareMedia(plan, store);
    console.log("전수 대조:", JSON.stringify({ result: c.result, planned: c.planned, bytes: c.bytes, missing: c.missing.length, differ: c.differ.length, extra: c.extra.length, missing_local: c.missing_local.length }, null, 1));
    if (!c.ok) console.log("다른 줄 key:", JSON.stringify({ missing: c.missing.slice(0, 50), differ: c.differ.slice(0, 50), extra: c.extra.slice(0, 50) }, null, 1));
    return c.ok ? 0 : 1;
  }
  if (apply) {
    await ensurePrivate(s, MEDIA_BUCKET);
    const p = await checkPair(target!, store, true, argVal(args, "adopt-pair") ?? "");
    console.log(p.created ? "짝 표시: DB·저장소 양쪽에 새로 남김" : "짝 표시: DB·저장소가 같음(이어 올림)");
  }
  const r = await uploadPlan(plan, store, (p) => denoFs.readFile(p), apply, [s.key, s.url]);
  console.log(apply ? "올리기:" : "올리기 시험(올리지 않음):", JSON.stringify({
    [apply ? "올림" : "올릴_것"]: r.put, 같음: r.same, 다름_덮지_않음: r.conflict.length, 규칙_위반_건너뜀: r.skipped.length, 실패: r.failed.length, 바이트: r.bytes, 오류: r.errors,
  }, null, 1));
  if (r.conflict.length || r.failed.length) console.log("다름·실패 줄 key:", JSON.stringify({ conflict: r.conflict.slice(0, 50), failed: r.failed.slice(0, 50) }, null, 1));
  return r.conflict.length || r.failed.length || bad ? 1 : 0;
}

if (import.meta.main) {
  try { Deno.exitCode = await main(Deno.args); } catch (e) { console.error("멈춤:", explain(e)); Deno.exit(1); }
}
