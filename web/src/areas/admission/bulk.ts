// 입시 › 생기부 일괄 올리기·진단(여러 학생, 한 화면: ① 올리기 아래에 ② 진단). 6-5.
// 원본: 생기부분석(7f88baf index.html 665~923) viewBulkHub·viewBulk·viewDiag — 문구·순서·상태 이름은 원본을 따른다(다르게 한 곳은 52번 4-6).
// 학생마다 한 명 화면(6-3)과 같은 서버 동작을 부른다(admUploadUrl → 저장소 → admRecordAdd · admDiagStart · admJobGet).
//   - 두 명씩 차례로(원본 bulkPool 2). 한 명이 실패해도 나머지는 계속한다. 실패·중지된 것은 목록에 남아 다시 할 수 있다.
//   - 서버 작업은 한 번 실행에 한 단계(52번 4-4 D-8): 이 화면의 진행 확인(3초마다)이 다음 단계를 연다.
//     창을 닫으면 올리던 파일은 끊기고, 서버 작업은 지금 단계에서 쉰다. 이 화면(② 진단 목록)이나 그 학생 화면을 다시 열면 이어진다.
//   - 이름·학교 확인(원본 '확인 필요')은 서버가 바꾼 글자 앞부분과 비교해 '있음/없음'만 알려 준다(admRecordCheck — 글자는 화면에 오지 않음).
// 권한: ① 올리기 = 입력(한 명 올리기와 같음, 52번 4-4 D-2) · ② 진단 = 관리. 원본은 둘 다 관리자.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError, putFile } from "../../shared/core/api";
import { href } from "../../shared/core/route";
import { filePick } from "../../shared/ui/file_pick";
import { ask, errMsg, every, hm, leavingPage, loopAlive, openDialog, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { head } from "../../shell/layout";
import { type Job, label, type ListResp, type Row, sch, type Stage, STAGE_KO, TERM_UP } from "./state";
import { areaTabs } from "./tabs";

const MAX = 18 * 1024 * 1024;
const RANK: Record<string, number> = { A: 1, B: 2, C: 3 };
const nm = (s: string) => String(s || "").replace(/\s+/g, "");
/** 기다리기(공용 every 한 번). 로그인 만료 등으로 공용 주기 작업이 모두 멈추면(stopLoops) 다음 그리기 때 풀어 준다 — 일괄 작업이 '진행 중'에 묶이지 않게 */
const SLEEPS = new Map<() => void, () => void>();
const sleep = (ms: number) => new Promise<void>((r) => {
  const stop = every(ms, () => { SLEEPS.delete(stop); r(); return false; });
  SLEEPS.set(stop, r);
});
function wakeStopped(): void { for (const [stop, r] of [...SLEEPS]) if (!loopAlive(stop)) { SLEEPS.delete(stop); r(); } }
const fmtDur = (s: number) => (s > 0 ? (s >= 60 ? Math.floor(s / 60) + "분 " + (s % 60) + "초" : s + "초") : "");
interface Timed { t0?: number; dur?: number }
const elapsed = (o: Timed | undefined) => (o && o.t0 ? (o.dur || Math.round((Date.now() - o.t0) / 1000)) : 0);
const tEnd = (o: Timed) => { if (o.t0 && !o.dur) o.dur = Math.max(1, Math.round((Date.now() - o.t0) / 1000)); };
type LogLine = { t: string; msg: string; kind: "" | "o" | "x" | "w" };
const now = () => hm(new Date());

/** 상태 표시(원본 sb·BM): 종류 → [모양, 글자, 단계] */
const CHIP: Record<string, string> = { wait: "chip", run: "chip info", done: "chip ok", fail: "chip bad", warn: "chip warn", skip: "chip" };
const sb = (k: string, lab: string, step?: string) => html`<span class=${CHIP[k]}>${lab}</span>${step ? html` <span class="note">${step}</span>` : nothing}`;

// ── ① 올리기 ─────────────────────────────────────────────
type UpState = "wait" | "upl" | "par" | "done" | "fail" | "mis" | "skip";
interface UpItem extends Timed { file: File; sid: string; hint: string; state: UpState; msg: string; path?: string; rfId?: number; stopped?: boolean }
/** name = 등록 이름(파일명과 비교), shown = 화면 이름(동명이인 번호 포함) */
interface Stu { id: string; name: string; shown: string; school: string; center: string; last: string }
export const B = {
  stage: "" as Stage | "", items: [] as UpItem[], logs: [] as LogLine[], students: [] as Stu[], phase: "idle" as "idle" | "ready" | "run" | "end",
  redo: false, stop: false, err: "", loadErr: "", loaded: false, stopping: false,
};
// ── ② 진단 ─────────────────────────────────────────────
interface Pend { record_file_id: number; student_id: string; name: string; name_no: number; school_name: string; stage: Stage; file_name: string; uploaded_at: string; job_id: string | null; job_status: string | null; job_kind: string | null }
type DgState = "wait" | "run" | "done" | "fail" | "skip";
interface DgSt extends Timed { state: DgState; step?: string; msg?: string; did?: number; stopped?: boolean }
export const G = {
  items: [] as Pend[], logs: [] as LogLine[], phase: "idle" as "idle" | "run" | "end", sel: new Set<number>(), st: {} as Record<number, DgSt>,
  stage: "", stop: false, loaded: false, err: "", stopping: false, watching: new Set<number>(),
};

let redraw: () => void = () => {};
let tick: (() => void) | null = null;
/** 진행 중에는 창 닫기 경고(원본 workSync). 올리던 파일은 끊기고, 서버 작업은 지금 단계에서 쉰다 */
addEventListener("beforeunload", (e) => { if ((B.phase === "run" || G.phase === "run" || G.watching.size) && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
function ticker(): void {
  if (loopAlive(tick)) return;
  tick = every(1000, () => { if (B.phase === "run" || G.phase === "run" || G.watching.size) { redraw(); return true; } tick = null; return false; });
}
function addLog(to: LogLine[], msg: string, kind: LogLine["kind"] = ""): void { to.push({ t: now(), msg, kind }); redraw(); }

/** 네트워크·서버 오류만 두 번 더(8초 뒤, 원본 bulkRetry). 쉬운 말로 막힌 것(권한·이미 진행 중 등)은 바로 실패 */
async function retry<T>(fn: () => Promise<T>, what: string, logs: LogLine[]): Promise<T> {
  for (let k = 0; ; k++) {
    try { return await fn(); } catch (e) {
      const soft = e instanceof ApiError && (e.status === 0 || e.status >= 500);
      if (!soft || k >= 2) throw e;
      addLog(logs, `${what} 재시도 ${k + 1}/2: ${errMsg(e)}`, "w"); await sleep(8000);
    }
  }
}
/** 작업이 끝날 때까지 3초마다 진행 확인(이 물음이 다음 단계를 연다). 진행 중 단계 글자를 onStep 으로 알린다 */
async function waitJob(id: string, onStep: (j: Job) => void): Promise<Job> {
  let bad = 0;
  for (;;) {
    let j: Job;
    try { j = (await api<{ job: Job }>("admJobGet", { job_id: id })).job; bad = 0; } catch (e) {
      if (++bad >= 4 || !(e instanceof ApiError && (e.status === 0 || e.status >= 500))) throw e;
      await sleep(3000); continue;
    }
    if (j.status === "done" || j.status === "failed" || j.status === "stopped") return j;
    onStep(j);
    await sleep(3000);
  }
}
async function pool<T>(list: T[], n: number, fn: (x: T) => Promise<void>, stopped: () => boolean, onSkip: (x: T) => void): Promise<void> {
  let k = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (k < list.length) { const it = list[k++]; if (stopped()) { onSkip(it); continue; } await fn(it); } }));
}

/** 연결할 학생 = 관리 중인 입시 등록 학생(원본 listStudents). 가장 최근 진단의 반영 학기(이미 진단됨 → 건너뜀) */
async function loadStudents(): Promise<void> {
  const d = await api<ListResp>("admList", { include_done: false });
  const seen = new Set<string>();
  B.students = d.rows.filter((r: Row) => r.track_status === "active" && !seen.has(r.student_id) && !!seen.add(r.student_id))
    .map((r) => ({ id: r.student_id, name: r.name, shown: label(r), school: r.school_name, center: centerName(r.center_id), last: r.last?.stage ?? "" }))
    .sort((a, b) => a.shown.localeCompare(b.shown, "ko"));
  B.loaded = true;
}
let centerName: (id: number | null) => string = () => "";
/** 알림 창(확인 하나, 원본 uiAlert) */
function notice(title: string, msg: string): Promise<void> {
  return new Promise((res) => { openDialog(title, (close) => html`<div class="db" style="white-space:pre-line">${msg}</div>
    <div class="df"><button class="btn pri" @click=${() => { close(); res(); }}>확인</button></div>`); });
}
async function loadPending(): Promise<void> {
  G.items = (await api<{ items: Pend[] }>("admPending")).items;
  G.loaded = true;
  // 창을 닫았다 다시 연 경우: 끝나지 않은 진단 작업은 이 화면이 이어서 돌린다(진행 확인이 다음 단계를 연다)
  for (const i of G.items) if (i.job_id && i.job_kind === "record_diag" && !G.st[i.record_file_id]) void resumeDiag(i);
}

export function bulkMain(app: App): TemplateResult {
  redraw = app.redraw;
  wakeStopped();
  if (B.phase === "run" || G.phase === "run" || G.watching.size) ticker();
  centerName = (id) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  const admin = can(app, "admission", "admin");
  if (!B.loaded && !B.loadErr) void loadStudents().catch((e) => { B.loadErr = errMsg(e); }).then(() => app.redraw());
  if (admin && !G.loaded && !G.err) void loadPending().catch((e) => { G.err = errMsg(e); }).then(() => app.redraw());
  return html`${head({ crumb: "입시", title: "생기부 일괄 업로드·진단", tabs: areaTabs(app), tab: "bulk" })}
    <div class="content">
      <p class="note" style="margin:0 0 10px">등록된 학생의 생기부 PDF를 여러 개 한꺼번에 올립니다(① 업로드는 PDF 텍스트 변환까지만). ${admin
        ? "진단은 같은 화면 아래 ② 에서 학생을 골라 실행합니다." : "진단은 관리 권한이 있는 선생님이 합니다."}</p>
      <h2 style="font-size:17px;margin:4px 0 8px">① 생기부 업로드</h2>
      ${upCard(app)}
      ${admin ? html`<h2 id="diagTop" style="font-size:17px;margin:26px 0 8px">② 업로드한 생기부 진단</h2>${diagCard(app)}` : nothing}
    </div>`;
}

const logBox = (logs: LogLine[], name: string) => html`<h3 style="margin:18px 0 6px;font-size:15px">진행 로그</h3>
  <div role="log" aria-label=${name} style="background:var(--bg);border:1px solid var(--line);color:var(--ink2);border-radius:10px;padding:10px 14px;height:170px;overflow:auto;font-size:13px;line-height:1.8">
    ${logs.length ? logs.map((l) => html`<div style=${l.kind === "o" ? "color:var(--ok)" : l.kind === "x" ? "color:var(--bad);font-weight:600" : l.kind === "w" ? "color:var(--warn)" : ""}>${l.t} ${l.msg}</div>`)
      : html`<div class="note">아직 진행 내용이 없습니다.</div>`}</div>`;

// ── ① 올리기 화면 ─────────────────────────────────────────────
function stu(id: string): Stu | undefined { return B.students.find((s) => s.id === id); }
const doneAlready = (it: UpItem) => { const s = stu(it.sid); return !!s?.last && (RANK[s.last] ?? 0) >= (RANK[B.stage] ?? 9) && !B.redo; };
const dupOf = (it: UpItem) => !!it.sid && B.items.some((o) => o !== it && o.sid === it.sid);
function targets(): UpItem[] { return B.items.filter((it) => it.sid && !dupOf(it) && !doneAlready(it)); }

function build(files: File[]): void {
  B.err = "";
  if (!B.stage) { B.err = "먼저 어느 학기까지인지 고르세요."; redraw(); return; }
  const big = files.filter((f) => f.size > MAX);
  if (big.length) B.err = "18MB를 넘는 파일은 제외했습니다: " + big.map((f) => f.name).join(", ");
  B.phase = "ready"; B.logs = [];
  B.items = files.filter((f) => f.size <= MAX).map((file) => {
    const fn = nm(file.name);
    let c = B.students.filter((s) => fn.includes(nm(s.name)));
    const mx = Math.max(0, ...c.map((s) => nm(s.name).length));
    c = c.filter((s) => nm(s.name).length === mx);
    let hint = c.length ? "" : "파일명에서 학생 이름을 찾지 못했습니다";
    if (c.length > 1) { const n = c.filter((s) => s.school && fn.includes(nm(sch(s.school)))); hint = "동명이인이 있어 직접 고르세요"; c = n.length === 1 ? n : []; }
    return { file, sid: c.length === 1 ? c[0].id : "", hint, state: "wait" as UpState, msg: "" };
  });
  redraw();
}

function upCard(app: App): TemplateResult {
  if (B.loadErr) return html`<div class="card"><div class="empty">${B.loadErr}</div></div>`;
  if (!B.loaded) return html`<div class="card"><div class="cb">불러오는 중…</div></div>`;
  const run = B.phase === "run", ready = B.phase === "ready";
  const c = (s: UpState) => B.items.filter((i) => i.state === s).length;
  const t = targets(), dup = B.items.some(dupOf);
  const sum = ready ? `파일 ${B.items.length}개 · 업로드 대상 ${t.length}명` + (dup ? " · 같은 학생에 연결된 파일이 있어 먼저 정리해 주세요" : "")
    : `업로드 완료 ${c("done")} · 실패 ${c("fail")} · 확인 필요 ${c("mis")} · 건너뜀 ${c("skip")} · 진행 중 ${c("upl") + c("par")} / 전체 ${B.items.length}`;
  const ST: Record<UpState, [string, string, string?]> = { wait: ["wait", "대기"], upl: ["run", "진행 중", "업로드"], par: ["run", "진행 중", "PDF 변환"], done: ["done", "완료"], fail: ["fail", "실패"], mis: ["warn", "확인 필요"], skip: ["skip", "건너뜀"] };
  return html`<div class="card" aria-label="생기부 일괄 업로드"><div class="cb">
    <div class="callout al-in" role="note"><b>학기가 같은 파일끼리만 한 번에 올려 주세요.</b> 학기가 다르면 나눠서 여러 번 올립니다. 진행 중에는 이 창을 닫지 마세요.</div>
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
      <label class="fld"><span>어느 학기까지 작성된 생기부인가요? *</span>
        <select aria-label="반영 학기" ?disabled=${run} .value=${B.stage} @change=${(e: Event) => { B.stage = (e.target as HTMLSelectElement).value as Stage; redraw(); }}>
          <option value="">고르세요</option>${(["A", "B", "C"] as const).map((k) => html`<option value=${k} ?selected=${B.stage === k}>${STAGE_KO[k]} (${TERM_UP[k]})</option>`)}</select></label>
      <div class="fld"><span>생기부 PDF (여러 개 고르기)</span>
        <div>${filePick({ name: "생기부 PDF 여러 개", accept: "application/pdf,.pdf", multiple: true, disabled: run, label: "PDF 고르기", hint: "18MB까지", onFiles: build })}</div></div>
    </div>
    <label class="note" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" .checked=${B.redo} ?disabled=${run}
      @change=${(e: Event) => { B.redo = (e.target as HTMLInputElement).checked; redraw(); }}> 이미 해당 학기까지 진단된 학생도 다시 올리기</label>
    ${B.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${B.err}</div>` : nothing}
    ${B.items.length ? html`<div style="margin-top:14px;overflow:auto"><table class="t" style="font-size:14px"><thead><tr><th style="text-align:left">파일명</th><th style="text-align:left;min-width:220px">연결된 학생</th><th>상태</th><th>경과</th><th style="text-align:left">메모</th></tr></thead>
      <tbody>${B.items.map((it, i) => {
        const dp = dupOf(it), dn = !!it.sid && doneAlready(it), s = stu(it.sid);
        const note = ready ? (!it.sid ? it.hint || "학생을 고르세요" : dp ? "같은 학생에 파일이 2개 연결됨" : dn ? `이미 ${TERM_UP[s!.last as Stage]} 진단됨 → 건너뜀(아래 체크로 다시 올리기 가능)` : "") : it.msg;
        const m = ST[it.state];
        return html`<tr><td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${it.file.name}>${it.file.name}</td>
          <td><select class="sel" style="width:auto;max-width:320px" aria-label=${`${i + 1}번째 파일의 학생`} ?disabled=${!ready} .value=${it.sid} @change=${(e: Event) => { it.sid = (e.target as HTMLSelectElement).value; redraw(); }}>
            <option value="">— 고르지 않음(건너뜀) —</option>${B.students.map((x) => html`<option value=${x.id} ?selected=${x.id === it.sid}>${x.shown} (${sch(x.school) || "학교 없음"}·${x.center})</option>`)}</select></td>
          <td style="white-space:nowrap">${ready ? nothing : sb(m[0], m[1], m[2])}</td><td style="white-space:nowrap">${ready ? "" : fmtDur(elapsed(it))}</td>
          <td style=${`font-size:13px;color:${dp ? "var(--bad)" : "var(--mute)"}`}>${note}${it.state === "mis" ? html` <button class="btn sm" @click=${() => { it.state = "done"; it.msg = "진단 대기 → 아래 ② 진단에서 고르기"; G.loaded = false; redraw(); }}>맞음, 그대로 사용</button>` : nothing}</td></tr>`;
      })}</tbody></table></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
        <button class="btn pri" ?disabled=${!ready || !t.length || dup} @click=${async () => { if (await ask("일괄 업로드", `${STAGE_KO[B.stage as Stage]} 기준으로 ${targets().length}건을 업로드합니다. 시작할까요?`)) void upStart(app, false); }}>업로드 시작</button>
        <button class="btn" ?disabled=${B.phase !== "end" || !B.items.some((i) => i.state === "fail" || i.stopped)} @click=${() => upStart(app, true)}>실패·중지된 것 다시 업로드</button>
        ${run ? html`<button class="btn" ?disabled=${B.stopping} @click=${() => stopFlow("일괄 업로드", upInfo(), () => { B.stop = true; B.stopping = true; }, B.logs)}>${B.stopping ? "중지 중…" : "중지"}</button>` : nothing}
        <span class="note" role="status">${sum}</span></div>` : nothing}
    ${logBox(B.logs, "업로드 진행 로그")}
  </div></div>`;
}

function upInfo() {
  const n = (it: UpItem) => stu(it.sid)?.shown ?? it.file.name;
  return { run: B.items.filter((i) => i.state === "upl" || i.state === "par").map(n), wait: B.items.filter((i) => i.state === "wait").length, done: B.items.filter((i) => i.state === "done").length };
}
/** 중지(원본 stopFlow): 진행 중인 건은 끝까지 마치고, 시작 전인 건은 건너뛴다 */
async function stopFlow(what: string, a: { run: string[]; wait: number; done: number }, setFlag: () => void, logs: LogLine[]): Promise<void> {
  const names = a.run.slice(0, 6).join(", ") + (a.run.length > 6 ? " 외 " + (a.run.length - 6) + "건" : "");
  const msg = `${what}을(를) 중지할까요? 지금 진행 중: ${a.run.length}건${a.run.length ? " (" + names + ")" : ""} · 시작 전: ${a.wait}건 · 이미 끝난 건: ${a.done}건. ` +
    "진행 중인 건은 끝까지 마치고 멈추기 때문에 최대 몇 분 걸릴 수 있습니다. 시작 전인 건은 건너뛰며, 건너뛴 건은 목록에 남아 나중에 다시 골라 진행할 수 있습니다. 목록은 초기화되지 않습니다.";
  if (!await ask("중지", msg, "중지하기")) return;
  setFlag();
  addLog(logs, `중지 요청 접수 — 진행 중인 ${a.run.length}건이 끝나면 멈춥니다`);
}

async function upOne(it: UpItem): Promise<void> {
  const s0 = stu(it.sid)!, s = { ...s0, name: s0.shown };
  it.t0 = Date.now(); it.dur = 0; it.stopped = false; it.msg = "";
  try {
    if (!it.rfId) {
      it.state = "upl"; redraw();
      const r = await retry(async () => {
        if (!it.path) {
          const p = await api<{ path: string; url: string }>("admUploadUrl", { student_id: it.sid, stage: B.stage, size: it.file.size, diagnose: false });
          await putFile(p.url, it.file);
          it.path = p.path;
        }
        return await api<{ record_file_id: number; job_id: string | null; again?: boolean; has_text?: boolean }>("admRecordAdd", { student_id: it.sid, stage: B.stage, path: it.path, diagnose: false, bulk: true });
      }, s.name + " 업로드", B.logs);
      it.rfId = r.record_file_id;
      // again = 앞 등록의 응답만 끊겨 다시 보낸 경우(서버가 이미 등록된 파일·작업을 알려 줌, PR #53 검수 낮음 3)
      addLog(B.logs, r.again ? `${s.name} 이미 올라간 파일 → 이어서 진행` : `${s.name} 업로드 완료 → PDF 변환 시작`, "o");
      it.state = "par"; redraw();
      if (r.job_id) {
        const j = await waitJob(r.job_id, () => {});
        if (j.status !== "done") throw new Error(j.error || j.message || "PDF 변환에 실패했습니다.");
      } else if (!r.has_text) await parseAgain(it.rfId);
    } else {
      // 다시 하기: 파일은 이미 올렸고 글자 바꾸기가 멈춘 경우 → 바꾸기만 다시(이미 바뀌어 있으면 바로 확인)
      it.state = "par"; redraw();
      await parseAgain(it.rfId);
    }
    const ck = await api<{ ready: boolean; name_ok: boolean; school_ok: boolean }>("admRecordCheck", { record_file_id: it.rfId });
    const bad = [...(ck.name_ok ? [] : [`이름 불일치 또는 확인 불가(등록: ${s.name})`]), ...(ck.school_ok ? [] : [`학교 불일치 또는 확인 불가(등록: ${sch(s.school)})`])];
    tEnd(it);
    if (bad.length) { it.state = "mis"; it.msg = bad.join(" / "); addLog(B.logs, `${s.name} 확인 필요(파일은 보관됨): ${it.msg}`, "w"); return; }
    it.state = "done"; it.msg = "진단 대기 → 아래 ② 진단에서 고르기"; addLog(B.logs, `${s.name} 업로드·변환 완료`, "o");
  } catch (e) { it.state = "fail"; it.msg = errMsg(e); tEnd(it); addLog(B.logs, `${s.name} 실패: ${it.msg}`, "x"); }
}
/** 글자 바꾸기만 다시(이미 바뀌어 있으면 할 일 없음) */
async function parseAgain(rfId: number): Promise<void> {
  try {
    const r = await api<{ job_id: string }>("admDiagStart", { record_file_id: rfId, diagnose: false });
    const j = await waitJob(r.job_id, () => {});
    if (j.status !== "done") throw new Error(j.error || j.message || "PDF 변환에 실패했습니다.");
  } catch (e) { if (!(e instanceof ApiError && e.code === "already_text")) throw e; }
}
function upSkip(it: UpItem): void { it.state = "skip"; it.stopped = true; it.msg = "중지됨 — 시작하지 않음"; tEnd(it); addLog(B.logs, `${stu(it.sid)?.shown ?? it.file.name} 건너뜀(중지됨)`, "w"); }

async function upStart(app: App, onlyFailed: boolean): Promise<void> {
  const list = onlyFailed ? B.items.filter((i) => i.state === "fail" || i.stopped) : targets();
  if (!onlyFailed) B.items.forEach((it) => { if (!list.includes(it)) { it.state = "skip"; it.msg = it.sid ? "이미 진단됨 또는 중복" : "고르지 않음"; } });
  list.forEach((it) => { it.state = "wait"; it.msg = ""; it.dur = 0; it.t0 = undefined; });
  B.stop = false; B.stopping = false; B.phase = "run"; ticker();
  addLog(B.logs, onlyFailed ? `실패 ${list.length}건 다시 시작` : `업로드 시작 (2건씩, ${list.length}건)`);
  await pool(list, 2, upOne, () => B.stop, upSkip);
  B.phase = "end"; B.stopping = false;
  const c = (s: UpState) => B.items.filter((i) => i.state === s).length, skN = B.items.filter((i) => i.stopped).length, okN = c("done"), bad = c("fail") + c("mis");
  addLog(B.logs, `전체 종료 — 업로드 완료 ${okN} · 실패 ${c("fail")} · 확인 필요 ${c("mis")}`, bad ? "w" : "o");
  G.loaded = false; // ② 목록 새로 읽기(변환이 끝난 파일이 나타남)
  redraw();
  if (B.stop) await notice("업로드 중지", `업로드를 중지했습니다. 완료 ${okN}건 · ${skN}건 중지됨 · 실패 ${c("fail")}건 · 확인 필요 ${c("mis")}건. 목록은 그대로 남아 있습니다. "실패·중지된 것 다시 업로드"로 이어서 진행할 수 있습니다.`);
  else if (!bad) {
    await notice("업로드 끝", `업로드가 모두 끝났습니다. (${okN}건 완료) 확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다. 올린 생기부는 ${can(app, "admission", "admin") ? "아래 ② 진단에서 골라 진단하세요." : "관리 권한이 있는 선생님이 진단합니다."}`);
    Object.assign(B, { items: [], logs: [], phase: "idle", stage: "", loaded: false });
  } else await notice("업로드 끝", `업로드가 끝났습니다. 완료 ${okN}건 · 실패 ${c("fail")}건 · 확인 필요 ${c("mis")}건. 실패·확인 필요 건이 목록에 남아 있습니다. "실패·중지된 것 다시 업로드" 또는 "맞음, 그대로 사용"으로 처리해 주세요.`);
  redraw();
}

// ── ② 진단 화면 ─────────────────────────────────────────────
function rows(): Pend[] { return G.items.filter((i) => !G.stage || i.stage === G.stage); }
function diagCard(app: App): TemplateResult {
  if (G.err) return html`<div class="card"><div class="empty">${G.err}</div></div>`;
  if (!G.loaded) return html`<div class="card"><div class="cb">불러오는 중…</div></div>`;
  const list = rows(), run = G.phase === "run";
  const c = (s: DgState) => Object.values(G.st).filter((x) => x.state === s).length;
  const selN = list.filter((i) => G.sel.has(i.record_file_id)).length;
  const SST: Record<DgState, [string, string]> = { wait: ["wait", "대기"], run: ["run", "진행 중"], done: ["done", "완료"], fail: ["fail", "실패"], skip: ["skip", "건너뜀"] };
  return html`<div class="card" aria-label="업로드한 생기부 진단"><div class="cb">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn sm" ?disabled=${run} @click=${() => { list.forEach((i) => G.sel.add(i.record_file_id)); redraw(); }}>전체 선택</button>
      <button class="btn sm" ?disabled=${run} @click=${() => { G.sel.clear(); redraw(); }}>전체 해제</button>
      <select class="sel" aria-label="학기 고르기" style="width:auto" .value=${G.stage} @change=${(e: Event) => { G.stage = (e.target as HTMLSelectElement).value; redraw(); }}>
        <option value="">모든 학기</option>${(["A", "B", "C"] as const).map((k) => html`<option value=${k} ?selected=${G.stage === k}>${TERM_UP[k]}</option>`)}</select>
    </div>
    <div style="margin-top:12px;overflow:auto"><table class="t" style="font-size:14px"><thead><tr><th></th><th style="text-align:left">학생</th><th style="text-align:left">학교</th><th style="text-align:left">학기</th><th style="text-align:left">파일명</th><th style="text-align:left">올린 날</th><th>상태</th><th>경과</th><th></th></tr></thead>
      <tbody>${list.length ? list.map((i) => {
        const s = G.st[i.record_file_id], m = s ? SST[s.state] : null;
        return html`<tr><td style="width:34px"><input type="checkbox" aria-label=${`${label(i)} 고르기`} .checked=${G.sel.has(i.record_file_id)} ?disabled=${run || s?.state === "run" || s?.state === "done"}
            @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) G.sel.add(i.record_file_id); else G.sel.delete(i.record_file_id); redraw(); }}></td>
          <td style="white-space:nowrap">${label(i)}</td><td style="white-space:nowrap">${sch(i.school_name) || "-"}</td><td style="white-space:nowrap">${TERM_UP[i.stage] ?? ""}</td>
          <td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title=${i.file_name}>${i.file_name}</td><td class="note" style="white-space:nowrap">${ymd(i.uploaded_at)}</td>
          <td style="white-space:nowrap">${m ? sb(m[0], m[1], s?.state === "run" ? s.step : undefined) : sb("wait", "대기")}</td><td style="white-space:nowrap">${fmtDur(elapsed(s))}</td>
          <td style="font-size:13px;white-space:nowrap">${s?.did ? html`<a href=${href(app.ws, "admission", i.student_id, "report", String(s.did), "parent")}>결과 열기</a>` : s?.msg ?? ""}</td></tr>`;
      }) : html`<tr><td colspan="9" class="note" style="padding:16px">진단할 생기부가 없습니다. 위 ①에서 업로드·변환이 끝난 학생이 여기에 나타납니다. (이미 진단된 학생을 다시 진단하려면 학생 화면의 [다시 진단])</td></tr>`}</tbody></table></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
      <button class="btn pri" ?disabled=${!selN || run} @click=${async () => { if (await ask("일괄 진단", `선택한 ${selN}명을 진단합니다. 시작할까요?`)) void diagStart(); }}>선택한 ${selN}명 진단</button>
      <button class="btn" ?disabled=${run || !Object.values(G.st).some((x) => x.state === "fail" || x.stopped)} @click=${() => { Object.entries(G.st).forEach(([id, x]) => { if (x.state === "fail" || x.stopped) G.sel.add(Number(id)); }); void diagStart(); }}>실패·중지된 것 다시 진단</button>
      ${run ? html`<button class="btn" ?disabled=${G.stopping} @click=${() => stopFlow("일괄 진단", diagInfo(), () => { G.stop = true; G.stopping = true; }, G.logs)}>${G.stopping ? "중지 중…" : "중지"}</button>` : nothing}
      <span class="note" role="status">${G.phase === "idle" && !G.watching.size ? `표시 ${list.length}건` : `진단 완료 ${c("done")} · 실패 ${c("fail")} · 진행 중 ${c("run")}`}</span>
    </div>
    ${G.watching.size && !run ? html`<div class="callout al-in" role="status" style="margin-top:10px">창이 닫혀 쉬고 있던 진단 ${G.watching.size}건을 이어서 돌리고 있습니다.</div>` : nothing}
    ${logBox(G.logs, "진단 진행 로그")}
  </div></div>`;
}
function diagInfo() {
  const n = (id: string) => { const i = G.items.find((x) => x.record_file_id === Number(id)); return i ? label(i) : id; };
  const e = Object.entries(G.st);
  return { run: e.filter(([, x]) => x.state === "run").map(([id]) => n(id)), wait: e.filter(([, x]) => x.state === "wait").length, done: e.filter(([, x]) => x.state === "done").length };
}
const STEP_SHORT: Record<string, string> = { extract: "채점", advice: "조언 생성", parse: "PDF 변환" };
const stepOf = (j: Job) => { const plan = (j.result?.plan ?? []) as string[]; return STEP_SHORT[plan[j.step] ?? ""] ?? ""; };

async function follow(i: Pend, jobId: string): Promise<void> {
  const S = (o: Partial<DgSt>) => { G.st[i.record_file_id] = Object.assign(G.st[i.record_file_id] ?? { state: "wait" }, o); redraw(); };
  const j = await waitJob(jobId, (x) => S({ step: stepOf(x) }));
  const st = G.st[i.record_file_id]!;
  tEnd(st);
  if (j.status !== "done") throw new Error(j.error || j.message || "진단에 실패했습니다.");
  const did = Number(j.result?.diagnosis_id ?? 0);
  if (j.result?.advice && j.result.advice !== "done") addLog(G.logs, `${label(i)} ${String(j.result.advice_note ?? "조언을 만들지 못했습니다(점수는 저장됨).")}`, "w");
  G.sel.delete(i.record_file_id);
  S({ state: "done", did, step: "" });
  addLog(G.logs, `${label(i)} 완료 (${j.result?.total ?? ""}점)`, "o");
}
async function diagOne(i: Pend): Promise<void> {
  const S = (o: Partial<DgSt>) => { G.st[i.record_file_id] = Object.assign(G.st[i.record_file_id] ?? { state: "wait" }, o); redraw(); };
  try {
    S({ state: "run", step: "채점", msg: "", t0: Date.now(), dur: 0, stopped: false }); addLog(G.logs, `${label(i)} 채점 시작`);
    let r: { job_id: string; running?: boolean };
    try { r = await retry(() => api<{ job_id: string; running?: boolean }>("admDiagStart", { record_file_id: i.record_file_id, diagnose: true }), label(i) + " 채점", G.logs); } catch (e) {
      // 같은 파일 두 번 진단 막기(서버, PR #53 검수): 그사이 다른 화면에서 진단을 마친 파일은 건너뜀(다시 진단은 학생 화면에서 확인 뒤)
      if (!(e instanceof ApiError && e.code === "already_diagnosed")) throw e;
      const st = G.st[i.record_file_id]!; tEnd(st); G.sel.delete(i.record_file_id);
      S({ state: "done", step: "", msg: "이미 진단됨(다시 하지 않음)" }); addLog(G.logs, `${label(i)} 이미 진단된 파일이라 다시 하지 않았습니다(다시 진단은 학생 화면에서)`, "w");
      return;
    }
    if (r.running) addLog(G.logs, `${label(i)} 이미 다른 화면에서 진단 중 → 그 진단을 이어서 지켜봅니다`, "w");
    await follow(i, r.job_id);
  } catch (e) { const st = G.st[i.record_file_id]!; tEnd(st); S({ state: "fail", msg: errMsg(e), step: "" }); addLog(G.logs, `${label(i)} 실패: ${errMsg(e)}`, "x"); }
}
/** 창을 닫아 쉬고 있던 진단 이어 돌리기(이 화면을 열면 저절로) */
async function resumeDiag(i: Pend): Promise<void> {
  G.watching.add(i.record_file_id); ticker();
  G.st[i.record_file_id] = { state: "run", step: "", t0: Date.now(), dur: 0 };
  addLog(G.logs, `${label(i)} 쉬고 있던 진단을 이어서 돌립니다`);
  try { await follow(i, i.job_id!); } catch (e) { const st = G.st[i.record_file_id]!; tEnd(st); st.state = "fail"; st.msg = errMsg(e); addLog(G.logs, `${label(i)} 실패: ${errMsg(e)}`, "x"); }
  G.watching.delete(i.record_file_id); redraw();
}
function diagSkip(i: Pend): void { G.st[i.record_file_id] = { state: "skip", stopped: true, msg: "중지됨 — 시작하지 않음" }; addLog(G.logs, `${label(i)} 건너뜀(중지됨)`, "w"); }

async function diagStart(): Promise<void> {
  const list = rows().filter((i) => G.sel.has(i.record_file_id) && G.st[i.record_file_id]?.state !== "run" && G.st[i.record_file_id]?.state !== "done");
  if (!list.length) return;
  G.phase = "run"; G.stop = false; G.stopping = false; ticker();
  list.forEach((i) => { G.st[i.record_file_id] = { state: "wait" }; });
  addLog(G.logs, `진단 시작 (2명씩, ${list.length}명)`);
  await pool(list, 2, diagOne, () => G.stop, diagSkip);
  G.phase = "end"; G.stopping = false;
  const c = (s: DgState) => Object.values(G.st).filter((x) => x.state === s).length, skN = c("skip");
  addLog(G.logs, `전체 종료 — 완료 ${c("done")} · 실패 ${c("fail")}`, c("fail") ? "w" : "o");
  redraw();
  if (G.stop) await notice("진단 중지", `진단을 중지했습니다. 완료 ${c("done")}명 · ${skN}명 중지됨 · 실패 ${c("fail")}명. 목록은 그대로 남아 있습니다. 중지된 건은 다시 고르거나 "실패·중지된 것 다시 진단"으로 이어서 진행할 수 있습니다.`);
  else if (!c("fail")) {
    await notice("진단 끝", `진단이 모두 끝났습니다. (${c("done")}명 완료) 확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다. 결과는 학생 화면 또는 학생 목록에서 볼 수 있습니다.`);
    Object.assign(G, { st: {}, logs: [], phase: "idle", loaded: false }); G.sel.clear();
  } else await notice("진단 끝", `진단이 끝났습니다. 완료 ${c("done")}명 · 실패 ${c("fail")}명. 실패한 건이 목록에 남아 있습니다. "실패·중지된 것 다시 진단"을 눌러 주세요.`);
  redraw();
}

/** 다른 화면으로 갔다 돌아와도 진행 상태는 남는다(원본도 BULK·DIAG 가 화면 밖에 있음). 학생 목록을 새로 읽게 할 때만 부른다 */
export function bulkForget(): void { if (B.phase !== "run") { B.loaded = false; B.loadErr = ""; } if (G.phase !== "run" && !G.watching.size) G.loaded = false; }
