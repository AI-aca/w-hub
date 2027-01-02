// 모의고사 화면 상태: 시험 목록·열어 둔 시험·조건 줄(센터·학년·과거 자료 보기·학생)·함께 보는 중·5초마다 새 입력 확인(원본 examRev·ping, B-61·B-62).
// 계산은 하지 않는다 — 결과는 shared/core/mock_calc(서버와 같은 파일)로 그때그때 낸다.
// 조건 줄의 센터·학년·과거 자료 보기는 '보이는 줄'만 거른다. 석차·백분위·평균·성적표 기본 평균은 늘 시험 전체(전 센터·과거 자료·보존용 기록 포함)로 계산한다(calcOf).
// 다른 분 입력 반영: 5초 확인(mockRev)에서 변경 번호가 바뀌면 바뀐 응시 줄만 받는다(mockChanged — 내신 naesinChanged 와 같은 방식).
import { shownIn, withTag } from "../../shared/core/same_name";
import { api, token } from "../../shared/core/api";
import { calc, type Calc, fmax, type MockExam, type Num } from "../../shared/core/mock_calc";
import { errMsg, every, toast } from "../../shared/ui/ui";
import { behind } from "../../shared/ui/behind";
import { mySaves, syncGuard } from "../../shared/ui/cell_queue";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { parseRoute } from "../../shared/core/route";
import { sameSubj, subjKey } from "../../shared/core/subject_name";

export type Subj = "math" | "sci";
export const SUBJ_KO: Record<Subj, string> = { math: "수학", sci: "과학" };
export const GRADES = ["초6", "중1", "중2", "중3"];
export interface ExamRow { id: number; school_year: number; round: number; title: string; date: string | null; in_mock_total: boolean; takers: number; updated_at: string; updated_by: string; updated_by_name?: string; /** 시험 판(삭제할 때 본 판으로 보냄). 배포 전 서버면 없음 */ ver?: number }
export interface Item { id: number | null; no: string; area: string; max: number }
export interface Cutoff { id?: number; name: string; math: Num; sci: Num; total?: Num }
export interface Taker {
  id: number; student_id: string | null; taker_name: string; name: string; name_no: number; /** 같은 이름 구별 글 '(…)'(서버 lib/same_name.ts), 없으면 빈 글 */ tag?: string; /** 명부의 학교. 배포 전 서버면 없음 */ school?: string; center_id: number | null; center: string;
  center_kind: string; grade: string; ver: number; keep: boolean; m: Num[]; s: Num[];
}
export interface Exam {
  id: number; school_year: number; round: number; title: string; date: string; conv: { math: string; sci: string }; memo: string;
  areas: Record<Subj, string[]>; in_mock_total: boolean; ver: number;
  revs: Record<Subj, number>; updated_at: string; updated_by: string; updated_by_name?: string;
}
/** own = 실전특강 과목 선생님이 맡은 과목(서버 lib/mock_own.ts) — 그 과목 칸만 고친다. 없으면 제한 없음. 칸마다 고칠 수 있는지는 ownItem */
export interface Sheet { exam: Exam; items: Record<Subj, Item[]>; cutoffs: Cutoff[]; takers: Taker[]; own?: { name: string; key: Subj }[] }
/** 이 문항 칸을 이 계정이 고칠 수 있는 과목인가(서버 ownArea 와 같은 규칙 — 막는 것은 서버, 화면은 미리 잠그기만) */
export const ownItem = (s: Sheet, sb: Subj, it: Item): boolean =>
  !s.own || s.own.some((o) => o.key === sb && (subjKey(o.name) === SUBJ_KO[sb] || sameSubj(it.area, o.name)));
/** mockChanged 응답: 처음·전체(full) = 시험 한 장, 아니면 바뀐 줄만 */
interface Changed extends Partial<Sheet> { full: boolean; at: string; people?: number; ver?: number; revs?: Record<Subj, number>; removed?: number[]; /** 응시자 모두의 구별 글(바뀐 줄이 있을 때) */ same?: Record<string, string> | null; exam?: Exam }

