// 관리 › 변경 기록: 조건 줄(검색 · 종류 · 작업공간 · 기간) + 100건씩 · [이전 기록 더 보기](SV3)
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { markQ, qChanged } from "../../shared/core/route";
import { dtcell, errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type Col, table, type TableState } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { cf, condBar, head } from "../../shell/layout";
import { logDetail, logDetailText, type LogNames, logSearchTerms } from "./log_text";
import "./admin.css";

interface Log { id: number; at: string; email: string; name: string; workspace_id: string | null; area: string | null; action: string; detail: Record<string, unknown> }
interface Page { rows: Log[]; actions: string[]; has_more: boolean; names?: LogNames }
const PAGE = 100;

/** 조건(주소 ?q=&k=&w=&from=&to= 에 남는다) · 받은 줄 · 다음 장 커서 */
const S = {
  q: "", act: "", ws: "", from: "", to: "",
  names: {} as LogNames,
  rows: null as Log[] | null, actions: [] as string[], more: false, cursor: 0, busy: false, seq: 0,
  /** 받은 줄 가운데 가장 새 기록의 번호(걸러 내 보이지 않는 줄도 침) */ top: 0,
  /** 첫 쪽 읽기 실패(빈 목록 '0건·기록이 없습니다'로 보이지 않게 그 자리에 까닭 + [다시 시도], #161) */
  err: "",
  t: { sort: "at", desc: true } as TableState,
};
const cond = () => ({ q: S.q.trim(), k: S.act, w: S.ws, from: S.from, to: S.to });

const SEEN = newSeen();
let old = false;
/** 주소의 조건이 바뀌었으면 읽어 들이고, 받은 줄이 없으면 받는다. 다른 화면에 갔다가 다시 들어오면 그사이 생긴 기록을 새로 받는다(새로 고칠 때까지 안 보였다) */
export function ensureLogs(app: App): void {
  old = cameBack(SEEN) || old;
  const q = app.route.q;
  if (qChanged("adminLogs", q)) {
    const next = { q: q.q ?? "", act: q.k ?? "", ws: q.w ?? "", from: q.from ?? "", to: q.to ?? "" };
    if (next.q !== S.q || next.act !== S.act || next.ws !== S.ws || next.from !== S.from || next.to !== S.to) { Object.assign(S, next); S.rows = null; S.err = ""; S.seq++; S.busy = false; } // 조건이 바뀌면 앞 조건의 실패 글도 지우고 새로 받음(#161 두 번째 확인 검수 낮음 5). 받는 중이던 앞 조건의 답은 버린다 — 버리지 않으면 조건은 '전체'인데 거른 줄만 보였다(걷기 01-02)
  }
  if (S.busy) return; // 받는 중이면 끝난 뒤 다시 그리면서 온다
  if (S.rows ? old : old || !S.err) { S.err = ""; void loadLogs(app, false, !!S.rows); }
}

/** 한 장(100건) 받기. more=true 면 지금 받은 마지막 줄 앞의 기록을 이어 붙인다(before_id).
 *  검색은 서버가 기록 원문(영어 칸 이름 등)에서 찾는다. 화면에 보이는 한국어(예: '문항 수'·'수학'·'소라')로도 찾히게
 *  그 말에 해당하는 원래 이름들(terms)을 한 번에 같이 묻고, 받은 줄 중 원문이나 화면 글자에 검색어가 있는 줄만 남긴다. */
// again=true 면 보이던 줄을 둔 채 맨 앞 장만 새로 받아 새 기록을 위에 붙인다([이전 기록 더 보기]로 펼친 줄은 그대로). 그사이 한 장 넘게 생겼으면 사이가 비므로 맨 앞 장부터 다시
async function loadLogs(app: App, more: boolean, again = false): Promise<void> {
  const my = ++S.seq; // 조건을 빨리 바꿔 앞 요청이 늦게 오면 버린다
  S.busy = true;
  if (!more) old = false;
  if (more) app.redraw();
  const q = S.q.trim();
  const terms = logSearchTerms(q, app.me).slice(1); // 맨 앞은 원래 검색어(q 로 따로 보냄)
  try {
    const r = await api<Page>("logList", {
      q, terms, filter_action: S.act, workspace_id: S.ws, from_date: S.from, to_date: S.to, limit: PAGE,
      ...(more ? { before_id: S.cursor, with_actions: false } : {}),
    });
    if (my !== S.seq) return;
    // 다음 장은 서버가 준 마지막 줄 앞부터(아래에서 걸러 내 보이지 않는 줄도 커서에는 친다)
    const add = again && r.rows.some((x) => x.id <= S.top), from = S.top;
    if (!add) { S.cursor = r.rows.at(-1)?.id ?? S.cursor; S.more = r.has_more; }
    if (!more) S.top = r.rows[0]?.id ?? 0;
    S.names = { ...(more || add ? S.names : {}), ...(r.names ?? {}) };
    const lq = q.toLowerCase();
    const hit = (x: Log) => !terms.length || [x.email, x.name, x.action, JSON.stringify(x.detail), logDetailText(x.detail, x.area, x.action, app.me, S.names)]
      .some((t) => (t ?? "").toLowerCase().includes(lq));
    const rows = r.rows.filter(hit);
    if (more) S.rows = [...(S.rows ?? []), ...rows];
    else { S.rows = add ? [...rows.filter((x) => x.id > from), ...(S.rows ?? [])] : rows; S.actions = r.actions; }
  } catch (e) {
    if (my !== S.seq) return;
    if (more || again) toast(errMsg(e), "bad");
    else { S.err = errMsg(e); S.more = false; }
  }
  S.busy = false;
  app.redraw();
}

