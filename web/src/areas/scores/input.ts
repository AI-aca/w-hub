// 모의고사 › 성적 입력(원본 L904~L1087): 학생 한 줄 × 문항 한 칸(공용 입력 표 틀 table.g). 칸을 바꾸면 그 칸만 바로 저장한다(input_save.ts).
// 보기 갈래 수학만·과학만·전체는 머리 4줄 탭(주소 v). 조건 줄의 센터·학년·과거 자료 보기는 보이는 줄만 거른다(계산은 시험 전체).
// 0점은 0, 미응시는 빈칸(빈칸은 평균·순위에서 빠짐). 자동 계산 열(영역 점수·과목 합계·총계)은 계산 파일(서버와 같은 파일)로 낸다.
// 만점을 넘는 글은 칸이 빨갛게(td.inp.over) 보이고 저장하지 않는다(칸을 떠나도 그대로, 까닭은 줄 아래). 저장 중인 칸은 td.inp.saving.
import { withTag } from "../../shared/core/same_name";
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { live } from "lit-html/directives/live.js";
import { guard } from "lit-html/directives/guard.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api } from "../../shared/core/api";
import { checkScore, f1, fmax } from "../../shared/core/mock_calc";
import { href, withQ } from "../../shared/core/route";
import { gridMove, viewOnlyLine } from "../../shared/ui/grid";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { refused } from "../../shared/ui/save_state";
import type { App } from "../../shell/app";
import { accessOf, can, centersOf } from "../../shell/app";
import type { Tab } from "../../shell/layout";
import { calcOf, GRADES, isPast, type Item, labelOf, layTakers, loadList, M, nameIn, ownItem, qOf, saving, type Sheet, shown, type Subj, SUBJ_KO, type Taker } from "./state";
import { badOf, D, grade, gradeKey, gradeShown, heldInv, keyOf, paste, removeTaker, roundOf, saveCell, SAVING, TAKER_DEL, TOUCH } from "./input_save";
import { leftPick, seePick } from "../../shared/ui/pick_seen";
import { addedText, addTakers, stopText } from "./taker_add";
import { mockHref } from "./cond";
import { type RegStudent, studentReg, stuSees } from "../../shell/studentreg";
import { stuName } from "../../shared/ui/stuname";

type V = Subj | "all";
/** 문항 머리의 영역 이름: 두 글자까지는 그대로(대수·기하·물리), 더 길면 첫 글자(생명과학 → 생) */
const areaShort = (a: string) => (a.length > 2 ? a.slice(0, 1) : a);
const str = (v: number | null) => (v == null ? "" : String(v));

/** 머리 4줄 탭: 수학만 · 과학만 · 전체(주소 v) */
export function inputTabs(app: App): { tabs: Tab[]; on: string } {
  const id = M.id;
  return { on: M.view, tabs: (["math", "sci", "all"] as V[]).map((v) => ({ key: v, label: v === "all" ? "전체" : `${SUBJ_KO[v]}만`, href: withQ(href(app.ws, "mock", String(id), "input"), { ...qOf(), v }) })) };
}

/** 같은 시험에서 보기(수학만·과학만·전체·센터·학년·과거 자료)를 바꾸면 큰 입력표(150명 × 400문항 = 6만 칸)를 한 번에 다 그리지 않는다:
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
    // 앞 보기의 이어 그리기는 버린다(번호 gen 이 바뀌면 그 콜백은 아무것도 하지 않음). 기다림 표시도 풀어 새 보기가 처음부터 이어 그리게 한다(검수 PR #38-3)
    GROW.gen++; GROW.wait = false;
  }
  if (GROW.n < total && !GROW.wait) {
    GROW.wait = true;
    const gen = GROW.gen;
    void nextPaint().then(() => { if (gen !== GROW.gen) return; GROW.wait = false; GROW.step *= 2; GROW.n += GROW.step; app.redraw(); }); // 그린 줄이 화면에 보인 뒤 다음 줄
  }
  return Math.min(total, GROW.n);
}

/** 보이는 줄·열(입력표와 붙여넣기가 같이 씀) */
function layout(s: Sheet) {
  const subs: Subj[] = M.view === "all" ? ["math", "sci"] : [M.view];
  const rows = s.takers.filter(shown);
  const cols: [Subj, number][] = subs.flatMap((sb) => s.items[sb].map((_, i) => [sb, i] as [Subj, number]));
  return { subs, rows, cols };
}
/** 지금 화면에 그려진 학생 줄. 값이 그대로인 줄은 다시 그리지 않으므로(아래 guard) 붙여넣기가 줄을 그릴 때 받은 목록을 쓰면, 센터를 고른 뒤 안 보이는 학생에게 들어가거나 한 줄씩 밀린다 */
const DRAWN = { rows: [] as Taker[] };
/** 쓰는 동안 만점 초과·숫자 아님을 칸 색으로(저장은 칸을 떠날 때 — 틀린 값은 저장하지 않음) */
const overOf = (raw: string, max: number) => raw.trim() !== "" && !checkScore(raw, max).ok;
const markOver = (max: number) => (e: Event) => { const el = e.target as HTMLInputElement; el.parentElement?.classList.toggle("over", overOf(el.value, max)); };

