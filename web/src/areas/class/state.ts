// 수업 영역이 같이 쓰는 상태·자료 모양·불러오기. 화면 파일(overview·timetable·plan·roster·setup)은 이것만 가져다 쓴다.
import { syncGuard } from "../../shared/ui/cell_queue";
import { tagName } from "../../shared/core/same_name";
import { api } from "../../shared/core/api";
import { errMsg, mdw, toast, ymd } from "../../shared/ui/ui";
import { type App, can } from "../../shell/app";
import { kstDay, kstYear } from "../../shared/core/kst";
import { sciOf, twoClass } from "../../shared/core/two_class";

export interface Course { id: number; name: string; sort: number; active: boolean; /** 수학 반과 과학 반을 따로 둔다(0060). 꺼져 있으면 화면은 전과 같다 */ split_sci?: boolean }
export interface Term { id: number; course_id: number; name: string; starts_on: string | null; ends_on: string | null; sort: number }
export interface Subject { id: number; course_id: number; name: string; category: "수학" | "과학" | "기타"; emoji: string; sort: number; active: boolean }
export interface Klass { id: number; course_id: number; name: string; short: string; sort: number; active: boolean; homeroom_staff_id: string | null; /** 보는 학기에 따로 정하지 않아 앞 학기 반 담임을 이어받음 */ home_inh?: boolean;
  /** 정원(비면 없음 — 새 학기 반 나누기의 n/정원) · 합친 석차 묶음(같은 글의 반끼리 한 석차, 비면 반 혼자). 0040 */
  cap?: number | null; rank_grp?: string }
/** email 은 본 사람 자기 줄에만 온다(남의 메일 · 전화 · 비고는 서버가 싣지 않음 — 관리 › 선생님에서만) */
export interface Staff { id: string; name: string; title?: string; email: string | null; subjects: string[]; active: boolean; center_id: number | null }
export interface Cell { class_id: number; subject_id: number | null; staff_id: string | null; note: string }
export interface Slot { id: number; weekday: number; start_t: string; end_t: string; sort: number; ver: number; cells: Cell[] }
export interface Session { id: number; on_date: string; start_t: string; end_t: string; kind: "class" | "holiday"; week_label: string; note: string; important: boolean; mock: boolean; ver: number; cells: Cell[] }
export interface Week { id: number; category: "수학" | "과학"; no: number; label: string }
export interface Curr { week_id: number; subject_id: number; class_id: number; content: string; important: boolean; ver: number; updated_at: string }
export interface Meta { courses: Course[]; terms: Term[]; subjects: Subject[]; classes: Klass[]; /** 학기마다 정한 반 담임(0057). 줄이 없는 학기는 classes() 가 앞 학기 것을 이어받음 */ homerooms?: TermHome[]; staff: Staff[]; /** 왼쪽 '바로가기' 주소(links.ts). 옛 서버면 없음 */ links?: { chat: string; files: string } }
export interface TermHome { term_id: number; class_id: number; staff_id: string | null }
/** 달력의 특별 일정(calendar.events — 옛 [업무 일정] 화면은 원장님 결정 2026-12-10 으로 없앴고, 같은 표를 달력의 날 표시로 씀: 총괄 항목 175) */
export interface Ev { id: number; on_date: string; title: string; status: "todo" | "done"; note: string; important: boolean; ver: number }
/** 학기 자료(서버 classTerm). events = 달력 특별 일정 */
export interface TermData { slots: Slot[]; sessions: Session[]; weeks: Week[]; curriculum: Curr[]; events?: Ev[];
  /** 과정에 같은 이름이 둘 이상인 학생의 구별 글(학생 번호 → '(학교)' · '(2)', 서버 lib/same_name.ts) */ same?: Record<string, string>;
  /** 학생 번호 → 학교 이름(표의 '학교' 칸, 서버 lib/school_names.ts) */ schools?: Record<string, string>;
  /** 이 학기를 향한 새 학기 반 예정 가운데 아직 수강 등록에 옮기지 않은 학생 수 — 학기가 시작했고 1명 이상일 때만(classTerm 만 준다) */ next_wait?: number;
  /** 이 과정의 다른 학기 시간표에 내가 맡은 칸이 있음(classTerm 만 준다) — 이 학기에 맡은 칸이 없으면 고칠 수 없는지 안다 */ own_else?: true }