export const M = {
  ws: "", list: null as ExamRow[] | null, err: "", year: 0,
  /** 작업공간 이름(서버가 주는 값) — 성적표 머리 그림 설명·꼬리 글(기관 이름을 코드에 적지 않음) */
  org: "",
  id: 0, sheet: null as Sheet | null, sheetErr: "", loadingId: 0,
  /** 사람이 시험 칸에서 직접 고른 시험 · 보는 화면이 저절로 연 시험(cond.ts carryExam) */
  hand: 0, auto: 0,
  viewers: [] as string[], fresh: "",
  /** 조건 줄(주소 ?c=센터 이름 · g=학년(none = 학년 미입력) · p=1 과거 자료 보기 · s=학생). 화면을 옮겨도 이어진다 */
  center: "", grade: "", showPast: false, stu: "",
  /** 성적표 보기 창이 열려 있음(주소 ?o=1 — 새로 고침·주소 공유로 같은 창이 다시 열림) */
  open: false,
  /** 한 화면 안의 갈래(4줄 탭, 주소 v·m): 성적 입력 수학만·과학만·전체 · 성적 추이 학생·반·센터 */
  view: "math" as Subj | "all", mode: "stu" as "stu" | "class" | "center",
  /** 종합성적의 보기(주소 w=sum · b=견줄 시험 id): 이 시험 | 두 시험 합산 · 비교(pair.ts) */
  pair: false, pairId: 0,
  /** 종합성적에서 고른 반(주소 k, 지금 수강 중인 반 — class_pick.ts). 빈 값 = 전체 */
  cls: "",
  /** 바뀐 줄만 받기의 기준 시각(서버가 준 at) · 그때 응시자들의 명부 판 번호 합(이름 · 학교를 고친 것을 안다. 배포 전 서버면 없음) */
  at: "", people: undefined as number | undefined,
  /** 종합성적이 반 칸을 그리는 동안, 서버가 본 응시자들의 지금 반(줄인 값 — class_pick.ts 가 넣고 비운다). 5초 확인이 새 값을 적는다 */
  clsSum: "",
  stop: null as null | (() => void),
  /** 5초 확인이 돌고 있는 시험(0 = 멈춤). 다른 메뉴로 갔다 돌아오면 화면이 다시 켠다(ensureWatch) */
  watchId: 0,
};
/** 늦게 온 응답 막기(받기 번호·내 저장 번호·저장 중인 수 — shared/ui/cell_queue.ts syncGuard, 내신 입력표와 같은 장치) */
let G = syncGuard();
export const busy = (): boolean => G.inflight > 0;
// 로그인이 바뀌면 5초 확인 표시를 지운다(멈춘 확인은 shared/ui/ui.ts stopLoops) — 다시 로그인해 화면에 들어오면 ensureWatch 가 다시 켠다(5-B 검수 L-1)
token.onChange(() => { M.stop?.(); M.stop = null; M.watchId = 0; });
export function reset(ws: string): void {
  M.stop?.();
  Object.assign(M, { ws, list: null, err: "", year: 0, id: 0, sheet: null, sheetErr: "", loadingId: 0, hand: 0, auto: 0, viewers: [], fresh: "", center: "", grade: "", showPast: false, stu: "", open: false, view: lastView(), mode: "stu", pair: false, pairId: 0, cls: "", at: "", stop: null, watchId: 0 });
  G = syncGuard();
}

