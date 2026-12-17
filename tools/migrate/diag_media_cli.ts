// 온라인 진단 옛 미디어(그림·듣기·로고/배너) → 비공개 저장소 bank-media 올리기 명령 줄. 핵심은 diag_media.ts(DB 없이 시험), 저장소 길은 storage_rest.ts.
//   순서는 파일 먼저, DB 줄 나중: 이 명령으로 올리고 대조가 '같음'이 된 뒤 diag.ts run --apply(넣기 전에 줄이 가리킬 파일이 저장소에 모두 있는지 먼저 봄).
//   npx deno run -A tools/migrate/diag_media_cli.ts plan    --source=<받은 루트 폴더> --settings=<설정 시트> [--manifest=<짝표 JSON>] [--class-avg=…]
//        미리 보기: 받은 파일 요약 · 짝짓기(애매·짝 없음 목록) · 올릴 계획 · 화면 규칙(30MB·종류·확장자)을 어긴 파일 목록. 저장소·DB 에 닿지 않는다.
//   npx deno run -A tools/migrate/diag_media_cli.ts run     --source=… --settings=… [--manifest=…]                       시험: 저장소를 읽어 올릴 것·같은 것·다른 것만 셈
//   npx deno run -A tools/migrate/diag_media_cli.ts run     --source=… --settings=… [--manifest=…] --apply [--live-ok=…]  올리기(덮지 않음, 올린 뒤 다시 받아 맞춤)
//   npx deno run -A tools/migrate/diag_media_cli.ts compare --source=… --settings=… [--manifest=…]                       전수 대조(크기·sha256, 저장소에만 있는 옮기기 경로)
//   npx deno run -A tools/migrate/diag_media_cli.ts undo    --target=<W-HUB DB> [--apply] [--live-ok=…]                  이 도구가 올린 것 가운데 bank.media 가 가리키지 않는 것만 지움
//        (DB 줄 되돌리기 diag.ts undo 를 먼저. --apply 가 없으면 지울 수만 셈)
//   저장소 주소·서비스 키는 환경 변수 TARGET_STORAGE_URL·TARGET_STORAGE_KEY(record_files_copy.ts 와 같은 이름 — 없으면 넣는 법을 알리고 멈춤). 코드에 주소·키 없음.
//   실서버로 보이는 곳(localhost 가 아닌 저장소·DB)에 run --apply · undo --apply 는 --live-ok=<LIVE_OK>(diag_source.ts, diag.ts 와 같은 확인 글자)가 같아야만 돈다. 접속하기 전에 본다.
//   출력: 개수·합계와 옮길 줄 key, 문제 파일은 받은 폴더 안 위치(원장님 PC 화면에만 — 저장소·문서에 남기지 않음). 학생 이름·점수 없음.
//   끝 코드: 실패·다름·애매·규칙 위반·받은 파일 없음이 있으면 1.
import postgres from "postgres";
import { pgOptions } from "./conn.ts";
import { parseDiag } from "./diag_sheet.ts";
import { checkPlan, compareMedia, denoFs, type ManifestRow, mediaPlan, restStore, scanSummary, undoMedia, uploadPlan } from "./diag_media.ts";
import { loadSourceFull, storeFrom } from "./diag_source.ts";
import { assertWhub, explain, resolveTarget } from "./run.ts";
import { ensurePrivate } from "./storage_rest.ts";
import { MEDIA_BUCKET } from "../../supabase/functions/api/lib/bank_media_rules.ts";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const rel = (root: string, p: string) => (p.startsWith(root) ? p.slice(root.length).replace(/^[\\/]+/, "") : p);

