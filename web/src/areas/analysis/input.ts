// 기출 분석 › 문항 입력(공용 입력 표 shared/ui/grid · 자동 저장 editor.ts · 엑셀로 올리기 · 존칭·오타 검사 · 바뀐 내역).
// 제목 아래 시험 이름 되풀이 없음 · 총평은 자동 높이 글 칸(grow(), 손잡이 없음) · 줄 ↑/✕ 는 공용 .btn.sm.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { type CodeKind, FIELD_LABEL, fieldsOf, type QField, unitOptions } from "../../shared/core/paper_calc";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { grow } from "../../shared/ui/textbox";
import { can, type App } from "../../shell/app";
import { A, codesOf } from "./state";
import { addBlankRows, cKey, commitBlank, D, deleteRow, E, moveRowUp, openEditor, pasteCells, savePaperField, saveQCell } from "./editor";
import { uploadBox } from "./upload";

const CODE: Partial<Record<QField, CodeKind>> = { form: "form", source: "source", qtype: "qtype", unit: "unit", difficulty: "difficulty", variant: "variant" };
const COL_W: Record<QField, string> = {
  no: "width:64px", form: "width:118px", source: "width:118px", qtype: "width:118px",
  unit: "width:210px", difficulty: "width:96px", variant: "width:96px", content: "min-width:220px", note: "min-width:140px",
};

function cell(app: App, rIdx: number, cIdx: number, f: QField, cols: QField[], ro: boolean, onEnd: () => void): TemplateResult {
  const row = E.rows[rIdx];
  const saved = String(row[f] ?? "");
  const k = row.id ? cKey(row.id, f) : "";
  const val = k ? D.value(k, saved) : saved;
  const lab = `${rIdx + 1}번째 줄 ${FIELD_LABEL[f]}`;
  const move = (e: KeyboardEvent) => gridMove(e, rIdx, cIdx, { onEndEnter: onEnd });
  const commit = (v: string) => {
    if (row.id) void saveQCell(app, row.id, f, v);
    else { row[f] = v; void commitBlank(app, rIdx); app.redraw(); }
  };
  const code = CODE[f];
  if (code) {
    const opts = code === "unit"
      ? unitOptions(codesOf("unit", A.subject, E.level), E.level, A.grade, A.year, val)
      : (() => { const o = codesOf(code, A.subject, E.level); if (val && !o.includes(val)) o.push(val); return o; })();
    return html`<td class="inp sel3 l"><select aria-label=${lab} ?disabled=${ro || E.busy} data-gr=${rIdx} data-gc=${cIdx}
      @keydown=${move} @input=${k ? D.input(k) : null} @change=${(e: Event) => commit((e.target as HTMLSelectElement).value)}>
      <option value="" ?selected=${!val}></option>${opts.map((o) => html`<option ?selected=${o === val}>${o}</option>`)}</select></td>`;
  }
  return html`<td class="inp ${f === "no" ? "" : "l"}"><input aria-label=${lab} ?disabled=${ro || E.busy} data-gr=${rIdx} data-gc=${cIdx}
    .value=${live(val)}
    @input=${(e: Event) => { const v = (e.target as HTMLInputElement).value; if (k) D.input(k)(e); else row[f] = v; }}
    @blur=${k ? D.blur(k, saved) : null}
    @change=${(e: Event) => commit((e.target as HTMLInputElement).value)}
    @keydown=${move}
    @paste=${!ro && row.id ? (e: ClipboardEvent) => pasteCells(app, e, rIdx, cols, cIdx) : null}></td>`;
}

export function inputMain(app: App): TemplateResult {
  const ed = can(app, "analysis", "editor"), ro = !ed;
  if (E.err) return html`<div class="card"><div class="empty" role="alert">이 시험을 불러오지 못했습니다. ${E.err}<br>
    <button class="btn" style="margin-top:12px" @click=${() => void openEditor(app)}>다시 시도</button></div></div>`;
  if (E.loading) return html`<div class="loading">불러오는 중…</div>`;
  const cols = fieldsOf(E.layout, E.level);
  const onEnd = () => { if (!ed) return; addBlankRows(1); app.redraw(); };
  const colgroup = html`<colgroup><col style="width:44px">${cols.map((c) => html`<col style=${COL_W[c]}>`)}<col style="width:74px"></colgroup>`;
  const head = html`<tr><th>순서</th>${cols.map((c) => html`<th>${FIELD_LABEL[c]}</th>`)}<th></th></tr>`;
  const body = html`${E.rows.map((row, i) => html`<tr class=${row.id ? "" : "past"} data-qid=${row.id || ""}>
    <td class="c note">${i + 1}</td>
    ${cols.map((c, ci) => cell(app, i, ci, c, cols, ro, onEnd))}
    <td class="act">${ro ? nothing : html`<button class="btn sm" ?disabled=${E.busy || i === 0} title="위로" aria-label=${`${i + 1}번째 줄 위로`} @click=${() => void moveRowUp(app, i)}>↑</button>
      <button class="btn sm" ?disabled=${E.busy} title="삭제" aria-label=${`${i + 1}번째 줄 삭제`} @click=${() => void deleteRow(app, i)}>✕</button>`}</td>
  </tr>`)}`;
  const note = ed
    ? "칸을 벗어나면 바로 저장됩니다 · Enter·화살표로 이동 · 엑셀 붙여넣기 지원 · 번호만 있는 빈 줄은 저장되지 않습니다"
    : "보기 전용 — 입력 권한이 없습니다.";
  const ak = cKey(0, "author"), mk = cKey(0, "memo"), ck = cKey(0, "comment");
  return html`
    ${uploadBox(app)}
    ${inputGrid({
      label: "문항 입력 표", cls: "full", style: "min-width:960px",
      cols: colgroup, head, body,
      add: ed ? { on1: () => { addBlankRows(1); app.redraw(); }, on5: () => { addBlankRows(5); app.redraw(); }, disabled: E.busy, unit: "문항" } : null,
      note,
    })}
    <div class="card" style="margin-top:14px"><div class="cb an-text">
      <label class="fld"><span>총평 작성자</span><input aria-label="총평 작성자" ?disabled=${ro || E.busy} maxlength="40"
        .value=${live(D.value(ak, E.author))} @input=${D.input(ak)} @blur=${D.blur(ak, E.author)}
        @change=${(e: Event) => void savePaperField(app, "author", (e.target as HTMLInputElement).value)}></label>
      <label class="fld"><span>비고 (내부 메모)</span><input aria-label="비고 (내부 메모)" ?disabled=${ro || E.busy}
        .value=${live(D.value(mk, E.memo))} @input=${D.input(mk)} @blur=${D.blur(mk, E.memo)}
        @change=${(e: Event) => void savePaperField(app, "memo", (e.target as HTMLInputElement).value)}></label>
      <label class="fld full"><span>문항 분석 총평</span><textarea ${grow()} aria-label="문항 분석 총평" ?disabled=${ro || E.busy}
        .value=${live(D.value(ck, E.comment))} @input=${D.input(ck)} @blur=${D.blur(ck, E.comment)}
        @change=${(e: Event) => void savePaperField(app, "comment", (e.target as HTMLTextAreaElement).value)}></textarea></label>
    </div></div>`;
}
