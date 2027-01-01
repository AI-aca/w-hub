// 학생 넣기 창(roster.ts addDialog): 서버는 이름 차례로 앞 100명만 준다 — 잘렸으면 그렇다고 알리는 한 줄.
/** total = 찾은 학생 수(서버) · shown = 받은 줄 수. 다 보이면 빈 글 */
export const addCut = (total: number | undefined, shown: number): string =>
  total != null && total > shown ? `학생 ${total}명 중 이름 차례로 앞 ${shown}명만 보입니다. 맨 위 칸에 이름이나 학교를 넣어 찾으세요.` : "";
