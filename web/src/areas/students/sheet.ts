// 학생 요약 옆 창(항목 117 — 뼈대 9절: 표를 보면서 한 학생의 자세한 것을 읽는 일은 옆 창, 보던 표는 그대로).
// 다른 메뉴 표의 학생 이름(링크에 data-sheet=<학생>)을 보통으로 누르면 main.ts 가 가로채 여기를 부른다. Ctrl·가운데 누름·새 탭은 링크 그대로.
// 값은 studentGet 하나: 이름·학교·학년·센터·구분 칩 + 탭 상태 한 줄(summary — 학생 화면 탭 아래 한 줄과 같은 말, tabline.ts). 새 서버 함수 없음.
// 볼 수 없는 학생(학생 권한 없음·센터 밖 — 서버가 거절)이면 창을 열지 않고 false 를 돌려 링크대로 간다(지금과 같음).
// 맨 아래 주 단추 [학생 화면 열기] = 그 링크가 가던 주소(처음 연 목록은 떠나온 그 표 — #193 규칙, main.ts noteOrigin).
import "./sheet.css";
import { html, nothing } from "lit-html";
import { api } from "../../shared/core/api";
import { gradeOf } from "../../shared/core/grade";
import { STU_TAB_MENU, stuTabHref } from "../../shared/core/sturoute";
import { openSheet } from "../../shared/ui/dialog";
import { centersOf, type App } from "../../shell/app";
import { visibleMenus } from "../../shell/layout";
import { studentSheet } from "../../shell/studentreg";
import { type Detail, label } from "./state";
import { tabLine, type TabKey } from "./tabline";
import { trackChips } from "./tracks";

/** 탭 이름(학생 화면 탭과 같은 말·같은 차례) */
const LABEL: Record<TabKey, string> = { info: "학생 정보", mock: "모의고사", naesin: "내신", class: "실전특강", record: "생기부", essay: "자소서", interview: "면접", apply: "지원·합격" };
const ORDER = Object.keys(STU_TAB_MENU) as TabKey[];

/** 빠르게 다른 이름을 눌렀으면 앞 응답은 버린다 */
let seq = 0;

async function openSummary(app: App, id: string, to: string): Promise<boolean> {
  const my = ++seq;
  let d: Detail;
  try { d = await api<Detail>("studentGet", { id }); } catch { return my === seq ? false : true; }
  if (my !== seq) return true;
  const s = d.student;
  const menus = new Set(visibleMenus(app).map((m) => m.key));
  const center = s.center_id != null && app.ws !== "yonsei" ? centersOf(app).find((c) => c.id === s.center_id)?.name ?? "" : "";
  const facts = [gradeOf(s.entry_year), s.school_name, center].filter(Boolean).join(" | ");
  // 학생 화면과 같은 규칙: 위 띠에 없는 메뉴·볼 수 없는 묶음(summary null)의 탭은 빼고, 기록이 없으면 흐리게
  const rows = ORDER.filter((k) => k !== "info" && menus.has(STU_TAB_MENU[k])).map((k) => ({ k, t: tabLine(app, d.summary, k) })).filter((x) => !x.t.hidden);
  openSheet(label(s), () => html`<div class="db stu-sum" data-testid="stu-sheet">
      <div class="stu-sum-chips">${trackChips({ tracks: d.tracks?.list ?? s.tracks, status: s.status }, true)}${s.status === "archived" ? html`<span class="chip warn">보관됨</span>` : nothing}</div>
      ${rows.length ? html`<dl class="stu-sum-tabs" aria-label="일마다 지금 상태">${rows.map(({ k, t }) => html`<div class=${t.dim ? "dim" : ""}>
        <dt><a href=${stuTabHref(app.ws, s.id, k)}>${LABEL[k]}</a></dt><dd>${t.line || "—"}</dd></div>`)}</dl>` : nothing}
    </div>
    <div class="df"><a class="btn pri" href=${to}>학생 화면 열기</a></div>`, { subtitle: () => facts, className: "stu-sum-sheet" });
  return true;
}

studentSheet.open = openSummary;