export interface Enr {
  student_id: string; class_id: number | null; /** 과학 반(0060) — 비면 지금 반을 따름 */ sci_class_id?: number | null; scores: Record<string, number | null>; note: string; status: "active" | "paused" | "left"; ver: number;
  name: string; name_no: number; center_id: number | null; school_name: string; entry_year: number | null;
  /** 지난 반 · 담임(0044, 항목 175) */
  prev_class: string; homeroom_staff_id: string | null; /** 보는 학기에 따로 적지 않아 앞 학기 담임을 이어받음(앞 학기를 고치면 따라 바뀜) */ home_inh?: boolean;
  /** 반 이력이 한 줄이라도 있는가 — 없는 학생의 첫 반은 들어온 날을 묻는다(S.join) */ moved?: boolean;
  /** 새 학기에서 빠진 학생만: 읽는 글("2차에서 빠짐 (1차까지 수강)") */ dropped?: string; /** 그 가운데 고른 학기를 듣지 않는 학생 */ drop_here?: boolean;
  /** 날짜가 있는 그만둠: 그만둔 날 · 읽는 글("그만둠 (12월 30일까지 수강)") */ left_on?: string; left_text?: string;
}

export const WD = ["일", "월", "화", "수", "목", "금", "토"];

export const S = {
  ws: "", meta: null as Meta | null, metaErr: "", courseId: 0, termId: 0,
  term: null as TermData | null, termLoading: 0, roster: null as Enr[] | null, rosterCourse: 0, /** 명단을 받을 때의 학기(own 이 학기마다 다름) */ rosterTerm: 0, /** 담당 선생님의 맡은 반(고른 학기, 서버가 줌) — null 이면 맡지 않은 반을 묻지 않음 */ own: null as number[] | null, /** 이력 없는 학생의 첫 반에 들어온 날을 물을 학기의 시작일(null 이면 묻지 않음) */ join: null as string | null,
  // 읽기 실패: 알림만 띄우면 본문이 '불러오는 중…'에 남는다 — 그 자리에 까닭 + [다시 시도](failHere)를 그리도록 남긴다(#161, 누름 점검 중간 결과)
  termErr: "", rosterErr: "",
  /** 같은 이름 구별 글(TermData.same — 명부를 받을 때도 새로) */
  same: {} as Record<string, string>, schools: {} as Record<string, string>,
  busy: false,
};

/** 칸을 고친 때의 과정 · 학기. 저장은 늘 이것으로 보낸다(틀110): 앞 저장이나 연결을 기다리는 사이 과정 · 학기를 바꾸면 S 는 이미 바꾼 쪽이라,
 *  보내는 때에 S 를 읽으면 쓴 글이 바꾼 쪽에 저장되고 원래 쪽에서는 없어진다. n = 그때까지 학기를 옮긴 수(갔다가 돌아왔는지) */
export interface At { course: number; term: number; n: number }
export const moves = { n: 0 };
/** 고친 그 순간(change · 단추)에 부른다. 기다린(await) 뒤나 put · call 안에서 부르지 않는다 — 저장소 검사 save-at-check 가 막는다 */
export const hereAt = (): At => ({ course: S.courseId, term: S.termId, n: moves.n });
/** 그 과정 · 학기를 지금 보고 있지 않으면 알림 · 충돌 창에 붙일 이름('가상 여름학기 · '), 보고 있으면 빈 글 */
export const atName = (at: At): string => {
  const c = at.course === S.courseId ? "" : S.meta?.courses.find((x) => x.id === at.course)?.name ?? "";
  const t = at.term === S.termId ? "" : S.meta?.terms.find((x) => x.id === at.term)?.name ?? "";
  return [c, t].filter(Boolean).map((x) => `${x} · `).join("");
};