export function inputMain(app: App, s: Sheet): TemplateResult {
  const ed = can(app, "scores_mock", "editor"), adm = can(app, "scores_mock", "admin"), del = ed && !s.own; // 과목 선생님(own)은 응시자 [삭제]가 없다(다른 과목 점수까지 지워짐)
  /** 담당 센터 제한(권한에 센터가 정해져 있으면 그 센터 응시 줄만 고친다 — 서버도 403 으로 막음) */
  const cids = accessOf(app, "scores_mock")?.center_ids;
  const k = calcOf(s);
  const { subs, rows, cols } = layout(s);
  DRAWN.rows = rows;
  const idxOf = new Map(s.takers.map((t, i) => [t.id, i]));
  // 문항 칸(52px)에 들어가는 두 글자까지는 영역 이름 그대로, 더 길면 첫 글자 + 표 위 풀이 한 줄(마우스를 올려도 전체 이름)
  const shortened = [...new Set(cols.map(([sb, i]) => s.items[sb][i].area).filter((a) => a.length > 2))];
  const areaCols = subs.flatMap((sb) => [...s.exam.areas[sb].map((a, ai) => ({ sb, ai, label: a })), { sb, ai: -1, label: `${SUBJ_KO[sb]} 합계` }]);
  const amax = (sb: Subj, ai: number) => (ai < 0 ? (sb === "math" ? k.max.mt : k.max.st) : (sb === "math" ? k.max.m : k.max.s)[ai]);
  const aval = (sb: Subj, ai: number, ri: number) => { const r = k.rows[ri]; return ai < 0 ? (sb === "math" ? r.mt : r.st) : (sb === "math" ? r.m : r.s)[ai]; };
  const ia = (sb: Subj, i: number) => (sb === "math" ? k.itemAvg.m : k.itemAvg.s)[i];
  const noItems = !s.items.math.length && !s.items.sci.length;
  // 칸 너비를 정해 두면(table-layout: fixed) 평균·합계 글자가 바뀌어도 브라우저가 수만 칸 표 전체의 너비를 다시 재지 않는다(150명 × 200문항에서 저장마다 멈추던 원인).
  // 표는 카드 너비를 다 쓴다(넓으면 칸이 고르게 넓어지고, 좁으면 이 너비 합에서 옆으로 밀림)
  // 영역 · 합계 칸은 이름 글자 수만큼(글꼴이 넓은 PC 에서 '생명과학'이 잘렸다)
  const colW = [40, 128, 84, 104, 84, ...cols.map(() => 52), ...areaCols.map((a) => Math.max(66, a.label.length * 14 + 20)), ...(subs.length === 2 ? [66] : []), ...(del ? [76] : [])];
  const n = shownRows(app, M.id, `${M.view}|${M.showPast}|${M.center}|${M.grade}`, rows.length, colW.length);
  const hidden = s.takers.filter((t) => !shown(t)).length;
  if (noItems) {
    return html`<div class="content"><div class="card"><div class="empty">문항이 아직 없습니다.
      ${ed ? html`[모의고사 설정]에서 문항·배점을 먼저 입력하세요. <div style="margin-top:10px"><a class="btn" href=${mockHref(app, M.id, "settings")}>모의고사 설정으로 가기</a></div>`
        : "[모의고사 설정]에서 문항을 넣어야 입력할 수 있습니다(입력 권한)."}</div></div></div>`;
  }
  if (!s.takers.length) {
    return html`<div class="content"><div class="card"><div class="empty">응시한 학생이 없습니다.
      ${ed ? html`<b>+ 학생 넣기</b>로 학생 명부의 학생을 응시자로 넣으세요.<div style="margin-top:10px"><button class="btn" @click=${() => addDialog(app)}>+ 학생 넣기</button></div>` : "입력 권한이 있는 분이 학생을 넣으면 보입니다."}</div></div></div>`;
  }
  return html`<div class="content">${!ed ? viewOnlyLine("점수는") : s.own ? ownLine(s, subs) : nothing}
    <div class="pickbar">
      ${ed ? html`<button class="btn sm" @click=${() => addDialog(app)}>+ 학생 넣기</button>` : nothing}
      <span class="note">${rows.length}명${hidden ? ` (센터 · 학년을 골라 안 보이는 학생 ${hidden}명)` : ""}</span>
      <span class="note mki-more">→ 표 오른쪽에 칸이 더 있습니다</span>
      <div class="sp"></div>
      ${M.fresh ? html`<span class="note" aria-live="polite">${M.fresh}</span>` : nothing}
    </div>
    ${shortened.length ? html`<p class="note" style="margin:0 0 6px">문항 아래 영역 줄임: ${shortened.map((a) => `${areaShort(a)} = ${a}`).join(" · ")} (칸에 마우스를 올리면 전체 이름)</p>` : nothing}
    <div class="gridwrap tbox"><table class="g mk mki fixed" aria-label="모의고사 성적" style=${`min-width:${colW.reduce((a, b) => a + b, 0)}px`}>
      <colgroup>${colW.map((w) => html`<col style=${`width:${w}px`}>`)}</colgroup>
      <thead>
        <tr><th class="fx" rowspan="2" style="left:0">번호</th><th class="fx" rowspan="2" style="left:40px;min-width:96px">이름</th><th rowspan="2">센터</th><th rowspan="2">학교</th><th rowspan="2">학년</th>
          ${cols.map(([sb, i]) => html`<th class=${sb}>${s.items[sb][i].no}</th>`)}
          ${areaCols.map((a) => html`<th rowspan="2" class="sumh ${a.sb}">${a.label}</th>`)}${subs.length === 2 ? html`<th rowspan="2" class="sumh">총점</th>` : nothing}${del ? html`<th rowspan="2">삭제</th>` : nothing}</tr>
        <tr>${cols.map(([sb, i]) => html`<th class=${sb} title=${s.items[sb][i].area}>${areaShort(s.items[sb][i].area) || "-"}</th>`)}</tr>
        <tr class="mx"><th class="fx mk-rl" style="left:0">만점</th><th class="fx" style="left:40px"></th><th></th><th></th><th></th>${cols.map(([sb, i]) => html`<th>${fmax(s.items[sb][i].max)}</th>`)}${areaCols.map((a) => html`<th>${fmax(amax(a.sb, a.ai))}</th>`)}${subs.length === 2 ? html`<th>${fmax(k.max.tot)}</th>` : nothing}${del ? html`<th></th>` : nothing}</tr>
        <tr class="av"><th class="fx mk-rl" style="left:0">평균</th><th class="fx" style="left:40px"></th><th></th><th></th><th></th>${cols.map(([sb, i]) => html`<th title="평균">${f1(ia(sb, i))}</th>`)}${areaCols.map((a) => html`<th>${f1(a.ai < 0 ? (a.sb === "math" ? k.A.mt : k.A.st) : (a.sb === "math" ? k.A.m : k.A.s)[a.ai])}</th>`)}${subs.length === 2 ? html`<th>${f1(k.A.tot)}</th>` : nothing}${del ? html`<th></th>` : nothing}</tr>
      </thead>
      <tbody>${repeat(rows.filter((_, i) => i < n), (t) => t.id, (t, r) => { // 응시 번호로 그림: 학년으로 거른 채 학년을 고쳐 앞 줄이 빠져도, 열어 둔 칸 · 치던 칸이 옆 학생 것이 되지 않는다
        const ri = idxOf.get(t.id)!, can2 = ed && (!t.keep || adm) && (!cids || (t.center_id != null && cids.includes(t.center_id)));
        // 60,000칸 입력표에서 칸 하나 저장할 때마다 모든 줄을 다시 그리면 몇 초 멈춘다 → 그 줄의 값·학년·순서·보기·보관 글 상태가 그대로면 다시 그리지 않는다
        const sig = [t.id, r, s.exam.ver, subs.join(), ed, adm, can2, t.grade, t.ver, t.center, t.school, labelOf(t), t.m.join(), t.s.join(), TOUCH.get(t.id) ?? 0, TAKER_DEL.busy, s.own?.map((o) => o.name).join()].join("|");
        return guard([sig], () => row(app, s, t, r, ri, can2, cols, areaCols, aval, subs.length === 2, del));
      })}</tbody></table></div>
    <div class="note" style="margin-top:8px">${n < rows.length ? `아래 ${rows.length - n}줄을 그리는 중… ` : ""}${ed ? html`칸을 바꾸면 그 칸만 바로 저장됩니다. <b>0점은 0, 미응시는 빈칸</b>(빈칸은 평균·석차에서 빠집니다). 만점을 넘거나 숫자가 아니면 칸이 빨갛게 되고 저장하지 않습니다.
      엑셀에서 여러 칸을 복사해 칸에 붙여넣으면 그 칸부터 오른쪽·아래로 채웁니다(틀린 칸만 빼고 넣고, 어느 칸을 뺐는지 알려 드립니다). Enter·↓ 아래 칸, ↑ 위 칸.` : nothing}</div>
  </div>`;
}

