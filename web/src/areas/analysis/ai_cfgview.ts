// 내신 설정 › 시험지 AI 분석 설정 카드 두 개(0037 — 서버 areas/analysis/ai_cfg.ts).
//   AI 대상 과목(총괄 결정 11): 과목마다 켜고 끔 → anaAiSubjectsSave(켠 과목 이름 목록). [기본값으로] = 설정을 지움(작업공간 기본값 — 서버 lib/exam_ai_cfg.ts).
//     대상이 아닌 과목은 문항 입력의 [시험지 사진·PDF 올려 분석] 단추를 숨기지 않고 끈 채 까닭을 보인다.
//   단원 설명(원장님 프롬프트 63줄): 선택 목록의 단원마다 설명 한 칸 → ③ 문항 분석에 {단원 이름, 설명}으로 보낸다(없으면 빈 글). 칸을 벗어나면 자동 저장.
//     고치기 전에 본 글(from)을 함께 보낸다: 그사이 다른 분이 바꿨으면 서버가 쓰지 않고, 두 글을 보여 고르게 한다(틀279 — 전에는 말없이 덮었다).
//   둘 다 모든 센터가 같이 쓰므로 센터 제한 없는 관리 권한만 고친다(그 밖은 보기만 — 서버도 403).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, saveCount } from "../../shared/core/api";
import { card } from "../../shared/ui/card";
import { askCell } from "../../shared/ui/conflict";
import { saidAs } from "../../shared/ui/net_lost";
import { errMsg, toast } from "../../shared/ui/ui";
import { accessOf, type App } from "../../shell/app";
import { goneNote } from "../../shell/denied";
import { cameBack, newSeen } from "../../shell/fresh";
import { inTurn } from "./in_turn";
import { A, codesOf, subjectsOf } from "./state";
import { AIS, loadReady, subjectOff } from "./ai_state";

/** 두 카드의 저장은 누른 차례대로 하나씩 — 저장하는 동안 칸을 잠그거나 다음 저장을 버리지 않는다(틀122) */
const TURN = inTurn(), WAIT = new Map<string, number>();
const send = (app: App, key: string, what: string, fn: () => Promise<boolean>): Promise<void> => {
  WAIT.set(key, (WAIT.get(key) ?? 0) + 1); app.redraw();
  return TURN.add(what, fn).finally(() => { const n = WAIT.get(key)! - 1; if (n) WAIT.set(key, n); else { WAIT.delete(key); FLIP.delete(key); } app.redraw(); });
};
/** 누른 AI 대상 과목: 답이 올 때까지 누른 대로 보인다(작업공간|과목 → 켬 · 끔) */
const FLIP = new Map<string, boolean>();
const C = { /** 고른 과목과 그때의 센터 */ subj: "", center: 0, level: "중" as "중" | "고", key: "", notes: null as Record<string, string> | null, err: "",
  /** 쓰는 중이거나 저장하지 못한 글(열쇠 = 작업공간|과목|학교급|단원). 저장이 실패해도 칸에 남기고 [다시 저장]으로 다시 보낸다 — 전에는 옛 값으로 돌아가 쓴 글이 사라졌다 */
  draft: {} as Record<string, string>, failed: {} as Record<string, string>,
  /** base = 그 글을 치기 시작할 때 칸에 있던 글(저장할 때 from). sent = 답을 받지 못한 내 글: 서버에 그 글이 있으면 다른 분 글이 아니다 */
  base: {} as Record<string, string>, sent: {} as Record<string, string> };
