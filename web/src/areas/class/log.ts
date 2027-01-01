// 실전특강 수업 묶음·설정 화면이 같이 쓰는 저장 기반(4회차 PR 4-A, docs/실전특강화면_서버.md):
//  ① [바뀐 내역] 옆 창 — classLog·classUndo 를 공용 openHistoryDrawer 에 잇는다(classLogButton). 되돌리기는 서버가 준 can_undo 인 줄만.
//  ② 칸 저장 줄 — 진도·반편성·만점·커트라인 칸이 공용 cellQueue(연결 끊김 보관·다시 보내기)와 공용 저장 표시(saveState)를 같이 쓴다(cellSave · saveView).
//     화면은 from(그 칸을 고치기 전에 본 값)을 같이 보내고, 서버가 200 { conflict: true, 지금 값 } 이면 쓰지 않은 것이므로 충돌 창을 띄운다.
//  ③ 한 번에 보내는 저장(창 안 [저장] 단추·평가 기준 묶음) — 같은 저장 표시를 쓴다(saveOnce).
//  ④ 충돌 창([내 값으로 바꾸기][그대로 두기]) · 담당 강사 403 not_mine 쉬운 안내(saveErr) — 화면마다 따로 만들지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError, token } from "../../shared/core/api";
import { cellQueue, type Held, netDown, sayHeld, serverErr } from "../../shared/ui/cell_queue";
import { topDialog } from "../../shared/ui/dialog";
import { openHistoryDrawer, type HistoryRow } from "../../shared/ui/history_drawer";
import { refused, saveState } from "../../shared/ui/save_state";
import { ask, bandSaid, errMsg, hm, toast } from "../../shared/ui/ui";
import { askCell } from "../../shared/ui/conflict";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { notMine } from "../../shell/classmove";
import { saving, track } from "./busy";
import { type At, atName, hereAt, moves, S } from "./state";

// ---- ④ 오류 말 · 충돌 창 ----
export const NOT_MINE = "담당하신 반·과목의 칸만 고칠 수 있습니다. 다른 반 칸은 그 반 담당 선생님이나 실전특강 관리 선생님께 요청하세요.";
export const isCode = (e: unknown, ...codes: string[]): boolean => e instanceof ApiError && codes.includes(e.code);
/** 저장 실패 알림 글: 담당 강사 범위(403 not_mine)는 무엇을 하면 되는지까지, 나머지는 서버가 준 한국어 그대로 */
export function saveErr(e: unknown): string {
  return isCode(e, "not_mine") ? NOT_MINE : errMsg(e);
}

/** 충돌 창: 내가 고치는 사이 다른 분이 같은 칸을 먼저 바꿈 → 덮지 않고 두 값을 보여 고르게 한다.
 *  true = 내 값으로 바꾸기, false = 그대로 두기(✕·Esc 로 닫아도 그대로 두기 — 덮지 않는 쪽). 여러 칸이 겹치면 차례로 하나씩 묻는다. */
export const conflictAsk = (what: string, theirs: string, mine: string): Promise<boolean> =>
  askCell({ what, theirs, mine, testid: "class-conflict" });

