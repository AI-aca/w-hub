// 기출 분석 › 내신 설정(관리 권한만):
//   과목(순서는 [위로](올리기 칸) · [아래로](내리기 칸) naesinSubjectMove — 칸 하나에 단추 하나, 총괄 msg_8d4680aa2bfc) · 학교 목록(보기) · 선택 목록(자동 저장 anaCodesSave + from) ·
//   학원 표시 이름(자동 저장 anaCenterSave + from) · 일괄 가져오기(실행 단추) · AI 키 상태.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError, token } from "../../shared/core/api";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { CODE_KINDS, type CodeKind, KIND_LABEL } from "../../shared/core/paper_calc";
import { card } from "../../shared/ui/card";
import { refused, saveState, type SaveSt } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import { qtip } from "../../shared/ui/qtip";
import { ask, errMsg, nw, toast } from "../../shared/ui/ui";
import { askCell, askConflict } from "../../shared/ui/conflict";
import { failHere } from "../../shared/ui/net";
import { saidAs } from "../../shared/ui/net_lost";
import { accessOf, type App } from "../../shell/app";
import { goneNote } from "../../shell/denied";
import { A, centerName, centerOf, codesOf, loadBoot, reloadCodes, schoolsOf, type Subject, subjectsOf } from "./state";
import { importBox } from "./import";
import { inTurn } from "./in_turn";
import { leftMsg } from "./left_msg";
import { promptsCard } from "./ai_prompts";
import { aiSubjectsCard, unitNotesCard } from "./ai_cfgview";

const SG = {
  counts: null as null | { schools: Map<number, number>; subjects: Map<string, number> },
  countKey: 0, newName: "", newLayout: "basic",
  /** 기록 수 세기 실패 — 전에는 빈 수(모두 0건, 삭제 단추 켜짐)로 보였다. 이제 수는 '?'·삭제 단추는 꺼 두고 까닭 + [다시 시도](#161) */
  countErr: "",
  cSubj: "", cCenter: 0, cLevel: "중", cKind: "form" as CodeKind, cText: null as string | null,
  center: null as string | null, adding: false,
  /** 선택 목록 · 표시 이름을 치기 시작할 때 칸에 있던 글(저장할 때 from) — 치는 사이 새로 받은 목록에 다른 분의 고침이 실려 와도 묻는다 */
  cBase: null as string | null, centerBase: null as string | null, st: "" as SaveSt, stMsg: "", stale: true,
};
/** 저장하지 못한 일(칸마다 하나): 다시 보내기 · 쓴 글(raw) · 어느 칸(what, 글이 아닌 일은 빈 글). 한 칸이 저장돼도 다른 칸의 실패는 남는다 —
 *  전에는 다시 보내기가 하나뿐이라, 두 칸이 끊기거나 다른 칸을 저장하면 앞 칸이 저장되지 않은 채 '저장됨'으로 보였다(틀119) */
