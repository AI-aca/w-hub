// 분석 › 문항 입력의 시험 하나: 열기(anaGet) · 브라우저 임시 저장본 · 30초 저장 표시 확인 · 저장(저장 표시 → 존칭·오타 → 저장) ·
// 다른 분이 먼저 저장 경고(최신 불러오기/덮어쓰기/취소) · 직전 저장본 되돌리기 · 시험 삭제(관리). 원본 L1128~L1386(B-17·B-18·B-23~B-28, V-18).
// 저장 표시 = 시험의 ver(새 시험 0). 내가 연 뒤 ver 가 바뀌었으면 서버가 덮어쓰지 않고 conflict 를 돌려준다.
// 30초 확인은 shared/ui every() — 로그아웃·만료 때 stopLoops 로 멈추고, 화면에 다시 들어오면 loopAlive 로 보고 다시 켠다(5-B 교훈).
import { html, nothing } from "lit-html";
import { api, token } from "../../shared/core/api";
import { addRows, type Question } from "../../shared/core/paper_calc";
import { errMsg, every, leavingPage, loopAlive, openDialog, hm, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { keyArgs, keyStr, loadList } from "./state";
import { spellThenSave } from "./spell";
import { confirmP } from "./dlg";
import { parseRoute } from "../../shared/core/route";
const onPaperInput = (): boolean => { const r = parseRoute(); return r.menu === "naesin" && (r.parts[0] ?? "qinput") === "qinput"; }; // 내신 › 기출 분석 › 문항 입력 화면에 있는지(주소 뒤 조건 ?… 은 상관없음)

interface PaperRow { id: number; author: string; comment: string; memo: string; ver: number; updated_at: string; by_name: string }
interface Backup { saved_at: string; saved_by: string; n: number }
interface Stamp { exists: boolean; id?: number; ver: number; at: string | null; by: string; n: number; conflict?: boolean }
interface Snap { rows: Question[]; author: string; comment: string; memo: string }

export const E = {
  key: "", loading: false, err: "", paper: null as PaperRow | null, rows: [] as Question[], author: "", comment: "", memo: "",
  ver: 0, backup: null as Backup | null, layout: "basic", level: "", dirty: false, busy: false,
  upUndo: null as Snap | null, stampMsg: "", stampFresh: false, skipDraft: false, stop: null as null | (() => void),
  refetchErr: "", refetchVer: 0, refetchId: 0, // 저장은 됐는데 다시 받기가 실패: 알림 띠 + [다시 시도](그때 저장 표시·시험 번호)
  // pid = 연 시험의 번호(새 시험 0). 지우고 새로 만들면 저장 표시(ver)가 다시 1 부터라, 번호까지 같아야 같은 시험으로 본다(검수 J6n9 중간 5)
  pid: 0,
  edits: 0, // 칸을 고칠 때마다 +1: 저장 응답을 기다리는 동안 고친 것이 있는지 본다(검수 J6n9 높음 2)
  saving: false, // [저장]을 누른 뒤 저장 표시 확인·존칭 분석 동안 다시 누르지 못하게(검수 J6n9 중간 4)
};
token.onChange(() => { E.stop?.(); E.stop = null; });
addEventListener("beforeunload", (e) => { if (E.dirty && !leavingPage()) { saveDraft(); e.preventDefault(); e.returnValue = ""; } });

// ---- 브라우저 임시 저장본(원본 L1145~L1161): 저장 전 입력을 시험별로 이 브라우저에 ----
const DK = () => `whub.analysis.draft.${E.key}`;
/** 남겼으면 true(고친 것이 없거나 브라우저 저장이 막혔으면 false) */
export function saveDraft(): boolean {
  if (!E.key || !E.dirty) return false;
  try { localStorage.setItem(DK(), JSON.stringify({ at: Date.now(), rows: E.rows, author: E.author, comment: E.comment, memo: E.memo })); return true; } catch { return false; /* 저장 불가 */ }
}
export function dropDraft(): void { try { if (E.key) localStorage.removeItem(DK()); } catch { /* 저장 불가 */ } }
/** 칸을 고칠 때마다: 저장 안 됨 표시 + 임시 저장본 */
export function touched(app?: App): void { const was = E.dirty; E.dirty = true; E.edits++; saveDraft(); if (!was) app?.redraw(); }

async function offerDraft(app: App): Promise<void> {
  if (E.skipDraft) { E.skipDraft = false; return; }
  let d: { at: number; rows: Question[]; author: string; comment: string; memo: string } | null = null;
  try { d = JSON.parse(localStorage.getItem(DK()) ?? "null"); } catch { d = null; }
  if (!d) return;
  const n = (d.rows || []).filter((r) => Object.values(r).some((v) => String(v ?? "").trim())).length;
  const newer = E.paper && new Date(E.paper.updated_at).getTime() > d.at;
  const ok = await confirmP("임시 입력 내용", `이 시험에 저장하지 않은 임시 입력 내용이 있습니다.\n(${ymdhm(new Date(d.at).toISOString())} · ${n}문항 · 이 브라우저에만 보관됨)` +
    `${newer ? "\n\n※ 그 뒤에 서버에 저장된 내용이 더 최근입니다." : ""}\n\n[불러오기] 임시 내용 불러오기 (불러온 뒤 저장을 눌러야 서버에 남습니다)\n[취소] 임시 내용 삭제`, "불러오기");
  if (!ok) { dropDraft(); return; }
  Object.assign(E, { rows: d.rows || [], author: d.author || "", comment: d.comment || "", memo: d.memo || "", dirty: true });
  toast("임시 입력 내용을 불러왔습니다. 확인 후 저장하세요.");
  app.redraw();
}

/** 고른 시험 열기(원본 openEditor). 다른 시험으로 바뀌었으면 늦게 온 응답은 버린다.
 *  savedVer = 같은 시험을 방금 저장했을 때 서버가 돌려준 저장 표시: 표를 '불러오는 중'으로 지우지 않고 그대로 둔 채 받아서 값만 바꾼다
 *  (남은 화면 일 — 200문항이면 표 전체를 새로 만드느라 저장이 늦고, 화면이 맨 위로 튀었다). 받는 동안 칸을 고쳤으면 고친 내용을 지우지 않는다.
 *  받아 온 저장 표시가 savedVer 와 다르면 내 저장과 다시 받기 사이에 다른 분이 저장한 것이다(검수 높음 1):
 *   · 받는 동안 고친 것이 없으면 다른 분 내용을 보이고 알린다.
 *   · 고친 것이 있으면 화면은 내 것을 두되 저장 표시는 내 저장(savedVer)에 머물러, 다음 저장에서 '다른 분이 먼저 저장' 경고가 뜨게 한다.
 *  다시 받기가 실패하면 표를 그대로 두고 알림 띠에 [다시 시도]를 보인다(검수 중간 2). 저장 표시는 내 저장(savedVer) — 화면 = 내가 저장한 내용. */
export async function openEditor(app: App, savedVer?: number, savedId = 0): Promise<void> {
  const key = keyStr();
  E.stop?.(); E.stop = null;
  const keep = savedVer !== undefined && E.key === key && !E.loading && !E.err;
  // 다시 받기는 저장(run) 안에서만 부르고, run 이 끝날 때 한 번 그린다 — 표 200줄을 한 번 그리는 데 60~100ms 라 받기 전·뒤에 따로 그리지 않는다
  if (keep) Object.assign(E, { upUndo: null, stampMsg: "", stampFresh: false, refetchErr: "" });
  else {
    Object.assign(E, { key, loading: true, err: "", paper: null, rows: [], author: "", comment: "", memo: "", ver: 0, pid: 0, backup: null, dirty: false, upUndo: null, stampMsg: "", stampFresh: false, refetchErr: "" });
    app.redraw();
  }
  try {
    const r = await api<{ layout: string; level: string; paper: PaperRow | null; questions: Question[]; backup: Backup | null; ver: number }>("anaGet", keyArgs());
    if (E.key !== key) return;
    const typed = keep && E.dirty; // 받는 동안 고친 것: 내용은 화면 것을 두고(임시 저장본에도 있음) 저장 표시·직전 저장본만 새로
    // 내 저장 뒤 다시 받기 전에 다른 분이 저장·삭제(또는 지우고 새로 만듦: 번호가 바뀜)
    const other = keep && (r.ver !== savedVer || (r.paper?.id ?? 0) !== savedId);
    Object.assign(E, typed ? { paper: r.paper, ver: other ? savedVer : r.ver, pid: other ? savedId : r.paper?.id ?? 0, backup: r.backup, layout: r.layout, level: r.level, loading: false }
      : { paper: r.paper, rows: r.questions.map((q) => ({ ...q })), author: r.paper?.author ?? "", comment: r.paper?.comment ?? "", memo: r.paper?.memo ?? "",
        ver: r.ver, pid: r.paper?.id ?? 0, backup: r.backup, layout: r.layout, level: r.level, loading: false });
    if (other) {
      const by = who(r.paper?.by_name ?? "");
      E.stampMsg = typed ? `내가 저장한 바로 뒤에 ${by}이 이 시험을 ${r.paper ? "저장" : "삭제"}했습니다 · 지금 저장하면 경고가 뜹니다(내가 고친 내용은 화면과 임시 저장본에 그대로 있습니다).`
        : `내가 저장한 바로 뒤에 ${by}이 이 시험을 ${r.paper ? "저장" : "삭제"}해, 그 최신 내용을 불러왔습니다.`;
      E.stampFresh = !typed; // 이미 최신을 불러왔으면 띠에 [닫기]만(검수 J6n9 낮음 8)
    }
    if (!E.rows.length) addRows(E.rows, 5);
    watchStamp(app, key);
    if (!keep) app.redraw();
    if (!keep) await offerDraft(app); // 다시 받기는 방금 저장한 뒤라 물을 임시 저장본이 없다(받는 동안 고친 것은 화면에 그대로)
  } catch (e) {
    if (E.key !== key) return;
    if (keep) { // 저장은 됐다 — 표를 지우지 않는다
      Object.assign(E, { ver: savedVer, pid: savedId, refetchErr: errMsg(e), refetchVer: savedVer, refetchId: savedId });
      watchStamp(app, key);
      return; // run 이 끝날 때 그린다
    }
    E.loading = false; E.err = errMsg(e); app.redraw();
  }
}
/** 다시 받기 실패 띠의 [다시 시도] */
export function refetchAgain(app: App): Promise<void> {
  return run(app, async () => { await Promise.all([loadList(app, true, false), openEditor(app, E.refetchVer, E.refetchId)]); }); // 왼쪽 시험 목록(문항 수)도 다시(검수 J6n9 낮음 7)
}
/** 처음 열기 실패 화면의 [다시 시도] */
export function openAgain(app: App): Promise<void> { return openEditor(app); }
/** 화면에 들어올 때마다: 30초 확인이 멈춰 있으면(다른 메뉴·로그아웃) 다시 켠다 */
export function ensureStamp(app: App): void { if (E.key && E.key === keyStr() && !E.loading && !loopAlive(E.stop)) watchStamp(app, E.key); }

const who = (by: string) => (by ? `다른 분(${by})` : "다른 분");
/** 서버의 저장 표시가 내가 연 것과 같은가(시험 번호도: 지우고 새로 만들면 ver 가 다시 1 부터) */
const same = (r: Stamp) => r.ver === E.ver && (r.id ?? 0) === E.pid;
/** 서버에 보내는 '내가 연 것' — 저장 표시와 시험 번호(새 시험 0) */
const base = () => ({ base: E.ver, base_id: E.pid });
function watchStamp(app: App, key: string): void {
  E.stop?.();
  E.stop = every(30000, async () => {
    if (E.key !== key || keyStr() !== key || !onPaperInput()) return false;
    if (E.busy || document.hidden) return true;
    const r = await api<Stamp>("anaStamp", keyArgs());
    if (E.key !== key || same(r)) return true;
    E.stampFresh = false;
    E.stampMsg = `${who(r.by)}이 이 시험을 방금 저장했습니다${E.dirty ? " · 지금 저장하면 경고가 뜹니다" : ""}.`;
    app.redraw();
    return true;
  });
}

/** 최신 내용 불러오기(원본 cfLoad·stampLoad): 내가 고친 것은 임시 저장본으로 남기고 다시 연다 */
export async function reloadLatest(app: App): Promise<void> {
  const mine = E.dirty;
  if (mine) { saveDraft(); E.skipDraft = true; }
  E.dirty = false;
  await Promise.all([loadList(app, true), openEditor(app)]);
  toast(mine ? "최신 내용을 불러왔습니다. 내가 고친 내용은 임시 저장본으로 남겨 두었습니다(시험을 다시 열면 불러올 수 있습니다)." : "최신 내용을 불러왔습니다.");
}

/** 다른 분이 먼저 저장 경고(V-18, B-25). onOverwrite 가 있으면 [내 내용으로 덮어쓰기](한 번 더 확인) */
export function showConflict(app: App, r: Stamp, what: string, onOverwrite?: () => void): void {
  const at = r.at ? `${hm(r.at)}에 ` : "";
  const msg = `이 시험을 여신 뒤 ${at}${who(r.by)}이 먼저 저장했습니다${r.exists ? `(${r.n}문항)` : "(시험 삭제)"}.\n지금 ${what}하면 그 내용을 덮어씁니다.` +
    (onOverwrite ? "" : "\n\n[최신 내용 불러오기]로 최신 내용을 확인한 뒤 다시 해 주세요.");
  openDialog("다른 분이 먼저 저장했습니다", (close) => html`<div class="db" style="white-space:pre-line">${msg}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      ${onOverwrite ? html`<button class="btn" @click=${async () => {
        if (!(await confirmP("덮어쓰기", "정말 내 내용으로 덮어쓸까요?\n\n다른 분이 저장한 내용은 '직전 저장본'으로 보관되어 [이 저장본으로 되돌리기]로 살릴 수 있습니다.", "덮어쓰기"))) return;
        close(); onOverwrite();
      }}>내 내용으로 덮어쓰기</button>` : nothing}
      <button class="btn pri" @click=${() => { close(); void reloadLatest(app); }}>최신 내용 불러오기</button></div>`);
}

async function run(app: App, fn: () => Promise<void>): Promise<void> {
  if (E.busy) return;
  E.busy = true; app.redraw();
  try { await fn(); } catch (e) { toast(errMsg(e), "bad"); } finally { E.busy = false; app.redraw(); }
}

/** 저장 실패 창(품질 5-D): 잠깐 뜨는 알림만으로는 놓치기 쉬워, 무엇이 남았는지와 [다시 저장]을 창으로 보인다.
 *  임시 저장본은 실제로 남겼을 때만 그렇다고 말한다(검수 낮음 1: 고친 것이 없거나 브라우저 저장이 막히면 남지 않음) */
function saveFailed(app: App, msg: string, retry: () => void): void {
  const kept = saveDraft();
  const left = kept ? "입력한 내용은 화면에 그대로 있고, 이 브라우저에 임시 저장본으로도 남겨 두었습니다."
    : E.dirty ? "입력한 내용은 화면에 그대로 있습니다. 이 브라우저에는 임시 저장본을 남기지 못했으니, 창을 닫거나 다른 시험으로 옮기기 전에 다시 저장해 주세요."
    : "입력한 내용은 화면에 그대로 있습니다.";
  openDialog("저장하지 못했습니다", (close) => html`<div class="db" style="white-space:pre-line">${msg}
${left}</div>
    <div class="df"><button class="btn" @click=${close}>확인</button>
      <button class="btn pri" @click=${() => { close(); retry(); }}>다시 저장</button></div>`);
  app.redraw();
}

async function doSave(app: App, fixed: number, force: boolean, spellSkipped = false): Promise<void> {
  await run(app, async () => {
    let r: Stamp & { n: number; unchanged?: boolean };
    const seq = E.edits; // 이 뒤에 고친 칸은 이번 저장에 들어가지 않는다
    try {
      r = await api<Stamp & { n: number; unchanged?: boolean }>("anaSave", { ...keyArgs(), ...base(), force, author: E.author, comment: E.comment, memo: E.memo, questions: E.rows });
    } catch (e) {
      if ((e as { code?: string }).code === "no_session") throw e; // 로그인 만료는 공통 처리(다시 로그인 창)
      saveFailed(app, errMsg(e), () => void doSave(app, fixed, force, spellSkipped));
      return;
    }
    if (r.conflict) { showConflict(app, r, "저장", () => void doSave(app, fixed, true, spellSkipped)); return; }
    // 저장 응답을 기다리는 동안 고친 칸이 있으면 '저장 안 됨'과 임시 저장본을 그대로 둔다 → 다시 받기도 화면 내용을 지우지 않음(검수 J6n9 높음 2)
    if (E.edits === seq) { dropDraft(); E.dirty = false; } else saveDraft();
    toast(r.unchanged ? "바뀐 내용이 없습니다." : `저장했습니다. (${r.n}문항${fixed ? ` · 존칭·오타 ${fixed}곳 정정` : ""})${spellSkipped ? " · AI 키가 없어 존칭·오타 분석은 건너뜀" : ""}`, "ok");
    await Promise.all([loadList(app, true, false), openEditor(app, r.ver, r.id ?? 0)]);
  });
}

/** 저장 단추(B-18): ① 저장 표시 확인 ② 존칭·오타 분석 ③ 저장 */
export async function saveClick(app: App): Promise<void> {
  if (E.busy || E.saving) return;
  E.saving = true; app.redraw(); // 저장 표시 확인·존칭 분석 동안 단추를 막는다(그 뒤 뜨는 존칭 분석 창·충돌 창은 화면 전체를 막음)
  try {
    try {
      const r = await api<Stamp>("anaStamp", keyArgs());
      if (!same(r)) { showConflict(app, r, "저장", () => void spellThenSave(app, (n, skipped) => doSave(app, n, true, skipped))); return; }
    } catch { /* 확인 못 하면 저장 때 서버가 다시 본다 */ }
    await spellThenSave(app, (n, skipped) => doSave(app, n, false, skipped));
  } finally { E.saving = false; app.redraw(); }
}

/** 직전 저장본으로 되돌리기(B-24): 맞바꾸기 */
export async function restoreClick(app: App): Promise<void> {
  const b = E.backup;
  if (!b) return;
  const ok = await confirmP("직전 저장본으로 되돌리기", `직전 저장본(${ymdhm(b.saved_at)} 저장, ${b.n}문항)으로 되돌릴까요?\n\n지금 서버에 저장된 내용은 새 직전 저장본으로 보관되므로, 다시 누르면 원래대로 돌아갑니다.` +
    (E.dirty ? "\n\n※ 화면에서 아직 저장하지 않은 수정 내용은 사라집니다." : ""), "되돌리기");
  if (!ok) return;
  await run(app, async () => {
    const r = await api<Stamp & { n: number }>("anaRestore", { ...keyArgs(), ...base() });
    if (r.conflict) { showConflict(app, r, "되돌리기"); return; }
    dropDraft(); E.dirty = false; toast(`직전 저장본으로 되돌렸습니다. (${r.n}문항)`, "ok");
    // 내용이 통째로 바뀌므로 표를 새로 받아 그린다('불러오는 중' 동안 고칠 칸이 없어, 되돌린 내용 위에 옛 화면 내용이 남는 길이 없다)
    await Promise.all([loadList(app, true, false), openEditor(app)]);
  });
}

/** 이 시험 삭제(B-17, 관리만 — 서버도 막음) */
export async function deleteClick(app: App): Promise<void> {
  if (!E.paper) return;
  if (!(await confirmP("시험 삭제", "이 시험의 문항과 총평을 모두 삭제할까요?\n\n삭제 직전 내용은 직전 저장본으로 보관되어, 이 시험 화면의 '이 저장본으로 되돌리기'로 복구할 수 있습니다.", "삭제"))) return;
  await run(app, async () => {
    const r = await api<Stamp>("anaDelete", { ...keyArgs(), ...base() });
    if (r.conflict) { showConflict(app, r, "삭제"); return; }
    dropDraft(); E.dirty = false; toast("삭제했습니다.", "ok");
    await Promise.all([loadList(app, true, false), openEditor(app)]); // 되돌리기와 같이 새로 받아 그린다
  });
}

/** 다른 시험·다른 탭으로 옮기기 전(B-28): 저장 안 된 변경이 있으면 묻는다(임시 저장본에는 남김) */
export async function leaveOk(): Promise<boolean> {
  if (!E.dirty) return true;
  saveDraft();
  const ok = await confirmP("저장하지 않은 변경", "· 문항 입력\n\n위 내용이 변경되었지만 아직 저장되지 않았습니다.\n이동하면 저장하지 않은 내용은 사라집니다(이 브라우저 임시 저장본에는 남습니다). 그래도 이동할까요?", "이동");
  if (ok) E.dirty = false;
  return ok;
}