/** 받은 폴더 → 옮길 줄 · 계획 · 짝짓기 · 규칙 위반 */
export async function planOf(args: string[]) {
  const root = argVal(args, "source"), settings = argVal(args, "settings");
  if (!root || !settings) throw new Error("--source=<받은 루트 폴더> 와 --settings=<설정 시트 파일> 이 필요합니다.");
  const mf = argVal(args, "manifest");
  const manifest: ManifestRow[] = mf ? JSON.parse(new TextDecoder().decode(await Deno.readFile(mf))) : [];
  const { src, scan, att } = await loadSourceFull(root, { settings, classAvg: argVal(args, "class-avg"), manifest });
  const parsed = parseDiag(src), plan = mediaPlan(parsed.records, scan.files);
  const issues = await checkPlan(plan, (p) => denoFs.readFile(p));
  const summary = {
    받은_파일: scanSummary(scan.files, att.no_id),
    짝짓기: { 짝표_줄: manifest.length, 안_맞은_짝표_줄: att.unused, 겹친_짝표_줄: att.dup, 애매: att.ambiguous.length, 짝_없음: att.unmatched.length },
    계획: { 올릴_파일: plan.items.length, 바이트: plan.items.reduce((a, i) => a + i.bytes, 0), 받은_파일_없는_줄: plan.missing_local.length, notes: plan.notes },
    규칙_위반: { 크기_초과: issues.filter((i) => i.why === "too_big").length, 종류_다름: issues.filter((i) => i.why === "bad_type").length, 확장자_다름: issues.filter((i) => i.why === "ext_mismatch").length },
  };
  const lists = {
    애매한_파일: att.ambiguous, 짝_없는_파일: att.unmatched, 받은_파일_없는_줄: plan.missing_local,
    규칙_위반_파일: issues.map((i) => `${i.why} · ${rel(root, i.local)} · ${i.detail}`),
  };
  const bad = att.ambiguous.length + issues.length + plan.missing_local.length;
  return { plan, summary, lists, bad };
}

async function inUse(target: string): Promise<Set<string>> {
  const t = await resolveTarget(target);
  const [url, o] = pgOptions(t);
  const sql = url ? postgres(url, o) : postgres(o);
  try {
    return await sql.begin(async (tx) => {
      await tx`set transaction read only`;
      if (typeof t !== "string") await tx.unsafe(`set local role ${t.role}`);
      await assertWhub(tx);
      return new Set((await tx`select storage_path from bank.media`).map((r) => String(r.storage_path)));
    });
  } finally {
    await sql.end();
  }
}

async function main(args: string[]): Promise<number> {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  if (!["plan", "run", "compare", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); return 2; }
  const apply = args.includes("--apply");
  if (apply && cmd !== "run" && cmd !== "undo") throw new Error("--apply 는 run · undo 에만 씁니다.");
  if (cmd === "undo") {
    const target = argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL");
    if (!target) throw new Error("--target(또는 TARGET_DB_URL)이 필요합니다 — 쓰는 곳(bank.media)을 읽어 그 파일은 남깁니다.");
    const s = await storeFrom(args, apply, [target]);
    console.log(apply ? "되돌리기:" : "되돌리기 시험(지우지 않음):", JSON.stringify(await undoMedia(restStore(s), await inUse(target), apply), null, 1));
    return 0;
  }
  const { plan, summary, lists, bad } = await planOf(args);
  console.log("미리 보기:", JSON.stringify(summary, null, 1));
  for (const [k, v] of Object.entries(lists)) if (v.length) console.log(`${k}(${v.length}):\n  ${v.slice(0, 200).join("\n  ")}${v.length > 200 ? "\n  …" : ""}`);
  if (cmd === "plan") return bad ? 1 : 0;
  const s = await storeFrom(args, apply);
  const store = restStore(s);
  if (cmd === "compare") {
    const c = await compareMedia(plan, store);
    console.log("전수 대조:", JSON.stringify({ result: c.result, planned: c.planned, bytes: c.bytes, missing: c.missing.length, differ: c.differ.length, extra: c.extra.length, missing_local: c.missing_local.length }, null, 1));
    if (!c.ok) console.log("다른 줄 key:", JSON.stringify({ missing: c.missing.slice(0, 50), differ: c.differ.slice(0, 50), extra: c.extra.slice(0, 50) }, null, 1));
    return c.ok ? 0 : 1;
  }
  if (apply) await ensurePrivate(s, MEDIA_BUCKET);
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
