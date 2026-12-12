// 수업 › 평가 › 학생 리포트: 차수(실전특강 평가 3회마다)별 3쪽 리포트. 총평(고칠 수 있음)·평가 흐름·강점/보완·실전특강 평가 성적표·지원 가능 학교·과목별 성취·학습 태도·사후관리 한 줄·실행 계획.
// 참고사이트 '학생 리포트'와 같은 구성·문안(서버 lib/weekly_report.ts 가 계산, '모의고사' 말만 EV 로 — 문서 61). 인쇄(PDF 로 저장)는 브라우저 인쇄 창을 쓴다.
// 리포트 아래(인쇄 안 됨)에 그 학생의 작업공간 A 모의고사 성적(모의고사에서 입력)을 읽기만 해서 보인다(mockread.ts).
// 반·차수·학생 = 무엇을 볼지 → 조건 줄(화면_기준 3-0). 머리 주 단추 [인쇄·PDF (이 학생)]. 총평은 공용 칸 저장 줄(log.ts cellSave — from · 충돌 창 · 담당 강사 403 안내 · 저장 표시).
// 리포트 머리·꼬리의 학원 이름은 코드에 적지 않고 서버가 준 작업공간 이름(wsName — 공개 저장소 규칙).
// 주소: #/weiz/class/<학기>/report/<반 id>/<차수>
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { live } from "lit-html/directives/live.js";
import { go, href } from "../../shared/core/route";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { barsChart, trendFromSeries } from "./charts";
import { type Adm, f1, partTag, pvClass, schoolLabel, sg } from "./evaltext";
import { cellSave, classLogButton, saveView } from "./log";
import { classes, mdText, S } from "./state";
import { classCond, classPicker, EVC } from "./cond";
import { weeklyDirty } from "./weekly";
import { mockFromScores } from "./mockread";
import { EV } from "../../shared/core/class_words";
import { grow } from "../../shared/ui/textbox";

interface MockCell { v: number | null; max: number | null; avg: number | null; pct: number | null }
interface MockTable { round: number; date: string; rows: { label: string; sum: boolean; c: MockCell }[]; conv: MockCell; miss?: string[] | null }
interface Plan { t: string; tag: string; a: string; h: string; goal: string }
interface Rep {
  student_id: string; name: string; rank: number; n: number; hope1: string; hope2: string;
  summary: { text: string; auto: string; saved: boolean };
  kpi: { l: string; v: number | null; c: number | null; part?: number[] }[];
  chart: { rounds: number[]; from: number; to: number; me: { round: number; comp: number }[]; avg: { round: number; comp: number }[]; cut: { round: number; value: number }[] };
  chartNote: string; good: string[]; bad: string[]; mock: MockTable[]; adm: Adm[]; rec: { gname: string; pv: string | null } | null;
  bars: { name: string; v: number; avg: number | null }[];
  habit: { att: number | null; attAvg: number | null; hw: number | null; hwAvg: number | null; hwL: string; act: number; actAvg: number | null; test: number | null; testAvg: number | null; ntM: number; ntMAvg: number | null; ntS: number; ntSAvg: number | null };
  care: string | null; plan: Plan[]; hopeG: [number | null, number | null];
}
interface Win { k: number; upto: number; from: string; to: string; label: string }
interface Resp { wins: Win[]; k: number; win: Win | null; students: { student_id: string; name: string; has: boolean }[]; reports: Rep[]; groups: string[]; schools: [string, number][]; mockCount: number }

const R = { key: "", dirty: -1, data: null as Resp | null, err: "", sid: "", all: false };

async function load(app: App, key: string, classId: number, k: number): Promise<void> {
  const same = R.key === key; // 같은 반·차수를 다시 불러올 때는 지금 화면을 그대로 둔다
  R.key = key; R.dirty = weeklyDirty.n; if (!same) R.data = null; R.err = "";
  try { const d = await api<Resp>("reportData", { term_id: S.termId, class_id: classId, k }); if (R.key === key) R.data = d; }
  catch (e) { if (R.key === key) R.err = errMsg(e); }
  app.redraw();
}

function print(app: App, all: boolean): void {
  const cls = all ? "pr-all" : "pr-one";
  const done = () => { document.body.classList.remove("pr-all", "pr-one"); R.all = false; removeEventListener("afterprint", done); app.redraw(); };
  addEventListener("afterprint", done);
  R.all = all; app.redraw();
  document.body.classList.add(cls);
  window.print(); // redraw 는 바로 그리므로 인쇄 대상이 이미 화면에 있다
}

