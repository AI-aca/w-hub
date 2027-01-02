// 입시 › 합격 사례 ③ 저장된 사례의 [수정] → 사례 고치기 창(뼈대 9절). exemplars.ts 가 상태(X)와 다시 읽기를 넘긴다(파일 400줄 규칙으로 나눔).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import type { DialogHandle } from "../../shared/ui/dialog";
import type { SaveSt } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import { CAT_KO, CAT_NAME, CAT_TEXT } from "./exwords";
import { flow } from "./flow";

export interface ExRow { id: number; category: string; kind: string; outcome: string; content: string; file_id: number | null; file_name: string; school_name: string; created_at: string; ver: number }
/** 고치기에 쓰는 상태(exemplars.ts 의 X 가 이 모양을 가진다) */
export interface ExEdit { edit: number; editCat: string; editText: string; editErr: string; clash: string; sv: SaveSt; svMsg: string; rows: ExRow[] }

/** 사례 고치기 창(뼈대 9절 — 한 줄 고치고 목록으로 돌아오는 짧은 일). 저장은 창을 연 그 사례(x.id)로만 간다 */
let exDlg: DialogHandle | null = null;
let X: ExEdit, reload: () => Promise<void>, kept = false;
/** 창을 연 때의 판 번호 — 저장 중에 닫고 다시 연 창이 늦게 온 답의 새 번호로 옛 글을 보내지 않게(틀443) */
let ver = 0;
const rdx = () => { exDlg?.redraw(); flow.redraw(); };
export function openExEdit(x: ExRow, st: ExEdit, load: () => Promise<void>): void {
  X = st; reload = load; kept = false; ver = x.ver;
  X.edit = x.id; X.editCat = x.category; X.editText = x.content; X.editErr = ""; X.clash = "";
  // 저장 중에 닫으면 '저장은 끝까지 됩니다'라고 묻는다(닫은 뒤 같은 줄을 다시 열어 옛 판으로 저장하는 길도 이 물음으로 막음)
  exDlg = openDialog("문장 고치기", () => editBox(x), { leave: savingLeave(() => X.sv === "saving"), onClose: () => { exDlg = null; X.edit = 0; X.editErr = ""; flow.redraw(); } });
  flow.redraw();
}
/** 고치기 저장(SV2 낙관적 잠금): 읽은 ver 를 보낸다. 그새 다른 선생님이 고쳤으면(409) 덮어쓰지 않고 최신 목록을 다시 읽어 알리며, 거절된 글은 칸에 남기지 않는다(편집 칸을 닫고 서버 글을 보임).
 *  409 중 '같은 내용이 이미 있음'은 ver 가 그대로라 고치던 글을 둔다 */
async function saveEdit(x: ExRow): Promise<void> {
  const more = typedMore(() => [X.editCat, X.editText]), dlg = exDlg, base = ver, sent = { category: X.editCat, content: X.editText };
  const here = () => exDlg === dlg; // 답을 기다리는 사이 창을 닫고 다른 문장의 [고치기]를 열 수 있다 — 그 창을 닫거나 그 창에 까닭을 적지 않게(틀309)
  X.sv = "saving"; X.svMsg = ""; X.clash = ""; X.editErr = ""; kept = false; rdx();
  try {
    const r = await api<{ ver: number }>("admExUpdate", { id: x.id, ver: base, category: X.editCat, content: X.editText });
    Object.assign(x, { ver: r.ver, ...sent }); // 판 번호와 글을 함께: 목록이 새로 오기 전에 바로 다시 열어 저장해도 방금 고친 글을 앞 글로 덮지 않게
    X.sv = "saved"; X.svMsg = "문장을 고쳤습니다.";
    if (!here()) { rdx(); toast("앞서 고친 문장을 저장했습니다.", "ok", { away: true }); await reload(); return; } // 다시 그려야 지금 창의 [저장]이 눌린다
    ver = r.ver;
    if (X.edit === x.id && more()) { kept = true; X.sv = ""; X.svMsg = ""; rdx(); } else exDlg?.close(); // 저장하는 동안 더 쓴 글이 있으면 닫지 않는다
    toast("고쳤습니다.", "ok"); await reload(); // 바쁨을 끈 뒤 닫기
  } catch (e) {
    const st = e instanceof ApiError ? e.status : 0, msg = errMsg(e);
    X.sv = "failed"; X.svMsg = msg;
    if (!here()) toast(`앞서 고친 문장은 저장하지 못했습니다. ${msg}`, "bad", { away: true }); // 지금 열린 창의 일로 읽히지 않게
    if (st === 409 || st === 403 || st === 404) await reload().catch(() => {}); // 404 = 그사이 삭제된 문장: 없는 줄이 목록에 남지 않게(쓰던 글은 창에 둔다)
    if (st === 403 || (st === 409 && X.rows.find((r) => r.id === x.id)?.ver !== base)) {
      if (here()) exDlg?.close();
      X.clash = st === 403 ? msg : "다른 분이 이 문장을 먼저 고쳤습니다. 덮어쓰지 않고 최신 내용을 다시 불러왔습니다. 확인한 뒤 다시 고쳐 주세요.";
    } else if (here()) X.editErr = msg;
    rdx();
  }
}
function editBox(x: ExRow): TemplateResult {
  return html`<div class="db"><div class="form">
    <label class="fld full"><span>분류</span><select aria-label="고칠 분류" .value=${live(X.editCat)} @change=${(e: Event) => { X.editCat = (e.target as HTMLSelectElement).value; }}>
      ${[...CAT_TEXT, ...CAT_NAME].map((c) => html`<option value=${c} ?selected=${X.editCat === c}>${CAT_KO[c]}</option>`)}</select></label>
    <label class="fld full"><span>내용</span><textarea ${grow()} aria-label="고칠 내용" .value=${live(X.editText)} @input=${(e: Event) => { X.editText = (e.target as HTMLTextAreaElement).value; }}></textarea></label>
    ${X.editErr ? html`<div class="note full" role="alert" style="color:var(--bad)">${X.editErr}</div>` : nothing}${moreNote(kept)}
  </div></div>
  <div class="df"><div class="sp"></div><button class="btn" @click=${() => exDlg?.cancel()}>취소</button>
    <button class="btn pri" ?disabled=${X.sv === "saving"} @click=${() => saveEdit(x)}>저장</button></div>`;
}
