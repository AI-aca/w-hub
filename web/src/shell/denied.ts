// 들어갈 수 없는 주소 안내(품질 97 재검수 X-2·1-5): 권한이 없는 화면·없는 주소·아직 열지 않은(꺼진) 메뉴로 들어오면
// 말없이 다른 화면으로 보내지 않고, 왜 못 여는지와 갈 곳(단추)을 보인다. 주소는 그대로 둔다(무엇을 열려 했는지 보이게).
import { html, nothing, type TemplateResult } from "lit-html";
import { ADMIN_MENU, MENUS } from "../shared/core/menu";
import { href, withQ } from "../shared/core/route";
import { type App, can } from "./app";
import { head } from "./layout";

export type DenyKind = "perm" | "missing" | "soon";
const TITLE: Record<DenyKind, string> = {
  perm: "이 화면을 볼 권한이 없습니다",
  missing: "찾는 화면이 없습니다",
  soon: "아직 열지 않은 화면입니다",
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

/** 메뉴 안 세부 주소(화면 키) 판정 — 왼쪽 목록이 있는 메뉴는 모두 이것 하나로 정한다(화면_기준 5-4).
 *  keys = 그 메뉴의 화면 목록 정의에 있는 키 전부(권한과 무관). 비었거나 목록에 있으면 null, 없으면 '찾는 화면이 없습니다' 안내 */
export function unknownScreen(menu: string, want: string | undefined, keys: readonly string[], go: { href: string; label: string }): TemplateResult | null {
  if (!want || keys.includes(want)) return null;
  return deniedMain({ kind: "missing", msg: `‘${menu}’에 그런 화면이 없습니다. 주소가 잘못되었거나 없어진 화면입니다. 왼쪽 목록에서 골라 주세요.`, go });
}

/** 이 작업공간의 영역 표시 이름(권한과 무관, 서버 me.ws_areas — 옛 서버면 내 권한 영역에서) */
export function areaName(app: App, area: string, ws = app.ws): string | undefined {
  return (app.me.ws_areas ?? app.me.areas).find((a) => a.workspace_id === ws && a.area === area)?.name;
}

/** 원장만 쓰는 관리 › [센터·학교·강사]로 보내는 안내 한 곳(#215 qSetupGo 방식): 원장이면 그 화면 링크 + does, 아니면 원장님께 ask 요청.
 *  ask 는 조사까지(예: '학교 추가를') */
export function orgGo(app: App, does: string, ask: string): TemplateResult {
  return app.me.user.is_owner ? html`관리 › <a href=${href(app.ws, "admin", "org")}>[센터·학교·선생님]</a>에서 ${does}`
    : html`관리자에게 ${ask} 요청하세요(관리 › [센터·학교·선생님]은 원장님 계정만 씁니다)`;
}

/** 내신 화면에 과목 · 학교가 없을 때 본문 안내 상자 하나(조건 줄에는 고르는 것만 — 총괄 결정 12-24). 없는 것만 한 줄씩, 다 있으면 null */
export function naesinNeed(app: App, subject: boolean, school: boolean, center: number): TemplateResult | null {
  if (subject && school) return null;
  return html`<div class="card" data-testid="naesin-need"><div class="empty">
    ${subject ? nothing : html`<div>이 센터에 사용 중인 과목이 없습니다. ${can(app, "analysis", "admin") ? html`<a class="btn sm" href=${withQ(href(app.ws, "naesin", "qsettings"), { c: center })}>내신 설정에서 과목 넣기</a>` : "과목은 내신 설정(관리 권한)에서 만듭니다."}</div>`}
    ${school ? nothing : html`<div style=${subject ? "" : "margin-top:var(--sp-2)"}>이 센터에 등록된 학교가 없습니다. ${orgGo(app, "추가합니다", "학교 추가를")}.</div>`}</div></div>`;
}

/** 내신: 보던 과목을 다른 분이 삭제하거나 껐음 — 다른 과목으로 넘어가지 않고 그 자리에 머문다(보던 표는 부르는 쪽이 잠금) */
export const goneNote = (name: string): TemplateResult => html`<div class="callout al-in" role="alert" data-testid="pick-gone">보던 과목(${name})이 삭제되었거나 꺼졌습니다. 다시 골라 주세요.</div>`;

/** 내신: 보던(주소에 적힌) 센터가 꺼졌거나 내 담당이 아님. 이름은 이 탭에서 보던 센터일 때만 안다(서버는 못 보는 센터의 이름을 주지 않음) */
export const goneCenter = (name: string): TemplateResult => html`<div class="callout al-in" role="alert" data-testid="pick-gone">보던 센터${name ? `(${name})` : ""}가 꺼졌거나 담당에서 빠졌습니다. 다시 골라 주세요.</div>`;

/** 위 메뉴 단위(#/작업공간/메뉴): 이 사람이 못 여는 메뉴 주소 */
export function menuDenied(app: App, key: string): TemplateResult {
  const home = { href: href(app.ws, "home"), label: "홈으로 가기" };
  // 위 띠 [관리] = 원장 계정만 쓰는 화면(권한 단계 '관리'와 이름이 같아 가름 — 홈·관리 둘러보기 H4 총괄 결정)
  if (key === ADMIN_MENU.key) return deniedMain({ kind: "perm", msg: "이 화면은 원장님 계정만 씁니다. 권한 단계의 관리와는 다른 것입니다.", go: home });
  const def = MENUS.find((m) => m.key === key);
  const missing = deniedMain({ kind: "missing", msg: "주소가 잘못되었거나 없어진 화면입니다. 위 메뉴에서 골라 주세요.", go: home });
  if (!def) return missing;
  const wsName = app.me.workspaces.find((w) => w.id === app.ws)?.name ?? "";
  // 이 작업공간에 그 메뉴의 영역이 하나도 없음(예: 작업공간 B의 수업) — 권한 문제가 아니다(검수 R-11). 옛 서버(ws_areas 없음)는 원장만 가를 수 있음
  const known = app.me.ws_areas ?? (app.me.user.is_owner ? app.me.areas : null);
  if (known && !def.areas.some((a) => known.some((x) => x.workspace_id === app.ws && x.area === a))) {
    return deniedMain({ kind: "missing", msg: `${wsName ? `${wsName}에는` : "이 작업공간에는"} 이 화면이 없습니다. 위 메뉴에서 골라 주세요.`, go: home });
  }
  const name = def.name; // 위 메뉴 이름은 작업공간과 상관없이 하나(docs/화면_기준.md 1-2)
  const acc = app.me.access[app.ws] ?? {};
  if (app.me.user.is_owner || def.areas.some((a) => acc[a])) {
    return deniedMain({ kind: "soon", msg: `‘${name}’ 화면은 아직 열지 않았습니다. 열리면 위 메뉴에 나타납니다.`, go: home });
  }
  return deniedMain({ kind: "perm", msg: `이 계정에는 ‘${name}’ 화면을 쓸 권한이 없습니다. 필요하면 관리자에게 권한을 요청하세요.`, go: home });
}
