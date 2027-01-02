// 기출 분석 › 문항 입력(공용 입력 표 shared/ui/grid · 자동 저장 editor.ts · 엑셀로 넣기 · 존칭·오타 검사 · 바뀐 내역).
// 제목 아래 시험 이름 되풀이 없음 · 총평은 자동 높이 글 칸(grow(), 손잡이 없음) · 줄 [위로](올리기 칸) · [아래로](내리기 칸) · [삭제](삭제 칸)는 공용 .btn.sm — 칸 하나에 단추 하나(총괄 msg_7f6aa2614db5 3)(총괄 공통 규칙 2 · 결정 msg_cf40a2eaba08 2).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { type CodeKind, EN_SOURCE_ALWAYS, FIELD_LABEL, fieldsOf, PAPER_LIMIT, publicContent, type QField, unitOptions } from "../../shared/core/paper_calc";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { grow } from "../../shared/ui/textbox";
import { leftPick, seenPick, seePick } from "../../shared/ui/pick_seen";
import { qtip } from "../../shared/ui/qtip";
import { can, type App } from "../../shell/app";
import { A, codesOf } from "./state";
import { offKeys } from "./offlist";
import { addBlankRows, cKey, commitBlank, D, deleteRow, E, heldInv, openEditor, QK, rowWhy, savePaperField, saveQCell, type SheetQ } from "./editor";
import { pasteCells } from "./paste_cells";
import { keepCursor, keyed } from "./row_keep";
import { moveRowUp } from "./row_move";

const CODE: Partial<Record<QField, CodeKind>> = { form: "form", source: "source", qtype: "qtype", unit: "unit", difficulty: "difficulty", variant: "variant" };
// 칸 폭(항목 150 뒤속 12-22): 번호·형태·난이도와 올리기·내리기·삭제는 글에 맞게 줄이고, 남는 폭은 모두 세부 내용이 갖는다.
//   단원은 고른 이름 길이만큼 늘고(analysis.css .qin td.unit), 세부 내용은 글 칸(grow)이라 칸에 들어가면 글 전체가 펼쳐진다.
const COL_W: Record<QField, string> = {
  no: "width:92px", form: "width:92px", source: "width:118px", qtype: "width:118px",
  unit: "", difficulty: "width:72px", variant: "width:96px", content: "", note: "", // 단원·세부 내용의 가장 작은 폭은 analysis.css(col 의 min-width 는 브라우저가 쓰지 않음)
};
const TEXT_F: ReadonlySet<QField> = new Set<QField>(["content"]);

