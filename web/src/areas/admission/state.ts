// 입시(영역 admission) › 생기부 진단 — 화면 상태와 서버 응답 모양. 6-3.
// 계산(채점·관문·구간)은 모두 서버가 하고, 화면은 받은 값만 그린다(학생 목록 통계·필터·정렬은 받은 줄을 세고 거르기만).
import { api } from "../../shared/core/api";
import { errMsg, toast } from "../../shared/ui/ui";
import type { TableState } from "../../shared/ui/table";
import { stillHere } from "../../shared/core/sturoute";
import { parseRoute } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import type { AiBlock } from "./ailock";

export type Stage = "A" | "B" | "C" | "ALL";
export type Gate = "pass" | "warn" | "fail" | "blank" | "";
/** 원본 화면 말(생기부분석 index.html 의 STAGE·TERM_UP·GATE_LABEL) */
//   ALL = 3학년 1학기까지(생기부 전체) — 옛 과학고 사이트처럼 한 번에 채점(항목 116 고칠 것 3, 작업공간 A 도 고름)
export const STAGE_KO: Record<Stage, string> = { A: "중1 2학기까지", B: "중2 1학기까지", C: "중2 2학기까지", ALL: "중3 1학기까지(생기부 전체)" };
/** 화면에 쓰는 짧은 이름. '1-2까지'는 1~2학년으로도 읽혀 바꿨다 */
export const TERM_UP: Record<Stage, string> = { A: "중1 2학기까지", B: "중2 1학기까지", C: "중2 2학기까지", ALL: "중3 1학기까지" };
/** 진단 결과표(종이 · 원본 글자 대조)만 쓰는 이름 — 학부모에게 나가는 글은 원장님이 정하신 뒤 바꾼다 */
export const TERM_PAPER: Record<Stage, string> = { A: "1-2까지", B: "2-1까지", C: "2-2까지", ALL: "3-1까지" };
export const GATE_KO: Record<Exclude<Gate, "">, string> = { pass: "지금 가능", warn: "아슬아슬", fail: "어려움", blank: "성적 없음" };
/** 결과표 · 결과 요약 첫 상자의 큰 글(저장된 값 pass · warn · fail 은 그대로 — 보이는 글만, 원장님 12-29) */
export const GATE_HEAD = { pass: "지금 가능", warn: "아슬아슬 (B 2개)", fail: "어려움", blank: "성적 없음" } as const;
export const GATE_CLS: Record<Exclude<Gate, "">, string> = { pass: "chip ok", warn: "chip warn", fail: "chip bad", blank: "chip warn" };
/** 반영할 성적이 한 과목도 없는 관문은 통과가 아니라 '성적 없음'(원본과 일부러 다름, 대조표 52 의 12-3). 서버 글과 같은 말 */
export const gateOf = (g: { status: Exclude<Gate, "">; counted: number }): Exclude<Gate, ""> => (g.status === "pass" && !g.counted ? "blank" : g.status);
export const GATE_BLANK = "반영할 과목 성취도를 찾지 못해 내신으로 지원할 수 있는지 판단하지 않았습니다. 생기부에 성적이 있는지 확인해 주세요.";

export interface Last { id: number; stage: Stage; total: number | null; gate: Gate; created_at: string; engine: string; owner_ask?: boolean;
  /** 성적이 없는 학기를 채워 셈한 점수(목록 '빠진 학기' 칸): 어느 학기 · 성적이 하나도 없음 · 옮겨 온 채점이라 학기는 모름 */ no_terms?: string[]; no_grade?: boolean; miss?: boolean }
