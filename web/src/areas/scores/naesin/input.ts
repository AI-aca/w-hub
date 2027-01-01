// 내신 › 성적 입력(원본 V-09): 센터 한 표에 모든 학교·학년(학교를 안 고르면 학교별로 묶어 보임).
// 학교급 '전체'에 중·고 줄이 같이 있으면 표를 '중학교' · '고등학교' 두 덩이로(중학생 줄은 상세 과목·성취도·등급을 넣지 않아 칸 구성이 다른 표 — 항목 117 총괄 12-19).
// 두 덩이의 같은 칸은 순서·폭이 같다: 고등학교만의 세 칸은 비고 바로 앞(비고가 남는 폭을 받으므로 뒤 칸까지 세로로 맞음). 원본은 세 칸이 점수 범위 뒤 — 일부러 다름.
// 공용 입력 표(shared/ui/grid) · 공용 숫자 카드(shared/ui/kpi) · 칸 자동 저장(save.ts) · 학생 이름 링크(학생 요약 옆 창).
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref as oneHref } from "../../../shared/core/sturoute";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { band, stat, STATUSES } from "../../../shared/core/naesin_calc";
import { gridMove, inputGrid } from "../../../shared/ui/grid";
import { lazyOpts } from "../../../shared/ui/lazy_opts";
import { mdw, toast, ymdhm } from "../../../shared/ui/ui";
import { pasteCellsOf } from "../../../shared/core/paste_grid";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { orgGo } from "../../../shell/denied";
import { examId, N, nameBy, nameIn, nameOf, type Row, schoolsOf } from "./state";
import { nameCell } from "./pick";
import { type NewCol, pasteNew } from "./paste_new";
import { scoreSummary } from "./summary";
import { blankBar, blankOnly, noScore } from "./blank";
import { hold, leaveRow, placeOf } from "./pin";
import { holdCell, kidLeft } from "./hold_cell";
import { leftPick } from "../../../shared/ui/pick_seen";
import { removeRow } from "./remove_row";
import { addRows, badScore, carryInput, carryLeave, cellKey, commitNew, D, type Field, FIELD_KO, heldInv, kidNow, label, newRows, type NewRow, NK, paste, pickInput, pickOpen, ROSTER, saveCell, shown, TEXT_F } from "./save";
import { inView, tellHidden } from "./hidden";
import { tellPast } from "./new_ask";
import { stuSees } from "../../../shell/studentreg";
import { stuName } from "../../../shared/ui/stuname";
import { josa } from "../../../shared/core/josa";

const AREA = "scores_naesin";
/** 학교 칸 폭(px): 창이 좁아 표가 줄 때도 이만큼은 지킴 — 1280 에서 81px 로 줄어 네 글자 학교 이름이 잘렸다. 그만큼 비고 칸을 줄이고 두 머리 글은 좁을 때만 두 줄로 접어(FOLD) [삭제]까지 1280 에 들어오게 한다 */
const SCH_W = 116;
const FOLD = "white-space:normal;word-break:keep-all";
const md = (v: unknown) => mdw(v).split(" ")[0]; // 입력일 칸('12-19') — 입력자와 칸을 나눔(한 칸 한 정보, 117 총괄 12-19)
const schoolOrder = (id: number) => { const s = N.boot?.schools ?? []; const i = s.findIndex((x) => x.id === id); return i < 0 ? 9999 : i; };
/** 지금 고른 학교급·학교·학년에 맞는 줄(원본 rVisibleRaw), 학교 → 학년 → 이름 순 */
export function visibleRows(rows: Row[]): Row[] {
  return rows.filter(inView)
    .sort((a, b) => schoolOrder(a.school_id) - schoolOrder(b.school_id) || a.school_name.localeCompare(b.school_name) || a.grade_at.localeCompare(b.grade_at)
      || a.name.localeCompare(b.name) || a.name_no - b.name_no || a.id - b.id);
}
/** 학교 이름 비교용(띄어쓰기·'중학교'·'고등학교' 끝말 무시 — 명부는 '가상중학교', 줄은 '가상중'일 수 있음) */
const schKey = (s: string) => s.replace(/\s+/g, "").replace(/(중|고)등?학교$/, "$1");
/** 중1 입학 연도로 본 이 학년도의 학년 글(중1~고3). 모르면 "" */
const gradeIn = (ey: number | null) => { const g = ey ? N.year - ey + 1 : 0; return g >= 1 && g <= 3 ? `중${g}` : g >= 4 && g <= 6 ? `고${g - 3}` : ""; };
/** 명부에서 고른 학생의 학교·학년이 이 줄과 다르면 한 줄 알림(저장은 그대로 — 전학·진급, 걷기 (나) 흠 1). 같거나 모르면 "" */
function rosterNote(r: Row): string {
  const m = ROSTER.get(r.id);
  if (!m) return "";
  const diff: string[] = [], g = gradeIn(m.ey);
  if (m.school && schKey(m.school) !== schKey(r.school_name)) diff.push(`학교 ${m.school}`);
  if (g && g !== r.grade_at) diff.push(`학년 ${g}`);
  return diff.length ? `명부에는 ${diff.join(" · ")}입니다. 이 줄은 ${r.school_name} ${josa(r.grade_at, "으로")} 저장했습니다. 전학·진급이 아니면 학교·학년을 고쳐 주세요.` : "";
}
/** 학교를 바꿔 줄이 다른 덩이(중학교 · 고등학교 표)로 옮겨 가면 그 칸이 새로 그려져 커서가 사라진다 — 그 줄의 다음 칸(학년)으로 따라가고 보이게.
 *  그사이 사람이 다른 칸으로 옮겼으면(커서가 살아 있으면) 건드리지 않는다 */
