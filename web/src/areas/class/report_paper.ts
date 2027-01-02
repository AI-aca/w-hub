// 학생 리포트 종이 조각(report.ts 에서 나눔 — 400줄): 응답 모양 · 기간 이름 · 성적표 · 지원 가능 영재학교 표 · 11월 진단 두 쪽(0044).
import { numText as nt } from "../../shared/core/numtext";
import { html, nothing, type TemplateResult } from "lit-html";
import type { App } from "../../shell/app";
import { wsName } from "../../shell/app";
import { type PaperMeta, paperSheet } from "../../shared/ui/paper";
import { mdw } from "../../shared/ui/ui";
import { trendFromSeries } from "./charts";
import { lineGap } from "../../shared/core/round1";
import { type Adm, type Car, f1, mathGap, partTag, pvClass, schoolLabel, sg } from "./evaltext";
import { className, mdText, S, splitOn } from "./state";
import { twoClass } from "../../shared/core/two_class";
import { EV } from "../../shared/core/class_words";
import { type BadRound, type OddRound, RATIO_BAD } from "./ratio_bad";
import { FULL, fullWord, LINE_WHY, pvPaper } from "../../shared/core/mock_full";
import { convWay, SUM_WAY } from "./rule_words";
import "./report.css";

export interface MockCell { v: number | null; max: number | null; avg: number | null; pct: number | null }
export interface MockTable { round: number; date: string; rows: { label: string; sum: boolean; c: MockCell }[]; conv: MockCell; miss?: string[] | null; /** 환산 비율이 잘못돼 환산을 내지 않은 회 */ bad?: boolean; /** 평균 · 상위 %의 기준 인원 */ basis?: "course" | "all" }
export interface Plan { t: string; tag: string; a: string; h: string; goal: string }
export interface Rep {
  student_id: string; /** 과학 반(그 리포트의 날 · 비면 수학 반과 같음, 켜진 과정만) */ sci_class_id?: number | null; name: string; rank: number; n: number; hope1: string; hope2: string;
  summary: { text: string; auto: string; saved: boolean };
  kpi: { l: string; v: number | null; c: number | null; part?: number[]; sum?: boolean }[];
  chart: { rounds: number[]; from: number; to: number; me: { round: number; comp: number }[]; avg: { round: number; comp: number }[]; cut: { round: number; value: number }[]; gap?: { round: number; t: string }[]; /** 회차 → 환산 만점(200 이 아닌 회만) */ full?: Record<number, number> };
  /** 이 기간에 이 학생이 빈 회(결시 · 휴회 · 뺌) — 성적표에 그 회 칸을 두고 글자로 적는다 */
  mockGap?: { round: number; date: string; t: string }[];
  chartNote: string; good: string[]; bad: string[]; mock: MockTable[]; adm: Adm[]; rec: { gname: string; pv: string | null } | null;
  /** 11월 진단: 안 본 회차 이름 · 알림 한 줄(학기 리포트에는 없음) */
  miss?: string[]; missNote?: string;
  bars?: { name: string; v: number; avg: number | null }[];
  habit?: { att: number | null; attAvg: number | null; hw: number | null; hwAvg: number | null; hwL: string; act: number | null; actAvg: number | null; test: number | null; testAvg: number | null; ntM: number | null; ntMAvg: number | null; ntS: number | null; ntSAvg: number | null };
  /** 옮겨 온 횟수가 있는 과목(날짜 없음 — 출결 · 교재 · 태도 점수에 들어 있음) */
  carried?: ({ name: string } & Car)[];
  /** 고른 범위의 리포트: 넣지 않은 기록 · 한 학기에만 있는 과목 알림 */
  notes?: string[];
  care?: string | null; plan: Plan[]; hopeG: [number | null, number | null];
  /** 11월 진단: 커트라인 줄(그룹)마다 안전선 평균 · 학생 평균 · 차이 · 판단 · 지망(1 · 2) */
  grp?: { name: string; cut: number | null; stu: number | null; m: number | null; pv: string | null; hope: number[]; full?: number; math?: Adm["math"] }[];
}
export interface Win { k: number; upto: string; from: string; to: string; label: string }
export interface Period { no: number; name: string; ids: number[]; rounds: number[]; ver: number }
export interface Resp {
  /** 회차 → 학교 번호 → 커트라인(회차 열쇠가 있으면 그 회에 커트라인 줄이 있음) */
  cut?: Record<number, Record<number, number | null>>;
  wins: Win[]; k: number; win: Win | null; students: { student_id: string; sci_class_id?: number | null; name: string; /** 구별 글이 붙지 않은 이름(화면이 받을 때 채움) */ plain: string; has: boolean; /** 비율이 잘못된 회가 든 리포트에서 리포트가 없는 까닭 */ none?: "ratio" | "absent" }[]; reports: Rep[]; groups: string[]; schools: [string, number][]; mockCount: number;
  /** 이 리포트에 넣은 모의고사(이름 · 회차) */
  periods?: Period[]; saved?: boolean;
  /** 발표(count · grade) · 테스트(week · review) 셈 방식 — '학습 태도' 표 머리 이름 */
  act_mode?: string; test_mode?: string;
  /** 넣은 모의고사가 없어 모의고사 몫을 빼고 셈한 리포트 */
  mock_off?: boolean;
  /** 환산 비율이 잘못 저장된 회(없으면 칸이 없음) */
  bad_rounds?: BadRound[];
  /** 환산 만점이 200 이 아닌 회(없으면 칸이 없음) — 화면 알림만, 종이에는 넣지 않는다 */
  odd_rounds?: OddRound[];
  /** 11월 진단(k 0): 회차 이름 · 묶음 이름('11월 1·2차') · 커트라인 줄이 하나도 없음 */
  /** 고른 범위로 만든 리포트(0052) */
  set?: { no: number; name: string; mocks_only: boolean; label: string };
  /** 보낸 뒤 종이의 값이 달라진 학생 · 이 반에서 보냈는데 지금은 이 반 리포트에 없는 학생(없으면 칸이 없음, report_sent.ts) */
  sent_changed?: string[]; sent_gone?: { student_id: string; name: string }[];
  nov?: boolean; names?: Record<number, string>; title?: string; noCut?: boolean;
}
/** 차수 조각(주소): 'nov' = 11월 진단, 숫자 = 그 기간, 없음 = 첫 기간 */
export type KP = number | "nov";
export const NOV: KP = "nov";
export const kSeg = (k: KP) => k === NOV ? ["nov"] : k ? [String(k)] : [];
/** 지금 보는 리포트가 기간을 가졌는지(11월 진단 또는 1차 이상) */
export const hasK = (d: Resp) => !!d.nov || d.k > 0;
/** 종이 · 화면에 쓰는 리포트 이름: '3번째 리포트'처럼 이미 들어 있으면 '리포트'를 겹쳐 쓰지 않는다(서버 weekly_report.ts 와 같음) */
export const repName = (n: string) => (n.includes("리포트") ? n : `리포트 ${n}`);
/** 기간 이름: 11월 진단 · 만들 때 넣은 이름 */
export const kName = (d: Resp) => d.periods?.find((p) => p.no === d.k)?.name ?? (d.nov ? "11월 진단" : `${d.k}차`);
/** 화면에서 부르는 이름: 11월 모의고사로 내는 리포트는 온라인 진단으로 읽히지 않게(저장된 이름 · 종이의 글은 그대로) */
export const novWord = (name: string): string => (name === "11월 진단" ? `11월 ${EV} 리포트` : name);
export const kTitle = (d: Resp): string => (d.nov ? novWord(kName(d)) : repName(kName(d)));
/** 회차 글: 이어지면 'a~b', 아니면 'a·b·c'(서버 roundsLabel 과 같음) */
export const rlOf = (R: number[]) => { const s = [...R].sort((a, b) => a - b); return s.length > 1 && s.every((v, i) => !i || v === s[i - 1] + 1) ? `${s[0]}~${s[s.length - 1]}` : s.join("·"); };
export const kRounds = (d: Resp, k = d.k) => rlOf(d.periods?.find((p) => p.no === k)?.rounds ?? []); // 회차는 서버가 보낸 기간 목록에서만(기간이 없으면 회차 글도 없음)

