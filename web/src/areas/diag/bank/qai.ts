// 문항 창의 'AI 도움' 칸(대조서 B-29): 문항 분석 · 보기 만들기 · 모범답안 제안 · 지문 다듬기. 서버 bankQuestionAi(areas/bank/ai.ts).
//   AI 결과는 칸을 바로 덮지 않는다 — 제안을 보여 주고 선생님이 [넣기]를 눌러야 문항 칸이 바뀌며, 창의 [저장]을 눌러야 저장된다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../../shared/core/api";
import { richPlain } from "../../../shared/core/rich_text";
import { rich } from "../../../shared/ui/rich";
import { ask, errMsg } from "../../../shared/ui/ui";
import { type AiBlock, aiBlockLine } from "../../../shared/ui/ai_block";
import type { App } from "../../../shell/app";
import { S } from "./state";

export interface QForm {
  section: string; sub_type: string; qtype: string; difficulty: string; title_html: string; passage_html: string;
  choices: string[]; answer: string; model_answer: string; bundle_id: number | null; label_type: string;
}
type Kind = "q_analyze" | "q_choices" | "q_model" | "q_refine";
interface Res { kind: Kind; suggest: Record<string, unknown> }
export interface AiState { busy: Kind | ""; err: string; res: Res | null }
export const aiState = (): AiState => ({ busy: "", err: "", res: null });

