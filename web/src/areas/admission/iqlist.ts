// 입시 › 학생 목록 › [예상질문] 표 보기(원본 과학고 사이트 '면접 연습' 칸: 생기부 기반 연습 · 자소서 기반 연습 = '미생성' / '답변 확인'). 6-10.
//   목록은 하나(6-8) — 같은 학생 줄에 예상질문 칸만 바꿔 보인다. 칸 값은 admIqList 를 따로 받아 등록 줄 번호로 붙인다.
//   원본의 목록 [생성] 단추는 학생 한 명 › 예상질문 탭으로 옮겼다(덮어쓰기·요금 확인을 한 곳에서 — 52번 4-10).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { centersOf } from "../../shell/app";
import { label, type Row, sch } from "./state";
import { BASIS_KO, type IqBasis, type IqKind, openKind, sameTab } from "./iqstate";
import type { QChip } from "../../shared/ui/qchips";
import { can } from "../../shell/app";
import { admSchoolCell, admSchoolText } from "../../shared/ui/adm_school";
import { SL, sliceSchool, sliceSchoolCell } from "./kindslice";

/** 묶음 열쇠(서버 admIqList): 'ps' · 'record'(작업공간 A 과학고용 · 작업공간 B) · 'record_gifted'(작업공간 A 영재학교용, 항목 116 (나)) */
interface IqRowL { track_id: number; sets: Partial<Record<string, { count: number; at: string }>> | null; answered: Partial<Record<string, number>> | null; running: string[] | null; review_wait?: boolean }
// ws·done = 부른 열쇠 · seq = 요청 번호(자소서 칸 essaylist EL 과 같은 꼴 — 검수 Es150)
export const IL = { ws: "", done: false, seen: -1, data: null as Map<number, IqRowL> | null, loading: false, err: "", seq: 0 };

export async function loadIqList(app: App, withDone: boolean): Promise<void> {
  const my = ++IL.seq;
  if (IL.ws !== app.ws || IL.done !== withDone) IL.data = null;
  IL.ws = app.ws; IL.done = withDone; IL.loading = true;
  try {
    const r = await api<{ rows: IqRowL[] }>("admIqList", { include_done: withDone });
    if (my !== IL.seq) return;
    IL.data = new Map(r.rows.map((x) => [x.track_id, x])); IL.err = "";
  } catch (e) { if (my !== IL.seq) return; IL.err = errMsg(e); }
  IL.loading = false;
  app.redraw();
}
const of = (r: Row) => IL.data?.get(r.track_id);
/** 그 종류의 묶음 열쇠들(영재학교용 먼저). 자소서 기반 'ps_gifted' = 두 학교 학생의 영재학교 자소서 묶음(항목 116) */
const keysOf = (k: IqKind): { key: string; b: IqBasis }[] => [{ key: `${k}_gifted`, b: "gifted" }, { key: k, b: "" }];
/** 영재학교·과학고 자소서를 둘 다 쓰는 학생(작업공간 A) — 자소서 기반이 학교마다 나뉨 */
const twoSchools = (app: App, r: Row): boolean => app.ws !== "yonsei" && !!r.gifted_school.trim() && !!r.target_school && r.gifted_school.trim() !== r.target_school;
const has = (r: Row, k: IqKind) => keysOf(k).some((x) => !!of(r)?.sets?.[x.key]);
const countOf = (r: Row, k: IqKind) => keysOf(k).reduce((n, x) => n + (of(r)?.sets?.[x.key]?.count ?? 0), 0);

/** 작업공간 A 면접 목록(항목 170 — 왼쪽 종류 SL.iq × 위 탭 학교 SL.kind)의 묶음 열쇠·기준.
 *  생기부 기반 = 영재학교 탭 record_gifted(2-2까지) · 과학고 탭 record(3-1까지). 자소서 기반 = 학교가 나뉜 학생만 영재학교 탭 ps_gifted, 그 밖은 ps(기준 없음) */
