// 공용 [바뀐 내역] 옆 창(docs/화면_기준.md 5-1): 성적 입력·문항 입력·모의고사가 같은 모양으로 쓴다.
// 누가·언제·무엇을 무엇에서 무엇으로 + 한 건 되돌리기. 고를 것(filters: 예 점수·응시자·모의고사 설정)과 쪽 넘기기([더 보기])는 쓰는 화면만 넘긴다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { openSheet, savingLeave } from "./dialog";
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
/** load 가 돌려주는 것: 줄 목록, 또는 쪽 넘기기를 하는 화면이면 { rows, more(뒤에 더 있음), pick(이 줄들이 속한 고르기 값 — 화면이 다른 것을 먼저 열었을 때 고르기 칸도 맞춘다) } */
export type HistoryPage = HistoryRow[] | { rows: HistoryRow[]; more: boolean; pick?: string };

export function openHistoryDrawer(o: {
  title?: string;
  subtitle?: string;
  /** f.filter = 고른 거르기 key(filters 가 없으면 ''), f.more = [더 보기](앞에 받은 줄 뒤를 이어서) */
  load: (f: { filter: string; more: boolean }) => Promise<HistoryPage>;
  /** 되돌리기. 서버에 쓰는 부름만 send 로 감싼다 — 그 동안만 닫기·옮기기에 '저장 중' 물음(확인 창·뒤의 다시 읽기는 빼고) */
  onUndo?: (r: HistoryRow, send: <T>(p: () => Promise<T>) => Promise<T>) => Promise<boolean>;
  note?: string;
  /** [되돌리기]가 없는 까닭(고칠 권한이 없는 분 · 맡은 과목만 되는 분) — 표 위 한 줄. 줄이 하나도 없으면 적지 않는다 */
  why?: string;
  empty?: string;
  /** 거르기 단추(첫 것이 처음 고른 것, 보통 '전체') */
  filters?: { key: string; label: string }[];
  /** 거르기 단추 위 고르기 칸(예: 모의고사의 시험) — 바꾸면 처음부터 다시 받는다. 창의 작은 제목도 고른 것으로(subtitle 대신) */
  pick?: { label: string; value: string; options: [string, string][]; on: (v: string) => void };
}): { close: () => void; reload: () => Promise<void> } {
  const st = { loading: true, busy: false, err: "", rows: [] as HistoryRow[], more: false, filter: o.filters?.[0]?.key ?? "", moreBusy: false, saving: false };
  const body = (): TemplateResult => {
    const pick = o.pick ? html`<select class="sel" aria-label=${o.pick.label} style="margin-bottom:10px;max-width:100%" @change=${(e: Event) => { o.pick!.value = (e.target as HTMLSelectElement).value; o.pick!.on(o.pick!.value); void reload(); }}>
      ${o.pick.options.map(([v, l]) => html`<option value=${v} .selected=${live(v === o.pick!.value)}>${l}</option>`)}</select>` : nothing;
    const seg = o.filters?.length ? html`<div class="seg hd-filter" role="group" aria-label="바뀐 내역 거르기" style="margin-bottom:10px;width:fit-content;max-width:100%;flex-wrap:wrap">${o.filters.map((f) =>
      html`<button class=${st.filter === f.key ? "on" : ""} aria-pressed=${st.filter === f.key ? "true" : "false"} @click=${() => { if (st.filter !== f.key) { st.filter = f.key; void reload(); } }}>${f.label}</button>`)}</div>` : nothing;
    const filters = html`${pick}${seg}`;
    if (st.loading) return html`${filters}<div class="loading">불러오는 중…</div>`;
    if (st.err) return html`${filters}<div class="empty" role="alert">${st.err}<div style="margin-top:10px"><button class="btn sm" @click=${() => void reload()}>다시 시도</button></div></div>`;
    const canUndo = !!o.onUndo;
    return html`${filters}${o.why && st.rows.length ? html`<div class="note" role="note" data-testid="undo-why" style="margin:0 0 8px">${o.why}</div>` : nothing}
      <div class="tbox"><table class="t hd-t" aria-label="바뀐 내역">
        <thead><tr><th>시각</th><th>누가</th><th>한 일</th><th>무엇을</th><th>고친 칸</th><th>바꾸기 전 → 바꾼 뒤</th>${canUndo ? html`<th>되돌리기</th>` : nothing}</tr></thead>
        <tbody>${st.rows.length ? st.rows.map((r) => html`<tr>
          <td>${dtcell(r.at)}</td>
          <td>${r.who}</td>
          <td>${r.action}</td>
          <td data-wrap="mid">${r.targetHref ? html`<a href=${r.targetHref}>${r.target}</a>` : r.target}</td>
          <td>${r.field}</td>
          <td data-wrap>${r.diff}</td>
          ${canUndo ? html`<td>${r.undoable ? html`<button class="btn sm" ?disabled=${st.busy} @click=${() => void undo(r)}>${r.undoLabel ?? "되돌리기"}</button>` : nothing}</td>` : nothing}
        </tr>`) : html`<tr><td colspan=${canUndo ? 7 : 6} class="empty">${o.empty ?? "바뀐 내역이 없습니다."}</td></tr>`}</tbody>
      </table></div>
      ${st.more ? html`<div style="margin-top:10px"><button class="btn sm" ?disabled=${st.moreBusy} @click=${() => void more()}>${st.moreBusy ? "불러오는 중…" : "더 보기"}</button></div>` : nothing}
      ${o.note ? html`<p class="note" style="margin:10px 0 0">${o.note}</p>` : nothing}`;
  };

  const take = (p: HistoryPage, add: boolean) => {
    const rows = Array.isArray(p) ? p : p.rows;
    st.rows = add ? [...st.rows, ...rows] : rows;
    st.more = !Array.isArray(p) && p.more;
    if (!Array.isArray(p) && p.pick && o.pick) o.pick.value = p.pick;
  };
  const reload = async () => {
    st.loading = true; st.err = ""; redraw();
    const f = st.filter, v = o.pick?.value, same = () => f === st.filter && v === o.pick?.value;
    try { const p = await o.load({ filter: f, more: false }); if (same()) { take(p, false); st.loading = false; redraw(); return; } } catch (e) { if (same()) { st.err = errMsg(e); st.rows = []; st.more = false; } }
    if (!same()) return; // 그사이 다른 것을 골랐으면 늦게 온 답은 버린다(새로 받는 중)
    st.loading = false; redraw();
  };
  const more = async () => {
    if (st.moreBusy) return;
    st.moreBusy = true; redraw();
    const f = st.filter, v = o.pick?.value;
    try { const p = await o.load({ filter: f, more: true }); if (f === st.filter && v === o.pick?.value) take(p, true); } catch (e) { st.err = errMsg(e); } finally { st.moreBusy = false; redraw(); }
  };
  const undo = async (r: HistoryRow) => {
    if (!o.onUndo || st.busy) return;
    const send = async <T>(p: () => Promise<T>): Promise<T> => { st.saving = true; redraw(); try { return await p(); } finally { st.saving = false; redraw(); } };
    st.busy = true; redraw();
    try {
      const done = await o.onUndo(r, send);
      if (done) await reload();
    } finally { st.busy = st.saving = false; redraw(); }
  };

  // 옆 창 부품(dialog.ts): 닫기·Esc·바깥 누르기·주소 바뀜에 닫힘, 커서 돌려주기, 뒤 화면 멈춤
  const sh = openSheet(o.title ?? "바뀐 내역", () => html`<div class="db">${body()}</div>`, { subtitle: o.subtitle ? () => o.subtitle ?? "" : undefined, className: "drawer", leave: savingLeave(() => st.saving) }); // 창 안 [되돌리기]가 서버에 쓴다(독립 검수 1)
  const redraw = sh.redraw;
  void reload();
  return { close: sh.close, reload };
}