/** 이 화면의 저장은 누른 차례대로 하나씩(틀122). 저장하는 동안에도 칸과 단추를 잠그지 않는다 — 잠그면 그 순간 누른 단추가 말없이 먹히지 않는다 */
const TURN = inTurn();
/** 누른 [사용]: 답이 올 때까지 누른 대로 보인다(과목 번호 → 켬 · 끔) */
const FLIP = new Map<number, boolean>();
/** 칸마다 내가 저장한 마지막 값과 그 횟수 · 기다리는 저장 수. 앞 저장이 끝나기 전에 같은 칸을 또 고치면, 뒤 저장은 앞 저장이 넣은 값에서 고친 것으로 보낸다(혼자인데 '다른 분이 먼저 바꿨습니다'가 되지 않게) */
const MINE = new Map<string, { n: number; v: string }>(), WAIT = new Map<string, number>();
const waiting = (key: string): boolean => (WAIT.get(key) ?? 0) > 0, mineN = (key: string): number => MINE.get(key)?.n ?? 0;
const saved = (key: string, v: string): void => { MINE.set(key, { n: mineN(key) + 1, v }); };
interface Fail { msg: string; what: string; raw?: string; base?: string; again: () => Promise<void> }
const FAILS = new Map<string, Fail>();
const codesKey = (): string => `codes|${A.ws}|${SG.cKind}|${SG.cSubj}|${SG.cLevel}`, centerKey = (): string => `center|${A.ws}|${A.center}`;
/** 센터를 바꾸면 화면에서 사라지는 글이 있는 칸(all = 작업공간을 바꾸거나 로그아웃하면 — 모두). 묻기는 leave.ts */
const leftKeys = (all: boolean): string[] => (all ? [...FAILS.keys()] : [codesKey(), centerKey()]).filter((k) => FAILS.get(k)?.what);
export const settingsLeft = (all = false): string[] => leftKeys(all).map((k) => FAILS.get(k)!.what);
export function dropSettings(all = false): void { for (const k of leftKeys(all)) forget(k); SG.cText = SG.cBase = SG.center = SG.centerBase = null; }
const forget = (key: string): void => { if (FAILS.delete(key) && !FAILS.size && SG.st === "failed") SG.st = ""; };
token.onChange(() => { // 앞 사람이 쓴 글이 뒷사람 이름으로 저장되지 않게
  const l = settingsLeft(true); dropSettings(true); FAILS.clear();
  if (l.length) toast(`로그인이 바뀌어 저장하지 못한 ${l.join(" · ")} 글을 버렸습니다.`, "bad");
});
export const staleSettings = (): void => { SG.stale = true; };
const nowHm = () => new Date().toTimeString().slice(0, 5);
export const settingsSave = (_app: App) => (FAILS.size && !TURN.busy
  ? saveState("failed", { detail: [...FAILS.values()].map((f) => (f.what ? `${f.what}: ${f.msg}` : f.msg)).join("\n"), retry: () => void retryAll() })
  : saveState(SG.st, { detail: SG.stMsg }));
async function retryAll(): Promise<void> { for (const f of [...FAILS.values()]) await f.again(); }

/** 센터의 기록 수. 늦게 온 앞 센터 응답은 버린다(새 센터 수를 덮지 않게, #161 두 번째 확인 검수 낮음 7) */
async function loadCounts(app: App): Promise<void> {
  const c = A.center;
  try {
    const r = await api<{ schools: { id: number; n: number }[]; subjects: { name: string; n: number }[] }>("anaCounts", { center_id: c });
    if (A.center !== c) return;
    SG.counts = { schools: new Map(r.schools.map((x) => [x.id, x.n])), subjects: new Map(r.subjects.map((x) => [x.name, x.n])) }; SG.countErr = "";
  } catch (e) { if (A.center !== c) return; SG.counts = null; SG.countErr = errMsg(e); }
  app.redraw();
}

/** 앞 저장이 끝난 뒤 보낸다. del = 삭제: 서버가 막으면 저장할 것이 없으므로 '저장 안 됨'을 남기지 않는다 */
function run(app: App, fn: () => Promise<void>, del = false, cell: Cell = { key: "", what: "" }): Promise<void> {
  WAIT.set(cell.key, (WAIT.get(cell.key) ?? 0) + 1);
  const p = TURN.add(cell.what || cell.name || "과목", () => runNow(app, fn, del, cell)).finally(() => { WAIT.set(cell.key, WAIT.get(cell.key)! - 1); app.redraw(); });
  app.redraw();
  return p;
}
/** what = 글이 든 칸(떠나기 전에 묻는다) · name = 글이 아닌 일의 이름 */
interface Cell { key: string; what: string; name?: string; raw?: string; /** raw 를 치기 시작할 때 있던 글 */ base?: string }
async function runNow(app: App, fn: () => Promise<void>, del: boolean, cell: Cell): Promise<boolean> {
  SG.st = "saving"; SG.stMsg = ""; FAILS.delete(""); FAILS.delete(cell.key); app.redraw();
  try {
    await fn();
    if (SG.st === "saving") { SG.st = "saved"; SG.stMsg = `자동 저장됨 ${nowHm()}`; }
    return true;
  } catch (e) {
    if (del && refused(e)) SG.st = "";
    else { SG.st = "failed"; SG.stMsg = errMsg(e); FAILS.set(cell.key, { ...cell, msg: cell.name ? `${cell.name}: ${SG.stMsg}` : SG.stMsg, again: () => run(app, fn, del, cell) }); }
    toast(cell.name ? `${cell.name}: ${errMsg(e)}` : errMsg(e), "bad");
    return false;
  } finally { app.redraw(); }
}

