// 기출 분석에서 밖으로 내보내기 전에(문항 리포트의 보기 · 인쇄 · PDF · 이미지 · 홈페이지 보내기, 출제 통계의 보기 · 인쇄 · 이미지, 문항 입력의 한글 내려받기)
//   내가 방금 고친 문항 · 총평이 말없이 빠지지 않게 한다(틀320 · 321). 모의고사의 out_ready.ts 와 같은 방법:
//   가는 저장이 있으면 끝난 뒤의 자료로 내보내고, 저장하지 못한 칸이 남아 있으면 무엇이 몇 개 빠지는지 먼저 묻는다.
import { mySaves } from "../../shared/ui/cell_queue";
import { ask, toast } from "../../shared/ui/ui";
import { cKey, E, heldInv, lostRows, paperHeld } from "./editor";
import { type AnyField, PFS } from "./paper_field";
import { keyStr } from "./state";

const QF: AnyField[] = ["no", "form", "source", "qtype", "unit", "difficulty", "variant", "content"];
const held = (id: number, f: AnyField): boolean => heldInv(cKey(id, f)) === "true";
/** 문항 입력에 열어 둔 시험의 저장하지 못한 칸 · 저장되지 않은 새 줄 */
function left(all: boolean): string[] {
  const cells = E.rows.reduce((a, r) => a + (r.id ? QF.filter((f) => held(r.id, f)).length : 0), 0) + PFS.filter((f) => held(0, f)).length;
  const n = all ? Math.max(cells, paperHeld()) : cells, rows = lostRows().length;
  return [...(n ? [`칸 ${n}개`] : []), ...(rows ? [`새 줄 ${rows}개`] : [])];
}
export type OutTo = "보기" | "저장" | "보내기" | "내려받기";
const DO: Record<OutTo, string> = { 보기: "엽니다", 저장: "저장합니다", 보내기: "보냅니다", 내려받기: "내려받습니다" }, IF: Record<OutTo, string> = { 보기: "보거나 인쇄하면", 저장: "저장하면", 보내기: "보내면", 내려받기: "내려받으면" };

/** false = 그만둠([취소] · 기다리는 사이 다른 시험으로 옮김). all = 여러 시험을 함께 세는 통계(다른 시험의 못 보낸 칸도 묻는다) */
export async function outReady(what: OutTo, all = false): Promise<boolean> {
  const key = keyStr();
  if (E.pend) { toast(`방금 고친 것을 저장한 뒤 ${DO[what]}.`); await mySaves(() => E.pend); if (keyStr() !== key) return false; }
  const l = all || E.key === key ? left(all) : [];
  return !l.length || await ask("저장하지 못한 문항", `문항 입력에 저장하지 못한 것이 있습니다: ${l.join(", ")}. 그대로 ${IF[what]} 고치기 전 글로 나가고 새 줄은 빠집니다. [문항 입력]에서 먼저 저장해 주세요.`, `그대로 ${what}`);
}
/** 내보내기 바로 앞에 새로 받지 못했을 때: 앞 자료로 내보내지 않는다 */
export const notFresh = (what: OutTo, why: string): void => toast(`새 내용을 받지 못해 ${what === "보기" ? "열지" : what === "보내기" ? "보내지" : "저장하지"} 않았습니다. 다시 눌러 주세요. ${why}`, "bad");
