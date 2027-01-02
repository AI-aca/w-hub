// 입시 › 학생 한 명 — 생기부 올리기 칸(반영 학기 + PDF, 20MB)과 작업 진행 표시. 6-3.
// 원본(생기부분석 viewStudent #run): 업로드 → ① PDF를 텍스트로 → ② 근거 추출·채점 → ③ 조언, '진단에는 2~5분 걸립니다. 창을 닫지 말고 기다려 주세요.'
// W-HUB: 파일은 브라우저가 비공개 저장소에 바로 올리고(올리는 동안만 창 닫기 경고), 나머지는 서버 작업(core.jobs)이 한 번에 한 단계씩 한다.
//   진행은 3초마다 서버에 묻고(공용 주기 장치 every), 그 물음이 다음 단계를 시작한다(원본처럼 화면이 단계를 부름, 52번 4-4 D-8).
//   그래서 창을 닫으면 지금 단계까지만 하고 쉬며, 이 학생 화면을 다시 열면(누구든) 그 단계부터 이어진다.
//   멈추면(실패) [다시 시작]으로 바로 다시 한다(이미 끝난 단계는 다시 하지 않음).
import { html, nothing, type TemplateResult } from "lit-html";
import { diagStarted, REC_ACT } from "../../shared/core/rec_words";
import { api, ApiError, putFile } from "../../shared/core/api";
import { filePick } from "../../shared/ui/file_pick";
import { stuSlot } from "../../shell/stuslot";
import { ask, errMsg, every, inBackground, leavingPage, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { admGo, admHref, onlyHere, parseRoute } from "../../shared/core/route";
import { D, type FileRow, type Job, L, label, loadDiag, loadList, loadStudent, openStudent, REC_MAX, type Row, type Stage, STAGE_KO, type StudentResp, TERM_UP } from "./state";
import { STAGES_A } from "./stagepick";
import { aiWhy, blockOf } from "./ailock";
import { aiStarting, startOnce } from "./recview";
import { ownerOk, whyText } from "./owner";
import { askShort, fileShortTerms } from "./termcheck";

type Up = typeof D.up;
/** 저장소에 오르는 중인 것(학생 번호 → 그 창의 값). 창을 닫아도 끝까지 오르고, 여러 학생 것이 함께 오를 수 있다(할 일 157번) */
const RUN = new Map<string, Up>();
/** 지금 열린 올리기 창 — 닫았다 다시 연 창도 앞서 누른 올리기가 끝나면 다시 그린다 */
let live: { u: Up; redraw: () => void } | null = null;
/** 그 학생의 올리기 칸 값: 오르는 중이면 그것('올리는 중'이 보이고 두 번 올리지 않게) */
export const openUp = (sid: string): void => { D.up = RUN.get(sid) ?? D.up; D.up.open = true; };
/** 파일 크기(MB, 소수 한 자리). 한도를 넘은 파일은 올림 — 조금 넘은 파일이 이름 옆에는 '20.0MB', 안내에는 '지금 20.1MB'로 나오지 않게 */
const mbOf = (n: number): string => (n > REC_MAX ? Math.ceil(n / 1024 / 1024 * 10) / 10 : n / 1024 / 1024).toFixed(1);
/** 저장소에 올렸는데 등록 응답을 못 받은 파일(항목 128 L11): 같은 파일을 다시 올리면 새로 올리지 않고 같은 위치로 다시 등록한다.
 *  서버(admRecordAdd)는 같은 위치면 새 줄 없이 앞 등록을 알려 준다(again) — 파일이 둘이 되지 않는다 */
const SENT = new WeakMap<File, { sid: string; stage: string; diagnose: boolean; path: string }>();
/** 작업공간 B 같은 파일 다시 진단 확인 창(제목·글·단추) — 파일 줄 [다시 진단](foreign_record.ts)과 멈춘 작업 [다시 시작]이 같이 쓴다 */
export const FO_REDO_ASK = ["다시 진단", "이 생기부 파일은 이미 진단했습니다. 다시 진단하면 AI 요금이 한 번 더 들고, 새 진단이 진단 기록에 하나 더 남습니다(이전 진단은 그대로). 다시 진단할까요?", "다시 진단"] as const;
addEventListener("beforeunload", (e) => { if (RUN.size && !leavingPage()) { e.preventDefault(); e.returnValue = ""; } });

/** [생기부 올리기] 창(항목 117 — 생기부 목록 줄 끝 · 학생 한 명 생기부 진단 탭이 같은 창을 쓴다). 칸은 uploadCard 그대로(반영 학기 1-2·2-1·2-2·3-1까지 + PDF).
 *  올리면(또는 [닫기]) 창을 닫고 목록을 새로 읽는다. 진단 진행은 이 학생 화면·목록 줄의 '진단 중'으로 보인다(창을 닫아도 진행 확인은 이어짐 — watchJob).
 *  file = 목록에서 먼저 고른 PDF(pickThenOpen — 창이 그 파일을 든 채 열림, 창 안 [다른 파일 고르기]로 바꿀 수 있음) · again = 다시 올리기(창 제목 '생기부 다시 올리기') */
export function openUploadDialog(app: App, sid: string, name: string, file: File | null = null, again = false): void {
  const sub = Object.create(app) as App;
  // 학생 자료(잠금 판정 ready 포함)가 창을 연 뒤에 오면 창도 다시 그린다 — 앞에는 화면만 다시 그려 창의 AI 단추가 잠기지 않은 채 남았다
  openStudent(sub, sid);
  const going = RUN.get(sid), u: Up = D.up = going ?? { open: true, stage: "", file, err: "", busy: "" };
  if (going && file) toast("앞서 고른 파일을 올리는 중입니다. 끝난 뒤 다시 올려 주세요.", "bad");
  let shut = false;
  openDialog(`${name} ${again ? REC_ACT.reup : REC_ACT.up}`, (close, redraw) => {
    sub.redraw = () => { redraw(); app.redraw(); };
    if (!shut) live = { u, redraw };
    if (!u.open && !shut) { shut = true; queueMicrotask(close); if (L.data) void loadList(app); }
    // 잠김 까닭 한 줄(학생 화면 카드와 같은 판정 — 입시 둘러보기 117): A 관리는 PDF 읽기·진단, 그 밖(A 입력·B)은 PDF 읽기
    const rd = D.data?.ready, fo = app.ws === "yonsei", admin = can(app, "admission", "admin");
    const why = blockOf(rd && (admin && !fo ? [rd.parse, rd.diag] : [rd.parse]), D.data?.ai);
    return html`<div class="db" style="min-width:min(560px,86vw)">${u.open ? html`${aiWhy(sub, why, UP_OFF)}${uploadCard(sub, sid, u)}` : nothing}</div>`;
  }, { leave: (how) => (u.busy === CHECKING && how === "move" // 아직 올리기 전 — '저장은 끝까지 됩니다'가 아니다(할 일 142번)
    ? { msg: "생기부의 학기를 확인하는 중입니다. 옮긴 뒤 빠진 학기가 보이면 올리지 않고 알립니다.", go: "옮기기", stay: "기다리기" } : savingLeave(() => !!u.busy)(how)), onClose: () => { shut = true; if (live?.u === u) live = null; } });
}

const UP_OFF = "AI 키가 아직 없어 올리기·진단을 할 수 없습니다. 원장님이 서버 설정에 직접 넣으면 쓸 수 있습니다.";
/** win = 창이 쥔 값(없으면 학생 화면 안의 칸). 창 안은 bare(위 구분선·빈 줄 없이 — 창 제목 밑줄과 겹쳐 빈 줄로 보이던 것, 입시 둘러보기 117) */
export function uploadCard(app: App, sid: string, win?: Up): TemplateResult {
  // 작업공간 B(외고·국제고, 7-D): 학기 고르기 없음(서버가 '생기부 전체'로 둠) · 올리면 PDF 읽기까지 · 진단은 파일 줄의 [진단](관리)
  if (app.ws === "yonsei") return foUploadCard(app, sid, win);
  const u = win ?? D.up, bare = !!win, admin = can(app, "admission", "admin"), rd = D.data?.ready; // 잠금 = 서버 판정(ailock.ts) — 까닭 줄은 학생 화면 카드에
  // 반영 학기는 빈 칸에서 시작(미리 골라 두지 않음 — stagepick.ts). 앞서 올린 것이 있으면 그 학기를 칸 아래 글로만
  const last = D.id === sid ? [...D.data?.files ?? []].sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0] : undefined;
  return html`<div style=${bare ? "" : "margin-top:14px;padding-top:14px;border-top:1px solid var(--line)"} aria-label="생기부 올리기">
    <div class="form" style="grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))">
      <label class="fld"><span>이 생기부에 어느 학기까지 적혀 있나요</span>
        <select aria-label="반영 학기" .value=${u.stage} @change=${(e: Event) => { u.stage = (e.target as HTMLSelectElement).value as Stage; app.redraw(); }}>
          <option value="">고르세요</option>${STAGES_A.map((k) => html`<option value=${k} ?selected=${u.stage === k}>${STAGE_KO[k]}</option>`)}</select>
        ${last ? html`<small class="note" data-testid="last-stage">앞서 올린 생기부: ${TERM_UP[last.stage]} · ${ymd(last.uploaded_at)}</small>` : nothing}</label>
      <div class="fld"><span>올릴 생기부 PDF</span>
        <div>${filePick({ name: "생기부 PDF", accept: "application/pdf,.pdf", disabled: !!u.busy, label: u.file ? "다른 파일 고르기" : "PDF 고르기",
          hint: u.file ? `${u.file.name} (${mbOf(u.file.size)}MB)` : "20MB까지", onFiles: (fs) => { u.file = fs[0]; u.err = ""; app.redraw(); } })}</div></div>
    </div>
    ${u.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${u.err}</div>` : nothing}
    ${u.busy ? html`<div class="note" role="status" style="margin-top:8px">${u.busy}</div>` : nothing}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      ${admin ? html`<button class="btn pri" ?disabled=${!!u.busy || !!blockOf(rd && [rd.parse, rd.diag], D.data?.ai)} @click=${() => run(app, sid, true, u, bare)}>올리고 진단하기</button>` : nothing}
      <button class=${admin ? "btn" : "btn pri"} ?disabled=${!!u.busy || !!blockOf(rd && [rd.parse], D.data?.ai)} @click=${() => run(app, sid, false, u, bare)}>올리기</button>
    </div>
    <p class="note" style="margin:8px 0 0">${admin ? "진단 2~5분 · 올리는 동안 창을 닫지 마세요(진단은 다시 열면 이어집니다). [올리기]는 PDF 읽기까지만 합니다." : "올리면 PDF 읽기까지 합니다 · 진단은 관리 권한 선생님이 합니다 · 올리는 동안 창을 닫지 마세요."}</p>
  </div>`;
}

function foUploadCard(app: App, sid: string, win?: Up): TemplateResult {
  const u = win ?? D.up, bare = !!win;
  // 카드 본문 맨 위에 열리므로 윗줄 대신 아랫줄로 파일 표와 나눈다(카드 머리 밑줄과 겹쳐 보이지 않게, 검수 참고)
  return html`<div style=${bare ? "" : "padding-bottom:12px;border-bottom:1px solid var(--line)"} aria-label="생기부 올리기">
    <div class="fld"><span>생기부 PDF (3학년 1학기까지의 성적·출결이 들어간 최종 생기부)</span>
      <div>${filePick({ name: "생기부 PDF", accept: "application/pdf,.pdf", disabled: !!u.busy, label: u.file ? "다른 파일 고르기" : "PDF 고르기",
        hint: u.file ? `${u.file.name} (${mbOf(u.file.size)}MB)` : "20MB까지", onFiles: (fs) => { u.file = fs[0]; u.err = ""; app.redraw(); } })}</div></div>
    ${u.err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${u.err}</div>` : nothing}
    ${u.busy ? html`<div class="note" role="status" style="margin-top:8px">${u.busy}</div>` : nothing}
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      <button class=${bare ? "btn pri" : "btn"} ?disabled=${!!u.busy || !!blockOf(D.data?.ready && [D.data.ready.parse], D.data?.ai)} @click=${() => run(app, sid, false, u, bare)}>올리기</button>
      ${bare ? nothing : html`<button class="btn" ?disabled=${!!u.busy} @click=${() => { Object.assign(u, { open: false, stage: "", file: null, err: "" }); app.redraw(); }}>올리기 닫기</button>`}
    </div>
    <p class="note" style="margin:8px 0 0">올리면 PDF 읽기까지 합니다(1~2분). 진단은 관리 권한이 있는 선생님이 [진단]으로 합니다. 파일을 올리는 동안에는 창을 닫지 마세요.</p>
  </div>`;
}

