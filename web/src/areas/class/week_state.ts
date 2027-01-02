// 실전특강 › 주간 기록의 자료 · 칸 저장(week.ts 가 그리고, week_more.ts 가 항목별 · 입력 현황 · 붙여넣기를 그림).
//   읽기(weekStatus · weekSheet · weekItemGrid)와 칸 저장 줄(recordSave · reviewSave — shared/ui/cell_queue, 옛 성적 입력 weekly.ts 와 같은 장치).
import { api, ApiError } from "../../shared/core/api";
import { behind } from "../../shared/ui/behind";
import { josa } from "../../shared/core/josa";
import { href } from "../../shared/core/route";
import { cellQueue, type Held, sayHeld } from "../../shared/ui/cell_queue";
import { drafts } from "../../shared/ui/drafts";
import { seenPick, seePick } from "../../shared/ui/pick_seen";
import { failHandled } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { errMsg, toast } from "../../shared/ui/ui";
import { askCell } from "../../shared/ui/conflict";
import type { App } from "../../shell/app";
import { freshStart, newFresh } from "../../shell/fresh";
import { saving, track } from "./busy";
import { isCode, NOT_MINE } from "./log";
import { addDays, daySpans, hit, monday, nowOf, type Span, wordOf } from "./open_at";
import { otherOk } from "./own_ask";
import { dupName, S, staffName, termDirty, today } from "./state";
import { five } from "./week_paste";

export const AREA = "scores_weekly";
export interface Wk { id: number; no: number; label: string; from: string; to: string }
export interface St { id: string; name: string; name_no: number; center_id: number | null; school_name: string }
export type Field = "att" | "book" | "beh" | "nt" | "hw" | "act" | "test";
/** 이 학기 셈 방식(평가·경보 기준). 칸은 어느 학기나 같고(원장님 답 12-31) 발표에 넣는 값만 다름: count = 횟수 · grade = 0~5점(전에 든 A · B · C 는 서버가 5 · 3 · 1 로 읽어 줌).
 *  test = review 면 테스트 점수를 복습 테스트와 함께 평균 · act_pt = 발표 1회 점수(count) · 과제 환산 */
export interface Modes { act: "grade" | "count"; test: "review" | "week"; hw_scale: Record<string, number>; act_pt?: number; /** 이 학기에 따로 정한 기준인가 */ own?: boolean }
export interface Row { student: St; from_week: number | null; paused: boolean; att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act: number | null; test: number | null; ver: number; /** 테스트 칸이 평균에서 뺀 복습 점수 */ test_cut?: boolean;
  /** 반을 옮겼지만 새 반에 그날 이 과목 수업이 없어 이 장에 남은 기록이 있는 학생 */ moved_out?: boolean }
export interface Mark { student_id: string; score: number | null; state: string; ver: number }
export interface Sheet {
  week: Wk; on_date: string; cell: { session_id: number; class_id: number; subject_id: number; staff_id: string | null; on_date: string; start_t: string } | null;
  more_cells: { session_id: number; on_date: string; start_t: string; staff_id: string | null }[];
  /** 그 주 이 반 · 과목 수업 칸 모두(날짜 · 시작 순). 둘 이상이면 조건 줄에 회차 고르기 */
  sessions?: { session_id: number; on_date: string; start_t: string; staff_id: string | null }[];
  rows: Row[]; review: { no: number; rows: Mark[] }[]; fill: { done: number; total: number }; mine: boolean; can_edit: boolean; modes: Modes;
}
export type Item = Field | "review";
/** 항목별 한 칸의 회차 하나(한 주 2회면 칸 안에 둘) */
export interface GCell { session_id: number; v: string | number | boolean | null; ver: number; member: boolean; paused: boolean; /** 그 수업에 결석(과제 항목에서만 — 과제를 D 로 셈) */ abs?: boolean; /** 평균에서 뺀 복습 점수(테스트 항목에서만) */ cut?: boolean }
export interface GRow { student: St; /** 옮긴 뒤에도 이 장에 남은 기록이 있음 */ moved_out?: boolean; member: boolean[]; paused: boolean[]; values: (string | number | boolean | null)[]; vers: number[]; score: number | null; states?: string[]; sessions?: (number | null)[]; cells?: GCell[][];
  /** 옮겨 온 횟수(날짜 없음 — 출결 · 교재 · 태도 항목에서만, 0 이 아닐 때만) */
  car?: { abs?: number; late?: number; book?: number; beh?: number } }
export interface Grid { item: Item; modes: Modes; weeks: { week: Wk; session_id: number | null; sessions?: { session_id: number; on_date: string; start_t: string }[] }[]; rows: GRow[]; review_n?: number }
export interface Status { weeks: Wk[]; cols: { class_id: number; subject_id: number; staff_id: string | null }[]; cells: { week_id: number; class_id: number; subject_id: number; session_id: number | null; sessions?: number; done: number; total: number; /** 그 주에 맡은 선생님 */ staff_ids?: string[] }[]; modes: Modes; me_staff: string | null; no_week?: number; todo?: { n: number; week: number; subject: number } }

