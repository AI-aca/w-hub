// 응시 화면 ② 시험: 위 띠(시험지·남은 시간·푼 문항 수·쪽 모양) · 왼쪽 지문·듣기(남은 듣기 횟수) · 오른쪽 문항(객관식·주관식·서술형 답) ·
//   문항 번호판·이전/다음 · [제출] 확인 창(제출이 안 되면 답 파일 내려받기). 그리기만 한다(서버 부르기·시간 세기·저장은 exam.ts).
//   쪽 모양(layout.ts): 한 쪽 1문항이면 왼쪽 지문 / 오른쪽 문항. 여러 문항이면 같은 묶음끼리 왼쪽 묶음 지문 / 오른쪽 문항 칸(열 1·2), 묶음 없는 문항은 칸 안에 지문.
//   복수정답은 정답 수(pick)만큼만 고를 수 있고 그만큼 골라야 푼 문항으로 센다(원본 selectObjAnswer · updateProgressUI).
//   듣기 소리(<audio>)는 문항 칸 밖 한 자리에 둔다 — 같은 묶음의 다른 문항으로 옮겨도 같은 소리 칸이 남아 끊기지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { grow } from "../../../shared/ui/textbox";
import { rich } from "../../../shared/ui/rich";
import type { ExamBundle, ExamPaper, ExamQuestion } from "./types";
import { type Layout, layoutPicker, pageOf } from "./layout";
import { ANSWER_MAX, answerLen } from "./answers";
import { bundleRange } from "./range";

