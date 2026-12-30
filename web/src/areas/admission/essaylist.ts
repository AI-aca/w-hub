// 입시 › 학생 목록 › [자소서] 표 보기(원본 과학고 사이트 대시보드의 자소서 칸: 자소서 상태·글자수 현황·선생님 수정·🔒·뷰어·편집). 6-9.
//   목록은 하나(6-8) — 같은 학생 줄에 자소서 칸만 바꿔 보인다. 자소서 칸 값은 admEssayList 를 따로 받아 등록 줄 번호로 붙인다.
//   글자수 현황 = 지원학교 문항 최신 글 글자 수 합 / 문항 제한 합(원본 psProgress, 6-2 계산 모듈을 서버가 씀). 제한이 없으면 '정보없음'.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { errMsg, ymdhm } from "../../shared/ui/ui";
import type { Col } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { label, type Row, shownIn } from "./state";
import { STATUS_CLS } from "./essayedit";
import { foTarget, isFo } from "./fowords";
import { KIND_KO, statusKo } from "./essayschools";
import { classCell, targetCell } from "./foreign_list";
import { refBlank } from "./work";
import type { QChip } from "../../shared/ui/qchips";
import { markOpen } from "./bigview";
import { admSchoolCell } from "../../shared/ui/adm_school";
import { SL, sliceSchool, sliceSchoolCell } from "./kindslice";
import { preferKind } from "./essaystate";

/** undecided = 작업공간 B 에서 지원학교 미정('지원학교 미정' 기본 문항으로 셈 — 최종 제출·AI·자소서 기반 예상질문은 막힘) */
/** 학교 하나의 자소서 상태·글자수 현황(항목 116 — 과학고·영재학교 둘 다 지원하면 학교마다 한 줄) */
export interface ESchool { kind: "sci" | "gifted" | "foreign"; name: string; status: string; progress: ERowL["progress"]; has_conf: boolean }
/** essay_status = 학생 한 명의 값(서버: 모든 학교가 최종제출이어야 '최종제출' — 숫자 칸이 이것으로 셈) · schools = 학교마다 */
export interface ERowL { track_id: number; essay_status: string; schools?: ESchool[]; locked: boolean; lock_note: string; target: string; progress: { written: number; limit: number; percent: number; width: number } | null; teacher_edits: number; last_at: string | null; has_conf: boolean; undecided?: boolean; review_wait?: boolean }
// ws·done = 부른(받는 중이거나 받은) 열쇠 · seq = 요청 번호(열쇠가 바뀌면 앞 요청을 기다리지 않고 부르고, 늦게 온 앞 응답은 버림 — 검수 Es150 과 같은 꼴)
export const EL = { ws: "", done: false, seen: -1, data: null as Map<number, ERowL> | null, loading: false, err: "", seq: 0 };

export async function loadEssayList(app: App, withDone: boolean): Promise<void> {
  const my = ++EL.seq;
  if (EL.ws !== app.ws || EL.done !== withDone) EL.data = null; // 다른 조건의 칸을 새 조건 아래 보이지 않게
  EL.ws = app.ws; EL.done = withDone; EL.loading = true;
  try {
    const r = await api<{ rows: ERowL[] }>("admEssayList", { include_done: withDone });
    if (my !== EL.seq) return;
    EL.data = new Map(r.rows.map((x) => [x.track_id, x])); EL.err = "";
  } catch (e) { if (my !== EL.seq) return; EL.err = errMsg(e); }
  EL.loading = false;
  app.redraw();
}
/** 참고용 학생(합격 사례 등 비교용)은 자소서 칸이 모두 '-'이고 숫자 칩에도 세지 않는다(원본 과학고 대시보드 — 문서 52 399줄, 항목 116 E8) */
const of = (r: Row) => (r.is_reference ? undefined : EL.data?.get(r.track_id));
/** 작업공간 A 영재학교 자소서·과학고 자소서 목록(항목 170): 그 구분 학교의 상태·글자수(학교 미정 등 그 학교가 없으면 학생 값) */
const sl = (x: ERowL): ESchool | undefined => (SL.kind ? x.schools?.find((s) => s.kind === SL.kind) : undefined);
const stOf = (x: ERowL): string => sl(x)?.status ?? x.essay_status;
/** 목록 끝 [첨삭] · [자소서 보기] 칸을 '-' 로 비우는 줄: 학생이 아직 한 글자도 안 쓴 줄(작성전) · 참고용 학생(볼 것 · 고칠 것이 없음 — 원장님 의견, 총괄 msg_26c80c9147f9).
 *  선생님이 먼저 써 넣는 길은 그대로: 줄을 누르면 편집창 */
