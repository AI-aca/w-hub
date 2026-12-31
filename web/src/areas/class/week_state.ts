// 실전특강 › 주간 기록의 자료 · 칸 저장(week.ts 가 그리고, week_more.ts 가 항목별 · 입력 현황 · 붙여넣기를 그림).
//   읽기(weekStatus · weekSheet · weekItemGrid)와 칸 저장 줄(recordSave · reviewSave — shared/ui/cell_queue, 옛 성적 입력 weekly.ts 와 같은 장치).
import { api, ApiError } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { cellQueue, type Held, sayHeld } from "../../shared/ui/cell_queue";
import { drafts } from "../../shared/ui/drafts";
import { errMsg, toast } from "../../shared/ui/ui";
import { askCell } from "../../shared/ui/conflict";
import type { App } from "../../shell/app";
import { saving, track } from "./busy";
import { isCode, NOT_MINE } from "./log";
import { otherOk } from "./own_ask";
import { dupName, S, staffName, termDirty, today } from "./state";

export const AREA = "scores_weekly";
export interface Wk { id: number; no: number; label: string; from: string; to: string }
export interface St { id: string; name: string; name_no: number; center_id: number | null; school_name: string }
export type Field = "att" | "book" | "beh" | "nt" | "hw" | "act_g" | "act" | "test";
/** 과정 셈 방식(평가·경보 기준): 발표 칸 = act 횟수(count) 또는 수업 참여 act_g 등급(grade) · 테스트 칸 = 수업마다 점수 test(week) 또는 복습 n차(review) · 과제 환산 */
export interface Modes { act: "grade" | "count"; test: "review" | "week"; hw_scale: Record<string, number>; /** 이 학기에 따로 정한 기준인가 */ own?: boolean }
export interface Row { student: St; from_week: number | null; paused: boolean; att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act_g: string | null; act: number | null; test: number | null; ver: number }
export interface Mark { student_id: string; score: number | null; state: string; ver: number }
export interface Sheet {
  week: Wk; on_date: string; cell: { session_id: number; class_id: number; subject_id: number; staff_id: string | null; on_date: string; start_t: string } | null;
  more_cells: { session_id: number; on_date: string; start_t: string; staff_id: string | null }[];
  /** 그 주 이 반 · 과목 수업 칸 모두(날짜 · 시작 순). 둘 이상이면 조건 줄에 회차 고르기 */
  sessions?: { session_id: number; on_date: string; start_t: string; staff_id: string | null }[];
  rows: Row[]; review: { no: number; rows: Mark[] }[]; review_next?: number | null; fill: { done: number; total: number }; mine: boolean; can_edit: boolean; modes: Modes;
}
export type Item = Field | "review";
/** 항목별 한 칸의 회차 하나(한 주 2회면 칸 안에 둘) */
export interface GCell { session_id: number; v: string | number | boolean | null; ver: number; member: boolean; paused: boolean }
export interface GRow { student: St; member: boolean[]; paused: boolean[]; values: (string | number | boolean | null)[]; vers: number[]; score: number | null; states?: string[]; sessions?: (number | null)[]; cells?: GCell[][];
  /** 옮겨 온 횟수(날짜 없음 — 출결 · 교재 · 태도 항목에서만, 0 이 아닐 때만) */
  car?: { abs?: number; late?: number; book?: number; beh?: number } }
export interface Grid { item: Item; modes: Modes; weeks: { week: Wk; session_id: number | null; sessions?: { session_id: number; on_date: string; start_t: string }[] }[]; rows: GRow[]; review_n?: number }
export interface Status { weeks: Wk[]; cols: { class_id: number; subject_id: number; staff_id: string | null }[]; cells: { week_id: number; class_id: number; subject_id: number; session_id: number | null; sessions?: number; done: number; total: number; /** 그 주에 맡은 선생님 */ staff_ids?: string[] }[]; modes: Modes; me_staff: string | null; no_week?: number; todo?: { n: number; week: number; subject: number } }

