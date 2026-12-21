// 입시 네 메뉴(위 띠 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕, 뼈대 확정 1절) ↔ 입시 화면 안쪽 주소.
// 권한 영역은 admission 하나 그대로이고, 화면 코드(areas/admission)는 예전 한 메뉴 시절의 세부 주소 꼴(안쪽 꼴)로 화면을 고른다.
// 이 파일 한 곳에서 두 꼴을 오간다 — 새 주소 → 안쪽 꼴(admInner), 안쪽 꼴 → 새 주소(admOuter). 옛 주소(#/<ws>/admission/…)도 admOuter 로 새 주소가 된다.
//   새 주소                                  안쪽 꼴
//   #/<ws>/record                           record            (생기부 목록)
//   #/<ws>/record/<학생>[/report|basis/…]   <학생>[/report|basis/…]
//   #/<ws>/record/bulk · exemplars          bulk · exemplars
//   #/<ws>/record/cases · reclog            cases · reclog    (합격 사례 보기 · 올리기·진단 기록, 항목 169)
//   #/<ws>/essay                            essays            (자소서 목록 — 작업공간 A 는 과학고 자소서)
//   #/<ws>/essay/gifted                     essays_gifted     (작업공간 A 영재학교 자소서, 항목 170)
//   #/<ws>/essay/<학생>/<등록 번호>[/view]  <학생>/essay/<등록 번호>[/view]
//   #/<ws>/interview                        interviews        (면접 목록 — 작업공간 A 는 생기부 기반 질문)
//   #/<ws>/interview/ps                     iq_ps             (작업공간 A 자소서 기반 질문, 항목 170. 두 화면 다 ?kind=gifted|sci 탭)
//   #/<ws>/interview/<학생>/<등록 번호>     <학생>/interview/<등록 번호>
//   #/<ws>/interview/mock                   mock              (작업공간 B 모의면접 일정)
//   #/<ws>/interview/assign                 assign            (작업공간 B 공통과제 정하기 — 예전 면접 설정 안 탭)
//   #/<ws>/apply                            apply             (지원·합격 목록)
//   #/<ws>/apply/materials                  materials         (입학요강·기출)
//   #/<ws>/<넷 중 하나>/settings · guide     settings · guide  (어느 메뉴에서 열어도 같은 화면, 연 메뉴가 켜진 채)
//   #/<ws>/<넷 중 하나>/<학생>              <학생>            (학생 한 명, 연 메뉴가 켜진 채)
export const ADM_MENUS = ["record", "essay", "interview", "apply"] as const;
export type AdmMenu = (typeof ADM_MENUS)[number];
export const isAdmMenu = (m: string): m is AdmMenu => (ADM_MENUS as readonly string[]).includes(m);

/** 메뉴의 목록 화면 ↔ 안쪽 꼴 이름 */
const LIST_OF: Record<AdmMenu, string> = { record: "record", essay: "essays", interview: "interviews", apply: "apply" };
/** 메뉴에 매인 화면(안쪽 꼴 이름 → 메뉴) */
const PAGE_MENU: Record<string, AdmMenu> = { bulk: "record", exemplars: "record", cases: "record", reclog: "record", mock: "interview", assign: "interview", materials: "apply" };
/** 메뉴의 둘째 목록(안쪽 꼴 이름 → 메뉴 · 주소 세부 한 칸) — 학생 번호 자리에 오지만 목록이다 */
const SUB_LIST: Record<string, { menu: AdmMenu; sub: string }> = { essays_gifted: { menu: "essay", sub: "gifted" }, iq_ps: { menu: "interview", sub: "ps" } };
/** 어느 메뉴에서나 같은 화면(연 메뉴가 켜진 채) */
const SHARED = new Set(["settings", "guide"]);

/** 새 주소(메뉴 + 세부) → 안쪽 꼴 */
export function admInner(menu: AdmMenu, parts: string[]): string[] {
  const [a, b, ...rest] = parts;
  if (a === undefined) return [LIST_OF[menu]];
  const sub = b === undefined ? Object.keys(SUB_LIST).find((k) => SUB_LIST[k].menu === menu && SUB_LIST[k].sub === a) : undefined;
  if (sub) return [sub];
  if (SHARED.has(a) || PAGE_MENU[a] === menu) return parts;
  if (b !== undefined && (menu === "essay" || menu === "interview")) return [a, menu, b, ...rest];
  return parts;
}

/** 안쪽 꼴 → 새 주소(메뉴 + 세부). here = 지금 켜진 입시 메뉴(학생 한 명·설정·안내는 그 메뉴에 남는다. 없으면 생기부) */
export function admOuter(parts: string[], here: AdmMenu | "" = ""): { menu: AdmMenu; parts: string[] } {
  const [a, b, c, ...rest] = parts;
  const stay: AdmMenu = here || "record";
  if (a === undefined) return { menu: "record", parts: [] };
  const list = (Object.keys(LIST_OF) as AdmMenu[]).find((m) => LIST_OF[m] === a);
  if (list && b === undefined) return { menu: list, parts: [] };
  if (Object.hasOwn(SUB_LIST, a) && b === undefined) return { menu: SUB_LIST[a].menu, parts: [SUB_LIST[a].sub] };
  if (PAGE_MENU[a]) return { menu: PAGE_MENU[a], parts };
  if (SHARED.has(a)) return { menu: stay, parts };
  if ((b === "essay" || b === "interview") && c !== undefined) return { menu: b, parts: [a, c, ...rest] };
  if (b === undefined) return { menu: stay, parts };
  return { menu: "record", parts };
}
