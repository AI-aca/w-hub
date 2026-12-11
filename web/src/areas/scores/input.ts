// 모의고사 › 성적 입력(원본 L904~L1087): 학생 한 줄 × 문항 한 칸. 칸을 바꾸면 그 칸만 바로 저장한다.
// 여러 분이 같은 시험을 동시에 넣어도 다른 칸은 서로 지우지 않는다. 같은 칸을 그사이 다른 분이 바꿨으면 서버가 거절하고 알린다.
// 만점 초과·음수·숫자 아님은 저장하지 않고 알린다(D-04, Q-05). 쓰던 글은 shared/ui/drafts.ts 가 저장이 끝날 때까지 지킨다.
// 0점은 0, 미응시는 빈칸(빈칸은 평균·순위에서 빠짐). 자동 계산 열(영역 점수·과목 계·총계)은 계산 파일(서버와 같은 파일)로 낸다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { guard } from "lit-html/directives/guard.js";
import { api, ApiError } from "../../shared/core/api";
import { cellQueue, type Held } from "../../shared/ui/cell_queue";
import { checkScore, f1, fmax } from "../../shared/core/mock_calc";
import { drafts } from "../../shared/ui/drafts";
import { saveState } from "../../shared/ui/save_state";
import { ask, errMsg, openDialog, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { busy, calcOf, dropCalc, GRADES, type Item, labelOf, loadList, loadSheet, M, saving, type Sheet, type Subj, SUBJ_KO, type Taker, visible } from "./state";

const D = drafts();
const VKEY = "whub.mock.view";
type V = Subj | "all";
const UI = { view: ((): V => { try { const v = localStorage.getItem(VKEY); return v === "sci" || v === "all" ? v : "math"; } catch { return "math"; } })(), pend: 0, saved: "", failed: false };
const setView = (v: V) => { UI.view = v; try { localStorage.setItem(VKEY, v); } catch { /* 저장 불가 브라우저 */ } };
const hm = () => new Date().toTimeString().slice(0, 5);
/** 문항 머리의 영역 이름: 두 글자까지는 그대로(대수·기하·물리), 더 길면 첫 글자(생명과학 → 생) */
const areaShort = (a: string) => (a.length > 2 ? a.slice(0, 1) : a);

/** 같은 시험에서 보기(수학만·과학만·전체·과거 자료용 센터)를 바꾸면 큰 입력표(150명 × 400문항 = 6만 칸)를 한 번에 다 그리지 않는다:
 *  위쪽 줄(약 3,000칸)을 먼저 그려 바로 보이게 하고, 나머지는 그림 한 번마다 두 배씩 이어 그린다(품질 D3: '전체' 바꾸기 3초 안).
 *  시험을 처음 열 때는 전처럼 한 번에 그린다(나눠 그리면 다 그리기까지 오히려 늦어짐). 같은 시험·같은 보기에서는 다시 처음부터 그리지 않는다. */
const GROW = { key: "", n: 0, step: 0, wait: false, gen: 0 };
const CHUNK_CELLS = 3000;
/** 다음 그림이 끝난 뒤(그림 두 번: 첫 번째 직전에 지금 줄이 그려지고, 두 번째에서 이어 그림) */
const nextPaint = () => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));
function shownRows(app: App, exam: number, view: string, total: number, perRow: number): number {
  const key = `${exam}|${view}`;
  if (GROW.key !== key) {
    const sameExam = GROW.key.startsWith(`${exam}|`);
    GROW.key = key; GROW.step = Math.max(5, Math.floor(CHUNK_CELLS / Math.max(1, perRow)));
    GROW.n = sameExam ? GROW.step : Infinity;
    // 앞 보기의 이어 그리기는 버린다(번호 gen 이 바뀌면 그 콜백은 아무것도 하지 않음). 기다림 표시도 풀어 새 보기가 처음부터 이어 그리게 한다.
    // (전에는 앞 콜백이 기다림만 풀고 다시 그리지 않아, 그리기 도중 보기를 또 바꾸면 위쪽 몇 줄에서 멈췄음 — 검수 PR #38-3)
    GROW.gen++; GROW.wait = false;
  }
  if (GROW.n < total && !GROW.wait) {
    GROW.wait = true;
    const gen = GROW.gen;
    void nextPaint().then(() => { if (gen !== GROW.gen) return; GROW.wait = false; GROW.step *= 2; GROW.n += GROW.step; app.redraw(); }); // 그린 줄이 화면에 보인 뒤 다음 줄
  }
  return Math.min(total, GROW.n);
}
const keyOf = (t: Taker, it: Item) => `${M.id}:${t.id}:${it.id}`;
const str = (v: number | null) => (v == null ? "" : String(v));