/** 칸 이름(화면에 보이는 말) */
export const KO: Record<Field, string> = { att: "출결", book: "교재 미지참", beh: "태도 지적", nt: "노트 미흡", hw: "과제", act: "발표", test: "테스트" };
/** 항목별 보기의 항목: 어느 학기나 같은 칸, 복습 테스트로도 세는 학기는 회마다 점수를 고치는 보기를 더함 */
export const itemsOf = (m: Modes | undefined): [Item, string][] => [["att", "출결"], ["book", "교재 미지참"], ["beh", "태도 지적"], ["hw", "과제"],
  ["act", "발표"], ["test", "테스트"], ...(m?.test === "review" ? [["review", "복습 테스트"] as [Item, string]] : [])];
/** 과제 등급의 점수를 5점 만점으로(원장님 답 12-31 "그냥 5, 3, 1, 0점으로"). 저장 · 셈은 100점 기준 그대로(÷ 20 이라 결과가 같음) */
export const hwFive = (v: unknown): string => (v == null ? "-" : String(Math.round(Number(v) / 20 * 100) / 100));
/** 과제 점수 한 줄(이 학기가 쓰는 기준의 hw_scale — own = 학기에 따로 정함) */
export const hwLine = (m: Modes | undefined) => `과제 점수: ${["A", "B", "C", "D"].map((g) => { const v = hwFive(m?.hw_scale?.[g]); return `${g} ${v === "-" ? v : `${v}점`}`; }).join(" · ")}(5점 만점)`;
/** 화면에 보이고 셈에 드는 과제(서버 lib/week_default.ts hwOf 와 같은 규칙): 결석이면 D, 비었으면 B */
export const hwOf = (hw: string, att: string): string => (att === "결석" ? "D" : hw || "B");
export const DEF_TIP = "넣지 않은 칸 — 기본값으로 셉니다";
export const ABS_TIP = "결석이라 과제는 D 로 셉니다. 넣은 과제는 그대로 남아 있고, 결석을 풀면 다시 셉니다";
/** 표 바로 위 한 줄: 학기마다 다른 것은 발표에 넣는 값뿐이라 그것과 셈만 적는다(총괄 결정 12-30 · 12-31) */
export const wayLine = (m: Modes) => `이 학기는 발표를 ${five(m) ? "0~5점으로" : "횟수로"}, 테스트를 점수로 넣습니다.`;
export const actLine = (m: Modes | undefined) => (five(m) ? "발표 점수 = 넣은 값의 평균 × 20" : `발표 점수 = 횟수 × ${m?.act_pt ?? 5}(100까지)`);
/** 노트 미흡 칸 이름은 과목에 따라(평가의 칸 이름과 같게): 수학 = 오답노트, 과학 = 이론노트 */
export const ntWord = (sub: number): string => { const c = S.meta?.subjects.find((x) => x.id === sub)?.category; return c === "수학" ? "오답노트 미흡" : c === "과학" ? "이론노트 미흡" : KO.nt; };
/** 항목 하나의 학기 점수 칸 머리: 출결 점수(이번 학기) */
export const itemScore = (i: Item): string => `${{ att: "출결", book: "교재", beh: "태도", hw: "과제", act: "발표", test: "테스트", review: "복습", nt: "노트" }[i]} 점수(이번 학기)`;
export const VIEWS = [["now", "한 주씩 쓰기"], ["item", "한 항목씩 쓰기"], ["fill", "안 쓴 곳 보기"]] as const;
export type View = typeof VIEWS[number][0];

export const W = { skey: "", sdirty: -1, /** 주차 목록을 받는 중인 수 */ sbusy: 0, st: null as Status | null, serr: "", key: "", ksid: 0, sheet: null as Sheet | null, err: "", gkey: "", grid: null as Grid | null, gerr: "", saved: "", /** 붙여넣기 창에서 마지막에 고른 항목(다음에 열 때 그대로). 붙여넣은 글과 알림은 창마다 따로 — pasteDialog */ pf: "hw" as Field };
/** 다른 화면(홈 숫자 등)이 다시 불러오도록 알리는 표시(저장할 때마다 바뀜) */
export const weeklyDirty = { n: 0 };
/** 이름 옆 구별 글이 바뀜(enter.ts). 이름에 그 글을 붙여 둔 화면(반별 성적 · 학생 리포트)만 듣고 다시 받는다 — 무거운 셈(관리 대상)은 다시 시키지 않는다 */
export const tagDirty = { n: 0 };
/** 평가·경보 기준이 바뀜: 받아 둔 주간 기록 표는 옛 셈 방식의 칸(발표 횟수 ↔ 0~5점) · 환산 글이라 버리고, 다음에 열 때 다시 받는다 */
export const rulesChanged = (): void => { weeklyDirty.n++; W.key = ""; W.sheet = null; W.gkey = ""; W.grid = null; };
/** 저장이 끝난 칸의 값(항목 117 A37). 저장이 끝나면 보내는 줄(RQ)에서 빠지는데, 새 표가 오기 전까지는 옛 표 값('-')이 보였다.
 *  또 앞 칸 저장 뒤 떠난 표 받기가 뒤 칸 저장보다 늦게 오면 뒤 칸을 옛 값으로 덮었다. 그래서 저장이 끝난 값을 차례 번호와 함께 들고,
 *  지금 표가 그 저장보다 먼저 떠난 받기면(표의 번호 < 저장 번호) 들고 있는 값을 보인다. 그 뒤에 떠난 표가 오면 서버 값이 맞으므로 버린다 */