/** 과목 선생님에게 보이는 한 줄: 어느 과목 칸만 고칠 수 있는지, 내 칸이 다른 탭에 있으면 그 탭 */
function ownLine(s: Sheet, subs: Subj[]): TemplateResult {
  const names = [...new Set(s.own!.map((o) => o.name))].join(" · ");
  const has = (sb: Subj) => s.items[sb].some((it) => ownItem(s, sb, it));
  const where = (["math", "sci"] as Subj[]).filter(has), here = where.some((sb) => subs.includes(sb));
  return html`<div class="note" role="note" data-testid="mock-own" style="margin:0 0 8px"><b>맡은 과목(${names}) 칸만 고칠 수 있습니다.</b> 다른 과목 칸은 그 과목 선생님이 넣습니다.${!where.length
    ? " 이 시험에는 맡은 과목과 이름이 같은 영역이 없습니다. 관리자가 실전특강 설정에서 과목 이름을 모의고사 영역 이름과 맞추면 넣을 수 있습니다." : here ? "" : ` 내 칸은 [${SUBJ_KO[where[0]]}만] 탭에 있습니다.`}</div>`;
}

/** 줄 아래 한 줄 — 반올림해 저장한 칸 · 저장하지 않은 점수: 어느 칸 · 쓴 값 · 까닭 · 저장돼 있는 값 */
function badNote(s: Sheet, t: Taker, cols: [Subj, number][], span: number): TemplateResult {
  const bad = cols.flatMap(([sb, i]) => { const it = s.items[sb][i], b = badOf(t, it, sb, i); return b ? [{ at: `${SUBJ_KO[sb]} ${it.no}번`, ...b }] : []; });
  const rd = cols.flatMap(([sb, i]) => { const it = s.items[sb][i], x = roundOf(t, it, sb, i); return x ? [`${SUBJ_KO[sb]} ${it.no}번 ${x.raw} 를 ${x.v} 로 저장했습니다`] : []; });
  return html`${bad.length ? html`<tr class="row-note bad" role="alert"><td colspan=${span}><span class="sub-t"><b>저장 안 됨</b> · ${labelOf(t)} ${bad.map((b) => `${b.at} "${b.raw}": ${b.why}(저장된 점수 ${b.base || "빈칸"})`).join(" · ")}</span></td></tr>` : nothing}${rd.length ? html`<tr class="row-note" role="status"><td colspan=${span}><span class="sub-t"><b>반올림</b> · ${labelOf(t)} ${rd.join(" · ")}(소수 첫째 자리까지)</span></td></tr>` : nothing}`;
}

