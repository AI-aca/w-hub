// 성적 › 내신 › 성적 입력(원본 V-09, 화면 L2290~L2467): 센터 한 표에 모든 학교·학년(학교를 안 고르면 학교별로 묶어 보임, Q-20·D-14).
// 열: 학교·학년·이름·점수·점수 범위(읽기)·(고등이 있으면 상세 과목·성취도·등급)·상태·담당자·비고·입력자. 칸을 벗어나면 그 칸만 저장(save.ts).
// 입력 권한이 없으면 같은 표를 읽기만. 새 줄은 학교·학년·이름(명부)을 다 고르면 서버에 만든다. 요약은 계산 파일(stat·f1, Q-07).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { band, f1, pc, stat, STATUSES } from "../../../shared/core/naesin_calc";
import type { App } from "../../../shell/app";
import { can } from "../../../shell/app";
import { examId, N, type Row, schoolsOf } from "./state";
import { nameCell } from "./pick";
import { addRows, cellKey, commitNew, D, type Field, held, label, newRows, type NewRow, paste, removeRow, retryNow, saveCell, shown, bar } from "./save";

const AREA = "scores_naesin";
const lvName = (l: string) => (l === "고" ? "고등" : l === "중" ? "중학교" : "");
const schoolOrder = (id: number) => { const s = N.boot?.schools ?? []; const i = s.findIndex((x) => x.id === id); return i < 0 ? 9999 : i; };
/** 지금 고른 학교급·학교·학년에 맞는 줄(원본 rVisibleRaw), 학교 → 학년 → 이름 순 */
export function visibleRows(rows: Row[]): Row[] {
  return rows.filter((r) => (!N.level || r.level === N.level) && (!N.school || r.school_id === N.school) && (!N.grade || Number(r.grade_at.slice(1)) === N.grade))
    .sort((a, b) => schoolOrder(a.school_id) - schoolOrder(b.school_id) || a.school_name.localeCompare(b.school_name) || a.grade_at.localeCompare(b.grade_at)
      || a.name.localeCompare(b.name) || a.name_no - b.name_no || a.id - b.id);
}
const byWho = (r: Row) => (r.source === "legacy" ? "과거 자료" : r.by_name || r.updated_by.split("@")[0]);
const md = (v: string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? "" : `${d.getMonth() + 1}/${d.getDate()}`; };

