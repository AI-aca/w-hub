// 본문째 굴러가는 표에서 멈춘 자리를 줄 경계에 맞춘다(총괄 12-24: 굴린 뒤 표 머리 바로 아래 줄이 반쯤 잘려 보임).
// 모든 화면의 본문에 걸린다(12-24 둘째 훑기 — 화면마다 표시를 달던 것을 없앰: 온라인 진단 · 일일보고 · 지원·합격 · 관리에서 같은 잘림). 머리가 본문 위 끝에 붙는 표만 — 상자가 따로 굴러가거나 머리가 붙지 않는 표는 건드리지 않는다.
//   ① 굴림이 멈추면(scrollend) 머리(와 붙은 묶음 줄 tr.sub-h) 바로 아래가 줄의 시작이 되게 가까운 쪽으로 조금 옮긴다.
//   ② 맨 끝까지 내린 자리도 줄 경계가 되게 본문 아래 여백을 모자란 만큼(한 줄보다 적게) 늘린다(--row-pad, frame.css).
// 좁은 화면(767 아래)은 쪽 전체가 굴러가므로(stickhead.ts) 하지 않는다.
const STEP = 48; // 멈춘 뒤 한 번에 옮기는 한도(px) — 여러 줄 글이 든 큰 줄에서 크게 튀지 않게
const PAD = 96; // 아래 여백을 늘리는 한도(px) — 두세 줄 글이 든 줄까지
const main = () => document.querySelector<HTMLElement>("main.main>.content");
const wide = () => !matchMedia("(max-width:767px)").matches;

/** 굴린 자리 s 에서 머리가 붙어 있는 표의 멈출 자리들(없으면 빈 목록) */
function stops(c: HTMLElement, s: number): number[] {
  const zero = c.getBoundingClientRect().top - c.scrollTop;
  for (const t of c.querySelectorAll("table")) {
    const box = t.closest<HTMLElement>(".gridwrap"), head = t.tHead?.getBoundingClientRect();
    if (!head?.height || (box && /auto|scroll/.test(getComputedStyle(box).overflowY))) continue;
    if (getComputedStyle(t.tHead!.rows[0]?.cells[0] ?? t.tHead!).position !== "sticky") continue;
    if (s <= head.top - zero || s >= t.getBoundingClientRect().bottom - zero - head.height) continue;
    const at: number[] = [];
    let group = 0; // 머리 아래 같이 붙어 있는 묶음 줄의 높이
    for (const r of t.tBodies[0]?.rows ?? []) {
      const b = r.getBoundingClientRect();
      if (r.classList.contains("sub-h")) group = b.height;
      else at.push(b.top - zero - head.height - group);
    }
    return at;
  }
  return [];
}

function stop(): void {
  const c = main();
  if (!c || !wide()) return;
  const s = c.scrollTop, max = c.scrollHeight - c.clientHeight;
  const to = stops(c, s).filter((x) => x <= max + 1).sort((a, b) => Math.abs(a - s) - Math.abs(b - s))[0];
  if (to === undefined || Math.abs(to - s) < 1.5 || Math.abs(to - s) > STEP) return;
  c.scrollTo({ top: to, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

const boxes = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>(".gridwrap")].filter((g) => !g.closest("dialog"));

let kept = 0; // 여백을 지우면 맨 끝에 있던 굴린 자리가 당겨지므로 다시 붙인 뒤 되돌린다
/** 표 상자 높이를 재기 전(fit.ts): 여기서 붙인 것을 지운다 — 높이 재기가 본문 아래 여백과 상자의 굴림을 읽는다 */
export function rowsOff(): void {
  const c = main();
  if (!c) return;
  kept = c.style.getPropertyValue("--row-pad") ? c.scrollTop : 0;
  c.style.removeProperty("--row-pad");
  for (const g of boxes(c)) g.style.removeProperty("overflow");
}

/** 높이를 잰 뒤(fit.ts): 높이를 묶지 않은 표 상자의 머리를 본문 위 끝에 붙이고, ② 아래 여백을 맞춘다.
 *  높이를 묶은 상자(안에서 따로 굴러감)의 아래 끝을 줄 경계에 맞추는 일은 fit.ts 몫이라 여기서는 건드리지 않는다.
 *  붙이는 법: 상자를 굴림 상자에서 뺀다(clip — 둥근 모서리는 그대로 잘림). auto 로 두면 머리가 상자 기준으로만 붙어 본문을 내리면 조건 줄 밑으로 반쯤 가려졌다(내신 성적 입력).
 *  표가 상자보다 넓으면 옆으로 밀어야 하므로 그대로 둔다 */
export function rowsOn(): void {
  const c = main();
  if (!c || !wide()) return;
  for (const g of boxes(c)) if (g.style.maxHeight === "none" && g.scrollWidth <= g.clientWidth + 1) g.style.overflow = "clip";
  const max = c.scrollHeight - c.clientHeight;
  if (max <= 0) return;
  const to = stops(c, max).find((x) => x >= max - 1);
  if (to !== undefined && to > max && to - max <= PAD) c.style.setProperty("--row-pad", `${Math.ceil(to - max)}px`);
  if (kept > c.scrollTop) c.scrollTop = kept;
}

/** 앱을 띄울 때 한 번(fit.ts watchGridFit) */
export function watchRowStop(): void {
  document.addEventListener("scrollend", (e) => { if (e.target === main()) stop(); }, true);
}
