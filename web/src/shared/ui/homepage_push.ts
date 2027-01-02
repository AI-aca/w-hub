// [홈페이지로 보내기] 공용 확인 창(항목 99): 기출 분석(문항 리포트)·우수자 명단(내신 › 우수자 명단)이 같이 쓴다.
//   서버 호출은 부르는 쪽이 send 로 넘긴다(영역끼리 서로 가져다 쓰지 않게, 이 파일은 화면만). 창 안의 주 단추는 [보내기] 하나.
//   우수자 명단(exam_honors_list): 가린 이름·학교·학년·점수 표로 미리 보고, 동의를 체크해야 보낸다. 묶음 200명·모두 500명을 넘으면 막는다.
//   우수자 그림 보내기(exam_honors)는 그만둠(원장님 결정 2026-12-14): W-HUB 는 가린 명단 자료만 보내고 글·표는 홈페이지가 만든다.
import { html, nothing } from "lit-html";
import { noPicText } from "../core/nopic";
import type { LeaveAsk } from "./dialog";
import { ApiError } from "../core/api";
import { refused } from "./save_state";
import { ask, clearToast, openDialog, toast } from "./ui";

/** 보내기만 따로 주는 권한(DB 0046 의 영역 줄 homepage_push — 관리 › 계정·권한에서 켜고 끔). 원장 계정은 늘 됨. 메뉴가 아니다 */
export const PUSH_AREA = "homepage_push";
export const PUSH_DENIED = "홈페이지 보내기 권한이 있는 계정만 보낼 수 있습니다";
export const PUSH_OFF = "홈페이지 보내기 설정이 서버에 아직 없어 보낼 수 없습니다";
/** 보내기 단추를 잠글 까닭(없으면 빈 글): 권한 → 서버 설정. ready = naesinPick 의 push_ready */
export const pushNo = (allowed: boolean, ready: boolean | undefined): string => (!allowed ? PUSH_DENIED : ready === false ? PUSH_OFF : "");
const sendLeave = (busy: () => boolean) => (how: "close" | "move"): LeaveAsk | null => (busy()
  ? { msg: `보내는 중입니다. ${how === "close" ? "닫아도" : "옮겨도"} 보내기는 끝까지 됩니다.`, go: how === "close" ? "닫기" : "옮기기", stay: "기다리기" } : null);

/** 서버가 돌려주는 보내기 결과(받는 쪽 응답 중 화면에 쓰는 것만) */
export interface PushOutcome { deduplicated?: boolean; review_url?: string | null }
/** mark = 보낼 내용을 가르는 글(문항 · 총평). 답을 못 받은 뒤 고쳐 보내는지 보려고만 쓴다 */
export interface AnalysisPushInfo { mark: string; center: string; school: string; grade: string; year: number; semester: string; exam: string; subject: string; questions: number; comment: string; rows?: PushQuestion[] }
/** 함께 나갈 문항별 표 한 줄(서버 anaPushPreview 가 조립한 그대로). 문항별 분석을 보내도록 켰을 때만 온다 */
export interface PushQuestion { no: string; difficulty: string; form: string; type: string; unit: string; note?: string }

