// 내신 › 성적 입력(원본 V-09): 센터 한 표에 모든 학교·학년(학교를 안 고르면 학교별로 묶어 보임).
// 공용 입력 표(shared/ui/grid) · 공용 숫자 카드(shared/ui/kpi) · 칸 자동 저장(save.ts) · 학생 이름 링크(학생 요약 옆 창).
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref as oneHref } from "../../../shared/core/sturoute";
import { live } from "lit-html/directives/live.js";
import { band, f1, pc, stat, STATUSES } from "../../../shared/core/naesin_calc";
import { gridMove, inputGrid } from "../../../shared/ui/grid";
import { kpiGrid } from "../../../shared/ui/kpi";
import { mdw, nw, ymdhm } from "../../../shared/ui/ui";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { examId, N, type Row, schoolsOf } from "./state";
import { nameCell } from "./pick";
import { addRows, cellKey, commitNew, D, type Field, label, newRows, type NewRow, paste, removeRow, saveCell, shown } from "./save";
import { stuSees } from "../../../shell/studentreg";

const AREA = "scores_naesin";
const schoolOrder = (id: number) => { const s = N.boot?.schools ?? []; const i = s.findIndex((x) => x.id === id); return i < 0 ? 9999 : i; };
/** 지금 고른 학교급·학교·학년에 맞는 줄(원본 rVisibleRaw), 학교 → 학년 → 이름 순 */
export function visibleRows(rows: Row[]): Row[] {
  return rows.filter((r) => (!N.level || r.level === N.level) && (!N.school || r.school_id === N.school) && (!N.grade || Number(r.grade_at.slice(1)) === N.grade))
    .sort((a, b) => schoolOrder(a.school_id) - schoolOrder(b.school_id) || a.school_name.localeCompare(b.school_name) || a.grade_at.localeCompare(b.grade_at)
      || a.name.localeCompare(b.name) || a.name_no - b.name_no || a.id - b.id);
}
const byWho = (r: Row) => (r.source === "legacy" ? "과거 자료" : r.by_name || r.updated_by);

