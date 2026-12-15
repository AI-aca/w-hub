// 입시 › 학생 현황 — 작업공간 B(외고·국제고) 목록 조각. 7단계 PR 7-B(54번 E-2·E-9·E-10, 원본 옛 외고 사이트 대시보드).
//   목록은 하나(view.ts) — 이 파일은 외고 쪽 [생기부] 표 칸·숫자 칸·반별 인원 한 줄·[면접] 보기 표 칸만 만든다.
//   센터 칸·센터 고르기는 두지 않는다(작업공간 B 는 센터 1곳, E-8 ①). 점수는 160점(서버가 매긴 값만 보임), 정렬은 원본 동점자 비교(compareForeign) 그대로.
//   반별 인원: 숨긴 학생(끝낸 등록·보관 학생)은 '끝낸 학생도 보기'를 켰을 때만 셈 · 학년도는 조건 줄에서 고른 것(원본 renderDashboardSummary).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { errMsg, nw, ymd } from "../../shared/ui/ui";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { L, label, type Row, sch } from "./state";
import { classCounts, compareForeign, foTarget, scoreText } from "./fowords";
import { iqCols } from "./iqlist";
import { asgOpenFor } from "./assignments";
import { sameTab } from "./iqstate";

/** 지원학교 칸: 정했으면 이름, 아니면 빨간 '미지정'(원본) */
export const targetCell = (r: { target_school: string }): TemplateResult | string =>
  foTarget(r.target_school) || html`<span class="chip bad">미지정</span>`;
/** 학급 칸('' = 미정) */
export const classCell = (r: Row): TemplateResult | string => r.class_group || html`<span class="note">미정</span>`;
/** 160점 글자(채점 전이면 '-') — '158.8 점 (A-B-미정-A) 🚨' */
const scored = (r: Row) => r.last?.engine === "foreign" && r.last.total != null;
export const scoreOf = (r: Row): string => (scored(r) ? scoreText(r.last!.total!, r.tb_string ?? "", r.alert === true) : "");
const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;

/** 원본 목록 정렬 순서(160점 → 동점자 앞 4칸) 그대로의 차례 번호 — 공용 표가 숫자로 정렬하게 */
function rankOf(rows: Row[]): Map<number, number> {
  const s = rows.filter(scored).sort((a, b) => compareForeign({ total: a.last!.total, tb_string: a.tb_string ?? "" }, { total: b.last!.total, tb_string: b.tb_string ?? "" }, 1));
  return new Map(s.map((r, i) => [r.track_id, i]));
}

