// 문항 창 옆 칸(대조서 B-37 — 원본 toggleSplitView L11500 '원문 대조' · copySourceText L11516 '원문 복사'):
//   [학생 화면 미리 보기] 고치는 문항이 응시 화면에서 보일 모양(묶음 지문 · 지문 · 질문 · 보기 — 서식째) ·
//   [원문 대조] 옮겨 적을 원문을 붙여 두고 나란히 보며 고치기 · [원문 복사]. 원문은 저장하지 않고 이 브라우저 창이 열려 있는 동안 시험지마다 남는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { grow } from "../../../shared/ui/textbox";
import { rich } from "../../../shared/ui/rich";
import { toast } from "../../../shared/ui/ui";
import type { QForm } from "./qai";
import { S } from "./state";

export type Side = "" | "preview" | "source";
const SOURCE = new Map<number, string>();
const NUM = ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"];
const mark = (label: string, i: number) => (label === "alpha" ? String.fromCharCode(65 + i) : NUM[i] ?? `${i + 1}.`);

/** 창 머리 아래 단추 둘(켜고 끄기) */
export function sideButtons(side: Side, set: (s: Side) => void): TemplateResult {
  const b = (k: Side, label: string) => html`<button type="button" class="btn sm ${side === k ? "on" : ""}" aria-pressed=${side === k ? "true" : "false"}
    data-testid=${`diag-side-${k}`} @click=${() => set(side === k ? "" : k)}>${label}</button>`;
  return html`<div class="diag-row bk-sidebtns" role="group" aria-label="옆에 보기">${b("preview", "학생 화면 미리 보기")}${b("source", "원문 대조")}</div>`;
}

/** 옆 칸 */
export function sidePanel(side: Side, paperId: number, f: QForm, redraw: () => void): TemplateResult | typeof nothing {
  if (!side) return nothing;
  if (side === "source") {
    const t = SOURCE.get(paperId) ?? "";
    return html`<aside class="bk-side-panel" aria-label="원문 대조"><div class="diag-row"><b>원문</b><div class="sp"></div>
      <button type="button" class="btn sm" data-testid="diag-source-copy" ?disabled=${!t.trim()} @click=${async () => {
        try { await navigator.clipboard.writeText(t); toast("원문을 복사했습니다.", "ok"); } catch { toast("복사하지 못했습니다. 글을 골라 Ctrl+C 로 복사하세요.", "bad"); }
      }}>원문 복사</button></div>
      <textarea ${grow()} aria-label="원문" data-testid="diag-source-text" placeholder="옮겨 적을 원문을 붙여 넣으세요(저장되지 않고 이 창을 닫을 때까지 시험지마다 남습니다)."
        .value=${live(t)} @input=${(e: Event) => { SOURCE.set(paperId, (e.target as HTMLTextAreaElement).value); redraw(); }}></textarea></aside>`;
  }
  const b = f.bundle_id ? S.parts?.bundles.find((x) => x.id === f.bundle_id) : undefined;
  const picked = new Set(f.answer.split(",").map((x) => x.trim()));
  return html`<aside class="bk-side-panel bk-preview" aria-label="학생 화면 미리 보기" data-testid="diag-preview">
    <span class="note">학생 화면 미리 보기(정답 표시는 선생님만 보임)</span>
    ${b ? html`<div class="bk-pv-pass">${b.title ? html`<b>${rich(b.title)}</b>` : nothing}${b.body_html ? html`<div class="bk-pv-text">${rich(b.body_html)}</div>` : nothing}</div>` : nothing}
    ${f.passage_html ? html`<div class="bk-pv-pass"><div class="bk-pv-text">${rich(f.passage_html)}</div></div>` : nothing}
    <p class="bk-pv-ask">${rich(f.title_html)}</p>
    ${f.qtype === "객관형" ? html`<ol class="bk-pv-choices">${f.choices.map((c, i) => html`<li><span class="bk-pv-mark">${mark(f.label_type, i)}</span><span>${rich(c)}</span>
      ${picked.has(String(i + 1)) ? html`<span class="chip ok">정답</span>` : nothing}</li>`)}</ol>`
    : html`<div class="bk-pv-blank">${f.section === "Writing" ? "학생이 여기에 글을 씁니다." : "학생이 여기에 답을 씁니다."}</div>`}
  </aside>`;
}