const CHECKING = "생기부의 학기를 확인하는 중…";
/** 올리기: 확인 → 올릴 주소 → 저장소에 바로 올림 → 등록(서버가 작업 시작). 작업공간 B 는 학기 없이(서버가 '생기부 전체') */
async function run(app: App, sid: string, diagnose: boolean, u: Up, bare: boolean): Promise<void> {
  const fo = app.ws === "yonsei";
  u.err = "";
  if (!fo && !u.stage) { u.err = "올릴 생기부의 학기를 고르세요."; app.redraw(); return; }
  if (!u.file) { u.err = "PDF 파일을 고르세요."; app.redraw(); return; }
  if (u.file.size > REC_MAX) { u.err = `파일이 20MB를 넘습니다(지금 ${mbOf(u.file.size)}MB). 용량을 줄여 주세요.`; app.redraw(); return; }
  if (!/\.pdf$/i.test(u.file.name) && u.file.type !== "application/pdf") { u.err = "PDF 파일만 올릴 수 있습니다."; app.redraw(); return; }
  const stage = fo ? "ALL" : u.stage as Stage, file = u.file, here = onlyHere(), name = D.data && D.id === sid ? label(D.data.student) : "고른";
  if (diagnose && !fo) { // 고른 반영 학기보다 PDF 의 학기가 모자라면 올리기 전에 한 번 묻는다(막지 않음)
    u.busy = CHECKING; app.redraw();
    const short = await fileShortTerms(file, stage);
    if (short.length && !here()) { // 읽는 사이 옮김: 옮긴 화면 위에 묻지 않고 알린다. 그사이 다른 학생의 올리기 창을 열었으면 그 창의 표시는 두고
      if (u.file === file) u.busy = "";
      leftTerms(name, short, "생기부를 올리지 않았습니다"); app.redraw(); return;
    }
    if (short.length && await askShort(short, stage) !== "go") { u.busy = ""; app.redraw(); return; }
  }
  u.busy = "원본 올리는 중…"; RUN.set(sid, u); app.redraw();
  try {
    let sent = SENT.get(file);
    if (!(sent && sent.sid === sid && sent.stage === stage && sent.diagnose === diagnose)) {
      const p = await api<{ path: string; url: string }>("admUploadUrl", { student_id: sid, stage, size: file.size, diagnose });
      await putFile(p.url, file);
      SENT.set(file, sent = { sid, stage, diagnose, path: p.path });
    }
    const r = await api<{ job_id: string | null; again?: boolean }>("admRecordAdd", { student_id: sid, stage, path: sent.path, diagnose, src_name: file.name });
    SENT.delete(file); RUN.delete(sid);
    Object.assign(u, { open: false, stage: "", file: null, busy: "" });
    toast(r.again ? "이미 올라간 파일입니다(앞서 보낸 것이 들어가 있었습니다). 이어서 진행합니다." : diagnose ? `올렸습니다. ${diagStarted(app.ws === "yonsei")}` : "올렸습니다. PDF 읽기를 시작했습니다.", "ok");
    if (r.job_id) watchJob(app, sid, r.job_id);
    if (D.id === sid) await loadStudent(app, sid); // 그사이 다른 학생을 열었으면 그 학생 화면을 비우지 않게
  } catch (e) {
    u.err = errMsg(e); u.busy = "";
    // 창을 닫았거나 다른 학생 · 다른 화면으로 옮겼으면 칸에 적은 까닭이 보이지 않는다 — 올라간 줄 알지 않게 학생 이름과 함께 [닫기]까지 남긴다
    const at = parseRoute(), inCard = !bare && D.up === u && at.menu === "record" && at.parts[0] === sid;
    if (live?.u !== u && !inCard) toast(`${name} 학생의 생기부: ${u.err}`, "bad", { away: true, keep: true });
    // 서버가 4xx 로 확실히 거절했으면 올린 위치를 잊는다 — 다음 [업로드]는 새 위치로 다시 올린다(같은 실패를 되풀이하지 않게, #168 확인 검수 N7).
    // 연결 끊김·시간 초과(0)·서버 오류(5xx)는 등록됐을 수도 있으니 지금처럼 같은 위치로 다시 등록한다(서버가 같은 위치면 앞 등록을 알려 줌)
    if (e instanceof ApiError && e.status >= 400 && e.status < 500) SENT.delete(file);
  }
  RUN.delete(sid);
  app.redraw(); live?.redraw();
}

