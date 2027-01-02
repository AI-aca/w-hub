// 학생 링크 화면 › 자소서 쓰는 창(6-11) — 원본(과학고 사이트 eb11e38) #modal-ps-editor 의 학생 보기를 한 화면으로.
//   위: '자소서 쓰기'(이름은 화면 맨 위 한 줄) · 지원 학교(학교가 둘이면 학교 탭이 이름을 보여 줄을 두지 않음 — 같은 정보 두 번) · 최종 제출 배지 · [선생님 잠금] 안내와 메모 · [최종 제출 완료] 안내
//   쓰는 칸: 문항 고르기((구) 문항 포함) · 문항 내용 · 과거 버전(· 선생님 저장 · (최신)) · 글(세부 문항이면 칸마다) · 글자 수 · [저장하기] [모든 문항을 최종본으로 제출하기]
//   오른쪽: 학생 메모(쓰기·[메모 저장], 기준일) · [선생님 피드백(읽기만) | 항목별 체크리스트(읽기만, 기준일) | 첨삭 메모(읽기만)]
//   학생은 AI 를 부르지 않는다(원본: 체크리스트 만들기 단추 숨김·AI 도움받기 탭 막힘). 잠금·최종 제출이면 칸이 읽기 전용, 단추가 숨는다(서버도 거부).
import { html, nothing, type TemplateResult } from "lit-html";
import { ask, dt, nw, openDialog, ymdhm } from "../../shared/ui/ui";
import { checklistView } from "./checklist";
import { noPicText } from "./nopic";
import { redraw, ST } from "./studentpage";
import { blank, canWrite, changed, closePage, count, cur, curSchool, dirty, isFinal, type Item, items, left, limitOf, name, P, pickSchool, type Resp, save, saved, saveMemo, schools, SPLIT, splitParts, submit, text, toSave } from "./stuessay";
import { KIND_KO, schoolTabs } from "./essayschools";
import { grow } from "../../shared/ui/textbox";
import { fitDown } from "../../shared/ui/fit";
import { saveState } from "../../shared/ui/save_state";
import { live } from "lit-html/directives/live.js";
import { keyed } from "lit-html/directives/keyed.js"; // 문항 목록이 바뀌면 고르기 칸을 새로 그림(안 그러면 고른 문항 이름이 빈칸으로 보임)
import { annotRead, layoutAnnots, segsOf } from "./annot_layout";
import { annotField, annotGoTo, annotSync } from "./annot_field";
import { UNASSIGNED } from "./fowords";
import { leftBox } from "./essayleft";

const k2 = (s: string, l: string) => `${s}|${l}`;
const when = (v: string) => nw(ymdhm(v)); // 날짜+시각은 다른 곳과 같은 글(2026-12-20 (일) 23:42), 통째로 한 줄(화면_기준 4-3)

