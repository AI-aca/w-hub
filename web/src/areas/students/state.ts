// 학생 화면 상태 하나(목록·한 명·탭 조회·[정보 고치기] 창). 화면 조각(view·info·tab_*)이 같이 쓴다.
// 탭 조회(docs/학생화면_탭_조회.md): 한 명을 열면 studentGet 하나만 부르고(탭 상태 한 줄·흐린 탭·숨긴 탭은 그 summary 로),
// 탭 묶음([모의고사]·[내신] studentScores · [실전특강] studentClass · 입시 넷 studentAdmission)은 그 탭을 열 때 부른다. 보관 시 수강 중인 반(active_classes)은 studentGet 이 준다.
import { api, ApiError, saveCount } from "../../shared/core/api";
import { href, parseRoute, withQ } from "../../shared/core/route";
import { namedAs } from "../../shared/core/same_name";
import { isAdmMenu } from "../../shared/core/admroute";
import { stuSlot } from "../../shell/stuslot";
import { onAccessChange } from "../../shell/permwatch";
import { cameBack, newSeen } from "../../shell/fresh";
import { stillHere, type StuTab, stuTabHref } from "../../shared/core/sturoute";
import { behind } from "../../shared/ui/behind";
import { failHandled } from "../../shared/ui/net";
import { errMsg } from "../../shared/ui/ui";
import type { TableState } from "../../shared/ui/table";
import { type App, centersOf } from "../../shell/app";
import { FIRST_YEAR, inYear, nowYear, type Pick, savedPick, type Track, type TrackDetail, tracksIn, type TrackRow, type YearPick } from "./tracks";
import type { ForeignReg } from "./foreign_reg";

export interface Row extends TrackRow { id: string; name: string; name_no: number; same_tag?: string; center_id: number | null; school_name: string; entry_year: number | null; status: string; updated_at: string }
/** updated_by_name: 고친 사람 이름(서버가 줌). 없으면 이메일 */
export interface Student extends Row { student_phone: string; parent_phone: string; memo: string; ver: number; created_at: string; created_by: string; updated_by: string; updated_by_name?: string }
/** 바뀐 내역 한 줄. area = students(학생 정보) / class(실전특강 수강 — detail.course 에 그때 과정 이름) */
export interface Hist { at: string; email: string; name?: string; action: string; area?: string; detail: Record<string, unknown> }
export interface ActiveClass { course_id: number; course: string; course_active: boolean; class_id: number | null; class_name: string; paused?: boolean }
export interface Detail {
  student: Student; aliases: { source: string; source_key: string }[]; history: Hist[]; years?: Record<string, Track[]>; tracks: TrackDetail | null;
  /** 작업공간 B 의 외고·국제고 입시 등록 줄(작업공간 A 는 없음 — 구분 카드 tracks 의 sci_regs) */
  adm_regs?: ForeignReg[] | null;
  active_classes?: ActiveClass[];
  /** 탭 상태 한 줄 요약(서버 lib/student_summary.ts). 볼 수 없는 묶음은 null */
  summary?: TabSummary;
}
/** 입시 등록 줄 하나의 요약(입시 학년도 늦은 차례) */
export interface AdmSum {
  school_year: number; work_manage: boolean; is_reference?: boolean; files: number; diag_at: string | null; essay_status: string; essay_at: string | null; iq_sets: number; iq: number; target: string;
  result_1st: string; result_2nd: string; result_final: string; gifted_school: string; gifted_1st: string; gifted_2nd: string; gifted_final: string;
}
export interface TabSummary {
  mock: { n: number; last: string } | null;
  naesin: { n: number; last: { school_year: number; semester: number; period: string } | null } | null;
  diag: { n: number; last: string } | null;
  class: { n: number; now: string } | null;
  admission: { registered: boolean; tracks: AdmSum[] } | null;
}

/** 탭 조회 하나의 상태: 아직(undefined) · 받은 값 · 오류 글 */
/** at = 읽기 시작한 때의 끝난 저장 수 */
export interface Load<T> { data?: T; err?: string; busy?: boolean; at?: number }

