// 실전특강 › 주간 기록(짜임 문서 docs/화면짜임/실전특강.md 1절 · 부록 A1~A3): 과목 선생님이 수업 뒤 내 반 · 내 과목 학생의 이번 주 기록을 넣는다.
//   보기 셋(조건 줄 맨 앞 탭 — 내신 시험 탭과 같은 자리, 거르는 곳 한 줄): 이번 주(학생 × 항목, weekSheet) · 항목별(학생 × 주차 + 학기 점수, weekItemGrid) · 입력 현황(주차 × 반·과목 n/m, weekStatus).
//   칸을 바꾸면 그 칸만 바로 저장(recordSave · reviewSave) — 연결이 끊겨도 쓴 값은 화면에 두고 보관했다가 다시 보낸다(shared/ui/cell_queue, 옛 성적 입력과 같은 장치).
//   주된 단추 없음(쓰면 바로 저장되는 화면 — 총괄 결정: 화면 종류 '칸 넣기'). 머리 오른쪽에 저장 표시 · [엑셀에서 붙여넣기] · [바뀐 내역].
// 주소: #/<작업공간>/class/<학기>/week/<보기 now|item|fill>/<반>/<과목>/<주차 id[.회차 id] | 항목 | mine·all>
//   한 주에 그 반 · 과목 수업이 둘 이상이면 이번 주 보기 조건 줄에 회차 고르기(날짜 · 요일)가 나오고 고른 회차를 주소에 둔다(주차 id.회차 id — 총괄 결정 12-22)
//   옛 주소 input/<회차>/<반> 은 그 회차가 든 주의 이번 주 보기로, status 는 입력 현황으로 보낸다(view.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { josa } from "../../shared/core/josa";
import { go, href, replaceHash, withQ } from "../../shared/core/route";
import { downloadXlsx, type Sheet as XSheet } from "../../shared/core/xlsx";
import { kstStamp } from "../../shared/core/kst";
import { saveState } from "../../shared/ui/save_state";
import { errMsg, mdw, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { settle } from "../../shell/settle";
import { cameBack, cameBackStale, newSeen } from "../../shell/fresh";
import { cf, head } from "../../shell/layout";
import { classCond, condRow } from "./cond";
import { classLogButton } from "./log";
import { className, noneHere, S, subjName } from "./state";
import { AREA, firstCol, GRID, gridKey, hasRec, type Item, itemsOf, lessonDays, loadGrid, loadSheet, loadStatus, myCol, openWeek, type Pick, refresh, refreshStatus, RQ, SHEET, sheetKey, staffNames, STAT, status, type Status, statusKey, termStaff, toHref, UI, type View, VIEWS, W, weeklyDirty, weekOfSession, weekStaff, type Wk } from "./week_state";
import { outReady } from "./out_ready";
import { weekOrder } from "./kid_name";
import { fillCond, fillView, itemView, pasteDialog } from "./week_more";
import { freshWeek, goneOf, goneSession, pickedFirst } from "./week_gone";
import { nowView } from "./week_now";
import { nextWaitLine } from "./next_wait";
import { SEL_FIT, SEL_LONG } from "./syllabus";

export { clearWeekQueue } from "./week_state";

const SEEN = newSeen(), AWAY = newSeen();
export function weekMain(app: App, parts: string[]): TemplateResult {
  // 떠났다가 다시 열거나 보기를 바꾸면 새로 받는다: 한 항목씩에서 고친 값 · 되돌린 값 · 다른 화면에서 옮긴 반이 한 주씩에 옛 표로 남아 있고, 그 칸을 고치면 '다른 분이 바꿨다'고 묻던 것(전수조사 26번)
  const back = cameBack(SEEN, parts[0] ?? "now");
  if (back) { W.key = ""; W.gkey = ""; }
  const away = cameBack(AWAY); // 다른 화면에 다녀옴(보기를 바꾼 것은 빼고)
  if (W.skey !== statusKey(S.termId)) void loadStatus(app, S.termId);
  // 입력 현황은 칸 수(n/m)를 보이므로, 받은 뒤 칸을 저장했으면(weeklyDirty — 다른 보기 · 다른 창에서 넣은 것 포함) 들어올 때 새로 받는다(보이는 표는 둔 채).
  //   다른 보기(주간 입력 · 항목별)는 주차 목록만 쓰므로 저장마다 다시 받지 않는다(걷기 12-23 — 출석을 넣고 입력 현황에 와도 0/3 그대로였다)
  else if (parts[0] === "fill" && [back, cameBackStale(STAT), W.sdirty !== weeklyDirty.n].some(Boolean) && W.st) void loadStatus(app, S.termId, true);
  // 주소에 주가 없으면(왼쪽 메뉴로 들어옴) 기록이 있는 주를 보고 열 주를 정하므로, 그사이 저장한 것이 있거나 다른 화면에 다녀왔으면(다른 분이 넣었을 수 있음) 먼저 새로 받는다
  else if ((parts[0] ?? "now") === "now" && !parts[3] && W.st && (away || W.sdirty !== weeklyDirty.n)) void loadStatus(app, S.termId);
  else if (away && W.st) void refreshStatus(app);
  const st = W.st;
  // 쓰면 바로 저장 글(auto)은 고칠 수 있는 분에게만 — 열람 계정에는 숨김(총괄 12-21)
  const shell = (body: TemplateResult, o: { cond?: TemplateResult; actions?: TemplateResult } = {}) =>
    html`${head({ title: "주간 기록", cond: o.cond ?? classCond(app), actions: o.actions,
      save: saveState(UI.pend ? "saving" : UI.failed || RQ.size ? "failed" : W.saved ? "saved" : "", { detail: UI.pend ? "" : W.saved, retry: RQ.size ? () => void RQ.retryNow().then(() => { status(); app.redraw(); }) : undefined, auto: parts[0] !== "fill" && can(app, "scores_weekly", "editor") && !noneHere(app, "scores_weekly") }) })}
    <div class="content">${noWeek(app, st)}${nextWaitLine(app, "week")}${body}</div>`;
  if (W.serr) return shell(html`<div class="card"><div class="empty">${W.serr}<br><button class="btn" style="margin-top:var(--sp-3)" @click=${() => loadStatus(app, S.termId)}>다시 불러오기</button></div></div>`);
  if (!st) return shell(html`<div class="loading">불러오는 중…</div>`);
  if (!st.weeks.length) {
    return shell(html`<div class="card"><div class="empty">이 학기에 아직 주차가 없습니다. 시간표에서 [여러 주 수업 한꺼번에 만들기]를 하거나 회차에 주차 이름을 넣으면 같은 이름의 주차가 진도에도 생겨 여기에 나옵니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "detail")}>시간표로 가기</a></div>` : nothing}</div></div>`);
  }
  if (!st.cols.length) {
    return shell(html`<div class="card"><div class="empty">이 학기에 수업 칸(반 · 과목)이 없습니다. 시간표에서 수업을 먼저 넣습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "detail")}>시간표로 가기</a></div>` : nothing}</div></div>`);
  }
  // 주소 읽기 · 빈 칸 채우기(바꾸면 주소를 고쳐 쓴다 — 새로 고쳐도 같은 표)
  const [v0, c0, s0, x0] = parts;
  const view: View = VIEWS.some(([k]) => k === v0) ? v0 as View : "now";
  // 주소에 적힌 반 · 과목 · 주 · 항목이 목록에서 빠졌으면 다른 것으로 넘어가지 않고 알린다(입력 현황은 모든 반을 보이고 칠 칸이 없다)
  const gone = view === "fill" ? null : goneOf(app, st, view, c0, s0, x0 ?? "");
  if (gone) return shell(gone);
  const fc = firstCol(st)!;
  let cls = Number(c0) || 0, sub = Number(s0) || 0;
  if (!st.cols.some((c) => c.class_id === cls)) { cls = fc.class_id; sub = fc.subject_id; }
  if (!st.cols.some((c) => c.class_id === cls && c.subject_id === sub)) sub = st.cols.find((c) => c.class_id === cls)!.subject_id;
  let x = x0 ?? "";
  if (view === "now") {
    const old = /^s(\d+)$/.exec(x)?.[1], m = /^(\d+)(?:\.(\d+))?$/.exec(x);
    const w0 = old ? weekOfSession(st, Number(old)) : m ? st.weeks.find((k) => k.id === Number(m[1])) : undefined;
    const w = w0 ?? openWeek(st, cls, sub)!;
    let sid = w0 ? Number(old ?? m?.[2] ?? 0) : 0;
    // 그 주의 첫 회차면 주소에 회차를 붙이지 않는다(옛 주소 input/<회차> · 달력 · 홈 링크가 늘 첫 회차 꼴 그대로 — 회차가 둘 이상인 주의 뒤 회차만 붙음)
    if (sid && firstSid(w, cls, sub) === sid) { pickedFirst(cls, sub, w.id, sid); sid = 0; }
    x = sid ? `${w.id}.${sid}` : String(w.id);
  } else if (view === "item") x = itemsOf(st.modes).some(([k]) => k === x) ? x : "att";
  else x = x === "all" || x === "mine" ? x : st.cols.some((c) => myCol(st, c)) ? "mine" : "all";
  const p: Pick = { view, cls, sub, x };
  if (v0 !== view || Number(c0) !== cls || Number(s0) !== sub || x0 !== x) { if (!x0) freshWeek(); if (parts.length < 4) settle(app, toHref(app, p)); else replaceHash(toHref(app, p)); return html`<div class="loading">불러오는 중…</div>`; }

  // 보기 탭(이번 주 · 항목별 · 입력 현황): 조건 줄 맨 앞(lead). 반 · 과목은 보기를 바꿔도 그대로
  const vt = html`<div class="seg" role="tablist" aria-label="보기">${VIEWS.map(([k, l]) => html`<button role="tab" class=${k === view ? "on" : ""} aria-selected=${k === view ? "true" : "false"}
    @click=${() => { location.hash = toHref(app, { view: k, cls, sub, x: k === view ? x : "" }); }}>${l}</button>`)}</div>`;
  if (view === "fill") {
    return shell(fillView(app, st, p), { cond: fillCond(app, p, vt),
      actions: can(app, AREA, "admin") ? html`<button class="btn" @click=${() => void backup(app)}>학기 기록 전체 엑셀로 내보내기</button>` : undefined });
  }
  const cond = pickCond(app, st, p, vt);
  if (view === "item") {
    if (cameBackStale(GRID) && W.gkey === gridKey(cls, sub, x as Item) && W.grid) { W.grid = null; void loadGrid(app, cls, sub, x as Item, true); }
    if (W.gkey !== gridKey(cls, sub, x as Item)) void loadGrid(app, cls, sub, x as Item);
    const g = W.gkey === gridKey(cls, sub, x as Item) ? W.grid : null;
    return shell(W.gerr ? retryCard(W.gerr, () => loadGrid(app, cls, sub, x as Item)) : !g ? html`<div class="loading">불러오는 중…</div>` : itemView(app, { ...g, rows: weekOrder(g.rows) }, p),
      { cond, actions: logBtn(app, null, cls) });
  }
  const [wk, sid] = weekSid(x);
  // 옛 명단에 쓰지 않게 보던 표는 치우고 받는다(서버가 막아 칸에 남은 표시는 그대로)
  if (cameBackStale(SHEET) && W.key === sheetKey(cls, sub, wk, sid) && W.sheet) { W.sheet = null; void loadSheet(app, cls, sub, wk, true, sid); }
  if (W.key !== sheetKey(cls, sub, wk, sid)) {
    void loadSheet(app, cls, sub, wk, false, sid);
    if (W.sdirty !== weeklyDirty.n) void loadStatus(app, S.termId, true); // 주 고르기의 '기록 있음'도 방금 저장한 것까지
  }
  const sh = W.key === sheetKey(cls, sub, wk, sid) ? W.sheet : null;
  const moved = sh && !W.err ? goneSession(app, sh, p, wk, sid) : null;
  if (moved) return shell(moved, { cond });
  const ed = !!sh?.can_edit;
  return shell(W.err ? retryCard(W.err, () => loadSheet(app, cls, sub, wk, false, sid)) : !sh ? html`<div class="loading">불러오는 중…</div>` : nowView(app, { ...sh, rows: weekOrder(sh.rows) }, p),
    { cond,
      actions: html`${logBtn(app, sh?.cell?.session_id ?? null, cls)}${ed && sh?.cell && sh.rows.length ? html`<button class="btn" @click=${() => pasteDialog(app, { ...sh, rows: weekOrder(sh.rows) }, cls)}>엑셀에서 붙여넣기</button>` : nothing}` });
}

