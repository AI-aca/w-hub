// 입시 › 예상질문 탭 › 학생 답 첨삭(색·메모) — 선생님 화면. 조각 6-14. 원본(옛 과학고 저장소 8816c74 · 옛 외고 저장소 bb17e28 의 iv_annot.js, 문서 65).
//   오른쪽 학생 답: 읽기만 하는 칸에서 문장을 끌어 고른 뒤(마우스·터치. 원본의 Shift+방향키는 크롬의 읽기 전용 칸에서 고르기가 늘지 않아 안 됨) [색·메모 달기] → 색(빨강·초록·파랑)·메모 창 → 저장.
//     색은 답 칸 안에 바로 칠한다(항목 116 — 원본 iv_annot.js 와 같게 칸 뒤 색 층, annot_field.ts). 칠한 곳을 누르면 메모가 뜬다. 답은 한 칸에만 보인다(전에는 회색 칸 + 색칠 칸 두 번).
//   왼쪽 질문 목록 아래 '첨삭 메모 n' 상자(원본 8816c74 — 답 칸이 줄어들지 않게): 번호·색·문장(누르면 답 칸에서 그 문장을 고름 — 열람도)·원문 수정됨·겹침·메모·[수정][삭제].
//   위치 계산은 annot_layout.ts 한 곳(자소서 첨삭과 같음). 쓰기는 입력 이상 + 관리 중인 학생만(서버도 막음).
//   저장 표시는 머리 오른쪽 공용 saveState(저장 중… · 저장됨 · 저장 안 됨 — 눌러서 같은 내용 다시 보내기).
//   다른 선생님이 먼저 고쳤거나 그사이 학생 답이 바뀌면 서버가 409 → 창에 까닭과 [새로 불러오기](쓴 메모는 창에 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { ask, busyFlag, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { refused, saveState, type SaveSt } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type AnnotPos, layoutAnnots, mayMove, movedNote, pickQuote, segsOf } from "./annot_layout";
import { annotField, annotGoTo, annotSync } from "./annot_field";
import { annotsOf, answerOf, bOf, type IqAnnot, type IqBasis, type IqKind, load, open, Q } from "./iqstate";

/** 다시 보내기 열쇠(항목 128, shared/core/resend) */
const KEYS = sendKeys();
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

/** 학생 답: 읽기 전용 칸 한 칸(첨삭 색은 칸 안에, 칠한 곳을 누르면 메모). 쓰기 권한 + 관리 중이면 끌어 고르기 → 고른 문장·[색·메모 달기] */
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
  const shown = layoutAnnots(answer, list).shown, seg = segsOf([answer], "", false)[0];
  const box = annotField(answer, seg, shown, html`<textarea ${grow()} ${annotSync(seg, shown)} class="ps-ta iq-read ta-full" readonly aria-label="학생 답(읽기만)" .value=${live(answer)}
      @mouseup=${pick} @keyup=${pick} @select=${pick}></textarea>`);
  // 색 자리 확인 한 줄(자소서 첨삭과 같은 규칙·같은 글, 항목 117): 학생이 첨삭 뒤에 답을 고쳤고 그 문장이 지금 두 번 이상일 때.
  //   예상질문 답은 고친 이력을 남기지 않아(답 한 칸) 첨삭 때 글과 개수를 견주지 못한다 — 두 번 이상만 본다
  const last = Date.parse(answerOf(k, title)?.updated_at ?? "") || 0;
  const moved = shown.some((x) => last > (Date.parse(x.a.created_at ?? "") || 0) && mayMove(answer, null, x.a.quote)) ? last : 0;
  const note = ed ? movedNote(`iq.${Q.tid}.${k}.${bOf(k)}.${title}`, moved, app.redraw) : nothing;
  // 첨삭 권한이 없으면 입력칸처럼 보이지 않게 읽기 상자 모양(감싸는 칸으로 — 글 칸 class 를 바꾸면 annotSync 가 단 an-ta 가 지워짐, 입시 둘러보기 117)
  if (!ed) return html`<div class="iq-ro">${box}</div>`;
  return html`${box}${note}
    ${html`<div class="ps-row iq-pick">${sel ? html`<span class="ps-q">“${cut(sel.quote, 30)}”</span>
        <button class="btn sm" @click=${() => edit(app, k, title, null)}>색·메모 달기</button>`
      : html`<span class="note">문장을 끌어 고르면 색·메모</span>`}</div>`}`;
}

