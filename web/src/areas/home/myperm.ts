// 오른쪽 위 내 계정 메뉴(.me .pop) 안의 '내 권한'(화면_기준 1-9: 홈의 권한 목록표를 이리로 옮김).
// 지금 작업공간 기준. 원장 = '전체 권한 (원장)'. 그 밖 = 쓸 수 있는(권한이 있고 완성된) 영역마다 권한 단계와 센터 범위.
// 영역·센터·작업공간 이름은 서버(me)가 준 것만 쓴다(코드에 기관·센터 이름을 적지 않음).
import { html, type TemplateResult } from "lit-html";
import { MENUS } from "../../shared/core/menu";
import { ROLE_KO, type Role } from "../../shared/core/types";
import { type App, centersOf, wsName } from "../../shell/app";
import "./home.css";

/** 권한 단계를 쉬운 말로(무엇을 할 수 있는지) */
const CAN_KO: Record<Role, string> = { owner: "모두", admin: "보기·입력·설정", editor: "보기·입력", viewer: "보기만" };

export function myPerms(app: App): TemplateResult {
  const where = wsName(app);
  if (app.me.user.is_owner) {
    return html`<div class="myperm" aria-label="내 권한"><div class="mp-h">내 권한 <span>${where}</span></div>
      <p class="mp-all">전체 권한 (원장)</p></div>`;
  }
  const acc = app.me.access[app.ws] ?? {};
  const menuAt = (area: string) => { const i = MENUS.findIndex((m) => m.areas.includes(area)); return i < 0 ? MENUS.length : i; };
  const rows = app.me.areas.filter((a) => a.workspace_id === app.ws && a.ready && acc[a.area])
    .sort((a, b) => menuAt(a.area) - menuAt(b.area) || a.sort - b.sort);
  const cname = (ids: number[] | null) => ids ? ids.map((id) => centersOf(app).find((c) => c.id === id)?.name ?? "").filter(Boolean).join("·") || "센터 없음" : "전체 센터";
  return html`<div class="myperm" aria-label="내 권한"><div class="mp-h">내 권한 <span>${where}</span></div>
    ${rows.length ? html`<ul class="mp-list">${rows.map((a) => {
      const x = acc[a.area];
      return html`<li data-area=${a.area}><b>${a.name}</b><span class="mp-r">${ROLE_KO[x.role]}<small>${CAN_KO[x.role]}</small></span>${a.uses_centers ? html`<span class="mp-c">${cname(x.center_ids)}</span>` : ""}</li>`;
    })}</ul>`
      : html`<p class="mp-none">이 작업공간에서 쓸 수 있는 권한이 없습니다. 원장님께 요청하세요.</p>`}</div>`;
}