/** 그래프 제목 옆 만점 글: '환산 총점 200점' — 회마다 다르면 '환산 총점 · 만점 1·2회 200점, 3회 186.7점' */
export const flowFull = (r: Rep, rn?: (m: number) => string): string => { const w = fullWord(r.chart.rounds, (m) => r.chart.full?.[m] ?? FULL, rn); return `환산 총점 ${w.startsWith("만점") ? `· ${w}` : w.replace(" 만점", "")}`; };
/** 강점이 없을 때 글: 보완할 점이 있으면 '고르게 유지'는 숫자와 어긋나므로 쓰지 않는다(1차 이후 리포트 · 11월 진단 같은 조건) */
export const goodNone = (r: { bad: string[] }) => r.bad.length ? "반 평균보다 뚜렷이 높은 항목 없음" : "반 평균 수준에서 고르게 유지";
export const kpiCls = (v: number | null, c: number | null) => v == null || c == null ? "" : v - c >= 0 ? "p" : "n";

/** 기록이 없을 때 글(학부모께 가는 종이 — '- -점 · 반 -' 처럼 기호만 겹치지 않게, 총괄 12-29) */
const NO_REC = "기록 없음";
/** 숫자 칸(첫 쪽): 값 · 반 평균과의 차이 · 반 평균. avgName = 반 평균 이름 */
export const kpiBox = (x: Rep["kpi"][number], avgName: string): TemplateResult => html`<span>${x.l}${partTag(x.part, undefined, "일부 과목")}</span><b class=${x.v == null ? "none" : ""}>${x.v == null ? NO_REC : f1(x.v)}</b> <em class=${kpiCls(x.v, x.c)}>${x.v != null && x.c != null ? sg(x.v - x.c) : ""}</em><small>${avgName} ${x.c == null ? "없음" : f1(x.c)}</small>`;
/** '학습 태도 · 과제' 표의 칸: 값(글) + '반 n'. 기록이 없으면 '기록 없음', 반 평균이 없으면 반은 빼고 */
const habitTd = (v: string | null, avg: number | null, o: { more?: string; unit?: string } = {}): TemplateResult => {
  const cls = avg == null ? "" : `반 ${f1(avg)}${o.unit ?? ""}`;
  const note = (v == null ? [cls && `· ${cls}`] : [o.more, cls]).filter(Boolean).join(" · ");
  return html`<td>${v ?? NO_REC}${note ? html` <span class="note">${note}</span>` : nothing}</td>`;
};
export const habitRow = (h: NonNullable<Rep["habit"]>): TemplateResult => {
  const n = (v: number | null) => (v == null ? null : f1(v)), nt = (v: number | null) => (v == null ? null : `${v}회`);
  return html`<tr>${habitTd(n(h.att), h.attAvg)}${habitTd(h.hw == null ? null : h.hwL, h.hwAvg, { more: `${f1(h.hw)}점` })}${habitTd(n(h.act), h.actAvg)}${habitTd(n(h.test), h.testAvg)}${habitTd(nt(h.ntM), h.ntMAvg, { unit: "회" })}${habitTd(nt(h.ntS), h.ntSAvg, { unit: "회" })}</tr>`;
};

