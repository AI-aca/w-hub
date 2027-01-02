// 온라인 진단 › 응시 관리(성적·온라인 진단 편집): 1회용 입장 코드 발급 · 폐기 · 이어하기 코드. 설계 Dg8 3-2·3-3.
//   코드 글자는 발급 응답에 한 번만 온다(서버는 지문만 둠) — 발급 창에 크게 보이고 창을 닫으면 다시 볼 수 없다(잃으면 폐기 뒤 새로 발급).
//   응시 화면 주소 = 이 사이트 주소 + ?diag=1 (고정 PC 에서 열어 둠). 학생은 코드와 이름을 함께 넣는다.
//   폐기 까닭(오입력 5회 · 선생님)을 상태 칸에 보이고, 응시 중에 폐기한 응시는 [제출로 마감]으로 저장된 답까지 제출 처리한다(되돌릴 수 없어 먼저 묻는다).
//   발급 창의 학년·학급은 등록 학급에서 고른다(classpick.ts, 원본 학년→학급 목록 B-42 — 등록 학급이 없으면 글자 칸).
//   서버: diagSessions · diagSessionIssue · diagSessionRevoke · diagSessionResume · diagSessionClose(supabase/functions/api/areas/diag/sessions.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError, token } from "../../shared/core/api";
import { googleSignOut } from "../../shared/core/google";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { refused } from "../../shared/ui/save_state";
import { table, type Col, type TableState } from "../../shared/ui/table";
import { ask, busyFlag, dtcell, errMsg, openDialog, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { loadPapers, paperOf, S } from "./bank/state";
import { classesOf, classField, gradeField, loadClasses } from "./classpick";
import { cutLine, paperChip, pickFirst, STEP, waiting } from "./common";
import { enterNo, newest } from "./bank/fresh";
import { emptyIssue } from "./bank/empty_words";

interface Row {
  id: number; paper_id: number; paper_title: string; taker_name: string; grade: string; class_name: string; status: string; fails: number; time_limit_min: number | null;
  code_expires_at: string; started_at: string | null; submitted_at: string | null; created_at: string; attempt_id: number | null; ver: number; created_by_name: string;
  /** 폐기 까닭: fails = 학생이 이름을 5번 틀림 · teacher = 선생님 · "" = 폐기 아님 */ revoke_why: string;
}
const ST_KO: Record<string, string> = { open: "코드 줌", active: "응시 중", locked: "제출함", revoked: "못 쓰게 함" };
/** 상태 칸 글: 폐기는 까닭까지, 선생님이 마감한 제출은 그 표시까지 */
/** 학생이 [그만두기]로 닫은 응시: 서버가 open 으로 돌리고 코드 기한을 시작 때로 당겨 둔다(이어하기 코드는 시작 뒤가 기한) */
const quitted = (r: Row) => r.status === "open" && !!r.attempt_id && !!r.started_at && Date.parse(r.code_expires_at) <= Date.parse(r.started_at);
function stText(r: Row): string {
  if (quitted(r)) return "그만둠 · 이어서 볼 수 있음";
  if (r.status === "open" && r.attempt_id) return "이어하기 코드 줌";
  const st = ST_KO[r.status] ?? r.status;
  if (r.status === "revoked") return r.revoke_why === "fails" ? `${st}(이름 5번 틀림)` : `${st}(선생님)`;
  return r.status === "locked" && r.revoke_why ? `${st}(선생님이 제출시킴)` : st;
}
/** [이어하기 코드]가 되는 줄: 시작했고 제출 전(서버 diagSessionResume 과 같음). 코드는 한 번만 보이므로 이미 준 뒤에도, 이름을 5번 틀려 폐기된 뒤에도 다시 줄 수 있어야 학생이 이어 본다 */
const resumable = (r: Row) => r.status !== "locked" && !!r.attempt_id && !r.submitted_at;
/** [제출로 마감]이 되는 줄: 응시를 시작한 뒤 폐기한 것 */
const closable = (r: Row) => r.status === "revoked" && !!r.attempt_id && !r.submitted_at;
const C = { ws: "", pid: -1, at: 0, rows: null as Row[] | null, total: 0, want: STEP, more: false, err: "" }, turn = newest();
const TS: TableState = { sort: "", desc: false };
const KEYS = sendKeys();
const b = busyFlag();

/** 서버의 목록 답: 최근 것부터 want 건까지 · total = 그 시험지의 전체 수 */
interface List { rows: Row[]; total: number }
async function load(app: App): Promise<void> {
  C.pid = S.pid; C.at = enterNo();
  const on = turn();
  try { const d = await api<List>("diagSessions", { paper_id: S.pid, want: C.want }); if (!on()) return; Object.assign(C, { rows: d.rows, total: d.total, err: "", more: false }); }
  catch (e) { if (!on()) return; C.err = errMsg(e); if (C.more) { C.more = false; C.want -= STEP; if (C.rows) toast(C.err, "bad"); } }
  app.redraw();
}
/** 저장 답으로 온 목록을 넣는다(그 시험지를 아직 보고 있을 때만). 앞서 보낸 목록 답이 늦게 와 덮지 않게 차례도 넘긴다 */
function took(app: App, pid: number, d: List): void { if (pid === S.pid) { turn(); Object.assign(C, { rows: d.rows, total: d.total, more: false }); } app.redraw(); }
/** 응시 화면 주소(이 사이트 + ?diag=1) */
export const examUrl = (): string => `${location.origin}${location.pathname}?diag=1`;

export function sessionsMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, rows: null, total: 0, err: "" });
  if (!S.pid) return withHead(head({ title: "응시 관리" }), pickFirst("이 시험지의 응시", app));
  if (C.pid !== S.pid) { Object.assign(C, { rows: null, want: STEP, more: false }); void load(app); } else if (C.at !== enterNo()) void load(app);
  const rows = C.rows;
  const hd = head({
    title: "응시 관리", chips: html`${paperChip()}${rows ? html`<span class="chip">${C.total > rows.length ? `${rows.length.toLocaleString()} / ${C.total.toLocaleString()}건` : `${rows.length}건`}</span>` : nothing}`,
    primary: html`<button class="btn pri" data-testid="diag-issue" @click=${() => issueDialog(app)}>+ 입장 코드 발급</button>`,
    actions: html`<button class="btn" data-testid="diag-this-pc" @click=${() => void thisPc()}>이 PC에서 응시 시작</button><button class="btn" @click=${() => void load(app)}>다시 불러오기</button>`,
  });
  if (!rows) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<Row>[] = [
    { key: "name", label: "응시자", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade || "-" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    { key: "st", label: "상태", value: (r) => r.status, cell: (r) => html`<span class=${r.status === "locked" ? "chip ok" : r.status === "revoked" ? "chip bad" : r.status === "active" || quitted(r) ? "chip warn" : "chip"}>${stText(r)}</span>` },
    { key: "fails", label: "이름 틀린 횟수", value: (r) => r.fails, num: true },
    // 날짜 칸은 dtcell(날짜·시각 사이에서만 줄바꿈) — 칸이 12개라 1440 에서 표가 넘쳐 낱말 단위로 꺾일 때 날짜 가운데서 꺾이지 않게
    { key: "exp", label: "코드 기한", value: (r) => r.code_expires_at, cell: (r) => (r.status === "open" && !quitted(r) ? dtcell(r.code_expires_at) : "-") },
    { key: "start", label: "시작", value: (r) => r.started_at, cell: (r) => dtcell(r.started_at) || "-" },
    { key: "sub", label: "제출", value: (r) => r.submitted_at, cell: (r) => dtcell(r.submitted_at) || "-" },
    { key: "by", label: "발급한 사람", value: (r) => r.created_by_name },
    // 줄의 일은 칸마다 한 가지(항목 117 짜임 글 13 — "할 일" 칸 이름 금지 · 한 칸 세 단추). 할 수 없는 줄은 "-"
    { key: "resume", label: "이어하기 코드", act: true, value: () => null, cell: (r) => (resumable(r) ? html`<button class="btn sm" aria-label=${`${r.taker_name} 이어하기 코드`} ?disabled=${b.busy} @click=${() => void resume(app, r)}>이어하기 코드</button>` : "-") },
    { key: "close", label: "선생님이 제출시키기", act: true, value: () => null, cell: (r) => (closable(r) ? html`<button class="btn sm" data-testid="diag-close" aria-label=${`${r.taker_name} 선생님이 제출시키기`} ?disabled=${b.busy} @click=${() => void closeAttempt(app, r)}>제출시키기</button>` : "-") },
    { key: "revoke", label: "코드 못 쓰게 하기", act: true, value: () => null, cell: (r) => (r.status === "open" || r.status === "active" ? html`<button class="btn sm bad" aria-label=${`${r.taker_name} 코드 못 쓰게 하기`} ?disabled=${b.busy} @click=${() => void revoke(app, r)}>못 쓰게 하기</button>` : "-") },
  ];
  return withHead(hd, html`<div class="content diag">
    <div class="card"><div class="ch"><h3>응시 화면 주소</h3><span class="note">시험 보는 PC 에서 이 주소를 열어 두세요. 학생은 입장 코드와 이름을 넣고 들어갑니다.</span></div>
      <div class="cb diag-row"><code class="diag-url" data-testid="diag-exam-url">${examUrl()}</code>
        <button class="btn sm" @click=${() => void navigator.clipboard?.writeText(examUrl()).then(() => toast("주소를 복사했습니다.", "ok"), () => toast("복사하지 못했습니다. 주소를 직접 골라 복사하세요.", "bad"))}>주소 복사</button></div></div>
    <div class="card">${cutLine({ total: C.total, n: rows.length, busy: C.more, testid: "diag-sess-more", narrow: "더 오래된 코드도 그대로 남아 있습니다.", more: () => { C.want = rows.length + STEP; C.more = true; app.redraw(); void load(app); } })}<div class="cb flush" data-testid="diag-sessions">${table(rows, cols, TS, { redraw: app.redraw, narrow: ["name", "st", "resume", "close", "revoke"],
      empty: "아직 발급한 입장 코드가 없습니다. 머리의 ‘+ 입장 코드 발급’을 누르세요." })}</div></div>
  </div>`);
}

