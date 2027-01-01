// 온라인 진단 › 통계 › 학생 통계(성적·온라인 진단 보기, 주소 조건 t=students). 원본 loadStudentStats 10278 · renderStudentStatsUI 10311.
//   응시 연도 고르기(원본 onStudentStatsYearChange — 원본은 전체·학급 칸마다 따로 있던 것을 위 하나로) →
//   전체 통계 표(응시자 수 · 점수 = 총점의 평균 · 영역별 평균, 머리에 만점) + 막대(총점 평균 · 영역별 평균 — 문항이 없는 영역은 뺌) →
//   학급별 통계 표(학급 이름 차례, 학급이 비면 '(미입력)') → 학년마다 학급별 평균 점수(가로 막대, 큰 것부터) · 학생 수 비율(도넛).
//   셈은 원본 그대로: 영역 평균 = 그 영역 값이 있는 기록의 평균(0 포함) · 영역 만점 = 만점 > 0 인 기록에서 가장 많이 나온 값.
//   일부러 다름(대조표 55 D-17): 점수 = 실제 총점의 평균. 원본은 반올림한 영역 평균을 더해, 같은 학생들인데 문항 통계 · 성적표와 0.1 쯤 다른 수가 나왔다.
//   점수가 모두 0점인 학급도 0(D-18): 표의 '-' 는 응시자가 없다는 뜻으로만 — 아래 막대의 '0점'과 같은 말.
//   일부러 다름: 학년 묶음은 원본이 학급 이름 앞 숫자로 했지만 W-HUB 는 응시 기록의 학년(학년 칸이 비면 '기타')으로 묶는다 — 학급 이름에 학년 숫자가 없어도 맞게.
//   일부러 다름: 대상 = 제출하고 채점이 끝난 응시(지운 것 빼고). 원본은 시트의 모든 기록이었다 — W-HUB 에는 채점 중(점수가 빈) 응시가 있어 평균을 흐리지 않게 뺀다.
//   전체 막대는 원본(allMaxes)처럼 평균 점수 옆에 만점 막대를 함께 그린다. 서버: diagStats 의 students(supabase/functions/api/areas/diag/stats.ts).
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { SECTION_KO, SECTIONS } from "../../shared/core/diag_calc";
import { round1 } from "../../shared/core/round1";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head, type Tab, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { donut, groupBars, hBars } from "./charts";
import { paperChip, pt, waiting } from "./common";
import { enterNo, newest } from "./bank/fresh";
import { scoreOf } from "./stats_calc";
import { sortTh } from "../../shared/ui/sort_th";
import { sortRows, type TableState } from "../../shared/ui/table";

type Sec = (typeof SECTIONS)[number];
interface Row { year: string; grade: string; class_name: string; total: number; max: number; sections: Partial<Record<Sec, { s: number; m: number } | null>> }
const C = { ws: "", pid: -1, at: 0, rows: null as Row[] | null, err: "", year: "" }, turn = newest();

async function load(app: App): Promise<void> {
  C.pid = S.pid; C.at = enterNo();
  const on = turn();
  try { const d = await api<{ students: Row[] }>("diagStats", { paper_id: S.pid }); if (!on()) return; C.rows = d.students; C.err = ""; } catch (e) { if (!on()) return; C.err = errMsg(e); }
  app.redraw();
}

/** 원본 calcAvg: 값이 있는 기록의 평균(없으면 null) */
const avgOf = (list: Row[], k: Sec): number | null => {
  const v = list.map((r) => r.sections[k]?.s).filter((x): x is number => x != null && !isNaN(x));
  return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null;
};
/** 원본 calcMax: 만점 > 0 인 기록에서 가장 많이 나온 만점(없으면 null = 그 영역 문항 없음) */
const maxOf = (list: Row[], k: Sec): number | null => {
  const f = new Map<number, number>();
  for (const r of list) { const m = r.sections[k]?.m; if (m != null && m > 0) f.set(m, (f.get(m) ?? 0) + 1); }
  return f.size ? [...f].sort((a, b) => b[1] - a[1])[0][0] : null;
};
const totalMax = (list: Row[]) => SECTIONS.reduce((a, k) => a + (maxOf(list, k) ?? 0), 0);

const CS: TableState = { sort: "", desc: false };
/** redraw 를 주면 머리를 눌러 정렬한다(학급별 표 — 전체 평균은 한 줄뿐) */
function statTable(list: Row[], all: { label: string; list: Row[] }[], first: string, testid: string, redraw?: () => void): TemplateResult {
  const mx = totalMax(list), th = redraw ? sortTh(CS, redraw) : (_k: string, l: string | TemplateResult) => html`<th>${l}</th>`;
  const rows = redraw ? sortRows(all, [{ key: "c", label: "", value: (g) => g.label }, { key: "n", label: "", value: (g) => g.list.length }, { key: "p", label: "", value: (g) => (g.list.length ? scoreOf(g.list) : null) },
    ...SECTIONS.map((k) => ({ key: k as string, label: "", value: (g: { list: Row[] }) => (maxOf(g.list, k) == null ? null : avgOf(g.list, k)) }))], CS) : all;
  return html`<div class="tbox"><table class="t ds-st" data-testid=${testid}><thead><tr>${th("c", first)}${th("n", "응시자 수")}${th("p", html`점수<br><small>${mx ? `만점 ${pt(mx)}점` : "-"}</small>`, "", true)}
    ${SECTIONS.map((k) => { const m = maxOf(list, k); return th(k, html`${SECTION_KO[k]}<br><small>${m ? `${pt(m)}점` : "문항 없음"}</small>`, "", true); })}</tr></thead>
    <tbody>${rows.map((g) => html`<tr><td class="l"><b>${g.label}</b></td><td>${g.list.length}명</td><td><b>${g.list.length ? pt(scoreOf(g.list)) : "-"}</b></td>
      ${SECTIONS.map((k) => { const v = avgOf(g.list, k); return html`<td>${v == null || maxOf(g.list, k) == null ? "-" : pt(v)}</td>`; })}</tr>`)}</tbody></table></div>`;
}

