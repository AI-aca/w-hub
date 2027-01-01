// 목록 표 남는 폭 나눔(항목 117 F — 표 오른쪽 빈 폭을 한쪽에 모으지 않음): 넓은 화면(768 이상)에서 표 상자 폭이 칸 폭 합보다 넓으면
//   남는 폭을 모두 칸 양옆 여백으로 고르게 나눈다(오른쪽에 모으지 않음 — 총괄 결정 msg_03985a4c924e 2). 칸 사이 글자 간격(이웃 두 칸 본문 글자 사이)이
//   좁은 곳부터 1px 씩 채운다(물 채우기 — 칸 사이와 표 양 끝, 끝은 표 끝에서 글자까지 거리의 두 배로 셈). 머리 글자가 길어 이미 간격이 넓은 곳은 덜 받고 좁은 곳이 더 받는다. 다 나눈 뒤 간격이 192px 를 넘는 표는 화면 점수표가 "칸이 적은 표"로 잡는다(틀은 막지 않음). 1px 아래 나머지만 tr::after 에 남는다.
//   긴 글 칸(data-wrap)이 있는 표·종이(인쇄 꼴) 표는 그대로. 좁은 화면(767 아래)은 표가 상자 안에 들 때만 나눈다(넘치면 옆으로 굴림 — 그대로). layout.ts markMore 가 표 상자(.tbox)를 볼 때마다(그린 뒤 · 크기가 바뀔 때) 부른다.
import { gridFitted } from "../shared/ui/fit";
import { after } from "../shared/ui/ui";

const wide = typeof matchMedia === "function" ? matchMedia("(min-width:768px)") : null;
const wide1600 = typeof matchMedia === "function" ? matchMedia("(min-width:1600px)") : null;

/** 칸 안 글자들이 그려진 왼쪽·오른쪽 끝(글자 마디의 사각형을 합침). 글자가 없으면 고르기 · 넣는 칸 · 단추 · 그림의 끝 */
function textSpan(c: Element): [number, number] | null {
  let l = Infinity, r = -Infinity;
  const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!(n.textContent ?? "").trim()) continue;
    const rg = document.createRange();
    rg.selectNodeContents(n);
    for (const q of rg.getClientRects()) if (q.width) { l = Math.min(l, q.left); r = Math.max(r, q.right); }
  }
  if (isFinite(l)) return [l, r];
  // 글자가 없는 칸(고르기 · 넣는 칸 · 그림 단추만): 그 안 요소들이 그려진 끝 — 칸 사이를 잴 수 있게(잴 수 없으면 그 사이가 남는 폭을 못 받아 다른 사이에 몰림)
  for (const e of c.querySelectorAll("input, select, textarea, button, img, svg")) { const q = e.getBoundingClientRect(); if (q.width) { l = Math.min(l, q.left); r = Math.max(r, q.right); } }
  return isFinite(l) ? [l, r] : null;
}

