// 학생 링크 화면 › 자기소개서 쓰는 창(6-11) — 원본(과학고 사이트 eb11e38) #modal-ps-editor 의 학생 보기를 한 화면으로.
//   위: '<이름> 학생의 자기소개서 편집 및 피드백' · 지원 학교 · 최종 제출 배지 · [선생님 잠금] 안내와 메모 · [최종 제출 완료] 안내
//   쓰는 칸: 문항 고르기((구) 문항 포함) · 문항 내용 · 과거 버전(· 선생님 저장 · (최신)) · 글(세부 문항이면 칸마다) · 글자 수 · [저장하기] [모든 문항을 최종본으로 제출하기]
//   오른쪽: 학생 메모(쓰기·[메모 저장], 기준일) · [선생님 피드백(읽기만) | 항목별 체크리스트(읽기만, 기준일) | 첨삭 메모(읽기만)]
//   학생은 AI 를 부르지 않는다(원본: 체크리스트 만들기 단추 숨김·AI 도움받기 탭 막힘). 잠금·최종 제출이면 칸이 읽기 전용, 단추가 숨는다(서버도 거부).
import { html, nothing, type TemplateResult } from "lit-html";
import { ask, openDialog, ymdhm } from "../../shared/ui/ui";
import { checklistView } from "./checklist";
import { redraw } from "./studentpage";
import { blank, canWrite, changed, closePage, count, cur, type Item, items, limitOf, name, P, type Resp, save, saved, saveMemo, SPLIT, splitParts, submit, text, toSave } from "./stuessay";
import { grow } from "../../shared/ui/textbox";

const COLOR_KO = { red: "빨강", green: "초록", blue: "파랑" } as const;
const k2 = (s: string, l: string) => `${s}|${l}`;
const yymmdd = (v: string) => ymdhm(v).replace(/^\d{2}(\d{2})/, "$1");

export function editPage(d: Resp): TemplateResult {
  const it = cur(), w = canWrite(), p = d.profile;
  return html`<div class="stu-ed">
    <div class="ps-top"><button class="btn sm" @click=${() => closePage()}>← 닫기</button><span class="sp"></span>
      ${w ? html`<button class="btn sm pri" ?disabled=${!!P.busy} @click=${() => save()}>${P.busy === "save" ? "저장 중…" : "저장하기"}</button>` : nothing}</div>
    <h1 class="stu-h">${d.student.name} 학생의 자기소개서 편집 및 피드백</h1>
    <div class="ps-row"><span>지원 학교: <b>${d.target || "미정"}</b></span>${p.essay_status === "최종제출" ? html`<span class="chip ok">🔒 최종 제출 완료</span>` : nothing}</div>
    ${p.locked ? html`<div class="callout al-in" role="alert"><b>[선생님 잠금]</b> 선생님이 자기소개서를 잠갔습니다. 지금은 수정·저장·최종제출을 할 수 없고 읽기만 할 수 있습니다.
      ${p.lock_note ? html`<div style="white-space:pre-wrap;margin-top:4px">선생님 메모: ${p.lock_note}</div>` : nothing}</div>` : nothing}
    ${p.essay_status === "최종제출" ? html`<div class="callout al-in" role="alert"><b>[최종 제출 완료]</b> 본 자기소개서는 최종 제출되었습니다. 더 이상 수정할 수 없으며 저장하기 버튼이 숨김 처리되었습니다. 수정하려면 담당 선생님께 반려(잠금 해제)를 요청하십시오.</div>` : nothing}
    ${it ? html`<div class="ps-grid">${writePane(d, it, w)}${side(d, it)}</div>
      ${w ? html`<div class="stu-submit"><button class="btn pri" ?disabled=${!!P.busy} @click=${() => submit()}>${P.busy === "submit" ? "제출 중…" : "모든 문항을 최종본으로 제출하기"}</button>
        <span class="note">제출하면 더 이상 고칠 수 없습니다.</span></div>` : nothing}`
      : html`<div class="card"><div class="empty">${d.target ? "지원학교의 자소서 문항이 아직 없습니다. 선생님께 말씀해 주세요." : "지원학교가 아직 정해지지 않았습니다. 선생님께 말씀해 주세요."}</div></div>`}
  </div>`;
}