/** 주소 조건 ↔ 상태(기본값은 주소에 적지 않음) */
export const qOf = (): Record<string, string | number> => ({ c: M.center, g: M.grade, p: M.showPast ? 1 : 0, s: M.stu, o: M.open ? 1 : 0, v: M.view === "math" ? "" : M.view, m: M.mode === "stu" ? "" : M.mode, w: M.pair ? "sum" : "", b: M.pair && M.pairId ? M.pairId : "", k: M.cls });
export function applyQ(q: Record<string, string>): void {
  M.center = q.c ?? ""; M.grade = GRADES.includes(q.g ?? "") || q.g === "none" ? q.g : ""; M.showPast = q.p === "1"; M.stu = q.s ?? ""; M.open = q.o === "1";
  M.view = q.v === "sci" || q.v === "all" || q.v === "math" ? q.v : lastView();
  if (q.v) rememberView(M.view);
  M.mode = q.m === "class" || q.m === "center" ? q.m : "stu";
  M.pair = q.w === "sum"; M.pairId = Number(q.b) || 0; M.cls = q.k ?? "";
}
/** 성적 입력 보기 갈래는 이 브라우저에 기억(주소에 없을 때 쓰는 값) */
const VKEY = "whub.mock.view";
function lastView(): Subj | "all" { try { const v = localStorage.getItem(VKEY); return v === "sci" || v === "all" ? v : "math"; } catch { return "math"; } }
export function rememberView(v: Subj | "all"): void { try { localStorage.setItem(VKEY, v); } catch { /* 저장 불가 브라우저 */ } }

/** 목록 받기 번호: 나중에 부른 것의 답만 쓴다(뒤에서 받기 listBack 과 저장 뒤 받기가 겹칠 때 앞 답이 새 목록을 덮지 않게) */
let listNo = 0, inList = 0;
/** 목록을 새로 받는 중인지: 주소의 시험이 목록에 없을 때 '없는 시험'이라고 하기 전에 기다린다 */
export const listing = (): boolean => inList > 0;
/** 받았던 목록의 시험 이름: 새 목록에서 빠진 시험을 '보던 시험(…)'으로 말할 때 쓴다 */
const names = new Map<number, string>();
const putList = (rows: ExamRow[]): void => { for (const e of M.list ?? []) names.set(e.id, `${e.round}차 · ${e.title}`); M.list = rows; M.err = ""; };
/** 보던 시험이 새 목록에 없을 때의 글. 다른 시험으로 넘기지 않고 그 자리에 머문다(할 일 목록 143번) */
export const goneText = (id: number, what = "보던 시험"): string => `${what}${names.has(id) ? `(${names.get(id)})` : ""}이 삭제되었거나 목록에 없습니다. 다시 골라 주세요.`;
/** 열어 둔 시험 한 장을 내려놓는다(그 시험이 없어짐): 표와 5초 확인을 멈춘다 */
export function dropSheet(): void { M.stop?.(); Object.assign(M, { stop: null, watchId: 0, id: 0, sheet: null, sheetErr: "", loadingId: 0, viewers: [], fresh: "" }); }
export async function loadList(app: App): Promise<void> {
  const my = ++listNo; inList++;
  const r = await api<{ rows: ExamRow[] }>("mockList").catch((e: unknown) => errMsg(e));
  inList--;
  if (my === listNo) { if (typeof r === "string") { M.err = r; M.list = []; } else putList(r.rows); }
  else if (!M.list) return; // 처음 받는 사이 또 부른 것이 있으면 그 답이 그린다 — 여기서 그리면 목록이 없어 또 받기를 불러, 서로 앞지르며 끝없이 '불러오는 중'이었다
  app.redraw();
}
/** 시험 하나가 아니라 여러 시험을 보는 화면 */
export const WHOLE = new Set(["manage", "trend"]);
const SEEN = newSeen();
/** 다른 메뉴에 다녀왔거나 모의고사 안에서 화면(tab)을 옮겼으면, 보이던 목록을 둔 채 뒤에서 새로 받는다 — 전에는 한 번만 받아 다른 분이 만든 시험 · 고친 이름 · 응시 수가 안 보였다.
 *  보던 시험(id)이 그사이 삭제됐으면 그 화면에 머물며 없다고 알린다(view.ts goneExam). 시험 하나를 보는 화면이 아닌 시험 목록 · 성적 추이에서는 알림 글로 */
export function listBack(app: App, tab: string, id: number): void {
  if (!cameBack(SEEN, tab) || !M.list) return;
  const my = ++listNo, ws = app.ws;
  void behind(() => api<{ rows: ExamRow[] }>("mockList", { ws }), () => my === listNo && M.ws === ws).then((r) => {
    if (!r) return;
    const was = M.list?.find((x) => x.id === id), at = parseRoute();
    putList(r.rows);
    if (was && at.menu === "mock" && Number(at.parts[0]) === id && WHOLE.has(at.parts[1] ?? "") && !r.rows.some((x) => x.id === id)) toast(`${was.round}차 · ${was.title} 시험이 그사이 삭제되어 목록에서 빠졌습니다.`, "bad");
    app.redraw();
  });
}