/** 자동 저장으로 고치는 칸(서버 studentSave 의 칸과 같다) */
export const COLS = ["name", "name_no", "center_id", "school_name", "entry_year", "student_phone", "parent_phone", "memo"] as const;
export type Col = typeof COLS[number];
export const COL_KO: Record<Col, string> = { name: "이름", name_no: "동명 번호", center_id: "센터", school_name: "학교", entry_year: "중1 입학 연도", student_phone: "학생 연락처", parent_phone: "학부모 연락처", memo: "메모" };

export const S = {
  ws: "", rows: [] as Row[], loaded: false, loading: false, err: "",
  center: "", q: "", archived: false, find: "",
  tracked: false, pick: "" as Pick | "", trackBusy: false,
  year: "" as YearPick, yearNote: "",
  /** 등록 직후 이번만 넘어간 명단의 연도|구분(view.ts regDone). 조건 없는 목록 주소(위 띠 [학생])로 다시 오면 그대로일 때만 기본으로 되돌린다 */
  once: "",
  tbl: { sort: "name", desc: false } as TableState,
  /** 한 명 열기에 실패한 까닭(그 자리에 [다시 시도]) */
  detailErr: "",
  detailId: "", detail: null as Detail | null, form: null as Partial<Student> | null, saving: false,
  /** [정보 고치기] 창의 저장 응답을 기다리는 중(칸·단추 막음) */
  saveBusy: false,
  /** 지금 [정보 고치기] 창이 열린 학생(닫히면 ""). 저장 응답이 왔을 때 그 창이 아직 열려 있는지로 알림 자리를 가른다(#185·#186 검수 M1). 그동안은 그 학생을 다시 읽어도 쓰던 칸을 덮지 않는다 */
  editing: "",
  /** 동시 수정(409): 다른 분이 저장한 최신 학생 */
  conflict: null as Student | null,
  tabs: { id: "", scores: {} as Load<Scores>, cls: {} as Load<ClassResp>, adm: {} as Load<AdmResp> },
};

// ── 탭 조회 응답 모양(docs/학생화면_탭_조회.md 2장) ──
export interface MockExam { id: number; school_year: number; round: number; title: string; date: string; in_mock_total: boolean; n: number; max: { mt: number | null; st: number | null; tot: number | null; conv: number | null } }
export interface MockRow { exam_id: number; mt: number | null; st: number | null; tot: number | null; conv: number | null; rank: number | null; pct: number | null }
export interface NaesinRow {
  exam_id: number; center_id: number; center: string; subject: string; school_year: number; semester: number; period: string; school_id: number | null; school_name: string;
  level: string; grade: number; score: number | null; status: string; teacher_name: string; achievement: string; rank_grade: string; memo: string;
  /** 고등 상세 과목(앞 서버면 없음) */ detail_subject?: string;
}
/** 관리 › 같은 학생 확인에서 이은 온라인 진단 응시(서버 lib/diag_student.ts) */
export interface DiagRow { id: number; paper_id: number; paper: string; date: string; grade: string; class_name: string; total: number | null; max: number | null; grade_status: string }
export interface Scores { mock: { exams: MockExam[]; rows: MockRow[] } | null; naesin: { rows: NaesinRow[] } | null; diag: { rows: DiagRow[] } | null }
export interface Weekly {
  eval: { final: number | null; rank: number | null; n: number; avg: number | null; math: number | null; sci: number | null; mock_recent: number | null; /** 이 학기에 그 학생이 본 모의고사 회 수(옛 응답에는 없음) */ mock_n?: number; weak: number | null; weak_name: string } | null;
  focus: { k: number; label: string; in_focus: boolean } | null;
  report_ks: { term_id: number; class_id: number; k: number; label: string }[];
  reports: { term_id: number; term: string; k: number; name: string; updated_at: string }[];
}
export interface Course {
  course_id: number; course: string; course_active: boolean; class_id: number | null; class_name: string; status: "active" | "paused" | "left"; now: boolean;
  hope1?: string; hope2?: string; term_id: number | null; term: string; weekly: Weekly | null;
  /** 새 학기에서 빠진 학생만: 읽는 글("2차에서 빠짐 (1차까지 수강)") */ dropped?: string;
  /** 날짜가 있는 그만둠: 읽는 글("그만둠 (12월 30일까지 수강)") */ left_text?: string;
}
export interface ClassResp { courses: Course[] | null; see_eval: boolean }
export interface AdmTrack {
  track_id: number; school_year: number; track_status: "active" | "done"; target_school: string; is_reference: boolean; math_teacher: string; science_teacher: string;
  /** 작업공간 A: 입시 관리 표시(false = 생기부 진단만 — 자소서·면접·합격 줄을 내지 않음) */
  work_manage?: boolean;
  files: number; job: string | null; last_diag: { id: number; stage: string; total: number | null; gate: string; created_at: string; engine: string } | null;
  results: Record<"result_1st" | "result_2nd" | "result_final" | "gifted_school" | "gifted_1st" | "gifted_2nd" | "gifted_final", string | null>;
  essay: { status: string; locked: boolean; progress: { written: number; limit: number; percent: number } | null; teacher_edits: number; last_at: string | null; has_conf: boolean } | null;
  interview: { sets: Partial<Record<"ps" | "record" | "record_gifted", { count: number; at: string }>> | null; answered: Partial<Record<"ps" | "record" | "record_gifted", number>> | null; running: string[] | null } | null;
}
export interface AdmResp { admission: { registered: boolean; target: unknown; tracks: AdmTrack[] } | null }