/** 학생에게 준 이어하기 코드가 아직 쓰이지 않음 */
const waitingCode = (r: Row) => r.status === "open" && !!r.attempt_id && !quitted(r);
/** 묻고 보낸다. 목록을 받은 뒤 그사이 바뀌었으면(학생이 시작함 · 다른 분이 코드를 줌) 서버가 아무것도 하지 않고 되묻는다 — 지금 상태를 알리고 다시 묻는다. 그만두면 null */
async function sure<T extends object>(app: App, r0: Row, act: string, title: string, words: (r: Row) => string, ok: string): Promise<(List & T) | null> {
  for (let r = r0, again = false;;) {
    const msg = words(r), now = stText(r);
    if (!(await ask(title, again ? html`<div data-testid="diag-sess-now"><p><b>그사이 바뀌었습니다. 지금은 ‘${now}’입니다.</b> 아직 아무것도 하지 않았습니다.</p><p>${msg}</p></div>` : msg, ok))) return null;
    const x = await b.run(app.redraw, () => api<List & T & { ask_now?: boolean }>(act, { id: r.id, ver: r.ver, want: C.want }));
    if (!x) return null;
    took(app, r.paper_id, x);
    if (!x.ask_now) return x;
    const row = x.rows.find((i) => i.id === r.id);
    if (!row) { toast("그사이 바뀌었습니다. 목록을 다시 보고 눌러 주세요.", "bad"); return null; }
    r = row; again = true;
  }
}