/** 칸 이름(화면에 보이는 말). 적극성 등급(act_g)은 '수업 참여'로 적는다 — 사이트 글 검사(tools/ui-check.mjs)가 '적극성'을 막음(일부러 다름, PR 글에 적음) */
export const KO: Record<Field, string> = { att: "출결", book: "교재 미지참", beh: "태도 지적", nt: "노트 미흡", hw: "과제", act_g: "수업 참여", act: "발표", test: "테스트" };
/** 항목별 보기의 항목: 셈이 읽는 칸만(셈 방식을 바꿔도 넣은 값은 지우지 않음 — 보이지만 않음, 총괄 결정 12-20) */
export const itemsOf = (m: Modes | undefined): [Item, string][] => [["att", "출결"], ["book", "교재 미지참"], ["beh", "태도 지적"], ["hw", "과제"],
  m?.act === "count" ? ["act", "발표"] : ["act_g", "수업 참여"], m?.test === "week" ? ["test", "테스트"] : ["review", "복습 테스트"]];
/** 노트 미흡 칸 이름은 과목에 따라(평가의 칸 이름과 같게): 수학 = 오답노트, 과학 = 이론노트 */
export const ntWord = (sub: number): string => { const c = S.meta?.subjects.find((x) => x.id === sub)?.category; return c === "수학" ? "오답노트 미흡" : c === "과학" ? "이론노트 미흡" : KO.nt; };
/** 항목 하나의 학기 점수 칸 머리: 출결 점수(이번 학기) */
export const itemScore = (i: Item): string => `${{ att: "출결", book: "교재", beh: "태도", hw: "과제", act_g: "수업 참여", act: "발표", test: "테스트", review: "복습", nt: "노트" }[i]} 점수(이번 학기)`;
/** 과제 점수 한 줄(이 학기가 쓰는 기준의 hw_scale — own = 학기에 따로 정함) */
export const hwLine = (m: Modes | undefined) => `과제 점수: ${["A", "B", "C", "D"].map((g) => `${g} ${m?.hw_scale?.[g] == null ? "-" : `${m.hw_scale[g]}점`}`).join(" · ")}`;
/** 표 바로 위 한 줄: 이 학기가 어떻게 넣는 학기인지(칸 이름을 가르는 것과 같은 셈 방식을 읽음 — 총괄 결정 12-30) */
export const wayLine = (m: Modes, /** 이 주 표에 복습 칸이 있는가(차수를 한도까지 넣은 뒤의 주에는 없음) — 없는 칸은 말하지 않는다 */ rev: boolean) =>
  `이 학기는 ${[m.act === "count" ? "발표를 횟수로" : "수업 참여를 A~C 로", m.test === "week" ? "테스트를 점수로" : rev ? "복습 테스트를 차수로" : ""].filter(Boolean).join(", ")} 넣습니다.`;
export const VIEWS = [["now", "한 주씩 쓰기"], ["item", "한 항목씩 쓰기"], ["fill", "안 쓴 곳 보기"]] as const;
export type View = typeof VIEWS[number][0];

