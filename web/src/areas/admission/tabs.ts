// 입시 네 메뉴(위 띠 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕, 뼈대 확정 1·2절)의 왼쪽 화면 목록. 설계 8-2 표:
//   생기부 = [진단] 생기부 진단 · 생기부 일괄 올리기·진단(입력 이상) / [사례·기록] 합격 사례(관리, 보기 전용) · 올리기·진단 기록(입력 이상) — 항목 169
//     옛 '합격 사례 올리기'는 왼쪽 목록에서 뺐다(합격 사례는 지원·합격 최종 합격으로 자동 등록 — 주소 #/<ws>/record/exemplars 와 서버 동작은 남김)
//   자소서 = [자소서] 자소서 · 면접 = [면접] 예상질문·답변 (+ 작업공간 B 모의면접 일정(입력 이상) · 공통과제(관리))
//   작업공간 A(항목 170): 자소서 = 영재학교 자소서 · 과학고 자소서 / 면접 = 생기부 기반 질문 · 자소서 기반 질문(두 화면 위 탭 [영재학교 | 과학고] — kindslice.ts)
//   지원·합격 = [지원·합격] 합격·링크 · 입학요강·기출(B 는 입학요강) — 묶음 하나(항목 117 점검 21)
//   아래 칸(바닥) = 그 메뉴의 설정(관리, 생기부 설정·자소서 설정·면접 설정·지원·합격 설정 — settings.ts).
//   입시 사용 안내 글은 위 띠 [사용 안내] › '이 메뉴 사용법'(하려는 일 아래 '입시 사용법 글')에서 본다(shell/guide/guide.ts).
// 주소는 shared/core/admroute.ts(안쪽 꼴 이름 → 새 주소). 작업공간 B 는 일괄 진단·합격 사례가 없다(54번 E-12).
import "./tabs.css";
import type { TemplateResult } from "lit-html";
import { admHref } from "../../shared/core/route";
import { type AdmMenu, isAdmMenu } from "../../shared/core/admroute";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { type NavLink, screenNav } from "../../shell/layout";
import { SET_TITLE } from "./settings";

/** 학생 번호 자리(안쪽 꼴 첫 칸)에 오는 화면 이름 */
export const PAGES = new Set<string>(["bulk", "exemplars", "cases", "reclog", "mock", "assign", "materials", "settings", "guide"]);
/** 메뉴마다 첫 화면인 학생 목록(안쪽 꼴 이름 → 표 보기·제목). 생기부 = 입시 등록 학생 모두, 나머지 = 입시 관리 학생만(항목 116).
 *  a = 작업공간 A 의 제목(다르면) · kind = 그 목록의 학교 구분 · iq = 면접 목록의 종류 · onlyA = 작업공간 A 에만 있는 목록(항목 170) */
export const LIST_PAGES: Record<string, { view: "diag" | "essay" | "iq" | "sci"; label: string; a?: string; kind?: "gifted" | "sci"; iq?: "record" | "ps"; onlyA?: boolean }> = {
  record: { view: "diag", label: "생기부 진단" },
  essays_gifted: { view: "essay", label: "영재학교 자소서", kind: "gifted", onlyA: true }, essays: { view: "essay", label: "자소서", a: "과학고 자소서", kind: "sci" },
  interviews: { view: "iq", label: "예상질문·답변", a: "생기부 기반 질문", iq: "record" }, iq_ps: { view: "iq", label: "자소서 기반 질문", iq: "ps", onlyA: true },
  apply: { view: "sci", label: "합격·링크" },
};
/** 그 목록의 제목(작업공간마다) */
export const listLabel = (app: App, sel: string): string => (app.ws === "yonsei" ? LIST_PAGES[sel].label : LIST_PAGES[sel].a ?? LIST_PAGES[sel].label);

type Item = { key: string; label: string; icon: string; show?: boolean };
/** 지금 켜진 입시 메뉴의 가운데 묶음(권한 없는 줄은 뺌) */
function groups(app: App, menu: AdmMenu): { title: string; items: Item[] }[] {
  const fo = app.ws === "yonsei";
  const ed = can(app, "admission", "editor"), adm = can(app, "admission", "admin");
  // 작업공간 A: 영재학교가 먼저(시험이 먼저 — 원장님 12-08). 면접은 종류로 나누고 학교는 목록 위 탭(원장님: 왼쪽으로는 학교를 나누지 않아도 됨)
  if (menu === "essay") return [{ title: "자소서", items: fo ? [{ key: "essays", label: "자소서", icon: "pencil" }]
    : [{ key: "essays_gifted", label: "영재학교 자소서", icon: "flask" }, { key: "essays", label: "과학고 자소서", icon: "pencil" }] }];
  if (menu === "interview") return [{ title: "면접", items: [...(fo ? [{ key: "interviews", label: "예상질문·답변", icon: "list" }]
    : [{ key: "interviews", label: "생기부 기반 질문", icon: "doc" }, { key: "iq_ps", label: "자소서 기반 질문", icon: "list" }]), { key: "mock", label: "모의면접 일정", icon: "calendar", show: ed }, { key: "assign", label: "공통과제", icon: "tasks", show: fo && adm }] }];
  // 지원·합격은 묶음 하나(상자 하나에 두 줄 — 항목 117 점검 21: 제목 없는 한 줄 상자 둘을 합침)
  if (menu === "apply") return [{ title: "지원·합격", items: [{ key: "apply", label: "합격·링크", icon: "target" }, { key: "materials", label: fo ? "입학요강" : "입학요강·기출", icon: "doc" }] }];
  // 묶음(총괄 결정 12-19): '진단'(생기부 진단 · 일괄 올리기·진단) · '사례·기록'(항목 169 뒤 합격 사례 · 올리기·진단 기록 — 묶음 이름이 줄 '합격 사례'를 되풀이하지 않게, 총괄 msg_fc97057afaa7 2). 위 띠 이름('생기부')과 겹치지 않게
  return [{ title: "진단", items: [{ key: "record", label: "생기부 진단", icon: "doc" }, { key: "bulk", label: "생기부 일괄 올리기·진단", icon: "tasks", show: !fo && ed }] },
    { title: "사례·기록", items: [{ key: "cases", label: "합격 사례", icon: "flask", show: !fo && adm }, { key: "reclog", label: "올리기·진단 기록", icon: "list", show: !fo && ed }] }];
}

/** 왼쪽 = 지금 켜진 입시 메뉴의 화면 목록(on = 지금 화면의 안쪽 꼴 이름). top = 위 칸(입시 학년도 · [+ 학생 등록], 네 메뉴 같은 자리 — view.ts navTop) */
export function admNav(app: App, on: string, top?: TemplateResult): TemplateResult {
  const menu: AdmMenu = isAdmMenu(app.route.menu) ? app.route.menu : "record";
  const link = (i: Item): NavLink => ({ href: admHref(app.ws, i.key), label: i.label, icon: i.icon, on: i.key === on });
  const gs = groups(app, menu).map((g) => ({ title: g.title, items: g.items.filter((i) => i.show !== false).map(link) }));
  const bottom = [{ key: "settings", label: SET_TITLE[menu], icon: "gear", show: can(app, "admission", "admin") }]
    .filter((i) => i.show !== false).map(link);
  return screenNav(gs, { top, bottom, label: "입시 화면" });
}