export function editPage(d: Resp): TemplateResult {
  // 최종 제출은 학교마다(항목 116): 지금 보는 학교가 제출됐으면 그 학교만 읽기만. 다른 학교에 저장 안 한 글이 있으면 [저장하기]는 남긴다
  const it = cur(), w = canWrite(), p = d.profile, two = schools().length > 1, fin = isFinal(curSchool()?.name), sname = curSchool()?.name ?? "";
  return html`<div class="stu-ed">
    <div class="ps-top"><button class="btn sm" @click=${() => closePage()}>← 닫기</button><span class="sp"></span>
      ${saveState(P.st === "saved" && dirty() ? "" : P.st, { detail: P.stMsg, retry: P.st === "failed" && w ? () => void save() : undefined })}
      ${w || (!p.locked && dirty()) ? html`<button class="btn pri" ?disabled=${!!P.busy} @click=${() => save()}>${P.busy === "save" ? "저장 중…" : "저장"}</button>` : nothing}</div>
    <h1 class="stu-h">자소서 쓰기</h1>
    ${two ? (schools().some((s) => isFinal(s.name)) ? html`<div class="ps-row">${schools().filter((s) => isFinal(s.name)).map((s) => html`<span class="chip ok">${KIND_KO[s.kind]} 최종 제출 완료</span>`)}</div>` : nothing)
      : html`<div class="ps-row"><span>${curSchool()?.kind === "gifted" ? KIND_KO.gifted : "지원학교"}: <b>${curSchool()?.name || d.target || "미정"}</b></span>${fin ? html`<span class="chip ok">최종 제출 완료</span>` : nothing}</div>`}
    ${p.locked ? html`<div class="callout al-in" role="alert"><b>[지금은 못 고침]</b> 선생님이 자소서를 고치지 못하게 해 두었습니다. 지금은 고치기·저장·최종 제출을 할 수 없고 읽기만 할 수 있습니다.
      ${p.lock_note ? html`<div style="white-space:pre-wrap;margin-top:4px">선생님 메모: ${p.lock_note}</div>` : nothing}</div>` : nothing}
    ${fin && two ? html`<div class="callout al-in" role="alert"><b>[최종 제출 완료]</b> ${sname} 자소서는 최종 제출되었습니다. 이 학교 자소서는 더 이상 고칠 수 없습니다. 다른 학교 자소서는 계속 쓸 수 있습니다. 고치려면 담당 선생님께 다시 고치게 돌려 달라고 하세요.</div>` : nothing}
    ${fin && !two ? html`<div class="callout al-in" role="alert"><b>[최종 제출 완료]</b> 본 자소서는 최종 제출되었습니다. 더 이상 고칠 수 없으며 저장 단추가 보이지 않습니다. 고치려면 담당 선생님께 다시 고치게 돌려 달라고 하세요.</div>` : nothing}
    ${schoolTabs(schools(), curSchool()?.name ?? "", (n) => { pickSchool(n); redraw(); })}
    ${leftBox(left(), (x) => { delete P.texts[x.key]; redraw(); })}
    ${it ? html`<div class="ps-grid">${writePane(d, it, w)}${side(d, it)}</div>
      ${w && d.target === UNASSIGNED ? html`<div class="callout al-in" role="status"><span>지원학교가 아직 정해지지 않아 '지원학교 미정' 문항으로 쓰고 있습니다. 쓰고 저장할 수는 있지만, <b>최종 제출</b>은 선생님이 지원학교를 정한 뒤에 할 수 있습니다.</span></div>` : nothing}
      ${w && d.target !== UNASSIGNED ? html`<div class="stu-submit"><button class="btn" ?disabled=${!!P.busy} @click=${() => submit()}>${P.busy === "submit" ? "제출 중…" : "모든 문항을 최종본으로 제출하기"}</button>
        <span class="note">제출하면 더 이상 고칠 수 없습니다.</span></div>` : nothing}`
      : html`<div class="card"><div class="empty">${curSchool() ? `${curSchool()!.name}의 자소서 문항이 아직 없습니다. 선생님께 요청하세요.` : "지원학교가 아직 정해지지 않았습니다. 선생님께 요청하세요."}</div></div>`}
  </div>`;
}

