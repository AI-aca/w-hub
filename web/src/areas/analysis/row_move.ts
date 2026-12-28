// 내신 › 문항 입력의 [위로] · [아래로]. 옮길 줄은 누른 때의 번호로 기억하고, 자리는 답이 온 뒤 지금 줄에서 다시 찾는다(틀89):
//   시작할 때 잡아 둔 줄을 도로 넣으면 그사이 저장 답이 바꿔 둔 새 글을 쓰기 전 글로 덮었다(쓴 글은 저장됐는데 화면은 옛 글 → 다시 고치면 혼자인데 충돌 창).
import { api, ApiError } from "../../shared/core/api";
import { mySaves } from "../../shared/ui/cell_queue";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { rowNow } from "./add_line";
import { E, openEditor, rowSaving } from "./editor";
import { myNextVer } from "./state";

/** idx 번째 줄을 바로 위 줄 위로([아래로]는 아랫줄을 위로) */
export async function moveRowUp(app: App, idx: number): Promise<void> {
  if (idx <= 0 || E.busy) return;
  const cur0 = E.rows[idx], prev0 = E.rows[idx - 1], pid = E.paper?.id;
  // 방금 쓴 칸(칸을 떠나며 저장을 시작함) · 서버에 넣는 중인 새 줄이 끝난 뒤에 옮긴다
  await mySaves(() => E.pend);
  if (E.busy || (pid && E.paper?.id !== pid)) return; // 기다리는 사이 다른 시험으로 옮김
  const cur = rowNow(cur0, E.rows), prev = rowNow(prev0, E.rows);
  if (!cur || !prev || E.rows.indexOf(cur) !== E.rows.indexOf(prev) + 1) return; // 이미 옮겼거나 줄이 바뀜
  if (!cur.id || !prev.id) { swap(cur0, prev0); app.redraw(); return; }
  const id = E.paper!.id;
  E.pend++; app.redraw();
  try {
    const r = await rowSaving(app, () => api<{ ver: number; prev_ver?: number }>("anaRowMove", { id, q_id: cur.id, dir: "up", over: prev.id }));
    if (E.paper?.id !== id) return;
    E.ver = myNextVer(E.ver, r.ver, r.prev_ver);
    swap(cur, prev);
    E.saved = `자동 저장됨 ${new Date().toTimeString().slice(0, 5)}`;
  } catch (e) {
    toast(errMsg(e), "bad");
    if (e instanceof ApiError && e.code === "order_changed") await openEditor(app, true);
  } finally { E.pend--; app.redraw(); }
}
/** 지금 줄(그사이 바뀐 글 그대로)의 자리만 바꾼다 */
function swap(a: typeof E.rows[number], b: typeof E.rows[number]): void {
  const x = rowNow(a, E.rows), y = rowNow(b, E.rows), i = x ? E.rows.indexOf(x) : -1, j = y ? E.rows.indexOf(y) : -1;
  if (x && y && i === j + 1) { E.rows[j] = x; E.rows[i] = y; }
}
