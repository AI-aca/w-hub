// 다른 시험으로 옮긴 뒤 '그사이 다른 분이 바꿔 저장하지 않았습니다'는 답을 받으면 창 대신 붉은 알림으로 알린다(성적 입력 · 모의고사 설정).
// 돌아와 그 칸을 다시 저장하면 그 알림을 거두도록, 알림 글에 어느 칸의 저장이었는지 이어 둔다(shared/ui/net_lost.ts saidAs).
import { saidAs } from "../../shared/ui/net_lost";

export const OTHER = "그사이 다른 분이 이 칸을 바꿔 저장하지 않았습니다.";
/** 한 칸을 가르는 번호 · 칸 이름(보내는 글의 이름 그대로). 칸 하나씩 보내는 저장이라 칸 이름(field)까지 적는다 — 같은 줄의 다른 칸이 저장됐다고 걷히지 않게.
 *  학년(grade)은 응시 줄 하나에 학년 하나뿐이라 줄 번호까지 */
const OF = { score: ["id", "attempt_id", "item_id"], grade: ["id", "attempt_id"], exam: ["id", "field"], item: ["id", "item_id", "field"], cutoff: ["id", "cutoff_id", "field"] };
/** 알림 글. 답을 받은 바로 뒤, 다시 부르기(await) 전에 부른다. why = 서버가 오류로 막은 까닭 글(없으면 200 으로 답하며 받지 않은 것) · say = 다른 글로 알릴 때 */
export const saidOther = (label: string, what: keyof typeof OF, why?: string, say = OTHER): string => saidAs(`${label}: ${say}`, { of: OF[what], why });