/** 파일 줄의 [이 학생 것이 맞음](owner.ts) — 남긴 뒤 이 학생 자료를 새로 읽어 [진단]이 나오게 */
export function ownFile(app: App, f: FileRow): Promise<void> {
  return startOnce(app, async () => {
    if (!D.data || !await ownerOk(f.id, whyText(f, D.data.student.name, D.data.student.school_name))) return;
    if (D.job?.result?.owner_ask) D.job = null;
    await loadStudent(app, D.id);
    app.redraw();
  });
}

/** 답을 기다리는 사이 화면을 옮겨 '반영 학기 확인'을 묻지 못했다(할 일 142번) — 하지 않은 일이라 [닫기]까지 남긴다 */
const leftTerms = (name: string, short: string[], what: string): void =>
  toast(`${name} 학생: 생기부 글에 ${short.join(" · ")} 내용이 보이지 않는데 화면을 옮기셔서 묻지 못했습니다. ${what}.`, "bad", { away: true, keep: true });
type Started = { job_id: string; running?: boolean; short_terms?: undefined } | { short_terms: string[]; stage: Stage };
/** 이미 올린 파일로 진단 시작. 고른 반영 학기보다 글의 학기가 모자라면 한 번 묻고, [반영 학기 다시 고르기]면 다시 올리기 창을 연다(파일의 학기는 올릴 때 정해짐).
 *  돌려줌 = 시작한 작업, 시작하지 않았으면 null */
