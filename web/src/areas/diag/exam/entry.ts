// 응시 화면 ① 입장: 입장 코드 입력(5번 틀리면 막힘 안내) → 이름·학년·시험지 확인. 그리기만 한다(서버 부르기·상태 바꾸기는 exam.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { type EnterResult, type Examinee, MAX_TRIES } from "./types";

export interface EntryState {
  step: "code" | "confirm";
  code: string; busy: boolean;
  /** 마지막 입장 결과(틀림·막힘 등 안내용). 없으면 null */ last: EnterResult | null;
  /** 서버·연결 오류 글 */ err: string;
  examinee: Examinee | null;
}
export interface EntryActions {
  input: (v: string) => void;
  enter: () => void;
  /** 확인에서 '아니요' — 코드 입력으로(세션을 버림) */ back: () => void;
  start: () => void;
}
export const entryInit = (): EntryState => ({ step: "code", code: "", busy: false, last: null, err: "", examinee: null });

/** 입장 결과 → 안내 글(틀림은 남은 횟수, 막힘은 선생님께 새 코드) */
export function enterMsg(r: EnterResult | null): string {
  if (!r || r.ok) return "";
  if (r.reason === "locked") return `입장 코드를 ${MAX_TRIES}번 틀려 이 코드는 막혔습니다. 선생님께 새 코드를 받아 주세요.`;
  if (r.reason === "used") return "이미 제출한 코드입니다. 선생님께 확인해 주세요.";
  if (r.reason === "expired") return "쓸 수 있는 기한이 지난 코드입니다. 선생님께 새 코드를 받아 주세요.";
  return `입장 코드가 맞지 않습니다. ${r.left}번 더 틀리면 이 코드는 막힙니다.`;
}
const locked = (r: EnterResult | null) => !!r && !r.ok && r.reason === "locked";

export function entryView(s: EntryState, on: EntryActions): TemplateResult {
  if (s.step === "confirm" && s.examinee) {
    const e = s.examinee;
    return html`<section class="dx-card" aria-label="응시자 확인">
      <h1 class="dx-h">본인 확인</h1>
      <dl class="dx-who">
        <dt>이름</dt><dd>${e.name}</dd><dt>학년</dt><dd>${e.grade}</dd>
        <dt>시험지</dt><dd>${e.paper_title}</dd><dt>시험 시간</dt><dd>${e.time_limit_min}분</dd>
      </dl>
      <p class="note">맞으면 [시험 시작]을 누르세요. 누르는 때부터 시간이 줄어듭니다. 듣기 문제는 소리가 들리는지 먼저 확인해 주세요.</p>
      ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
      <div class="dx-btns"><button class="btn" ?disabled=${s.busy} @click=${on.back}>아니요, 처음으로</button>
        <button class="btn pri" ?disabled=${s.busy} @click=${on.start}>${s.busy ? "시작하는 중…" : "시험 시작"}</button></div>
    </section>`;
  }
  const msg = enterMsg(s.last), stop = locked(s.last);
  return html`<section class="dx-card" aria-label="입장 코드 입력">
    <h1 class="dx-h">입장 코드</h1>
    <p class="note">선생님께 받은 입장 코드를 넣으세요. ${MAX_TRIES}번 틀리면 코드가 막힙니다.</p>
    <form class="dx-code" @submit=${(e: Event) => { e.preventDefault(); if (!s.busy && s.code.trim() && !stop) on.enter(); }}>
      <input class="dx-codein" aria-label="입장 코드" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20"
        ?disabled=${s.busy || stop} .value=${live(s.code)} @input=${(e: Event) => on.input((e.target as HTMLInputElement).value)}>
      <button class="btn pri" type="submit" ?disabled=${s.busy || stop || !s.code.trim()}>${s.busy ? "확인하는 중…" : "입장"}</button>
    </form>
    ${msg ? html`<p class="dx-warn" role="alert">${msg}</p>` : nothing}
    ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    ${stop ? html`<div class="dx-btns"><button class="btn" @click=${on.back}>다른 코드 넣기</button></div>` : nothing}
  </section>`;
}