async function revoke(app: App, r0: Row): Promise<void> {
  const words = (r: Row) => r.status === "active" ? `${r.taker_name} 학생이 응시 중입니다. 코드를 못 쓰게 하면 그 화면은 다음 저장부터 막힙니다(이미 저장한 답은 남습니다). 못 쓰게 할까요?` : `${r.taker_name} 학생의 입장 코드를 못 쓰게 할까요?`;
  try {
    if (await sure(app, r0, "diagSessionRevoke", "코드 못 쓰게 하기", words, "못 쓰게 하기")) toast("코드를 못 쓰게 했습니다.", "ok");
  } catch (e) { toast(errMsg(e), "bad"); void load(app); }
}

/** [제출로 마감]: 응시 중에 폐기한 응시를 지금까지 저장된 답으로 제출 처리(자동 채점 · 주관형 AI 채점은 뒤에서). 되돌릴 수 없어 먼저 묻는다 */
async function closeAttempt(app: App, r: Row): Promise<void> {
  if (!(await ask("선생님이 제출시키기", `${r.taker_name} 학생의 응시를 지금까지 저장된 답으로 제출 처리합니다. 저장되지 않은 답은 들어가지 않고, 제출시킨 뒤에는 되돌릴 수 없습니다. 제출시킬까요?`, "제출시키기"))) return;
  try {
    const x = await b.run(app.redraw, () => api<List & { again?: boolean }>("diagSessionClose", { id: r.id, want: C.want }));
    if (x) { took(app, r.paper_id, x); toast(x.again ? "이미 제출된 응시입니다." : "제출시켰습니다. 채점 관리에서 점수를 볼 수 있습니다.", "ok"); }
  } catch (e) { toast(errMsg(e), "bad"); void load(app); }
}

