// 작업공간 B 에서만 보이는 공통 · 학생 사용 안내: 모의고사 · 실전특강이 없는 작업공간이라, 그 메뉴를 예로 드는 일(ws: "weiz")을 이 글로 바꾸어 보인다.
//   글 규칙은 content.ts 머리와 같다. 그림은 tests/e2e/guide_steps.ts 가 작업공간 B 의 가상 학생으로 찍는다.
import type { GuideStep, GuideTask } from "./content";

type Go = NonNullable<GuideStep["go"]>;
const B = "yonsei", VIEW = { area: "students", role: "viewer" } as const;
export const condB: GuideTask = { id: "b-cond-b", title: "무엇을 볼지 고르기 — 조건 줄", ws: B, steps: [
  { text: "볼 것은 제목 아래 조건 줄에서 고릅니다. 생기부·자소서·면접·지원·합격은 [학년도] 하나를 같이 써서, 한 메뉴에서 바꾸면 다른 메뉴도 그 학년도로 열립니다.", clip: "b-cond-b-1" },
  { text: "조건은 메뉴마다 다릅니다. 내신이면 [학년도]·[학교]·[학년]이 여기에 있습니다.", clip: "b-cond-b-2" },
  { text: "고른 조건은 같은 메뉴의 다른 화면으로 옮겨도 그대로 이어집니다. 내신 [성적 입력]에서 고른 학년은 [성적 통계]로 가도 그대로입니다.", clip: "b-cond-b-3" },
] };
export const stuTabsB = (students: Go): GuideTask => ({ id: "s-tabs-b", title: "학생 화면 읽기 — 탭마다 하는 일", ws: B, need: VIEW, steps: [
  { text: "학생 목록에서 이름을 검색하거나 줄을 찾아 누르면 학생 화면이 [학생 정보] 탭으로 열립니다. 구분 칩·연락처·메모가 여기에 있고, 이름 옆에 학년·학교가 나옵니다.", clip: "s-tab-b-1", go: students },
  { text: "탭 이름 아래 한 줄이 그 일의 지금 상태입니다(예: [내신] 탭의 마지막 시험). 흐린 탭은 아직 기록이 없는 일입니다.", clip: "s-tab-b-2" },
  { text: "[내신] 탭은 학기별 내신 성적, [온라인 진단] 탭은 진단 결과입니다. 입시 탭(생기부·자소서·면접·지원·합격)은 그 학생의 입시 화면입니다. 볼 권한이 없는 메뉴의 탭은 나오지 않습니다.", clip: "s-tab-b-3" },
] });
export const stuHistB: GuideTask = { id: "s-hist-b", title: "바뀐 내역 보기(옆 창)", ws: B, need: VIEW, steps: [
  { text: "학생 화면 머리의 [바뀐 내역]을 누르면 오른쪽에 옆 창이 열립니다. 뒤 학생 화면은 그대로 보입니다.", clip: "s-hist-b-1" },
  { text: "언제·누가·무엇을·어느 칸을 이전 값에서 어떤 값으로 바꿨는지 한 줄씩 나옵니다.", clip: "s-hist-b-2" },
  { text: "✕·Esc 로 닫으면 누르던 단추 자리로 돌아갑니다.", clip: "s-hist-b-3" },
] };
export const stuSheetB = (naesin: Go): GuideTask => ({ id: "s-sheet-b", title: "다른 메뉴 표에서 학생 요약 보기(옆 창)", ws: B, need: VIEW, steps: [
  { text: "내신 [성적 입력] 표에서 학생 줄 오른쪽의 [보기]를 누르면 오른쪽에 학생 요약 옆 창이 뜹니다. 보던 표는 그대로입니다. 그 단추가 없는 표에서는 학생 이름을 누릅니다.", clip: "s-sheet-b-1", go: naesin },
  { text: "옆 창에는 학년·학교와 일마다 지금 상태가 한 줄씩 나옵니다. ✕·Esc 로 닫으면 누른 자리로 돌아갑니다.", clip: "s-sheet-b-2", go: naesin },
  { text: "옆 창 아래 [학생 화면 열기]를 누르면 그 메뉴 탭이 켜진 학생 화면이 열리고, 왼쪽 위 [← 내신 목록]으로 보던 표에 돌아갑니다. 표에서 Ctrl 을 누른 채 누르면 새 탭에서 바로 학생 화면이 열립니다.", clip: "s-sheet-b-3", go: naesin },
] });