/** 누른 때의 센터 · 작업공간. 저장은 다시 보낼 때도 이것으로 보낸다 — 보낼 때 화면의 센터를 읽으면, 센터를 바꾼 뒤 누른 [저장 안 됨]이 바꾼 센터를 고친다(틀115) */
interface CtrAt { center: number; ws: string; name: string }
const here = (app: App): CtrAt => ({ center: A.center, ws: app.ws, name: centerName() }), same = (at: CtrAt): boolean => A.center === at.center && A.ws === at.ws;
/** at 센터의 과목 목록을 서버가 준 것으로 */
function putSubjects(list: Subject[], at: CtrAt): void {
  if (!A.boot || A.ws !== at.ws) return;
  A.boot.subjects = [...A.boot.subjects.filter((s) => s.center_id !== at.center), ...list];
}

/** 보낼 때의 과목(앞 저장이 순서 · 사용을 바꿨을 수 있다) */
const subjectNow = (at: CtrAt, s: Subject): Subject => (A.ws === at.ws ? subjectsOf(at.center).find((x) => x.id === s.id) : undefined) ?? s;
async function saveSubject(app: App, s: Subject, patch: { active?: boolean; delete?: boolean }): Promise<void> {
  const at = here(app), flip = patch.active;
  if (patch.delete && !(await ask("과목 삭제", `${s.name} 과목을 삭제할까요? (기록이 없는 과목만 삭제됩니다)`, "삭제"))) return;
  const key = flip === undefined ? "" : `active|${s.id}`;
  if (flip !== undefined) FLIP.set(s.id, flip);
  await run(app, async () => {
    const now = subjectNow(at, s);
    const r = await api<{ subjects: Subject[] }>("naesinSubjectSave", { ws: at.ws, center_id: at.center, id: s.id, sort: now.sort, active: flip ?? now.active, delete: patch.delete === true });
    putSubjects(r.subjects, at);
    void loadCounts(app);
    if (patch.delete) toast("삭제했습니다.", "ok");
  }, patch.delete === true, { key, what: "", name: flip === undefined ? undefined : `${s.name} [사용]` });
  if (!waiting(key)) { FLIP.delete(s.id); app.redraw(); }
}

async function moveSubject(app: App, list: Subject[], idx: number, dir: "up" | "down"): Promise<void> {
  const s = list[idx], at = here(app);
  if (!s) return;
  await run(app, async () => {
    const l = A.ws === at.ws ? subjectsOf(at.center) : list, i = l.findIndex((x) => x.id === s.id), over = i < 0 ? undefined : l[dir === "up" ? i - 1 : i + 1]; // 잇달아 누르면 앞 옮기기가 끝난 자리에서 한 칸
    if (!over) return;
    try {
      const r = await api<{ subjects: Subject[]; changed: boolean }>("naesinSubjectMove", { ws: at.ws, center_id: at.center, id: s.id, dir, over: over.id });
      putSubjects(r.subjects, at);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.code === "order_changed") {
        toast(saidAs("다른 분이 과목 순서를 먼저 바꿨습니다. 최신 목록을 불러옵니다.", { why: errMsg(e) }), "bad");
        await loadBoot(app);
        SG.st = "";
        return;
      }
      throw e;
    }
  });
}

