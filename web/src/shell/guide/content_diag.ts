// 온라인 진단 메뉴(위 띠 [온라인 진단], 작업공간 B)의 사용 안내 글 — content.ts 의 BY_MENU 에 그대로 들어간다(파일 400줄 한도로 나눔).
//   글 규칙은 content.ts 머리와 같다. 아직 움직이는 그림이 없어 글로만 안내한다(그림은 이 메뉴 화면을 새 뼈대로 끝낸 뒤 tests/e2e/guide_steps.ts 로 찍는다).
//   왼쪽 목록 아래 칸 '사용 안내' 줄과 위 띠 [사용 안내]가 이 글을 '이 메뉴 사용법 · 온라인 진단'으로 연다.
import { href, type Route } from "../../shared/core/route";
import type { MenuGuide } from "./content";

const to = (...parts: string[]) => (cur: Route) => ({ menu: "diag", href: href(cur.ws, "diag", ...parts) });
const DG = "scores_diag";

export const DIAG_MENUS: Record<string, MenuGuide> = {
  diag: { name: "온라인 진단", tasks: [
    { id: "d-paper", title: "시험지와 문항 만들기", need: { area: "bank", role: "editor" }, steps: [
      { text: "왼쪽 [시험지 관리]에서 새 시험지를 만들고 이름·대상 학년·시험 시간을 넣습니다.", go: to("papers") },
      { text: "왼쪽 위 '시험지'에서 그 시험지를 고른 뒤 [문항 관리]에서 문항을 하나씩 넣습니다. 듣기 문항은 소리 파일을 묶음으로 붙입니다.", go: to("questions") },
    ] },
    { id: "d-take", title: "학생에게 시험 보게 하기 — 입장 코드", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 위 '시험지'를 고르고 그 아래 [+ 응시 코드 발급]을 누릅니다.", go: to("sessions") },
      { text: "응시자 이름을 쓰고 학년을 고르면 그 학년에 등록한 학급만 나옵니다. 학급을 고르고 [발급]을 누르면 코드가 한 번만 크게 보입니다.", go: to("sessions") },
      { text: "시험 보는 PC 에서 [응시 관리]의 응시 화면 주소를 열고, 학생이 코드와 이름을 넣어 시험을 봅니다. 그 PC 에서 바로 보게 하려면 [이 PC에서 응시 시작]을 누릅니다.", go: to("sessions") },
    ] },
    { id: "d-grade", title: "채점하고 확정하기", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [채점 관리]를 엽니다. 위 줄에서 상태(채점 중·채점함·확정)와 응시 연도를 고릅니다. 처음에는 '최근 1개월만'이 켜져 있어 한 달 안에 본 시험만 보입니다.", go: to("grading") },
      { text: "줄을 누르면 문항별 학생 답·정답·AI 판정이 옆 창에 나옵니다. 점수를 고치고 [저장]을 누릅니다.", go: to("grading") },
      { text: "빈 점수가 없으면 [확정]을 누릅니다. '끝나면 바로 확정'을 켜고 [AI 채점 다시 하기]를 누르면 AI 채점 뒤 빈 점수가 없을 때 바로 확정됩니다.", go: to("grading") },
    ] },
    { id: "d-manual", title: "종이 시험 점수 넣기 — 수동 입력", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [수동 입력]에서 이름을 쓰고 학년을 고릅니다. 학급 칸에는 그 학년의 등록 학급만 나옵니다.", go: to("manual") },
      { text: "입력 꼴(문항별·영역별)을 고르고 점수를 넣습니다. 점수를 넣으면 학급을 추천하고, 추천과 다른 학급을 고르면 한 번 묻습니다. 점수를 넣은 뒤 꼴을 바꿀 때도 묻습니다.", go: to("manual") },
      { text: "[넣기]를 누르면 확정된 응시 기록이 됩니다. 처음부터 다시 쓰려면 [초기화]를 누릅니다.", go: to("manual") },
    ] },
    { id: "d-records", title: "응시 기록 고치기·여럿 삭제·되살리기", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [응시 기록]에서 위 줄의 응시 연도·학년으로 좁힙니다.", go: to("attempts") },
      { text: "줄을 누르면 이름·학년·학급·응시일을 고치거나 그 기록을 삭제합니다.", go: to("attempts") },
      { text: "여럿을 삭제할 때는 줄 앞 칸을 고르고(또는 [보이는 N건 모두 고르기]) [고른 N건 삭제]를 누릅니다. 삭제한 기록은 [삭제한 기록 보기]에서 골라 되살립니다.", go: to("attempts") },
    ] },
    { id: "d-avg", title: "학급 평균 정하기 — 학급 추천의 기준", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 아래 [온라인 진단 설정]의 '학급 평균' 탭에서 학년을 고릅니다. 칸마다 위 회색 글자가 그 학급 학생 기록의 실제 평균입니다.", go: to("settings") },
      { text: "영역 점수를 고치면 Total 이 영역 합으로 다시 채워집니다. Total 만 따로 정하려면 영역을 다 고친 뒤 Total 을 고칩니다. 머리글을 누르면 그 칸 값으로 줄을 정렬합니다.", go: to("settings") },
      { text: "[실제 평균 넣기]로 실제 평균을 한꺼번에 채울 수 있습니다. 다 고쳤으면 머리의 [저장]을 누릅니다.", go: to("settings") },
    ] },
    { id: "d-report", title: "성적표 보고 인쇄하기", need: { area: DG, role: "viewer" }, steps: [
      { text: "왼쪽 [성적표]에서 학생 줄을 누르면 성적표가 큰 창으로 열립니다.", go: to("report") },
      { text: "창에서 앞·뒤 학생으로 옮기고, 인쇄하거나 PDF 로 저장합니다.", go: to("report") },
    ] },
  ] },
};