/** 11월 진단 두 쪽(사이트 11월 진단 구성): 1쪽 총평 · KPI(환산 · 수학 · 과학 · 합계) · ① ${EV} 흐름 · 강점/보완, 2쪽 ② 성적표 · ③ 지원 가능 영재학교 · ④ 새학기 실행 계획 */
/** 종이 머리의 반: 과학 반이 다른 학생만 '수학 W1 · 과학 W2' */
export const repClass = (r: Pick<Rep, "sci_class_id">, cname: string): string => twoClass(cname, splitOn() ? className(r.sci_class_id ?? null) : "");
export function novSheet(app: App, r: Rep, cname: string, d: Resp, plans: Plan[], was?: { course: string; term: string; v?: number }): TemplateResult {
  const term = was?.term ?? S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  const course = was?.course ?? S.meta?.courses.find((x) => x.id === S.courseId)?.name ?? "";
  const kn = kName(d), sub = `${d.set ? "" : "새학기 전 "}${d.title ?? ""} ${EV}`;
  const rn = (m: number) => d.names?.[m] ?? `${m}회`;
  const meta: PaperMeta = { ws: app.ws, org: wsName(app), title: "학습 성취 분석 리포트", info: `${course} · ${term} · ${kn} (${sub}) · ${r.name}` };
  const MT = mockPages(r.mock, rn), page = (n: number, inner: TemplateResult) => paperSheet(meta, inner, { page: n, pages: 2 + MT.more.length, cls: "rp-page" });
  const noCut = !r.rec, off = !noCut && noSchoolOf(r, d.cut); // 본 회에 값이 있는 커트라인 줄이 하나도 없음 · 줄은 있는데 이어지는 영재학교가 없음(틀128)
  return html`<div class="rp-sheet">
  ${page(1, html`
    <div class="rp-id"><span class="namebox">${r.name}</span><span class="pill t">${repClass(r, cname)}</span>
      <span class="pill"><span class="nw">${kn}</span> <span class="nw">(${sub})</span></span>${r.hope1 ? html`<span class="pill">1지망 ${r.hope1}</span>` : nothing}${r.hope2 ? html`<span class="pill">2지망 ${r.hope2}</span>` : nothing}</div>
    <div class="rp-sum"><p>${r.summary.text}</p>
      <div class="rp-kpi">${r.kpi.map((x) => html`<div>${kpiBox(x, "반 평균")}</div>`)}</div>
      ${r.missNote ? html`<p class="note" style="margin-top:var(--sp-2)"><span class="chip warn">빠진 회차</span> ${r.missNote}</p>` : nothing}</div>
    <h3 class="rp-h"><span class="dot">1</span>${EV} 흐름 <small>${flowFull(r, rn)} · 학생 / 반 평균 / 1지망 합격 안전선</small></h3>
    <div class="rp-card">${trendFromSeries(r.name, { ...r.chart, from: r.chart.rounds[0] ?? 0 }, rn)}</div>
    <div class="rp-call"><b>이 차트에서 보이는 것</b>${r.chartNote}</div>
    <div class="two rp-two"><div class="rp-box g"><b>강점</b><ul>${r.good.length ? r.good.map((x) => html`<li>${x}</li>`) : html`<li>${goodNone(r)}</li>`}</ul></div>
      <div class="rp-box b"><b>보완할 점</b><ul>${r.bad.length ? r.bad.map((x) => html`<li>${x}</li>`) : html`<li>반 평균보다 크게 낮은 항목 없음</li>`}</ul></div></div>
  `)}
  ${page(2, html`<div class="rp-dense">
    <h3 class="rp-h"><span class="dot">2</span>${EV} 성적표 <small>${d.title ?? ""} · 과목별 원점수 · 평균 · 상위 %${MT.next}</small></h3>
    ${MT.first}
    <h3 class="rp-h"><span class="dot">3</span>지원 가능 영재학교 <small>${d.title ?? ""} ${EV}${ourPick(off ? { ...r, rec: null } : r, noCut)}</small></h3>
    ${off ? noSchoolLine(`고른 ${EV}`) : grpTable(r, noCut)}
    ${noCut || off ? nothing : cutNote(r.grp ?? [], was)}
    <h3 class="rp-h"><span class="dot">4</span>${d.set ? "다음 리포트까지" : "새학기"} 실행 계획 <small>학원에서 할 일 · 가정에서 함께해 주실 일</small></h3>
    <div class="rp-plan">${plans.map((x, i) => html`<div class="pl"><span class="pn">${i + 1}</span><div class="pt"><b>${x.t}</b><span class="pill ${x.tag === "학원" ? "t" : ""}">${x.tag}</span></div>
      <div class="pd"><p><b>학원</b>${x.a}</p><p><b>가정</b>${x.h}</p></div><div class="pg"><span>목표</span>${x.goal}</div></div>`)}</div>
  </div>`)}
  ${MT.more.map((x, i) => page(3 + i, x))}</div>`;
}

