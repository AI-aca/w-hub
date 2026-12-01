// 성적 › 내신(영역 scores_naesin) — 5-A 첫 화면: 왼쪽 = 센터·학년도·과목·시험 4개(학기×중간/기말, 줄 수), 오른쪽 = 고른 시험의 요약과 줄(읽기만).
// 원본 학생 성적 모드의 사이드바(B-44)·통계 KPI(C-04·C-06)와 같은 값. 성적 입력(칸 단위 저장)은 5-B, 통계·추이·우수자는 5-C.
// 주소: #/<작업공간>/scores/naesin. 연세국제는 센터가 하나라 센터 고르기를 두지 않는다(57번 4절).
import { html, nothing, type TemplateResult } from "lit-html";
import { band, examName, f1, pc, stat, thisSchoolYear } from "../../../shared/core/naesin_calc";
import type { App, View } from "../../../shell/app";
import { head } from "../../../shell/layout";
import { loadBoot, loadList, loadSheet, N, resetN, type Row, SLOTS, subjectsOf } from "./state";

export function naesinView(app: App, switcher: TemplateResult): View {
  if (N.ws !== app.ws) resetN(app.ws);
  if (N.err) return { side: html`${switcher}`, main: html`${head({ crumb: "성적", title: "내신" })}<div class="content"><div class="card"><div class="empty">${N.err}</div></div></div>` };
  if (!N.boot) { void loadBoot(app); return { side: html`${switcher}`, main: html`<div class="loading">불러오는 중…</div>` }; }
  const b = N.boot;
  if (!b.centers.length) return { side: html`${switcher}`, main: html`${head({ crumb: "성적", title: "내신" })}<div class="content"><div class="card"><div class="empty">볼 수 있는 센터가 없습니다. 원장님께 담당 센터를 요청하세요.</div></div></div>` };
  if (!b.centers.some((c) => c.id === N.center)) N.center = b.centers[0].id;
  if (!N.year) N.year = Math.max(thisSchoolYear(), ...b.years);
  const subs = subjectsOf(N.center);
  if (!subs.some((s) => s.name === N.subject)) N.subject = subs[0]?.name ?? "";
  if (N.listKey !== `${N.center}|${N.year}`) void loadList(app);
  const key = `${N.center}|${N.year}|${N.sem}|${N.period}|${N.subject}`;
  if (N.subject && N.sheetKey !== key) void loadSheet(app);
  return { side: side(app, switcher), main: main(app) };
}

function side(app: App, switcher: TemplateResult): TemplateResult {
  const b = N.boot!;
  const years = [...new Set([...b.years, thisSchoolYear() + 1, thisSchoolYear(), thisSchoolYear() - 1])].sort((x, y) => y - x);
  const subs = subjectsOf(N.center);
  const pickC = (id: number) => { N.center = id; N.sheetKey = ""; app.redraw(); };
  return html`${switcher}
    <div class="s1">
      ${b.centers.length > 1 && app.ws !== "yonsei" ? html`<div class="lab">센터</div>
        <select class="sel" aria-label="센터" @change=${(e: Event) => pickC(Number((e.target as HTMLSelectElement).value))}>
          ${b.centers.map((c) => html`<option value=${String(c.id)} ?selected=${c.id === N.center}>${c.name}</option>`)}</select>` : nothing}
      <div class="lab">학년도</div>
      <select class="sel" aria-label="학년도" @change=${(e: Event) => { N.year = Number((e.target as HTMLSelectElement).value); app.redraw(); }}>
        ${years.map((y) => html`<option value=${String(y)} ?selected=${y === N.year}>${y}학년도</option>`)}</select>
      <div class="lab">과목</div>
      ${subs.length ? html`<div class="seg" role="tablist" aria-label="과목">${subs.map((s) => html`<button role="tab" class=${s.name === N.subject ? "on" : ""}
          aria-selected=${s.name === N.subject} @click=${() => { N.subject = s.name; app.redraw(); }}>${s.name}</button>`)}</div>`
        : html`<div class="note">이 센터에 쓰는 과목이 없습니다.</div>`}
    </div>
    <div class="s2" aria-label="시험 목록">
      <div class="grp">시험</div>
      ${SLOTS.map((t) => {
        const e = (N.list ?? []).find((x) => x.semester === t.sem && x.period === t.period && x.subject === N.subject);
        const on = t.sem === N.sem && t.period === N.period;
        return html`<a class="item nav ${on ? "on" : ""}" href="#" aria-current=${on ? "page" : "false"} @click=${(ev: Event) => { ev.preventDefault(); N.sem = t.sem; N.period = t.period; app.redraw(); }}>
          <span class="tx">${t.sem}학기 ${t.period}</span>${e && e.rows ? html`<small>${e.rows}명</small>` : nothing}</a>`;
      })}
    </div>`;
}

function main(app: App): TemplateResult {
  const center = N.boot!.centers.find((c) => c.id === N.center);
  const title = N.subject ? `${examName(N.year, N.sem, N.period)} ${N.subject}` : `${N.year}학년도`;
  const hd = head({ crumb: `성적 › 내신${app.ws === "yonsei" ? "" : ` › ${center?.name ?? ""}`}`, title });
  if (!N.subject) return html`${hd}<div class="content"><div class="card"><div class="empty">과목이 없습니다. 관리 권한이 있는 분이 과목을 만들면 보입니다.</div></div></div>`;
  const s = N.sheet;
  if (!s || N.loading) return html`${hd}<div class="loading">불러오는 중…</div>`;
  if (!s.exam || !s.rows.length) return html`${hd}<div class="content"><div class="card"><div class="empty">이 시험에 입력된 성적이 없습니다.</div></div></div>`;
  const st = stat(s.rows);
  return html`${hd}<div class="content">
    <div class="kpis">
      <div class="kpi"><div class="k">응시</div><div class="v">${st.n}<small>명</small></div><div class="s">입력 ${st.all}명</div></div>
      <div class="kpi"><div class="k">평균</div><div class="v">${f1(st.avg)}</div><div class="s">최고 ${f1(st.max)} · 최저 ${f1(st.min)}</div></div>
      <div class="kpi"><div class="k">만점</div><div class="v">${st.full}<small>명</small></div><div class="s">${pc(st.full, st.n)}</div></div>
      <div class="kpi"><div class="k">90점 이상</div><div class="v">${st.p90}<small>명</small></div><div class="s">${pc(st.p90, st.n)}</div></div>
    </div>
    <div class="card" style="overflow:auto">${table(s.rows)}</div>
  </div>`;
}

function table(rows: Row[]): TemplateResult {
  const hi = rows.some((r) => r.level === "고");
  return html`<table class="g" aria-label="내신 성적"><thead><tr><th>학교</th><th>학년</th><th>이름</th><th>점수</th><th>점수 범위</th>
      ${hi ? html`<th>상세 과목</th><th>성취도</th><th>등급</th>` : nothing}<th>상태</th><th>담당자</th><th>비고</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr><td>${r.school_name}</td><td class="c">${r.grade_at}</td><td>${r.name}${r.name_no ? r.name_no : ""}</td>
      <td class="c">${r.score ?? ""}</td><td class="c">${band(r.score)}</td>
      ${hi ? html`<td>${r.detail_subject}</td><td class="c">${r.achievement}</td><td class="c">${r.rank_grade}</td>` : nothing}
      <td class="c">${r.status || "정상"}</td><td>${r.teacher_name}</td><td>${r.memo}</td></tr>`)}</tbody></table>`;
}
