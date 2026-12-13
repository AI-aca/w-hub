// [홈페이지로 보내기] 공용 확인 창(항목 99): 기출 분석(문항 리포트)·우수자 이미지가 같이 쓴다.
//   서버 호출은 부르는 쪽이 send 로 넘긴다(영역끼리 서로 가져다 쓰지 않게, 이 파일은 화면만).
//   우수자 이미지는 가명 그림만 만든다(makeImage 가 실제 이름 보기와 상관없이 가명으로 그려야 한다) — 미리 보기로 눈으로 확인하고, 동의를 체크해야 보낸다.
//   창 안의 주 단추는 [보내기] 하나. 5MB 를 넘는 그림은 보내기를 막고 범위를 줄이라고 안내한다.
//   우수자 명단(exam_honors_list): 가린 이름·학교·학년·점수 표로 미리 보고, 동의를 체크해야 보낸다. 묶음 200명·모두 500명을 넘으면 막는다.
import { html, nothing } from "lit-html";
import { openDialog, toast } from "./ui";
import { lastTheme, PUSH_IMAGE_MAX, type PushImage, rememberTheme, type Theme } from "./image_save";

/** 서버가 돌려주는 보내기 결과(받는 쪽 응답 중 화면에 쓰는 것만) */
export interface PushOutcome { deduplicated?: boolean; review_url?: string | null }
export interface AnalysisPushInfo { center: string; school: string; grade: string; year: number; semester: string; exam: string; subject: string; questions: number; comment: string }
export interface HonorsPushInfo { center: string; year: number; semester: string; exam: string; subject: string; people: number; school: string; grade: string }
export interface HonorsSend { caption: string; consent_checked: true; image: { mime: PushImage["mime"]; data_base64: string } }

