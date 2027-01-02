// 학생 링크 화면 › 자소서(6-11) — 상태·불러오기·저장·최종 제출·메모 저장, 첫 화면 표 한 줄, 뷰어(인쇄 · PDF로 저장). 쓰는 창 그리기는 stuedit.ts.
//   원본(과학고 사이트 eb11e38) 학생 모드: 표 칸 = 학년도·센터명·학생명·현재 학교·지원학교·최종여부(🔒 선생님 잠금)·글자수 현황·자소서 뷰어·관리([본인 자소서 쓰기]).
//   저장(원본 학생 저장): 문항마다 ✅ 저장 대기 / ➖ 변경 없음 / ❌ 빈 칸(저장 불가)을 보여 주고 묻는다 → 다른 사람이 먼저 저장했으면 다시 묻고 덮어쓴다.
//   최종 제출(원본 🚀): 지원학교 문항이 모두 써졌는지 → 두 번 묻기(1차·최종 경고) → 저장하지 않은 고친 글을 먼저 저장하고 제출(서버 한 번, 막히면 둘 다 안 됨).
//   규칙(선생님 잠금·최종 제출·덮어쓰기)은 서버가 정한다. 화면은 같은 말을 미리 보여 줄 뿐이다.
import { html, nothing, type TemplateResult } from "lit-html";
import { ask, dt, errMsg, leavingPage, toast, ymd } from "../../shared/ui/ui";
import { charCount, questionLimit, SPLIT_MARK } from "./essaywords";
import { chips, type Home, isFoHome, loadHome, redraw, rowCard, sapi, ST } from "./studentpage";
import { editPage } from "./stuedit";
import { essayFileName } from "./print";
import { stuButtons, stuJob, stuWho } from "./stupaper";
import { refused, type SaveSt } from "../../shared/ui/save_state";
import { activeSchool, currentItem, KIND_KO, type School, schoolItems, schoolsOf, schoolTabs, statusOf } from "./essayschools";
import { type Left, leftOf } from "./essayleft";
import { ApiError } from "../../shared/core/api";
import { retryable, saveDone, saveFailed, stuFail } from "./stufail";
import "./essay.css";
import { kstDay } from "../../shared/core/kst";

export const SPLIT = SPLIT_MARK;
export interface Q { label: string; content: string; limit: number | null; details: { title: string; limit: number | null }[] }
interface Row { id: number; school_name: string; question_label: string; content: string | null; writer: string; saved_at: string }
export interface Resp {
  student: { name: string; school_name: string }; school_year: number; target: string;
  conf: Conf | null;
  /** 자소서를 쓰는 학교(과학고 지원학교 → 영재학교 지원학교, 항목 116) */
  schools?: School<Conf>[];
  profile: { essay_status: string; locked: boolean; lock_note: string; student_memo: string; memo_at: string | null };
  rows: Row[]; feedback: { school_name: string; question_label: string; feedback: string; updated_at: string }[];
  annotations: { id: number; school_name: string; question_label: string; quote: string; occurrence: number; color: "red" | "green" | "blue"; memo: string; created_at: string }[];
  checklist: { school_name: string; question_label: string; body: string; created_at: string }[];
  latest: Record<string, number>; base: number;
}
type Conf = { includeSpaces: boolean; questions: Q[] };
export interface Item { key: string; school: string; label: string; q: Q | null; old: boolean }
/** 쓰는 창 상태: 고친 글(문항 열쇠 → 글)은 이 창 메모리에만, 메모 초안, 오른쪽 탭 */
export const P = { data: null as Resp | null, err: "", again: false, key: "", school: "", texts: {} as Record<string, string>,
  /** 쓰기 시작할 때 본 마지막 자소서 줄(저장 때 견줌). 쓰던 글이 있으면 다시 불러와도 그대로 둔다 — 못 본 글을 본 것으로 치면 다른 분이 먼저 저장한 글을 묻지 않고 덮는다 */
  base: 0, memo: null as string | null, busy: "", side: "fb" as "fb" | "check" | "annot",
  /** 메모: 쓰기 시작할 때 있던 글(저장 때 견줌 — 다른 기기에서 먼저 저장한 메모를 모르고 덮지 않게) · 보냈지만 답을 못 받은 글 */
  memoWas: "", memoLost: null as string | null,
  /** 저장 표시(공용 saveState): 서버가 답한 뒤에만 saved · 거절(잠금 등)·끊김이면 failed(고친 글은 화면에 남음) */
  st: "" as SaveSt, stMsg: "",
  /** 방금 저장한 글(서버가 받은 그대로). 새 자료를 받아 올 때까지 저장된 글로 본다 — 그사이 칸이 저장 앞 글로 돌아가면 이어 쓸 때 옆 칸 글이 빠진다(선생님 화면 essaystate.ts 와 같음). 받아 오기가 실패하면 다음 저장 것을 여기에 더한다 */
  just: {} as Record<string, string>,
  /** 보냈지만 답을 못 받은 글(서버에는 들어갔을 수 있음) — 더 고쳐 다시 보낼 때 같이 보내, 내 앞 저장을 '다른 분이 먼저 저장'으로 알리지 않게 */
  lost: [] as SentItem[] };
