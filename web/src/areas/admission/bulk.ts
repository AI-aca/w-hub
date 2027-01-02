// 입시 › 생기부 일괄 올리기·진단(여러 학생, 한 화면: ① 올리기 아래에 ② 진단). 6-5.
// 원본: 생기부분석(7f88baf index.html 665~923) viewBulkHub·viewBulk·viewDiag — 문구·순서·상태 이름은 원본을 따른다(다르게 한 곳은 52번 4-6).
// 학생마다 한 명 화면(6-3)과 같은 서버 동작을 부른다(admUploadUrl → 저장소 → admRecordAdd · admDiagStart · admJobGet).
//   - 두 명씩 차례로(원본 bulkPool 2). 한 명이 실패해도 나머지는 계속한다. 실패·중지된 것은 목록에 남아 다시 할 수 있다.
//   - 서버 작업은 한 번 실행에 한 단계(52번 4-4 D-8): 이 화면의 진행 확인(3초마다)이 다음 단계를 연다.
//     창을 닫으면 올리던 파일은 끊기고, 서버 작업은 지금 단계에서 쉰다. 이 화면(② 진단 목록)이나 그 학생 화면을 다시 열면 이어진다.
//   - 이름·학교 확인(원본 '확인 필요')은 서버가 읽은 글 전체와 비교해 알려 준다(admRecordCheck — 글은 오지 않고 읽은 이름만). 이름이나 등록한 학교가 없으면 멈춤.
// 권한: ① 올리기 = 입력(한 명 올리기와 같음, 52번 4-4 D-2) · ② 진단 = 관리. 원본은 둘 다 관리자.
import { html, nothing, type TemplateResult } from "lit-html";
import { ptText } from "../../shared/core/adm_pt";
import { live } from "lit-html/directives/live.js";
import { api, ApiError, putFile } from "../../shared/core/api";
import { admHref } from "../../shared/core/route";
import { filePick } from "../../shared/ui/file_pick";
import { ask, errMsg, every, leavingPage, loopAlive, ymd } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, centersOf, myCenters } from "../../shell/app";
import { centerPick, head } from "../../shell/layout";
import { deniedMain } from "../../shell/denied";
import { cameBack, newSeen } from "../../shell/fresh";
import { type Job, L, label, type ListResp, type OwnerInfo, REC_MAX, type RecordReady, type Row, sch, shownIn, type Stage, STAGE_KO, TERM_UP } from "./state";
import { aiWhy, blockOf } from "./ailock";
import { STAGE_RANK, STAGES_A } from "./stagepick";
import { matchFile } from "./bulkmatch";
import { askShort } from "./termcheck";
import { okText, OWNER_OK, ownerNote, ownerOk, whyText } from "./owner";
import { addLog, elapsed, flow, fmtDur, type LogLine, logBox, notice, pool, retry, sb, stopFlow, type Timed, tEnd, waitJob, wakeStopped } from "./flow";

const RANK = STAGE_RANK;

// ── ① 올리기 ─────────────────────────────────────────────
type UpState = "wait" | "upl" | "par" | "done" | "fail" | "mis" | "skip";
interface UpItem extends Timed { file: File; sid: string; hint: string; state: UpState; msg: string; path?: string; rfId?: number; stopped?: boolean; own?: OwnerInfo }
/** name = 등록 이름(파일명과 비교), shown = 화면 이름(동명이인 번호 포함) */
interface Stu { id: string; name: string; shown: string; school: string; center: string; last: string }
export const B = {
  stage: "" as Stage | "", items: [] as UpItem[], logs: [] as LogLine[], students: [] as Stu[], phase: "idle" as "idle" | "ready" | "run" | "end",
  redo: false, stop: false, err: "", loadErr: "", loaded: false, stopping: false,
  /** 생기부 AI 작업 판정(admList 응답 ready · ai — ailock.ts). 받기 전·옛 서버는 undefined = 잠그지 않음 */
  ai: undefined as boolean | undefined, ready: undefined as RecordReady | undefined,
};
const OFF_TEXT = "AI 키가 아직 없어 올리기·진단을 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.";
const upBlock = () => blockOf(B.ready && [B.ready.parse], B.ai), diagBlock = () => blockOf(B.ready && [B.ready.diag], B.ai);
// ── ② 진단 ─────────────────────────────────────────────
interface Pend extends OwnerInfo { record_file_id: number; student_id: string; name: string; name_no: number; same_tag?: string; school_name: string; stage: Stage; file_name: string; uploaded_at: string; job_id: string | null; job_status: string | null; job_kind: string | null }
type DgState = "wait" | "run" | "done" | "fail" | "skip";
interface DgSt extends Timed { state: DgState; step?: string; msg?: string; did?: number; stopped?: boolean }
export const G = {
  items: [] as Pend[], logs: [] as LogLine[], phase: "idle" as "idle" | "run" | "end", sel: new Set<number>(), st: {} as Record<number, DgSt>,
  stage: "", stop: false, loaded: false, err: "", stopping: false, watching: new Set<number>(),
};