/** 처음 여는 목록의 구분 = 이 사람이 기억해 둔 구분, 없으면 전체(구분 없는 학생도 보이게 — 총괄 결정 12-23) */
const defaultPick = (app: App): Pick => savedPick(app.me.user.email, app.ws) || "all";
/** 연도·구분을 처음 열 때의 값으로(전체 연도 · 기억한 구분) */
export function defaultPicks(app: App): void {
  S.year = FIRST_YEAR; S.yearNote = "";
  if (S.tracked) S.pick = defaultPick(app);
}

// 학생 권한(단계·센터)이 바뀌면 받아 둔 명단을 다시 받는다(넓히면 새 센터 학생이 보이고, 좁히면 빠짐 — 총괄 결정 12-23).
//   [정보 고치기] 창을 쓰는 중이면 그 창은 그대로 둔다(명단만 다시 받음 — 고치던 글은 S.form 에 남음)
onAccessChange((old, now) => {
  const k = (m: typeof old) => JSON.stringify(m.access[S.ws]?.students ?? null);
  if (S.ws && k(old) !== k(now)) { S.loaded = false; S.err = ""; }
});

/** 명단 요청 번호: 마지막에 부른 것의 답만 쓴다([명단에서 뺀 학생도 보기]를 켰다 바로 끄면 켰을 때의 답이 나중에 와 뺀 학생이 섞이던 것 — 틀294) */
let listNo = 0;
/** 작업공간을 바꿈: 기다리던 답을 버리고 새로 부를 수 있게 한다(앞 작업공간의 학생이 남던 것 — 틀295) */
export function dropList(): void { listNo++; S.loading = false; S.err = ""; }
interface ListResp { rows: Row[]; counts: Record<string, number> | null }
export async function loadList(app: App): Promise<void> {
  const my = ++listNo;
  S.loading = true;
  try {
    const r = await api<ListResp>("studentList", { include_archived: S.archived });
    if (my !== listNo) return;
    S.rows = r.rows;
    S.tracked = r.counts != null;
    if (!S.year) { S.year = FIRST_YEAR; S.yearNote = ""; }
    if (S.tracked && !S.pick) S.pick = defaultPick(app);
    S.loaded = true; S.err = "";
  } catch (e) { if (my !== listNo) return; S.err = errMsg(e); }
  S.loading = false;
  app.redraw();
}

