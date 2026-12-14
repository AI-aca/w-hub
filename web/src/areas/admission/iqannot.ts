// 입시 › 예상질문 탭 › 학생 답 첨삭(색·메모) — 선생님 화면. 조각 6-14. 원본(옛 과학고 저장소 8816c74 · 옛 외고 저장소 bb17e28 의 iv_annot.js, 문서 65).
//   오른쪽 학생 답: 읽기만 하는 칸에서 문장을 끌어 고른 뒤(마우스·터치. 원본의 Shift+방향키는 크롬의 읽기 전용 칸에서 고르기가 늘지 않아 안 됨) [색·메모 달기] → 색(빨강·초록·파랑)·메모 창 → 저장.
//     그 아래 색칠 미리 보기(원본은 답 칸 위에 색 층을 겹침 — 자소서 첨삭 6-9 E-2 와 같게 미리 보기로, 일부러 다름).
//   왼쪽 질문 목록 아래 '첨삭 메모 n' 상자(원본 8816c74 — 답 칸이 줄어들지 않게): 번호·색·문장(누르면 답 칸에서 그 문장을 고름)·원문 수정됨·겹침·메모·[수정][삭제].
//   위치 계산은 annot_layout.ts 한 곳(자소서 첨삭과 같음). 쓰기는 입력 이상 + 관리 중인 학생만(서버도 막음).
//   저장 표시는 머리 오른쪽 공용 saveState(저장 중… · 저장됨 · 저장 안 됨 — 눌러서 같은 내용 다시 보내기).
//   다른 선생님이 먼저 고쳤거나 그사이 학생 답이 바뀌면 서버가 409 → 창에 까닭과 [새로 불러오기](쓴 메모는 창에 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { ask, errMsg, openDialog, toast } from "../../shared/ui/ui";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type AnnotPos, annotPreview, layoutAnnots, nthIndex, pickQuote } from "./annot_layout";
import { annotsOf, bOf, type IqAnnot, type IqBasis, type IqKind, load, open, Q } from "./iqstate";

const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "…" : s);
/** 저장 표시 · 까닭 · 다시 보낼 요청 · 고른 문장(등록 줄·종류·질문까지 같아야 씀) */
export const A = {
  tid: 0, st: "" as SaveSt, msg: "", retry: null as (() => Promise<void>) | null,
  sel: null as (AnnotPos & { tid: number; k: IqKind; b: IqBasis; title: string }) | null,
};
export const canAnnot = (app: App): boolean => can(app, "admission", "editor") && open();
export const annotSave = () => saveState(A.tid === Q.tid ? A.st : "", { detail: A.msg, retry: A.st === "failed" && A.retry ? () => void A.retry!() : undefined });
const selOf = (k: IqKind, title: string) => (A.sel && A.sel.tid === Q.tid && A.sel.k === k && A.sel.b === bOf(k) && A.sel.title === title ? A.sel : null);

/** 학생 답: 쓰기 권한 + 관리 중이면 고르기만 되는 읽기 전용 칸 + 고른 문장·[색·메모 달기], 아니면 글 그대로(6-10 과 같음). 아래에 색칠 미리 보기 */
export function answerBox(app: App, k: IqKind, title: string, answer: string): TemplateResult {
  const list = annotsOf(k, title), ed = canAnnot(app), sel = selOf(k, title);
  const pick = (e: Event) => {
    if (!ed) return;
    // 다시 그릴지는 문장만이 아니라 등록 줄·종류·질문·몇 번째까지 견준다(다른 질문에서 같은 글을 고르면 [색·메모 달기]가 안 나오던 것 — PR #115 검수 낮음 2)
    const ta = e.target as HTMLTextAreaElement, key = (s: typeof A.sel) => (s ? JSON.stringify([s.tid, s.k, s.title, s.quote, s.occurrence]) : "");
    const prev = key(A.sel), q = pickQuote(ta.value, ta.selectionStart, ta.selectionEnd, null, 0, "");
    A.sel = q ? { ...q, tid: Q.tid, k, b: bOf(k), title } : null;
    if (prev !== key(A.sel)) app.redraw();
  };
  if (!ed) return html`<div class="iq-txt">${answer}</div>${annotPreview(answer, list)}`;
  return html`<textarea ${grow()} class="ps-ta iq-read" readonly aria-label="학생 답(읽기만)" .value=${live(answer)}
      @mouseup=${pick} @keyup=${pick} @select=${pick}></textarea>
    ${html`<div class="ps-row iq-pick">${sel ? html`<span class="ps-q">“${cut(sel.quote, 30)}”</span>
        <button class="btn sm" @click=${() => edit(app, k, title, null)}>색·메모 달기</button>`
      : html`<span class="note">학생 답에서 문장을 끌어 고르면 색·메모를 달 수 있습니다.</span>`}</div>`}
    ${annotPreview(answer, list)}`;
}

