// 시험지 AI 분석(항목 150) — 작업공간 설정 두 가지(0037).
//   1) AI 분석 대상 과목(exam_analysis.ai_settings.subjects, 총괄 결정 11): 과목 이름에 목록의 글자가 들어 있으면 대상('통합과학' ⊃ '과학').
//      줄이 없으면 기본값 — 원장님 말씀: 작업공간 B 는 영어, 작업공간 A 는 수학·과학(작업공간 번호는 입시 코드의 상수를 그대로 쓴다). 그 밖의 작업공간은 빈 목록 = 모든 과목.
//      대상이 아닌 과목은 단추를 숨기지 않고 까닭을 보인다(subjectBlock — anaAiCheck·anaAiStart(분석까지)·anaAiRedo(한글 변환 → 분석 이어 하기)가 같은 판정).
//      한글 변환 전용(mode hwpx)은 시험지 한글 복원 도구라 막지 않는다(총괄 결정, 검수 Rv286 2차 7).
//   2) 단원 설명(exam_analysis.unit_notes, 원장님 프롬프트 63줄): 선택 목록 단원 이름마다 설명. ③ 에 {name, description} 로 보낸다(없으면 빈 글).
import type { Tx } from "./db.ts";
import { ADM_WS, FOREIGN_WS } from "./admission_scope.ts";

/** 설정이 없을 때의 대상 과목 */
export const defaultAiSubjects = (ws: string): string[] => (ws === FOREIGN_WS ? ["영어"] : ws === ADM_WS ? ["수학", "과학"] : []);
const flat = (v: string) => v.replace(/\s+/g, "");

/** 지금 대상 과목(set = 설정한 값인지, false 면 기본값) */
export async function aiSubjects(tx: Tx, ws: string): Promise<{ subjects: string[]; set: boolean; base: string[] }> {
  const [r] = await tx`select subjects from exam_analysis.ai_settings where workspace_id = ${ws}`;
  const base = defaultAiSubjects(ws);
  if (!r) return { subjects: base, set: false, base };
  const list = (Array.isArray(r.subjects) ? r.subjects : []).map((x: unknown) => String(x ?? "").trim()).filter(Boolean);
  return { subjects: list, set: true, base };
}

/** 이 과목이 대상인지(빈 목록 = 모두) */
export const aiSubjectOk = (list: string[], subject: string): boolean => !list.length || list.some((n) => flat(subject).includes(flat(n)));

/** 대상이 아니면 까닭(화면은 단추를 끄고 이 글을 보인다, 서버는 시작을 409 로 막는다) */
export function subjectBlock(list: string[], subject: string): { code: "subject_off"; msg: string } | null {
  if (aiSubjectOk(list, subject)) return null;
  return { code: "subject_off", msg: `이 작업공간의 AI 분석 대상 과목은 ${list.join("·")}입니다. '${subject}' 과목은 대상이 아니어서 AI 분석을 쓸 수 없습니다(원장님이 [내신 설정] › AI 대상 과목에서 바꿀 수 있습니다).` };
}

/** 단원 설명(이름 → 설명) */
export async function unitNotes(tx: Tx, ws: string, subject: string, level: string): Promise<Map<string, string>> {
  const rows = await tx`select name, note from exam_analysis.unit_notes where workspace_id = ${ws} and subject = ${subject} and level = ${level}`;
  return new Map(rows.map((r) => [r.name as string, r.note as string]));
}