/** 내가 저장해서 오른 변경 번호는 내 화면에도 반영(하나만 올랐을 때만 — 그사이 다른 분 저장이 끼었으면 5초 확인이 다시 받는다) */
function myRevs(s: Sheet, r?: Record<Subj, number>): void {
  if (!r) return;
  for (const k of ["math", "sci"] as Subj[]) if (r[k] === s.exam.revs[k] + 1) s.exam.revs[k] = r[k];
}

/** 저장된 값을 지금 화면 자료(M.sheet)에 얹는다 — 저장하는 사이 새로 받기로 자료가 바뀌었어도 응시 줄·문항 번호로 찾아서 */
function setVal(aid: number, iid: number, v: number | null): void {
  const s = M.sheet;
  if (!s) return;
  const t = s.takers.find((x) => x.id === aid);
  for (const sb of ["math", "sci"] as Subj[]) {
    const i = s.items[sb].findIndex((x) => x.id === iid);
    if (t && i >= 0) { (sb === "math" ? t.m : t.s)[i] = v; dropCalc(s); }
  }
}

/** 연결이 끊겨 못 보낸 칸(원본 L617 처럼 버리지 않고 보관했다가 5초마다·'다시 시도'로 다시 보냄). 쓰던 글은 drafts 가 계속 보여 준다.
 *  보관·다시 보내기·로그인/작업공간 묶기·서버 오류 3번 멈춤은 shared/ui/cell_queue.ts(내신 입력표와 같은 장치). */
interface Q extends Held { app: App; aid: number; iid: number; before: number | null }
const RQ = cellQueue<Q>({
  what: "모의고사",
  put: async (q) => {
    const r = await saving(q.app, () => api<{ value: number | null; revs: Record<Subj, number> }>("mockCell", { ws: q.ws, id: q.exam, attempt_id: q.aid, item_id: q.iid, value: q.raw, from: q.before }));
    if (M.id === q.exam) { setVal(q.aid, q.iid, r.value); if (M.sheet) myRevs(M.sheet, r.revs); }
    D.saved(q.key, q.raw); touch(q.aid);
    return r.value;
  },
  dropped: (q) => { D.drop(q.key); touch(q.aid); },
  skipped: (q) => { D.saved(q.key, q.raw); touch(q.aid); },
  failed: async (q, e) => { if (e instanceof ApiError && e.code === "cell_conflict" && M.id === q.exam) await loadSheet(q.app, M.id, true); },
  busy,
  cleared: () => { UI.failed = false; UI.saved = ""; },
});
/** 보관을 모두 비운다(작업공간을 바꿀 때. 로그인이 바뀌면 cell_queue 가 스스로 비운다). 남은 칸이 있었으면 알린다. */
export const clearQueue = (why: string): void => RQ.clear(why);
function status(): void {
  if (RQ.size) { UI.failed = true; UI.saved = RQ.stuck ? `⚠ 저장 못 한 칸 ${RQ.size}개 · 서버 오류 — 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요` : `⚠ 저장 실패 ${RQ.size}칸 · 연결되면 다시 보냅니다(이 탭을 닫거나 새로 고치면 사라집니다)`; }
  else if (UI.failed) {
    // 보관이 비었어도 마지막 저장이 성공일 때만 '저장됨'(버렸거나 충돌로 끝났으면 실패로 남긴다 — PR #80 검수 R-3)
    if (RQ.last === "ok") { UI.failed = false; UI.saved = `✓ 자동 저장됨 ${hm()}`; } else UI.saved = "⚠ 저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요";
  }
}
/** 화면 머리 오른쪽 저장 표시(공용 부품 하나). 서버가 답한 뒤에만 '저장됨' */
export const mockSave = (app: App) => saveState(UI.pend ? "saving" : UI.failed || RQ.size ? "failed" : UI.saved ? "saved" : "",
  { detail: UI.saved.replace(/^[✓⚠] /, ""), retry: RQ.size ? () => void retryNow(app) : undefined });
