// 입시 › 생기부 진단 › [합격 사례] 탭(관리만). 6-6.
// 원본: 생기부분석 화면(7f88baf index.html 925~1190) viewEx — ① 합격자 생기부 올리기 → ② 추출할 파일 고르기 → ③ 저장된 합격 사례 → ④ 보관된 원본 PDF.
//   문구·순서·상태 이름은 원본을 따른다(다르게 한 곳은 52번 4-7 X).
// 서버 동작(areas/admission/exemplars.ts): admExUploadUrl → 저장소 → admExAdd(글자로 바꾸기 작업) · admExExtractStart(뽑기 → 걸러서 바로 저장) · admExJobGet(진행 확인).
//   - 원본처럼 추출한 문장은 사람이 고르지 않고 바로 저장된다. 원본 안내('저장 전에 꼭 확인')는 실제 동작에 맞게 '저장된 뒤 ③에서 확인'으로 고쳤다(X-1).
//   - 학교 이름은 서버가 바꾼 글자에서 찾아 넣고, 못 찾으면 원본처럼 그 자리에서 묻지 않고 ④의 [이름·학교 고치기]로 넣는다(X-3).
//   - 합격자 이름은 목록(DB 칸)에만 보인다. 저장소 파일 이름·원본 보기 주소에는 들어가지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError, putFile } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import { deniedMain } from "../../shell/denied";
import { filePick } from "../../shared/ui/file_pick";
import { ask, busyFlag, errMsg, every, leavingPage, loopAlive, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import { type App, can } from "../../shell/app";
import { head } from "../../shell/layout";
import { addLog, elapsed, flow, fmtDur, type LogLine, logBox, notice, pool, retry, sb, stopFlow, type Timed, tEnd, waitJob, wakeStopped } from "./flow";
import { type ExRow, openExEdit } from "./exedit"; import { purgeCase } from "./purge";
import { admWide, wideNote } from "./wide";
import { type AiBlock, aiWhy, blockOf } from "./ailock";
import { CAT_KO, CAT_NAME, CAT_TEXT, exDisplayName, exPerson, kindOf, OUT_KO, OUTCOMES } from "./exwords";
const MAX = 18 * 1024 * 1024;
export interface ExFile {
  id: number; outcome: string; display_name: string; school_name: string; file_size: number; parse_status: "" | "parsing" | "done" | "failed"; status: string;
  created_at: string; chars: number; by_name: string; cases: number; job_id: string | null; job_kind: string | null;
  /** 추출을 끝까지 마친 적이 있음(저장 0건이어도 AI 요금은 들었음) */
  extracted: boolean; /** 원본을 완전히 삭제함 · 학생 생기부 파일을 같이 씀 */ purged?: boolean; shared?: boolean;
}
/** 이미 추출한 파일(사례가 있거나 추출을 마친 적이 있음) — 다시 하려면 요금 확인 창(PR #54 검수 낮음) */
const didExtract = (f: ExFile) => f.cases > 0 || f.extracted;
/** 글자로 바꾸는 중인데 돌고 있는 작업이 없음 = 서버가 끊겨 멈춘 것(PR #54 검수 중간) → 실패로 보고 [글자로 다시 바꾸기] */
const parseStuck = (f: ExFile) => f.parse_status === "parsing" && !f.job_id;
const parseBad = (f: ExFile) => f.parse_status === "failed" || parseStuck(f);
const nameOf = (f: ExFile) => exDisplayName(f.display_name, f.school_name, f.outcome);
const mb = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB");
type UpState = "wait" | "upl" | "par" | "done" | "fail" | "skip";
interface UpIt extends Timed { file: File; person: string; state: UpState; msg: string; path?: string; fileId?: number; stopped?: boolean }
type XState = "wait" | "ext" | "done" | "fail" | "skip";
interface XSt extends Timed { state: XState; msg?: string; stopped?: boolean }
export const X = {
  outcome: "", up: [] as UpIt[], logsU: [] as LogLine[], upPhase: "idle" as "idle" | "ready" | "run" | "end", stop: false, stopping: false, err: "",
  files: [] as ExFile[], hidden: [] as ExFile[], showHidden: false, loaded: false, loadErr: "",
  sel: new Set<number>(), st: {} as Record<number, XSt>, logsX: [] as LogLine[], xPhase: "idle" as "idle" | "run" | "end", stopX: false, stoppingX: false, showAll: false,
  watching: new Set<number>(), f: { cat: "sci_research", out: "", q: "" }, rows: [] as ExRow[], more: false, total: 0, counts: {} as Record<string, number>, sLoaded: false, sErr: "",
  edit: 0, editCat: "", editText: "", editErr: "", newIds: new Set<number>(), sv: "" as SaveSt, svMsg: "", clash: "",
  /** AI 작업 판정(admExFiles 응답 ready — ailock.ts): parse = 글자로 바꾸기(올리기 포함) · extract = 추출. 받기 전·옛 서버는 undefined = 잠그지 않음 */
  ready: undefined as { parse: AiBlock | null; extract: AiBlock | null } | undefined,
};
const OFF_TEXT = "AI 키가 아직 없어 올리기·뽑기를 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.";
const parseOff = () => blockOf(X.ready && [X.ready.parse]), extractOff = () => blockOf(X.ready && [X.ready.extract]);
/** 까닭 줄의 링크·권한을 보려고 그리는 화면의 app 을 둔다(카드 함수들이 app 을 받지 않음) */
let A: App | null = null;
let tick: (() => void) | null = null;
const busy = () => X.upPhase === "run" || X.xPhase === "run" || X.watching.size > 0;
addEventListener("beforeunload", (e) => { if ((X.upPhase === "run" || X.xPhase === "run") && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
function ticker(): void {
  if (loopAlive(tick)) return;
  tick = every(1000, () => { if (busy()) { flow.redraw(); return true; } tick = null; return false; });
}
async function loadFiles(): Promise<void> {
  const [a, h] = await Promise.all([api<{ files: ExFile[]; ready?: typeof X.ready }>("admExFiles"), X.showHidden ? api<{ files: ExFile[] }>("admExFiles", { archived: true }) : Promise.resolve({ files: [] as ExFile[] })]);
  X.files = a.files; X.hidden = h.files; X.ready = a.ready; X.loaded = true; X.loadErr = ""; // 받았으면 앞 실패 글을 지움(#161 두 번째 확인 검수 낮음 4)
  // 창을 닫았다 다시 연 경우: 끝나지 않은 작업(글자로 바꾸기·추출)은 이 화면이 이어서 돌린다(진행 확인이 다음 단계를 연다)
  for (const f of X.files) if (f.job_id && !X.watching.has(f.id) && !X.st[f.id] && !X.up.some((u) => u.fileId === f.id && (u.state === "par" || u.state === "upl"))) void resume(f);
  flow.redraw();
}
/** 저장된 사례 목록 받기 순번: 거르기·검색을 빠르게 바꾸면 앞 요청의 응답이 늦게 와 새 결과를 덮을 수 있어 가장 나중 요청의 응답만 쓴다 */
let savedSeq = 0;
async function loadSaved(append = false): Promise<void> {
  const my = ++savedSeq;
  const r = await api<{ rows: ExRow[]; more: boolean; total: number; counts: Record<string, number> }>("admExList",
    { category: X.f.cat, outcome: X.f.out, q: X.f.q, offset: append ? X.rows.length : 0 });
  if (my !== savedSeq) return; // 뒤에 보낸 요청이 있음 → 이 응답은 옛 조건의 것(PR #80 고침 확인 검수 5절 흔들림 원인)
  X.rows = append ? [...X.rows, ...r.rows] : r.rows; X.more = r.more; X.total = r.total; X.counts = r.counts; X.sLoaded = true; X.sErr = "";
  flow.redraw();
}
const reloadAll = () => Promise.all([loadFiles().catch((e) => { X.loadErr = errMsg(e); }), loadSaved().catch((e) => { X.sErr = errMsg(e); })]);
export function exemplarsMain(app: App): TemplateResult {
  flow.redraw = app.redraw; A = app;
  wakeStopped();
  if (busy()) ticker();
  if (!can(app, "admission", "admin")) return deniedMain({ kind: "perm", msg: "‘합격 사례’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  const tabs = head({ title: "합격 사례", save: saveState(X.sv, { detail: X.svMsg }) });
  if (!X.loaded && !X.loadErr) void loadFiles().catch((e) => { X.loadErr = errMsg(e); flow.redraw(); });
  if (!X.sLoaded && !X.sErr) void loadSaved().catch((e) => { X.sErr = errMsg(e); flow.redraw(); });
  // 저장된 사례를 보러 온 분은 ①·② 카드를 지나야 해서(찾기 시험 390 '밀어야 보임', 총괄 결정 12-17) 맨 위에 ③ 으로 가는 링크 한 줄. 0건이어도 둔다(0건인지 ③ 까지 밀어 봐야 알던 것 — 찾기 시험 390 흠 4)
  const nSaved = X.sLoaded ? Object.values(X.counts).reduce((a, b) => a + b, 0) : 0;
  const toSaved = (e: Event) => {
    e.preventDefault();
    const card = document.querySelector<HTMLElement>("main [aria-label='저장된 합격 사례']");
    card?.scrollIntoView({ block: "start" });
    card?.querySelector<HTMLElement>("select, input")?.focus({ preventScroll: true });
  };
  return html`${tabs}<div class="content">
    ${X.sLoaded ? html`<p class="ex-jump" style="margin:0 0 8px"><a href=${admHref(app.ws, "exemplars")} @click=${toSaved}>저장된 합격 사례 ${nSaved}건</a></p>` : nothing}
    <p class="note" style="margin:0 0 10px">합격자 생기부에서 예시 문장·명칭을 뽑아 바로 저장하며, 저장된 사례는 학생 조언을 만들 때와 진단 결과표의 '합격자 근거' 창에서 예시로 쓰입니다.</p>
    ${admWide(app) ? html`${upCard()}${extractCard()}` : wideNote("합격 사례")}${savedCard(admWide(app))}${filesCard(admWide(app))}
  </div>`;
}
// ── ① 올리기 ─────────────────────────────────────────────
function pick(files: File[]): void {
  X.err = "";
  const big = files.filter((f) => f.size > MAX);
  if (big.length) X.err = "18MB를 넘는 파일은 제외했습니다: " + big.map((f) => f.name).join(", ");
  X.up = files.filter((f) => f.size <= MAX).map((file) => ({ file, person: exPerson(file.name), state: "wait" as UpState, msg: "" }));
  X.upPhase = X.up.length ? "ready" : "idle"; X.logsU = [];
  flow.redraw();
}
function upCard(): TemplateResult {
  const run = X.upPhase === "run", ready = X.upPhase === "ready";
  const ST: Record<UpState, [string, string, string?]> = { wait: ["wait", "대기"], upl: ["run", "진행 중", "올리기"], par: ["run", "진행 중", "글자로 바꾸기"], done: ["done", "완료"], fail: ["fail", "실패"], skip: ["skip", "건너뜀"] };
  const go = async () => {
    X.err = "";
    if (!X.outcome) { X.err = "합격 구분을 먼저 고르세요."; flow.redraw(); return; }
    const list = X.up.filter((u) => u.state !== "done");
    if (!list.length) { X.err = X.up.length ? "고른 파일은 모두 이미 올렸습니다." : "PDF 파일을 고르세요."; flow.redraw(); return; }
    if (list.some((u) => !u.person.trim())) { X.err = "합격자 이름이 빈 파일이 있습니다. 이름을 넣어 주세요."; flow.redraw(); return; }
    const skip = X.up.length - list.length;
    if (!await ask("합격 사례 올리기", `고른 ${list.length}개 파일을 "${OUT_KO[X.outcome]}"(으)로 올립니다.${skip ? ` (이미 올린 ${skip}개는 제외)` : ""} 시작할까요?`)) return;
    void upStart(list);
  };
  return html`<div class="card" style="margin-bottom:14px" aria-label="합격자 생기부 올리기"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 10px">① 합격자 생기부 올리기 (글자로 바꾸기까지만 진행)</h2>
    ${A ? aiWhy(A, parseOff(), OFF_TEXT) : nothing}
    <div class="callout al-in" role="note"><b>합격 구분이 같은 파일끼리만 한 번에 올려 주세요.</b> 구분이 다르면(예: 과학고 서류 합격 / 최종 합격) 나눠서 여러 번 올립니다. 진행 중에는 이 창을 닫지 마세요.</div>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))">
      <label class="fld"><span>합격 구분 *</span>
        <select aria-label="합격 구분" ?disabled=${run} .value=${X.outcome} @change=${(e: Event) => { X.outcome = (e.target as HTMLSelectElement).value; flow.redraw(); }}>
          <option value="">고르세요</option>${OUTCOMES.map((k) => html`<option value=${k} ?selected=${X.outcome === k}>${OUT_KO[k]}</option>`)}</select></label>
      <div class="fld"><span>합격자 생기부 PDF (여러 개 고르기)</span>
        <div>${filePick({ name: "합격자 생기부 PDF 여러 개", accept: "application/pdf,.pdf", multiple: true, disabled: run, label: "PDF 고르기", hint: "18MB까지", onFiles: pick })}</div></div>
    </div>
    ${X.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${X.err}</div>` : nothing}
    ${X.up.length ? html`<div class="tbox" style="margin-top:12px"><table class="t" style="font-size:var(--fs-m)"><thead><tr><th>파일명</th><th style="min-width:160px">합격자 이름</th><th>상태</th><th>경과</th><th>메모</th></tr></thead>
      <tbody>${X.up.map((u, i) => {
        const m = ST[u.state];
        return html`<tr><td class="l" style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${u.file.name}>${u.file.name}</td>
          <td><input class="sel" style="max-width:200px" aria-label=${`${i + 1}번째 파일의 합격자 이름`} ?disabled=${run || u.state === "done"} .value=${live(u.person)}
            @input=${(e: Event) => { u.person = (e.target as HTMLInputElement).value; }}></td>
          <td style="white-space:nowrap">${ready && u.state === "wait" ? nothing : sb(m[0], m[1], m[2])}</td><td style="white-space:nowrap">${fmtDur(elapsed(u))}</td>
          <td data-wrap style="font-size:var(--fs-s);color:${u.state === "fail" ? "var(--bad)" : "var(--mute)"}">${u.msg}</td></tr>`;
      })}</tbody></table></div>` : nothing}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
      <button class="btn pri" ?disabled=${run || !!parseOff()} @click=${go}>올리기</button>
      ${run ? html`<button class="btn" ?disabled=${X.stopping} @click=${() => stopFlow("합격 사례 올리기", upInfo(), () => { X.stop = true; X.stopping = true; }, X.logsU)}>${X.stopping ? "중지 중…" : "중지"}</button>` : nothing}
      <span class="note">PDF 하나에 몇 분 걸릴 수 있습니다(경과 시간이 아래 로그에 표시됩니다). 합격자 이름은 파일명에서 읽으며, 올리기 전에 고칠 수 있습니다.</span></div>
    ${logBox(X.logsU, "올리기 로그", "올리기 로그")}
    <p class="note" style="margin:8px 0 0">원본 PDF는 비공개 저장소에 보관됩니다(관리만 열람). 저장소에는 번호로만 저장되고, 합격자 이름은 이 화면의 목록에만 보입니다.</p>
  </div></div>`;
}
function upInfo() {
  return { run: X.up.filter((u) => u.state === "upl" || u.state === "par").map((u) => u.file.name), wait: X.up.filter((u) => u.state === "wait").length, done: X.up.filter((u) => u.state === "done").length };
}
async function upOne(u: UpIt, tag: string): Promise<void> {
  u.state = "upl"; u.t0 = Date.now(); u.dur = 0; u.msg = ""; u.stopped = false; flow.redraw();
  try {
    addLog(X.logsU, `${tag} 올리는 중`);
    const r = await retry(async () => {
      if (!u.path) {
        const p = await api<{ path: string; url: string }>("admExUploadUrl", { size: u.file.size });
        await putFile(p.url, u.file);
        u.path = p.path;
      }
      return await api<{ file_id: number; job_id: string | null; again?: boolean }>("admExAdd", { path: u.path, outcome: X.outcome, person: u.person, school: "" });
    }, tag + " 올리기", X.logsU);
    u.fileId = r.file_id; u.state = "par"; flow.redraw();
    addLog(X.logsU, r.again ? `${tag} 이미 올린 파일 → 이어서 진행` : `${tag} 원본 PDF 저장 완료 · 글자로 바꾸기 시작 (몇 분 걸릴 수 있습니다)`);
    void loadFiles().catch(() => {});
    if (r.job_id) {
      const j = await waitJob(r.job_id, () => {}, "admExJobGet");
      if (j.status !== "done") throw new Error(j.error || j.message || "글자로 바꾸지 못했습니다.");
    }
    await loadFiles();
    const f = X.files.find((x) => x.id === u.fileId);
    tEnd(u); u.state = "done";
    if (f && !f.school_name) { u.msg = "학교명을 찾지 못했습니다 — ④에서 [이름·학교 고치기]로 넣어 주세요"; addLog(X.logsU, `${tag} 학교명을 찾지 못했습니다(④에서 넣기)`, "w"); }
    addLog(X.logsU, `${tag} 올리기·글자로 바꾸기 완료${f ? `: ${nameOf(f)}` : ""} → ② 뽑을 파일 고르기에서 뽑으세요`, "o");
  } catch (e) { tEnd(u); u.state = "fail"; u.msg = errMsg(e); addLog(X.logsU, `${tag} 실패: ${u.msg}`, "x"); }
}
async function upStart(list: UpIt[]): Promise<void> {
  X.upPhase = "run"; X.stop = false; X.stopping = false; ticker();
  list.forEach((u) => { u.state = "wait"; u.msg = ""; u.t0 = undefined; u.dur = 0; });
  addLog(X.logsU, `올리기 시작 (2개씩, ${list.length}건)`);
  const tag = (u: UpIt) => `(${X.up.indexOf(u) + 1}/${X.up.length}) ${u.file.name}`;
  await pool(list, 2, (u) => upOne(u, tag(u)), () => X.stop, (u) => { u.state = "skip"; u.stopped = true; u.msg = "중지됨 — 시작하지 않음"; addLog(X.logsU, `${tag(u)} 건너뜀(중지됨)`, "w"); });
  X.upPhase = "end"; X.stopping = false;
  const c = (s: UpState) => X.up.filter((u) => u.state === s).length, ok = c("done"), fail = c("fail"), skN = c("skip");
  addLog(X.logsU, `전체 종료 — 올리기 완료 ${ok} · 실패 ${fail}`, fail ? "w" : "o");
  await loadFiles().catch(() => {});
  if (X.stop) await notice("올리기 중지", `올리기를 중지했습니다. 완료 ${ok}건 · ${skN}건 중지됨 · 실패 ${fail}건\n표는 그대로 남아 있습니다. 다시 "올리기"를 누르면 이미 끝난 파일은 빼고 나머지만 이어서 올립니다.`);
  else if (!fail) {
    await notice("올리기 끝", `올리기가 모두 끝났습니다. (${ok}건 완료)\n확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다.\n아래 ② 뽑을 파일 고르기에서 뽑으세요.`);
    Object.assign(X, { up: [], logsU: [], upPhase: "idle" });
  } else await notice("올리기 끝", `올리기가 끝났습니다. 완료 ${ok}건 · 실패 ${fail}건\n실패한 파일은 위 상태 표에 남아 있습니다. 다시 "올리기"를 누르면 실패한 파일만 다시 올립니다.`);
  flow.redraw();
}
// ── ② 추출 ─────────────────────────────────────────────
const xRows = () => X.files.filter((f) => X.showAll || !didExtract(f));
const canPick = (f: ExFile) => f.parse_status === "done" && f.chars >= 200;
function extractCard(): TemplateResult {
  if (X.loadErr) return html`<div class="card" style="margin-bottom:14px"><div class="cb">${failHere(X.loadErr, () => { X.loadErr = ""; X.loaded = false; flow.redraw(); })}</div></div>`; // 까닭 + [다시 시도](#161) — 받은 적이 있어도 다시 받게 loaded 를 내림
  const run = X.xPhase === "run", rows = xRows();
  const selN = rows.filter((f) => X.sel.has(f.id)).length;
  const PS: Record<XState, [string, string, string?]> = { wait: ["wait", "대기"], ext: ["run", "진행 중", "뽑기"], done: ["done", "완료"], fail: ["fail", "실패"], skip: ["skip", "건너뜀"] };
  const start = async () => {
    const list = rows.filter((f) => X.sel.has(f.id)), again = list.filter(didExtract).length;
    if (!await ask("합격 사례 뽑기", `고른 ${list.length}건을 뽑습니다.${again ? ` 이 중 ${again}건은 이미 뽑은 파일이라 다시 뽑습니다(AI 요금이 한 번 더 들고, 이미 있는 사례와 겹치는 문장은 저장하지 않습니다).` : ""} 시작할까요?`)) return;
    void extractStart(list);
  };
  return html`<div class="card" style="margin-bottom:14px" aria-label="뽑을 파일 고르기"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 10px">② 뽑을 파일 고르기</h2>
    ${A ? aiWhy(A, extractOff(), OFF_TEXT) : nothing}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn sm" ?disabled=${run} @click=${() => { rows.filter(canPick).forEach((f) => X.sel.add(f.id)); flow.redraw(); }}>전체 고르기</button>
      <button class="btn sm" ?disabled=${run} @click=${() => { X.sel.clear(); flow.redraw(); }}>전체 해제</button>
      <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${X.showAll} ?disabled=${run} @change=${(e: Event) => { X.showAll = (e.target as HTMLInputElement).checked; flow.redraw(); }}> 이미 사례가 저장된 파일도 보기(다시 뽑기)</label>
    </div>
    <div class="tbox" style="margin-top:10px"><table class="t" style="font-size:var(--fs-m)"><thead><tr><th>고르기</th><th>파일명</th><th>구분</th><th>올린 날</th><th>상태</th><th>경과</th></tr></thead>
      <tbody>${rows.length ? rows.map((f) => {
        const s = X.st[f.id], m = s ? PS[s.state] : null;
        const stc = m ? sb(m[0], m[1], s?.state === "ext" ? m[2] : s?.msg) : f.job_id ? sb("run", "진행 중", f.job_kind === "ex_parse" ? "글자로 바꾸기" : "뽑기") : didExtract(f) ? sb("done", "완료", `사례 ${f.cases}건`) : sb("wait", "대기");
        return html`<tr><td style="width:34px"><input type="checkbox" aria-label=${`${nameOf(f)} 고르기`} .checked=${X.sel.has(f.id)} ?disabled=${run || !canPick(f) || s?.state === "ext" || !!f.job_id}
            @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) X.sel.add(f.id); else X.sel.delete(f.id); flow.redraw(); }}></td>
          <td data-wrap style="font-size:var(--fs-s)">${nameOf(f)}${parseNote(f)}</td><td class="note">${OUT_KO[f.outcome] ?? "-"}</td><td class="note" style="white-space:nowrap">${ymd(f.created_at)}</td>
          <td style="white-space:nowrap">${stc}</td><td style="white-space:nowrap">${fmtDur(elapsed(s))}</td></tr>`;
      }) : !X.loaded ? html`<tr><td colspan="6" class="note" style="padding:14px">불러오는 중…</td></tr>` : html`<tr><td colspan="6" class="note" style="padding:14px">뽑기 대기 중인 파일이 없습니다. 먼저 ①에서 올려 주세요.</td></tr>`}</tbody></table></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
      <button class="btn" ?disabled=${!selN || run || !!extractOff()} @click=${start}>고른 ${selN}건 뽑기</button>
      ${run ? html`<button class="btn" ?disabled=${X.stoppingX} @click=${() => stopFlow("합격 사례 뽑기", xInfo(), () => { X.stopX = true; X.stoppingX = true; }, X.logsX)}>${X.stoppingX ? "중지 중…" : "중지"}</button>` : nothing}
      <span class="note">한 건에 몇 분 걸리며 2개씩 진행됩니다. 뽑기가 끝나면 고르는 단계 없이 바로 ③ 저장된 합격 사례에 저장됩니다(이미 있는 사례와 겹치는 문장은 건너뜀).</span></div>
    <div class="callout al-in" role="note" style="margin-top:10px">뽑은 문장은 <b>사람이 고르지 않고 바로 저장</b>됩니다. 날짜 표기는 지우고, 학교 이름·날짜가 남은 문장과 생기부에 그대로 없는 문장은 빼고 저장하지만 학생 이름 등이 남을 수 있습니다. <b>저장된 뒤 ③에서 꼭 확인</b>하고, 맞지 않는 문장은 고치거나 삭제해 주세요.</div>
    ${logBox(X.logsX, "뽑기 로그", "뽑기 로그")}
  </div></div>`;
}
const parseNote = (f: ExFile) => (f.purged ? nothing : parseStuck(f) ? html`<br><span class="note" style="color:var(--bad)">글자로 바꾸기가 중간에 멈췄습니다 — ④에서 [글자로 다시 바꾸기]</span>`
  : f.parse_status === "parsing" ? html`<br><span class="note" style="color:var(--warn)">글자로 바꾸는 중…</span>`
  : f.parse_status === "failed" ? html`<br><span class="note" style="color:var(--bad)">글자로 바꾸기 실패 — ④에서 [글자로 다시 바꾸기]</span>`
  : f.parse_status === "done" && f.chars < 200 ? html`<br><span class="note" style="color:var(--bad)">바꾼 글자가 너무 짧음(200자 미만)</span>` : nothing);
function xInfo() {
  const n = (id: string) => nameOf(X.files.find((f) => f.id === Number(id)) ?? { display_name: id, school_name: "", outcome: "" } as ExFile);
  const e = Object.entries(X.st);
  return { run: e.filter(([, x]) => x.state === "ext").map(([id]) => n(id)), wait: e.filter(([, x]) => x.state === "wait").length, done: e.filter(([, x]) => x.state === "done").length };
}
async function exOne(f: ExFile): Promise<void> {
  const tag = nameOf(f), S = (o: Partial<XSt>) => { X.st[f.id] = Object.assign(X.st[f.id] ?? { state: "wait" }, o); flow.redraw(); };
  S({ state: "ext", msg: "", t0: Date.now(), dur: 0, stopped: false });
  try {
    addLog(X.logsX, `${tag} 예시 문장·명칭 뽑기 시작 (몇 분 걸릴 수 있습니다)`);
    let r: { job_id: string; running?: boolean };
    try { r = await retry(() => api<{ job_id: string; running?: boolean }>("admExExtractStart", { file_id: f.id, ...(didExtract(f) ? { redo: true } : {}) }), tag + " 뽑기", X.logsX); } catch (e) {
      if (!(e instanceof ApiError && e.code === "already_extracted")) throw e;
      tEnd(X.st[f.id]!); X.sel.delete(f.id); S({ state: "done", msg: "이미 뽑음" }); addLog(X.logsX, `${tag} 이미 뽑은 파일이라 다시 하지 않았습니다`, "w");
      return;
    }
    if (r.running) addLog(X.logsX, `${tag} 이미 다른 화면에서 뽑기 중 → 그 작업을 이어서 지켜봅니다`, "w");
    await follow(f, r.job_id);
  } catch (e) { tEnd(X.st[f.id]!); S({ state: "fail", msg: errMsg(e) }); addLog(X.logsX, `${tag} 실패: ${errMsg(e)}`, "x"); }
}
async function follow(f: ExFile, jobId: string): Promise<void> {
  const tag = nameOf(f);
  const j = await waitJob(jobId, () => {}, "admExJobGet");
  tEnd(X.st[f.id] ?? {});
  if (j.status !== "done") throw new Error(j.error || j.message || "뽑기에 실패했습니다.");
  const added = Number(j.result?.added ?? 0), skipped = Number(j.result?.skipped ?? 0);
  X.sel.delete(f.id);
  X.st[f.id] = Object.assign(X.st[f.id] ?? { state: "done" }, { state: "done" as XState, msg: `${added}건 저장` });
  addLog(X.logsX, `${tag} 완료: ${added}건 저장${skipped ? ` · ${skipped}건은 중복 등으로 건너뜀` : ""} (③ 저장된 합격 사례에서 확인)`, "o");
  // '신규' = 서버가 돌려준 새 줄 번호(saved_ids). 지금 보는 분류·쪽·검색 밖의 줄도 들어가 그 분류로 옮기면 표시된다(항목 116).
  //   saved_ids 가 없는 옛 서버 응답이면 전처럼 목록 차이로
  const ids = j.result?.saved_ids;
  const before = new Set(X.rows.map((x) => x.id));
  if (Array.isArray(ids)) for (const id of ids) X.newIds.add(Number(id));
  await loadSaved().catch(() => {});
  if (!Array.isArray(ids)) for (const x of X.rows) if (!before.has(x.id)) X.newIds.add(x.id);
}
/** 창을 닫아 쉬고 있던 작업 이어 돌리기(이 화면을 열면 저절로) */
async function resume(f: ExFile): Promise<void> {
  X.watching.add(f.id); ticker();
  if (f.job_kind === "ex_extract") { X.st[f.id] = { state: "ext", t0: Date.now(), dur: 0 }; addLog(X.logsX, `${nameOf(f)} 쉬고 있던 뽑기를 이어서 돌립니다`); }
  try {
    if (f.job_kind === "ex_extract") await follow(f, f.job_id!);
    else await waitJob(f.job_id!, () => {}, "admExJobGet");
  } catch (e) { if (X.st[f.id]) { tEnd(X.st[f.id]); X.st[f.id].state = "fail"; X.st[f.id].msg = errMsg(e); } addLog(X.logsX, `${nameOf(f)} 실패: ${errMsg(e)}`, "x"); }
  X.watching.delete(f.id);
  await loadFiles().catch(() => {});
}
async function extractStart(list: ExFile[]): Promise<void> {
  if (!list.length) return;
  X.xPhase = "run"; X.stopX = false; X.stoppingX = false; ticker();
  list.forEach((f) => { X.st[f.id] = { state: "wait" }; });
  addLog(X.logsX, `뽑기 시작 (2개씩, ${list.length}건)`);
  await pool(list, 2, exOne, () => X.stopX, (f) => { X.st[f.id] = { state: "skip", stopped: true, msg: "중지됨" }; addLog(X.logsX, `${nameOf(f)} 건너뜀(중지됨)`, "w"); });
  X.xPhase = "end"; X.stoppingX = false;
  await loadFiles().catch(() => {});
  addLog(X.logsX, "뽑기 단계 종료", "o");
  const st = list.map((f) => X.st[f.id]?.state), ok = st.filter((x) => x === "done").length, bad = st.filter((x) => x === "fail").length, skN = st.filter((x) => x === "skip").length;
  if (X.stopX) await notice("뽑기 중지", `뽑기를 중지했습니다. 완료 ${ok}건 · ${skN}건 중지됨 · 실패 ${bad}건\n목록은 그대로 남아 있습니다. 중지된 건은 고른 채로 남아 있으니 다시 "뽑기"를 누르면 이어서 진행합니다.`);
  else if (!bad) {
    await notice("뽑기 끝", `뽑기가 모두 끝났습니다. (${ok}건 완료)\n확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다.\n저장된 사례는 아래 ③ 저장된 합격 사례에서 확인하세요.`);
    Object.assign(X, { st: {}, logsX: [], xPhase: "idle" }); X.sel.clear();
  } else await notice("뽑기 끝", `뽑기가 끝났습니다. 완료 ${ok}건 · 실패 ${bad}건\n실패한 파일은 ② 목록에 "실패"로 남아 있습니다. 다시 골라서 뽑아 주세요.`);
  flow.redraw();
}
// ── ③ 저장된 합격 사례 ─────────────────────────────────────────────
function savedCard(wide: boolean): TemplateResult {
  const all = Object.values(X.counts).reduce((a, b) => a + b, 0);
  const text = Object.entries(X.counts).filter(([c]) => kindOf(c) === "text").reduce((a, [, n]) => a + n, 0);
  const set = (k: "cat" | "out" | "q") => (e: Event) => { X.f[k] = (e.target as HTMLSelectElement | HTMLInputElement).value; X.edit = 0; void loadSaved().catch((er) => { X.sErr = errMsg(er); flow.redraw(); }); };
  return html`<div class="card" style="margin-bottom:14px" aria-label="저장된 합격 사례"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 10px">③ 저장된 합격 사례</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select class="sel" aria-label="분류" style="width:auto;max-width:240px" .value=${X.f.cat} @change=${set("cat")}>
        ${[...CAT_TEXT, ...CAT_NAME].map((c) => html`<option value=${c} ?selected=${X.f.cat === c}>${CAT_KO[c]} (${X.sLoaded ? X.counts[c] ?? 0 : "…"})</option>`)}
        <option value="" ?selected=${!X.f.cat}>전체 보기 (${X.sLoaded ? all : "…"})</option></select>
      <select class="sel" aria-label="합격 구분 거르기" style="width:auto;max-width:200px" .value=${X.f.out} @change=${set("out")}>
        <option value="">구분 전체</option>${OUTCOMES.map((k) => html`<option value=${k} ?selected=${X.f.out === k}>${OUT_KO[k]}</option>`)}<option value="none" ?selected=${X.f.out === "none"}>기존 요약</option></select>
      <input class="sel" aria-label="내용 검색" placeholder="내용 검색" style="max-width:220px" .value=${X.f.q} @change=${set("q")}>
    </div>
    ${X.sErr && X.sLoaded ? html`<div style="margin-top:8px">${failHere(X.sErr, () => { X.sErr = ""; flow.redraw(); void loadSaved().catch((e) => { X.sErr = errMsg(e); flow.redraw(); }); }, true)}</div>` : nothing}
    ${X.clash ? html`<div class="callout al-in" role="alert" style="margin-top:8px">${X.clash}</div>` : nothing}
    <div class="note" role="status" style="margin-top:8px">${!X.sLoaded ? (X.sErr ? "" : "불러오는 중…") : html`저장된 사례 ${all}건 (문장 ${text} · 명칭 ${all - text}) · 조건에 맞는 ${X.total}건${X.total > X.rows.length ? ` (${X.rows.length}건까지 표시)` : ""}`}</div>
    <div class="tbox" style="margin-top:10px"><table class="t" style="font-size:var(--fs-m)"><thead><tr><th>분류</th><th>구분</th><th>내용</th>${wide ? html`<th>고치기</th><th>삭제</th>` : nothing}</tr></thead>
      <tbody>${X.rows.length ? X.rows.map((x) => html`<tr>
        <td class="l" style="width:140px;font-size:var(--fs-s)">${CAT_KO[x.category] ?? x.category}</td><td class="note" style="white-space:nowrap">${OUT_KO[x.outcome] ?? "기존 요약"}</td>
        <td data-wrap style="font-size:var(--fs-m)">${X.newIds.has(x.id) ? html`<b style="color:var(--ok);font-size:var(--fs-s)">신규</b> ` : nothing}${x.content}</td>
        ${wide ? html`<td style="white-space:nowrap"><button class="btn sm" @click=${() => openEx(x)}>고치기</button></td><td style="white-space:nowrap"><button class="btn sm bad" ?disabled=${ROW.busy} @click=${() => del(x)}>삭제</button></td>` : nothing}</tr>`) : !X.sLoaded ? html`<tr><td colspan=${wide ? 5 : 3}>${X.sErr ? failHere(X.sErr, () => { X.sErr = ""; X.sLoaded = false; flow.redraw(); }) : html`<span class="note">불러오는 중…</span>`}</td></tr>` : html`<tr><td colspan=${wide ? 5 : 3} class="note">없음</td></tr>`}</tbody></table></div>
    ${X.more ? html`<div style="margin-top:8px"><button class="btn sm" @click=${() => loadSaved(true).catch((e) => { X.sErr = errMsg(e); flow.redraw(); })}>150건 더 보기</button></div>` : nothing}
  </div></div>`;
}
const openEx = (x: ExRow) => openExEdit(x, X, () => loadSaved());
async function del(x: ExRow): Promise<void> {
  if (ROW.busy || !await ask("사례 삭제", "이 사례를 삭제할까요? 삭제하면 되돌릴 수 없습니다.", "삭제")) return;
  try { await ROW.run(() => flow.redraw(), async () => { await api("admExDelete", { id: x.id }); toast("삭제했습니다.", "ok"); await Promise.all([loadSaved(), loadFiles()]); }); } catch (e) { toast(errMsg(e), "bad"); }
}
// ── ④ 보관된 원본 PDF ─────────────────────────────────────────────
function filesCard(wide: boolean): TemplateResult {
  const list = X.showHidden ? X.hidden : X.files, n = X.files.length, size = X.files.reduce((a, f) => a + (f.file_size || 0), 0);
  return html`<div class="card" aria-label="보관된 원본 PDF"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 4px">④ 보관된 원본 PDF</h2>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><span class="note">보관 중 ${X.loaded ? `${n}개${n ? " · 합계 " + mb(size) : ""}` : "…"}</span>
      <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${X.showHidden} @change=${(e: Event) => { X.showHidden = (e.target as HTMLInputElement).checked; void loadFiles().catch((er) => { X.loadErr = errMsg(er); flow.redraw(); }); }}> 숨긴 파일 보기</label></div>
    <div class="tbox"><table class="t" style="font-size:var(--fs-m)"><thead><tr><th>파일명</th><th>구분</th><th>크기</th><th>올린 날</th><th>사례</th><th>파일 관리</th></tr></thead>
      <tbody>${list.length ? list.map((f) => html`<tr>
        <td class="l" data-wrap style="font-size:var(--fs-s)">${nameOf(f)}${parseNote(f)}</td><td class="note">${OUT_KO[f.outcome] ?? "-"}</td><td class="note">${mb(f.file_size || 0)}</td>
        <td class="note" style="white-space:nowrap">${ymd(f.created_at)}</td><td class="note">${f.cases}건</td>
        <td style="text-align:right;min-width:300px;white-space:normal">
          ${f.purged ? html`<span class="note">원본 삭제됨</span>` : html`<button class="btn sm" @click=${() => openPdf(f)}>생기부 보기</button>`}${wide && !f.purged && !f.shared ? html` <button class="btn sm bad" ?disabled=${ROW.busy || !!f.job_id} aria-label=${`${nameOf(f)} 완전히 삭제`} @click=${() => purgeCase(f, nameOf(f), loadFiles, "목록 줄은 [숨긴 파일 보기]에")}>완전히 삭제</button>` : nothing}
          ${!wide || f.purged ? nothing : f.status === "active" ? html`
            ${parseBad(f) ? html`<button class="btn sm" ?disabled=${!!f.job_id || !!parseOff() || ROW.busy} @click=${() => reparse(f)}>글자로 다시 바꾸기</button>` : nothing}
            ${canPick(f) ? html`<button class="btn sm" ?disabled=${X.xPhase === "run" || !!f.job_id || !!extractOff()} @click=${() => reextract(f)}>다시 뽑기</button>` : nothing}
            <button class="btn sm" @click=${() => rename(f)}>이름·학교 고치기</button>
            <button class="btn sm" ?disabled=${ROW.busy} @click=${() => hide(f, true)}>숨기기</button>` : html`<button class="btn sm" ?disabled=${ROW.busy} @click=${() => hide(f, false)}>다시 보이기</button>`}
        </td></tr>`) : html`<tr><td colspan="6" class="note">${!X.loaded ? (X.loadErr ? "파일 목록을 받지 못했습니다(위 ②의 [다시 시도])" : "불러오는 중…") : X.showHidden ? "숨긴 파일이 없습니다." : "보관 중인 파일이 없습니다."}</td></tr>`}</tbody></table></div>
    <p class="note" style="margin:8px 0 0">[숨기기]는 원본 PDF와 바꾼 글자를 삭제하지 않고 목록에서만 뺍니다. 이 파일에서 저장한 사례는 그대로 남아 계속 쓰입니다.</p>
  </div></div>`;
}
/** 원본 PDF: 서버가 10분짜리 주소를 만들면 새 창으로(창은 누르는 순간 먼저 열어 막힘을 피한다) */
async function openPdf(f: ExFile): Promise<void> {
  const w = window.open("", "_blank");
  try {
    const r = await api<{ url: string }>("admExFileUrl", { file_id: f.id });
    if (w) { w.opener = null; w.location.href = r.url; } else toast("새 창이 막혀 있습니다. 브라우저의 팝업 허용을 켜 주세요.", "bad");
  } catch (e) { w?.close(); toast(errMsg(e), "bad"); }
}
async function reextract(f: ExFile): Promise<void> {
  if (didExtract(f) && !await ask("다시 뽑기", `이 파일은 이미 뽑았습니다(저장된 사례 ${f.cases}건). 다시 뽑으면 AI 요금이 한 번 더 들고, 이미 있는 사례와 겹치는 문장은 저장하지 않습니다. 다시 뽑을까요?`, "다시 뽑기")) return;
  await extractStart([f]);
}
const ROW = busyFlag(); // 줄 단추(삭제·숨기기·다시 보이기·글자로 다시 바꾸기): 응답·목록 다시 읽기 동안 다시 누르지 못하게(?disabled=${ROW.busy})
async function reparse(f: ExFile): Promise<void> {
  try {
    const r = await ROW.run(() => flow.redraw(), async () => { const s = await api<{ job_id: string }>("admExParseStart", { file_id: f.id }); await loadFiles(); return s; });
    if (!r) return; toast("글자로 바꾸기를 다시 시작했습니다.", "ok");
    const j = await waitJob(r.job_id, () => {}, "admExJobGet");
    toast(j.status === "done" ? "글자로 바꾸기를 마쳤습니다." : j.error || j.message, j.status === "done" ? "ok" : "bad");
    await loadFiles();
  } catch (e) { toast(errMsg(e), "bad"); }
}
async function hide(f: ExFile, on: boolean): Promise<void> {
  if (ROW.busy || (on && !await ask("파일 숨기기", `${nameOf(f)} 파일을 목록에서 숨길까요? 원본 PDF와 바꾼 글자는 삭제하지 않으며, '숨긴 파일 보기'에서 다시 보이게 할 수 있습니다. 이 파일에서 저장한 사례 ${f.cases}건은 그대로 남습니다.`, "숨기기"))) return;
  try { await ROW.run(() => flow.redraw(), async () => { await api("admExFileArchive", { file_id: f.id, archived: on }); await loadFiles(); }); } catch (e) { toast(errMsg(e), "bad"); }
}
function rename(f: ExFile): void {
  const v = { person: f.display_name, school: f.school_name, outcome: f.outcome, err: "" };
  const sv = { busy: false, kept: false }; // 저장 응답을 기다리는 동안(닫거나 옮기면 '저장은 끝까지 됩니다' — leave) 저장 단추를 막음
  openDialog("이름·학교 고치기", (close, redraw) => html`<div class="db"><div class="form">
      <label class="fld"><span>합격자 이름 *</span><input aria-label="합격자 이름" .value=${v.person} @input=${(e: Event) => { v.person = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>학교</span><input aria-label="학교" placeholder="예: 가상중" .value=${v.school} @input=${(e: Event) => { v.school = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>합격 구분 *</span><select aria-label="합격 구분 고치기" .value=${v.outcome} @change=${(e: Event) => { v.outcome = (e.target as HTMLSelectElement).value; }}>
        ${OUTCOMES.map((k) => html`<option value=${k} ?selected=${v.outcome === k}>${OUT_KO[k]}</option>`)}</select></label>
    </div>${v.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${v.err}</div>` : nothing}${moreNote(sv.kept)}
    <p class="note" style="margin:8px 0 0">합격 구분을 바꾸면 이 파일에서 저장한 사례의 구분도 같이 바뀝니다.</p></div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      const more = typedMore(() => v); sv.busy = true; sv.kept = false; redraw(); try { await api("admExFileSave", { file_id: f.id, ...v }); sv.kept = more(); if (!sv.kept) close(); else { X.sv = ""; X.svMsg = ""; } toast("고쳤습니다.", "ok"); await reloadAll(); } catch (e) { v.err = errMsg(e); } finally { sv.busy = false; redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}