const LOCAL = { seq: 0, at: 0, v: new Map<string, { raw: string; seq: number }>() };
function loadedAt(at: number): void {
  LOCAL.at = at;
  for (const [k, x] of LOCAL.v) if (x.seq <= at) LOCAL.v.delete(k);
}
const keep = (key: string, raw: string) => { LOCAL.v.set(key, { raw, seq: ++LOCAL.seq }); };
/** 저장이 끝났고 지금 표보다 새 값(없으면 undefined) */
export const fresh = (key: string): string | undefined => { const x = LOCAL.v.get(key); return x && x.seq > LOCAL.at ? x.raw : undefined; };
/** 숫자 칸의 '저장된 값': 지금 표보다 새로 저장한 값이 있으면 그것 */
export const savedVal = (key: string, saved: string): string => fresh(key) ?? saved;

// ---- 읽기 ----
/** 주간 기록 목록 자료의 열쇠: 학기 + 학기 자료가 바뀐 횟수(termDirty) */
export const statusKey = (term: number) => `${term}:${termDirty.n}`;
/** keep = 보이는 표를 두고 새로 받음(같은 학기 — 칸을 넣은 뒤 입력 현황 수만 새로) */
export async function loadStatus(app: App, term: number, keep = false): Promise<void> {
  const k = statusKey(term), got = freshStart(STAT);
  W.skey = k; W.serr = ""; W.sdirty = weeklyDirty.n; W.sbusy++;
  if (!keep) W.st = null;
  try { const d = await api<Status>("weekStatus", { term_id: term }); if (W.skey === k) { W.st = d; got(); } }
  catch (e) { if (W.skey === k && !(e instanceof ApiError && e.status === 401)) W.serr = errMsg(e); }
  W.sbusy--;
  app.redraw();
}
/** 다른 메뉴 · 다른 화면에 다녀옴: 보이던 주 고르는 칸을 둔 채 뒤에서 새로 받는다(그사이 다른 분이 처음 기록을 넣은 주의 '기록 있음' · 새 주차) */
export async function refreshStatus(app: App): Promise<void> {
  const k = W.skey, was = W.st, n = weeklyDirty.n, got = freshStart(STAT);
  W.sbusy++;
  const d = await behind(() => api<Status>("weekStatus", { term_id: S.termId }), () => W.skey === k && W.st === was);
  W.sbusy--;
  if (d) { W.st = d; W.sdirty = n; got(); }
  app.redraw();
}
/** sid = 주소에서 고른 회차(0 = 그 주 첫 회차) */
/** 이 표들을 본 뒤 다른 화면에서 저장이 있었으면 돌아올 때 새로 받는다(shell/fresh.ts) — 반편성에서 그만둠 · 그만둔 날 · 반 · 휴회를 고치고 보던 주로 돌아와도 새로 고칠 때까지 옛 명단이던 것(걷기 01-01) */
export const SHEET = newFresh(), GRID = newFresh(), STAT = newFresh();
export const sheetKey = (cls: number, sub: number, wk: number, sid = 0) => `${S.termId}:${cls}:${sub}:${wk}:${sid}`;
export async function loadSheet(app: App, cls: number, sub: number, wk: number, keep = false, sid = W.ksid): Promise<void> {
  const k = sheetKey(cls, sub, wk, sid), at = LOCAL.seq, got = freshStart(SHEET);
  W.key = k; W.err = ""; W.ksid = sid;
  if (!keep) { W.sheet = null; BLOCKED.clear(); }
  RF.n++;
  try { const d = await api<Sheet>("weekSheet", { term_id: S.termId, class_id: cls, subject_id: sub, week_id: wk, ...(sid ? { session_id: sid } : {}) }); if (W.key === k) { W.sheet = d; loadedAt(at); got(); } }
  catch (e) {
    if (W.key !== k || (e instanceof ApiError && e.status === 401)) return;
    if (W.sheet) toast(`표를 새로 받지 못했습니다(${errMsg(e)}). 보이는 표는 그대로 둡니다.`, "bad"); else W.err = errMsg(e);
  } finally { got1(app); }
  app.redraw();
}
export const gridKey = (cls: number, sub: number, item: Item) => `${S.termId}:${cls}:${sub}:${item}`;
export async function loadGrid(app: App, cls: number, sub: number, item: Item, keep = false): Promise<void> {
  const k = gridKey(cls, sub, item), at = LOCAL.seq, got = freshStart(GRID);
  W.gkey = k; W.gerr = "";
  if (!keep) W.grid = null;
  RF.n++;
  try { const d = await api<Grid>("weekItemGrid", { term_id: S.termId, class_id: cls, subject_id: sub, item }); if (W.gkey === k) { W.grid = d; loadedAt(at); got(); } }
  catch (e) {
    if (W.gkey !== k || (e instanceof ApiError && e.status === 401)) return;
    if (W.grid) toast(`표를 새로 받지 못했습니다(${errMsg(e)}). 보이는 표는 그대로 둡니다.`, "bad"); else W.gerr = errMsg(e);
  } finally { got1(app); }
  app.redraw();
}
/** 저장 뒤 지금 표를 새로 받는다. 받는 중이면 새로 보내지 않고 끝난 뒤 한 번만 더(칸을 빨리 넣어도 표 요청이 쌓이지 않게 — 걷기 12-22).
 *  n = 표(주차별 · 항목별)를 받는 중인 수. 화면을 처음 열거나 돌아와서 받는 것도 센다 — 그 답에는 방금 저장한 것이 없을 수 있는데, 표가 아직 비어 있다고 건너뛰어 옛 점수가 남던 것(할 일 156번) */
