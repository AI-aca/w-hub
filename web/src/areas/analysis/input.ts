// 분석 › 문항 입력(원본 V-04, renderTable L1181~L1244·B-14~B-28): 시험 제목·저장 단추 · 알림 띠(저장 안 됨·다른 분 저장·직전 저장본) · 업로드 상자 ·
// 문항 표(칸 = 과목 형식·학교급에 따라, 선택 목록·단원 필터) · +1/+5 · 작성자·비고·총평.
// 입력 권한이 없으면(열람) 표를 보기만 한다. 시험 삭제는 관리 권한만(서버도 막음).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { addRows, type CodeKind, FIELD_LABEL, fieldsOf, type QField, unitOptions } from "../../shared/core/paper_calc";
import { ymdhm } from "../../shared/ui/ui";
import { can, type App } from "../../shell/app";
import { A, codesOf, schoolOf } from "./state";
import { deleteClick, E, openAgain, refetchAgain, reloadLatest, restoreClick, saveClick, touched } from "./editor";
import { undoUpload, uploadBox, uploadButton } from "./upload";
import { grow } from "../../shared/ui/textbox";

const CODE: Partial<Record<QField, CodeKind>> = { form: "form", source: "source", qtype: "qtype", unit: "unit", difficulty: "difficulty", variant: "variant" };
const CLS: Record<QField, string> = { no: "w-no", form: "w-sel", source: "w-sel", qtype: "w-sel", unit: "w-unit", difficulty: "w-sel", variant: "w-sel", content: "w-wide", note: "w-wide" };

function cell(app: App, i: number, f: QField, ro: boolean): TemplateResult {
  const v = E.rows[i][f] || "", lab = `${i + 1}번째 줄 ${FIELD_LABEL[f]}`;
  const setV = (x: string) => { E.rows[i][f] = x; touched(app); };
  const k = CODE[f];
  if (k) {
    const opts = k === "unit" ? unitOptions(codesOf("unit"), E.level, A.grade, A.year, v) : (() => { const o = codesOf(k, A.subject, E.level); if (v && !o.includes(v)) o.push(v); return o; })();
    return html`<select aria-label=${lab} ?disabled=${ro} @change=${(e: Event) => { setV((e.target as HTMLSelectElement).value); app.redraw(); }}>
      <option value="" ?selected=${!v}></option>${opts.map((o) => html`<option ?selected=${o === v}>${o}</option>`)}</select>`;
  }
  return html`<input aria-label=${lab} ?disabled=${ro} .value=${live(v)} @input=${(e: Event) => setV((e.target as HTMLInputElement).value)} @change=${() => app.redraw()}>`;
}

