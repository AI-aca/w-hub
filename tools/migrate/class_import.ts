// 실전특강 지난 기록 · 새 학기 자료 넣기 명령 줄(원본 = 파일). 넣기 · 미리 보기 · 되돌리기 · 안전장치는 run.ts 그대로.
//   D="npx deno run -A --config tools/migrate/deno.json tools/migrate/class_import.ts"
//   $D plan --course=<과정 이름> --record-term=<학기 이름> --excel=<기록 엑셀> [--record-mocks=1:2028-1:2026-11-07,…] --plan-term=<학기 이름> --plan=<새 학기 자료.json> [--add-staff]
//   $D run  …같은 옵션…                      넣어 보고 대조한 뒤 되돌림(시험 실행)
//   $D run  …같은 옵션… --apply              실제로 넣기(실서버면 --confirm-prod=<ref> --approval="<승인 근거>" 도)
//   $D check …같은 옵션…                    넣은 뒤 대조(읽기만): 엑셀 과목 종합점수 ↔ 서버 셈, 같은 수 · 다른 수
//   $D undo [--apply]                        이 도구가 넣었고 그 뒤 사람이 고치지 않은 것만 빼기(기본은 시험 실행)
// --excel(지난 기록) 과 --plan(새 학기 자료) 은 하나만 주어도 된다. 자료 모양은 class_sheet.ts 머리말 · PlanFile.
// --add-staff: 강사 목록에 없는 선생님의 강사 줄을 만든다(이름 · 과목만, 계정에는 잇지 않음). 없으면 강사 없이 넣고 개수로 알린다.
// --term-rules: 기록 학기에만 엑셀 식(출결 5 · 교재 5 · 태도 10 · 과제 15 · 적극성 5 · 복습 25 · 모의 35)을 평가 규칙으로 넣는다. 과정에 규칙 줄이 하나라도 있으면 넣지 않는다.
// --record-mocks=<회>:<학년도>-<차수>:<시행일>,…: 모의고사 메뉴에 이미 있는 시험을 학년도 · 차수로 골라 기록 학기의 그 회로 잇는다(점수는 넣지 않음). 시험이 없거나 여럿이면 잇지 않고 알린다.
// --names=<파일>: plan 에서 못 이은 학생의 이름을 그 파일에만 쓴다(whub- 로 시작하는 임시 폴더 안만).
// 넣는 곳: --target=<W-HUB 주소 | cli:<ref>> 또는 환경 변수 TARGET_DB_URL. 출력은 개수 · 반 · 센터 · 날짜뿐(이름 없음).
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { mocksOpt, type PlanFile, readPlan, readRecordSheets, type Row, toExtract } from "./class_sheet.ts";
import { check } from "./class_check.ts";
import job, { namesPlan } from "./jobs/class_import.ts";
import { approvalOf, assertLiveOk, explain, load, preview, resolveTarget, timeoutOpt, undo } from "./run.ts";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

/** 기록 엑셀의 셈 식(총괄이 12-28 엑셀 식을 열어 확인): 빈 항목 0점 방식 · 노트 감점 없음 */
export const EXCEL_RULE: Row = { t: "rule", weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: RULES_DEF.cat_weights, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
  note_penalty: 0, alert: RULES_DEF.alert, review_n: 2, mock_mode: "avg", act_mode: "grade", test_mode: "review" };