async function resume(app: App, r0: Row): Promise<void> {
  const words = (r: Row) => `${r.taker_name} 학생에게 새 코드를 줍니다. ${waitingCode(r) ? "앞서 준 이어하기 코드는 못 쓰게 됩니다. " : ""}지금 열려 있는 응시 화면은 끊기고, 새 코드로 들어오면 답과 남은 시간은 그대로 이어지고, 듣기는 처음부터 다시 들을 수 있습니다.`;
  try {
    const x = await sure<{ code: string; expires_at: string }>(app, r0, "diagSessionResume", "이어하기 코드", words, "새 코드 받기");
    if (x) showCode(r0.taker_name, x.code, x.expires_at, true);
  } catch (e) { toast(errMsg(e), "bad"); void load(app); }
}

/** 시험지에 문항이 없으면 학생이 시작할 수 없다고 알리는 줄(발급은 막지 않음) */
const noQ = (n: number | undefined) => { const t = emptyIssue(n); return t ? html`<div class="fld full diag-warn" role="alert" data-testid="diag-issue-empty">${t}</div>` : nothing; };

/** 발급한 코드 보이기(이 창을 닫으면 다시 볼 수 없음) */
function showCode(name: string, code: string, exp: string, again = false, questions?: number): void {
  openDialog(again ? "이어하기 코드" : "입장 코드", (close) => html`<div class="db">
    <p class="diag-lead">${name} 학생의 ${again ? "이어하기" : "입장"} 코드입니다. <b>이 창을 닫으면 다시 볼 수 없습니다.</b> 학생에게 알려 주세요.</p>
    <p class="diag-code" data-testid="diag-code" aria-label="입장 코드">${code.slice(0, 4)} ${code.slice(4)}</p>
    ${noQ(questions)}
    <p class="note">기한: ${ymdhm(exp)}까지 · 응시 화면 주소: ${examUrl()}</p></div>
    <div class="df"><div class="sp"></div><button class="btn pri" @click=${close}>확인</button></div>`, { size: "s", leave: null });
}

/** [이 PC에서 응시 시작]: 선생님 로그인을 끝내고 이 PC 를 응시 화면(?diag=1)으로. 코드는 주소에 넣지 않는다(학생이 넣음) */
async function thisPc(): Promise<void> {
  if (!(await ask("이 PC에서 응시 시작", "선생님 로그인을 끝내고 이 PC 를 응시 화면으로 바꿉니다. 학생이 입장 코드와 이름을 넣고 시험을 봅니다. 관리 화면으로 돌아오려면 다시 로그인하세요.", "로그아웃하고 응시 화면으로"))) return;
  try { await api("logout"); } catch { /* 로그아웃 요청이 실패해도 이 PC 의 로그인은 지운다 */ }
  token.clear(); googleSignOut();
  location.href = examUrl(); // 화면을 새로 불러와 앞서 보던 자료를 메모리에서 모두 지운다
}

