// 모의고사 › 모의고사 설정 저장: 칸마다 자동 저장(성적 입력·내신 입력표와 같은 장치 — shared/ui/cell_queue, drafts).
// 기본 정보 = mockExamCell · 문항 칸 = mockItemCell · 커트라인 칸 = mockCutoffCell. 줄 더하기·삭제·↑↓·표 붙여넣기는 한 번에 적용하는 일이라 따로 보낸다.
// 그사이 다른 분이 같은 칸을 바꿨으면 서버가 쓰지 않고 알려 주고 충돌 창 [내 값으로 바꾸기][그대로 두기]. 지금처럼 거절하는 세 가지:
//   배점을 줄여 넣은 점수가 넘침(넘는 점수 목록을 보이고 [만점으로 맞추고 저장] · [취소], 표 붙여넣기는 400 over_max) · 학년도·차수 겹침(409 conflict) · 점수가 있는 문항 삭제(409 has_scores → 확인 창 뒤 confirm).
import { html, nothing } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { keptMsg, pasteCellsOf } from "../../shared/core/paste_grid";
import { ITEM_NO, ratioOk } from "../../shared/core/mock_calc";
import { sendKeys } from "../../shared/core/resend";
import { cellQueue, type Held, mySaves, sayHeld } from "../../shared/ui/cell_queue";
import { drafts } from "../../shared/ui/drafts";
import { calm, cursorIn, cursorTo, idleSave } from "../../shared/ui/row_carry";
import { keptAny, keptDetail, keptTexts, toBadCell } from "../../shared/ui/kept_text";
import { refused, saveState } from "../../shared/ui/save_state";
import { ask, busyFlag, errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { askCell } from "../../shared/ui/conflict"; import { pressEnd } from "../../shared/ui/leave_wait";
import { busy, type Cutoff, dropCalc, type Exam, type Item, layPasted, leftExam, loadSheet, M, movedFrom, myVer, numIn, saving, type Sheet, type Subj, SUBJ_KO, syncSheet } from "./state";
import { josa } from "../../shared/core/josa";
import { OTHER, saidOther } from "./said_other";
import { type Over, OverMax, overMsg, type Turn, TurnGrade, turnMsg } from "./setup_ask";
import { EXAM_KO, FIELD_KO, idsOf, isText, labelOfCell, MOVED, sameRows, toValue, txt } from "./setup_value";

export const SD = drafts();
/** 서버가 받지 않은 글(시험 이름 · 메모 · 영역 이름 · 커트라인 이름) */
export const SK = keptTexts("mock");
const UI = { pend: 0, /** 줄이 바뀌는 저장(더하기 · 삭제 · 옮기기)이 끝난 뒤 표를 새로 받는 중 */ re: 0, saved: "", failed: false };
const hm = () => new Date().toTimeString().slice(0, 5);
/** 저장 중인 칸(td.inp.saving) */
export const SSAVING = new Set<string>();
export type Kind = "exam" | "item" | "cutoff";
export const sKey = (kind: Kind, row: number, field: string) => `${M.id}:${kind}:${row}:${field}`;

/** 지금 화면 자료의 그 칸 값 */
export function cur(kind: Kind, row: number, field: string): unknown {
  const s = M.sheet;
  if (!s) return undefined;
  if (kind === "exam") {
    const [a, b] = field.split(".") as [keyof Exam, Subj?];
    const v = s.exam[a] as unknown;
    return b ? (v as Record<Subj, unknown>)[b] : v;
  }
  if (kind === "item") { const it = itemOf(row); return it ? it.item[field as keyof Item] : undefined; }
  const c = s.cutoffs.find((x) => x.id === row);
  return c ? c[field as keyof Cutoff] : undefined;
}
function itemOf(id: number): { sb: Subj; i: number; item: Item } | null {
  const s = M.sheet;
  for (const sb of ["math", "sci"] as Subj[]) { const i = s?.items[sb].findIndex((x) => x.id === id) ?? -1; if (s && i >= 0) return { sb, i, item: s.items[sb][i] }; }
  return null;
}

interface Res { value: unknown; ver?: number; conflict?: boolean; deleted?: boolean; exam?: Exam; filled?: number; item?: Item | null; cutoff?: Cutoff | null; over?: Over[]; regrade?: Turn; regraded?: number }
/** 서버가 저장한 칸을 지금 화면 자료에 얹는다 */
function apply(kind: Kind, row: number, r: Res): void {
  const s = M.sheet;
  if (!s) return;
  if (kind === "exam" && r.exam) {
    s.exam = { ...r.exam, ver: s.exam.ver, revs: s.exam.revs }; dropCalc(s); // 번호는 아래 myVer 로만: 그사이 다른 분이 올린 번호까지 따라가면 그분의 값을 받지 않는다
    // 조건 줄 시험 칸·시험 목록도 바로 맞춘다(목록은 다음 받기 전까지 옛 값)
    const row = M.list?.find((x) => x.id === r.exam!.id);
    if (row) Object.assign(row, { title: r.exam.title, date: r.exam.date || null, in_mock_total: r.exam.in_mock_total, school_year: r.exam.school_year, round: r.exam.round });
    if (row) M.year = row.school_year;
    myVer(r.ver); return;
  }
  if (kind === "item" && r.item) { const f = itemOf(row); if (f) { s.items[f.sb][f.i] = { ...r.item }; dropCalc(s); } }
  if (kind === "cutoff" && r.cutoff) { const i = s.cutoffs.findIndex((x) => x.id === row); if (i >= 0) { s.cutoffs[i] = { ...r.cutoff }; dropCalc(s); } }
  myVer(r.ver);
}

class SetConflict extends ApiError { constructor(public res: Res) { super(OTHER, "cell_conflict", 409); } }
interface Q extends Held { app: App; kind: Kind; row: number; field: string; cap?: Over[]; regrade?: number }
const ACT: Record<Kind, string> = { exam: "mockExamCell", item: "mockItemCell", cutoff: "mockCutoffCell" };
const RQ = cellQueue<Q>({
  what: "모의고사 설정", was: (q) => toValue(q.kind, q.field, q.raw),
  put: async (q) => {
    const body: Record<string, unknown> = { ws: q.ws, id: q.exam, field: q.field, value: toValue(q.kind, q.field, q.raw), from: q.before };
    if (q.kind === "item") body.item_id = q.row;
    if (q.kind === "item" && q.field === "max") body.cap = q.cap ?? []; // [] = 넘는 점수가 있으면 목록만 받는다
    if (q.kind === "cutoff") body.cutoff_id = q.row;
    if (q.field === "date") body.regrade = q.regrade ?? 0; // 0 = 학년이 바뀌는 학생이 있으면 목록만 받는다
    const r = await saving(q.app, () => api<Res>(ACT[q.kind], body));
    if (r.conflict) throw new SetConflict(r);
    if (r.over?.length) throw new OverMax(r.over); if (r.regrade) throw new TurnGrade(r.regrade);
    if (M.id === q.exam) apply(q.kind, q.row, r);
    if (M.id === q.exam && q.field.startsWith("areas.")) void loadSheet(q.app, M.id, true); // 영역 이름을 바꾸면 서버가 그 영역 문항도 새 이름으로 바꾼다 → 문항 표도 바로 새 이름으로
    if (r.filled || r.regraded) { toast([r.filled ? `학년이 비어 있던 ${r.filled}명을 채웠습니다.` : "", r.regraded ? `학년 ${r.regraded}명을 새 시행일에 맞게 바꿨습니다.` : ""].filter(Boolean).join(" "), "ok"); if (M.id === q.exam) void loadSheet(q.app, M.id, true); } // 시행일을 넣으면 서버가 학년 빈칸을 그날의 학교 학년으로 채운다
    SD.saved(q.key, q.raw);
    return r.value;
  },
  dropped: (q, e) => { SD.drop(q.key, isText(q.field) && SK.keep(q, e) ? q.raw : undefined); if (q.field === "in_mock_total" && M.id === q.exam) void loadSheet(q.app, M.id, true); },
  skipped: (q) => SD.saved(q.key, q.raw),
  quiet: (e) => e instanceof SetConflict || e instanceof OverMax || e instanceof TurnGrade,
  failed: async (q, e) => {
    if (e instanceof SetConflict) { if (M.id === q.exam) void conflict(q, e.res); else toast(saidOther(q.label, q.kind), "bad"); return; }
    if (e instanceof OverMax || e instanceof TurnGrade) { if (M.id === q.exam) void (e instanceof OverMax ? overAsk(q, e.over) : turnAsk(q, e.turn)); else toast(saidOther(q.label, q.kind, undefined, e.message), "bad"); return; }
    if (e instanceof ApiError && e.status === 404 && M.id === q.exam) await loadSheet(q.app, M.id, true);
  },
  busy: () => busy() || CARRY.waiting || keptAny(),
  cleared: () => { UI.failed = false; UI.saved = ""; },
});
/** 못 보내 보관 중인 칸인가(그 칸의 aria-invalid — 빨간 바깥선은 frame.css '틀린 칸') */
export const heldInv = (key: string) => (RQ.has(key) || SK.get(key) ? "true" : nothing);
export const clearSetupQueue = (why: string): void => { CARRY.drop(); RQ.clear(why); };
function status(): void {
  if (RQ.size) { UI.failed = true; UI.saved = RQ.stuck ? `저장 못 한 칸 ${RQ.size}개 · 서버 오류 — [저장 안 됨]을 눌러 다시 보내 주세요` : `저장 실패 ${RQ.size}칸 · 연결되면 다시 보냅니다`; }
  else if (UI.failed) { if (RQ.last === "ok") { UI.failed = false; UI.saved = `자동 저장됨 ${hm()}`; } else UI.saved = "저장하지 못한 칸이 있습니다 · 알림을 확인해 주세요"; }
}
/** 머리 오른쪽 저장 표시(공용 부품 하나) */
export function setupSave(app: App) {
  const kept = UI.pend || CARRY.waiting || RQ.size ? [] : SK.list(`${M.id}:`);
  if (kept.length) return saveState("failed", { detail: keptDetail(kept), retry: toBadCell });
  return saveState(UI.pend || CARRY.waiting ? "saving" : UI.failed || RQ.size ? "failed" : UI.saved ? "saved" : "",
  { detail: UI.saved, retry: RQ.size ? () => void RQ.retryNow().then(() => { status(); app.redraw(); }) : undefined });
}
const ok = () => { UI.saved = `자동 저장됨 ${hm()}`; UI.failed = false; };

/** 칸 하나 저장(change·고르기). 화면 검사(번호 꼴·숫자)에 걸리면 보내지 않고 알린다. saw = 겹침 창에 보인 다른 분 값(고치기 전 값으로 보낸다 — 창이 떠 있는 사이 또 바뀌었으면 서버가 막아 다시 묻게) */
export async function saveSetup(app: App, kind: Kind, row: number, field: string, raw: string, label: string, saw?: { value: unknown }): Promise<void> {
  if (!M.sheet) return;
  const key = sKey(kind, row, field), before = cur(kind, row, field), kept = SK.take(key), seen = SD.from(key); // seen = 쓰기 시작할 때 보이던 글
  const from = saw ? saw.value : kept ? kept.before : seen === undefined || seen === txt(before) ? before : toValue(kind, field, seen);
  CARRY.drop(key); const it = kind === "item" && field === "max" && raw.trim() === "" ? itemOf(row) : null; // 빈 배점은 서버가 0점으로 읽는다 — 든 점수가 모두 0점으로 깎이는 물음이 뜨지 않게 보내지 않는다
  const bad = it && scored(it.sb, it.i) ? "이미 점수가 들어간 문항이라 배점을 비울 수 없습니다. 배점을 숫자로 넣어 주세요" : kind === "item" && field === "no" && !ITEM_NO.test(raw.trim()) ? "문항번호는 1 또는 1-1 꼴입니다"
    : (field === "max" || field === "math" || field === "sci" || field === "school_year" || field === "round") && raw.trim() !== "" && !Number.isFinite(Number(raw)) ? "숫자가 아닙니다"
    : kind === "exam" && field.startsWith("conv.") && !ratioOk(raw) ? "환산 비율은 1.2 나 2/3 처럼 0 보다 큰 수로 입력하세요(0 으로 나누기 · 0 · 음수 · 글자는 안 됨)" : "";
  if (bad) { SD.drop(key); toast(`${label}: ${bad}. 저장하지 않았습니다.`, "bad"); app.redraw(); return; }
  const now = txt(toValue(kind, field, raw)), going = RQ.current(key), last = going ? toValue(kind, field, going.raw) : before; // last = 보내는 중인 값이 있으면 그 값(없으면 화면 값)
  if (RQ.skip(key, now === txt(before), () => now === txt(last), SD)) { app.redraw(); return; }
  // 이미 넣은 점수의 계산 값이 바뀌는 칸이면 먼저 묻는다(총괄 결정 12-23: 다시 세는 것은 그대로, 묻지 않고 바뀌는 것만 막음). 걸리는 학생이 없으면 묻지 않는다
  const why = recalcWhy(kind, row, field, last, raw);
  pressEnd(); if (why && !(await ask(why.title, why.msg, "바꾸기"))) { SD.drop(key); app.redraw(); return; }
  if (field === "in_mock_total") M.sheet.exam.in_mock_total = raw === "1"; // 체크 칸은 보관 글이 없어 누른 값을 먼저 보인다(실패하면 다시 받아 되돌림)
  await sendSetup({ key, app, kind, row, field, label, raw, before: RQ.current(key)?.before ?? (going && txt(cur(kind, row, field)) === txt(last) ? cur(kind, row, field) : from), ...RQ.stamp(), exam: M.id, fails: 0 });
}
async function sendSetup(q: Q): Promise<void> {
  const { key, app } = q;
  if (!RQ.has(key)) SD.sending(key);
  UI.pend++; SSAVING.add(key); app.redraw();
  try {
    const r = await RQ.send(q);
    if (r === "ok") ok();
    if (r === "offline") { sayHeld(); RQ.arm(() => { status(); app.redraw(); }); }
  } finally { UI.pend--; SSAVING.delete(key); status(); app.redraw(); }
}
/** 점수가 하나라도 들어간 응시 학생 수(문항 자리를 주면 그 문항에 점수가 있는 학생만) */
function scored(sb?: Subj, i?: number): number {
  const t = M.sheet?.takers ?? [];
  if (sb != null && i != null) return t.filter((x) => (sb === "math" ? x.m : x.s)[i] != null).length;
  return t.filter((x) => x.m.some((v) => v != null) || x.s.some((v) => v != null)).length;
}
const shownVal = (v: unknown) => (txt(v) === "" ? "빈칸" : txt(v));
/** 저장하면 이미 넣은 점수의 계산 값(환산 · 석차 · 백분위 · 영역 점수 · 커트라인 비교)이 바뀌는 칸인가 → 확인 창 글. 걸리는 학생이 0 이면 null */
export function recalcWhy(kind: Kind, row: number, field: string, before: unknown, raw: string): { title: string; msg: string } | null {
  const s = M.sheet; if (!s) return null;
  const ch = `${shownVal(before)} → ${shownVal(toValue(kind, field, raw))}`;
  if (kind === "exam" && field.startsWith("conv.")) {
    const n = scored();
    return n ? { title: "환산 비율 바꾸기", msg: `${EXAM_KO[field]}을 ${josa(ch, "으로")} 바꾸면 이 시험에 이미 점수가 들어간 학생 ${n}명의 환산 점수와 석차 · 상위 %가 새 비율로 다시 계산됩니다(종합성적 · 순위별 정리 · 성적표 · 두 시험 합계 · 성적 추이). 넣은 점수는 그대로입니다. 바꿀까요?` } : null;
  }
  if (kind === "exam" && field.startsWith("areas.")) {
    const n = scored();
    return n ? { title: "영역 바꾸기", msg: `${EXAM_KO[field]}을 ${josa(ch, "으로")} 바꾸면 이미 점수가 들어간 학생 ${n}명의 영역 점수 · 영역 석차가 다시 계산됩니다. 문항이 쓰고 있는 영역은 목록에서 뺄 수 없습니다(그 문항의 영역을 먼저 바꿔 주세요). 바꿀까요?` } : null;
  }
  if (kind === "item" && field === "area") {
    const f = itemOf(row), n = f ? scored(f.sb, f.i) : 0;
    return n && f ? { title: "문항 영역 바꾸기", msg: `${SUBJ_KO[f.sb]} ${f.item.no}번 문항의 영역을 ${josa(ch, "으로")} 바꾸면 이 문항에 점수가 있는 학생 ${n}명의 영역 점수 · 영역 석차가 다시 계산됩니다. 바꿀까요?` } : null;
  }
  // 커트라인: 값이 있던 칸을 바꾸거나 비울 때만(처음 넣는 칸은 새 기준이 생길 뿐 바뀌는 값이 없음)
  if (kind === "cutoff" && (field === "math" || field === "sci") && txt(before) !== "") {
    const c = s.cutoffs.find((x) => x.id === row), n = scored();
    return n && c ? { title: "커트라인 바꾸기", msg: `'${c.name}' 커트라인의 ${FIELD_KO[field]}을 ${josa(ch, "으로")} 바꾸면 이 시험에 점수가 들어간 학생 ${n}명 기준의 이 커트라인의 상위 %와, 두 시험 합계 · 성적표에 보이는 커트라인 넘은 학생 수가 바뀝니다. 바꿀까요?` } : null;
  }
  return null;
}

/** 줄인 배점보다 큰 점수가 있을 때(옛 화면과 같은 물음): 누구의 몇 점인지 보이고 [만점으로 맞추고 저장] · [취소]. 본 목록(cap)을 같이 보내 그사이 달라졌으면 서버가 새 목록을 다시 준다. pressEnd = 칸에 넣은 값을 두고 묻는 것이라, 답이 온 때 다른 화면이어도 묻는다(막으면 넣은 값이 말없이 버려진다 — 할 일 142번) */
async function overAsk(q: Q, over: Over[]): Promise<void> {
  pressEnd(); const yes = await ask("배점보다 큰 점수", overMsg(q.label, q.raw, over), "만점으로 맞추고 저장");
  if (yes && M.id === q.exam) { await sendSetup({ ...q, cap: over, fails: 0 }); if (!RQ.has(q.key) && cur("item", q.row, "max") === Number(q.raw)) { toast(`점수 ${over.length}개를 만점으로 맞추고 저장했습니다.`, "ok"); await syncSheet(q.app, M.id); } }
}
/** 시행일을 바꾸면 저절로 채워진 학년도 바뀔 때: 누가 어떻게 바뀌는지 보이고 [바꾸고 저장] · [취소] */
async function turnAsk(q: Q, t: Turn): Promise<void> { pressEnd(); if (await ask("시행일과 함께 바뀌는 학년", turnMsg(q.raw, t), "바꾸고 저장") && M.id === q.exam) await sendSetup({ ...q, regrade: t.n, fails: 0 }); }

async function conflict(q: Q, r: Res): Promise<void> {
  if (r.deleted) { toast(`${q.label}: 그사이 다른 분이 이 줄을 삭제해 저장하지 않았습니다.`, "bad"); await loadSheet(q.app, M.id, true); return; }
  apply(q.kind, q.row, { ...r, ver: undefined }); q.app.redraw();
  const a = await askCell({ what: q.label, theirs: txt(r.value), mine: q.raw });
  q.app.redraw(); // 머리의 저장 표시
  if (a && M.id === q.exam) await saveSetup(q.app, q.kind, q.row, q.field, q.raw, q.label, r);
}

/** 한 번에 적용하는 일(줄 더하기·삭제·옮기기·붙여넣기): 끝나면 시험 한 장을 다시 받는다(문항 자리가 바뀌면 점수 칸 자리도 바뀜).
 *  unsure = 답을 못 받아 들어갔는지 모를 때 부른다 · quiet = 서버가 거절한 것은 알리지 않는다(부른 쪽이 고친 것으로 이어 보낸다) */
async function whole<T>(app: App, fn: () => Promise<T>, done: string, o: { unsure?: () => void; quiet?: boolean; /** 줄은 그대로인 일(표 붙여넣기) */ cells?: boolean } = {}): Promise<T | null> {
  UI.pend++; app.redraw();
  try { const r = await saving(app, fn); if ((r as { conflict?: boolean } | null)?.conflict) UI.saved = ""; else ok(); if (done) toast(done, "ok"); return r; }
  catch (e) { const no = refused(e); if (!no) o.unsure?.(); if (!no || !o.quiet) toast(errMsg(e), "bad"); return null; }
  finally { const k = o.cells ? 0 : 1; UI.pend--; UI.re += k; await loadSheet(app, M.id, true).finally(() => { UI.re -= k; }); }
}
/** 줄 더하기는 다시 보내기 열쇠를 붙인다(항목 128, shared/core/resend): 같은 내용을 다시 보내면(응답을 못 받아 다시 누름) 같은 열쇠라 서버가 두 번 넣지 않는다.
 *  전에는 누를 때마다 새 열쇠라 다시 누른 줄을 막지 못했다(L9). 성공하면 열쇠를 버린다 */
const KEYS = sendKeys();
type Add = "mockItemAdd" | "mockCutoffAdd";
interface Added { exists?: boolean; cutoffs?: Cutoff[] }
async function addKeyed(app: App, action: Add, body: Record<string, unknown>, o: Parameters<typeof whole>[3] = {}): Promise<Added | null> {
  const r = await whole(app, () => api<Added>(action, { ...body, client_key: KEYS.of(body) }), "", o);
  if (r != null) KEYS.done(body);
  return r;
}
/** 답을 못 받은 줄 더하기(at.lost — 들어갔는지 모름)를 다시 누르면, 새로 셈하거나 고친 것을 보내지 않고 그때 보낸 것을 그대로 다시 보낸다: 들어갔던 것이면 서버가 더 만들지 않고 그 줄을 준다(was).
 *  그때 것을 서버가 거절하면(들어가지 않았음) 지금 것(now)을 보낸다. 전에는 고친 이름 · 다음 번호로 새로 보내 두 줄이 됐다(2027-01-01) */
async function addAgain<S>(app: App, action: Add, at: { lost?: S }, body: (s: S) => Record<string, unknown>, now: () => S | null): Promise<{ r: Added; sent: S; was: boolean } | null> {
  const old = at.lost, go = async (sent: S, quiet: boolean) => {
    at.lost = undefined;
    const r = await addKeyed(app, action, body(sent), { quiet, unsure: () => { at.lost = sent; } });
    return r && { r, sent, was: quiet && !!r.exists };
  };
  if (old) { const x = await go(old, true); if (x || at.lost) return x; }
  const s = now();
  return s && await go(s, false);
}

type NewItem = { no: string; area: string; max: number };
/** 답을 못 받은 [+ 문항] · [+ 10문항](시험:과목:몇 줄마다 하나) */
const LOST = new Map<string, { lost?: NewItem[] }>();
/** 문항 n줄 더하기: 끝 문항 다음 번호부터, 영역은 그 과목 첫 영역, 배점은 끝 문항과 같게 */
export async function addItems(app: App, sb: Subj, n: number): Promise<void> {
  if (!M.sheet) return;
  const id = M.id, k = `${id}:${sb}:${n}`, at = LOST.get(k) ?? {};
  LOST.set(k, at);
  const x = await addAgain(app, "mockItemAdd", at, (items) => ({ id, subject: sb, items }), () => {
    const s = M.sheet;
    if (!s || M.id !== id) return null;
    const its = s.items[sb], last = its.at(-1), base = Math.max(0, ...its.map((y) => Number(y.no.split("-")[0]) || 0)); // 가장 큰 번호 다음부터(줄을 옮겨 끝 줄이 작은 번호여도 겹치지 않게)
    if (its.length + n > 200) { toast("한 과목 문항은 200개까지입니다.", "bad"); return null; }
    return Array.from({ length: n }, (_, i) => ({ no: String(base + i + 1), area: s.exam.areas[sb][0] ?? "", max: last?.max ?? 0 }));
  });
  if (x?.was) toast(`앞서 누른 [+ ${n === 1 ? "" : n}문항]이 이미 들어가 있습니다(답만 끊겼습니다). 더 넣으려면 한 번 더 누르세요.`, "", { keep: true });
}
/** 설정 화면의 삭제(시험·문항·커트라인) 중: 확인 창 뒤 응답을 기다리는 동안 [삭제]를 다시 누르지 못하게(settings.ts ?disabled=${SET_DEL.busy}, UX 3차 점검 1) */
export const SET_DEL = busyFlag();
/** 문항 삭제: 점수가 있으면 서버가 거절(has_scores) → 확인 창 → 물은 점수 수와 함께 다시. 묻는 사이 점수가 더 들어왔으면 서버가 또 거절해 새 수로 다시 묻는다 */
export async function delItem(app: App, it: Item, sb: Subj): Promise<void> {
  if (SET_DEL.busy) return; // 점수 확인 창·응답을 기다리는 동안 다시 누름은 아무것도 하지 않는다
  await SET_DEL.run(() => app.redraw(), () => delItemOnce(app, it, sb));
}
async function delItemOnce(app: App, it: Item, sb: Subj): Promise<void> {
  const s = M.sheet;
  if (!s || it.id == null) return;
  const id = M.id, ws = app.ws, name = `${SUBJ_KO[sb]} ${it.no}번 문항`; UI.pend++; app.redraw();
  try {
    for (let told: number | undefined; ;) {
      try {
        const r = await saving(app, () => api("mockItemDelete", { ws, id, item_id: it.id, confirm: told !== undefined, scores: told }));
        ok(); toast(told === undefined ? `${name}을 삭제했습니다.` : `${name}과 점수 ${typeof r.deleted_scores === "number" ? r.deleted_scores : told}개를 삭제했습니다.`, "ok"); return;
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "has_scores")) return void toast(errMsg(e), "bad");
        const i = s.items[sb].findIndex((x) => x.id === it.id); // 개수는 서버 409 글에서(5초 확인 전에 다른 분이 넣은 점수까지 센다). 글 모양이 달라지면 화면 자료로 센다
        const n = Number(/점수가 (\d+)개/.exec(e.message)?.[1] ?? s.takers.filter((t) => (sb === "math" ? t.m : t.s)[i] != null).length);
        if (!(await ask("문항 삭제", `${told === undefined ? "" : `그사이 다른 분이 점수를 더 넣어 ${told}개에서 ${n}개가 되었습니다. `}${name}을 삭제합니다. 삭제하면 이 문항의 점수 ${n}개도 함께 삭제됩니다. 삭제한 점수는 [바뀐 내역]에 남습니다.`, "삭제"))) return;
        told = n;
      }
    }
  } finally { UI.pend--; UI.re++; await loadSheet(app, M.id, true).finally(() => { UI.re--; }); }
}
/** ↑·↓ : over = 화면에서 바로 위·아래에 보이던 줄 */
export async function moveRow(app: App, kind: "item" | "cutoff", id: number, dir: "up" | "down", over: number): Promise<void> {
  const exam = M.id;
  await whole(app, () => api(kind === "item" ? "mockItemMove" : "mockCutoffMove", { id: exam, [kind === "item" ? "item_id" : "cutoff_id"]: id, dir, over }), "");
}
export async function delCutoff(app: App, c: Cutoff): Promise<void> {
  if (c.id == null || SET_DEL.busy) return;
  const id = c.id, exam = M.id, left = leftExam(`커트라인 '${c.name}' 줄을 삭제하지 않았습니다`);
  await mySaves(() => UI.pend); // 방금 고친 이름 · 점수가 저장된 뒤의 줄로 묻는다(옛 줄로 견주면 혼자인데 '다른 분이 고쳤습니다' — 틀89)
  if (movedFrom(exam)) return left(); if (SET_DEL.busy) return;
  c = M.sheet?.cutoffs.find((x) => x.id === id) ?? c;
  const text = (x: Cutoff) => `'${x.name}'(수학 ${x.math ?? "-"} · 과학 ${x.sci ?? "-"})`;
  if (!(await ask("커트라인 삭제", `커트라인 ${text(c)} 줄을 삭제합니다. 삭제할까요?`, "삭제"))) return;
  // 지우기 직전에 다시 받아, 그사이 다른 분이 고친 줄이면 지금 값으로 다시 묻는다. 받은 뒤 지우기까지의 짧은 틈은 본 값(from)을 같이 보내 서버가 막는다(저장 걷기 12-24)
  await SET_DEL.run(() => app.redraw(), async () => {
    let was = text(c);
    for (;;) {
      let now: Cutoff | undefined;
      try { now = (await api<Sheet>("mockGet", { id: exam })).cutoffs.find((x) => x.id === c.id); } catch (e) { toast(errMsg(e), "bad"); return; }
      if (!now) { toast(`커트라인 ${was} 줄은 이미 삭제되어 있습니다.`); await loadSheet(app, M.id, true); return; }
      if (text(now) === was) {
        const from = { name: now.name, math: now.math, sci: now.sci };
        const r = await whole(app, () => api<{ conflict?: boolean }>("mockCutoffDelete", { id: exam, cutoff_id: c.id, from }), "");
        if (r?.conflict) continue; // 그 틈에 바뀜 → 다시 받아 지금 값으로 묻는다
        if (r) { SK.forget(sKey("cutoff", c.id!, "")); toast("삭제했습니다.", "ok"); }
        return;
      }
      const old = was;
      was = text(now);
      await loadSheet(app, M.id, true);
      if (!(await ask("커트라인 삭제", `그사이 다른 분이 ${old} 줄을 ${josa(was, "으로")} 고쳤습니다. 이 줄을 삭제할까요?`, "삭제"))) return;
    }
  });
}
/** 아직 서버에 없는 커트라인 새 줄. lost = 보냈지만 답을 못 받은 값 */
interface CutText { name: string; math: string; sci: string }
export interface NewCut extends CutText { k: number; busy?: boolean; lost?: CutText }
const newSel = (k: number) => `tr[data-newcut="${k}"]`, cutSel = (id: number) => `tr[data-cut="${id}"]`;
/** 새 줄에서 저장된 줄로 커서가 옮겨 간 칸(shared/ui/row_carry) */
const CARRY = idleSave();
export function carryCut(app: App, id: number, field: string, raw: string, label: string): void {
  const exam = M.id, st = RQ.stamp(), key = sKey("cutoff", id, field), before = cur("cutoff", id, field);
  if (CARRY.typed(key, () => {
    if (M.id === exam && M.sheet) void saveSetup(app, "cutoff", id, field, raw, label);
    else void sendSetup({ key, app, kind: "cutoff", row: id, field, label, raw, before, ...st, exam, fails: 0 });
  })) app.redraw();
}
export const carryCutLeave = (id: number, field: string): void => CARRY.leave(sKey("cutoff", id, field));
/** 커트라인 새 줄 저장(이름을 넣으면 그때 만든다). 보내는 동안 새 줄은 화면에 그대로 있고, 그 사이 친 점수·이름은 답이 온 뒤 저장된 줄에 이어서 저장한다.
 *  전에는 보내자마자 새 줄을 화면에서 뺐다가 저장된 줄을 그려, 이름 → Tab → 점수로 이어 친 글자가 아무 데도 들어가지 않았다. gone = 화면의 새 줄 빼기 */