function row(app: App, s: Sheet, t: Taker, r: number, ri: number, can2: boolean, cols: [Subj, number][],
  areaCols: { sb: Subj; ai: number }[], aval: (sb: Subj, ai: number, ri: number) => number | null, both: boolean, del: boolean): TemplateResult {
  const k = calcOf(s);
  const name = labelOf(t), gk = gradeKey(t), gv = gradeShown(t);
  const nameEl = stuName(nameIn(t), t.student_id && stuSees(app, t.center_id) ? stuHref(app.ws, "mock", t.student_id) : "", { sheet: t.student_id ?? undefined, label: name }); // 보이는 이름은 학교 · 센터를 뺌(옆 칸에 있음), 읽어 주는 이름은 그대로 · 목록 학생 이름 한 꼴(틀 기준 msg_29167e16f833)
  return html`<tr class=${isPast(t) ? "past" : ""}>
    <td class="fx c" style="left:0">${r + 1}</td>
    <td class="fx" style="left:40px" title=${name}>${nameEl}${t.keep ? html` <span class="chip" title="다른 센터의 과거 응시자 — 명부 학생이 아니고 어떤 구분에도 들어가지 않습니다">보존용</span>` : nothing}</td>
    <td title=${t.center}>${t.center || "-"}</td>
    <td title=${t.school || nothing}>${t.school || "-"}</td>
    <td class=${`inp sel3${SAVING.has(gk) ? " saving" : ""}`}><select aria-label=${`${name} 학년`} aria-invalid=${heldInv(gk)} ?disabled=${!can2} @mousedown=${(e: Event) => seePick(e, gk, gv, t.ver)} @keydown=${(e: Event) => seePick(e, gk, gv, t.ver)} @blur=${leftPick}
      @change=${(e: Event) => grade(app, t.id, (e.target as HTMLSelectElement).value)}>
      <option value="" .selected=${live(!gv)}>-</option>${GRADES.map((g) => html`<option .selected=${live(gv === g)}>${g}</option>`)}</select></td>
    ${cols.map(([sb, i], c) => cell(app, t, s.items[sb][i], sb, i, r, c, can2, ownItem(s, sb, s.items[sb][i]), cols))}
    ${areaCols.map((a) => html`<td class=${a.ai < 0 ? "tot" : "sum"}>${f1(aval(a.sb, a.ai, ri))}</td>`)}${both ? html`<td class="tot">${f1(k.rows[ri].tot)}</td>` : nothing}
    ${del ? html`<td class="c">${can2 ? html`<button class="btn sm bad" ?disabled=${TAKER_DEL.busy} aria-label=${`${name} 응시자 삭제`} title="이 시험 응시자에서 삭제(점수도 삭제)" @click=${() => removeTaker(app, t)}>삭제</button>` : nothing}</td>` : nothing}
  </tr>${badNote(s, t, cols, 5 + cols.length + areaCols.length + (both ? 1 : 0) + (del ? 1 : 0))}`;
}