export function studentStats(app: App, tabs: Tab[]): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, rows: null, err: "", year: "" });
  if (C.pid !== S.pid) { C.rows = null; C.year = ""; void load(app); } else if (C.at !== enterNo()) void load(app);
  const hd = head({ title: "통계", chips: html`${paperChip()}`, tabs, tab: "students", actions: html`<button class="btn" @click=${() => void load(app)}>다시 불러오기</button>` });
  const all = C.rows;
  if (!all) return withHead(hd, waiting(C.err, () => void load(app)));
  const years = [...new Set(all.map((r) => r.year).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => b.localeCompare(a));
  const list = C.year ? all.filter((r) => r.year === C.year) : all;
  const valid = SECTIONS.filter((k) => maxOf(list, k) != null);
  const byCls = new Map<string, Row[]>();
  for (const r of list) { const c = r.class_name || "(미입력)"; byCls.set(c, [...(byCls.get(c) ?? []), r]); }
  const clsRows = [...byCls].sort(([a], [b]) => a.localeCompare(b, "ko")).map(([label, l]) => ({ label, list: l }));
  // 학년마다 그 학년 응시만으로 학급을 나눈다(같은 학급 이름에 학년이 다른 응시가 섞여도 학년별로 따로 센다)
  const byGrade = new Map<string, Map<string, Row[]>>();
  for (const r of list) {
    const g = r.grade ? (/^\d+$/.test(r.grade) ? `${r.grade}학년` : r.grade) : "그 밖", c = r.class_name || "(미입력)";
    const m = byGrade.get(g) ?? new Map<string, Row[]>(); m.set(c, [...(m.get(c) ?? []), r]); byGrade.set(g, m);
  }
  // 응시가 없어도 칸 이름(전체 통계 · 학급별 통계 · 학급별 평균 점수)은 보인다 — 무엇이 보일 자리인지 알게(찾기 시험 B11: "반별 평균"을 찾다 빈 한 줄만 보고 지나감)
  const emptyCards = (why: string) => html`${["전체 통계", "학급별 통계", "학급별 평균 점수"].map((t) => html`<div class="card"><div class="ch"><h3>${t}</h3></div><div class="cb"><div class="empty">${why}</div></div></div>`)}`;
  return withHead(hd, html`<div class="content diag" data-testid="diag-student-stats">
    <div class="diag-row"><label class="diag-inline"><span class="cf-l">응시 연도</span>
      <select class="sel" aria-label="응시 연도" data-testid="diag-sstats-year" .value=${live(C.year)} @change=${(e: Event) => { C.year = (e.target as HTMLSelectElement).value; app.redraw(); }}>
        <option value="">전체</option>${years.map((y) => html`<option value=${y} ?selected=${y === C.year}>${y}년</option>`)}</select></label>
      <span class="note">제출하고 채점이 끝난 응시 ${list.length}명</span></div>
    ${!list.length ? emptyCards(all.length ? "고른 연도의 응시가 없습니다." : "아직 채점 끝난 응시가 없습니다.") : html`
    <div class="card"><div class="ch"><h3>전체 통계</h3></div><div class="cb">
      ${statTable(list, [{ label: "전체 평균", list }], "구분", "diag-sstats-all")}
      ${groupBars(["점수(총점)", ...valid.map((k) => SECTION_KO[k])], [{ label: "평균 점수", i: 0 }, { label: "만점", i: 0, full: true }], [[scoreOf(list), totalMax(list) || null], ...valid.map((k) => [avgOf(list, k), maxOf(list, k)])], { label: "영역별 평균 점수", h: 200 })}</div></div>
    <div class="card"><div class="ch"><h3>학급별 통계</h3></div><div class="cb">${statTable(list, clsRows, "학급", "diag-sstats-class", app.redraw)}</div></div>
    ${[...byGrade].sort(([a], [b]) => a.localeCompare(b, "ko")).map(([g, m]) => html`<h3 class="diag-h4">${g}</h3><div class="ds-grid">
      <div class="card"><div class="ch"><h3>학급별 평균 점수</h3></div><div class="cb">${hBars([...m].map(([c, l]) => ({ label: c, v: scoreOf(l) })).sort((a, b) => b.v - a.v), `${g} 학급별 평균 점수`)}</div></div>
      <div class="card"><div class="ch"><h3>학생 수 비율</h3></div><div class="cb">${donut([...m].sort(([a], [b]) => a.localeCompare(b, "ko")).map(([c, l]) => ({ label: c, n: l.length })), `${g} 학생 수 비율`, "명")}</div></div></div>`)}`}
  </div>`);
}
