// 들어갈 수 없는 주소 안내(품질 97 재검수 X-2·1-5): 권한이 없는 화면·없는 주소·준비 중인 메뉴로 들어오면
// 말없이 다른 화면으로 보내지 않고, 왜 못 여는지와 갈 곳(단추)을 보인다. 주소는 그대로 둔다(무엇을 열려 했는지 보이게).
import { html, nothing, type TemplateResult } from "lit-html";
import { ADMIN_MENU, MENUS } from "../shared/core/menu";
import { href } from "../shared/core/route";
import type { App } from "./app";
import { head } from "./layout";

export type DenyKind = "perm" | "missing" | "soon";
const TITLE: Record<DenyKind, string> = {
  perm: "이 화면을 볼 권한이 없습니다",
  missing: "찾는 화면이 없습니다",
  soon: "아직 준비 중인 화면입니다",
};

/** 안내 카드. msg = 쉬운 말 한두 문장, go = 갈 곳(첫 단추) */
export function deniedMain(o: { kind: DenyKind; msg: string; go: { href: string; label: string } }): TemplateResult {
  return html`${head({ title: TITLE[o.kind] })}
  <div class="content"><div class="card" role="alert" data-testid="denied" data-kind=${o.kind}><div class="cb">
    <p style="margin:0 0 14px">${o.msg}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <a class="btn pri" href=${o.go.href}>${o.go.label}</a>
      ${history.length > 1 ? html`<button class="btn" @click=${() => history.back()}>이전 화면으로</button>` : nothing}
    </div>
  </div></div></div>`;
}

/** 위 메뉴 단위(#/작업공간/메뉴): 이 사람이 못 여는 메뉴 주소 */
export function menuDenied(app: App, key: string): TemplateResult {
  const home = { href: href(app.ws, "home"), label: "홈으로 가기" };
  if (key === ADMIN_MENU.key) return deniedMain({ kind: "perm", msg: "‘관리’ 화면은 원장님 계정만 볼 수 있습니다.", go: home });
  const def = MENUS.find((m) => m.key === key);
  if (!def) return deniedMain({ kind: "missing", msg: "주소가 잘못되었거나 없어진 화면입니다. 위 메뉴에서 골라 주세요.", go: home });
  const name = (def.nameFromArea && app.me.areas.find((a) => a.workspace_id === app.ws && a.area === def.nameFromArea)?.name) || def.name;
  const acc = app.me.access[app.ws] ?? {};
  if (app.me.user.is_owner || def.areas.some((a) => acc[a])) {
    return deniedMain({ kind: "soon", msg: `‘${name}’ 화면은 아직 옮기는 중입니다. 준비되면 위 메뉴에 나타납니다.`, go: home });
  }
  return deniedMain({ kind: "perm", msg: `이 계정에는 ‘${name}’ 화면을 쓸 권한이 없습니다. 필요하면 원장님께 권한을 요청해 주세요.`, go: home });
}
