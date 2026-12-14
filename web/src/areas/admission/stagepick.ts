// 입시(작업공간 A) 반영 학기 고르기 — 네 단계(1-2까지·2-1까지·2-2까지·3-1까지)와 처음 골라 두는 값. 한 곳(항목 116 고칠 것 3).
//   원장님 기준(12-15): 어떤 학생이든 네 단계 가운데 골라 진단한다(학교 구분으로 막지 않음). 3-1까지 = 생기부 전체(엔진 단계 ALL — 옛 과학고 계산과 차이 0).
//   처음 골라 두는 값만 학교 구분을 따른다(총괄 판단, 원장님 확인 전 — 바꾸려면 defaultStage 한 줄): 과학고 지원(또는 모름) = 3-1까지, 영재학교만 지원 = 2-2까지.
import type { Row, Stage } from "./state";

/** 작업공간 A 에서 고를 수 있는 반영 학기(차례 = 화면 차례) */
export const STAGES_A: readonly Stage[] = ["A", "B", "C", "ALL"];
/** 반영 학기 높낮이(일괄 업로드의 '이미 진단됨' 판단) */
export const STAGE_RANK: Record<string, number> = { A: 1, B: 2, C: 3, ALL: 4 };
/** 처음 골라 두는 반영 학기: 영재학교 지원학교만 있으면 2-2까지, 그 밖(과학고 지원·아직 모름)은 3-1까지 */
export const defaultStage = (r: Pick<Row, "gifted_school" | "target_school"> | undefined): Stage => (r?.gifted_school && !r.target_school ? "C" : "ALL");