export function inputMain(app: App): TemplateResult {
  const ed = can(app, "analysis", "editor"), adm = can(app, "analysis", "admin"), ro = !ed;
  const sc = schoolOf();
  if (E.err) return html`<div class="card"><div class="empty" role="alert">이 시험을 불러오지 못했습니다. ${E.err}<br>
    <button class="btn" style="margin-top:12px" @click=${() => void openAgain(app)}>다시 시도</button></div></div>`;
  if (E.loading) return html`<div class="loading">불러오는 중…</div>`;
  const cols = fieldsOf(E.layout, E.level);
  const meta = E.paper ? `${A.year}학년도 · ${A.subject} · 마지막 저장 ${ymdhm(E.paper.updated_at)}${E.paper.by_name ? ` (${E.paper.by_name})` : ""}` : `${A.year}학년도 · ${A.subject} · 새 시험`;
  const b = E.backup;
  const mv = (i: number) => { if (i > 0) { [E.rows[i - 1], E.rows[i]] = [E.rows[i], E.rows[i - 1]]; touched(); app.redraw(); } };
  return html`
    <div class="an-tools">
      <h2 style="margin:0;font-size:18px">${sc?.name ?? ""} ${A.grade}학년 ${A.sem}학기 ${A.period}고사</h2><span class="note">${meta}</span><span class="sp"></span>
      ${E.upUndo ? html`<button class="btn" title="업로드 적용 전 내용으로 되돌립니다. 이미 저장했다면 되돌린 뒤 다시 저장하면 원래대로 돌아갑니다." @click=${() => undoUpload(app)}>↶ 업로드 전으로 되돌리기</button>` : nothing}
      ${ed ? uploadButton(app, "엑셀(시트) 업로드", E.busy) : nothing}
      ${adm && E.paper ? html`<button class="btn bad" ?disabled=${E.busy} @click=${() => void deleteClick(app)}>시험 삭제</button>` : nothing}
      ${ed ? html`<button class="btn pri" ?disabled=${E.busy || E.saving} @click=${() => void saveClick(app)}>${E.busy || E.saving ? "저장 중…" : "저장"}</button>` : nothing}
    </div>
    ${ro ? html`<div class="an-bar bk">입력 권한이 없어 보기만 합니다. 문항을 고치려면 원장님께 분석 영역 입력 권한을 요청하세요.</div>` : nothing}
    ${E.dirty ? html`<div class="an-bar dirty" role="status">저장하지 않은 변경이 있습니다 · 이 브라우저에 임시 저장본으로 보관 중</div>` : nothing}
    ${E.refetchErr ? html`<div class="an-bar dirty" role="alert">저장은 됐습니다. 다만 최신 내용을 다시 받지 못했습니다. ${E.refetchErr} 화면의 입력은 그대로 있습니다.<span class="sp"></span>
      <button class="btn sm" ?disabled=${E.busy} @click=${() => void refetchAgain(app)}>다시 시도</button></div>` : nothing}
    ${E.stampMsg ? html`<div class="an-bar stamp" role="status">🔔 ${E.stampMsg}<span class="sp"></span>
      ${E.stampFresh ? nothing : html`<button class="btn sm" @click=${() => { E.stampMsg = ""; void reloadLatest(app); }}>최신 내용 불러오기</button>`}
      <button class="btn sm" @click=${() => { E.stampMsg = ""; app.redraw(); }}>닫기</button></div>` : nothing}
    ${b ? html`<div class="an-bar bk"><span>🗂 직전 저장본 보관 중 · <b>${ymdhm(b.saved_at)}</b> 저장 · ${b.n}문항${b.saved_by ? ` · ${b.saved_by}` : ""}</span><span class="sp"></span>
      ${ed ? html`<button class="btn sm" ?disabled=${E.busy} @click=${() => void restoreClick(app)}>이 저장본으로 되돌리기</button>` : nothing}</div>` : nothing}
    ${uploadBox(app)}
    <div class="an-qwrap tbox"><table class="an-q" aria-label="문항 입력 표">
      <thead><tr><th title="줄 순서(↑ 로 바꿈)">순서</th>${cols.map((c) => html`<th class=${CLS[c]}>${FIELD_LABEL[c]}</th>`)}<th class="w-act"></th></tr></thead>
      <tbody>${E.rows.map((_, i) => html`<tr><td class="idx">${i + 1}</td>${cols.map((c) => html`<td>${cell(app, i, c, ro)}</td>`)}
        <td class="act">${ro ? nothing : html`<button title="위로" aria-label=${`${i + 1}번째 줄 위로`} @click=${() => mv(i)}>↑</button><button title="삭제" aria-label=${`${i + 1}번째 줄 삭제`} @click=${() => { E.rows.splice(i, 1); touched(); app.redraw(); }}>✕</button>`}</td></tr>`)}</tbody>
    </table></div>
    <div class="an-tools" style="margin-top:10px">
      ${ro ? nothing : html`<button class="btn" @click=${() => { addRows(E.rows, 1); touched(); app.redraw(); }}>+ 1문항</button><button class="btn" @click=${() => { addRows(E.rows, 5); touched(); app.redraw(); }}>+ 5문항</button>`}
      <span class="note">총 ${E.rows.length}문항</span></div>
    <div class="card an-text">
      <label>총평 작성자<input aria-label="총평 작성자" ?disabled=${ro} maxlength="40" .value=${live(E.author)} @input=${(e: Event) => { E.author = (e.target as HTMLInputElement).value; touched(app); }} @change=${() => app.redraw()}></label>
      <label>비고 (내부 메모)<input aria-label="비고 (내부 메모)" ?disabled=${ro} .value=${live(E.memo)} @input=${(e: Event) => { E.memo = (e.target as HTMLInputElement).value; touched(app); }} @change=${() => app.redraw()}></label>
      <label class="full">문항 분석 총평<textarea ${grow()} aria-label="문항 분석 총평" ?disabled=${ro} .value=${live(E.comment)} @input=${(e: Event) => { E.comment = (e.target as HTMLTextAreaElement).value; touched(app); }} @change=${() => app.redraw()}></textarea></label>
    </div>`;
}