async function startChecked(app: App, sid: string, name: string, body: Record<string, unknown>, here: () => boolean): Promise<{ job_id: string; running?: boolean } | null> {
  const r = await api<Started>("admDiagStart", { ...body, check: true });
  if (!r.short_terms) return r;
  if (!here()) { leftTerms(name, r.short_terms, "진단을 시작하지 않았습니다"); return null; }
  const v = await askShort(r.short_terms, r.stage);
  if (v === "go") return await api<{ job_id: string; running?: boolean }>("admDiagStart", body);
  if (v === "pick") openUploadDialog(app, sid, name, null, true);
  return null;
}

/** 이미 올린 파일로 진단(관리) 또는 PDF 다시 읽기(입력) */
export function startDiag(app: App, f: FileRow, diagnose: boolean): Promise<void> {
  const sid = D.id, here = onlyHere(), who = D.data?.student; // 누른 때의 학생 — 답을 기다리는 사이 다른 학생을 열 수 있다
  return startOnce(app, async () => {
    // 이미 진단한 파일을 다시 진단하기는 확인을 거친 뒤에만(서버도 redo 없이는 막음 — 같은 파일 두 번 진단 막기, PR #53 검수)
    const redo = diagnose && f.diagnosed;
    if (redo && !await ask("다시 진단", "이 생기부 파일은 이미 진단했습니다. 다시 진단하면 AI 요금이 한 번 더 들고, 새 진단이 진단 기록에 하나 더 남습니다(이전 진단은 그대로). 다시 진단할까요?", "다시 진단")) return;
    try {
      const body = { record_file_id: f.id, diagnose, ...(redo ? { redo: true } : {}) };
      const r = diagnose && who ? await startChecked(app, sid, label(who), body, here) : await api<{ job_id: string; running?: boolean }>("admDiagStart", body);
      if (!r) return;
      toast(r.running ? "이 파일은 이미 진단 중입니다. 진행 상황을 이어서 보여 드립니다." : diagnose ? diagStarted(app.ws === "yonsei") : "PDF 읽기를 시작했습니다.", "ok");
      watchJob(app, sid, r.job_id);
      app.redraw();
    } catch (e) {
      toast(errMsg(e), "bad");
      // 그사이 다른 선생님이 진단했거나 이미 읽은 파일: 목록을 새로 읽어 [다시 진단] · [진단]으로 바뀌게
      if (e instanceof ApiError && (e.code === "already_diagnosed" || e.code === "already_text") && D.id) { await loadStudent(app, D.id); app.redraw(); }
    }
  });
}