type SentItem = { school: string; label: string; content: string };
const noteLost = (e: unknown, sent: SentItem[]): void => { if (retryable(e)) P.lost = [...P.lost, ...sent].slice(-20); };

const k2 = (s: string, l: string) => `${s}|${l}`;
/** 자소서 학교들(공용 essayschools.ts — 선생님 화면과 같은 규칙) · 문항 목록 · 지금 문항 · 지금 학교 */
export const schools = (): School<Conf>[] => schoolsOf(P.data);
export const items = (): Item[] => (P.data ? schoolItems<Q, Conf>(schools(), P.data.rows) : []);
export const cur = (): Item | undefined => currentItem(schools(), items(), P.key, P.school);
export const curSchool = (): School<Conf> | undefined => activeSchool(schools(), items(), P.key, P.school);
export function pickSchool(name: string): void { P.school = name; P.key = items().find((i) => !i.old && i.school === name)?.key ?? ""; }
export const saved = (key: string): string => { if (P.just[key] !== undefined) return P.just[key]; const id = P.data?.latest[key]; return (id && P.data?.rows.find((r) => r.id === id)?.content) || ""; };
export const text = (key: string): string => P.texts[key] ?? saved(key);
export const changed = (key: string): boolean => P.texts[key] !== undefined && P.texts[key] !== saved(key);
/** 쓰던 글인데 지금 문항에 없는 것(연 뒤에 지원학교 · 문항이 바뀜, essayleft.ts) */
export const left = (): Left[] => (P.data ? leftOf(items(), P.texts) : []);
export const dirty = (): boolean => !!P.data && (items().some((i) => changed(i.key)) || left().length > 0 || (P.memo !== null && P.memo !== P.data.profile.student_memo));
export const blank = (t: string): boolean => t.split(SPLIT).join("").trim() === "";
export const count = (t: string): number => charCount(t.split(SPLIT).join(""), (curSchool()?.conf ?? P.data?.conf)?.includeSpaces);
export const limitOf = (q: Q | null): number => (!q ? 0 : questionLimit(q as never));
export function splitParts(t: string, n: number): string[] { const a = t.includes(SPLIT) ? t.split(SPLIT) : [t]; return Array.from({ length: Math.max(n, a.length) }, (_, i) => a[i] ?? ""); }
export const toSave = (i: Item): string => (i.q?.details.length ? splitParts(text(i.key), i.q.details.length).map((p) => p.trim()).join(SPLIT) : text(i.key));
/** 그 학교 자소서가 최종 제출됐는지(학교마다 따로 — 영재학교를 제출해도 과학고는 계속 씀). 지금 지원학교가 아닌 학교((구) 문항)는 첫 학교를 따른다(서버와 같음) */
export const isFinal = (school?: string): boolean => !!P.data && statusOf(schools().find((s) => s.name === school) ?? schools()[0], P.data.profile.essay_status) === "최종제출";
/** 학생이 지금 학교 글을 고칠 수 있는지(서버도 같은 규칙으로 거부): 그 학교 최종 제출·선생님 잠금이면 읽기만 */
export const canWrite = (): boolean => !!P.data && !P.data.profile.locked && !isFinal(curSchool()?.name);
export const name = (i: Item) => (i.old ? `(${schools().some((x) => x.name === i.school) ? "없어진 문항" : "앞 지원학교"}) [${i.school}] ${i.label}` : schools().length > 1 ? `[${i.school}] ${i.label}` : i.label);
addEventListener("beforeunload", (e) => { if (dirty() && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });

/** 보던 문항이 지원학교 문항인지 · was = 닫기 전(또는 다시 읽기 전)에 그랬는지 */
const ofNow = (): boolean => items().some((i) => i.key === P.key && !i.old);
let was = false;
export async function load(): Promise<void> {
  try {
    const d = await sapi<Resp>("stuEssayGet");
    for (const k of Object.keys(P.texts)) if (P.data && !changed(k)) delete P.texts[k]; // 고쳤다가 되돌린 칸은 새 글을 보인다(옛 글이 고친 글로 남지 않게)
    if (P.data && P.memo === P.data.profile.student_memo) P.memo = null; // 메모도 같음
    if (P.data) was = ofNow();
    P.data = d; P.just = {}; P.err = "";
    if (!items().some((i) => P.texts[i.key] !== undefined)) Object.assign(P, { base: d.base, lost: [] }); // 지금 문항에 없는 글(left)은 저장에 들어가지 않음
    if (P.school && !schools().some((s) => s.name === P.school)) P.school = "";
    if (was && !ofNow() && !changed(P.key)) P.key = ""; // 지원학교가 바뀌어 보던 문항이 옛 학교 것이 됐으면 새 학교 문항으로(쓰던 글이 있으면 그대로)
    if (!items().some((i) => i.key === P.key)) P.key = cur()?.key ?? "";
  } catch (e) { if (P.data) toast(errMsg(e), "bad"); else { P.err = errMsg(e); P.again = retryable(e); } } // 이미 연 글이 있으면 끊겨도 쓰던 화면을 지우지 않는다
  redraw();
}
export function openPage(page: "edit" | "view"): void { ST.page = page; was = ofNow() || was; P.data = null; P.err = ""; P.st = ""; P.stMsg = ""; redraw(); scrollTo(0, 0); void load(); }
export async function closePage(): Promise<void> {
  if (dirty() && !(await ask("저장하지 않은 글이 있습니다", "저장하지 않은 고친 글(또는 메모)이 있습니다. 닫으면 이 화면에서 사라집니다. 그래도 닫으시겠습니까?", "닫기"))) return;
  was = ofNow(); P.texts = {}; P.memo = null; P.memoLost = null; ST.page = ""; redraw(); void loadHome();
}

/** 첫 화면 › 자소서: 자기 한 줄(원본 표 칸 그대로 — 학생에게는 피드백·선생님 수정 칸 없음).
 *  작업공간 B(외고·국제고)는 센터가 1곳뿐이라 센터명 줄을 두지 않는다(원장님 확정 E-8 ①) */
export function essayHome(h: Home): TemplateResult {
  const pr = h.progress;
  return rowCard([
    ...(isFoHome(h) ? [] : [["센터명", h.student.center] as [string, string]]), ["현재 학교", h.student.school_name], ["지원학교", homeSchools(h)],
    ["최종여부", chips(h)],
    // 학교가 둘이면 학교마다 한 줄(항목 116 — 선생님 목록과 같음)
    ["쓴 글자 수(모든 문항)", (h.schools?.length ?? 0) > 1 ? html`${h.schools!.map((s, i) => html`${i ? html`<br>` : nothing}<span class="note">${KIND_KO[s.kind]} </span>${cnt(s.progress)}`)}` : cnt(pr)],
    ["자소서 보기", html`<button class="lnk" style="min-height:24px" @click=${() => openPage("view")}>보기</button>`], // 보기 = 글 링크(화면 기준)
    ["쓰기", html`<button class="btn sm pri" @click=${() => openPage("edit")}>본인 자소서 쓰기</button>`], // 학생에게 '관리'는 뜻이 맞지 않아 '쓰기'(둘러보기 12-17)
  ], "내 자소서");
}

export function essayPage(): TemplateResult {
  if (P.err && !P.data) return html`<div class="card">${stuFail(P.err, P.again ? () => { P.err = ""; redraw(); void load(); } : null)}</div>`;
  if (!P.data) return html`<div class="loading">불러오는 중…</div>`;
  return ST.page === "view" ? viewer(P.data) : editPage(P.data);
}

/** 뷰어·PDF(원본 openPsViewerModal): 지원학교 문항마다 저장된 최신 글. [인쇄] · [PDF로 저장] = 공용 종이 틀(stupaper.ts — 만든 날 · 쪽 번호 · 누구 것) */
function viewer(d: Resp): TemplateResult {
  const sc = curSchool(), target = sc?.name ?? d.target, fname = essayFileName(d.student.name, target);
  const info = [stuWho(ST.home, d.student.name), `${sc?.kind === "gifted" ? "영재학교" : "지원학교"} ${target || "미정"}`, `${d.school_year}학년도 입시`, `${ymd(new Date())} 기준`].join(" · "); // 날짜 기준은 머리 한 줄 끝(A10 과 같은 꼴)
  return html`<div class="adm-ev">
    <div class="ev-bar noprint"><button class="btn sm" @click=${() => closePage()}>← 닫기</button><span class="sp"></span>
      ${stuButtons(() => stuJob(ST.home, "자기소개서", info, html`<div class="adm-ev ev-sheet">${evPage(d)}</div>`, fname), "btn pri")}</div>
    <div class="noprint">${schoolTabs(schools(), target, (n) => { pickSchool(n); redraw(); })}</div>
    ${evPage(d)}</div>`;
}
/** 문항마다 저장된 글(화면 · 인쇄 종이 같이) */
function evPage(d: Resp): TemplateResult {
  const sc = curSchool(), target = sc?.name ?? d.target, qs = (sc ? sc.conf : d.conf)?.questions ?? [];
  return html`<div class="ev-page">
      <h1 class="ev-title noprint">${d.student.name} 학생의 자소서</h1>
      <div class="ev-meta noprint">${sc?.kind === "gifted" ? "영재학교" : "지원학교"} <b>${target || "미정"}</b> · ${d.school_year}학년도 입시 · ${dt(ymd(kstDay()))} 기준</div>
      ${qs.length ? qs.map((q) => {
        const t = saved(k2(target, q.label)), parts = q.details.length && t.includes(SPLIT) ? splitParts(t, q.details.length) : null;
        return html`<section class="ev-q"><h2>[${q.label}]</h2>${q.content ? html`<div class="ev-prompt">${q.content}</div>` : nothing}
          <div class="ev-ans">${!t.trim() ? html`<span class="note">내용 없음</span>` : parts ? parts.map((p, i) => html`<div class="ev-part"><b>[${q.details[i]?.title || `세부항목 ${i + 1}`}]</b><div class="ev-txt">${p.trim() || html`<span class="note">내용 없음</span>`}</div></div>`)
            : html`<div class="ev-txt">${t}</div>`}</div></section>`;
      }) : html`<div class="empty">작성된 자소서 내용이 없습니다.<span class="noprint"> 지원학교 문항이 아직 준비되지 않았습니다. 선생님께 요청하세요.</span></div>`}
    </div>`;
}

/** 보낸 글(문항 열쇠 → 글) */
const putOf = (its: { school: string; label: string; content: string }[]): Record<string, string> => Object.fromEntries(its.map((i) => [k2(i.school, i.label), i.content]));
/** 저장이 끝난 뒤: 보낸 때와 같은 칸만 비운다 — 저장이 도는 동안 더 쓴 글(칸은 잠기지 않음)은 '고침(저장 전)'으로 남는다 */
function dropSent(cur: Record<string, string>, sent: Record<string, string>): void {
  for (const [k, v] of Object.entries(sent)) if (cur[k] === v) delete cur[k];
}

type SaveResp = { ok: boolean; saved?: number; /** 저장 뒤 마지막 자소서 줄 */ last?: number; status?: string; conflict?: { writer: string; /** 그때 마지막 자소서 줄 */ last?: number } };
/** 저장 · 제출을 보낸다. 다른 분이 먼저 저장했으면 묻고, 그때 있던 글(conflict.last)까지 본 것으로 다시 보낸다 — 묻는 사이 또 저장됐으면 다시 묻는다. null = 취소 */
async function send(action: "stuEssaySave" | "stuEssaySubmit", body: { base: number; items: SentItem[]; school?: string }, msg: string, ok: string): Promise<SaveResp | null> {
  let base = body.base, force = false;
  const go = () => sapi<SaveResp>(action, { ...body, base, ...(force ? { force } : {}), ...(P.lost.length ? { was: P.lost } : {}) });
  let r = await go();
  while (!r.ok && r.conflict) {
    P.st = ""; redraw(); // 묻는 동안은 '저장 중'이 아니다
    if (!(await ask("다른 분이 먼저 저장했습니다", msg, ok))) return null;
    if (r.conflict.last !== undefined) base = r.conflict.last; else force = true; // last 가 없는 답 = 옛 서버
    P.st = "saving"; redraw();
    r = await go();
  }
  P.lost = [];
  return r;
}
/** 서버가 말한 까닭을 그대로 담는다 — 다른 말로 바꾸면 실패 띠(net.ts)가 알리지 않은 줄 알고 같은 일을 또 알린다 */
const lockMsg = (e: unknown) => ((e as { code?: string }).code === "PS_TEACHER_LOCKED"
  ? `[지금은 못 고침] ${errMsg(e)} 이번 것은 저장되지 않았고, 작성한 글은 화면에 그대로 있습니다. 필요하면 복사해 두세요. (선생님이 다시 고치게 하면 저장할 수 있습니다.)` : errMsg(e));
/** 서버가 답하고 거절(잠금·최종 제출 등)했을 때만 다시 불러온다. 연결 끊김·시간 초과(status 0)면 쓰던 글과 [저장 안 됨] 다시 시도를 그대로 둔다 */
const refusal = (e: unknown): boolean => ((e as { status?: number }).status ?? 0) > 0;
const OVERWRITE = "이 창을 연 뒤에 다른 분(학생 또는 선생님)이 이 학생의 자소서를 먼저 저장했습니다. 지금 저장하면 이 화면의 글이 최신본이 됩니다(먼저 저장된 글은 이전 버전 목록에 남습니다). 그래도 저장하시겠습니까? [취소]를 누르면 저장하지 않습니다.";

/** 저장하기(원본 학생 저장): 문항별 상태 보고 → 확인 → 저장(먼저 저장된 글이 있으면 다시 묻기) */
export async function save(): Promise<void> {
  const all = items();
  const lines = all.map((i) => {
    const ch = changed(i.key), empty = blank(text(i.key));
    if (!ch && !saved(i.key) && i.old) return null;
    // 원본의 ✅·➖·❌ 대신 칩(항목 170 — 그림 글자 없음)
    return ch && !empty ? line("ok", "저장 대기", `${name(i)} : 내용 바뀜`) : !ch && !empty ? line("", "바뀐 것 없음", `${name(i)} : 기존 유지`)
      : !ch ? line("bad", "저장 불가", `${name(i)} : 빈 칸`) : line("bad", "저장 불가", `${name(i)} : 내용이 빈 칸으로 바뀜`);
  }).filter((x): x is TemplateResult => x !== null);
  const its = all.filter((i) => changed(i.key) && !blank(text(i.key)) && !isFinal(i.school));
  if (!its.length) { toast("고친 문항이 없거나 모두 빈 칸이어서 저장할 항목이 없습니다."); return; }
  if (!(await askLines("자소서 저장", lines, "위 상태로 최종 저장하시겠습니까?", "저장"))) return;
  const body = { base: P.base, items: its.map((i) => ({ school: i.school, label: i.label, content: toSave(i) })) };
  const sent = { ...P.texts }; // 저장 중에 더 쓴 글은 남긴다(보낸 그대로인 칸만 비움 — 12-23 저장 중 글 버림 점검)
  P.busy = "save"; P.st = "saving"; P.stMsg = ""; redraw();
  try {
    const r = await send("stuEssaySave", body, OVERWRITE, "그래도 저장");
    if (!r) return;
    P.just = { ...P.just, ...putOf(body.items) }; dropSent(P.texts, sent);
    if (r.saved && r.last) P.base = r.last; // 저장하는 동안 더 쓴 글은 방금 저장한 판을 보고 쓴 것
    P.st = "saved"; saveDone("essay");
    // 저장하는 동안 더 쓴 글이 남았으면(보낸 그대로인 칸만 비우므로 남은 것 = 그사이 쓴 글) 그 글까지 저장된 것으로 읽히지 않게
    toast(Object.keys(P.texts).length ? "저장했습니다. 저장하는 동안 더 쓴 글은 아직 저장 전입니다." : "전체 문항의 저장이 성공적으로 완료되었습니다.", Object.keys(P.texts).length ? "warn" : "ok");
    await load();
  } catch (e) { noteLost(e, body.items); P.st = "failed"; P.stMsg = lockMsg(e); saveFailed("essay", P.stMsg); if (refusal(e)) await load(); } finally { P.busy = ""; redraw(); }
}

/** 못 본 글이 있어 제출하지 않았을 때의 말. got = 새 글을 불러왔는지 */
const lateMsg = (writer: string, got: boolean): string => `제출하지 않았습니다. 이 화면을 연 뒤에 ${writer === "학생" ? "다른 기기에서" : "선생님이"} 자소서를 고쳐 저장했습니다. ${got
  ? "고친 글을 불러왔으니 읽어 본 뒤" : "고친 글을 불러오지 못했으니 이 화면을 닫고 다시 열어 읽어 본 뒤"} [모든 문항을 최종본으로 제출하기]를 다시 눌러 주세요.`;
/** 모든 문항을 최종본으로 제출하기(원본 #btn-submit-ps-final) */
export async function submit(): Promise<void> {
  // 영재학교·과학고 둘 다 지원했으면 지금 보고 있는 학교의 문항만 검사·제출(서버도 같은 학교로 검사 — school)
  const sch = curSchool()?.name ?? "", its = items().filter((i) => !i.old && i.school === sch);
  const miss = its.find((i) => blank(toSave(i)));
  if (!its.length) { toast("지원학교 문항이 아직 정해지지 않았습니다. 선생님께 요청하세요.", "bad"); return; }
  if (miss) { toast(`제출 거부: [${miss.label}] 내용이 작성되지 않았습니다. 모든 문항을 작성해야 최종 제출이 가능합니다.`, "bad"); return; }
  // 학교가 둘이면 고른 학교만 잠긴다는 것을 먼저 알린다(학교마다 따로 — 영재학교 제출 뒤에도 과학고 자소서는 쓴다)
  const two = schools().length > 1;
  const first = two ? html`<b>[1차 경고]</b> ${sch} 자소서를 최종 제출합니다. 다른 학교 자소서는 그대로 쓸 수 있습니다. ${sch} 자소서의 <b>'모든 문항'</b>이 한 번에 최종본으로 제출되고, 제출 뒤에는 이 학교 문항을 더 고칠 수 없습니다. 진행하시겠습니까?`
    : html`<b>[1차 경고]</b> 자소서의 <b>'모든 문항'</b>이 한 번에 최종본으로 제출됩니다. 제출 완료 후에는 어떤 문항도 더 이상 고칠 수 없으며, 영구적으로 잠깁니다. 진행하시겠습니까?`;
  if (!(await ask("최종 제출 — 1차 경고", first, "진행"))) return;
  if (!(await ask("최종 제출 — 최종 경고", html`<b>[최종 경고]</b> 정말로 ${two ? `${sch} ` : ""}자소서의 <b>'모든 문항'</b>을 더 쓰거나 고칠 수 없는 '최종본'으로 일괄 제출하는 것이 확실합니까?`, "최종 제출"))) return;
  const ch = items().filter((i) => changed(i.key) && !blank(text(i.key)) && !isFinal(i.school));
  const body = { base: P.base, school: sch, items: ch.map((i) => ({ school: i.school, label: i.label, content: toSave(i) })) };
  P.busy = "submit"; P.st = "saving"; P.stMsg = ""; redraw();
  try {
    // 여기서 쓰던 글이 없으면 물어보고 밀어붙이지 않는다: 그사이 고쳐진 글을 불러와 읽어 본 뒤 다시 누르게 한다(틀353)
    const clean = !items().some((i) => P.texts[i.key] !== undefined), r0 = clean ? await sapi<SaveResp>("stuEssaySubmit", body) : null;
    if (r0 && !r0.ok) { P.st = ""; await load(); saveFailed("submit", lateMsg(r0.conflict?.writer ?? "", P.base >= (r0.conflict?.last ?? 0))); return; }
    const r = r0 ?? await send("stuEssaySubmit", body, `${OVERWRITE} (저장한 뒤 바로 최종 제출합니다)`, "그래도 저장·제출");
    if (!r) return;
    P.just = { ...P.just, ...putOf(body.items) }; for (const i of items()) delete P.texts[i.key];
    P.st = "saved"; saveDone("essay", "submit");
    toast(`${r.saved ? `제출 전에 고친 글(${r.saved}개 문항)을 먼저 저장했습니다. ` : ""}${two ? `성공적으로 최종 제출 처리되어 ${sch} 자소서가 잠겼습니다. 다른 학교 자소서는 계속 쓸 수 있습니다.` : "성공적으로 최종 제출 처리되어 자소서 쓰는 칸이 잠겼습니다."}`, "ok");
    await load(); void loadHome();
  } catch (e) { noteLost(e, body.items); P.st = refused(e) && !ch.length ? "" : "failed"; /* 고친 글 없이 제출만 막혔으면 저장할 것이 없음 */ P.stMsg = lockMsg(e); saveFailed("submit", P.stMsg); if (refusal(e)) await load(); } finally { P.busy = ""; redraw(); }
}

const cnt = (pr: Home["progress"] | undefined) => (pr ? html`<span class="ps-cnt">${pr.written.toLocaleString()} / ${pr.limit.toLocaleString()}자</span>` : html`<span class="note">정보없음</span>`);
/** 첫 화면 지원학교 칸: 과학고·영재학교 둘이면 둘 다(영재학교는 '영재' 표시) */
export const homeSchools = (h: Home) => (h.schools?.length
  ? html`${h.schools.map((s, i) => html`${i ? html`<br>` : nothing}${s.kind === "gifted" ? html`<span class="note">${KIND_KO.gifted} </span>` : nothing}${s.name}`)}` : h.target || "미정");

/** 메모를 보낸다. 다른 기기에서 먼저 저장한 메모가 있으면 그 글을 보이고 묻는다(묻는 사이 또 저장됐으면 다시). false = 취소 — 쓴 글은 칸에 남는다 */
async function putMemo(memo: string): Promise<boolean> {
  for (;;) {
    try { await sapi("stuMemoSave", { memo, seen: P.memoWas }); P.memoWas = memo; if (P.data) P.data.profile.student_memo = memo; return true; } catch (e) {
      if (!(e instanceof ApiError && e.code === "conflict")) throw e;
      const now = (await sapi<Resp>("stuEssayGet")).profile.student_memo;
      if (!(await ask("다른 기기에서 먼저 저장했습니다", html`먼저 저장한 메모가 있습니다.<div class="ps-prompt" style="margin-top:var(--sp-2)">${now || "(빈 메모)"}</div>지금 쓴 글로 바꾸면 위의 메모는 없어집니다. 바꿀까요?`, "바꾸기"))) return false;
      P.memoWas = now;
    }
  }
}
/** 메모 저장(원본 saveMemo — 학생만) */
export async function saveMemo(): Promise<void> {
  if (P.memo === null) return;
  const sent = P.memo;
  P.busy = "memo"; redraw();
  try {
    // 앞에 보낸 글의 답을 못 받았으면 그것부터 똑같이 다시 보낸다 — 내 앞 글을 '다른 기기에서 저장한 글'로 알리지 않게
    if (P.memoLost !== null && P.memoLost !== sent) { if (!(await putMemo(P.memoLost))) return; }
    P.memoLost = null;
    if (!(await putMemo(sent))) return;
    if (P.memo === sent) P.memo = null; saveDone("memo"); toast(P.memo === null ? "메모를 저장했습니다." : "메모를 저장했습니다. 저장하는 동안 더 쓴 글은 아직 저장 전입니다.", P.memo === null ? "ok" : "warn"); await load();
  } catch (e) { if (P.memoLost === null && retryable(e)) P.memoLost = sent; saveFailed("memo", `저장 실패: ${errMsg(e)}`); } finally { P.busy = ""; redraw(); }
}

/** 저장 확인 한 줄: 칩(상태) + 문항 */
const line = (tone: "ok" | "bad" | "", chip: string, t: string): TemplateResult => html`<div><span class=${tone ? `chip ${tone}` : "chip"}>${chip}</span> ${t}</div>`;
/** 줄마다 보이는 확인 창(원본 confirm 의 여러 줄 보고) */
function askLines(title: string, lines: TemplateResult[], q: string, ok: string): Promise<boolean> {
  return ask(title, html`${lines}<p style="margin:var(--sp-2) 0 0">${q}</p>`, ok);
}
