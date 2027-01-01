// '새 학기 반 예정이 아직 적용 전' 알림 한 줄(총괄 지시 12-31): 이 학기를 향한 반 예정 가운데 수강 등록에 옮기지 않은 학생이 있고 학기가 이미 시작했을 때만 보인다.
//   새 학기 첫날부터는 이 학기가 저절로 열려, 앞 학기에서만 누를 수 있는 [새 학기에 넣기]를 찾기 어렵고 그사이 앞 학기 반으로 기록을 넣게 된다. 수 = 서버 classTerm 의 next_wait(areas/class/next.ts nextWait).
import { html, nothing, type TemplateResult } from "lit-html";
import { href } from "../../shared/core/route";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { S, type Term } from "./state";

/** 이 학기 바로 앞에 시작한 학기(같은 과정 먼저) — 그 학기의 '새 학기 반 나누기'에서 적용한다 */
function prevTerm(): Term | undefined {
  const ts = S.meta?.terms ?? [], cur = ts.find((t) => t.id === S.termId);
  if (!cur?.starts_on) return undefined;
  const L = ts.filter((t) => t.starts_on && t.starts_on < cur.starts_on!).sort((a, b) => b.starts_on!.localeCompare(a.starts_on!));
  return L.find((t) => t.course_id === cur.course_id) ?? L[0];
}
/** at = roster(학생·반편성 › 새 학기 반 나누기) · week(주간 기록 표 위) */
export function nextWaitLine(app: App, at: "roster" | "week"): TemplateResult | typeof nothing {
  const n = S.term?.next_wait ?? 0, p = prevTerm();
  if (!n) return nothing;
  return html`<div class="callout al-in" role="status" data-testid="next-wait-line" style="margin-bottom:var(--sp-3)">${at === "roster" ? `이 학기의 반 예정이 아직 적용 전입니다(바뀌는 학생 ${n}명).`
    : `새 학기 반 예정이 아직 적용 전입니다(바뀌는 학생 ${n}명). 적용 전에 넣은 기록은 반이 바뀌는 학생이면 적용 뒤 이 표에서 보이지 않습니다.`}
    ${!can(app, "class", "admin") ? "관리 권한이 있는 분께 알려 주세요." : p ? html`<a class="btn" href=${href(app.ws, "class", String(p.id), "roster", "next", String(S.termId))}>적용하러 가기</a>` : nothing}</div>`;
}
