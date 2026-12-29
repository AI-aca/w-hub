// 실전특강 지난 기록 · 새 학기 자료 넣기 명령 줄(원본 = 파일). 넣기 · 미리 보기 · 되돌리기 · 안전장치는 run.ts 그대로.
//   D="npx deno run -A --config tools/migrate/deno.json tools/migrate/class_import.ts"
//   $D plan --course=<과정 이름> --record-term=<학기 이름> --excel=<기록 엑셀> [--record-mocks=1:2028-1:2026-11-07,…] --plan-term=<학기 이름> --plan=<새 학기 자료.json> [--add-staff]
//   $D run  …같은 옵션…                      넣어 보고 대조한 뒤 되돌림(시험 실행)
//   $D run  …같은 옵션… --apply              실제로 넣기(실서버면 --confirm-prod=<ref> --approval="<승인 근거>" 도)
//   $D check …같은 옵션…                    넣은 뒤 대조(읽기만): 엑셀 과목 종합점수 ↔ 서버 셈, 같은 수 · 다른 수
//   $D cells …같은 옵션…                    엑셀 반 × 과목 탭의 주차마다 채워진 칸 수 ↔ 사이트 기록 줄 수를 나란히(읽기만, 수만)
//   $D undo [--apply]                        이 도구가 넣었고 그 뒤 사람이 고치지 않은 것만 빼기(기본은 시험 실행)
// --excel(지난 기록) 과 --plan(새 학기 자료) 은 하나만 주어도 된다. 자료 모양은 class_sheet.ts 머리말 · PlanFile.
// --add-staff: 강사 목록에 없는 선생님의 강사 줄을 만든다(이름 · 과목만, 계정에는 잇지 않음). 없으면 강사 없이 넣고 개수로 알린다.
//   이름은 한글만 남기고 뒤의 직함을 뗀 꼴로 견준다. 목록에 비슷한 이름이 있어 헷갈리는 선생님이 한 명이라도 있으면 전부 막는다.
// --term-rules: 기록 학기에만 엑셀 식(출결 5 · 교재 5 · 태도 10 · 과제 15 · 적극성 5 · 복습 25 · 모의 35)을 평가 규칙으로 넣는다. 과정에 규칙 줄이 하나라도 있으면 넣지 않는다.
// --record-mocks=<회>:<학년도>-<차수>:<시행일>,…: 모의고사 메뉴에 이미 있는 시험을 학년도 · 차수로 골라 기록 학기의 그 회로 잇는다(점수는 넣지 않음). 시험이 없거나 여럿이면 잇지 않고 알린다.
// --names=<파일>: plan 에서 못 이은 학생과 헷갈리는 선생님의 이름을 그 파일에만 쓴다(사용자 임시 폴더 아래 whub- 로 시작하는 폴더 안만).
// --mismatch=skip|put: 이름은 맞지만 센터 글자 · 지금 반 · 수강 상태가 다른 학생이 있으면 기본은 전부 막는다. skip = 그 학생만 빼고 넣기, put = 그 학생도 넣기.
//   센터 글자는 센터 이름의 앞이나 뒤와 같으면 같은 센터로 본다. 뒤쪽으로 맞은 수와 짝(엑셀 글자 → 사이트 센터)은 '한눈에'에 나온다. 한 글자이거나 그 작업공간의 센터(과거 자료용도 셈) 둘 이상에 맞으면 다른 것으로 보고 막는다.
// --no-center=skip|put: 엑셀에 센터 글자가 없어 견줄 수 없는 학생이 있으면 기본은 전부 막는다. 뜻은 --mismatch 와 같다.
// --dated=skip|put: 옮겨 온 횟수를 넣을 학생에게 그 학기의 날짜 있는 지각 · 결석 · 미지참 · 태도 지적이 이미 있으면(두 번 셀 수 있음) 기본은 전부 막는다. skip = 그 학생의 옮겨 온 횟수만 빼고 넣기, put = 그래도 넣기.
// 넣는 곳: --target=<W-HUB 주소 | cli:<ref>> 또는 환경 변수 TARGET_DB_URL. 출력은 개수 · 반 · 센터 · 날짜뿐(이름 없음).
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { readXlsx } from "../../web/src/shared/core/xlsx_read.ts";
import { RULES_DEF } from "../../supabase/functions/api/lib/weekly_eval.ts";
import { whubTmpBase } from "../tmp.mjs";
import { mocksOpt, type PlanFile, readPlan, readRecordSheets, type Row, type SheetSummary, toExtract } from "./class_sheet.ts";
import { cells, check } from "./class_check.ts";
import job, { namesPlan } from "./jobs/class_import.ts";
import { approvalOf, assertLiveOk, explain, load, preview, resolveTarget, timeoutOpt, undo } from "./run.ts";