/** 왼쪽 '첨삭 메모 n' 상자(질문 목록 아래). 쓰기 권한이 없으면 수정·삭제 없이 보기만, 첨삭이 없으면 상자도 없음(원본 학생 보기와 같게) */
export function notesCard(app: App, k: IqKind, title: string, answer: string): TemplateResult | typeof nothing {
  const list = annotsOf(k, title), ed = canAnnot(app), L = layoutAnnots(answer, list);
  if (!ed && !list.length) return nothing;
  return html`<div class="card iq-notes" aria-label="첨삭 메모"><div class="ch"><h3>첨삭 메모 ${list.length}</h3></div><div class="cb">
    ${L.ordered.length ? html`<ol class="ps-alist">${L.ordered.map((x) => html`<li>
      <span class=${`ps-no ${x.a.color}`} aria-label=${COLOR_KO[x.a.color]}>${x.no}</span>
      ${x.s >= 0 && !x.overlap ? html`<button class="iq-qbtn ps-q qline" title="답 칸에서 이 문장 고르기" @click=${() => annotGoTo(document.querySelector(".iq-detail") ?? document, x)}>${cut(x.a.quote, 120)}</button>`
        : html`<span class="ps-q">${cut(x.a.quote, 120)}</span>`}
      ${x.s < 0 ? html`<span class="chip warn">학생이 글을 고침 · 자리 확인</span>` : x.overlap ? html`<span class="chip">다른 표시와 겹침</span>` : nothing}
      <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div>
      ${ed ? html`<div class="iq-abtn"><button class="btn sm" @click=${() => edit(app, k, title, x.a)}>고치기</button>
        <button class="btn sm bad" ?disabled=${DEL.busy} @click=${() => del(app, x.a)}>삭제</button></div>` : nothing}</li>`)}</ol>`
      : html`<div class="empty">이 질문에는 아직 첨삭이 없습니다.</div>`}
  </div></div>`;
}