/** 먼저 묻는 창(원본 confirm — 쪽 옮기기 · 듣기): 까닭 글 · 그대로 둠 / 함 단추 글 · 함을 누르면 할 일 */
export interface PaperAsk { title: string; lines: string[]; no: string; yes: string; run: () => void }
export interface PaperState {
  /** 지금 묻는 창(없으면 null). 묻는 동안 듣던 소리 · 남은 시간은 그대로 간다 */ ask: PaperAsk | null;
  paper: ExamPaper; idx: number; answers: Record<string, string>;
  /** 남은 초(화면이 1초마다 줄임, 서버 값으로 다시 맞춤) */ remaining: number;
  /** 시간 제한이 있는 시험지인지(없으면 남은 시간 대신 '시간 제한 없음') */ limited: boolean;
  /** 지금 울리는 듣기(묶음 id·주소) */ audio: { bundle: string; url: string } | null;
  audioBusy: boolean; confirm: boolean; submitting: boolean;
  /** 저장 상태 글(저장 중·저장 못 함) */ saveNote: string; err: string;
  /** 쪽 모양 */ layout: Layout;
  /** 제출을 해 보다 못 한 수(1번 이상이면 답 파일 내려받기를 보임) */ failed: number;
  /** [그만두기] 확인 창(원본 cancelExam) · 그만두며 저장하는 중 · 그만두기의 답을 잃음(서버는 이미 그만뒀을 수 있음) */ quit: boolean; quitting: boolean; quitTried: boolean;
  /** 더 이어 쓸 수 없는 응시: closed 선생님이 막았거나 다른 PC 에서 이어 봄 · submitted 이미 제출됨 · 빈 값 = 시험 중 */ closed: "" | "closed" | "submitted";
}
export interface PaperActions {
  go: (idx: number) => void;
  answer: (qid: string, v: string) => void;
  play: (bundleId: string) => void;
  /** 듣기 소리가 끝남 */ ended: () => void;
  /** 듣기 소리를 틀지 못함(파일·연결) — 학생에게 알림 */ audioFailed: () => void;
  askSubmit: () => void; cancelSubmit: () => void; submit: () => void;
  /** 쪽 모양 바꾸기 */ layout: (l: Layout) => void;
  /** 답을 파일로 내려받기 */ download: () => void;
  /** 그림이 나오지 않을 때 */ imageFailed: () => void;
  /** 먼저 묻는 창의 답 */ answerAsk: (yes: boolean) => void;
  askQuit: () => void; cancelQuit: () => void; quit: () => void;
  /** 더 이어 쓸 수 없는 응시에서 입장 화면으로 */ exit: () => void;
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
const picks = (v: string) => v.split(",").filter(Boolean);
/** 푼 문항인지: 복수정답은 정답 수만큼 골라야 */
export const isDone = (q: ExamQuestion, v: string | undefined): boolean => (q.kind === "choice" && q.multi ? picks(v ?? "").length >= Math.max(1, q.pick) : (v ?? "").trim() !== "");
export const answered = (s: PaperState): number => s.paper.questions.filter((q) => isDone(q, s.answers[q.id])).length;

function listen(b: ExamBundle, s: PaperState, on: PaperActions): TemplateResult {
  const left = Math.max(0, b.max_play - b.played), now = s.audio?.bundle === b.id ? s.audio : null;
  // 듣는 중에는 [듣기]를 막는다(다시 누르면 처음부터 다시 틀며 횟수만 하나 더 줄어든다)
  return html`<div class="dx-audio" role="group" aria-label="듣기">
    <button class="btn pri" ?disabled=${left <= 0 || s.audioBusy || s.submitting || !!now} @click=${() => on.play(b.id)}>${now ? "듣는 중…" : left <= 0 ? "듣기를 다 썼습니다" : s.audioBusy ? "불러오는 중…" : "듣기"}</button>
    <span class="dx-left" aria-live="polite">남은 듣기 <b>${left}</b> / ${b.max_play}번</span>
  </div>`;
}

/** 왼쪽: 묶음(번호 범위·질문·지문·그림·듣기) 또는 문항 자기 지문 */
function left(q: ExamQuestion, s: PaperState, on: PaperActions): TemplateResult {
  const b = q.bundle_id ? s.paper.bundles.find((x) => x.id === q.bundle_id) ?? null : null;
  if (!b && !q.passage && !q.image) return html`<div class="dx-pass dx-empty note">이 문항은 지문이 없습니다.</div>`;
  const range = b ? bundleRange(s.paper.questions, b.id) : "";
  return html`<div class="dx-pass">
    ${b ? html`${range || b.title ? html`<h2 class="dx-sub">${range ? html`<span class="dx-range" data-testid="diag-exam-range">${range}</span>` : nothing}${b.title ? rich(b.title) : nothing}</h2>` : nothing}${b.audio ? listen(b, s, on) : nothing}
      ${b.body ? html`<div class="dx-text">${rich(b.body)}</div>` : nothing}${b.image ? html`<img class="dx-img" src=${b.image} alt="묶음 그림" @error=${on.imageFailed}>` : nothing}` : nothing}
    ${q.passage ? html`<div class="dx-text">${rich(q.passage)}</div>` : nothing}
  </div>`;
}

function input(q: ExamQuestion, s: PaperState, on: PaperActions): TemplateResult {
  const v = s.answers[q.id] ?? "", off = s.submitting || !!s.closed;
  if (q.kind === "choice" && q.multi) {
    const picked = new Set(picks(v)), max = Math.max(1, q.pick), full = picked.size >= max;
    const flip = (key: string, on2: boolean) => { const n = new Set(picked); if (on2) n.add(key); else n.delete(key); on.answer(q.id, [...n].sort((a, b) => Number(a) - Number(b)).join(",")); };
    return html`<div class="dx-choices" role="group" aria-label=${`${q.no}번 보기(${max}개 고르기)`}><p class="note dx-pick">정답 ${max}개를 고르세요. <b>${picked.size} / ${max}</b>${full ? " — 바꾸려면 고른 것을 먼저 푸세요." : ""}</p>${q.choices.map((c, i) => {
      const key = String(i + 1);
      return html`<label class="dx-choice ${picked.has(key) ? "on" : ""}"><input type="checkbox" ?disabled=${off || (full && !picked.has(key))}
        .checked=${live(picked.has(key))} @change=${(e: Event) => flip(key, (e.target as HTMLInputElement).checked)}><span class="dx-mark">${choiceMark(q.label, i)}</span><span>${rich(c)}</span></label>`;
    })}</div>`;
  }
  if (q.kind === "choice") {
    return html`<div class="dx-choices" role="radiogroup" aria-label=${`${q.no}번 보기`}>${q.choices.map((c, i) => {
      const key = String(i + 1);
      return html`<label class="dx-choice ${v === key ? "on" : ""}"><input type="radio" name=${`dx-${q.id}`} ?disabled=${off}
        .checked=${live(v === key)} @change=${() => on.answer(q.id, key)}><span class="dx-mark">${choiceMark(q.label, i)}</span><span>${rich(c)}</span></label>`;
    })}</div>`;
  }
  // 한도(10,000자)를 넘긴 글도 자르지 않고 칸에 남기고 알린다 — 전에는 칸이 4,000자(짧은 답 200자)에서 붙여넣은 답의 뒷부분을 말없이 버렸다(틀99)
  const n = answerLen(v), over = n > ANSWER_MAX;
  const count = html`<p class=${over ? "dx-warn dx-count" : "note dx-count"} role=${over ? "alert" : nothing} data-testid="dx-count">${n.toLocaleString()}자${over
    ? ` — ${ANSWER_MAX.toLocaleString()}자까지입니다. 쓴 글은 그대로 있습니다. 줄여야 제출됩니다.` : ""}</p>`;
  if (q.kind === "short") {
    return html`<input class="dx-short" aria-label=${`${q.no}번 답`} aria-invalid=${over ? "true" : "false"} autocomplete="off" spellcheck="false" ?disabled=${off}
      .value=${live(v)} @input=${(e: Event) => on.answer(q.id, (e.target as HTMLInputElement).value)}>${over ? count : nothing}`;
  }
  return html`<textarea ${grow()} class="dx-essay" aria-label=${`${q.no}번 답`} aria-invalid=${over ? "true" : "false"} spellcheck="false" ?disabled=${off}
    .value=${live(v)} @input=${(e: Event) => on.answer(q.id, (e.target as HTMLTextAreaElement).value)}></textarea>
    ${count}`;
}

function confirmBox(s: PaperState, on: PaperActions): TemplateResult {
  const blank = s.paper.questions.length - answered(s);
  return html`<div class="dx-scrim"><div class="dx-confirm" role="dialog" aria-modal="true" aria-labelledby="dx-confirm-h">
    <h2 id="dx-confirm-h" class="dx-sub">제출할까요?</h2>
    <p>제출하면 답을 고칠 수 없습니다.${blank ? html` <b class="dx-bad">답하지 않은 문항이 ${blank}개</b> 있습니다.` : nothing}</p>
    ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    ${s.failed && !s.submitting ? html`<p class="note">계속 제출되지 않으면 [답 파일 내려받기]로 답을 이 PC 에 남기고 손을 들어 선생님께 알려 주세요. 답은 이 화면에도 그대로 있습니다.</p>` : nothing}
    <div class="dx-btns">${s.failed && !s.submitting ? html`<button class="btn" data-testid="dx-download" @click=${on.download}>답 파일 내려받기</button>` : nothing}
      <button class="btn" ?disabled=${s.submitting} @click=${on.cancelSubmit}>돌아가기</button>
      <button class="btn pri" ?disabled=${s.submitting} @click=${on.submit}>${s.submitting ? "제출하는 중…" : "제출"}</button></div>
  </div></div>`;
}

/** 문항 칸: 번호·질문·그림·답(지문을 칸 안에 넣을지는 own) */
function qCard(q: ExamQuestion, s: PaperState, on: PaperActions, own: boolean): TemplateResult {
  return html`<div class="dx-q" id=${`dx-q-${q.id}`} data-testid="dx-q">
    <h2 class="dx-sub">${q.no}번 <span class="note">${q.section}</span></h2>
    ${own && q.passage ? html`<div class="dx-text dx-own">${rich(q.passage)}</div>` : nothing}
    <p class="dx-ask">${rich(q.title)}</p>
    ${q.image ? html`<img class="dx-img" src=${q.image} alt=${`${q.no}번 그림`} @error=${on.imageFailed}>` : nothing}
    ${input(q, s, on)}
  </div>`;
}

/** 여러 문항 쪽: 같은 묶음끼리 [묶음 지문 | 문항 칸들], 묶음 없는 문항은 칸만(지문은 칸 안) */
function manyView(qs: ExamQuestion[], s: PaperState, on: PaperActions): TemplateResult {
  const groups: ExamQuestion[][] = [];
  for (const q of qs) {
    const last = groups[groups.length - 1];
    if (last && q.bundle_id && last[0].bundle_id === q.bundle_id) last.push(q); else groups.push([q]);
  }
  const grid = (g: ExamQuestion[], own: boolean) => html`<div class="dx-qs c${s.layout.cols}">${g.map((q) => qCard(q, s, on, own))}</div>`;
  return html`${groups.map((g) => (g[0].bundle_id
    ? html`<div class="dx-body">${left({ ...g[0], passage: "" }, s, on)}<div>${grid(g, true)}</div></div>`
    : grid(g, true)))}`;
}

/** [그만두기]: 답을 저장한 뒤 이 PC 에서 시험을 닫는다. 다시 보려면 선생님이 이어하기 코드를 준다 */
function quitBox(s: PaperState, on: PaperActions): TemplateResult {
  return html`<div class="dx-scrim"><div class="dx-confirm" role="dialog" aria-modal="true" aria-labelledby="dx-quit-h">
    <h2 id="dx-quit-h" class="dx-sub">시험을 그만둘까요?</h2>
    <p>지금까지 쓴 답을 저장하고 이 PC 에서 시험을 닫습니다. 제출한 것은 아닙니다. 다시 보려면 선생님께 이어하기 코드를 받으세요.</p>
    ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    <div class="dx-btns">${s.err ? html`<button class="btn" @click=${on.download}>답 파일 내려받기</button>` : nothing}
      <button class="btn" ?disabled=${s.quitting} @click=${on.cancelQuit}>돌아가기</button>
      <button class="btn bad" data-testid="dx-quit-go" ?disabled=${s.quitting} @click=${on.quit}>${s.quitting ? "저장하는 중…" : "그만두기"}</button></div>
  </div></div>`;
}

/** 다시 보내도 저장되지 않는 응시: 까닭과 할 일 · 여기까지 쓴 답을 파일로 */
function closedBox(s: PaperState, on: PaperActions): TemplateResult {
  return html`<div class="dx-scrim"><div class="dx-confirm" role="dialog" aria-modal="true" aria-labelledby="dx-closed-h" data-testid="dx-closed">
    <h2 id="dx-closed-h" class="dx-sub">이 시험은 더 이어 쓸 수 없습니다</h2>
    <p>${s.closed === "submitted" ? "이미 제출된 시험입니다." : "선생님이 이 응시를 막았거나, 다른 PC 에서 이어 보고 있습니다."} 지금부터 쓰는 답은 저장되지 않습니다. <b>손을 들어 선생님께 알려 주세요.</b></p>
    <p class="note">여기까지 쓴 답은 [답 파일 내려받기]로 이 PC 에 남길 수 있습니다. [처음 화면으로]를 누르기 전에 내려받으세요.</p>
    <div class="dx-btns"><button class="btn" data-testid="dx-closed-exit" @click=${on.exit}>처음 화면으로</button>
      <button class="btn pri" data-testid="dx-closed-download" @click=${on.download}>답 파일 내려받기</button></div>
  </div></div>`;
}

function askBox(a: PaperAsk, on: PaperActions): TemplateResult {
  return html`<div class="dx-scrim"><div class="dx-confirm" role="dialog" aria-modal="true" aria-labelledby="dx-ask-h" data-testid="dx-ask">
    <h2 id="dx-ask-h" class="dx-sub">${a.title}</h2>
    ${a.lines.map((t) => html`<p>${t}</p>`)}
    <div class="dx-btns"><button class="btn" data-testid="dx-ask-no" @click=${() => on.answerAsk(false)}>${a.no}</button>
      <button class="btn pri" data-testid="dx-ask-yes" @click=${() => on.answerAsk(true)}>${a.yes}</button></div>
  </div></div>`;
}

export function paperView(s: PaperState, on: PaperActions): TemplateResult {
  const qs = s.paper.questions, q = qs[s.idx], low = s.limited && s.remaining <= 300;
  if (!q) return html`<section class="dx-card"><p class="note">문항이 없습니다. 선생님께 알려 주세요.</p></section>`;
  const pg = pageOf(s.idx, qs.length, s.layout.size), one = pg.to - pg.from === 1;
  return html`<div class="dx-exam">
    <header class="dx-bar">
      <h1 class="dx-title">${s.paper.title}</h1>
      <span class="dx-done">푼 문항 ${answered(s)} / ${qs.length}</span>
      ${s.limited ? html`<span class="dx-time ${low ? "low" : ""}" role="timer" aria-label="남은 시간">남은 시간 <b>${clock(s.remaining)}</b></span>`
        : html`<span class="dx-time" aria-label="남은 시간">시간 제한 없음</span>`}
      ${layoutPicker(s.layout, on.layout)}
      ${s.saveNote ? html`<span class="note dx-save" role="status">${s.saveNote}</span>` : nothing}
      <button class="btn" data-testid="dx-quit" ?disabled=${s.submitting} @click=${on.askQuit}>그만두기</button>
      <button class="btn pri" ?disabled=${s.submitting} @click=${on.askSubmit}>제출</button>
    </header>
    ${s.audio?.url ? html`<audio class="dx-player" src=${s.audio.url} autoplay aria-label="듣기 소리" @ended=${on.ended} @error=${on.audioFailed}></audio>` : nothing}
    <nav class="dx-nums" aria-label="문항 번호">${qs.map((x, i) => {
      const done = isDone(x, s.answers[x.id]), here = i >= pg.from && i < pg.to;
      return html`<button class="dx-num ${here ? "now" : ""} ${done ? "ans" : ""}"
      aria-label=${`${x.no}번${done ? " (답함)" : ""}`} aria-current=${i === s.idx ? "true" : "false"} @click=${() => on.go(i)}>${x.no}</button>`;
    })}</nav>
    ${one ? html`<div class="dx-body">${left(q, s, on)}${qCard(q, s, on, false)}</div>` : manyView(qs.slice(pg.from, pg.to), s, on)}
    <div class="dx-btns dx-move"><button class="btn" ?disabled=${pg.page === 0} @click=${() => on.go(pg.from - 1)}>◀ 이전${one ? "" : " 쪽"}</button>
      ${pg.pages > 1 && !one ? html`<span class="note">${pg.page + 1} / ${pg.pages}쪽</span>` : nothing}
      <button class="btn" ?disabled=${pg.to >= qs.length} @click=${() => on.go(pg.to)}>다음${one ? "" : " 쪽"} ▶</button></div>
    ${s.err && !s.confirm && !s.quit ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    ${s.ask && !s.closed && !s.confirm && !s.quit && !s.submitting ? askBox(s.ask, on) : nothing}
    ${s.confirm ? confirmBox(s, on) : nothing}
    ${s.quit ? quitBox(s, on) : nothing}
    ${s.closed ? closedBox(s, on) : nothing}
  </div>`;
}
