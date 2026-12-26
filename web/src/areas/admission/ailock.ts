// 입시 AI 단추의 잠금과 까닭 한 줄(공용). 앞 단계가 비어 있으면(AI 키 없음 · 지시문 없음) 누르면 늘 실패하는 단추를 잠그고, 옆에 까닭 한 줄을 단다.
//   판정은 서버가 한다: 작업을 시작할 때 멈추는 판정(supabase lib/admission_ai.ts aiBlock — jobReady · exReady · 자소서 AI)을 화면 응답의 ready 칸에 그대로 싣는다.
//   화면은 다시 세지 않고 이 값만 본다. 응답에 ready 가 없으면(옛 서버) 지금처럼 ai 값만 보고, 그것도 없으면 잠그지 않는다.
//   까닭 글: AI 키 없음 = 그 화면이 쓰던 글 그대로 · 지시문 없음 = 서버 글 + 그 지시문이 사는 설정의 AI 지시문으로 가는 링크(설정은 관리 화면이라 관리만).
//   모양은 면접 예상질문 화면의 안내(callout al-in)를 공용으로 올린 것.
import { nothing, type TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import { type AiBlock, aiBlockLine } from "../../shared/ui/ai_block";
import { can, type App } from "../../shell/app";
import { partOf, SET_TITLE } from "./settings";

export type { AiBlock };
/** 응답의 판정 한 칸: null = 시작할 수 있음 · undefined = 옛 서버(값 없음) */
export type Ready = AiBlock | null | undefined;

const OFF: AiBlock = { code: "ai_off", msg: "" };
/** 화면이 쓸 판정: 응답에 ready 가 있으면 그 칸들 가운데 처음 걸리는 것, 없으면(옛 서버) ai 가 false 일 때만 'AI 키 없음' */
export function blockOf(ready: Ready[] | undefined, ai?: boolean): AiBlock | null {
  if (ready) return ready.find((b): b is AiBlock => !!b) ?? null;
  return ai === false ? OFF : null;
}
/** 까닭 한 줄. offText = AI 키가 없을 때 그 화면이 쓰던 글 */
export function aiWhy(app: App, b: AiBlock | null, offText: string): TemplateResult | typeof nothing {
  if (!b) return nothing;
  const part = b.keys?.length ? partOf(b.keys[0]) : "";
  return aiBlockLine(b, { owner: app.me.user.is_owner, offText,
    link: part && can(app, "admission", "admin") ? { href: href(app.ws, part, "settings"), label: `${SET_TITLE[part]} › AI 지시문` } : undefined });
}