const blank = (r: Row): boolean => { const x = of(r); return !x || stOf(x) === "작성전"; };
const dash = html``; // 해당 없는 칸은 빈칸(12-30)
const pgOf = (x: ERowL): ERowL => { const s = sl(x); return s ? { ...x, progress: s.progress, target: s.name } : x; };

/** 빠른 거름 칩(항목 117 — 통계 상자 대신, 같은 셈): 작성전 · 작성중 · 최종제출 · 첨삭 대기 · 선생님 잠금.
 *  첨삭 대기 = 서버 admEssayList 의 review_wait(최종제출 + 학생 마지막 저장 뒤 선생님 글·피드백·첨삭 없음) — 홈 할 일 '자소서 · 첨삭 대기'와 같은 판정(주소 f=rw) */
export const essayChips = (): QChip<Row>[] => [
  ...(["작성전", "작성중", "최종제출"] as const).map((s) => ({ key: s, label: statusKo(s), test: (r: Row) => !r.is_reference && (of(r) ? stOf(of(r)!) : "작성전") === s })),
  { key: "rw", label: "첨삭 대기", test: (r: Row) => !!of(r)?.review_wait, title: "최종 제출하고 학생이 마지막으로 저장한 다음 선생님 문장 표시·의견이 없는 학생(최종 결과가 정해진 학생은 뺌)" },
  { key: "lock", label: "학생이 못 고침", test: (r: Row) => !!of(r)?.locked },
];

/** 자소서 일을 보이는 칸(학생 정보 칸이 아닌 것) */
const WORK_COLS = new Set(["st", "pr", "pg", "te", "la", "todo", "go"]);
/** viewHref = [보기]를 목록 위 큰 창(bigview.ts)으로 열 주소(작업공간 A 목록, 항목 117). 없으면 뷰어 화면으로 */
export function essayCols(app: App, viewHref?: (r: Row) => string): Col<Row>[] {
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "-";
  // 작업공간 B(외고·국제고, 7단계): 센터 칸 없음(센터 1곳) · 학급 칸 · 지원학교 미정은 빨간 '미지정'(자소서는 '지원학교 미정' 기본 문항으로 씀)
  const fo = isFo(app.ws);
  const cols: Col<Row>[] = [
    { key: "n", label: "학생 이름", value: (r) => label(r), cell: (r) => html`<b>${shownIn(r, { school: r.school_name, center: fo ? undefined : cn(r.center_id) })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}` },
    ...(fo ? [{ key: "cg", label: "학급", value: (r: Row) => r.class_group || "~", cell: classCell }] : []),
    // 센터는 학생 이름 바로 뒤(사이트 전체 기준 — 총괄 msg_880f9b7b7a47, 실제 차례는 view.ts lean())
    ...(fo ? [] : [{ key: "c", label: "센터", center: true, value: (r: Row) => cn(r.center_id) }]),
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true },
    fo ? { key: "t", label: "지원학교", value: (r) => foTarget(r.target_school), cell: targetCell }
      // 작업공간 A 학교 구분 목록: 그 구분의 지원학교 하나(학교 미정이면 '학교 미정' — 두 목록 모두에 나옴)
      : SL.kind ? { key: "t", label: "지원학교", value: (r) => sliceSchool(r), cell: sliceSchoolCell }
      // 작업공간 A: 과학고 지원학교 + 영재학교 지원학교(항목 116 — 영재학교만 지원해도 자소서를 쓴다). 둘 다 없으면 미정
      : { key: "t", label: "지원학교", value: (r) => [r.target_school, r.gifted_school].filter(Boolean).join(" "),
        cell: (r) => admSchoolCell(r.target_school, r.gifted_school) }, // 규칙은 shared/ui/adm_school.ts 한 곳(점수 근거·면접 목록·학생 화면과 같음)
    { key: "st", label: "자소서 상태", value: (r) => ({ 작성전: 0, 작성중: 1, 최종제출: 2 } as Record<string, number>)[of(r) ? stOf(of(r)!) : ""] ?? null,
      // 선생님 잠금 = 상태 칩 뒤 '잠금' 칩(그림 글자 없이 · 학생 칸은 이름만, 항목 170)
      cell: (r) => (!of(r) ? dash : html`${SL.kind ? html`<span class=${STATUS_CLS[stOf(of(r)!)] ?? "chip"}>${statusKo(stOf(of(r)!))}</span>` : perSchool(of(r)!, (s) => html`<span class=${STATUS_CLS[s.status] ?? "chip"}>${statusKo(s.status)}</span>`,
        html`<span class=${STATUS_CLS[of(r)!.essay_status] ?? "chip"}>${statusKo(of(r)!.essay_status)}</span>`)}${of(r)!.locked ? html` <span class="chip warn" title=${of(r)!.lock_note || "학생이 못 고치게 해 두었습니다"}>학생이 못 고침</span>` : nothing}`) },
    { key: "pr", label: "쓴 비율", value: (r) => (of(r) ? pgOf(of(r)!).progress?.percent ?? null : null), cell: (r) => (!of(r) ? ratio(undefined) : SL.kind ? ratio(pgOf(of(r)!)) : perSchool(of(r)!, (s) => ratio({ ...of(r)!, progress: s.progress, target: s.name }), ratio(of(r)))) },
    { key: "pg", label: "쓴 글자 수(모든 문항)", value: (r) => (of(r) ? pgOf(of(r)!).progress?.written ?? null : null), cell: (r) => (!of(r) ? progress(undefined) : SL.kind ? progress(pgOf(of(r)!)) : perSchool(of(r)!, (s) => progress({ ...of(r)!, progress: s.progress, target: s.name }), progress(of(r)))) },
    { key: "te", label: "선생님이 고친 횟수", num: true, value: (r) => of(r)?.teacher_edits || null, cell: (r) => (of(r)?.teacher_edits ? `${of(r)!.teacher_edits}회` : dash) },
    { key: "la", label: "마지막 저장", value: (r) => of(r)?.last_at ?? "", cell: (r) => (of(r)?.last_at ? html`<span class="note" style="white-space:nowrap">${ymdhm(of(r)!.last_at)}</span>` : dash) },
    // 하는 일 칸 먼저 · 보는 일 칸 뒤(생기부 목록과 같은 차례): [첨삭] = 단추 [첨삭하기](입력 이상) · [자소서 보기] = 글 링크 '보기'(원장님 의견, 총괄 msg_26c80c9147f9)
    { key: "todo", label: "첨삭", act: true, value: () => "", cell: (r) => (blank(r) || !can(app, "admission", "editor") ? dash
      : html`<a class="btn sm" data-act="essay-review" href=${admHref(app.ws, r.student_id, "essay", String(r.track_id))} @click=${(e: Event) => { e.stopPropagation(); preferKind(r.track_id, SL.kind); }}>첨삭하기</a>`) },
    { key: "go", label: "보기", act: true, value: () => "", cell: (r) => (blank(r) ? dash : viewHref
      ? html`<a class="lnk" data-act="essay-view" href=${viewHref(r)} @click=${(e: Event) => { e.stopPropagation(); preferKind(r.track_id, SL.kind); markOpen(); }}>보기</a>`
      : html`<a class="lnk" data-act="essay-view" href=${admHref(app.ws, r.student_id, "essay", String(r.track_id), "view")} @click=${(e: Event) => { e.stopPropagation(); preferKind(r.track_id, SL.kind); }}>보기</a>`) },
  ];
  return cols.map((c) => (WORK_COLS.has(c.key) ? refBlank(c) : c)); // 참고용 학생의 '-' 에는 까닭도
}