/** 생기부 목록(작업공간 A) 칸 가르기(항목 117 — 한 칸에는 한 가지 종류): [할 일] 칸의 주된 단추 하나 · [생기부 원본] 칸의 '다시 올리기' 링크 */
const upBtn = (app: App, r: Row, t: string, cls: string, aria?: string) => {
  const ai = !!L.data?.ai;
  return html`<button class=${cls} data-act="record-up" ?disabled=${!ai} title=${ai ? "" : "AI 키가 없어 쓸 수 없습니다"} aria-label=${aria ?? t} @click=${(e: Event) => { e.stopPropagation(); pickThenOpen(app, r); }}>${t}</button>`;
};
/** 목록 줄의 [생기부 올리기](작업공간 A, 누름 수 줄이기 — docs/화면짜임/생기부_누름수.md · 총괄 msg_5cc91d41c578 2): 누르면 바로 PDF 고르기 창 →
 *  고르면 그 파일이 든 [생기부 올리기] 창(반영 학기는 창에서 고름 · 창 안 [다른 파일 고르기]로 바꿀 수 있음) → [올리고 진단하기].
 *  고르기를 그만두면 아무것도 열지 않는다. PDF 읽기가 잠겼거나(까닭은 창 안에) 작업공간 B 면 전처럼 창부터 연다. */
