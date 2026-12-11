// 기출 분석 › 출제 통계(V-06) · 기출 시험 목록(V-07, 공용 table.t, 범위는 조건 줄 A.listScope).
import { html, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { LEVEL_NAME, type StatsArgs, statsCharts, statsFileBase, statsImageView, type StatsResult } from "../../shared/core/paper_calc";
import { askTheme } from "../../shared/ui/image_save";
import { kpiGrid } from "../../shared/ui/kpi";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { errMsg, nw, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { A, centerName, codesOf, layoutOf, type PaperItem, schoolsOf, yearOptions } from "./state";
import { statsChart, statsImage } from "./paper_view";
import { savePaperPng } from "./paper_export";

const ST = { key: "", f: null as null | StatsArgs, r: null as StatsResult | null, err: "", seq: 0, busy: false };
const sel = (v: number | string | null) => (v == null ? "" : String(v));

function ensure(app: App): StatsArgs {
  const key = `${A.center}|${A.subject}|${A.year}|${A.level}|${A.school}|${A.grade}|${A.sem}|${A.period}`;
  if (ST.key !== key || !ST.f) {
    const lv = schoolsOf().some((s) => s.level === A.level) ? A.level : schoolsOf().some((s) => s.level === "중") ? "중" : schoolsOf()[0]?.level ?? "중";
    ST.key = key;
    ST.f = { year: A.year, level: lv, school_id: A.school || null, grade: A.grade || null, semester: A.sem || null, term: A.period || null };
    void load(app);
  }
  return ST.f;
}
async function load(app: App): Promise<void> {
  const my = ++ST.seq, f = ST.f!;
  ST.r = null; ST.err = "";
  try {
    const r = await api<StatsResult>("anaStats", { center_id: A.center, subject: A.subject, school_year: f.year, level: f.level, school_id: f.school_id ?? "",
      grade: f.grade ?? "", semester: f.semester ?? "", term: f.term ?? "" });
    if (my === ST.seq) ST.r = r;
  } catch (e) { if (my === ST.seq) ST.err = errMsg(e); }
  app.redraw();
}

async function saveImg(app: App): Promise<void> {
  const r = ST.r, f = ST.f!;
  if (!r || !r.total) { toast("이 조건에는 저장할 기록이 없습니다.", "bad"); return; }
  const t = await askTheme("출제 통계 이미지로 저장");
  if (!t) return;
  ST.busy = true; app.redraw();
  const school = f.school_id ? schoolsOf().find((s) => s.id === f.school_id)?.name ?? "" : "";
  const sv = statsImageView(r, f, layoutOf(), A.subject, school, centerName(), (k) => codesOf(k, A.subject, f.level));
  try {
    await savePaperPng(html`<div class="ana-paper">${statsImage(sv, r, f.year, A.subject, centerName())}</div>`, t, statsFileBase(f, school, centerName(), A.subject));
    toast("이미지를 저장했습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { ST.busy = false; app.redraw(); }
}

export function statsMain(app: App): TemplateResult {
  const f = ensure(app), r = ST.r;
  const levels = ["중", "고"].filter((l) => schoolsOf().some((s) => s.level === l));
  const set = (patch: Partial<StatsArgs>) => { Object.assign(f, patch); void load(app); app.redraw(); };
  const opt = (v: string, l: string, cur: string) => html`<option value=${v} ?selected=${v === cur}>${l}</option>`;
  const charts = r ? statsCharts(r, layoutOf(), f.level, (k) => codesOf(k, A.subject, f.level)) : [];
  return html`
    <div class="an-filters" aria-label="출제 통계 조건">
      <label>학년도<select class="sel" @change=${(e: Event) => set({ year: Number((e.target as HTMLSelectElement).value) })}>${yearOptions().map((y) => opt(String(y), `${y}학년도`, String(f.year)))}</select></label>
      <label>학교급<select class="sel" @change=${(e: Event) => set({ level: (e.target as HTMLSelectElement).value, school_id: null })}>${(levels.length ? levels : ["중"]).map((l) => opt(l, LEVEL_NAME(l), f.level))}</select></label>
      <label>학교<select class="sel" @change=${(e: Event) => set({ school_id: Number((e.target as HTMLSelectElement).value) || null })}>${opt("", `${centerName()} 전체`, sel(f.school_id))}
        ${schoolsOf().filter((s) => s.level === f.level && (s.active || s.id === f.school_id)).map((s) => opt(String(s.id), s.name, sel(f.school_id)))}</select></label>
      <label>학년<select class="sel" @change=${(e: Event) => set({ grade: Number((e.target as HTMLSelectElement).value) || null })}>${opt("", "전체", sel(f.grade))}${[1, 2, 3].map((g) => opt(String(g), `${g}학년`, sel(f.grade)))}</select></label>
      <label>학기<select class="sel" @change=${(e: Event) => set({ semester: Number((e.target as HTMLSelectElement).value) || null })}>${opt("", "전체", sel(f.semester))}${[1, 2].map((s) => opt(String(s), `${s}학기`, sel(f.semester)))}</select></label>
      <label>중간/기말<select class="sel" @change=${(e: Event) => set({ term: (e.target as HTMLSelectElement).value || null })}>${opt("", "전체", sel(f.term))}${["중간", "기말"].map((t) => opt(t, t, sel(f.term)))}</select></label>
      <span class="sp" style="flex:1"></span>
      <button class="btn pri" ?disabled=${ST.busy || !r?.total} @click=${() => void saveImg(app)}>이미지로 저장</button>
    </div>
    ${ST.err ? html`<div class="card"><div class="empty">${ST.err}</div></div>` : !r ? html`<div class="loading">불러오는 중…</div>` : html`
      ${kpiGrid([
        { k: "시험 수", v: String(r.exams) },
        { k: "총 문항 수", v: String(r.total) },
        { k: `${centerName()} · ${f.year}학년도 · ${LEVEL_NAME(f.level)}`, v: A.subject },
      ])}
      <div class="an-charts">${charts.map((c) => html`<div class="an-chart"><h4>${c.title}</h4>${r.total ? statsChart(c.t, c.data, r.total) : html`<div class="empty">기록이 없습니다</div>`}</div>`)}</div>`}`;
}

/** 기출 시험 목록: 공용 table.t, 범위는 조건 줄(A.listScope). 줄을 누르면 그 시험의 문항 입력으로 */
const LST: TableState = { sort: "updated_at", desc: true };
const LIST_COLS: Col<PaperItem>[] = [
  { key: "school", label: "학교", value: (p) => p.school },
  { key: "grade", label: "학년", value: (p) => p.grade, cell: (p) => `${p.grade}학년` },
  { key: "exam", label: "시험", value: (p) => `${p.semester}학기 ${p.period}` },
  { key: "n", label: "문항", value: (p) => p.n, num: true },
  { key: "comment", label: "총평", value: (p) => (p.has_comment ? "있음" : "-") },
  { key: "author", label: "작성자", value: (p) => p.author },
  { key: "updated_at", label: "마지막 저장", value: (p) => p.updated_at, cell: (p) => html`${nw(ymd(p.updated_at))}${p.by_name ? ` (${p.by_name})` : ""}` },
];

export function listMain(app: App, open: (p: PaperItem) => void): TemplateResult {
  const all = A.list;
  if (!all) return html`<div class="loading">불러오는 중…</div>`;
  const scope = A.school ? A.listScope : "all";
  const rows = all.filter((p) => scope === "all" || (p.school_id === A.school && (scope === "school_all" || p.grade === A.grade)));
  return html`<div class="card"><div class="cb flush">${table(rows, LIST_COLS, LST, {
    onRow: open,
    redraw: () => app.redraw(),
    empty: `${A.year}학년도 ${centerName()} ${A.subject} 기록이 없습니다.`,
  })}</div></div>`;
}
