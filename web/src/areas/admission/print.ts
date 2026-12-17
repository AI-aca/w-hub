// 입시 화면의 인쇄 도구 하나(자소서 뷰어·예상질문·진단 결과표 — 선생님 화면과 학생 링크 화면이 같이 씀).
// 품질 고치기 1차(점수표 6절 낮음 '인쇄 제목·파일 이름 코드 중복'): 같은 함수가 네 곳에 따로 있던 것을 여기로 모았다.

import { brandSettled } from "../../shared/core/brand";

/** 문서 제목을 파일 이름으로 잠깐 바꿔 브라우저 인쇄(인쇄 창에서 'PDF로 저장'하면 이 이름이 파일 이름이 된다). 인쇄가 끝나면 제목을 되돌린다.
 *  로고를 받는 중이면 받아서 화면이 다시 그려진 뒤 인쇄한다(brandSettled — 진단 결과표 머리가 글자 상자로 찍히지 않게) */
export async function printAs(fname: string): Promise<void> {
  await brandSettled();
  const ot = document.title;
  document.title = fname;
  const done = () => { document.title = ot; removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  window.print();
}

/** 자소서 뷰어 파일 이름: [자소서] 이름(지원학교) */
export const essayFileName = (name: string, target: string | null | undefined): string => `[자소서] ${name}(${target || "지원학교 미정"})`;

/** 예상질문 파일 이름: [자소서_예상질문] 이름(학교). 학교가 비어 있으면 "학교 미입력"(출력물 둘러보기 12-17 결정 7 — 예전 "소속미상") */
export const iqFileName = (kind: string, name: string, school: string | null | undefined): string => `[${kind}_예상질문] ${name}(${school || "학교 미입력"})`;