// ---- ② 칸 저장 줄 · ③ 한 번 저장 · 저장 표시 ----
/** 칸 하나. key = 화면:대상:칸(같은 칸은 차례로), label = 충돌 창·알림에 쓸 이름(예: '김하나 대수'), raw = 보낼 값 글, before = from */
export interface CellJob extends Held {
  app: App;
  /** 고친 때의 과정 · 학기(틀110). 주지 않으면 cellSave 를 부른 때 */
  at: At;
  /** 저장 표시를 보일 화면 키(다른 화면으로 옮기면 '저장됨'은 지운다) */
  screen: string;
  /** 서버에 보낸다(from = 고치기 전 값, at = 고친 때의 과정 · 학기 — 여기서 S.termId · S.courseId 를 읽지 않는다). 저장되면 { value: 서버가 저장한 값 }, 그사이 다른 분이 바꿨으면 { conflict: 지금 값 } */
  put: (from: unknown, at: At) => Promise<{ value: unknown } | { conflict: unknown }>;
  /** 값 → 사람이 읽는 글(충돌 창). raw(글)도 받는다 */
  show: (v: unknown) => string;
  /** 화면 자료에 그 칸의 지금 값을 넣는다(충돌 때 다른 분 값으로) */
  set?: (v: unknown) => void;
  /** 고친 뒤 학기를 옮긴 적이 있는 저장이 끝남: 돌아온 화면은 그사이 새로 받은 자료(저장 전 값)일 수 있으니, 그 자료를 보고 있으면 다시 받는다 */
  again?: (at: At) => void;
  /** 저장 끝: 보관 글 정리(성공 · 더 새 값이 있어 건너뜀) */
  ok?: () => void;
  /** 버림(서버가 거절 · 충돌): 보관 글을 버려 칸이 서버 값으로 보이게. sent 가 오면 그 글일 때만(보내는 사이 더 쓴 글은 남김) */
  drop?: (sent?: string) => void;
  /** 긴 글 칸: 서버가 거절해도 쓴 글을 칸에 남긴다(틀75). 숫자 · 고르기 · 날짜 칸은 쓰지 않는다 = 거절되면 앞 값으로 */
  keep?: boolean;
  /** keep 칸의 까닭 글(keptNote)이 지금 열린 창에 보이는가 — 보이면 같은 글을 알림으로 또 띄우지 않는다(창을 닫은 뒤 거절되면 알림이 유일한 길) */
  noted?: () => boolean;
  /** 고르기 · 날짜 칸: 저장하는 동안에도 고른 값을 보인다(heldRaw). 앞 값으로 돌아가 보이면 앞 값을 다시 고를 수 없다(틀129) */
  pick?: boolean;
  /** 보내기 전 확인: 틀린 까닭을 주면 보내지 않고 쓴 글을 칸에 남긴다 */
  check?: (raw: string) => string;
}
class Conflict extends ApiError {
  constructor(public now: unknown) { super("그사이 다른 분이 이 칸을 바꿔 저장하지 않았습니다.", "cell_conflict", 409); }
}
/** 저장하지 못했지만 쓴 글을 칸에 남긴 긴 글 칸(틀75). 다시 고쳐 저장하면 빠진다. before = 이 글을 고치기 전에 본 값(다음 저장의 from) */
interface Kept { raw: string; why: string; label: string; screen: string; before: unknown }
const KEPT = new Map<string, Kept>();
token.onChange(() => KEPT.clear()); // 앞 사람 글이 뒷사람에게 보이지 않게
const keepText = (q: Pick<CellJob, "key" | "raw" | "label" | "screen" | "before">, why: string) => KEPT.set(q.key, { raw: q.raw, why, label: q.label, screen: q.screen, before: q.before });
/** 거절을 알린 글(칸 → 알림 글): 그 칸이 다시 저장되면 빨간 알림(창 안 오류 줄도)을 접는다 — 저장됐는데 '저장 안 됨' 알림이 남지 않게(틀102) */
const SAID = new Map<string, string>();
function said(key: string): void {
  const m = SAID.get(key);
  SAID.delete(key);
  if (m && ![...SAID.values()].includes(m)) bandSaid(m); // 같은 글로 거절된 다른 칸이 아직 있으면 남긴다
}
const UI = { pend: 0, saved: "", failed: false, on: "" };
/** 충돌 창으로 묻는 중인 칸: 저장 실패로 세지 않는다. 고르기 전 머리의 '저장 안 됨'은 공용(save_state.ts)이 보이고, 고른 뒤 conflict() 가 표시를 정함 */
const asking = new WeakSet<CellJob>();
const now = () => hm(new Date().toISOString());

const Q = cellQueue<CellJob>({
  what: "실전특강",
  put: async (q) => {
    const r = await q.put(q.before, q.at);
    if (q.at.n !== moves.n) q.again?.(q.at);
    if ("conflict" in r) throw new Conflict(r.conflict);
    q.ok?.();
    said(q.key);
    const k = KEPT.get(q.key); // 보내는 사이 새로 쓴 글이 확인에 걸려 남아 있으면, 그 글의 '고치기 전 값'은 방금 저장한 값
    if (k) k.before = r.value;
    return r.value;
  },
  // 로그인 · 작업공간이 바뀜(e 없음)과 충돌(창에서 고름)은 버린다. 그 밖의 거절은 긴 글 칸이면 쓴 글을 남긴다
  dropped: (q, e) => {
    if (!q.keep || e === undefined || e instanceof Conflict) { q.drop?.(); return; }
    if (!KEPT.has(q.key)) { keepText(q, saveErr(e)); SAID.set(q.key, saveErr(e)); }
    q.drop?.(q.raw);
  },
  skipped: (q) => q.ok?.(),
  failed: async (q, e) => {
    if (e instanceof Conflict) { asking.add(q); void conflict(q, e.now); return; }
    if (isCode(e, "not_mine")) toast(NOT_MINE, "bad");
  },
  // 충돌은 창이, 담당 강사 범위는 위의 쉬운 안내가 알린다(같은 일을 두 번 알리지 않게)
  quiet: (e, q) => e instanceof Conflict || isCode(e, "not_mine") || !!(q.keep && q.noted?.()),
  busy: () => saving() || KEPT.size > 0,
  cleared: () => { UI.failed = false; UI.saved = ""; },
});