const RF = { n: 0, again: false };
export function refresh(app: App): void {
  if (RF.n) { RF.again = true; return; }
  const r = app.route.parts;
  const cls = Number(r[3]) || 0, sub = Number(r[4]) || 0;
  if (r[2] === "item" && W.grid) void loadGrid(app, cls, sub, W.grid.item, true);
  else if (r[2] === "now" && W.sheet) void loadSheet(app, cls, sub, W.sheet.week.id, true);
}
/** 표 하나를 다 받음(실패 포함): 받는 사이 끝난 저장이 있으면 지금 표를 한 번 더 */
function got1(app: App): void {
  RF.n--;
  if (!RF.n && RF.again) { RF.again = false; refresh(app); }
}

// ---- 칸 저장(보관 · 다시 보내기 — 옛 성적 입력 weekly.ts 와 같은 장치) ----
export const D = drafts();
export const UI = { pend: 0, failed: false };
export const hm = () => new Date().toTimeString().slice(0, 5);
/** rec = 주간 기록 칸(recordSave), rev = 복습 테스트 칸(reviewSave — f = score). wk = 그 칸의 주(충돌 때 그 주 표를 받아 두 값을 보임, 모르면 알림만) */
export interface Q extends Held { app: App; t: "rec" | "rev"; sid: number; cid: number; sub: number; st: string; f: string; no: number; wk?: number }
export const qKey = (t: string, a: number | string, cid: number, st: string, f: string) => `${t}:${a}:${cid}:${st}:${f}`;
/** 복습 테스트 칸의 자리: 학기 · 과목 · 차수(같은 반 · 같은 학생의 다른 학기 · 다른 과목 칸과 섞이지 않게 — 저장을 기다리는 값이 그쪽 표에 보이고 서로 덮던 것, 틀110) */
export const revAt = (sub: number, no: number, term = S.termId): string => `${term}-${sub}-${no}`;
export const recValue = (f: string, raw: string): unknown => (f === "book" ? raw === "true" : raw === "" ? null : f === "beh" || f === "act" || f === "test" ? Number(raw) : raw);
/** 답을 잃은 저장이 넣었을 값(다음 저장의 from): 복습은 점수만 견준다(reviewSave — 안 본 칸에 점수를 넣으면 서버가 응시로 바꿈) */
const putAs = (q: Q): unknown => (q.t === "rec" ? recValue(q.f, q.raw) : { score: q.raw === "" ? null : Number(q.raw) });
export const RQ = cellQueue<Q>({
  what: "주간 기록", was: putAs,
  put: async (q) => {
    if (q.t === "rec") {
      const r = await api<{ ver: number; value: unknown }>("recordSave", { session_id: q.sid, class_id: q.cid, student_id: q.st, field: q.f, value: recValue(q.f, q.raw), from: q.before });
      // 빈 출결에 '출석'을 고르면 옛 서버는 같은 뜻(빈 출결 = 출석)이라 그대로 두었다(값 null). 그때도 고른 글은 화면에 남긴다(항목 117 A37).
      //   지금 서버는 저장한다(셋째 찾기 시험 A37 — 'N명 입력'이 늘게). 서버 함수를 배포하기 전 화면을 위해 남겨 둔다
      if (r.value == null && q.raw !== "") PICKED.set(q.key, q.raw); else PICKED.delete(q.key);
      D.saved(q.key, q.raw); keep(q.key, q.raw); weeklyDirty.n++;
      return r.value;
    }
    const body: Record<string, unknown> = { term_id: q.exam, subject_id: q.sub, student_id: q.st, no: q.no, from: q.before, score: q.raw === "" ? null : Number(q.raw), ...(q.sid ? { session_id: q.sid } : {}) };
    const r = await api<{ conflict?: boolean; score: number | null; state: string; ver: number }>("reviewSave", body);
    if (r.conflict) throw new ApiError("이 칸을 그사이 다른 분이 바꿨습니다. 새 값을 확인한 뒤 다시 넣어 주세요.", "cell_conflict", 409);
    D.saved(q.key, q.raw); keep(q.key, q.raw); weeklyDirty.n++;
    return { score: r.score };
  },
  dropped: (q) => D.drop(q.key),
  skipped: (q) => D.saved(q.key, q.raw),
  // 다시 보내지 않고 버린 칸: 지금 표를 새로 받아 서버 값으로 되돌리고, 그사이 다른 분이 바꿨으면 두 값을 보여 고르게 한다(옛 성적 입력과 같음 — PR #80 검수 R-1)
  failed: async (q, e) => {
    UI.failed = true;
    const here = isHere(q), clash = isCode(e, "cell_conflict");
    // 다시 불러오기 전에 이 칸의 저장과 이어 둔다(1초가 지나면 못 잇는다). 점수 칸(reviewSave)은 받지 않음으로 답하고, 나머지 칸은 오류로 막는다
    let said = "";
    if (clash) said = saidAs(`${q.label}: 다른 분이 먼저 바꿔 내 값(${showVal(q, q.raw)})을 저장하지 않았습니다. 표를 다시 열어 확인해 주세요.`,
      q.t === "rec" ? { why: errMsg(e) } : { of: ["term_id", "subject_id", "student_id", "no"] });
    // 그 밖의 까닭(수업이 삭제됨 · 학생이 반을 옮김 · 복습 횟수가 줄어듦 등)은 서버 글에 칸 이름이 없다: 누구의 무슨 값이 안 들어갔는지 앞에 적는다. 표는 곧 서버 값으로 바뀌므로 친 값은 여기에만 남는다(할 일 167번)
    else if (!isCode(e, "not_mine")) {
      const gone = q.t === "rec" && isCode(e, "not_found");
      if (gone) failHandled("recordSave"); // 아래 알림이 서버 글('없는 회차 칸입니다.')을 쉬운 글로 바꿔 말한다 — 위쪽 띠로 또 알리지 않게
      toast(saidAs(`${q.label}: ${josa(showVal(q, q.raw), "을")} 저장하지 않았습니다. ${gone ? "수업이 삭제됐거나 이 반이 수업에서 빠졌습니다." : errMsg(e)}`, { why: errMsg(e) }), "bad");
    }
    if (here) await loadSheet(q.app, q.cid, q.sub, W.sheet!.week.id, true); else refresh(q.app);
    if (clash) void conflict(q, here, said); // 기다리지 않는다(창이 열린 동안 이 칸 저장 줄이 막히지 않게)
    else if (isCode(e, "not_mine")) toast(`${q.label}: ${NOT_MINE}`, "bad");
  },
  // 막힌 까닭은 모두 위(failed)에서 칸 이름을 붙여 알린다. 충돌은 두 값을 고르는 창이 알린다(알림의 '다시 넣어 주세요'와 창의 고르기가 엇갈리지 않게)
  quiet: () => true,
  busy: saving,
  cleared: () => { UI.failed = false; W.saved = ""; },
});
/** 보관을 모두 비운다(작업공간을 바꿀 때) */
export const clearWeekQueue = (why: string): void => RQ.clear(why);
export function status(): void {
  if (RQ.size) {
    UI.failed = true;
    W.saved = RQ.stuck ? `저장 못 한 칸 ${RQ.size}개 · 서버 오류 — 머리 오른쪽 [저장 안 됨]을 눌러 다시 보내 주세요`
      : `저장 안 된 칸 ${RQ.size}개 · 연결되면 다시 보냅니다(이 탭을 닫거나 새로 고치면 사라집니다)`;
  } else if (UI.failed) {
    if (RQ.last === "ok") { UI.failed = false; W.saved = `저장됨 ${hm()}`; } else W.saved = "저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요";
  }
}
/** 저절로 다시 보내기(5초)가 끝나 줄이 비면 표를 새로 받는다(저장된 값으로 그리게 — 보관 글은 저장되면 지움) */
export async function send(app: App, q: Omit<Q, "key" | "tok" | "ws" | "exam" | "fails" | "app"> & { exam?: number }): Promise<void> {
  const term = q.exam ?? S.termId; // 고친 때의 학기(묻기 · 앞 저장 · 연결을 기다리기 전에). 충돌 창에서 다시 보내는 것은 그 칸의 학기
  const key = qKey(q.t, q.t === "rec" ? q.sid : revAt(q.sub, q.no, term), q.cid, q.st, q.f);
  // 방금 저장이 끝났는데 표가 아직 옛것이면 저장한 값이 '고치기 전 값'(빈 출결에 '출석'을 넣고 곧바로 '지각'으로 바꿀 때 내 저장과 부딪히지 않게)
  const mine = q.t === "rec" ? fresh(key) : undefined;
  // 쓰기 시작할 때 칸에 보이던 글(쓰는 동안 표를 새로 받아 다른 분 값이 실려 왔어도 내가 보고 고친 값을 보낸다)
  //   고르기 칸은 펼칠 때 보던 값(펼쳐 둔 사이 실려 온 다른 분 값을 본 것으로 치지 않게 — 틀361)
  const seen = seenPick(key)?.val ?? D.from(key);
  const was = seen !== undefined ? (q.t === "rec" ? recValue(q.f, seen) : { score: seen === "" ? null : Number(seen) }) : mine === undefined ? q.before : recValue(q.f, mine);
  const before = RQ.current(key)?.before ?? was;
  // 맡지 않은 반의 복습 칸이면 먼저 묻는다(항목 211). 묻는 동안 쓴 값은 칸에 남고, [취소]면 앞 값으로
  const ok = q.t === "rev" ? otherOk(app, "scores_weekly", q.cid) : true, wait = ok !== true && !RQ.has(key);
  if (wait) D.sending(key);
  if (ok !== true && !await ok) { if (wait) D.drop(key, q.raw); app.redraw(); return; }
  const item: Q = { ...q, key, app, before, ...RQ.stamp(), exam: term, fails: 0 };
  if (!wait && !RQ.has(key)) D.sending(key);
  BLOCKED.delete(key);
  const first = RQ.size === 0;
  const sent = RQ.send(item);
  UI.pend++; app.redraw();
  try {
    const s = await track(sent);
    if (s === "ok") { W.saved = `저장됨 ${hm()}`; UI.failed = false; refresh(app); }
    if (s === "offline") { if (first) sayHeld(); RQ.arm(() => { status(); if (!RQ.size) refresh(app); app.redraw(); }); }
  } finally { UI.pend--; status(); app.redraw(); }
}
/** 그 칸이 지금 보는 주간 입력 표의 칸인가 */
const isHere = (q: Q) => !!W.sheet?.cell && W.sheet.cell.session_id === q.sid && W.sheet.cell.class_id === q.cid && W.sheet.cell.subject_id === q.sub;
/** 표에 든 그 칸의 서버 값(rec = 학생 줄의 칸, rev = 그 회의 점수) */
function valOf(sh: Sheet, q: Q): unknown {
  if (q.t === "rec") return (sh.rows.find((r) => r.student.id === q.st) as unknown as Record<string, unknown> | undefined)?.[q.f] ?? null;
  const m = sh.review.find((x) => x.no === q.no)?.rows.find((x) => x.student_id === q.st);
  return m?.score ?? null;
}
const showVal = (q: Q, v: unknown): string =>
  q.f === "book" ? (v === true || v === "true" ? "미지참" : "지참") : v == null || v === "" || (["nt", "beh", "act"].includes(q.f) && String(v) === "0") ? "빈칸" : ["nt", "beh", "act"].includes(q.f) ? `${v}회` : String(v);