/** 두 글 가운데 고르는 창이 떠 있는 단원: 그동안 떠난 칸은 보내지 않고 답한 뒤의 글로 보낸다 */
const ASK = new Set<string>();
const done = (k: string): void => { for (const o of [C.draft, C.failed, C.base, C.sent]) delete o[k]; };
const dk = (u: string) => `${A.ws}|${C.subj}|${C.level}|${u}`;
/** 쓰는 중이거나 저장하지 못한 설명의 단원. 다른 화면 · 다른 작업공간에 다녀와도 남으므로 창을 닫거나 로그아웃할 때만 묻는다(leave.ts) */
export const notesLeft = (): string[] => Object.entries(C.draft).map(([k, v]) => ({ k, v, u: k.split("|").slice(3).join("|") }))
  .filter((x) => C.failed[x.k] || !C.notes || !x.k.startsWith(`${C.key}|`) || (C.notes[x.u] ?? "") !== x.v.trim()).map((x) => `${x.u} 설명`);
export const dropNotes = (): void => { C.draft = {}; C.failed = {}; C.base = {}; C.sent = {}; };
const wideOf = (app: App) => !accessOf(app, "analysis")?.center_ids;

/** 켜고 끄기는 그 과목 하나만 보낸다(서버가 지금 저장된 목록에서 그 과목만 바꿈) — 목록을 통째로 보내면 그사이 다른 분이 켜고 끈 과목이 말없이 되돌아간다(저장 걷기 12-24) */
function saveSubjects(app: App, body: { subject?: string; on?: boolean; all?: string[]; reset?: boolean }): Promise<void> {
  const ws = A.ws, k = `${ws}|${body.subject ?? ""}`;
  if (body.subject) FLIP.set(k, body.on === true); else FLIP.clear();
  return send(app, k, "AI 분석 대상 과목", () => sendSubjects(body, ws));
}
async function sendSubjects(body: Record<string, unknown>, ws: string): Promise<boolean> {
  try {
    const r = await api<{ subjects: string[]; set: boolean; base: string[] }>("anaAiSubjectsSave", { ws, ...body });
    if (AIS.ready && A.ws === ws) Object.assign(AIS.ready, { subjects: r.subjects, set: r.set, base: r.base });
    toast("AI 대상 과목을 저장했습니다.", "ok");
    return true;
  } catch (e) { toast(errMsg(e), "bad"); return false; }
}

export function aiSubjectsCard(app: App): TemplateResult {
  void loadReady(app);
  // 고를 과목 = 과목 표의 과목 + 지금 대상·기본값에 든 과목(과목 표에 아직 없는 '과학' 같은 것도 보이게 — 항목 117 총괄 판정 msg_d25bb3d6a1a7)
  const r = AIS.ready, wide = wideOf(app);
  const all = () => [...new Set([...subjectsOf().map((s) => s.name), ...(AIS.ready?.subjects ?? []), ...(AIS.ready?.base ?? [])])].map((name) => ({ name }));
  const subs = all();
  const on = (name: string) => FLIP.get(`${A.ws}|${name}`) ?? !subjectOff(name);
  const flip = (name: string, v: boolean) => void saveSubjects(app, { subject: name, on: v, all: all().map((s) => s.name) });
  const now = r ? (r.subjects.length ? r.subjects.join("·") : "모든 과목") : "…";
  return card("AI 분석 대상 과목", html`
    <p class="note" style="margin:0 0 8px">지금: ${now}${r && !r.set ? " (기본값)" : ""} · 대상이 아닌 과목은 [시험지 사진·PDF 올려 분석]을 끄고 까닭을 보입니다.</p>
    <div class="an-filters">${subs.map((s) => html`<label class="chk"><input type="checkbox" aria-label=${`${s.name} AI 분석 대상`} .checked=${live(!!r && on(s.name))}
      ?disabled=${!wide || !r} @change=${(e: Event) => flip(s.name, (e.target as HTMLInputElement).checked)}> ${s.name}</label>`)}</div>
    ${wide && r?.set ? html`<div class="an-tools" style="margin-top:8px"><button class="btn sm" @click=${() => void saveSubjects(app, { reset: true })}>기본값으로(${r.base.length ? r.base.join("·") : "모든 과목"})</button></div>` : nothing}
    ${wide ? nothing : html`<div class="note">전체 센터가 같이 씁니다. 전체 센터를 맡은 관리 권한이 있어야 바꿀 수 있습니다(보기만).</div>`}`,
  "작업공간마다");
}