export const W = { skey: "", sdirty: -1, st: null as Status | null, serr: "", key: "", ksid: 0, sheet: null as Sheet | null, err: "", gkey: "", grid: null as Grid | null, gerr: "", saved: "", pf: "hw" as Field, pt: "", pmsg: "" };
/** 다른 화면(홈 숫자 등)이 다시 불러오도록 알리는 표시(저장할 때마다 바뀜) */
export const weeklyDirty = { n: 0 };
/** 평가·경보 기준이 바뀜: 받아 둔 주간 기록 표는 옛 셈 방식의 칸(발표 횟수 ↔ 수업 참여 등) · 환산 글이라 버리고, 다음에 열 때 다시 받는다 */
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
  const k = statusKey(term);
  W.skey = k; W.serr = ""; W.sdirty = weeklyDirty.n;
  if (!keep) W.st = null;
  try { const d = await api<Status>("weekStatus", { term_id: term }); if (W.skey === k) W.st = d; }
  catch (e) { if (W.skey === k && !(e instanceof ApiError && e.status === 401)) W.serr = errMsg(e); }
  app.redraw();
}
/** sid = 주소에서 고른 회차(0 = 그 주 첫 회차) */
export const sheetKey = (cls: number, sub: number, wk: number, sid = 0) => `${S.termId}:${cls}:${sub}:${wk}:${sid}`;
export async function loadSheet(app: App, cls: number, sub: number, wk: number, keep = false, sid = W.ksid): Promise<void> {
  const k = sheetKey(cls, sub, wk, sid), at = LOCAL.seq;
  W.key = k; W.err = ""; W.ksid = sid;
  if (!keep) { W.sheet = null; BLOCKED.clear(); }
  try { const d = await api<Sheet>("weekSheet", { term_id: S.termId, class_id: cls, subject_id: sub, week_id: wk, ...(sid ? { session_id: sid } : {}) }); if (W.key === k) { W.sheet = d; loadedAt(at); } }
  catch (e) {
    if (W.key !== k || (e instanceof ApiError && e.status === 401)) return;
    if (W.sheet) toast(`표를 새로 받지 못했습니다(${errMsg(e)}). 보이는 표는 그대로 둡니다.`, "bad"); else W.err = errMsg(e);
  }
  app.redraw();
}
export const gridKey = (cls: number, sub: number, item: Item) => `${S.termId}:${cls}:${sub}:${item}`;
export async function loadGrid(app: App, cls: number, sub: number, item: Item, keep = false): Promise<void> {
  const k = gridKey(cls, sub, item), at = LOCAL.seq;
  W.gkey = k; W.gerr = "";
  if (!keep) W.grid = null;
  try { const d = await api<Grid>("weekItemGrid", { term_id: S.termId, class_id: cls, subject_id: sub, item }); if (W.gkey === k) { W.grid = d; loadedAt(at); } }
  catch (e) {
    if (W.gkey !== k || (e instanceof ApiError && e.status === 401)) return;
    if (W.grid) toast(`표를 새로 받지 못했습니다(${errMsg(e)}). 보이는 표는 그대로 둡니다.`, "bad"); else W.gerr = errMsg(e);
  }
  app.redraw();
}
/** 저장 뒤 지금 표를 새로 받는다. 받는 중이면 새로 보내지 않고 끝난 뒤 한 번만 더(칸을 빨리 넣어도 표 요청이 쌓이지 않게 — 걷기 12-22) */
const RF = { busy: false, again: false };
export function refresh(app: App): void {
  if (RF.busy) { RF.again = true; return; }
  const r = app.route.parts;
  const cls = Number(r[3]) || 0, sub = Number(r[4]) || 0;
  const p = r[2] === "item" && W.grid ? loadGrid(app, cls, sub, W.grid.item, true) : r[2] === "now" && W.sheet ? loadSheet(app, cls, sub, W.sheet.week.id, true) : null;
  if (!p) return;
  RF.busy = true;
  void p.finally(() => { RF.busy = false; if (RF.again) { RF.again = false; refresh(app); } });
}

