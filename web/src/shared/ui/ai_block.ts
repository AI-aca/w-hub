// AI 단추를 잠근 까닭 한 줄(공용 — 입시 ailock.ts · 온라인 진단 ai_why.ts 가 쓴다). 판정은 서버가 하고(응답의 ready · ai · comment_ai) 화면은 그 값만 본다.
//   AI 키 없음 = offText(그 화면의 글) · 지시문 없음 = 서버 글 + 그 지시문이 사는 설정으로 가는 링크(부르는 쪽이 권한을 보고 넘김).
import { html, nothing, type TemplateResult } from "lit-html";

/** 서버 lib/admission_ai.ts AiBlock · lib/diag_ai.ts DiagBlock 과 같은 모양 */
export interface AiBlock { code: "ai_off" | "prompt_missing"; msg: string; keys?: string[] }

export function aiBlockLine(b: AiBlock | null | undefined, o: { owner: boolean; offText: string; link?: { href: string; label: string } }): TemplateResult | typeof nothing {
  if (!b) return nothing;
  // 원장 계정에게는 "원장님이 … 넣으면"이라 말하지 않는다(그 일을 하는 사람이 본인)
  if (b.code === "ai_off") return html`<div class="callout al-in noprint" role="status" data-ai-block="ai_off">${o.owner ? "AI 키가 아직 없어 쓸 수 없습니다. 서버 설정에 AI 키를 넣으면 쓸 수 있습니다." : o.offText}</div>`;
  const msg = o.owner ? b.msg.replace(/원장님이 /g, "") : b.msg;
  return html`<div class="callout al-in noprint" role="status" data-ai-block="prompt_missing">${msg}${o.link ? html` <a href=${o.link.href}>${o.link.label}</a>` : nothing}</div>`;
}