/** 새 과목의 다시 보내기 열쇠(shared/core/resend.ts): 답만 잃은 뒤 이름을 고쳐 다시 넣으면 앞서 만든 과목을 고친다(잘못 적은 과목이 남지 않게).
 *  이 칸은 창이 아니라 늘 떠 있으므로, 센터를 바꾸거나 답을 못 받은 과목이 목록에 보이면(들어간 것이 확인됨 — 그 뒤는 하나 더 넣는 것) 새로 시작한다 */
const KEYS = sendKeys();
let ADD = { at: "", lost: [] as string[], keys: lostKeys(KEYS) };
async function addSubject(app: App): Promise<void> {
  const name = SG.newName.trim(), layout = SG.newLayout, at = here(app), subs = subjectsOf(at.center);
  if (SG.adding) return; // 같은 과목을 두 번 만들지 않게(두 번 누름)
  if (!name) { toast("과목 이름을 입력하세요.", "bad"); return; }
  SG.adding = true;
  const spot = `${at.ws}|${at.center}`, p = { spot, name, layout };
  if (ADD.at !== spot || subs.some((s) => ADD.lost.includes(s.name))) ADD = { at: spot, lost: [], keys: lostKeys(KEYS) };
  const mine = ADD;
  await run(app, async () => {
    const sort = (subs.length + 1) * 10;
    const r = await api<{ subjects: Subject[] }>("naesinSubjectSave", { ws: at.ws, center_id: at.center, name, layout, sort, active: true, ...mine.keys.of(p) })
      .catch((e) => { mine.keys.lost(p, refused(e)); if (!refused(e)) mine.lost.push(name); throw e; });
    mine.keys.done(p); mine.lost = [];
    putSubjects(r.subjects, at);
    let copied = "";
    const from = subs.find((x) => x.layout === layout && x.name !== name && (A.codes ?? []).some((c) => c.subject === x.name));
    if (from && !accessOf(app, "analysis")?.center_ids && !(A.codes ?? []).some((c) => c.subject === name)) {
      for (const level of ["중", "고"]) for (const kind of CODE_KINDS.filter((k) => k !== "unit")) {
        const names = codesOf(kind, from.name, level);
        if (names.length) await api("anaCodesSave", { ws: at.ws, kind, subject: name, level, names, from: [] }); // 그사이 다른 센터가 같은 이름의 과목에 적어 둔 목록은 덮지 않는다
      }
      await reloadCodes(app);
      copied = from.name;
    }
    if (SG.newName.trim() === name) SG.newName = ""; // 저장하는 동안 다음 과목 이름을 쓰고 있으면 그 글은 남긴다(틀53)
    toast(`과목을 만들었습니다.${copied ? ` (${copied} 과목의 선택 목록을 복사, 단원 제외)` : ""}`, "ok");
  }).finally(() => { SG.adding = false; app.redraw(); });
}