const NOTE = "학생 개인정보와 내부 메모(비고)는 포함되지 않습니다. 홈페이지 검토 대기로 등록됩니다.";
const MIME_NAME: Record<PushImage["mime"], string> = { "image/webp": "WebP", "image/png": "PNG", "image/jpeg": "JPEG" };
/** 바이트 → '218 KB' · '4.2 MB' */
export const sizeText = (n: number): string => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024)).toLocaleString()} KB`);
const errText = (e: unknown): string => (e instanceof Error && e.message ? e.message : "보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.");
const row = (k: string, v: unknown) => html`<tr><th style="width:96px;text-align:left;font-weight:600;color:var(--ink2);padding:4px 8px 4px 0">${k}</th><td style="padding:4px 0">${v}</td></tr>`;
const table = (rows: [string, unknown][]) => html`<div class="tbox"><table style="width:100%;border-collapse:collapse">${rows.map(([k, v]) => row(k, v))}</table></div>`;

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

/** 기출 분석 보내기 확인 창. send = 서버 호출(예: api("anaPushHomepage", …)) */
export function openAnalysisPushModal(info: AnalysisPushInfo, send: () => Promise<PushOutcome>): void {
  let busy = false, err = "", done: PushOutcome | null = null;
  const comment = [...info.comment.trim()].slice(0, 120).join("") + ([...info.comment.trim()].length > 120 ? "…" : "");
  const d = openDialog("홈페이지로 보내기", (close, redraw) => done ? doneView(done, "분석", close) : html`<div class="db">
      ${table([["센터", info.center], ["학교", info.school], ["학년", info.grade], ["시험", `${info.year}학년도 ${info.semester} ${info.exam}`], ["과목", info.subject],
        ["문항 수", `${info.questions.toLocaleString()}문항`], ["총평", comment || "-"]])}
      <p class="note" style="margin:12px 0 0">${NOTE}</p>
      ${err ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${err}</p>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${busy} @click=${async () => {
        busy = true; err = ""; redraw();
        try { done = await send(); toast(done.deduplicated ? "이미 보낸 분석입니다." : "홈페이지로 보냈습니다.", "ok"); } catch (e) { err = errText(e); toast(err, "bad"); }
        busy = false; redraw();
      }}>${busy ? "보내는 중…" : "보내기"}</button></div>`);
  void d;
}

/** 우수자 이미지 보내기 확인 창. makeImage = 가명 그림 만들기(배경별), send = 서버 호출(예: api("naesinPushHonors", …)) */
export function openHonorsPushModal(info: HonorsPushInfo, makeImage: (theme: Theme) => Promise<PushImage>, send: (a: HonorsSend) => Promise<PushOutcome>): void {
  let theme = lastTheme(), img: PushImage | null = null, making = true, busy = false, consent = false, caption = "", err = "", done: PushOutcome | null = null;
  const d = openDialog("홈페이지로 보내기", (close, redraw) => {
    if (done) return doneView(done, "우수자 이미지", close);
    const over = !!img && img.bytes > PUSH_IMAGE_MAX;
    const can = !!img && !over && consent && !busy && !making;
    return html`<div class="db">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><span class="note">배경</span>
        ${(["light", "dark"] as Theme[]).map((t) => html`<button class="btn sm" aria-pressed=${t === theme ? "true" : "false"} ?disabled=${making || busy}
          style=${t === theme ? "border-color:var(--brand);color:var(--brand);font-weight:600" : ""} @click=${() => { if (t !== theme) { theme = t; rememberTheme(t); void make(); } }}>${t === "light" ? "흰 배경" : "검은 배경"}</button>`)}</div>
      <div style="min-height:120px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:8px;padding:8px;background:var(--neutral-soft)">
        ${making ? html`<span class="note">이미지를 만드는 중…</span>` : img ? html`<img src=${img.url} alt="보낼 이미지 미리 보기(가명)" style="max-width:100%;max-height:280px;display:block">` : html`<span class="note">이미지를 만들지 못했습니다.</span>`}</div>
      <p class="note" style="margin:6px 0 12px">이름은 가명(예: 김O현)으로만 들어갑니다. 실제 이름 보기를 켜 두었어도 보내는 이미지는 가명입니다.</p>
      ${table([["센터", info.center], ["학교", info.school], ["학년", info.grade], ["시험", `${info.year}학년도 ${info.semester} ${info.exam}`], ["과목", info.subject],
        ["포함 인원", `${info.people.toLocaleString()}명`], ["이미지", img ? `${MIME_NAME[img.mime]} · ${sizeText(img.bytes)} / 최대 5 MB` : "-"]])}
      ${over ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">이미지가 5 MB 를 넘어 보낼 수 없습니다. 고르는 범위(묶음·대상)를 줄여 다시 열어 주세요.</p>` : nothing}
      <label style="display:block;margin:12px 0 0"><span style="display:block;margin-bottom:4px;font-weight:600">설명(선택 입력, 200자까지)</span>
      <input type="text" maxlength="200" style="width:100%" .value=${caption} placeholder="예: 2026학년도 1학기 중간고사 수학 우수자"
        @input=${(e: Event) => { caption = (e.target as HTMLInputElement).value; }}></label>
      <label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px"><input type="checkbox" .checked=${consent}
        @change=${(e: Event) => { consent = (e.target as HTMLInputElement).checked; redraw(); }}>
        <span>본인·학부모 동의를 받았습니다 (가명 처리된 이미지만 전송됩니다)</span></label>
      <p class="note" style="margin:12px 0 0">${NOTE}</p>
      ${err ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${err}</p>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${!can} @click=${async () => {
        if (!img || !can) return;
        busy = true; err = ""; redraw();
        try {
          done = await send({ caption: caption.trim(), consent_checked: true, image: { mime: img.mime, data_base64: img.data_base64 } });
          toast(done.deduplicated ? "이미 보낸 이미지입니다." : "홈페이지로 보냈습니다.", "ok");
        } catch (e) { err = errText(e); toast(err, "bad"); }
        busy = false; redraw();
      }}>${busy ? "보내는 중…" : "보내기"}</button></div>`;
  });
  async function make() {
    making = true; img = null; err = ""; d.redraw();
    try { img = await makeImage(theme); } catch (e) { err = errText(e); }
    making = false; d.redraw();
  }
  void make();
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
  const cell = "padding:4px 8px;border-bottom:1px solid var(--line);text-align:left";
  openDialog("홈페이지로 명단 보내기", (close, redraw) => {
    if (done) return doneView(done, "명단", close);
    const can = !over && total > 0 && consent && !busy;
    return html`<div class="db">
      ${table([["센터", info.center], ["학교", info.school], ["학년", info.grade], ["시험", `${info.year}학년도 ${info.semester} ${info.exam}`], ["과목", info.subject],
        ["기준", info.criteria], ["포함 인원", `${total.toLocaleString()}명 (${info.groups.map((g) => `${g.label} ${g.rows.length}`).join(" · ")})`]])}
      <div role="region" aria-label="보낼 명단 미리 보기" style="margin-top:12px;max-height:280px;overflow:auto"><div class="tbox">
        <table style="width:100%;border-collapse:collapse"><thead><tr>${["이름(가림)", "학교", "학년", "점수"].map((h) => html`<th style=${cell}>${h}</th>`)}</tr></thead>
        ${info.groups.map((g) => html`<tbody><tr><th colspan="4" style="${cell};background:var(--neutral-soft)">${g.label} · ${g.rows.length}명</th></tr>
          ${g.rows.map((r) => html`<tr><td style=${cell}>${r.name}</td><td style=${cell}>${r.school}</td><td style=${cell}>${r.grade}</td><td style=${cell}>${r.score}</td></tr>`)}</tbody>`)}
        </table></div></div>
      <p class="note" style="margin:6px 0 0">이름은 가려서(예: 김O현) 보냅니다. 실제 이름 보기를 켜 두었어도 보내는 명단은 가린 이름입니다. 보낼 때 서버가 성적 자료에서 명단을 다시 만듭니다.</p>
      ${over ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${over}</p>` : nothing}
      <label style="display:block;margin:12px 0 0"><span style="display:block;margin-bottom:4px;font-weight:600">설명(선택 입력, 300자까지)</span>
      <input type="text" maxlength="300" style="width:100%" .value=${caption} placeholder="예: 2026학년도 1학기 중간고사 수학 우수자"
        @input=${(e: Event) => { caption = (e.target as HTMLInputElement).value; }}></label>
      <label style="display:flex;gap:8px;align-items:flex-start;margin-top:12px"><input type="checkbox" .checked=${consent}
        @change=${(e: Event) => { consent = (e.target as HTMLInputElement).checked; redraw(); }}>
        <span>본인·학부모 동의를 받았습니다 (이름은 가려서 보냅니다)</span></label>
      <p class="note" style="margin:12px 0 0">${NOTE}</p>
      ${err ? html`<p role="alert" style="margin:8px 0 0;color:var(--bad)">${err}</p>` : nothing}</div>
    <div class="df"><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${!can} @click=${async () => {
        if (!can) return;
        busy = true; err = ""; redraw();
        try {
          done = await send({ caption: caption.trim(), consent_checked: true });
          toast(done.deduplicated ? "이미 보낸 명단입니다." : "홈페이지로 보냈습니다.", "ok");
        } catch (e) { err = errText(e); toast(err, "bad"); }
        busy = false; redraw();
      }}>${busy ? "보내는 중…" : "보내기"}</button></div>`;
  });
}