function writePane(d: Resp, it: Item, w: boolean): TemplateResult {
  const q = it.q, t = text(it.key), lim = limitOf(q), parts = q?.details.length ? splitParts(t, q.details.length) : null;
  const set = (v: string) => { P.texts[it.key] = v; redraw(); };
  // 선생님 첨삭 색을 쓰는 칸 안에(항목 116 — 원본 annot.js 학생 보기: 보기만). 고치는 중에도 지금 글 기준으로 자리를 다시 찾는다
  const shown = layoutAnnots(toSave(it), d.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label)).shown;
  const segs = segsOf(parts ?? [t], SPLIT, !!parts);
  return html`<div class="card ps-main" aria-label="자소서 쓰는 칸"><div class="cb">
    <div class="ps-row">
      ${keyed(items().map((i) => i.key).join(), html`<select class="sel" aria-label="문항" .value=${it.key} @change=${(e: Event) => { P.key = (e.target as HTMLSelectElement).value; redraw(); }}>
        ${items().filter((i) => i.old || i.school === curSchool()?.name || i.key === it.key).map((i) => html`<option value=${i.key} ?selected=${i.key === it.key}>${name(i)}${changed(i.key) ? " (고침)" : ""}</option>`)}</select>`)}
      ${history(d, it, w)}
    </div>
    ${q?.content ? html`<div class="ps-prompt">${q.content}</div>` : it.old ? html`<div class="ps-prompt note">지금 지원학교가 아닌 학교(${it.school})에 썼던 글입니다.</div>` : nothing}
    ${parts ? q!.details.map((dt, i) => html`<div class="ps-part"><div class="ps-ph"><b>${dt.title || `작은 문항 ${i + 1}`}</b><span class="sp"></span>${counter(count(parts[i]), Number(dt.limit) || 0, t)}</div>
        ${annotField(parts[i], segs[i], shown, html`<textarea ${grow()} ${annotSync(segs[i], shown)} class="ps-ta ps-body" aria-label=${dt.title || `작은 문항 ${i + 1}`} ?readonly=${!w || P.busy === "submit"} .value=${live(parts[i])}
          @input=${(e: Event) => { const a = [...parts]; a[i] = (e.target as HTMLTextAreaElement).value; set(a.join(SPLIT)); }}></textarea>`)}</div>`)
      : annotField(t, segs[0], shown, html`<textarea ${grow()} ${annotSync(segs[0], shown)} class="ps-ta ps-body" data-max="20000" aria-label="자소서 글" ?readonly=${!w || P.busy === "submit"} .value=${live(t)} @input=${(e: Event) => set((e.target as HTMLTextAreaElement).value)}></textarea>`)}
    <div class="ps-row" style="margin-top:6px">${counter(count(t), lim, t, true)}<span class="note">${(curSchool()?.conf ?? d.conf)?.includeSpaces === false ? "띄어쓰기 빼고 셉니다" : "띄어쓰기 포함"}</span><span class="sp"></span>
      ${changed(it.key) && blank(t) && !blank(saved(it.key)) ? html`<span class="chip warn">빈 칸으로 바뀜 (저장 불가)</span>` : changed(it.key) ? html`<span class="chip info">고침(저장 전)</span>` : nothing}</div>
  </div></div>`;
}
/** all = 이 문항 글 전부. 2만 자를 넘으면 서버가 받지 않으므로 '저장은 됩니다'라고 하지 않는다 */
const counter = (n: number, lim: number, all: string, total = false) => { const no = all.length > 20000, over = !!lim && n > lim; return html`<span class=${over || (no && total) ? "ps-cnt over" : "ps-cnt"}>${total ? "전체 " : ""}${n.toLocaleString()}자${lim ? ` / ${lim.toLocaleString()}자` : ""}${over ? ` — 제한을 넘었습니다${no ? "" : "(저장은 됩니다)"}` : ""}${no && total ? " — 2만 자를 넘어 저장되지 않습니다. 글을 줄여 주세요" : ""}</span>`; };

/** 과거 버전(원본 '타임머신'): 최신부터, 같은 글은 한 번. 고르면 확인 뒤 칸을 그 글로(저장해야 최신본). 읽기만일 때는 글을 보여 준다 */
function history(d: Resp, it: Item, w: boolean): TemplateResult {
  const rows = d.rows.filter((r) => r.content !== null && r.question_label === it.label && (r.school_name === it.school || (!r.school_name && it.school === d.target))).reverse();
  const list: typeof rows = [];
  for (const r of rows) if (r.content !== list.at(-1)?.content) list.push(r);
  if (!list.length) return html`<span class="note">저장한 글이 아직 없습니다.</span>`;
  return html`<select class="sel" aria-label="이전 버전" @change=${async (e: Event) => {
    const sel = e.target as HTMLSelectElement, r = list.find((x) => String(x.id) === sel.value);
    sel.value = "";
    if (!r) return;
    if (!w) { openDialog(`이전 버전 — ${ymdhm(r.saved_at)}`, () => html`<div class="db"><div class="ps-read">${(r.content ?? "").split(SPLIT).join("\n\n")}</div></div>`, { leave: null }); return; }
    if (await ask("이전 버전 불러오기", html`${nw(ymdhm(r.saved_at))} 에 저장한 글로 칸을 바꾸시겠습니까? [저장]을 눌러야 최신본이 됩니다.`, "불러오기")) { P.texts[it.key] = r.content ?? ""; redraw(); }
  }}><option value="">이전 버전 ${list.length}개</option>
    ${list.map((r, i) => html`<option value=${String(r.id)}>${ymdhm(r.saved_at)}${r.writer === "선생님" ? " · 선생님 저장" : ""}${i === 0 ? " (최신)" : ""}</option>`)}</select>`;
}

