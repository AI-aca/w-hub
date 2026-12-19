// 입시 네 메뉴 목록 — 작업공간 B(외고·국제고) 목록 조각. 7단계 PR 7-B(54번 E-2·E-9·E-10, 원본 옛 외고 사이트 대시보드).
//   목록은 하나(view.ts) — 이 파일은 외고 쪽 [생기부] 표 칸·빠른 거름 칩·반별 인원 한 줄·[면접] 보기 표 칸만 만든다(다섯째 묶음: 숫자 상자·목록 위 안내 글은 없앰 — 안내는 입시 사용 안내에).
//   센터 칸·센터 고르기는 두지 않는다(작업공간 B 는 센터 1곳, E-8 ①). 점수는 160점(서버가 매긴 값만 보임), 정렬은 원본 동점자 비교(compareForeign) 그대로.
//   반별 인원: 숨긴 학생(끝낸 등록·보관 학생)은 '끝낸 학생도 보기'를 켰을 때만 셈 · 학년도는 조건 줄에서 고른 것(원본 renderDashboardSummary).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { errMsg, nw, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { QChip } from "../../shared/ui/qchips";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { L, label, type Row, sch } from "./state";
import { classCounts, compareForeign, foTarget, scoreText } from "./fowords";
import { passOpen } from "./sciwords";
import { iqCols } from "./iqlist";
import { asgOpenFor } from "./assignments";
import { sameTab } from "./iqstate";
import { rowTodo } from "./upload";

/** 지원학교 칸: 정했으면 이름, 아니면 '미정' — 작업공간 A 와 같은 말 · 같은 모양(총괄 결정 E3, 12-17) */
export const targetCell = (r: { target_school: string }): TemplateResult | string =>
  foTarget(r.target_school) || html`<span class="note">미정</span>`;
/** 학급 칸('' = 미정) */
export const classCell = (r: Row): TemplateResult | string => r.class_group || html`<span class="note">미정</span>`;
/** 160점 글자(채점 전이면 '') — 목록에서는 원본 끝 그림 글자(🚨) 대신 글 '주의'(화면 점수 G — 총괄 msg_b6df37807f04 1). 원본 글자는 scoreText 그대로 */
const scored = (r: Row) => r.last?.engine === "foreign" && r.last.total != null;
export const scoreOf = (r: Row): string => (scored(r) ? scoreText(r.last!.total!, r.tb_string ?? "", false) + (r.alert === true ? " 주의" : "") : "");
const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;

/** 원본 목록 정렬 순서(160점 → 동점자 앞 4칸) 그대로의 차례 번호 — 공용 표가 숫자로 정렬하게 */
function rankOf(rows: Row[]): Map<number, number> {
  const s = rows.filter(scored).sort((a, b) => compareForeign({ total: a.last!.total, tb_string: a.tb_string ?? "" }, { total: b.last!.total, tb_string: b.tb_string ?? "" }, 1));
  return new Map(s.map((r, i) => [r.track_id, i]));
}

/** [생기부] 표 칸(작업공간 A 와 같은 꼴 — 한 칸에 한 가지, 총괄 msg_b6df37807f04 1): 학생 · 학교 · 학급 · 입시 학년도 · 지원학교 · 생기부 점수(160점) ·
 *  진단(날짜) · [할 일](줄 상태에 따라 하나 — upload.ts rowTodo) · [생기부 원본](보는 링크). 진단 전만 볼 때(칩 '진단 전' · 진단 상태 '진단 전')는 점수 칸을 뺀다 */
