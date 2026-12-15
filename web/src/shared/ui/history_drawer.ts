// 공용 [바뀐 내역] 옆 창(docs/화면_기준.md 5-1): 성적 입력·문항 입력·모의고사가 같은 모양으로 쓴다.
// 누가·언제·무엇을 무엇에서 무엇으로 + 한 건 되돌리기. 고를 것(filters: 예 점수·응시자·모의고사 설정)과 쪽 넘기기([더 보기])는 쓰는 화면만 넘긴다.
import { html, nothing, render, type TemplateResult } from "lit-html";
import { dtcell, errMsg } from "./ui";

export interface HistoryRow {
  id: number;
  at: string;
  who: string;
  action: string;
  target: string;
  /** 대상(학생)을 누르면 갈 곳(학생 상세) — 없으면 글자만 */
  targetHref?: string;
  field: string;
  diff: string;
  undoable: boolean;
  undoLabel?: string;
}
/** load 가 돌려주는 것: 줄 목록, 또는 쪽 넘기기를 하는 화면이면 { rows, more(뒤에 더 있음) } */
export type HistoryPage = HistoryRow[] | { rows: HistoryRow[]; more: boolean };

export function openHistoryDrawer(o: {
  title?: string;
  subtitle?: string;
  /** f.filter = 고른 거르기 key(filters 가 없으면 ''), f.more = [더 보기](앞에 받은 줄 뒤를 이어서) */
  load: (f: { filter: string; more: boolean }) => Promise<HistoryPage>;
  onUndo?: (r: HistoryRow) => Promise<boolean>;
  note?: string;
  empty?: string;
  /** 거르기 단추(첫 것이 처음 고른 것, 보통 '전체') */
  filters?: { key: string; label: string }[];
}): { close: () => void; reload: () => Promise<void> } {
  const d = document.createElement("dialog");
  d.className = "drawer";
  d.setAttribute("aria-label", o.title ?? "바뀐 내역");
  document.body.appendChild(d);

  const st = { loading: true, busy: false, err: "", rows: [] as HistoryRow[], more: false, filter: o.filters?.[0]?.key ?? "", moreBusy: false };
  const close = () => { removeEventListener("hashchange", onHash); if (d.open) d.close(); d.remove(); };
  const onHash = () => close();
  addEventListener("hashchange", onHash);
  const body = (): TemplateResult => {
    const filters = o.filters?.length ? html`<div class="seg hd-filter" role="group" aria-label="바뀐 내역 거르기" style="margin-bottom:10px;width:fit-content">${o.filters.map((f) =>
      html`<button class=${st.filter === f.key ? "on" : ""} aria-pressed=${st.filter === f.key ? "true" : "false"} @click=${() => { if (st.filter !== f.key) { st.filter = f.key; void reload(); } }}>${f.label}</button>`)}</div>` : nothing;
    if (st.loading) return html`${filters}<div class="loading">불러오는 중…</div>`;
    if (st.err) return html`${filters}<div class="empty" role="alert">${st.err}<div style="margin-top:10px"><button class="btn sm" @click=${() => void reload()}>다시 시도</button></div></div>`;
    const canUndo = !!o.onUndo;
    return html`${filters}
      <div class="tbox"><table class="t" aria-label="바뀐 내역">
        <thead><tr><th>시각</th><th>누가</th><th>동작</th><th>대상</th><th>칸</th><th>이전 → 이후</th>${canUndo ? html`<th></th>` : nothing}</tr></thead>
        <tbody>${st.rows.length ? st.rows.map((r) => html`<tr>
          <td>${dtcell(r.at)}</td>
          <td>${r.who}</td>
          <td>${r.action}</td>
          <td data-wrap>${r.targetHref ? html`<a href=${r.targetHref}>${r.target}</a>` : r.target}</td>
          <td>${r.field}</td>
          <td data-wrap>${r.diff}</td>
          ${canUndo ? html`<td>${r.undoable ? html`<button class="btn sm" ?disabled=${st.busy} @click=${() => void undo(r)}>${r.undoLabel ?? "되돌리기"}</button>` : nothing}</td>` : nothing}
        </tr>`) : html`<tr><td colspan=${canUndo ? 7 : 6} class="empty">${o.empty ?? "바뀐 내역이 없습니다."}</td></tr>`}</tbody>
      </table></div>
      ${st.more ? html`<div style="margin-top:10px"><button class="btn sm" ?disabled=${st.moreBusy} @click=${() => void more()}>${st.moreBusy ? "불러오는 중…" : "더 보기"}</button></div>` : nothing}
      ${o.note ? html`<p class="note" style="margin:10px 0 0">${o.note}</p>` : nothing}`;
  };
  const redraw = () => render(html`
    <div class="dh">
      <div><h2>${o.title ?? "바뀐 내역"}</h2>${o.subtitle ? html`<div class="note">${o.subtitle}</div>` : nothing}</div>
      <div class="sp"></div>
      <button class="btn sm" @click=${close} aria-label="닫기">✕</button>
    </div>
    <div class="db">${body()}</div>`, d);

  const take = (p: HistoryPage, add: boolean) => {
    const rows = Array.isArray(p) ? p : p.rows;
    st.rows = add ? [...st.rows, ...rows] : rows;
    st.more = !Array.isArray(p) && p.more;
  };
  const reload = async () => {
    st.loading = true; st.err = ""; redraw();
    const f = st.filter;
    try { const p = await o.load({ filter: f, more: false }); if (f === st.filter) take(p, false); } catch (e) { st.err = errMsg(e); st.rows = []; st.more = false; }
    st.loading = false; redraw();
  };
  const more = async () => {
    if (st.moreBusy) return;
    st.moreBusy = true; redraw();
    const f = st.filter;
    try { const p = await o.load({ filter: f, more: true }); if (f === st.filter) take(p, true); } catch (e) { st.err = errMsg(e); } finally { st.moreBusy = false; redraw(); }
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