/** 충돌 창: 내가 처음 본 뒤 다른 분이 이 칸을 바꿨다 → 덮지 않고 두 값을 보여 고르게 한다(옛 성적 입력 weekly.ts 와 같음 — PR #80 검수 R-1). 닫으면 '그대로 두기' */
async function conflict(q: Q, here: boolean, said: string): Promise<void> {
  const sh = here ? W.sheet : q.wk ? await api<Sheet>("weekSheet", { term_id: q.exam, class_id: q.cid, subject_id: q.sub, week_id: q.wk, session_id: q.sid }).catch(() => null) : null;
  if (!sh) { toast(said, "bad"); return; }
  const theirs = valOf(sh, q);
  const mine = showVal(q, q.raw), t = showVal(q, theirs);
  const pick = await askCell({ what: q.label, theirs: t, mine, testid: "weekly-conflict" });
  if (pick) {
    const m = sh.review.find((x) => x.no === q.no)?.rows.find((x) => x.student_id === q.st);
    LOCAL.v.delete(q.key); // 고른 것은 창에서 본 다른 분 값 위에(전에 내가 저장한 값이 아니라)
    const before = q.t === "rec" ? theirs : { score: m?.score ?? null };
    await send(q.app, { t: q.t, sid: q.sid, cid: q.cid, sub: q.sub, st: q.st, f: q.f, no: q.no, wk: q.wk, raw: q.raw, label: q.label, before, exam: q.exam });
    return;
  }
  // 다른 칸이 아직 저장 안 됐으면 그 안내를 지우지 않는다(PR #80 고침 확인 검수 F-3). 내 값은 저장되지 않았으므로 저장 표시는 비우고 고른 결과는 알림으로
  if (RQ.size) status(); else { UI.failed = false; W.saved = ""; toast(`다른 분 값을 그대로 두었습니다 ${hm()}`); }
  q.app.redraw();
}
/** 서버가 빈 칸으로 둔 채 같은 뜻의 값을 고른 칸(빈 출결 = 출석): 칸 → 고른 글. 이 창에서만 기억한다(저장 값은 그대로) */
const PICKED = new Map<string, string>();
/** 보내는 중·보관 중인 값이 있으면 그 값, 저장이 끝났는데 지금 표가 그보다 앞선 것이면 저장한 값(A37), 없으면 서버 값(글자) — 서버 값이 빈 칸이면 이 창에서 고른 같은 뜻의 값 */
export const shown = (key: string, v: unknown) => RQ.current(key)?.raw ?? RQ.get(key)?.raw ?? fresh(key) ?? (v == null || v === "" ? PICKED.get(key) ?? "" : String(v));
export const held = (key: string) => RQ.has(key);
/** 고르기 칸을 펼칠 때(@mousedown · @keydown) 보던 값을 적어 둔다(pick_seen.ts): 보내는 중·보관 중·방금 저장한 내 값이 있으면 그 값, 없으면 표의 값 */
export const seeCell = (key: string, v: unknown) => (e: Event): void => seePick(e, key, RQ.current(key)?.raw ?? RQ.get(key)?.raw ?? savedVal(key, v == null ? "" : String(v)), 0);
/** 붙여넣기에서 막힌 칸(그사이 다른 분이 고침): 그 칸을 다시 저장하거나 다시 붙여넣거나 다른 표로 옮길 때까지 표시 */
export const BLOCKED = new Set<string>();
const blockTip = "그사이 다른 분이 고친 칸 — 붙여넣지 않았습니다";
/** 칸에 마우스를 올리면 보이는 까닭 · 화면 읽어 주는 도구가 '틀림'으로 읽을 칸인가 */
export const tipOf = (key: string) => (held(key) ? heldTip : BLOCKED.has(key) ? blockTip : "");
export const badOf = (key: string) => (tipOf(key) ? "true" : "false");
const heldTip = "저장 안 됨 — 연결되면 다시 보냅니다(서버 오류가 이어지면 머리 오른쪽 [저장 안 됨])";
/** 표 안 고르기 칸: 숫자 칸(input.cin)과 같은 상자(테두리 · 높이) — 총괄 판정 12-20 */
export const BOX_SEL = "height:calc(var(--ctl) - 4px);width:auto;min-width:76px;border:1px solid var(--input-line);border-radius:var(--r-m);background-color:var(--panel);padding:0 var(--sp-6) 0 var(--sp-2)";
export const mark = (key: string) => (tipOf(key) ? `outline:2px solid var(--${held(key) ? "bad" : "warn"});outline-offset:-2px` : "");
/** 숫자 칸(input.cin 상자): 꺼지면(휴회 · 보기 전용) 상자를 지우고 옅은 글로 — 틀이 꺼진 고르기를 글처럼 보이게 하는 것(app.css select:disabled)과 같은 뜻 */
export const numStyle = (key: string, off: boolean) => mark(key) || (off ? "border-color:transparent;background:transparent;color:var(--ink2)" : "");
/** 줄은 학생으로 그린다: 연 뒤에 다른 분이 이 반 학생을 넣거나 빼도(저장할 때마다 표를 새로 받음) 치던 칸이 옆 학생의 것이 되지 않게(틀318) */
export const byKid = (r: { student: { id: string } }): string => r.student.id;
export const who = (s: St) => dupName({ student_id: s.id, name: s.name });

