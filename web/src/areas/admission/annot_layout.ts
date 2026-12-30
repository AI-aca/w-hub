// 입시 › 첨삭(색·메모) 위치 계산 한 곳 — 원본(과학고 사이트) annot.js 의 layout · onSelectEnd 를 옮긴 것. 계산 함수는 화면 없이도 돈다(시험이 그대로 불러 쓴다).
//   쓰는 곳: 선생님 자소서 첨삭(essayside.ts) · 고르기(essayedit.ts) · 학생 링크 첨삭 보기(stuedit.ts, 읽기만 annotRead).
//   예상질문 답 첨삭(6-14, 문서 65)도 같은 함수를 쓴다(선생님 iqannot.ts · 학생 링크 stuiq.ts — annotList).
//   쓰는 칸 안 색 칠하기는 segsOf · segPieces 로 칸 글 위치를 구해 annot_field.ts 가 칸 뒤 층에 그린다(항목 116).
//   규칙: 글 안에서 같은 문장의 n번째(occurrence, 0부터)를 찾는다 → 앞에서부터 칠하고, 앞 것과 겹치면 앞 것만 칠한다(겹침) → 못 찾으면 '원문 수정됨'.
//   번호는 찾은 것(앞에서부터) 다음에 못 찾은 것 차례로 1부터.

import { html, nothing, type TemplateResult } from "lit-html";

/** 첨삭 하나가 위치를 찾는 데 쓰는 값(문장 · 몇 번째 같은 문장인지) */
export interface AnnotPos { quote: string; occurrence: number }
/** 글 안에 놓인 첨삭: s·e = 시작·끝(못 찾으면 -1), overlap = 앞 첨삭과 겹쳐 칠하지 않음, no = 화면 번호(1부터) */
export interface Placed<A> { a: A; s: number; e: number; overlap: boolean; no: number }

/** full 안에서 q 의 n번째(0부터) 시작 위치. 없으면 -1 */
export function nthIndex(full: string, q: string, n: number): number {
  let i = -1;
  for (let k = 0; k <= n; k++) { i = full.indexOf(q, i + 1); if (i < 0) return -1; }
  return i;
}

/** 첨삭 목록 → 칠할 것(shown, 앞에서부터·겹치지 않게) · 목록 차례(ordered, 찾은 것 다음 못 찾은 것) */
export function layoutAnnots<A extends AnnotPos>(full: string, list: readonly A[]): { shown: Placed<A>[]; ordered: Placed<A>[] } {
  const xs = list.map((a): Placed<A> => { const s = nthIndex(full, a.quote, a.occurrence); return { a, s, e: s >= 0 ? s + a.quote.length : -1, overlap: false, no: 0 }; });
  const found = xs.filter((x) => x.s >= 0).sort((x, y) => x.s - y.s || y.e - x.e), lost = xs.filter((x) => x.s < 0);
  const shown: Placed<A>[] = [];
  let end = -1;
  for (const x of found) { x.overlap = x.s < end; if (!x.overlap) { shown.push(x); end = x.e; } }
  const ordered = [...found, ...lost];
  ordered.forEach((x, i) => { x.no = i + 1; });
  return { shown, ordered };
}

/** 칠한 미리 보기 조각: 글(string)과 칠할 첨삭(Placed)을 차례로. 화면이 글은 그대로, 첨삭은 색 표시로 그린다 */
export function annotPieces<A>(full: string, shown: readonly Placed<A>[]): (string | Placed<A>)[] {
  const out: (string | Placed<A>)[] = [];
  let at = 0;
  for (const x of shown) { out.push(full.slice(at, x.s)); out.push(x); at = x.e; }
  out.push(full.slice(at));
  return out;
}

/** 쓰는 칸에서 고른 문장 → 저장 글(full) 안의 문장·몇 번째인지(원본 onSelectEnd).
 *  parts 가 있으면(세부 문항) 칸 i 의 고른 위치를 '칸마다 앞뒤 공백을 지우고 split 으로 이은 글' 기준으로 옮긴다.
 *  고른 문장의 앞뒤 공백은 뺀다. 비었거나·나눔 표지를 넘거나·2,000자를 넘으면 null */