export interface Row {
  track_id: number; student_id: string; name: string; name_no: number; same_tag?: string; center_id: number | null; school_name: string;
  school_year: number; track_status: "active" | "done"; student_status: string; files: number; last: Last | null;
  /** 작업공간 B: [진단하기]가 고를 파일의 읽은 글이 진단 최소(100자)보다 짧음 — 단추 대신 까닭 */
  short_text?: boolean;
  /** 끝나지 않은 작업: running = 진단 중, queued = 다음 단계 대기(창이 닫혀 쉬는 중 — 학생 화면을 열면 이어짐) */
  job: "queued" | "running" | null;
  /** 과학고 쪽 입시 칸(6-8): ver = 입시 칸 번호(처음 = 0), track_ver = 등록 줄 번호. 합불 '' = 아직 안 정함(화면은 '대기')
   *  target_school·result_* = 과학고, gifted_* = 영재학교(0017, 원장님 12-08 — 같은 해에 둘 다 볼 수 있음) */
  track_ver: number; ver: number; is_reference: boolean; math_teacher: string; science_teacher: string; target_school: string;
  result_1st: string; result_2nd: string; result_final: string;
  gifted_school: string; gifted_1st: string; gifted_2nd: string; gifted_final: string;
  /** 작업공간 B(외고·국제고, 7단계)만: 학급(''=미정)·담당 1칸·160점 동점자 글자(8칸)·🚨 */
  class_group?: string; teacher_name?: string; tb_string?: string; alert?: boolean;
  /** 작업공간 A만: 입시 관리 표시(0025 · 항목 116). false = 생기부 진단만([자소서]·[면접]·합격·링크에서 빠짐) */
  work_manage?: boolean;
  /** 생기부 목록에서만 숨김(0030 · 항목 116 71번): 생기부 목록·일괄 올리기에서만 빠짐(자소서·면접·지원·합격 목록과 학생 링크는 그대로) */
  diag_hidden?: boolean;
}
/** 입시 관리 자료 개수(끌 때 확인 글 — 서버 lib/admission_work.ts workCounts) */
export interface WorkCounts { essays: number; interviews: number; answers: number; targets: number; results: number; link: boolean }
/** 학생 한 명의 입시 등록 줄. 작업공간 A 는 입시 관리 표시·입시 칸 번호(ver)도 온다 */
export interface Reg { id: number; school_year: number; status: "active" | "done"; work_manage?: boolean; ver?: number; diag_hidden?: boolean; is_reference?: boolean }
/** 생기부 AI 작업 판정(서버 recordReady): parse = PDF 읽기(올리기 포함) · diag = 글자가 있는 파일의 진단(B: 자동 채점). 옛 서버는 없음 */
export interface RecordReady { parse: AiBlock | null; diag: AiBlock | null }
export interface ListResp { rows: Row[]; years: { school_year: number; active: number; all: number }[]; target: number; ai: boolean; schools: string[]; ready?: RecordReady }
/** 이름 · 학교 확인(서버 lib/admission_owner.ts): ask = 확인 필요(진단 · 예상질문에 쓰지 않음) · yes = 선생님이 맞다고 함. 옛 서버는 칸이 없음 */
export interface OwnerInfo { check?: "" | "ok" | "ask" | "yes"; check_why?: string; read_name?: string; src_name?: string; check_by?: string; check_at?: string | null }
export interface FileRow extends OwnerInfo { id: number; stage: Stage; file_name: string; file_size: number; uploaded_at: string; has_file: boolean; has_text: boolean; parsed_at: string | null; by_name: string; diagnosed: number;
  /** 작업공간 B: 읽은 글이 진단 최소(100자)보다 짧음 — [진단] 대신 까닭(서버 막이는 그대로) */ short_text?: boolean }
export interface DiagRow { id: number; stage: Stage; total: number | null; gate: Gate; created_at: string; engine: string; record_file_id: number | null; has_advice: boolean; by_name: string; missing_terms?: boolean; owner_ask?: boolean;
  /** 고른 반영 학기인데 생기부에 수학·과학 성적이 없는 학기(그 학기는 만점으로 셈) */ no_terms?: string[] }
/** 빠진 학기 이름: "2-1" = 둘 다 없음, "2-1 과학" = 한 과목만 없음(서버 missingTermsOf) */
export const noTermList = (ts: string[]): string => ts.map((t) => (/[가-힣]/.test(t) ? t : `${t} 수학·과학`)).join(" · ");

