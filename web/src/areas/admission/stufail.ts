// 학생 링크 화면 읽기 실패 자리(항목 117 읽기 다시 시도). 링크·토큰·서버 응답은 그대로 두고 화면에서만 가른다.
//   · 다시 해 볼 만한 실패 = 연결 끊김·시간 넘김·그만두기(상태 0) · 서버 오류(5xx) · 응답을 끝까지 못 읽음(bad_body) · 그 밖 화면 오류 → 까닭 + [다시 시도](공용 failHere)
//   · 서버가 받지 않은 실패(4xx — 링크가 맞지 않음 404 link_closed 등)는 다시 해도 같으므로 그 말만(예전 그대로)
import { html, type TemplateResult } from "lit-html";
import { ApiError } from "../../shared/core/api";
import { failHere } from "../../shared/ui/net";

/** 다시 해 볼 만한 실패인지 */
export const retryable = (e: unknown): boolean => !(e instanceof ApiError) || e.status === 0 || e.status >= 500 || e.code === "bad_body";
/** 실패 자리: again 이 있으면 까닭 + [다시 시도], 없으면 그 말만 */
export const stuFail = (msg: string, again: (() => void) | null): TemplateResult =>
  again ? failHere(msg, again) : html`<div class="empty" role="alert">${msg}</div>`;