const KO: Record<Kind, string> = { q_analyze: "문항 분석", q_choices: "보기 만들기", q_model: "모범답안 제안", q_refine: "지문 다듬기" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
const mark = (label: string, i: number) => (label === "alpha" ? String.fromCharCode(65 + i) : String(i + 1));
/** 정답을 오답 사이 아무 자리에 섞는다(원본도 섞음) */
function shuffle(answer: string, wrong: string[]): { choices: string[]; at: number } {
  const at = Math.floor(Math.random() * (wrong.length + 1));
  const choices = [...wrong];
  choices.splice(at, 0, answer);
  return { choices, at: at + 1 };
}

/** off = AI 도움을 못 쓰는 까닭(서버 판정). 지시문이 없는 종류만 잠그고, AI 키가 없으면 모두 */
export function aiPanel(app: App, paperId: number, f: QForm, st: AiState, off: AiBlock | null, redraw: () => void): TemplateResult {
  const locked = (k: Kind) => !!off && (off.code === "ai_off" || !!off.keys?.includes(k));
  const go = async (kind: Kind) => {
    if (st.busy) return;
    st.busy = kind; st.err = ""; st.res = null; redraw();
    const b = f.bundle_id ? S.parts?.bundles.find((x) => x.id === f.bundle_id) : undefined;
    try {
      const r = await api<Res>("bankQuestionAi", { kind, paper_id: paperId, values: { ...f, bundle_html: b?.body_html ?? "" } });
      st.res = { kind: r.kind, suggest: r.suggest };
    } catch (e) { st.err = errMsg(e); }
    st.busy = ""; redraw();
  };
  const r = st.res, s = (r?.suggest ?? {}) as Record<string, string & string[]>;
  const put = (fn: () => void) => () => { fn(); st.res = null; redraw(); };
  /** 문항 분석은 넣을 것이 둘(난이도 · 세부영역)이라 하나를 넣어도 제안을 닫지 않는다(하나를 넣으면 닫혀 나머지를 넣을 수 없었다) */
  const keep = (fn: () => void) => () => { fn(); redraw(); };
  const putChoices = async () => {
    if (f.choices.some((c) => richPlain(c)) && !await ask("보기 바꾸기", "지금 보기와 정답을 AI 가 만든 보기로 바꿀까요? 창에서 [저장]을 눌러야 저장됩니다.", "바꾸기")) return;
    const m = shuffle(s.answer, s.wrong);
    f.qtype = "객관형"; f.choices = m.choices.map(esc); f.answer = String(m.at);
    st.res = null; redraw();
  };
  return html`<div class="fld full bk-ai" role="group" aria-label="AI 도움"><span>AI 도움(제안만 보여 줍니다 — [넣기]를 눌러야 칸이 바뀌고, [저장]을 눌러야 저장됩니다)</span>
    <div class="diag-row">${(Object.keys(KO) as Kind[]).filter((k) => k !== (f.qtype === "객관형" ? "q_model" : "q_choices")).map((k) =>
      html`<button type="button" class="btn sm" data-testid=${`diag-ai-${k}`} ?disabled=${!!st.busy || locked(k)} @click=${() => void go(k)}>${st.busy === k ? "AI 가 만드는 중…" : KO[k]}</button>`)}</div>
    ${aiBlockLine(off, { owner: app.me.user.is_owner, offText: off?.msg ?? "" /* 링크로 떠나면 쓰던 글이 사라지므로 갈 곳은 글로만 */ })}
    ${st.err ? html`<div class="diag-err" role="alert">${st.err}</div>` : nothing}
    ${r ? html`<div class="bk-ai-res" data-testid="diag-ai-result" aria-live="polite"><b>${KO[r.kind].replace(/ 제안$/, "")} 제안</b>
      ${r.kind === "q_analyze" ? html`<dl class="bk-dl">
          ${s.difficulty ? html`<dt>난이도</dt><dd>${s.difficulty} <button type="button" class="btn sm" ?disabled=${f.difficulty === s.difficulty} @click=${keep(() => { f.difficulty = s.difficulty; })}>${f.difficulty === s.difficulty ? "넣음" : "넣기"}</button></dd>` : nothing}
          ${s.sub_type ? html`<dt>세부영역</dt><dd>${s.sub_type}${(r.suggest.sub_type_known as boolean) ? nothing : html` <span class="note">(세부영역 목록에 없음)</span>`}
            <button type="button" class="btn sm" ?disabled=${f.sub_type === s.sub_type} @click=${keep(() => { f.sub_type = s.sub_type; })}>${f.sub_type === s.sub_type ? "넣음" : "넣기"}</button></dd>` : nothing}
          ${s.keywords ? html`<dt>키워드</dt><dd>${s.keywords}</dd>` : nothing}</dl>`
      : r.kind === "q_choices" ? html`<p class="note">정답: ${s.answer}</p><ul class="bk-ai-list">${s.wrong.map((w) => html`<li>${w}</li>`)}</ul>
          <button type="button" class="btn sm pri" data-testid="diag-ai-put" @click=${() => void putChoices()}>보기·정답 넣기(정답 자리는 섞음)</button>`
      : r.kind === "q_model" ? html`<p class="diag-pre">${s.answer}</p>
          <button type="button" class="btn sm pri" data-testid="diag-ai-put" @click=${put(() => { if (f.qtype === "객관형") f.qtype = "주관형"; f.model_answer = s.answer; })}>모범답안 넣기</button>`
      : html`<div class="bk-side"><div><span class="note">지금 지문</span><div class="bk-pt">${rich(f.passage_html) === nothing ? html`<span class="note">(문항 지문 없음 — 묶음 지문을 다듬었습니다)</span>` : rich(f.passage_html)}</div></div>
          <div><span class="note">다듬은 지문</span><div class="bk-pt">${s.text}</div></div></div>
          <button type="button" class="btn sm pri" data-testid="diag-ai-put" @click=${put(() => { f.passage_html = esc(s.text); })}>문항 지문을 이 글로 바꾸기</button>`}
      <button type="button" class="btn sm" @click=${put(() => {})}>제안 닫기</button></div>` : nothing}
    ${f.choices.length && r?.kind === "q_choices" ? html`<span class="note">지금 보기: ${f.choices.map((c, i) => `${mark(f.label_type, i)}. ${richPlain(c)}`).join("  ")}</span>` : nothing}
  </div>`;
}