/** [생기부] 표 칸: 학생 · 학교 · 학급 · 입시 학년도 · 지원학교 · 생기부 점수(160점) · 채점일 */
export function foDiagCols(rows: Row[]): Col<Row>[] {
  const rank = rankOf(rows);
  return [
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => one(html`<b>${label(r)}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "s", label: "학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    { key: "t", label: "지원학교", value: (r) => foTarget(r.target_school) || null, cell: targetCell },
    { key: "p", label: "생기부 점수", num: true, value: (r) => rank.get(r.track_id) ?? null,
      cell: (r) => (scored(r) ? html`<b style=${r.alert ? "color:var(--bad)" : ""}>${one(scoreOf(r))}</b>` : html`<span class="note">채점 전</span>`) },
    { key: "d", label: "채점일", value: (r) => (scored(r) ? r.last!.created_at : null), cell: (r) => (scored(r) ? nw(ymd(r.last!.created_at)) : html`<span class="note">-</span>`) },
  ];
}

type Kpi = (k: string, v: number, s?: string) => TemplateResult;
/** [생기부] 숫자 칸: 전체 · 채점 완료 · 채점 전 · 🚨 경고 · 지원학교 미지정 */
export function foDiagKpis(all: Row[], kpi: Kpi): TemplateResult {
  const done = all.filter(scored);
  return html`<div class="kpis k5" aria-label="생기부 채점 현황">${kpi("전체 학생", all.length)}${kpi("채점 완료", done.length)}${kpi("채점 전", all.length - done.length)}
    ${kpi("주의(🚨)", done.filter((r) => r.alert).length, "영어 B 이하 또는 국어·사회 B 이하")}${kpi("지원학교 미지정", all.filter((r) => !foTarget(r.target_school)).length)}</div>`;
}
/** [합격·링크] 숫자 칸: 전체 · 서류 전형 합 · 최종 합격 합 · 최종 불 · 지원학교 미지정 */
export function foPassKpis(all: Row[], kpi: Kpi): TemplateResult {
  const n = (f: (r: Row) => boolean) => all.filter(f).length;
  return html`<div class="kpis k5" aria-label="합격 현황">${kpi("전체 학생", all.length)}${kpi("서류 전형 합격", n((r) => r.result_1st === "합"))}
    ${kpi("최종 합격", n((r) => r.result_final === "합"))}${kpi("불합격", n((r) => r.result_1st === "불" || r.result_final === "불"))}
    ${kpi("지원학교 미지정", n((r) => !foTarget(r.target_school)))}</div>`;
}

/** 반별 인원 한 줄(원본 대시보드 위 '전체 N명, A반 N명, …') — 숨긴 학생은 '끝낸 학생도 보기'를 켰을 때만, 학년도는 조건 줄 것 */
export function classLine(rows: Row[]): TemplateResult {
  const c = classCounts(rows.map((r) => ({ class_group: r.class_group ?? "", hidden: r.track_status !== "active" || r.student_status !== "active", school_year: r.school_year })),
    !L.withDone, L.year || "전체");
  return html`<p class="note fo-classes" aria-label="반별 인원" style="margin:0 0 8px">${c.text}</p>`;
}

// ── [면접] 보기: 예상질문 칸(iqlist) + 공통과제 상태 · 학급 ─────────────────────────
interface AsgRow { track_id: number; school_year: number; total: number; answered: number; generated: boolean }
// ws = 부른 열쇠 · seq = 요청 번호(자소서 칸 EL 과 같은 꼴 — 검수 Es150)
export const AL = { ws: "", seen: -1, data: null as Map<number, AsgRow> | null, loading: false, err: "", seq: 0 };
export async function loadAsgList(app: App): Promise<void> {
  const my = ++AL.seq;
  if (AL.ws !== app.ws) AL.data = null;
  AL.ws = app.ws; AL.loading = true;
  try {
    const rows = (await api<{ rows: AsgRow[] }>("admAsgList")).rows;
    if (my !== AL.seq) return;
    AL.data = new Map(rows.map((x) => [x.track_id, x])); AL.err = "";
  } catch (e) { if (my !== AL.seq) return; AL.err = errMsg(e); }
  AL.loading = false; app.redraw();
}
const asgOf = (r: Row) => AL.data?.get(r.track_id);
function asgCell(app: App, r: Row): TemplateResult {
  const a = asgOf(r);
  if (!a) return html`<span class="note">-</span>`;
  if (!a.generated) return html`<span class="note" title="그 학년도 공통과제가 아직 없습니다(입시 설정 › 공통과제)">미생성</span>`;
  return one(html`<a class="btn sm" href=${href(app.ws, "admission", r.student_id, "interview", String(r.track_id))} @click=${(e: Event) => { e.stopPropagation(); if (sameTab(e)) asgOpenFor(r.track_id); }}>답 보기</a>
    <span class="note">${a.answered}/${a.total}</span>`);
}
/** 예상질문 칸에서 센터·수학/과학 담당을 빼고 학급·담당 1칸·공통과제를 더한다 */
export function foIqCols(app: App): Col<Row>[] {
  const base = iqCols(app).filter((c) => c.key !== "c" && c.key !== "m").map((c) => (c.key === "t" ? { ...c, value: (r: Row) => foTarget(r.target_school), cell: targetCell } : c));
  const at = base.findIndex((c) => c.key === "rec");
  return [...base.slice(0, at),
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "tn", label: "담당 강사", value: (r) => r.teacher_name ?? "", cell: (r) => one(r.teacher_name || html`<span class="note">-</span>`) },
    { key: "asg", label: "공통과제", value: (r) => (asgOf(r)?.generated ? asgOf(r)!.answered : -1), cell: (r) => asgCell(app, r) },
    ...base.slice(at)];
}
/** [면접] 보기 숫자 칸 앞에 붙는 공통과제 칸: 답한 학생 수 */
export const asgAnswered = (all: Row[]): number => all.filter((r) => (asgOf(r)?.answered ?? 0) > 0).length;

/** 목록 위 안내(작업공간 B) — 보기마다 무엇을 보는지와 등록하는 곳 */
export function foNote(app: App, iq: boolean, es: boolean, sci: boolean): TemplateResult {
  const what = iq ? "의 공통과제 답과 AI 예상 면접 질문 현황입니다. [답 보기]·[답변 확인]을 누르면 학생 답을 봅니다. 예상질문 만들기는 학생 한 명 › 면접 탭에서 합니다."
    : es ? "의 자소서 현황입니다. 줄을 누르면 자소서 편집창이 열립니다. 지원학교가 '미지정'인 학생은 최종 제출·AI 도움받기·AI 체크리스트·자소서 기반 예상질문을 할 수 없습니다(작성·저장은 됩니다)."
      : sci ? "의 합격 결과와 학생 링크입니다. 합불은 서류 전형·최종 합격 두 칸이고, 고르면 바로 저장됩니다. 지원학교·담당 강사·학급은 [입시 정보]에서 고칩니다."
        : "의 생기부 점수(160점) 현황입니다. 영어 4학기 성적에서 출결 감점을 빼고, 괄호 안은 동점자 순서(3학년 2학기 국어·사회부터)입니다. 🚨는 영어 또는 국어·사회에 B 이하가 있다는 뜻입니다.";
  return html`<p class="note" style="margin:0 0 4px">외고·국제고 입시 관리 학생(학생 › 구분에서 등록한 학생)${what}
    새 학생은 <a href=${href(app.ws, "students")}>학생</a> › 학생 한 명 › 구분에서 '외고·국제고'로 등록합니다.</p>`;
}
