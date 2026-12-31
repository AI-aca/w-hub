// 출력물 보기 창(docs/화면_기준.md 4-8 '출력물 보기 창'): 큰 창(openDialog size l) 하나로 학생 출력물을 읽고 인쇄만 한다(고치지 않음).
//   머리: [◀ 앞 학생] [다음 학생 ▶] (목록 차례·거른 그대로, 끝에서는 못 누름, 'n번째 / 모두 m명') · [인쇄] · [PDF로 저장] · (있으면 더 단추) · [고치러 가기] · [닫기]
//   키: ← → 앞·뒤 학생, Esc 닫기. 깜빡임 없음: 새 학생을 다 그릴 때까지 지금 쪽을 그대로 두고, 늦게 온 옛 응답은 버린다(요청마다 대상 견주기).
//   주소: 여는 쪽(화면)이 주소 조건을 적고(열기 = 방문 기록 하나), 뒤로 가기 = 닫기, 새로 고침·주소 공유 = 같은 창이 다시 열림.
//   창이 닫히면(어느 길이든) 화면이 정한 onClose 가 불린다 — 목록의 같은 줄로 돌아가기(굴림·고른 줄 그대로)는 화면 몫.
//   종이는 창 안쪽 폭에 맞춰 키우거나 줄여 보인다(키우는 위 한계 MAX_ZOOM). 보이는 크기만이고 인쇄 · PDF · 저장 그림은 따로 그려 늘 A4 그대로(paper.ts #paper-print).
//   좁은 화면(767 이하): 창이 화면 가득, 종이는 폭에 맞춰 줄여 보인다. [글자 크게]를 누르면 원래 크기로 보이고 옆으로 밀어 읽는다(다시 누르면 폭에 맞춤).
import { html, nothing, type TemplateResult } from "lit-html";
import { ask, type DialogHandle, openDialog } from "./dialog";
import { markOver } from "./paper";
import { failHere } from "./net";
import { errMsg, toast } from "./ui";

export interface ViewerItem { key: string; label: string }
export interface ViewerSpec {
  /** 창 제목(예: '모의고사 성적표') */ title: string;
  /** 앞·뒤 차례(화면 목록 차례·거른 그대로) */ list: () => ViewerItem[];
  /** 그 학생의 종이(늦게 와도 된다) */ load: (key: string) => Promise<TemplateResult> | TemplateResult;
  /** 그린 뒤 쪽 맞추기 등 */ fit?: (root: HTMLElement) => void;
  print: (key: string) => void | Promise<void>;
  pdf: (key: string) => void | Promise<void>;
  /** 머리에 더 놓을 단추(예: 이미지로 저장) */ more?: (key: string) => TemplateResult;
  /** 고치러 가기(권한이 없으면 주지 않음) */ edit?: (key: string) => void;
  /** 그 단추 이름(목록의 단추와 같은 말로 — 없으면 '고치러 가기') */ editName?: string;
  /** 종이 아래(인쇄 안 됨) */ below?: (key: string) => TemplateResult;
  /** 앞·뒤로 옮겼을 때(화면이 주소를 바꿔 적는다 — 방문 기록은 늘리지 않음) */ moved: (key: string) => void;
  /** 닫힌 뒤(사람이 닫았는지 = byUser) */ onClose: (key: string, byUser: boolean) => void;
  /** 종이 폭(px, 좁은 화면 줄이기 기준) */ width?: number;
  /** 종이를 그린 자료의 번호: 연 채로 자료를 새로 받아 번호가 바뀌면 같은 학생이라도 종이를 다시 그린다(앞 값이 창을 닫을 때까지 남던 것, 틀73) */ ver?: string;
  /** 종이 아래(below)에서 고치고 저장하지 않은 것이 있는지 — 있으면 앞·뒤 학생으로 옮기거나 닫기 전에 묻는다 */ dirty?: () => boolean;
}

interface Cur { spec: ViewerSpec; h: DialogHandle; key: string; seq: number; shown: string; body: TemplateResult | null; err: string; byUrl: boolean; busy: boolean; ro: ResizeObserver | null; big: boolean }
let cur: Cur | null = null;

/** 지금 열린 보기 창의 학생(없으면 "") */
export const viewerKey = (): string => cur?.key ?? "";

function idx(c: Cur): { i: number; list: ViewerItem[] } {
  const list = c.spec.list();
  return { list, i: list.findIndex((x) => x.key === c.key) };
}

async function show(c: Cur, key: string): Promise<void> {
  const seq = ++c.seq;
  c.key = key; c.err = "";
  c.h.redraw(); // 머리(몇 번째)는 바로, 종이는 새것이 올 때까지 옛것 그대로
  try {
    const t = await c.spec.load(key);
    if (cur !== c || seq !== c.seq || c.key !== key) return; // 늦게 온 옛 응답
    c.body = t; c.shown = key;
  } catch (e) {
    if (cur !== c || seq !== c.seq) return;
    c.err = e instanceof Error ? e.message : String(e);
  }
  c.h.redraw();
  requestAnimationFrame(() => layout(c));
}