function cell(app: App, t: Taker, it: Item, sb: Subj, i: number, r: number, c: number, can2: boolean, mine: boolean, cols: [Subj, number][]): TemplateResult {
  const key = keyOf(t, it), bad = badOf(t, it, sb, i), saved = bad?.raw ?? str((sb === "math" ? t.m : t.s)[i]), v = D.value(key, saved);
  const cls = `inp${mine ? "" : " lock"}${overOf(v, it.max) ? " over" : ""}${SAVING.has(key) ? " saving" : ""}`;
  // live: 쓰는 동안의 빨강은 markOver 가 칸에 바로 붙인다 → 거절되어 앞 값으로 돌아오면 그 빨강도 지워지게 지금 class 와 견준다
  return html`<td class=${live(cls)} ?data-bad-score=${!!bad}><input inputmode="decimal" data-gr=${r} data-gc=${c} aria-label=${`${labelOf(t)} ${SUBJ_KO[sb]} ${it.no}번`} aria-invalid=${bad ? "true" : heldInv(key)} ?disabled=${!can2 || !mine}
    .value=${live(v)} @input=${(e: Event) => { D.input(key)(e); markOver(it.max)(e); }} @blur=${D.blur(key, saved)}
    @change=${(e: Event) => saveCell(app, t.id, sb, i, (e.target as HTMLInputElement).value)}
    @keydown=${(e: KeyboardEvent) => gridMove(e, r, c)} @paste=${(e: ClipboardEvent) => paste(app, DRAWN.rows, cols, r, c, e)}></td>`;
}

