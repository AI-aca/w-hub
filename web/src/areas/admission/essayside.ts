// 입시 › 자소서 편집창 오른쪽: 학생 메모(학생만 씀 — 여기서는 읽기만) · [피드백 | AI 도움받기 | 체크리스트 | 첨삭]. 6-9.
//   원본(과학고 사이트 eb11e38): 오른쪽 칸(학생 메모·문항별 선생님 피드백·AI 도움받기(학생 비공개)) + 왼쪽 칸(체크리스트) + annot.js(첨삭 색·메모).
//   AI 결과 글(마크다운 모양)은 글자 그대로 넣지 않고 제목·목록·굵게만 화면 조각으로 바꿔 그린다(HTML 을 넣지 않음).
//   첨삭은 학생 글에 색을 칠한 미리 보기(아래)와 목록으로 보인다(원본은 쓰는 칸 위에 겹쳐 칠함 — 52번 4-9 일부러 다름).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { ask, errMsg, openDialog, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { type AiKind, type Annot, changed, E, fbOf, fbText, type Item, load, save, startAi, SPLIT, toSave } from "./essaystate";

const TABS = [["fb", "피드백"], ["help", "AI 도움받기"], ["checklist", "체크리스트"], ["annot", "첨삭"]] as const;
const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;

export function sidePane(app: App, it: Item, canEdit: boolean, admin: boolean): TemplateResult {
  const d = E.data!, n = annots(it).length;
  return html`<div class="ps-side">
    <div class="card" aria-label="학생 메모"><div class="ch"><h3>학생 메모</h3><span class="note">학생이 쓰는 칸입니다(선생님은 읽기만).</span></div>
      <div class="cb ps-read ps-memo">${d.profile.student_memo || html`<span class="note">없음</span>`}</div></div>
    <div class="card"><div class="cb">
      <div class="seg" role="tablist" aria-label="오른쪽 칸">${TABS.map(([k, l]) => html`<button role="tab" aria-selected=${E.tab === k ? "true" : "false"} class=${E.tab === k ? "on" : ""}
        @click=${() => { E.tab = k; app.redraw(); }}>${l}${k === "annot" && n ? ` ${n}` : ""}</button>`)}</div>
      ${E.tab === "fb" ? fbPane(app, it, canEdit) : E.tab === "annot" ? annotPane(app, it, canEdit) : aiPane(app, it, E.tab, canEdit, admin)}
    </div></div>
  </div>`;
}

function fbPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const f = fbOf(it.key);
  return html`<p class="note" style="margin:8px 0">이 문항에 대한 선생님 피드백입니다. 학생 화면에 보입니다. [저장하기]를 눌러야 저장됩니다(비우기도 됩니다).</p>
    <textarea class="ps-ta" rows="10" aria-label="문항별 선생님 피드백" ?readonly=${!canEdit} .value=${fbText(it.key)}
      @input=${(e: Event) => { E.fbs[it.key] = (e.target as HTMLTextAreaElement).value; app.redraw(); }}></textarea>
    ${f ? html`<div class="note">마지막 저장 ${ymdhm(f.updated_at)}${f.by_name ? ` · ${f.by_name}` : ""}</div>` : nothing}`;
}