/** 지금 연 시험을 새로 받았거나 내가 고쳤으면 목록의 그 줄도 같은 판으로 — 내가 고친 것을 '그사이 다른 분이 고침'으로 막지 않게 */
export function listSync(): void {
  const s = M.sheet, row = s && M.list?.find((x) => x.id === s.exam.id);
  if (!s || !row || row.ver == null || s.exam.ver < row.ver) return;
  const { ver, title, school_year, round, in_mock_total } = s.exam;
  Object.assign(row, { ver, title, school_year, round, in_mock_total, takers: s.takers.length });
}

const sheetOf = (r: Changed): Sheet => ({ exam: r.exam!, items: r.items!, cutoffs: r.cutoffs!, takers: r.takers!, own: r.own });
/** keep: 화면을 비우지 않고 다시 받는다(저장 실패 뒤·문항 줄 바뀜 등). 시험 한 장 전체(mockChanged 처음 받기 = mockGet 과 같은 시험 + 기준 시각).
 *  늦게 온 응답이 더 새 값을 덮지 않게(원본 reloadExam L652~L677 과 같은 목적): 받는 사이에 내 저장이 있었거나 저장 중이면 그 응답은 버리고,
 *  저장이 끝난 뒤 한 번 더 받는다. 더 나중에 시작한 받기가 있으면 앞 응답도 버린다.
 *  keep 은 지금 연 시험을 다시 받는 것이다: 늦은 답(5초 확인 · 저장)이 그사이 옮긴 앞 시험을 부르면 하지 않는다(전에는 새로 연 시험의 표가 앞 시험으로 바뀌었다 비워지고, 치던 점수가 없어졌다) */
export async function loadSheet(app: App, id: number, keep = false): Promise<void> {
  if (keep && M.loadingId && M.loadingId !== id) return; // 0 = [다시 시도]를 누른 뒤(지금 연 시험 그대로)
  M.loadingId = id;
  const t = G.begin();
  if (!keep) { M.sheet = null; M.sheetErr = ""; M.fresh = ""; M.viewers = []; } // 앞 시험의 '다른 분이 …' · '지금 같이 보는 분'이 다른 시험에 남아 보이지 않게
  try {
    const r = await api<Changed>("mockChanged", { id });
    const f = t.fresh(keep && !!M.sheet); // 받는 사이 내 저장이 끼었으면 이 응답은 옛 값일 수 있음 → 버리고 다시(저장 중이면 저장이 끝난 뒤)
    if (f === "stale" || M.loadingId !== id) return;
    if (f === "later") { void loadSheet(app, id, true); return; }
    M.sheet = sheetOf(r); M.at = r.at; M.people = r.people; M.id = id; M.sheetErr = ""; owed = false;
  } catch (e) { if (t.fresh(false) === "use" && M.loadingId === id) M.sheetErr = errMsg(e); }
  watch(app, id); // 다시 그리기 전에 켬: 그리기는 바로 돌아 ensureWatch 가 '멈춤'으로 보고 한 번 더 받던 것을 막음(내신 state.ts 와 같음)
  app.redraw();
}

const FRESH = "다른 분이 입력한 내용을 반영했습니다";
/** 보내는 중이거나 답을 못 받아 보관한 내 칸의 글(열쇠 = 시험:응시 줄:문항, 학년은 grade). input_save.ts 가 넣는다 */
let heldOf: (key: string) => string | undefined = () => undefined;
export const onHeld = (f: typeof heldOf): void => { heldOf = f; };
/** 내 저장 가운데 바뀐 값을 화면 자료에 스스로 얹지 않는 것(설정 · 되돌리기 등)이 있어, 다음에 받는 자료에 내 것이 섞여 있음 */
let owed = false, long = 0;
const bare = (e: Exam): string => JSON.stringify({ ...e, ver: 0, revs: 0, updated_at: "", updated_by: "", updated_by_name: "" });
/** 받은 시험(n)에 화면(o)과 다른 값이 있는지. 내가 저장한 값은 이미 화면에 있으므로 다르면 다른 분이 바꾼 것이다 —
 *  변경 번호만 보고 알리면, 확인이 내 저장의 답보다 먼저 돌아왔을 때 내 저장을 남이 한 일로 알렸다. 답을 못 받은 내 칸은 값이 내가 쓴 것과 같으면 내 것 */
