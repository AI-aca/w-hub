// 외고·국제고(작업공간 B) 생기부 AI 자동 채점 — 작업(core.jobs) 한 단계 'fo_score'. 7단계 PR 7-D.
//   원본(옛 외고 사이트 bb17e28 backend_logic.js evaluateStudentRecord 426~720):
//     ① 영역 호출 1번(공통 지시문 + 영역1 지시문 + 생기부 파싱 글자) → 근거 JSON(englishGrades·koreanGrades·socialGrades·attendance·schoolViolence)
//     ② 총평 호출 1번(근거 JSON → overallReport, 실패하면 빈 값으로 계속) → calculateRecordScore 로 160점 → record_basis 저장.
//   W-HUB: 지시문은 코드에 두지 않는다(총괄 결정 12-07) — ai.prompts(작업공간 B)의 common·area1(없으면 멈춤)·fo_report(총평, 없으면 총평만 건너뜀).
//     AI 가 보낸 값은 모양만 고르고(성적 A~E·출결 앞 숫자 0~365·학폭 2,000자), 점수·동점자 글자·🚨 는 늘 서버 계산(lib/admission_foreign.ts scoreForeign).
//     저장은 손 채점(admForeignSave)과 같은 진단 한 줄(engine 'foreign', stage 'ALL') + model·job_id(AI 채점 표시) + report_md(총평).
//   같음(대조표 7-D, 검수 후 고침): 출결은 앞의 숫자만 읽음(parseInt) · 총평 호출도 공통 지시문을 앞에 붙임 ·
//     호출 설정(최대 출력 65,536 · 안전 필터 끔 · 응답에서 JSON 부분만 읽기 — admission_ai.ts FO_AI) · 총평은 열람 이상 모두 읽음(admForeignGet) ·
//     성적 누락 안내(2-1·2-2·3-1 칸 이름이 없으면 missing_terms — admForeignGet 이 돌려주고 화면 [생기부 채점]이 안내).
//   일부러 다름(대조표 7-D):
//     - 원본이 코드에 박아 둔 '환각 금지' 문구(수학·과학 성적 규칙)와 총평 지시문은 코드에 두지 않는다 → 지시문 설정(common·fo_report)에 넣는다.
//     - 이름 줄('[학생명]: 이름')은 따로 보내지 않는다. 생기부 글 안에 적힌 인적사항은 원본·작업공간 A 와 같이 그대로 간다.
//     - 출결 음수는 0(원본은 음수를 그대로 더해 점수가 오름).
//     - 모델은 설정 하나(원본은 gemini 모델 이름을 코드에 고정 — 같은 이름 두 번) — 6단계와 같음(52번 4-4 D-7).
//       다시 부르기는 원본과 같게 두 호출 모두 최대 2번, 실패는 무엇이든(HTTP 오류·빈 응답·연결 실패·JSON 읽기 실패) 다시(FO_AI retryAll).
//       일부러 다름: 후보는 왔는데 글이 없는 응답(안전 필터 등)도 다시 부른다(원본은 여기서 TypeError 로 바로 멈춤). 시간 초과·남은 시간 30초 미만이면 다시 하지 않는다(작업 한 단계 시간 한도).
//   AI 를 기다리는 동안 DB 연결을 잡지 않는다(앞뒤 짧은 트랜잭션만). 작업 결과·오류 글에 생기부 내용·학생 이름을 넣지 않는다.
import { db } from "./db.ts";
import { fail, Fail } from "./util.ts";
import { log } from "./audit.ts";
import { errLog } from "./errlog.ts";
import { aiKey, FO_AI, geminiJson, missingPrompts, type PromptKey, promptsOf } from "./admission_ai.ts";
import { calculateRecordScore, foreignColumns, type ForeignRecord, scoreForeign, scoreText, SEMS } from "./admission_foreign.ts";
import { AREA } from "./admission_scope.ts";

/** AI 채점에 꼭 있어야 하는 지시문(총평 fo_report 는 없으면 건너뜀) */
export const FO_KEYS: PromptKey[] = ["common", "area1"];
/** 원본과 같게: 파싱 글자가 100자 미만이면 채점하지 않는다(원본 'NOT_PARSED') */
export const FO_MIN_TEXT = 100;
const ATT_KEYS = ["unexcusedAbsences", "unexcusedLates", "unexcusedEarlyLeaves", "unexcusedResults"] as const;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** 작업공간 B 의 지시문 없음 안내 끝말(넣는 곳) — 화면 이름은 tabs.ts '입시 설정' · settings.ts '기본 설정' 갈래 · 'AI 지시문 편집' 카드 */
export const FO_PROMPT_WHERE = "원장님이 입시 › 입시 설정 › 기본 설정의 'AI 지시문 편집'에서 넣은 뒤 다시 해 주세요.";

/** 출결 한 칸: 원본 calculateRecordScore 와 같이 앞의 숫자만 읽는다(parseInt — '2회'→2, '1e9'→1, 숫자로 시작하지 않으면 0).
 *  일부러 다름: 음수는 0(원본은 음수를 그대로 더해 점수가 오름) · 365 넘으면 365(admForeignSave 상한과 같음) */
export function attFromAi(v: unknown): number {
  const n = Number.parseInt(String(v)); // 원본처럼 진법을 주지 않는다(같은 결과)
  return Number.isFinite(n) && n > 0 ? Math.min(n, 365) : 0;
}