/** 과목별 성취 막대: 같은 쪽 성적표의 과목 차례로(성적표에 없는 과목은 뒤에, 설정의 차례 그대로) */
export function barsOf(r: Rep): NonNullable<Rep["bars"]> {
  const at = new Map((r.mock[0]?.rows ?? []).filter((x) => !x.sum).map((x, i) => [x.label, i])), n = (s: string) => at.get(s) ?? at.size;
  return [...(r.bars ?? [])].sort((a, b) => n(a.name) - n(b.name));
}
export function mockCell(c: MockCell, sum: boolean, conv = false): TemplateResult {
  if (c.v == null) return html`<td class="c" colspan="3">-</td>`;
  return html`<td class="num ${sum ? "b" : ""}" style=${conv ? "color:var(--accent)" : ""}>${conv ? f1(c.v) : nt(c.v)}<small>${c.max != null ? `/${c.max}` : ""}</small></td><td class="num">${f1(c.avg)}</td><td class="num pc">${c.pct == null ? "-" : `${nt(c.pct)}%`}</td>`;
}
/** 시험 날 '10-17 (토)'. 서버가 연도까지 준다(두 학기 리포트의 앞 학기 시험 요일이 틀리지 않게). 전에 보낸 종이의 '10/17' 은 전처럼 */
const dayOfMock = (s: string): string => (/^\d{4}-/.test(s) ? mdw(s) : mdText(s));
/** rn: 회차 이름(11월 진단 '11월 1차' — 없으면 'n회'). gap: 이 학생이 빈 회(결시 · 휴회 · 뺌) — 회 차례대로 그 칸에 글자로 적는다 */
type Gap = { round: number; date: string; t: string };
/** 한 표에 넣는 회 수: 종이 폭에 회마다 세 칸씩 네 회까지 들어간다(다섯 회면 20px, 여섯 회면 156px 잘렸음 — 12-29 측정) */
const PER = 4;
/** 한 표에 넣는 과목 수: 열 과목까지는 2쪽(학기 리포트 · 모의고사만 리포트)에 다른 표와 함께 들어간다. 열한 과목부터는 나머지 과목과 합계 줄을 다음 쪽 표로 잇는다(원장님 승인 12-29 — 줄 · 칸 · 글자 크기는 그대로) */
const SUBJ = 10;
/** 과목 줄을 자르는 자리: [0, 열한째 과목 줄, …, 끝] */
function rowCuts(rows: MockTable["rows"]): number[] {
  const at = rows.flatMap((x, i) => (x.sum ? [] : [i]));
  return [0, ...at.filter((_, n) => n > 0 && n % SUBJ === 0), rows.length];
}
/** 성적표 나누기: first = 제 쪽에 두는 표, more = 다음 쪽(들)에 이어지는 표(한 쪽에 둘까지), next = 제목 옆에 적는 '5회부터 다음 쪽' · '○○부터 다음 쪽'(과목) */
export function mockPages(ms: MockTable[], rn?: (m: number) => string, gap: Gap[] = []): { first: TemplateResult; more: TemplateResult[]; next: string } {
  const at = [...ms, ...gap].map((x) => x.round).sort((a, b) => a - b), n = ms.length ? Math.ceil(at.length / PER) : 1;
  const cut = rowCuts(ms[0]?.rows ?? []), T = Array.from({ length: n }, (_, i) => cut.slice(1).map((to, j) => mockTable(ms, rn, gap, i, [cut[j], to]))).flat();
  const more = Array.from({ length: Math.ceil((T.length - 1) / 2) }, (_, i) => html`<div class="rp-dense rp-cont"><h3 class="rp-h"><span class="dot">2</span>${EV} 성적표 <small>앞쪽에서 이어짐</small></h3>${T.slice(1 + i * 2, 3 + i * 2)}</div>`);
  return { first: T[0], more, next: [cut.length > 2 ? `${ms[0].rows[cut[1]].label}부터` : "", n > 1 ? `${rn ? rn(at[PER]) : `${at[PER]}회`}부터` : ""].filter(Boolean).map((x, i, L) => ` · ${x}${i === L.length - 1 ? " 다음 쪽" : ""}`).join("") };
}
/** 평균 · 상위 %의 기준 인원 글: 회차마다 정한 석차 기준(특강 수강생 · 응시자 전체)대로. 기준이 담기지 않은 종이(그 칸이 생기기 전에 보낸 것)는 그때 찍힌 글 그대로 */
function basisText(ms: MockTable[], RN: (m: number) => string): string {
  const at = (kid: boolean) => ms.filter((m) => (m.basis === "course") === kid).map((m) => RN(m.round)).join("·"), kids = at(true), all = at(false);
  const K = "석차 ÷ 수강생 가운데 본 학생 수", A = "석차 ÷ 본 학생 수", low = "작을수록 잘함";
  if (kids && all) return `평균·상위 %의 기준 — ${kids}: 그 회차를 본 특강 수강생(상위 % = ${K}), ${all}: 그 회차를 본 학생 모두(상위 % = ${A}) · 상위 %는 ${low}`;
  return kids ? `평균·상위 %는 그 회차를 본 특강 수강생 기준(상위 % = ${K}, ${low})` : `평균·상위 %는 그 회차를 본 학생 모두 기준(상위 % = ${A}, ${low})`;
}
function mockTable(ms: MockTable[], rn: ((m: number) => string) | undefined, gap: Gap[], part: number, [from, to]: [number, number]): TemplateResult {
  const RN = rn ?? ((m: number) => `${m}회`);
  if (!ms.length) return html`<p class="note">${EV} 기록이 없습니다.</p>`;
  const rows = ms[0].rows.slice(from, to), end = to === ms[0].rows.length; // 환산 총점 줄은 끝 표에만
  const cols: { round: number; m?: MockTable; g?: Gap }[] =
    [...ms.map((m) => ({ round: m.round, m })), ...gap.map((g) => ({ round: g.round, g }))].sort((a, b) => a.round - b.round).slice(part * PER, (part + 1) * PER);
  return html`<div class="tbox"><table class="t rp-t rk"><thead><tr><th rowspan="2">과목</th>${cols.map(({ m, g }) => g ? html`<th colspan="3" class="c"><span class="nw">${RN(g.round)}</span> · <span class="nw">${dayOfMock(g.date)}</span></th>` : html`<th colspan="3" class="c"><span class="nw">${RN(m!.round)}</span> · <span class="nw">${dayOfMock(m!.date)}</span>${m!.miss ? html` <span class="chip warn" title=${`안 본 과목: ${m!.miss.join("·")} — 0점으로 계산`}>일부 과목</span>` : nothing}</th>`)}</tr>
    <tr>${cols.map(({ g }) => g ? html`<th class="c" colspan="3">-</th>` : html`<th class="num">원점수</th><th class="num">평균</th><th class="num">상위 %</th>`)}</tr></thead>
    <tbody>${rows.map((row, i) => html`<tr class=${row.sum ? "sumr" : ""}><td>${row.sum ? html`<b>${row.label}</b>` : row.label}</td>${cols.map(({ m, g }) => g ? (i ? nothing : html`<td class="c rp-gap" colspan="3" rowspan=${rows.length + (end ? 1 : 0)}><b>${g.t}</b><div class="note">점수 없음 · 셈에서 뺌</div></td>`) : mockCell(m!.rows[from + i].c, row.sum))}</tr>`)}
      ${end ? html`<tr class="sumr cv"><td><b>환산 총점</b></td>${cols.map(({ m }) => m?.bad && m.conv.v == null ? html`<td class="c" colspan="3"><b>${RATIO_BAD}</b></td>` : m ? mockCell(m.conv, true, true) : nothing)}</tr>` : nothing}</tbody></table></div>
    ${part || from ? nothing : html`<p class="note">${convWay(fullWord(ms.filter((m) => m.conv.v != null).map((m) => m.round), (n) => ms.find((m) => m.round === n)?.conv.max ?? FULL, rn))} · ${basisText(ms, RN)} · ${SUM_WAY}${ms.some((m) => m.miss) ? html` · <b>일부 과목</b>: 그 회차에 안 본 과목(${ms.filter((m) => m.miss).map((m) => `${rn ? RN(m.round) : `${m.round}회`} ${m.miss!.join("·")}`).join(", ")})은 0점으로 셈했습니다` : nothing}</p>`}`;
}
/** 제목 옆 '우리 판단': 커트라인이 없어 판단하지 않았으면 적지 않고(아래 한 줄이 말함), 커트라인은 있는데 맞는 학교가 없으면 '해당 학교 없음' — 줄표로 두지 않는다(총괄 12-29) */
export const ourPick = (r: Rep, noCut: boolean): string => noCut ? "" : ` · 우리 판단 ${r.rec ? `${r.rec.gname} (${r.rec.pv})` : "해당 학교 없음"}`;
/** 이 학생이 본 회 가운데 커트라인 줄이 있는 회가 하나도 없음(등록되지 않음) */
export const noCutOf = (r: Rep, cut: Resp["cut"]): boolean => !r.chart.me.some((x) => cut?.[x.round] != null);
/** 본 회에 커트라인 줄은 있는데 이름이 영재학교와 하나도 이어지지 않음 */
const noSchoolOf = (r: Rep, cut: Resp["cut"]): boolean => !r.chart.me.some((x) => Object.values(cut?.[x.round] ?? {}).some((v) => v != null));
/** 학기 리포트 · 11월 진단이 같이 쓰는 글 */
const noSchoolLine = (where: string): TemplateResult => html`<p class="note">해당 학교 없음 — ${where} 커트라인 가운데 이름이 맞는 영재학교가 없습니다.</p>`;
const noCutLine = (where: string): TemplateResult => html`<p class="note">커트라인 없음 — ${where}에 커트라인이 없어 지원 가능 판단을 하지 않았습니다.</p>`;
/** 커트라인이 없는 학교 줄: 줄표 네 칸 대신 한 칸에 글 하나 */
const cutNone = html`<td class="c" colspan="4"><span class="note">커트라인 없음</span></td>`;
/** 지원 가능 표 아래 풀이 글. was = 보낸 때의 종이: 판단이 총점만 보던 때(v 1) 것은 그때 글 그대로 */
export const cutNote = (xs: Parameters<typeof pvPaper>[0], was?: { v?: number }): TemplateResult => html`<p class="note">커트라인은 합격 안전선(${was && (was.v ?? 1) < 2 ? "합격률 80% 이상" : LINE_WHY})입니다. 안전선에 못 미쳐도 합격할 수 있습니다. ${was && (was.v ?? 1) < 2 ? pvPaper(xs, true) : pvPaper(xs)}</p>`;
/** 종이 한 쪽에 맞게: 그 기간에 커트라인이 있는 학교 + 1·2지망 학교만(학교 8곳 모두 커트라인이 없으면 한 줄 안내) */
export function admTable(r: Rep, noCut = false): TemplateResult {
  const rows = r.adm.filter((a) => a.cut != null || r.hopeG[0] === a.gi || r.hopeG[1] === a.gi);
  if (noCut) return noCutLine(`이 기간의 ${EV}`);
  if (!r.rec) return noSchoolLine(`이 기간의 ${EV}`);
  return html`<div class="tbox"><table class="t rp-t"><thead><tr><th>영재학교</th><th class="num">안전선 평균</th><th class="num">학생 평균</th><th class="num">차이</th><th>판단</th><th>지망</th></tr></thead>
    <tbody>${rows.map((a) => html`<tr><td><b>${schoolLabel(a.gname)}</b></td>${a.cut == null ? cutNone : html`<td class="num">${f1(a.cut)}</td><td class="num" style="white-space:nowrap">${f1(a.stu)}${partTag(a.part, undefined, "일부 과목")}</td>
      <td class="num" style=${a.m == null ? "" : a.m >= 0 ? "color:var(--p-me);font-weight:800" : "color:var(--p-yellow-1);font-weight:800"}>${lineGap(a.m)}${mathGap(a)}</td>
      <td>${a.pv ? html`<span class="chip ${pvClass(a.pv)}">${a.pv}</span>` : html`<span class="note">-</span>`}</td>`}
      <td style="white-space:nowrap">${r.hopeG[0] === a.gi ? html`<span class="chip info">1지망</span>` : nothing} ${r.hopeG[1] === a.gi ? html`<span class="chip">2지망</span>` : nothing}</td></tr>`)}</tbody></table></div>`;
}