function status(): void {
  if (Q.size) {
    UI.failed = true;
    UI.saved = Q.stuck ? `저장 못 한 칸 ${Q.size}개 · 서버 오류 — [저장 안 됨]을 눌러 다시 보내 주세요`
      : `저장 안 된 칸 ${Q.size}개 · 연결되면 다시 보냅니다(이 탭을 닫으면 사라집니다)`;
  } else if (UI.failed && Q.last === "ok") { UI.failed = false; UI.saved = `저장됨 ${now()}`; }
}
async function retryNow(app: App): Promise<void> { await Q.retryNow(); status(); app.redraw(); }

/** 충돌: 화면을 다른 분 값으로 바꿔 보인 뒤 묻는다. 내 값 → 지금 값을 from 으로 다시 보냄. 그대로 두기 → 저장 표시는 비움(내 저장이 없으므로) */
async function conflict(q: CellJob, theirs: unknown): Promise<void> {
  q.set?.(theirs);
  q.app.redraw();
  const mine = await conflictAsk(atName(q.at) + q.label, q.show(theirs), q.show(q.raw));
  if (mine) { await cellSave({ ...q, before: theirs }); return; }
  if (Q.size) status(); else { UI.failed = false; UI.saved = ""; toast(`${atName(q.at)}${q.label}: 다른 분 값을 그대로 두었습니다.`); }
  q.app.redraw();
}