/** 옵션과 파일 → 넣을 자료 · 작업 옵션 · 엑셀 요약(개수만) */
export async function prepare(args: string[]) {
  const course = argVal(args, "course"), excel = argVal(args, "excel"), planPath = argVal(args, "plan"), mocks = argVal(args, "record-mocks");
  const record_term = argVal(args, "record-term"), plan_term = argVal(args, "plan-term");
  if (!course) throw new Error("--course=<과정 이름> 이 필요합니다.");
  if (!excel && !planPath && !mocks) throw new Error("--excel · --plan · --record-mocks 가운데 하나는 있어야 합니다.");
  const rule = args.includes("--term-rules");
  if ((excel || mocks || rule) && !record_term) throw new Error("--record-term=<지난 기록의 학기 이름> 이 필요합니다.");
  if (planPath && !plan_term) throw new Error("--plan-term=<새 학기 이름> 이 필요합니다.");
  if (record_term && record_term === plan_term) throw new Error("--record-term 과 --plan-term 이 같습니다.");
  const sheet = excel ? readRecordSheets(await readXlsx(await Deno.readFile(excel))) : null;
  const rows: Row[] = [...(sheet?.rows ?? []), ...(rule ? [EXCEL_RULE] : []), ...(mocks ? mocksOpt(mocks).map((m) => ({ t: "mock", term: "record", ...m })) : []),
    ...(planPath ? readPlan(JSON.parse(await Deno.readTextFile(planPath)) as PlanFile) : [])];
  return { data: toExtract(rows), opts: { course, record_term, plan_term, add_staff: args.includes("--add-staff") }, summary: sheet?.summary ?? null, totals: sheet?.totals ?? [] };
}

/** 화면에 보일 결과: 되돌리기용 번호 목록(made)은 개수로만 */
export function shown(r: unknown): unknown {
  const o = r as { report?: { made?: Record<string, unknown[]> } };
  if (!o?.report?.made) return r;
  return { ...o, report: { ...o.report, made: Object.fromEntries(Object.entries(o.report.made).map(([k, v]) => [k, v.length])) } };
}

async function main(args: string[]) {
  const [cmd] = args.filter((a) => !a.startsWith("--"));
  const apply = args.includes("--apply"), tmin = timeoutOpt(args);
  const tRaw = argVal(args, "target") ?? Deno.env.get("TARGET_DB_URL");
  if (!["plan", "run", "check", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); Deno.exit(1); }
  if (!tRaw) throw new Error("--target 또는 환경 변수 TARGET_DB_URL 이 필요합니다.");
  if (apply) assertLiveOk(job, tRaw, args); // 접속하기 전에
  if (cmd === "undo") {
    console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(rollback, 바뀌는 것 없음):", JSON.stringify(await undo(job, await resolveTarget(tRaw), apply, undefined, tmin), null, 1));
    return;
  }
  const names = argVal(args, "names");
  if (names && !/[\\/]whub-[^\\/]+[\\/][^\\/]+$/.test(names)) throw new Error("--names 는 whub- 로 시작하는 임시 폴더 안의 파일이어야 합니다(이름이 들어 있어 저장소에 두지 않습니다).");
  const { data, opts, summary, totals } = await prepare(args);
  if (summary) console.log("엑셀 요약:", JSON.stringify(summary, null, 1));
  const t = await resolveTarget(tRaw);
  if (cmd === "check") { console.log("대조(읽기만):", JSON.stringify(await check(t, data, opts, totals, tmin), null, 1)); return; }
  if (cmd === "plan") {
    const p = await preview(job, t, data, opts, undefined, tmin) as { blocked?: Record<string, unknown> };
    console.log("미리 보기(쓰지 않음):", JSON.stringify(p, null, 1));
    if (names) { await Deno.writeTextFile(names, JSON.stringify(await preview({ ...job, plan: namesPlan }, t, data, opts, undefined, tmin), null, 1)); console.log("못 이은 학생 이름은 파일에만 적었습니다:", names); }
    if (Object.keys(p.blocked ?? {}).length) throw new Error("막힌 것(blocked)이 있어 이대로는 넣을 수 없습니다.");
  } else console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify(shown(await load(job, t, data, { apply, runBy: "class_import.ts", opts, timeoutMin: tmin, approval: approvalOf(args) })), null, 1));
}

if (import.meta.main) {
  try { await main(Deno.args); } catch (e) { console.error("멈춤:", explain(e)); Deno.exit(1); }
}