export function pickQuote(value: string, selStart: number, selEnd: number, parts: readonly string[] | null, i: number, split: string): AnnotPos | null {
  const full = parts ? parts.map((p) => p.trim()).join(split) : value;
  let base = 0, lead = 0;
  if (parts) {
    for (let j = 0; j < i; j++) base += parts[j].trim().length + split.length;
    lead = value.length - value.replace(/^\s+/, "").length;
  }
  let s = base + Math.max(0, selStart - lead), t = base + Math.max(0, selEnd - lead);
  while (s < t && /\s/.test(full.charAt(s))) s++;
  while (t > s && /\s/.test(full.charAt(t - 1))) t--;
  const quote = full.slice(s, t);
  if (!quote || (split && quote.includes(split)) || quote.length > 2000) return null;
  let occ = 0, k = full.indexOf(quote);
  while (k >= 0 && k < s) { occ++; k = full.indexOf(quote, k + 1); }
  return { quote, occurrence: occ };
}

/** 쓰는 칸 하나가 저장 글(full) 안 어디인지(원본 annot.js segments): base = 시작 위치, lead = 칸 앞 공백 수, len = 앞뒤 공백 뺀 길이.
 *  칸이 하나뿐이면(세부 문항 없음 · 예상질문 답) 글 그대로 = { base 0, lead 0, len 글 길이 } */
export interface Seg { base: number; lead: number; len: number }
export function segsOf(values: readonly string[], split: string, parts: boolean): Seg[] {
  if (!parts) return values.map((v) => ({ base: 0, lead: 0, len: v.length }));
  let base = 0;
  return values.map((v) => { const t = v.trim(), sg = { base, lead: v.length - v.replace(/^\s+/, "").length, len: t.length }; base += t.length + split.length; return sg; });
}
/** 칸 안 위치 → 저장 글 위치(원본 toFull) */
export const segPos = (sg: Seg, pos: number): number => sg.base + Math.max(0, Math.min(sg.len, pos - sg.lead));
/** 칠할 첨삭 중 이 칸에 걸린 것을 칸 글 위치로 옮겨 조각으로(원본 render): 글(string)과 칠할 곳(s·e = 칸 글 위치) 차례로 */
export function segPieces<A>(value: string, sg: Seg, shown: readonly Placed<A>[]): (string | Placed<A>)[] {
  const out: (string | Placed<A>)[] = [];
  let at = 0;
  for (const x of shown) {
    let s = x.s - sg.base, e = x.e - sg.base;
    if (e <= 0 || s >= sg.len) continue;
    s = Math.max(0, s) + sg.lead; e = Math.min(sg.len, e) + sg.lead;
    if (s < at) continue;
    out.push(value.slice(at, s), { ...x, s, e });
    at = e;
  }
  out.push(value.slice(at));
  return out;
}
/** 저장 글 위치의 첨삭(칠한 곳 안 · 끝 포함 — 원본 onCaret) */
export const hitAt = <A>(shown: readonly Placed<A>[], pos: number): Placed<A> | undefined => shown.find((x) => pos >= x.s && pos <= x.e);
/** 첨삭이 이 칸에서 시작하면 칸 글 위치(고르기 범위, 원본 goTo). 아니면 null */
export function segRange(sg: Seg, s: number, e: number): { a: number; b: number } | null {
  if (s < sg.base || s > sg.base + sg.len) return null;
  return { a: s - sg.base + sg.lead, b: Math.min(sg.len, e - sg.base) + sg.lead };
}

/** 화면에 그리는 첨삭(색·메모) */
export interface AnnotView extends AnnotPos { color: "red" | "green" | "blue"; memo: string }
const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;
/** 칠한 미리 보기 한 칸: 첨삭은 색 표시(번호·메모 말풍선), 나눔 표지(split, 자소서 세부 문항)는 빈 줄. 예상질문 답처럼 나눔이 없으면 split = "" */
export const annotMarks = <A extends AnnotView>(full: string, shown: readonly Placed<A>[], split = ""): (string | TemplateResult)[] =>
  annotPieces(full, shown).map((p) => (typeof p === "string" ? (split ? p.split(split).join("\n\n") : p)
    : html`<mark class=${`ps-mk ${p.a.color}`} title=${p.a.memo}><sup>${p.no}</sup>${full.slice(p.s, p.e)}</mark>`));

/** 읽기만 하는 첨삭 보기(학생 링크 자소서·예상질문 답, 선생님 예상질문 답): 안내 · 칠한 미리 보기 · 목록(번호·색·문장·메모·원문 수정됨).
 *  첨삭이 없으면 empty(없으면 아무것도 안 보임 — 예상질문은 빈 상자를 두지 않는다) */