/** 칸 하나 저장(같은 칸은 차례로). before 는 이 칸에 보내는 중인 값이 있으면 그 값의 before 를 이어받는다(내 앞 저장이 성공하면 cellQueue 가 새 값으로 넘김) */
export async function cellSave(j: Omit<CellJob, "tok" | "ws" | "exam" | "fails" | "stuck" | "at"> & { at?: At }): Promise<void> {
  const at = j.at ?? hereAt();
  const old = KEPT.get(j.key), before = Q.current(j.key)?.before ?? (old ? old.before : j.before);
  const why = j.check?.(j.raw);
  if (why) {
    keepText({ ...j, before }, why);
    j.drop?.(j.raw);
    said(j.key); // 앞서 넘긴 알림(글자 수만 다름)이 쌓이지 않게
    SAID.set(j.key, `${j.label} 저장 안 됨: ${why}`);
    toast(`${j.label} 저장 안 됨: ${why}`, "bad");
    j.app.redraw();
    return;
  }
  KEPT.delete(j.key);
  const q: CellJob = { ...j, before, ...Q.stamp(), at, exam: at.course, fails: 0 };
  UI.pend++; UI.on = j.screen;
  const sent = track(Q.send(q)); // 줄에 세운 뒤 그린다: 먼저 그리면 앞 저장을 기다리는 동안 고르기 칸에 앞에 고른 값이 보인다(틀129)
  j.app.redraw();
  try {
    const s = await sent;
    if (s === "ok") { UI.saved = `저장됨 ${now()}`; UI.failed = false; }
    else if (s === "fail") { if (asking.has(q)) UI.saved = ""; else UI.failed = true; }
    else if (s === "offline") {
      sayHeld();
      Q.arm(() => { status(); j.app.redraw(); });
    }
  } finally { UI.pend--; status(); j.app.redraw(); }
}
/** 저장하지 못한 칸의 값(못 보내 보관 중 · 거절됐지만 남긴 긴 글): 화면이 서버 값 대신 이것을 보인다 */
export const heldRaw = (key: string): string | undefined => KEPT.get(key)?.raw ?? Q.get(key)?.raw ?? (Q.current(key)?.pick ? Q.current(key)!.raw : undefined);
/** heldRaw 에 더해 지금 보내는 중인 값까지 — 닫으면 쓰던 글을 잊는 창의 칸이 쓴다. 저장 중에 닫았다 열면 앞 값이 보여, 그 뒤에 이어 쓴 글이 먼저 쓴 글을 말없이 덮었다(틀101) */
export const liveRaw = (key: string): string | undefined => heldRaw(key) ?? Q.current(key)?.raw;
/** 저장하지 못한 값이 있는 칸인가(그 칸의 aria-invalid — 빨간 바깥선은 frame.css '틀린 칸') */
export const heldInv = (key: string) => (KEPT.has(key) || Q.has(key) ? "true" : nothing);
/** 거절된 글을 남긴 칸 아래의 '저장 안 됨' 글(까닭) */
export const keptNote = (key: string): TemplateResult | typeof nothing => {
  const why = KEPT.get(key)?.why;
  return why ? html`<span class="note" style="display:block;white-space:normal;text-align:left;color:var(--bad)" data-testid="kept-why">저장 안 됨 · ${why}</span>` : nothing;
};
/** 이 열쇠로 시작하는 칸에 남긴 글이 있는가(창을 닫을 때 묻기) · 버리기(물음에서 버림) */
export const keptIn = (...at: string[]): boolean => [...KEPT.keys()].some((k) => at.some((a) => k.startsWith(a)));
export const dropKept = (...at: string[]): void => { for (const k of [...KEPT.keys()]) if (at.some((a) => k.startsWith(a))) KEPT.delete(k); };
/** 저장되지 않고 남은 칸 수(보내지 못해 보관 중 + 거절돼 글이 남은 칸, 모든 반) — 종이 · 파일로 내보내기 전에 묻는다(out_ready.ts) */
export const leftCells = (): number => Q.size + [...KEPT.keys()].filter((k) => !Q.has(k)).length;
/** 그 칸을 보내는 중인가(보관 중인 칸은 빼고) — 칸에 '저장 중' 표시 */
export const sendingCell = (key: string): boolean => !!Q.current(key) && !Q.has(key);

/** 연결 끊김 · 서버 오류로 실패한 [저장]의 까닭(화면 → 알림 글): 그 화면에서 다시 눌러 답이 오면 앞 알림을 접는다 — 저장됐는데 '연결하지 못했습니다'가 남지 않게 */
const LOST = new Map<string, string>();
const lostDone = (screen: string): void => { const m = LOST.get(screen); LOST.delete(screen); if (m) bandSaid(m); };

/** 한 번에 보내는 저장(창 안 [저장]·묶음). 실패하면 저장 표시가 '저장 안 됨'이 되고 오류를 그대로 던진다(창은 열어 두어 쓴 값이 남음).
 *  서버가 200 { conflict: true } 로 답하면 저장되지 않은 것이므로 '저장됨'으로 보이지 않는다(부른 쪽이 충돌 창).
 *  press = 삭제 · 순서 바꾸기처럼 쓴 값이 없는 일: 서버가 막으면 저장할 것이 없으므로 '저장 안 됨'을 남기지 않는다(까닭은 부른 쪽 알림). */
export async function saveOnce<T>(app: App, screen: string, fn: () => Promise<T>, press = false): Promise<T> {
  UI.pend++; UI.on = screen; app.redraw();
  try {
    const r = await track(fn());
    lostDone(screen);
    if ((r as { conflict?: boolean } | null)?.conflict) { UI.saved = ""; UI.failed = false; } else { UI.saved = `저장됨 ${now()}`; UI.failed = false; }
    return r;
  } catch (e) {
    const blocked = press && refused(e);
    lostDone(screen);
    if (netDown(e) || serverErr(e)) LOST.set(screen, errMsg(e));
    UI.failed = !blocked; UI.saved = blocked ? "" : saveErr(e);
    // 거절된 창을 버리고 닫으면 저장할 것이 없다 — 머리에 '저장 안 됨'을 남기지 않는다(전수조사 12-31). 보내는 중에 닫은 창은 여기서 창이 없어 그대로 남는다
    if (!blocked) topDialog()?.addEventListener("close", () => { if (UI.failed) { clearSaveState(screen); app.redraw(); } }, { once: true });
    throw e;
  } finally { UI.pend--; status(); app.redraw(); }
}