/** 학교가 둘이면 학교마다 한 줄('과학고'·'영재' 표시 — 지원학교 칸과 같은 차례), 하나면 지금처럼 한 칸 */
function perSchool(x: ERowL, one: (s: ESchool) => TemplateResult, single: TemplateResult): TemplateResult {
  if (!x.schools || x.schools.length < 2) return single;
  return html`<div class="ps-per">${x.schools.map((s) => html`<div><span class="note">${s.kind === "gifted" ? "영재" : KIND_KO[s.kind]}</span> ${one(s)}</div>`)}</div>`;
}

/** [쓴 비율] 칸: 막대와 % (글자 수는 옆 칸 — 한 칸에 한 가지, 12-30) */
function ratio(x: ERowL | undefined): TemplateResult {
  const p = x?.progress;
  if (!p) return dash;
  return html`<span style="white-space:nowrap"><span class="ps-bar"><i style=${`width:${p.width}%`} class=${p.percent >= 100 ? "full" : ""}></i></span> <span class="note">${p.percent}%</span></span>`;
}
function progress(x: ERowL | undefined): TemplateResult {
  if (!x) return dash;
  // 둘러보기(12-17): '정보없음'은 무엇이 없는지 몰랐다 — 지원학교가 없으면 빈칸(옆 지원학교 칸이 '미정'), 문항에 글자 수 제한이 없으면 '제한 없음'
  if (!x.progress) return x.target ? html`<span class="note" title="지원학교 문항에 글자 수 제한이 없습니다">제한 없음</span>` : dash;
  const p = x.progress;
  return html`<span class="note" style="white-space:nowrap">${p.written.toLocaleString()} / ${p.limit.toLocaleString()}자</span>`;
}