/** 왼쪽 '첨삭 메모 n' 상자(질문 목록 아래). 쓰기 권한이 없으면 수정·삭제 없이 보기만, 첨삭이 없으면 상자도 없음(원본 학생 보기와 같게) */
export function notesCard(app: App, k: IqKind, title: string, answer: string): TemplateResult | typeof nothing {
  const list = annotsOf(k, title), ed = canAnnot(app), L = layoutAnnots(answer, list);
  if (!ed && !list.length) return nothing;
  return html`<div class="card iq-notes" aria-label="첨삭 메모"><div class="ch"><h3>첨삭 메모 ${list.length}</h3></div><div class="cb">
    <p class="note" style="margin:0 0 4px">${ed ? "학생 답에서 문장을 끌어 고른 뒤 [색·메모 달기]를 누르세요. 학생 답은 바뀌지 않습니다." : "학생 답에 단 색과 메모입니다."}</p>
    ${L.ordered.length ? html`<ol class="ps-alist">${L.ordered.map((x) => html`<li>
      <span class=${`ps-no ${x.a.color}`} aria-label=${COLOR_KO[x.a.color]}>${x.no}</span>
      ${ed ? html`<button class="iq-qbtn ps-q" title="답 칸에서 이 문장 고르기" @click=${() => focusQuote(x.a, answer)}>${cut(x.a.quote, 120)}</button>`
        : html`<span class="ps-q">${cut(x.a.quote, 120)}</span>`}
      ${x.s < 0 ? html`<span class="chip warn">원문 수정됨</span>` : x.overlap ? html`<span class="chip">겹침</span>` : nothing}
      <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div>
      ${ed ? html`<div class="iq-abtn"><button class="btn sm" @click=${() => edit(app, k, title, x.a)}>수정</button>
        <button class="btn sm" @click=${() => del(app, x.a)}>삭제</button></div>` : nothing}</li>`)}</ol>`
      : html`<div class="empty">이 질문에는 아직 첨삭이 없습니다.</div>`}
  </div></div>`;
}

/** 목록에서 문장을 누르면 답 칸에서 그 문장을 골라 보이게(원본 항목 누르기). 못 찾으면(원문 수정됨) 알림만.
 *  고르는 칸이 없으면(열람·관리 끝난 학생 — 목록도 누르는 단추가 아님) 아무것도 하지 않는다: '원문 수정됨'으로 잘못 알리지 않게(PR #115 검수 낮음 1) */
function focusQuote(a: IqAnnot, answer: string): void {
  const s = nthIndex(answer, a.quote, a.occurrence), ta = document.querySelector<HTMLTextAreaElement>(".iq-read");
  if (!ta) return;
  if (s < 0) { toast("학생 답이 바뀌어 이 문장을 찾지 못했습니다(원문 수정됨)."); return; }
  ta.focus({ preventScroll: true });
  ta.setSelectionRange(s, s + a.quote.length);
  ta.scrollIntoView({ block: "nearest" });
}

/** 색·메모 창(새로 달기 a = null, 고치기 a = 그 첨삭 — 색·메모만). alert/confirm 대신 공용 창 */
function edit(app: App, k: IqKind, title: string, a: IqAnnot | null): void {
  const sel = selOf(k, title), tid = Q.tid, basis = bOf(k);
  if (!a && !sel) return;
  const quote = a?.quote ?? sel!.quote;
  let color: IqAnnot["color"] = a?.color ?? "red", memo = a?.memo ?? "", err = "", stale = false, busy = false;
  const dlg = openDialog(a ? "첨삭 고치기" : "첨삭 달기", (close, redraw) => html`<div class="db">
    <div class="ps-q" style="margin-bottom:8px">“${cut(quote, 80)}”</div>
    <div class="seg" role="radiogroup" aria-label="색">${(["red", "green", "blue"] as const).map((c) => html`<button role="radio" aria-checked=${color === c ? "true" : "false"}
      class=${color === c ? "on" : ""} @click=${() => { color = c; redraw(); }}><span class=${`ps-no ${c}`}></span> ${COLOR_KO[c]}</button>`)}</div>
    <label class="note" for="iq-annot-memo">메모(비워도 됩니다, 2,000자까지)</label>
    <textarea ${grow()} id="iq-annot-memo" class="ps-ta" maxlength="2000" .value=${live(memo)} @input=${(e: Event) => { memo = (e.target as HTMLTextAreaElement).value; }}></textarea>
    ${err ? html`<div class="callout al-in" role="alert" style="margin-top:8px">${err}
      ${stale ? html`<div style="margin-top:6px"><button class="btn sm" @click=${async () => { close(); A.sel = null; await load(app, tid); }}>새로 불러오기</button></div>` : nothing}</div>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${busy || stale} @click=${() => go()}>${busy ? "저장 중…" : "저장"}</button></div>`);
  const go = async (): Promise<void> => {
    busy = true; err = ""; A.tid = tid; A.st = "saving"; A.msg = ""; A.retry = null; dlg.redraw(); app.redraw();
    // 새 첨삭은 지금 보고 있는 묶음(종류 × 기준, 항목 116 (나))에 단다
    const body = a ? { track_id: tid, id: a.id, ver: a.ver, color, memo } : { track_id: tid, kind: k, basis, question_title: title, quote, occurrence: sel!.occurrence, color, memo };
    try {
      await api("admIqAnnotSave", body);
      A.st = "saved"; dlg.close(); toast(a ? "첨삭을 고쳤습니다." : "첨삭을 달았습니다.", "ok");
      if (!a) A.sel = null;
      if (Q.tid === tid) await load(app, tid);
    } catch (e) {
      const x = e as { status?: number };
      A.st = "failed"; A.msg = err = errMsg(e);
      stale = x.status === 409 || x.status === 404;
      A.retry = stale ? null : go;
    }
    busy = false; dlg.redraw(); app.redraw();
  };
}

async function del(app: App, a: IqAnnot): Promise<void> {
  if (!(await ask("첨삭 삭제", "이 첨삭(색·메모)을 삭제할까요? 학생 답은 바뀌지 않습니다.", "삭제"))) return;
  const tid = Q.tid;
  A.tid = tid; A.st = "saving"; A.msg = ""; A.retry = null; app.redraw();
  try {
    await api("admIqAnnotDelete", { track_id: tid, id: a.id, ver: a.ver });
    A.st = "saved"; toast("첨삭을 삭제했습니다.", "ok");
  } catch (e) {
    A.st = "failed"; A.msg = errMsg(e); toast(A.msg, "bad");
  }
  if (Q.tid === tid) await load(app, tid);
}