const argVal = (args: string[], k: string) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);

/** 기록 엑셀의 셈 식(총괄이 12-28 엑셀 식을 열어 확인): 빈 항목 0점 방식 · 노트 감점 없음 */
export const EXCEL_RULE: Row = { t: "rule", weights: { att: 5, book: 5, beh: 10, hw: 15, act: 5, test: 25, mock: 35 }, cat_weights: RULES_DEF.cat_weights, hw_scale: { A: 100, B: 60, C: 20, D: 0 },
  note_penalty: 0, alert: RULES_DEF.alert, review_n: 2, mock_mode: "avg", act_mode: "grade", test_mode: "review", points: RULES_DEF.points }; // points 는 이미 있는 규칙과 견줄 때만 쓴다(새 줄은 비워 두면 이 값)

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
  const pick = (k: string) => {
    const v = argVal(args, k);
    if (args.some((a) => a === `--${k}` || a.startsWith(`--${k}=`)) && !["skip", "put"].includes(v ?? "")) throw new Error(`--${k} 는 skip(빼고 넣기) 이나 put(그래도 넣기) 이어야 합니다.`);
    return v;
  };
  const mismatch = pick("mismatch"), no_center = pick("no-center"), dated = pick("dated");
  const sheet = excel ? readRecordSheets(await readXlsx(await Deno.readFile(excel))) : null;
  const rows: Row[] = [...(sheet?.rows ?? []), ...(rule ? [EXCEL_RULE] : []), ...(mocks ? mocksOpt(mocks).map((m) => ({ t: "mock", term: "record", ...m })) : []),
    ...(planPath ? readPlan(JSON.parse(await Deno.readTextFile(planPath)) as PlanFile) : [])];
  return { data: toExtract(rows), opts: { course, record_term, plan_term, add_staff: args.includes("--add-staff"), mismatch, no_center, dated }, summary: sheet?.summary ?? null, totals: sheet?.totals ?? [] };
}

/** --names 파일 자리: 사용자 임시 폴더 아래 whub-… 폴더 안인가(이어진 폴더는 실제 자리로 본다) */
export function namesOk(path: string, base = whubTmpBase()): boolean {
  try { const at = relative(Deno.realPathSync(base), Deno.realPathSync(dirname(resolve(path)))); return /^whub-/.test(at) && !isAbsolute(at); } catch { return false; }
}

/** 넣는 곳을 사람이 알아볼 글로(비밀번호 · 계정은 빼고 주소와 프로젝트 번호만) */
export function placeOf(t: string): string {
  if (t.startsWith("cli:")) return t;
  try { const u = new URL(t), ref = decodeURIComponent(u.username).split(".")[1]; return `${u.hostname}:${u.port || 5432}${u.pathname}${ref ? ` (${ref})` : ""}`; } catch { return "읽을 수 없는 주소"; }
}

