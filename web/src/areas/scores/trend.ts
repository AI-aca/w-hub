// 모의고사 › 성적 추이(원본 학생별 성적 추이 탭 L1481~L1549 + 반·센터 추이): 고른 학년도의 모든 시험을 함께 본다(시험 하나를 고르지 않음).
//   학생: 명부 학생 번호로 묶은 시험별 점수·석차·백분위 표 + 그래프 12개(원본과 같은 값, trend_view.ts). 보존용 기록은 학생 목록에 없다.
//   반·센터(원본에 없음): 그 반(지금 실전특강 반 배정)·센터(그 시험 응시 때 센터, 지금 운영 센터만) 학생만으로 다시 계산한 평균의 시험별 흐름.
// 다른 분이 새로 입력하면 '다른 분이 새로 입력한 점수가 있습니다 [새로 고침]'(원본 B-46, 자동으로 다시 그리지 않음 — 10초마다 시험 목록만 가볍게 확인).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { calc, f1, type Num } from "../../shared/core/mock_calc";
import { errMsg, every, loopAlive, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { type ExamRow, M, type Sheet, toCalc } from "./state";
import { avgPick, groupAvg, lineColor, lineSvg, type TExam, TG, trendChart, trendRows, trendTable } from "./trend_view";
import "./report.css";
import { parseRoute } from "../../shared/core/route";

interface Stu { id: string; name: string; name_no: number; center_id: number | null; center: string; center_kind: string; classes: string[] }
const T = {
  year: 0, loading: false, data: null as TExam[] | null, sheets: [] as Sheet[], students: [] as Stu[], err: "", stamp: "", fresh: false, stop: null as null | (() => void),
  mode: "stu" as "stu" | "class" | "center", sid: "", center: "", metric: "conv",
};
const stampOf = (rows: ExamRow[], year: number) => rows.filter((e) => e.school_year === year).map((e) => `${e.id}:${e.updated_at}:${e.takers}`).join("|");
const labelOf = (p: Stu) => p.name + (p.name_no > 0 ? String(p.name_no) : "");

/** keep: 화면을 비우지 않고 다시 받는다(다른 메뉴에 다녀왔을 때·새로 고침) */
async function load(app: App, year: number, keep = false): Promise<void> {
  T.year = year; T.loading = true; T.err = ""; T.fresh = false;
  if (!keep) T.data = null;
  try {
    const r = await api<{ exams: Sheet[]; students: Stu[] }>("mockTrend", { school_year: year });
    if (T.year !== year) return;
    T.sheets = r.exams; T.students = r.students;
    T.data = r.exams.filter((s) => s.takers.length).map((s) => {
      const ex = toCalc(s), k = calc(ex), idx = new Map<string, number>();
      s.takers.forEach((t, i) => { if (t.student_id) idx.set(t.student_id, i); });
      return { id: s.exam.id, round: s.exam.round, title: s.exam.title, ex, k, idx };
    });
    T.stamp = stampOf((await api<{ rows: ExamRow[] }>("mockList")).rows, year);
  } catch (e) { if (T.year === year) { T.err = errMsg(e); T.data = []; } }
  if (T.year !== year) return;
  T.loading = false;
  watch(app, year); // 다시 그리기 전에 켬: 그리기는 바로 돌아 trendMain 이 loopAlive=false 로 보고 한 번 더 받던 것을 막음
  app.redraw();
}
/** 10초마다 시험 목록만 받아 이 학년도 시험이 바뀌었는지 본다. 바뀌면 안내만(새로 고침은 사람이 누름) */
function watch(app: App, year: number): void { // 로그아웃 때 멈춤은 shared/ui/ui.ts stopLoops — 멈춘 손잡이는 loopAlive 가 false 라 화면에 들어오면 다시 켬(확인 검수 L-1′)
  T.stop?.();
  T.stop = every(10000, async () => {
    if (T.year !== year || !(parseRoute().menu === "mock" && parseRoute().parts[1] === "trend")) { T.stop = null; return false; }
    const s = stampOf((await api<{ rows: ExamRow[] }>("mockList")).rows, year);
    if (s !== T.stamp && !T.fresh) { T.fresh = true; app.redraw(); }
    return true;
  });
}

function stuView(app: App, data: TExam[]): TemplateResult {
  const centers = [...new Set(T.students.map((p) => p.center).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko"));
  if (T.center && !centers.includes(T.center)) T.center = "";
  const opt = (p: Stu) => ({ id: p.id, label: `${labelOf(p)} (${p.center || "센터 없음"})`, center: p.center });
  const all = T.students.map(opt).sort((a, b) => a.label.localeCompare(b.label, "ko"));
  const list = all.filter((o) => !T.center || o.center === T.center);
  if (!list.some((o) => o.id === T.sid)) T.sid = list[0]?.id ?? "";
  const go = (id: string) => { T.sid = id; app.redraw(); };
  const step = (d: number) => { const j = list.findIndex((o) => o.id === T.sid) + d; if (list[j]) go(list[j].id); else toast(`${T.center ? `${T.center} 센터의 ` : ""}${d < 0 ? "첫 번째" : "마지막"} 학생입니다.`); };
  const search = (e: Event) => {
    const inp = e.target as HTMLInputElement, q = inp.value.trim(); if (!q) return;
    const hit = all.filter((o) => o.label === q || o.label.split(" (")[0] === q);
    if (hit.length === 1) { if (T.center && T.center !== hit[0].center) T.center = hit[0].center; go(hit[0].id); inp.value = ""; }
    else if (hit.length > 1) toast(`${q} 학생이 ${hit.length}명입니다. 목록에서 센터까지 골라 주세요.`);
    else toast("해당 이름의 학생이 없습니다.");
  };
  const rows = T.sid ? trendRows(data, T.sid) : [];
  const labels = rows.map((r) => r.round + "차");
  return html`<div class="mk-pbar">
      <input class="sel" style="width:210px" list="mk-tr-names" placeholder="학생 이름 검색 (전체 센터)" aria-label="학생 이름 검색" @change=${search}>
      <datalist id="mk-tr-names">${all.map((o) => html`<option value=${o.label}></option>`)}</datalist>
      <select class="sel" style="width:auto" aria-label="센터" @change=${(e: Event) => { T.center = (e.target as HTMLSelectElement).value; T.sid = ""; app.redraw(); }}>
        <option value="">전체 센터</option>${centers.map((c) => html`<option ?selected=${c === T.center}>${c}</option>`)}</select>
      <span class="note">학생</span>
      <select class="sel" style="width:auto;min-width:170px" aria-label="학생" @change=${(e: Event) => go((e.target as HTMLSelectElement).value)}>
        ${list.map((o) => html`<option value=${o.id} ?selected=${o.id === T.sid}>${o.label}</option>`)}</select>
      <button class="btn sm" aria-label="앞 학생" @click=${() => step(-1)}>◀</button><button class="btn sm" aria-label="다음 학생" @click=${() => step(1)}>▶</button>
    </div>
    ${!list.length ? html`<div class="card"><div class="empty">이 학년도 시험에 응시한 명부 학생이 없습니다.</div></div>` : html`
    ${trendTable(rows)}
    <p class="note" style="margin:-8px 0 14px">${T.year}학년도 시험 ${data.length}개에서 같은 학생(명부의 한 사람)을 묶어 보여 줍니다. 석차·백분위는 그 시험 전체(전 센터) 기준입니다. 백분위는 석차 ÷ 응시자 수(작을수록 상위)입니다.</p>
    ${rows.length ? html`<div class="trgrid">${TG.map(([g, l]) => ["점수", "석차", "백분위"].map((t) => {
      const c = trendChart(rows, g, t);
      return html`<div class="card trc"><div class="trt">${l} ${t} 추이</div><div class="trbox">${lineSvg(labels, c.raw, t === "석차" ? 1 : 0, c.maxY, t !== "점수", c.fmt, lineColor(g))}</div></div>`; }))}</div>` : nothing}`}`;
}

/** 반·센터 평균 흐름: 줄 = 차수, 칸 = 무리마다 평균(인원). 맨 앞 칸 = 시험 전체 평균 */
function groupView(app: App, data: TExam[]): TemplateResult {
  const byClass = T.mode === "class";
  const sById = new Map(T.students.map((p) => [p.id, p]));
  const groups: { key: string; label: string; take: (d: TExam, j: number) => boolean }[] = byClass
    ? [...new Set(T.students.flatMap((p) => p.classes))].sort((a, b) => a.localeCompare(b, "ko")).map((c) => ({ key: c, label: c,
      take: (d, j) => { const sid = T.sheets.find((s) => s.exam.id === d.id)!.takers[j].student_id; return !!sid && !!sById.get(sid)?.classes.includes(c); } }))
    : [...new Set(T.sheets.flatMap((s) => s.takers.filter((t) => t.student_id && t.center_kind === "current").map((t) => t.center)))].sort((a, b) => a.localeCompare(b, "ko"))
      .map((c) => ({ key: c, label: c, take: (d, j) => { const t = T.sheets.find((s) => s.exam.id === d.id)!.takers[j]; return !!t.student_id && t.center === c; } }));
  const metric = TG.find((x) => x[0] === T.metric) ?? TG[0];
  const cells = data.map((d) => ({ d, all: { v: avgPick(d.k.A, metric[0]), n: d.k.N }, g: groups.map((gr) => { const a = groupAvg(d.ex, (j) => gr.take(d, j)); return a ? { v: avgPick(a.A, metric[0]), n: a.N } : null; }) }));
  const labels = data.map((d) => d.round + "차");
  const top = Math.max(...data.map((d) => metric[2](d.k)));
  const show = (c: { v: Num; n: number } | null) => (c ? html`<td class="b0 big">${f1(c.v)}</td><td class="muted">${c.n}명</td>` : html`<td class="b0 muted">-</td><td class="muted">-</td>`);
  return html`<div class="mk-pbar"><span class="note">값</span>
      <select class="sel" style="width:auto" aria-label="평균 값" @change=${(e: Event) => { T.metric = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        ${TG.map(([g, l]) => html`<option value=${g} ?selected=${g === T.metric}>${l} 평균</option>`)}</select>
      <span class="note">${byClass ? "반 = 지금 실전특강 반 배정(쓰는 중인 과정에서 수강 중)." : "센터 = 그 시험을 볼 때 센터(지금 운영 센터만)."} 평균은 그 ${byClass ? "반" : "센터"} 학생만으로 다시 계산한 평균입니다(성적표 학년 평균과 같은 방법).</span></div>
    ${!groups.length ? html`<div class="card"><div class="empty">${byClass ? "실전특강 반에 배정된 응시 학생이 없습니다." : "지금 운영 센터의 응시 학생이 없습니다."}</div></div>` : html`
    <div class="tw tbox" style="margin-bottom:16px;overflow:auto"><table class="v"><thead>
      <tr><th rowspan="2">차수</th><th colspan="2" class="b0">전체</th>${groups.map((g) => html`<th colspan="2" class="b0">${g.label}</th>`)}</tr>
      <tr class="subrow"><th class="b0">${metric[1]} 평균</th><th>인원</th>${groups.map(() => html`<th class="b0">${metric[1]} 평균</th><th>인원</th>`)}</tr></thead>
      <tbody>${cells.map((c) => html`<tr><td><b>${c.d.round}차</b></td>${show(c.all)}${c.g.map(show)}</tr>`)}</tbody></table></div>
    <div class="trgrid">${[{ label: "전체", raw: cells.map((c) => c.all.v) }, ...groups.map((g, n) => ({ label: g.label, raw: cells.map((c) => c.g[n]?.v ?? null) }))].map((x, n) =>
      html`<div class="card trc"><div class="trt">${x.label} ${metric[1]} 평균 추이</div><div class="trbox">${lineSvg(labels, x.raw, 0, top, false, (y) => f1(y), lineColor(TG[n % TG.length][0]))}</div></div>`)}</div>`}`;
}

export function trendMain(app: App): TemplateResult {
  const year = M.year;
  if (T.year !== year) void load(app, year);
  else if (!T.loading && !loopAlive(T.stop)) void load(app, year, true); // 다른 메뉴·탭에 다녀오면 멈춘 확인을 다시 켜고 새로 받음
  const tabs = [["stu", "학생"], ["class", "반"], ["center", "센터"]] as const;
  const body = T.err ? html`<div class="card"><div class="empty">${T.err}</div></div>`
    : !T.data ? html`<div class="loading">${year}학년도 시험 자료를 불러오는 중…</div>`
    : !T.data.length ? html`<div class="card"><div class="empty">${year}학년도에 학생이 입력된 시험이 없습니다.</div></div>`
    : T.mode === "stu" ? stuView(app, T.data) : groupView(app, T.data);
  return html`<div class="content mtrend">
    <div class="pickbar"><span class="note"><b>${year}학년도</b> 전체 차수를 함께 봅니다(위 조건 줄의 학년도를 바꾸면 바뀝니다).</span><div class="sp"></div>
      <div class="seg" role="group" aria-label="추이 단위">${tabs.map(([k, l]) => html`<button class="btn sm ${T.mode === k ? "pri" : ""}" aria-pressed=${T.mode === k ? "true" : "false"} @click=${() => { T.mode = k; app.redraw(); }}>${l}</button>`)}</div></div>
    ${body}
    ${T.fresh ? html`<div class="mk-fresh" role="status">다른 분이 새로 입력한 점수가 있습니다 <button class="btn sm" @click=${() => load(app, year, true)}>새로 고침</button></div>` : nothing}
  </div>`;
}
