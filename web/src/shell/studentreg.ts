// 다른 영역 화면에서 [+ 학생 등록] 창을 띄우는 자리(항목 117 — 입시 네 메뉴 왼쪽 위 칸).
// 영역끼리는 서로 가져다 쓰지 않으므로(구조 검사 area-isolation) 창은 [학생] 영역이 만들어 여기에 걸어 두고(students/regdlg.ts), 입시 영역은 여기서 부른다.
import type { App } from "./app";

export interface StudentRegOpt {
  /** 입시 등록까지 함께 켜 둠(작업공간 A, 학생 관리 권한일 때) */
  sci?: boolean;
  /** 미리 고를 입시 구분(입시 관리 / 생기부 분석만) */
  work?: "manage" | "record";
  /** 미리 고를 입시 학년도('' = 내년) */
  year?: string;
  /** 한 명이라도 등록한 뒤(부른 화면이 목록을 새로 읽음) */
  done?: () => void;
}
export const studentReg: { open: ((app: App, o: StudentRegOpt) => void) | null } = { open: null };