export function reset(ws: string): void {
  Object.assign(S, { ws, meta: null, metaErr: "", courseId: 0, termId: 0, term: null, termLoading: 0, roster: null, rosterCourse: 0, rosterTerm: 0, own: null, join: null, termErr: "", rosterErr: "", same: {}, schools: {} });
}

export async function loadMeta(app: App): Promise<void> {
  const n = metaDirty.n;
  try {
    const m = await api<Meta>("classMeta");
    if (metaDirty.n !== n) return await loadMeta(app); // 받는 사이 저장한 것이 이 답에는 없을 수 있다 — 덮지 않고 다시 받는다
    setMeta(m);
    S.metaErr = "";
  } catch (e) { S.metaErr = errMsg(e); }
  app.redraw();
}
/** 답에서 화면이 쓰는 것만(enter.ts 가 지금 것과 견줄 때도 같은 모양으로) */
export const metaOf = (m: Meta): Meta => ({ courses: m.courses, terms: m.terms, subjects: m.subjects, classes: m.classes, homerooms: m.homerooms ?? [], staff: m.staff, links: m.links });
export function setMeta(m: Meta): void {
  S.meta = metaOf(m);
  metaDirty.n++;
}
/** 설정(반 담임·이름·강사 등)이 바뀐 횟수 — 설정에서 받은 값을 들고 있는 다른 화면 자료(관리 대상의 담임 등)가 다시 받게 한다 */
export const metaDirty = { n: 0 };

// 응답 뒤 지금 학기와 견준다: 학기를 빨리 바꾸면 늦게 온 앞 학기 응답은 버린다(지금 학기 시간표를 덮지 않음 · 지금 학기 불러오는 표시도 지우지 않음, 검수 Lq7 낮음 2)
export async function loadTerm(app: App, termId: number): Promise<void> {
  S.termLoading = termId;
  const n = termDirty.n, p = planEdit.n;
  try {
    const d = await api<TermData>("classTerm", { term_id: termId });
    if (S.termId === termId && S.term && (termDirty.n !== n || planEdit.n !== p)) return await loadTerm(app, termId); // 받는 사이 저장한 칸이 이 답에는 없을 수 있다 — 덮지 않고 다시 받는다
    if (S.termId === termId) { setTerm(d); S.term!.next_wait = d.next_wait; S.term!.own_else = d.own_else; S.termErr = ""; }
  } catch (e) { if (S.termId === termId) S.termErr = errMsg(e); }
  if (S.termLoading === termId) S.termLoading = 0;
  app.redraw();
}
export const termOf = (d: TermData): TermData => ({ slots: d.slots, sessions: d.sessions, weeks: d.weeks, curriculum: d.curriculum, events: d.events ?? [] });
export function setTerm(d: TermData): void {
  S.term = { ...termOf(d), /* 저장 답에는 없으므로 같은 학기면 받은 수를 지킨다 */ next_wait: d.next_wait ?? S.term?.next_wait, own_else: d.own_else ?? S.term?.own_else };
  if (d.same) S.same = d.same;
  if (d.schools) S.schools = d.schools;
  termDirty.n++;
}
/** 학기 자료(시간표 회차 · 칸 · 진도 주차)가 바뀐 횟수 — 그 자료로 만든 다른 화면 자료(주간 기록의 주 · 반 · 과목 목록)가 다시 받게 한다.
 *  진도에서 주차를 만든 뒤 주간 기록으로 가면 새로 고침 전까지 '주차가 없습니다'로 남던 것(걷기 시험 12-21) */
export const termDirty = { n: 0 };
/** 진도 글을 저장한 횟수(loadTerm 이 늦은 답으로 덮지 않게). 진도 글은 다른 화면 자료를 만들지 않아 termDirty 와 따로 센다 */
export const planEdit = { n: 0 };