export function reportMain(app: App, cPart?: string, kPart?: string): TemplateResult {
  const cls = classes();
  const c = cls.find((x) => x.id === Number(cPart)) ?? cls.find((x) => x.id === EVC.cls) ?? cls[0];
  if (!c) return html`${head({ cond: classCond(app), title: "학생 리포트" })}<div class="content"><div class="empty">반이 없습니다.</div></div>`;
  EVC.cls = c.id;
  const kq = Number(kPart) || 0;
  const key = `${S.termId}:${c.id}:${kq}`;
  if (R.key !== key || R.dirty !== weeklyDirty.n) void load(app, key, c.id, kq);
  const d = R.key === key ? R.data : null;
  const to = (cid: number, k = 0) => go(app.ws, "class", String(S.termId), "report", String(cid), ...(k ? [String(k)] : []));
  // 모의 성적 없는 학생을 골라도 선택을 풀지 않는다(안내 문구를 보여 줌). 반이 바뀌어 없는 학생일 때만 첫 학생으로.
  if (d && !d.students.some((s) => s.student_id === R.sid)) R.sid = d.reports[0]?.student_id ?? d.students[0]?.student_id ?? "";
  const sel = d?.reports.find((r) => r.student_id === R.sid);
  const who = d?.students.find((s) => s.student_id === R.sid);
  // 반 · 차수 · 학생 = 무엇을 볼지(조건 줄). 차수·학생은 계산이 온 뒤에 그린다
  const more = d && d.wins.length ? html`${cf(html`<div class="seg" role="tablist" aria-label="차수">${d.wins.map((x) => html`<button role="tab" class=${x.k === d.k ? "on" : ""} aria-selected=${x.k === d.k ? "true" : "false"}
      @click=${() => to(c.id, x.k)}>${x.k}차 (${EV} ${3 * x.k - 2}~${3 * x.k}회)</button>`)}</div>`)}
    ${cf(html`<select class="sel" style="width:auto;min-width:160px" aria-label="학생" .value=${live(R.sid)} @change=${(e: Event) => { R.sid = (e.target as HTMLSelectElement).value; app.redraw(); }}>
      ${d.students.map((s) => html`<option value=${s.student_id} ?selected=${s.student_id === R.sid}>${s.name}${s.has ? "" : ` (${EV} 성적 없음)`}</option>`)}</select>`)}` : nothing;
  const summary = [c.name, d?.wins.length ? `${d.k}차` : "", who?.name ?? ""].filter(Boolean).join(" · ");
  const reload = () => { R.dirty = -1; app.redraw(); };
  return html`${head({ cond: classCond(app, { summary, body: html`${classPicker(c.id, false, (id) => to(id, kq))}${more}` }), title: "학생 리포트", save: saveView(app, "report"),
    primary: sel ? html`<button class="btn pri" @click=${() => print(app, false)}>인쇄·PDF (이 학생)</button>` : undefined,
    actions: html`${d?.reports.length ? html`<button class="btn" @click=${() => print(app, true)}>반 전체 인쇄·PDF</button>` : nothing}${classLogButton(app, "report", reload, { extra: c.name })}` })}
  <div class="content">${R.err ? html`<div class="card"><div class="empty">${R.err}</div></div>` : !d ? html`<div class="loading">계산 중…</div>` : body(app, d, c.name, sel)}</div>`;
}