function othersIn(o: Sheet, n: Sheet): boolean {
  if (o === n) return false;
  if (bare(o.exam) !== bare(n.exam) || JSON.stringify([o.items, o.cutoffs]) !== JSON.stringify([n.items, n.cutoffs]) || o.takers.length !== n.takers.length) return true;
  const was = new Map(o.takers.map((t) => [t.id, t])), id = o.exam.id;
  const mine = (t: Taker, k: number | string | null, v: Num | string): boolean => { const raw = heldOf(`${id}:${t.id}:${k}`); return raw != null && (typeof v === "number" ? Math.round(Number(raw) * 10) / 10 === v : raw === (v ?? "")); };
  return n.takers.some((t) => {
    const a = was.get(t.id);
    if (!a || a.name !== t.name || a.name_no !== t.name_no || a.center !== t.center || (a.grade !== t.grade && !mine(t, "grade", t.grade))) return true;
    return (["math", "sci"] as const).some((sb) => { const x = sb === "math" ? a.m : a.s; return (sb === "math" ? t.m : t.s).some((v, i) => (v ?? null) !== (x[i] ?? null) && !mine(t, n.items[sb][i]?.id ?? null, v)); });
  });
}

/** 다른 분이 바꾼 줄만 받아 합친다(mockChanged). 문항 줄이 바뀐 경우 등은 서버가 시험 한 장 전체를 준다(full). 늦은 응답은 loadSheet 와 같은 규칙으로 버린다.
 *  tell = 다른 분이 바꾼 것이 있으면 화면에 알린다(5초 확인 · 내 저장이 끝난 뒤 미뤄 둔 받기) */
export async function syncSheet(app: App, id: number, tell = false): Promise<void> {
  const s0 = M.sheet;
  if (!s0 || M.id !== id || !M.at) { await loadSheet(app, id, true); return; }
  const t = G.begin();
  let r: Changed;
  try { r = await api<Changed>("mockChanged", { id, since: M.at, ver: s0.exam.ver, people: M.people }); } catch { return; }
  const f = t.fresh(true);
  if (f === "stale" || M.id !== id || !M.sheet) return;
  if (f === "later") { void syncSheet(app, id, tell); return; }
  const s = M.sheet;
  if (r.full) M.sheet = sheetOf(r);
  else {
    const gone = new Set(r.removed ?? []), got = new Map((r.takers ?? []).map((x) => [x.id, x]));
    const takers = s.takers.filter((x) => !gone.has(x.id) && !got.has(x.id)).concat([...got.values()]).sort((a, b) => a.id - b.id)
      .map((x) => { const tag = r.same?.[x.student_id ?? ""] ?? ""; return !r.same || tag === (x.tag ?? "") ? x : { ...x, tag }; }); // 응시자가 늘거나 줄면 다른 줄의 구별 글도 바뀐다
    M.sheet = r.exam ? { exam: r.exam, items: r.items ?? s.items, cutoffs: r.cutoffs ?? s.cutoffs, takers, own: r.own } : { ...s, exam: { ...s.exam, revs: r.revs ?? s.exam.revs }, takers, own: r.own };
  }
  M.at = r.at; M.people = r.people;
  if (tell && !owed && !long && othersIn(s, M.sheet)) M.fresh = FRESH;
  owed = false;
  app.redraw();
}

/** 내 저장(칸·붙여넣기·학년·설정)을 감싼다: 저장 번호를 올리고, 끝난 뒤 미뤄 둔 다시 받기를 한다.
 *  put = 부른 쪽이 답의 값을 곧바로 화면 자료에 얹는 저장(점수 · 학년 · 붙여넣기). 아니면 다음에 받는 자료에 내 것이 섞인다(owed) */
