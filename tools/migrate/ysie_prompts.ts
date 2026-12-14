// 외고·국제고(작업공간 B) AI 지시문 4개(pdf·common·area1·fo_report)를 옛 원본에서 옮기는 도구 — 항목 101. 뽑는 규칙·이어 붙이는 식은 jobs/ysie_prompts.ts 머리말.
// 저장소 폴더에서(npx deno run -A tools/migrate/ysie_prompts.ts <명령> …):
//   code  --code=<옛 코드 파일>                       옛 코드 파일만 읽어 표지·두 조각(환각 금지 문구·총평)을 찾았는지·글자 수·sha256 앞 12자. DB 에 붙지 않음
//   plan  --code=<파일> [--source=…] [--target=…]      미리 보기(아무것도 안 바꿈): 지시문마다 찾음/못 찾음·글자 수·sha256 앞 12자·W-HUB 에서 할 일(new·same·update·kept, 섞이면 mixed_kept=true — 넣기가 멈춤)
//   run   --code=<파일> [--apply] [--live-ok=<글자>]   넣기. --apply 없으면 시험 실행(넣고 대조한 뒤 되돌림). 실서버로 보이면 --apply 에 --live-ok 필요
//   undo  [--apply] [--live-ok=<글자>]                 되돌리기(이 도구가 넣었고 사람이 그 뒤 판을 넣지 않은 키만). --apply 없으면 지울 개수만
// 접속은 run.ts 와 같다: --source=cli:<옛 DB ref>(읽기 전용 질의) · --target=cli:<W-HUB ref>(임시 로그인 역할), 없으면 SOURCE_DB_URL·TARGET_DB_URL(없으면 안 보이게 묻는다).
// 옛 코드 파일: 옛 외고 사이트 GitHub 최종 배포본을 실행 직전에 새로 받아(저장소 밖 임시 폴더) 생기부 채점·PDF 바꾸기가 든 서버 쪽 JS 파일 경로를 넘긴다.
//   두 조각은 검수한 판의 지문(jobs/ysie_prompts.ts REVIEWED — 글자 수·sha256)과 같아야 하고 다르면 멈춘다(옛 원본이 바뀜 → 다시 검수한 뒤 그 값을 고친다).
//   출력의 code_sha256_12 는 기록용(GitHub 화면의 git 해시와는 다른 값), 끝나면 받은 사본을 지운다. 이 저장소에는 그 경로·이름·지시문 글을 적지 않는다.
// 차례(작업 카드 7 '지시문 넣기'): ① run.ts 의 ysie 옮기기 → ② 이 도구 plan → run --apply → ③ 작업공간 B 입시 켜기(ready). ② 는 ① 과 따로 되돌릴 수 있다.
// 지시문 글은 어디에도 찍지 않는다(글자 수·해시만). 실행 기록(core.migration_runs)에는 대조값(해시)·할 일·개수만.
import { assertDifferent, assertLiveOk, connectionDropped, explain, extract, load, looksLive, preview, resolveTarget, sourceOf, targetRaw, timeoutOpt, undo } from "./run.ts";
import type { ExtractResult } from "./lib.ts";
import job, { type CodeParts, type Pins, REVIEWED, compose, dbValues, dataOf, DB_KEYS, KEYS, oldSystem, parseCode, sha256Hex } from "./jobs/ysie_prompts.ts";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const s12 = async (t: string) => (await sha256Hex(t)).slice(0, 12);

export interface Prepared { ok: boolean; missing: string[]; summary: Record<string, unknown>; data?: ExtractResult }

/** 옛 코드 글 + 옛 DB 줄 → 넣을 자료와 보여 줄 요약(글 없음). 하나라도 못 찾으면 ok=false 와 못 찾은 것 */
/** pins: 조각이 같아야 하는 지문(기본 = 검수한 판 REVIEWED, 시험은 가상 조각의 값) */
export async function prepare(codeText: string, srcRows: unknown[] | null, pins: Pins = REVIEWED): Promise<Prepared> {
  const c = await parseCode(codeText, pins);
  const missing = [...c.missing];
  const summary: Record<string, unknown> = { code_sha256_12: (await sha256Hex(codeText)).slice(0, 12) };
  const parts = c.parts as CodeParts | undefined;
  if (parts) summary.code_parts = { lock: { chars: parts.lock.length, sha12: await s12(parts.lock) }, report: { chars: parts.report.length, sha12: await s12(parts.report) } };
  if (srcRows === null) return { ok: missing.length === 0, missing, summary };
  const d = dbValues(srcRows);
  missing.push(...d.missing);
  const found: Record<string, unknown> = {};
  const have = { pdf: d.values.pdf, common: d.values.common, area1: d.values.area1 !== undefined && parts ? "y" : undefined, fo_report: parts ? "y" : undefined };
  for (const k of KEYS) found[k] = have[k] === undefined ? "못 찾음" : "찾음";
  summary.prompts = found;
  if (missing.length) return { ok: false, missing, summary };
  const db = d.values as Record<keyof typeof DB_KEYS, string>;
  const comp = compose(parts!, db), old = oldSystem(parts!, db);
  for (const k of KEYS) found[k] = { found: true, chars: comp.prompts[k].length, sha12: await s12(comp.prompts[k]) };
  // W-HUB 서버가 이어 붙이는 꼴(admission_foai.ts·admission_job.ts)로 만든 지시문 부분이, 표지로 확인한 옛 코드 식(oldSystem)과 같은지.
  // 옛 코드를 실행한 값이 아니다(검수 #148 낮음 2) — 원본과 같다는 근거는 표지·덧붙임 검사와 검수한 판 지문(code_pins_ok)
  summary.code_pins_ok = true;
  summary.same_as_old_formula = {
    pdf: comp.prompts.pdf === old.pdf,
    area: `${comp.prompts.common}\n\n${comp.prompts.area1}` === old.area,
    report: `${comp.prompts.common}\n\n${comp.prompts.fo_report}` === old.report,
  };
  summary.report_extra_newlines = comp.report_extra_newlines;
  return { ok: true, missing, summary, data: await dataOf(comp) };
}