function writePane(d: Resp, it: Item, w: boolean): TemplateResult {
  const q = it.q, t = text(it.key), lim = limitOf(q), parts = q?.details.length ? splitParts(t, q.details.length) : null;
  const set = (v: string) => { P.texts[it.key] = v; redraw(); };
  return html`<div class="card ps-main" aria-label="자소서 쓰는 칸"><div class="cb">
    <div class="ps-row">
      <select class="sel" aria-label="문항" .value=${it.key} @change=${(e: Event) => { P.key = (e.target as HTMLSelectElement).value; redraw(); }}>
        ${items().map((i) => html`<option value=${i.key} ?selected=${i.key === it.key}>${name(i)}${changed(i.key) ? " (고침)" : ""}</option>`)}</select>
      ${history(d, it, w)}
    </div>
    ${q?.content ? html`<div class="ps-prompt">${q.content}</div>` : it.old ? html`<div class="ps-prompt note">지금 지원학교가 아닌 학교(${it.school})에 썼던 글입니다.</div>` : nothing}
    ${parts ? q!.details.map((dt, i) => html`<div class="ps-part"><div class="ps-ph"><b>${dt.title || `세부 항목 ${i + 1}`}</b><span class="sp"></span>${counter(count(parts[i]), Number(dt.limit) || 0)}</div>
        <textarea ${grow()} class="ps-ta" aria-label=${dt.title || `세부 항목 ${i + 1}`} ?readonly=${!w} .value=${parts[i]}
          @input=${(e: Event) => { const a = [...parts]; a[i] = (e.target as HTMLTextAreaElement).value; set(a.join(SPLIT)); }}></textarea></div>`)
      : html`<textarea ${grow()} class="ps-ta" aria-label="자소서 글" ?readonly=${!w} .value=${t} @input=${(e: Event) => set((e.target as HTMLTextAreaElement).value)}></textarea>`}
    <div class="ps-row" style="margin-top:6px">${counter(count(t), lim, true)}<span class="note">${d.conf?.includeSpaces === false ? "띄어쓰기 빼고 셉니다" : "띄어쓰기 포함"}</span><span class="sp"></span>
      ${changed(it.key) && blank(t) && !blank(saved(it.key)) ? html`<span class="chip warn">빈 칸으로 수정됨 (저장 불가)</span>` : changed(it.key) ? html`<span class="chip info">저장 안 됨</span>` : nothing}</div>
  </div></div>`;
}
const counter = (n: number, lim: number, total = false) => html`<span class=${lim && n > lim ? "ps-cnt over" : "ps-cnt"}>${total ? "전체 " : ""}${n.toLocaleString()}자${lim ? ` / ${lim.toLocaleString()}자` : ""}</span>`;

/** 과거 버전(원본 '타임머신'): 최신부터, 같은 글은 한 번. 고르면 확인 뒤 칸을 그 글로(저장해야 최신본). 읽기만일 때는 글을 보여 준다 */
function history(d: Resp, it: Item, w: boolean): TemplateResult {
  const rows = d.rows.filter((r) => r.content !== null && r.question_label === it.label && (r.school_name === it.school || (!r.school_name && it.school === d.target))).reverse();
  const list: typeof rows = [];
  for (const r of rows) if (r.content !== list.at(-1)?.content) list.push(r);
  if (!list.length) return html`<span class="note">저장한 글이 아직 없습니다.</span>`;
  return html`<select class="sel" aria-label="과거 버전" @change=${async (e: Event) => {
    const sel = e.target as HTMLSelectElement, r = list.find((x) => String(x.id) === sel.value);
    sel.value = "";
    if (!r) return;
    if (!w) { openDialog(`과거 버전 — ${ymdhm(r.saved_at)}`, () => html`<div class="db"><div class="ps-read">${(r.content ?? "").split(SPLIT).join("\n\n")}</div></div>`); return; }
    if (await ask("과거 버전 불러오기", `${ymdhm(r.saved_at)} 에 저장한 글로 칸을 바꾸시겠습니까? [저장하기]를 눌러야 최신본이 됩니다.`, "불러오기")) { P.texts[it.key] = r.content ?? ""; redraw(); }
  }}><option value="">과거 버전 ${list.length}개</option>
    ${list.map((r, i) => html`<option value=${String(r.id)}>${ymdhm(r.saved_at)}${r.writer === "선생님" ? " · 선생님 저장" : ""}${i === 0 ? " (최신)" : ""}</option>`)}</select>`;
}

