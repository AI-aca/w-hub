// 학생 요약 옆 창(항목 117 — 뼈대 9절: 표를 보면서 한 학생의 자세한 것을 읽는 일은 옆 창, 보던 표는 그대로).
// 다른 메뉴 표의 학생 이름(링크에 data-sheet=<학생>)을 보통으로 누르면 main.ts 가 가로채 여기를 부른다. Ctrl·가운데 누름·새 탭은 링크 그대로.
// 값은 studentGet 하나: 이름·학교·학년·센터·구분 칩 + 탭 상태 한 줄(summary — 학생 화면 탭 아래 한 줄과 같은 말, tabline.ts). 새 서버 함수 없음.
// 못 열면 화면을 옮기지 않고 알림 한 줄(#204 검수 2): 센터 밖 403 · 없는 학생 404 · 연결·서버 실패. [그만두기]로 끊었으면 아무것도 하지 않는다(검수 4).
// 응답이 왔을 때 주소가 누른 때와 다르면(그사이 다른 화면으로 감) 열지 않는다(검수 1 — 떠난 표의 옆 창이 새 화면 위에 뜨지 않게).
// 맨 아래 주 단추 [학생 화면 열기] = 그 링크가 가던 주소(처음 연 목록은 떠나온 그 표 — #193 규칙, main.ts noteOrigin).
import "./sheet.css";
import { html, nothing } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { gradeOf } from "../../shared/core/grade";
import { MENUS } from "../../shared/core/menu";
import { STU_TAB_MENU, stuTabHref } from "../../shared/core/sturoute";
import { openSheet } from "../../shared/ui/dialog";
import { toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { visibleMenus } from "../../shell/layout";
import { studentSheet } from "../../shell/studentreg";
import { centerName, type Detail, label } from "./state";
import { tabLine, type TabKey } from "./tabline";
import { trackChips } from "./tracks";
import { foreignChips } from "./foreign_reg";

/** 탭 이름(학생 화면 탭과 같은 말) */
const LABEL: Record<TabKey, string> = { info: "학생 정보", mock: "모의고사", naesin: "내신", diag: "온라인 진단", class: "실전특강", record: "생기부", essay: "자소서", interview: "면접", apply: "지원·합격" };
/** 차례 = 학생 화면 탭과 같게 위 띠 메뉴 표(menu.ts MENUS) 차례(#202) */
const ORDER = MENUS.map((m) => m.key).filter((k): k is TabKey => k !== "students" && k in STU_TAB_MENU);

/** 빠르게 다른 이름을 눌렀으면 앞 응답은 버린다 */
let seq = 0;

/** 못 연 까닭 한 줄(검수 2 총괄 결정의 말) */
function why(e: unknown): string {
  if (e instanceof ApiError && (e.status === 403 || e.code === "area_closed")) return "볼 수 있는 센터 밖의 학생입니다.";
  if (e instanceof ApiError && e.status === 404) return "학생을 찾을 수 없습니다.";
  return "학생 요약을 불러오지 못했습니다. 이름을 다시 눌러 주십시오.";
}

async function openSummary(app: App, id: string, to: string, at: string): Promise<void> {
  const my = ++seq;
  let d: Detail;
  try { d = await api<Detail>("studentGet", { id }); } catch (e) {
    if (my !== seq || location.hash !== at || (e instanceof ApiError && e.code === "cancel")) return;
    toast(why(e), "bad");
    return;
  }
  if (my !== seq || location.hash !== at) return;
  const s = d.student;
  const menus = new Set(visibleMenus(app).map((m) => m.key));
  const center = s.center_id != null && app.ws !== "yonsei" ? centerName(app, s.center_id) : "";
  const facts = [gradeOf(s.entry_year), s.school_name, center].filter(Boolean).join(" | ");
  // 학생 화면과 같은 규칙: 위 띠에 없는 메뉴·볼 수 없는 묶음(summary null)의 탭은 빼고, 기록이 없으면 흐리게
  const rows = ORDER.filter((k) => k !== "info" && menus.has(STU_TAB_MENU[k])).map((k) => ({ k, t: tabLine(app, d.summary, k) })).filter((x) => !x.t.hidden);
  openSheet(label(s), () => html`<div class="db stu-sum" data-testid="stu-sheet">
      <div class="stu-sum-chips">${d.adm_regs ? foreignChips(d.adm_regs) : trackChips({ tracks: d.tracks?.list ?? s.tracks, status: s.status, paused: d.tracks ? d.tracks.paused : s.paused }, true)}${s.status === "archived" ? html`<span class="chip warn">명단에서 뺌</span>` : nothing}</div>
      ${rows.length ? html`<dl class="stu-sum-tabs" aria-label="일마다 지금 상태">${rows.map(({ k, t }) => html`<div class=${t.dim ? "dim" : ""}>
        <dt><a href=${stuTabHref(app.ws, s.id, k)}>${LABEL[k]}</a></dt><dd>${t.line || "-"}</dd></div>`)}</dl>` : nothing}
    </div>
    <div class="df"><a class="btn pri" href=${to}>학생 화면 열기</a></div>`, { subtitle: () => facts, className: "stu-sum-sheet", leave: null });
}

studentSheet.open = openSummary;