/** 성적이 빠진 학기 알림 글(진단 이력 · 결과 요약 · 점수 근거가 같은 말) */
export const noTermText = (ts: string[]): string => `${noTermList(ts)} 성적이 생기부에 없어 그 학기를 만점으로 본 점수입니다. 그 학기까지 적힌 생기부인지 확인하고, 아니면 반영 학기를 낮추거나 새 생기부를 올려 다시 진단하세요.`;
export interface StudentResp {
  student: { id: string; name: string; name_no: number; same_tag?: string; center_id: number | null; school_name: string; memo: string; status: string };
  regs: Reg[]; work?: Record<number, WorkCounts>;
  files: FileRow[]; diagnoses: DiagRow[]; hidden: number; job_id: string | null; target: number; ai: boolean; ready?: RecordReady;
}
export interface Job { id: string; kind: string; status: "queued" | "running" | "done" | "failed" | "stopped"; step: number; steps: number; message: string; error: string | null; result: Record<string, unknown> | null; created_at: string; started_at: string | null; finished_at: string | null; now: string }
export interface Diag {
  id: number; record_file_id: number | null; engine: string; stage: Stage; stage_label: string; total: number | null; created_at: string; has_advice: boolean; summary: string; no_terms?: string[]; owner_ask?: boolean;
  scores: { currentTotal?: number; bestCaseTotal?: number; targetScore?: number; gapToTarget?: number; reachableTarget?: boolean; currentBand?: string; bestCaseBand?: string; areaCurrent?: number[]; areaMax?: number[] };
  gate: { status: Exclude<Gate, "">; message: string; counted: number; bCount: number; cCount: number; mathSciB: string[]; belowA: string[]; reasons: string[] } | null;
}

/** 학년도 고르기 값: '' = 관리 중 전체, '2028' 같은 입시 학년도 */
export const L = {
  /** seq = 요청 번호(늦게 온 앞 요청 — 다른 작업공간·끝낸 학생 보기 전 — 응답은 버림, 검수 Es150 과 같은 꼴) */
  ws: "", data: null as ListResp | null, loading: false, err: "", withDone: false, seq: 0,
  /** sum = 목록 조건 줄의 고른 값 한 줄(cond 가 그릴 때 적음 — 학생 화면 왼쪽 명단 위 한 줄) */
  sum: "", year: "", center: "", q: "", gate: "", stage: "", tbl: { sort: "", desc: false } as TableState,
  /** 6-8: 지원학교 거르기('' = 전체, '-' = 미정) · 표 보기(diag = 생기부 진단, sci = 합격·링크 — 원본 과학고 대시보드 칸, essay = 자소서 6-9, iq = 예상질문 6-10) */
  school: "", view: "diag" as "diag" | "sci" | "essay" | "iq",
  /** 합격·링크 보기의 학교 구분(영재학교 | 과학고): 같은 자리의 지원학교·1차·2차·최종이 이 구분의 것으로 바뀐다(칸을 여섯 개 늘어놓지 않음, 원장님 12-08) */
  kind: "sci" as "gifted" | "sci",
  /** 학교 구분 탭을 정했는지(처음 열 때 한 번 저절로 · 사람이 고름). 처음은 영재학교 탭(영재학교 학생이 없으면 과학고 — 원장님 12-22 11번, scilist.ts autoSciKind) */
  kindSet: false,
  /** 작업공간 B 학급 거르기('' = 전체, '-' = 미정, 'A반' …) */
  cls: "",
  /** 작업공간 A 구분 거르기(생기부 목록 조건 줄, 0025 · 항목 116): '' = 전체 · manage = 입시 관리 · record = 생기부 진단만 */
  work: "" as "" | "manage" | "record",
  /** 항목 117 목록 틀: chip = 켜진 빠른 거름 칩('' = 전체, 주소 ?f=) · more = '거름 더 보기' 펼침 · v = 목록 위 큰 창 주소 값(?v=, bigview.ts) */
  chip: "", more: false, v: "",
  /** 학생 한 명만(주소 ?s=학생 번호): 학생 화면 '지원·합격에서 넣기'·홈 할 일 '최종 합불 미입력 › 입력'이 그 학생 줄만 보이는 합격·링크 목록으로 연다(찾기 시험 A35) */
  sid: "",
};
export const D = {
  id: "", data: null as StudentResp | null, err: "", diag: 0, diagData: null as Diag | null, diagErr: "",
  /** 보던 진단이 그사이 숨겨지거나 삭제됨(다른 분): 첫 진단으로 넘기지 않고 결과 요약 자리에 알린다(할 일 목록 143번) */
  gone: null as { id: number; at: string } | null,
  job: null as Job | null, jobStop: null as (() => void) | null,
  up: { open: false, stage: "" as Stage | "", file: null as File | null, busy: "", err: "" },
};