export async function commitCutoff(app: App, n: NewCut, gone: () => void): Promise<void> {
  if (!n.name.trim() || n.busy) return;
  const exam = M.id, st = RQ.stamp();
  n.busy = true; UI.pend++;
  try {
    const x = await addAgain(app, "mockCutoffAdd", n, (c: CutText) => ({ id: exam, rows: [{ name: c.name.trim(), math: numIn(c.math), sci: numIn(c.sci) }] }), () => ({ name: n.name, math: n.math, sci: n.sci }));
    const made = x?.r.cutoffs?.[0], sent = x?.sent;
    if (!made || !sent) return; // 못 넣음: 새 줄이 쓴 글과 함께 남는다(까닭은 알림)
    await calm(newSel(n.k));
    const more = (["name", "math", "sci"] as const).filter((f) => n[f] !== sent[f]);
    const lab = (f: string) => labelOfCell("cutoff", f, `커트라인 '${made.name}'`);
    if (x.was && more.length) toast(`앞서 보낸 '${made.name}' 줄이 이미 들어가 있어(답만 끊겼습니다) 그 줄을 고칩니다.`, "", { keep: true });
    if (M.id !== exam || !M.sheet) { // 그사이 다른 시험으로 옮김: 그 시험 번호로 마저 보낸다
      for (const f of more) void sendSetup({ key: `${exam}:cutoff:${made.id}:${f}`, app, kind: "cutoff", row: made.id!, field: f, label: lab(f), raw: n[f], before: made[f], ...st, exam, fails: 0 });
      return;
    }
    if (!M.sheet.cutoffs.some((c) => c.id === made.id)) { M.sheet.cutoffs.push(made); dropCalc(M.sheet); } // 새로 받기가 미뤄졌으면 먼저 얹는다
    const at = cursorIn(newSel(n.k)), typing = more.find((f) => f === at?.f);
    gone(); app.redraw();
    const el = at && cursorTo(cutSel(made.id!), at, typing && n[typing]);
    if (el) CARRY.arm(sKey("cutoff", made.id!, at.f));
    for (const f of more) {
      const key = sKey("cutoff", made.id!, f);
      if (el && f === typing) { SD.hold(key, n[f], el as HTMLInputElement); carryCut(app, made.id!, f, n[f], lab(f)); }
      else { SD.hold(key, n[f]); void saveSetup(app, "cutoff", made.id!, f, n[f], lab(f)); }
    }
  } finally { n.busy = false; UI.pend--; app.redraw(); }
}