function follow(row: string, gc = 1): void {
  requestAnimationFrame(() => {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return;
    const el = document.querySelector<HTMLElement>(`${row} [data-gc="${gc}"]`);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
/** 이름을 고르면 커서가 저절로 점수 칸으로 간다(save.ts toScore). 전부터 '이름 → Tab → 점수'로 치던 손이 점수 칸을 지나쳐 상태 칸에 치지 않게,
 *  고른 바로 다음 키가 Tab 이면 그 한 번은 점수 칸에 머문다(다음 Tab 부터는 평소대로) */
let picked = false;
addEventListener("keydown", (e) => {
  if (!picked) return;
  picked = false;
  if (e.key === "Tab" && !e.shiftKey && (document.activeElement as HTMLElement | null)?.dataset.f === "score") e.preventDefault();
}, true);
addEventListener("pointerdown", () => { picked = false; }, true);
/** 저장된 줄의 이름 칸에 여러 칸을 붙임: 전에는 여러 이름이 한 칸에 이어 붙었다 */
const noNames = (e: ClipboardEvent): void => {
  if (!pasteCellsOf(e.clipboardData?.getData("text") ?? "")) return;
  e.preventDefault();
  toast("저장된 줄의 이름은 한 명씩 목록에서 고릅니다. 아무것도 넣지 않았습니다. 점수는 점수 칸을 누르고 붙여넣어 주세요.", "bad");
};
const byWho = (r: Row) => (r.source === "legacy" ? "과거 자료" : r.by_name || r.updated_by);
/** 새 줄의 기본값(학교·학년·담당자) = 조건 줄에서 고른 것, 없으면 마지막 줄 */
function lastOf() {
  const rows = visibleRows(N.sheet?.rows ?? []), news = newRows();
  const l = rows[rows.length - 1], n = news[news.length - 1];
  return { school_id: N.school || n?.school_id || l?.school_id || 0, grade: N.grade || n?.grade || Number(l?.grade_at.slice(1) ?? 0), teacher: n?.f.teacher_name ?? l?.teacher_name ?? "" };
}
/** 머리의 주된 단추 [+ 줄 추가](항목 117 E — 내신 성적 입력의 주된 일 = 줄 넣기): 누르면 1·5·10줄 고르기. 입력 권한만 */
let addOpen = false;
const SCORE_MIN = "min-width:56px"; // 1280 폭에서도 소수점 점수(85.5)가 … 로 잘리지 않게
/** 좁은 화면(767 아래)은 이름 칸을 맨 앞에(고정), 바로 다음에 넣는 칸(점수) — 번호 · 학교 · 학년은 그 뒤(총괄 12-19 P3 · 051252 고침 9: 점수 칸이 옆으로 밀어야 나왔다). 넓이가 바뀌면 다시 그림 */
const nameMq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let lastApp: App | null = null;
nameMq?.addEventListener("change", () => lastApp?.redraw());
export function addLinesBtn(app: App): TemplateResult | undefined {
  if (!can(app, AREA, "editor") || !N.sheet) return undefined;
  const add = (n: number) => { tellPast(); addLines(n); addOpen = false; app.redraw(); };
  return html`<span class="addwrap"><button class="btn pri" aria-haspopup="menu" aria-expanded=${addOpen ? "true" : "false"} @click=${() => { addOpen = !addOpen; app.redraw(); }}>+ 줄 추가</button>
    ${addOpen ? html`<span class="addpop" role="menu" aria-label="넣을 줄 수">${[1, 5, 10].map((n) => html`<button class="btn" role="menuitem" @click=${() => add(n)}>${n}줄</button>`)}</span>` : nothing}</span>`;
}
const now = (id: number) => N.sheet?.rows.find((x) => x.id === id);
const addLines = (n: number) => addRows(n, lastOf());

export function inputMain(app: App, rowsAll: Row[]): TemplateResult {
  const ed = can(app, AREA, "editor"), nf = !!nameMq?.matches;
  lastApp = app;
  holdCell((id, f) => D.from(cellKey(id, f as Field)) !== undefined, (id) => !!N.sheet?.rows.some((r) => r.id === id));
  const seen = visibleRows(rowsAll), rows = hold(blankOnly(seen), rowsAll), news = ed ? newRows() : [];
  const schools = schoolsOf(N.center).filter((s) => !N.level || s.level === N.level);
  const schOf = (n: NewRow) => schoolsOf(N.center).find((s) => s.id === n.school_id), lvOf = (n: NewRow) => schOf(n)?.level ?? ""; // 거르기 전 목록에서: 학교급을 바꿔도 쓰던 새 줄의 학교는 그대로
  const hiAll = N.level === "고" || rows.some((r) => placeOf(r).level === "고") || news.some((n) => lvOf(n) === "고");
  const split = !N.level && hiAll && (rows.some((r) => placeOf(r).level === "중") || news.some((n) => lvOf(n) === "중"));
  const vcolsOf = (hi: boolean): Field[] => ["score", "status", "teacher_name", ...(hi ? ["detail_subject", "achievement", "rank_grade"] as Field[] : []), "memo"];
  const st = stat(seen), grouped = !N.school;
  if (ed && !rows.length && !news.length && !rowsAll.length) addRows(5, lastOf());
  // 조건 줄에서 학교·학년을 골랐으면 아직 비어 있는 새 줄에 미리 반영
  for (const n of news) {
    if (!n.student && !n.busy) {
      if (N.school && !n.school_id) n.school_id = N.school;
      if (N.grade && !n.grade) n.grade = N.grade;
    }
  }
  const onEnd = () => { addRows(1, lastOf()); app.redraw(); };
  const move = (e: KeyboardEvent, r: number, c: number) => gridMove(e, r, c, { onEndEnter: onEnd });
  interface Sel { f?: Field; /** 칸의 가장 좁은 폭(px) */ min?: number; lab: string; val: string; opts: [string, string][]; dis: boolean; r: number; c: number; on: (v: string) => void }
  /** 새 줄(몇 줄뿐)의 고르기 칸 */
  const sel = (o: Sel) =>
    html`<td class="inp sel3" style=${o.min ? `min-width:${o.min}px` : nothing}><select data-f=${o.f ?? nothing} aria-label=${o.lab} ?disabled=${o.dis} data-gr=${o.r} data-gc=${o.c} @keydown=${(e: KeyboardEvent) => move(e, o.r, o.c)}
      @change=${(e: Event) => o.on((e.target as HTMLSelectElement).value)}>
      ${o.opts.map(([v, l]) => html`<option value=${v} .selected=${live(o.val === v)}>${l}</option>`)}</select></td>`;
  /** 저장된 줄(수백 줄)의 고르기 칸: 보기는 칸을 쓰려는 순간에 채운다(shared/ui/lazy_opts) */
  const selR = (o: Sel & { k: string; /** 칸을 펼칠 때(save.ts pickOpen) */ open: (e: Event) => void }) =>
    html`<td class="inp sel3" style=${o.min ? `min-width:${o.min}px` : nothing}><select ${lazyOpts(o.opts, D.value(o.k, o.val))} data-f=${o.f ?? nothing} aria-invalid=${heldInv(o.k)} aria-label=${o.lab} ?disabled=${o.dis} data-gr=${o.r} data-gc=${o.c} @mousedown=${o.open} @keydown=${(e: KeyboardEvent) => { o.open(e); move(e, o.r, o.c); }} @blur=${(e: Event) => { leftPick(e); kidLeft(o.k); }}
      @input=${pickInput(o.k)} @change=${(e: Event) => o.on((e.target as HTMLSelectElement).value)}></select></td>`;
  const schoolOpts = (cur: number, name: string): [string, string][] => {
    const l: [string, string][] = schools.filter((s) => s.active || s.id === cur).map((s) => [String(s.id), s.name]);
    if (cur && !l.some(([v]) => v === String(cur))) l.unshift([String(cur), name]);
    return l;
  };
  const gradeOpts: [string, string][] = [["0", ""], ["1", "1학년"], ["2", "2학년"], ["3", "3학년"]];
  // 줄 끝 두 칸(한 칸에 한 가지 — 항목 117): [학생 요약] 칸의 '보기' 글 링크(옆 창 — 고치는 중이라 이름 칸이 넣는 칸일 때만. 읽기만이면 이름이 링크라 '-', 틀 기준 msg_29167e16f833) · [삭제] 칸의 '삭제' 글 링크. 둘 다 칸 가운데, 할 수 없는 줄은 '-'(총괄 공통 규칙 12-20)
  const dash = html`<span class="note">-</span>`;
  const acts = (a: TemplateResult | typeof nothing, b: TemplateResult | typeof nothing) => html`<td class="act">${a === nothing ? dash : a}</td><td class="act">${b === nothing ? dash : b}</td>`;
  let ri = 0, li = 0; // ri = 화면 전체 줄 번호(Enter·화살표 이동), li = 덩이 안 저장된 줄 번호(붙여넣기)
  const rowT = (r: Row, hi: boolean, bRows: Row[]): TemplateResult => {
    const i = ri++, pi = li++, vcols = vcolsOf(hi);
    const pk = (f: Field, val: string) => { const k = cellKey(r.id, f); return { k, open: (e: Event) => pickOpen(e, r, f, D.value(k, val)) }; };
    const inp = (f: Field, c: number, lab: string, extra = "", cls = "") => {
      const k = cellKey(r.id, f), bad = f === "score" ? badScore(r) : undefined, saved = bad?.raw ?? NK.raw(k, shown(r, f));
      return html`<td class="inp ${cls}" ?data-bad-score=${!!bad}><input data-f=${f} style=${extra} aria-label=${`${label(r)} ${lab}`} aria-invalid=${bad ? "true" : heldInv(k)} ?disabled=${!ed} data-gr=${i} data-gc=${c} inputmode=${f === "score" ? "decimal" : "text"}
        .value=${live(D.value(k, saved))} @input=${(e: Event) => { D.input(k)(e); carryInput(app, r, f, (e.target as HTMLInputElement).value); if (f === "score") app.redraw(); }} @blur=${() => { D.blur(k, saved)(); carryLeave(r.id, f); }}
        @change=${(e: Event) => saveCell(app, r.id, f, (e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => move(e, i, c)}
        @paste=${ed ? (e: ClipboardEvent) => paste(app, e, bRows, pi, vcols, vcols.indexOf(f)) : null}></td>`;
    };
    const badRaw = badScore(r)?.raw, sc = D.value(cellKey(r.id, "score"), badRaw ?? shown(r, "score")); // 칸과 같은 저장 글로 물음(다르면 쓰던 글이 지워짐)
    const b = band(sc !== badRaw && /^\d{1,3}(\.\d)?$/.test(sc) ? sc : r.score);
    const dispName = nameOf(r), seen = nameIn(r); // seen = 칸에 보이는 이름(학교는 옆 칸)
    const stuHref = r.student_id && stuSees(app, N.center) ? oneHref(app.ws, "naesin", r.student_id) : "";
    const nameTd = ed
      ? html`<td class="inp stk" title=${dispName}><div class="name-wrap">${nameCell(app, { k: `r${r.id}`, id: kidNow(r), now: seen, find: dispName, school: r.school_id, grade: r.grade_at, disabled: !r.student_id,
          label: `${label(r)} 이름`, r: i, c: 2, onKey: (e) => move(e, i, 2), onPaste: noNames, onPick: (p) => { ROSTER.set(r.id, { school: p.school_name ?? "", ey: p.entry_year }); void saveCell(app, r.id, "student_id", p.id, p.was); } })}</div></td>`
      : html`<td>${stuName(seen, stuHref, { sheet: r.student_id ?? undefined, label: dispName })}</td>`;
    const scoreTd = inp("score", 3, "점수", `font-weight:700;${SCORE_MIN}`);
    return html`<tr data-row=${r.id} @focusout=${(e: FocusEvent) => leaveRow(e, app.redraw)}>${nf ? html`${nameTd}${scoreTd}` : nothing}
      <td class="c note">${i + 1}</td>
      ${selR({ min: SCH_W, lab: `${label(r)} 학교`, val: String(r.school_id), opts: schoolOpts(r.school_id, r.school_name), dis: !ed, r: i, c: 0, ...pk("school_id", String(r.school_id)), on: (v) => { void saveCell(app, r.id, "school_id", v).then(() => { follow(`tr[data-row="${r.id}"]`); if (now(r.id)?.school_id === Number(v)) tellHidden(r.id, now(r.id)!.school_name); }); } })}
      ${selR({ lab: `${label(r)} 학년`, val: r.grade_at.slice(1), opts: gradeOpts.slice(1), dis: !ed, r: i, c: 1, ...pk("grade_at", r.grade_at.slice(1)), on: (v) => void saveCell(app, r.id, "grade_at", r.level + v).then(() => { if (now(r.id)?.grade_at === r.level + v) tellHidden(r.id, `${v}학년`); }) })}
      ${nf ? nothing : html`${nameTd}${scoreTd}`}
      <td class="c">${b ? html`<span class="chip">${b}</span>` : html`<span class="note">-</span>`}</td>
      ${selR({ f: "status", lab: `${label(r)} 상태`, val: shown(r, "status"), opts: STATUSES.map((s) => [s, s]), dis: !ed, r: i, c: 4, ...pk("status", shown(r, "status")), on: (v) => saveCell(app, r.id, "status", v) })}
      ${inp("teacher_name", 5, "담당 선생님")}
      ${hi ? html`${inp("detail_subject", 6, "상세 과목")}${inp("achievement", 7, "성취도")}${inp("rank_grade", 8, "등급")}` : nothing}
      ${inp("memo", hi ? 9 : 6, "비고", "", "l")}
      <td class="note who1">${byWho(r)}</td><td class="note who1" title=${r.updated_at ? `마지막 수정 ${ymdhm(r.updated_at)}` : ""}>${r.source === "legacy" || !r.updated_at ? "-" : md(r.updated_at)}</td>
      ${acts(ed && stuHref ? html`<a class="lnk" href=${stuHref} data-sheet=${r.student_id} aria-label=${`${dispName} 학생 요약`}>보기</a>` : nothing,
        ed ? html`<button class="lnk bad" aria-label=${`${label(r)} 줄 삭제`} @click=${() => removeRow(app, r)}>삭제</button>` : nothing)}
    </tr>`;
  };
  const newT = (n: NewRow, hi: boolean, bNews: NewRow[]): TemplateResult => {
    const i = ri++, lv = lvOf(n), cols: NewCol[] = ["name", ...vcolsOf(hi) as NewCol[]];
    const paste = (c: NewCol) => (e: ClipboardEvent) => void pasteNew(app, e, bNews, bNews.indexOf(n), cols, cols.indexOf(c));
    const set = (k: keyof NewRow["f"]) => (e: Event) => { n.f[k] = (e.target as HTMLInputElement).value; if (k === "score") app.redraw(); };
    const txt = (k: keyof NewRow["f"], c: number, lab: string, cls = "") => html`<td class="inp ${cls}"><input data-f=${k} style=${k === "score" ? SCORE_MIN : nothing} aria-label=${`새 줄 ${lab}`} data-gr=${i} data-gc=${c} .value=${live(n.f[k])} @input=${set(k)}
      @keydown=${(e: KeyboardEvent) => move(e, i, c)} @paste=${paste(k)}></td>`;
    const b = band(/^\d{1,3}(\.\d)?$/.test(n.f.score) ? n.f.score : null);
    const nameTd = html`<td class="inp stk">${nameCell(app, { k: `n${n.lk}`, now: n.student ? nameBy(n.student, schOf(n)?.name ?? "") : "", find: n.student?.label, school: n.school_id, grade: lv && n.grade ? lv + n.grade : "", disabled: !!n.busy, label: "새 줄 이름",
        r: i, c: 2, onKey: (e) => move(e, i, 2), onPaste: paste("name"),
        onPick: (p) => {
          tellPast();
          n.student = { id: p.id, label: p.label, name: p.name, tag: p.tag };
          n.roster = { school: p.school_name ?? "", ey: p.entry_year };
          const g = p.entry_year ? N.year - p.entry_year + 1 : 0;
          if (!n.grade && lv === "중" && g >= 1 && g <= 3) n.grade = g;
          void commitNew(app, n); app.redraw();
          picked = !!n.busy;
        } })}</td>`;
    const scoreTd = txt("score", 3, "점수");
    return html`<tr class="past" data-new=${n.lk} @input=${tellPast}>${nf ? html`${nameTd}${scoreTd}` : nothing}
      <td class="c note">${i + 1}</td>
      ${sel({ min: SCH_W, lab: "새 줄 학교", val: String(n.school_id || ""), opts: [["", "학교"], ...schoolOpts(n.school_id, schOf(n)?.name ?? "")], dis: !!n.busy, r: i, c: 0, on: (v) => { n.school_id = Number(v); void commitNew(app, n); app.redraw(); follow(`tr[data-new="${n.lk}"]`, n.busy ? 3 : 1); } })}
      ${sel({ lab: "새 줄 학년", val: String(n.grade), opts: gradeOpts, dis: !!n.busy, r: i, c: 1, on: (v) => { n.grade = Number(v); void commitNew(app, n); app.redraw(); } })}
      ${nf ? nothing : html`${nameTd}${scoreTd}`}
      <td class="c">${b ? html`<span class="chip">${b}</span>` : html`<span class="note">-</span>`}</td>
      ${sel({ f: "status", lab: "새 줄 상태", val: n.f.status, opts: STATUSES.map((s) => [s, s]), dis: false, r: i, c: 4, on: (v) => { n.f.status = v; } })}
      ${txt("teacher_name", 5, "담당 선생님")}
      ${hi ? html`${txt("detail_subject", 6, "상세 과목")}${txt("achievement", 7, "성취도")}${txt("rank_grade", 8, "등급")}` : nothing}
      ${txt("memo", hi ? 9 : 6, "비고", "l")}
      <td class="note" style=${n.err ? "white-space:normal" : nothing}>${n.busy ? "저장 중…" : n.err ? html`<span style="color:var(--bad);white-space:nowrap" title=${n.err}>저장 안 됨</span> <button class="btn sm" @click=${() => commitNew(app, n)}>다시</button>` : "새 줄"}</td><td class="note">-</td>
      ${acts(nothing, html`<button class="lnk bad" aria-label="새 줄 삭제" @click=${() => { const l = newRows(); l.splice(l.indexOf(n), 1); app.redraw(); }}>삭제</button>`)}
    </tr>`;
  };
  // 덩이: 학교급 '전체'에 중·고가 같이 있으면 둘(중학교 · 고등학교), 아니면 하나
  const blocks = split
    ? [{ t: "중학교", hi: false, rows: rows.filter((r) => placeOf(r).level === "중"), news: news.filter((n) => lvOf(n) === "중") },
      { t: "고등학교", hi: true, rows: rows.filter((r) => placeOf(r).level !== "중"), news: news.filter((n) => lvOf(n) !== "중") }]
    : [{ t: "", hi: hiAll, rows, news }];
  const tableOf = (b: typeof blocks[number]) => {
    const span = b.hi ? 16 : 13, body: { k: string; t: TemplateResult }[] = []; // k = 줄 열쇠: 위에 줄이 생기거나 빠져도 다른 줄의 칸(커서·치던 글)이 딴 줄로 바뀌지 않게
    const put = (k: string, t: TemplateResult) => { body.push({ k, t }); };
    if (!rowsAll.length) put("none", html`<tr class="sub-h"><td colspan=${span}>이 시험에 입력된 성적이 없습니다.${!schoolsOf(N.center).length ? html` 이 센터에 등록된 학교가 없습니다. ${orgGo(app, "추가합니다", "학교 추가를")}.` : ed ? " 아래 빈 줄에 학교·학년·이름을 고르면 저장됩니다." : ""}</td></tr>`);
    let cur = "";
    li = 0;
    for (const r of b.rows) {
      if (grouped && placeOf(r).school_name !== cur) { cur = placeOf(r).school_name; put(`s${r.id}`, html`<tr class="sub-h"><td colspan=${span}><span class="sub-t">${cur} <span class="note">${b.rows.filter((x) => placeOf(x).school_name === cur).length}명</span></span></td></tr>`); } // 묶음 줄 글은 옆으로 밀어도 왼쪽에 붙어 남음(.sub-t, 총괄 061139 E)
      put(`r${r.id}`, rowT(r, b.hi, b.rows));
      const w = rosterNote(r), bad = badScore(r);
      if (bad) put(`b${r.id}`, html`<tr class="row-note bad" role="alert"><td colspan=${span}><b>저장 안 됨</b> · ${nameOf(r)} 점수 "${bad.raw}": ${bad.why} 저장된 점수는 ${shown(r, "score") || "빈칸"} 그대로입니다.</td></tr>`);
      for (const f of TEXT_F) { const k = cellKey(r.id, f); if (NK.get(k)) put(`k${f}${r.id}`, html`<tr class="row-note bad"><td colspan=${span}>${nameOf(r)} ${FIELD_KO[f]}: ${NK.why(k)}</td></tr>`); }
      if (w) put(`w${r.id}`, html`<tr class="row-note"><td colspan=${span}>${w}</td></tr>`);
    }
    if (b.news.length) {
      if (rowsAll.length) put("new", html`<tr class="sub-h"><td colspan=${span}>새로 추가한 줄</td></tr>`);
      for (const n of b.news) put(`n${n.lk}`, newT(n, b.hi, b.news));
    }
    const cols = html`<colgroup>
      ${nf ? html`<col style="width:170px"><col style="width:60px">` : nothing}<col style="width:44px"><col style=${`width:${SCH_W}px`}><col style="width:88px">${nf ? nothing : html`<col style=${split ? "width:170px" : "min-width:156px"}><col style="width:60px">`}
      <col style="width:96px"><col style="width:82px"><col style="width:92px">
      ${b.hi ? html`<col style="width:92px"><col style="width:56px"><col style="width:52px">` : nothing}
      <col style="min-width:80px"><col style="width:96px"><col style="width:72px"><col style="width:84px"><col style="width:64px">
    </colgroup>`;
    const nameTh = html`<th class="stk">이름</th>`;
    const head = html`<tr>${nf ? html`${nameTh}<th>점수</th>` : nothing}<th>번호</th><th>학교</th><th>학년</th>${nf ? nothing : html`${nameTh}<th>점수</th>`}<th>점수 범위</th><th>상태</th><th style=${FOLD}>담당 선생님</th>${b.hi ? html`<th>상세 과목</th><th>성취도</th><th>등급</th>` : nothing}<th class="l">비고</th><th>입력자</th><th>입력일</th><th style=${FOLD}>학생 요약</th><th>삭제</th></tr>`;
    // 두 덩이면 칸 폭을 고정(table-layout:fixed — 비고만 남는 폭을 받음): 같은 칸이 세로로 맞게. 두 표 모두 본문 폭을 다 쓰고 중학교 표는 비고가 고등학교만의 세 칸 폭까지 받는다
    //   (총괄 051252 결정 6 — 앞 판 N2 로 중학교 표 상자를 좁혔더니 오른쪽 끝이 다른 상자와 안 맞았다)
    return { label: b.t ? `내신 성적 ${b.t}` : "내신 성적", cls: "mk full", style: `min-width:${b.hi ? 1140 : 940}px${split ? ";table-layout:fixed" : ""}`, cols, head, body: html`${repeat(body, (x) => x.k, (x) => x.t)}`};
  };
  const note = ed
    ? html`<span data-testid="naesin-fresh">${rowsAll.length < 5 ? "학생은 머리의 [+ 줄 추가]로 넣습니다 · " : ""}Enter·화살표로 이동 · 엑셀 붙여넣기${N.fresh ? ` · ${N.fresh}` : ""}</span>`
    : "";
  return html`<div class="content">
    ${blankBar(app, rows.filter(noScore).length)}
    ${rowsAll.length || examId() ? scoreSummary(st) : nothing}
    ${blocks.map((b, k) => { // 줄 넣기는 머리의 주된 단추 [+ 줄 추가] 하나(addLinesBtn) · 안내 한 줄은 마지막 덩이 아래에만
      const last = k === blocks.length - 1;
      return html`${b.t ? html`<h3 class="blk-h">${b.t}</h3>` : nothing}${inputGrid({ ...tableOf(b), add: null, note: last ? note : undefined, viewOnly: ed || k ? undefined : "점수는" })}`;
    })}
  </div>`;
}
