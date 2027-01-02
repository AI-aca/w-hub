// 거른 채로 넣거나 고친 것이 지금 보는 표에 없을 때, 저장 알림 뒤에 붙이는 말 — 무엇만 보고 있어서인지까지 적는다(말없이 사라지면 안 들어간 줄 알고 다시 넣는다).
//   말투는 내신 성적 입력(scores/naesin/hidden.ts)과 같다: '지금은 가1반만 보고 있어 표에 없습니다.'
/** why = 지금 걸어 둔 조건의 이름들(없으면 빈 글) · where = 없는 곳 · some = 여럿 가운데 몇 명만 안 보일 때 그 수 */
export const unseen = (why: string[], where = "표", some = 0): string => {
  const w = [...new Set(why.filter(Boolean))];
  return w.length ? ` 지금은 ${w.join(" · ")}만 보고 있어 ${some ? `그중 ${some}명은 ` : ""}${where}에 없습니다.` : "";
};
