// 종이 · 파일 · 글은 누를 때 새로 받은 값으로 만든다. 그전에(학생 리포트 인쇄 · PDF, 평가 기록 대시보드 · 여러 반 석차 · 학기 기록 전체의 엑셀, 관리 대상의 요약 복사) 내가 친 값이 말없이 빠지지 않게 한다(목록 95번).
//   값을 친 직후, 저장은 됐는데 새 자료를 받는 중, 보내지 못해 보관 중에 누르면 앞 값으로 나갔다 → 가는 저장과 새로 받기가 끝난 뒤의 자료로 내보내고, 남은 칸이 있으면 몇 칸이 빠지는지 먼저 묻는다.
import { mySaves } from "../../shared/ui/cell_queue";
import { ask, toast } from "../../shared/ui/ui";
import { saving } from "./busy";
import { leftCells } from "./log";
import { RQ } from "./week_state";

export type OutWhat = "인쇄" | "저장" | "보기" | "내보내기" | "복사";
/** 할 때 · 하면 · 하지 않음 */
const WORD: Record<OutWhat, [string, string, string]> = { 인쇄: ["인쇄합니다", "인쇄하면", "인쇄하지"], 저장: ["PDF로 저장합니다", "저장하면", "저장하지"], 보기: ["엽니다", "보면", "열지"], 내보내기: ["내보냅니다", "내보내면", "내보내지"], 복사: ["복사합니다", "복사하면", "복사하지"] };
/** 화면이 받아 둔 자료. seq = 마지막으로 보낸 번호, got = 답(오류도)을 받은 번호, wait = 그 받기, again = 같은 것을 다시 받기 */
export interface Kept { err: string; seq: number; got: number; wait: Promise<void>; again: () => Promise<void> }

let going = false;
/** 내보내도 되면 true. here = 누른 때의 화면을 아직 보고 있는가, kept · stale = 화면이 받아 둔 자료로 만드는 것이면 그 자료와 앞것인지(누를 때 새로 받는 것은 주지 않음), more = 함께 나가는 다른 자료를 기다림(대시보드 엑셀의 경보 건수). 기다리는 사이 또 누른 것은 버린다 */
export async function outReady(what: OutWhat, here: () => boolean, kept?: Kept, stale: () => boolean = () => false, more?: () => Promise<void>): Promise<boolean> {
  if (going) return false;
  going = true;
  const [go, if1, not] = WORD[what], no = (why: string): false => { toast(why, "bad", { away: true }); return false; }, moved = () => no(`기다리는 사이 다른 화면으로 옮겨 ${not} 않았습니다. 다시 눌러 주세요.`);
  try {
    if (saving()) { toast(`방금 고친 것을 저장한 뒤 ${go}.`); await mySaves(() => (saving() ? 1 : 0)); }
    if (!here()) return moved();
    const n = RQ.size + leftCells();
    if (n && !(await ask("저장하지 못한 칸", `저장하지 못한 칸 ${n}개가 있습니다(실전특강의 모든 반을 합친 수). 그대로 ${if1} 그 값은 빠집니다. 그 칸을 쓴 화면에서 먼저 저장해 주세요.`, `그대로 ${what}`))) return false;
    let first = true; // 누를 때마다 한 번은 새로 받는다 — 화면을 열어 둔 사이 다른 선생님이 고친 값이 앞 값으로 나가지 않게
    while (kept && (first || stale() || kept.got !== kept.seq)) {
      const again = first || stale();
      first = false;
      await (again ? kept.again() : kept.wait);
      if (!here()) return moved();
    }
    if (kept?.err) return no(`새 값을 받지 못해 ${not} 않았습니다. 다시 눌러 주세요. ${kept.err}`);
    if (more) { await more(); if (!here()) return moved(); }
    return true;
  } finally { going = false; }
}