interface Cand { id: string; name: string; name_no: number; tag?: string; center: string; tracks: string[] }
const TK: Record<string, string> = { manage: "입시 관리", record: "생기부 진단만", special: "실전특강", naesin: "내신" }; // 학생 목록 칩과 같은 이름(줄이지 않음)
/** 학생 넣기: 기본 목록 = 영재학교·과학고 ∪ 실전특강 지금 학생, 이름으로 찾으면 명부 전체(지난 학년도 학생 포함) */
function addDialog(app: App): void {
  const id = M.id, x = M.sheet?.exam; // 창을 연 때의 시험
  // ferr = 목록 받기 실패(그 자리에 까닭 + [다시 시도]) · err = 넣기(저장) 실패(아래 줄). 같은 칸을 쓰면 받기 실패에 '넣을 학생이 없습니다'가 같이 보였다
  const st = { q: "", rows: null as Cand[] | null, pick: new Set<string>(), names: new Map<string, string>(), err: "", ferr: "", busy: false, searched: false, more: false, prog: "" };
  /** 고른 학생 가운데 지금 목록에 없는 학생(앞서 찾아 고름)의 이름 */
  const unseen = () => { const on = new Set(st.rows?.map((r) => r.id)); return [...st.pick].filter((x) => !on.has(x)).map((x) => st.names.get(x) ?? ""); };
  let no = 0; // 찾기 번호: 먼저 부른 목록의 답이 늦게 와 나중에 찾은 결과를 덮지 않게
  const load = async (redraw: () => void) => {
    const me = ++no; st.rows = null; st.ferr = ""; redraw();
    try { const r = await api<{ rows: Cand[]; searched: boolean; more?: boolean }>("mockStudents", { id, q: st.q }); if (me !== no) return; st.rows = r.rows; st.searched = r.searched; st.more = !!r.more; } catch (e) { if (me !== no) return; st.ferr = errMsg(e); }
    redraw();
  };
  /** [학생 등록] 창에서 만든 학생을 목록 맨 위에 골라 둔 채로 보인다 */
  const made = (L: RegStudent[]) => {
    const add = L.map((x): Cand => ({ id: x.id, name: x.name, name_no: x.name_no, center: centersOf(app).find((c) => c.id === x.center_id)?.name ?? "", tracks: [] }));
    for (const c of add) st.pick.add(c.id);
    st.rows = [...add, ...(st.rows ?? []).filter((r) => !add.some((c) => c.id === r.id))];
    d.redraw();
    // 새 학생과 이름이 같은 학생이 이미 있으면 구별 글이 붙는다(번호는 서버가 센다)
    const names = [...new Set(add.map((c) => c.name))]; // 여러 명을 한꺼번에 등록하면 이름이 수백 개 — 넷씩 차례로 묻는다
    const next = (): void => { const name = names.shift(); if (name) void api<{ rows: Cand[] }>("mockStudents", { id, q: name }).then((r) => {
      for (const c of [...add, ...(st.rows ?? [])]) { const x = r.rows.find((y) => y.id === c.id); if (x) c.tag = x.tag; }
      d.redraw();
    }, () => {}).then(next); };
    for (let n = 0; n < 4; n++) next();
  };
  const d = openDialog("학생 넣기", (close, redraw) => {
    for (const r of st.rows ?? []) st.names.set(r.id, withTag(r.name, r.tag));
    const out = st.rows ? unseen() : [];
    return html`<div class="db">
      <div style="display:flex;gap:8px"><input class="sel" data-nodirty aria-label="이름 검색" placeholder="이름으로 검색(명부 전체)" .value=${st.q}
        @input=${(e: Event) => { st.q = (e.target as HTMLInputElement).value; }} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") void load(redraw); }}>
        <button class="btn" @click=${() => load(redraw)}>검색</button>
        ${studentReg.open ? html`<button class="btn" @click=${() => studentReg.open?.(app, { via: "scores_mock", done: (_n, _s, L) => made(L) })}>명부에 새 학생 등록</button>` : nothing}</div>
      <p class="note">${st.searched ? "이름으로 찾은 학생" : "지금 다니는 입시 · 실전특강 학생"} · 이미 넣은 학생은 빠져 있습니다.</p>
      ${st.more ? html`<p class="note" data-testid="taker-more"><b>학생이 많아 이름 차례로 앞쪽만 보입니다.</b> 보이지 않는 학생은 이름으로 찾아 넣으세요.</p>` : nothing}
      ${M.sheet?.exam.date ? nothing : html`<p class="note" data-testid="no-day">이 시험에 시행일이 없어 학년은 빈칸으로 들어갑니다. [모의고사 설정]에서 시행일을 넣으면 그날의 학교 학년으로 채웁니다.</p>`}
      ${st.ferr ? failHere(st.ferr, () => void load(redraw)) : !st.rows ? html`<div class="loading">불러오는 중…</div>` : !st.rows.length ? html`<div class="empty" style="padding:20px">넣을 학생이 없습니다. 이름을 쓰고 [검색]을 누르세요.</div>` : html`
        <label class="note" style="display:flex;gap:6px;margin-bottom:6px"><input type="checkbox" .checked=${live(st.rows.every((r) => st.pick.has(r.id)))}
          @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; for (const r of st.rows!) if (on) st.pick.add(r.id); else st.pick.delete(r.id); redraw(); }}> 모두 고르기</label>
        <div style="max-height:320px;overflow:auto">${st.rows.map((r) => html`<label class="item" style="cursor:pointer"><input type="checkbox" .checked=${st.pick.has(r.id)}
          @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) st.pick.add(r.id); else st.pick.delete(r.id); redraw(); }}>
          <b>${withTag(r.name, r.tag)}</b><span class="note">${r.center}</span>${r.tracks.map((x) => html`<span class="chip">${TK[x] ?? x}</span>`)}</label>`)}</div>`}
      ${out.length ? html`<p class="note" data-testid="taker-unseen" style="margin:8px 0 0"><b>안 보이는 고른 학생 ${out.length}명</b>도 함께 넣습니다: ${out.slice(0, 5).join(" · ")}${out.length > 5 ? ` 외 ${out.length - 5}명` : ""}. 빼려면 이름으로 찾아 체크를 푸세요.</p>` : nothing}
      ${st.err ? html`<div class="note" style="color:var(--bad)"><b>${st.err}</b></div>` : nothing}
    </div>
    <div class="df"><button class="btn" @click=${close}>닫기</button>
      <button class="btn pri" ?disabled=${!st.pick.size || st.busy} @click=${async () => {
        const ids = [...st.pick];
        st.busy = true; st.err = "";
        const r = await addTakers(ids, (student_ids) => saving(app, () => api<Sheet & { added: number }>("mockTakerAdd", { id, student_ids })), refused, (done) => { st.prog = done ? ` ${done} / ${ids.length}명` : ""; redraw(); });
        if (r.sheet && M.id === id) layTakers(r.sheet);
        if (!r.stop) { const gone = M.id !== id; toast(`${gone && x ? `[${x.school_year}학년도 ${x.round}차] ` : ""}${addedText(r)}`, "ok", { away: gone }); close(); await loadList(app); return; }
        // 멈춤: 들어간 학생은 목록과 고른 것에서 빼고, 남은 학생은 고른 채로 둔다
        const done = new Set(r.done);
        for (const x of done) st.pick.delete(x);
        st.rows = st.rows?.filter((x) => !done.has(x.id)) ?? null;
        st.err = stopText(r, ids.length, errMsg(r.stop.e)); st.busy = false; redraw();
        if (done.size) await loadList(app);
      }}>${st.busy ? `넣는 중…${st.prog}` : `${st.pick.size}명 넣기`}</button></div>`;
  }, { leave: savingLeave(() => st.busy), lock: () => st.busy });
  void load(d.redraw);
}