/** 11월 진단 지원 가능 표(사이트 꼴): 커트라인 줄(그룹) 하나씩. 줄이 하나도 없으면 '커트라인 없음' 한 줄 */
function grpTable(r: Rep, noCut: boolean): TemplateResult {
  const rows = r.grp ?? [];
  if (noCut || !rows.length) return noCutLine(`고른 ${EV}`);
  return html`<div class="tbox"><table class="t rp-t"><thead><tr><th>커트라인 그룹</th><th class="num">안전선 평균</th><th class="num">학생 평균</th><th class="num">차이</th><th>판단</th><th>지망</th></tr></thead>
    <tbody>${rows.map((a) => html`<tr><td><b>${a.name}</b></td>${a.cut == null ? cutNone : html`<td class="num">${f1(a.cut)}</td><td class="num">${f1(a.stu)}</td>
      <td class="num" style=${a.m == null ? "" : a.m >= 0 ? "color:var(--p-me);font-weight:800" : "color:var(--p-yellow-1);font-weight:800"}>${lineGap(a.m)}${mathGap(a)}</td>
      <td>${a.pv ? html`<span class="chip ${pvClass(a.pv)}">${a.pv}</span>` : html`<span class="note">-</span>`}</td>`}
      <td style="white-space:nowrap">${a.hope.includes(1) ? html`<span class="chip info">1지망</span>` : nothing} ${a.hope.includes(2) ? html`<span class="chip">2지망</span>` : nothing}</td></tr>`)}</tbody></table></div>`;
}