// 앞 요청이 아직이어도 새로 부른다(조건이 바뀌었거나 저장 뒤 새로 고침) — 가장 나중 요청의 응답만 넣는다
export async function loadList(app: App): Promise<void> {
  // 저장 답을 기다리는 사이 작업공간을 옮김: 지금 부르면 옮긴 작업공간의 학생이 앞 작업공간 자리에 실린다(틀299). 비워 두면 돌아올 때 새로 받는다
  if (L.ws && L.ws !== app.ws) { L.data = null; return; }
  const my = ++L.seq;
  L.loading = true;
  try {
    const d = await api<ListResp>("admList", { include_done: L.withDone });
    if (my !== L.seq) return;
    L.data = d; L.err = "";
  } catch (e) { if (my !== L.seq) return; L.err = errMsg(e); }
  L.loading = false;
  app.redraw();
}

/** 답을 기다리는 사이에도 같은 학생(· 같은 화면)을 보고 있는지 — 늦은 답으로 창을 열기 전에 본다: const here = stayed(); … await …; if (!here()) return; */
export function stayed(): () => boolean {
  const k = () => { const r = parseRoute(); return [r.ws, r.menu, r.parts[0]].join("/"); }, was = k();
  return () => k() === was;
}

/** 목록 표에 지금 보이는 줄의 등록 번호(view.ts 가 넣는다 — 조건 · 빠른 거름까지) */
export const SHOWN = { ids: (): number[] => [] };
export const GONE = "저장했습니다. 지금 고른 조건에서는 보이지 않습니다.";
/** 줄 하나를 저장한 뒤 목록을 새로 받는다. 그 줄이 고른 조건에서 벗어났거나 그사이 다른 분이 입시를 끝내 빠졌으면 그렇다고 알린다(말없이 사라진 것으로 보이지 않게, 틀316).
 *  was = 고치기 창을 열 때 보이던 줄인지: 저장하는 사이 더 고쳐 두 번 저장하면 줄은 첫 저장 때 이미 빠져 있다 */
export async function reloadAfter(app: App, trackId: number, was: boolean): Promise<void> {
  const here = stayed();
  L.data = null; await loadList(app);
  const d = L.data as ListResp | null;
  if (was && here() && d && !SHOWN.ids().includes(trackId)) toast(GONE, "ok", { away: true });
}

/** 학생 한 명 화면을 연다(다른 학생이면 상태를 비우고 새로 받음) — 생기부 진단·점수 근거·자소서·면접 탭이 같이 씀(탭 줄·머리의 입시 관리 표시가 이 값을 봄) */
const SEEN = newSeen();
export function openStudent(app: App, id: string): void {
  const back = cameBack(SEEN);
  // 같은 학생으로 돌아옴: 보이던 것은 둔 채 뒤에서 새로 받는다(그사이 다른 화면 · 다른 분이 올린 생기부 · 진단 결과)
  if (D.id === id) { if (back && D.data) void loadStudent(app, id, true); return; }
  D.jobStop?.(); Object.assign(D, { id, data: null, err: "", diag: 0, diagData: null, job: null, jobStop: null, up: { open: false, stage: "", file: null, busy: "", err: "" } });
  void loadStudent(app, id);
}