export function foDiagCols(app: App, rows: Row[], fileLink: (r: Row) => TemplateResult): Col<Row>[] {
  const rank = rankOf(rows), ed = can(app, "admission", "editor"), todo = L.chip === "wait" || L.gate === "none";
  const cols: Col<Row>[] = [
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => one(html`<b>${label(r)}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "s", label: "학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    { key: "t", label: "지원학교", value: (r) => foTarget(r.target_school) || null, cell: targetCell },
    { key: "p", label: "생기부 점수", num: true, value: (r) => rank.get(r.track_id) ?? null,
      cell: (r) => (scored(r) ? html`<b style=${r.alert ? "color:var(--bad)" : ""}>${one(scoreOf(r))}</b>` : "") },
    { key: "d", label: "진단", value: (r) => (scored(r) ? r.last!.created_at : r.files ? "1" : "0"),
      cell: (r) => (scored(r) ? nw(ymd(r.last!.created_at)) : "") },
    { key: "r", label: "할 일", act: true, value: (r) => (scored(r) ? 2 : r.files ? 1 : 0), cell: (r) => rowTodo(app, r, scored(r), ed) },
    { key: "f", label: "생기부 원본", act: true, value: (r) => r.files, cell: (r) => (r.files ? fileLink(r) : "") },
  ];
  return cols.filter((c) => !todo || c.key !== "p");
}

/** 빠른 거름 칩(다섯째 묶음 — 숫자 상자 5칸을 작업공간 A 와 같은 칩으로, 같은 셈).
 *  [생기부] 진단 끝 · 진단 전(올린 파일이 없는 학생 포함 — 홈 '진단 전 입시 학생' · 진단 상태 '진단 전'과 같은 셈) · 주의 · 지원학교 미지정 / [지원·합격] 서류 전형 합격 · 최종 합격 · 불합격 · 지원학교 미지정 */
export function foChips(view: "diag" | "sci"): QChip<Row>[] {
  const nt: QChip<Row> = { key: "nt", label: "지원학교 미정", test: (r) => !foTarget(r.target_school), tone: "warn" };
  return view === "diag" ? [
    { key: "done", label: "진단 끝", test: scored },
    { key: "wait", label: "진단 전", test: (r) => !scored(r) },
    { key: "alert", label: "주의", test: (r) => scored(r) && r.alert === true, tone: "bad", title: "영어 B 이하 또는 국어·사회 B 이하" },
    nt,
  ] : [
    { key: "p1", label: "서류 전형 합격", test: (r) => r.result_1st === "합", tone: "ok" },
    { key: "pf", label: "최종 합격", test: (r) => r.result_final === "합", tone: "ok" },
    { key: "fail", label: "불합격", test: (r) => r.result_1st === "불" || r.result_2nd === "불" || r.result_final === "불", tone: "bad", title: "서류 전형·최종 합격 중 하나가 불(옮겨 온 자료의 2차 불 포함 — 그때 최종 칸은 잠김)" },
    // 홈 할 일 '지원·합격 · 합불 미입력'과 같은 판정(lib admission_sci passOpen, 주소 f=nr)
    { key: "nr", label: "합불 미입력", test: (r) => passOpen(r, foTarget(r.target_school), true), tone: "warn", title: "지원학교가 있는데 최종 합불이 비어 있고 1·2차에서 떨어지지 않은 학생" },
    nt,
  ];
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
/** 공통과제 상태 읽기 실패 자리(그 자리에 까닭 + [다시 시도] — 항목 117) */
export const asgErr = (app: App): TemplateResult | typeof nothing => (AL.err ? failHere(AL.err, () => { AL.err = ""; void loadAsgList(app); }) : nothing);
const asgOf = (r: Row) => AL.data?.get(r.track_id);
function asgCell(app: App, r: Row): TemplateResult {
  const a = asgOf(r);
  if (!a) return html`<span class="note">-</span>`;
  if (!a.generated) return html`<span class="note" title="그 학년도 공통과제가 아직 없습니다(면접 › 공통과제)">미생성</span>`;
  return one(html`<a class="btn sm" href=${admHref(app.ws, r.student_id, "interview", String(r.track_id))} @click=${(e: Event) => { e.stopPropagation(); if (sameTab(e)) asgOpenFor(r.track_id); }}>답 보기</a>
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
/** [면접] 빠른 거름 칩에 더하는 공통과제 칩(답을 쓴 학생) */
export const asgChip: QChip<Row> = { key: "asg", label: "공통과제 답 있음", test: (r) => (asgOf(r)?.answered ?? 0) > 0 };