function sliceKey(r: Row): { key: string; b: IqBasis | null } {
  const g = SL.kind === "gifted";
  if (SL.iq === "record") return { key: g ? "record_gifted" : "record", b: g ? "gifted" : "" };
  const split = (!!r.gifted_school.trim() && !!r.target_school && r.gifted_school.trim() !== r.target_school) || !!of(r)?.sets?.ps_gifted;
  return split ? { key: g ? "ps_gifted" : "ps", b: g ? "gifted" : "" } : { key: "ps", b: null };
}
const sliceSet = (r: Row) => of(r)?.sets?.[sliceKey(r).key];
/** 목록 줄을 누르면 그 학생 면접 화면을 지금 목록의 종류·학교로 연다(작업공간 A) */
export function openSlice(r: Row): void {
  if (SL.iq) openKind(r.track_id, SL.iq, sliceKey(r).b);
}
/** 작업공간 A 면접 목록의 한 칸: 그 묶음 하나(답변 확인 · 문항 수 · 답 수, 없으면 미생성 [만들기]) */
/** part = "s" 상태 칸(문항 수 · 답 수 / 미생성 / 만드는 중) · "a" 할 일 칸(단추 하나 — 상태 글과 단추를 한 칸에 두면 칸 정렬이 어긋남, PR 315 판) */
function sliceCell(app: App, r: Row, part: "s" | "a"): TemplateResult {
  if (!IL.data) return html`<span class="note">${IL.err ? "?" : "…"}</span>`;
  const x = of(r), { key } = sliceKey(r), set = x?.sets?.[key], run = !!x?.running?.includes(`iq_${key}`);
  if (part === "s") return run ? html`<span class="chip info">만드는 중</span>` : set ? html`${set.count}문항 · 답 ${x?.answered?.[key] ?? 0}` : html`<span class="note">미생성</span>`;
  const go = admHref(app.ws, r.student_id, "interview", String(r.track_id));
  const open = (e: Event) => { e.stopPropagation(); if (sameTab(e)) openSlice(r); };
  return set ? html`<a class="btn sm" href=${go} @click=${open}>답변 확인</a>`
    : !run && can(app, "admission", "admin") ? html`<a class="btn sm" href=${go} @click=${open}>만들기</a>` : html``;
}

function cell(app: App, r: Row, k: IqKind): TemplateResult {
  // 칸 자료를 받기 전·받지 못했을 때 모든 줄이 '미생성 [만들기]'로 보이지 않게(#161)
  if (!IL.data) return html`<span class="note">${IL.err ? "?" : "…"}</span>`;
  const x = of(r), run = keysOf(k).some((y) => x?.running?.includes(`iq_${y.key}`));
  const go = admHref(app.ws, r.student_id, "interview", String(r.track_id));
  // 작업공간 A 생기부 기반 · 두 학교 학생의 자소서 기반: 기준(영재학교용·과학고용)마다 한 줄 — 둘 다 있으면 두 줄(한 번에 한 묶음씩 연다)
  const split = app.ws !== "yonsei" && (k === "record" || twoSchools(app, r) || !!x?.sets?.ps_gifted);
  const sets = keysOf(k).filter((y) => !!x?.sets?.[y.key]);
  return html`<span style="display:inline-flex;flex-direction:column;gap:4px;align-items:flex-start;white-space:nowrap">
    ${sets.length ? sets.map((y) => html`<span style="display:inline-flex;gap:4px;align-items:center">
      <a class="btn sm" href=${go} @click=${(e: Event) => { e.stopPropagation(); if (sameTab(e)) openKind(r.track_id, k, split ? y.b : null); }}>답변 확인</a>
      <span class="note">${split ? `${BASIS_KO[y.b]} ` : ""}${x!.sets![y.key]!.count}문항 · 답 ${x?.answered?.[y.key] ?? 0}</span></span>`)
      // 미생성: [만들기](항목 117 — 줄에서 바로. 만들기·덮어쓰기·요금 확인은 그 학생 면접 화면 한 곳이라 그 화면의 이 종류를 연다)
      : html`<span style="display:inline-flex;gap:4px;align-items:center"><span class="note">미생성</span>${!run && app.ws !== "yonsei" && can(app, "admission", "admin")
        ? html`<a class="btn sm" href=${go} @click=${(e: Event) => { e.stopPropagation(); if (sameTab(e)) openKind(r.track_id, k, null); }}>만들기</a>` : nothing}</span>`}
    ${run ? html`<span class="chip info">만드는 중</span>` : nothing}</span>`;
}

