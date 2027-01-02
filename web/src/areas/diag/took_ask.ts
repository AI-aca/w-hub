// 온라인 진단 설정 › 학급 목록: 이름을 고친 학급의 옛 이름으로 적힌 응시가 있을 때 배정 반도 새 이름으로 바꿀지 묻기.
//   응시는 학급을 이름 글자로 들고 있어, 바꾸지 않으면 그 응시의 성적표에는 옛 이름이 나간다. 아직 쓰지 않은 입장 코드도 그 코드로 시작하면 코드에 적힌 학급이 배정 반이 되므로 나란히 묻는다.
//   판단은 서버(lib/diag_took_move.ts): 옛 이름으로 적힌 응시나 입장 코드가 있을 때만 took_ask 가 온다.
import { html } from "lit-html";
import { josa } from "../../shared/core/josa";
import { openChoice } from "../../shared/ui/ui";

/** n = 응시 수 · codes = 아직 쓰지 않은 입장 코드 수 */
export interface TookAsk { from: string; to: string; n: number; codes: number }
type How = "move" | "keep";

/** can = 응시를 바꿀 수 있는 분(온라인 진단 편집). 아니면 응시는 그대로 남는다고 알리고 저장할지만 묻는다. 취소하면 null(저장하지 않음 — 고친 이름은 그대로) */
export function askTook(list: TookAsk[], can: boolean): Promise<How | null> {
  const n = list.reduce((a, x) => a + x.n, 0), codes = list.reduce((a, x) => a + x.codes, 0), and = (xs: (string | false)[], by: string) => xs.filter(Boolean).join(by);
  const where = and([n > 0 && "이 응시들", codes > 0 && "이 코드로 볼 시험"], "과 ");
  return new Promise((done) => openChoice("응시의 배정 반", (close) => {
    const pick = (x: How | null) => () => { done(x); close(); };
    return html`<div class="db" data-testid="diag-took">${list.map((x) => html`<p>'${x.from}'${josa(x.from, "으로").slice(x.from.length)} 적은 <b>${and([x.n > 0 && `응시 ${x.n}건`, x.codes > 0 && `아직 쓰지 않은 입장 코드 ${x.codes}개`], " · ")}</b> → 새 이름 '${x.to}'</p>`)}
      ${can ? html`<p>이 학급으로 적은 ${and([n > 0 && `응시 ${n}건의 배정 반`, codes > 0 && `입장 코드 ${codes}개의 학급`], "과 ")}도 새 이름으로 바꿀까요?</p><p>그대로 두면 ${where}의 성적표에는 고치기 전 이름이 나옵니다. 점수는 어느 쪽이든 바뀌지 않습니다.</p>`
        : html`<p>학급 이름만 바뀌고, ${where}의 성적표에는 고치기 전 이름이 그대로 나옵니다.</p><p>함께 바꾸려면 취소하고, 온라인 진단 입력 권한도 있는 분이 이름을 고쳐야 합니다.</p>`}</div>
    <div class="df"><button class="btn" data-testid="diag-took-cancel" @click=${pick(null)}>취소</button><div class="sp"></div>
      ${can ? html`<button class="btn" data-testid="diag-took-keep" @click=${pick("keep")}>그대로 두기</button><button class="btn pri" data-testid="diag-took-move" @click=${pick("move")}>함께 바꾸기</button>`
        : html`<button class="btn pri" data-testid="diag-took-keep" @click=${pick("keep")}>이름만 저장</button>`}</div>`;
  }, { leave: null, onClose: () => done(null) }));
}