const NOTE = "학생 개인정보와 비고는 포함되지 않습니다. 홈페이지 검토 대기로 등록됩니다.";
const errText = (e: unknown): string => (e instanceof Error && e.message ? e.message : "보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
const row = (k: string, v: unknown) => html`<tr><th style="width:96px;text-align:left;font-weight:600;color:var(--ink2);padding:var(--sp-1) var(--sp-2);border-right:1px solid var(--line2);border-bottom:1px solid var(--line2)">${k}</th><td style="padding:var(--sp-1) var(--sp-2);border-bottom:1px solid var(--line2)">${v}</td></tr>`;
const table = (rows: [string, unknown][]) => html`<div class="tbox"><table style="width:100%;border-collapse:collapse">${rows.map(([k, v]) => row(k, v))}</table></div>`;

/** 답을 못 받은 보내기(시험마다 보낸 내용들 — 창을 닫았다 열어도 남는다). 같은 내용이면 보내기 번호가 같아 홈페이지가 하나로 받지만, 고쳐 보내면 번호가 달라 검토 대기에 둘이 된다 */
const LOST = new Map<string, Set<string>>();
/** 마지막 실패 알림 — 묻는 글을 가리지 않게 묻기 전에 지운다 */
let told = "";
const tell = (e: unknown): string => { told = errText(e); toast(told, "bad"); return told; };
/** 보내기 하나: 앞서 보낸 것의 답을 못 받았고 그 뒤 내용을 고쳤으면 먼저 묻는다(그만두면 null). start = 묻고 나서 정말 보내기 바로 전(보내는 중 표시). 홈페이지가 답하고 받지 않은 것은 들어가지 않은 것 */
async function sendOnce(key: string, mark: string, start: () => void, send: () => Promise<PushOutcome>): Promise<PushOutcome | null> {
  const l = LOST.get(key);
  if (told) { clearToast(told); told = ""; }
  if (l && !l.has(mark) && !(await ask("앞서 보낸 것이 들어갔을 수 있습니다",
    "앞서 보낸 것은 답을 받지 못해 홈페이지에 들어갔는지 알 수 없습니다. 내용을 고쳐 다시 보내면 홈페이지 검토 대기에 둘이 될 수 있습니다. 홈페이지에서 먼저 확인해 주세요.", "그래도 보내기"))) return null;
  start();
  try { const r = await send(); LOST.delete(key); return r; } catch (e) {
    if (!refused(e) && !(e instanceof ApiError && ["homepage_rejected", "not_configured"].includes(e.code))) LOST.set(key, new Set([...(LOST.get(key) ?? []), mark]));
    throw e;
  }
}

/** 검토 링크는 http·https 주소만(javascript: · data: 등은 버린다 — 검수 M-2, 서버도 같은 검사) */
export function safeHttpUrl(u: unknown): string | null {
  if (typeof u !== "string" || !u) return null;
  try { return /^https?:$/.test(new URL(u).protocol) ? u : null; } catch { return null; }
}
/** 보낸 뒤 창 아래: 결과 말 + 검토 화면 열기 */
function doneView(r: PushOutcome, what: string, close: () => void) {
  const link = safeHttpUrl(r.review_url);
  return html`<div class="db"><p style="margin:0 0 8px">${r.deduplicated ? `이미 같은 내용으로 보낸 ${what}입니다.` : "홈페이지 검토 대기로 보냈습니다."}</p>
      ${link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">홈페이지에서 검토하기</a>` : nothing}</div>
    <div class="df"><button class="btn pri" @click=${close}>닫기</button></div>`;
}

/** 함께 나갈 문항별 표: 사람이 읽고 보내게 줄을 다 보인다. 짧은 칸은 표 규칙대로 가운데, 긴 글(세부 내용)만 왼쪽에 줄바꿈 그대로.
 *  휴대폰 폭에서는 여섯 칸이 들지 않아 세부 내용을 그 문항 아랫줄에 둔다 — 옆으로 밀어야 보이면 읽지 않고 보내게 된다 */
const Q_COLS: [string, keyof PushQuestion, string][] = [["번호", "no", "white-space:nowrap"], ["난이도", "difficulty", "white-space:nowrap"], ["형태", "form", "white-space:nowrap"], ["유형", "type", "white-space:normal;overflow-wrap:anywhere;min-width:56px"], ["단원", "unit", "white-space:normal;overflow-wrap:anywhere;min-width:76px"]];
/** 휴대폰 폭에서 덧붙이는 꼴: 글자가 넓은 글꼴인 기기(폭 360)에서도 옆으로 넘치지 않게 번호('서술형 10')는 띄어 쓴 곳에서 꺾고 유형 · 단원을 더 좁힌다 */
const PHONE: Partial<Record<keyof PushQuestion, string>> = { no: ";white-space:normal;word-break:keep-all", type: ";min-width:44px", unit: ";min-width:56px" };
/** 세부 내용의 줄바꿈은 칸이 아니라 안쪽에서 지킨다(긴 글 칸 data-wrap 은 좁은 폭에서 칸의 줄바꿈 꼴을 덮는다) */
const noteText = (r: PushQuestion) => html`<div style="white-space:pre-line;overflow-wrap:anywhere">${r.note || "-"}</div>`;
const phoneMq = typeof matchMedia === "function" ? matchMedia("(max-width:767px)") : null;
let rowsRedraw: (() => void) | null = null;
phoneMq?.addEventListener("change", () => rowsRedraw?.());
function questionTable(rows: PushQuestion[]) {
  const phone = !!phoneMq?.matches, pad = "padding:4px 8px"; // 옆 여백은 hd-t 가 지킨다(공용 표 맞춤이 칸에 쓴 옆 여백을 비운다)
  return html`<p style="margin:12px 0 6px"><b>문항별 표 ${rows.length.toLocaleString()}문항이 함께 나갑니다.</b> 학생 이름이나 내부 글이 없는지 읽고 보내 주세요.</p>
      <div role="region" aria-label="함께 나갈 문항별 표"><div class="tbox"><table class="t hd-t" style="width:100%"><thead><tr>${[...Q_COLS.map(([h]) => h), ...(phone ? [] : ["세부 내용"])].map((h) => html`<th style="${pad};white-space:nowrap">${h}</th>`)}</tr></thead>
        <tbody>${rows.map((r) => html`<tr>${Q_COLS.map(([, k, st]) => html`<td style="${pad};${st}${phone ? `${PHONE[k] ?? ""};border-bottom:0` : ""}">${r[k] || "-"}</td>`)}${phone ? nothing : html`<td data-wrap style="${pad};min-width:200px">${noteText(r)}</td>`}</tr>
          ${phone ? html`<tr><td data-wrap colspan=${Q_COLS.length} style="padding:0 8px 8px;height:auto"><span class="note">세부 내용</span>${noteText(r)}</td></tr>` : nothing}`)}</tbody></table></div></div>`;
}

/** 기출 분석 보내기 확인 창. send = 서버 호출(예: api("anaPushHomepage", …)) */
export function openAnalysisPushModal(info: AnalysisPushInfo, send: () => Promise<PushOutcome>): void {
  let busy = false, err = "", done: PushOutcome | null = null;
  const all = [...noPicText(info.comment).trim()], comment = all.slice(0, 120).join("") + (all.length > 120 ? "…" : ""); // 보이는 것만 뗌(보내는 글은 서버가 저장본으로 만든다)
  const d = openDialog("홈페이지로 보내기", (close, redraw) => done ? doneView(done, "분석", close) : html`<div class="db">
      ${table([["센터", info.center], ["학교", info.school], ["학년", info.grade], ["시험", `${info.year}학년도 ${info.semester} ${info.exam}`], ["과목", info.subject],
        ["문항 수", `${info.questions.toLocaleString()}문항`], ["총평", comment || "-"]])}
      ${info.rows ? questionTable(info.rows) : nothing}
      <p class="note" style="margin:12px 0 0">${NOTE}</p>
      ${err ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${err}</p>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${busy} @click=${async () => {
        if (busy) return;
        const start = () => { busy = true; err = ""; redraw(); };
        try {
          done = await sendOnce(JSON.stringify(["분석", info.center, info.school, info.grade, info.year, info.semester, info.exam, info.subject]), info.mark, start, send);
          if (done) toast(done.deduplicated ? "이미 보낸 분석입니다." : "홈페이지로 보냈습니다.", "ok");
        } catch (e) { err = tell(e); }
        busy = false; redraw();
      }}>${busy ? "보내는 중…" : "보내기"}</button></div>`, { leave: sendLeave(() => busy), lock: () => busy, ...(info.rows ? { size: "l" as const, onClose: () => { rowsRedraw = null; } } : {}) });
  rowsRedraw = info.rows ? d.redraw : null; // 폭이 바뀌면(휴대폰을 돌림) 표 꼴을 다시 고른다
}

// ---- 우수자 명단(exam_honors_list) ----
/** 받는 쪽 상한(서버 lib/homepage_push.ts 와 같음): 묶음당 200줄 · 모두 500줄 */
export const LIST_GROUP_MAX = 200, LIST_TOTAL_MAX = 500;
export interface HonorsListRowView { name: string; school: string; grade: string; score: number }
export interface HonorsListInfo {
  center: string; year: number; semester: string; exam: string; subject: string; criteria: string; school: string; grade: string;
  groups: { label: string; rows: HonorsListRowView[] }[];
}
export interface HonorsListSend { caption: string; consent_checked: true }

/** 우수자 명단 보내기 확인 창: 가린 이름·학교·학년·점수 미리 보기 → 동의 체크 → [보내기]. 명단 자체는 서버가 성적 자료에서 다시 만든다(화면 명단은 보지 않음) */
export function openHonorsListPushModal(info: HonorsListInfo, send: (a: HonorsListSend) => Promise<PushOutcome>): void {
  let busy = false, consent = false, caption = "", err = "", done: PushOutcome | null = null;
  const total = info.groups.reduce((a, g) => a + g.rows.length, 0);
  const big = info.groups.filter((g) => g.rows.length > LIST_GROUP_MAX).map((g) => g.label);
  const over = big.length ? `${big.join("·")} 묶음이 ${LIST_GROUP_MAX}명을 넘어 보낼 수 없습니다. 묶음을 나눠(넣을 묶음 고르기) 따로 보내 주세요.`
    : total > LIST_TOTAL_MAX ? `모두 ${total.toLocaleString()}명이라 보낼 수 없습니다(최대 ${LIST_TOTAL_MAX}명). 넣을 묶음을 줄여 나눠 보내 주세요.` : "";
  const cell = "height:30px;padding:4px 8px"; // 낮은 줄: 명단이 길어도 아래 동의 칸 · 오류 글이 창 안에 보이게
  openDialog("홈페이지로 명단 보내기", (close, redraw) => {
    if (done) return doneView(done, "명단", close);
    const can = !over && total > 0 && consent && !busy;
    return html`<div class="db">
      ${table([["센터", info.center], ["학교", info.school], ["학년", info.grade], ["시험", `${info.year}학년도 ${info.semester} ${info.exam}`], ["과목", info.subject],
        ["기준", info.criteria], ["포함 인원", `${total.toLocaleString()}명 (${info.groups.map((g) => `${g.label} ${g.rows.length}`).join(" · ")})`]])}
      <div role="region" aria-label="보낼 명단 미리 보기" style="margin-top:12px"><div class="tbox">
        <table class="t" style="width:100%"><thead><tr>${["이름(가림)", "학교", "학년", "점수"].map((h) => html`<th style=${cell}>${h}</th>`)}</tr></thead>
        ${info.groups.map((g) => html`<tbody><tr><th colspan="4" style="${cell};background:var(--neutral-soft)">${g.label} · ${g.rows.length}명</th></tr>
          ${g.rows.map((r) => html`<tr><td style=${cell}>${r.name}</td><td style=${cell}>${r.school}</td><td style=${cell}>${r.grade}</td><td class="num" style=${cell}>${r.score}</td></tr>`)}</tbody>`)}
        </table></div></div>
      <p class="note" style="margin:6px 0 0">이름은 가려서(예: 김O현) 보냅니다. 실제 이름 보기를 켜 두었어도 보내는 명단은 가린 이름입니다. 보낼 때 서버가 성적 자료에서 명단을 다시 만듭니다.</p>
      ${over ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${over}</p>` : nothing}
      <label style="display:block;margin:12px 0 0"><span style="display:block;margin-bottom:4px;font-weight:600">설명(선택 입력, 300자까지)</span>
      <input type="text" style="width:100%" .value=${caption} placeholder="예: 2026학년도 1학기 중간고사 수학 우수자"
        @input=${(e: Event) => { caption = (e.target as HTMLInputElement).value; }}></label>
      <label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px"><input type="checkbox" .checked=${consent}
        @change=${(e: Event) => { consent = (e.target as HTMLInputElement).checked; redraw(); }}>
        <span>본인·학부모 동의를 받았습니다 (이름은 가려서 보냅니다)</span></label>
      <p class="note" style="margin:12px 0 0">${NOTE}</p>
      ${err ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${err}</p>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${!can} @click=${async () => {
        if (!can) return;
        if (busy) return;
        const start = () => { busy = true; err = ""; redraw(); };
        try {
          const text = caption.trim();
          done = await sendOnce(JSON.stringify(["명단", info.center, info.year, info.semester, info.exam, info.subject]), JSON.stringify([text, info.criteria, info.groups]), start, () => send({ caption: text, consent_checked: true }));
          if (done) toast(done.deduplicated ? "이미 보낸 명단입니다." : "홈페이지로 보냈습니다.", "ok");
        } catch (e) { err = tell(e); }
        busy = false; redraw();
      }}>${busy ? "보내는 중…" : "보내기"}</button></div>`;
  }, { leave: sendLeave(() => busy), lock: () => busy });
}
