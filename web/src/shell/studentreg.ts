// 다른 영역 화면에서 [학생 등록]·[학생 정보 고치기] 창을 띄우는 자리(항목 117 — 뼈대 9절: 30초 안에 끝나는 일은 창, 화면을 옮기지 않음).
// 영역끼리는 서로 가져다 쓰지 않으므로(구조 검사 area-isolation) 창은 [학생] 영역이 만들어 여기에 걸어 두고(students/regdlg.ts·info.ts), 입시 영역은 여기서 부른다.
import type { Center } from "../shared/core/types";
import { accessOf, type App, can, centersOf } from "./app";

export interface StudentRegOpt {
  /** 입시 등록까지 함께 켜 둠(입시가 있는 작업공간 A·B, 입시에 등록할 수 있을 때 — admRegOk) */
  sci?: boolean;
  /** 미리 고를 입시 구분(입시 관리 / 생기부 진단만) */
  work?: "manage" | "record";
  /** 창을 연 입시 명단이 보던 학년도('' = 전체). 학년도의 처음 값은 학생 학년으로 정하고, 이 값과 다르면 넣기 전에 알린다 */
  year?: string;
  /** 입시 정보 칸의 지원학교 고르기 값(입시 메뉴가 받아 둔 학교 목록). 없으면 글자로 씀 */
  schools?: string[];
  /** 처음 켤 탭(없으면 한 명) — 옛 주소 students/new/many 는 여러 명 */
  tab?: "one" | "many";
  /** 창을 연 다른 영역. 그 영역의 입력 권한만 있어도 그 영역의 센터에 새 학생을 넣는다(원장님 결정 2026-12-28, 서버 lib/new_student.ts) */
  via?: "admission" | "scores_mock" | "class";
  /** 한 명이라도 등록한 뒤(부른 화면이 목록을 새로 읽음) — 등록한 사람 수 · 입시 등록까지 했는지 · 등록한(또는 이미 있던 학생으로 고른) 학생들 */
  done?: (saved: number, sci: boolean, made: RegStudent[]) => void;
  /** 창이 닫힌 뒤(어떤 길로든 한 번) */
  closed?: () => void;
}
export interface RegStudent { id: string; name: string; name_no: number; school_name: string; center_id: number | null; entry_year: number | null }
export const studentReg: { open: ((app: App, o: StudentRegOpt) => void) | null } = { open: null };

/** 새 학생을 넣을 수 있는 센터: 학생 입력 권한과, 창을 연 영역(via)의 입력 권한이 닿는 센터 */
export const newCenters = (app: App, via?: string): Center[] => {
  const areas = ["students", ...(via ? [via] : [])].filter((a) => can(app, a, "editor"));
  return centersOf(app).filter((c) => areas.some((a) => { const ids = accessOf(app, a)?.center_ids; return !ids || ids.includes(c.id); }));
};
const admOpen = (app: App) => app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "admission" && a.ready);
/** 입시 [+ 학생 등록] 창에서 입시에 등록할 수 있는가(새 학생 · 이미 있는 학생): 학생 관리, 또는 입시 입력(서버 newRegScope) */
export const newRegOk = (app: App): boolean => can(app, "students", "admin") || (can(app, "admission", "editor") && admOpen(app));
export const NEW_REG_WHY = "입시 등록까지 하려면 입시 입력 권한이 필요합니다.";

/** 학생 화면에서 입시 등록을 할 수 있는가(서버 lib/student_adm_reg.ts 와 같은 판정): 학생 관리, 또는 학생 입력 + 입시 입력. cid 를 주면 그 센터 학생을(입시 권한의 센터 범위) */
export function admRegOk(app: App, cid?: number | null): boolean {
  if (can(app, "students", "admin")) return true;
  if (!can(app, "students", "editor") || !can(app, "admission", "editor") || !admOpen(app)) return false;
  const ids = accessOf(app, "admission")?.center_ids;
  return cid === undefined || !ids || (cid !== null && ids.includes(cid));
}
export const ADM_REG_WHY = "입시 등록은 학생 관리 권한, 또는 학생 입력과 입시 입력 권한이 함께 있어야 합니다.";
/** 학생 화면의 입시 등록 카드 아래 글: 등록 · 끝냄을 다 할 수 있으면 빈 글 */
export const admRegNote = (admin: boolean, reg: boolean): string => (admin ? "" : reg ? "여기서 입시를 끝내거나 다시 관리하려면 학생 관리 권한이 필요합니다. 입시 관리 권한이 있으면 지원·합격의 '지원학교 · 담당' 창에서 할 수 있습니다." : `${ADM_REG_WHY} 입시에서 맡은 센터 학생만 등록할 수 있습니다. 입시 입력 권한만 있으면 입시 메뉴의 [+ 학생 등록] › '이미 있는 학생'에서 넣습니다.`);

/** [학생 정보 고치기] 창을 다른 화면에서 열 때.
 *  closed = 창이 닫힌 뒤(저장이든 취소든 — 부른 화면이 새 값으로 다시 그림)
 *  ready  = 학생을 받은 뒤 창을 열기 바로 전(부른 쪽이 자기 창을 닫음). false 면 열지 않음(그사이 부른 창이 닫혔거나 다른 곳으로 감)
 *  fail   = 학생을 받지 못했을 때 부른 쪽이 보일 자리(없으면 알림) */
export interface StudentEditOpt { closed?: () => void; ready?: () => boolean; fail?: (msg: string) => void }
/** 학생 화면을 열지 않고 그 학생의 지금 값으로 창을 연다. 열었으면 true(받는 중 다른 화면으로 갔거나·다시 눌렀거나·이미 고치기 창이 있으면 false) */
export const studentEdit: { open: ((app: App, id: string, o?: StudentEditOpt) => Promise<boolean>) | null } = { open: null };

/** 학생 요약 옆 창(뼈대 9절 — 표를 보면서 한 학생을 읽음): 다른 메뉴 표의 학생 이름(data-sheet=<학생>)을 보통으로 누르면 연다(main.ts 의 누름 가로채기).
 *  to = 그 링크가 가던 학생 화면 주소(맨 아래 [학생 화면 열기]) · at = 누른 때의 주소(응답이 왔을 때 주소가 다르면 열지 않음 — 떠난 표의 옆 창이 새 화면 위에 뜨지 않게).
 *  못 열면(센터 밖 403 · 없는 학생 404 · 연결·서버 실패) 화면을 옮기지 않고 알림 한 줄(#204 검수 2) */
export const studentSheet: { open: ((app: App, id: string, to: string, at: string) => Promise<void>) | null } = { open: null };

/** 이 학생 센터가 내 학생 권한의 센터 범위 안인가 — 표의 이름을 학생 링크로 둘지(밖이면 글자만, #204 검수 2). 센터를 모르면 true(링크를 두고 옆 창이 서버 답으로 알린다) */
export const stuSees = (app: App, cid: number | null | undefined): boolean => {
  if (!cid) return true;
  const ids = accessOf(app, "students")?.center_ids;
  return !ids || ids.includes(cid);
};