/** 새 종이를 그린 뒤: 쪽 맞추기(화면이 준 fit) + 창 폭에 맞추기(창 크기가 바뀌면 다시). 쪽 맞추기 · 넘침 재기는 원래 크기(배율 없음)에서 — 배율이 걸린 채 재면 쪽이 다르게 나뉠 수 있다 */
function layout(c: Cur): void {
  const e = document.querySelector<HTMLElement>("dialog.pv .pv-pages");
  if (cur !== c || !e) return;
  const box = e.parentElement, top = box?.scrollTop ?? 0, was = zoomOf(e);
  e.style.setProperty("zoom", "");
  c.spec.fit?.(e);
  markOver(e);
  if (was !== 1) e.style.setProperty("zoom", String(was)); // 읽던 자리: 배율을 잠깐 뺀 사이 굴림이 위로 당겨지지 않게
  if (box) box.scrollTop = top;
  fitWidth(e, c.spec.width ?? 794, c.big);
  if (!c.ro && box) { // 종이 상자는 다시 그려질 수 있어(오류 뒤 [다시 시도]) 부를 때마다 찾는다
    c.ro = new ResizeObserver(() => { const p = box.querySelector<HTMLElement>(".pv-pages"); if (p) fitWidth(p, c.spec.width ?? 794, c.big); });
    c.ro.observe(box);
  }
}

async function step(c: Cur, d: number): Promise<void> {
  const { list, i } = idx(c);
  const next = list[i + d];
  if (!next) return;
  if (c.spec.dirty?.() && !(await ask("옮길까요?", "고친 내용이 저장되지 않았습니다. 다른 학생으로 옮기면 고친 내용이 없어집니다.", "버리고 옮기기", "취소"))) return;
  if (cur !== c || c.key !== list[i]?.key) return; // 묻는 사이 창이 닫혔거나 학생이 바뀜
  c.spec.moved(next.key);
  // 늦은 응답은 seq 로 버린다. 받는 동안 단추는 바쁜 모양만이고 다시 누를 수 있다(net.ts 는 읽기로 누름을 막지 않는다 — tests/e2e/print_next.spec.ts)
  void show(c, next.key);
}

/** 키우는 위 한계: 문항 리포트 바탕 글자 10.5px 이 16.8px 이 되는 크기. 더 키우면 한 화면에 종이 3분의 1도 안 들어와 읽던 표를 놓친다(원장님 12-29 '키운다') */
const MAX_ZOOM = 1.6;
const zoomOf = (el: HTMLElement): number => Number(el.style.getPropertyValue("zoom")) || 1;
/** 종이를 창 안쪽 폭에 맞춘다(넓으면 MAX_ZOOM 까지 키우고 좁으면 줄임). big = [글자 크게](좁은 화면에만 있는 단추) — 원래 크기로 두고 옆으로 밀어 읽음 */
function fitWidth(el: HTMLElement, w: number, big = false): void {
  const box = el.parentElement;
  if (!box) return;
  const cs = getComputedStyle(box), avail = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); // 본문 안쪽 폭(여백을 어림으로 빼면 가로 종이가 15px 넘쳐 창이 옆으로 굴렀다)
  const on = big && matchMedia("(max-width:767px)").matches; // 창을 넓히면 단추가 없어지므로 폭 맞추기로
  const z = !on && avail > 0 ? Math.floor(Math.min(avail / w, MAX_ZOOM) * 1000) / 1000 : 1, was = zoomOf(el);
  el.classList.toggle("big", on);
  if (z === was) return;
  const top = box.scrollTop;
  el.style.setProperty("zoom", z === 1 ? "" : String(z));
  box.scrollTop = top * z / was; // 창 크기를 바꿔도 읽던 자리 그대로
}

