// 종이 · 엑셀로 내보내기 전에(성적표 인쇄 · PDF · 이미지, 종합성적 · 순위별 정리 · 두 시험 합산 · 시험 목록의 엑셀) 내가 친 점수가 말없이 빠지지 않게 한다.
//   화면 자료에는 저장의 답이 와야 새 점수가 얹힌다. 친 직후에 옮겨 와 누르면 앞 점수(또는 빈칸)로 찍혀 나갔다 → 가는 저장이 있으면 끝난 뒤의 자료로 내보내고,
//   보내지 못했거나 틀려서 저장되지 않은 칸이 남아 있으면 몇 칸이 빠지는지 먼저 묻는다.
import { mySaves } from "../../shared/ui/cell_queue";
import { ask, toast } from "../../shared/ui/ui";
import { leftCells, UI } from "./input_save";
import { busy, leftExam, M, movedFrom, type Sheet } from "./state";

const pend = () => UI.pend + (busy() ? 1 : 0); // busy = 모의고사 설정의 저장까지
/** 내 저장이 끝난 시험을 돌려준다(없으면 null — 그사이 다른 시험으로 옮겼거나(알린다) 그만둠). get = 지금 연 시험이 아닌 것을 내보낼 때 그 시험 받기 */
export async function outReady(what: "인쇄" | "내보내기", get?: () => Promise<Sheet>): Promise<Sheet | null> {
  const id = M.id, left = leftExam(what === "인쇄" ? "인쇄하지 않았습니다" : "내보내지 않았습니다");
  if (pend()) { toast(`방금 고친 것을 저장한 뒤 ${what === "인쇄" ? "인쇄합니다" : "내보냅니다"}.`); await mySaves(pend); }
  if (!get && movedFrom(id)) { left(); return null; } // 저장한 뒤 한다고 알렸으므로 하지 않은 것도 알린다
  const s = get ? await get() : M.sheet, n = s ? leftCells(s) : 0;
  if (n && !(await ask("저장하지 못한 점수", `이 시험에 저장하지 못한 점수 ${n}칸이 있습니다. 그대로 ${what === "인쇄" ? "인쇄하면" : "내보내면"} 그 점수는 빠집니다. [성적 입력]에서 먼저 저장해 주세요.`, `그대로 ${what}`))) return null;
  return get ? s : M.id === id ? M.sheet : null;
}