/** 표 상자 하나의 칸 폭을 맞춘다. 재는 동안 꺾인 줄이 잠깐 한 줄로 줄어 굴린 자리가 위로 당겨지므로(모의고사 순위별 정리 — 맨 끝 학생까지 내려갈 수 없었다) 끝나면 되돌린다 */
export function fitTables(box: HTMLElement): void {
  const rolls = [box, box.closest<HTMLElement>(".content")].filter((e) => !!e).map((e) => [e, e.scrollTop] as const), left = box.scrollLeft;
  fit(box);
  for (const t of box.querySelectorAll<HTMLTableElement>(":scope > table.t")) headTops(t);
  for (const [e, top] of rolls) if (e.scrollTop !== top) e.scrollTop = top;
  gridFitted(box);
  if (box.scrollLeft !== left) box.scrollLeft = left; // 옆으로 넘기는 상자(.fit-roll)를 재는 동안 풀었다 거는 사이 맨 왼쪽으로 돌아가지 않게
}
/** 머리가 여러 줄인 표: 둘째 · 셋째 줄이 붙을 자리 = 윗줄들의 실제 높이(--head2 · --head3, mock.css). 정해 둔 값이 실제보다 작으면 윗줄과 겹치고 아래에 틈이 생겨 지나가는 줄이 비쳤다 */
function headTops(t: HTMLTableElement): void {
  const rows = t.tHead?.rows ?? [];
  let top = 0;
  for (let i = 1; i < rows.length; i++) {
    top += rows[i - 1].getBoundingClientRect().height;
    const k = `--head${i + 1}`, v = `${top}px`;
    if (top && t.style.getPropertyValue(k) !== v) t.style.setProperty(k, v);
  }
}
function fit(box: HTMLElement): void {
  // 이 상자를 마지막으로 맞춘 폭(화면 시험이 폭을 바꾼 뒤 맞춤이 끝났는지 기다리는 표 — uiux 453: 1440 → 1280 직후 다음 그림 차례의 맞춤 전에 재면 1440 여백이 남아 카드 밖으로 잡혔음)
  box.dataset.fitW = String(box.clientWidth);
  // 종이(출력물 .paper — 보기 창 · 인쇄 자리) 안 표는 나누지 않는다(머리말의 '종이 표는 그대로'): 화면 기준 24px 여백 + 남는 폭을 칸에 붙여
  //   진단 성적표 영역표(7칸)가 세로 A4 종이 폭보다 넓어지던 것. 칸 폭은 종이 규칙(paper.css · 화면별 css)대로
  //   화면 카드를 옮겨 담은 종이(일일보고 보기·인쇄)는 화면에서 붙은 여백(글자에 바로 쓴 값)을 지우고 끝낸다 — 남기면 종이 폭을 넘는다
  box.classList.remove("fit-roll");
  if (box.closest(".paper")) {
    for (const t of box.querySelectorAll<HTMLTableElement>(":scope > table.t")) {
      t.classList.remove("fit-wrap", "fit-tight", "fit-lnk", "fit-any");
      for (const r of t.rows) for (const c of r.cells) { c.style.paddingLeft = ""; c.style.paddingRight = ""; }
    }
    return;
  }
  for (const t of box.querySelectorAll<HTMLTableElement>(":scope > table.t:not(.rp-t)")) {
    const head = t.tHead?.rows[t.tHead.rows.length - 1];
    if (!head || !head.cells.length) continue;
    const n = head.cells.length;
    const rows = [...t.rows].filter((r) => r.cells.length === n);
    for (const r of rows) for (const c of r.cells) { c.style.paddingLeft = ""; c.style.paddingRight = ""; }
    t.classList.remove("fit-wrap", "fit-tight", "fit-lnk", "fit-any");
    if (t.querySelector("td[data-wrap]") || (t.classList.contains("steady") && getComputedStyle(t).tableLayout === "fixed")) continue; // .steady = 칸 몫을 정해 둔 표(table.ts Col.w)
    const over = t.getBoundingClientRect().width > box.clientWidth + 1;
    if (!wide?.matches && over) continue;
    // 칸이 많아 표가 상자보다 넓으면(넓은 화면에서 본문 밖으로 나감 — CI 화면 흠 '표_카드밖') 칸 양옆 여백을 24 → 12px 로 줄여 상자 안에 넣는다
    //   (줄인 뒤 남는 폭은 아래 물 채우기로 칸 사이에 다시 나눔 — 오른쪽 빈 칸이 생기지 않게)
    //   칸이 많은 표(.many — 칸 8개 이상)는 1600 아래에서 처음부터 12px(frame.css 와 같은 값, 총괄 msg_d5964706723b)
    const many = t.classList.contains("many") && !wide1600?.matches;
    const base = !wide?.matches ? getComputedStyle(head.cells[0]).paddingLeft : over || many ? "var(--sp-3)" : "var(--sp-5)";
    if (base === "var(--sp-3)") for (const r of rows) for (const c of r.cells) { c.style.paddingLeft = base; c.style.paddingRight = base; }
    // 여백을 줄여도 넓은 화면에서 상자보다 넓으면 칸 글자를 낱말 단위로 줄바꿈하게 한다(frame.css .fit-wrap — 카드 밖으로 나가지 않게, CI 화면 흠 '표_카드밖' 둘째)
    //   넓은 표 상자(.tbox-wide)는 1599 아래에서 옆으로 밀리므로 줄바꿈하지 않는다(1600 이상에서 넘칠 때만)
    const rolls = box.classList.contains("tbox-wide") && !wide1600?.matches;
    if (wide?.matches && !rolls && base === "var(--sp-3)" && t.getBoundingClientRect().width > box.clientWidth + 1) {
      t.classList.add("fit-wrap");
      // 꺾고도 몇 px 넓으면(모의고사 순위별 정리 17칸) 여백을 8px 까지 줄인다(frame.css .fit-tight — 머리가 여러 줄인 표는 본문 칸이 위 12px 를 받지 못한다) — 표가 옆으로 조금 밀리지 않게
      if (t.getBoundingClientRect().width > box.clientWidth + 1) t.classList.add("fit-tight");
      // 글자 폭이 넓은 글꼴 · 긴 이름(생기부 진단 1280, CI 에서 48px): dense 표는 글 링크('결과표 · 점수 근거')를 띄어쓰기에서 두 줄로 — 넘칠 때만
      if (t.classList.contains("dense") && t.getBoundingClientRect().width > box.clientWidth + 1) t.classList.add("fit-lnk");
      // 띄어쓰기 없는 긴 이름(가상국제고등학교부설중학교)은 낱말 단위로는 꺾이지 않아 표가 카드 밖으로 나갔다(관리 센터·학교·강사 1280, 총괄 12-25) — 옆으로 밀 수 없는 상자에서만 본문 글을 글자 사이에서도 꺾는다
      if (t.getBoundingClientRect().width > box.clientWidth + 1 && getComputedStyle(box).overflowX === "visible") t.classList.add("fit-any");
      // 그래도 넓은 표(반 8개의 수업 현황 · 요일 틀 1280): 카드 밖으로 나가지 않게 이 상자 안에서 옆으로 넘긴다(frame.css .fit-roll — 첫 칸은 붙음). 넘길 수 있으니 글자 사이에서는 꺾지 않는다
      if (t.getBoundingClientRect().width > box.clientWidth + 1 && getComputedStyle(box).overflowX === "visible") { t.classList.remove("fit-any"); box.classList.add("fit-roll"); }
      continue;
    } // 꺾는 표는 남는 폭이 없음(나누면 여백이 늘어 더 꺾임)
    // 모든 줄에서 잰다 — 앞 60줄만 재던 때는 정렬을 바꿔 앞 60줄이 달라질 때마다 칸 폭이 달라졌다(원장님 12-29). 같은 칸의 같은 글은 폭도 같으므로 한 번만(긴 표도 빠르게)
    const body = rows.filter((r) => r.parentElement?.tagName === "TBODY");
    const lo: number[] = [], hi: number[] = [];
    for (let i = 0; i < n; i++) {
      let l = Infinity, r = -Infinity;
      const seen = new Set<string>();
      for (const row of body) {
        const x = row.cells[i].textContent!.trim();
        if (x && seen.has(x)) continue;
        seen.add(x);
        const s = textSpan(row.cells[i]); if (s) { l = Math.min(l, s[0]); r = Math.max(r, s[1]); }
      }
      lo.push(l); hi.push(r);
    }
    // 지금 칸 글자 사이 간격(본문 글자 기준 — 화면 점수표와 같은 잼). 자리 k = 0 은 표 왼쪽 끝, 1..n-1 은 칸 k-1 과 k 사이, n 은 표 오른쪽 끝.
    //   양 끝 자리는 첫 칸 왼쪽 끝 · 끝 칸 오른쪽 끝에서 글자까지 거리의 두 배로 친다(칸 사이 = 두 칸의 여백, 끝 = 한 칸의 여백이라 같은 잣대로).
    //   표 오른쪽 끝이 아니라 끝 칸의 끝으로 잰다 — 나눌 남는 폭이 끝 칸 뒤에 있어 표 끝으로 재면 오른쪽 끝이 늘 넓게 잡혀 받지 못함
    const tr = t.getBoundingClientRect(), c0 = head.cells[0].getBoundingClientRect(), cn = head.cells[n - 1].getBoundingClientRect();
    const gap = (k: number) => k === 0 ? (isFinite(lo[0]) ? 2 * (lo[0] - c0.left) : -Infinity) : k === n ? (isFinite(hi[n - 1]) ? 2 * (cn.right - hi[n - 1]) : -Infinity)
      : isFinite(lo[k]) && isFinite(hi[k - 1]) ? lo[k] - hi[k - 1] : -Infinity;
    const g = Array.from({ length: n + 1 }, (_, k) => gap(k));
    let room = tr.width - [...head.cells].reduce((a, c) => a + c.getBoundingClientRect().width, 0);
    // 남는 폭은 칸 사이와 표 양 끝(자리 n+1 곳)에 나눈다 — 가장 좁은 자리부터 1px 씩(물 채우기). 칸 사이가 받은 폭은 양옆 두 칸에 반씩, 양 끝이 받은 폭은 그 끝 칸에 다.
    //   전에는 칸 사이에만 주어 첫 칸 · 끝 칸이 다른 칸의 절반만 넓어졌다(총괄 msg_b2f00b100d29 — 입시 점수 넣기 표의 끝 칸). 잴 수 없는 자리(글자 없는 칸 옆)는 받지 않음
    const e = new Array<number>(n + 1).fill(0), open = g.map((v) => isFinite(v));
    if (!open.some(Boolean)) continue;
    for (; room >= 1; room--) {
      let k = -1;
      for (let x = 0; x <= n; x++) if (open[x] && (k < 0 || g[x] + e[x] < g[k] + e[k])) k = x;
      e[k]++;
    }
    if (!e.some(Boolean)) continue;
    // 칸 하나가 받은 폭(왼쪽 자리 몫 + 오른쪽 자리 몫)은 그 칸 양옆에 똑같이 — 글자가 칸 가운데(머리와 같은 가운데)에 온다.
    //   한쪽에만 주면 첫 칸 글자는 표 왼쪽 끝, 끝 칸 글자는 오른쪽 끝에 붙어 보임(총괄 판정 msg_3b47c89607e6 학생 목록)
    for (const r of rows) for (let x = 0; x < n; x++) {
      const c = r.cells[x], w = (x > 0 ? Math.ceil(e[x] / 2) : e[0]) + (x < n - 1 ? Math.floor(e[x + 1] / 2) : e[n]), L = Math.floor(w / 2), R = w - L;
      c.style.paddingLeft = `calc(${base} + ${L}px)`; c.style.paddingRight = `calc(${base} + ${R}px)`;
    }
  }
}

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