/** 색·메모 창(새로 달기 a = null, 고치기 a = 그 첨삭 — 색·메모만). alert/confirm 대신 공용 창 */
function edit(app: App, k: IqKind, title: string, a: IqAnnot | null): void {
  const sel = selOf(k, title), tid = Q.tid, basis = bOf(k);
  if (!a && !sel) return;
  const quote = a?.quote ?? sel!.quote;
  let color: IqAnnot["color"] = a?.color ?? "red", memo = a?.memo ?? "", err = "", stale = false, busy = false, kept = false, ver = a?.ver; // ver = 창을 연 때의 판 — 저장 중에 닫고 다시 연 창이 늦게 온 답의 새 번호로 옛 메모를 보내지 않게(틀443)
  const dlg = openDialog(a ? "첨삭 고치기" : "첨삭 달기", (close, redraw) => html`<div class="db">
    <div class="ps-q" style="margin-bottom:8px">“${cut(quote, 80)}”</div>
    <div class="seg" role="radiogroup" aria-label="색">${(["red", "green", "blue"] as const).map((c) => html`<button role="radio" aria-checked=${color === c ? "true" : "false"}
      class=${color === c ? "on" : ""} @click=${() => { color = c; redraw(); }}><span class=${`ps-no ${c}`}></span> ${COLOR_KO[c]}</button>`)}</div>
    <label class="note" for="iq-annot-memo">메모(비워도 됩니다, 2,000자까지)</label>
    <textarea ${grow()} id="iq-annot-memo" class="ps-ta" data-max="2000" .value=${live(memo)} @input=${(e: Event) => { memo = (e.target as HTMLTextAreaElement).value; }}></textarea>
    ${err ? html`<div class="callout al-in" role="alert" style="margin-top:8px">${err}
      ${stale ? html`<div style="margin-top:6px"><button class="btn sm" @click=${async () => { close(); A.sel = null; await load(app, tid); }}>다시 불러오기</button></div>` : nothing}</div>` : nothing}${moreNote(kept)}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${busy || stale} @click=${() => go()}>${busy ? "저장 중…" : "저장"}</button></div>`, { leave: savingLeave(() => busy) });
  const keys = lostKeys(KEYS); // 답을 못 받고 색 · 메모를 고쳐 다시 달아도 첨삭이 둘이 되지 않게
  const go = async (): Promise<void> => {
    const more = typedMore(() => [color, memo]);
    busy = true; err = ""; kept = false; A.tid = tid; A.st = "saving"; A.msg = ""; A.retry = null; dlg.redraw(); app.redraw();
    // 새 첨삭은 지금 보고 있는 묶음(종류 × 기준, 항목 116 (나))에 단다
    const body = a ? { track_id: tid, id: a.id, ver, color, memo } : { track_id: tid, kind: k, basis, question_title: title, quote, occurrence: sel!.occurrence, color, memo };
    try {
      const r = await api<{ id: number; ver: number }>("admIqAnnotSave", a ? body : { ...body, ...keys.of(body) }); // 새 첨삭은 다시 보내기 열쇠(항목 128)
      if (a) Object.assign(a, { ver: r.ver, color: body.color, memo: body.memo }); else keys.done(body); // 목록이 새로 오기 전에 바로 다시 열어도 방금 저장한 값으로(119번과 같은 꼴)
      ver = r.ver; kept = more(); A.st = kept ? "" : "saved";
      if (!kept) dlg.close();
      toast(a ? "첨삭을 고쳤습니다." : "첨삭을 달았습니다.", "ok");
      if (!a) A.sel = null;
      if (kept) a = { ...(a ?? { quote, occurrence: sel!.occurrence }), id: r.id, ver: r.ver, color, memo } as IqAnnot; // 더 쓴 메모는 방금 저장한 첨삭을 고치는 것으로 이어 저장
      if (Q.tid === tid) await load(app, tid);
    } catch (e) {
      if (!a) keys.lost(body, refused(e));
      const x = e as { status?: number };
      A.st = "failed"; A.msg = err = errMsg(e);
      stale = x.status === 409 || x.status === 404;
      A.retry = stale ? null : go;
    }
    busy = false; dlg.redraw(); app.redraw();
  };
}

/** 첨삭 삭제: 응답·다시 읽기 동안 다시 누르지 못하게(?disabled=${DEL.busy}) */
const DEL = busyFlag();
async function del(app: App, a: IqAnnot): Promise<void> {
  if (DEL.busy || !(await ask("첨삭 삭제", "이 첨삭(색·메모)을 삭제할까요? 학생 답은 바뀌지 않습니다.", "삭제"))) return;
  await DEL.run(() => app.redraw(), async () => {
    const tid = Q.tid;
    A.tid = tid; A.st = "saving"; A.msg = ""; A.retry = null; app.redraw();
    try {
      await api("admIqAnnotDelete", { track_id: tid, id: a.id, ver: a.ver });
      A.st = "saved"; toast("첨삭을 삭제했습니다.", "ok");
    } catch (e) {
      A.st = refused(e) ? "" : "failed"; A.msg = errMsg(e); toast(A.msg, "bad"); // 막힌 삭제는 저장할 것이 없음
    }
    if (Q.tid === tid) await load(app, tid);
  });
}
