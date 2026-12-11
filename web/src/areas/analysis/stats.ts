// 분석 › 출제 통계(원본 V-06, loadStats·statsImageHtml L1747~L1823, C-19·C-20·B-32~B-34) · 시험 목록(V-07, L1848~L1866, B-35·B-36).
// 집계 = 서버 anaStats(paper_calc.statsOf), 그래프 자료 = paper_calc.statsCharts, 이미지 = paper_calc.statsImageView + paper_view.statsImage(원본과 대조).
// 원본은 Chart.js(CDN) 그래프 — W-HUB 는 SVG 도넛·막대(외부 도구 없음, Q-17). 범례 글자는 기본 글자색.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { LEVEL_NAME, type StatsArgs, statsCharts, statsFileBase, statsImageView, type StatsResult } from "../../shared/core/paper_calc";
import { askTheme } from "../../shared/ui/image_save";
import { errMsg, nw, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { A, centerName, codesOf, layoutOf, type PaperItem, schoolsOf, yearOptions } from "./state";
import { statsChart, statsImage } from "./paper_view";
import { savePaperPng } from "./paper_export";

const ST = { key: "", f: null as null | StatsArgs, r: null as StatsResult | null, err: "", seq: 0, busy: false };
const sel = (v: number | string | null) => (v == null ? "" : String(v));

/** 사이드바가 바뀌면 조건을 사이드바 값으로 다시(원본 renderStatsShell: 기본 = 사이드바 학년도·학교·학년·학기·시험) */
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
      <label>학년도<select @change=${(e: Event) => set({ year: Number((e.target as HTMLSelectElement).value) })}>${yearOptions().map((y) => opt(String(y), `${y}학년도`, String(f.year)))}</select></label>
      <label>학교급<select @change=${(e: Event) => set({ level: (e.target as HTMLSelectElement).value, school_id: null })}>${(levels.length ? levels : ["중"]).map((l) => opt(l, l, f.level))}</select></label>
      <label>학교<select @change=${(e: Event) => set({ school_id: Number((e.target as HTMLSelectElement).value) || null })}>${opt("", `${centerName()} 전체`, sel(f.school_id))}
        ${schoolsOf().filter((s) => s.level === f.level && (s.active || s.id === f.school_id)).map((s) => opt(String(s.id), s.name, sel(f.school_id)))}</select></label>
      <label>학년<select @change=${(e: Event) => set({ grade: Number((e.target as HTMLSelectElement).value) || null })}>${opt("", "전체", sel(f.grade))}${[1, 2, 3].map((g) => opt(String(g), String(g), sel(f.grade)))}</select></label>
      <label>학기<select @change=${(e: Event) => set({ semester: Number((e.target as HTMLSelectElement).value) || null })}>${opt("", "전체", sel(f.semester))}${[1, 2].map((s) => opt(String(s), `${s}학기`, sel(f.semester)))}</select></label>
      <label>중간/기말<select @change=${(e: Event) => set({ term: (e.target as HTMLSelectElement).value || null })}>${opt("", "전체", sel(f.term))}${["중간", "기말"].map((t) => opt(t, t, sel(f.term)))}</select></label>
      <span class="sp" style="flex:1"></span>
      <button class="btn pri" ?disabled=${ST.busy || !r?.total} @click=${() => void saveImg(app)}>이미지로 저장</button>
    </div>
    ${ST.err ? html`<div class="card"><div class="empty">${ST.err}</div></div>` : !r ? html`<div class="loading">불러오는 중…</div>` : html`
      <div class="kpis"><div class="kpi"><div class="k">시험 수</div><div class="v num">${r.exams}</div></div><div class="kpi"><div class="k">총 문항 수</div><div class="v num">${r.total}</div></div><div class="kpi"><div class="k">${centerName()} · ${f.year}학년도 · ${LEVEL_NAME(f.level)}</div><div class="v num">${A.subject}</div></div></div>
      <div class="an-charts">${charts.map((c) => html`<div class="an-chart"><h4>${c.title}</h4>${r.total ? statsChart(c.t, c.data, r.total) : html`<div class="empty">기록이 없습니다</div>`}</div>`)}</div>`}`;
}

/** 시험 목록(범위 3종). 줄을 누르면 그 시험을 골라 문항 리포트로 */
const LS = { scope: "school" as "school" | "school_all" | "all" };
export function listMain(app: App, open: (p: PaperItem) => void): TemplateResult {
  const all = A.list;
  if (!all) return html`<div class="loading">불러오는 중…</div>`;
  const rows = all.filter((p) => LS.scope === "all" || (p.school_id === A.school && (LS.scope === "school_all" || p.grade === A.grade)));
  return html`<div class="an-filters"><label>범위<select aria-label="범위" @change=${(e: Event) => { LS.scope = (e.target as HTMLSelectElement).value as typeof LS.scope; app.redraw(); }}>
      ${([["school", "선택한 학교·학년"], ["school_all", "선택한 학교 전체 학년"], ["all", "센터 전체 학교"]] as const).map(([v, l]) => html`<option value=${v} ?selected=${LS.scope === v}>${l}</option>`)}</select></label></div>
    <div class="card tbox" style="padding:8px 14px"><table class="tbl" style="width:100%" aria-label="시험 목록">
      <thead><tr><th>학교</th><th>학년</th><th>시험</th><th>문항</th><th>총평</th><th>작성자</th><th>마지막 저장</th></tr></thead>
      <tbody>${rows.length ? rows.map((p) => html`<tr style="cursor:pointer" tabindex="0" @click=${() => open(p)} @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") open(p); }}>
          <td>${p.school}</td><td>${p.grade}</td><td>${p.semester}학기 ${p.period}</td><td>${p.n}</td><td>${p.has_comment ? "있음" : "-"}</td><td>${p.author}</td>
          <td>${nw(ymd(p.updated_at))}${p.by_name ? ` (${p.by_name})` : nothing}</td></tr>`)
        : html`<tr><td colspan="7" class="note">${A.year}학년도 ${centerName()} ${A.subject} 기록이 없습니다.</td></tr>`}</tbody></table></div>`;
}
