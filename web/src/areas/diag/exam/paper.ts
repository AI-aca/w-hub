// 응시 화면 ② 시험: 위 띠(시험지·남은 시간·푼 문항 수) · 왼쪽 지문·듣기(남은 듣기 횟수) · 오른쪽 문항(객관식·주관식·서술형 답) ·
//   문항 번호판·이전/다음 · [제출] 확인 창. 그리기만 한다(서버 부르기·시간 세기·저장은 exam.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { grow } from "../../../shared/ui/textbox";
import type { ExamBundle, ExamPaper, ExamQuestion } from "./types";

export interface PaperState {
  paper: ExamPaper; idx: number; answers: Record<string, string>;
  /** 남은 초(화면이 1초마다 줄임, 서버 값으로 다시 맞춤) */ remaining: number;
  /** 지금 울리는 듣기(묶음 id·주소) */ audio: { bundle: string; url: string } | null;
  audioBusy: boolean; confirm: boolean; submitting: boolean;
  /** 저장 상태 글(저장 중·저장 못 함) */ saveNote: string; err: string;
}
export interface PaperActions {
  go: (idx: number) => void;
  answer: (qid: string, v: string) => void;
  play: (bundleId: string) => void;
  askSubmit: () => void; cancelSubmit: () => void; submit: () => void;
}
const NUM = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
/** 보기 번호 글자 */
export const choiceMark = (label: "number" | "alpha", i: number): string => (label === "alpha" ? String.fromCharCode(65 + i) : NUM[i] ?? `${i + 1}.`);
/** 남은 시간 'MM:SS'(한 시간 넘으면 'H:MM:SS') */
export function clock(sec: number): string {
  const t = Math.max(0, Math.floor(sec)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}
export const answered = (s: PaperState): number => s.paper.questions.filter((q) => (s.answers[q.id] ?? "").trim() !== "").length;

function listen(b: ExamBundle, s: PaperState, on: PaperActions): TemplateResult {
  const left = Math.max(0, b.max_play - b.played), now = s.audio?.bundle === b.id ? s.audio : null;
  return html`<div class="dx-audio" role="group" aria-label="듣기">
    <button class="btn pri" ?disabled=${left <= 0 || s.audioBusy || s.submitting} @click=${() => on.play(b.id)}>${left <= 0 ? "듣기를 다 썼습니다" : s.audioBusy ? "불러오는 중…" : "듣기"}</button>
    <span class="dx-left" aria-live="polite">남은 듣기 <b>${left}</b> / ${b.max_play}번</span>
    ${now?.url ? html`<audio class="dx-player" src=${now.url} autoplay aria-label="듣기 소리"></audio>` : nothing}
  </div>`;
}

/** 왼쪽: 묶음(지문·그림·듣기) 또는 문항 자기 지문 */
function left(q: ExamQuestion, s: PaperState, on: PaperActions): TemplateResult {
  const b = q.bundle_id ? s.paper.bundles.find((x) => x.id === q.bundle_id) ?? null : null;
  if (!b && !q.passage && !q.image) return html`<div class="dx-pass dx-empty note">이 문항은 지문이 없습니다.</div>`;
  return html`<div class="dx-pass">
    ${b ? html`${b.title ? html`<h2 class="dx-sub">${b.title}</h2>` : nothing}${b.audio ? listen(b, s, on) : nothing}
      ${b.body ? html`<div class="dx-text">${b.body}</div>` : nothing}${b.image ? html`<img class="dx-img" src=${b.image} alt="묶음 그림">` : nothing}` : nothing}
    ${q.passage ? html`<div class="dx-text">${q.passage}</div>` : nothing}
  </div>`;
}

function input(q: ExamQuestion, s: PaperState, on: PaperActions): TemplateResult {
  const v = s.answers[q.id] ?? "", off = s.submitting;
  if (q.kind === "choice") {
    return html`<div class="dx-choices" role="radiogroup" aria-label=${`${q.no}번 보기`}>${q.choices.map((c, i) => {
      const key = String(i + 1);
      return html`<label class="dx-choice ${v === key ? "on" : ""}"><input type="radio" name=${`dx-${q.id}`} ?disabled=${off}
        .checked=${live(v === key)} @change=${() => on.answer(q.id, key)}><span class="dx-mark">${choiceMark(q.label, i)}</span><span>${c}</span></label>`;
    })}</div>`;
  }
  if (q.kind === "short") {
    return html`<input class="dx-short" aria-label=${`${q.no}번 답`} maxlength="200" autocomplete="off" spellcheck="false" ?disabled=${off}
      .value=${live(v)} @input=${(e: Event) => on.answer(q.id, (e.target as HTMLInputElement).value)}>`;
  }
  return html`<textarea ${grow()} class="dx-essay" aria-label=${`${q.no}번 답`} maxlength="4000" spellcheck="false" ?disabled=${off}
    .value=${live(v)} @input=${(e: Event) => on.answer(q.id, (e.target as HTMLTextAreaElement).value)}></textarea>
    <p class="note dx-count">${v.length}자</p>`;
}

function confirmBox(s: PaperState, on: PaperActions): TemplateResult {
  const blank = s.paper.questions.length - answered(s);
  return html`<div class="dx-scrim"><div class="dx-confirm" role="dialog" aria-modal="true" aria-labelledby="dx-confirm-h">
    <h2 id="dx-confirm-h" class="dx-sub">제출할까요?</h2>
    <p>제출하면 답을 고칠 수 없습니다.${blank ? html` <b class="dx-bad">답하지 않은 문항이 ${blank}개</b> 있습니다.` : nothing}</p>
    ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    <div class="dx-btns"><button class="btn" ?disabled=${s.submitting} @click=${on.cancelSubmit}>돌아가기</button>
      <button class="btn pri" ?disabled=${s.submitting} @click=${on.submit}>${s.submitting ? "제출하는 중…" : "제출"}</button></div>
  </div></div>`;
}

export function paperView(s: PaperState, on: PaperActions): TemplateResult {
  const qs = s.paper.questions, q = qs[s.idx], low = s.remaining <= 300;
  if (!q) return html`<section class="dx-card"><p class="note">문항이 없습니다. 선생님께 알려 주세요.</p></section>`;
  return html`<div class="dx-exam">
    <header class="dx-bar">
      <b class="dx-title">${s.paper.title}</b>
      <span class="dx-done">푼 문항 ${answered(s)} / ${qs.length}</span>
      <span class="dx-time ${low ? "low" : ""}" role="timer" aria-label="남은 시간">남은 시간 <b>${clock(s.remaining)}</b></span>
      ${s.saveNote ? html`<span class="note dx-save" role="status">${s.saveNote}</span>` : nothing}
      <button class="btn pri" ?disabled=${s.submitting} @click=${on.askSubmit}>제출</button>
    </header>
    <nav class="dx-nums" aria-label="문항 번호">${qs.map((x, i) => html`<button class="dx-num ${i === s.idx ? "now" : ""} ${(s.answers[x.id] ?? "").trim() ? "ans" : ""}"
      aria-label=${`${x.no}번${(s.answers[x.id] ?? "").trim() ? " (답함)" : ""}`} aria-current=${i === s.idx ? "true" : "false"} @click=${() => on.go(i)}>${x.no}</button>`)}</nav>
    <div class="dx-body">
      ${left(q, s, on)}
      <div class="dx-q">
        <h2 class="dx-sub">${q.no}번 <span class="note">${q.section}</span></h2>
        <p class="dx-ask">${q.title}</p>
        ${q.image ? html`<img class="dx-img" src=${q.image} alt=${`${q.no}번 그림`}>` : nothing}
        ${input(q, s, on)}
        <div class="dx-btns dx-move"><button class="btn" ?disabled=${s.idx === 0} @click=${() => on.go(s.idx - 1)}>◀ 이전</button>
          <button class="btn" ?disabled=${s.idx >= qs.length - 1} @click=${() => on.go(s.idx + 1)}>다음 ▶</button></div>
      </div>
    </div>
    ${s.err && !s.confirm ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    ${s.confirm ? confirmBox(s, on) : nothing}
  </div>`;
}
