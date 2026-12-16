// 다른 영역 화면에서 [학생 등록]·[학생 정보 고치기] 창을 띄우는 자리(항목 117 — 뼈대 9절: 30초 안에 끝나는 일은 창, 화면을 옮기지 않음).
// 영역끼리는 서로 가져다 쓰지 않으므로(구조 검사 area-isolation) 창은 [학생] 영역이 만들어 여기에 걸어 두고(students/regdlg.ts·info.ts), 입시 영역은 여기서 부른다.
import type { App } from "./app";

export interface StudentRegOpt {
  /** 입시 등록까지 함께 켜 둠(입시가 있는 작업공간 A·B, 학생 관리 권한일 때) */
  sci?: boolean;
  /** 미리 고를 입시 구분(입시 관리 / 생기부 분석만) */
  work?: "manage" | "record";
  /** 미리 고를 입시 학년도('' = 내년) */
  year?: string;
  /** 입시 정보 칸의 지원학교 고르기 값(입시 메뉴가 받아 둔 학교 목록). 없으면 글자로 씀 */
  schools?: string[];
  /** 처음 켤 탭(없으면 한 명) — 옛 주소 students/new/many 는 여러 명 */
  tab?: "one" | "many";
  /** 한 명이라도 등록한 뒤(부른 화면이 목록을 새로 읽음) — 등록한 사람 수 · 입시 등록까지 했는지 */
  done?: (saved: number, sci: boolean) => void;
  /** 창이 닫힌 뒤(어떤 길로든 한 번) */
  closed?: () => void;
}
export const studentReg: { open: ((app: App, o: StudentRegOpt) => void) | null } = { open: null };

/** [학생 정보 고치기] 창을 다른 화면에서 열 때.
 *  closed = 창이 닫힌 뒤(저장이든 취소든 — 부른 화면이 새 값으로 다시 그림)
 *  ready  = 학생을 받은 뒤 창을 열기 바로 전(부른 쪽이 자기 창을 닫음). false 면 열지 않음(그사이 부른 창이 닫혔거나 다른 곳으로 감)
 *  fail   = 학생을 받지 못했을 때 부른 쪽이 보일 자리(없으면 알림) */
export interface StudentEditOpt { closed?: () => void; ready?: () => boolean; fail?: (msg: string) => void }
/** 학생 화면을 열지 않고 그 학생의 지금 값으로 창을 연다. 열었으면 true(받는 중 다른 화면으로 갔거나·다시 눌렀거나·이미 고치기 창이 있으면 false) */
export const studentEdit: { open: ((app: App, id: string, o?: StudentEditOpt) => Promise<boolean>) | null } = { open: null };
