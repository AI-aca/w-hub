// 온라인 진단 화면들이 같이 쓰는 두 가지: 목록을 언제 다시 받는가 · 다른 분이 먼저 저장했을 때 쓰던 것을 어떻게 남기는가.
//   ① 들어온 번호: 화면(설정은 탭)을 옮겨 들어올 때마다 하나 오른다. 화면은 마지막에 받은 번호와 다르면 목록을 다시 받는다(받는 동안은 앞 목록 그대로)
//      — 점수를 넣거나 채점한 뒤 옆 화면으로 가면 앞에 받아 둔 옛 목록이 보였다. 메뉴를 나갔다 와도 같다.
//   ② 마지막 답만: 시험지 · 거름을 바꾼 뒤 늦게 온 앞 답이 지금 목록을 덮지 않게.
//   ③ 셋 견주기: 처음 불러온 값 · 내가 쓴 값 · 다른 분이 저장한 값. 나만 고친 칸은 내 값, 둘 다 고친 칸은 다른 분 값(내 값은 알림 글로).
import { parseRoute } from "../../../shared/core/route";

let no = 0, last = "";
/** 지금 화면에 들어온 번호 */
export const enterNo = (): number => no;
/** 그릴 때마다 부른다(view.ts). 앞에 그린 화면과 다르면 번호가 오르고 true */
export function entered(key: string): boolean {
  if (key === last) return false;
  last = key; no++;
  return true;
}
if (typeof addEventListener === "function") addEventListener("hashchange", () => { if (parseRoute().menu !== "diag") last = ""; });

/** 목록 받기의 차례: begin() 이 준 함수는 그 뒤에 또 받거나 새 목록을 넣었으면 false */
export function newest(): () => () => boolean {
  let n = 0;
  return () => { const my = ++n; return () => my === n; };
}

/** 칸 하나 */
export function cell3<T>(base: T, mine: T, theirs: T, lost: (mine: T) => void): T {
  if (mine === base || mine === theirs) return theirs;
  if (theirs === base) return mine;
  lost(mine);
  return theirs;
}
/** 내가 저장한 뒤의 셋 견주기: 저장을 보낸 뒤 버리고 다시 쓴 것을 저장된 값 위에 얹는다(할 일 154번). 둘 다 바뀐 칸은 나중에 쓴 내 것 */
export const cell3Mine = <T>(base: T, mine: T, saved: T): T => cell3(base, saved, mine, () => {});
/** 줄 목록(차례는 다른 분 것 먼저): 내가 뺀 줄은 빼고, 내가 더한 줄은 뒤에 */
export const lines3 = (base: string[], mine: string[], theirs: string[]): string[] =>
  [...theirs.filter((x) => mine.includes(x) || !base.includes(x)), ...mine.filter((x) => !base.includes(x) && !theirs.includes(x))];
