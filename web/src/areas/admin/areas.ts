// 관리 › 메뉴 켜기·끄기(원장 전용, 총괄 지시 12-23). 서버 areaList · areaReadySet(이미 있는 core.workspace_areas.ready 를 바꿈 — 새 표 없음).
//   닫으면 그 영역의 메뉴(원장 포함)와 원장 아닌 계정의 그 영역 동작이 가려지고, 권한 줄은 지우지 않아 다시 열면 그대로 돌아온다.
//   누르기 전에 무엇이 가려지는지(메뉴 · 권한 있는 선생님 수 · 따라 닫히는 학생 화면) 확인 창으로 보인다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { areaKo, MENUS } from "../../shared/core/menu";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type Col, table, type TableState } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { head } from "../../shell/layout";
import "./admin.css";

interface Area { workspace_id: string; area: string; name: string; sort: number; ready: boolean; members: number }
interface Ws { id: string; name: string }
const S = { areas: null as Area[] | null, wss: [] as Ws[], err: "", busy: "", t: {} as Record<string, TableState> };

/** 닫으면 따라 닫히는 학생 쪽 화면(서버가 그 영역의 열림을 같이 본다 — lib/admission_studentlink.ts · lib/diag_exam.ts) */
const ALSO: Record<string, string> = { admission: "학생 링크 화면(학생이 자소서·과제를 보는 곳)도 열리지 않습니다.", scores_diag: "응시 화면(고정 PC 진단)도 열리지 않습니다." };

const SEEN = newSeen();
let old = false;
/** 처음 열 때, 그리고 다른 화면에 갔다가 다시 들어올 때마다 받는다(그사이 다른 원장이 켜고 끈 것이 새로 고칠 때까지 안 보였다). 받는 동안은 앞 표를 보이고 단추만 막는다 */
export function ensureAreas(app: App): void {
  old = cameBack(SEEN) || old;
  if (!S.busy && (S.areas ? old : old || !S.err)) { S.err = ""; void load(app); } // 켜고 끄는 중이면 끝난 뒤 스스로 받는다
}
async function load(app: App): Promise<void> {
  S.busy = "load"; old = false;
  try {
    const r = await api<{ areas: Area[]; workspaces: Ws[] }>("areaList");
    S.areas = r.areas; S.wss = r.workspaces; S.err = "";
  } catch (e) { if (S.areas) toast(errMsg(e), "bad"); else S.err = errMsg(e); } // 못 받으면 앞 표를 두고 알린다
  S.busy = "";
  app.redraw();
}

/** 이 영역을 닫으면(열면) 바뀌는 위 띠 메뉴: 그 메뉴의 영역이 모두 닫히면 메뉴가 사라지고, 일부만 닫히면 메뉴 안 그 부분만 */
function menusOf(a: Area, all: Area[]): { gone: string[]; part: string[] } {
  const inWs = all.filter((x) => x.workspace_id === a.workspace_id);
  const gone: string[] = [], part: string[] = [];
  for (const m of MENUS.filter((x) => x.areas.includes(a.area))) {
    const others = inWs.filter((x) => x.area !== a.area && m.areas.includes(x.area) && x.ready);
    (others.length ? part : gone).push(m.name);
  }
  return { gone, part };
}

function closeMsg(a: Area, ws: string, all: Area[]): TemplateResult {
  const { gone, part } = menusOf(a, all);
  return html`<p><b>${ws} · ${areaKo(a.area, a.name)}</b> 메뉴를 끄면 가려지는 것:</p><ul class="area-hide">
    ${gone.length ? html`<li>맨 위 메뉴 <b>${gone.join(" · ")}</b> — 원장님 화면에서도 사라집니다.</li>` : nothing}
    ${part.length ? html`<li>메뉴 <b>${part.join(" · ")}</b> 안에서 이 화면들이 사라집니다(그 메뉴의 다른 화면은 켜져 있어 메뉴는 남음 — 이 권한만 있는 선생님에게는 메뉴도 사라짐).</li>` : nothing}
    <li>이 메뉴 권한이 있는 선생님 <b>${a.members}명</b>은 이 화면과 자료를 바로 볼 수 없습니다.</li>
    ${ALSO[a.area] ? html`<li>${ALSO[a.area]}</li>` : nothing}
  </ul><p class="note">자료와 권한은 삭제하지 않습니다. 이 화면에서 [이 메뉴 켜기]를 누르면 그대로 돌아옵니다.</p>`;
}
function openMsg(a: Area, ws: string, all: Area[]): TemplateResult {
  const { gone, part } = menusOf(a, all);
  const ms = [...gone, ...part];
  return html`<p><b>${ws} · ${areaKo(a.area, a.name)}</b> 메뉴를 켭니다.</p><ul class="area-hide">
    ${ms.length ? html`<li>맨 위 메뉴 <b>${ms.join(" · ")}</b>에 이 화면들이 보입니다.</li>` : nothing}
    <li>이 메뉴 권한이 있는 선생님 <b>${a.members}명</b>이 바로 쓸 수 있습니다.</li>
  </ul><p class="note">처음 켜는 메뉴면 그 화면을 먼저 둘러봐 주세요.</p>`;
}