export function inputMain(app: App, rowsAll: Row[]): TemplateResult {
  const ed = can(app, AREA, "editor");
  const rows = visibleRows(rowsAll), news = ed ? newRows() : [];
  const schools = schoolsOf(N.center).filter((s) => !N.level || s.level === N.level);
  const hi = N.level === "고" || rows.some((r) => r.level === "고") || news.some((n) => schools.find((s) => s.id === n.school_id)?.level === "고");
  const vcols: Field[] = ["score", ...(hi ? ["detail_subject", "achievement", "rank_grade"] as Field[] : []), "status", "teacher_name", "memo"];
  const st = stat(rows), grouped = !N.school;
  const lastOf = () => {
    const l = rows[rows.length - 1], n = news[news.length - 1];
    return {
      school_id: N.school || n?.school_id || l?.school_id || 0,
      grade: N.grade || n?.grade || Number(l?.grade_at.slice(1) ?? 0),
      teacher: n?.f.teacher_name ?? l?.teacher_name ?? "",
    };
  };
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
  const sel = (o: { lab: string; val: string; opts: [string, string][]; dis: boolean; r: number; c: number; on: (v: string) => void; k?: string }) =>
    html`<td class="inp sel3"><select aria-label=${o.lab} ?disabled=${o.dis} data-gr=${o.r} data-gc=${o.c} @keydown=${(e: KeyboardEvent) => move(e, o.r, o.c)}
      @input=${o.k ? D.input(o.k) : null} @change=${(e: Event) => o.on((e.target as HTMLSelectElement).value)}>
      ${o.opts.map(([v, l]) => html`<option value=${v} ?selected=${(o.k ? D.value(o.k, o.val) : o.val) === v}>${l}</option>`)}</select></td>`;
  const schoolOpts = (cur: number, name: string): [string, string][] => {
    const l: [string, string][] = schools.filter((s) => s.active || s.id === cur).map((s) => [String(s.id), s.name]);
    if (cur && !l.some(([v]) => v === String(cur))) l.unshift([String(cur), name]);
    return l;
  };
  const gradeOpts: [string, string][] = [["0", ""], ["1", "1학년"], ["2", "2학년"], ["3", "3학년"]];
  let ri = 0;
  const rowT = (r: Row): TemplateResult => {
    const i = ri++;
    const inp = (f: Field, c: number, lab: string, extra = "", cls = "") => {
      const k = cellKey(r.id, f), saved = shown(r, f);
      return html`<td class="inp ${cls}"><input style=${extra} aria-label=${`${label(r)} ${lab}`} ?disabled=${!ed} data-gr=${i} data-gc=${c} inputmode=${f === "score" ? "decimal" : "text"}
        .value=${live(D.value(k, saved))} @input=${(e: Event) => { D.input(k)(e); if (f === "score") app.redraw(); }} @blur=${D.blur(k, saved)}
        @change=${(e: Event) => saveCell(app, r.id, f, (e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => move(e, i, c)}
        @paste=${ed ? (e: ClipboardEvent) => paste(app, e, rows, i, vcols, vcols.indexOf(f)) : null}></td>`;
    };
    const sc = D.value(cellKey(r.id, "score"), shown(r, "score"));
    const b = band(/^\d{1,3}(\.\d)?$/.test(sc) ? sc : r.score);
    const dispName = `${r.name}${r.name_no || ""}`;
    const stuHref = r.student_id && stuSees(app, N.center) ? oneHref(app.ws, "naesin", r.student_id) : "";
    const nameTd = ed
      ? html`<td class="inp l" title=${dispName}><div class="name-wrap">${nameCell(app, { k: `r${r.id}`, now: dispName, school: r.school_id, grade: r.grade_at, disabled: !r.student_id,
          label: `${label(r)} 이름`, r: i, c: 2, onKey: (e) => move(e, i, 2), onPick: (p) => saveCell(app, r.id, "student_id", p.id) })}${stuHref ? html`<a class="stu-go" data-name=${dispName} href=${stuHref} data-sheet=${r.student_id} title=${`${dispName} 학생 요약`} aria-label=${`${dispName} 학생 요약`}>↗</a>` : nothing}</div></td>`
      : html`<td>${stuHref ? html`<a href=${stuHref} data-sheet=${r.student_id}>${dispName}</a>` : dispName}</td>`;
    return html`<tr data-row=${r.id}>
      <td class="c note">${i + 1}</td>
      ${sel({ lab: `${label(r)} 학교`, val: String(r.school_id), opts: schoolOpts(r.school_id, r.school_name), dis: !ed, r: i, c: 0, k: cellKey(r.id, "school_id"), on: (v) => saveCell(app, r.id, "school_id", v) })}
      ${sel({ lab: `${label(r)} 학년`, val: r.grade_at.slice(1), opts: gradeOpts.slice(1), dis: !ed, r: i, c: 1, k: cellKey(r.id, "grade_at"), on: (v) => saveCell(app, r.id, "grade_at", r.level + v) })}
      ${nameTd}
      ${inp("score", 3, "점수", "font-weight:700")}
      <td class="c">${b ? html`<span class="chip">${b}</span>` : html`<span class="note">-</span>`}</td>
      ${hi ? html`${r.level === "고" ? html`${inp("detail_subject", 4, "상세 과목")}${inp("achievement", 5, "성취도")}${inp("rank_grade", 6, "등급")}` : html`<td></td><td></td><td></td>`}` : nothing}
      ${sel({ lab: `${label(r)} 상태`, val: shown(r, "status"), opts: STATUSES.map((s) => [s, s]), dis: !ed, r: i, c: hi ? 7 : 4, k: cellKey(r.id, "status"), on: (v) => saveCell(app, r.id, "status", v) })}
      ${inp("teacher_name", hi ? 8 : 5, "담당자")}${inp("memo", hi ? 9 : 6, "비고", "", "l")}
      <td class="note who2" title=${`${byWho(r)}${r.updated_at ? ` · 마지막 수정 ${ymdhm(r.updated_at)}` : ""}`}><span>${byWho(r)}</span>${r.source === "legacy" ? nothing : html`<small>${nw(mdw(r.updated_at))}</small>`}</td>
      <td class="act">${ed ? html`<button class="btn sm" aria-label=${`${label(r)} 줄 삭제`} title="이 줄 삭제" @click=${() => removeRow(app, r)}>✕</button>` : nothing}</td>
    </tr>`;
  };
  const newT = (n: NewRow): TemplateResult => {
    const i = ri++, lv = schools.find((s) => s.id === n.school_id)?.level ?? "";
    const set = (k: keyof NewRow["f"]) => (e: Event) => { n.f[k] = (e.target as HTMLInputElement).value; if (k === "score") app.redraw(); };
    const txt = (k: keyof NewRow["f"], c: number, lab: string, cls = "") => html`<td class="inp ${cls}"><input aria-label=${`새 줄 ${lab}`} data-gr=${i} data-gc=${c} .value=${live(n.f[k])} @input=${set(k)}
      @keydown=${(e: KeyboardEvent) => move(e, i, c)}></td>`;
    const b = band(/^\d{1,3}(\.\d)?$/.test(n.f.score) ? n.f.score : null);
    return html`<tr class="past" data-new=${n.lk}>
      <td class="c note">${i + 1}</td>
      ${sel({ lab: "새 줄 학교", val: String(n.school_id || ""), opts: [["", "학교"], ...schoolOpts(0, "")], dis: !!n.busy, r: i, c: 0, on: (v) => { n.school_id = Number(v); void commitNew(app, n); app.redraw(); } })}
      ${sel({ lab: "새 줄 학년", val: String(n.grade), opts: gradeOpts, dis: !!n.busy, r: i, c: 1, on: (v) => { n.grade = Number(v); void commitNew(app, n); app.redraw(); } })}
      <td class="inp l">${nameCell(app, { k: `n${n.lk}`, now: n.student?.label ?? "", school: n.school_id, grade: lv && n.grade ? lv + n.grade : "", disabled: !!n.busy, label: "새 줄 이름",
        r: i, c: 2, onKey: (e) => move(e, i, 2),
        onPick: (p) => {
          n.student = { id: p.id, label: p.label };
          const g = p.entry_year ? N.year - p.entry_year + 1 : 0;
          if (!n.grade && lv === "중" && g >= 1 && g <= 3) n.grade = g;
          void commitNew(app, n); app.redraw();
        } })}</td>
      ${txt("score", 3, "점수")}
      <td class="c">${b ? html`<span class="chip">${b}</span>` : html`<span class="note">-</span>`}</td>
      ${hi ? html`${txt("detail_subject", 4, "상세 과목")}${txt("achievement", 5, "성취도")}${txt("rank_grade", 6, "등급")}` : nothing}
      ${sel({ lab: "새 줄 상태", val: n.f.status, opts: STATUSES.map((s) => [s, s]), dis: !!n.busy, r: i, c: hi ? 7 : 4, on: (v) => { n.f.status = v; } })}
      ${txt("teacher_name", hi ? 8 : 5, "담당자")}${txt("memo", hi ? 9 : 6, "비고", "l")}
      <td class="note">${n.busy ? "저장 중…" : n.err ? html`<span style="color:var(--bad)" title=${n.err}>저장 안 됨</span> <button class="btn sm" @click=${() => commitNew(app, n)}>다시</button>` : "새 줄"}</td>
      <td class="act"><button class="btn sm" aria-label="새 줄 삭제" title="이 줄 삭제" @click=${() => { const l = newRows(); l.splice(l.indexOf(n), 1); app.redraw(); }}>✕</button></td>
    </tr>`;
  };
  const span = hi ? 14 : 11;
  const body: TemplateResult[] = [];
  if (!rowsAll.length) {
    body.push(html`<tr class="sub-h"><td colspan=${span}>이 시험에 입력된 성적이 없습니다.${ed ? " 아래 빈 줄에 학교·학년·이름을 고르면 저장됩니다." : ""}</td></tr>`);
  }
  let cur = "";
  for (const r of rows) {
    if (grouped && r.school_name !== cur) { cur = r.school_name; body.push(html`<tr class="sub-h"><td colspan=${span}>${cur} <span class="note">${rows.filter((x) => x.school_name === cur).length}명</span></td></tr>`); }
    body.push(rowT(r));
  }
  if (news.length) {
    if (rowsAll.length) body.push(html`<tr class="sub-h"><td colspan=${span}>새로 추가한 줄</td></tr>`);
    for (const n of news) body.push(newT(n));
  }
  const cols = html`<colgroup>
    <col style="width:44px"><col style="width:116px"><col style="width:68px"><col style="min-width:170px">
    <col style="width:60px"><col style="width:80px">
    ${hi ? html`<col style="width:92px"><col style="width:56px"><col style="width:52px">` : nothing}
    <col style="width:82px"><col style="width:80px"><col style="min-width:120px"><col style="width:98px"><col style="width:42px">
  </colgroup>`;
  const head = html`<tr><th>번호</th><th>학교</th><th>학년</th><th>이름</th><th>점수</th><th>점수 범위</th>${hi ? html`<th>상세 과목</th><th>성취도</th><th>등급</th>` : nothing}<th>상태</th><th>담당자</th><th>비고</th><th>입력자</th><th></th></tr>`;
  const note = ed
    ? html`<span data-testid="naesin-fresh">칸을 벗어나면 바로 저장됩니다 · Enter·화살표로 이동 · 엑셀 붙여넣기 지원 · 이름은 명부에서 고릅니다${N.fresh ? ` · ${N.fresh}` : ""}</span>`
    : "";
  return html`<div class="content">
    ${rowsAll.length || examId() ? kpiGrid([
      { k: "응시", v: html`${st.n}<small>명</small>`, s: `입력 ${st.all}명` },
      { k: "평균", v: f1(st.avg), s: `최고 ${f1(st.max)} · 최저 ${f1(st.min)}` },
      { k: "만점", v: html`${st.full}<small>명</small>`, s: pc(st.full, st.n) },
      { k: "90점 이상", v: html`${st.p90}<small>명</small>`, s: pc(st.p90, st.n) },
    ]) : nothing}
    ${inputGrid({
      label: "내신 성적", cls: "mk full", style: `min-width:${hi ? 1120 : 920}px`,
      cols, head, body: html`${body}`,
      add: ed ? { on1: () => { addRows(1, lastOf()); app.redraw(); }, on5: () => { addRows(5, lastOf()); app.redraw(); }, on10: () => { addRows(10, lastOf()); app.redraw(); } } : null,
      note, viewOnly: ed ? undefined : "점수는",
    })}
  </div>`;
}