export async function retryNow(app: App): Promise<void> {
  await RQ.retryNow();
  status(); app.redraw();
}
const armRetry = (app: App): void => RQ.arm(() => { status(); app.redraw(); });

/** 줄마다 '다시 그리기 표시': 그 줄 칸의 보관 글을 버리거나 저장 상태가 바뀌면 올린다(값이 그대로여도 그 줄을 다시 그리게) */
const TOUCH = new Map<number, number>();
const touch = (aid: number) => TOUCH.set(aid, (TOUCH.get(aid) ?? 0) + 1);
/** 보이는 줄·열(입력표와 붙여넣기가 같이 씀) */
function layout(s: Sheet) {
  const subs: Subj[] = UI.view === "all" ? ["math", "sci"] : [UI.view];
  const rows = s.takers.filter(visible);
  const cols: [Subj, number][] = subs.flatMap((sb) => s.items[sb].map((_, i) => [sb, i] as [Subj, number]));
  return { subs, rows, cols };
}

/** 칸 저장. 줄을 다시 그리지 않고 넘길 수 있어(guard) 그린 때의 자료 대신 지금 자료(M.sheet)에서 응시 줄·문항을 번호로 찾는다 */
async function saveCell(app: App, aid: number, subj: Subj, idx: number, el: HTMLInputElement): Promise<void> {
  const s = M.sheet, t = s?.takers.find((x) => x.id === aid);
  if (!s || !t || !s.items[subj][idx]) return;
  touch(aid);
  const it = s.items[subj][idx], key = keyOf(t, it), raw = el.value.trim();
  const before = (subj === "math" ? t.m : t.s)[idx];
  const c = checkScore(raw, it.max);
  if (!c.ok) { D.drop(key); toast(`${labelOf(t)} ${SUBJ_KO[subj]} ${it.no}번: ${c.err}이라 저장하지 않았습니다.`, "bad"); app.redraw(); return; }
  if (c.v === before && !RQ.has(key)) { D.drop(key); app.redraw(); return; }
  const q: Q = { key, app, aid: t.id, iid: it.id!, label: `${labelOf(t)} ${SUBJ_KO[subj]} ${it.no}번`, raw, before: (RQ.current(key)?.before as number | null | undefined) ?? before, ...RQ.stamp(), exam: M.id, fails: 0 };
  if (!RQ.has(key)) D.sending(key); // 보관 중인 칸을 다시 고치면 보관 글만 바꿔 보낸다(보관은 저장 끝까지 유지)
  UI.pend++; app.redraw();
  try {
    const r = await RQ.send(q);
    if (r === "ok") { UI.saved = `✓ 자동 저장됨 ${hm()}`; UI.failed = false; }
    if (r === "offline") { toast("저장하지 못했습니다(연결 끊김·서버 오류). 쓴 값은 보관했다가 다시 보냅니다.", "bad"); armRetry(app); }
  } finally { UI.pend--; status(); app.redraw(); }
}