function side(d: Resp, it: Item): TemplateResult {
  const memo = P.memo ?? d.profile.student_memo, an = d.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label);
  const tabs = [["fb", "선생님 의견"], ["check", "빠진 것 점검"], ["annot", `문장 표시${an.length ? ` ${an.length}` : ""}`]] as const;
  return html`<div class="ps-side" ${fitDown()}>
    <div class="card" aria-label="학생 메모"><div class="ch"><h3>학생 메모 <span class="note">(기준일: ${d.profile.memo_at ? when(d.profile.memo_at) : "-"})</span></h3></div>
      <div class="cb"><textarea ${grow()} class="ps-ta" data-max="5000" aria-label="학생 메모 글" placeholder="메모를 입력하세요…" .value=${live(memo)}
        @input=${(e: Event) => { if (P.memo === null) P.memoWas = d.profile.student_memo; P.memo = (e.target as HTMLTextAreaElement).value; redraw(); }}></textarea>
        <div class="ps-row" style="margin:6px 0 0"><span class="sp"></span><button class="btn sm" ?disabled=${!!P.busy || P.memo === null || P.memo === d.profile.student_memo} @click=${() => saveMemo()}>${P.busy === "memo" ? "저장 중…" : "메모 저장"}</button></div></div></div>
    <div class="card"><div class="cb">
      <div class="seg" role="tablist" aria-label="오른쪽 칸">${tabs.map(([k, l]) => html`<button role="tab" aria-selected=${P.side === k ? "true" : "false"} class=${P.side === k ? "on" : ""} @click=${() => { P.side = k; redraw(); }}>${l}</button>`)}</div>
      ${P.side === "fb" ? feedback(d, it) : P.side === "check" ? checklist(d, it) : annots(it, an)}
    </div></div>
  </div>`;
}

function feedback(d: Resp, it: Item): TemplateResult {
  const f = d.feedback.find((x) => k2(x.school_name, x.question_label) === it.key);
  return f ? html`<div class="ps-read stu-fb" aria-label="문항별 선생님 의견">${f.feedback}</div><div class="note">${dt(ymdhm(f.updated_at))} 저장</div>`
    : html`<div class="empty stu-lockbox">아직 선생님 의견이 없습니다.</div>`;
}
function checklist(d: Resp, it: Item): TemplateResult {
  const c = d.checklist.find((x) => k2(x.school_name, x.question_label) === it.key);
  return html`<h4 class="stu-h4">빠진 것 점검${c ? html` <span class="note">(기준일: ${when(c.created_at)})</span>` : nothing}</h4>
    ${c ? html`<div class="ps-ai" aria-label="빠진 것 점검 결과">${checklistView(noPicText(c.body), ST.home?.ws === "yonsei")}</div>`
      : html`<div class="empty stu-lockbox">기재하면 절대 안되는 사항이나 질문의 핵심요점과 어울리지 않는지 등을 체크합니다.<br><br>적어도 자소서 초안이 입력되어야만, 선생님들이 확인하여 작성할 수 있습니다.</div>`}`;
}

/** 첨삭(원본 annot.js 학생 보기 = 보기만): 색은 쓰는 칸 안에(위 writePane), 여기는 색칠 미리 보기 + 목록(번호·색·문장·메모 — 문장을 누르면 쓰는 칸의 그 문장으로). 위치 계산·그리기는 공용 annot_layout.ts */
const annots = (it: Item, an: Resp["annotations"]) => annotRead(toSave(it), an, SPLIT,
  { note: "선생님이 단 색과 메모입니다. 색은 쓰는 칸에도 보이고, 칠한 곳을 누르면 메모가 뜹니다. 색은 표시일 뿐 글자와 글자 수는 바뀌지 않습니다.", empty: "이 문항에는 아직 첨삭이 없습니다.",
    go: (x) => annotGoTo(document.querySelector(".ps-main") ?? document, x) });