function cell(app: App, rIdx: number, cIdx: number, f: QField, cols: QField[], ro: boolean, onEnd: () => void, off: Set<string>): TemplateResult {
  const row = E.rows[rIdx];
  const k = row.id ? cKey(row.id, f) : "";
  const saved = QK.raw(k, String(row[f] ?? ""));
  const val = k ? D.value(k, saved) : saved;
  const lab = `${rIdx + 1}번째 줄 ${FIELD_LABEL[f]}`;
  const inv = k ? heldInv(k) : rowWhy.get(row)?.startsWith(FIELD_LABEL[f]) ? "true" : nothing; // 새 줄은 까닭 글이 말하는 칸("세부 내용은 2,000자까지 …")을 빨갛게 — 이미 있는 줄과 같게
  const move = (e: KeyboardEvent) => gridMove(e, rIdx, cIdx, { onEndEnter: onEnd });
  const commit = (v: string) => {
    if (row.id) void saveQCell(app, row.id, f, v);
    else { row[f] = v; void commitBlank(app, rIdx); app.redraw(); }
  };
  const code = CODE[f];
  if (code) {
    const opts = code === "unit"
      ? unitOptions(codesOf("unit", A.subject, E.level), E.level, A.grade, A.year, val)
      : (() => {
        const o = codesOf(code, A.subject, E.level);
        if (code === "source" && E.layout === "english" && !o.includes(EN_SOURCE_ALWAYS)) o.push(EN_SOURCE_ALWAYS);
        if (val && !o.includes(val)) o.push(val);
        return o;
      })();
    // 칸을 펼칠 때 보던 값을 '고치기 전 값'으로 보낸다 — 펼쳐 둔 사이 다른 분이 바꾼 값을 묻지 않고 덮지 않게(틀360)
    const open = (e: Event) => { if (k) seePick(e, k, val, 0); }, picked = (e: Event) => { const o = seenPick(k); if (o && D.from(k) === undefined) D.value(k, o.val); D.input(k)(e); };
    const out = val === saved && off.has(`${rIdx}:${f}`); // 목록에 없는 값 = AI 분석 검수와 같은 빨간 칸(틀56)
    return html`<td class="inp sel3 l${code === "unit" ? " unit" : ""}${out ? " ai-out" : ""}"><select aria-label=${lab} aria-invalid=${inv} title=${out ? `선택 목록에 없는 값입니다: ${val}` : code === "unit" && val ? val : nothing} ?disabled=${ro || E.busy} data-gr=${rIdx} data-gc=${cIdx}
      @mousedown=${open} @keydown=${(e: KeyboardEvent) => { open(e); move(e); }} @blur=${leftPick} @input=${k ? picked : null} @change=${(e: Event) => commit((e.target as HTMLSelectElement).value)}>
      <option value="" .selected=${live(!val)}></option>${opts.map((o) => html`<option .selected=${live(o === val)}>${o}</option>`)}</select></td>`;
  }
  // 세부 내용: 글 칸(손잡이 없이 글 길이만큼 — 화면_기준 4-2). 칸을 떠나 있으면 한 줄만, 들어가면 글 전체(analysis.css .qin td.txt)
  // 접힌 칸에는 [메모] 줄이 보이지 않으므로 칸 끝에 '메모' 표시(칸에 들어가면 글 전체가 보여 표시는 사라진다). 올려 두면 글 전체 — 칸에 들어갈 수 없는 열람 권한도 읽게
  const memo = f === "content" && publicContent(val) !== val.trim();
  if (TEXT_F.has(f)) return html`<td class="inp l txt t-${f}${memo ? " has-memo" : ""}"><textarea data-f=${f} ${grow()} aria-label=${lab} aria-invalid=${inv} ?disabled=${ro || E.busy} data-gr=${rIdx} data-gc=${cIdx}
    .value=${live(val)}
    @input=${(e: Event) => { const v = (e.target as HTMLTextAreaElement).value; if (k) D.input(k)(e); else row[f] = v; }}
    @blur=${k ? D.blur(k, saved) : null}
    @change=${(e: Event) => commit((e.target as HTMLTextAreaElement).value)}
    @keydown=${move}
    @paste=${!ro ? (e: ClipboardEvent) => pasteCells(app, e, rIdx, cols, cIdx) : null}></textarea>${memo ? html`<span class="chip" title=${val} @click=${(e: Event) => ((e.currentTarget as HTMLElement).previousElementSibling as HTMLElement).focus()}>메모</span>` : nothing}</td>`;
  return html`<td class="inp ${f === "no" ? "q-no" : "l"}"><input data-f=${f} aria-label=${lab} aria-invalid=${inv} ?disabled=${ro || E.busy} data-gr=${rIdx} data-gc=${cIdx}
    .value=${live(val)}
    @input=${(e: Event) => { const v = (e.target as HTMLInputElement).value; if (k) D.input(k)(e); else row[f] = v; }}
    @blur=${k ? D.blur(k, saved) : null}
    @change=${(e: Event) => commit((e.target as HTMLInputElement).value)}
    @keydown=${move}
    @paste=${!ro ? (e: ClipboardEvent) => pasteCells(app, e, rIdx, cols, cIdx) : null}></td>`;
}

