// 표 머리 따라오기(항목 117 총괄 051252 고침 8 — 앞 판 P2): 좁은 화면(767 아래)은 쪽(main.main) 전체가 굴러가고 표 상자(.tbox)는 옆으로만 밀리는 상자라
//   thead 의 sticky 가 쪽 굴림에 붙지 않는다(sticky 는 가장 가까운 굴림 상자 = 표 상자 기준). 그래서 쪽을 굴려 표 머리가 위에 붙어 남는 줄
//   (main 위 끝 · 붙어 있는 시험 탭 줄의 아래 끝) 위로 올라가고(덩이 제목이 있으면 그 제목이) 표 몸은 아직 보이면, 그 표의 덩이 제목(.blk-h)과 머리 줄을 복제해 그 줄에 띄우고
//   옆 밀림(scrollLeft)을 표 상자와 맞춘다. 칸 폭은 진짜 머리 칸의 그려진 폭 그대로. 복제는 보이기만(aria-hidden · 눌리지 않음, body 바로 아래).
//   넓은 화면은 표 상자 안에서 굴러 머리가 제자리에 붙으므로 띄우지 않는다.
const narrow = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let box: HTMLDivElement | null = null, inner: HTMLDivElement | null = null, from: HTMLElement | null = null, sub: Element | null = null, ask = 0;

/** 붙어 남는 줄의 아래 끝: main 위 끝, 붙어 있는(sticky 로 main 위 끝에 닿은) 시험 탭 줄 · 탭 줄이 있으면 그 아래 끝 */
function lineOf(main: HTMLElement): number {
  const top = main.getBoundingClientRect().top;
  let y = top;
  for (const e of main.querySelectorAll<HTMLElement>(".cond-lead, .head>.tabs")) {
    if (getComputedStyle(e).position !== "sticky") continue;
    const r = e.getBoundingClientRect();
    if (r.height && r.top <= top + 1) y = Math.max(y, r.bottom);
  }
  return y;
}

function hide(): void {
  box?.remove();
  box = inner = from = sub = null;
}

function build(wrap: HTMLElement, t: HTMLTableElement): void {
  const d = document.createElement("div"), i = document.createElement("div"), c = document.createElement("table"), cg = document.createElement("colgroup");
  d.className = "thfloat";
  d.setAttribute("aria-hidden", "true");
  const title = wrap.previousElementSibling?.matches(".blk-h") ? wrap.previousElementSibling.textContent ?? "" : "";
  if (title) { const h = document.createElement("div"); h.className = "thf-t"; h.textContent = title; d.append(h); }
  i.className = "thf-in";
  c.className = t.className;
  const ths = [...(t.tHead?.rows[t.tHead.rows.length - 1]?.cells ?? [])];
  for (const th of ths) { const col = document.createElement("col"); col.style.width = `${th.getBoundingClientRect().width}px`; cg.append(col); }
  c.style.cssText = `table-layout:fixed;width:${t.getBoundingClientRect().width}px;min-width:0;margin:0`;
  c.append(cg, t.tHead!.cloneNode(true));
  i.append(c);
  d.append(i);
  document.body.append(d);
  box = d; inner = i; from = wrap;
}

function update(): void {
  ask = 0;
  const main = document.querySelector<HTMLElement>("main.main");
  if (!narrow?.matches || !main) return hide();
  const line = lineOf(main);
  const wrap = [...main.querySelectorAll<HTMLElement>(".tbox")].find((w) => {
    const t = w.querySelector<HTMLTableElement>(":scope>table"), h = t?.tHead;
    if (!t || !h || !w.getClientRects().length) return false;
    // 덩이 제목이 있으면 그 제목부터(제목이 붙는 줄 밑으로 들어가면 띄움 — 띄운 것이 진짜 머리 줄을 덮음)
    const ref = w.previousElementSibling?.matches(".blk-h") ? w.previousElementSibling : h;
    return ref.getBoundingClientRect().top < line - 1 && t.getBoundingClientRect().bottom > line + h.getBoundingClientRect().height;
  });
  if (!wrap) return hide();
  if (from !== wrap || !box?.isConnected) { hide(); build(wrap, wrap.querySelector<HTMLTableElement>(":scope>table")!); }
  const r = wrap.getBoundingClientRect();
  Object.assign(box!.style, { top: `${line}px`, left: `${r.left + wrap.clientLeft}px`, width: `${wrap.clientWidth}px` });
  // 묶음 줄(tr.sub-h — 예 "가상고 14명")이 띄운 머리 밑으로 들어가면 그 줄도 띄운 머리 아래에 붙여 다 보이게(총괄 판정 102516 5 — 끝까지 굴린 390 에서
  //   묶음 줄이 띄운 머리 아래로 반쯤 걸쳐 보임: 띄운 머리 128~198 · 묶음 줄 174~214). 지금 덩이의 마지막으로 가려진 묶음 줄 하나만
  const ft = box!.querySelector("table")!, head = ft.tHead!.getBoundingClientRect().bottom;
  const cur = [...wrap.querySelectorAll(":scope>table>tbody>tr.sub-h")].filter((tr) => tr.getBoundingClientRect().top < head - 1).pop() ?? null;
  if (cur !== sub) {
    sub = cur;
    ft.tBodies[0]?.remove();
    if (cur) { const tb = document.createElement("tbody"); tb.append(cur.cloneNode(true)); ft.append(tb); }
  }
  inner!.scrollLeft = wrap.scrollLeft;
}

const later = () => { if (!ask) ask = requestAnimationFrame(update); };

/** 한 번만 부른다(main.ts): 모든 굴림(쪽 · 표 상자)과 창 크기 바뀜을 듣는다 */
export function watchStickHeads(): void {
  document.addEventListener("scroll", later, { capture: true, passive: true });
  addEventListener("resize", () => { hide(); later(); });
}
