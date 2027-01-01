// 글이 바뀔 때 다시 맞출 표 상자를 고른다. 다른 것을 들여오지 않는다 — 화면 없이 시험한다(tests/e2e/table_fit_boxes.spec.ts).

/** 바뀐 것이 든 표 상자와 새로 들어온 표 상자(layout.ts watchMore): 이 상자만 칸 폭을 다시 맞춘다.
 *  전에는 어디서든 글 한 자리가 바뀌면 보이는 표를 모두 맞춰, 학생 500명 표 위에 옆 창을 여는 동안 화면이 3초 넘게 멎었다. 글이 바뀌며 상자의 폭이 달라진 표는 크기 알림(fitAgain)이 맡는다 */
export function changedBoxes(rs: MutationRecord[]): Set<Element> {
  const out = new Set<Element>();
  for (const r of rs) {
    const at = r.target instanceof Element ? r.target : r.target.parentElement;
    for (let b = at?.closest(".tbox"); b && !out.has(b); b = b.parentElement?.closest(".tbox")) out.add(b);
    for (const n of r.addedNodes) if (n instanceof Element) for (const b of [n, ...n.querySelectorAll(".tbox")]) out.add(b);
  }
  return out;
}