export function iqCols(app: App): Col<Row>[] {
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "—";
  return [
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    // 작업공간 B(외고·국제고)는 센터 1곳 — 센터 칸 없음(학급·담당·공통과제 칸은 foreign_list.ts foIqCols 가 더함)
    ...(app.ws === "yonsei" ? [] : [{ key: "c", label: "센터", center: true, value: (r: Row) => cn(r.center_id) }]),
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => html`<b>${label(r)}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}` },
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name) },
    // 작업공간 A: 영재학교만 지원한 학생도 '영재 ○○'(항목 116 — 자소서 목록과 같은 규칙, shared/ui/adm_school.ts). 작업공간 B 는 지원학교 하나
    SL.iq ? { key: "t", label: "지원학교", value: (r: Row) => sliceSchool(r), cell: sliceSchoolCell } : { key: "t", label: "지원학교", value: (r) => (app.ws === "yonsei" ? r.target_school || "" : admSchoolText(r.target_school, r.gifted_school)),
      cell: (r) => (app.ws === "yonsei" ? r.target_school || html`<span class="note">미정</span>` : admSchoolCell(r.target_school, r.gifted_school)) },
    { key: "m", label: "수학/과학 담당", value: (r) => `${r.math_teacher}/${r.science_teacher}`, cell: (r) => html`<span class="note">${r.math_teacher || "-"} / ${r.science_teacher || "-"}</span>` },
    // 작업공간 A(항목 170): 왼쪽에서 고른 종류 · 위 탭 학교의 묶음 한 칸. 작업공간 B 는 두 종류 칸 그대로
    ...(SL.iq ? [{ key: "q", label: `${BASIS_KO[SL.kind === "gifted" ? "gifted" : ""]} 질문`, value: (r: Row) => sliceSet(r)?.count ?? -1, cell: (r: Row) => sliceCell(app, r, "s") },
      { key: "qa", label: "할 일", act: true, value: () => "", cell: (r: Row) => sliceCell(app, r, "a") }] : [
      { key: "rec", label: "생기부 기반 연습", value: (r: Row) => (has(r, "record") ? countOf(r, "record") : -1), cell: (r: Row) => cell(app, r, "record") },
      { key: "ps", label: "자소서 기반 연습", value: (r: Row) => (has(r, "ps") ? countOf(r, "ps") : -1), cell: (r: Row) => cell(app, r, "ps") }]),
  ];
}

/** 빠른 거름 칩(항목 117 — 통계 상자 대신): 미생성(둘 다 없음) · 생성됨(하나라도) · 답변 있음 · 답 확인 대기.
 *  답 확인 대기 = 서버 admIqList 의 review_wait(답 있음 + 마지막 답 뒤 선생님 첨삭 없음) — 홈 할 일 '면접 · 답 확인 대기'와 같은 판정(주소 f=rw) */
export const iqChips = (): QChip<Row>[] => (SL.iq ? [
  // 작업공간 A(항목 170): 지금 칸(종류·학교)의 묶음 하나로 센다. 답 확인 대기는 서버가 학생 단위로만 알려 줌(그 학생의 어느 묶음이든)
  { key: "none", label: "미생성", test: (r) => !sliceSet(r) },
  { key: "made", label: "생성됨", test: (r) => !!sliceSet(r) },
  { key: "ans", label: "답변 있음", test: (r) => (of(r)?.answered?.[sliceKey(r).key] ?? 0) > 0 },
  { key: "rw", label: "답 확인 대기", test: (r) => !!of(r)?.review_wait, title: "학생이 마지막으로 답한 뒤 선생님 첨삭이 없는 학생(이 학교·종류만이 아니라 그 학생의 모든 답 기준)" },
] : [
  { key: "none", label: "미생성", test: (r) => !has(r, "record") && !has(r, "ps") },
  { key: "made", label: "생성됨", test: (r) => has(r, "record") || has(r, "ps") },
  { key: "ans", label: "답변 있음", test: (r) => Object.values(of(r)?.answered ?? {}).some((n) => (n ?? 0) > 0) },
  { key: "rw", label: "답 확인 대기", test: (r) => !!of(r)?.review_wait, title: "학생이 마지막으로 답한 뒤 선생님 첨삭이 없는 학생" },
]);

