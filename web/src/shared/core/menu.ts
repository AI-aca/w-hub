// 위쪽 띠 = 선생님이 평소 부르는 일 이름 하나가 메뉴 하나(docs/화면_기준.md 1장, 2026-12-10 통합판). 메뉴 하나에 영역(권한 단위)이 여럿 들어갈 수 있다.
// 메뉴는 그 사람이 권한을 가진, 완성된(ready) 영역이 하나라도 있을 때만 보인다. 글자는 작업공간과 상관없이 이 표 그대로(DB 의 영역 이름은 권한 화면에서만 쓴다).
// [성적]·[수업]·[분석]·[문제은행]·[일정] 메뉴는 없앴다. 옛 주소는 route.ts 의 legacyRoute 가 새 자리로 옮긴다.
// 입시는 네 메뉴(생기부·자소서·면접·지원·합격)로 나눠 한 상자(group '입시')로 묶어 보인다(뼈대 확정 1절). 권한 영역은 넷 모두 admission 하나.
//   주소 ↔ 입시 화면 안쪽 꼴은 shared/core/admroute.ts 한곳, 옛 주소 #/<ws>/admission/… 는 legacyRoute 가 옮긴다.
export interface MenuDef { key: string; name: string; areas: string[]; group?: string }

export const MENUS: MenuDef[] = [
  { key: "home", name: "홈", areas: [] },
  { key: "students", name: "학생", areas: ["students"] },
  { key: "mock", name: "모의고사", areas: ["scores_mock"] },
  { key: "naesin", name: "내신", areas: ["scores_naesin", "analysis"] }, // [성적] + [기출 분석]
  { key: "daily", name: "일일보고", areas: ["daily"] },
  { key: "class", name: "실전특강", areas: ["class", "scores_weekly"] },
  // 입시 넷(권한 영역 admission 하나)
  { key: "record", name: "생기부", areas: ["admission"], group: "입시" }, // 작업공간 A = 영재학교·과학고, 작업공간 B = 외고·국제고(ready 일 때만 보임)
  { key: "essay", name: "자소서", areas: ["admission"], group: "입시" },
  { key: "interview", name: "면접", areas: ["admission"], group: "입시" },
  { key: "apply", name: "지원·합격", areas: ["admission"], group: "입시" },
];
export const ADMIN_MENU: MenuDef = { key: "admin", name: "관리", areas: [] };