/** 엑셀 붙여넣기(원본 B-30): 탭으로 나뉜 여러 줄을 지금 칸부터 보이는 문항 열 순서대로. 하나라도 틀리면 아무것도 넣지 않고 서버가 목록으로 알린다. */
async function paste(app: App, r0: number, c0: number, e: ClipboardEvent): Promise<void> {
  const text = e.clipboardData?.getData("text") ?? "";
  if (!/[\t\n]/.test(text.trim())) return; // 한 칸짜리는 평소 입력처럼
  e.preventDefault();
  const s = M.sheet;
  if (!s) return;
  const { rows, cols } = layout(s);
  const lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
  // 칸마다 지금 화면 값(from)을 같이 보낸다: 그사이 다른 분이 바꾼 칸이 있으면 서버가 아무것도 넣지 않고 그 칸들을 알린다(칸 단위 저장과 같은 규칙)
  const cells: { attempt_id: number; item_id: number | null; value: string; from: number | null }[] = [];
  let skipped = 0;
  lines.forEach((vals, i) => vals.forEach((v, j) => {
    const t = rows[r0 + i], col = cols[c0 + j];
    if (!t || !col) { skipped++; return; }
    cells.push({ attempt_id: t.id, item_id: s.items[col[0]][col[1]].id, value: v.trim(), from: (col[0] === "math" ? t.m : t.s)[col[1]] });
  }));
  if (!cells.length) return;
  if (cells.length > MAX_PASTE) { toast(`한 번에 붙여넣을 수 있는 칸은 ${MAX_PASTE}칸까지입니다(이번 ${cells.length}칸). 아무것도 넣지 않았습니다. 나눠서 붙여넣어 주세요.`, "bad"); return; }
  UI.pend++; app.redraw();
  try {
    const r = await saving(app, () => api<Sheet & { changed: number }>("mockPaste", { id: M.id, cells }));
    M.sheet = r;
    UI.saved = `✓ ${cells.length}칸 붙여넣음(바뀐 칸 ${r.changed}) ${hm()}`;
    toast(`${cells.length}칸을 붙여넣어 저장했습니다(바뀐 칸 ${r.changed}).`, "ok"); // 저장 표시는 세 가지 말뿐이라 붙여넣은 칸 수는 알림으로
    if (skipped) toast(`표 밖으로 넘친 ${skipped}칸은 넣지 않았습니다.`);
  } catch (err) {
    toast(errMsg(err), "bad");
    if (err instanceof ApiError && err.code === "cell_conflict") await loadSheet(app, M.id, true);
  } finally { UI.pend--; app.redraw(); }
}
/** 한 번에 붙여넣을 수 있는 칸 수(서버 mockPaste 와 같음) */
const MAX_PASTE = 5000;

function move(e: KeyboardEvent, r: number, c: number): void {
  const el = e.target as HTMLInputElement, len = el.value.length;
  let to: [number, number] | null = null;
  if (e.key === "Enter" || e.key === "ArrowDown") to = [r + 1, c];
  else if (e.key === "ArrowUp") to = [r - 1, c];
  else if (e.key === "ArrowRight" && el.selectionStart === len) to = [r, c + 1];
  else if (e.key === "ArrowLeft" && el.selectionStart === 0) to = [r, c - 1];
  if (!to) return;
  const next = document.querySelector<HTMLInputElement>(`input[data-r="${to[0]}"][data-c="${to[1]}"]`);
  if (next) { e.preventDefault(); next.focus(); next.select(); }
}

