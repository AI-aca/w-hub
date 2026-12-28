/** 저장되지 않은 글이 있는 채로 옮기려 할 때의 물음 글(leave.ts · settings.ts). l = 저장되지 않은 칸 이름 */
export const leftMsg = (l: string[]): string => `저장되지 않은 글이 있습니다: ${l.join(" · ")}. 옮기면 쓴 글이 없어집니다. 머무르면 글이 그대로 있고, 머리 오른쪽 [저장 안 됨]을 누르면 다시 저장합니다.`;
