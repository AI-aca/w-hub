// 홈: 내가 쓸 수 있는 업무와 할 일. 실제 숫자만 보여 준다(가짜 숫자 없음).
import { html, nothing } from "lit-html";
import { api } from "../../shared/core/api";
import { MENUS } from "../../shared/core/menu";
import { href } from "../../shared/core/route";
import { ROLE_KO } from "../../shared/core/types";
import type { App, View } from "../../shell/app";
import { centersOf } from "../../shell/app";
import { head } from "../../shell/layout";

interface Counts { ws: string; students?: number; pending?: number }
let counts: Counts | null = null;
let loading = "";

function load(app: App): void {
  if (loading === app.ws || counts?.ws === app.ws) return;
  loading = app.ws;
  const c: Counts = { ws: app.ws };
  const jobs: Promise<unknown>[] = [];
  if (app.me.access[app.ws]?.students) {
    jobs.push(api<{ rows: unknown[] }>("studentList").then((r) => { c.students = r.rows.length; }).catch(() => {}));
  }
  if (app.me.user.is_owner) {
    jobs.push(api<{ users: { status: string }[] }>("userList").then((r) => { c.pending = r.users.filter((u) => u.status === "pending").length; }).catch(() => {}));
  }
  Promise.all(jobs).then(() => { counts = c; loading = ""; app.redraw(); });
}
export const resetHome = () => { counts = null; };

export function homeView(app: App): View {
  load(app);
  const c = counts?.ws === app.ws ? counts : null;
  const acc = app.me.access[app.ws] ?? {};
  const areas = app.me.areas.filter((a) => a.workspace_id === app.ws);
  const cname = (ids: number[] | null) => ids ? ids.map((id) => centersOf(app).find((x) => x.id === id)?.name ?? id).join("·") : "전체 센터";
  const menuOf = (area: string) => MENUS.find((m) => m.areas.includes(area));
  // 내 업무: 메뉴 하나에 한 줄(내신·실전특강처럼 영역이 둘인 메뉴는 한 줄 안에 영역마다 줄을 바꿔 보인다, 미리 훑기 ⑪)
  const byMenu = MENUS.map((m) => [m, areas.filter((a) => acc[a.area] && a.ready && menuOf(a.area) === m)] as const).filter(([, as]) => as.length);
  return {
    main: html`${head({ title: `${app.me.user.name || "선생님"}님, 안녕하세요` })}
    <div class="content">
      <div class="kpis">
        ${c?.students != null ? html`<a class="kpi link" href=${href(app.ws, "students")}><div class="k">학생</div><div class="v num">${c.students}명</div><div class="s">${cname(acc.students?.center_ids ?? null)}</div></a>` : nothing}
        ${c?.pending != null ? html`<a class="kpi link" href=${href(app.ws, "admin", "users")}><div class="k">승인 대기 계정</div><div class="v num ${c.pending ? "bad" : ""}">${c.pending}개</div><div class="s">눌러서 승인</div></a>` : nothing}
        ${!c ? html`<div class="kpi"><div class="k">불러오는 중…</div><div class="v" style="visibility:hidden">0</div></div>` : nothing}
      </div>
      <div class="card">
        <div class="ch"><h3>내 업무</h3><span class="note">지금 쓸 수 있는 메뉴와 내 권한입니다.</span></div>
        <div class="cb flush tbox">
          <table class="t"><thead><tr><th>메뉴</th><th>영역</th><th>권한</th><th>범위</th></tr></thead><tbody>
          ${byMenu.map(([m, as]) => html`<tr>
            <td><a href=${href(app.ws, m.key)}><b>${m.name}</b></a></td>
            <td>${as.map((a, i) => html`${i ? html`<br>` : nothing}${a.name}`)}</td>
            <td>${as.map((a, i) => html`${i ? html`<br>` : nothing}${ROLE_KO[acc[a.area].role]}`)}</td>
            <td>${as.map((a, i) => html`${i ? html`<br>` : nothing}${a.uses_centers ? cname(acc[a.area].center_ids) : "—"}`)}</td></tr>`)}
          </tbody></table>
        </div>
      </div>
    </div>`,
  };
}
