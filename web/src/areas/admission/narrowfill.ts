// 좁은 화면(767 아래) 보기 전용 표의 첫 화면 칸 채우기(항목 169 — 총괄 msg_5dd1c7a93bf0 5): 옆으로 밀어 보는 표에서 첫 화면에 둔 칸(narrow 차례 앞 k칸)의
//   오른쪽 끝이 화면 안쪽에서 끝나면 다음 칸의 앞부분 글자가 화면 끝에 잘려 보인다. 그때 k번째 칸 머리의 최소 폭을 늘려 k칸이 표 상자 폭을 꼭 채우게 한다
//   (다음 칸은 밀어야 보이고, 오른쪽 끝 흐림이 '더 있음'을 알린다). k번째 칸에는 흐림 폭보다 넓은 오른쪽 여백(tabs.css data-nfill)을 두어 그 칸 글자가 흐림에 걸리지 않게(총괄 msg_76c35e7afbc6).
//   넓은 화면은 그대로(표시 · 최소 폭을 지움). 공용 틀의 칸 여백 나눔(table_fit)은 넓은 화면만이고 인라인 여백만 지우므로 겹치지 않는다.
//   화면을 다시 그리지 않고 창 폭만 바뀌어도(넓은 화면에서 그린 뒤 좁힘 · 휴대폰 돌림) 맞추도록 창 크기가 바뀔 때 지금 화면의 표를 다시 맞춘다
const phone = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
const want = new Map<string, number>();
let hooked = false;

function fit(label: string, k: number): void {
  const t = document.querySelector<HTMLTableElement>(`table.t[aria-label="${label}"]`);
  const head = t?.tHead?.rows[t.tHead.rows.length - 1];
  if (!t || !head || head.cells.length <= k || !t.parentElement) return;
  const th = head.cells[k - 1];
  th.style.minWidth = "";
  if (!phone?.matches) { delete t.dataset.nfill; return; }
  t.dataset.nfill = String(k);
  const gap = t.parentElement.clientWidth - (th.getBoundingClientRect().right - head.cells[0].getBoundingClientRect().left);
  if (gap > 0) th.style.minWidth = `${Math.ceil(th.getBoundingClientRect().width + gap)}px`;
}

/** 그린 뒤(다음 그림 틀)에 이름(aria-label)이 label 인 표의 앞 k칸이 상자 폭을 채우게. 창 크기가 바뀌어도 다시 맞춘다 */
export function fillNarrow(label: string, k: number): void {
  want.set(label, k);
  if (!hooked && typeof window !== "undefined") {
    hooked = true;
    let raf = 0;
    window.addEventListener("resize", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { for (const [l, n] of want) fit(l, n); }); });
  }
  requestAnimationFrame(() => fit(label, k));
}
