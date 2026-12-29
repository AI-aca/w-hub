// 본문째 굴러가는 표에서 멈춘 자리를 줄 경계에 맞춘다(총괄 12-24: 굴린 뒤 표 머리 바로 아래 줄이 반쯤 잘려 보임).
// 모든 화면의 본문에 걸린다(12-24 둘째 훑기 — 화면마다 표시를 달던 것을 없앰: 온라인 진단 · 일일보고 · 지원·합격 · 관리에서 같은 잘림). 상자가 따로 위아래로 굴러가는 표(학생·반편성 · 주간 기록 · 모의고사 입력)도 상자 안에서 ①을 똑같이 한다(그 상자의 아래 끝은 fit.ts 가 줄 경계에 맞춤).
//   ① 굴림이 멈추면(scrollend) 머리(와 붙은 묶음 줄 tr.sub-h) 바로 아래가 줄의 시작이 되게 가까운 쪽으로 조금 옮긴다.
//      가까운 쪽이 방금 떠난 자리면 굴리던 쪽의 다음 줄로 간다(높은 줄에서 조금씩 굴리면 제자리로 되돌아와 못 내려가지 않게).
//      보이는 높이의 TALL 보다 높은 줄은 중간에 멈출 수 있게 둔다(맞추면 그 줄의 아래쪽을 읽을 수 없다).
//   ② 맨 끝까지 내린 자리도 줄 경계가 되게 본문 아래 여백을 모자란 만큼(한 줄보다 적게) 늘린다(--row-pad, frame.css).
// 좁은 화면(767 아래)은 쪽 전체가 굴러가므로(stickhead.ts) 하지 않는다.
const TALL = 0.5; // 이보다 높은 줄(보이는 높이의 몫)은 줄 경계에 맞추지 않는다
const PAD = 160; // 아래 여백을 늘리는 한도(px) — 여섯 줄쯤 되는 글이 든 줄까지
const main = () => document.querySelector<HTMLElement>("main.main>.content");
const wide = () => !matchMedia("(max-width:767px)").matches;

/** 표와 본문 사이에서 굴러가는 상자(없으면 null = 머리가 본문 위 끝에 붙는다) */
function roller(t: HTMLElement, c: HTMLElement): HTMLElement | null {
  for (let e = t.parentElement; e && e !== c; e = e.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(e).overflowY)) return e;
  return null;
}
/** 굴린 자리 s 에 걸린 표의 멈출 자리들(없으면 빈 목록). past = 표가 다 지나간 자리도 넣음 — 줄은 다 지나가고 붙어 있던 머리만 반쯤 걸린 채 멈추지 않게(일일보고 주별 · 월별 요약표) */
function stops(c: HTMLElement, s: number, past = false): number[] {
  const zero = c.getBoundingClientRect().top - c.scrollTop;
  for (const t of c.querySelectorAll("table")) {
    const head = t.tHead?.getBoundingClientRect();
    if (!head?.height || getComputedStyle(t.tHead!.rows[0]?.cells[0] ?? t.tHead!).position !== "sticky") continue;
    const box = roller(t, c);
    if (box && box.scrollHeight > box.clientHeight + 1) continue; // 상자가 따로 위아래로 굴러감
    const hold = box ? 0 : head.height; // 옆으로만 미는 상자 안에서는 머리가 붙지 않고 지나간다(모의고사 종합성적) — 본문 위 끝이 곧 줄 경계
    if (s <= head.top - zero || s >= t.getBoundingClientRect().bottom - zero - (past ? 0 : hold)) continue;
    const at: number[] = [];
    let group = 0; // 머리 아래 같이 붙어 있는 묶음 줄의 높이
    for (const r of t.tBodies[0]?.rows ?? []) {
      const b = r.getBoundingClientRect();
      if (r.classList.contains("sub-h")) group = box ? 0 : b.height;
      else at.push(b.top - zero - hold - group);
    }
    if (past) at.push(t.getBoundingClientRect().bottom - zero);
    return at;
  }
  return [];
}

/** 따로 위아래로 굴러가는 표 상자 안의 멈출 자리들(머리는 상자 위 끝에 붙어 있다) */
function boxStops(g: HTMLElement): number[] {
  const t = g.querySelector<HTMLTableElement>(":scope>table"), zero = g.getBoundingClientRect().top + g.clientTop - g.scrollTop;
  if (!t?.tHead || getComputedStyle(t.tHead.rows[0]?.cells[0] ?? t.tHead).position !== "sticky" || t.querySelector("tr.sub-h")) return [];
  const hold = t.tHead.getBoundingClientRect().height;
  return [...(t.tBodies[0]?.rows ?? [])].map((r) => r.getBoundingClientRect().top - zero - hold);
}

