// 입시 › 공통과제 — 작업공간 B(외고·국제고). 7단계 PR 7-B(54번 E-6, 원본 옛 외고 사이트 common_assignments).
//   ① 입시 › 면접 › 왼쪽 '공통과제' 줄(관리, #/<ws>/interview/assign — 날마다 하는 일이라 설정 화면이 아닌 면접 메뉴에 둔다, 뼈대 8절·#163 검수 D1): 학년도마다 과제 묶음(이름 1~40자·내용 5,000자, 20개까지) → [공통과제 저장] 한 번에(묶음 지문 sig — 그사이 남이 고쳤으면 409, 덮어쓰지 않음).
//      과제를 빼도 학생이 쓴 답은 지우지 않는다(서버). 이름을 바꾸면 다른 과제가 되므로 저장 전에 알린다.
//   ② 선생님 › 학생 한 명 › 예상질문 탭 위 '공통과제 답' 카드(열람 이상, 읽기만 · [PDF로 저장] = 학생 링크와 같은 표 한 장 — 옛 외고 사이트 76b8f32 script.js 5716~5726). 그 학년도 과제가 없으면 '미생성'.
//   ③ 학생 링크 › [과제 및 예상질문 연습] › 공통과제 연습: 과제마다 답 쓰기 → [답 저장하기](바뀐 답만, 과제마다 ver — 다른 창에서 먼저 저장했으면 409 안내, 쓰던 글은 그대로).
//      학년도가 바뀌었으면(등록 학년도와 다름) 서버가 거절 → 새로 불러오라고 안내. [인쇄] · [PDF로 저장]은 과제와 내 답 한 장.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { ref } from "lit-html/directives/ref.js";
import { api, ApiError } from "../../shared/core/api";
import { ask, errMsg, leavingPage, toast, ymd } from "../../shared/ui/ui";
import { saidAs } from "../../shared/ui/net_lost";
import { failHandled, failHere } from "../../shared/ui/net";
import { guardLeave } from "../../shared/ui/dialog";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import { type App, can } from "../../shell/app";
import { admHref } from "../../shared/core/route";
import { deniedMain } from "../../shell/denied";
import { head } from "../../shell/layout";
import { admYears } from "../../shared/ui/admyear";
import { stuButtons, type StuJob, stuJob, stuWho } from "./stupaper";
import { menuPrint } from "../../shared/ui/paper";
import type { Home } from "./studentpage";
import { oneYear, oneYearCond, oneYearReady, yearScreen } from "./yearsel";
import { oneYearAway } from "./emptyyear";
import { retryable, saveDone, saveFailed, stuFail } from "./stufail";
import { admWide, wideNote } from "./wide";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";
import "./iq.css";

interface Item { label: string; content: string; answer: string; ver: number; updated_at: string | null }
interface Answers { school_year: number; generated: boolean; items: Item[] }
interface SetRow { id: number; label: string; content: string; sort: number; ver: number }
interface Settings { sets: { school_year: number; items: SetRow[]; sig: string }[]; max: number; content_max: number }