/** 엑셀 백업(관리 권한만, 옛 입력 현황 화면에서 옮김 — 결정 4): 서버가 시트 자료를 주면 브라우저에서 .xlsx 로 만들어 내려받는다(연락처는 안 들어감). */
async function backup(app: App): Promise<void> {
  const term = S.termId;
  if (!(await outReady("내보내기", () => S.termId === term))) return;
  try {
    const d = await api<{ term: string; sheets: XSheet[] }>("weeklyBackup", { term_id: term });
    const name = `실전특강_${d.term.replace(/[\\/:*?"<>|]/g, " ").trim() || "학기"}_백업_${kstStamp()}.xlsx`;
    downloadXlsx(name, d.sheets);
    toast(`${josa(name, "을")} 내려받습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}
/** 그 주(주차 이름) 그 반 · 과목의 첫 수업 회차 id(없으면 0) — 서버 weekSheet 의 첫 칸과 같은 차례(날짜 · 시작 · 번호) */
function firstSid(w: Wk, cls: number, sub: number): number {
  const ss = (S.term?.sessions ?? []).filter((s) => s.kind === "class" && s.week_label === w.label && s.cells.some((c) => c.class_id === cls && c.subject_id === sub))
    .sort((a, b) => a.on_date.localeCompare(b.on_date) || a.start_t.localeCompare(b.start_t) || a.id - b.id);
  return ss[0]?.id ?? 0;
}
/** 이번 주 보기 주소 끝(주차 id[.회차 id]) → [주차 id, 회차 id(0 = 첫 회차)] */
const weekSid = (x: string): [number, number] => { const [a, b] = x.split("."); return [Number(a) || 0, Number(b) || 0]; };
/** 정할 것이 남은 수업 회차(주차 · 과목 — 서버 weekStatus todo, 홈 할 일과 같은 수)는 세 보기에 나오지 않으므로 위에 알린다(총괄 결정 12-21 · 12-26) */
function noWeek(app: App, st: Status | null): TemplateResult | typeof nothing {
  const t = st?.todo;
  if (!t?.n) return nothing;
  return html`<div class="callout al-in" role="status" data-testid="no-week">과목이나 주차가 비어 있는 수업 ${t.n}개(${[t.week ? `주차 없음 ${t.week}` : "", t.subject ? `과목 없음 ${t.subject}` : ""].filter(Boolean).join(" · ")}) — 시간표에서 정하면 여기에 보입니다
    ${can(app, "class", "viewer") ? html`<a class="btn" href=${withQ(href(app.ws, "class", String(S.termId), "detail"), { todo: "1" })}>시간표로 가기</a>` : nothing}</div>`;
}
const retryCard = (msg: string, again: () => void) => html`<div class="card"><div class="empty">${msg}<br><button class="btn" style="margin-top:var(--sp-3)" @click=${again}>다시 불러오기</button></div></div>`;
const logBtn = (app: App, sid: number | null, cls: number) => classLogButton(app, "weekly", () => { weeklyDirty.n++; refresh(app); },
  sid ? { session_id: sid, class_id: cls, extra: className(cls) } : { class_id: cls, extra: className(cls) });

/** 조건 줄(이번 주 · 항목별): 보기 탭(lead) · 주 또는 항목 · 반 · 과목(고르기 칸 — 좁은 화면은 '바꾸기' 안) */
function pickCond(app: App, st: Status, p: Pick, vt: TemplateResult): TemplateResult {
  // 반 · 과목을 바꾸면 고른 회차는 놓는다(그 반 · 과목의 첫 회차부터)
  const to = (q: Partial<Pick>) => go(app.ws, "class", String(S.termId), "week", q.view ?? p.view, String(q.cls ?? p.cls), String(q.sub ?? p.sub),
    q.x ?? (p.view === "now" && (q.cls != null || q.sub != null) ? String(weekSid(p.x)[0]) : p.x));
  const clsIds = [...new Set(st.cols.map((c) => c.class_id))];
  const subs = st.cols.filter((c) => c.class_id === p.cls);
  // 반을 바꾸면 같은 과목(그 반에 없으면 그 반의 첫 과목)
  const toCls = (c: number) => to({ cls: c, sub: st.cols.some((k) => k.class_id === c && k.subject_id === p.sub) ? p.sub : st.cols.find((k) => k.class_id === c)!.subject_id });
  const pickOne = (label: string, items: [number, string][], cur: number, on: (v: number) => void) => cf(html`<select class="sel fit" style=${SEL_FIT} aria-label=${label} @change=${(e: Event) => on(Number((e.target as HTMLSelectElement).value))}>
    ${items.map(([v, l]) => html`<option value=${String(v)} .selected=${live(v === cur)}>${l}</option>`)}</select>`, label);
  let first: TemplateResult, sum: string, short: string | undefined;
  if (p.view === "now") {
    const [wk] = weekSid(p.x);
    const w = st.weeks.find((k) => k.id === wk)!;
    // 날짜 = 고른 반 · 과목의 그 주 수업 날(셋부터는 '외 n일'). 그 주에 수업이 없으면 '수업 없음'(총괄 결정 12-29 — 모든 반 · 과목을 합친 첫날이 보이던 것)
    const lab = (k: Wk) => { const ds = lessonDays(st, k, p.cls, p.sub); return `${k.label} · ${ds.length ? `${ds.slice(0, 2).map(mdw).join(", ")}${ds.length > 2 ? ` 외 ${ds.length - 2}일` : ""}` : "수업 없음"}`; };
    const now = W.sheet && W.sheet.week.id === wk && W.sheet.cell?.class_id === p.cls && W.sheet.cell?.subject_id === p.sub ? W.sheet.fill.done > 0 : false; // 보고 있는 표에서 방금 넣은 것
    const rec = (k: Wk) => (hasRec(st, k, p.cls, p.sub) || k.id === wk && now ? " · 기록 있음" : "");
    // 주 고르기는 글자 폭대로(.fit — '2주차 · 11-14 (토)' 가 잘리지 않게, 총괄 12-22)
    first = cf(html`<select class="sel fit" style=${SEL_LONG} aria-label="주" @change=${(e: Event) => to({ x: (e.target as HTMLSelectElement).value })}>
        ${st.weeks.map((k) => html`<option value=${String(k.id)} .selected=${live(k.id === w.id)}>${lab(k)}${rec(k)}</option>`)}</select>`, "주");
    // 회차 고르기: 이 주 이 반 · 과목 수업이 둘 이상일 때만(하나면 지금과 같음). 고른 회차의 기록을 보이고 넣는다
    const sh = W.sheet && W.sheet.week.id === wk && W.sheet.cell?.class_id === p.cls && W.sheet.cell?.subject_id === p.sub ? W.sheet : null;
    const ss = sh?.sessions ?? [];
    const sLab = (s: { on_date: string; start_t: string }) => `${mdw(s.on_date)}${s.start_t ? ` ${s.start_t}` : ""}`;
    if (sh?.cell && ss.length > 1) {
      first = html`${first}${cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="회차" @change=${(e: Event) => to({ x: (e.target as HTMLSelectElement).value })}>
        ${ss.map((s) => html`<option value=${`${wk}.${s.session_id}`} .selected=${live(s.session_id === sh.cell!.session_id)}>${sLab(s)}</option>`)}</select>`, "회차")}`;
    }
    const cur = sh?.cell && ss.length > 1 ? ` · ${sLab(sh.cell)}` : "";
    sum = `${lab(w)}${cur} · ${className(p.cls)} · ${subjName(p.sub)}`;
    short = `${w.label}${cur} · ${className(p.cls)} · ${subjName(p.sub)}`;
  } else {
    first = cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="항목" @change=${(e: Event) => to({ x: (e.target as HTMLSelectElement).value })}>
      ${itemsOf(st.modes).map(([k, l]) => html`<option value=${k} .selected=${live(k === p.x)}>${l}</option>`)}</select>`, "항목");
    sum = `${itemsOf(st.modes).find(([k]) => k === p.x)?.[1] ?? ""} · ${className(p.cls)} · ${subjName(p.sub)}`;
  }
  // 선생님 이름 = 보고 있는 주에 맡은 분(학기 도중 바뀌어도 전 주에는 그때 선생님). 여러 주를 보는 항목별은 맡은 차례로 모두
  const tchOf = (s: number) => staffNames(p.view === "now" ? weekStaff(st, st.weeks.find((k) => k.id === weekSid(p.x)[0]), p.cls, s) : termStaff(st, p.cls, s));
  return classCond(app, { summary: sum, short, lead: vt, body: condRow(html`${first}
    ${pickOne("반", clsIds.map((c) => [c, className(c)]), p.cls, toCls)}
    ${pickOne("과목", subs.map((c) => [c.subject_id, `${subjName(c.subject_id)}${tchOf(c.subject_id) ? ` · ${tchOf(c.subject_id)}` : ""}`]), p.sub, (s) => to({ sub: s }))}`) }); // 고르기를 왼쪽에 붙임(총괄 12-20)
}