/** Enter·↑·↓: 같은 열의 아래·위 칸으로(원본 B-50). 마지막 줄에서 Enter 면 새 줄 */
function move(app: App, e: KeyboardEvent, r: number, c: number, last: () => void): void {
  if (e.key !== "Enter" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const to = e.key === "ArrowUp" ? r - 1 : r + 1;
  const next = document.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-nr="${to}"][data-nc="${c}"]`);
  if (next) { e.preventDefault(); next.focus(); if (next instanceof HTMLInputElement) next.select(); }
  else if (e.key === "Enter") { e.preventDefault(); last(); app.redraw(); }
}

export function inputMain(app: App, rowsAll: Row[]): TemplateResult {
  const ed = can(app, AREA, "editor");
  const rows = visibleRows(rowsAll), news = ed ? newRows() : [];
  const schools = schoolsOf(N.center).filter((s) => !N.level || s.level === N.level);
  const hi = N.level === "고" || rows.some((r) => r.level === "고") || news.some((n) => schools.find((s) => s.id === n.school_id)?.level === "고");
  const vcols: Field[] = ["score", ...(hi ? ["detail_subject", "achievement", "rank_grade"] as Field[] : []), "status", "teacher_name", "memo"];
  const st = stat(rows), grouped = !N.school;
  const w = [44, 110, 60, 110, 56, 76, ...(hi ? [90, 52, 48] : []), 78, 78, hi ? 110 : 180, 96, 40]; // 1360px 화면에서 고등 열이 있어도 입력자·삭제까지 보이게
  const lastOf = () => { const l = rows[rows.length - 1], n = news[news.length - 1]; return n ? { school_id: n.school_id, grade: n.grade, teacher: n.f.teacher_name } : { school_id: N.school || l?.school_id || 0, grade: N.grade || Number(l?.grade_at.slice(1) ?? 0), teacher: l?.teacher_name ?? "" }; };
  if (ed && !rows.length && !news.length && !rowsAll.length) addRows(5, lastOf());
  const sel = (o: { lab: string; val: string; opts: [string, string][]; dis: boolean; r: number; c: number; on: (v: string) => void; k?: string }) =>
    html`<td class="inp sel3"><select aria-label=${o.lab} ?disabled=${o.dis} data-nr=${o.r} data-nc=${o.c} @keydown=${(e: KeyboardEvent) => move(app, e, o.r, o.c, () => addRows(1, lastOf()))}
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
    const inp = (f: Field, c: number, lab: string, extra = "") => {
      const k = cellKey(r.id, f), saved = shown(r, f);
      return html`<td class="inp"><input style=${extra} aria-label=${`${label(r)} ${lab}`} ?disabled=${!ed} data-nr=${i} data-nc=${c} inputmode=${f === "score" ? "decimal" : "text"}
        
        .value=${live(D.value(k, saved))} @input=${(e: Event) => { D.input(k)(e); if (f === "score") app.redraw(); }} @blur=${D.blur(k, saved)}
        @change=${(e: Event) => saveCell(app, r.id, f, (e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => move(app, e, i, c, () => addRows(1, lastOf()))}
        @paste=${ed ? (e: ClipboardEvent) => paste(app, e, rows, i, vcols, vcols.indexOf(f)) : null}></td>`;
    };
    const sc = D.value(cellKey(r.id, "score"), shown(r, "score"));
    const b = band(/^\d{1,3}(\.\d)?$/.test(sc) ? sc : r.score);
    return html`<tr data-row=${r.id}>
      <td class="c note">${i + 1}</td>
      ${sel({ lab: `${label(r)} 학교`, val: String(r.school_id), opts: schoolOpts(r.school_id, r.school_name), dis: !ed, r: i, c: 0, k: cellKey(r.id, "school_id"), on: (v) => saveCell(app, r.id, "school_id", v) })}
      ${sel({ lab: `${label(r)} 학년`, val: r.grade_at.slice(1), opts: gradeOpts.slice(1), dis: !ed, r: i, c: 1, k: cellKey(r.id, "grade_at"), on: (v) => saveCell(app, r.id, "grade_at", r.level + v) })}
      <td class="inp" title=${`${r.name}${r.name_no || ""}`}>${nameCell(app, { k: `r${r.id}`, now: `${r.name}${r.name_no || ""}`, school: r.school_id, grade: r.grade_at, disabled: !ed || !r.student_id,
        label: `${label(r)} 이름`, onPick: (p) => saveCell(app, r.id, "student_id", p.id) })}</td>
      ${inp("score", 3, "점수", "font-weight:700")}
      <td class="c">${b ? html`<span class="chip">${b}</span>` : html`<span class="note">-</span>`}</td>
      ${hi ? html`${r.level === "고" ? html`${inp("detail_subject", 4, "상세 과목")}${inp("achievement", 5, "성취도")}${inp("rank_grade", 6, "등급")}` : html`<td></td><td></td><td></td>`}` : nothing}
      ${sel({ lab: `${label(r)} 상태`, val: shown(r, "status"), opts: STATUSES.map((s) => [s, s]), dis: !ed, r: i, c: hi ? 7 : 4, k: cellKey(r.id, "status"), on: (v) => saveCell(app, r.id, "status", v) })}
      ${inp("teacher_name", hi ? 8 : 5, "담당자")}${inp("memo", hi ? 9 : 6, "비고", "text-align:left;padding:0 6px")}
      <td class="note" title=${r.updated_at ? `마지막 수정 ${new Date(r.updated_at).toLocaleString()}` : ""}>${byWho(r)} <small>${r.source === "legacy" ? "" : md(r.updated_at)}</small></td>
      <td class="c">${ed ? html`<button class="btn sm" aria-label=${`${label(r)} 줄 삭제`} title="이 줄 삭제" @click=${() => removeRow(app, r)}>✕</button>` : nothing}</td>
    </tr>`;
  };
  const newT = (n: NewRow): TemplateResult => {
    const i = ri++, lv = schools.find((s) => s.id === n.school_id)?.level ?? "";
    const set = (k: keyof NewRow["f"]) => (e: Event) => { n.f[k] = (e.target as HTMLInputElement).value; if (k === "score") app.redraw(); };
    const txt = (k: keyof NewRow["f"], c: number, lab: string) => html`<td class="inp"><input aria-label=${`새 줄 ${lab}`} data-nr=${i} data-nc=${c} .value=${n.f[k]} @input=${set(k)}
      @keydown=${(e: KeyboardEvent) => move(app, e, i, c, () => addRows(1, lastOf()))}></td>`;
    const b = band(/^\d{1,3}(\.\d)?$/.test(n.f.score) ? n.f.score : null);
    return html`<tr class="past" data-new=${n.lk}>
      <td class="c note">${i + 1}</td>
      ${sel({ lab: "새 줄 학교", val: String(n.school_id || ""), opts: [["", "학교"], ...schoolOpts(0, "")], dis: !!n.busy, r: i, c: 0, on: (v) => { n.school_id = Number(v); void commitNew(app, n); app.redraw(); } })}
      ${sel({ lab: "새 줄 학년", val: String(n.grade), opts: gradeOpts, dis: !!n.busy, r: i, c: 1, on: (v) => { n.grade = Number(v); void commitNew(app, n); app.redraw(); } })}
      <td class="inp">${nameCell(app, { k: `n${n.lk}`, now: n.student?.label ?? "", school: n.school_id, grade: lv && n.grade ? lv + n.grade : "", disabled: !!n.busy, label: "새 줄 이름",
        onPick: (p) => {
          n.student = { id: p.id, label: p.label };
          const g = p.entry_year ? N.year - p.entry_year + 1 : 0; // 명부 입학연도 = 중1 입학 학년도
          if (!n.grade && lv === "중" && g >= 1 && g <= 3) n.grade = g;
          void commitNew(app, n); app.redraw();
        } })}</td>
      ${txt("score", 3, "점수")}
      <td class="c">${b ? html`<span class="chip">${b}</span>` : html`<span class="note">-</span>`}</td>
      ${hi ? html`${txt("detail_subject", 4, "상세 과목")}${txt("achievement", 5, "성취도")}${txt("rank_grade", 6, "등급")}` : nothing}
      ${sel({ lab: "새 줄 상태", val: n.f.status, opts: STATUSES.map((s) => [s, s]), dis: !!n.busy, r: i, c: hi ? 7 : 4, on: (v) => { n.f.status = v; } })}
      ${txt("teacher_name", hi ? 8 : 5, "담당자")}${txt("memo", hi ? 9 : 6, "비고")}
      <td class="note">${n.busy ? "저장 중…" : n.err ? html`<span style="color:var(--bad)" title=${n.err}>저장 못 함</span> <button class="btn sm" @click=${() => commitNew(app, n)}>다시</button>` : "새 줄"}</td>
      <td class="c"><button class="btn sm" aria-label="새 줄 삭제" title="이 줄 삭제" @click=${() => { const l = newRows(); l.splice(l.indexOf(n), 1); app.redraw(); }}>✕</button></td>
    </tr>`;
  };
  const span = w.length;
  const body: TemplateResult[] = [];
  let cur = "";
  for (const r of rows) {
    if (grouped && r.school_name !== cur) { cur = r.school_name; body.push(html`<tr class="sub-h"><td colspan=${span}>${cur} <span class="note">${rows.filter((x) => x.school_name === cur).length}명</span></td></tr>`); }
    body.push(rowT(r));
  }
  if (news.length) { body.push(html`<tr class="sub-h"><td colspan=${span}>새로 추가한 줄 <span class="note">학교·학년·이름을 고르면 저장됩니다</span></td></tr>`); for (const n of news) body.push(newT(n)); }
  const blank = rows.filter((r) => r.score == null || (r.status || "정상") !== "정상").length;
  const scope = !N.school && !N.grade
    ? html`${lvName(N.level) || "모든 학교급"} 전체 학교 · 전체 학년 <b>${rows.length}명</b> 모두 보는 중 · 학교 ${new Set(rows.map((r) => r.school_id)).size}곳(학교별로 묶어 보여 줌)`
    : html`🔎 <b>${[N.school ? schools.find((s) => s.id === N.school)?.name : lvName(N.level) + " 전체", N.grade ? `${N.grade}학년` : ""].filter(Boolean).join(" · ")}</b>만 보는 중 — 등록 <b>${rows.length}명</b>
      <button class="btn sm" @click=${() => { N.school = 0; N.grade = 0; app.redraw(); }}>전체 보기</button>`;
  return html`<div class="content">
    ${rowsAll.length || examId() ? html`<div class="kpis">
      <div class="kpi"><div class="k">응시</div><div class="v">${st.n}<small>명</small></div><div class="s">입력 ${st.all}명</div></div>
      <div class="kpi"><div class="k">평균</div><div class="v">${f1(st.avg)}</div><div class="s">최고 ${f1(st.max)} · 최저 ${f1(st.min)}</div></div>
      <div class="kpi"><div class="k">만점</div><div class="v">${st.full}<small>명</small></div><div class="s">${pc(st.full, st.n)}</div></div>
      <div class="kpi"><div class="k">90점 이상</div><div class="v">${st.p90}<small>명</small></div><div class="s">${pc(st.p90, st.n)}</div></div>
    </div>` : nothing}
    ${!rowsAll.length ? html`<div class="card" style="margin-bottom:10px"><div class="empty" style="padding:14px">이 시험에 입력된 성적이 없습니다.${ed ? " 아래 빈 줄에 학교·학년·이름을 고르면 저장됩니다." : ""}</div></div>` : nothing}
    <div class="pickbar">
      <span class="note">${scope} — 점수 입력 <b>${rows.length - blank}명</b>${blank ? html` · 점수 빈칸·미응시 등 ${blank}명` : nothing}</span>
      <div class="sp"></div>
      ${ed ? bar(app, held() ? html`<button class="btn sm" @click=${() => retryNow(app)}>다시 시도</button>` : "") : html`<span class="note">보기 전용 — 입력 권한이 없습니다.</span>`}
    </div>
    <div class="gridwrap"><table class="g mk fixed" aria-label="내신 성적" style=${`width:${w.reduce((a, x) => a + x, 0)}px`}>
      <colgroup>${w.map((x) => html`<col style=${`width:${x}px`}>`)}</colgroup>
      <thead><tr><th>번호</th><th>학교</th><th>학년</th><th>이름</th><th>점수</th><th>점수 범위</th>${hi ? html`<th>상세 과목</th><th>성취도</th><th>등급</th>` : nothing}<th>상태</th><th>담당자</th><th>비고</th><th>입력자</th><th></th></tr></thead>
      <tbody>${body}</tbody></table></div>
    ${ed ? html`<div class="pickbar" style="margin-top:10px">
      ${[1, 5, 10].map((n) => html`<button class="btn sm" @click=${() => { addRows(n, lastOf()); app.redraw(); }}>+ ${n}줄</button>`)}
      <span class="note">칸을 벗어나면 그 칸만 바로 저장됩니다. Enter·↓ 아래 칸. 엑셀에서 여러 칸을 복사해 점수~비고 칸에 붙여넣으면 오른쪽·아래로 채웁니다(틀린 칸이 하나라도 있으면 아무것도 넣지 않음, 새 줄 제외).
        이름은 학생 명부에서 고릅니다.</span></div>` : nothing}
  </div>`;
}
