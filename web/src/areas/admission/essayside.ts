// 입시 › 자소서 편집창 오른쪽: 학생 메모(학생만 씀 — 여기서는 읽기만) · [피드백 | AI 도움받기 | 체크리스트 | 첨삭]. 6-9.
//   원본(과학고 사이트 eb11e38): 오른쪽 칸(학생 메모·문항별 선생님 피드백·AI 도움받기(학생 비공개)) + 왼쪽 칸(체크리스트) + annot.js(첨삭 색·메모).
//   AI 결과 글(마크다운 모양)은 글자 그대로 넣지 않고 제목·목록·굵게만 화면 조각으로 바꿔 그린다(HTML 을 넣지 않음).
//   첨삭 색은 왼쪽 쓰는 칸 안에 바로 칠해지고(항목 116, annot_field.ts — 원본 annot.js 와 같게), [첨삭] 탭에는 색칠 미리 보기와 목록(누르면 쓰는 칸의 그 문장으로)·수정·삭제.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { ask, busyFlag, dt, errMsg, openDialog, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { type AiKind, type Annot, changed, E, fbOf, fbText, type Item, limitOf, load, openIs, save, startAi, SPLIT, toSave } from "./essaystate";
import { label } from "./state";
import { parseRoute } from "../../shared/core/route";
import { md } from "./mdview";
import { noPicText } from "./nopic";
import { checklistView } from "./checklist";
import { UNASSIGNED } from "./fowords";
import { aiNeed } from "./essaywords";
import { grow } from "../../shared/ui/textbox";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import { refused } from "../../shared/ui/save_state";
import { fitDown } from "../../shared/ui/fit";
import { aiWhy, blockOf } from "./ailock";
import { live } from "lit-html/directives/live.js";
import { annotMarks, layoutAnnots } from "./annot_layout";
import { annotGoTo } from "./annot_field";
export { md };

/** 세 칸(원본 과학고 사이트 index.html 625줄부터: 왼쪽 체크리스트)으로 놓을 만큼 넓은지(폭 1200 부터 — 1280 노트북에서도 점검을 보면서 씀, 총괄 2027-01-02). 열람은 점검을 보지 않으므로 늘 두 칸 */
const wide = typeof matchMedia === "function" ? matchMedia("(min-width:1200px)") : null;
let redraw: (() => void) | null = null;
wide?.addEventListener("change", () => redraw?.());
export function threePanes(app: App): boolean { redraw = app.redraw; return !!wide?.matches && can(app, "admission", "editor"); }
/** 세 칸일 때 왼쪽 칸: 오른쪽 [빠진 것 점검] 탭에 있던 것 그대로 */
export const checkPane = (app: App, it: Item, canEdit: boolean, admin: boolean): TemplateResult =>
  html`<div class="ps-chk" ${fitDown()}><div class="card" aria-label="빠진 것 점검"><div class="ch"><h3>빠진 것 점검</h3></div><div class="cb">${aiPane(app, it, "checklist", canEdit, admin)}</div></div></div>`;

const TABS = [["fb", "선생님 의견"], ["help", "AI 의견 받기"], ["checklist", "빠진 것 점검"], ["annot", "문장 표시"]] as const;
/** 다시 보내기 열쇠(항목 128, shared/core/resend) */
const KEYS = sendKeys();
const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;

export function sidePane(app: App, it: Item, canEdit: boolean, admin: boolean): TemplateResult {
  const d = E.data!, n = annots(it).length;
  // 열람(입력 권한 없음): 쓸 수 없는 AI 도움받기·체크리스트 탭은 숨김(입시 둘러보기 117) — 피드백·첨삭은 읽기만
  const viewer = !can(app, "admission", "editor");
  const three = threePanes(app), tabs = viewer ? TABS.filter(([k]) => k === "fb" || k === "annot") : three ? TABS.filter(([k]) => k !== "checklist") : TABS;
  if (viewer && E.tab !== "fb" && E.tab !== "annot") E.tab = "fb";
  const tab = three && E.tab === "checklist" ? "fb" : E.tab; // 좁은 창에서 점검을 보다 넓히면 점검은 왼쪽 칸에 나오므로 오른쪽은 의견(다시 좁히면 보던 탭)
  return html`<div class="ps-side" ${fitDown()}>
    ${d.profile.student_memo.trim()
      ? html`<div class="card" aria-label="학생 메모"><div class="ch"><h3>학생 메모</h3></div><div class="cb ps-read ps-memo">${d.profile.student_memo}</div></div>`
      // 빈 메모는 제목 한 줄만(아래 상자에 높이를 더 준다 — 1707×897, 총괄 12-23)
      : html`<div class="card ps-memo0" aria-label="학생 메모"><div class="ch"><h3>학생 메모 <span class="note">없음</span></h3></div></div>`}
    <div class="card"><div class="cb">
      <div class="seg" role="tablist" aria-label="오른쪽 칸">${tabs.map(([k, l]) => html`<button role="tab" aria-selected=${tab === k ? "true" : "false"} class=${tab === k ? "on" : ""}
        @click=${() => { E.tab = k; app.redraw(); }}>${l}${k === "annot" && n ? ` ${n}` : ""}</button>`)}</div>
      ${tab === "fb" ? fbPane(app, it, canEdit) : tab === "annot" ? annotPane(app, it, canEdit) : aiPane(app, it, tab, canEdit, admin)}
    </div></div>
  </div>`;
}

function fbPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const f = fbOf(it.key);
  // 고칠 수 없으면(열람·끝낸 학생) 입력칸 모양 대신 읽기 글만 — 빈 피드백은 '없음'(입시 둘러보기 117)
  const text = fbText(it.key);
  return html`<p class="note" style="margin:8px 0">학생 화면에 보임</p>
    ${canEdit ? html`<textarea ${grow()} class="ps-ta ps-fb" aria-label="문항별 선생님 의견" .value=${live(text)}
      @input=${(e: Event) => { E.fbs[it.key] = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea>`
      : html`<div class="ps-read" aria-label="문항별 선생님 의견">${text.trim() ? text : html`<span class="note">아직 선생님 의견이 없습니다.</span>`}</div>`}
    ${f ? html`<div class="note">마지막 저장 ${dt(ymdhm(f.updated_at))}${f.by_name ? ` · ${f.by_name}` : ""}</div>` : nothing}`;
}

function aiPane(app: App, it: Item, kind: AiKind, canEdit: boolean, admin: boolean): TemplateResult {
  const d = E.data!, job = E.jobs[`${kind}|${it.key}`];
  // 작업공간 B 지원학교 미정: AI 도움받기·체크리스트는 서버가 막는다(409 target_unset) — 단추를 끄고 까닭을 먼저 알린다
  const undecided = d.target === UNASSIGNED;
  const r = d.ai.find((x) => x.kind === kind && x.school_name === it.school && x.question_label === it.label);
  const what = kind === "help" ? "AI 의견 받기" : "AI로 빠진 것 점검하기";
  const off = blockOf(d.ready && [d.ready[kind]], d.ai_ready); // 잠금 = 서버 판정(AI 키 · 이 종류의 지시문) — ailock.ts
  return html`<p class="note" style="margin:8px 0">${kind === "help" ? "학생에게 안 보임 · " : ""}${aiNeed(limitOf(it.q), kind)}</p>
    <div class="ps-row">
      ${canEdit ? html`<button class="btn sm" ?disabled=${!!job || !!E.busy || !!off || undecided} @click=${() => startAi(app, kind, it)}>${kind === "help" ? "AI 의견 받기" : "AI로 빠진 것 점검하기"}</button>` : nothing}
      ${admin && r ? html`<button class="btn sm" ?disabled=${!!job || !canEdit || ONE.busy} @click=${() => reset(app, kind, it, what)}>결과 삭제</button>` : nothing}
      ${changed(it.key) ? html`<span class="note">저장하지 않은 고친 글로 받습니다.</span>` : nothing}
    </div>
    ${aiWhy(app, off, "AI 키가 아직 없어 쓸 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.")}
    ${job ? html`<div class="callout al-in" role="status">${job.msg} 이 창을 닫아도 계속 만들어집니다.</div>` : nothing}
    ${r ? html`<div class="ps-ai" aria-label=${`${what} 결과`}>${kind === "checklist" ? checklistView(noPicText(r.body), app.ws === "yonsei") : md(noPicText(r.body))}<div class="note">${dt(ymdhm(r.created_at))} 결과</div></div>`
      : job ? nothing : html`<div class="empty">아직 받은 결과가 없습니다.</div>`}`;
}
/** 한 번에 하는 삭제(AI 결과 초기화·첨삭 삭제): 응답·다시 읽기 동안 다시 누르지 못하게(?disabled=${ONE.busy}) */
const ONE = busyFlag();
async function reset(app: App, kind: AiKind, it: Item, what: string): Promise<void> {
  if (ONE.busy || !(await ask(`${what} 결과 삭제`, `이 문항의 ${what} 결과를 모두 삭제할까요?`, "삭제"))) return;
  // 지우기 직전에 다시 받아, 그사이 새 결과가 나왔으면 지우지 않고 보인다(모두 지우는 일이라 못 본 결과도 지워졌음 — 저장 걷기 12-24)
  const newest = () => E.data?.ai.find((x) => x.kind === kind && x.school_name === it.school && x.question_label === it.label)?.id;
  try { await ONE.run(() => app.redraw(), async () => {
    const tid = E.tid, was = newest();
    await load(app, tid);
    if (E.tid !== tid || E.err) { if (E.err) toast(E.err, "bad"); return; }
    if (newest() !== was) { toast(`그사이 ${what} 결과가 바뀌어 삭제하지 않았습니다. 지금 결과를 확인한 뒤 다시 눌러 주세요.`, "bad"); return; }
    await api("admEssayAiReset", { track_id: E.tid, kind, school: it.school, label: it.label, last_id: was }); toast("삭제했습니다.", "ok"); await load(app, E.tid); }); } catch (e) { toast(errMsg(e), "bad"); if (e instanceof ApiError && e.code === "conflict") await load(app, E.tid); }
}


/** 이 문항의 첨삭 + 저장 글에서 찾은 위치(공용 annot_layout.ts = 원본 annot.js layout: 앞에서부터, 겹치면 앞 것만 칠함, 못 찾으면 '원문 수정됨') */
const annots = (it: Item) => E.data!.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label);

function annotPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const full = toSave(it), L = layoutAnnots(full, annots(it)), sel = E.sel?.key === it.key ? E.sel : null;
  // 미리 보기: 칠한 곳은 색, 세부 문항 나눔은 빈 줄
  const view = annotMarks(full, L.shown, SPLIT);
  return html`<p class="note" style="margin:8px 0">${canEdit ? "문장을 끌어 고르면 색·메모 · 칠한 곳에 커서를 두면 메모" : "칠한 곳에 커서를 두면 메모"}</p>
    ${canEdit ? html`<div class="ps-row">${sel ? html`<span class="ps-q">“${sel.quote.length > 30 ? sel.quote.slice(0, 30) + "…" : sel.quote}”</span>
      <button class="btn sm" @click=${() => edit(app, it, null)}>색·메모 달기</button>` : html`<span class="note">고른 문장이 없습니다.</span>`}</div>` : nothing}
    <div class="ps-read ps-prev" aria-label="첨삭 미리 보기">${full.trim() ? view : html`<span class="note">글이 없습니다.</span>`}</div>
    ${L.ordered.length ? html`<ol class="ps-alist">${L.ordered.map((x) => html`<li>
      <span class=${`ps-no ${x.a.color}`} aria-label=${COLOR_KO[x.a.color]}>${x.no}</span>${x.s >= 0 && !x.overlap
        ? html`<button class="ps-qbtn qline" title="쓰는 칸에서 이 문장 보기" @click=${() => annotGoTo(document.querySelector(".ps-main") ?? document, x)}>${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</button>`
        : html`<span class="ps-q">${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</span>`}
      ${x.s < 0 ? html`<span class="chip warn">학생이 글을 고침 · 자리 확인</span>` : x.overlap ? html`<span class="chip">다른 표시와 겹침</span>` : nothing}
      <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div>
      ${canEdit ? html`<div><button class="btn sm" @click=${() => edit(app, it, x.a)}>고치기</button> <button class="btn sm bad" ?disabled=${ONE.busy} @click=${() => del(app, x.a)}>삭제</button></div>` : nothing}
    </li>`)}</ol>` : html`<div class="empty">이 문항에는 아직 첨삭이 없습니다.</div>`}`;
}

/** 색·메모 창(새로 달기 a = null, 고치기 a = 그 첨삭). 고친 글을 저장하지 않았으면 먼저 함께 저장할지 묻는다(원본과 같음) */
async function edit(app: App, it: Item, a: Annot | null): Promise<void> {
  const sel = E.sel, tid = E.tid, { id: sid } = E.data!.student, who = label(E.data!.student);
  if (!a && !sel) return;
  if (!a && changed(it.key) && await ask("고친 자소서도 함께 저장할까요?", "[저장] 고친 글을 먼저 저장한 뒤 색을 답니다. [취소] 색만 답니다(고친 부분의 색은 글을 저장해야 학생에게 보입니다).", "저장")) {
    await save(app);
    // 저장을 기다리는 사이 다른 학생 · 다른 화면으로 옮김: 여기서 창을 열면 이 학생의 문장이 옮긴 학생에게 달린다(틀303)
    const at = parseRoute().parts;
    if (!openIs(tid) || !at.includes(sid) || !at.includes(String(tid))) { toast(`${who} 학생의 첨삭은 달지 않았습니다. 그 학생의 자소서를 열어 다시 달아 주세요.`, "warn", { away: true }); return; }
    if (changed(it.key)) return;
  }
  let color: Annot["color"] = a?.color ?? "red", memo = a?.memo ?? "";
  const quote = a?.quote ?? sel!.quote;
  const keys = lostKeys(KEYS); // 답을 못 받고 색 · 메모를 고쳐 다시 달아도 첨삭이 둘이 되지 않게
  const sv = { busy: false }; // 저장 응답을 기다리는 동안(닫거나 옮기면 '저장은 끝까지 됩니다' — leave) 저장 단추를 막음
  // 그사이 다른 선생님이 고쳤거나 지웠으면(409·404) 창 안에 까닭 + [새로 불러오기], 쓴 메모는 그대로(예상질문 답 첨삭 iqannot.ts 와 같은 알림)
  let err = "", stale = false, kept = false, base = a?.base_at; // base = 창을 연 때의 판 — 저장 중에 닫고 다시 연 창이 늦게 온 답의 새 판으로 옛 메모를 보내지 않게(틀443)
  openDialog(a ? "첨삭 고치기" : "첨삭 달기", (close, redraw) => html`<div class="db">
    <div class="ps-q" style="margin-bottom:8px">“${quote.length > 80 ? quote.slice(0, 80) + "…" : quote}”</div>
    <div class="seg" role="radiogroup" aria-label="색">${(["red", "green", "blue"] as const).map((c) => html`<button role="radio" aria-checked=${color === c ? "true" : "false"}
      class=${color === c ? "on" : ""} @click=${() => { color = c; redraw(); }}><span class=${`ps-no ${c}`}></span> ${COLOR_KO[c]}</button>`)}</div>
    <label class="note" for="ps-annot-memo">메모(2,000자까지)</label>
    <textarea ${grow()} id="ps-annot-memo" class="ps-ta" data-max="2000" .value=${memo} @input=${(e: Event) => { memo = (e.target as HTMLTextAreaElement).value; }}></textarea>
    ${err ? html`<div class="callout al-in" role="alert" style="margin-top:8px">${err}
      ${stale ? html`<div style="margin-top:6px"><button class="btn sm" @click=${async () => { close(); E.sel = null; await load(app, E.tid); }}>다시 불러오기</button></div>` : nothing}</div>` : nothing}${moreNote(kept)}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${sv.busy || stale} @click=${async () => {
      const more = typedMore(() => [color, memo]);
      sv.busy = true; err = ""; kept = false; redraw();
      const nb = a ? null : { track_id: tid, school: it.school, label: it.label, quote, occurrence: sel!.occurrence, color, memo };
      try {
        let id = a?.id;
        // 고치기는 색·메모만 보낸다. 새 첨삭 몸통(고른 문장 자리 sel)은 달기일 때만 만든다 — 문장을 고르지 않은 채 [수정]을 누르면 sel 이 없다(걸음 시험에서 찾은 오류)
        if (a) { const sent = { color, memo }, r = await api<{ base_at: string }>("admAnnotSave", { track_id: tid, id: a.id, base_at: base, ...sent }); Object.assign(a, sent, { base_at: r.base_at }); base = r.base_at; } // 목록이 새로 오기 전에 바로 다시 열어도 방금 저장한 값으로(119번과 같은 꼴)
        else {
          id = (await api<{ id: number }>("admAnnotSave", { ...nb, ...keys.of(nb) })).id; // 새 첨삭은 다시 보내기 열쇠(항목 128)
          keys.done(nb);
        }
        kept = more();
        if (!kept) close();
        toast(a ? "첨삭을 고쳤습니다." : "첨삭을 달았습니다.", "ok");
        if (!openIs(tid)) return; // 그사이 다른 학생을 엶: 그 학생이 고른 문장 · 글은 그대로
        E.sel = null; await load(app, tid);
        if (kept) { a = E.data?.annotations.find((x) => x.id === id) ?? a; base = a?.base_at; } // 더 쓴 메모는 방금 저장한 첨삭을 고치는 것으로 이어 저장
      } catch (e) {
        if (nb) keys.lost(nb, refused(e));
        const st = (e as { status?: number }).status;
        if (st === 409 || st === 404) { err = errMsg(e); stale = true; } else toast(errMsg(e), "bad");
      } finally { sv.busy = false; redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}
async function del(app: App, a: Annot): Promise<void> {
  if (ONE.busy || !(await ask("첨삭 삭제", "이 첨삭(색·메모)을 삭제할까요? 학생 글은 바뀌지 않습니다.", "삭제"))) return;
  try { await ONE.run(() => app.redraw(), async () => { await api("admAnnotDelete", { track_id: E.tid, id: a.id, base_at: a.base_at }); toast("첨삭을 삭제했습니다.", "ok"); await load(app, E.tid); }); } catch (e) {
    toast(errMsg(e), "bad");
    const st = (e as { status?: number }).status;
    if (st === 409 || st === 404) await load(app, E.tid); // 그사이 고쳐졌거나 지워졌으면 최신 첨삭을 보임
  }
}
