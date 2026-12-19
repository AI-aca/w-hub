// 입시 › 자소서 편집창 오른쪽: 학생 메모(학생만 씀 — 여기서는 읽기만) · [피드백 | AI 도움받기 | 체크리스트 | 첨삭]. 6-9.
//   원본(과학고 사이트 eb11e38): 오른쪽 칸(학생 메모·문항별 선생님 피드백·AI 도움받기(학생 비공개)) + 왼쪽 칸(체크리스트) + annot.js(첨삭 색·메모).
//   AI 결과 글(마크다운 모양)은 글자 그대로 넣지 않고 제목·목록·굵게만 화면 조각으로 바꿔 그린다(HTML 을 넣지 않음).
//   첨삭 색은 왼쪽 쓰는 칸 안에 바로 칠해지고(항목 116, annot_field.ts — 원본 annot.js 와 같게), [첨삭] 탭에는 색칠 미리 보기와 목록(누르면 쓰는 칸의 그 문장으로)·수정·삭제.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { sendKeys } from "../../shared/core/resend";
import { ask, busyFlag, dt, errMsg, openDialog, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { type AiKind, type Annot, changed, E, fbOf, fbText, type Item, load, save, startAi, SPLIT, toSave } from "./essaystate";
import { md } from "./mdview";
import { checklistView } from "./checklist";
import { UNASSIGNED } from "./fowords";
import { grow } from "../../shared/ui/textbox";
import { aiWhy, blockOf } from "./ailock";
import { live } from "lit-html/directives/live.js";
import { annotMarks, layoutAnnots } from "./annot_layout";
import { annotGoTo } from "./annot_field";
export { md };

const TABS = [["fb", "피드백"], ["help", "AI 도움받기"], ["checklist", "체크리스트"], ["annot", "첨삭"]] as const;
/** 다시 보내기 열쇠(항목 128, shared/core/resend) */
const KEYS = sendKeys();
const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;

export function sidePane(app: App, it: Item, canEdit: boolean, admin: boolean): TemplateResult {
  const d = E.data!, n = annots(it).length;
  // 열람(입력 권한 없음): 쓸 수 없는 AI 도움받기·체크리스트 탭은 숨김(입시 둘러보기 117) — 피드백·첨삭은 읽기만
  const viewer = !can(app, "admission", "editor");
  const tabs = viewer ? TABS.filter(([k]) => k === "fb" || k === "annot") : TABS;
  if (viewer && E.tab !== "fb" && E.tab !== "annot") E.tab = "fb";
  return html`<div class="ps-side">
    <div class="card" aria-label="학생 메모"><div class="ch"><h3>학생 메모</h3><span class="note">학생이 쓰는 칸입니다(선생님은 읽기만).</span></div>
      <div class="cb ps-read ps-memo">${d.profile.student_memo || html`<span class="note">없음</span>`}</div></div>
    <div class="card"><div class="cb">
      <div class="seg" role="tablist" aria-label="오른쪽 칸">${tabs.map(([k, l]) => html`<button role="tab" aria-selected=${E.tab === k ? "true" : "false"} class=${E.tab === k ? "on" : ""}
        @click=${() => { E.tab = k; app.redraw(); }}>${l}${k === "annot" && n ? ` ${n}` : ""}</button>`)}</div>
      ${E.tab === "fb" ? fbPane(app, it, canEdit) : E.tab === "annot" ? annotPane(app, it, canEdit) : aiPane(app, it, E.tab, canEdit, admin)}
    </div></div>
  </div>`;
}

function fbPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const f = fbOf(it.key);
  // 고칠 수 없으면(열람·끝낸 학생) 입력칸 모양 대신 읽기 글만 — 빈 피드백은 '없음'(입시 둘러보기 117)
  const text = fbText(it.key);
  return html`<p class="note" style="margin:8px 0">이 문항에 대한 선생님 피드백입니다. 학생 화면에 보입니다.${canEdit ? " [저장하기]를 눌러야 저장됩니다(비우기도 됩니다)." : ""}</p>
    ${canEdit ? html`<textarea ${grow()} class="ps-ta" aria-label="문항별 선생님 피드백" .value=${live(text)}
      @input=${(e: Event) => { E.fbs[it.key] = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea>`
      : html`<div class="ps-read" aria-label="문항별 선생님 피드백">${text.trim() ? text : html`<span class="note">아직 피드백이 없습니다.</span>`}</div>`}
    ${f ? html`<div class="note">마지막 저장 ${dt(ymdhm(f.updated_at))}${f.by_name ? ` · ${f.by_name}` : ""}</div>` : nothing}`;
}

function aiPane(app: App, it: Item, kind: AiKind, canEdit: boolean, admin: boolean): TemplateResult {
  const d = E.data!, job = E.jobs[`${kind}|${it.key}`];
  // 작업공간 B 지원학교 미정: AI 도움받기·체크리스트는 서버가 막는다(409 target_unset) — 단추를 끄고 까닭을 먼저 알린다
  const undecided = d.target === UNASSIGNED;
  const r = d.ai.find((x) => x.kind === kind && x.school_name === it.school && x.question_label === it.label);
  const what = kind === "help" ? "AI 도움받기" : "항목별 체크리스트";
  const off = blockOf(d.ready && [d.ready[kind]], d.ai_ready); // 잠금 = 서버 판정(AI 키 · 이 종류의 지시문) — ailock.ts
  return html`<p class="note" style="margin:8px 0">${kind === "help" ? "지금 칸의 글을 AI 가 읽고 고칠 점을 알려 줍니다. 학생에게는 보이지 않습니다."
      : "지금 칸의 글이 문항의 세부 요구조건을 지켰는지 AI 가 확인합니다."} 문항 제한 글자 수의 60% 이상 써야 받을 수 있습니다. 학생 이름은 AI 에 보내지 않습니다.</p>
    <div class="ps-row">
      ${canEdit ? html`<button class="btn sm" ?disabled=${!!job || !!E.busy || !!off || undecided} @click=${() => startAi(app, kind, it)}>${kind === "help" ? "AI 도움받기" : "체크리스트 확인"}</button>` : nothing}
      ${admin && r ? html`<button class="btn sm" ?disabled=${!!job || !canEdit || ONE.busy} @click=${() => reset(app, kind, it, what)}>초기화</button>` : nothing}
      ${changed(it.key) ? html`<span class="note">저장하지 않은 고친 글로 받습니다.</span>` : nothing}
    </div>
    ${undecided ? html`<div class="note" role="status" style="color:var(--bad)">지원학교가 정해지지 않아 ${what}을(를) 받을 수 없습니다. 지원·합격 › 합격·링크 › [입시 정보]에서 지원학교를 먼저 정해 주세요.</div>` : nothing}
    ${aiWhy(app, off, "AI 키가 아직 없어 쓸 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}
    ${job ? html`<div class="callout al-in" role="status">${job.msg} 이 창을 닫아도 계속 만들어집니다.</div>` : nothing}
    ${r ? html`<div class="ps-ai" aria-label=${`${what} 결과`}>${kind === "checklist" ? checklistView(r.body, app.ws === "yonsei") : md(r.body)}<div class="note">${dt(ymdhm(r.created_at))} 결과</div></div>`
      : job ? nothing : html`<div class="empty">아직 받은 결과가 없습니다.</div>`}`;
}
/** 한 번에 하는 삭제(AI 결과 초기화·첨삭 삭제): 응답·다시 읽기 동안 다시 누르지 못하게(?disabled=${ONE.busy}) */
const ONE = busyFlag();
async function reset(app: App, kind: AiKind, it: Item, what: string): Promise<void> {
  if (ONE.busy || !(await ask(`${what} 초기화`, `이 문항의 ${what} 결과를 모두 삭제할까요?`, "삭제"))) return;
  try { await ONE.run(() => app.redraw(), async () => { await api("admEssayAiReset", { track_id: E.tid, kind, school: it.school, label: it.label }); toast("삭제했습니다.", "ok"); await load(app, E.tid); }); } catch (e) { toast(errMsg(e), "bad"); }
}


/** 이 문항의 첨삭 + 저장 글에서 찾은 위치(공용 annot_layout.ts = 원본 annot.js layout: 앞에서부터, 겹치면 앞 것만 칠함, 못 찾으면 '원문 수정됨') */
const annots = (it: Item) => E.data!.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label);

function annotPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const full = toSave(it), L = layoutAnnots(full, annots(it)), sel = E.sel?.key === it.key ? E.sel : null;
  // 미리 보기: 칠한 곳은 색, 세부 문항 나눔은 빈 줄
  const view = annotMarks(full, L.shown, SPLIT);
  return html`<p class="note" style="margin:8px 0">${canEdit ? "왼쪽 쓰는 칸에서 문장을 끌어 고른 뒤 [색·메모 달기]를 누르세요. 학생 글은 바뀌지 않습니다. 색은 쓰는 칸에도 보이고, 칠한 곳에 커서를 두면 메모가 뜹니다." : "선생님이 단 색과 메모입니다. 칠한 곳에 커서를 두면 메모가 뜹니다."}</p>
    ${canEdit ? html`<div class="ps-row">${sel ? html`<span class="ps-q">“${sel.quote.length > 30 ? sel.quote.slice(0, 30) + "…" : sel.quote}”</span>
      <button class="btn sm" @click=${() => edit(app, it, null)}>색·메모 달기</button>` : html`<span class="note">고른 문장이 없습니다.</span>`}</div>` : nothing}
    <div class="ps-read ps-prev" aria-label="첨삭 미리 보기">${full.trim() ? view : html`<span class="note">글이 없습니다.</span>`}</div>
    ${L.ordered.length ? html`<ol class="ps-alist">${L.ordered.map((x) => html`<li>
      <span class=${`ps-no ${x.a.color}`} aria-label=${COLOR_KO[x.a.color]}>${x.no}</span>${x.s >= 0 && !x.overlap
        ? html`<button class="ps-qbtn qline" title="쓰는 칸에서 이 문장 보기" @click=${() => annotGoTo(document.querySelector(".ps-main") ?? document, x)}>${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</button>`
        : html`<span class="ps-q">${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</span>`}
      ${x.s < 0 ? html`<span class="chip warn">원문 수정됨</span>` : x.overlap ? html`<span class="chip">겹침</span>` : nothing}
      <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div>
      ${canEdit ? html`<div><button class="btn sm" @click=${() => edit(app, it, x.a)}>수정</button> <button class="btn sm" ?disabled=${ONE.busy} @click=${() => del(app, x.a)}>삭제</button></div>` : nothing}
    </li>`)}</ol>` : html`<div class="empty">이 문항에는 아직 첨삭이 없습니다.</div>`}`;
}

/** 색·메모 창(새로 달기 a = null, 고치기 a = 그 첨삭). 고친 글을 저장하지 않았으면 먼저 함께 저장할지 묻는다(원본과 같음) */
async function edit(app: App, it: Item, a: Annot | null): Promise<void> {
  const sel = E.sel;
  if (!a && !sel) return;
  if (!a && changed(it.key) && await ask("고친 자소서도 함께 저장할까요?", "[저장] 고친 글을 먼저 저장한 뒤 색을 답니다. [취소] 색만 답니다(고친 부분의 색은 글을 저장해야 학생에게 보입니다).", "저장")) {
    await save(app);
    if (changed(it.key)) return;
  }
  let color: Annot["color"] = a?.color ?? "red", memo = a?.memo ?? "";
  const quote = a?.quote ?? sel!.quote;
  const sv = { busy: false }; // 저장 응답을 기다리는 동안(닫거나 옮기면 '저장은 끝까지 됩니다' — leave) 저장 단추를 막음
  openDialog(a ? "첨삭 고치기" : "첨삭 달기", (close, redraw) => html`<div class="db">
    <div class="ps-q" style="margin-bottom:8px">“${quote.length > 80 ? quote.slice(0, 80) + "…" : quote}”</div>
    <div class="seg" role="radiogroup" aria-label="색">${(["red", "green", "blue"] as const).map((c) => html`<button role="radio" aria-checked=${color === c ? "true" : "false"}
      class=${color === c ? "on" : ""} @click=${() => { color = c; redraw(); }}><span class=${`ps-no ${c}`}></span> ${COLOR_KO[c]}</button>`)}</div>
    <label class="note" for="ps-annot-memo">메모(2,000자까지)</label>
    <textarea ${grow()} id="ps-annot-memo" class="ps-ta" maxlength="2000" .value=${memo} @input=${(e: Event) => { memo = (e.target as HTMLTextAreaElement).value; }}></textarea></div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      sv.busy = true; redraw();
      try {
        const nb = { track_id: E.tid, school: it.school, label: it.label, quote, occurrence: sel!.occurrence, color, memo };
        await api("admAnnotSave", a ? { track_id: E.tid, id: a.id, color, memo } : { ...nb, client_key: KEYS.of(nb) }); // 새 첨삭은 다시 보내기 열쇠(항목 128)
        if (!a) KEYS.done(nb);
        close(); toast(a ? "첨삭을 고쳤습니다." : "첨삭을 달았습니다.", "ok"); E.sel = null; await load(app, E.tid);
      } catch (e) { toast(errMsg(e), "bad"); } finally { sv.busy = false; redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}
async function del(app: App, a: Annot): Promise<void> {
  if (ONE.busy || !(await ask("첨삭 삭제", "이 첨삭(색·메모)을 삭제할까요? 학생 글은 바뀌지 않습니다.", "삭제"))) return;
  try { await ONE.run(() => app.redraw(), async () => { await api("admAnnotDelete", { track_id: E.tid, id: a.id }); toast("첨삭을 삭제했습니다.", "ok"); await load(app, E.tid); }); } catch (e) { toast(errMsg(e), "bad"); }
}
