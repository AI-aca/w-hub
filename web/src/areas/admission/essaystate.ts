// 입시 › 자소서(선생님 화면) — 상태·서버 응답 모양·불러오기·저장·AI. 6-9. 화면 조각은 essayedit.ts(편집창)·essayside.ts(피드백·AI·체크리스트·첨삭)·essayview.ts(뷰어).
//   고친 글(초안)은 이 창 메모리에 등록 줄마다 남는다 — 다른 화면에 갔다 와도 이어서 고칠 수 있고, 창을 닫으려 하면 브라우저가 묻는다.
//   저장은 바뀐 문항만, 빈 칸으로 바꾼 문항은 빼고(원본 '저장 불가'), 다른 사람이 먼저 저장했으면 서버가 저장하지 않고 알려 준다(확인하면 다시).
import { api, saveCount } from "../../shared/core/api";
import { ask, errMsg, every, leavingPage, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import type { SaveSt } from "../../shared/ui/save_state";
import type { AiBlock } from "./ailock";
import { charCount, questionLimit, SPLIT_MARK } from "./essaywords";
import { activeSchool, currentItem, type School, schoolItems, schoolsOf } from "./essayschools";
import { mergeFeedback } from "./essaymerge";
import { type Left, leftOf } from "./essayleft";
import { stuSlot } from "../../shell/stuslot";
import { label } from "./state";
import { cameBack, newSeen } from "../../shell/fresh";
import { onlyHere } from "../../shared/core/route";

export const SPLIT = SPLIT_MARK;
export interface Detail { title: string; limit: number | null }
export interface Q { label: string; content: string; limit: number | null; details: Detail[] }
export interface Conf { id: number; name: string; admissionYear: number | null; includeSpaces: boolean; questions: Q[] }
export interface ERow { id: number; school_name: string; question_label: string; content: string | null; writer: string; saved_at: string; by_name: string }
export interface Fb { school_name: string; question_label: string; feedback: string; ver: number; updated_at: string; by_name: string }
export interface Annot { id: number; school_name: string; question_label: string; quote: string; occurrence: number; color: "red" | "green" | "blue"; memo: string; created_by_role: string; created_at: string;
  /** 고치기·지우기 때 돌려보내는 번호(마지막 고친 때) — 그사이 다른 선생님이 고쳤으면 서버가 409 */ base_at: string }
export interface AiRes { id: number; kind: "help" | "checklist"; school_name: string; question_label: string; body: string; created_at: string }
export interface Profile { essay_status: string; essay_teacher_lock: boolean; essay_lock_note: string; essay_locked_at: string | null; student_memo: string }
export interface EssayResp {
  student: { id: string; name: string; name_no: number; same_tag?: string; school_name: string; center_id: number | null };
  track_id: number; school_year: number; track_status: string; student_status: string; target: string; conf: Conf | null; profile: Profile;
  /** 자소서를 쓰는 학교(과학고 지원학교 → 영재학교 지원학교, 항목 116). target·conf = 첫 학교 */
  schools?: School<Conf>[];
  rows: ERow[]; feedback: Fb[]; annotations: Annot[]; ai: AiRes[]; jobs: { id: string; kind: string; school: string; label: string }[];
  latest: Record<string, number>; base: number; ai_ready: boolean;
  /** AI 도움·점검을 지금 시작할 수 없는 까닭(서버 essayBlock — ailock.ts). 옛 서버는 없음 = ai_ready 만 */
  ready?: Record<AiKind, AiBlock | null>;
}
export type AiKind = "help" | "checklist";
export interface AiJob { id: string; status: string; message: string; error: string | null; school: string; label: string; body: string | null; kind: AiKind | null }

/** 문항 하나: 열쇠(학교|라벨) · 화면 이름 · 설정(지원학교 문항이면) */
export interface Item { key: string; school: string; label: string; q: Q | null; old: boolean }
/** 지금 문항에 없는 글의 이름: 지원학교를 바꾼 것인지 · 설정에서 문항이 없어진(이름이 바뀐) 것인지 */
export const oldName = (i: { school: string; label: string }): string => `(${schools().some((x) => x.name === i.school) ? "설정에서 없어진 문항" : "앞 지원학교"}) [${i.school}] ${i.label}`;

export const E = {
  tid: 0, data: null as EssayResp | null, err: "", busy: "",
  /** 불러오는 중인 등록 번호(0 = 없음) · 요청 번호(늦게 온 앞 응답은 버림 — 다른 학생을 누르면 앞 요청을 기다리지 않는다, 검수 Es150) */
  loadingTid: 0, seq: 0,
  /** 불러온 횟수(저장·잠금 뒤 다시 불러오면 늘어남 — 목록 자소서 칸이 이것을 보고 새로 받음) */
  loads: 0,
  key: "", texts: {} as Record<string, string>, fbs: {} as Record<string, string>,
  /** 쓰기 시작할 때 본 판(저장 때 견줌): base = 마지막 자소서 줄 · fbVer = 문항 피드백의 ver. 쓰던 글이 있으면 다시 불러와도(AI 결과 · 첨삭 · 잠금 뒤) 그대로 둔다 — 못 본 글을 묻지 않고 덮지 않게 */
  base: 0, fbVer: {} as Record<string, number>,
  /** 고른 자소서 학교(영재학교·과학고 둘 다 지원한 학생). '' = 첫 학교 */
  school: "",
  /** 처음 열 학교 구분(작업공간 A 영재학교 자소서·과학고 자소서 목록에서 연 학생 — 그 학교 탭으로, 항목 170). '' = 첫 학교 */
  pref: "" as "" | "gifted" | "sci",
  tab: "fb" as "fb" | "help" | "checklist" | "annot", hist: "",
  /** AI 작업: 종류|문항 열쇠 → 작업 번호·멈추기 */
  jobs: {} as Record<string, { id: string; msg: string; stop: () => void }>,
  sel: null as { key: string; quote: string; occurrence: number } | null,
  /** 머리 오른쪽 저장 표시(공용 saveState): 서버가 답한 뒤에만 saved · 실패하면 failed(눌러서 다시) · stMsg = 실패 까닭 */
  st: "" as SaveSt, stMsg: "",
  /** 방금 저장한 글 · 의견(서버가 받은 그대로). 새 자료를 받아 올 때까지 저장된 글로 본다 — 그사이 칸이 저장 앞 글로 돌아가 이어 쓰면 옆 칸 글이 빠졌다 */
  just: {} as Record<string, string>, justFb: {} as Record<string, string>,
};
/** 저장할 수 있는 고친 글이 있는지 */
export const unsaved = (): boolean => !!E.data && items().some((i) => changed(i.key) || fbChanged(i.key));
/** 쓰던 글인데 지금 문항에 없는 것(연 뒤에 지원학교 · 문항이 바뀜, essayleft.ts) */
export const left = (): Left[] => (E.data ? [...leftOf(items(), E.texts), ...leftOf(items(), E.fbs, "선생님 의견")] : []);
export const dirty = (): boolean => unsaved() || left().length > 0;
addEventListener("beforeunload", (e) => { if (dirty() && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
addEventListener("hashchange", () => {
  if (dirty() && !location.hash.includes(`/essay/${E.tid}`)) toast("저장하지 않은 자소서 글이 이 창에 남아 있습니다. 다시 열면 이어서 고칠 수 있습니다.");
});

const k2 = (school: string, label: string) => `${school}|${label}`;
/** 자소서를 쓰는 학교들(과학고·영재학교 — 공용 essayschools.ts) */
export const schools = (): School<Conf>[] => schoolsOf(E.data);
/** 문항 목록: 학교마다 지원학교 문항 + 이 해에 글이 있는 다른 학교 문항(원본 '(구) [학교] 문항') */
export const items = (): Item[] => (E.data ? schoolItems<Q, Conf>(schools(), E.data.rows) : []);
export const cur = (): Item | undefined => currentItem(schools(), items(), E.key, E.school);
const ofNow = (): boolean => items().some((i) => i.key === E.key && !i.old);
/** 지금 보는 학교(문항 고르기·뷰어·글자 수 규칙) */
export const curSchool = (): School<Conf> | undefined => activeSchool(schools(), items(), E.key, E.school);
/** 학교 고르기: 그 학교 첫 문항으로 */
export function pickSchool(name: string): void { E.school = name; E.key = items().find((i) => !i.old && i.school === name)?.key ?? ""; E.sel = null; E.hist = ""; }
/** 목록에서 학생을 열 때 그 목록의 학교 탭으로: 보던 학생이면 바로 바꾸고, 아니면 불러올 때(load) 고른다 */
export function preferKind(tid: number, kind: "" | "gifted" | "sci"): void {
  E.pref = kind;
  if (kind && E.tid === tid && E.data) pickKind(kind); // 그 학생을 뒤에서 새로 읽는 중이어도 — 읽기가 끝나도 고른 학교는 그대로다(load). 전에는 그때 누르면 앞에 보던 학교로 열렸다
}
function pickKind(kind: "gifted" | "sci"): void {
  const s = schools().find((x) => x.kind === kind);
  if (s && s.name !== curSchool()?.name) pickSchool(s.name);
}
/** 저장된 최신 글(지원학교 문항은 꼬리표 없는 옛 글을 대신 씀 — 서버 latest) */
export function saved(key: string): string {
  if (E.just[key] !== undefined) return E.just[key];
  const id = E.data?.latest[key];
  return (id && E.data?.rows.find((r) => r.id === id)?.content) || "";
}
export const text = (key: string): string => E.texts[key] ?? saved(key);
export const changed = (key: string): boolean => E.texts[key] !== undefined && E.texts[key] !== saved(key);
export const fbOf = (key: string): Fb | undefined => E.data?.feedback.find((f) => k2(f.school_name, f.question_label) === key);
const fbSaved = (key: string): string => E.justFb[key] ?? fbOf(key)?.feedback ?? "";
export const fbText = (key: string): string => E.fbs[key] ?? fbSaved(key);
export const fbChanged = (key: string): boolean => E.fbs[key] !== undefined && E.fbs[key] !== fbSaved(key);
/** 세부 문항 글 나누기(칸 수만큼) */
export function splitParts(t: string, n: number): string[] {
  const a = t.includes(SPLIT) ? t.split(SPLIT) : [t];
  return Array.from({ length: Math.max(n, a.length) }, (_, i) => a[i] ?? "");
}
/** 저장할 글: 세부 문항이면 칸마다 앞뒤 공백을 지우고 '[상세분할]'로 잇는다(원본과 같음 — 첨삭 위치도 이 글 기준) */
export const toSave = (i: Item): string => (i.q?.details.length ? splitParts(text(i.key), i.q.details.length).map((p) => p.trim()).join(SPLIT) : text(i.key));
/** 빈 칸(표지·띄어쓰기만)인지 — 원본 '빈 칸으로 수정됨 (저장 불가)' */
export const blank = (t: string): boolean => t.split(SPLIT).join("").trim() === "";

/** 글자 수(원본 getCharCount, 6-2 모듈 charCount): 띄어쓰기 제외 학교면 공백을 뺀다. 표지는 세지 않는다 */
export const count = (t: string, includeSpaces = (curSchool()?.conf ?? E.data?.conf)?.includeSpaces): number => charCount(t.split(SPLIT).join(""), includeSpaces);
/** 문항 제한(6-2 모듈 questionLimit — 목록 글자수 현황과 같은 규칙): 문항 제한, 없으면 세부 항목 제한 합. 0 = 제한 없음 */
export const limitOf = (q: Q | null): number => (!q ? 0 : questionLimit(q));

interface Sent { texts: string[]; fbs: Record<string, string> }
/** 다시 불러온 자료로 바꾸기 전에: 쓰던 글 · 피드백이 있으면 그것을 쓸 때 본 판을 지킨다. sent = 방금 저장한 글(문항) · 피드백 */
function keepSeen(d: EssayResp, sent: Sent): void {
  // 고쳤다가 되돌린 칸은 새 글을 보인다(옛 글이 고친 글로 남지 않게). 방금 저장한 칸에 남은 글은 저장하는 동안 쓴 것 — 저장 앞 글과 같아도 지킨다
  for (const k of Object.keys(E.texts)) if (!changed(k) && !sent.texts.includes(k)) delete E.texts[k];
  for (const k of Object.keys(E.fbs)) if (!fbChanged(k) && sent.fbs[k] === undefined) delete E.fbs[k];
  // 지금 문항에 없는 글(left)은 저장에 들어가지 않으므로 본 판을 붙잡지 않는다
  const now = schoolItems<Q, Conf>(schoolsOf(d), d.rows);
  if (!Object.keys(E.texts).some((k) => now.some((i) => i.key === k))) E.base = d.base;
  // 저장하는 동안 더 쓴 피드백은 방금 저장한 판을 본 것. 서버 글이 보낸 글과 다르면 그 뒤에 다른 분이 또 저장한 것 — 못 본 판으로 둔다(다음 저장 때 묻게)
  E.fbVer = Object.fromEntries(Object.keys(E.fbs).map((k) => {
    const f = d.feedback.find((x) => k2(x.school_name, x.question_label) === k);
    return [k, sent.fbs[k] === undefined ? seenFbVer(k) : f?.feedback === sent.fbs[k] ? f.ver : seenFbVer(k) + 1];
  }));
}
const seenFbVer = (key: string): number => E.fbVer[key] ?? fbOf(key)?.ver ?? 0;

/** 자소서 편집 · 보기 · 보기 큰 창을 열 때마다 새로 읽는다(면접 iqview.ts 와 같은 꼴) — 그사이 지원학교 · 문항을 바꿨거나 학생이 링크로 썼으면 앞 내용이 남아 있었다.
 *  불러오는 동안은 앞 내용을 보이고, 쓰던 글은 load 가 지킨다.
 *  읽기 시작한 뒤에 끝난 저장이 있으면 한 번 더 읽는다 — 입시 정보 창의 저장이 끝나기 전에 자소서를 열면 앞 학교 문항을 받아 그대로 있었다(12-28) */
const SEEN = newSeen();
let readAt = 0;
export function openLoad(app: App, tid: number, kind: "edit" | "view" | "big"): void {
  if ((cameBack(SEEN, kind) || E.tid !== tid || (!E.data && !E.err) || (!E.err && !E.busy && readAt !== saveCount())) && E.loadingTid !== tid) void load(app, tid);
}

/** 돌려주는 값 = 이 요청의 답으로 바뀌었는지(늦게 온 앞 답 · 오류면 false) */
export async function load(app: App, tid: number, sent: Sent = { texts: [], fbs: {} }): Promise<boolean> {
  let ok = false;
  const my = ++E.seq;
  E.loadingTid = tid; readAt = saveCount();
  try {
    const d = await api<EssayResp>("admEssayGet", { track_id: tid });
    if (my !== E.seq) return false; // 그사이 다른 요청(다른 학생·다시 불러오기)이 나감 → 이 응답은 버림
    const fresh = E.tid !== tid;
    if (fresh) { for (const j of Object.values(E.jobs)) j.stop(); Object.assign(E, { texts: {}, fbs: {}, jobs: {}, key: "", school: "", hist: "", sel: null, tab: "fb", st: "", stMsg: "" }); }
    if (fresh || !E.data) { E.base = d.base; E.fbVer = {}; } else keepSeen(d, sent);
    if (!fresh && E.data && (E.data.base !== d.base || schools().map((s) => s.name).join() !== schoolsOf(d).map((s) => s.name).join())) stuSlot.changed?.(d.student.id); // 탭 줄의 지원학교 · '저장 월.일'도 새로
    const was = !fresh && ofNow(); // 보던 문항이 지원학교 문항이었는지
    E.tid = tid; E.data = d; E.just = {}; E.justFb = {}; E.err = ""; E.loads++; ok = true;
    if (fresh && E.pref) pickKind(E.pref);
    if (E.school && !schools().some((s) => s.name === E.school)) E.school = "";
    // 지원학교가 바뀌어 보던 문항이 옛 학교 것이 됐으면 새 학교 문항으로(쓰던 글이 있는 문항은 그대로 둠)
    if (was && !ofNow() && !changed(E.key)) E.key = "";
    if (!items().some((i) => i.key === E.key)) E.key = cur()?.key ?? "";
    for (const j of d.jobs) if (!E.jobs[`${j.kind === "essay_check" ? "checklist" : "help"}|${k2(j.school, j.label)}`]) watch(app, j.kind === "essay_check" ? "checklist" : "help", k2(j.school, j.label), j.id);
  } catch (e) {
    if (my !== E.seq) return false;
    // 열 수 없는 학생(다른 센터 등)·시간 넘김: 그 번호로 오류를 기억해 저절로 다시 부르지 않는다(화면의 [다시 시도])
    if (E.tid !== tid) { for (const j of Object.values(E.jobs)) j.stop(); Object.assign(E, { tid, data: null, just: {}, justFb: {}, texts: {}, fbs: {}, jobs: {}, key: "", school: "", sel: null, st: "", stMsg: "" }); }
    E.err = errMsg(e);
  }
  E.loadingTid = 0;
  app.redraw();
  return ok;
}
/** 지금 열려 있는 것이 이 등록인지(다른 학생을 불러오는 중이면 아님) — 저장 답이 온 뒤 화면을 바꾸기 전에 본다 */
export const openIs = (tid: number): boolean => E.tid === tid && (!E.loadingTid || E.loadingTid === tid);
/** [다시 시도]: 오류를 지우고 그 등록을 다시 부른다 */
export function retry(app: App, tid: number): void { E.err = ""; void load(app, tid); app.redraw(); }

/** 저장하기(원본 #btn-save-ps): 바뀐 글·피드백을 모아 확인 → 저장. 다른 사람이 먼저 저장했으면 묻고 다시. 저장했으면 true */
export async function save(app: App): Promise<boolean> {
  if (E.busy) return false; // 저장·AI 시작 응답을 기다리는 중에는 새로 보내지 않는다(두 번 누름 막기)
  const d = E.data!, here = () => openIs(d.track_id);
  const all = items();
  const its = all.filter((i) => changed(i.key) && !blank(text(i.key)));
  const empty = all.filter((i) => changed(i.key) && blank(text(i.key)));
  const fbs = all.filter((i) => fbChanged(i.key));
  if (!its.length && !fbs.length) { toast(empty.length ? "빈 칸으로 바꾼 문항은 저장하지 않습니다." : "바뀐 내용이 없습니다."); return false; }
  const name = (i: Item) => (i.old ? oldName(i) : schools().length > 1 ? `[${i.school}] ${i.label}` : i.label);
  const msg = [its.length ? `글: ${its.map(name).join(", ")}` : "", fbs.length ? `선생님 의견: ${fbs.map(name).join(", ")}` : "",
    empty.length ? `빈 칸으로 바꾼 문항(${empty.map(name).join(", ")})은 저장하지 않습니다.` : ""].filter(Boolean).join(" · ");
  if (!(await ask("자소서 저장", `${msg} — 저장하시겠습니까?`, "저장"))) return false;
  if (E.busy) return false;
  let sentT = E.texts, sentF = E.fbs, put: Record<string, string> = {}; // 저장 중에 더 쓴 글은 남긴다(보낸 그대로인 칸만 비움)
  const send = () => {
    sentT = { ...E.texts }; sentF = { ...E.fbs }; put = Object.fromEntries(its.map((i) => [i.key, toSave(i)]));
    E.st = "saving"; E.stMsg = ""; app.redraw();
    return api<{ ok: boolean; saved?: number; last?: number; conflict?: { at: string; writer: string; by_name: string; what: string } }>("admEssaySave", {
      track_id: d.track_id, base: E.base,
      items: its.map((i) => ({ school: i.school, label: i.label, content: put[i.key] })),
      feedback: fbs.map((i) => ({ school: i.school, label: i.label, feedback: fbText(i.key), ver: seenFbVer(i.key) })),
    });
  };
  E.busy = "save"; const stay = onlyHere();
  try {
    let r = await send();
    // 다른 분이 먼저 저장함: 지금 것을 새로 읽어 보인 뒤 정하게 하고, 본 판으로 다시 보낸다 — 묻는 사이에 또 저장됐으면 다시 묻는다(force 는 쓰지 않는다: 못 본 피드백까지 덮는다)
    while (!r.ok && r.conflict) {
      const c = r.conflict;
      if (!here() || !(await load(app, d.track_id))) throw new Error("다른 분이 먼저 저장했는데 그 글을 불러오지 못해 저장하지 않았습니다. 다시 저장해 주세요.");
      E.st = ""; app.redraw(); // 묻는 동안은 '저장 중'이 아니다
      // 고르는 창은 이 화면에 있을 때만(할 일 142번). 말없이 그만두면 저장된 줄 아시므로 알린다
      if (!stay()) { toast(`${label(d.student)} 학생 자소서: 다른 분이 먼저 저장했는데 화면을 옮기셔서 묻지 못했습니다. 저장하지 않았습니다.${unsaved() ? " 쓴 글은 자소서 화면에 그대로 있습니다." : ""}`, "bad", { away: true, keep: true }); return false; }
      if (c.what === "feedback") {
        const both = fbs.filter((i) => fbChanged(i.key) && (fbOf(i.key)?.ver ?? 0) !== seenFbVer(i.key)).map((i) => ({ i, f: fbOf(i.key) }));
        const m = both.length ? await mergeFeedback(both.map(({ i, f }) => ({ key: i.key, name: name(i), theirs: f?.feedback ?? "", by: f?.by_name ?? "", at: f?.updated_at ?? null, mine: fbText(i.key) }))) : {};
        if (!m) return false;
        for (const { i, f } of both) { E.fbs[i.key] = m[i.key]; E.fbVer[i.key] = f?.ver ?? 0; }
      } else {
        const who = c.by_name ? `${c.writer}(${c.by_name})` : c.writer || "다른 분", base = E.data!.base;
        if (!(await ask("다른 분이 먼저 저장했습니다", `이 창을 연 뒤에 ${who}이 이 학생의 자소서를 먼저 저장했습니다. 지금 저장하면 이 화면의 글이 최신본이 됩니다(먼저 저장된 글은 이전 버전 목록에 남습니다). 그래도 저장하시겠습니까?`, "그래도 저장"))) return false;
        E.base = base;
      }
      r = await send();
    }
    // 답을 기다리는 사이 다른 학생을 엶: 저장된 것만 알린다 — 앞 학생을 다시 부르면 지금 학생의 칸에 치던 글이 지워진다(틀302)
    if (!here()) { toast(`${label(d.student)} 학생 자소서를 저장했습니다.`, "ok", { away: true }); return true; }
    E.just = { ...E.just, ...put }; // 받아 오기가 실패한 앞 저장 것도 남게 더한다
    E.justFb = { ...E.justFb, ...Object.fromEntries(fbs.map((i) => [i.key, sentF[i.key] ?? ""])) };
    for (const i of [...its, ...empty]) if (E.texts[i.key] === sentT[i.key]) delete E.texts[i.key];
    for (const i of fbs) if (E.fbs[i.key] === sentF[i.key]) delete E.fbs[i.key];
    if (r.saved && r.last) E.base = r.last; // 저장하는 동안 더 쓴 글은 방금 저장한 판을 보고 쓴 것
    E.st = "saved";
    toast("저장했습니다.", "ok");
    await load(app, d.track_id, { texts: its.map((i) => i.key), fbs: Object.fromEntries(fbs.map((i) => [i.key, sentF[i.key] ?? ""])) });
    // 연 뒤에 지원학교 · 문항이 바뀌었으면 쓰던 글이 화면에서 사라진 것처럼 보인다 — 어디에 저장됐는지 알림
    const went = here() ? [...its, ...fbs].filter((i) => !i.old && !items().some((x) => x.key === i.key && !x.old)) : [];
    if (went.length) toast(`그사이 지원학교나 문항이 바뀌었습니다. 쓰던 글은 ${[...new Set(went.map((i) => `[${i.school}] ${i.label}`))].join(", ")} 문항에 저장했습니다. 문항 고르는 칸의 '앞 지원학교' 줄에서 볼 수 있습니다.`, "warn");
    return true;
  } catch (e) {
    if (!here()) { toast(`${label(d.student)} 학생 자소서를 저장하지 못했습니다. ${errMsg(e)}`, "bad", { away: true }); return false; } // 지금 보는 학생의 저장 표시 · 글은 건드리지 않음
    // 저장 안 됨: 고친 글(E.texts·E.fbs)은 그대로 남는다(칸 글이 사라지지 않게). 머리 표시를 누르면 다시 보낸다
    E.st = "failed"; E.stMsg = errMsg(e); toast(E.stMsg, "bad");
    // 연 뒤에 지원학교 · 문항이 바뀌어 거절(409): 새 문항을 받아 보이고, 갈 문항이 없는 글은 상자(left)로 남긴다
    if ((e as { status?: number }).status === 409 && await load(app, d.track_id) && !unsaved()) E.st = "";
    return false;
  } finally { E.busy = ""; app.redraw(); }
}

/** AI 도움받기·체크리스트 시작 → 진행 보기. 같은 글로 이미 받았으면 묻고 다시(redo) */
export async function startAi(app: App, kind: AiKind, it: Item): Promise<void> {
  if (E.busy) return;
  const tid = E.tid, who = label(E.data!.student), body = { track_id: tid, kind, school: it.school, label: it.label, text: toSave(it) };
  E.busy = "ai"; app.redraw();
  try {
    let r: { job_id: string };
    try { r = await api("admEssayAi", { ...body, req: crypto.randomUUID() }); } catch (e) {
      if ((e as { code?: string }).code !== "same_text") throw e;
      if (!openIs(tid)) { toast(`${who} 학생은 같은 글로 이미 받은 결과가 있어 새로 받지 않았습니다.`, "warn", { away: true }); return; } // 옮긴 화면에 앞 학생의 물음을 띄우지 않음
      if (!(await ask("같은 글로 이미 받은 결과가 있습니다", `${errMsg(e)} 그래도 다시 받으시겠습니까?`, "다시 받기"))) return;
      r = await api("admEssayAi", { ...body, req: crypto.randomUUID(), redo: true });
    }
    if (openIs(tid)) watch(app, kind, it.key, r.job_id); // 그사이 다른 학생을 엶: 돌아오면 그 학생의 작업을 이어 본다(load 의 jobs)
  } catch (e) { toast(errMsg(e), "bad"); } finally { E.busy = ""; app.redraw(); }
}
function watch(app: App, kind: AiKind, key: string, id: string): void {
  const jk = `${kind}|${key}`, tid = E.tid;
  E.jobs[jk]?.stop();
  const stop = every(2000, async () => {
    if (E.tid !== tid) return false;
    const j = (await api<{ job: AiJob }>("admEssayAiJob", { track_id: tid, job_id: id })).job;
    if (!openIs(tid)) return false; // 묻는 사이 다른 학생을 엶: 앞 학생을 다시 불러 지금 학생의 칸을 지우지 않음
    if (E.jobs[jk]) E.jobs[jk].msg = j.message;
    if (["queued", "running"].includes(j.status)) { app.redraw(); return true; }
    delete E.jobs[jk];
    if (E.loadingTid && E.loadingTid !== tid) return false; // 다른 학생을 불러오는 중: 여기서 부르면 그 학생의 답이 버려진다
    if (j.status === "done") { toast("AI 결과를 받았습니다.", "ok"); await load(app, tid); } else { toast(j.error || "AI 결과를 받지 못했습니다.", "bad"); app.redraw(); }
    return false;
  });
  E.jobs[jk] = { id, msg: "AI 결과를 만드는 중…", stop };
}
