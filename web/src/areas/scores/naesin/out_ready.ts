// 우수자 명단을 홈페이지로 보내기 전에, 성적 입력에서 내가 친 점수가 말없이 빠지지 않게 한다(틀322). 모의고사의 out_ready.ts 와 같은 방법:
//   가는 저장이 있으면 끝난 뒤의 자료로 명단을 만들고, 저장하지 못한 칸 · 새 줄이 남아 있으면 몇 개가 빠지는지 먼저 묻는다.
import { mySaves } from "../../../shared/ui/cell_queue";
import type { QRow } from "../../../shared/core/naesin_calc";
import { ask, errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { freshRows } from "./results";
import { badScore, cellKey, type Field, heldInv, newRows, UI } from "./save";
import { keyOf, N } from "./state";

/** 명단에 드는지 · 어떻게 적히는지를 바꾸는 칸 */
const F: Field[] = ["school_id", "grade_at", "student_id", "score", "status"];
/** 지금 고른 시험의 저장하지 못한 것 */
function left(): string[] {
  const rows = N.sheetKey === keyOf() ? N.sheet?.rows ?? [] : [];
  const cells = rows.reduce((a, r) => a + F.filter((f) => heldInv(cellKey(r.id, f)) === "true" || (f === "score" && !!badScore(r))).length, 0), news = newRows().filter((n) => n.f.score || n.err).length;
  return [...(cells ? [`칸 ${cells}개`] : []), ...(news ? [`새 줄 ${news}개`] : [])];
}
let on = false;
/** 보낼 명단의 자료. null = 그만둠 · 못 받음 · 그사이 다른 시험으로 옮김 */
export async function honorReady(app: App): Promise<QRow[] | null> {
  if (on) return null;
  on = true;
  const key = keyOf();
  try {
    if (UI.pend) { toast("방금 고친 것을 저장한 뒤 명단을 만듭니다."); await mySaves(() => UI.pend); }
    if (keyOf() !== key) return null;
    const l = left();
    if (l.length && !await ask("저장하지 못한 점수", `성적 입력에 저장하지 못한 것이 있습니다: ${l.join(", ")}. 그대로 보내면 그 점수는 명단에 들어가지 않거나 고치기 전 점수로 나갑니다. [성적 입력]에서 먼저 저장해 주세요.`, "그대로 만들기")) return null;
    const rows = await freshRows();
    app.redraw();
    return keyOf() === key ? rows : null;
  } catch (e) { toast(`새 명단을 받지 못해 보내지 않았습니다. 다시 눌러 주세요. ${errMsg(e)}`, "bad"); return null; } finally { on = false; }
}
