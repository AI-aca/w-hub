// 모의고사 사용 안내 가운데 아직 그림이 없는 일(글만) — content.ts 의 BY_MENU.mock 에 끼워 넣는다(파일 400줄 한도로 나눔).
//   한 번에 많은 자료가 바뀌는 일 둘(점수 한꺼번에 되돌리기 · 엑셀 가져오기). 그림(clip)과 누르는 동작(tests/e2e/guide_steps.ts)은 화면 시험이 다시 돌 때 일마다 함께 붙인다.
import type { GuideStep, GuideTask } from "./content";

type Go = NonNullable<GuideStep["go"]>;
export const mockBack = (mock: (screen: string) => Go): GuideTask[] => [
  { id: "m-back", title: "점수 한꺼번에 되돌리기", need: { area: "scores_mock", role: "editor" }, steps: [
    { text: "[성적 입력] 머리의 [점수 한꺼번에 되돌리기]를 누르고, 창 위에서 되돌릴 과목(수학 · 과학)을 고릅니다. 다른 과목 점수는 그대로입니다.", go: mock("input") },
    { text: "되돌아갈 때를 찾아 그 줄의 [이때 점수로 되돌리기]를 누릅니다. 그 줄까지 넣은 점수는 남고, 그 뒤에 바뀐 점수만 그때 값으로 돌아갑니다.", go: mock("input") },
    { text: "아직 바뀌지 않았습니다. 바뀌는 칸을 먼저 보여 주니 살펴봅니다. 다른 분이 그 뒤에 넣은 칸이 덮이면 맨 위에 따로 알립니다. 때를 잘못 골랐으면 [다른 때 고르기]를 누릅니다.", go: mock("input") },
    { text: "[되돌리기]를 누르면 한꺼번에 바뀝니다. 그 뒤에 삭제한 문항과 응시자도 점수와 함께 다시 들어갑니다. 잘못 되돌렸으면 같은 창에서 다시 되돌립니다.", go: mock("input") },
  ] },
];
export const mockImport = (mock: (screen: string) => Go): GuideTask[] => [
  { id: "m-import", title: "엑셀로 시험 점수 가져오기", need: { area: "scores_mock", role: "admin" }, steps: [
    { text: "왼쪽 [시험 목록] 아래쪽의 '엑셀 가져오기'에서 [엑셀 파일 고르기]를 누르고 점수를 넣어 둔 엑셀(.xlsx)을 고릅니다. 양식은 시험 줄의 [점수 엑셀 받기]로 받은 파일과 같습니다.", go: mock("manage") },
    { text: "'미리 보기' 칸을 봅니다. '새로 추가'는 없던 시험을 만들고, '덮어쓰기'는 이미 있는 시험의 점수를 파일에 적힌 점수로 바꿉니다. 바뀌는 점수가 몇 개인지도 나옵니다. 파일의 빈칸은 이미 있는 점수를 삭제하지 않습니다.", go: mock("manage") },
    { text: "✕ 로 시작하는 줄이 있는 파일은 들어가지 않습니다. 엑셀을 고쳐 다시 고릅니다. 한 과목이나 한 센터만 넣으려면 '넣을 과목' · '넣을 센터' 칸에서 고릅니다.", go: mock("manage") },
    { text: "[가져오기 실행]을 누르고 확인 창에서 덮어쓰는 시험을 한 번 더 본 뒤 [가져오기]를 누릅니다. 파일 하나는 모두 들어가거나 하나도 들어가지 않습니다.", go: mock("manage") },
    { text: "잘못 넣은 점수는 그 시험의 [성적 입력]에서 [점수 한꺼번에 되돌리기]로 가져오기 앞의 점수로 돌립니다(과목마다 한 번씩).", go: mock("input") },
  ] },
];