function side(d: Resp, it: Item): TemplateResult {
  const memo = P.memo ?? d.profile.student_memo, an = d.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label);
  const tabs = [["fb", "선생님 피드백"], ["check", "체크리스트"], ["annot", `첨삭 메모${an.length ? ` ${an.length}` : ""}`]] as const;
  return html`<div class="ps-side">
    <div class="card" aria-label="학생 메모"><div class="ch"><h3>학생 메모 <span class="note">(기준일: ${d.profile.memo_at ? yymmdd(d.profile.memo_at) : "-"})</span></h3></div>
      <div class="cb"><textarea ${grow()} class="ps-ta" maxlength="5000" aria-label="학생 메모 글" placeholder="메모를 입력하세요…" .value=${memo}
        @input=${(e: Event) => { P.memo = (e.target as HTMLTextAreaElement).value; redraw(); }}></textarea>
        <div class="ps-row" style="margin:6px 0 0"><span class="sp"></span><button class="btn sm" ?disabled=${!!P.busy || P.memo === null || P.memo === d.profile.student_memo} @click=${() => saveMemo()}>${P.busy === "memo" ? "저장 중…" : "메모 저장"}</button></div></div></div>
    <div class="card"><div class="cb">
      <div class="seg" role="tablist" aria-label="오른쪽 칸">${tabs.map(([k, l]) => html`<button role="tab" aria-selected=${P.side === k ? "true" : "false"} class=${P.side === k ? "on" : ""} @click=${() => { P.side = k; redraw(); }}>${l}</button>`)}</div>
      ${P.side === "fb" ? feedback(d, it) : P.side === "check" ? checklist(d, it) : annots(it, an)}
    </div></div>
  </div>`;
}

function feedback(d: Resp, it: Item): TemplateResult {
  const f = d.feedback.find((x) => k2(x.school_name, x.question_label) === it.key);
  return f ? html`<div class="ps-read stu-fb" aria-label="문항별 선생님 피드백">${f.feedback}</div><div class="note">${ymdhm(f.updated_at)} 저장</div>`
    : html`<div class="empty stu-lockbox">🔒 선생님 문항별 피드백 조회 전용 영역입니다. 학생은 수정할 수 없습니다.</div>`;
}
function checklist(d: Resp, it: Item): TemplateResult {
  const c = d.checklist.find((x) => k2(x.school_name, x.question_label) === it.key);
  return html`<h4 class="stu-h4">항목별 체크리스트 확인하기${c ? html` <span class="note">(기준일: ${yymmdd(c.created_at)})</span>` : nothing}</h4>
    ${c ? html`<div class="ps-ai" aria-label="항목별 체크리스트 결과">${checklistView(c.body)}</div>`
      : html`<div class="empty stu-lockbox">🚫 기재하면 절대 안되는 사항이나 질문의 핵심요점과 어울리지 않는지 등을 체크합니다.<br><br>📝 적어도 자소서 초안이 입력되어야만, 선생님들이 확인하여 작성할 수 있습니다.</div>`}`;
}

/** 첨삭(원본 annot.js 학생 보기 = 보기만): 저장 글에 색을 칠한 미리 보기 + 목록(번호·색·문장·메모) */
function annots(it: Item, an: Resp["annotations"]): TemplateResult {
  const full = toSave(it);
  const nth = (q: string, n: number) => { let i = -1; for (let k = 0; k <= n; k++) { i = full.indexOf(q, i + 1); if (i < 0) return -1; } return i; };
  const xs = an.map((a) => { const s = nth(a.quote, a.occurrence); return { a, s, e: s >= 0 ? s + a.quote.length : -1, no: 0 }; });
  const found = xs.filter((x) => x.s >= 0).sort((x, y) => x.s - y.s || y.e - x.e), lost = xs.filter((x) => x.s < 0);
  [...found, ...lost].forEach((x, i) => { x.no = i + 1; });
  const parts: (string | TemplateResult)[] = [];
  let at = 0;
  for (const x of found) { if (x.s < at) continue; parts.push(full.slice(at, x.s)); parts.push(html`<mark class=${`ps-mk ${x.a.color}`} title=${x.a.memo}><sup>${x.no}</sup>${full.slice(x.s, x.e)}</mark>`); at = x.e; }
  parts.push(full.slice(at));
  if (!an.length) return html`<div class="empty">이 문항에는 아직 첨삭이 없습니다.</div>`;
  return html`<p class="note" style="margin:8px 0">선생님이 단 색과 메모입니다. 색은 표시일 뿐 글자와 글자 수는 바뀌지 않습니다.</p>
    <div class="ps-read ps-prev" aria-label="첨삭 미리 보기">${parts.map((p) => (typeof p === "string" ? p.split(SPLIT).join("\n\n") : p))}</div>
    <ol class="ps-alist">${[...found, ...lost].map((x) => html`<li><span class=${`ps-no ${x.a.color}`} aria-label=${COLOR_KO[x.a.color]}>${x.no}</span>
      <span class="ps-q">${x.a.quote.length > 120 ? x.a.quote.slice(0, 120) + "…" : x.a.quote}</span>${x.s < 0 ? html`<span class="chip warn">원문 수정됨</span>` : nothing}
      <div class="ps-am">${x.a.memo || html`<span class="note">(메모 없음)</span>`}</div></li>`)}</ol>`;
}
