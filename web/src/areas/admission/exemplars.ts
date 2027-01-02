// 입시 › 생기부 › 합격 사례 관리(관리만 — 왼쪽 목록에는 없고 주소 · 진단 결과표의 '합격자 근거' 창 · 홈 할 일의 실패한 AI 작업에서 열린다). 6-6 · 항목 169.
// 원본: 생기부분석 화면(7f88baf index.html 925~1190) viewEx — ① 추출할 파일 고르기 → ② 저장된 합격 사례 → ③ 보관된 원본 PDF.
//   원본의 '합격자 생기부 올리기' 구역은 뺐다(원장님 12-19 '합격 사례는 앞으로 안 올려요' — 최종 합격이 들어가면 그 학생 생기부가 자동으로 등록된다). 올리기 서버 동작은 남아 있으나 부르는 화면은 없다.
//   문구·순서·상태 이름은 원본을 따른다(다르게 한 곳은 52번 4-7 X).
// 서버 동작(areas/admission/exemplars.ts): admExParseStart(옛 손 올림 파일을 PDF 다시 읽기) · admExExtractStart(뽑기 → 걸러서 바로 저장) · admExJobGet(진행 확인).
//   - 원본처럼 추출한 문장은 사람이 고르지 않고 바로 저장된다. 원본 안내('저장 전에 꼭 확인')는 실제 동작에 맞게 '저장된 뒤 ②에서 확인'으로 고쳤다(X-1).
//   - 학교 이름은 서버가 읽은 글에서 찾아 넣고, 못 찾으면 원본처럼 그 자리에서 묻지 않고 ③의 [이름·학교 고치기]로 넣는다(X-3).
//   - 합격자 이름은 목록(DB 칸)에만 보인다. 저장소 파일 이름·원본 보기 주소에는 들어가지 않는다([내려받기]한 파일 이름에만 옛 사이트처럼 들어감 — exorig.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { saveState, type SaveSt } from "../../shared/ui/save_state";
import { deniedMain } from "../../shell/denied";
import { ask, busyFlag, errMsg, every, leavingPage, loopAlive, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import { type App, can } from "../../shell/app";
import { head } from "../../shell/layout";
import { addLog, elapsed, flow, fmtDur, type LogLine, logBox, notice, pool, retry, sb, stopFlow, type Timed, tEnd, waitJob, wakeStopped } from "./flow";
import { type ExRow, openExEdit } from "./exedit"; import { purgeCase } from "./purge"; import { openOrig } from "./exorig";
import { admWide, wideNote } from "./wide"; import { takeNew } from "./seen_fields";
import { sortTh } from "../../shared/ui/sort_th";
import { sortRows, type TableState } from "../../shared/ui/table";
import { type AiBlock, aiWhy, blockOf } from "./ailock";
import { CAT_KO, CAT_NAME, CAT_TEXT, exDisplayName, kindOf, OUT_KO, OUTCOMES, seenDone } from "./exwords";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";
export interface ExFile {
  id: number; outcome: string; display_name: string; school_name: string; file_size: number; parse_status: "" | "parsing" | "done" | "failed"; status: string;
  created_at: string; chars: number; by_name: string; cases: number; job_id: string | null; job_kind: string | null;
  /** 추출을 끝까지 마친 적이 있음(저장 0건이어도 AI 요금은 들었음) */
  extracted: boolean; /** 마지막으로 마친 문장 모으기(서버 함수 배포 전이면 없음) */ done_job?: string | null; /** 원본을 완전히 삭제함 · 학생 생기부 파일을 같이 씀 */ purged?: boolean; shared?: boolean;
}
/** 이미 추출한 파일(사례가 있거나 추출을 마친 적이 있음) — 다시 하려면 요금 확인 창(PR #54 검수 낮음) */
const didExtract = (f: ExFile) => f.cases > 0 || f.extracted;
/** PDF 읽는 중인데 돌고 있는 작업이 없음 = 서버가 끊겨 멈춘 것(PR #54 검수 중간) → 실패로 보고 [PDF 다시 읽기] */
const parseStuck = (f: ExFile) => f.parse_status === "parsing" && !f.job_id;
const parseBad = (f: ExFile) => f.parse_status === "failed" || parseStuck(f);
const nameOf = (f: ExFile) => exDisplayName(f.display_name, f.school_name, f.outcome);
const mb = (n: number) => (n >= 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB");
type XState = "wait" | "ext" | "done" | "fail" | "skip";
interface XSt extends Timed { state: XState; msg?: string; stopped?: boolean; /** 이미 모은 파일이라 이번에는 하지 않음 — 끝 창에서 '완료'로 세지 않는다 */ had?: boolean }
export const X = {
  files: [] as ExFile[], hidden: [] as ExFile[], showHidden: false, loaded: false, loadErr: "",
  sel: new Set<number>(), st: {} as Record<number, XSt>, logsX: [] as LogLine[], xPhase: "idle" as "idle" | "run" | "end", stopX: false, stoppingX: false, showAll: false,
  watching: new Set<number>(), f: { cat: "sci_research", out: "", q: "" }, rows: [] as ExRow[], more: false, total: 0, counts: {} as Record<string, number>, sLoaded: false, sErr: "",
  edit: 0, editCat: "", editText: "", editErr: "", newIds: new Set<number>(), sv: "" as SaveSt, svMsg: "", clash: "",
  /** AI 작업 판정(admExFiles 응답 ready — ailock.ts): parse = PDF 다시 읽기 · extract = 추출. 받기 전·옛 서버는 undefined = 잠그지 않음 */
  ready: undefined as { parse: AiBlock | null; extract: AiBlock | null } | undefined,
};
const OFF_TEXT = "AI 키가 아직 없어 PDF 읽기·문장 모으기를 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.";
const parseOff = () => blockOf(X.ready && [X.ready.parse]), extractOff = () => blockOf(X.ready && [X.ready.extract]);
/** 까닭 줄의 링크·권한을 보려고 그리는 화면의 app 을 둔다(카드 함수들이 app 을 받지 않음) */
let A: App | null = null, W = ""; // W = 이 화면을 연 작업공간. 문장 모으기가 도는 몇 분 사이 다른 작업공간으로 옮겨도 남은 파일은 연 곳으로 보낸다(틀116)
let tick: (() => void) | null = null; const busy = () => X.xPhase === "run" || X.watching.size > 0;
addEventListener("beforeunload", (e) => { if (X.xPhase === "run" && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
function ticker(): void {
  if (loopAlive(tick)) return;
  tick = every(1000, () => { if (busy()) { flow.redraw(); return true; } tick = null; return false; });
}
const getFiles = () => Promise.all([api<{ files: ExFile[]; ready?: typeof X.ready }>("admExFiles", { ws: W }), X.showHidden ? api<{ files: ExFile[] }>("admExFiles", { ws: W, archived: true }) : Promise.resolve({ files: [] as ExFile[] })]);
let filesSeq = 0; // 뒤에 부른 것이 있으면 앞 답은 버린다
async function loadFiles(): Promise<void> {
  const my = ++filesSeq, got = await getFiles();
  if (my === filesSeq) putFiles(got);
}
function putFiles([a, h]: Awaited<ReturnType<typeof getFiles>>): void {
  X.files = a.files; X.hidden = h.files; X.ready = a.ready; X.loaded = true; X.loadErr = ""; // 받았으면 앞 실패 글을 지움(#161 두 번째 확인 검수 낮음 4)
  // 창을 닫았다 다시 연 경우: 끝나지 않은 작업(PDF 읽기·추출)은 이 화면이 이어서 돌린다(진행 확인이 다음 단계를 연다)
  for (const f of X.files) if (f.job_id && !X.watching.has(f.id) && !X.st[f.id]) void resume(f);
  flow.redraw();
}
/** 저장된 사례 목록 받기 순번: 거르기·검색을 빠르게 바꾸면 앞 요청의 응답이 늦게 와 새 결과를 덮을 수 있어 가장 나중 요청의 응답만 쓴다 */
let savedSeq = 0;
const getSaved = (offset: number) => api<{ rows: ExRow[]; more: boolean; total: number; counts: Record<string, number> }>("admExList", { ws: W, category: X.f.cat, outcome: X.f.out, q: X.f.q, offset });
async function loadSaved(append = false): Promise<void> {
  const my = ++savedSeq;
  const r = await getSaved(append ? X.rows.length : 0);
  if (my !== savedSeq) return; // 뒤에 보낸 요청이 있음 → 이 응답은 옛 조건의 것(PR #80 고침 확인 검수 5절 흔들림 원인)
  X.rows = append ? [...X.rows, ...r.rows] : r.rows; X.more = r.more; X.total = r.total; X.counts = r.counts; X.sLoaded = true; X.sErr = "";
  flow.redraw();
}
const SEEN = newSeen();
/** 다른 화면에 갔다가 돌아옴: 보이던 표는 둔 채 뒤에서 새로(그사이 다른 분이 고치거나 넣은 문장 · 파일). [더 보기]로 펼친 만큼 이어 받는다 */
async function again(): Promise<void> {
  const fs = filesSeq, ss = savedSeq, n = X.rows.length, redraw = () => flow.redraw();
  void behind(getFiles, () => fs === filesSeq).then((d) => { if (d) putFiles(d); });
  const r = await behind(async () => {
    const d = await getSaved(0);
    while (d.more && d.rows.length < n) { const x = await getSaved(d.rows.length); d.rows = [...d.rows, ...x.rows]; d.more = x.more && x.rows.length > 0; }
    return d;
  }, () => ss === savedSeq);
  if (r) { X.rows = r.rows; X.more = r.more; X.total = r.total; X.counts = r.counts; redraw(); }
}
const reloadAll = () => Promise.all([loadFiles().catch((e) => { X.loadErr = errMsg(e); }), loadSaved().catch((e) => { X.sErr = errMsg(e); })]);
export function exemplarsMain(app: App): TemplateResult {
  flow.redraw = app.redraw; A = app; W = app.ws;
  wakeStopped();
  if (busy()) ticker();
  if (!can(app, "admission", "admin")) return deniedMain({ kind: "perm", msg: "‘합격생 생기부 문장’ 화면은 입시 관리 권한이 있는 분만 볼 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  const tabs = head({ title: "합격생 생기부 문장", save: saveState(X.sv, { detail: X.svMsg }) });
  if (cameBack(SEEN)) {
    if (!X.loaded) X.loadErr = "";
    if (!X.sLoaded) X.sErr = "";
    if (X.loaded && X.sLoaded && !busy()) void again(); // 문장을 모으는 중이면 끝난 뒤 스스로 받는다
  }
  if (!X.loaded && !X.loadErr) void loadFiles().catch((e) => { X.loadErr = errMsg(e); flow.redraw(); });
  if (!X.sLoaded && !X.sErr) void loadSaved().catch((e) => { X.sErr = errMsg(e); flow.redraw(); });
  // 저장된 사례를 보러 온 분은 ① 카드를 지나야 해서(찾기 시험 390 '밀어야 보임', 총괄 결정 12-17) 맨 위에 ② 로 가는 링크 한 줄. 0건이어도 둔다(0건인지 ② 까지 밀어 봐야 알던 것 — 찾기 시험 390 흠 4)
  const nSaved = X.sLoaded ? Object.values(X.counts).reduce((a, b) => a + b, 0) : 0;
  const toSaved = (e: Event) => {
    e.preventDefault();
    const card = document.querySelector<HTMLElement>("main [aria-label='저장된 문장']");
    card?.scrollIntoView({ block: "start" });
    card?.querySelector<HTMLElement>("select, input")?.focus({ preventScroll: true });
  };
  return html`${tabs}<div class="content">
    ${X.sLoaded ? html`<p class="ex-jump" style="margin:0 0 8px"><a href=${admHref(app.ws, "exemplars")} @click=${toSaved}>저장된 문장 ${nSaved}개</a></p>` : nothing}
    <p class="note" style="margin:0 0 10px">최종 합격한 학생의 생기부가 자동으로 등록됩니다. 여기서는 그 생기부에서 문장을 모으고 고칩니다. 저장된 문장은 학생 조언을 만들 때와 진단 결과표의 '합격자 근거' 창에서 예시로 쓰입니다.</p>
    ${admWide(app) ? extractCard() : wideNote("합격생 생기부 문장")}${savedCard(admWide(app))}${filesCard(admWide(app))}
  </div>`;
}
// ── ① 추출 ─────────────────────────────────────────────
const xRows = () => X.files.filter((f) => X.showAll || !didExtract(f));
const canPick = (f: ExFile) => f.parse_status === "done" && f.chars >= 200;
function extractCard(): TemplateResult {
  if (X.loadErr) return html`<div class="card" style="margin-bottom:14px"><div class="cb">${failHere(X.loadErr, () => { X.loadErr = ""; X.loaded = false; flow.redraw(); })}</div></div>`; // 까닭 + [다시 시도](#161) — 받은 적이 있어도 다시 받게 loaded 를 내림
  const run = X.xPhase === "run", rows = xRows();
  const selN = rows.filter((f) => X.sel.has(f.id)).length;
  const PS: Record<XState, [string, string, string?]> = { wait: ["wait", "대기"], ext: ["run", "진행 중", "문장 모으기"], done: ["done", "완료"], fail: ["fail", "실패"], skip: ["skip", "건너뜀"] };
  const start = async () => {
    const list = rows.filter((f) => X.sel.has(f.id)), again = list.filter(didExtract).length;
    if (!await ask("문장 모으기", `고른 ${list.length}명의 생기부에서 문장을 모읍니다.${again ? ` 이 중 ${again}명은 이미 문장을 모아 다시 모읍니다(AI 요금이 한 번 더 들고, 이미 있는 문장과 겹치는 문장은 저장하지 않습니다).` : ""} 시작할까요?`)) return;
    void extractStart(list);
  };
  return html`<div class="card" style="margin-bottom:14px" aria-label="문장 모을 파일 고르기"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 10px">① 문장 모을 파일 고르기</h2>
    ${A ? aiWhy(A, extractOff(), OFF_TEXT) : nothing}
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn sm" ?disabled=${run} @click=${() => { rows.filter(canPick).forEach((f) => X.sel.add(f.id)); flow.redraw(); }}>전체 고르기</button>
      <button class="btn sm" ?disabled=${run} @click=${() => { X.sel.clear(); flow.redraw(); }}>전체 해제</button>
      <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${X.showAll} ?disabled=${run} @change=${(e: Event) => { X.showAll = (e.target as HTMLInputElement).checked; flow.redraw(); }}> 이미 문장을 모은 파일도 보기(다시 모으기)</label>
    </div>
    <div class="tbox" style="margin-top:10px"><table class="t" style="font-size:var(--fs-m)"><thead><tr><th>고르기</th><th>파일명</th><th>구분</th><th>올린 날</th><th>상태</th><th>경과</th></tr></thead>
      <tbody>${rows.length ? rows.map((f) => {
        const s = X.st[f.id], m = s ? PS[s.state] : null;
        const stc = m ? sb(m[0], m[1], s?.state === "ext" ? m[2] : s?.msg) : f.job_id ? sb("run", "진행 중", f.job_kind === "ex_parse" ? "PDF 읽기" : "문장 모으기") : didExtract(f) ? sb("done", "완료", `문장 ${f.cases}개`) : sb("wait", "대기");
        return html`<tr><td style="width:34px"><input type="checkbox" aria-label=${`${nameOf(f)} 고르기`} .checked=${X.sel.has(f.id)} ?disabled=${run || !canPick(f) || s?.state === "ext" || !!f.job_id}
            @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) X.sel.add(f.id); else X.sel.delete(f.id); flow.redraw(); }}></td>
          <td data-wrap style="font-size:var(--fs-s);min-width:200px;overflow-wrap:anywhere">${nameOf(f)}${parseNote(f)}</td><td class="note">${OUT_KO[f.outcome] ?? "-"}</td><td class="note" style="white-space:nowrap">${ymd(f.created_at)}</td>
          <td style="white-space:nowrap">${stc}</td><td style="white-space:nowrap">${fmtDur(elapsed(s))}</td></tr>`;
      }) : !X.loaded ? html`<tr><td colspan="6" class="note" style="padding:14px">불러오는 중…</td></tr>` : html`<tr><td colspan="6" class="note" style="padding:14px">문장을 모을 파일이 없습니다. 최종 합격이 들어가면 그 학생의 생기부가 여기에 등록됩니다.</td></tr>`}</tbody></table></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
      <button class="btn" ?disabled=${!selN || run || !!extractOff()} @click=${start}>고른 ${selN}명 문장 모으기</button>
      ${run ? html`<button class="btn" ?disabled=${X.stoppingX} @click=${() => stopFlow("문장 모으기", xInfo(), () => { X.stopX = true; X.stoppingX = true; }, X.logsX)}>${X.stoppingX ? "중지 중…" : "중지"}</button>` : nothing}
      <span class="note">한 건에 몇 분 걸리며 2개씩 진행됩니다. 문장 모으기가 끝나면 고르는 단계 없이 바로 ② 저장된 문장에 저장됩니다(이미 있는 문장과 겹치는 문장은 건너뜀).</span></div>
    <div class="callout al-in" role="note" style="margin-top:10px">모은 문장은 <b>사람이 고르지 않고 바로 저장</b>됩니다. 날짜 표기는 지우고, 학교 이름·날짜가 남은 문장과 생기부에 그대로 없는 문장은 빼고 저장하지만 학생 이름 등이 남을 수 있습니다. <b>저장된 뒤 ②에서 꼭 확인</b>하고, 맞지 않는 문장은 고치거나 삭제해 주세요.</div>
    ${logBox(X.logsX, "문장 모으기 기록", "문장 모으기 기록")}
  </div></div>`;
}
const parseNote = (f: ExFile) => (f.purged ? nothing : parseStuck(f) ? html`<br><span class="note" style="color:var(--bad)">PDF 읽기가 중간에 멈췄습니다 — ③에서 [다시 읽기]</span>`
  : f.parse_status === "parsing" ? html`<br><span class="note" style="color:var(--warn)">PDF 읽는 중…</span>`
  : f.parse_status === "failed" ? html`<br><span class="note" style="color:var(--bad)">PDF 읽기 실패 — ③에서 [다시 읽기]</span>`
  : f.parse_status === "done" && f.chars < 200 ? html`<br><span class="note" style="color:var(--bad)">읽은 글이 너무 짧음(200자 미만)</span>` : nothing);
function xInfo() {
  const n = (id: string) => nameOf(X.files.find((f) => f.id === Number(id)) ?? { display_name: id, school_name: "", outcome: "" } as ExFile);
  const e = Object.entries(X.st);
  return { run: e.filter(([, x]) => x.state === "ext").map(([id]) => n(id)), wait: e.filter(([, x]) => x.state === "wait").length, done: e.filter(([, x]) => x.state === "done").length };
}
async function exOne(f: ExFile): Promise<void> {
  const tag = nameOf(f), S = (o: Partial<XSt>) => { X.st[f.id] = Object.assign(X.st[f.id] ?? { state: "wait" }, o); flow.redraw(); };
  S({ state: "ext", msg: "", t0: Date.now(), dur: 0, stopped: false });
  try {
    addLog(X.logsX, `${tag} 문장 모으기 시작 (몇 분 걸릴 수 있습니다)`);
    let r: { job_id: string; running?: boolean };
    try { r = await retry(() => api<{ job_id: string; running?: boolean }>("admExExtractStart", { ws: W, file_id: f.id, ...(didExtract(f) ? { redo: true, seen_done: seenDone(f) } : {}) }), tag + " 문장 모으기", X.logsX); } catch (e) {
      if (!(e instanceof ApiError && e.code === "already_extracted")) throw e;
      tEnd(X.st[f.id]!); X.sel.delete(f.id); S({ state: "done", msg: "이미 모음", had: true }); addLog(X.logsX, `${tag} 이미 문장을 모은 파일이라 다시 하지 않았습니다`, "w");
      return;
    }
    if (r.running) addLog(X.logsX, `${tag} 이미 다른 화면에서 문장 모으기 중 → 그 작업을 이어서 지켜봅니다`, "w");
    await follow(f, r.job_id);
  } catch (e) { tEnd(X.st[f.id]!); S({ state: "fail", msg: errMsg(e) }); addLog(X.logsX, `${tag} 실패: ${errMsg(e)}`, "x"); }
}
async function follow(f: ExFile, jobId: string): Promise<void> {
  const tag = nameOf(f);
  const j = await waitJob(jobId, () => {}, "admExJobGet", W);
  tEnd(X.st[f.id] ?? {});
  if (j.status !== "done") throw new Error(j.error || j.message || "문장 모으기에 실패했습니다.");
  const added = Number(j.result?.added ?? 0), skipped = Number(j.result?.skipped ?? 0);
  X.sel.delete(f.id);
  X.st[f.id] = Object.assign(X.st[f.id] ?? { state: "done" }, { state: "done" as XState, msg: `${added}건 저장` });
  addLog(X.logsX, `${tag} 완료: ${added}건 저장${skipped ? ` · ${skipped}건은 중복 등으로 건너뜀` : ""} (② 저장된 문장에서 확인)`, "o");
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
  if (f.job_kind === "ex_extract") { X.st[f.id] = { state: "ext", t0: Date.now(), dur: 0 }; addLog(X.logsX, `${nameOf(f)} 쉬고 있던 문장 모으기를 이어서 돌립니다`); }
  try {
    if (f.job_kind === "ex_extract") await follow(f, f.job_id!);
    else await waitJob(f.job_id!, () => {}, "admExJobGet", W);
  } catch (e) { if (X.st[f.id]) { tEnd(X.st[f.id]); X.st[f.id].state = "fail"; X.st[f.id].msg = errMsg(e); } addLog(X.logsX, `${nameOf(f)} 실패: ${errMsg(e)}`, "x"); }
  X.watching.delete(f.id);
  await loadFiles().catch(() => {});
}
async function extractStart(list: ExFile[]): Promise<void> {
  if (!list.length) return;
  X.xPhase = "run"; X.stopX = false; X.stoppingX = false; ticker();
  list.forEach((f) => { X.st[f.id] = { state: "wait" }; });
  addLog(X.logsX, `문장 모으기 시작 (2개씩, ${list.length}건)`);
  await pool(list, 2, exOne, () => X.stopX, (f) => { X.st[f.id] = { state: "skip", stopped: true, msg: "중지됨" }; addLog(X.logsX, `${nameOf(f)} 건너뜀(중지됨)`, "w"); });
  X.xPhase = "end"; X.stoppingX = false;
  await Promise.all([loadFiles().catch(() => {}), loadSaved().catch(() => {})]); // 다른 분이 먼저 모은 문장도 끝 창이 가리키는 ②에 보이게
  addLog(X.logsX, "문장 모으기 단계 종료", "o");
  const had = list.filter((f) => X.st[f.id]?.had).length, also = had ? ` · ${had}건은 이미 문장을 모은 파일이라 다시 하지 않음` : "";
  const st = list.map((f) => X.st[f.id]?.state), ok = st.filter((x) => x === "done").length - had, bad = st.filter((x) => x === "fail").length, skN = st.filter((x) => x === "skip").length;
  if (X.stopX) await notice("문장 모으기 중지", `문장 모으기를 중지했습니다. 완료 ${ok}건 · ${skN}건 중지됨 · 실패 ${bad}건${also}\n목록은 그대로 남아 있습니다. 중지된 건은 고른 채로 남아 있으니 다시 "문장 모으기"를 누르면 이어서 진행합니다.`);
  else if (!bad) {
    await notice("문장 모으기 끝", `문장 모으기가 모두 끝났습니다. (${ok}건 완료${also})\n확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다.\n저장된 문장은 아래 ② 저장된 문장에서 확인하세요.`);
    Object.assign(X, { st: {}, logsX: [], xPhase: "idle" }); X.sel.clear();
  } else await notice("문장 모으기 끝", `문장 모으기가 끝났습니다. 완료 ${ok}건 · 실패 ${bad}건${also}\n실패한 파일은 ① 목록에 "실패"로 남아 있습니다. 다시 골라서 모아 주세요.`);
  flow.redraw();
}
// ── ② 저장된 합격 사례 ─────────────────────────────────────────────
function savedCard(wide: boolean): TemplateResult {
  const all = Object.values(X.counts).reduce((a, b) => a + b, 0);
  const text = Object.entries(X.counts).filter(([c]) => kindOf(c) === "text").reduce((a, [, n]) => a + n, 0);
  const set = (k: "cat" | "out" | "q") => (e: Event) => { X.f[k] = (e.target as HTMLSelectElement | HTMLInputElement).value; X.edit = 0; void loadSaved().catch((er) => { X.sErr = errMsg(er); flow.redraw(); }); };
  return html`<div class="card" style="margin-bottom:14px" aria-label="저장된 문장"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 10px">② 저장된 문장</h2>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select class="sel" aria-label="분류" style="width:auto;max-width:240px" .value=${X.f.cat} @change=${set("cat")}>
        ${[...CAT_TEXT, ...CAT_NAME].map((c) => html`<option value=${c} ?selected=${X.f.cat === c}>${CAT_KO[c]} (${X.sLoaded ? X.counts[c] ?? 0 : "…"})</option>`)}
        <option value="" ?selected=${!X.f.cat}>전체 보기 (${X.sLoaded ? all : "…"})</option></select>
      <select class="sel" aria-label="합격 구분 거르기" style="width:auto;max-width:200px" .value=${X.f.out} @change=${set("out")}>
        <option value="">구분 전체</option>${OUTCOMES.map((k) => html`<option value=${k} ?selected=${X.f.out === k}>${OUT_KO[k]}</option>`)}<option value="none" ?selected=${X.f.out === "none"}>구분 없음</option></select>
      <input class="sel" aria-label="내용 검색" placeholder="내용 검색" style="max-width:220px" .value=${X.f.q} @change=${set("q")}>
    </div>
    ${X.sErr && X.sLoaded ? html`<div style="margin-top:8px">${failHere(X.sErr, () => { X.sErr = ""; flow.redraw(); void loadSaved().catch((e) => { X.sErr = errMsg(e); flow.redraw(); }); }, true)}</div>` : nothing}
    ${X.clash ? html`<div class="callout al-in" role="alert" style="margin-top:8px">${X.clash}</div>` : nothing}
    <div class="note" role="status" style="margin-top:8px">${!X.sLoaded ? (X.sErr ? "" : "불러오는 중…") : html`저장된 문장 ${all}개 (문장 ${text} · 활동 이름 ${all - text}) · 조건에 맞는 ${X.total}개${X.total > X.rows.length ? ` (${X.rows.length}개까지 표시)` : ""}`}</div>
    <div class="tbox" style="margin-top:10px"><table class="t" style="font-size:var(--fs-m)"><thead><tr><th>분류</th><th>구분</th><th>내용</th>${wide ? html`<th>고치기</th><th>삭제</th>` : nothing}</tr></thead>
      <tbody>${X.rows.length ? X.rows.map((x) => html`<tr>
        <td class="l" style="width:140px;font-size:var(--fs-s)">${CAT_KO[x.category] ?? x.category}</td><td class="note" style="white-space:nowrap">${OUT_KO[x.outcome] ?? "구분 없음"}</td>
        <td data-wrap style="font-size:var(--fs-m)">${X.newIds.has(x.id) ? html`<b style="color:var(--ok);font-size:var(--fs-s)">방금 넣음</b> ` : nothing}${x.content}</td>
        ${wide ? html`<td style="white-space:nowrap"><button class="btn sm" @click=${() => openEx(x)}>고치기</button></td><td style="white-space:nowrap"><button class="btn sm bad" ?disabled=${ROW.busy} @click=${() => del(x)}>삭제</button></td>` : nothing}</tr>`) : !X.sLoaded ? html`<tr><td colspan=${wide ? 5 : 3}>${X.sErr ? failHere(X.sErr, () => { X.sErr = ""; X.sLoaded = false; flow.redraw(); }) : html`<span class="note">불러오는 중…</span>`}</td></tr>` : html`<tr><td colspan=${wide ? 5 : 3} class="note">없음</td></tr>`}</tbody></table></div>
    ${X.more ? html`<div style="margin-top:8px"><button class="btn sm" @click=${() => loadSaved(true).catch((e) => { X.sErr = errMsg(e); flow.redraw(); })}>150건 더 보기</button></div>` : nothing}
  </div></div>`;
}
const openEx = (x: ExRow) => openExEdit(x, X, () => loadSaved());
async function del(x: ExRow): Promise<void> {
  if (ROW.busy || !await ask("문장 삭제", "이 문장을 삭제할까요? 삭제하면 되돌릴 수 없습니다.", "삭제")) return;
  try { await ROW.run(() => flow.redraw(), async () => { await api("admExDelete", { ws: W, id: x.id, ver: x.ver }); toast("삭제했습니다.", "ok"); await Promise.all([loadSaved(), loadFiles()]); }); } catch (e) { toast(errMsg(e), "bad"); if (e instanceof ApiError && [404, 409].includes(e.status)) await reloadAll(); } // 이미 삭제된 문장이면 줄이 남지 않게 · 그사이 고쳐진 문장이면 새 글이 보이게
}
// ── ③ 보관된 원본 PDF ─────────────────────────────────────────────
const FS: TableState = { sort: "", desc: false };
function filesCard(wide: boolean): TemplateResult {
  const th = sortTh(FS, () => flow.redraw()), list = sortRows(X.showHidden ? X.hidden : X.files, [{ key: "n", label: "", value: (f) => nameOf(f) }, { key: "o", label: "", value: (f) => OUT_KO[f.outcome] ?? null },
    { key: "z", label: "", value: (f) => f.file_size || 0 }, { key: "at", label: "", value: (f) => f.created_at }, { key: "c", label: "", value: (f) => f.cases }], FS), n = X.files.length, size = X.files.reduce((a, f) => a + (f.file_size || 0), 0);
  // 단추마다 제 칸(요구 63 · 30). 다시 뽑기(PDF 읽기를 마친 파일)와 다시 바꾸기(실패한 파일)는 한 파일에 같이 뜨지 않아 한 칸을 같이 쓴다
  const act = wide && !X.showHidden, NO = html`<span class="note">-</span>`;
  return html`<div class="card" aria-label="보관된 원본 PDF"><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 4px">③ 보관된 원본 PDF</h2>
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:8px"><span class="note">보관 중 ${X.loaded ? `${n}개${n ? " · 합계 " + mb(size) : ""}` : "…"}</span>
      <label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${X.showHidden} @change=${(e: Event) => { X.showHidden = (e.target as HTMLInputElement).checked; void loadFiles().catch((er) => { X.loadErr = errMsg(er); flow.redraw(); }); }}> 숨긴 파일 보기</label></div>
    ${A && wide && X.files.some(parseBad) ? aiWhy(A, parseOff(), OFF_TEXT) : nothing}
    <div class="tbox"><table class="t many mat-t ex-files" style="font-size:var(--fs-m)"><thead><tr>${th("n", "파일명")}${th("o", "구분")}${th("z", "크기")}${th("at", "올린 날")}${th("c", "문장")}<th>생기부<br>보기</th>
        ${act ? html`<th>다시 모으기 ·<br>다시 읽기</th><th>이름·학교<br>고치기</th>` : nothing}${wide ? html`<th>${X.showHidden ? "다시 보이기" : "숨기기"}</th><th>완전히 삭제</th>` : nothing}</tr></thead>
      <tbody>${list.length ? list.map((f) => html`<tr>
        <td class="l" data-wrap style="font-size:var(--fs-s);min-width:150px;overflow-wrap:anywhere">${nameOf(f)}${parseNote(f)}</td><td class="note">${OUT_KO[f.outcome] ?? "-"}</td><td class="note">${mb(f.file_size || 0)}</td>
        <td class="note" style="white-space:nowrap">${ymd(f.created_at)}</td><td class="note">${f.cases}개</td>
        <td class="fit">${f.purged ? html`<span class="note">원본 삭제됨</span>` : html`<button class="btn sm" aria-label=${`${nameOf(f)} 생기부 보기`} @click=${() => void openOrig(f, null)}>보기</button>`}</td>
        ${act ? html`<td class="fit">${!f.purged && canPick(f) ? html`<button class="btn sm" aria-label=${`${nameOf(f)} 다시 모으기`} ?disabled=${X.xPhase === "run" || !!f.job_id || !!extractOff()} @click=${() => reextract(f)}>다시 모으기</button>`
          : !f.purged && parseBad(f) ? html`<button class="btn sm" aria-label=${`${nameOf(f)} PDF 다시 읽기`} ?disabled=${!!f.job_id || !!parseOff() || ROW.busy} @click=${() => reparse(f)}>다시 읽기</button>` : NO}</td>
          <td class="fit">${f.purged ? NO : html`<button class="btn sm" aria-label=${`${nameOf(f)} 이름·학교 고치기`} @click=${() => rename(f)}>고치기</button>`}</td>` : nothing}
        ${wide ? html`<td class="fit">${f.purged ? NO : html`<button class="btn sm" aria-label=${`${nameOf(f)} ${f.status === "active" ? "숨기기" : "다시 보이기"}`} ?disabled=${ROW.busy} @click=${() => hide(f, f.status === "active")}>${f.status === "active" ? "숨기기" : "다시 보이기"}</button>`}</td>
          <td class="fit">${f.purged || f.shared ? NO : html`<button class="btn sm bad" ?disabled=${ROW.busy || !!f.job_id} aria-label=${`${nameOf(f)} 완전히 삭제`} @click=${() => purgeCase(f, nameOf(f), loadFiles, "목록 줄은 [숨긴 파일 보기]에")}>완전히 삭제</button>`}</td>` : nothing}</tr>`) : html`<tr><td colspan=${6 + (act ? 2 : 0) + (wide ? 2 : 0)} class="note">${!X.loaded ? (X.loadErr ? "파일 목록을 받지 못했습니다(위 ①의 [다시 시도])" : "불러오는 중…") : X.showHidden ? "숨긴 파일이 없습니다." : "보관 중인 파일이 없습니다."}</td></tr>`}</tbody></table></div>
    <p class="note" style="margin:8px 0 0">[숨기기]는 원본 PDF와 읽은 글을 삭제하지 않고 목록에서만 뺍니다. 이 파일에서 저장한 문장은 그대로 남아 계속 쓰입니다.</p>
  </div></div>`;
}
async function reextract(f: ExFile): Promise<void> {
  if (didExtract(f) && !await ask("다시 모으기", `이 파일은 이미 문장을 모았습니다(저장된 문장 ${f.cases}개). 다시 모으면 AI 요금이 한 번 더 들고, 이미 있는 문장과 겹치는 문장은 저장하지 않습니다. 다시 모을까요?`, "다시 모으기")) return;
  await extractStart([f]);
}
const ROW = busyFlag(); // 줄 단추(삭제·숨기기·다시 보이기·PDF 다시 읽기): 응답·목록 다시 읽기 동안 다시 누르지 못하게(?disabled=${ROW.busy})
async function reparse(f: ExFile): Promise<void> {
  try {
    const r = await ROW.run(() => flow.redraw(), async () => { const s = await api<{ job_id: string }>("admExParseStart", { ws: W, file_id: f.id }); await loadFiles(); return s; });
    if (!r) return; toast("PDF 읽기를 다시 시작했습니다.", "ok");
    const j = await waitJob(r.job_id, () => {}, "admExJobGet", W);
    toast(j.status === "done" ? "PDF 읽기를 마쳤습니다." : j.error || j.message, j.status === "done" ? "ok" : "bad");
    await loadFiles();
  } catch (e) { toast(errMsg(e), "bad"); if (e instanceof ApiError && e.status === 409) await reloadAll(); } // 이미 읽은 파일이면 [다시 읽기]가 남지 않게
}
async function hide(f: ExFile, on: boolean): Promise<void> {
  if (ROW.busy || (on && !await ask("파일 숨기기", `${nameOf(f)} 파일을 목록에서 숨길까요? 원본 PDF와 읽은 글은 삭제하지 않으며, '숨긴 파일 보기'에서 다시 보이게 할 수 있습니다. 이 파일에서 저장한 문장 ${f.cases}개는 그대로 남습니다.`, "숨기기"))) return;
  try { await ROW.run(() => flow.redraw(), async () => { await api("admExFileArchive", { ws: W, file_id: f.id, archived: on }); await loadFiles(); }); } catch (e) { toast(errMsg(e), "bad"); }
}
function rename(f: ExFile): void {
  const v = { person: f.display_name, school: f.school_name, outcome: f.outcome, err: "" }, base = { person: v.person, school: v.school, outcome: v.outcome }; // base = 창을 연 때의 값
  const sv = { busy: false, kept: false }; // 저장 응답을 기다리는 동안(닫거나 옮기면 '저장은 끝까지 됩니다' — leave) 저장 단추를 막음
  openDialog("이름·학교 고치기", (close, redraw) => html`<div class="db"><div class="form">
      <label class="fld"><span>합격자 이름 *</span><input aria-label="합격자 이름" data-max="200" .value=${v.person} @input=${(e: Event) => { v.person = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>학교</span><input aria-label="학교" data-max="40" placeholder="예: 가상중" .value=${v.school} @input=${(e: Event) => { v.school = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>합격 구분 *</span><select aria-label="합격 구분 고치기" .value=${v.outcome} @change=${(e: Event) => { v.outcome = (e.target as HTMLSelectElement).value; }}>
        ${OUTCOMES.map((k) => html`<option value=${k} ?selected=${v.outcome === k}>${OUT_KO[k]}</option>`)}</select></label>
    </div>${v.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${v.err}</div>` : nothing}${moreNote(sv.kept)}
    <p class="note" style="margin:8px 0 0">합격 구분을 바꾸면 이 파일에서 저장한 문장의 구분도 같이 바뀝니다.</p></div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      const more = typedMore(() => v); sv.busy = true; sv.kept = false; redraw(); try {
        const r = await api<typeof base>("admExFileSave", { ws: W, file_id: f.id, person: v.person, school: v.school, outcome: v.outcome, seen: base });
        Object.assign(f, { display_name: r.person, school_name: r.school, outcome: r.outcome }); // 목록이 새로 오기 전에 바로 다시 열어도 방금 저장한 값으로(119번과 같은 꼴)
        Object.assign(base, { person: r.person, school: r.school, outcome: r.outcome }); sv.kept = more(); v.err = ""; if (!sv.kept) close(); else { X.sv = ""; X.svMsg = ""; } toast("고쳤습니다.", "ok"); await reloadAll();
      } catch (e) {
        v.err = errMsg(e);
        if (e instanceof ApiError && e.code === "conflict") { await reloadAll(); const x = [...X.files, ...X.hidden].find((y) => y.id === f.id); v.err += ` ${takeNew(v, base, x && { person: x.display_name, school: x.school_name, outcome: x.outcome }, { person: "합격자 이름", school: "학교", outcome: "합격 구분" }, (k, t) => k === "outcome" ? OUT_KO[t] ?? t : t)}`; }
      } finally { sv.busy = false; redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}
