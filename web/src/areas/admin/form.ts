// 관리 편집 창(계정·센터·학교·강사)이 같이 쓰는 거절 안내.
// 편집 창의 저장 거절은 창 안에 보인다(검수 R-2): 알림(toast)은 열린 창(<dialog>) 뒤에 가려 안 보인다.
// 서버 문구의 앞머리로 어느 칸인지 가려 그 칸을 빨갛게 하고 바로 아래에 까닭을 적는다. 칸을 모르면 창 맨 위에 적는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { errMsg } from "../../shared/ui/ui";

export interface FormErr { msg: string; field: string }
// 서버 문구(supabase/functions/api/areas/admin/actions.ts) → 칸. 이름 겹침(센터·학교·선생님)과 선생님 이메일 겹침(SV5)도 그 칸에 붙인다.
const FIELD_OF: [RegExp, string][] = [
  [/^((센터|학교|선생님) )?이름(은|을)/, "name"], [/^같은 (센터에 같은 )?이름의/, "name"], [/^'.*' ?(은|는|은\(는\)) 다른 센터/, "name"],
  [/^메모는/, "memo"], [/^과목/, "subjects"], [/^연락처/, "phone"],
  [/^(이메일|등록된 계정의 이메일)/, "email"], [/^이미 .* 선생님에 연결된 계정/, "email"],
];
export const formErr = (e: unknown): FormErr => { const msg = errMsg(e); return { msg, field: FIELD_OF.find(([re]) => re.test(msg))?.[1] ?? "" }; };
export const BAD = "border-color:var(--bad);outline:2px solid var(--bad);outline-offset:-1px";
/** 칸 아래 까닭(그 칸이 틀렸을 때만) */
export const fieldMsg = (err: FormErr | null, k: string) => err && err.field === k
  ? html`<small role="alert" data-testid="form-error" data-field=${k} style="color:var(--bad);font-weight:600">${err.msg}</small>` : nothing;
/** 창 맨 위 까닭(어느 칸인지 모를 때) */
export const topMsg = (err: FormErr | null) => err && !err.field
  ? html`<div class="card" role="alert" data-testid="form-error" style="margin-bottom:12px;border-color:var(--bad);background:var(--bad-soft)"><div class="cb"><b>${err.msg}</b></div></div>` : nothing;
/** 그려진 뒤 틀린 칸(또는 맨 위 안내)으로 내려 보이게 하고 그 칸에 커서를 둔다 */
export const showErr = (dlg: string, err: FormErr) => requestAnimationFrame(() => {
  const d = document.querySelector(`dialog[aria-label="${dlg}"]`);
  const box = d?.querySelector<HTMLElement>("[data-testid=form-error]");
  box?.scrollIntoView({ block: "nearest" });
  if (err.field) d?.querySelector<HTMLElement>(`[data-f="${err.field}"]`)?.focus();
});
/** 다른 창(또는 다른 분)이 먼저 바꿔 저장을 거절당했을 때 창 맨 위 안내 + [다시 불러오기](계정·명부 같은 모양) */
export const changedBox = (testid: string, msg: string, reload: () => void): TemplateResult | typeof nothing => msg
  ? html`<div class="card" role="alert" data-testid=${testid} style="margin-bottom:12px;border-color:var(--bad);background:var(--bad-soft)"><div class="cb">
      <b>${msg}</b><div style="margin-top:8px"><button class="btn pri" @click=${reload}>다시 불러오기</button></div></div></div>` : nothing;
export const showChanged = (testid: string) => requestAnimationFrame(() => document.querySelector(`[data-testid=${testid}]`)?.scrollIntoView({ block: "nearest" }));