export function annotRead<A extends AnnotView>(full: string, list: readonly A[], split: string, o: { note: string; empty?: string; go?: (x: Placed<A>) => void }): TemplateResult | typeof nothing {
  if (!list.length) return o.empty ? html`<div class="empty">${o.empty}</div>` : nothing;
  return html`<p class="note" style="margin:8px 0">${o.note}</p>${annotPreview(full, list, split)}${annotList(full, list, o.go)}`;
}
/** 색칠 미리 보기 한 칸. 칠할 곳이 하나도 없으면(첨삭 없음 · 모두 원문 수정됨) 같은 글을 두 번 보이지 않게 아무것도 안 보임 */
export function annotPreview<A extends AnnotView>(full: string, list: readonly A[], split = ""): TemplateResult | typeof nothing {
  const shown = layoutAnnots(full, list).shown;
  return shown.length ? html`<div class="ps-read ps-prev" aria-label="첨삭 미리 보기">${annotMarks(full, shown, split)}</div>` : nothing;
}
/** 읽기만 하는 첨삭 목록: 번호(색)·문장(120자까지)·원문 수정됨/겹침·메모. 차례는 layoutAnnots(찾은 것 앞에서부터 → 못 찾은 것).
 *  go 가 있으면 칠한 문장은 누르는 단추(쓰는 칸에서 그 문장으로 — annot_field.ts annotGoTo) */
export const annotList = <A extends AnnotView>(full: string, list: readonly A[], go?: (x: Placed<A>) => void): TemplateResult => html`<ol class="ps-alist">${layoutAnnots(full, list).ordered.map((x) => html`<li>
  <span class=${`ps-no ${x.a.color}`} aria-label=${COLOR_KO[x.a.color]}>${x.no}</span>${go && x.s >= 0 && !x.overlap
    ? html`<button class="ps-qbtn qline" title="쓰는 칸에서 이 문장 보기" @click=${() => go(x)}>${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</button>`
    : html`<span class="ps-q">${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</span>`}
  ${x.s < 0 ? html`<span class="chip warn">학생이 글을 고침 · 자리 확인</span>` : x.overlap ? html`<span class="chip">다른 표시와 겹침</span>` : nothing}
  <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div></li>`)}</ol>`;

/** 글 안에 그 문장이 몇 번 나오는지(겹쳐 나와도 셈 — nthIndex 와 같은 셈) */
export function countOf(full: string, q: string): number {
  if (!q) return 0;
  let n = 0, i = -1;
  while ((i = full.indexOf(q, i + 1)) >= 0) n++;
  return n;
}
/** 첨삭 뒤 학생이 글을 고쳐 색이 다른 같은 문장으로 옮겨 갔을 수 있는지(항목 117 — 검수 Hb6Xw2Lq9Vt4Nc7 낮음 1):
 *  지금 글에 그 문장이 두 번 이상 있거나, 첨삭 때 글(then — 알 때만)과 그 문장 개수가 다를 때. 한 번뿐이고 개수도 같으면 색은 제자리다 */
export function mayMove(now: string, then: string | null, q: string): boolean {
  const n = countOf(now, q);
  return n >= 2 || (then !== null && countOf(then, q) !== n);
}
const ACK = "whub.annotOk.";
const ackOf = (key: string): number => { try { return Number(localStorage.getItem(ACK + key)) || 0; } catch { return 0; } };
/** '색 자리 확인' 한 줄(선생님 화면). last = 학생이 마지막으로 저장한 때(ms) — 선생님이 [확인]을 누르면 이 칸은 그 저장 때까지 숨는다(이 기기에 적음, 서버 변경 없음).
 *  학생이 그 뒤에 또 저장하면 다시 보인다. last = 0 이면(옮겨 갔을 리 없음) 그리지 않는다 */
export function movedNote(key: string, last: number, redraw: () => void): TemplateResult | typeof nothing {
  if (!last || ackOf(key) >= last) return nothing;
  return html`<div class="note ps-moved" role="note" style="margin-top:6px">학생이 첨삭 뒤에 글을 고쳤습니다. 색이 처음 칠한 문장에 그대로 있는지 확인하세요.
    <button class="btn sm" @click=${() => { try { localStorage.setItem(ACK + key, String(last)); } catch { /* 저장 못 하면 다음에 다시 보임 */ } redraw(); }}>확인</button></div>`;
}