// ---- 고르기 ----
export interface Pick { view: View; cls: number; sub: number; x: string }
export const toHref = (app: App, p: Pick) => href(app.ws, "class", String(S.termId), "week", p.view, String(p.cls), String(p.sub), p.x);
/** 그 주의 수업 날 토막(휴강 줄 포함, 모든 분야 — 토막 셈은 open_at.ts daySpans). 한 주 안의 수업이면 from ~ to 그대로 */
export function weekSpans(w: Wk): Span[] {
  const out = daySpans((S.term?.sessions ?? []).filter((s) => s.week_label === w.label).map((s) => s.on_date));
  return out.length ? out : w.from ? [[w.from, w.to || w.from]] : [];
}
/** 지금 주와 그 주에 붙일 말(셈은 open_at.ts — 진도는 고른 분야의 수업 날로 같은 셈을 한다) */
export const nowWeek = (ws: Wk[]): Wk | undefined => nowOf(ws, weekSpans, today());
export const weekWord = (w: Wk): string => wordOf(weekSpans(w), today());
/** 그 주 그 반 · 과목을 맡은 선생님들. 옛 서버 응답(staff_ids 없음)이면 열의 선생님 */
export function weekStaff(st: Status, w: Wk | undefined, cls: number, sub: number): string[] {
  const x = w && cellOf(st, w, cls, sub);
  if (!x) return [];
  return x.staff_ids ?? [st.cols.find((c) => c.class_id === cls && c.subject_id === sub)?.staff_id ?? ""].filter(Boolean);
}
/** 학기 동안 그 반 · 과목을 맡은 선생님들(맡은 차례) */
export function termStaff(st: Status, cls: number, sub: number): string[] {
  return [...new Set(st.weeks.flatMap((w) => weekStaff(st, w, cls, sub)))];
}
/** 선생님 이름들(' · ') */
export const staffNames = (ids: string[]): string => ids.map((x) => staffName(x)).filter(Boolean).join(" · ");
/** 내가 이 학기에 한 주라도 맡은 반 · 과목인가 */
export const myCol = (st: Status, c: { class_id: number; subject_id: number }): boolean => !!st.me_staff && termStaff(st, c.class_id, c.subject_id).includes(st.me_staff);
const cellOf = (st: Status, w: Wk, cls: number, sub: number) => st.cells.find((c) => c.week_id === w.id && c.class_id === cls && c.subject_id === sub);
/** 그 주 그 반 · 과목의 수업 날(이른 날부터, 없으면 빈 줄). 그 주의 첫 수업과 주차 이름이 같은 회차로 찾는다 — 주의 날짜 범위(from ~ to)는 모든 반 · 과목을 합친 것이라 다른 날이 섞인다 */
export function lessonDays(st: Status, w: Wk, cls: number, sub: number): string[] {
  const ss = S.term?.sessions ?? [], first = ss.find((s) => s.id === cellOf(st, w, cls, sub)?.session_id);
  if (!first) return [];
  return [...new Set(ss.filter((s) => s.kind === "class" && s.week_label === first.week_label && s.cells.some((c) => c.class_id === cls && c.subject_id === sub)).map((s) => s.on_date))].sort();
}
/** 그 주 그 반 · 과목에 넣은 기록이 있는가 */
export const hasRec = (st: Status, w: Wk, cls: number, sub: number): boolean => (cellOf(st, w, cls, sub)?.done ?? 0) > 0;
/** 주소에 주가 없을 때(왼쪽 메뉴로 처음 들어올 때) 열 주(총괄 결정 12-29): 이번 주(달력 월~일)에 이 반 · 과목 수업이 있으면 그 주(둘이면 오늘 · 오늘 앞의 가장 늦은 수업) →
 *  이 반 · 과목에 기록이 있는 가장 최근 주 → 없으면 지금 주(nowWeek) */
