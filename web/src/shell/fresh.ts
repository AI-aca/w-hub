// 받아 둔 목록을 다시 받을 때: 그 목록을 받은 뒤 이 창에서 저장이 있었으면, 다른 화면에 갔다가 돌아올 때 뒤에서 새로 받는다(보이던 줄은 그대로 두고 바꿈).
//   학생 메뉴에서 보관 · 등록 · 입시 등록을 해도 앞서 연 입시 목록이 새로 고칠 때까지 옛 명단이던 것(학생 · 홈 · 관리 걷기 12-25). 어느 저장이 어느 목록을 바꾸는지는 따지지 않는다 — 적어 두면 빠뜨린다.
//   같은 화면에 머무는 동안의 저장은 그 화면이 스스로 새로 받으므로 여기서 다시 받지 않는다.
import { saveCount } from "../shared/core/api";

/** 다른 화면으로 옮긴 수(main.ts 가 센다 — 주소 뒤 조건만 바뀐 것은 빼고). place = 그 화면의 이름: 같은 학생의 탭 사이는 한 화면으로 본다 */
let moves = 0, last = "";
export const countMove = (place: string): void => { if (place !== last) { last = place; moves++; } };

/** 한 건을 보는 화면(자소서 · 점수 근거 · 진단 결과표 · 리포트 등)은 떠났다가 다시 열 때 새로 받는다 — 같은 것을 다시 열면 받아 둔 옛 값이 새로 고칠 때까지 보이던 것(12-27).
 *  hops = 주소가 바뀐 수(이 파일이 main.ts 보다 먼저 듣는다). 주소가 바뀌었는데 그 화면이 한 번이라도 그려지지 않았으면 떠났던 것이다.
 *  주소는 곧바로 바뀌지만 주소 바뀜 신호(hashchange)는 조금 뒤에 온다. 그 틈에 늦게 온 답이 화면을 먼저 그리면 신호만 세던 수가 하나 모자라 떠난 적이 없는 것으로 보고
 *  앞 학교 문항을 그대로 두던 것(자소서 다시 열기 시험의 흔들림 12-28) — 그릴 때도 주소를 보고 먼저 세고, 뒤따라온 같은 주소의 신호는 다시 세지 않는다 */
let hops = 0, at = globalThis.location?.hash ?? "";
const hopTo = (h: string): void => { if (h !== at) { at = h; hops++; } };
globalThis.addEventListener?.("hashchange", (e) => { const u = (e as HashChangeEvent).newURL, i = u ? u.indexOf("#") : -1; hopTo(!u ? location.hash : i < 0 ? "" : u.slice(i)); });
/** 화면마다 하나. on = 마지막으로 그린 때 · kind = 같은 자료를 그리는 화면이 여럿이면 어느 것(편집 · 보기 …) */
export interface Seen { on: number; kind: string }
export const newSeen = (): Seen => ({ on: -2, kind: "" });
/** 화면을 그릴 때마다 부른다(다른 조건보다 먼저): 떠났다가 돌아왔거나 다른 화면(kind)으로 열었으면 한 번만 true */
export function cameBack(s: Seen, kind = ""): boolean {
  hopTo(globalThis.location?.hash ?? "");
  const back = hops - s.on > 1 || s.kind !== kind;
  s.on = hops; s.kind = kind;
  return back;
}

/** 목록마다 하나. move = 마지막으로 그 목록을 그린 때 · save = 그 목록을 받기 시작한 때의 저장 수 */
export interface Fresh { move: number; save: number }
export const newFresh = (): Fresh => ({ move: -1, save: 0 });
/** 목록을 받기 시작할 때 부르고, 받으면 돌려준 것을 부른다(받는 동안 끝난 저장은 다음에 다시 받게) */
export function freshStart(f: Fresh): () => void {
  const at = saveCount();
  return () => { f.save = at; };
}
/** 목록을 그릴 때 부른다: 다른 화면에 갔다가 돌아왔고 그사이 저장이 있었으면 한 번만 true */
export function cameBackStale(f: Fresh): boolean {
  if (f.move === moves) return false;
  f.move = moves;
  return f.save !== saveCount();
}