const SEEN = { list: newSeen(), one: newSeen() };
/** 목록을 그릴 때마다: 다른 화면에 다녀왔으면 보이던 명단을 둔 채 뒤에서 새로 받는다. 전에는 이 창에서 저장이 있었을 때만 받아, 다른 분이 등록하거나 뺀 학생이 새로 고칠 때까지 안 보였다 */
export function listBack(app: App): void { if (cameBack(SEEN.list)) relist(app); }
function relist(app: App): void {
  if (!S.loaded || S.loading) return;
  const my = ++listNo, ws = app.ws;
  void behind(() => api<ListResp>("studentList", { ws, include_archived: S.archived }), () => my === listNo && S.ws === ws)
    .then((r) => { if (r) { S.rows = r.rows; S.tracked = r.counts != null; app.redraw(); } });
}

/** 고친 칸(기준 = 마지막으로 서버에서 받은 값). 글자로 견준다(칸의 값은 글자, 서버 값은 숫자일 수 있음) */
/** 센터 이름(모르는 센터 = "-") — 학생 목록·학생 화면·학생 요약 옆 창이 같이 쓴다(#204 검수 11) */
export const centerName = (app: App, id: number | null): string => centersOf(app).find((c) => c.id === id)?.name ?? "-";
export const same = (a: unknown, b: unknown): boolean => String(a ?? "") === String(b ?? "");
export function changed(form: Partial<Student> | null, base: Student | null | undefined): Col[] {
  if (!form || !base) return [];
  return COLS.filter((k) => !same(form[k], base[k]));
}

/** 한 명 열기(고치던 것은 [정보 고치기] 창이 떠나기 전에 묻는다 — 맡아 두지 않음) */
/** 학생 한 명을 그릴 때마다: 처음 여는 학생이면 받고, 다른 메뉴에 다녀왔으면 보이던 것을 둔 채 뒤에서 새로 받는다(탭 사이는 다녀온 것이 아님) */
export function openOne(app: App, id: string): void {
  const back = cameBack(SEEN.one);
  if (id !== S.detailId || (back && S.detailErr)) { void loadDetail(app, id); return; }
  const d0 = S.detail;
  if (!back || !d0) return;
  relist(app); // 왼쪽 명단(학생 목록에서 연 때)의 이름도 같은 때의 것으로
  // 탭 묶음: 받지 못했던 것은 비워 다시, 받아 둔 것은 그 탭을 그릴 때 뒤에서 새로(loadTab)
  for (const k of ["scores", "cls", "adm"] as const) { const t = S.tabs[k] as Load<unknown>; if (t.err) (S.tabs as Record<string, unknown>)[k] = {}; else if (t.data) t.at = BACK; }
  let gone = false;
  const ok = () => S.detailId === id && S.detail === d0;
  void behind(() => api<Detail>("studentGet", { id, include_archived: S.archived }).catch((e) => { gone = e instanceof ApiError && (e.status === 403 || e.status === 404); throw e; }), ok).then((d) => {
    if (!ok()) return;
    if (!d) { if (gone) void loadDetail(app, id); return; } // 그사이 볼 수 없게 된 학생: 까닭을 보인다
    S.detail = d; S.form = { ...d.student }; S.conflict = null; sumAt = saveCount();
    app.redraw();
  });
}
export async function loadDetail(app: App, id: string): Promise<void> {
  sumAt = saveCount();
  Object.assign(S, { detailId: id, detail: null, detailErr: "", ...(S.editing === id ? {} : { conflict: null, saveBusy: false }) });
  S.tabs = { id, scores: {}, cls: {}, adm: {} };
  try {
    const d = await api<Detail>("studentGet", { id, include_archived: S.archived }); // 명단에서 뺀 학생도 보고 있으면 이름의 구별 글도 그 명단과 같게
    if (S.detailId !== id || d.student.id !== id) return; // 늦게 온 앞 학생 응답은 버림
    if (!stillHere(id)) { S.detailId = ""; return; } // 주소가 다른 학생으로: 버리고, 다시 열면 새로 받게
    S.detail = d;
    if (S.editing !== id) S.form = { ...d.student }; // 입시 끝냄 · 다시 관리 같은 앞 저장의 답으로 다시 읽은 것이면 창에 쓰던 글을 둔다(틀312)
  } catch (e) {
    if (S.detailId !== id) return;
    // 입시 메뉴 주소로 바로 들어왔는데 학생 권한으로는 못 여는 학생(담당 센터 밖 403·학생 영역 꺼짐): 오류 대신 예전 입시 학생 화면으로(#193 검수 2)
    const r = parseRoute();
    if (e instanceof ApiError && (e.status === 403 || e.code === "area_closed") && isAdmMenu(r.menu) && r.parts[0] === id) {
      failHandled("studentGet"); // 예상한 403 — '불러오지 못했습니다' 띠를 띄우지 않는다(예전 입시 학생 화면이 열림)
      stuSlot.away.add(id); S.detailId = ""; app.redraw(); return;
    }
    S.detailErr = errMsg(e); // 목록으로 말없이 돌아가지 않고 그 자리에 까닭과 [다시 시도](화면_기준 4-10)
  }
  app.redraw();
}