const rest = new WeakMap<HTMLElement, number>(); // 굴러가는 것마다 앞서 멈춘 자리(굴리던 쪽을 알려고)
const aim = new WeakMap<HTMLElement, number>(); // 지금 옮겨 가고 있는 자리 — 닿으면 rest 로(아래 scroll). 먼저 rest 에 적으면 옮기는 중에 또 굴렸을 때 가 보지도 않은 자리를 떠난 것으로 알고 되돌아갔다
let push = 0; // 옮겨 가는 사이에 들어온 휠의 합(+ 아래 · - 위)
function go(c: HTMLElement, to: number): void {
  aim.set(c, to);
  c.scrollTo({ top: to, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function stop(c: HTMLElement, at: number[]): void {
  const s = c.scrollTop, max = c.scrollHeight - c.clientHeight, tall = c.clientHeight * TALL, going = aim.get(c), by = push;
  aim.delete(c);
  push = 0;
  // 옮겨 가던 중에 휠이 끼어듦: 브라우저가 하던 옮김을 그만두면서 그 휠 거리도 버린다(한 칸 굴린 것이 안 먹음) — 가던 자리에서 그만큼 더 간 곳의 줄로 잇는다
  if (going !== undefined && by) {
    const want = by > 0 ? Math.max(s, going + by) : Math.min(s, going + by);
    const next = at.filter((x) => (by > 0 ? x > going + 2 : x < going - 2)).sort((x, y) => Math.abs(x - want) - Math.abs(y - want))[0];
    return go(c, Math.max(0, Math.min(max, next === undefined || Math.abs(next - going) > Math.max(tall, Math.abs(by) + tall / 2) ? want : next)));
  }
  const was = rest.get(c) ?? 0, i = at.filter((x) => x <= s + 1.5).length - 1;
  const up = at[i], down = at[i + 1];
  if (up === undefined || s - up < 1.5 || down === undefined || down > max + 1 || down - up > tall) { rest.set(c, s); return; }
  let to = s - up <= down - s ? up : down;
  if (Math.abs(to - was) < 2) to = s > was ? down : up;
  go(c, to);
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

/** 이 상자의 옆 굴림을 꺼야 하는가: 높이를 묶지 않았고(머리가 본문 위 끝에 붙어야 함) 표가 상자에 다 들어갈 때만 */
const whole = (g: HTMLElement): boolean => g.style.maxHeight === "none" && g.scrollWidth <= g.clientWidth + 1;
/** 표 폭을 다시 맞춘 뒤(fit.ts gridFitted): 창 폭 · 확대가 바뀌면 표 폭은 아래 rowsOn 보다 한 그림 늦게 바뀐다. 끈 채로 남으면 오른쪽 칸을 볼 길이 없고,
 *  켠 채로 남으면 머리가 본문 위 끝에 붙지 않는다. 어긋났으면 그 자리에서 바로잡고 true(높이 · 여백도 다시 재야 함) */
export function rollAgain(g: HTMLElement): boolean {
  const off = whole(g);
  if (off === (g.style.overflow === "clip")) return false;
  if (off) g.style.overflow = "clip"; else g.style.removeProperty("overflow");
  return true;
}

/** 높이를 잰 뒤(fit.ts): 높이를 묶지 않은 표 상자의 머리를 본문 위 끝에 붙이고, ② 아래 여백을 맞춘다.
 *  높이를 묶은 상자(안에서 따로 굴러감)의 아래 끝을 줄 경계에 맞추는 일은 fit.ts 몫이라 여기서는 건드리지 않는다.
 *  붙이는 법: 상자를 굴림 상자에서 뺀다(clip — 둥근 모서리는 그대로 잘림). auto 로 두면 머리가 상자 기준으로만 붙어 본문을 내리면 조건 줄 밑으로 반쯤 가려졌다(내신 성적 입력).
 *  표가 상자보다 넓으면 옆으로 밀어야 하므로 그대로 둔다 */
export function rowsOn(): void {
  const c = main();
  if (!c || !wide()) return;
  for (const g of boxes(c)) if (whole(g)) g.style.overflow = "clip";
  const max = c.scrollHeight - c.clientHeight;
  if (max <= 0) return;
  const to = stops(c, max).find((x) => x >= max - 1);
  if (to !== undefined && to > max && to - max <= PAD) c.style.setProperty("--row-pad", `${Math.ceil(to - max)}px`);
  if (kept > c.scrollTop) c.scrollTop = kept;
}

/** 앱을 띄울 때 한 번(fit.ts watchGridFit) */
export function watchRowStop(): void {
  document.addEventListener("scroll", (e) => {
    const c = e.target as HTMLElement, to = aim.get(c);
    if (to !== undefined && Math.abs(c.scrollTop - to) < 2) rest.set(c, to); // aim 은 scrollend 까지 둔다(닿기 직전에 들어온 휠도 잇게)
  }, { capture: true, passive: true });
  document.addEventListener("wheel", (e) => { const c = main(); if (!e.ctrlKey && c) push += e.deltaY; }, { capture: true, passive: true });
  document.addEventListener("scrollend", (e) => {
    const c = main(), g = e.target;
    if (!c || !wide() || !(g instanceof HTMLElement)) return;
    if (g === c) stop(c, stops(c, c.scrollTop, true));
    else if (c.contains(g) && g.classList.contains("gridwrap")) stop(g, boxStops(g));
  }, true);
}