export async function saving<T>(app: App, fn: () => Promise<T>, put = false): Promise<T> {
  if (!put) owed = true;
  try { return await G.saving(fn, () => { if (M.id) void syncSheet(app, M.id, true); }); }
  finally { if (!put) owed = true; } // 보내는 사이 시험을 새로 열면 위의 표시가 지워진다(엑셀 가져오기 도중에 그 시험을 엶)
}

/** 오래 걸리는 내 일(엑셀 가져오기): 그사이 다시 받기와 다른 일은 그대로 하되, 내가 넣은 것을 다른 분이 한 일로 알리지 않는다 */
export async function longWork<T>(fn: () => Promise<T>): Promise<T> {
  long++;
  try { return await fn(); } finally { long--; owed = true; }
}
/** 지울 시험에 지금 들어 있는 점수(칸 수 · 변경 번호). 점수는 시험 판(ver)을 올리지 않아, 서버의 판 견주기만으로는 목록을 연 뒤 다른 분이 넣은 점수를 모른 채 지운다 */
interface Scored { n: number; sig: string }
export async function scoredNow(id: number): Promise<Scored> {
  const s = await api<Sheet>("mockGet", { id });
  return { n: s.takers.reduce((a, t) => a + [...t.m, ...t.s].filter((v) => v != null).length, 0), sig: JSON.stringify(s.exam.revs) };
}
export const DEL_MOVED = "그사이 다른 분이 이 시험을 고쳐 삭제하지 않았습니다. 바뀐 내용을 확인한 뒤 다시 삭제해 주세요."; // 서버(mockDelete)와 같은 글
/** 시험 id 를 떠나 다른 시험을 골랐나. 고른 시험의 자료가 오는 중이면 M.id 는 아직 앞 시험이라 loadingId 로 본다(0 = [다시 시도]를 누른 뒤) */
export const movedFrom = (id: number): boolean => (M.loadingId || M.id) !== id;
/** 누르고 기다리는 사이 다른 시험 · 다른 화면 · 다른 조건으로 옮겨 하려던 일을 그만둘 때의 알림: 누른 때 불러 두고(옮긴 뒤에는 앞 시험의 이름을 모를 수 있음) 그만둘 때 부른다. id = 하려던 시험, did = 하지 않은 일('…하지 않았습니다')
 *  전에는 말없이 그만두어, 표를 붙여넣은 분은 들어간 줄 알았다(할 일 174번). 글은 존칭·오타 검사(analysis/spell.ts)와 같은 꼴이고 [닫기]까지 남는다. 노란 알림(warn)은 [닫기]가 흰 글자라 보이지 않아 보통 알림으로 */
export function leftExam(did: string, id = M.id): () => void {
  const path = () => location.hash.split("?")[0], was = M.loadingId || M.id, at = path(), e = M.sheet?.exam.id === id ? M.sheet.exam : M.list?.find((x) => x.id === id);
  return () => toast(`${e ? `[${e.school_year}학년도 ${e.round}차] ` : ""}${movedFrom(was) ? "다른 시험을 고르셔서" : path() !== at ? "화면을 옮기셔서" : "조건을 바꾸셔서"} ${did}.`, "", { away: true, keep: true });
}
/** 시험 [삭제]를 묻기 전: 방금 고친 것이 저장될 때까지 기다린 뒤 지금 점수를 센다. 그사이 다른 화면으로 갔거나(알린다) [삭제]를 또 눌렀으면 null(확인 창이 엉뚱한 화면에 · 두 번 뜨지 않게) */
let asking = false;
export async function savedFirst(id: number): Promise<Scored | null> {
  const at = location.hash, left = leftExam("시험을 삭제하지 않았습니다", id);
  if (asking) return null;
  asking = true;
  try { await mySaves(() => (busy() ? 1 : 0)); const r = await scoredNow(id); if (location.hash === at) return r; left(); return null; } finally { asking = false; }
}