/** 미리 보기의 확인할 것만 한눈에(숫자 · 규칙 줄만, 이름 없음) */
// deno-lint-ignore no-explicit-any
export function glance(p: any, s: SheetSummary | null, rows: Row[]): Record<string, unknown> {
  const m = p.match, e = m["엑셀 학생"], tail = m["센터 글자가 이름의 뒤쪽으로 맞은 학생"] as { 엑셀: string; 사이트: string; 학생: number }[];
  return {
    "막힌 까닭 수(0 이어야 함)": Object.keys(p.blocked ?? {}).length,
    "센터 글자가 이름의 뒤쪽으로 맞은 학생": `${tail.reduce((a, x) => a + x.학생, 0)}${tail.length ? ` (${tail.map((x) => `${x.엑셀} → ${x.사이트} ${x.학생}`).join(" · ")})` : ""}`,
    "센터 글자가 다른 학생": m["센터 글자가 다른 학생"], "그 가운데 한 글자이거나 여러 센터에 맞는 학생": m["센터 글자가 한 글자이거나 여러 센터에 맞는 학생"], "지금 반이 엑셀 반과 다른 학생": m["지금 반이 엑셀 반과 다른 학생"], "그만두었거나 휴회인 학생": m["그만두었거나 휴회인 학생"],
    "센터 글자가 없어 견주지 못한 학생": m["엑셀에 센터 글자가 없어 견주지 못한 학생"], "다듬은 이름이 같은 엑셀 학생 줄": m["다듬은 이름이 같은 엑셀 학생 줄"],
    "보관한 학생이라 찾기에서 뺀 학생": m["보관한 학생이라 찾기에서 뺀 학생"], "두 번 셀 수 있는 학생(0 이어야 함)": p["두 번 셀 수 있는 학생"], "준 날짜가 모의고사 메뉴와 다른 시험": p["준 날짜가 모의고사 메뉴와 다른 시험"],
    "엑셀 학생 수": `${e["줄"]} = 찾음 ${e["찾음"]} + 못 찾음 ${e["못 찾음"]} ${e["줄"] === e["찾음"] + e["못 찾음"] ? "(맞음)" : "(맞지 않음)"}`,
    "평가 규칙": p["평가 규칙"] ?? "넣기를 고르지 않음(--term-rules 없음)",
    "읽지 못한 칸(odd)": s?.odd ?? 0, "평균에서 뺀 복습(dropped)": `1차 ${s?.dropped[0] ?? 0}(평균 칸이 빈 줄 ${s?.avg_blank ?? 0}) · 2차 ${s?.dropped[1] ?? 0}`,
    "선생님": `${m["강사"]["모두"]}명 가운데 찾음 ${m["강사"]["찾음"]} · 새로 만듦 ${m["강사"]["새로 만듦"]} · 다듬은 이름이 목록의 사람과 비슷해 헷갈림 ${m["강사"]["목록의 사람과 헷갈림"]}(0 이어야 함)`,
    "새 학기 자료의 담임 줄(homeroom)": rows.filter((r) => r.t === "home").length,
  };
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
  if (!["plan", "run", "check", "cells", "undo"].includes(cmd ?? "")) { console.log("사용법은 파일 맨 위 주석을 보세요."); Deno.exit(1); }
  if (!tRaw) throw new Error("--target 또는 환경 변수 TARGET_DB_URL 이 필요합니다.");
  if (apply) assertLiveOk(job, tRaw, args); // 접속하기 전에
  if (cmd === "undo") {
    console.log(apply ? "되돌리기(commit):" : "되돌리기 시험 실행(rollback, 바뀌는 것 없음):", JSON.stringify(await undo(job, await resolveTarget(tRaw), apply, undefined, tmin), null, 1));
    return;
  }
  const names = argVal(args, "names");
  if (names && !namesOk(names)) throw new Error("--names 는 사용자 임시 폴더 아래 whub- 로 시작하는(이미 있는) 폴더 안의 파일이어야 합니다(이름이 들어 있어 저장소에 두지 않습니다).");
  const { data, opts, summary, totals } = await prepare(args);
  if (summary) console.log("엑셀 요약:", JSON.stringify(summary, null, 1));
  const t = await resolveTarget(tRaw);
  if (cmd === "check") { console.log("대조(읽기만):", JSON.stringify(await check(t, data, opts, totals, tmin), null, 1)); return; }
  if (cmd === "cells") {
    if (!summary) throw new Error("--excel=<기록 엑셀> 이 필요합니다.");
    console.log("주차마다 칸 수(읽기만):", JSON.stringify(await cells(t, data, opts, tmin), null, 1));
    return;
  }
  if (cmd === "plan") {
    const p = await preview(job, t, data, opts, undefined, tmin) as { blocked?: Record<string, unknown>; 어디에?: unknown };
    console.log("넣는 곳:", placeOf(tRaw), JSON.stringify(p["어디에"], null, 1));
    console.log("미리 보기(쓰지 않음):", JSON.stringify(p, null, 1));
    if (names) { await Deno.writeTextFile(names, JSON.stringify(await preview({ ...job, plan: namesPlan }, t, data, opts, undefined, tmin), null, 1)); console.log("못 이은 학생 · 헷갈리는 선생님 이름은 파일에만 적었습니다:", names); }
    console.log("한눈에:", JSON.stringify(glance(p, summary, data.rows as Row[]), null, 1));
    if (Object.keys(p.blocked ?? {}).length) throw new Error("막힌 것(blocked)이 있어 이대로는 넣을 수 없습니다.");
  } else console.log(`${apply ? "반영" : "시험 실행(되돌림)"} 완료:`, JSON.stringify(shown(await load(job, t, data, { apply, runBy: "class_import.ts", opts, timeoutMin: tmin, approval: approvalOf(args) })), null, 1));
}

if (import.meta.main) {
  try { await main(Deno.args); } catch (e) { console.error("멈춤:", explain(e)); Deno.exit(1); }
}