/** 문항·커트라인 표에 엑셀 붙여넣기: 저장된 줄의 칸은 mockSetupPaste 한 번에(하나라도 틀리면 아무것도 넣지 않음), 표 밖으로 넘친 줄은 줄 더하기로.
 *  저절로 다시 보내지 않는다(실패하면 새로 받은 뒤 사람이 다시 붙여넣는다). */
export async function pasteSetup(app: App, table: "item" | "cutoff", sb: Subj, r0: number, c0: number, e: ClipboardEvent): Promise<void> {
  const lines = pasteCellsOf(e.clipboardData?.getData("text") ?? "");
  if (!lines) return;
  e.preventDefault();
  const id = M.id, left = leftExam(`${table === "item" ? `${SUBJ_KO[sb]} 문항` : "커트라인"} 표를 붙여넣지 않았습니다`), ws = app.ws, was = idsOf(M.sheet, table, sb); // 붙여넣은 때의 시험과 줄 차례: 앞 저장을 기다리는 사이 옮겨도 넘친 줄이 옮긴 시험에 들어가지 않게 끝까지 이것으로 보낸다(틀114)
  await mySaves(() => UI.pend + UI.re); // 삭제 · 옮기기는 표를 새로 받은 뒤의 줄과 견준다
  if (movedFrom(id)) return left(); // 기다리는 사이 다른 시험으로 옮김
  const s = M.sheet; if (!s) return;
  const fields = table === "item" ? ["no", "area", "max"] : ["name", "math", "sci"];
  const rows = sameRows(was, idsOf(s, table, sb), r0, lines.length); if (!rows) return toast(MOVED, "bad", { keep: true });
  const cells: { table: string; row_id: number; field: string; value: unknown; from: unknown }[] = [], extra: Record<string, string>[] = [], over: string[] = []; // over = 표 오른쪽 밖이라 넣을 칸이 없는 글
  let kept = 0; // 붙여넣은 글이 빈칸인데 값이 있는 칸(있던 값 그대로)
  lines.forEach((vals, i) => {
    const row = rows[i], add: Record<string, string> = {};
    vals.forEach((v, j) => {
      const f = fields[c0 + j];
      if (!f) { if (v.trim() !== "") over.push(`붙여넣은 글 ${i + 1}번째 줄 ‘${v.trim().length > 20 ? `${v.trim().slice(0, 20)}…` : v.trim()}’`); return; }
      if (row?.id != null && v.trim() === "" && txt(cur(table, row.id, f)) !== "") kept++;
      else if (row?.id != null) cells.push({ table, row_id: row.id, field: f, value: toValue(table, f, v), from: cur(table, row.id, f) ?? null });
      else add[f] = v.trim();
    });
    if (!row && Object.values(add).some((x) => x !== "")) extra.push(add); // 표 밖의 빈 줄은 새 줄로 만들지 않음
  });
  if (cells.length > 2000) { toast(`한 번에 붙여넣을 수 있는 칸은 2,000칸까지입니다(이번 ${cells.length}칸). 아무것도 넣지 않았습니다.`, "bad"); return; }
  if (over.length && !(await ask("표 밖으로 넘친 칸이 있습니다", html`<p style="margin-top:0">붙여넣는 글 가운데 <b>${over.length}칸은 표 오른쪽 끝을 넘어 넣을 칸이 없습니다</b>. 그 칸은 빼고 나머지만 넣습니다. 자리가 한 칸 밀렸으면 [취소]하고 붙여넣을 칸을 다시 고르세요.</p>
    <div class="note" style="max-height:200px;overflow:auto" data-testid="paste-over">${over.slice(0, 50).map((x) => html`<div>${x}</div>`)}${over.length > 50 ? html`<div>… 외 ${over.length - 50}칸</div>` : nothing}</div>`, "빼고 붙여넣기", "취소"))) return;
  if (M.sheet?.exam.id !== s.exam.id) return; // 묻는 사이 다른 시험으로 옮겼으면 넣지 않음
  // 계산 값이 바뀌는 칸(커트라인 점수 · 문항 영역)이 붙여넣기로 바뀌면 한 번 묻는다(칸 하나 저장과 같은 규칙)
  const hits = cells.filter((c) => (table === "cutoff" ? (c.field === "math" || c.field === "sci") && txt(c.from) !== "" : c.field === "area") && txt(c.value) !== txt(c.from)).length, n = hits ? scored() : 0;
  if (n && !(await ask("붙여넣기로 계산 값 바꾸기", `붙여넣는 칸 중 ${hits}칸(${table === "cutoff" ? "커트라인 점수" : "문항 영역"})이 바뀌어, 이 시험에 점수가 들어간 학생 ${n}명의 ${table === "cutoff" ? "커트라인의 상위 % · 커트라인 넘은 학생 수" : "영역 점수 · 영역 석차"}가 다시 계산됩니다. 붙여넣을까요?`, "붙여넣기"))) return;
  if (cells.length) {
    const at = new Map(cells.map((c) => [`${id}:${c.table}:${c.row_id}:${c.field}`, c])), send = async () => { const x = await api<Pick<Sheet, "items" | "cutoffs"> & { changed: number }>("mockSetupPaste", { ws, id, cells: [...at].map(([k, c]) => ({ ...c, was: RQ.tried(k) })) }); if (M.id === id) layPasted(x); for (const k of at.keys()) SD.mine(k); return x; };
    const r = await whole(app, () => RQ.hold(send, (k, x) => { const c = at.get(k), row = c && [...x.items.math, ...x.items.sci, ...x.cutoffs].find((y) => y.id === c.row_id && (c.table === "item") === ("no" in y)); return row && row[c!.field as keyof typeof row]; }, new Map([...at].map(([k, c]) => [k, c.value]))), "", { cells: true }); // 붙여넣는 동안 친 칸은 끝난 뒤에 그 위에 저장한다(틀130)
    if (!r) return;
    toast(`${cells.length}칸을 붙여넣어 저장했습니다(바뀐 칸 ${r.changed}).`, "ok");
  }
  if (kept) toast(keptMsg(kept), "", { keep: true });
  if (!extra.length) return;
  const to = () => (M.id === id ? "" : `[${s.exam.school_year}학년도 ${s.exam.round}차] `); // 옮긴 뒤면 어느 시험에 넣었는지
  if (table === "item") {
    const items = extra.map((x) => ({ no: x.no ?? "", area: x.area ?? "", max: numIn(x.max ?? "") ?? 0 }));
    if (items.some((x) => !ITEM_NO.test(x.no))) { toast("표 밖으로 넘친 줄의 문항번호가 1 또는 1-1 꼴이 아니라 그 줄은 넣지 않았습니다.", "bad"); return; }
    if (await addKeyed(app, "mockItemAdd", { ws, id, subject: sb, items })) { const none = items.filter((x) => !x.area).length; toast(`${to()}문항 ${items.length}줄을 더했습니다.${none ? ` 그 가운데 영역이 빈 ${none}줄은 영역을 고르기 전까지 점수와 만점에 들어가지 않습니다.` : ""}`, none ? "" : "ok", { keep: !!none }); }
  } else {
    const add = extra.filter((x) => x.name);
    if (add.length !== extra.length) toast("이름이 빈 커트라인 줄은 넣지 않았습니다.", "bad");
    if (!add.length) return;
    if (await addKeyed(app, "mockCutoffAdd", { ws, id, rows: add.map((x) => ({ name: x.name, math: numIn(x.math ?? ""), sci: numIn(x.sci ?? "") })) })) toast(`${to()}커트라인 ${add.length}줄을 더했습니다.`, "ok");
  }
}
/** 5초 확인 말고 지금 다시 받기(충돌 뒤 등) */
export const refresh = (app: App) => syncSheet(app, M.id);
