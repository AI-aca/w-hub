// 목록 표 남는 폭 나눔(항목 117 F — 표 오른쪽 빈 폭을 한쪽에 모으지 않음): 넓은 화면(768 이상)에서 표 상자 폭이 칸 폭 합보다 넓으면
//   남는 폭을 모두 칸 양옆 여백으로 고르게 나눈다(오른쪽에 모으지 않음 — 총괄 결정 msg_03985a4c924e 2). 칸 사이 글자 간격(이웃 두 칸 본문 글자 사이)이
//   좁은 곳부터 채운다 — 상한을 96px 에서 1px 씩 올려 가며 그 상한을 넘지 않는 칸만 1px 씩 돌아가며 늘림(물 채우기). 머리 글자가 길어 이미 간격이 넓은 칸은
//   덜 받고 좁은 칸이 더 받는다. 다 나눈 뒤 간격이 192px 를 넘는 표는 화면 점수표가 "칸이 적은 표"로 잡는다(틀은 막지 않음). 1px 아래 나머지만 tr::after 에 남는다.
//   긴 글 칸(data-wrap)이 있는 표·종이(인쇄 꼴) 표·좁은 화면은 그대로. layout.ts markMore 가 표 상자(.tbox)를 볼 때마다(그린 뒤 · 크기가 바뀔 때) 부른다.
const GAP0 = 96, ROWS = 60;
const wide = typeof matchMedia === "function" ? matchMedia("(min-width:768px)") : null;

/** 칸 안 글자들이 그려진 왼쪽·오른쪽 끝(글자 마디의 사각형을 합침) */
function textSpan(c: Element): [number, number] | null {
  let l = Infinity, r = -Infinity;
  const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!(n.textContent ?? "").trim()) continue;
    const rg = document.createRange();
    rg.selectNodeContents(n);
    for (const q of rg.getClientRects()) if (q.width) { l = Math.min(l, q.left); r = Math.max(r, q.right); }
  }
  return isFinite(l) ? [l, r] : null;
}

export function fitTables(box: HTMLElement): void {
  for (const t of box.querySelectorAll<HTMLTableElement>(":scope > table.t:not(.rp-t)")) {
    const head = t.tHead?.rows[t.tHead.rows.length - 1];
    if (!head || !head.cells.length) continue;
    const n = head.cells.length;
    const rows = [...t.rows].filter((r) => r.cells.length === n);
    for (const r of rows) for (const c of r.cells) { c.style.paddingLeft = ""; c.style.paddingRight = ""; }
    if (!wide?.matches || t.querySelector("td[data-wrap]")) continue;
    const body = rows.filter((r) => r.parentElement?.tagName === "TBODY").slice(0, ROWS);
    const lo: number[] = [], hi: number[] = [];
    for (let i = 0; i < n; i++) {
      let l = Infinity, r = -Infinity;
      for (const row of body) { const s = textSpan(row.cells[i]); if (s) { l = Math.min(l, s[0]); r = Math.max(r, s[1]); } }
      lo.push(l); hi.push(r);
    }
    // 지금 이웃 칸 글자 사이 간격(본문 글자 기준 — 화면 점수표와 같은 잼)
    const gap = (i: number) => (isFinite(lo[i]) && isFinite(hi[i - 1]) ? lo[i] - hi[i - 1] : -Infinity);
    const g = Array.from({ length: n }, (_, i) => (i ? gap(i) : -Infinity));
    let room = t.getBoundingClientRect().width - [...head.cells].reduce((a, c) => a + c.getBoundingClientRect().width, 0);
    const add = new Array<number>(n).fill(0);
    // 칸 j 양옆을 1px 씩 늘리면 왼쪽 간격 g[j] 와 오른쪽 간격 g[j+1] 이 1px 씩 는다. 상한을 넘지 않는 칸만 돌아가며 늘림
    for (let GAP = GAP0, moved = true; room >= 2 && GAP < 4000; GAP += moved ? 0 : 1) { // 4000 = 멈춤 안전값
      moved = false;
      for (let j = 0; j < n && room >= 2; j++) {
        if (j > 0 && g[j] + add[j - 1] + add[j] + 1 > GAP) continue;
        if (j < n - 1 && g[j + 1] + add[j] + add[j + 1] + 1 > GAP) continue;
        add[j]++; room -= 2; moved = true;
      }
    }
    if (!add.some(Boolean)) continue;
    for (const r of rows) for (let j = 0; j < n; j++) {
      const c = r.cells[j], p = `calc(var(--sp-5) + ${add[j]}px)`;
      c.style.paddingLeft = p; c.style.paddingRight = p;
    }
  }
}