/** back = 다른 메뉴에 다녀와 새로 받는 것: 보이던 설명을 두고 바꾼다(쓰던 글 draft · base 는 그대로). 받는 사이 끝난 저장이 있으면 그 앞의 답일 수 있어 다시 받는다 */
async function loadNotes(app: App, back = false): Promise<void> {
  const key = `${app.ws}|${C.subj}|${C.level}`, n = saveCount();
  C.key = key; C.err = ""; if (!back) C.notes = null;
  try {
    const r = await api<{ notes: Record<string, string> }>("anaUnitNotes", { subject: C.subj, level: C.level });
    if (C.key === key && back && saveCount() !== n) return loadNotes(app, true);
    if (C.key === key) C.notes = r.notes;
  } catch (e) { if (C.key === key) C.err = errMsg(e); }
  app.redraw();
}
type At = { ws: string; subject: string; level: string; key: string };
function saveNote(app: App, name: string, note: string): Promise<void> {
  const k = dk(name), at: At = { ws: A.ws, subject: C.subj, level: C.level, key: C.key };
  if (ASK.has(k)) return Promise.resolve();
  if (!WAIT.get(k) && (C.notes?.[name] ?? "") === note.trim()) { done(k); app.redraw(); return Promise.resolve(); }
  return send(app, k, `${name} 설명`, () => sendNote(app, name, note, k, at));
}
async function sendNote(app: App, name: string, note: string, k: string, at: At): Promise<boolean> {
  if (ASK.has(k)) return false;
  try {
    const put = (from: string) => api<{ note: string; conflict?: boolean }>("anaUnitNoteSave", { ws: at.ws, subject: at.subject, level: at.level, name, note, from });
    let r = await put(C.base[k] ?? "");
    if (r.conflict && r.note === C.sent[k]) r = await put(r.note); // 답을 받지 못했을 뿐 저장된 내 글
    if (C.notes && C.key === at.key) C.notes[name] = r.note;
    if (r.conflict) { C.draft[k] ??= note; void clash(app, name, r.note, k, at); return false; } // 고르는 동안 다른 칸의 저장이 기다리지 않게
    if (C.draft[k] === note) delete C.draft[k];
    delete C.failed[k]; delete C.sent[k];
    if (C.draft[k] !== undefined || WAIT.get(k)! > 1) C.base[k] = r.note; else delete C.base[k];
    toast("단원 설명을 저장했습니다.", "ok");
    return true;
  } catch (e) { C.draft[k] ??= note; C.sent[k] = note.trim(); C.failed[k] = errMsg(e); toast(saidAs(`${name} 설명을 저장하지 못했습니다. 쓴 글은 칸에 남겨 두었습니다. [다시 저장]을 눌러 주세요.`, { why: errMsg(e), of: ["subject", "level", "name"] }), "bad"); return false; }
}

/** 그사이 다른 분이 바꿈: 그 표가 보이면 두 글을 보여 고르게 하고, 떠났으면 쓴 글을 남기고 알린다(돌아와 [다시 저장]을 누르면 고르는 창) */
async function clash(app: App, name: string, theirs: string, k: string, at: At): Promise<void> {
  if (C.key !== at.key || !document.querySelector("table[aria-label='단원 설명']")) {
    C.failed[k] = "다른 분이 먼저 바꿨습니다";
    toast(saidAs(`${name} 설명은 다른 분이 먼저 바꿔서 저장하지 않았습니다. 쓴 글은 칸에 남겨 두었습니다. 내신 설정에서 [다시 저장]을 눌러 주세요.`, { of: ["subject", "level", "name"] }), "bad");
    return;
  }
  ASK.add(k);
  const mine = await askCell({ what: `${name} 설명`, theirs, mine: C.draft[k] ?? "", testid: "note-conflict" }).finally(() => ASK.delete(k));
  const note = C.draft[k];
  if (!mine || note === undefined) { done(k); app.redraw(); return; }
  C.base[k] = theirs;
  await send(app, k, `${name} 설명`, () => sendNote(app, name, note, k, at));
}