/** at = 쓴 때의 종류 · 과목 · 학교급(다시 보낼 때도 이 목록을 고친다) */
async function saveCodes(app: App, raw: string, fromList: string[], force = false, at = { ws: app.ws, kind: SG.cKind, subject: SG.cSubj, level: SG.cLevel }): Promise<void> {
  const key = `codes|${at.ws}|${at.kind}|${at.subject}|${at.level}`, still = () => at.kind === SG.cKind && at.subject === SG.cSubj && at.level === SG.cLevel, what = `${at.subject} ${at.level === "중" ? "중학교" : "고등학교"} ${KIND_LABEL[at.kind]}`;
  const names = raw.split("\n").map((s) => s.trim()).filter(Boolean);
  const seen = mineN(key), done = (now?: string) => { if (!still()) return; if (SG.cText === raw) SG.cText = SG.cBase = null; else if (now !== undefined) SG.cBase = now; }; // 저장하는 동안 더 쓴 글은 남긴다(그 글은 방금 저장한 목록에서 고친 것)
  if (!force && !waiting(key) && names.join("\n") === fromList.join("\n")) { SG.cText = SG.cBase = null; forget(key); app.redraw(); return; }
  await run(app, async () => {
    const body: Record<string, unknown> = { ...at, names };
    body.from = !force && mineN(key) > seen ? MINE.get(key)!.v.split("\n").filter(Boolean) : fromList; // force = 묻는 창에 보인 목록 위에 쓴다(묻는 사이 또 바뀌었으면 다시 묻는다)
    const r = await api<{ codes: typeof A.codes; conflict?: boolean; names?: string[] }>("anaCodesSave", body);
    if (A.ws === at.ws) A.codes = r.codes;
    if (r.conflict) {
      SG.st = "failed"; SG.stMsg = "다른 분이 먼저 바꿨습니다";
      done();
      void askConflict(`다른 분이 이 선택 목록(${what})을 먼저 바꿨습니다. 지금 저장된 목록을 그대로 두거나, 내가 적은 목록으로 바꿀 수 있습니다.`, { mine: "내 목록으로 바꾸기" })
        .then((mine) => { if (mine) void saveCodes(app, raw, r.names ?? [], true, at); else { SG.st = ""; app.redraw(); } });
      return;
    }
    const now = (r.codes ?? []).filter((c) => c.kind === at.kind && c.subject === at.subject && c.level === at.level).map((c) => c.name).join("\n"); // 서버가 다듬어 넣은 목록
    saved(key, now); done(now);
  }, false, { key, what: `선택 목록(${what})`, raw, base: fromList.join("\n") });
}

async function saveCenterName(app: App, raw: string, fromVal: string, force = false): Promise<void> {
  const v = raw.trim(), at = here(app), key = `center|${at.ws}|${at.center}`, seen = mineN(key), done = (now?: string) => { if (SG.center === raw) SG.center = SG.centerBase = null; else if (now !== undefined) SG.centerBase = now; };
  if (!force && !waiting(key) && v === fromVal.trim()) { SG.center = SG.centerBase = null; forget(key); app.redraw(); return; }
  await run(app, async () => {
    const body: Record<string, unknown> = { ws: at.ws, center_id: at.center, display_name: v };
    body.from = !force && mineN(key) > seen ? MINE.get(key)!.v : fromVal;
    const r = await api<{ display_name: string; conflict?: boolean }>("anaCenterSave", body);
    const c = A.ws === at.ws ? A.boot?.centers.find((x) => x.id === at.center) : undefined; // 지금 목록에 적는다 — 쓴 때의 목록을 잡아 두면, 다시 보내는 사이 목록을 새로 받았을 때 옛 이름으로 돌아가 보였다
    if (c) c.display_name = r.display_name;
    if (!r.conflict) saved(key, r.display_name);
    if (!same(at)) { if (r.conflict) toast(saidAs(`[${at.name}] 학원 표시 이름을 다른 분이 먼저 바꿔 저장하지 않았습니다.`, { of: ["center_id"] }), "bad"); return; }
    if (r.conflict) {
      SG.st = "failed"; SG.stMsg = "다른 분이 먼저 바꿨습니다";
      done();
      void askCell({ what: "학원 표시 이름", theirs: r.display_name, mine: v })
        .then((mine) => { if (mine) void saveCenterName(app, v, r.display_name, true); else { SG.st = ""; app.redraw(); } });
      return;
    }
    done(r.display_name);
  }, false, { key, what: `학원 표시 이름(${at.name})`, raw, base: fromVal });
}

