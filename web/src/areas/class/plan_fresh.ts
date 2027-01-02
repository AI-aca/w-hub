// 수업 계획서 · 학부모 안내장 · 발송 기록 · 현황과 시간표와 설정의 글 카드(같은 자료 syllabusList)를 들어올 때마다 새로 받는다(할 일 127번).
//   전에는 학기를 바꾸거나 새로 고칠 때까지 처음 받은 것이 그대로라, 그사이 다른 분이 고친 글이 아무 표시 없이 빠져 있었다. 보이던 것은 두고 뒤에서 받아 바꾼다(쓰던 글은 drafts 가 지킨다).
import { saveCount } from "../../shared/core/api";
import { mySaves } from "../../shared/ui/cell_queue";
import { errMsg, toast } from "../../shared/ui/ui";
import { cameBack, newSeen, type Seen } from "../../shell/fresh";
import { saving } from "./busy";

/** 화면(카드)마다 따로 센다 */
const SEEN = new Map<string, Seen>();
/** 그 화면을 그릴 때마다 부른다: 떠났다가 돌아왔으면(처음 열 때도) 한 번만 true */
export function planBack(place: string): boolean {
  let s = SEEN.get(place);
  if (!s) SEEN.set(place, s = newSeen());
  return cameBack(s);
}
/** 내 저장이 끝난 뒤의 답만 쓴다: 저장이 오가는 중에 읽은 답은 고치기 전 글이라, 그대로 넣으면 방금 저장한 글이 옛 글로 돌아간다 */
//   shown = 보이는 글이 있음. 없으면(학기를 옮김 · 처음 엶) 앞 저장을 기다리지 않고 바로 읽고, 읽는 사이 끝난 저장이 있을 때만 한 번 더 읽는다
export async function afterSaves<T>(read: () => Promise<T>, shown: boolean): Promise<T> {
  for (;;) {
    if (shown) await mySaves(() => (saving() ? 1 : 0));
    const n = saveCount(), r = await read();
    if (!(shown && saving()) && n === saveCount()) return r;
  }
}
export const notNew = (e: unknown): void => toast(`계획서 · 안내장 글을 새로 받지 못했습니다(${errMsg(e)}). 보이는 글은 그대로 둡니다.`, "bad");

/** 발송 기록의 보낸 날: 칸 열쇠 → 날짜 칸에 들어갈 때 보이던 날짜(달력을 펼친 사이 다른 분의 날짜를 받아 올 수 있다). 들어가 있는 동안 내가 저장하면 그 날짜로 바꾸고, 나가면 지운다 */
export const DAY = new Map<string, string>();