/** 그 화면의 저장 표시를 비운다(묶음 저장이 409 로 막힌 뒤 '바뀐 기준 불러오기'로 서버 값에 맞췄을 때 — 내 저장이 없으므로 '저장 안 됨'도 '저장됨'도 아님).
 *  보관 중인 칸이 있으면 그 표시는 남긴다(그 칸은 아직 저장 안 됨). */
export function clearSaveState(screen: string): void {
  if (UI.on !== screen || UI.pend) return;
  UI.failed = false; UI.saved = "";
  status();
}

/** 화면 머리 오른쪽 저장 표시(공용 부품 하나). 서버가 답한 뒤에만 '저장됨'. 보관 중인 칸이 있으면 어느 화면에서나 '저장 안 됨'(눌러서 다시 보내기) */
/** auto = 쓰면 바로 저장되는 화면에서 고칠 수 있는 분: 쉬는 동안 머리 오른쪽에 '쓰는 대로 저장됩니다'(본문 위·아래 '칸을 옮기면 저장됩니다' 글 대신 — 총괄 12-21) */
/** dirty = 아직 저장하지 않은 것이 화면에 남음: '저장됨'이라 하지 않는다 */
export function saveView(app: App, screen: string, auto = false, dirty = false): ReturnType<typeof saveState> {
  const here = UI.on === screen;
  const kept = [...KEPT.values()].filter((k) => k.screen === screen);
  const st = UI.pend && here ? "saving" : Q.size || kept.length || (UI.failed && here) ? "failed" : UI.saved && here && !dirty ? "saved" : "";
  return saveState(st, { detail: st === "saving" ? "" : kept.length && !Q.size ? kept.map((k) => `${k.label}: ${k.why}`).join("\n") : UI.saved, retry: Q.size ? () => void retryNow(app) : undefined, auto });
}

// ---- ① [바뀐 내역] ----
// 화면 키 → 서버 classLog 의 screen(성적 입력 = input: 그 회차·반 기록)
export type LogScreen = "timetable" | "plan" | "roster" | "setup" | "rules" | "weekly" | "dash" | "report";
interface LogRow {
  key: string; id: number; at: string; by_name: string; target: string; field: string; target_ko: string; kind_ko: string; field_ko: string; label: string; name: string;
  before_ko: string; after_ko: string; can_undo: boolean; before: unknown;
}
/** 되돌리면 맡지 않은 반으로 들어가는 반편성 기록이면 그 알림 글(원장님 결정 12-29), 아니면 빈 글 */
const backTo = (l: LogRow): string => (l.target === "roster" && l.field === "class_id" ? notMine(S.own, (l.before as { id?: number } | null)?.id ?? null, l.before_ko) : "");
const SCREEN_KO: Record<LogScreen, string> = { timetable: "시간표", plan: "진도", roster: "학생·반편성", setup: "과정·반 설정", rules: "평가·경보 기준",
  weekly: "주간 기록", dash: "평가 기록 대시보드 › 반별 성적", report: "학생 리포트" };
const SERVER_SCREEN: Record<LogScreen, string> = { timetable: "timetable", plan: "plan", roster: "roster", setup: "setup", rules: "rules", weekly: "input", dash: "dash", report: "report" };
const NOTE_UNDO = "최근 것부터 100건씩 보입니다. 되돌리기는 그 칸의 가장 최근 기록부터 됩니다. 되돌린 것도 기록에 남고 다시 되돌릴 수 있습니다.";
const NOTE_VIEW = "최근 것부터 100건씩 보입니다. 이 화면의 기록은 보기만 합니다(되돌리기는 성적·진도·반편성 칸만 됩니다).";
/** 기록을 좁히는 조건(성적 입력 = 그 회차·반, 학생 리포트 = 그 반) — 화면에 보이는 것과 같은 범위 */
export interface LogScope { session_id?: number; class_id?: number; extra?: string; /** 과정 전체(여러 학기의 것이 한 목록에 보이는 화면) */ course?: boolean }

/** 머리 오른쪽 보조 단추 [바뀐 내역]. after = 되돌린 뒤(또는 되돌리기가 막혀 새로 읽어야 할 때) 화면 자료를 다시 받기 */
export function classLogButton(app: App, screen: LogScreen, after: () => Promise<void> | void, scope: LogScope = {}): TemplateResult {
  return html`<button class="btn" @click=${() => openClassLog(app, screen, after, scope)}>바뀐 내역</button>`;
}