function subjectsCard(app: App): TemplateResult {
  // 수를 아직 모르면(받는 중·실패) null — 0건으로 보이지 않고 삭제도 막는다
  const cnt = (n: string): number | null => SG.counts ? SG.counts.subjects.get(n) ?? 0 : null;
  const list = subjectsOf();
  return card("과목", html`${SG.countErr ? failHere(`기록 수를 세지 못했습니다: ${SG.countErr}`, () => { SG.countErr = ""; SG.stale = true; app.redraw(); }) : nothing}
    <div class="tbox"><table class="t" aria-label="과목 목록"><thead><tr><th>과목명</th><th>입력 형식</th><th>올리기</th><th>내리기</th><th>사용</th><th>기록</th><th>삭제</th></tr></thead>
      <tbody>${list.map((s, i) => html`<tr><td class="l"><b>${s.name}</b></td><td>${nw(s.layout === "english" ? "출처·유형형" : "단원·난이도형")}</td>
        <td class="act"><button class="btn sm" ?disabled=${i === 0} aria-label=${`${s.name} 위로`} @click=${() => void moveSubject(app, list, i, "up")}>위로</button></td>
        <td class="act"><button class="btn sm" ?disabled=${i === list.length - 1} aria-label=${`${s.name} 아래로`} @click=${() => void moveSubject(app, list, i, "down")}>아래로</button></td>
        <td><label><input type="checkbox" .checked=${live(FLIP.get(s.id) ?? s.active)} aria-label=${`${s.name} 사용`} @change=${(e: Event) => void saveSubject(app, s, { active: (e.target as HTMLInputElement).checked })}> ${FLIP.get(s.id) ?? s.active ? "사용" : "사용 안 함"}</label></td>
        <td class="note">${cnt(s.name) ?? (SG.countErr ? "?" : "…")}${cnt(s.name) === null ? "" : "건"}</td>
        <td><button class="btn sm bad" ?disabled=${cnt(s.name) !== 0} aria-label=${`${s.name} 삭제`} title=${cnt(s.name) ? `입력된 기록 ${cnt(s.name)}건이 있어 삭제할 수 없습니다. 사용을 끄세요.` : "삭제"} @click=${() => void saveSubject(app, s, { delete: true })}>삭제</button></td></tr>`)}</tbody></table></div>
    <div class="an-tools" style="margin-top:10px"><input class="sel" style="width:220px" placeholder="새 과목 이름(예: 국어)" aria-label="새 과목 이름" .value=${live(SG.newName)} @input=${(e: Event) => { SG.newName = (e.target as HTMLInputElement).value; }}>
      <select class="sel" style="width:auto" aria-label="새 과목 입력 형식" @change=${(e: Event) => { SG.newLayout = (e.target as HTMLSelectElement).value; }}>
        <option value="basic" .selected=${live(SG.newLayout === "basic")}>단원·난이도형</option><option value="english" .selected=${live(SG.newLayout === "english")}>출처·유형형</option></select>
      <button class="btn" ?disabled=${SG.adding} @click=${() => void addSubject(app)}>+ 과목 추가</button>
      ${qtip("이름·형식은 만든 뒤 바꿀 수 없습니다. 기록이 있는 과목은 삭제하지 못하고 사용만 끕니다.")}</div>`);
}