async function toggle(app: App, a: Area, ws: string): Promise<void> {
  const all = S.areas ?? [];
  const to = !a.ready;
  if (!await ask(to ? "이 메뉴를 켤까요?" : "이 메뉴를 끌까요?", to ? openMsg(a, ws, all) : closeMsg(a, ws, all), to ? "이 메뉴 켜기" : "이 메뉴 끄기")) return;
  S.busy = a.workspace_id + "/" + a.area;
  app.redraw();
  try {
    await api("areaReadySet", { workspace_id: a.workspace_id, area: a.area, ready: to, from: a.ready });
    toast(to ? `${areaKo(a.area, a.name)} 메뉴를 켰습니다.` : `${areaKo(a.area, a.name)} 메뉴를 껐습니다. [이 메뉴 켜기]로 되돌릴 수 있습니다.`);
  } catch (e) {
    toast(e instanceof ApiError && e.code === "area_changed" ? saidAs("다른 창에서 먼저 바꿨습니다. 목록을 다시 불러왔습니다.", { why: errMsg(e), of: ["workspace_id", "area"] }) : errMsg(e), "bad"); // 켜짐 하나가 그 메뉴의 전부
  }
  S.busy = ""; S.areas = null;
  await load(app);
  await app.reloadMe(); // 위 띠 메뉴도 바로 맞춘다(원장도 닫힌 영역 메뉴는 안 보임)
}

export function areasMain(app: App): TemplateResult {
  const all = S.areas;
  const body = !all ? (S.err ? failHere(S.err, () => { S.err = ""; app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`)
    : S.wss.map((w) => {
      // 위 띠 메뉴가 없는 영역(일정)은 열고 닫아도 화면이 바뀌지 않아 목록에서 뺀다(총괄 결정 12-23 — 자료 · 권한 줄은 그대로)
      const rows = all.filter((a) => a.workspace_id === w.id && MENUS.some((m) => m.areas.includes(a.area)));
      const cols: Col<Area>[] = [
        { key: "name", label: "켜고 끌 것", left: true, value: (a) => areaKo(a.area, a.name) },
        { key: "menu", label: "맨 위 메뉴", wrap: true, mid: true, value: (a) => MENUS.filter((m) => m.areas.includes(a.area)).map((m) => m.name).join(" · ") },
        { key: "members", label: "권한 있는 선생님", num: true, value: (a) => a.members, cell: (a) => `${a.members}명` },
        { key: "ready", label: "상태", value: (a) => (a.ready ? "켜짐" : "꺼짐"), cell: (a) => html`<span class=${a.ready ? "chip ok" : "chip"}>${a.ready ? "켜짐" : "꺼짐"}</span>` },
        { key: "act", label: "켜기 · 끄기", act: true, value: () => "", cell: (a) => html`<button type="button" class="btn sm" ?disabled=${!!S.busy}
            aria-label=${`${w.name} ${areaKo(a.area, a.name)} ${a.ready ? "이 메뉴 끄기" : "이 메뉴 켜기"}`} @click=${() => toggle(app, a, w.name)}>${a.ready ? "이 메뉴 끄기" : "이 메뉴 켜기"}</button>` },
      ];
      S.t[w.id] ??= { sort: "", desc: false };
      return html`<div class="card area-card"><div class="ch"><h3>${w.name}</h3></div>${table(rows, cols, S.t[w.id], { redraw: app.redraw, label: `${w.name} 메뉴`, empty: "켜고 끌 메뉴가 없습니다." })}</div>`;
    });
  return html`${head({ title: "메뉴 켜기·끄기" })}<div class="content">
    <p class="note">끈 것은 원장님을 포함해 모두의 메뉴에서 사라집니다. 자료와 권한은 그대로 두므로 [이 메뉴 켜기]로 언제든 되돌릴 수 있습니다.</p>${body}</div>`;
}