async function readCode(args: string[]): Promise<string> {
  const f = argVal(args, "code");
  if (!f) throw new Error("--code=<옛 코드 파일 경로> 가 필요합니다(옛 외고 사이트 GitHub 최종 배포본을 새로 받은 사본).");
  return await Deno.readTextFile(f);
}
/** 조각 지문: 늘 검수한 판(REVIEWED). 시험만 — 넣는 곳이 내 컴퓨터(localhost)일 때 WHUB_TEST_CODE_PINS(JSON)로 가상 조각의 값을 줄 수 있다.
 *  실서버로 보이는 곳(looksLive)·code 명령에는 이 값이 먹지 않는다(검수한 판이 아닌 글이 실서버로 가는 길이 없게) */
export function pinsFor(target: string | null): Pins {
  const raw = Deno.env.get("WHUB_TEST_CODE_PINS");
  if (!raw || target === null || looksLive(target)) return REVIEWED;
  const p = JSON.parse(raw) as Pins;
  const okPin = (x: { chars?: unknown; sha256?: unknown } | undefined) => !!x && Number.isInteger(x.chars) && /^[0-9a-f]{64}$/.test(String(x.sha256));
  if (!okPin(p?.lock) || !okPin(p?.report)) throw new Error("WHUB_TEST_CODE_PINS 모양이 틀립니다({lock:{chars,sha256},report:{chars,sha256}}).");
  return p;
}
const stopIf = (p: Prepared) => {
  if (p.ok) return;
  console.log("요약(글 없음):", JSON.stringify(p.summary, null, 1));
  throw new Error(`표지·원본 글을 못 찾아 멈춥니다(아무것도 하지 않음):\n - ${p.missing.join("\n - ")}`);
};

async function main(args: string[]) {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  const apply = args.includes("--apply");
  const tmin = timeoutOpt(args);
  if (cmd === "code") {
    const p = await prepare(await readCode(args), null);
    stopIf(p);
    console.log("옛 코드 파일(글 없음):", JSON.stringify(p.summary, null, 1));
  } else if (cmd === "plan" || cmd === "run") {
    const codeText = await readCode(args); // 파일이 없으면 접속하기 전에 멈춤
    const s = await sourceOf(args), tRaw = await targetRaw(args);
    assertDifferent(s, tRaw);
    if (cmd === "run" && apply) assertLiveOk(job, tRaw, args);
    const pins = pinsFor(tRaw);
    stopIf(await prepare(codeText, null, pins)); // 코드 표지·지문이 안 맞으면 DB 에 붙기 전에
    const src = await extract(job, s);
    const p = await prepare(codeText, src.rows, pins);
    stopIf(p);
    const t = await resolveTarget(tRaw);
    console.log("원본(글 없음):", JSON.stringify(p.summary, null, 1));
    if (cmd === "plan") console.log("미리 보기(쓰지 않음):", JSON.stringify(await preview(job, t, p.data!, {}, undefined, tmin), null, 1));
    else console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify(await load(job, t, p.data!, { apply, runBy: "ysie_prompts.ts", timeoutMin: tmin })));
  } else if (cmd === "undo") {
    const tRaw = await targetRaw(args);
    if (apply) assertLiveOk(job, tRaw, args);
    console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(rollback, 바뀌는 것 없음):", JSON.stringify(await undo(job, await resolveTarget(tRaw), apply, undefined, tmin), null, 1));
  } else {
    console.log("사용법은 파일 맨 위 주석을 보세요.");
    Deno.exit(1);
  }
}

if (import.meta.main) {
  try {
    await Promise.race([main(Deno.args), connectionDropped]);
  } catch (e) {
    console.error("멈춤:", explain(e));
    Deno.exit(1);
  }
}