export function logsMain(app: App): TemplateResult {
  const rows = S.rows;
  const wsName = (id: string | null) => app.me.workspaces.find((w) => w.id === id)?.name ?? "";
  // 휴대폰(767 아래): 내용을 무엇을 칸 아래 줄로 내려 한 칸에(둘러보기 M1 — 따로 두면 누가·무엇을이 폭을 먹어 내용이 옆으로 밀려 안 보임)
  const phone = typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;
  const detail = (r: Log) => html`<span class="log-detail">${logDetail(r.detail, r.area, r.action, app.me, S.names)}</span>`;
  const cols: Col<Log>[] = [
    { key: "at", label: "시각", value: (r) => r.at, cell: (r) => dtcell(r.at) },
    // 누가: 계정 이름(이름이 없는 계정만 이메일). 이메일은 마우스를 올리면 보인다
    { key: "who", label: "누가", left: true, value: (r) => r.name || r.email, cell: (r) => html`<span class="log-who" title=${r.email}>${r.name || r.email}</span>` },
    { key: "action", label: phone ? "무엇을 · 내용" : "무엇을", wrap: phone, value: (r) => r.action, cell: (r) => html`<b>${r.action}</b>${phone ? html`<div class="log-detail-in">${detail(r)}</div>` : nothing}` },
    // 작업공간은 따로 한 칸(한 칸에 한 가지). 조건 줄에서 하나를 골랐으면 모든 줄이 같으므로 칸이 없다. 작업공간이 없는 기록(계정 등)은 빈칸
    ...(S.ws ? [] : [{ key: "ws", label: "작업공간", value: (r: Log) => wsName(r.workspace_id) || null, cell: (r: Log) => html`<span class="log-ws">${wsName(r.workspace_id)}</span>` } as Col<Log>]),
    ...(phone ? [] : [{ key: "detail", label: "내용", wrap: true, value: (r: Log) => JSON.stringify(r.detail), cell: detail } as Col<Log>]),
  ];
  const narrow = ["who", "action", "detail"]; // 좁은 폭 차례(공용 표 opt.narrow): 누가(고정 칸) 다음 무엇을·내용, 시각은 뒤로(H5 — 내용은 무엇을과 같이 읽어야 뜻이 됨)
  const pick = () => { markQ("adminLogs", cond()); S.rows = null; S.err = ""; void loadLogs(app, false); };
  const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
  const period = S.from || S.to ? `${S.from || "처음"} ~ ${S.to || "오늘"}` : "";
  const summary = [S.q.trim() ? `검색: ${S.q.trim()}` : "", S.act || "전체 종류", S.ws ? wsName(S.ws) : "전체 작업공간", period].filter(Boolean).join(" · ");
  const bar = condBar(app, { summary, body: html`
    ${cf(html`<input class="sel" type="search" aria-label="검색" placeholder="이름·이메일·내용 검색" .value=${S.q} @change=${(e: Event) => { S.q = val(e); pick(); }}>`)}
    ${cf(html`<select class="sel" aria-label="종류" @change=${(e: Event) => { S.act = val(e); pick(); }}>
      <option value="">전체 종류</option>${S.actions.map((a) => html`<option .selected=${live(a === S.act)}>${a}</option>`)}</select>`)}
    ${cf(html`<select class="sel" aria-label="작업공간" @change=${(e: Event) => { S.ws = val(e); pick(); }}>
      <option value="">전체 작업공간</option>${app.me.workspaces.map((w) => html`<option value=${w.id} .selected=${live(w.id === S.ws)}>${w.name}</option>`)}</select>`)}
    ${cf(html`<span class="log-period"><input class="sel" type="date" aria-label="시작 날짜" .value=${S.from} max=${S.to || nothing} @change=${(e: Event) => { S.from = val(e); pick(); }}>
      <span aria-hidden="true">~</span><input class="sel" type="date" aria-label="끝 날짜" .value=${S.to} min=${S.from || nothing} @change=${(e: Event) => { S.to = val(e); pick(); }}></span>`, "기간")}` });
  const count = rows ? html`<span class="chip" data-testid="log-count">${rows.length}건${S.more ? " 보는 중" : ""}</span>` : undefined;
  const moreBtn = rows && S.more ? html`<div class="log-more"><button class="btn" data-testid="log-more" ?disabled=${S.busy} @click=${() => loadLogs(app, true)}>
    ${S.busy ? "불러오는 중…" : "이전 기록 더 보기"}</button></div>` : nothing;
  return html`${head({ title: "바뀐 내역", cond: bar, chips: count })}<div class="content">
    <div class="card log-card">${rows ? table(rows, cols, S.t, { redraw: app.redraw, narrow, empty: S.more ? "지금까지 불러온 기록에는 없습니다. 더 앞의 기록은 아직 찾지 않았습니다. [이전 기록 더 보기]를 누르면 이어서 찾습니다." : "조건에 맞는 기록이 없습니다. 검색어·종류·기간을 바꿔 보세요." }) : S.err ? failHere(S.err, () => { S.err = ""; app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`}
    ${moreBtn}</div></div>`;
}