/** 학생 화면을 떠남(목록·등록으로) */
export function leaveDetail(to = ""): void {
  Object.assign(S, { detailId: to, detail: null, conflict: null, saveBusy: false });
}

/** 탭 묶음 하나를 그 탭을 열 때 부른다(받는 중·받았으면 다시 부르지 않음). 옛 응답이 뒤늦게 와도 다른 학생 화면에 섞이지 않게 학생 번호로 거른다.
 *  오류면 그 탭에 안내(다시 열면 다시 부름).
 *  읽기 시작한 뒤에 끝난 저장이 있으면 보이던 것은 둔 채 한 번 더 읽는다 — 모의고사 점수 저장이 끝나기 전에 학생 화면을 열면 옛 점수가 그대로 남았다(틀69) */
export type TabBundle = "scores" | "cls" | "adm";
const BUNDLE_ACTION: Record<TabBundle, string> = { scores: "studentScores", cls: "studentClass", adm: "studentAdmission" };
/** 다른 메뉴에 다녀온 뒤 아직 새로 받지 않은 묶음(Load.at) */
const BACK = -1;
let sumAt = 0; // 탭 줄 아래 한 줄(요약)을 읽기 시작한 때의 끝난 저장 수
export function loadTab(app: App, id: string, key: TabBundle): void {
  if (S.detail?.student.id === id && sumAt !== saveCount()) void refreshSummary(app, id);
  if (S.tabs.id !== id) S.tabs = { id, scores: {}, cls: {}, adm: {} };
  const cur = S.tabs[key] as Load<unknown>;
  if (cur.busy || cur.err || (cur.data && cur.at === saveCount())) return; // 실패 뒤에는 그리기마다 다시 부르지 않는다 — [다시 시도]가 retryTab 으로 비운다
  const at = saveCount(), old = cur.data, box = S.tabs, get = () => api(BUNDLE_ACTION[key], { id });
  (S.tabs as Record<string, unknown>)[key] = { data: old, busy: true };
  void (async () => {
    let v: Load<unknown>;
    try { v = old && cur.at === BACK ? { data: await behind(get, () => S.tabs === box) ?? old, at: saveCount() } : { data: await get(), at }; } catch (e) { v = old ? { data: old, at } : { err: errMsg(e) }; }
    if (S.tabs !== box) return; // 다른 학생을 열었거나 같은 학생을 통째로 다시 받기 시작함
    if (!stillHere(id)) { S.tabs = { id: "", scores: {}, cls: {}, adm: {} }; return; }
    (S.tabs as Record<string, unknown>)[key] = v;
    app.redraw();
  })();
}