function pickThenOpen(app: App, r: Row): void {
  const name = label(r);
  if (app.ws === "yonsei" || blockOf(L.data?.ready && [L.data.ready.parse], L.data?.ai)) { openUploadDialog(app, r.student_id, name); return; }
  // 앞에서 고르기를 그만둔 칸(취소 알림이 오지 않는 브라우저)이 남지 않게 지우고 새로 단다 — 취소하면 D.up 등 아무것도 바뀌지 않음
  for (const old of document.querySelectorAll("input[data-up-pick]")) old.remove();
  const inp = document.createElement("input");
  Object.assign(inp, { type: "file", accept: "application/pdf,.pdf", hidden: true });
  inp.dataset.upPick = "1";
  inp.setAttribute("aria-label", "생기부 PDF 고르기");
  const done = () => inp.remove();
  inp.addEventListener("change", () => { const fl = inp.files?.[0]; done(); if (fl) openUploadDialog(app, r.student_id, name, fl); }, { once: true });
  inp.addEventListener("cancel", done, { once: true });
  document.body.append(inp);
  inp.click();
}
/** 진단 없는 줄의 주된 단추: 파일이 없으면 [생기부 올리기], 있으면 [진단하기](진단은 입시 관리자만 — 아니면 빈칸) */
export function diagMainBtn(app: App, r: Row): TemplateResult | typeof nothing {
  if (!r.files) return upBtn(app, r, "생기부 올리기", "btn sm");
  if (!can(app, "admission", "admin")) return nothing;
  if (r.short_text) return html`<span class="note" data-act="record-short">글자가 너무 짧아 진단할 수 없음</span>`; // 작업공간 B: 읽은 글이 너무 짧은 파일 — 단추 대신 까닭만([다시 올리기]는 '생기부 올리기' 칸 — reupLink, 항목 117 점검 63)
  const ai = !!L.data?.ai;
  return html`<button class="btn sm" data-act="record-diag" ?disabled=${!ai || !!r.job || aiStarting()} title=${!ai ? "AI 키가 없어 쓸 수 없습니다" : r.job ? "진단 중입니다" : "올려 둔 생기부로 바로 진단합니다"}
    @click=${(e: Event) => { e.stopPropagation(); void diagLatest(app, r.student_id); }}>진단하기</button>`;
}

/** 목록 '생기부 올리기' 칸: 파일은 있고 아직 진단 전인 줄(글자가 너무 짧은 것 포함)의 [다시 올리기](학생 화면 생기부 탭으로) — 진단하기 칸에는 까닭만(항목 117 점검 63) */
export const reupLink = (app: App, r: Row): TemplateResult =>
  html`<a class="lnk" data-act="record-reup" href=${admHref(app.ws, r.student_id)}>다시 올리기</a>`;

/** 목록의 [진단하기](검수 Rv162 ②): 이 학생이 올린 생기부 가운데 아직 진단하지 않은 가장 최근 파일로 바로 진단을 시작하고 학생 화면으로 간다
 *  (학생 화면이 서버의 진행 중 작업 번호로 진행 상황을 이어 보여 줌). 읽은 PDF이 없으면 학생 화면에서 확인하게 안내 */