export function inputMain(app: App, s: Sheet): TemplateResult {
  const ed = can(app, "scores_mock", "editor"), adm = can(app, "scores_mock", "admin");
  const k = calcOf(s);
  const { subs, rows, cols } = layout(s), hidden = s.takers.length - rows.length;
  const idxOf = new Map(s.takers.map((t, i) => [t.id, i]));
  // 문항 칸(52px)에 들어가는 두 글자까지는 영역 이름 그대로, 더 길면 첫 글자 + 표 위 풀이 한 줄(마우스를 올려도 전체 이름)
  const shortened = [...new Set(cols.map(([sb, i]) => s.items[sb][i].area).filter((a) => a.length > 2))];
  const areaCols = subs.flatMap((sb) => [...s.exam.areas[sb].map((a, ai) => ({ sb, ai, label: a })), { sb, ai: -1, label: `${SUBJ_KO[sb]} 합계` }]);
  const amax = (sb: Subj, ai: number) => (ai < 0 ? (sb === "math" ? k.max.mt : k.max.st) : (sb === "math" ? k.max.m : k.max.s)[ai]);
  const aval = (sb: Subj, ai: number, ri: number) => { const r = k.rows[ri]; return ai < 0 ? (sb === "math" ? r.mt : r.st) : (sb === "math" ? r.m : r.s)[ai]; };
  const ia = (sb: Subj, i: number) => (sb === "math" ? k.itemAvg.m : k.itemAvg.s)[i];
  const noItems = !s.items.math.length && !s.items.sci.length;
  // 칸 너비를 정해 두면(table-layout: fixed) 평균·합계 글자가 바뀌어도 브라우저가 수만 칸 표 전체의 너비를 다시 재지 않는다(150명 × 200문항에서 저장마다 멈추던 원인)
  const colW = [40, 110, 84, 64, ...cols.map(() => 52), ...areaCols.map(() => 66), ...(subs.length === 2 ? [66] : []), ...(ed ? [48] : [])];
  const shown = shownRows(app, M.id, `${UI.view}|${M.showPast}`, rows.length, colW.length);
  return html`<div class="content">
    <div class="pickbar">
      <div class="seg" role="tablist" aria-label="보기">${(["math", "sci", "all"] as V[]).map((v) => html`<button role="tab" class=${UI.view === v ? "on" : ""} @click=${() => { setView(v); app.redraw(); }}>${v === "all" ? "전체" : `${SUBJ_KO[v]}만`}</button>`)}</div>
      ${ed ? html`<button class="btn sm" @click=${() => addDialog(app)}>+ 학생 넣기</button>` : nothing}
      ${hidden || M.showPast ? html`<label class="note" style="display:flex;gap:4px;align-items:center"><input type="checkbox" .checked=${M.showPast} @change=${(e: Event) => { M.showPast = (e.target as HTMLInputElement).checked; app.redraw(); }}> 과거 자료용 센터 보기(${hidden || s.takers.filter((t) => t.keep || t.center_kind === "past").length}줄)</label>` : nothing}
      <div class="sp"></div>
      ${M.fresh ? html`<span class="note" aria-live="polite">${M.fresh}</span>` : nothing}
    </div>
    ${noItems ? html`<div class="card"><div class="empty">문항이 아직 없습니다. ${adm ? "[시험 설정] 탭에서 문항·배점을 먼저 입력하세요." : "관리 권한이 있는 분이 시험 설정에서 문항을 넣으면 입력할 수 있습니다."}</div></div>` : html`
    ${shortened.length ? html`<p class="note" style="margin:0 0 6px">문항 아래 영역 줄임: ${shortened.map((a) => `${areaShort(a)} = ${a}`).join(" · ")} (칸에 마우스를 올리면 전체 이름)</p>` : nothing}
    <div class="gridwrap tbox"><table class="g mk fixed" style=${`width:${colW.reduce((a, b) => a + b, 0)}px`}>
      <colgroup>${colW.map((w) => html`<col style=${`width:${w}px`}>`)}</colgroup>
      <thead>
        <tr><th class="fx" rowspan="4" style="left:0">번호</th><th class="fx" rowspan="4" style="left:40px;min-width:96px">이름</th><th rowspan="4">센터</th><th rowspan="4">학년</th>
          ${cols.map(([sb, i]) => html`<th class=${sb}>${s.items[sb][i].no}</th>`)}
          ${areaCols.map((a) => html`<th rowspan="2" class="sumh ${a.sb}">${a.label}</th>`)}${subs.length === 2 ? html`<th rowspan="2" class="sumh">총계</th>` : nothing}${ed ? html`<th rowspan="4"></th>` : nothing}</tr>
        <tr>${cols.map(([sb, i]) => html`<th class=${sb} title=${s.items[sb][i].area}>${areaShort(s.items[sb][i].area) || "-"}</th>`)}</tr>
        <tr class="mx">${cols.map(([sb, i]) => html`<th>${fmax(s.items[sb][i].max)}</th>`)}${areaCols.map((a) => html`<th>${fmax(amax(a.sb, a.ai))}</th>`)}${subs.length === 2 ? html`<th>${fmax(k.max.tot)}</th>` : nothing}</tr>
        <tr class="av">${cols.map(([sb, i]) => html`<th title="평균">${f1(ia(sb, i))}</th>`)}${areaCols.map((a) => html`<th>${f1(a.ai < 0 ? (a.sb === "math" ? k.A.mt : k.A.st) : (a.sb === "math" ? k.A.m : k.A.s)[a.ai])}</th>`)}${subs.length === 2 ? html`<th>${f1(k.A.tot)}</th>` : nothing}</tr>
      </thead>
      <tbody>${rows.slice(0, shown).map((t, r) => {
        const ri = idxOf.get(t.id)!, can2 = ed && (!t.keep || adm);
        // 60,000칸 입력표에서 칸 하나 저장할 때마다 모든 줄을 다시 그리면 몇 초 멈춘다 → 그 줄의 값·학년·순서·보기·보관 글 상태가 그대로면 다시 그리지 않는다
        const sig = [t.id, r, s.exam.ver, subs.join(), ed, adm, t.grade, t.ver, t.center, labelOf(t), t.m.join(), t.s.join(), TOUCH.get(t.id) ?? 0].join("|");
        return guard([sig], () => html`<tr class=${t.keep || t.center_kind === "past" ? "past" : ""}>
          <td class="fx c" style="left:0">${r + 1}</td>
          <td class="fx" style="left:40px" title=${labelOf(t)}><b>${labelOf(t)}</b>${t.keep ? html` <span class="chip" title="다른 센터의 과거 응시자 — 명부 학생이 아니고 어떤 구분에도 들어가지 않습니다">보존용</span>` : nothing}</td>
          <td title=${t.center}>${t.center || "-"}</td>
          <td class="inp sel3"><select aria-label=${`${labelOf(t)} 학년`} ?disabled=${!can2} @change=${(e: Event) => grade(app, t.id, (e.target as HTMLSelectElement).value)}>
            <option value="" ?selected=${!t.grade}>-</option>${GRADES.map((g) => html`<option ?selected=${t.grade === g}>${g}</option>`)}</select></td>
          ${cols.map(([sb, i], c) => {
            const it = s.items[sb][i], key = keyOf(t, it), saved = str((sb === "math" ? t.m : t.s)[i]);
            return html`<td class="inp"><input inputmode="decimal" data-r=${r} data-c=${c} aria-label=${`${labelOf(t)} ${SUBJ_KO[sb]} ${it.no}번`} ?disabled=${!can2}
              .value=${live(D.value(key, saved))} @input=${D.input(key)} @blur=${D.blur(key, saved)}
              @change=${(e: Event) => saveCell(app, t.id, sb, i, e.target as HTMLInputElement)}
              @keydown=${(e: KeyboardEvent) => move(e, r, c)} @paste=${(e: ClipboardEvent) => paste(app, r, c, e)}></td>`;
          })}
          ${areaCols.map((a) => html`<td class=${a.ai < 0 ? "tot" : "sum"}>${f1(aval(a.sb, a.ai, ri))}</td>`)}${subs.length === 2 ? html`<td class="tot">${f1(k.rows[ri].tot)}</td>` : nothing}
          ${ed ? html`<td class="c">${can2 ? html`<button class="btn sm" aria-label=${`${labelOf(t)} 빼기`} title="이 시험에서 빼기" @click=${() => remove(app, t)}>✕</button>` : nothing}</td>` : nothing}
        </tr>`);
      })}</tbody></table></div>`}
    <div class="note" style="margin-top:8px">${rows.length}명${shown < rows.length ? ` (아래 ${rows.length - shown}줄을 그리는 중…)` : ""}. 칸을 바꾸면 그 칸만 바로 저장됩니다. <b>0점은 0, 미응시는 빈칸</b>(빈칸은 평균·순위에서 빠집니다). 만점을 넘거나 숫자가 아니면 저장하지 않습니다.
      엑셀에서 여러 칸을 복사해 칸에 붙여넣으면 그 칸부터 오른쪽·아래로 채웁니다(틀린 칸이 하나라도 있으면 아무것도 넣지 않음). Enter·↓ 아래 칸, ↑ 위 칸.
      ${ed ? "" : " (보기 전용 — 입력 권한이 없습니다.)"}</div>
  </div>`;
}