let tick: (() => void) | null = null;
/** 진행 중에는 창 닫기 경고(원본 workSync). 올리던 파일은 끊기고, 서버 작업은 지금 단계에서 쉰다 */
addEventListener("beforeunload", (e) => { if ((B.phase === "run" || G.phase === "run" || G.watching.size) && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });
function ticker(): void {
  if (loopAlive(tick)) return;
  tick = every(1000, () => { if (B.phase === "run" || G.phase === "run" || G.watching.size) { flow.redraw(); return true; } tick = null; return false; });
}
/** 연결할 학생 = 관리 중인 입시 등록 학생(원본 listStudents — 생기부 목록에서 숨긴 줄은 빼고, 0030 · 항목 116 71번). 가장 최근 진단의 반영 학기(이미 진단됨 → 건너뜀) */
async function loadStudents(): Promise<void> {
  const d = await api<ListResp>("admList", { ws: W, include_done: false });
  B.ai = d.ai; B.ready = d.ready;
  const seen = new Set<string>();
  B.students = d.rows.filter((r: Row) => r.track_status === "active" && !r.diag_hidden && !seen.has(r.student_id) && !!seen.add(r.student_id))
    .map((r) => ({ id: r.student_id, name: r.name, shown: label(r), school: r.school_name, center: centerName(r.center_id), last: r.last?.stage ?? "" }))
    .sort((a, b) => a.shown.localeCompare(b.shown, "ko"));
  B.loaded = true;
}
let centerName: (id: number | null) => string = () => "";
/** 한 센터 계정(서버 admList·admPending 이 그 센터 학생만 보냄) — 표의 센터 칸 · 학생 고르기의 센터 글 없이 제목 옆에 센터 이름만(항목 117 점검 28) */
let oneC = false;
async function loadPending(): Promise<void> {
  G.items = (await api<{ items: Pend[] }>("admPending", { ws: W })).items;
  G.loaded = true;
  // 창을 닫았다 다시 연 경우: 끝나지 않은 진단 작업은 이 화면이 이어서 돌린다(진행 확인이 다음 단계를 연다)
  for (const i of G.items) if (i.job_id && i.job_kind === "record_diag" && !G.st[i.record_file_id]) void resumeDiag(i);
}

/** 떠났다가 돌아왔는지(shell/fresh.ts) */
const SEEN = newSeen();
/** 이 화면을 연 작업공간. 올리기 · 진단이 도는 사이 다른 작업공간으로 옮겨도 남은 학생은 연 곳으로 보낸다(틀116) */
let W = "";
export function bulkMain(app: App): TemplateResult {
  W = app.ws;
  // 열람 계정이 주소로 바로 들어온 경우: 왼쪽 목록에 없는 화면 — 까닭과 갈 곳(화면_기준 5-4). 올리기·진단 동작은 서버도 막는다
  if (!can(app, "admission", "editor")) {
    return deniedMain({ kind: "perm", msg: "‘여러 명 한 번에’ 화면은 입력 권한이 있는 선생님만 쓸 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go: { href: admHref(app.ws), label: "생기부 목록으로" } });
  }
  if (cameBack(SEEN)) { bulkForget(); void recheck(); } // 학생 화면(다른 묶음의 화면)에서 [맞음] · 다시 올리기 · 진단을 하고 돌아오면 그대로 남던 앞 목록을 새로 받는다
  flow.redraw = app.redraw;
  wakeStopped();
  if (B.phase === "run" || G.phase === "run" || G.watching.size) ticker();
  centerName = (id) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  const mine = myCenters(app, "admission");
  oneC = mine.length === 1;
  const admin = can(app, "admission", "admin");
  if (!B.loaded && !B.loadErr) void loadStudents().catch((e) => { B.loadErr = errMsg(e); }).then(() => app.redraw());
  if (admin && !G.loaded && !G.err) void loadPending().catch((e) => { G.err = errMsg(e); }).then(() => app.redraw());
  return html`${head({ title: "여러 명 한 번에", center: oneC ? centerPick({ name: mine[0].name }) : undefined })}
    <div class="content">
      ${B.loaded ? aiWhy(app, blockOf(B.ready && (admin ? [B.ready.parse, B.ready.diag] : [B.ready.parse]), B.ai), OFF_TEXT) : nothing}
      ${upCard(app)}
      ${admin ? diagCard(app) : html`<p class="note" style="margin:14px 0 0">진단은 관리 권한 선생님이 합니다.</p>`}
    </div>`;
}

// ── ① 올리기 화면 ─────────────────────────────────────────────
/** 주 단추는 화면에 하나(화면_기준 3-3): 파일을 골라 업로드 준비·진행 중이면 ① [업로드 시작], 그 밖에는 ② [선택한 N명 진단] */
const upFocus = () => B.phase === "ready" || B.phase === "run";
function stu(id: string): Stu | undefined { return B.students.find((s) => s.id === id); }
const doneAlready = (it: UpItem) => { const s = stu(it.sid); return !!s?.last && (RANK[s.last] ?? 0) >= (RANK[B.stage] ?? 9) && !B.redo; };
const dupOf = (it: UpItem) => !!it.sid && B.items.some((o) => o !== it && o.sid === it.sid);
function targets(): UpItem[] { return B.items.filter((it) => it.sid && !dupOf(it) && !doneAlready(it)); }

function build(files: File[]): void {
  B.err = "";
  if (!B.stage) { B.err = "먼저 어느 학기까지인지 고르세요."; flow.redraw(); return; }
  const big = files.filter((f) => f.size > REC_MAX);
  if (big.length) B.err = "20MB를 넘는 파일은 제외했습니다: " + big.map((f) => f.name).join(", ");
  B.phase = "ready"; B.logs = [];
  // 파일 이름 → 학생 연결(원본 820~824줄과 같은 식, 원본 대조 시험 있음 — bulkmatch.ts)
  B.items = files.filter((f) => f.size <= REC_MAX).map((file) => ({ file, ...matchFile(file.name, B.students), state: "wait" as UpState, msg: "" }));
  flow.redraw();
}

const DIAG_WAIT = "올림 → 아래 [② 진단하기]에서 고르기";
function upCard(app: App): TemplateResult {
  if (B.loadErr) return failHere(B.loadErr, () => { B.loadErr = ""; app.redraw(); });
  if (!B.loaded) return html`<div class="card"><div class="cb">불러오는 중…</div></div>`;
  const run = B.phase === "run", ready = B.phase === "ready";
  const c = (s: UpState) => B.items.filter((i) => i.state === s).length;
  const t = targets(), dup = B.items.some(dupOf);
  const sum = ready ? `파일 ${B.items.length}개 · 올리기 대상 ${t.length}명` + (dup ? " · 같은 학생에 연결된 파일이 있어 먼저 정리해 주세요" : "")
    : `끝남 ${c("done")} · 다시 해야 함 ${c("fail") + c("mis")} · 하는 중 ${c("upl") + c("par") + c("wait")} · 안 함 ${c("skip")} / 전체 ${B.items.length}`;
  const ST: Record<UpState, [string, string, string?]> = { wait: ["run", "하는 중", "차례 기다림"], upl: ["run", "하는 중", "올리기"], par: ["run", "하는 중", "PDF 읽기"], done: ["done", "끝남"], fail: ["fail", "다시 해야 함"], mis: ["warn", "다시 해야 함", "이 학생 것인지 확인"], skip: ["skip", "안 함"] };
  return html`<div class="card" aria-label="생기부 일괄 올리기"><div class="ch"><h3>① 올리기</h3></div><div class="cb">
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">
      <label class="fld"><span>이 생기부들에 어느 학기까지 적혀 있나요 *</span>
        <select aria-label="반영 학기" ?disabled=${run} .value=${B.stage} @change=${(e: Event) => { B.stage = (e.target as HTMLSelectElement).value as Stage; flow.redraw(); }}>
          <option value="">고르세요</option>${STAGES_A.map((k) => html`<option value=${k} ?selected=${B.stage === k}>${STAGE_KO[k]}</option>`)}</select>
        <span class="note" style="font-size:var(--fs-s);margin-top:4px">학기가 같은 파일끼리만 한 번에 올립니다. 진행 중에는 창을 닫지 마세요.</span></label>
      <div class="fld"><span>생기부 PDF (여러 개 고르기)</span>
        <div>${filePick({ name: "생기부 PDF 여러 개", accept: "application/pdf,.pdf", multiple: true, disabled: run, label: "PDF 고르기", hint: "20MB까지", onFiles: build })}</div></div>
    </div>
    <label class="note" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" .checked=${B.redo} ?disabled=${run}
      @change=${(e: Event) => { B.redo = (e.target as HTMLInputElement).checked; flow.redraw(); }}> 이미 해당 학기까지 진단된 학생도 다시 올리기</label>
    ${B.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${B.err}</div>` : nothing}
    ${B.items.length ? html`<div class="tbox" style="margin-top:14px;overflow-x:auto"><table class="t"><thead><tr><th>파일명</th><th style="min-width:220px">연결된 학생</th><th>상태</th><th>경과</th><th>메모</th><th>확인</th></tr></thead>
      <tbody>${B.items.map((it, i) => {
        const dp = dupOf(it), dn = !!it.sid && doneAlready(it), s = stu(it.sid);
        const note = ready ? (!it.sid ? it.hint || "학생을 고르세요" : dp ? "같은 학생에 파일이 2개 연결됨" : dn ? `이미 ${TERM_UP[s!.last as Stage]} 진단됨 → 건너뜀(아래 체크로 다시 올리기 가능)` : "") : it.msg;
        const m = ST[it.state];
        return html`<tr><td class="l" data-wrap style="text-align:left;max-width:260px;overflow-wrap:anywhere">${it.file.name}</td>
          <td><select class="sel" style="width:auto;max-width:320px" aria-label=${`${i + 1}번째 파일의 학생`} ?disabled=${!ready} .value=${it.sid} @change=${(e: Event) => { it.sid = (e.target as HTMLSelectElement).value; flow.redraw(); }}>
            <option value="">— 고르지 않음(건너뜀) —</option>${B.students.map((x) => html`<option value=${x.id} ?selected=${x.id === it.sid}>${x.shown} (${sch(x.school) || "학교 없음"}${oneC ? "" : `·${x.center}`})</option>`)}</select></td>
          <td style="white-space:nowrap">${ready ? nothing : sb(m[0], m[1], m[2])}</td><td style="white-space:nowrap">${ready ? "" : fmtDur(elapsed(it))}</td>
          <td data-wrap style=${`text-align:left;font-size:var(--fs-s);color:${dp ? "var(--bad)" : "var(--mute)"}`}>${note}</td>
          <td style="white-space:nowrap">${it.state === "mis" ? html`<button class="btn sm" @click=${() => void upOwn(it)}>${OWNER_OK}</button>` : "-"}</td></tr>`;
      })}</tbody></table></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
        <button class=${upFocus() ? "btn pri" : "btn"} ?disabled=${!ready || !t.length || dup || !!upBlock()} @click=${async () => { if (await ask("일괄 올리기", `${STAGE_KO[B.stage as Stage]} 기준으로 ${targets().length}건을 올립니다. 시작할까요?`)) void upStart(app, false); }}>올리기 시작</button>
        <button class="btn" ?disabled=${B.phase !== "end" || !B.items.some((i) => i.state === "fail" || i.stopped) || !!upBlock()} @click=${() => upStart(app, true)}>실패·중지된 것 다시 올리기</button>
        ${run ? html`<button class="btn" ?disabled=${B.stopping} @click=${() => stopFlow("일괄 올리기", upInfo(), () => { B.stop = true; B.stopping = true; }, B.logs)}>${B.stopping ? "중지 중…" : "중지"}</button>` : nothing}
        <span class="note" role="status">${sum}</span></div>` : nothing}
    ${B.logs.length ? logBox(B.logs, "올리기 진행 로그") : nothing}
  </div></div>`;
}

function upInfo() {
  const n = (it: UpItem) => stu(it.sid)?.shown ?? it.file.name;
  return { run: B.items.filter((i) => i.state === "upl" || i.state === "par").map(n), wait: B.items.filter((i) => i.state === "wait").length, done: B.items.filter((i) => i.state === "done").length };
}
async function upOne(it: UpItem): Promise<void> {
  const s0 = stu(it.sid)!, s = { ...s0, name: s0.shown };
  it.t0 = Date.now(); it.dur = 0; it.stopped = false; it.msg = "";
  try {
    if (!it.rfId) {
      it.state = "upl"; flow.redraw();
      const r = await retry(async () => {
        if (!it.path) {
          const p = await api<{ path: string; url: string }>("admUploadUrl", { ws: W, student_id: it.sid, stage: B.stage, size: it.file.size, diagnose: false });
          await putFile(p.url, it.file);
          it.path = p.path;
        }
        return await api<{ record_file_id: number; job_id: string | null; again?: boolean; has_text?: boolean }>("admRecordAdd", { ws: W, student_id: it.sid, stage: B.stage, path: it.path, diagnose: false, bulk: true, src_name: it.file.name });
      }, s.name + " 올리기", B.logs).catch((e) => {
        // 서버가 분명히 거절했으면 올린 자리를 잊는다 — [다시 올리기]가 파일부터 새로 올리게(upload.ts 와 같음). 연결 끊김 · 서버 오류는 들어갔을 수 있어 같은 자리로
        if (e instanceof ApiError && e.status >= 400 && e.status < 500) it.path = "";
        throw e;
      });
      it.rfId = r.record_file_id;
      // again = 앞 등록의 응답만 끊겨 다시 보낸 경우(서버가 이미 등록된 파일·작업을 알려 줌, PR #53 검수 낮음 3)
      addLog(B.logs, r.again ? `${s.name} 이미 올라간 파일 → 이어서 진행` : `${s.name} 올리기 완료 → PDF 읽기 시작`, "o");
      it.state = "par"; flow.redraw();
      if (r.job_id) {
        const j = await waitJob(r.job_id, () => {}, "admJobGet", W);
        if (j.status !== "done") throw new Error(j.error || j.message || "PDF를 읽지 못했습니다.");
      } else if (!r.has_text) await parseAgain(it.rfId);
    } else {
      // 다시 하기: 파일은 이미 올렸고 글자 바꾸기가 멈춘 경우 → 바꾸기만 다시(이미 바뀌어 있으면 바로 확인)
      it.state = "par"; flow.redraw();
      await parseAgain(it.rfId);
    }
    const ck = await api<{ ready: boolean; name_ok: boolean; school_ok: boolean; read_name?: string }>("admRecordCheck", { ws: W, record_file_id: it.rfId });
    tEnd(it);
    // 막는 것은 학생 이름이나 등록한 학교가 글에 없을 때(서버와 같은 규칙, 원본 756~758줄)
    it.own = { read_name: ck.read_name, check_why: [...(ck.name_ok ? [] : ["name"]), ...(ck.school_ok ? [] : ["school"])].join(",") };
    if (it.own.check_why) { it.state = "mis"; it.msg = whyText(it.own, s0.name, s0.school); addLog(B.logs, `${s.name} 다시 해야 함 — 이 학생 것인지 확인(파일은 보관됨): ${it.msg}`, "w"); return; }
    it.state = "done"; it.msg = DIAG_WAIT; addLog(B.logs, `${s.name} 올리기·PDF 읽기 완료`, "o");
  } catch (e) { it.state = "fail"; it.msg = errMsg(e); tEnd(it); addLog(B.logs, `${s.name} 실패: ${it.msg}`, "x"); }
}
/** ①의 [이 학생 것이 맞음]: 서버에 남겨야 진단할 수 있다(화면에만 두면 다시 열 때 사라짐) */
async function upOwn(it: UpItem): Promise<void> {
  if (!await ownerOk(it.rfId!, it.msg)) return;
  it.state = "done"; it.msg = DIAG_WAIT; G.loaded = false; flow.redraw();
}
/** 돌아왔을 때: ①에서 '확인 필요'인 줄만 서버에 다시 물어, 그사이 학생 화면에서 [맞음]을 눌렀거나 이름 · 학교를 고쳐 풀린 줄은 완료로. 못 물으면 줄을 그대로 둔다(단추가 남아 다시 누를 수 있음) */
async function recheck(): Promise<void> {
  await Promise.all(B.items.filter((it) => it.state === "mis" && it.rfId).map(async (it) => {
    const ck = await api<{ name_ok: boolean; school_ok: boolean; check?: string; check_by?: string }>("admRecordCheck", { ws: W, record_file_id: it.rfId }).catch(() => null);
    if (!ck || it.state !== "mis" || !(ck.check === "yes" || (ck.name_ok && ck.school_ok))) return;
    it.state = "done"; it.msg = ck.check === "yes" ? okText(ck.check_by) : "이름 · 학교가 맞음";
  }));
  flow.redraw();
}
/** ②의 [이 학생 것이 맞음](화면을 다시 연 뒤에도, 다른 선생님도) */
async function dgOwn(i: Pend): Promise<void> {
  if (await ownerOk(i.record_file_id, whyText(i, i.name, i.school_name))) { G.loaded = false; const u = B.items.find((x) => x.rfId === i.record_file_id); if (u?.state === "mis") { u.state = "done"; u.msg = DIAG_WAIT; } }
  flow.redraw();
}
/** 글자 바꾸기만 다시(이미 바뀌어 있으면 할 일 없음) */
async function parseAgain(rfId: number): Promise<void> {
  try {
    const r = await api<{ job_id: string }>("admDiagStart", { ws: W, record_file_id: rfId, diagnose: false });
    const j = await waitJob(r.job_id, () => {}, "admJobGet", W);
    if (j.status !== "done") throw new Error(j.error || j.message || "PDF를 읽지 못했습니다.");
  } catch (e) { if (!(e instanceof ApiError && e.code === "already_text")) throw e; }
}
function upSkip(it: UpItem): void { it.state = "skip"; it.stopped = true; it.msg = "중지됨 — 시작하지 않음"; tEnd(it); addLog(B.logs, `${stu(it.sid)?.shown ?? it.file.name} 건너뜀(중지됨)`, "w"); }

async function upStart(app: App, onlyFailed: boolean): Promise<void> {
  const list = onlyFailed ? B.items.filter((i) => i.state === "fail" || i.stopped) : targets();
  if (!onlyFailed) B.items.forEach((it) => { if (!list.includes(it)) { it.state = "skip"; it.msg = it.sid ? "이미 진단됨 또는 중복" : "고르지 않음"; } });
  list.forEach((it) => { it.state = "wait"; it.msg = ""; it.dur = 0; it.t0 = undefined; });
  B.stop = false; B.stopping = false; B.phase = "run"; ticker();
  addLog(B.logs, onlyFailed ? `실패 ${list.length}건 다시 시작` : `올리기 시작 (2건씩, ${list.length}건)`);
  await pool(list, 2, upOne, () => B.stop, upSkip);
  B.phase = "end"; B.stopping = false;
  const c = (s: UpState) => B.items.filter((i) => i.state === s).length, skN = B.items.filter((i) => i.stopped).length, okN = c("done"), bad = c("fail") + c("mis");
  addLog(B.logs, `전체 종료 — 끝남 ${okN} · 다시 해야 함 ${bad}`, bad ? "w" : "o");
  G.loaded = false; // ② 목록 새로 읽기(변환이 끝난 파일이 나타남)
  L.data = null; // 생기부 목록(받아 둔 것)도 다음에 열 때 새로 읽게 — 올린 생기부가 바로 보이도록(항목 116 묶음 5)
  flow.redraw();
  if (B.stop) await notice("올리기 중지", `올리기를 중지했습니다. 끝남 ${okN}건 · 다시 해야 함 ${bad}건 · 중지됨 ${skN}건. 목록은 그대로 남아 있습니다. "실패·중지된 것 다시 올리기"로 이어서 진행할 수 있습니다.`);
  else if (!bad) {
    await notice("올리기 끝", `올리기가 모두 끝났습니다. (끝남 ${okN}건) 확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다. 올린 생기부는 ${can(app, "admission", "admin") ? "아래 [② 진단하기]에서 골라 진단하세요." : "관리 권한이 있는 선생님이 진단합니다."}`);
    Object.assign(B, { items: [], logs: [], phase: "idle", stage: "", loaded: false });
  } else await notice("올리기 끝", `올리기가 끝났습니다. 끝남 ${okN}건 · 다시 해야 함 ${bad}건. 다시 해야 할 건은 목록에 남아 있습니다. "실패·중지된 것 다시 올리기" 또는 "이 학생 것이 맞음"으로 처리해 주세요.`);
  flow.redraw();
}

// ── ② 진단 화면 ─────────────────────────────────────────────
function rows(stage = G.stage): Pend[] { return G.items.filter((i) => !stage || i.stage === stage); }
/** 표에 보이는 줄의 상태 수(차례를 기다리는 줄도 표에서 '하는 중') — 아래 글 · 끝난 창 · 기록이 모두 이 수를 쓴다. off = 고른 학기 밖이라 표에 보이지 않는 '다시 해야 함' */
function tally(stage = G.stage) {
  const x = rows(stage).map((i) => G.st[i.record_file_id]?.state), n = (...s: DgState[]) => x.filter((v) => !!v && s.includes(v)).length, fail = n("fail");
  return { done: n("done"), fail, busy: n("run", "wait"), skip: n("skip"), off: Object.values(G.st).filter((v) => v.state === "fail").length - fail };
}
function diagCard(app: App): TemplateResult {
  if (G.err) return failHere(G.err, () => { G.err = ""; app.redraw(); });
  // 위 1. 올리기 카드가 학생 목록을 받으면 커지며 이 카드를 밀어 내린다 — 그 전에 체크 칸 · 단추를 보이면 누르는 사이 밀려 빗나가므로 둘 다 받은 뒤 그린다
  if (!G.loaded || (!B.loaded && !B.loadErr)) return html`<div class="card"><div class="cb">불러오는 중…</div></div>`;
  const list = rows(), run = G.phase === "run";
  const c = tally();
  const selN = list.filter((i) => i.check !== "ask" && G.sel.has(i.record_file_id)).length;
  // 머리 체크 = 고를 수 있는 줄 모두(진행 중·완료 줄은 줄 체크도 꺼져 있어 뺌 — 모의고사 성적표와 같은 꼴)
  const pickable = list.filter((i) => { const x = G.st[i.record_file_id]?.state; return i.check !== "ask" && x !== "run" && x !== "done"; });
  const again = list.filter((i) => { const x = G.st[i.record_file_id]; return i.check !== "ask" && (x?.state === "fail" || !!x?.stopped); }); // 보이는 줄만 — 안 보이는 학기의 것이 골라진 채 남거나, 눌러도 아무 일이 없지 않게(틀315)
  const allOn = pickable.length > 0 && pickable.every((i) => G.sel.has(i.record_file_id));
  const SST: Record<DgState, [string, string]> = { wait: ["run", "하는 중"], run: ["run", "하는 중"], done: ["done", "끝남"], fail: ["fail", "다시 해야 함"], skip: ["skip", "안 함"] };
  return html`<div class="card" id="diagTop" style="margin-top:16px" aria-label="올린 생기부 진단"><div class="ch"><h3>② 진단하기</h3></div><div class="cb">
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <select class="sel" aria-label="학기 고르기" style="width:auto" .value=${G.stage} @change=${(e: Event) => { G.stage = (e.target as HTMLSelectElement).value; flow.redraw(); }}>
        <option value="">모든 학기</option>${STAGES_A.map((k) => html`<option value=${k} ?selected=${G.stage === k}>${TERM_UP[k]}</option>`)}</select>
    </div>
    <div class="tbox" style="margin-top:12px;overflow-x:auto"><table class="t many"><thead><tr><th class="c" style="width:36px"><input type="checkbox" aria-label="모두 고르기" .checked=${live(allOn)} ?disabled=${run || !pickable.length}
      @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; for (const i of pickable) { if (on) G.sel.add(i.record_file_id); else G.sel.delete(i.record_file_id); } flow.redraw(); }}></th><th>학생</th>${oneC ? nothing : html`<th>센터</th>`}<th>학교</th><th>학기</th><th>파일명</th><th>올린 날</th><th>상태</th><th>경과</th><th>결과</th></tr></thead>
      <tbody>${list.length ? list.map((i) => {
        const s = G.st[i.record_file_id], m = s ? SST[s.state] : null;
        return html`<tr><td style="width:34px"><input type="checkbox" aria-label=${`${label(i)} 고르기`} .checked=${i.check !== "ask" && G.sel.has(i.record_file_id)} ?disabled=${i.check === "ask" || run || s?.state === "run" || s?.state === "done"}
            @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) G.sel.add(i.record_file_id); else G.sel.delete(i.record_file_id); flow.redraw(); }}></td>
          <td style="white-space:nowrap"><b>${shownIn(i, { school: i.school_name, center: oneC ? undefined : stu(i.student_id)?.center })}</b></td>${oneC ? nothing : html`<td style="white-space:nowrap">${stu(i.student_id)?.center || "-"}</td>`}<td style="white-space:nowrap">${sch(i.school_name) || "-"}</td><td style="white-space:nowrap">${TERM_UP[i.stage] ?? ""}</td>
          <td data-wrap style="text-align:left;max-width:240px;overflow-wrap:anywhere">${i.file_name}${ownerNote(i, i.name, i.school_name)}</td><td class="note" style="white-space:nowrap">${ymd(i.uploaded_at)}</td>
          <td style="white-space:nowrap">${m ? sb(m[0], m[1], s?.state === "run" ? s.step : undefined) : i.check === "ask" ? sb("warn", "확인 필요") : sb("wait", "대기")}</td><td style="white-space:nowrap">${fmtDur(elapsed(s))}</td>
          <td style="font-size:var(--fs-s);white-space:nowrap">${s?.did ? html`<a href=${admHref(app.ws, i.student_id, "report", String(s.did), "parent")}>결과 열기</a>` : i.check === "ask" ? html`<button class="btn sm" ?disabled=${run} @click=${() => void dgOwn(i)}>${OWNER_OK}</button>` : s?.msg ?? ""}</td></tr>`;
      }) : html`<tr><td colspan=${oneC ? 9 : 10} class="empty" data-wrap>진단할 생기부가 없습니다. 위 [① 올리기]가 끝난 학생이 여기에 나타납니다. (이미 진단된 학생을 다시 진단하려면 학생 화면의 [다시 진단])</td></tr>`}</tbody></table></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:12px">
      <button class=${upFocus() ? "btn" : "btn pri"} ?disabled=${!selN || run || !!diagBlock()} @click=${async () => { if (await ask("일괄 진단", `고른 ${selN}명을 진단합니다. 시작할까요?`)) void diagStart(); }}>고른 ${selN}명 진단</button>
      <button class="btn" ?disabled=${run || !again.length || !!diagBlock()} @click=${() => { for (const i of again) G.sel.add(i.record_file_id); void diagStart(); }}>실패·중지된 것 다시 진단</button>
      ${run ? html`<button class="btn" ?disabled=${G.stopping} @click=${() => stopFlow("일괄 진단", diagInfo(), () => { G.stop = true; G.stopping = true; }, G.logs)}>${G.stopping ? "중지 중…" : "중지"}</button>` : nothing}
      <span class="note" role="status">${G.phase === "idle" && !G.watching.size ? `표시 ${list.length}건` : `끝남 ${c.done} · 다시 해야 함 ${c.fail} · 하는 중 ${c.busy} · 안 함 ${c.skip}`}</span>
    </div>
    ${G.watching.size && !run ? html`<div class="callout al-in" role="status" style="margin-top:10px">창이 닫혀 쉬고 있던 진단 ${G.watching.size}건을 이어서 돌리고 있습니다.</div>` : nothing}
    ${G.logs.length ? logBox(G.logs, "진단 진행 로그") : nothing}
  </div></div>`;
}
function diagInfo() {
  const n = (id: string) => { const i = G.items.find((x) => x.record_file_id === Number(id)); return i ? label(i) : id; };
  const e = Object.entries(G.st);
  return { run: e.filter(([, x]) => x.state === "run").map(([id]) => n(id)), wait: e.filter(([, x]) => x.state === "wait").length, done: e.filter(([, x]) => x.state === "done").length };
}
const STEP_SHORT: Record<string, string> = { extract: "채점", advice: "조언 만들기", parse: "PDF 읽기" };
const stepOf = (j: Job) => { const plan = (j.result?.plan ?? []) as string[]; return STEP_SHORT[plan[j.step] ?? ""] ?? ""; };

async function follow(i: Pend, jobId: string): Promise<void> {
  const S = (o: Partial<DgSt>) => { G.st[i.record_file_id] = Object.assign(G.st[i.record_file_id] ?? { state: "wait" }, o); flow.redraw(); };
  const j = await waitJob(jobId, (x) => S({ step: stepOf(x) }), "admJobGet", W);
  const st = G.st[i.record_file_id]!;
  tEnd(st);
  if (j.status !== "done") throw new Error(j.error || j.message || "진단에 실패했습니다.");
  const did = Number(j.result?.diagnosis_id ?? 0);
  if (j.result?.advice && j.result.advice !== "done") addLog(G.logs, `${label(i)} ${String(j.result.advice_note ?? "조언을 만들지 못했습니다(점수는 저장됨).")}`, "w");
  G.sel.delete(i.record_file_id);
  S({ state: "done", did, step: "" });
  addLog(G.logs, `${label(i)} 완료 (${ptText(j.result?.total as number | null | undefined)})`, "o");
}
/** 고른 반영 학기보다 글의 학기가 모자라 시작하지 않고 기다리는 학생(물어본 뒤 diagSure 로 시작) */
const held: { i: Pend; terms: string[] }[] = [];
const diagSure = (i: Pend) => diagOne(i, true);
async function diagOne(i: Pend, sure = false): Promise<void> {
  const S = (o: Partial<DgSt>) => { G.st[i.record_file_id] = Object.assign(G.st[i.record_file_id] ?? { state: "wait" }, o); flow.redraw(); };
  try {
    S({ state: "run", step: "채점", msg: "", t0: Date.now(), dur: 0, stopped: false }); addLog(G.logs, `${label(i)} 채점 시작`);
    let r: { job_id: string; running?: boolean; short_terms?: string[] };
    try { r = await retry(() => api<typeof r>("admDiagStart", { ws: W, record_file_id: i.record_file_id, diagnose: true, ...(sure ? {} : { check: true }) }), label(i) + " 채점", G.logs); } catch (e) {
      // 같은 파일 두 번 진단 막기(서버, PR #53 검수): 그사이 다른 화면에서 진단을 마친 파일은 건너뜀(다시 진단은 학생 화면에서 확인 뒤)
      if (!(e instanceof ApiError && e.code === "already_diagnosed")) throw e;
      const st = G.st[i.record_file_id]!; tEnd(st); G.sel.delete(i.record_file_id);
      S({ state: "done", step: "", msg: "이미 진단됨(다시 하지 않음)" }); addLog(G.logs, `${label(i)} 이미 진단된 파일이라 다시 하지 않았습니다(다시 진단은 학생 화면에서)`, "w");
      return;
    }
    if (r.short_terms) {
      held.push({ i, terms: r.short_terms }); tEnd(G.st[i.record_file_id]!); S({ state: "wait", step: "" });
      addLog(G.logs, `${label(i)} 생기부 글에 ${r.short_terms.join("·")} 내용이 보이지 않아 확인을 기다립니다`, "w");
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
  G.watching.delete(i.record_file_id); flow.redraw();
}
function diagSkip(i: Pend): void { G.st[i.record_file_id] = { state: "skip", stopped: true, msg: "중지됨 — 시작하지 않음" }; addLog(G.logs, `${label(i)} 건너뜀(중지됨)`, "w"); }

async function diagStart(): Promise<void> {
  const list = rows().filter((i) => i.check !== "ask" && G.sel.has(i.record_file_id) && G.st[i.record_file_id]?.state !== "run" && G.st[i.record_file_id]?.state !== "done");
  if (!list.length) return;
  const at = G.stage; // 도는 사이 학기 고르기를 바꿔도 끝 알림은 진단한 학기의 수로
  G.phase = "run"; G.stop = false; G.stopping = false; ticker();
  list.forEach((i) => { G.st[i.record_file_id] = { state: "wait" }; });
  addLog(G.logs, `진단 시작 (2명씩, ${list.length}명)`);
  held.length = 0;
  let out: string[] = []; // [이 학생들은 빼기]로 진단하지 않은 학생 — 끝 알림에 수와 까닭을 적고 목록을 비우지 않는다
  await pool(list, 2, (i) => diagOne(i), () => G.stop, diagSkip);
  if (held.length) {
    const wait = held.splice(0), go = !G.stop && await askShort([], "", wait.map((x) => `${label(x.i)} — ${x.terms.join(" · ")}`)) === "go";
    if (go) await pool(wait.map((x) => x.i), 2, diagSure, () => G.stop, diagSkip);
    else { out = wait.map((x) => label(x.i)); for (const { i } of wait) { G.st[i.record_file_id] = { state: "skip", stopped: true, msg: "반영 학기 확인 — 시작하지 않음" }; addLog(G.logs, `${label(i)} 시작하지 않음(반영 학기 확인 — 학생 화면에서 다시 올릴 수 있습니다)`, "w"); } }
  }
  G.phase = "end"; G.stopping = false;
  const c = tally(at), off = c.off ? ` 다른 학기에도 다시 해야 할 학생이 ${c.off}명 있습니다.` : "";
  addLog(G.logs, `전체 종료 — 끝남 ${c.done} · 다시 해야 함 ${c.fail}`, c.fail ? "w" : "o");
  L.data = null; // 생기부 목록(받아 둔 것)을 다음에 열 때 새로 읽게 — 새 점수가 '진단 전'으로 남지 않도록(항목 116 묶음 5)
  flow.redraw();
  if (G.stop) await notice("진단 중지", `진단을 중지했습니다. 끝남 ${c.done}명 · 다시 해야 함 ${c.fail}명 · 중지됨 ${c.skip}명.${off} 목록은 그대로 남아 있습니다. 중지된 건은 다시 고르거나 "실패·중지된 것 다시 진단"으로 이어서 진행할 수 있습니다.`);
  else if (out.length) await notice("진단 끝", `진단이 끝났습니다. 끝남 ${c.done}명 · 다시 해야 함 ${c.fail}명 · 뺀 학생 ${out.length}명(${out.slice(0, 6).join(", ")}${out.length > 6 ? ` 외 ${out.length - 6}명` : ""}).${off} 뺀 학생은 고른 반영 학기의 내용이 생기부 글에 보이지 않아 진단하지 않았습니다. 목록에 남아 있으니 "실패·중지된 것 다시 진단"으로 이어서 하거나 학생 화면에서 생기부를 다시 올려 주세요.`);
  else if (!c.fail && !c.off) {
    await notice("진단 끝", `진단이 모두 끝났습니다. (끝남 ${c.done}명) 확인을 누르면 목록을 비우고 처음 상태로 돌아갑니다. 결과는 학생 화면 또는 학생 목록에서 볼 수 있습니다.`);
    Object.assign(G, { st: {}, logs: [], phase: "idle", loaded: false }); G.sel.clear();
  } else await notice("진단 끝", `진단이 끝났습니다. 끝남 ${c.done}명 · 다시 해야 함 ${c.fail}명.${off} 다시 해야 할 학생은 목록에 남아 있습니다. "실패·중지된 것 다시 진단"을 눌러 주세요.`);
  flow.redraw();
}

/** 다른 화면으로 갔다 돌아와도 진행 상태는 남는다(원본도 BULK·DIAG 가 화면 밖에 있음). 학생 목록을 새로 읽게 할 때만 부른다 */
export function bulkForget(): void { if (B.phase !== "run") { B.loaded = false; B.loadErr = ""; } if (G.phase !== "run" && !G.watching.size) G.loaded = false; }