/** 입장 코드 발급 창(응시 관리 머리 · 왼쪽 위 칸 단추) */
export function issueDialog(app: App): void {
  const f = { taker_name: "", grade: S.papers?.find((p) => p.id === S.pid)?.target_grade ?? "", class_name: "", hours: "2" };
  const sv = busyFlag(), keys = lostKeys(KEYS); // 답을 못 받고 값을 고쳐 다시 누르면 앞서 들어간 발급 줄이 고쳐지고 새 코드가 온다
  let err = "", rd: (() => void) | null = null;
  void loadClasses(app.ws, () => rd?.(), true); // 등록 학급 — 받으면 창을 다시 그림
  // 목록은 이 메뉴를 열 때 받은 것이라, 문항이 0개로 보이면 지금도 그런지 새로 받아 본다(다른 분이 그사이 넣었으면 알림을 거둠). 발급한 뒤에는 서버가 그때 센 수로 코드 창이 알린다
  const left = () => paperOf(S.pid)?.q_count;
  if (left() === 0) void loadPapers(app).then(() => rd?.());
  openDialog("입장 코드 발급", (close, redraw) => { rd = redraw; return html`<div class="db"><div class="form">
    <label class="fld full"><span>응시자 이름</span><input data-testid="diag-taker" data-max="40" .value=${live(f.taker_name)} @input=${(e: Event) => { f.taker_name = (e.target as HTMLInputElement).value; redraw(); }}></label>
    ${gradeField({ value: f.grade, testid: "diag-issue-grade", onPick: (v) => { f.grade = v; if (f.class_name && !classesOf(v).some((c) => c.name === f.class_name)) f.class_name = ""; redraw(); } })}
    ${classField({ grade: f.grade, value: f.class_name, label: "학급(있으면)", testid: "diag-issue-class", onPick: (v) => { f.class_name = v; redraw(); } })}
    <label class="fld"><span>코드 기한(시간)</span><input type="number" min="1" max="72" inputmode="numeric" .value=${live(f.hours)} @input=${(e: Event) => { f.hours = (e.target as HTMLInputElement).value; }}></label>
    <p class="fld full note">학생은 고칠 수 없습니다. 이름은 학생이 입장할 때 넣는 이름과 같아야 합니다(띄어쓰기는 보지 않음).</p>
    ${noQ(left())}
    ${err ? html`<div class="fld full diag-err" role="alert">${err}</div>` : nothing}
  </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" data-testid="diag-issue-go" ?disabled=${sv.busy || !f.taker_name.trim()} @click=${async () => {
      const v = { paper_id: S.pid, taker_name: f.taker_name.trim(), grade: f.grade.trim(), class_name: f.class_name.trim(), hours: Number(f.hours) || 2 };
      err = "";
      try {
        const r = await sv.run(redraw, () => api<List & { code?: string; expires_at?: string; again?: boolean; q_count?: number }>("diagSessionIssue", { ...v, want: C.want, ...keys.of(v) }));
        if (!r) return;
        keys.done(v); took(app, v.paper_id, r); close();
        if (r.code) showCode(v.taker_name, r.code, r.expires_at ?? "", false, r.q_count);
        else toast("앞서 발급한 코드가 있습니다. 코드를 잃었으면 그 코드를 못 쓰게 한 뒤 새로 발급하세요.", "bad");
      } catch (e) { err = errMsg(e); keys.lost(v, refused(e)); if (e instanceof ApiError && e.sent) void load(app); redraw(); }
    }}>발급</button></div>`; }, { leave: savingLeave(() => sv.busy), lock: () => sv.busy });
}