function body(app: App, d: Resp, cname: string, sel: Rep | undefined): TemplateResult {
  if (!d.wins.length) return html`<div class="card"><div class="empty">리포트는 ${EV} 회차가 3회 이상 정해지면(시간표 › 날짜별 회차의 ‘${EV} 회차’ 표시) 3회마다 한 차수씩 만들어집니다. 지금 ${EV} 회차는 ${d.mockCount}개입니다.</div></div>`;
  const w = d.win!, k = d.k;
  const ed = can(app, "scores_weekly", "editor");
  const who = d.students.find((s) => s.student_id === R.sid);
  // 학생 이름 → 학생 › 학생 상세(인쇄에는 안 나옴. 학생 열람 권한이 있을 때만)
  const name = who && can(app, "students", "viewer") ? html`<a href=${href(app.ws, "students", who.student_id)} title="학생 상세로">${who.name}</a>` : who?.name ?? "";
  return html`<p class="note no-print" style="margin:0 0 10px">${name ? html`<b>${name}</b> · ` : nothing}${k}차 리포트 = ${EV} ${3 * k}회까지의 성적 기준 · 기간 ${mdText(w.label)}</p>
  ${sel ? html`<div class="rp-one">${sheet(app, sel, cname, k, ed, d.schools)}</div>`
    : html`<div class="card"><div class="empty">${d.students.length ? `${EV} ${3 * k}회 성적이 입력되면 ${k}차 리포트가 만들어집니다.` : "이 반에 수강생이 없습니다."}</div></div>`}
  ${who ? html`<div class="card no-print" style="margin-top:12px"><div class="cb">${mockFromScores(app, who.student_id, who.name)}</div></div>` : nothing}
  ${R.all ? html`<div class="rp-all">${d.reports.map((r) => sheet(app, r, cname, k, false, d.schools))}</div>` : nothing}`;
}

const kpiCls = (v: number | null, c: number | null) => v == null || c == null ? "" : v - c >= 0 ? "p" : "n";