/** 크기가 바뀌었다는 알림에 표를 다시 맞출지. 맞추면 표의 높이(때로는 상자의 폭)가 바뀌어 같은 알림이 또 오므로, 그대로 두면 '재고 → 맞추고 → 알림'이 끝없이 돌 수 있다(총괄 12-25 표 떨림).
 *  ① 맞춘 뒤로 상자 폭이 그대로면 맞추지 않는다(글이 바뀌면 watchMore 가 따로 부른다)
 *  ② 폭이 두 값 사이를 되풀이하면(a → b → a → b, 0.3초 안) 거기서 멈춘다
 *  ③ 창 너비가 정말로 빨리 네 번 바뀐 것도 ②에 걸려 표가 옛 폭으로 남았다(uiux 398) — 멈춘 뒤 0.3초 동안 조용하면 한 번만 더 맞춘다(again).
 *     그 뒤 1초 안에 또 ②에 걸리면 정말로 끝없이 도는 표이므로 다시 부르지 않는다 */
const QUIET = 300, LOOP = 1000;
const widths = new WeakMap<HTMLElement, [number, number][]>(), late = new WeakMap<HTMLElement, () => void>(), tried = new WeakMap<HTMLElement, number>();
export function fitAgain(box: HTMLElement, again: () => void): boolean {
  const w = box.clientWidth, now = performance.now();
  late.get(box)?.(); late.delete(box); // 아직 조용하지 않음
  if (box.dataset.fitW === String(w)) return false;
  const h = [...(widths.get(box) ?? []), [w, now] as [number, number]].slice(-4);
  widths.set(box, h);
  if (!(h.length === 4 && h[0][0] === h[2][0] && h[1][0] === h[3][0] && now - h[0][1] < QUIET)) return true;
  if (now - (tried.get(box) ?? -Infinity) > LOOP) late.set(box, after(QUIET, () => {
    late.delete(box);
    if (!box.isConnected || box.dataset.fitW === String(box.clientWidth)) return;
    tried.set(box, performance.now());
    again();
  }));
  return false;
}
