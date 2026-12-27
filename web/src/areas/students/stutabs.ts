// 학생 한 명 화면의 탭 줄(사이트에 하나 — 뼈대 확정 3절): 학생 정보 · 내신 · 모의고사 · 온라인 진단(작업공간 B) · 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕 · 실전특강.
//   학생 화면(detail.ts)과, 같은 학생의 입시 화면(자소서 편집 · 자소서 보기 · 예상질문 — 입시 영역)이 이 줄 하나를 쓴다(항목 117 E9 — 같은 학생은 한 틀).
//   입시 화면은 자리(shell/stuslot.ts tabs)로 부른다. 그 학생을 아직 받지 않았으면 받기 시작하고 null(입시 화면은 받을 때까지 입시 탭만 그린다).
// 머리(이름 + 사실 한 줄 "학년 | 학교 | 센터" 글자)와 [← ○○ 목록](처음 연 목록)도 여기 하나(stuFacts·stuBack — 자리 stuSlot.head).
import { MENUS } from "../../shared/core/menu";
import { gradeOf } from "../../shared/core/grade";
import { stuSlot } from "../../shell/stuslot";
import { cameBack, newSeen } from "../../shell/fresh";
import type { App } from "../../shell/app";
import { type Tab, visibleMenus } from "../../shell/layout";
import { centerName, type Detail, loadDetail, refreshSummary, S, type Student, toList, toTab } from "./state";
import { ADM, tabLine, type TabKey } from "./tabline";

/** 탭 차례 = 위 띠 메뉴 표(MENUS) 그대로. 학생 정보 다음에 학생 탭이 있는 메뉴만 */
const HAS: readonly TabKey[] = ["mock", "naesin", "diag", "class", "record", "essay", "interview", "apply"];
export const TAB_KEYS: readonly TabKey[] = ["info", ...MENUS.map((m) => m.key).filter((k): k is TabKey => (HAS as readonly string[]).includes(k))];
export const TAB_LABEL: Record<TabKey, string> = { info: "학생 정보", mock: "모의고사", naesin: "내신", diag: "온라인 진단", class: "실전특강", record: "생기부", essay: "자소서", interview: "면접", apply: "지원·합격" };

/** 탭 줄. on = 켜진 탭. 위 띠에 없는 메뉴·요약이 null 인 탭은 숨기고(켜진 탭은 그대로), 기록이 없으면 흐리게 */
export function stuTabRow(app: App, d: Detail, on: TabKey): Tab[] {
  const menus = new Set(visibleMenus(app).map((m) => m.key));
  return TAB_KEYS.map((k) => {
    const t = tabLine(app, d.summary, k);
    const off = k !== "info" && (!menus.has(k) || t.hidden);
    return { key: k, label: TAB_LABEL[k], href: toTab(app, d.student.id, k), off: k !== on && off, group: ADM.includes(k) ? "입시" : undefined, dim: t.dim, sub: t.line || undefined };
  });
}

/** 머리 사실 한 줄(글자): 학년 | 학교 | 센터. 작업공간 B 는 센터 1곳이라 센터를 뺀다 */
export function stuFacts(app: App, s: Student): string {
  return [gradeOf(s.entry_year), s.school_name, s.center_id != null && app.ws !== "yonsei" ? centerName(app, s.center_id) : ""].filter(Boolean).join(" | ");
}
/** [← ○○ 목록] = 학생 화면을 처음 연 목록(홈이면 ← 홈). 학생 목록에서 왔거나 처음 열기면 ← 학생 목록 */
export function stuBack(app: App): { href: string; label: string } {
  const o = stuSlot.origin;
  const home = o?.menu === "home", name = MENUS.find((m) => m.key === o?.menu)?.name;
  if (!o || o.menu === "students" || (!home && !name)) return { href: toList(app), label: "← 학생 목록" }; // 메뉴에 없는 화면(관리 등)에서 열었으면 학생 목록으로
  return { href: o.hash, label: home ? "← 홈" : `← ${name} 목록` };
}

// 입시 화면이 부르는 자리. 학생 권한으로 못 여는 학생(stuSlot.away)·받는 중·받지 못한 학생은 null
const SEEN = newSeen();
stuSlot.tabs = (app: App, sid: string, on: string): Tab[] | null => {
  if (S.detail?.student.id === sid) return stuTabRow(app, S.detail, on as TabKey);
  const back = cameBack(SEEN);
  if (S.detailId !== sid && !stuSlot.away.has(sid)) void loadDetail(app, sid);
  else if (back && S.detail) void refreshSummary(app, sid); // 지원·합격 등에서 바꾸고 같은 학생으로 돌아옴: 탭 줄의 옛 학교 이름이 남지 않게
  stuSlot.changed ??= (id) => { if (id === S.detailId) void refreshSummary(app, id); };
  return null;
};
// 머리: 사실 한 줄 · 보관 여부(받은 학생만) · [← ○○ 목록](늘)
stuSlot.head = (app: App, sid: string) => {
  const s = S.detail?.student.id === sid ? S.detail.student : null;
  return { facts: s ? stuFacts(app, s) : null, archived: s?.status === "archived", back: stuBack(app) };
};