/** 보기 창 열기(이미 열려 있으면 그 창에서 학생만 바꾼다) */
export function openViewer(spec: ViewerSpec, key: string): void {
  if (cur) { const same = cur.key === key && cur.spec.ver === spec.ver; cur.spec = spec; if (!same) void show(cur, key); else cur.h.redraw(); return; }
  const onKey = (e: KeyboardEvent) => {
    const c = cur;
    if (!c || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    if (t?.closest("input,select,textarea,[contenteditable]")) return;
    if (document.querySelector("dialog.confirm[open]")) return; // 확인 창이 위에 있을 때는 그 창 몫
    if (e.key === "ArrowLeft") { e.preventDefault(); void step(c, -1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); void step(c, 1); }
  };
  // 다른 화면으로 가면(고치러 가기·주소 바꾸기) 닫는다. 같은 화면 안 조건(?…)만 바뀐 것은 화면이 맞춘다
  const path = () => location.hash.split("?")[0];
  const at = path();
  const onHash = () => { if (path() !== at) closeViewer(); };
  addEventListener("hashchange", onHash);
  const c: Cur = { spec, key, seq: 0, shown: "", body: null, err: "", byUrl: false, busy: false, ro: null, big: false, h: null as unknown as DialogHandle };
  const run = async (f: () => void | Promise<void>) => {
    if (c.busy) return;
    c.busy = true; c.h.redraw();
    try { await f(); } catch (e) { toast(errMsg(e), "bad"); } finally { c.busy = false; c.h.redraw(); }
  };
  const tools = () => {
    const { list, i } = idx(c);
    const ready = c.shown === c.key && !c.err;
    // 한 건짜리(반 성적표·일일보고 등, paper_one.ts)는 옮길 것이 없어 학생 옮기기 묶음을 그리지 않는다
    return html`${list.length > 1 || i < 0 ? html`<div class="pv-tools" role="group" aria-label="학생 옮기기">
        <button class="btn" ?disabled=${i <= 0} @click=${() => void step(c, -1)} aria-keyshortcuts="ArrowLeft">◀ 앞 학생</button>
        <span class="pv-pos" role="status">${i >= 0 ? html`<b>${i + 1}</b>번째 / 모두 ${list.length}명` : `모두 ${list.length}명`}</span>
        <button class="btn" ?disabled=${i < 0 || i >= list.length - 1} @click=${() => void step(c, 1)} aria-keyshortcuts="ArrowRight">다음 학생 ▶</button></div>` : nothing}
      <div class="pv-tools" role="group" aria-label="출력">
        <button class="btn pri" ?disabled=${!ready || c.busy} @click=${() => run(() => c.spec.print(c.key))}>인쇄</button>
        <button class="btn pv-zoom" aria-pressed=${c.big ? "true" : "false"} @click=${() => { c.big = !c.big; c.h.redraw(); requestAnimationFrame(() => layout(c)); }}>${c.big ? "폭에 맞추기" : "글자 크게"}</button>
        <button class="btn" ?disabled=${!ready || c.busy} @click=${() => run(() => c.spec.pdf(c.key))}>PDF로 저장</button>
        ${c.spec.more ? c.spec.more(c.key) : nothing}
        ${c.spec.edit ? html`<button class="btn" @click=${() => c.spec.edit!(c.key)}>${c.spec.editName ?? "고치러 가기"}</button>` : nothing}</div>`;
  };
  c.h = openDialog(spec.title, () => {
    const who = idx(c).list.find((x) => x.key === c.key)?.label ?? "";
    const loading = c.shown !== c.key && !c.err;
    return html`<div class="db pv-db" aria-busy=${loading ? "true" : "false"}>
      <p class="pv-who">${who}${c.busy ? html` <span class="note" role="status">만드는 중…</span>` : nothing}</p>
      ${c.err ? failHere(c.err, () => void show(c, c.key)) : c.body ? html`<div class="pv-pages ${loading ? "stale" : ""}" data-key=${c.shown}>${c.body}</div>`
        : html`<div class="loading">불러오는 중…</div>`}
      ${c.body && !c.err && c.spec.below ? html`<div class="pv-below no-print">${c.spec.below(c.shown)}</div>` : nothing}</div>`;
  }, { size: "l", className: "pv", tools, ownRoute: true, onClose: () => {
    removeEventListener("keydown", onKey);
    removeEventListener("hashchange", onHash);
    c.ro?.disconnect();
    const was = cur; cur = null;
    if (was) was.spec.onClose(was.key, !was.byUrl);
  }, ...(spec.dirty ? { dirty: () => !!c.spec.dirty?.() } : {}), leave: null });
  cur = c;
  addEventListener("keydown", onKey);
  void show(c, key);
}

/** 주소가 바뀌어(뒤로 가기 등) 닫을 때: 화면의 onClose 는 byUser=false 로 */
export function closeViewer(): void {
  if (!cur) return;
  cur.byUrl = true;
  cur.h.close();
}
/** 열린 창 다시 그리기(목록이 바뀌었을 때 등) */
export const redrawViewer = (): void => { cur?.h.redraw(); };
/** 지금 보이는 학생 종이 다시 받기(자료가 바뀌었을 때) */
export const reloadViewer = (): void => { if (cur) void show(cur, cur.key); };

/** 목록 줄로 돌아가기: 그 줄을 화면 안으로 굴리고 커서를 둔다(굴림 위치는 그대로 두되 줄이 안 보이면만 굴림) */
export function backToRow(sel: string): void {
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(sel);
    if (!row) return;
    const r = row.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) row.scrollIntoView({ block: "center" });
    // 그 줄의 [보기] 먼저 — 여러 선택자를 한 번에 주면 문서 차례로 첫 것(이름 링크)이 잡힌다(항목 117: 성적표 학생 이름이 링크가 된 뒤)
    (row.querySelector<HTMLElement>("button.pv-open") ?? row.querySelector<HTMLElement>("a, button") ?? row).focus({ preventScroll: true });
  });
}