function codesCard(app: App): TemplateResult {
  const subs = subjectsOf();
  // 고른 과목을 다른 분이 삭제했으면 다른 과목으로 넘어가지 않고 잠근 채 알린다(센터를 바꾼 것이면 그 센터의 과목으로)
  const gone = !!SG.cSubj && SG.cCenter === A.center && !subs.some((s) => s.name === SG.cSubj);
  if (!gone && !subs.some((s) => s.name === SG.cSubj)) SG.cSubj = A.subject || subs[0]?.name || "";
  SG.cCenter = A.center;
  const curList = codesOf(SG.cKind, SG.cSubj, SG.cLevel);
  const cur = curList.join("\n");
  const text = SG.cText ?? FAILS.get(codesKey())?.raw ?? cur; // 옮긴 뒤에 끊긴 글도 돌아오면 그대로 보인다
  const wide = !accessOf(app, "analysis")?.center_ids;
  // 과목 · 학교급 · 종류를 바꾸면 이 칸의 글이 사라진다: 저장되지 않은 글이 있으면 먼저 묻는다(센터 고르기와 같은 물음)
  const change = async (patch: Partial<typeof SG>) => {
    const key = codesKey(), f = FAILS.get(key);
    if (f && !(await ask("다른 목록으로 옮길까요?", leftMsg([f.what]), "버리고 옮기기", "머무르기"))) { app.redraw(); return; }
    forget(key); Object.assign(SG, patch, { cText: null, cBase: null }); app.redraw();
  };
  return card("선택 목록", html`${gone ? goneNote(SG.cSubj) : nothing}
    <div class="an-filters">
      <label>과목<select class="sel" @change=${(e: Event) => void change({ cSubj: (e.target as HTMLSelectElement).value })}>${gone ? html`<option value="" .selected=${live(true)}>과목을 고르세요</option>` : nothing}${subs.map((s) => html`<option .selected=${live(s.name === SG.cSubj)}>${s.name}</option>`)}</select></label>
      <label>학교급<select class="sel" @change=${(e: Event) => void change({ cLevel: (e.target as HTMLSelectElement).value })}>${["중", "고"].map((l) => html`<option value=${l} .selected=${live(l === SG.cLevel)}>${l === "중" ? "중학교" : "고등학교"}</option>`)}</select></label>
      <label>종류<select class="sel" @change=${(e: Event) => void change({ cKind: (e.target as HTMLSelectElement).value as CodeKind })}>${CODE_KINDS.map((k) => html`<option value=${k} .selected=${live(k === SG.cKind)}>${KIND_LABEL[k]}</option>`)}</select></label>
    </div>
    ${wide ? nothing : html`<p class="note" style="margin:0 0 var(--sp-2)">보기만 ${qtip("선택 목록은 전체 센터가 같이 씁니다. 전체 센터를 맡은 관리 권한이 있어야 바꿀 수 있습니다.")}</p>`}
    <textarea ${grow()} aria-label="선택 목록" ?disabled=${!wide || gone} style="width:100%;font:inherit;padding:8px 10px;border:1px solid var(--input-line);border-radius:8px" .value=${live(text)}
      @input=${(e: Event) => { SG.cBase ??= FAILS.get(codesKey())?.base ?? cur; SG.cText = (e.target as HTMLTextAreaElement).value; }}
      @change=${(e: Event) => void saveCodes(app, (e.target as HTMLTextAreaElement).value, (SG.cBase ?? cur).split("\n").filter(Boolean))}></textarea>
    ${SG.cKind === "unit" ? html`<div class="note" style="margin-top:6px">단원은 <b>[중2] 단원명 (22개정)</b> 형식으로 적습니다(칸을 벗어나면 자동 저장).</div>` : html`<div class="note" style="margin-top:6px">한 줄에 하나씩 적고 칸을 벗어나면 자동 저장됩니다.</div>`}
    ${SG.cKind === "variant" ? html`<div class="note" data-testid="variant-hint" style="margin-top:4px">문항 리포트의 변형 문항 비율은 <b>유</b>로 시작하는 값(예: 유 · 유(변형))만 변형으로 셉니다.</div>` : nothing}`,
    "전체 센터 공통 · 위에서부터 표시 순서 · 자동 저장");
}