// ---- 칸 저장(보관 · 다시 보내기 — 옛 성적 입력 weekly.ts 와 같은 장치) ----
export const D = drafts();
export const UI = { pend: 0, failed: false };
export const hm = () => new Date().toTimeString().slice(0, 5);
/** rec = 주간 기록 칸(recordSave), rev = 복습 테스트 칸(reviewSave — f = score | state). wk = 그 칸의 주(충돌 때 그 주 표를 받아 두 값을 보임, 모르면 알림만) */
export interface Q extends Held { app: App; t: "rec" | "rev"; sid: number; cid: number; sub: number; st: string; f: string; no: number; wk?: number }
export const qKey = (t: string, a: number | string, cid: number, st: string, f: string) => `${t}:${a}:${cid}:${st}:${f}`;
/** 복습 테스트 칸의 자리: 학기 · 과목 · 차수(같은 반 · 같은 학생의 다른 학기 · 다른 과목 칸과 섞이지 않게 — 저장을 기다리는 값이 그쪽 표에 보이고 서로 덮던 것, 틀110) */
export const revAt = (sub: number, no: number, term = S.termId): string => `${term}-${sub}-${no}`;
export const recValue = (f: string, raw: string): unknown => (f === "book" ? raw === "true" : raw === "" ? null : f === "beh" || f === "act" || f === "test" ? Number(raw) : raw);
export const RQ = cellQueue<Q>({
  what: "주간 기록",
  put: async (q) => {
    if (q.t === "rec") {
      const r = await api<{ ver: number; value: unknown }>("recordSave", { session_id: q.sid, class_id: q.cid, student_id: q.st, field: q.f, value: recValue(q.f, q.raw), from: q.before });
      // 빈 출결에 '출석'을 고르면 옛 서버는 같은 뜻(빈 출결 = 출석)이라 그대로 두었다(값 null). 그때도 고른 글은 화면에 남긴다(항목 117 A37).
      //   지금 서버는 저장한다(셋째 찾기 시험 A37 — 'N명 입력'이 늘게). 서버 함수를 배포하기 전 화면을 위해 남겨 둔다
      if (r.value == null && q.raw !== "") PICKED.set(q.key, q.raw); else PICKED.delete(q.key);
      D.saved(q.key, q.raw); keep(q.key, q.raw); weeklyDirty.n++;
      return r.value;
    }
    const body: Record<string, unknown> = { term_id: q.exam, subject_id: q.sub, student_id: q.st, no: q.no, from: q.before, ...(q.sid ? { session_id: q.sid } : {}) };
    if (q.f === "score") body.score = q.raw === "" ? null : Number(q.raw); else body.state = q.raw;
    const r = await api<{ conflict?: boolean; score: number | null; state: string; ver: number }>("reviewSave", body);
    if (r.conflict) throw new ApiError("이 칸을 그사이 다른 분이 바꿨습니다. 새 값을 확인한 뒤 다시 넣어 주세요.", "cell_conflict", 409);
    D.saved(q.key, q.raw); keep(q.key, q.raw); weeklyDirty.n++;
    return { score: r.score, state: r.state };
  },
  dropped: (q) => D.drop(q.key),
  skipped: (q) => D.saved(q.key, q.raw),
  // 다시 보내지 않고 버린 칸: 지금 표를 새로 받아 서버 값으로 되돌리고, 그사이 다른 분이 바꿨으면 두 값을 보여 고르게 한다(옛 성적 입력과 같음 — PR #80 검수 R-1)
  failed: async (q, e) => {
    UI.failed = true;
    const here = isHere(q);
    if (here) await loadSheet(q.app, q.cid, q.sub, W.sheet!.week.id, true); else refresh(q.app);
    if (isCode(e, "cell_conflict")) void conflict(q, here); // 기다리지 않는다(창이 열린 동안 이 칸 저장 줄이 막히지 않게)
    else if (isCode(e, "not_mine")) toast(`${q.label}: ${NOT_MINE}`, "bad");
  },
  // 충돌은 두 값을 고르는 창이 알린다(알림의 '다시 넣어 주세요'와 창의 고르기가 엇갈리지 않게)
  quiet: (e) => isCode(e, "not_mine", "cell_conflict"),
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
  const seen = D.from(key);
  const was = seen !== undefined ? (q.t === "rec" ? recValue(q.f, seen) : { ...(q.before as object), score: seen === "" ? null : Number(seen) }) : mine === undefined ? q.before : recValue(q.f, mine);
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
/** 표에 든 그 칸의 서버 값(rec = 학생 줄의 칸, rev = 그 차수의 점수 · 응시) */
function valOf(sh: Sheet, q: Q): unknown {
  if (q.t === "rec") return (sh.rows.find((r) => r.student.id === q.st) as unknown as Record<string, unknown> | undefined)?.[q.f] ?? null;
  const m = sh.review.find((x) => x.no === q.no)?.rows.find((x) => x.student_id === q.st);
  return q.f === "score" ? m?.score ?? null : m?.state ?? "응시";
}
const showVal = (q: Q, v: unknown): string =>
  q.f === "book" ? (v === true || v === "true" ? "미지참" : "지참") : v == null || v === "" || (["nt", "beh", "act"].includes(q.f) && String(v) === "0") ? "빈칸" : ["nt", "beh", "act"].includes(q.f) ? `${v}회` : String(v);
/** 충돌 창: 내가 처음 본 뒤 다른 분이 이 칸을 바꿨다 → 덮지 않고 두 값을 보여 고르게 한다(옛 성적 입력 weekly.ts 와 같음 — PR #80 검수 R-1). 닫으면 '그대로 두기' */
async function conflict(q: Q, here: boolean): Promise<void> {
  const sh = here ? W.sheet : q.wk ? await api<Sheet>("weekSheet", { term_id: q.exam, class_id: q.cid, subject_id: q.sub, week_id: q.wk, session_id: q.sid }).catch(() => null) : null;
  if (!sh) { toast(`${q.label}: 다른 분이 먼저 바꿔 내 값(${showVal(q, q.raw)})을 저장하지 않았습니다. 표를 다시 열어 확인해 주세요.`, "bad"); return; }
  const theirs = valOf(sh, q);
  const mine = showVal(q, q.raw), t = showVal(q, theirs);
  const pick = await askCell({ what: q.label, theirs: t, mine, testid: "weekly-conflict" });
  if (pick) {
    const m = sh.review.find((x) => x.no === q.no)?.rows.find((x) => x.student_id === q.st);
    LOCAL.v.delete(q.key); // 고른 것은 창에서 본 다른 분 값 위에(전에 내가 저장한 값이 아니라)
    const before = q.t === "rec" ? theirs : { score: m?.score ?? null, state: m?.state ?? "응시" };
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
/** 붙여넣기에서 막힌 칸(그사이 다른 분이 고침): 그 칸을 다시 저장하거나 다시 붙여넣거나 다른 표로 옮길 때까지 표시 */
export const BLOCKED = new Set<string>();
const blockTip = "그사이 다른 분이 고친 칸 — 붙여넣지 않았습니다";
/** 칸에 마우스를 올리면 보이는 까닭 · 화면 읽어 주는 도구가 '틀림'으로 읽을 칸인가 */
export const tipOf = (key: string) => (held(key) ? heldTip : BLOCKED.has(key) ? blockTip : "");
export const badOf = (key: string) => (tipOf(key) ? "true" : "false");
const heldTip = "저장 안 됨 — 연결되면 다시 보냅니다(서버 오류가 이어지면 머리 오른쪽 [저장 안 됨])";
/** 표 안 고르기 칸: 숫자 칸(input.cin)과 같은 상자(테두리 · 높이) — 총괄 판정 12-20 */
export const BOX_SEL = "height:calc(var(--ctl) - 4px);width:auto;min-width:76px;border:1px solid var(--input-line);border-radius:var(--r-m);background-color:var(--panel);padding:0 var(--sp-6) 0 var(--sp-2)";
/** 안 넣은 출결 칸의 글: 셈에서는 출석이라 다른 칸의 '-'(셈에서 뺌)와 가른다. 저장되는 값은 그대로 빈 값 */
export const ATT_NONE = "출석(안 넣음)";
export const ATT_OPTS: [string, string][] = [["", ATT_NONE], ["출석", "출석"], ["지각", "지각"], ["결석", "결석"]];
/** 안 넣은 출결은 흐린 글로 */
export const attStyle = (f: Field, cur: string) => (f === "att" && !cur ? ";color:var(--mute);font-size:var(--fs-s)" : "");
export const mark = (key: string) => (tipOf(key) ? `outline:2px solid var(--${held(key) ? "bad" : "warn"});outline-offset:-2px` : "");
/** 숫자 칸(input.cin 상자): 꺼지면(휴회 · 보기 전용) 상자를 지우고 옅은 글로 — 틀이 꺼진 고르기를 글처럼 보이게 하는 것(app.css select:disabled)과 같은 뜻 */
export const numStyle = (key: string, off: boolean) => mark(key) || (off ? "border-color:transparent;background:transparent;color:var(--ink2)" : "");
export const who = (s: St) => dupName({ student_id: s.id, name: s.name });

// ---- 고르기 ----
export interface Pick { view: View; cls: number; sub: number; x: string }
export const toHref = (app: App, p: Pick) => href(app.ws, "class", String(S.termId), "week", p.view, String(p.cls), String(p.sub), p.x);
/** 날짜 글(YYYY-MM-DD)에 n 일 더하기 · 그 주 월요일 */
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const monday = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
/** 그 주의 수업 날 토막 [처음, 끝](휴강 줄 포함). 같은 주차 이름이 멀리 떨어진 두 수업에 적혀 있으면 from ~ to 가 그 사이의 다른 주를 모두 덮으므로, 수업 날 사이가 7일을 넘으면 나눈다
 *  (총괄 지시 12-29 — 서버 lib/week_days.ts spansOf 와 같은 셈). 한 주 안의 수업이면 from ~ to 그대로 */
export function weekSpans(w: Wk): [string, string][] {
  const days = [...new Set((S.term?.sessions ?? []).filter((s) => s.week_label === w.label).map((s) => s.on_date))].sort(), out: [string, string][] = [];
  for (const d of days) { const last = out.at(-1); if (last && d <= addDays(last[1], 7)) last[1] = d; else out.push([d, d]); }
  return out.length ? out : w.from ? [[w.from, w.to || w.from]] : [];
}
const hit = (w: Wk, d: string) => weekSpans(w).some(([a, b]) => a <= d && d <= b);
const hitCal = (w: Wk, d: string) => weekSpans(w).some(([a, b]) => monday(a) <= d && d <= addDays(monday(b), 6));
/** 지금 주: 오늘이 든 주(수업 날짜 토막) → 오늘이 든 달력 주(월~일 — 주말 수업 주의 평일도 그 주, 항목 117 A37) → 오늘 앞에 가장 늦게 시작한 주 → 첫 주 */
export function nowWeek(ws: Wk[]): Wk | undefined {
  const d = today(), began = (w: Wk) => weekSpans(w).filter(([a]) => a <= d).at(-1)?.[0] ?? "";
  return ws.find((w) => hit(w, d)) ?? ws.find((w) => hitCal(w, d))
    ?? ws.filter(began).sort((x, y) => began(x).localeCompare(began(y))).at(-1) ?? ws[0];
}
/** nowWeek 가 고른 주에 붙일 말: 이번 주(달력 월~일)에 든 수업 주면 '이번 주', 이번 주에 수업이 없으면 '마지막 수업 주'(지난 주) · '첫 수업 주'(아직 시작 전). 수업 날이 없으면 빈 글 */
export function weekWord(w: Wk): string {
  const d = today(), a = weekSpans(w)[0]?.[0];
  if (!a) return "";
  return hit(w, d) || hitCal(w, d) ? "이번 주" : a > d ? "첫 수업 주" : "마지막 수업 주";
}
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
  return x && (st.weeks.find((w) => w.label === x.week_label) ?? st.weeks.find((w) => hit(w, x.on_date)));
}
