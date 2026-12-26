// 온라인 진단 AI 단추를 잠근 까닭 한 줄(성적표 코멘트). 판정 = 서버 lib/diag_ai.ts diagBlock(diagReport 의 comment_ai). 문항 창 AI 도움은 bank/qai.ts.
import type { nothing, TemplateResult } from "lit-html";
import { href, withQ } from "../../shared/core/route";
import { type AiBlock, aiBlockLine } from "../../shared/ui/ai_block";
import { can, type App } from "../../shell/app";

export const diagAiWhy = (app: App, b: AiBlock | null | undefined): TemplateResult | typeof nothing => aiBlockLine(b, {
  owner: app.me.user.is_owner, offText: b?.msg ?? "",
  link: can(app, "scores_diag", "admin") ? { href: withQ(href(app.ws, "diag", "settings"), { t: "ai" }), label: "온라인 진단 설정 › AI 지시문" } : undefined,
});