/** 저장하지 않은 글이 있는 줄 아래에 까닭 한 줄(칸이 좁아 칸 안에는 못 적음). 새 줄은 줄째로 넣지 못한 까닭 */
function whyRow(row: SheetQ, i: number, span: number): TemplateResult | typeof nothing {
  const bad = row.id ? (["no", "content"] as QField[]).filter((f) => QK.get(cKey(row.id, f))) : [], lost = row.id ? undefined : rowWhy.get(row);
  if (!bad.length && !lost) return nothing;
  const why = lost || bad.map((f) => QK.get(cKey(row.id, f))!.why).join(" "); // 어느 칸인지는 까닭 글에 있다("세부 내용은 2,000자까지 …")
  return html`<tr class="row-note bad"><td colspan=${span}><span role="alert" data-testid="kept-why">${i + 1}번째 줄: <b>저장 안 됨</b> · ${why} 쓴 글은 ${lost ? "줄" : "칸"}에 그대로 있습니다.</span></td></tr>`;
}

export function inputMain(app: App): TemplateResult {
  const ed = can(app, "analysis", "editor"), ro = !ed;
  if (E.err) return html`<div class="card"><div class="empty" role="alert">이 시험을 불러오지 못했습니다. ${E.err}<br>
    <button class="btn" style="margin-top:12px" @click=${() => void openEditor(app)}>다시 시도</button></div></div>`;
  if (E.loading) return html`<div class="loading">불러오는 중…</div>`;
  const cols = fieldsOf(E.layout, E.level);
  const off = offKeys(E.layout, E.level, E.rows);
  const onEnd = () => { if (!ed) return; addBlankRows(1); app.redraw(); };
  const colgroup = html`<colgroup><col style="width:44px">${cols.map((c) => html`<col style=${COL_W[c]}>`)}${ro ? nothing : html`<col style="width:60px"><col style="width:68px"><col style="width:56px">`}</colgroup>`;
  const head = html`<tr><th>순서</th>${cols.map((c) => html`<th class=${c === "content" ? "l" : ""}>${FIELD_LABEL[c]}</th>`)}${ro ? nothing : html`<th class="acth">올리기</th><th class="acth">내리기</th><th class="acth">삭제</th>`}</tr>`;
  keepCursor();
  const body = html`${repeat(keyed(E.rows), (x) => x.k, ({ row, i }) => html`<tr class=${row.id ? "" : "past"} data-qid=${row.id || ""}>
    <td class="c note">${i + 1}</td>
    ${cols.map((c, ci) => cell(app, i, ci, c, cols, ro, onEnd, off))}
    ${ro ? nothing : html`<td class="act"><button class="btn sm" ?disabled=${E.busy || i === 0} aria-label=${`${i + 1}번째 줄 위로`} @click=${() => void moveRowUp(app, i)}>위로</button></td>
      <td class="act"><button class="btn sm" ?disabled=${E.busy || i === E.rows.length - 1} aria-label=${`${i + 1}번째 줄 아래로`} @click=${() => void moveRowUp(app, i + 1)}>아래로</button></td>
      <td class="act"><button class="btn sm bad" ?disabled=${E.busy} aria-label=${`${i + 1}번째 줄 삭제`} @click=${() => void deleteRow(app, i)}>삭제</button></td>`}
  </tr>${whyRow(row, i, cols.length + (ro ? 1 : 4))}`)}`;
  // 긴 입력 방법은 [설명] 풍선으로(짜임 글 4)
  const note = ed
    ? html`칸을 벗어나면 바로 저장됩니다 ${qtip("Enter·화살표로 칸 이동 · 엑셀에서 복사해 붙여넣기 · 번호만 있는 빈 줄은 저장되지 않습니다")} 세부 내용과 총평의 [메모] 로 시작하는 줄부터는 ${app.ws === "weiz" ? "홈페이지 · " : ""}리포트로 나가지 않습니다.`
    : "";
  const ak = cKey(0, "author"), mk = cKey(0, "memo"), ck = cKey(0, "comment");
  const author = QK.raw(ak, E.author), memo = QK.raw(mk, E.memo), comment = QK.raw(ck, E.comment); // 저장되지 않아 남긴 글이 있으면 그 글
  return html`
    ${inputGrid({
      label: "문항 입력 표", cls: "full qin", // 최소 폭은 analysis.css .qin(좁은 폭은 칸 너비 합 — 올리기 · 내리기 두 칸으로 나눈 뒤 390 에서 단원 고르기가 잘림)
      cols: colgroup, head, body,
      add: ed ? { on1: () => { addBlankRows(1); app.redraw(); }, on5: () => { addBlankRows(5); app.redraw(); }, disabled: E.busy, unit: "문항" } : null,
      note, viewOnly: ed ? undefined : "문항은",
    })}
    <div class="card" style="margin-top:14px"><div class="cb an-text">
      <label class="fld"><span>총평 작성자</span><input aria-label="총평 작성자" aria-invalid=${heldInv(ak)} ?disabled=${ro || E.busy}
        .value=${live(D.value(ak, author))} @input=${D.input(ak)} @blur=${D.blur(ak, author)}
        @change=${(e: Event) => void savePaperField(app, "author", (e.target as HTMLInputElement).value)}>${QK.why(ak)}</label>
      <label class="fld"><span>비고</span><input aria-label="비고" aria-invalid=${heldInv(mk)} ?disabled=${ro || E.busy}
        .value=${live(D.value(mk, memo))} @input=${D.input(mk)} @blur=${D.blur(mk, memo)}
        @change=${(e: Event) => void savePaperField(app, "memo", (e.target as HTMLInputElement).value)}>${QK.why(mk)}</label>
      <label class="fld full"><span>문항 분석 총평</span>${QK.why(ck)}<textarea ${grow()} aria-label="문항 분석 총평" aria-invalid=${heldInv(ck)} ?disabled=${ro || E.busy}
        .value=${live(D.value(ck, comment))} @input=${(e: Event) => { D.input(ck)(e); sumCount(e.target as HTMLTextAreaElement); }} @blur=${D.blur(ck, comment)}
        @change=${(e: Event) => void savePaperField(app, "comment", (e.target as HTMLTextAreaElement).value)}></textarea>${countTag(D.value(ck, comment))}</label>
    </div></div>`;
}

