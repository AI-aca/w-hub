// 실전특강 사용 안내 가운데 아직 그림이 없는 일(글만) — content.ts 의 BY_MENU.class 에 끼워 넣는다(파일 400줄 한도로 나눔).
//   글 규칙은 content.ts 머리와 같다. 그림(clip)과 누르는 동작(tests/e2e/guide_steps.ts)은 화면 시험이 다시 돌 때 일마다 함께 붙인다 — 그림이 있는 일은 단계마다 있어야 한다(guide.spec).
import type { GuideStep, GuideTask } from "./content";

type Go = NonNullable<GuideStep["go"]>;
export const classMove = (cls: (screen: string) => Go): GuideTask[] => [
  { id: "c-move", title: "반 옮기기 · 휴회 · 복귀", need: { area: "class", role: "editor" }, steps: [
    { text: "왼쪽 목록의 [학생·반편성]에서 그 학생 줄의 [반 옮기기·쉬기]를 누릅니다. 반이 있는 학생은 줄의 반 칸에서 다른 반을 골라도 같은 창이 열립니다.", go: cls("roster") },
    { text: "창의 [반 옮기기]에서 [옮길 반]과 [옮긴 날]을 정하고 까닭(승급·하락·기타)을 고른 뒤 [옮기기]를 누릅니다. 옮긴 날부터 새 반으로 셉니다.", go: cls("roster") },
    { text: "쉬는 학생은 [휴회 · 복귀]에서 [휴회 시작 날]을 넣고 [휴회 넣기]를 누릅니다. 쉬는 동안 보지 않은 시험은 평가와 학생 리포트의 셈에서 빠집니다.", go: cls("roster") },
    { text: "돌아오면 같은 곳에서 [복귀 날]을 넣고 [복귀]를 누릅니다. 날짜는 오늘까지만 넣을 수 있습니다.", go: cls("roster") },
    { text: "반을 잘못 옮겼으면 [반 옮기기] 아래쪽의 [바로잡기]를 누릅니다. 앞 반으로 돌아가고, 두 줄 모두 기록에는 남습니다.", go: cls("roster") },
  ] },
  { id: "c-next", title: "새 학기 반 나누기", need: { area: "class", role: "admin" }, steps: [
    { text: "왼쪽 목록의 [학생·반편성]을 누르고 조건 줄 맨 앞의 [새 학기 반]을 누릅니다. 이번 학기 석차 차례로 학생이 나옵니다(성적 열람 권한이 있어야 보입니다).", go: cls("roster") },
    { text: "[다음 학기] 칸에서 학기를 확인합니다. 다음 학기가 아직 없으면 [실전특강 설정]에서 먼저 만듭니다.", go: cls("roster") },
    { text: "[새 학기 반] 칸에서 반을 고르거나 학생 줄을 오른쪽 반 칸으로 끌어 놓습니다. 쉬고 있을 학생은 [쉬면서 시작]에 체크합니다.", go: cls("roster") },
    { text: "[임시 저장]을 누릅니다. 예정만 적어 두는 것이라 명단은 아직 바뀌지 않습니다.", go: cls("roster") },
    { text: "[새 학기에 넣기]를 누르고 바뀌는 학생을 확인한 뒤 [적용]을 누르면 다음 학기 명단에 들어갑니다. [적용]은 다음 학기 시작일부터 누를 수 있습니다.", go: cls("roster") },
  ] },
];
export const classMake = (cls: (screen: string) => Go): GuideTask[] => [
  { id: "c-make", title: "학생 리포트 만들기", need: { area: "scores_weekly", role: "admin" }, steps: [
    { text: "왼쪽 목록의 [학생 리포트]에서 [리포트 만들기]를 누르고 [리포트 이름]을 확인합니다.", go: cls("report") },
    { text: "수업 기록 범위를 [시작 주]와 [끝 주]로 고릅니다. 수업 기록이 없으면 [수업 기록 없이 모의고사만]을 고릅니다.", go: cls("report") },
    { text: "넣을 모의고사에 체크합니다. 고른 범위 안에 본 시험이 미리 체크되어 있습니다.", go: cls("report") },
    { text: "누구 것을 만들지 전체 · 반 · 학생 가운데 고릅니다. 반이나 학생만 골라도 반 평균과 석차는 늘 반 전체로 냅니다.", go: cls("report") },
    { text: "[만들기]를 누르면 그 리포트가 열립니다. 만들어도 학부모에게 나가는 것은 없습니다. 고칠 때는 목록의 [범위 고치기]를 누릅니다.", go: cls("report") },
  ] },
  { id: "c-merge", title: "이미 만든 리포트와 겹칠 때", need: { area: "scores_weekly", role: "admin" }, steps: [
    { text: "이름과 범위가 같은 리포트에 이미 든 학생을 또 고르면, [만들기]를 누른 뒤 겹치는 리포트를 보이고 어떻게 할지 묻습니다. 합쳤을 때 반 평균 · 석차가 달라지거나 빠지는 학생이 있으면 몇 명인지도 적힙니다.", go: cls("report") },
    { text: "[합치기]를 누르면 리포트 하나로 모입니다. 이미 있던 학생의 모의고사는 이번에 고른 것으로 바뀝니다. 고쳐 둔 총평 · 실행 계획과 보낸 날 기록은 그대로 남고, 두 리포트에 따로 고쳐 둔 학생은 하나만 보입니다.", go: cls("report") },
    { text: "[N명만 따로 만들기]를 누르면 이미 있는 리포트는 그대로 두고, 겹치지 않는 학생만 새 리포트로 만듭니다.", go: cls("report") },
    { text: "[취소]를 누르면 만들던 창으로 돌아갑니다. 아무것도 저장되지 않습니다.", go: cls("report") },
  ] },
];