/** 이름 뒤 구별 글: '(학교)' · '(1)' · '(2)', 없으면 빈 글. 서버(lib/same_name.ts)가 만든 글만 쓴다 — 저장된 동명 번호를 바로 붙이지 않는다 */
export const dupTag = (id: string): string => S.same[id] ?? "";
/** 같은 이름의 학생을 가를 수 있게 한 이름. 실전특강 화면의 학생 이름은 이것으로 쓴다(학부모께 가는 종이는 이름만) */
export const dupName = (x: { student_id: string; name: string }): string => tagName(S.same, x.student_id, x.name);

export interface Rosters { rows: Enr[]; same?: Record<string, string>; schools?: Record<string, string>; own?: number[] | null; join?: string | null }
export function setRoster(d: Rosters): void { S.roster = d.rows; S.join = d.join ?? null; if (d.own !== undefined) S.own = d.own; if (d.same) S.same = d.same; if (d.schools) S.schools = d.schools; }
/** 볼 권한이 있고 그 영역이 이 작업공간에서 열려 있는가(관리 › 영역 열기·닫기 — 내신 shell/naesin.ts · 위 메뉴 shell/layout.ts 와 같게, 원장도) */
export const areaOn = (app: App, area: string, need: "viewer" | "editor" | "admin" = "viewer"): boolean =>
  can(app, area, need) && app.me.areas.some((a) => a.workspace_id === app.ws && a.area === area && a.ready);

/** 명단의 칸을 저장하는 동안 받은 명단은 그 저장 전의 것일 수 있다 — 버리고 저장이 끝난 뒤 다시 받는다(공용 syncGuard). 전에는 저장된 칸이 늦게 온 명단 때문에 빈칸으로 돌아갔다(걷기 01-02) */
const rosterGuard = syncGuard();
/** 명단에 쓰는 저장은 모두 이것으로 감싼다 */
export const rosterSaving = <T>(app: App, fn: () => Promise<T>): Promise<T> => rosterGuard.saving(fn, () => { if (S.rosterCourse) void loadRoster(app, S.rosterCourse); });
let rosterNo = 0, rosterJob: Promise<void> = Promise.resolve();
/** 명단을 받는다. 그사이 또 받기 시작했으면 앞 답은 버리고, 기다리던 쪽은 뒤의 것이 끝날 때까지 기다린다 */
export function loadRoster(app: App, courseId: number): Promise<void> { return rosterJob = readRoster(app, courseId, ++rosterNo); }
// 응답 뒤 지금 과정과 견준다: 과정을 빨리 바꾸면 늦게 온 앞 과정 명단은 버린다(검수 Lq7 낮음 2)
async function readRoster(app: App, courseId: number, n: number): Promise<void> {
  const term = S.courseId === courseId ? S.termId : 0; // 맡은 반(own)은 고른 학기의 것
  S.rosterCourse = courseId; S.rosterTerm = term;
  const t = rosterGuard.begin();
  try {
    const d = await api<Rosters>("rosterList", { course_id: courseId, term_id: term || undefined });
    if (n !== rosterNo) return rosterJob;
    const now = t.fresh(!!S.roster); // 보이는 명단이 없으면(처음 · 과정을 바꿈) 저장과 겹쳐도 그대로 쓴다
    if (now === "later") return loadRoster(app, courseId);
    if (now === "stale") return; // 저장이 끝나면 rosterSaving 이 다시 부른다
    if (S.rosterCourse === courseId && S.rosterTerm === term) { setRoster(d); S.rosterErr = ""; }
  } catch (e) { if (n !== rosterNo) return rosterJob; if (S.rosterCourse === courseId && S.rosterTerm === term) S.rosterErr = errMsg(e); }
  app.redraw();
}