/** 화면에 들어올 때마다: 이 시험의 5초 확인이 멈춰 있으면(다른 메뉴에 다녀옴) 새로 받고 다시 켠다 */
export function ensureWatch(app: App, id: number): void {
  if (M.watchId !== id && M.sheet && M.id === id && M.loadingId === id) { M.watchId = id; void syncSheet(app, id).then(() => watch(app, id)); }
}

/** 5초마다 변경 번호 확인 + 함께 보는 중 신호. 다른 사람이 바꿨으면 바뀐 줄만 받는다(쓰던 칸은 drafts 가 지킨다). 다른 시험·다른 메뉴로 가면 멈춘다. */
function watch(app: App, id: number): void {
  M.stop?.();
  M.watchId = id;
  M.stop = every(5000, async () => {
    if (M.id !== id || parseRoute().menu !== "mock") { if (M.watchId === id) M.watchId = 0; return false; }
    const r = await api<{ ver: number; revs: Record<Subj, number>; viewers: string[]; people?: number; classes?: string }>("mockRev", { id, ping: true, ...(M.clsSum ? { classes: true } : {}) });
    if (M.loadingId && M.loadingId !== id) return true; // 답을 기다리는 사이 다른 시험을 엶: 새 시험의 것과 견주지 않는다(멈출지는 다음 차례에 위에서 정함)
    const s = M.sheet;
    const changed = !!s && (r.ver !== s.exam.ver || r.revs.math !== s.exam.revs.math || r.revs.sci !== s.exam.revs.sci);
    const vChanged = r.viewers.join() !== M.viewers.join() || (!!M.clsSum && !!r.classes && r.classes !== M.clsSum);
    if (M.clsSum && r.classes) M.clsSum = r.classes;
    M.viewers = r.viewers;
    if (changed || (s && r.people !== undefined && M.people !== undefined && r.people !== M.people)) { await syncSheet(app, id, changed); return true; } // 알릴지는 받은 값을 보고 정한다. 명부에서 이름 · 학교만 고친 것은 점수 입력이 아니라 알리지 않고 바꿔 보인다
    if (s && !busy()) owed = false; // 화면이 서버와 같은 판
    if (vChanged) app.redraw();
    return true;
  });
}

/** 내가 저장해서 오른 시험 ver 는 내 화면에도 반영(하나만 올랐을 때만 — 그사이 다른 분 저장이 끼었으면 5초 확인이 다시 받는다) */
export function myVer(v: number | undefined): void {
  const s = M.sheet;
  if (s && v != null && v === s.exam.ver + 1) s.exam.ver = v;
}

/** 계산 파일 입력(서버 lib/mock_data.ts toCalc 와 같은 모양: 이름 칸 = #응시 줄 번호) */
export function toCalc(s: Sheet): MockExam {
  const it = (x: Item) => ({ no: x.no, area: x.area, max: x.max });
  return {
    config: { math: { areas: s.exam.areas.math, items: s.items.math.map(it) }, sci: { areas: s.exam.areas.sci, items: s.items.sci.map(it) }, conv: s.exam.conv,
      cutoffs: s.cutoffs.map((c) => ({ name: c.name, math: c.math, sci: c.sci })) },
    students: s.takers.map((t) => ({ name: `#${t.id}`, center: t.center, grade: t.grade, m: t.m, s: t.s })),
  };
}
const memo = new WeakMap<Sheet, Calc>();
/** 계산은 늘 시험 전체 응시 줄로(조건 줄로 거르지 않음) */
export function calcOf(s: Sheet): Calc { let k = memo.get(s); if (!k) { k = calc(toCalc(s)); memo.set(s, k); } return k; }
export const dropCalc = (s: Sheet) => memo.delete(s);
/** 학생 넣기 · 응시자 삭제의 답(시험 한 장)을 얹는다. 답을 기다리는 사이 내가 저장한 칸은 그 답에 옛 값으로 들어 있을 수 있어, 화면에 있던 줄의 점수 · 학년은 그대로 두고 줄만 더하거나 뺀다.
 *  변경 번호도 화면 것을 두어, 다른 분이 바꾼 것이 있으면 5초 확인이 받아 온다. 문항이 바뀌었으면 칸 자리가 달라 답을 그대로 쓴다 */