/** 입시 영역이 입시 자료를 바꾼 뒤(shell/stuslot.ts changed): 화면을 비우지 않고 탭 상태 한 줄(요약)·구분 카드·입시 탭 묶음만 새로 */
export async function refreshSummary(app: App, id: string): Promise<void> {
  const at = sumAt = saveCount();
  try {
    // 입시 탭 묶음은 비우지 않고 새로 받아 바꾼다(비우면 받는 동안 [생기부] 탭 본문이 '불러오는 중'이 되고 머리의 입시 관리 칸이 잠깐 사라짐 — #193 검수 6)
    const had = S.tabs.id === id && !!S.tabs.adm.data;
    const [d, adm] = await Promise.all([api<Detail>("studentGet", { id }), had ? api<AdmResp>("studentAdmission", { id }).catch(() => null) : null]);
    if (S.detailId !== id || !S.detail || !stillHere(id)) return;
    S.detail.summary = d.summary; S.detail.tracks = d.tracks; S.detail.adm_regs = d.adm_regs;
    if (S.tabs.id === id) S.tabs.adm = adm ? { data: adm, at } : had ? S.tabs.adm : {};
    app.redraw();
  } catch { /* 못 받아도 다음에 열 때 새로 받음 */ }
}

/** 실패한 탭 묶음 다시 부르기([다시 시도]) */
export function retryTab(app: App, id: string, key: TabBundle): void {
  if (S.tabs.id === id) (S.tabs as Record<string, unknown>)[key] = {};
  loadTab(app, id, key);
}

/** 방금 등록한 학생이 지금 걸어 둔 검색 · 센터에 가려지면 등록 알림 뒤에 붙이는 말(연도 · 구분은 view.ts regDone 이 명단을 맞추고 따로 알린다) */
export const unseenNew = (app: App, L: { name: string; name_no: number; school_name: string; center_id: number | null }[]): string => {
  const q = S.q.trim(), cen = centersOf(app).find((c) => String(c.id) === S.center)?.name ?? "고른 센터";
  const out = L.map((r) => [S.center && String(r.center_id ?? "") !== S.center ? cen : "", q && !r.name.includes(q) && !r.school_name.includes(q) && !namedAs(q, r) ? `'${q}' 검색 결과` : ""].filter(Boolean)).filter((x) => x.length);
  return out.length ? ` 지금은 ${[...new Set(out.flat())].join(" · ")}만 보고 있어 ${out.length < L.length ? `그중 ${out.length}명은 ` : ""}목록에 없습니다.` : "";
};
export const byCenter = (r: Row) => !S.center || String(r.center_id ?? "") === S.center;
/** 고른 연도의 학생만, 구분은 그 연도의 구분으로 바꿔서(구분 건수·명단·표가 모두 같은 값을 씀) */
export const inYearRows = (rows: Row[]): Row[] => rows.filter((r) => inYear(r, S.year)).map((r) => ({ ...r, tracks: tracksIn(r, S.year), paused: r.paused && nowYear(S.year) }));

/** 주소 조건 ↔ 상태(y 연도 · k 구분 · c 센터 · q 검색 · ar 보관 학생도) */
export const qOf = () => ({ y: S.year, k: S.pick, c: S.center, q: S.q.trim(), ar: S.archived ? 1 : 0 });
export const toList = (app: App) => withQ(href(app.ws, "students"), qOf());
export const toOne = (app: App, id: string, ...more: string[]) => withQ(href(app.ws, "students", id, ...more), qOf());
/** 학생 한 명 화면의 탭 주소(켜진 탭의 메뉴 — shared/core/sturoute.ts). 학생 목록 조건(?y=…)은 붙여 둔다(새로 고쳐도 왼쪽 명단·구분 머리가 같게).
 *  다른 메뉴 주소에는 표시 sl=1 을 더한다 — 그 주소의 y·k 가 그 메뉴 목록의 조건(예: 입시 목록의 y = 입시 학년도)이 아니라 학생 목록 조건임을 학생 화면이 알게(#193 검수 3) */
export const toTab = (app: App, id: string, tab: StuTab, ...more: string[]) => withQ(stuTabHref(app.ws, id, tab, ...more), tab === "info" ? qOf() : { ...qOf(), sl: 1 });
export { shownIn, shownName as label } from "../../shared/core/same_name";