/** 총평 글자 수(항목 150 · 총괄 결정 12-22): 원장님 지시문 ④ 의 '350~600자' 윗선을 넘으면 글자 수만 눈에 띄게 — 자르거나 저장을 막지 않는다.
 *  지시문 글은 코드에 두지 않는 원칙(lib/exam_ai.ts)이라 이 숫자 하나만 둔다 */
const SUM_SOFT = 600;
/** 600 은 권장(알리기만), 10,000 은 한도(서버가 받지 않음). 한 번에 하나만 보인다 — 한도를 넘었는데 '600자 넘음'이라고 해 알림의 숫자와 어긋나던 것 */
const countText = (n: number) => `${n.toLocaleString()}자${n > PAPER_LIMIT.comment ? ` · 한도 ${PAPER_LIMIT.comment.toLocaleString()}자 넘음` : n > SUM_SOFT ? ` · 권장 ${SUM_SOFT}자 넘음` : ""}`;
/** 글은 자식 조각이 아니라 live 속성으로 — 쓰는 동안 sumCount 가 DOM 을 바로 고쳐도 lit 표시가 깨지지 않고, 200문항 표를 글자마다 다시 그리지 않는다 */
function countTag(v: string): TemplateResult {
  const n = [...v].length;
  return html`<span class=${live(n > SUM_SOFT ? "note an-count an-over" : "note an-count")} data-testid="sum-count" data-over=${live(n > SUM_SOFT ? "1" : "0")} .textContent=${live(countText(n))}></span>`;
}
function sumCount(t: HTMLTextAreaElement): void {
  const el = t.parentElement?.querySelector<HTMLElement>(".an-count");
  if (!el) return;
  const n = [...t.value].length;
  el.textContent = countText(n);
  el.dataset.over = n > SUM_SOFT ? "1" : "0";
  el.classList.toggle("an-over", n > SUM_SOFT);
}