/** 서버 호출 + 학기 자료 다시 받기(줄 저장·삭제·일괄 생성처럼 학기 전체를 돌려주는 동작). 실패하면 알림만.
 *  wrap = 저장 표시를 잇는 감싸기(log.ts saveOnce) — 없으면 그냥 부른다. sent = 서버 응답을 받은 때(성공·실패) — 창의 바쁨을 끈다(뒤의 다시 읽기는 저장 중이 아님). okMsg = 성공 알림(글, 또는 응답을 받아 글을 만드는 함수 — 빈 글이면 알리지 않음) */
export async function termCall(app: App, action: string, body: Record<string, unknown>, okMsg: string | ((r: TermData & Record<string, unknown>) => string) = "",
  wrap: <T>(fn: () => Promise<T>) => Promise<T> = (fn) => fn(), sent?: () => void,
  /** 실패를 창이 스스로 보이면 true(알림을 띄우지 않음 — rowbase.ts 의 409 상자) */
  told?: (e: unknown) => boolean): Promise<boolean> {
  // 응답 전에 학기가 바뀌면(뒤로 가기 등) 늦게 온 앞 학기 자료로 새 학기 화면을 덮지 않는다(loadTerm 과 같은 비교, #183 검수 7)
  //   기다리는 사이 다른 저장이 학기 자료를 바꿨으면(저장하는 중에 창을 닫고 다음 일을 함) 이 답에는 그것이 없을 수 있다 — 덮지 않고 새로 받는다
  const t = S.termId, n = termDirty.n, p = planEdit.n;
  try {
    const r = await wrap(() => api<TermData & Record<string, unknown>>(action, { term_id: t, ...body }));
    sent?.();
    if (S.termId === t) { if (termDirty.n === n && planEdit.n === p) setTerm(r); else void loadTerm(app, t); }
    const msg = typeof okMsg === "function" ? okMsg(r) : okMsg;
    if (msg) toast(msg, "ok");
    app.redraw();
    return true;
  } catch (e) {
    sent?.();
    if (!told?.(e)) toast(errMsg(e), "bad");
    if (["conflict", "not_found"].includes((e as { code?: string }).code ?? "")) await loadTerm(app, S.termId); // not_found = 이미 지워진 줄(삭제의 답만 잃고 다시 누름 · 다른 분이 지움)이 화면에 남지 않게
    return false;
  }
}

/** 담당 선생님 범위(서버 lib/class_change.ts teacherScope 와 같은 규칙 — 막는 것은 서버, 화면은 미리 잠그기만): 이 학기에 내가 맡은 '반:과목'.
 *  null = 제한 없음(실전특강 관리 이상 · 강사로 이어지지 않은 계정 · 이 과정의 어느 학기에도 맡은 칸이 없음) */
export function myCells(app: App): Set<string> | null {
  const cells = ownCells(app, "class");
  return cells ? new Set(cells.filter((c) => c.subject_id != null).map((c) => `${c.class_id}:${c.subject_id}`)) : null;
}
/** 이 학기 시간표에 내 칸이 하나라도 있는 반(과목과 상관없음). null = 가리지 않음(myCells 와 같은 경우) */
export function myClasses(app: App, area: "class" | "scores_weekly"): Set<number> | null {
  const cells = ownCells(app, area);
  return cells ? new Set(cells.map((c) => c.class_id)) : null;
}
/** 내 계정이 이어진 선생님 이름(없으면 빈 묶음) */
export const myStaff = (app: App): Set<string> => new Set((S.meta?.staff ?? []).filter((x) => x.email && x.email === app.me.user.email).map((x) => x.id));
/** 이 학기에 내가 맡은 칸. null = 가리지 않음(관리 권한 · 이어진 선생님이 없음 · 이 과정의 어느 학기에도 맡은 칸이 없음 — 서버 teacherScope 와 같음).
 *  다른 학기에만 맡은 칸이 있으면 빈 목록(총괄 결정 12-31). 이 학기 시간표에 선생님이 아직 하나도 없으면(새 학기 준비) 전처럼 가리지 않는다 */