const SEEN = newSeen();
export function unitNotesCard(app: App): TemplateResult {
  const subs = subjectsOf().filter((s) => s.layout !== "english");
  // 고른 과목을 다른 분이 삭제했으면 다른 과목으로 넘어가지 않고 잠근 채 알린다(센터를 바꾼 것이면 그 센터의 과목으로)
  const gone = !!C.subj && C.center === A.center && !subs.some((s) => s.name === C.subj);
  if (!gone && !subs.some((s) => s.name === C.subj)) C.subj = subs.find((s) => s.name === A.subject)?.name ?? subs[0]?.name ?? "";
  C.center = A.center;
  if (!C.subj) return html``;
  const back = cameBack(SEEN), moved = C.key !== `${app.ws}|${C.subj}|${C.level}`;
  if (moved || back) void loadNotes(app, !moved);
  const wide = wideOf(app), units = codesOf("unit", C.subj, C.level);
  const pick = (patch: Partial<typeof C>) => { Object.assign(C, patch); app.redraw(); };
  return card("단원 설명(AI 문항 분석)", html`${gone ? goneNote(C.subj) : nothing}
    <div class="an-filters">
      <label>과목<select class="sel" aria-label="단원 설명 과목" @change=${(e: Event) => pick({ subj: (e.target as HTMLSelectElement).value })}>${gone ? html`<option value="" .selected=${live(true)}>과목을 고르세요</option>` : nothing}${subs.map((s) => html`<option .selected=${live(s.name === C.subj)}>${s.name}</option>`)}</select></label>
      <label>학교급<select class="sel" aria-label="단원 설명 학교급" @change=${(e: Event) => pick({ level: (e.target as HTMLSelectElement).value as "중" | "고" })}>${(["중", "고"] as const).map((l) => html`<option value=${l} .selected=${live(l === C.level)}>${l === "중" ? "중학교" : "고등학교"}</option>`)}</select></label>
    </div>
    ${C.err ? html`<p class="ai-warn" role="alert">${C.err}</p>` : nothing}
    ${!units.length ? html`<p class="note">이 과목·학교급의 단원 목록이 비어 있습니다. 위 [선택 목록]에서 단원을 먼저 적어 주세요.</p>` : html`<div class="tbox"><table class="t" aria-label="단원 설명"><thead><tr><th style="width:1%;white-space:nowrap">단원</th><th class="w">설명(AI 가 단원을 고를 때 참고)</th></tr></thead>
      <tbody>${units.map((u) => html`<tr><td class="l" style="white-space:nowrap">${u}</td><td data-wrap><input class="sel" style="width:100%" aria-label=${`${u} 설명`} ?disabled=${!wide || !C.notes || gone}
        .value=${live(C.draft[dk(u)] ?? C.notes?.[u] ?? "")} aria-invalid=${C.failed[dk(u)] ? "true" : "false"}
        @input=${(e: Event) => { C.base[dk(u)] ??= C.notes?.[u] ?? ""; C.draft[dk(u)] = (e.target as HTMLInputElement).value; }} @change=${(e: Event) => void saveNote(app, u, (e.target as HTMLInputElement).value)}>
        ${C.failed[dk(u)] ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:4px">저장하지 못했습니다(${C.failed[dk(u)]}). <button class="btn sm" @click=${() => void saveNote(app, u, C.draft[dk(u)] ?? "")}>다시 저장</button></div>` : nothing}</td></tr>`)}</tbody></table></div>`}
    <div class="note" style="margin-top:6px">비워 두면 설명 없이 단원 이름만 보냅니다. 칸을 벗어나면 자동 저장됩니다.</div>`,
  "전체 센터 공통");
}
