// 기출 분석: 저장되지 않은 글이 있는 채로 옮기면 그 글이 사라지는 두 곳에서 옮기기 전에 묻는다(틀119 · 120).
//   내신 설정(선택 목록 · 학원 표시 이름) = 센터를 바꿀 때 · 문항 입력(아직 없는 시험의 총평 · 작성자 · 비고, 넣지 못한 새 줄 · AI 검수 초안) = 다른 시험을 고를 때. 둘 다 작업공간을 바꾸거나 로그아웃할 때.
//   머리 고르기 · 목록은 shell/naesin.ts pick · view.ts openFromList 가 askLeaveFor 로, 링크 · 뒤로 가기는 dialog.ts 의 hashchange 가 부른다.
//   느리기만 한 저장은 쓴 자리로 마저 가므로 묻지 않는다.
import { parseRoute } from "../../shared/core/route";
import { guardLeave } from "../../shared/ui/dialog";
import { dropNotes, notesLeft } from "./ai_cfgview";
import { draftGoing, draftLeft, dropDraft } from "./ai_view";
import { dropLeft, E, paperLeft } from "./editor";
import { leftMsg } from "./left_msg";
import { dropSettings, settingsLeft } from "./settings";
import { A } from "./state";

/** now 로 옮기면 무엇이 바뀌나. now 없음 = 로그아웃 */
function moves(now?: string): { ws: boolean; center: boolean; paper: boolean } {
  if (now === undefined) return { ws: true, center: true, paper: true };
  const r = parseRoute(now), q = r.q;
  if (r.ws && r.ws !== A.ws) return { ws: true, center: true, paper: true };
  if (r.menu !== "naesin") return { ws: false, center: false, paper: false }; // 다른 메뉴에 다녀와도 쓴 글은 그대로
  const was: Record<string, string | number> = { c: A.center, y: A.year, s: A.subject, sc: A.school, g: A.grade, e: A.sem ? `${A.sem}-${A.period}` : "" };
  const at = Object.keys(was).map((k) => q[k] ?? (q.c ? "" : String(was[k] || ""))); // 센터가 적힌 주소는 고른 것을 모두 적은 주소(빈 것 = 고르지 않음)
  const [c, y, s, sc, g, e] = at;
  return { ws: false, center: !!c && Number(c) !== A.center, paper: at.every(Boolean) && [A.ws, c, y, s, sc, g, ...e.split("-")].join("|") !== E.key }; // 덜 고른 동안에는 앞 시험을 그대로 둔다
}
/** 머리의 [저장 안 됨]으로 다시 보내는 글 · 그 자리의 [다시 저장]으로 다시 보내는 글(AI 검수 초안 · 단원 설명) */
const byHead = (now?: string): string[] => { const m = moves(now); return [...(m.center ? settingsLeft(m.ws) : []), ...(m.paper ? paperLeft(m.ws) : [])]; };
const inPlace = (now?: string): string[] => [...(moves(now).paper ? draftLeft(now === undefined) : []), ...(now === undefined ? notesLeft() : [])];
const left = (now?: string): string[] => [...byHead(now), ...inPlace(now)];
const again = (now?: string): string => !inPlace(now).length ? "[저장 안 됨]을" : byHead(now).length ? "[저장 안 됨]과 [다시 저장]을" : "[다시 저장]을";
/** [그래도 옮기기] 뒤에는 보내는 중인 초안을 더 기다리지 않는다 */
let dropped: Promise<boolean> | null = null, wait: Promise<boolean> | null = null;
const going = (): Promise<boolean> | null => {
  if (!wait && (wait = draftGoing())) { const p = wait; void p.finally(() => { if (wait === p) wait = null; }); }
  return wait === dropped ? null : wait;
};

guardLeave({
  dirty: () => left().length > 0,
  leaves: (_old, now) => left(now).length > 0, // 보내는 중인 것은 옮겨도 마저 가므로 창을 닫거나 로그아웃할 때만 기다린다
  saving: going,
  discard: (now) => { const m = moves(now); if (now === undefined) { dropNotes(); dropped = wait; } if (m.center) dropSettings(m.ws); if (m.paper) { dropLeft(m.ws); dropDraft(); } },
  msg: (now) => leftMsg(left(now), again(now)),
});