export function openClassLog(app: App, screen: LogScreen, after: () => Promise<void> | void, scope: LogScope = {}): void {
  const course = S.meta?.courses.find((c) => c.id === S.courseId)?.name ?? "";
  const term = S.meta?.terms.find((t) => t.id === S.termId)?.name ?? "";
  // 과정 단위 자료(설정·반편성)는 과정 전체, 나머지는 지금 학기(학기와 상관없는 과정 기록 포함 — 서버가 term_id 없는 줄도 같이 준다)
  const byCourse = screen === "setup" || screen === "roster" || !!scope.course || !S.termId;
  const undoable = screen === "plan" || screen === "roster" || screen === "weekly";
  // 되돌릴 수 있는 기록은 그 칸을 고칠 수 있는 분만: 성적 칸은 성적·실전특강 편집, 진도·반편성 칸은 수업 편집(서버 classUndo 도 같은 판정)
  const edit = screen === "weekly" ? can(app, "scores_weekly", "editor") : can(app, "class", "editor");
  const box = { note: undoable ? NOTE_UNDO : NOTE_VIEW }, other = new Map<HistoryRow["id"], string>();
  let next: { at: string; id: number } | null = null; // [더 보기] = 앞에 받은 줄 다음부터
  const where = { ...(scope.session_id ? { session_id: scope.session_id } : {}), ...(scope.class_id ? { class_id: scope.class_id } : {}) };
  openHistoryDrawer({
    title: "바뀐 내역",
    subtitle: [SCREEN_KO[screen], course, byCourse ? "" : term, scope.extra ?? ""].filter(Boolean).join(" · "),
    empty: "이 화면에서 바뀐 내역이 아직 없습니다.",
    get note() { return box.note; },
    why: undoable && !edit ? `되돌리기는 실전특강 ${screen === "weekly" ? "점수" : "수업"} 입력 권한이 있는 분만 할 수 있습니다.` : undefined,
    load: async ({ more }) => {
      const r = await api<{ ready: boolean; rows: LogRow[]; next: typeof next }>("classLog", { ...(byCourse ? { course_id: S.courseId } : { term_id: S.termId }), screen: SERVER_SCREEN[screen], ...where, limit: 100, ...(more && next ? { before: next } : {}) });
      next = r.next;
      if (!r.ready) box.note = "바뀐 내역 저장을 아직 쓸 수 없어 반 이동 내역만 보입니다.";
      // 진도 칸의 '중요' 표시는 화면에서 뺐다(원장님 12-27 항목 208) — 지난 내역도 보이지 않게(기록은 DB 에 그대로)
      for (const l of r.rows) other.set(l.id, backTo(l));
      const rows = r.rows.filter((l) => !(l.target === "curr" && l.field === "important")).map((l) => ({
        id: l.id, at: l.at, who: l.by_name || "-", action: l.kind_ko,
        target: [l.target_ko, l.label, l.name].filter(Boolean).join(" · "),
        field: l.field_ko === l.target_ko ? "" : l.field_ko,
        diff: `${l.before_ko} → ${l.after_ko}`,
        undoable: edit && l.can_undo,
      }));
      return { rows, more: !!r.next };
    },
    onUndo: edit && undoable ? async (row, send) => {
      if (!(await ask("되돌리기", `${other.get(row.id) ?? ""} ${row.target} ${row.field}: ${row.diff} — 이 내역을 되돌릴까요?`.trim(), "되돌리기"))) return false;
      try {
        await send(() => track(api("classUndo", { log_id: row.id })));
        toast("되돌렸습니다.", "ok");
      } catch (e) {
        if (isCode(e, "not_latest")) toast("그 칸을 그 뒤에 다시 고친 기록이 있어 되돌리지 않았습니다. 가장 최근 기록부터 되돌려 주세요. 목록과 화면을 다시 불러왔습니다.", "bad");
        else if (isCode(e, "cell_conflict")) toast("그 뒤에 다른 분이 다시 고쳐서 되돌리지 않았습니다. 목록과 화면을 다시 불러왔습니다.", "bad");
        else { toast(saveErr(e), "bad"); return false; }
      }
      await after();
      return true;
    } : undefined,
  });
}