async function grade(app: App, aid: number, g: string): Promise<void> {
  const s = M.sheet, t = s?.takers.find((x) => x.id === aid);
  if (!s || !t) return;
  touch(aid);
  try {
    const r = await saving(app, () => api<{ ver: number; grade: string; revs: Record<Subj, number> }>("mockTakerSave", { id: M.id, attempt_id: t.id, ver: t.ver, grade: g }));
    t.ver = r.ver; t.grade = r.grade; dropCalc(s); myRevs(s, r.revs); UI.saved = `✓ 자동 저장됨 ${hm()}`;
  } catch (e) { toast(errMsg(e), "bad"); await loadSheet(app, M.id, true); }
  app.redraw();
}

async function remove(app: App, t: Taker): Promise<void> {
  if (!(await ask("응시자 빼기", `${labelOf(t)} 학생과 이 시험의 수학·과학 점수가 지워집니다(칸 기록에는 남습니다). 뺄까요?`, "빼기"))) return;
  try { M.sheet = await api<Sheet>("mockTakerDelete", { id: M.id, attempt_id: t.id }); toast("뺐습니다.", "ok"); await loadList(app); } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}

interface Cand { id: string; name: string; name_no: number; center: string; tracks: string[] }
const TK: Record<string, string> = { sci: "영재학교·과학고", special: "실전특강", naesin: "내신" }; // 학생 목록 칩과 같은 이름(줄이지 않음)
/** 학생 넣기: 기본 목록 = 영재학교·과학고 ∪ 실전특강 지금 학생, 이름으로 찾으면 명부 전체(지난 학년도 학생 포함) */
function addDialog(app: App): void {
  const st = { q: "", rows: null as Cand[] | null, pick: new Set<string>(), err: "", busy: false, searched: false };
  const load = async (redraw: () => void) => {
    st.rows = null; redraw();
    try { const r = await api<{ rows: Cand[]; searched: boolean }>("mockStudents", { id: M.id, q: st.q }); st.rows = r.rows; st.searched = r.searched; } catch (e) { st.err = errMsg(e); st.rows = []; }
    redraw();
  };
  const d = openDialog("학생 넣기", (close, redraw) => html`<div class="db">
      <div style="display:flex;gap:8px"><input class="sel" aria-label="이름 찾기" placeholder="이름으로 찾기(명부 전체)" .value=${st.q}
        @input=${(e: Event) => { st.q = (e.target as HTMLInputElement).value; }} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") void load(redraw); }}>
        <button class="btn" @click=${() => load(redraw)}>찾기</button></div>
      <p class="note">${st.searched ? "찾은 학생(명부 전체)" : "기본 목록: 영재학교·과학고·실전특강 지금 학생"} · 이미 넣은 학생은 빠져 있습니다.</p>
      ${!st.rows ? html`<div class="loading">불러오는 중…</div>` : !st.rows.length ? html`<div class="empty" style="padding:20px">넣을 학생이 없습니다.</div>` : html`
        <label class="note" style="display:flex;gap:6px;margin-bottom:6px"><input type="checkbox" .checked=${st.pick.size === st.rows.length}
          @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) st.rows!.forEach((r) => st.pick.add(r.id)); else st.pick.clear(); redraw(); }}> 모두 고르기</label>
        <div style="max-height:340px;overflow:auto">${st.rows.map((r) => html`<label class="item" style="cursor:pointer"><input type="checkbox" .checked=${st.pick.has(r.id)}
          @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) st.pick.add(r.id); else st.pick.delete(r.id); redraw(); }}>
          <b>${r.name}${r.name_no > 0 ? r.name_no : ""}</b><span class="note">${r.center}</span>${r.tracks.map((x) => html`<span class="chip">${TK[x] ?? x}</span>`)}</label>`)}</div>`}
      ${st.err ? html`<div class="note" style="color:var(--bad)"><b>${st.err}</b></div>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>닫기</button>
      <button class="btn pri" ?disabled=${!st.pick.size || st.busy} @click=${async () => {
        st.busy = true; redraw();
        try { M.sheet = await api<Sheet>("mockTakerAdd", { id: M.id, student_ids: [...st.pick] }); toast(`${st.pick.size}명을 넣었습니다.`, "ok"); close(); await loadList(app); }
        catch (e) { st.err = errMsg(e); st.busy = false; redraw(); }
      }}>${st.pick.size}명 넣기</button></div>`);
  void load(d.redraw);
}