// ── ① 설정(관리) ─────────────────────────────────────────────────────────────
const A = { ws: "", data: null as Settings | null, err: "", year: "", rows: [] as { label: string; content: string; was: string }[], sig: "", dirty: false, busy: false, msg: "", bad: false, stale: false };
addEventListener("beforeunload", (e) => { if (stuDirty() && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
// 공통과제 화면에서 고친 과제를 두고 다른 화면을 열면(주소의 ? 앞이 바뀜)·로그아웃·창 닫기 전에 먼저 묻는다 — 공용 떠날 때 묻기(dialog.ts guardLeave)
guardLeave({
  dirty: () => A.dirty,
  // 화면을 옮기거나 주소의 학년도(y)가 바뀌면(뒤로 가기 등 — 학년도는 왼쪽 '입시 학년도'를 따름) 고친 것이 사라진다
  leaves: (old, now) => /\/interview\/assign(\?|$)/.test(old) && (old.split("?")[0] !== now.split("?")[0] || yOf(old) !== yOf(now)),
  discard: () => pickYear(A.year),
  msg: "저장하지 않은 공통과제가 있습니다. 옮기면 고친 내용이 없어집니다.",
});
const yOf = (h: string) => new URLSearchParams(h.split("?")[1] ?? "").get("y") ?? "";
const pickYear = (y: string) => {
  const s = A.data?.sets.find((x) => String(x.school_year) === y);
  A.year = y; A.sig = s?.sig ?? ""; A.dirty = false; A.msg = ""; A.stale = false; // 앞 학년도 · 앞 글의 알림도 내림
  A.rows = (s?.items ?? []).map((r) => ({ label: r.label, content: r.content, was: r.label }));
};
async function loadSettings(app: App, keep = ""): Promise<void> {
  try {
    A.data = await api<Settings>("admAsgSettings", { ws: A.ws }); A.err = "";
    pickYear(keep || oneYear());
  } catch (e) { A.err = errMsg(e); }
  app.redraw();
}

const SEEN = newSeen();
/** 다른 화면에 갔다가 돌아옴: 보이던 과제는 둔 채 뒤에서 새로(그사이 다른 분이 고친 과제). 그사이 글을 치기 시작했거나 저장했으면 쓰지 않는다 */
async function again(app: App): Promise<void> {
  const was = A.data, ws = A.ws;
  const d = await behind(() => api<Settings>("admAsgSettings", { ws }), () => A.data === was && A.ws === ws && !A.dirty && !A.busy);
  if (d) { A.data = d; pickYear(A.year); app.redraw(); }
}

/** 입시 설정 › [공통과제] 탭 */
/** 면접 › 공통과제 화면(작업공간 B, 관리). 작업공간 A 와 관리 권한이 없으면 공용 안내 */
export function asgMain(app: App): TemplateResult {
  const go = { href: admHref(app.ws, "interviews"), label: "예상질문·답으로 가기" };
  if (app.ws !== "yonsei") return deniedMain({ kind: "missing", msg: "공통과제는 작업공간 B 에만 있습니다.", go });
  if (!can(app, "admission", "admin")) return deniedMain({ kind: "perm", msg: "공통과제 정하기는 입시 관리 권한이 있는 분만 할 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go });
  // 학년도 = 왼쪽 '입시 학년도'(화면 안 고르기 없음, 항목 117 E5). 왼쪽 고르기에 공용 범위 + 과제가 있는 학년도를 더하고, 고친 것이 있으면 바꾸기 전에 묻는다
  yearScreen({ extra: admYears(A.data?.sets.map((s) => s.school_year), A.year),
    guard: async () => !A.dirty || await ask("학년도 바꾸기", "저장하지 않은 공통과제가 있습니다. 다른 학년도를 열면 고친 내용은 사라집니다. 계속할까요?") });
  return html`${head({ title: "공통과제", cond: oneYearCond(app) })}<div class="content">${oneYearReady() ? asgSettingsTab(app) : html`<div class="loading">불러오는 중…</div>`}</div>`;
}
/** 위 화면의 본문(학년도 고르기·과제 칸·저장) */
export function asgSettingsTab(app: App): TemplateResult {
  const back = cameBack(SEEN);
  if (A.ws !== app.ws) { Object.assign(A, { ws: app.ws, data: null, err: "" }); void loadSettings(app); }
  else if (back && A.data && !A.dirty && !A.busy) void again(app);
  if (A.err) return failHere(A.err, () => { A.err = ""; void loadSettings(app); });
  if (!A.data) return html`<div class="loading">불러오는 중…</div>`;
  // 왼쪽 학년도가 바뀌었으면 그 해 과제로(고친 것이 있으면 왼쪽 고르기가 먼저 물었다). 저장 중에는 그대로
  if (!A.busy && A.year !== oneYear()) pickYear(oneYear());
  const set = () => { A.dirty = true; app.redraw(); }, wide = admWide(app); // wide = 고칠 수 있음(센터 제한 관리는 보기만 — 서버 admWideOnly)
  return html`<div class="card" aria-label="공통과제"><div class="cb" style="display:grid;gap:10px">
    <h2 style="font-size:var(--fs-l);margin:0">공통과제</h2>
    <p class="note" style="margin:0">입시 학년도마다 학생에게 줄 공통과제를 정합니다. 학생은 링크 화면의 [과제 및 예상질문 연습]에서 답을 쓰고, 선생님은 학생 한 명 › 면접 탭에서 읽습니다. 과제를 빼도 학생이 쓴 답은 남습니다.</p>
    <span class="note">과제 ${A.rows.length}개 / ${A.data.max}개</span>
    ${A.rows.length ? A.rows.map((r, i) => html`<div class="card" style="box-shadow:none" aria-label=${`${i + 1}번째 공통과제`}><div class="cb" style="display:grid;gap:6px">
      <div style="display:flex;gap:6px;align-items:flex-end;flex-wrap:wrap">
        <label class="fld" style="flex:1;min-width:160px"><span>과제 이름</span><input data-max="40" aria-label=${`${i + 1}번째 과제 이름`} placeholder="예: 공통과제 1" ?readonly=${A.busy || !wide} .value=${live(r.label)} @input=${(e: Event) => { r.label = (e.target as HTMLInputElement).value; set(); }}></label>
        ${wide ? html`<button class="btn sm" aria-label=${`${i + 1}번째 과제 위로 옮기기`} ?disabled=${i === 0 || A.busy} @click=${() => { A.rows.splice(i - 1, 0, ...A.rows.splice(i, 1)); set(); }}>위로 옮기기</button>
        <button class="btn sm bad" aria-label=${`${i + 1}번째 과제 삭제`} ?disabled=${A.busy} @click=${() => { A.rows.splice(i, 1); set(); }}>삭제</button>` : nothing}</div>
      <label class="fld"><span>과제 내용</span><textarea ${grow()} class="adm-ta adm-ta4" aria-label=${`${i + 1}번째 과제 내용`} data-max=${A.data!.content_max} ?readonly=${A.busy || !wide} .value=${live(r.content)} @input=${(e: Event) => { r.content = (e.target as HTMLTextAreaElement).value; set(); }}></textarea></label>
    </div></div>`) : html`<div class="empty">${A.year}학년도 입시 공통과제가 없습니다(학생 화면에는 '아직 없음'). 아래 [+ 과제 추가]를 누르세요.${oneYearAway(app, A.year) ?? nothing}</div>`}
    ${wide ? html`<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn" ?disabled=${A.busy || A.rows.length >= A.data.max} @click=${() => { A.rows.push({ label: `공통과제 ${A.rows.length + 1}`, content: "", was: "" }); set(); }}>+ 과제 추가</button>
      <button class="btn pri" ?disabled=${A.busy || !A.dirty} @click=${() => saveSettings(app)}>${A.busy && !A.stale ? "저장 중…" : "저장"}</button>
      ${A.dirty ? html`<span class="note">저장하지 않은 고친 내용이 있습니다.</span>` : nothing}</div>` : wideNote("공통과제")}
    ${A.msg ? html`<div class=${A.bad ? "callout al-in" : "note"} role=${A.bad ? "alert" : "status"} data-testid="asg-msg">${A.msg}${A.stale ? html`<div style="margin-top:8px"><button class="btn" ?disabled=${A.busy} @click=${() => asgReload(app)}>다시 불러오기</button></div>` : nothing}</div>` : nothing}
  </div></div>`;
}
/** 저장(관리). 응답을 기다리는 동안은 칸·학년도·단추를 막는다(검수 L2 — 그사이 친 글이 저장 뒤 서버 값으로 덮여 사라지지 않게, 입시 설정 지시문과 같음) */
async function saveSettings(app: App): Promise<void> {
  const at = { ws: A.ws, year: A.year, sig: A.sig }, still = () => A.ws === at.ws && A.year === at.year; // 누른 때의 작업공간 · 학년도
  const renamed = A.rows.filter((r) => r.was && r.was !== r.label.trim()).map((r) => r.was);
  if (renamed.length && !await ask("과제 이름 바꾸기", `이름을 바꾼 과제가 있습니다(${renamed.join(", ")}). 학생 답은 과제 이름으로 이어지므로, 바꾼 과제에 학생이 쓴 답은 새 이름 과제에 보이지 않습니다(삭제되지는 않음). 저장할까요?`, "저장")) return;
  // [삭제]로 뺀 과제는 저장할 때 지워진다 — 학생 답은 남지만 보이지 않으므로 저장 전에 묻는다(지우기 훑기 12-23)
  const had = A.data?.sets.find((x) => String(x.school_year) === A.year)?.items.map((x) => x.label) ?? [];
  const dropped = had.filter((l) => !A.rows.some((r) => r.was === l));
  if (dropped.length && !await ask("과제 삭제", `삭제한 과제가 ${dropped.length}개 있습니다(${dropped.join(", ")}). 저장하면 과제가 삭제되고, 학생이 이 과제에 쓴 답은 삭제되지 않지만 학생 화면 · 면접에서 보이지 않습니다(같은 이름으로 다시 만들면 다시 보임). 저장할까요?`, "저장")) return;
  if (!still()) return; // 묻는 사이 옮김
  A.busy = true; A.msg = ""; A.stale = false; app.redraw();
  try {
    const r = await api<{ sig: string }>("admAsgSave", { ws: at.ws, school_year: Number(at.year), sig: at.sig, items: A.rows.map((x) => ({ label: x.label, content: x.content })) });
    toast("공통과제를 저장했습니다.", "ok");
    if (still()) { A.msg = ""; A.bad = false; A.sig = r.sig; await loadSettings(app, at.year); }
  } catch (e) {
    const gone = !A.dirty || !still(); // 저장하는 동안 칸이 잠겨 있으므로, 고친 것이 없으면 [버리고 옮기기]로 떠난 것이다
    A.bad = true; A.stale = e instanceof ApiError && e.status === 409;
    if (A.stale) failHandled("admAsgSave"); // 까닭과 [다시 불러오기]를 이 화면이 보여 준다 — 위 붉은 줄에 또 적으면 다시 불러온 뒤에도 남는다
    A.msg = A.stale ? "다른 분이 이 학년도 공통과제를 먼저 고쳤습니다. 덮어쓰지 않았습니다. 고친 내용을 따로 적어 두고 [다시 불러오기]를 누른 뒤 다시 고쳐 주세요." : errMsg(e);
    // 떠난 뒤 거절됨: 이 화면의 알림 줄은 안 보이고(학년도만 옮겼으면 다른 학년도의 화면) 고친 글도 없다 — 지금 화면에서 알리고 다른 분의 과제를 받아 둔다. 그 밖의 실패는 위 실패 띠가 알린다
    if (gone) {
      if (A.stale) toast(saidAs(`다른 분이 ${at.year}학년도 입시 공통과제를 먼저 고쳐 저장되지 않았습니다. 고친 것은 남아 있지 않으니 다시 고쳐 주세요.`, { why: errMsg(e) }), "bad", { away: true });
      const again = A.stale; A.msg = ""; A.bad = A.stale = false;
      if (again && still()) await loadSettings(app, at.year);
    }
  }
  A.busy = false; app.redraw(); showMsg();
}
/** 알림 줄은 과제들 아래라 화면 밖일 수 있다 — 보이는 데까지 내린다 */
const showMsg = () => requestAnimationFrame(() => document.querySelector("[data-testid=asg-msg]")?.scrollIntoView({ block: "nearest" }));
/** 다른 분이 먼저 고쳐 저장이 막혔을 때의 [다시 불러오기]: 고친 글이 사라지므로 먼저 묻고, 받지 못하면 까닭을 그 자리에 적고 고친 글을 그대로 둔다 */
async function asgReload(app: App): Promise<void> {
  if (A.dirty && !await ask("다시 불러오기", "먼저 저장된 공통과제를 불러옵니다. 이 화면에서 고친 내용(저장 안 됨)은 사라집니다. 불러올까요?", "불러오기")) return;
  const ws = A.ws, year = A.year;
  A.busy = true; app.redraw();
  try {
    const d = await api<Settings>("admAsgSettings", { ws });
    if (A.ws === ws && A.year === year) { A.data = d; pickYear(year); }
  } catch (e) { A.msg = `${errMsg(e)} 고친 내용은 그대로 있습니다. [다시 불러오기]를 다시 눌러 주세요.`; }
  A.busy = false; app.redraw(); showMsg();
}

// ── ② 선생님 읽기 카드 ───────────────────────────────────────────────────────
const T = { tid: 0, data: null as Answers | null, err: "", openTid: 0, shownTid: 0 };
/** 목록 공통과제 칸 [답 보기]로 들어오면 이 학생의 '공통과제 답' 카드를 펼친 채 연다(누르는 횟수 줄이기, 품질 E4). 한 번 쓰면 지운다 */
export const asgOpenFor = (tid: number): void => { T.openTid = tid; };
/** 카드 펼침: [답 보기]로 왔을 때만 한 번 펼치고(openTid 를 바로 지움 — PR #143 검수 낮음 1), 다른 학생 카드로 바뀌면 접는다.
 *  그 밖에는 건드리지 않아 선생님이 접고 편 상태가 그대로 남는다(새로 그린 카드는 처음처럼 접힘) */
const cardOpen = (tid: number) => ref((el) => {
  if (!(el instanceof HTMLDetailsElement)) return;
  if (T.openTid === tid) { el.open = true; T.openTid = 0; T.shownTid = tid; } else if (T.shownTid !== tid) { el.open = false; T.shownTid = tid; }
});
/** 예상질문 화면을 다시 열 때(iqview.ts): 그사이 학생이 답을 썼을 수 있어 새로 읽는다 */
export const asgAgain = (): void => { T.tid = 0; };
/** [공통과제 답 PDF로 저장]을 누를 때 새로 받음(목록 109번 — iqview.ts outAsg). 못 받았거나 그사이 다른 학생을 열었으면 null(까닭과 [다시 시도]는 카드 위) */
export async function asgNow(app: App, tid: number): Promise<Answers | null> {
  let d: Answers | null = null;
  try { d = await api<Answers>("admAsgAnswers", { track_id: tid }); if (T.tid === tid) Object.assign(T, { data: d, err: "" }); } catch (e) { if (T.tid === tid) T.err = errMsg(e); }
  app.redraw();
  return T.tid === tid ? d : null;
}
/** 선생님 PDF 의 표 */
export const asgBody = (d: Answers): TemplateResult => asgTable(d, "학생 답", (x) => x.answer.trim() ? x.answer : "아직 답이 없습니다.");
/** out = [공통과제 답 PDF로 저장](종이 틀은 iqview.ts) */
export function asgTeacherCard(app: App, tid: number, out: () => void): TemplateResult {
  if (T.tid !== tid) {
    Object.assign(T, { tid, data: null, err: "" });
    void api<Answers>("admAsgAnswers", { track_id: tid }).then((d) => { if (T.tid === tid) T.data = d; }, (e) => { if (T.tid === tid) T.err = errMsg(e); }).then(() => app.redraw());
  }
  const d = T.data;
  // 읽기 실패는 접힌 카드 밖(위)에 까닭 + [다시 시도](항목 117) — 접혀 있으면 안에 둔 단추가 보이지 않는다
  return html`${T.err ? html`<div style="margin-bottom:8px">${failHere(T.err, () => { T.tid = 0; app.redraw(); })}</div>` : nothing}<details class="card noprint" style="margin-bottom:12px" aria-label="공통과제 답" ${cardOpen(tid)}><summary class="ch" style="cursor:pointer"><h3>공통과제 답</h3>
      <span class="note">${T.err ? "불러오지 못했습니다" : !d ? "불러오는 중…" : !d.generated ? `${d.school_year}학년도 공통과제 아직 없음` : `${d.items.filter((x) => x.answer.trim()).length}/${d.items.length} 답함`}</span></summary>
    ${d && !d.generated ? html`<div class="cb note">공통과제가 아직 없어 PDF로 저장할 것이 없습니다.</div>` : nothing}${d?.generated ? html`<div class="cb" style="display:grid;gap:10px">
      <div><button class="btn sm" data-act="asg-pdf" @click=${out}>공통과제 답 PDF로 저장</button></div>
      ${d.items.map((x) => html`<div><b>${x.label}</b>
      <div class="note" style="white-space:pre-wrap;margin:4px 0">${x.content}</div>
      <div style="white-space:pre-wrap;border:1px solid var(--line);border-radius:8px;padding:8px 10px">${x.answer || html`<span class="note">아직 답이 없습니다.</span>`}</div>
      ${x.updated_at ? html`<div class="note">${ymd(x.updated_at)} 저장</div>` : nothing}</div>`)}</div>` : nothing}</details>`;
}

// ── ③ 학생 링크: 공통과제 연습 ───────────────────────────────────────────────
type Sapi = <R>(action: string, body?: Record<string, unknown>) => Promise<R>;
const P = { open: false, data: null as Answers | null, err: "", again: false, drafts: {} as Record<string, string>, busy: false, st: "" as SaveSt, msg: "", conflict: false,
  /** 과제 이름 → 보냈지만 답을 못 받은 답(서버에는 들어갔을 수 있음). 더 고쳐 다시 보낼 때 같이 보내, 내 앞 저장을 '다른 창에서 먼저 저장'으로 알리지 않게 */
  lost: {} as Record<string, string[]> };
const draftOf = (x: Item) => P.drafts[x.label] ?? x.answer;
function stuDirty(): boolean { return P.open && !!P.data && P.data.items.some((x) => draftOf(x) !== x.answer); }

/** 학생 공통과제 연습 쪽. 닫혀 있으면 null(부르는 쪽이 첫 화면을 그림) */
export function stuAsgPage(sapi: Sapi, redraw: () => void, h: Home): TemplateResult | null {
  if (!P.open) return null;
  const top = html`<div class="ps-top noprint"><button class="btn sm" @click=${async () => {
      if (stuDirty() && !await ask("창 닫기", "저장하지 않은 답은 사라집니다. 정말 닫으시겠습니까?", "닫기")) return;
      Object.assign(P, { open: false, data: null, drafts: {}, st: "", conflict: false }); redraw(); }}>← 닫기</button><span class="sp"></span>
    ${saveState(P.st === "saved" && stuDirty() ? "" : P.st, { detail: P.msg, retry: P.st === "failed" && !P.conflict ? () => void stuSave(sapi, redraw) : undefined })}
    ${P.data?.generated ? html`${stuButtons(() => asgJob(h))}
      <button class="btn pri" ?disabled=${P.busy || P.conflict} @click=${() => stuSave(sapi, redraw)}>${P.busy ? "저장 중…" : "답 저장"}</button>` : nothing}</div>`;
  if (P.err) return html`${top}<div class="card">${stuFail(P.err, P.again ? () => { P.err = ""; redraw(); void stuLoad(sapi, redraw, false); } : null)}</div>`;
  if (!P.data) return html`${top}<div class="loading">불러오는 중…</div>`;
  if (!P.data.generated) return html`${top}<h1 class="stu-h">공통과제 연습</h1><div class="card"><div class="empty">${P.data.school_year}학년도 공통과제가 아직 없습니다. 선생님께 요청하세요.</div></div>`;
  menuPrint("body.stu-body .asg-h", () => (P.data?.generated ? asgJob(h) : null)); // 브라우저 메뉴 인쇄(Ctrl+P)도 같은 종이
  return html`${top}<h1 class="stu-h asg-h noprint">공통과제 연습 <span class="note">${P.data.school_year}학년도</span></h1>
    ${P.conflict ? html`<div class="callout al-in noprint" role="alert"><b>다른 창에서 먼저 저장한 답이 있습니다.</b> 내가 쓴 답은 이 화면에 그대로 있고 아직 저장되지 않았습니다.
      <div class="ps-row" style="margin-top:8px"><button class="btn" @click=${() => stuLoad(sapi, redraw, true)}>다시 불러오기(내 고친 답 버림)</button>
      <button class="btn" @click=${async () => { await stuLoad(sapi, redraw, false); P.conflict = false; void stuSave(sapi, redraw); }}>내 내용 유지</button></div></div>` : nothing}
    ${P.data.items.map((x) => html`<div class="card noprint" aria-label=${x.label}><div class="cb" style="display:grid;gap:6px">
      <h3 style="font-size:var(--fs-l);margin:0">${x.label}${draftOf(x) !== x.answer ? html` <span class="chip info">고침</span>` : nothing}</h3>
      <div style="white-space:pre-wrap;line-height:1.6">${x.content}</div>
      <textarea ${grow()} class="ps-ta" data-max="20000" aria-label=${`${x.label} 내 답`} placeholder="이 과제에 대한 내 답을 쓰세요. [답 저장]을 눌러야 저장됩니다." .value=${live(draftOf(x))}
        @input=${(e: Event) => { const v = (e.target as HTMLTextAreaElement).value; if (v === x.answer) delete P.drafts[x.label]; else P.drafts[x.label] = v; redraw(); }}></textarea>
      <div class="note">${draftOf(x).length.toLocaleString()}자${x.updated_at ? ` · 마지막 저장 ${ymd(x.updated_at)}` : ""}</div></div></div>`)}`;
}
/** 종이의 표: 과제 | 답(학생 링크와 선생님 카드가 같이 씀) */
const asgTable = (d: Answers, col: string, answer: (x: Item) => string): TemplateResult => html`<div class="tbox"><table class="sp-t"><thead><tr><th>과제</th><th>${col}</th></tr></thead><tbody>
    ${d.items.map((x) => html`<tr><td><b>${x.label}</b><div>${x.content}</div></td><td>${answer(x)}</td></tr>`)}</tbody></table></div>`;
/** 학생 [인쇄] · [PDF로 저장] · 메뉴 인쇄 = 공용 종이 틀(stupaper.ts — 만든 날 · 쪽 번호 · 누구 것): 과제 | 내 답(저장 전 고친 답도 그대로) */
function asgJob(h: Home): StuJob {
  const d = P.data!;
  return stuJob(h, "공통과제", [stuWho(h), `${d.school_year}학년도`].join(" · "), asgTable(d, "내 답", draftOf), `[공통과제] ${h.student.name}`);
}
async function stuLoad(sapi: Sapi, redraw: () => void, drop: boolean): Promise<void> {
  try { P.data = await sapi<Answers>("stuAsgGet"); P.err = ""; P.lost = {}; if (drop) { P.drafts = {}; P.conflict = false; P.st = ""; } } catch (e) { P.err = errMsg(e); P.again = retryable(e); }
  redraw();
}
export function stuAsgOpen(sapi: Sapi, redraw: () => void): void {
  Object.assign(P, { open: true, data: null, err: "", drafts: {}, st: "", msg: "", conflict: false }); redraw(); scrollTo(0, 0);
  void stuLoad(sapi, redraw, true);
}
async function stuSave(sapi: Sapi, redraw: () => void): Promise<void> {
  const d = P.data!, ch = d.items.filter((x) => draftOf(x) !== x.answer);
  if (!ch.length) { toast("바뀐 답이 없어 저장할 내용이 없습니다."); return; }
  const sent = { ...P.drafts }; // 저장 중에 더 쓴 답은 남긴다(보낸 그대로인 칸만 비움)
  P.busy = true; P.st = "saving"; P.msg = ""; redraw();
  try {
    const r = await sapi<Answers & { saved: number }>("stuAsgSave", { school_year: d.school_year, items: ch.map((x) => ({ label: x.label, answer: draftOf(x), ver: x.ver, ...(P.lost[x.label] ? { was: P.lost[x.label] } : {}) })) });
    P.lost = {};
    for (const x of ch) if (P.drafts[x.label] === sent[x.label]) delete P.drafts[x.label];
    P.data = r; P.st = "saved"; saveDone("asg"); toast("답을 저장했습니다.", "ok");
  } catch (e) {
    if (retryable(e)) for (const x of ch) P.lost[x.label] = [...(P.lost[x.label] ?? []), sent[x.label] ?? x.answer].slice(-20);
    P.st = "failed"; P.msg = errMsg(e);
    const code = e instanceof ApiError ? e.code : "";
    if (code === "conflict") P.conflict = true;
    else saveFailed("asg", code === "year_mismatch" ? "입시 학년도가 바뀌었습니다. 쓰던 답을 따로 옮겨 적은 뒤 화면을 다시 불러와 주세요." : P.msg);
  } finally { P.busy = false; redraw(); }
}
