// 위쪽 띠 = 선생님이 평소 부르는 일 이름 하나가 메뉴 하나(docs/화면_기준.md 1장, 2026-12-10 통합판). 메뉴 하나에 영역(권한 단위)이 여럿 들어갈 수 있다.
// 메뉴는 그 사람이 권한을 가진, 완성된(ready) 영역이 하나라도 있을 때만 보인다. 글자는 작업공간과 상관없이 이 표 그대로(DB 의 영역 이름은 권한 화면에서만 쓴다).
// [성적]·[수업]·[분석]·[문제은행]·[일정] 메뉴는 없앴다. 옛 주소는 route.ts 의 legacyRoute 가 새 자리로 옮긴다.
// 입시는 네 메뉴(생기부·자소서·면접·지원·합격)로 나눠 한 상자(group '입시')로 묶어 보인다(뼈대 확정 1절). 권한 영역은 넷 모두 admission 하나.
//   주소 ↔ 입시 화면 안쪽 꼴은 shared/core/admroute.ts 한곳, 옛 주소 #/<ws>/admission/… 는 legacyRoute 가 옮긴다.
// 차례(뼈대 확정 1절, 2026-12-16 고침 — 원장님 12-14 말씀): 홈 · 학생 · 내신 · 모의고사 · 〔입시 넷〕 · 실전특강(작업공간 B 는 그 자리에 일일보고) · (빈 칸) · 관리(오른쪽 끝).
//   차례는 이 표 한 곳에만 적는다 — 위 띠·학생 한 명 화면 탭·학생 구분 표시·홈 카드와 할 일·내 권한·관리의 권한 표가 모두 여기서 차례를 받는다(areaRank·menuRank).
export interface MenuDef { key: string; name: string; areas: string[]; group?: string }

export const MENUS: MenuDef[] = [
  { key: "home", name: "홈", areas: [] },
  { key: "students", name: "학생", areas: ["students"] },
  { key: "naesin", name: "내신", areas: ["scores_naesin", "analysis"] }, // [성적] + [기출 분석]
  { key: "mock", name: "모의고사", areas: ["scores_mock"] },
  { key: "diag", name: "온라인 진단", areas: ["scores_diag", "bank"] }, // 작업공간 B(영역 둘 다 꺼진 채 — 켜기는 원장님 승인 뒤). 열쇠 bank 는 legacyRoute 가 홈으로 보내므로 diag
  // 입시 넷(권한 영역 admission 하나)
  { key: "record", name: "생기부", areas: ["admission"], group: "입시" }, // 작업공간 A = 영재학교·과학고, 작업공간 B = 외고·국제고(ready 일 때만 보임)
  { key: "essay", name: "자소서", areas: ["admission"], group: "입시" },
  { key: "interview", name: "면접", areas: ["admission"], group: "입시" },
  { key: "apply", name: "지원·합격", areas: ["admission"], group: "입시" },
  { key: "class", name: "실전특강", areas: ["class", "scores_weekly"] }, // 작업공간 A
  { key: "daily", name: "일일보고", areas: ["daily"] }, // 작업공간 B(A 의 실전특강 자리)
];
// 관리는 메뉴 줄과 떨어져 위 띠 오른쪽 끝(사용 안내·내 계정 앞)에 선다(shell/layout.ts menuBar). 차례로는 늘 맨 뒤
export const ADMIN_MENU: MenuDef = { key: "admin", name: "관리", areas: [] };

/** 메뉴 차례(0부터). 관리는 메뉴들 뒤, 모르는 것은 그 뒤 */
export const menuRank = (key: string): number => { const i = MENUS.findIndex((m) => m.key === key); return i >= 0 ? i : key === ADMIN_MENU.key ? MENUS.length : MENUS.length + 1; };
/** 권한 · 메뉴 켜기 화면에 적는 이름: 위 메뉴 이름을 앞에(12-30 낱말 목록 — '수업' · '분석'만으로는 어느 메뉴인지 모름). 표에 없으면 DB 이름 */
const AREA_KO: Record<string, string> = {
  scores_naesin: "내신 · 점수", analysis: "내신 · 기출 분석", scores_mock: "모의고사", scores_diag: "온라인 진단 · 점수", bank: "온라인 진단 · 문제은행",
  class: "실전특강 · 수업", scores_weekly: "실전특강 · 점수", daily: "일일보고",
};
export const areaKo = (area: string, name: string | undefined): string => AREA_KO[area] ?? name ?? area;
/** 권한 영역의 차례 = 그 영역이 처음 나오는 메뉴의 차례(입시 넷은 admission 하나 → 생기부 자리) */
export const areaRank = (area: string): number => { const i = MENUS.findIndex((m) => m.areas.includes(area)); return i >= 0 ? i : MENUS.length + 1; };
