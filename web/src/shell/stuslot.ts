// 학생 한 명 화면(사이트에 하나, shared/core/sturoute.ts)을 위해 영역끼리 주고받는 자리(구조 검사 area-isolation — studentreg.ts 와 같은 길).
//   record: 생기부 탭 본문은 입시 영역이 만들어 여기에 걸고(admission/stupart.ts), 학생 영역(students/detail.ts)이 부른다.
//   origin: 학생 화면을 처음 연 목록 — [← ○○ 목록]과 왼쪽 명단은 그 목록 그대로(뼈대 확정 3절). main.ts 가 학생 화면으로 들어올 때 적는다.
//   list: 지금 그린 화면이 내주는 학생 명단(줄을 눌러 학생을 여는 표 — 학생·입시 목록). 화면을 그릴 때마다 main.ts 가 비우고 그 화면이 다시 건다.
import type { nothing, TemplateResult } from "lit-html";
import type { App } from "./app";
import type { Tab } from "./layout";

/** 생기부 탭 본문과 머리에 더할 것 */
export interface StuPart { body: TemplateResult; chips?: TemplateResult | typeof nothing; save?: TemplateResult | typeof nothing; primary?: TemplateResult; actions?: TemplateResult;
  /** 화면 위 큰 겹침(진단 결과표·점수 근거 미리 보기 — admission/stubig.ts). 본문 칸 밖 main 바로 아래에 그린다(인쇄 때 창 안 종이만 찍히게) */
  over?: TemplateResult | typeof nothing }
/** 명단 한 줄(이름 + 작은 글 하나, 칩 없음). archived = 보관된 학생(이름 뒤 작은 흐린 글 '보관') */
export interface StuItem { id: string; name: string; note?: string; archived?: boolean;
  /** 이 학생이 걸리는 상태 열쇠들(목록 빠른 거름 칩의 열쇠 — 왼쪽 명단의 상태 고르기에 씀) */
  tags?: string[] }
/** 명단과 함께 넘기는 거름. 모두 선택 값 — 안 넘기는 메뉴의 왼쪽 명단은 예전 그대로(총괄 msg_8729fa154250 가).
 *  cond = 목록에서 고른 거름 한 줄(예: '진단 전') · all = 그 목록의 거름을 뺀 명단([전체 보기]) · tags = 상태 고르기 칸(열쇠 · 이름) */
export interface StuListMeta { cond?: string; all?: StuItem[]; tags?: { key: string; label: string }[] }
/** 화면이 내주는 명단 = 학생 줄 배열 + (있으면) 거름 */
export type StuList = StuItem[] & StuListMeta;
/** 처음 연 목록. list = 그때 그 화면의 학생 명단(없으면 null — 학생 목록을 쓴다) */
export interface StuOrigin { hash: string; menu: string; list: StuList | null }

export const stuSlot: {
  record: ((app: App, sid: string, sub: string[]) => StuPart) | null;
  origin: StuOrigin | null;
  list: (() => StuList) | null;
  /** 입시 영역이 학생의 입시 자료를 바꾼 뒤(입시 관리 켜기·끄기 등) 부른다 — 학생 화면이 탭 상태 한 줄·입시 탭을 새로 받는다 */
  changed: ((sid: string) => void) | null;
  /** 학생 화면이 아니라 예전 입시 학생 화면으로 열 학생(학생 권한 센터 밖 — 입시 목록이 미리 적고, 주소로 들어와 403 이면 학생 화면이 적는다) */
  away: Set<string>;
  /** 학생 한 명 화면의 탭 줄(학생 영역 students/stutabs.ts 가 건다). 같은 학생의 입시 화면(자소서 편집·보기·예상질문)이 같은 줄을 쓴다(항목 117 E9).
   *  on = 켜진 탭 키. 그 학생을 아직 받지 않았거나 학생 권한으로 못 여는 학생이면 null */
  tabs: ((app: App, sid: string, on: string) => Tab[] | null) | null;
  /** 학생 한 명 화면의 머리 조각(학생 영역 students/stutabs.ts 가 건다): facts = 사실 한 줄 "학년 | 학교 | 센터"(그 학생을 아직 받지 않았으면 null) ·
   *  archived = 보관된 학생 · back = [← ○○ 목록](처음 연 목록). 같은 학생의 입시 화면 머리가 학생 화면 머리와 같은 꼴이 되게(항목 117 E9) */
  head: ((app: App, sid: string) => { facts: string | null; archived: boolean; back: { href: string; label: string } }) | null;
} = { record: null, origin: null, list: null, changed: null, away: new Set(), tabs: null, head: null };

/** 화면에 보이는 학생 이름 링크를 차례대로(같은 학생은 한 번). 명단을 내주지 않은 화면(실전특강·모의고사·내신 표 등)에서 학생을 열 때 쓴다.
 *  이름 = data-name(이름 글자가 없는 링크 — 일일보고 '→'·성적표 '상세') · 이름 링크의 읽어 주는 이름(표에 '학교' 칸이 있으면 학교는 거기에만 붙어 있다 — 왼쪽 명단에는 그 칸이 없어 이것으로 가른다) · 링크 안 굵은 글(홈 할 일 줄 '<b>이름</b><span>입시 … 진단 전</span>' — 뒤 설명까지 이름으로 잡지 않게) · 링크 글자 */
export function visibleStudents(root: ParentNode, isStu: (h: string) => string | null): StuItem[] {
  const seen = new Set<string>(), out: StuItem[] = [];
  for (const a of root.querySelectorAll<HTMLAnchorElement>("main a[href^='#/']")) {
    if (a.closest(".head")) continue; // 머리의 탭·경로 링크는 명단이 아님(#193 검수 1)
    const id = isStu(a.getAttribute("href") ?? "");
    if (!id || seen.has(id)) continue;
    const name = (a.dataset.name ?? (a.classList.contains("stu-name") ? a.getAttribute("aria-label") : null) ?? a.querySelector("b,strong")?.textContent ?? a.textContent ?? "").trim();
    if (!name) continue;
    seen.add(id); out.push({ id, name });
  }
  return out;
}

/** 처음 연 목록(origin)의 명단에서 학생 하나를 뺀다 — 그 목록에서 빠지게 바꾼 뒤(생기부 목록에서 숨기기 등) 왼쪽 명단이 낡은 명단을 그대로 보이지 않게(셋째 찾기 시험 A27).
 *  menus = 그 학생이 빠지는 목록의 메뉴 키(처음 연 목록이 다른 메뉴면 그대로). 명단 배열에 붙은 거름(cond·all·tags)은 그대로 둔다 */
export function stuDrop(sid: string, menus: string[]): void {
  const l = stuSlot.origin?.list;
  if (!l || !menus.includes(stuSlot.origin!.menu)) return;
  for (const a of [l, l.all]) {
    const i = a ? a.findIndex((r) => r.id === sid) : -1;
    if (i >= 0) a!.splice(i, 1);
  }
}