function sheet(app: App, r: Rep, cname: string, k: number, editable: boolean, schools: [string, number][]): TemplateResult {
  const a = 3 * k - 2, b = 3 * k;
  const term = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const course = S.meta?.courses.find((x) => x.id === S.courseId)?.name ?? "";
  const org = wsName(app); // 학원 이름은 서버가 준 작업공간 이름(코드에 적지 않음)
  const hd = html`<div class="rp-head"><b>학습 성취 분석 리포트</b><span class="rp-logo"><span class="wlogo">W</span>${org} <b>${course}</b></span></div>`;
  const ft = (p: number) => html`<div class="rp-foot"><span>${org} · ${course} ${term} 학습 성취 분석 리포트 · ${k}차</span><span>${p} / 3</span></div>`;
  // 총평 칸 저장. from = 보던 저장본(저장본이 없으면 "" — 자동 문안은 저장본이 아님). 빈 글 = 저장본을 지워 자동 문안으로
  const save = (text: string, reset = false) => {
    // 3000자 넘으면 보내지 않고 알림. 칸의 글은 그대로 두어 줄여서 다시 저장할 수 있게(서버도 거절)
    if (!reset && text.trim().length > 3000) { toast(`총평은 3000자까지 쓸 수 있습니다. 지금 ${text.trim().length}자입니다. 줄여 주세요.`, "bad"); return; }
    const body = reset ? "" : text;
    void cellSave({
      app, screen: "report", key: `report:${S.termId}:${r.student_id}:${k}`, label: `${r.name} ${k}차 총평`, raw: body, before: r.summary.saved ? r.summary.text : "",
      put: async (from) => {
        const x = await api<{ saved: boolean; body?: string; conflict?: boolean }>("reportTextSave", { term_id: S.termId, student_id: r.student_id, k, body, from: from ?? "" });
        if (x.conflict) return { conflict: x.body ?? "" };
        weeklyDirty.n++; // 다시 불러와 '저장된 총평' 표시와 문안을 서버 값으로
        if (reset) toast("자동 문안으로 되돌렸습니다.", "ok");
        return { value: x.body ?? body };
      },
      show: (v) => { const t = String(v ?? ""); return !t ? "자동 문안" : t.length > 60 ? `${t.slice(0, 60)}…` : t; },
      set: (v) => { const t = String(v ?? ""); r.summary.text = t || r.summary.auto; r.summary.saved = !!t; },
      drop: () => { weeklyDirty.n++; app.redraw(); }, // 서버가 막음(담당 강사의 남의 반 학생 등) → 서버 값으로 다시 읽음
    });
  };
  const h = r.habit;
  return html`<div class="rp-sheet">
  <div class="rp-page">${hd}
    <div class="rp-id"><span class="namebox">${r.name}</span><span class="pill t">${cname}</span>
      <span class="pill">${term} · ${k}차 (${EV} ${a}~${b}회)</span>${r.hope1 ? html`<span class="pill">1지망 ${r.hope1}</span>` : nothing}${r.hope2 ? html`<span class="pill">2지망 ${r.hope2}</span>` : nothing}</div>
    <div class="rp-sum">${editable
      ? html`<textarea ${grow()} aria-label="총평" .value=${live(r.summary.text)} @change=${(e: Event) => save((e.target as HTMLTextAreaElement).value)}></textarea>
        <div class="rp-tools no-print"><span class="note">${r.summary.saved ? "저장된 총평 · 고치면 바로 저장" : "자동 문안 · 고치면 바로 저장"}</span>
          <button class="btn sm" @click=${() => save("", true)}>자동 문안 다시 넣기</button></div>`
      : html`<p>${r.summary.text}</p>`}
      <div class="rp-kpi">${r.kpi.map((x) => html`<div><span>${x.l}${partTag(x.part)}</span><b>${f1(x.v)}</b> <em class=${kpiCls(x.v, x.c)}>${x.v != null && x.c != null ? sg(x.v - x.c) : ""}</em><small>반 평균 ${f1(x.c)}</small></div>`)}</div></div>
    <h3 class="rp-h"><span class="dot">1</span>${EV} 흐름 <small>환산 총점 200점 · 학생 / 반 평균 / 1지망 합격 안전선 · 연한 칸이 이번 기간</small></h3>
    <div class="rp-card">${trendFromSeries(r.name, r.chart)}</div>
    <div class="rp-call"><b>이 차트에서 보이는 것</b>${r.chartNote}</div>
    <div class="two rp-two"><div class="rp-box g"><b>이번 기간 강점</b><ul>${r.good.length ? r.good.map((x) => html`<li>${x}</li>`) : html`<li>반 평균 수준에서 고르게 유지</li>`}</ul></div>
      <div class="rp-box b"><b>보완할 점</b><ul>${r.bad.length ? r.bad.map((x) => html`<li>${x}</li>`) : html`<li>반 평균보다 크게 낮은 항목 없음</li>`}</ul></div></div>
    ${ft(1)}</div>
  <div class="rp-page">${hd}
    <h3 class="rp-h"><span class="dot">2</span>${EV} 성적표 <small>${a}~${b}회 · 과목별 원점수 · 평균 · 상위 %</small></h3>
    ${mockTable(r.mock)}
    <h3 class="rp-h"><span class="dot">3</span>지원 가능 영재학교 <small>최근 ${EV} 3회 · 우리 판단 ${r.rec ? `${r.rec.gname} (${r.rec.pv})` : "-"}</small></h3>
    ${admTable(r, schools)}
    <p class="note">커트라인은 합격 안전선(합격률 80% 이상)입니다. 안전선에 못 미쳐도 합격할 수 있습니다. 안전: 안전선 이상 · 근접: −10점 이내 · 소신: −20점 이내 · 도전: 그 아래</p>
    <h3 class="rp-h"><span class="dot">4</span>과목별 성취 <small>과목 종합점수 · 점선 반 평균</small></h3>
    <div class="rp-card">${barsChart(r.bars)}</div>
    ${ft(2)}</div>
  <div class="rp-page">${hd}
    <h3 class="rp-h"><span class="dot">5</span>학습 태도 · 과제</h3>
    <div class="tbox"><table class="t rp-t"><thead><tr><th>출결 점수</th><th>과제 평균</th><th>발표</th><th>위클리테스트</th><th>오답노트 미흡</th><th>이론노트 미흡</th></tr></thead>
      <tbody><tr><td>${f1(h.att)} <span class="note">반 ${f1(h.attAvg)}</span></td><td>${h.hwL} <span class="note">${f1(h.hw)}점 · 반 ${f1(h.hwAvg)}</span></td>
        <td>${h.act}회 <span class="note">반 ${f1(h.actAvg)}회</span></td><td>${f1(h.test)} <span class="note">반 ${f1(h.testAvg)}</span></td>
        <td>${h.ntM}회 <span class="note">반 ${f1(h.ntMAvg)}회</span></td><td>${h.ntS}회 <span class="note">반 ${f1(h.ntSAvg)}회</span></td></tr></tbody></table></div>
    ${r.care ? html`<div class="rp-care"><b>학원 사후관리</b><span>${mdText(r.care)}</span></div>` : nothing}
    <h3 class="rp-h"><span class="dot">6</span>다음 리포트까지 실행 계획 <small>학원에서 할 일 · 가정에서 함께해 주실 일</small></h3>
    <div class="rp-plan">${r.plan.map((x, i) => html`<div class="pl"><span class="pn">${i + 1}</span><div class="pt"><b>${x.t}</b><span class="pill ${x.tag === "학원" ? "t" : ""}">${x.tag}</span></div>
      <div class="pd"><p><b>학원</b>${x.a}</p><p><b>가정</b>${x.h}</p></div><div class="pg"><span>목표</span>${x.goal}</div></div>`)}</div>
    ${ft(3)}</div></div>`;
}