export function openWeek(st: Status, cls: number, sub: number): Wk | undefined {
  const d = today(), a = monday(d), b = addDays(a, 6);
  const L = st.weeks.map((w) => ({ w, days: lessonDays(st, w, cls, sub) })).filter((x) => x.days.length);
  const now = L.flatMap((x) => x.days.filter((k) => k >= a && k <= b).map((k) => ({ w: x.w, k }))).sort((x, y) => x.k.localeCompare(y.k));
  return (now.filter((x) => x.k <= d).at(-1) ?? now[0])?.w
    ?? L.filter((x) => hasRec(st, x.w, cls, sub)).sort((x, y) => x.days[0].localeCompare(y.days[0])).at(-1)?.w
    ?? nowWeek(st.weeks);
}
/** 처음 들어오면: 내가 지금 맡은 반·과목(강사로 이어진 계정) → 이 학기에 맡았던 반·과목 → 첫 반·과목 */
export function firstCol(st: Status): { class_id: number; subject_id: number } | undefined {
  return st.cols.find((c) => st.me_staff && c.staff_id === st.me_staff) ?? st.cols.find((c) => myCol(st, c)) ?? st.cols[0];
}
/** 옛 성적 입력 주소의 회차(s<회차 id>) → 그 회차에 적힌 주차, 없으면 그 날짜가 든 주 */
export function weekOfSession(st: Status, sid: number): Wk | undefined {
  const x = S.term?.sessions.find((s) => s.id === sid);
  return x && (st.weeks.find((w) => w.label === x.week_label) ?? st.weeks.find((w) => hit(weekSpans(w), x.on_date)));
}
