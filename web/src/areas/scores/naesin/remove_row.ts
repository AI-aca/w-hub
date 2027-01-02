// 내신 › 성적 입력의 줄 [삭제]. 묻는 사이 다른 분이 그 줄을 고쳤으면 삭제하지 않고, 지금 든 값을 보이며 다시 묻는다(기출 문항 입력과 같게).
import { api } from "../../../shared/core/api";
import { mySaves } from "../../../shared/ui/cell_queue";
import { ask, errMsg, toast } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { label, NK, UI } from "./save";
import { dropRow, examId, loadMarks, myRev, N, putRow, putSame, type Row, type Same, saving } from "./state";

/** 줄에 든 값 한 줄 */
const nowOf = (r: Row): string => [`점수 ${r.score ?? "빈칸"}`, r.status !== "정상" && r.status, r.detail_subject, r.achievement, r.rank_grade, r.memo && `비고 ‘${r.memo}’`].filter(Boolean).join(" · ");

/** 줄 삭제(B-48): 저장된 줄은 확인 → 삭제 표시(바뀐 내역에서 되살림), 새 줄은 바로 지움 */
export async function removeRow(app: App, r0: Row, again = false): Promise<void> {
  const id = examId(), ws = N.ws; await mySaves(() => UI.pend); const r = N.sheet?.rows.find((x) => x.id === r0.id); if (!r || examId() !== id) return; // 방금 쓴 칸의 저장이 끝난 뒤의 줄로 묻고 지운다
  if (!(await ask("줄 삭제", `${again ? `그사이 다른 분이 이 줄을 고쳐 삭제하지 않았습니다. 지금은 ${nowOf(r)}입니다. ` : ""}${label(r)} 학생 줄을 삭제할까요? 삭제한 줄은 [바뀐 내역]에서 되살릴 수 있습니다.`, "삭제")) || examId() !== id) return;
  try {
    const x = await saving(app, () => api<{ rev: number; same?: Same; conflict?: boolean; row?: Row }>("naesinRowDelete", { ws, id, attempt_id: r.id, ver: r.ver })); // ver = 물을 때 본 줄
    if (x.conflict && x.row) { if (examId() === id) { putRow(x.row); putSame(x.same); app.redraw(); void removeRow(app, x.row, true); } return; }
    NK.forget(`${id}:${r.id}:`); if (examId() === id) { dropRow(r.id); putSame(x.same); myRev(x.rev); } void loadMarks(app, true); toast("삭제했습니다. [바뀐 내역]에서 되살릴 수 있습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}