export function diagLatest(app: App, sid: string): Promise<void> {
  const here = onlyHere(); // 기다리는 사이 다른 화면으로 갔으면 끌고 가지 않는다(틀109)
  return startOnce(app, async () => {
    try {
      const d = await api<StudentResp>("admStudent", { student_id: sid });
      const f = d.files.filter((x) => x.has_text && !x.diagnosed).sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at))[0];
      if (f?.check === "ask") toast("올린 생기부의 이름 · 학교 확인이 필요합니다. 파일 줄에서 확인한 뒤 진단해 주세요.", "bad");
      else if (f) {
        const r = await startChecked(app, sid, label(d.student), { record_file_id: f.id, diagnose: true }, here);
        if (!r) return;
        toast(r.running ? "이 파일은 이미 진단 중입니다. 진행 상황을 이어서 보여 드립니다." : diagStarted(app.ws === "yonsei"), "ok");
      } else toast(`진단할 수 있는 파일이 없습니다(읽지 못한 PDF). 학생 화면에서 확인해 주세요.`, "bad");
      here(() => {
        D.id = ""; // 학생 화면을 새로 읽게(진행 중 작업을 이어 보임)
        admGo(app.ws, sid);
      });
    } catch (e) { toast(errMsg(e), "bad"); }
  });
}

/** 작업 진행 보기 시작(3초마다). 끝나면 학생 화면을 새로 읽고 새 진단을 고른다.
 *  sid = 그 작업의 학생(누른 때의 학생). 답을 기다리는 사이 다른 학생을 열었으면 켜지 않는다 — 그 학생 화면에 앞 학생의 진행 · 결과가 뜨지 않게. 그 학생을 다시 열면 서버가 준 작업 번호로 이어 보인다 */
export function watchJob(app: App, sid: string, id: string): void {
  if (D.id !== sid) return;
  D.jobStop?.();
  D.job = { id, kind: "", status: "queued", step: 0, steps: 1, message: "시작 대기", error: null, result: null, created_at: "", started_at: null, finished_at: null, now: "" };
  const tick = async (): Promise<boolean> => {
    if (D.id !== sid) return false;
    const j = (await api<{ job: Job }>("admJobGet", { job_id: id })).job;
    if (D.id !== sid) return false;
    D.job = j;
    if (j.status === "done" || j.status === "failed" || j.status === "stopped") {
      D.jobStop = null;
      if (j.status === "done") toast(j.message, j.result?.owner_ask ? "bad" : "ok"); else toast(j.error || j.message, "bad");
      await loadStudent(app, sid);
      stuSlot.changed?.(sid); // 서버에서 끝난 일이라 저장 수로는 모른다: 탭 이름 아래 '진단 전' → '진단 월.일'
      const did = Number(j.result?.diagnosis_id ?? 0);
      // 작업공간 B 의 AI 자동 채점 결과는 [생기부 채점] 화면이 새로 읽는다(foreign_basis.ts) — 400점 진단 요약은 없음
      if (did && j.kind !== "record_fo" && D.id === sid) await loadDiag(app, did); // 새로 받는 사이 다른 학생을 열었으면 그 학생 화면에 이 결과를 싣지 않는다
      if (L.data) void loadList(app); // 목록 줄의 '진단 중'·점수를 바로 바꾼다(목록에서 올린 경우, 항목 117)
      app.redraw();
      return false;
    }
    app.redraw();
    return true;
  };
  // 첫 확인도 3초 확인과 같은 배경 요청: 학생 화면을 그리며 부르므로 방금 누른 링크의 요청으로 잡히면(admJobGet 은 저장 동작) 그 링크가 다시 누름 막음으로 묶였다(내신 naesinPing 과 같은 꼴)
  void inBackground(() => tick()).then((go) => { if (go && D.id === sid && D.job?.id === id) D.jobStop = every(3000, tick); }).catch((e) => { toast(errMsg(e), "bad"); });
  app.redraw();
}

