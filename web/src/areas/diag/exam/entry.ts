// 응시 화면 ① 입장: 입장 코드 + 이름 입력(5번 틀리면 막힘 안내) → 이름·학년·시험지 확인(듣기가 있으면 소리 확인 — 시험 시간·듣기 횟수와 상관없음). 그리기만 한다(서버 부르기·상태 바꾸기는 exam.ts).
//   틀린 까닭(코드가 틀렸는지 이름이 틀렸는지)은 알리지 않는다 — 대입하는 사람에게 힌트가 되지 않게(서버도 같은 답).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { type EnterResult, type Examinee, MAX_TRIES } from "./types";

export interface EntryState {
  step: "code" | "confirm";
  code: string; name: string; busy: boolean;
  /** 마지막 입장 결과(틀림·막힘 등 안내용). 없으면 null */ last: EnterResult | null;
  /** 서버·연결 오류 글 */ err: string;
  examinee: Examinee | null;
  /** 소리 확인(듣기 있는 시험지만): 아직 · 나는 중 · 들려줌 / 학생이 들렸다고 표시함 / 낼 수 없을 때 글 */ sound: "" | "playing" | "played"; heard: boolean; soundErr: string;
}
export interface EntryActions {
  input: (v: string) => void;
  name: (v: string) => void;
  enter: () => void;
  /** 확인에서 '아니요' — 코드 입력으로 */ back: () => void;
  start: () => void;
  /** 소리 확인 들려주기 · 들렸음 표시 */ sound: () => void; heard: (v: boolean) => void;
}
export const entryInit = (): EntryState => ({ step: "code", code: "", name: "", busy: false, last: null, err: "", examinee: null, sound: "", heard: false, soundErr: "" });

/** 입장 결과 → 안내 글(틀림은 하나의 말 — 코드가 있는지·남은 횟수는 알리지 않음, 막힘은 선생님께 새 코드) */
export function enterMsg(r: EnterResult | null): string {
  if (!r || r.ok) return "";
  if (r.reason === "locked") return `들어갈 수 없는 코드입니다. 코드나 이름을 ${MAX_TRIES}번 틀렸거나, 선생님이 이 코드를 못 쓰게 했습니다. 선생님께 새 코드를 받아 주세요.`; // 선생님이 못 쓰게 한 코드도 이 답이다 — 틀리지 않은 학생에게 틀렸다고 하지 않게 둘 다 적는다
  if (r.reason === "used") return "이미 시작했거나 제출한 코드입니다. 선생님께 확인해 주세요.";
  if (r.reason === "expired") return "쓸 수 있는 기한이 지난 코드입니다. 선생님께 새 코드를 받아 주세요.";
  return "입장 코드나 이름이 맞지 않습니다. 다시 확인하고, 계속 안 되면 선생님께 말하세요.";
}
/** 소리 확인: [소리 확인]으로 짧은 소리 → 들렸으면 표시(표시해야 [시험 시작]). 시험 시간·듣기 횟수는 줄지 않는다 */
function soundCheck(s: EntryState, on: EntryActions): TemplateResult {
  return html`<div class="dx-sound" role="group" aria-label="소리 확인">
    <p class="dx-sub">소리 확인</p>
    <p class="note">듣기 문제가 있습니다. [소리 확인]을 눌러 도레미 소리가 들리는지 확인하세요. 시험 시간과 듣기 횟수는 줄지 않습니다.</p>
    <div class="dx-btns dx-sound-act"><button class="btn" ?disabled=${s.sound === "playing" || s.busy} @click=${on.sound}>${s.sound === "playing" ? "소리 나는 중…" : s.sound === "played" ? "소리 다시 듣기" : "소리 확인"}</button>
      <label class="dx-heard"><input type="checkbox" ?disabled=${s.sound !== "played"} .checked=${live(s.heard)} @change=${(ev: Event) => on.heard((ev.target as HTMLInputElement).checked)}>소리가 잘 들렸습니다</label></div>
    ${s.soundErr ? html`<p class="dx-warn" role="alert">${s.soundErr}</p>` : s.sound === "played" && !s.heard ? html`<p class="note">안 들리면 PC 소리 크기·이어폰을 확인하고 다시 들어 보세요.</p>` : nothing}
  </div>`;
}
/** 시험 안내(원본 14589 ~ 14594 의 여섯 가지) — 지금 화면의 동작과 단추 이름으로. 듣기가 없는 시험지는 듣기 · 소리 글 셋을 뺀다 */
export function rules(e: Examinee): string[] {
  const go = e.resumed ? "시험 이어 하기" : "시험 시작", what = [e.paper_title, e.grade, e.name].filter(Boolean).join(" · ");
  return [
    `[${go}]${e.resumed ? "를" : "을"} 누르면 이 시험이 ${e.resumed ? "이어집니다" : "시작됩니다"}: ${what}`,
    !e.time_limit_min ? "시간 제한이 없습니다. 다 풀면 [제출]을 누르세요."
      : e.resumed ? "남은 시간은 처음 시작한 때부터 이어서 줄어들고, 시간이 끝나면 저절로 제출됩니다." : `누르는 때부터 ${e.time_limit_min}분이 줄어들고, 시간이 끝나면 저절로 제출됩니다.`,
    ...(e.has_audio ? ["듣기는 문제에 적힌 횟수만큼만 들을 수 있습니다. 멈추거나 빨리 감거나 되감을 수 없습니다.", "아래 [소리 확인]을 눌러 소리가 나는지 본 뒤 시작하세요.", "소리가 안 들리면 바로 선생님께 말하세요."] : []),
    "화면이 이상하거나 창이 닫혀도 당황하지 말고 바로 선생님께 말하세요. 앞에 쓴 답은 저절로 저장되어 있습니다.",
  ];
}
const locked = (r: EnterResult | null) => !!r && !r.ok && r.reason === "locked";