export function ownCells(app: App, area: "class" | "scores_weekly"): Cell[] | null {
  if (can(app, area, "admin")) return null;
  const ids = myStaff(app);
  const cells = termCells().filter((c) => c.staff_id && ids.has(c.staff_id));
  return cells.length || (S.term?.own_else && termCells().some((c) => c.staff_id)) ? cells : null;
}
/** 다른 학기에만 맡은 칸이 있는 선생님(총괄 결정 12-31): 이 학기의 시간표 · 복습 점수 · 회차 빼기를 고칠 수 없다(서버 mustTeach 와 같음) */
export const noneHere = (app: App, area: "class" | "scores_weekly"): boolean => ownCells(app, area)?.length === 0;
/** 이 학기의 수업 칸 모두(날짜별 수업 — 휴강 빼고 · 요일별 시간표) */
const termCells = (): Cell[] => [...(S.term?.sessions ?? []).filter((x) => x.kind === "class").flatMap((x) => x.cells), ...(S.term?.slots ?? []).flatMap((x) => x.cells)];
/** 이 반 이 과목을 맡은 선생님 이름(여럿이면 모두, 없으면 "") */
export const teachersOf = (classId: number, subjectId: number): string =>
  [...new Set(termCells().filter((c) => c.class_id === classId && c.subject_id === subjectId && c.staff_id).map((c) => staffName(c.staff_id)).filter(Boolean))].join(" · ");

export const subjects = (cat?: string) => (S.meta?.subjects ?? []).filter((s) => s.course_id === S.courseId && (!cat || s.category === cat));
/** 학기의 앞뒤(시작일 → 순서 → 만든 차례, 시작일이 없으면 맨 뒤) — 서버 lib/class_term_home.ts 와 같게 */
const termBefore = (a: Term, b: Term): number => { const x = a.starts_on ?? "9999-12-31", y = b.starts_on ?? "9999-12-31"; return x < y ? -1 : x > y ? 1 : a.sort - b.sort || a.id - b.id; };
/** 이 과정의 반. 반 담임(homeroom_staff_id)은 지금 보는 학기 것: 그 학기에 정한 것 → 가장 가까운 앞 학기에 정한 것 → 과정의 반 담임 */
export const classes = (all = false): Klass[] => {
  const now = S.meta?.terms.find((t) => t.id === S.termId);
  const near = now ? S.meta!.terms.filter((t) => t.course_id === now.course_id && termBefore(t, now) <= 0).sort((a, b) => termBefore(b, a)) : []; // 지금 학기부터 앞으로
  return (S.meta?.classes ?? []).filter((c) => c.course_id === S.courseId && (all || c.active)).map((c) => {
    const own = (S.meta?.homerooms ?? []).filter((x) => x.class_id === c.id);
    const h = own.length ? near.map((t) => own.find((x) => x.term_id === t.id)).find(Boolean) : undefined;
    return { ...c, ...(h ? { homeroom_staff_id: h.staff_id } : {}), home_inh: near.length > 1 && h?.term_id !== S.termId };
  });
};
/** 이 과정이 수학 반과 과학 반을 따로 두는가(설정 › 과정 창) */
export const splitOn = (courseId = S.courseId): boolean => S.meta?.courses.find((c) => c.id === courseId)?.split_sci === true;
/** 학생의 반을 글로: 켜진 과정에서 둘이 다를 때만 '수학 W1 · 과학 W2' */
export const classText = (r: { class_id: number | null; sci_class_id?: number | null }): string => twoClass(className(r.class_id), splitOn() ? className(r.sci_class_id ?? null) : "");
type Two = { class_id: number | null; sci_class_id?: number | null };
/** 표의 반 칸: 두 반을 따로 둔 과정은 [수학 반] · [과학 반] 두 칸(한 칸에 둘을 적지 않는다), 아니면 [반] 한 칸. 과학 반이 비면 수학 반과 같은 반. at = 정렬 값(설정의 반 차례) */
export const classCols = (): { by: string; label: string; id: (r: Two) => number | null; text: (r: Two) => string; at: (r: Two) => number | null }[] =>
  (splitOn() ? [["class", "수학 반", (r: Two) => r.class_id], ["sci", "과학 반", sciOf]] as const : [["class", "반", (r: Two) => r.class_id]] as const).map(([by, label, id]) => ({ by, label, id, text: (r) => className(id(r)),
    at: (r) => { const i = classes().findIndex((c) => c.id === id(r)); return i < 0 ? null : i; } }));
