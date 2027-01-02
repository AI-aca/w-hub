// 입시 네 메뉴 목록 — 작업공간 B(외고·국제고) 목록 조각. 7단계 PR 7-B(54번 E-2·E-9·E-10, 원본 옛 외고 사이트 대시보드).
//   목록은 하나(view.ts) — 이 파일은 외고 쪽 [생기부] 표 칸·빠른 거름 칩·반별 인원 한 줄·[면접] 보기 표 칸만 만든다(다섯째 묶음: 숫자 상자·목록 위 안내 글은 없앰 — 안내는 입시 사용 안내에).
//   센터 칸·센터 고르기는 두지 않는다(작업공간 B 는 센터 1곳, E-8 ①). 점수는 160점(서버가 매긴 값만 보임), 정렬은 원본 동점자 비교(compareForeign) 그대로.
//   반별 인원: 숨긴 학생(끝낸 등록·보관 학생)은 '끝낸 학생도 보기'를 켰을 때만 셈 · 학년도는 조건 줄에서 고른 것(원본 renderDashboardSummary).
import { html, nothing, type TemplateResult } from "lit-html";
import { NO_PT } from "../../shared/core/adm_pt";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { QChip } from "../../shared/ui/qchips";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { L, label, type Row, sch, shownIn } from "./state";
import { refBlank, refOff, waiting } from "./work";
import { classCounts, compareForeign, foPt, foTarget, foTie, TIE, tieTitle } from "./fowords";
import { passOpen } from "./sciwords";
import { iqCols } from "./iqlist";
import { asgOpenFor } from "./assignments";
import { sameTab } from "./iqstate";
import { diagMainBtn, reupLink } from "./upload";
import { askChip } from "./owner";
import { dayCell, noTermCol } from "./nograde";

/** 지원학교 칸: 정했으면 이름, 아니면 '미정' — 작업공간 A 와 같은 말 · 같은 모양(총괄 결정 E3, 12-17) */
export const targetCell = (r: { target_school: string }): TemplateResult | string =>
  foTarget(r.target_school) || html`<span class="note">미정</span>`;
/** 학급 칸('' = 미정) */
export const classCell = (r: Row): TemplateResult | string => r.class_group || html`<span class="note">미정</span>`;
/** 160점으로 채점한 줄 — 점수와 동점일 때 보는 성적은 칸을 나눔(한 칸에 한 종류). 주의(영어·국어·사회 B 이하)는 그림 글자 대신 '성적 주의' 칸의 알약 */
const scored = (r: Row) => r.last?.engine === "foreign" && r.last.total != null;
/** 동점일 때 보는 네 성적: 좁은 화면(1280)에서 표가 넘칠 때만 학기 사이에서 두 줄로('미정-미정- / 미정-미정') — 한 줄로 묶으면 표가 카드 밖으로 나갔다. wbr 는 넓은 화면의 한 줄 규칙도 어기고 접혀 쓰지 않는다 */
const tie2 = (tb: string) => { const g = foTie(tb).split("-"), a = g.slice(0, 2).join("-"), b = g.slice(2).join("-"); return b ? html`${one(`${a}-`)}${one(b)}` : one(a); };
const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;

/** 원본 목록 정렬 순서(160점 → 동점자 앞 4칸) 그대로의 차례 번호 — 공용 표가 숫자로 정렬하게 */
function rankOf(rows: Row[]): Map<number, number> {
  const s = rows.filter(scored).sort((a, b) => compareForeign({ total: a.last!.total, tb_string: a.tb_string ?? "" }, { total: b.last!.total, tb_string: b.tb_string ?? "" }, 1));
  return new Map(s.map((r, i) => [r.track_id, i]));
}

