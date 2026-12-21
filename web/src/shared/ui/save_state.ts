// 저장 표시 공용 부품 하나(docs/화면_기준.md 4-5): 말은 세 가지뿐 — 저장됨 · 저장 중… · 저장 안 됨(눌러서 다시 시도).
// 자리는 화면 머리 오른쪽 끝(shell/layout.ts head() 의 save). 서버가 답하기 전에는 '저장됨'이라 하지 않는다:
// 화면이 서버 응답을 받은 뒤에만 "saved" 를 넘긴다. 아직 아무것도 저장하지 않았으면 "" (아무것도 안 보임).
import { html, nothing, type TemplateResult } from "lit-html";

export type SaveSt = "" | "saving" | "saved" | "failed";

/** detail = 마우스를 올리면 보이는 설명(예: 몇 칸을 보관 중인지). retry 가 있으면 '저장 안 됨'을 눌러 다시 보낸다 */
/** auto = 쓰면 바로 저장되는 화면(항목 117 원리 5): 아직 저장한 것이 없어도 머리의 같은 자리에 '쓰면 바로 저장'을 늘 보인다(표 아래 안내 글에만 두지 않음) */
export function saveState(st: SaveSt, o: { retry?: () => void; detail?: string; auto?: boolean } = {}): TemplateResult | typeof nothing {
  if (!st) return o.auto ? html`<span class="savest idle" title="칸을 벗어나면 바로 저장됩니다">쓰면 바로 저장</span>` : nothing;
  if (st === "failed") {
    return o.retry
      ? html`<span role="status" aria-live="polite"><button class="savest bad" title=${o.detail || "눌러서 다시 시도"} aria-label="저장 안 됨, 눌러서 다시 시도" @click=${o.retry}>저장 안 됨</button></span>`
      : html`<span class="savest bad" role="status" aria-live="polite" title=${o.detail || ""}>저장 안 됨</span>`;
  }
  return html`<span class="savest ${st === "saved" ? "ok" : "ing"}" role="status" aria-live="polite" title=${o.detail || ""}>${st === "saved" ? "저장됨" : "저장 중…"}</span>`;
}