function aiPane(app: App, it: Item, kind: AiKind, canEdit: boolean, admin: boolean): TemplateResult {
  const d = E.data!, job = E.jobs[`${kind}|${it.key}`];
  const r = d.ai.find((x) => x.kind === kind && x.school_name === it.school && x.question_label === it.label);
  const what = kind === "help" ? "AI 도움받기" : "항목별 체크리스트";
  return html`<p class="note" style="margin:8px 0">${kind === "help" ? "지금 칸의 글을 AI 가 읽고 고칠 점을 알려 줍니다. 학생에게는 보이지 않습니다."
      : "지금 칸의 글이 문항의 세부 요구조건을 지켰는지 AI 가 확인합니다."} 문항 제한 글자 수의 60% 이상 써야 받을 수 있습니다. 학생 이름은 AI 에 보내지 않습니다.</p>
    <div class="ps-row">
      ${canEdit ? html`<button class="btn sm pri" ?disabled=${!!job || !!E.busy || !d.ai_ready} @click=${() => startAi(app, kind, it)}>${kind === "help" ? "AI 도움받기" : "체크리스트 확인"}</button>` : nothing}
      ${admin && r ? html`<button class="btn sm" ?disabled=${!!job} @click=${() => reset(app, kind, it, what)}>초기화</button>` : nothing}
      ${changed(it.key) ? html`<span class="note">저장하지 않은 고친 글로 받습니다.</span>` : nothing}
    </div>
    ${d.ai_ready ? nothing : html`<div class="note">AI 키가 아직 없어 쓸 수 없습니다. 원장님이 관리 › 설정에서 넣으면 쓸 수 있습니다.</div>`}
    ${job ? html`<div class="callout al-in" role="status">${job.msg} 이 창을 닫아도 계속 만들어집니다.</div>` : nothing}
    ${r ? html`<div class="ps-ai" aria-label=${`${what} 결과`}>${md(r.body)}<div class="note">${ymdhm(r.created_at)} 결과</div></div>`
      : job ? nothing : html`<div class="empty">아직 받은 결과가 없습니다.</div>`}`;
}
async function reset(app: App, kind: AiKind, it: Item, what: string): Promise<void> {
  if (!(await ask(`${what} 초기화`, `이 문항의 ${what} 결과를 모두 삭제할까요?`, "삭제"))) return;
  try { await api("admEssayAiReset", { track_id: E.tid, kind, school: it.school, label: it.label }); toast("삭제했습니다.", "ok"); await load(app, E.tid); } catch (e) { toast(errMsg(e), "bad"); }
}

/** AI 결과 글 → 화면 조각: '#' 제목, '-'·'*'·'1.' 목록, '**굵게**', 빈 줄 = 문단 나눔. 그 밖은 글 그대로 */
export function md(src: string): TemplateResult {
  const out: TemplateResult[] = [];
  let list: TemplateResult[] = [];
  const flush = () => { if (list.length) { out.push(html`<ul>${list}</ul>`); list = []; } };
  for (const line of src.replace(/\r/g, "").split("\n")) {
    const h = /^\s*#{1,6}\s+(.*)$/.exec(line), li = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) { list.push(html`<li>${inline(li[1])}</li>`); continue; }
    flush();
    if (h) out.push(html`<h4>${inline(h[1])}</h4>`);
    else if (line.trim()) out.push(html`<p>${inline(line)}</p>`);
  }
  flush();
  return html`${out}`;
}
const inline = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? html`<b>${p}</b>` : p));

/** 이 문항의 첨삭 + 저장 글에서 찾은 위치(원본 annot.js layout: 앞에서부터, 겹치면 앞 것만 칠함, 못 찾으면 '원문 수정됨') */
const annots = (it: Item) => E.data!.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label);
function layout(it: Item, full: string) {
  const nth = (q: string, n: number) => { let i = -1; for (let k = 0; k <= n; k++) { i = full.indexOf(q, i + 1); if (i < 0) return -1; } return i; };
  const xs = annots(it).map((a) => { const s = nth(a.quote, a.occurrence); return { a, s, e: s >= 0 ? s + a.quote.length : -1, overlap: false, no: 0 }; });
  const found = xs.filter((x) => x.s >= 0).sort((x, y) => x.s - y.s || y.e - x.e), lost = xs.filter((x) => x.s < 0);
  const shown: typeof xs = [];
  let end = -1;
  for (const x of found) { x.overlap = x.s < end; if (!x.overlap) { shown.push(x); end = x.e; } }
  const ordered = [...found, ...lost];
  ordered.forEach((x, i) => { x.no = i + 1; });
  return { shown, ordered };
}

function annotPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const full = toSave(it), L = layout(it, full), sel = E.sel?.key === it.key ? E.sel : null;
  // 미리 보기: 칠한 곳은 색, 세부 문항 나눔은 빈 줄
  const parts: (string | TemplateResult)[] = [];
  let at = 0;
  for (const x of L.shown) {
    parts.push(full.slice(at, x.s));
    parts.push(html`<mark class=${`ps-mk ${x.a.color}`} title=${x.a.memo}><sup>${x.no}</sup>${full.slice(x.s, x.e)}</mark>`);
    at = x.e;
  }
  parts.push(full.slice(at));
  const view = parts.map((p) => (typeof p === "string" ? p.split(SPLIT).join("\n\n") : p));
  return html`<p class="note" style="margin:8px 0">${canEdit ? "왼쪽 쓰는 칸에서 문장을 끌어 고른 뒤 [색·메모 달기]를 누르세요. 학생 글은 바뀌지 않습니다." : "선생님이 단 색과 메모입니다."}</p>
    ${canEdit ? html`<div class="ps-row">${sel ? html`<span class="ps-q">“${sel.quote.length > 30 ? sel.quote.slice(0, 30) + "…" : sel.quote}”</span>
      <button class="btn sm pri" @click=${() => edit(app, it, null)}>색·메모 달기</button>` : html`<span class="note">고른 문장이 없습니다.</span>`}</div>` : nothing}
    <div class="ps-read ps-prev" aria-label="첨삭 미리 보기">${full.trim() ? view : html`<span class="note">글이 없습니다.</span>`}</div>
    ${L.ordered.length ? html`<ol class="ps-alist">${L.ordered.map((x) => html`<li>
      <span class=${`ps-no ${x.a.color}`}>${x.no}</span><span class="ps-q">${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</span>
      ${x.s < 0 ? html`<span class="chip warn">원문 수정됨</span>` : x.overlap ? html`<span class="chip">겹침</span>` : nothing}
      <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div>
      ${canEdit ? html`<div><button class="btn sm" @click=${() => edit(app, it, x.a)}>수정</button> <button class="btn sm" @click=${() => del(app, x.a)}>삭제</button></div>` : nothing}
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
  openDialog(a ? "첨삭 고치기" : "첨삭 달기", (close, redraw) => html`<div class="db">
    <div class="ps-q" style="margin-bottom:8px">“${quote.length > 80 ? quote.slice(0, 80) + "…" : quote}”</div>
    <div class="seg" role="radiogroup" aria-label="색">${(["red", "green", "blue"] as const).map((c) => html`<button role="radio" aria-checked=${color === c ? "true" : "false"}
      class=${color === c ? "on" : ""} @click=${() => { color = c; redraw(); }}><span class=${`ps-no ${c}`}></span> ${COLOR_KO[c]}</button>`)}</div>
    <label class="note" for="ps-annot-memo">메모(2,000자까지)</label>
    <textarea id="ps-annot-memo" class="ps-ta" rows="4" maxlength="2000" .value=${memo} @input=${(e: Event) => { memo = (e.target as HTMLTextAreaElement).value; }}></textarea></div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" @click=${async () => {
      try {
        await api("admAnnotSave", a ? { track_id: E.tid, id: a.id, color, memo } : { track_id: E.tid, school: it.school, label: it.label, quote, occurrence: sel!.occurrence, color, memo });
        close(); toast(a ? "첨삭을 고쳤습니다." : "첨삭을 달았습니다.", "ok"); E.sel = null; await load(app, E.tid);
      } catch (e) { toast(errMsg(e), "bad"); }
    }}>저장</button></div>`);
}
async function del(app: App, a: Annot): Promise<void> {
  if (!(await ask("첨삭 삭제", "이 첨삭(색·메모)을 삭제할까요? 학생 글은 바뀌지 않습니다.", "삭제"))) return;
  try { await api("admAnnotDelete", { track_id: E.tid, id: a.id }); toast("첨삭을 삭제했습니다.", "ok"); await load(app, E.tid); } catch (e) { toast(errMsg(e), "bad"); }
}