function centerCard(app: App): TemplateResult {
  const c = centerOf();
  const cur = c?.display_name ?? "";
  const v = SG.center ?? FAILS.get(centerKey())?.raw ?? cur;
  return card("학원(센터) 표시 이름", html`
    <div class="an-tools" style="margin:0"><input class="sel" style="min-width:260px" aria-label="학원 표시 이름" placeholder=${c?.name ?? ""} .value=${live(v)}
      @input=${(e: Event) => { SG.centerBase ??= FAILS.get(centerKey())?.base ?? cur; SG.center = (e.target as HTMLInputElement).value; }}
      @change=${(e: Event) => void saveCenterName(app, (e.target as HTMLInputElement).value, SG.centerBase ?? cur)}>
      ${qtip(`칸을 벗어나면 자동 저장됩니다. 문항 리포트·출제 통계 이미지 머리말에 씁니다. 비우면 센터 이름(${c?.name ?? ""}).`)}</div>`);
}

export function settingsMain(app: App): TemplateResult {
  if (SG.countKey !== A.center || SG.stale) {
    const switched = SG.countKey !== A.center;
    SG.countKey = A.center; SG.stale = false;
    if (switched) { SG.counts = null; SG.countErr = ""; SG.cText = SG.cBase = SG.center = SG.centerBase = null; SG.st = ""; for (const [k, f] of [...FAILS]) if (!f.what) FAILS.delete(k); }
    void loadCounts(app);
  }
  const scs = schoolsOf();
  return html`<div class="set-stack">
    ${jumpLine()}
    ${subjectsCard(app)}
    ${card("학교 목록", html`
      <div class="tbox"><table class="t" aria-label="학교 목록"><thead><tr><th>학교</th><th>학교급</th><th>사용</th><th>문항 분석 기록</th></tr></thead>
        <tbody>${scs.map((s) => html`<tr><td class="l">${s.name}</td><td>${s.level === "중" ? "중학교" : "고등학교"}</td><td>${s.active ? "사용" : "사용 안 함"}</td><td class="note">${SG.counts ? `${SG.counts.schools.get(s.id) ?? 0}건` : SG.countErr ? "?" : "…"}</td></tr>`)}</tbody></table></div>`,
      app.me.user.is_owner ? "학교 추가·이름 바꾸기는 관리 › [센터·학교·선생님]에서(학교는 성적·명부와 같이 씀)" : "학교 추가·이름 바꾸기는 관리자에게 요청하세요(학교는 성적·명부와 같이 씀)")}
    ${codesCard(app)}
    ${unitNotesCard(app)}
    ${importBox(app)}
    ${centerCard(app)}
    ${promptsCard(app)}
    ${aiSubjectsCard(app)}
    ${card("존칭·오타 분석(AI)", html`<div>전체 센터 공통 · ${A.ai ? html`<span class="chip ok">키 설정됨</span>` : "키 없음(검사 안 함 — 문항 입력은 그대로 됩니다)"}</div>
      <div class="note">AI 키와 모델 이름은 서버 설정에서 넣습니다(화면에는 키를 보이지 않음).</div>`)}</div>`;
}
/** 맨 위 바로 가기: 카드가 열 장 가까이 길게 이어져 아래 것(AI 지시문 등)이 첫 화면에 보이지 않는다(찾기 시험 12-26). 누르면 그 카드로 굴린다 */
const JUMP: [string, string][] = [["학교 목록", "학교 목록"], ["선택 목록", "선택 목록"], ["단원 설명", "단원 설명(AI 문항 분석)"], ["기록 가져오기", "기록 가져오기"], ["AI 지시문", "AI 지시문(시험지 사진·PDF 올려 분석)"], ["AI 분석 대상 과목", "AI 분석 대상 과목"]];
const cardAt = (title: string) => [...document.querySelectorAll<HTMLElement>("main .set-stack .card")].find((c) => (c.querySelector("h3")?.textContent ?? "").trim().startsWith(title));
function jumpLine(): TemplateResult {
  return html`<nav class="ana-jump" aria-label="설정 바로 가기">${JUMP.map(([label, title]) => html`<button class="btn sm" @click=${() => cardAt(title)?.scrollIntoView({ block: "start", behavior: "smooth" })}>${label}</button>`)}</nav>`;
}
