// 공용 [바뀐 내역] 옆 창(docs/화면_기준.md 5-1): 성적 입력·문항 입력·모의고사가 같은 모양으로 쓴다.
// 누가·언제·무엇을 무엇에서 무엇으로 + 한 건 되돌리기.
import { html, nothing, render, type TemplateResult } from "lit-html";
import { dtcell, errMsg } from "./ui";

export interface HistoryRow {
  id: number;
  at: string;
  who: string;
  action: string;
  target: string;
  field: string;
  diff: string;
  undoable: boolean;
  undoLabel?: string;
}

export function openHistoryDrawer(o: {
  title?: string;
  subtitle?: string;
  load: () => Promise<HistoryRow[]>;
  onUndo?: (r: HistoryRow) => Promise<boolean>;
  note?: string;
  empty?: string;
}): { close: () => void; reload: () => Promise<void> } {
  const d = document.createElement("dialog");
  d.className = "drawer";
  d.setAttribute("aria-label", o.title ?? "바뀐 내역");
  document.body.appendChild(d);

  const st = { loading: true, busy: false, err: "", rows: [] as HistoryRow[] };
  const close = () => { removeEventListener("hashchange", onHash); if (d.open) d.close(); d.remove(); };
  const onHash = () => close();
  addEventListener("hashchange", onHash);
  const body = (): TemplateResult => {
    if (st.loading) return html`<div class="loading">불러오는 중…</div>`;
    if (st.err) return html`<div class="empty" role="alert">${st.err}<div style="margin-top:10px"><button class="btn sm" @click=${() => void reload()}>다시 시도</button></div></div>`;
    const canUndo = !!o.onUndo;
    return html`
      <div class="tbox"><table class="t" aria-label="바뀐 내역">
        <thead><tr><th>시각</th><th>누가</th><th>동작</th><th>대상</th><th>칸</th><th>이전 → 이후</th>${canUndo ? html`<th></th>` : nothing}</tr></thead>
        <tbody>${st.rows.length ? st.rows.map((r) => html`<tr>
          <td>${dtcell(r.at)}</td>
          <td>${r.who}</td>
          <td>${r.action}</td>
          <td data-wrap>${r.target}</td>
          <td>${r.field}</td>
          <td data-wrap>${r.diff}</td>
          ${canUndo ? html`<td>${r.undoable ? html`<button class="btn sm" ?disabled=${st.busy} @click=${() => void undo(r)}>${r.undoLabel ?? "되돌리기"}</button>` : nothing}</td>` : nothing}
        </tr>`) : html`<tr><td colspan=${canUndo ? 7 : 6} class="empty">${o.empty ?? "바뀐 내역이 없습니다."}</td></tr>`}</tbody>
      </table></div>
      ${o.note ? html`<p class="note" style="margin:10px 0 0">${o.note}</p>` : nothing}`;
  };
  const redraw = () => render(html`
    <div class="dh">
      <div><h2>${o.title ?? "바뀐 내역"}</h2>${o.subtitle ? html`<div class="note">${o.subtitle}</div>` : nothing}</div>
      <div class="sp"></div>
      <button class="btn sm" @click=${close} aria-label="닫기">✕</button>
    </div>
    <div class="db">${body()}</div>`, d);

  const reload = async () => {
    st.loading = true; st.err = ""; redraw();
    try { st.rows = await o.load(); } catch (e) { st.err = errMsg(e); st.rows = []; }
    st.loading = false; redraw();
  };
  const undo = async (r: HistoryRow) => {
    if (!o.onUndo || st.busy) return;
    st.busy = true; redraw();
    try {
      const done = await o.onUndo(r);
      if (done) await reload();
    } finally { st.busy = false; redraw(); }
  };

  d.addEventListener("cancel", (e) => { e.preventDefault(); close(); });
  d.addEventListener("click", (e) => { if (e.target === d) close(); });
  redraw();
  d.showModal();
  void reload();
  return { close, reload };
}