export function entryView(s: EntryState, on: EntryActions): TemplateResult {
  if (s.step === "confirm" && s.examinee) {
    const e = s.examinee;
    return html`<section class="dx-card dx-ready" aria-label="응시자 확인">
      <h1 class="dx-h">본인 확인</h1>
      <dl class="dx-who">
        <dt>이름</dt><dd>${e.name}</dd><dt>학년</dt><dd>${e.grade || "-"}</dd>
        <dt>시험지</dt><dd>${e.paper_title}</dd><dt>시험 시간</dt><dd>${e.time_limit_min ? `${e.time_limit_min}분` : "제한 없음"}</dd>
      </dl>
      <p class="note">${e.resumed ? "이어 보는 시험입니다. 이름이 맞으면 [시험 이어 하기]를 누르세요(쓴 답은 그대로, 시간은 처음 시작한 때부터 이어서 흐릅니다)." + (e.has_audio ? " 듣기는 처음부터 다시 들을 수 있습니다." : "") : "이름과 시험지가 맞으면 아래 시험 안내를 잘 읽고 [시험 시작]을 누르세요."}</p>
      <div class="dx-rules" role="group" aria-labelledby="dx-rules-h"><p id="dx-rules-h" class="dx-sub">시험 안내</p><ol>${rules(e).map((t) => html`<li>${t}</li>`)}</ol></div>
      ${e.has_audio ? soundCheck(s, on) : nothing}
      ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
      <div class="dx-btns"><button class="btn" ?disabled=${s.busy} @click=${on.back}>아니요, 처음으로</button>
        <button class="btn pri" ?disabled=${s.busy || (e.has_audio && !s.heard)} @click=${on.start}>${s.busy ? "시작하는 중…" : e.resumed ? "시험 이어 하기" : "시험 시작"}</button></div>
    </section>`;
  }
  const msg = enterMsg(s.last), stop = locked(s.last), ready = !!s.code.trim() && !!s.name.trim();
  return html`<section class="dx-card" aria-label="입장 코드 입력">
    <h1 class="dx-h">입장 코드</h1>
    <p class="note">선생님께 받은 입장 코드와 이름을 넣으세요. ${MAX_TRIES}번 틀리면 입장이 막힙니다.</p>
    <form class="dx-code" @submit=${(e: Event) => { e.preventDefault(); if (!s.busy && ready && !stop) on.enter(); }}>
      <input class="dx-codein" aria-label="입장 코드" placeholder="입장 코드 8자리" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="20"
        ?disabled=${s.busy || stop} .value=${live(s.code)} @input=${(e: Event) => on.input((e.target as HTMLInputElement).value)}>
      <input class="dx-namein" aria-label="이름" placeholder="이름" autocomplete="off" spellcheck="false" maxlength="40"
        ?disabled=${s.busy || stop} .value=${live(s.name)} @input=${(e: Event) => on.name((e.target as HTMLInputElement).value)}>
      <button class="btn pri" type="submit" ?disabled=${s.busy || stop || !ready}>${s.busy ? "확인하는 중…" : "입장"}</button>
    </form>
    ${msg ? html`<p class="dx-warn" role="alert">${msg}</p>` : nothing}
    ${s.err ? html`<p class="dx-warn" role="alert">${s.err}</p>` : nothing}
    ${stop ? html`<div class="dx-btns"><button class="btn" @click=${on.back}>다른 코드 넣기</button></div>` : nothing}
  </section>`;
}