/** AI 가 보낸 근거 → 저장 모양(admForeignSave 의 basisIn 과 같은 모양). 틀린 값은 거절하지 않고 '없음'으로 본다(원본 계산도 A~E 밖·숫자 아닌 값은 없음·0) */
export function basisFromAi(raw: unknown): ForeignRecord {
  const o = obj(raw), out: Record<string, unknown> = {};
  for (const k of ["englishGrades", "koreanGrades", "socialGrades"]) {
    const g = obj(o[k]), clean: Record<string, string> = {};
    for (const sem of SEMS) {
      const v = String(g[sem] ?? "").trim().toUpperCase();
      if (/^[A-E]$/.test(v)) clean[sem] = v;
    }
    out[k] = clean;
  }
  const a = obj(o.attendance);
  out.attendance = Object.fromEntries(ATT_KEYS.map((k) => [k, attFromAi(a[k])]));
  const sv = typeof o.schoolViolence === "string" ? o.schoolViolence.trim().slice(0, 2000) : "";
  out.schoolViolence = sv || "없음";
  return out as ForeignRecord;
}

/** 성적 누락(원본 backend_logic.js 642~649 보고서 머리 경고): AI 가 보낸 영어·국어·사회 성적의 칸 이름에 2-1·2-2·3-1 중 하나라도 없으면 참.
 *  원본과 같게 칸 이름만 본다(값이 비었거나 A~E 밖이어도 칸 이름이 있으면 "있음"). 점수는 빈 학기를 채워 계산된다. 저장은 diagnoses.missing_terms */
export function missingTerms(raw: unknown): boolean {
  const o = obj(raw), keys = ["englishGrades", "koreanGrades", "socialGrades"].map((k) => Object.keys(obj(o[k])));
  return ["2-1", "2-2", "3-1"].some((t) => keys.some((ks) => !ks.includes(t)));
}

/** 작업 한 단계: AI 근거 뽑기 → 총평 → 서버 계산 → 저장. 같은 작업의 진단이 이미 있으면(끊겨서 다시 할 때) 새로 만들지 않는다 */
export async function foScore(ws: string, t: { student_id: string; record_file_id: number }, jobId: string, by: string, until: number): Promise<Record<string, unknown>> {
  const prep = await db(async (tx) => {
    const [done] = await tx`select id::int as id, total::float8 as total, tb_string, alert from admission.diagnoses where job_id = ${jobId} limit 1`;
    if (done) return { done };
    const [r] = await tx`select parsed_text from admission.record_files where id = ${t.record_file_id}`;
    const text = String(r?.parsed_text ?? "");
    if (text.trim().length < FO_MIN_TEXT) fail("글자로 바꾼 생기부가 없거나 너무 짧습니다. 생기부 PDF를 다시 업로드해 주세요.");
    const key = await aiKey(tx), p = await promptsOf(tx, ws, [...FO_KEYS, "fo_report"]);
    if (!key) fail("AI 키가 없습니다.");
    const miss = missingPrompts(p, FO_KEYS);
    if (miss.length) fail(`AI 지시문이 아직 없습니다(${miss.join(", ")}). ${FO_PROMPT_WHERE}`);
    return { done: null, text, key: key!, p };
  });
  if (prep.done) {
    const d = prep.done;
    return { diagnosis_id: d.id, total: d.total, text: scoreText(Number(d.total), String(d.tb_string), d.alert === true) };
  }
  const r1 = await geminiJson(prep.key!, `${prep.p!.common}\n\n${prep.p!.area1}\n\n[생기부 파싱 텍스트]:\n${prep.text}`, until, FO_AI);
  const basis = basisFromAi(r1.data), missing = missingTerms(r1.data);
  // 총평: 지시문이 있을 때만. 원본처럼 공통 지시문을 앞에 붙인다. 실패해도 채점은 저장한다(원본: 총평 실패 → 빈 값으로 진행)
  let report = "", reportNote = "";
  if (prep.p!.fo_report) {
    try {
      const r2 = await geminiJson(prep.key!, `${prep.p!.common}\n\n${prep.p!.fo_report}\n\n[학생 채점 근거 JSON 데이터]:\n${JSON.stringify(basis, null, 2)}`, until, FO_AI);
      report = String(obj(r2.data).overallReport ?? "").trim().slice(0, 20000);
      if (!report) reportNote = "총평이 비어 있어 총평 없이 저장했습니다.";
    } catch (e) {
      if (!(e instanceof Fail)) errLog("admFoReport", e);
      reportNote = "총평을 만들지 못해 총평 없이 저장했습니다.";
    }
  } else reportNote = "총평 지시문이 없어 총평은 건너뛰었습니다.";
  const sc = scoreForeign(basis), col = foreignColumns(sc);
  const id = await db(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext(${`adm-diag|${jobId}`}))`;
    const [had] = await tx`select id::int as id from admission.diagnoses where job_id = ${jobId} limit 1`;
    if (had) return had.id as number;
    const [d] = await tx`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, tb_string, alert, missing_terms, extracted_json, scores_json, report_md, model, job_id, created_by, created_by_role)
      values (${t.student_id}, ${t.record_file_id}, 'foreign', 'ALL', ${col.total}, ${col.tb_string}, ${col.alert}, ${missing}, ${tx.json(basis as never)}, ${tx.json(calculateRecordScore(basis) as never)},
              ${report || null}, ${r1.model}, ${jobId}, ${by}, 'admin') returning id::int as id`;
    await log(tx, by, "외고 생기부 AI 채점", { student_id: t.student_id, diagnosis_id: d.id, total: col.total, alert: col.alert }, ws, AREA);
    return d.id as number;
  });
  return { diagnosis_id: id, total: col.total, text: scoreText(col.total, col.tb_string, col.alert), missing, ...(reportNote ? { report_note: reportNote } : {}) };
}