export function layTakers(n: Sheet): void {
  const s = M.sheet, ids = (x: Sheet) => JSON.stringify([x.items.math, x.items.sci].map((a) => a.map((i) => i.id)));
  if (!s || s.exam.id !== n.exam.id || ids(s) !== ids(n)) { M.sheet = n; return; }
  const was = new Map(s.takers.map((t) => [t.id, t]));
  M.sheet = { ...n, exam: { ...n.exam, revs: s.exam.revs }, takers: n.takers.map((t) => { const a = was.get(t.id); return a ? { ...t, m: a.m, s: a.s, grade: a.grade, ver: a.ver } : t; }) };
}
/** 설정 표 붙여넣기의 답을 화면 자료에 얹는다(줄은 번호로 찾음 — 그사이 더하거나 지운 줄은 이어서 받는 시험 한 장이 맞춘다) */
export function layPasted(x: Pick<Sheet, "items" | "cutoffs">): void {
  const s = M.sheet;
  if (!s) return;
  for (const [mine, got] of [[s.items.math, x.items.math], [s.items.sci, x.items.sci], [s.cutoffs, x.cutoffs]] as { id?: number | null }[][][]) for (const y of mine) Object.assign(y, got.find((z) => z.id === y.id));
  dropCalc(s);
}

export const isPast = (t: Taker): boolean => t.keep || t.center_kind === "past";
/** 보존용 기록·과거 자료용 센터 줄은 '과거 자료 보기'를 켤 때만 보인다(계산에는 늘 들어간다, INV-04) */
export const visible = (t: Taker): boolean => M.showPast || !isPast(t);
/** 조건 줄의 학년 고르기에 맞는지(none = 학년 미입력) */
export const gradeOk = (g: string): boolean => !M.grade || (M.grade === "none" ? !g : g === M.grade);
/** 화면에 보일 줄: 과거 자료 보기 · 센터 · 학년(조건 줄). 계산 입력은 거르지 않는다 */
export const shown = (t: Taker): boolean => visible(t) && (!M.center || t.center === M.center) && gradeOk(t.grade);
export const labelOf = (t: Taker): string => t.keep ? (t.name || "보존용 기록") : withTag(t.name, t.tag);
/** 학교 · 센터 칸이 따로 있는 표의 이름: 옆 칸에 보이는 학교 · 센터는 이름에 다시 붙이지 않는다(번호만 남는다) */
export const nameIn = (t: Taker): string => t.keep ? labelOf(t) : shownIn({ name: t.name, same_tag: t.tag ?? "" }, { school: t.school, center: t.center });
/** 성적표 종이에 따로 적을 학교: 이름이 같은 학생을 학교로 가를 때만(이름에는 붙이지 않음). 다른 종이는 그대로 */
export const paperSchool = (t: Taker): string => (!t.keep && t.school && nameIn(t) !== shownIn({ name: t.name, same_tag: t.tag ?? "" }, { center: t.center }) ? t.school : "");
/** 학생 고르기 값(주소 s): 명부 학생은 학생 번호(성적 추이와 같은 값), 보존용 기록은 't응시 줄 번호' */
export const stuKey = (t: Taker): string => t.student_id ?? `t${t.id}`;
/** 숫자 칸의 글 → 보낼 값. 숫자로 읽히지 않는 글('95점')은 글 그대로 보내 서버가 거절하게 한다(NaN 은 보낼 때 null 이 되어 있던 값이 지워졌다) */
export const numIn = (raw: string): number | string | null => { const t = raw.trim(), n = Number(t); return t === "" ? null : Number.isFinite(n) ? n : t; };
/** 만점 줄의 글: 그 시험에서 보지 않는 과목(문항이 없어 만점 0)은 0 이 아니라 '-'(평균 줄 · 엑셀과 같은 규칙 — 총괄 지시 12-29) */
export const maxText = (mx: number): string => (mx > 0 ? fmax(mx) : "-");