export const termName = (id: number): string => S.meta?.terms.find((t) => t.id === id)?.name ?? "";
export const terms = () => (S.meta?.terms ?? []).filter((t) => t.course_id === S.courseId);
export const subjName = (id: number | null) => (S.meta?.subjects.find((s) => s.id === id)?.name ?? "");
export const subjOf = (id: number | null) => S.meta?.subjects.find((s) => s.id === id);
/** 과목 칩 색 자리(B 안 과목 칩, app.css .sj[data-sj]): 수학 m1~m3 · 과학 s1~s3(같은 구분 안 순서대로 돌려 씀) · 기타 x */
export const sjKey = (id: number | null): string => {
  const s = subjOf(id);
  if (!s || s.category === "기타") return "x";
  const i = subjects(s.category).sort((a, b) => a.sort - b.sort || a.id - b.id).findIndex((x) => x.id === s.id);
  return `${s.category === "수학" ? "m" : "s"}${(Math.max(0, i) % 3) + 1}`;
};
export const staffName = (id: string | null) => (S.meta?.staff.find((s) => s.id === id)?.name ?? "");
export const className = (id: number | null) => (S.meta?.classes.find((c) => c.id === id)?.name ?? "");
/** 반 약어(설정에서 정함). 비어 있으면 표시 이름 */
export const classShort = (c: Klass) => c.short || c.name;

/** 서버가 보낸 'M/D' 글(예: '1회 · 11/28', '11/28 ~ 12/19')을 좁은 칸 모양 '11-28 (토)'로.
 *  해는 지금 학기의 시작·끝 날짜로 고른다(학기가 해를 넘겨도 맞게). 서버 동작은 그대로 둔다.
 *  주의: 서버가 고정 모양으로 만든 날짜 글(weekly_focus 기간·weekly_report 사후관리 문장·report 회차 날짜·mockSheet 회차)에만 쓴다.
 *  '15/20' 같은 분수도 날짜로 바꾸므로 사람이 쓴 글·점수 글에는 쓰지 않는다. */
export function mdText(s: string): string {
  const t = S.meta?.terms.find((x) => x.id === S.termId);
  const y0 = Number(t?.starts_on?.slice(0, 4)) || kstYear();
  const y1 = Number(t?.ends_on?.slice(0, 4)) || y0;
  return s.replace(/(^|[^\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g, (all, pre: string, m: string, d: string) => {
    const mm = m.padStart(2, "0"), dd = d.padStart(2, "0");
    const y = y0 !== y1 && t?.starts_on && `${y0}-${mm}-${dd}` < t.starts_on ? y1 : y0;
    return `${pre}${mdw(`${y}-${mm}-${dd}`) || all.slice(pre.length)}`;
  });
}
/** 2026-08-22 → 2026-08-22 (토) (W-HUB 날짜 모양 하나로 — 화면_기준 1-13) */
export function dlabel(d: string): string {
  return ymd(d) || d;
}
/** 오늘(한국 날짜 — 서버 홈 카드와 같은 날을 셈, shared/core/kst) */
export const today = (): string => kstDay();

/** 뒤바뀐 시각 · 날짜(서버 lib/scope.ts timesIn · datesIn 과 같은 규칙): 시각은 끝이 시작보다 늦어야 하고, 날짜는 끝이 시작보다 이르지 않아야 한다. 하나라도 비면 보지 않음 */
export const badTimes = (start: string, end: string): boolean => !!start && !!end && end <= start;
export const badDates = (start: string | null | undefined, end: string | null | undefined): boolean => !!start && !!end && end < start;
