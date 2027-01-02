// 시간표: 전에 '미응시' · '빼기'로 둔 복습 칸이 회차 삭제 · 반 칸 비우기를 막을 때(서버 400 old_marks — lib/week_fill.ts stopScored).
//   주간 기록의 복습 칸은 이제 점수 하나라, 점수 없이 표시만 남은 칸은 빈칸으로 보여 무엇이 막는지 알 수 없었다. 누구의 칸인지 알리고 비우는 단추를 준다.
import { api } from "../../shared/core/api";
import { pressEnd } from "../../shared/ui/leave_wait";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { isCode, saveErr, saveOnce } from "./log";
import { S, termDirty } from "./state";

/** 옛 표시가 막은 것이면 알리고(true), [표시 비우기]를 누르면 그 표시만 비운다 — 삭제 · 비우기는 다시 눌러야 한다. 다른 까닭이면 false(부른 쪽이 알림).
 *  서버가 준 글(학생 이름 · 칸 수 · 남은 점수 수)을 그대로 보이고 그 글을 되돌려 보낸다: 그사이 칸이 달라졌으면 서버가 비우지 않고 새 글을 주어 다시 묻는다 */
export function marksHeld(app: App, e: unknown, at: { session_id: number; class_id?: number }): boolean {
  if (!isCode(e, "old_marks")) return false;
  if (can(app, "scores_weekly", "editor")) void unmark(app, errMsg(e), at);
  else toast(`${errMsg(e)} 성적 입력 권한이 있는 선생님이 비울 수 있습니다.`, "bad");
  return true;
}
async function unmark(app: App, first: string, at: { session_id: number; class_id?: number }): Promise<void> {
  const term_id = S.termId;
  for (let told = first; ;) {
    pressEnd(); // 막힌 까닭과 푸는 길을 알린다 — 화면을 옮겼어도 알린다
    if (!await ask("전에 둔 표시가 남아 있습니다", `${told} [표시 비우기]를 누르면 이 칸들의 미응시 · 빼기 표시와 남은 점수가 삭제됩니다. 다른 점수는 그대로입니다.`, "표시 비우기", "닫기")) return;
    try {
      const r = await saveOnce(app, "timetable", () => api<{ kids: number; scores: number }>("reviewUnmark", { term_id, ...at, told }), true);
      termDirty.n++; app.redraw(); // 주간 기록도 새로 받게
      toast(`학생 ${r.kids}명의 표시를 비웠습니다${r.scores ? `(남은 점수 ${r.scores}개 삭제)` : ""}. 하려던 일을 다시 눌러 주세요.`, "ok");
      return;
    } catch (e) {
      if (!isCode(e, "old_marks")) { toast(saveErr(e), "bad"); return; }
      told = errMsg(e);
    }
  }
}
