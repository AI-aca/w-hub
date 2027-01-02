// 영재학교·과학고 입시 — 영역별 감점 원인을 쓰는 총평(옛 과학고 원본 backend_logic.js 465~479 · 594~657줄을 되살림).
//   원본: 근거 뽑기가 끝난 뒤 '근거 JSON 만' 보내(생기부 글은 보내지 않음) 학업역량 · 진로적합성 · 인성의 감점 원인과 [종합 총평]을 받았다. 두 번 해 보고 안 되면 총평 없이 저장.
//   지시문 = ai.prompts 의 sci_report(공통 지시문을 앞에 붙임 — 원본과 같음). 없으면 총평 없이 끝난다(진단은 그대로).
//   저장 = admission.diagnoses.report_md(새 진단은 비어 있던 칸). 조언 단계에서 조언과 나란히 만들고, [조언 다시 만들기]도 새로 만든다.
import { db } from "./db.ts";
import { errLog } from "./errlog.ts";
import { Fail, fail } from "./util.ts";
import { aiKey, FO_AI, geminiJson, promptsOf } from "./admission_ai.ts";
import { NO_POINT_RULE } from "./admission_advice.ts";
import { type Stage, withinStage } from "./admission_score.ts";

/** 돌려줌 = 작업 결과에 더할 값(만들지 못했을 때만 까닭) */
export async function makeSciReport(ws: string, diagId: number, until: number, again: boolean): Promise<{ report_note?: string }> {
  try {
    const prep = await db(async (tx) => {
      const [d] = await tx`select stage, extracted_json, coalesce(report_md, '') <> '' as had from admission.diagnoses where id = ${diagId} and engine = 'record'`;
      return { d, key: await aiKey(tx, "score"), p: await promptsOf(tx, ws, ["common", "sci_report"]) };
    });
    if (!prep.d || !prep.key || !prep.p.sci_report || (prep.d.had && !again)) return {};
    // 내신 관문용 전 과목 성적(allGrades)은 원본 근거에 없던 칸이고 고른 학기 뒤의 성적도 들어 있어 보내지 않는다
    const { itemTerms: _t, attendanceByYear: _a, volunteerHoursByYear: _v, allGrades: _g, ...basis } = withinStage(prep.d.extracted_json ?? {}, prep.d.stage as Stage) as Record<string, unknown>;
    const { data } = await geminiJson(prep.key, `${prep.p.common ?? ""}\n\n${prep.p.sci_report}\n\n[학생 채점 근거 JSON 데이터]:\n${JSON.stringify(basis, null, 2)}\n\n${NO_POINT_RULE}`, until, FO_AI);
    const text = String((data as { overallReport?: unknown } | null)?.overallReport ?? "").trim().slice(0, 20000);
    if (!text) fail("총평이 비어 있습니다.");
    await db((tx) => tx`update admission.diagnoses set report_md = ${text} where id = ${diagId}`);
    return {};
  } catch (e) {
    if (!(e instanceof Fail)) errLog("admSciReport", e);
    return { report_note: `영역별 총평은 만들지 못했습니다. ${again ? "이전 총평은 그대로입니다." : "[조언 다시 만들기]로 다시 만들 수 있습니다."}` };
  }
}