/** 진단 작업(작업공간 A 400점 진단 · 작업공간 B AI 자동 채점) — 다시 시작은 관리만 */
const isDiag = (j: Job) => j.kind === "record_diag" || j.kind === "record_fo";
/** 멈춘 작업을 다시 시작할 수 있는지(진단·AI 채점·조언 다시 만들기 = 관리, PDF 읽기만 = 입력) */
function restartable(app: App, j: Job): boolean {
  if (j.kind === "record_advice") return !!Number(j.result?.diagnosis_id ?? 0) && !!D.data?.ai && can(app, "admission", "admin");
  const fid = Number(j.result?.record_file_id ?? 0);
  return !!fid && !!D.data?.ai && can(app, "admission", isDiag(j) ? "admin" : "editor");
}
function restart(app: App, j: Job): Promise<void> {
  const sid = D.id; // 누른 때의 학생(startDiag 와 같음)
  return startOnce(app, async () => {
    try {
      if (j.kind === "record_advice") {
        const r = await api<{ job_id: string }>("admAdviceRedo", { diagnosis_id: Number(j.result?.diagnosis_id), seen: j.result?.advice_sum }); // 이 작업을 시작할 때의 조언 — 그사이 새로 만들어졌으면 서버가 막음
        toast("다시 시작했습니다.", "ok");
        watchJob(app, sid, r.job_id);
        return;
      }
      // 글자 바꾸기만 하던 작업: 멈춘 뒤에 글자가 이미 저장돼 있으면 할 일이 없다(재검수 낮음 2) — 새로 읽어 보고 쉬운 말로 알린다
      if (!isDiag(j) && sid) {
        await loadStudent(app, sid);
        if (D.data?.files.find((f) => f.id === Number(j.result?.record_file_id))?.has_text) {
          toast("이 파일은 이미 읽어 두었습니다. 다시 시작하지 않아도 됩니다.", "ok");
          D.job = null; app.redraw();
          return;
        }
      }
      // 작업공간 B AI 자동 채점: 이 파일로 이미 채점한 것이 있으면(다시 AI 채점이 멈춘 경우) [다시 AI 채점]과 같은 확인 뒤 redo(검수 L-1)
      let redo = false;
      if (j.kind === "record_fo" && sid) {
        await loadStudent(app, sid);
        if ((D.data?.files.find((f) => f.id === Number(j.result?.record_file_id))?.diagnosed ?? 0) > 0) {
          if (!await ask(...FO_REDO_ASK)) return;
          redo = true;
        }
      }
      const r = await api<{ job_id: string }>("admDiagStart", { record_file_id: Number(j.result?.record_file_id), diagnose: isDiag(j), ...(redo ? { redo: true } : {}) });
      toast("다시 시작했습니다.", "ok");
      watchJob(app, sid, r.job_id);
    } catch (e) { toast(errMsg(e), "bad"); }
  });
}

export function jobCard(app: App): TemplateResult {
  const j = D.job!, end = j.status === "done" || j.status === "failed";
  const pct = end ? 1 : Math.min(0.95, (j.step + 0.5) / Math.max(1, j.steps));
  const since = j.started_at && j.now ? Math.max(0, Math.round((Date.parse(j.now) - Date.parse(j.started_at)) / 1000)) : 0;
  const hold = !!j.result?.owner_ask, head = hold ? "확인 필요" : j.status === "done" ? "끝났습니다" : j.status === "failed" ? "멈췄습니다" : "진행 중";
  return html`<div class="card" style="margin-bottom:12px" aria-label="작업 진행" role="status"><div class="cb">
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <span class=${hold ? "chip warn" : j.status === "done" ? "chip ok" : j.status === "failed" ? "chip bad" : "chip info"}>${head}</span>
      <b>${j.status === "failed" ? j.error || j.message : j.message}</b>
      ${!end && since ? html`<span class="note">${Math.floor(since / 60)}분 ${since % 60}초 지남</span>` : nothing}
      <div class="sp" style="flex:1"></div>
      ${end ? html`<button class="btn sm" @click=${() => { D.job = null; app.redraw(); }}>진행 표시 닫기</button>` : nothing}
    </div>
    <progress aria-label="진행 정도" max="100" .value=${Math.round(pct * 100)} style="width:100%;margin-top:10px"></progress>
    ${end ? nothing : html`<div class="note">단계 ${Math.min(j.step + 1, j.steps)} / ${j.steps} · 이 창을 닫으면 멈춥니다. 이 학생 화면을 다시 열면 이어집니다.</div>`}
    ${j.status === "failed" ? html`<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">
      ${restartable(app, j) ? html`<button class="btn sm" ?disabled=${aiStarting()} @click=${() => void restart(app, j)}>다시 시작</button>` : nothing}
      <span class="note">${j.kind === "record_advice" ? "점수는 바뀌지 않습니다. 이전 조언은 그대로 있습니다." : "이미 끝난 단계(PDF 읽기 등)는 다시 하지 않습니다."}</span></div>` : nothing}
  </div></div>`;
}