function mockCell(c: MockCell, sum: boolean, conv = false): TemplateResult {
  if (c.v == null) return html`<td class="c" colspan="3">-</td>`;
  return html`<td class="num ${sum ? "b" : ""}" style=${conv ? "color:var(--accent)" : ""}>${conv ? f1(c.v) : c.v}<small>${c.max != null ? `/${c.max}` : ""}</small></td><td class="num">${f1(c.avg)}</td><td class="num pc">${c.pct == null ? "-" : `${c.pct}%`}</td>`;
}
function mockTable(ms: MockTable[]): TemplateResult {
  if (!ms.length) return html`<p class="note">이 기간에는 원점수가 입력된 ${EV}가 없습니다.</p>`;
  const rows = ms[0].rows;
  return html`<div class="tbox"><table class="t rp-t rk"><thead><tr><th rowspan="2">과목</th>${ms.map((m) => html`<th colspan="3" class="c">${m.round}회 · ${mdText(m.date)}${m.miss ? html` <span class="chip warn" title=${`안 본 과목: ${m.miss.join("·")} — 본 과목만으로 계산`}>일부 과목</span>` : nothing}</th>`)}</tr>
    <tr>${ms.map(() => html`<th class="num">원점수</th><th class="num">평균</th><th class="num">상위 %</th>`)}</tr></thead>
    <tbody>${rows.map((row, i) => html`<tr class=${row.sum ? "sumr" : ""}><td>${row.sum ? html`<b>${row.label}</b>` : row.label}</td>${ms.map((m) => mockCell(m.rows[i].c, row.sum))}</tr>`)}
      <tr class="sumr cv"><td><b>환산 총점</b></td>${ms.map((m) => mockCell(m.conv, true, true))}</tr></tbody></table></div>
    <p class="note">환산 총점 = 수학 100환산 × 비율 + 과학 100환산 × 비율 (200점 만점, 기본 수학 60 : 과학 40) · 평균·상위 %는 그 회차를 본 학생 모두 기준(상위 % = 석차 ÷ 본 학생 수, 작을수록 잘함) · 합계·만점은 그 학생의 반이 그 회차에 본 과목만(반마다 과목이 다르면 상위 %는 만점 대비 백분율로)${ms.some((m) => m.miss) ? html` · <b>일부 과목</b>: 그 회차에 안 본 과목(${ms.filter((m) => m.miss).map((m) => `${m.round}회 ${m.miss!.join("·")}`).join(", ")})은 빼고 본 과목만으로 합계·환산 총점을 냈습니다` : nothing}</p>`;
}
function admTable(r: Rep, schools: [string, number][]): TemplateResult {
  return html`<div class="tbox"><table class="t rp-t"><thead><tr><th>커트라인 그룹 (영재학교)</th><th class="num">안전선 평균</th><th class="num">학생 평균</th><th class="num">차이</th><th>판단</th><th>지망</th></tr></thead>
    <tbody>${r.adm.map((a) => html`<tr><td><b>${a.gname}</b> <span class="note">${schools.filter((x) => x[1] === a.gi).map((x) => schoolLabel(x[0])).join(" · ")}</span></td><td class="num">${f1(a.cut)}</td><td class="num" style="white-space:nowrap">${f1(a.stu)}${partTag(a.part)}</td>
      <td class="num" style=${a.m == null ? "" : a.m >= 0 ? "color:var(--ok);font-weight:800" : "color:var(--warn);font-weight:800"}>${a.m == null ? "-" : sg(a.m)}</td>
      <td>${a.pv ? html`<span class="chip ${pvClass(a.pv)}">${a.pv}</span>` : html`<span class="note">-</span>`}</td>
      <td style="white-space:nowrap">${r.hopeG[0] === a.gi ? html`<span class="chip info">1지망</span>` : nothing} ${r.hopeG[1] === a.gi ? html`<span class="chip">2지망</span>` : nothing}</td></tr>`)}</tbody></table></div>`;
}