/** [생기부] 표 칸: 학생 · 학교 · 학급 · 입시 학년도 · 지원학교 · 생기부 점수(160점) · 동점일 때 보는 성적 · 생기부 확인 · 성적 주의 · 진단일 */
/*  다섯째 묶음(항목 117): 작업공간 A 와 같은 부품 — 학생 칸 아래 학교·학년도 칸은 '관리 중 전체'일 때만(view.ts lean) · 줄 끝 단추 칸(진단 전 = [진단하기]/[생기부 올리기], [생기부 보기] 큰 창 또는 '원본 없음') */
export function foDiagCols(app: App, rows: Row[], fileLink: (r: Row) => TemplateResult): Col<Row>[] {
  const rank = rankOf(rows), ed = can(app, "admission", "editor"), ad = can(app, "admission", "admin");
  const canUp = (r: Row) => !r.files && ed && r.track_status === "active", canDiag = (r: Row) => !!r.files && !scored(r) && r.track_status === "active";
  // 파일은 있고 진단 전인 줄의 [다시 올리기]는 '생기부 올리기' 칸(찾기 시험 여섯째 A23), 글자가 너무 짧으면 '진단하기' 칸에는 까닭만(항목 117 점검 63)
  const canReup = (r: Row) => !!r.files && !scored(r) && ed && r.track_status === "active";
  return [
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => one(html`<b>${shownIn(r, { school: r.school_name })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "s", label: "학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    { key: "t", label: "지원학교", value: (r) => foTarget(r.target_school) || null, cell: targetCell },
    { key: "p", label: "생기부 점수", num: true, high: true, value: (r) => rank.get(r.track_id) ?? null,
      cell: (r) => (scored(r) ? html`<b>${one(foPt(r.last!.total!))}</b>` : html`<span class="note">${r.last?.engine === "foreign" ? NO_PT : "진단 전"}</span>`) },
    noTermCol,
    { key: "tb", label: TIE, value: (r) => (scored(r) ? foTie(r.tb_string ?? "") : null), cell: (r) => (scored(r) ? html`<span title=${tieTitle(r.tb_string ?? "")}>${tie2(r.tb_string ?? "")}</span>` : DASH) },
    // 이 학생 생기부가 맞는지(이름 · 학교)와 성적 주의는 다른 것이라 칸을 나눔(한 칸에 한 가지, 12-30)
    { key: "ck", label: "생기부 확인", value: (r) => (scored(r) && r.last!.owner_ask ? 1 : null), cell: (r) => (scored(r) && r.last!.owner_ask ? one(askChip()) : DASH) },
    { key: "al", label: "성적 주의", value: (r) => (scored(r) && r.alert ? 1 : null), cell: (r) => (scored(r) && r.alert ? html`<span class="chip bad" title="영어 B 이하 또는 국어·사회 B 이하">주의</span>` : DASH) },
    { key: "d", label: "진단일", value: (r) => (scored(r) ? r.last!.created_at : null), cell: (r) => (scored(r) ? dayCell(r.last!.created_at) : DASH) },
    // 한 칸에 한 종류(작업공간 A 생기부 목록과 같은 꼴, 총괄 msg_c95a9ad83beb 2): [생기부 올리기] · [진단하기] 칸은 거름과 상관없이 늘 두고, 못 하는 줄은 빈칸(총괄 msg_8a37a6466e00 1).
    //   보는 일 = [생기부 원본] 칸 글 링크. 다시 올리기는 학생 화면 [생기부] 탭(foreign_record.ts) — 글자가 짧은 줄은 그리로 가는 링크를 '생기부 올리기' 칸에(항목 117 점검 63)
    { key: "up", label: "생기부 올리기", act: true, value: () => "", cell: (r: Row) => (canUp(r) ? diagMainBtn(app, r) as TemplateResult : canReup(r) ? reupLink(app, r) : DASH) },
    ...(ad ? [{ key: "dg", label: "진단하기", act: true, value: () => "", cell: (r: Row) => (canDiag(r) ? diagMainBtn(app, r) as TemplateResult : DASH) }] : []), // 진단은 관리 권한만 — 할 수 없는 분에게는 늘 빈칸이라 칸을 두지 않는다(총괄 결정 12-24)
    { key: "f", label: "생기부 원본", act: true, value: (r) => r.files, cell: (r) => (r.files ? fileLink(r) : DASH) },
  ];
}
const DASH = html``; // 할 수 없거나 해당 없는 칸은 빈칸(작업공간 A 생기부 목록과 같게 — 12-30)

/** 빠른 거름 칩(다섯째 묶음 — 숫자 상자 5칸을 작업공간 A 와 같은 칩으로, 같은 셈).
 *  [생기부] 진단 끝 · 진단할 학생 · 주의(그림 글자 없이 — 총괄 msg_8a37a6466e00 3) · 지원학교 미지정 / [지원·합격] 서류 전형 합격 · 최종 합격 · 불합격 · 지원학교 미지정 */
export function foChips(view: "diag" | "sci"): QChip<Row>[] {
  const nt: QChip<Row> = { key: "nt", label: "지원학교 미정", test: (r) => !foTarget(r.target_school), tone: "warn" };
  return view === "diag" ? [
    { key: "done", label: "진단 끝", test: scored },
    { key: "wait", label: "진단할 학생", test: waiting, title: "아직 진단하지 않은 학생(최종 결과가 정해진 학생은 뺌)" },
    { key: "alert", label: "주의", test: (r) => scored(r) && r.alert === true, tone: "bad", title: "영어 B 이하 또는 국어·사회 B 이하" }, // 설명은 알약 줄 밖(올렸을 때) — 총괄 msg_6c7ae424412a 마
    nt,
  ] : [
    { key: "p1", label: "서류 전형 합격", test: (r) => !refOff(r) && r.result_1st === "합", tone: "ok" },
    { key: "pf", label: "최종 합격", test: (r) => !refOff(r) && r.result_final === "합", tone: "ok" },
    { key: "fail", label: "불합격", test: (r) => !refOff(r) && (r.result_1st === "불" || r.result_2nd === "불" || r.result_final === "불"), tone: "bad", title: "서류 전형·최종 합격 중 하나가 불(옮겨 온 자료의 2차 불 포함 — 그때 최종 칸은 잠김)" },
    // 홈 할 일 '지원·합격 · 합불 미입력'과 같은 판정(lib admission_sci passOpen, 주소 f=nr)
    { key: "nr", label: "결과 안 넣은 학생", test: (r) => !refOff(r) && passOpen(r, foTarget(r.target_school), true), tone: "warn", title: "지원학교가 있는데 최종 결과가 아직 없는 학생('발표 전' 포함)" },
    nt,
  ];
}

/** 반별 인원 한 줄(원본 대시보드 위 '전체 N명, A반 N명, …' 앞에 '2028학년도 전체 · 반별: ' 이름) — 숨긴 학생은 '끝낸 학생도 보기'를 켰을 때만, 학년도는 조건 줄 것 */
export function classLine(rows: Row[]): TemplateResult {
  const c = classCounts(rows.map((r) => ({ class_group: r.class_group ?? "", hidden: r.track_status !== "active" || r.student_status !== "active", school_year: r.school_year })),
    !L.withDone, L.year || "전체");
  // 칩(지원학교·학급·검색·한 학생 등, view.ts filtered)으로 좁히기 전 수(base) — 무엇을 센 수인지 앞에 붙여 칩 '전체'와 헷갈리지 않게(총괄 결정)
  const what = L.year ? `${L.year}학년도 전체 · 학급별` : "모든 학년도 · 학급별";
  return html`<p class="note fo-classes" aria-label="학급별 인원" style="margin:0 0 8px">${what}: ${c.text}</p>${L.view === "diag" ? html`<p class="note" data-testid="adm-score-note" style="margin:0 0 8px">생기부 점수: 160점 만점. 점수가 같으면 3학년 2학기 국어 · 사회, 3학년 1학기 국어 · 사회 성적 차례로 견줍니다. 성적이 없는 학기는 '미정'입니다.</p>` : nothing}`;
}

// ── [면접] 보기: 예상질문 칸(iqlist) + 공통과제 상태 · 학급 ─────────────────────────
export interface AsgRow { track_id: number; school_year: number; total: number; answered: number; generated: boolean }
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
/** 공통과제 두 칸(한 칸에 한 종류 — 총괄 msg_d037b7478786 마): part "n" = [공통과제 답] 글 '답 2/5'(그 학년도 과제가 없으면 '미생성') · part "go" = [공통과제 보기] [답 보기]만(없으면 '-') */
function asgCell(app: App, r: Row, part: "n" | "go"): TemplateResult {
  const a = asgOf(r);
  if (!a || (part === "go" && !a.generated)) return DASH;
  if (!a.generated) return html`<span class="note" title="그 학년도 공통과제가 아직 없습니다(면접 › 공통과제)">아직 없음</span>`;
  if (part === "n") return one(html`<span data-act="asg-count">답 ${a.answered}/${a.total}</span>`);
  return html`<a class="btn sm" data-act="asg-answers" href=${admHref(app.ws, r.student_id, "interview", String(r.track_id))} @click=${(e: Event) => { e.stopPropagation(); if (sameTab(e)) asgOpenFor(r.track_id); }}>답 보기</a>`;
}
/** 예상질문 칸에서 센터·수학/과학 담당을 빼고 학급·담당 1칸·공통과제를 더한다 */
export function foIqCols(app: App): Col<Row>[] {
  const base = iqCols(app).filter((c) => c.key !== "c" && c.key !== "m" && c.key !== "m2").map((c) => (c.key === "t" ? { ...c, value: (r: Row) => foTarget(r.target_school), cell: targetCell } : c));
  const at = base.findIndex((c) => c.key === "rec");
  return [...base.slice(0, at),
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "tn", label: "담당 선생님", value: (r) => r.teacher_name ?? "", cell: (r) => one(r.teacher_name || html`<span class="note">미정</span>`) },
    refBlank({ key: "asg", label: "공통과제 답", value: (r) => (asgOf(r)?.generated ? asgOf(r)!.answered : null), cell: (r) => asgCell(app, r, "n") }),
    refBlank({ key: "asgo", label: "공통과제 보기", act: true, value: (r) => (asgOf(r)?.generated ? 1 : 0), cell: (r) => asgCell(app, r, "go") }),
    ...base.slice(at)];
}
/** [면접] 빠른 거름 칩에 더하는 공통과제 칩(답을 쓴 학생) */
export const asgChip: QChip<Row> = { key: "asg", label: "공통과제 답 있음", test: (r) => !refOff(r) && (asgOf(r)?.answered ?? 0) > 0 };