// 늦게 온 앞 학생 응답은 버린다(검수 Es150 — 예전에는 앞 학생 자료·오류가 지금 학생 화면을 덮어 '불러오는 중'에 머물 수 있었음)
// again = 돌아와서 뒤에서 다시 받기: 못 받아도 보이던 자료를 오류 화면으로 바꾸지 않는다(못 받은 것은 본문 위 실패 띠가 알림)
/** 학생 자료를 부른 차례 · 화면에 쓴 답의 차례: 먼저 부른 답이 늦게 와서 뒤에 부른 답(저장 뒤의 값)을 덮지 않게 */
let askNo = 0, usedNo = 0;
export async function loadStudent(app: App, id: string, again = false): Promise<void> {
  D.id = id;
  const my = ++askNo;
  try {
    const d = await api<StudentResp>("admStudent", { student_id: id });
    // 지금 연 학생(D.id)·받은 학생(d.student.id)·지금 주소의 학생이 모두 같을 때만 쓴다(늦게 온 앞 학생 응답은 버림)
    if (D.id !== id || d.student.id !== id) return;
    if (!stillHere(id)) { D.id = ""; return; } // 주소가 다른 학생으로 옮겨 감: 버리고, 다시 이 학생을 열면 새로 받게
    if (my < usedNo) return;
    const was = D.data?.diagnoses.find((x) => x.id === D.diag);
    usedNo = my; D.data = d; D.err = "";
    const first = D.data.diagnoses[0]?.id ?? 0;
    if (D.data.diagnoses.some((d) => d.id === D.diag)) D.gone = null;
    else if (again && was) { D.gone = { id: was.id, at: was.created_at }; D.diagData = null; }
    else if (!again || D.gone?.id !== D.diag) { D.diag = first; D.diagData = null; }
    if (D.diag && D.gone?.id !== D.diag && (again || D.diagData?.id !== D.diag)) void loadDiag(app, D.diag, again); // 돌아오면 결과 요약도 새로(그사이 다른 분이 만든 조언 · 총평)
  } catch (e) { if (D.id !== id || my < usedNo) return; if (!stillHere(id)) { D.id = ""; return; } if (!again || !D.data) D.err = errMsg(e); }
  app.redraw();
}

/** 등록 줄을 저장한 뒤: 새 값을 지금 화면 자료에 얹고(저장하는 사이 다시 받은 자료로 바뀌었을 수 있다), 저장 전에 불러 아직 오지 않은 답은 버리고 새로 받는다 —
 *  학생 화면으로 돌아온 직후 누르면 늦게 온 옛 답이 저장한 값을 덮어 단추가 앞 모습으로 남았다(틀136) */
export function regSaved(app: App, id: string, rows: (Partial<Reg> & { id: number })[]): void {
  if (D.id !== id) return;
  for (const g of D.data?.regs ?? []) Object.assign(g, rows.find((r) => r.id === g.id));
  if (askNo > usedNo) { void loadStudent(app, id, true); usedNo = askNo; }
}

export async function loadDiag(app: App, id: number, again = false): Promise<void> {
  D.diag = id; D.diagErr = "";
  try {
    const g = (await api<{ diagnosis: Diag }>("admDiagGet", { diagnosis_id: id })).diagnosis;
    if (D.diag === id) D.diagData = g;
  } catch (e) { if (D.diag !== id || (again && D.diagData?.id === id)) return; D.diagErr = errMsg(e); } // 알림은 띄우지 않음 — 결과 요약 자리에 같은 글 + [다시 시도](summary.ts failHere)가 보임(같은 정보 두 번, 총괄 msg_fba9a594d95d)
  app.redraw();
}

/** 학교 표시: 끝의 '중학교' → '중'(원본 sch). 화면 상태와 떨어진 순수 함수 파일에 두고 여기서 다시 내보낸다(원본 대조 시험이 Node 에서 읽게) */
export { sch } from "./bulkmatch";
/** 올리는 생기부 PDF 한 개의 한도(서버 admission_scope.ts RECORD_MAX 와 같게) */
export const REC_MAX = 20 * 1024 * 1024;
export { namedAs, shownIn, shownName as label } from "../../shared/core/same_name";
