// 사용 안내 글(뼈대 11절): 설명 글이 아니라 '하려는 일' 목록. 일 하나 = 단계 3~5개, 단계 하나 = 글 한 줄 + 움직이는 그림(clip) + [그 화면으로 가기](go).
//   전체 사용법 = 처음 쓰는 분이 읽는 한 쪽(위 띠·왼쪽 목록·조건 줄·창·학생 한 명 찾기). 예시는 메뉴마다 한 벌(GENERAL_BY_MENU) —
//   이 계정·작업공간 위 띠에 보이는 메뉴 가운데 맨 앞 메뉴의 한 벌을 보이고, 한 벌도 없으면 어느 메뉴에도 매이지 않은 공통 글(GENERAL_BASE, 그림은 조건 줄 첫 단계 하나).
//   메뉴별 사용법은 그 메뉴를 새로 만들 때 채운다(지금은 모의고사·실전특강·내신·일일보고). 입시 네 메뉴는 옛 입시 사용 안내 글을 '이 메뉴 사용법'에 그대로 연다(guide.ts) — 새 글(BY_MENU record·essay·interview·apply)은 초안, 그림을 찍을 때 붙인다.
// 일에 권한(need)이 있으면 그 권한이 있는 분에게만 보인다(guide.ts 가 can() 으로 거름).
// 글 속 [ ] 안의 이름 = 그 단계가 누르는 화면 요소 이름. 누르는 동작(tests/e2e/guide_steps.ts)은 이름을 따로 적지 않고 ui() 로 이 글에서 꺼내 쓴다 —
//   글의 이름을 바꾸면 동작도 같이 바뀌고, 화면에 그 이름이 없으면 시험(guide.spec)이 실패한다. 글에 적었는데 동작이 쓰지 않은 이름도 실패.
// 그림은 손으로 찍지 않는다: guide_steps.ts 가 단계마다(clip 이름) 가상 자료 화면을 실제로 눌러 찍고, 그때 화면 뼈대 지문(clips/prints.json)도 남긴다(npm run guide:clips).
// 이 파일은 글·주소만 둔다(화면 코드를 가져오지 않음 — 시험 쪽도 그대로 읽는다).
import { href, type Route } from "../../shared/core/route";

export type Need = { area: string; role: "viewer" | "editor" | "admin" };
export interface GuideStep {
  /** 한 줄 글. [ ] 안 = 누르는 화면 요소 이름('N' 은 수 자리) */
  text: string;
  /** 움직이는 그림 이름(clips/<이름>.webm). 없으면 글만 */
  clip?: string;
  /** [그 화면으로 가기] 주소(지금 주소를 보고 만든다). 없으면 단추를 두지 않는다 */
  go?: (cur: Route) => { menu: string; href: string };
}
export interface GuideTask { id: string; title: string; steps: GuideStep[]; need?: Need }
export interface MenuGuide { name: string; tasks: GuideTask[] }

const to = (menu: string, ...parts: string[]) => (cur: Route) => ({ menu, href: href(cur.ws, menu, ...parts) });
/** 모의고사 한 화면: 지금 모의고사 시험을 보고 있으면 그 시험 그대로(시험 번호·조건), 아니면 이 학년도 맨 뒤 시험 */
const mock = (screen: string) => (cur: Route) => {
  const id = cur.menu === "mock" && /^\d+$/.test(cur.parts[0] ?? "") ? cur.parts[0] : "0";
  const q = cur.menu === "mock" ? new URLSearchParams(cur.q).toString() : "";
  return { menu: "mock", href: href(cur.ws, "mock", id, screen) + (q ? `?${q}` : "") };
};
const MOCK = "scores_mock";
/** 실전특강 한 화면: 지금 실전특강 학기를 보고 있으면 그 학기 그대로, 아니면 class/0/<화면>(기본 학기로 바뀜) */
const cls = (screen: string) => (cur: Route) => {
  const t = cur.menu === "class" && /^\d+$/.test(cur.parts[0] ?? "") ? cur.parts[0] : "0";
  return { menu: "class", href: href(cur.ws, "class", t, screen) };
};
const CLASS = "class", WEEKLY = "scores_weekly";
/** 주소 조건(?…)을 그대로 붙인다 — 같은 메뉴를 보고 있을 때만 */
const keepQ = (menu: string, cur: Route, h: string) => {
  const q = cur.menu === menu ? new URLSearchParams(cur.q).toString() : "";
  return { menu, href: h + (q ? `?${q}` : "") };
};
/** 내신 한 화면: 지금 내신을 보고 있으면 고른 조건(센터·학년도·과목·학교·학년·시험) 그대로 */
const nsn = (screen: string) => (cur: Route) => keepQ("naesin", cur, href(cur.ws, "naesin", screen));
const NAESIN = "scores_naesin", PAPER = "analysis";
/** 일일보고 한 화면: 지금 일일보고를 보고 있으면 고른 날짜 그대로 */
const day = (screen: string) => (cur: Route) => keepQ("daily", cur, href(cur.ws, "daily", screen));
const DAILY = "daily", STUDENTS = "students";
const ADM = "admission";

/** 전체 사용법 공통 글(어느 메뉴에도 매이지 않음, 그림은 b-cond 첫 단계 하나 — 왼쪽 위 칸과 조건 줄의 자리): 예시 한 벌이 있는 메뉴가 위 띠에 하나도 없을 때 */
export const GENERAL_BASE: GuideTask[] = [
  { id: "b-menu", title: "할 일 고르기 — 위 띠와 왼쪽 목록", steps: [
    { text: "맨 위 남색 띠에서 할 일(메뉴)을 누릅니다. 권한이 있는 메뉴만 보입니다." },
    { text: "왼쪽 목록에서 그 메뉴의 화면을 고릅니다. 켜진 화면 이름이 제목이 됩니다." },
    { text: "왼쪽 목록 맨 위 단추로 목록을 접고 펼칩니다. 접으면 그림만 남습니다." },
  ] },
  { id: "b-cond", title: "무엇을 볼지 고르기 — 조건 줄", steps: [
    // 공통 글에서 그림이 있는 단계는 이것 하나(총괄 결정): 메뉴 전체 고르기(왼쪽 위 칸)와 화면 조건(조건 줄)의 자리를 실전특강 화면으로 보인다
    { text: "메뉴 전체에 걸리는 고르기(입시 학년도, 실전특강 [과정]·[학기])는 왼쪽 목록 맨 위 칸에서, 그 화면만의 조건은 제목 아래 조건 줄에서 고릅니다.", clip: "b-cond-1", go: cls("summary") },
    { text: "제목 아래 조건 줄에서 학년도·날짜처럼 볼 것을 고릅니다." },
    { text: "센터·학년을 고르면 그 학생만 보입니다." },
    { text: "고른 조건은 같은 메뉴의 다른 화면으로 옮겨도 그대로 이어집니다." },
  ] },
  { id: "b-dialog", title: "창 열고 닫기", steps: [
    { text: "단추를 누르면 화면 가운데에 창이 뜹니다. 창이 떠 있는 동안 뒤 화면은 멈춥니다." },
    { text: "창 안에서 고르거나 적습니다." },
    { text: "창 머리 오른쪽 ✕·Esc·창 바깥을 누르면 닫힙니다. 고친 것이 있으면 먼저 묻고, 취소를 누르면 창에 남습니다." },
    { text: "할 일을 마치면 아래 줄 오른쪽 단추를 누릅니다." },
  ] },
];

/** 전체 사용법 예시 한 벌(위 띠 메뉴 이름 = 키). 모의고사 한 벌은 그림까지 있다 */
export const GENERAL_BY_MENU: Record<string, GuideTask[]> = {
  mock: [
    { id: "g-menu", title: "할 일 고르기 — 위 띠와 왼쪽 목록", steps: [
      { text: "맨 위 남색 띠에서 할 일(메뉴, 예: [모의고사])을 누릅니다. 권한이 있는 메뉴만 보입니다.", clip: "g-menu-1", go: to("mock") },
      { text: "왼쪽 목록에서 그 메뉴의 화면(예: [종합성적])을 고릅니다. 켜진 화면 이름이 제목이 됩니다.", clip: "g-menu-2", go: mock("total") },
      { text: "왼쪽 목록 맨 위 [화면 목록 접기]로 목록을 접고 [화면 목록 펼치기]로 펼칩니다. 접으면 그림만 남습니다.", clip: "g-menu-3" },
    ] },
    { id: "g-cond", title: "무엇을 볼지 고르기 — 조건 줄", steps: [
      { text: "제목 아래 조건 줄에서 [시험]·학년도를 고릅니다.", clip: "g-cond-1", go: mock("input") },
      { text: "[센터]·학년을 고르면 그 학생만 보입니다. 석차·평균은 늘 전체 기준입니다.", clip: "g-cond-2", go: mock("total") },
      { text: "고른 조건은 같은 메뉴의 다른 화면(예: [순위별 정리])으로 옮겨도 그대로 이어집니다.", clip: "g-cond-3", go: mock("rank") },
    ] },
    { id: "g-student", title: "학생 한 명 찾기", need: { area: "students", role: "viewer" }, steps: [
      { text: "위 띠의 [학생]을 누릅니다.", clip: "g-stu-1", go: to("students") },
      { text: "조건 줄의 [학생 검색] 칸에 이름(또는 학교)을 씁니다. 연도와 상관없이 전체에서 찾습니다.", clip: "g-stu-2", go: to("students") },
      { text: "줄을 누르면 그 학생 화면이 열립니다. 왼쪽에 같은 명단이 남아 옆 학생으로 바로 갑니다.", clip: "g-stu-3" },
    ] },
    { id: "g-dialog", title: "창 열고 닫기", need: { area: MOCK, role: "editor" }, steps: [
      { text: "[+ 학생 넣기]처럼 창을 여는 단추를 누르면 화면 가운데에 창이 뜹니다. 창이 떠 있는 동안 뒤 화면은 멈춥니다.", clip: "g-dlg-1", go: mock("input") },
      { text: "창 안에서 고르거나 적습니다(예: [이름 찾기] 칸에 이름을 쓰고 [찾기]).", clip: "g-dlg-2", go: mock("input") },
      { text: "창 머리 오른쪽 ✕·Esc·창 바깥을 누르면 닫힙니다. 고친 것이 있으면 먼저 묻고, [취소]를 누르면 창에 남습니다.", clip: "g-dlg-3", go: mock("input") },
      { text: "할 일을 마치면 아래 줄 오른쪽 단추(예: [N명 넣기])를 누릅니다.", clip: "g-dlg-4", go: mock("input") },
    ] },
  ],
};

/** 메뉴별 사용법(위 띠 메뉴 이름 = 키). 없는 메뉴는 '이 메뉴 사용법'에 아직 없다고 적는다 */
export const BY_MENU: Record<string, MenuGuide> = {
  mock: { name: "모의고사", tasks: [
    { id: "m-open", title: "성적 넣을 시험 열기", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "위 띠의 [모의고사]를 누르면 가장 최근 시험이 열립니다. 입력 권한이 있으면 성적 입력, 보기만 하면 종합성적 화면입니다.", clip: "m-open-1", go: to("mock") },
      { text: "다른 차수는 조건 줄 맨 앞의 [시험] 칸에서 고릅니다.", clip: "m-open-2", go: mock("input") },
      { text: "왼쪽 [시험 목록]에서는 지난 학년도 시험까지 보고 [열기]로 엽니다.", clip: "m-open-3", go: mock("manage") },
    ] },
    { id: "m-score", title: "학생 넣고 점수 쓰기", need: { area: MOCK, role: "editor" }, steps: [
      { text: "[+ 학생 넣기]를 누릅니다.", clip: "m-score-1", go: mock("input") },
      { text: "넣을 학생을 골라 아래 [N명 넣기]를 누릅니다. 없는 학생은 이름으로 찾습니다.", clip: "m-score-2", go: mock("input") },
      { text: "문항 칸에 점수를 쓰고 Enter 로 아래 칸에 갑니다. 칸을 떠나면 그 칸만 바로 저장됩니다.", clip: "m-score-3", go: mock("input") },
      { text: "0점은 0, 안 본 문항은 빈칸입니다. 만점을 넘으면 칸이 빨갛고 저장하지 않습니다.", clip: "m-score-4", go: mock("input") },
    ] },
    { id: "m-undo", title: "잘못 넣은 점수 되돌리기", need: { area: MOCK, role: "admin" }, steps: [
      { text: "머리 오른쪽 [바뀐 내역]을 누릅니다.", clip: "m-undo-1", go: mock("input") },
      { text: "옆 창에서 누가 언제 어느 칸을 바꿨는지 봅니다.", clip: "m-undo-2", go: mock("input") },
      { text: "되돌릴 줄의 [되돌리기]를 누르고 확인합니다.", clip: "m-undo-3", go: mock("input") },
    ] },
    { id: "m-view", title: "종합성적·순위 보기", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [종합성적]을 누르면 학생마다 문항·영역 점수와 석차·백분위가 나옵니다. 석차·백분위는 늘 전체 센터 기준입니다.", clip: "m-view-1", go: mock("total") },
      { text: "[전체 접기]를 누르면 문항 칸이 접혀 합계만 보입니다. [전체 펼치기]로 다시 펼칩니다.", clip: "m-view-2", go: mock("total") },
      { text: "[순위별 정리]에서 [기준](수학·과학·총점·환산 석차)을 고르면 그 차례로 줄을 세웁니다.", clip: "m-view-3", go: mock("rank") },
      { text: "두 화면 모두 [결과 엑셀 내보내기]로 표를 엑셀 파일로 받습니다.", clip: "m-view-4", go: mock("rank") },
    ] },
    { id: "m-report", title: "성적표 보기·인쇄", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [성적표]를 누릅니다. 성적표에 넣을 평균은 '성적표 평균' 줄에서 고르고, [기본값]을 켜 두면 학년 인원에 맞춰 저절로 고릅니다.", clip: "m-rep-1", go: mock("report") },
      { text: "학생 이름을 누르면 성적표가 뽑히는 모양 그대로 큰 창에 뜹니다. [뒤 학생 ▶]으로 다음 학생을 봅니다.", clip: "m-rep-2", go: mock("report") },
      { text: "창 머리의 [인쇄]·[PDF로 저장]으로 뽑습니다. ✕·Esc 로 닫으면 목록의 그 줄로 돌아옵니다.", clip: "m-rep-3", go: mock("report") },
      { text: "여러 명은 줄 앞 칸을 고르고 [고른 학생 인쇄]를 누릅니다. [일괄 PDF (ZIP)]은 목록 전체를 한 번에 받습니다.", clip: "m-rep-4", go: mock("report") },
    ] },
    { id: "m-trend", title: "학생 성적 추이 보기", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [성적 추이]를 누르고 [학생] 칸에서 학생을 고르면 차수마다 점수·석차·백분위가 나옵니다.", clip: "m-trend-1", go: mock("trend") },
      { text: "[다음 학생]·[앞 학생]으로 옆 학생으로 갑니다.", clip: "m-trend-2", go: mock("trend") },
      { text: "조건 줄의 [학년도]·센터·학년을 바꾸면 그 범위의 학생과 차수만 남습니다.", clip: "m-trend-3", go: mock("trend") },
    ] },
    { id: "m-set", title: "시험 설정 고치기", need: { area: MOCK, role: "admin" }, steps: [
      { text: "왼쪽 목록 맨 아래 [모의고사 설정]을 누르면 지금 고른 시험의 설정이 열립니다.", clip: "m-set-1", go: mock("settings") },
      { text: "[시행일]·환산 비율 같은 칸을 고치고 다른 칸으로 옮기면 그 칸만 바로 저장됩니다.", clip: "m-set-2", go: mock("settings") },
      { text: "[+ 문항]으로 문항 줄을 더하고 영역·배점을 씁니다. 배점을 줄여 이미 넣은 점수가 넘치면 그 칸은 저장하지 않습니다.", clip: "m-set-3", go: mock("settings") },
      { text: "새 시험은 [시험 목록]의 [+ 새 시험 만들기]로 만듭니다.", clip: "m-set-4", go: mock("manage") },
    ] },
  ] },
  class: { name: "실전특강", tasks: [
    { id: "c-pick", title: "과정·학기 고르기", need: { area: CLASS, role: "viewer" }, steps: [
      { text: "위 띠의 [실전특강]을 누르면 왼쪽 목록 맨 위 칸에 과정·학기가 있습니다.", clip: "c-pick-1", go: to("class") },
      { text: "[과정] 칸에서 과정을 고르면 그 과정의 기본 학기로 바뀝니다. 학기가 아직 없는 과정은 이름 뒤에 '(학기 없음)'이 붙습니다.", clip: "c-pick-2", go: cls("summary") },
      { text: "[학기] 단추로 차수를 바꿉니다. 다른 화면(예: [학생·반편성])으로 옮겨도, 주소를 저장해 다시 열어도 고른 학기가 그대로입니다.", clip: "c-pick-3", go: cls("roster") },
      { text: "왼쪽 목록을 [화면 목록 접기]로 접거나 창이 좁아 왼쪽이 접히면, 같은 칸이 제목 아래 조건 줄 맨 앞에 나옵니다. [화면 목록 펼치기]로 다시 펼칩니다.", clip: "c-pick-4", go: cls("roster") },
    ] },
    { id: "c-input", title: "성적 입력", need: { area: WEEKLY, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [성적 입력]을 누릅니다.", clip: "c-input-1", go: cls("input") },
      { text: "조건 줄의 [회차] 칸(또는 ◀ ▶)으로 회차를, [반] 단추로 반을 고릅니다.", clip: "c-input-2", go: cls("input") },
      { text: "출결·과제는 고르고, 점수 칸은 쓰고 Enter 로 아래 칸에 갑니다. 칸을 떠나면 그 칸만 바로 저장됩니다(머리 오른쪽 '저장됨').", clip: "c-input-3", go: cls("input") },
      { text: "엑셀 표는 머리의 [엑셀에서 붙여넣기]로 한 번에 넣습니다.", clip: "c-input-4", go: cls("input") },
    ] },
    { id: "c-dash", title: "평가 대시보드에서 학생 찾기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [평가 대시보드]를 누르고 조건 줄의 [반] 단추로 반을 고릅니다.", clip: "c-dash-1", go: cls("dash") },
      { text: "'반 명단' 표의 머리(예: [석차])를 누르면 그 순서로 정렬됩니다. 한 번 더 누르면 거꾸로입니다.", clip: "c-dash-2", go: cls("dash") },
      { text: "학생 줄을 누르면 '학생 상세' 옆 창에 그 학생의 강점·보완과 그래프가 나옵니다. 옆 창의 [다음 학생]으로 표 차례대로 넘겨 봅니다(앞 학생 단추도 있습니다). '집중관리 대상' 칩을 눌러도 됩니다.", clip: "c-dash-3", go: cls("dash") },
    ] },
    { id: "c-time", title: "시간표 만들기", need: { area: CLASS, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [시간표]를 누릅니다. 요일 틀이 비어 있으면 [주차 일괄 생성]이 잠겨 있고 옆에 까닭이 적힙니다.", clip: "c-time-1", go: cls("summary") },
      { text: "[+ 시간대 추가]를 누르고 창에서 [요일]·[시작]·[끝]을 정한 뒤 [저장]을 누릅니다.", clip: "c-time-2", go: cls("summary") },
      { text: "[주차 일괄 생성]을 누르고 요일마다 날짜를 고른 뒤 [복사 생성하기]를 누르면 [날짜별 회차]에 회차가 생깁니다.", clip: "c-time-3", go: cls("summary") },
      { text: "[수업 현황]에서 다음 수업·진행한 회차·반을 한눈에 봅니다.", clip: "c-time-4", go: cls("overview") },
    ] },
    { id: "c-plan", title: "진도 적기", need: { area: CLASS, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [진도]를 누르고 [과목별 보기]·[학급별 보기]로 표 모양을 고릅니다.", clip: "c-plan-1", go: cls("math") },
      { text: "[+ 주차 추가]를 누르고 [주차 이름]을 쓴 뒤 [저장]을 누릅니다. 비우면 'N주차'가 됩니다.", clip: "c-plan-2", go: cls("math") },
      { text: "표 칸에 진도를 쓰고 다른 곳을 누르면 그 칸만 저장됩니다. 주차 이름을 누르면 바꾸거나 삭제합니다.", clip: "c-plan-3", go: cls("math") },
    ] },
    { id: "c-roster", title: "수강생 넣기·반 정하기", need: { area: CLASS, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [학생·반편성]을 누르면 이 과정의 수강생과 반·반편성 점수가 나옵니다.", clip: "c-ros-1", go: cls("roster") },
      { text: "[+ 학생 추가]를 누르고 [학생 찾기] 칸에 이름을 써서 [찾기]를 누릅니다.", clip: "c-ros-2", go: cls("roster") },
      { text: "넣을 학생을 골라 [넣기]를 누릅니다.", clip: "c-ros-3", go: cls("roster") },
      { text: "그 학생 줄의 반 칸에서 반을 고르면 바로 저장됩니다. 그만둔 학생은 줄 끝 상태 단추로 바꿉니다.", clip: "c-ros-4", go: cls("roster") },
    ] },
    { id: "c-status", title: "입력이 빠진 곳 찾기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [입력 현황]을 누르면 회차 × 반 표에 '넣은 학생 / 수강생' 수가 나옵니다. 지난 회차의 빈칸은 빨강, 일부만 넣은 칸은 주황입니다.", clip: "c-stat-1", go: cls("status") },
      { text: "칸을 누르면 그 회차·그 반의 [성적 입력] 표로 갑니다.", clip: "c-stat-2", go: cls("status") },
      { text: "[입력 현황]으로 돌아와 [다시 불러오기]를 누르면 다른 분이 넣은 것까지 다시 셉니다. [엑셀로 내보내기]로 표를 받습니다.", clip: "c-stat-3", go: cls("status") },
    ] },
    { id: "c-sheet", title: "실전특강 성적표 보기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [실전특강 성적표]를 누르고 회차 단추(예: [2회차])를 누릅니다.", clip: "c-sht-1", go: cls("mock") },
      { text: "반 단추(예: [가상 2반])로 반을 고르면 그 반의 과목 점수·환산 점수·석차가 나옵니다. 전체는 모든 반입니다.", clip: "c-sht-2", go: cls("mock") },
      { text: "[보기·인쇄]를 누르면 뽑히는 모양 그대로 큰 창이 뜹니다. 창에서 [인쇄]합니다.", clip: "c-sht-3", go: cls("mock") },
    ] },
    { id: "c-report", title: "학생 리포트 보기·뽑기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [학생 리포트]를 누르고 반과 [리포트 차수]를 고릅니다. 리포트 1차 = 실전특강 평가 1~3회차입니다.", clip: "c-rep-1", go: cls("report") },
      { text: "학생 이름을 누르면 리포트가 큰 창으로 열립니다. [뒤 학생 ▶]으로 다음 학생을 봅니다.", clip: "c-rep-2", go: cls("report") },
      { text: "창 머리의 [인쇄]·[PDF로 저장]으로 뽑습니다. ✕·Esc 로 닫으면 목록으로 돌아옵니다.", clip: "c-rep-3", go: cls("report") },
      { text: "총평은 줄의 [총평 고치기]로 옆 창을 열어 씁니다. 칸을 떠나면 바로 저장됩니다(입력 권한).", clip: "c-rep-4", go: cls("report") },
      { text: "여러 명은 줄 앞 칸을 고르고 [고른 학생 인쇄], 반 전체는 [반 전체 인쇄·PDF]를 누릅니다.", clip: "c-rep-5", go: cls("report") },
    ] },
    { id: "c-focus", title: "집중관리·과목 경보 보기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [집중관리]를 누르면 리포트 차수마다 반별 종합점수 하위 학생과 취약 과목이 나옵니다.", clip: "c-foc-1", go: cls("focus") },
      { text: "조치를 했으면 그 줄의 [+ 기록]을 누릅니다(입력 권한).", clip: "c-foc-2", go: cls("focus") },
      { text: "창에서 [내용]을 쓰고 [저장]을 누르면 '사후관리 기록' 칸에 나옵니다.", clip: "c-foc-3", go: cls("focus") },
      { text: "[과목 경보]는 점수를 저장할 때마다 회차별로 계산됩니다. [반별 (담임)]·[전체 현황]으로 묶음을 바꿉니다.", clip: "c-foc-4", go: cls("alerts") },
    ] },
    { id: "c-set", title: "과정·반과 평가 기준 정하기", need: { area: CLASS, role: "admin" }, steps: [
      { text: "왼쪽 목록 맨 아래 [실전특강 설정]을 누르면 [과정·반]이 열립니다.", clip: "c-set-1", go: cls("setup") },
      { text: "과정·학기·과목·반마다 [+ 추가]를 누르고 창에서 이름을 써서 [저장]합니다.", clip: "c-set-2", go: cls("setup") },
      { text: "[평가·경보 기준]에서 가중치·경보 칸을 고치고 [저장]을 누릅니다. 고친 것을 버리려면 [고친 것 취소]를 누릅니다.", clip: "c-set-3", go: cls("rules") },
    ] },
  ] },
  // 내신: 옛 내신 사이트에는 사용법 글이 없었다(53번 D-15). 화면 안 [사용법 안내](naesin/help.ts · analysis/help.ts)는 W-HUB 가 새로 쓴 글이라 그대로 둔다.
  //   작업공간 B 는 조건 줄에 센터 칸이 없을 뿐 화면 이름이 같다 — 글에 센터 칸을 누르는 단계를 두지 않는다
  naesin: { name: "내신", tasks: [
    { id: "n-input", title: "성적 입력", need: { area: NAESIN, role: "editor" }, steps: [
      { text: "위 띠의 [내신]을 누르면 [성적 입력] 화면이 열리고, 성적이 들어 있는 가장 최근 시험이 먼저 골라져 있습니다.", clip: "n-input-1", go: to("naesin") },
      { text: "조건 줄에서 [학년도]·[과목]·[시험]을 고릅니다. 시험 단추의 점은 성적이 이미 들어 있다는 표시입니다.", clip: "n-input-2", go: nsn("input") },
      { text: "표 아래 [+ 1줄]을 누르면 앞 줄의 학교·학년이 채워진 새 줄이 생깁니다. [새 줄 이름]에 이름을 쓰고 명부 학생을 고르면 그 줄이 저장됩니다.", clip: "n-input-3", go: nsn("input") },
      { text: "그 줄의 점수 칸에 점수를 쓰고 칸을 떠나면 그 칸만 바로 저장됩니다(머리 오른쪽 '저장됨'). 위 숫자(응시·평균·만점·90점 이상)도 바로 바뀝니다.", clip: "n-input-4", go: nsn("input") },
    ] },
    { id: "n-paper", title: "문항 입력", need: { area: PAPER, role: "editor" }, steps: [
      { text: "왼쪽 목록 '기출 분석' 묶음의 [문항 입력]을 누릅니다. 조건 줄은 성적 화면에서 고른 값을 그대로 씁니다.", clip: "n-paper-1", go: nsn("qinput") },
      { text: "조건 줄에서 [학교]·[학년]·[시험]을 고르면 그 시험의 문항 표가 열립니다.", clip: "n-paper-2", go: nsn("qinput") },
      { text: "표 아래 [+ 1문항]으로 줄을 더하고 번호·형태·문항 내용 같은 칸을 씁니다. 칸을 벗어나면 바로 저장됩니다(번호만 있는 줄은 저장되지 않음).", clip: "n-paper-3", go: nsn("qinput") },
      { text: "아래 [문항 분석 총평]에 총평을 씁니다. 다 쓰면 [문항 리포트]에서 요약·난이도 분포·문항 표를 봅니다.", clip: "n-paper-4", go: nsn("qreport") },
    ] },
    { id: "n-honor", title: "우수자 명단", need: { area: NAESIN, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [우수자 명단]을 누릅니다. 학교·학년과 상관없이 고른 시험의 센터 전체가 대상이고, 이름은 늘 가려집니다(예: 김O현).", clip: "n-honor-1", go: nsn("honor") },
      { text: "[기준 점수]에 점수를 쓰거나 [만점만]·[90점 이상]을 누릅니다.", clip: "n-honor-2", go: nsn("honor") },
      { text: "[넣을 묶음]에서 뺄 묶음(중1·중2·중3·고등학교)을 끕니다. '학교별' 표의 줄을 누르면 명단이 그 학교만으로 좁혀집니다.", clip: "n-honor-3", go: nsn("honor") },
    ] },
    { id: "n-trend", title: "학교별·학생별 추이 보기", need: { area: NAESIN, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [학교별 추이]를 누르면 모든 학년도의 시험이 이어진 평균 그래프가 나옵니다. 학교를 고르지 않으면 기록이 많은 학교 8곳과 센터 전체(점선)입니다.", clip: "n-trend-1", go: nsn("school") },
      { text: "조건 줄의 [학교]를 고르면 그 학교만 봅니다.", clip: "n-trend-2", go: nsn("school") },
      { text: "[학생별 추이]에서 [학생] 칸으로 학생을 고르면 그 학생의 점수와 같은 학교·학년 평균이 나옵니다.", clip: "n-trend-3", go: nsn("student") },
      { text: "◀ ▶ 단추([앞 학생]·[다음 학생])로 옆 학생으로 갑니다.", clip: "n-trend-4", go: nsn("student") },
    ] },
    { id: "n-stats", title: "성적 통계 보기", need: { area: NAESIN, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [성적 통계]를 누르면 고른 시험의 응시·평균·만점·90점 이상과 점수 범위 분포가 나옵니다.", clip: "n-stat-1", go: nsn("stats") },
      { text: "조건 줄의 [학교]와 학년 단추(예: [2학년])로 좁힙니다. 아래 '학교·학년별' 표도 같이 바뀝니다.", clip: "n-stat-2", go: nsn("stats") },
      { text: "시험 단추(예: [1학기 중간])를 누르면 그 시험의 통계로 바뀝니다.", clip: "n-stat-3", go: nsn("stats") },
    ] },
    { id: "n-qstats", title: "출제 통계·기출 시험 목록 보기", need: { area: PAPER, role: "viewer" }, steps: [
      { text: "왼쪽 목록 '기출 분석' 묶음의 [출제 통계]를 누르면 고른 범위의 형태·단원·난이도·유형 비율이 나옵니다.", clip: "n-qst-1", go: nsn("qstats") },
      { text: "학년 단추(예: [2학년])로 범위를 좁힙니다. [보기·인쇄]·[이미지로 저장]으로 내보냅니다.", clip: "n-qst-2", go: nsn("qstats") },
      { text: "[기출 시험 목록]에는 문항을 넣은 시험이 줄로 나옵니다. [범위]로 넓히거나 좁히고, 줄을 누르면 그 시험의 문항 입력으로 갑니다.", clip: "n-qst-3", go: nsn("qlist") },
    ] },
    { id: "n-set", title: "과목·선택 목록 정하기", need: { area: PAPER, role: "admin" }, steps: [
      { text: "왼쪽 목록 맨 아래 [내신 설정]을 누릅니다.", clip: "n-set-1", go: nsn("qsettings") },
      { text: "[새 과목 이름]을 쓰고 [+ 과목 추가]를 누르면 과목이 생깁니다. 사용을 끄면 조건 줄에서 빠집니다.", clip: "n-set-2", go: nsn("qsettings") },
      { text: "'선택 목록'에서 [종류]를 고르고 [선택 목록] 칸에 한 줄에 하나씩 씁니다. 칸을 벗어나면 저장되고, 문항 입력의 고르기 칸에 나옵니다.", clip: "n-set-3", go: nsn("qsettings") },
    ] },
  ] },
  // 일일보고(작업공간 B): 옛 운영 시트에는 사용법 글이 없었다(유형마다 붙은 짧은 안내는 사람 이름이 들어 있어 DB 설정에 둠). 화면 안 [사용법 안내]는 W-HUB 글
  daily: { name: "일일보고", tasks: [
    { id: "d-day", title: "오늘 보고 적기", need: { area: DAILY, role: "editor" }, steps: [
      { text: "위 띠의 [일일보고]를 누르면 오늘 날짜의 [일별 보고]가 열립니다. 위 '당일 학생수' 표는 저장한 줄로 바로 다시 셉니다.", clip: "d-day-1", go: to("daily") },
      { text: "화면 위쪽의 [+ 그날 줄]을 누르고 구분(신규·재등록·퇴원·휴원·진단·가등록)과 유형(정규·특강·별도)을 고릅니다.", clip: "d-day-2", go: day("day") },
      { text: "학생 칸에 이름을 쓰면 그 줄이 저장됩니다. 이어서 수강료·기록을 쓰고 칸을 떠나면 그 칸만 바로 저장됩니다(머리 오른쪽 '저장됨').", clip: "d-day-3", go: day("day") },
      { text: "엑셀 표는 머리의 [엑셀에서 붙여넣기]로 한 번에 넣습니다. 한 줄이라도 틀리면 아무것도 넣지 않고 틀린 곳을 알려 줍니다.", clip: "d-day-4", go: day("day") },
    ] },
    { id: "d-view", title: "주별·월별 보고 보기", need: { area: DAILY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [주별 보고]를 누르면 고른 날이 든 주(월~일)의 보고가 나옵니다.", clip: "d-view-1", go: day("week") },
      { text: "조건 줄의 ◀ ▶([앞 주]·[다음 주])로 한 주씩 옮기고, [날짜] 칸으로 날을 바로 고릅니다.", clip: "d-view-2", go: day("week") },
      { text: "[월별 보고]는 그 날이 든 달을 봅니다. 머리의 [엑셀로 내보내기]·[이미지로 저장]으로 내보냅니다.", clip: "d-view-3", go: day("month") },
    ] },
    { id: "d-close", title: "달 마감하기", need: { area: DAILY, role: "admin" }, steps: [
      { text: "[월별 보고]에서 조건 줄의 ◀ ▶([앞 달]·[다음 달])로 마감할 달을 고릅니다.", clip: "d-close-1", go: day("month") },
      { text: "머리의 [이 달 마감]을 누르고 창에서 [마감]을 누릅니다. 마감한 달은 줄·비용·기준값을 넣거나 고칠 수 없습니다.", clip: "d-close-2", go: day("month") },
      { text: "고쳐야 할 때는 머리의 [마감 풀기]를 누르고 창에서 한 번 더 [마감 풀기]를 누릅니다.", clip: "d-close-3", go: day("month") },
    ] },
  ] },
  // 학생(항목 117 뼈대 9절·11절): 학생 한 명 화면의 탭마다 하는 일 + 창(등록·고치기·결과표 큰 창)·옆 창(바뀐 내역·학생 요약) 여는 법.
  //   찾기(위 띠 [학생] · [학생 검색] · 줄 누르기)는 전체 사용법의 g-student 에 있어 다시 두지 않는다. 탭 차례는 위 띠 메뉴 차례를 따르므로 글에 적지 않는다
  // 입시 네 메뉴(초안, 총괄 지시 12-17): 하려는 일 → 단계(한 단계 한 동작). 그림(clip)은 입시 PR 들이 들어간 뒤 한 번에 찍는다 — 지금은 글·주소만.
  //   guide.ts 는 아직 입시 네 메뉴에 옛 안내 글(areas/admission/guide.ts · foreign_guide.ts)을 연다. 이 글을 그 자리에 붙이는 것은 그림을 찍을 때 같이 한다.
  //   이름은 12-17 에 정한 것: 올리기 · 진단(AI) · 점수 저장(손으로 넣는 점수) · 미정 · 합격·링크 · 왼쪽 위 입시 학년도 칸 하나(네 메뉴 같이).
  //   작업공간 B(외고·국제고)에만 있는 일은 제목 끝에 '(외고·국제고)', A(영재학교·과학고)에만 있는 일은 '(영재학교·과학고)'.
  record: { name: "생기부", tasks: [
    { id: "a-up", title: "생기부 올리고 진단 받기", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠의 [생기부]를 누르면 [생기부 진단] 학생 목록이 열립니다. 왼쪽 위 칸에서 입시 학년도를 고릅니다.", go: to("record") },
      { text: "학생 줄을 누르면 그 학생의 생기부 화면이 열립니다.", go: to("record") },
      { text: "[생기부 올리기]를 누릅니다(이미 올린 적이 있으면 [생기부 다시 올리기]).", go: to("record") },
      { text: "[반영 학기]에서 이 생기부가 어디까지 쓰였는지 고르고, [PDF 고르기]로 파일을 고릅니다.", go: to("record") },
      { text: "[올리고 진단하기]를 누릅니다. 글자로 바꾸기 → 채점 → 조언까지 2~5분 걸리고, 끝나면 '진단 이력'에 한 줄이 생깁니다(관리 권한). 입력 권한은 [올리기]로 글자로 바꾸기까지만 합니다.", go: to("record") },
    ] },
    { id: "a-bulk", title: "여러 명 한꺼번에 올리기 (영재학교·과학고)", need: { area: ADM, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [생기부 일괄 올리기·진단]을 누릅니다.", go: to("record", "bulk") },
      { text: "[반영 학기]를 고르고 PDF 를 여러 개 고릅니다. 파일 이름에 학생 이름 전체와 학교를 넣으면 학생이 저절로 연결됩니다.", go: to("record", "bulk") },
      { text: "표의 '연결된 학생'을 확인하고 [올리기 시작]을 누릅니다. '확인 필요'로 나온 줄은 맞으면 [맞음, 그대로 사용]을 누릅니다.", go: to("record", "bulk") },
      { text: "(관리) 아래 '올린 생기부 진단'에서 학생을 고르고 [선택한 N명 진단]을 누릅니다. 두 명씩 차례로 진단합니다.", go: to("record", "bulk") },
    ] },
    { id: "a-report", title: "진단 결과표 보고 뽑기(학부모용·교사용)", need: { area: ADM, role: "viewer" }, steps: [
      { text: "[생기부 진단] 목록이나 학생 화면 '진단 이력' 줄의 [학부모용]을 누르면 결과표가 큰 창으로 열립니다.", go: to("record") },
      { text: "창 위 [교사용]을 누르면 항목별 달성 비율이 있는 교사용으로 바뀝니다. 교사용은 학부모에게 보여 주지 않습니다.", go: to("record") },
      { text: "학부모용에서 [인쇄]나 [PDF로 저장]을 누릅니다. 교사용에는 이 단추가 없습니다.", go: to("record") },
    ] },
    { id: "a-basis", title: "점수 근거 보기", need: { area: ADM, role: "viewer" }, steps: [
      { text: "학생 화면 위 [점수 근거]를 누릅니다(또는 '진단 이력' 줄의 [점수 근거]).", go: to("record") },
      { text: "위쪽 칸에서 어느 진단을 볼지 고릅니다. 처음에는 가장 최근 진단입니다.", go: to("record") },
      { text: "아래 항목마다 근거 문장이 나옵니다. 점수·배점은 관리 권한에만 보입니다.", go: to("record") },
    ] },
    { id: "a-fo-score", title: "생기부 점수 넣기 (외고·국제고)", need: { area: ADM, role: "admin" }, steps: [
      { text: "[생기부 진단] 목록에서 학생 줄을 누르면 160점 점수와 근거 카드 4장이 나옵니다.", go: to("record") },
      { text: "AI 로 읽으려면 [생기부 올리기]로 PDF 를 올리고 [진단]을 누릅니다.", go: to("record") },
      { text: "손으로 넣을 때는 아래 입력 칸에 성취도·출결을 넣고 머리의 [점수 저장]을 누릅니다. 저장할 때마다 이력에 새 줄로 쌓입니다.", go: to("record") },
    ] },
    { id: "a-ex", title: "합격 사례 올리기 (영재학교·과학고)", need: { area: ADM, role: "admin" }, steps: [
      { text: "왼쪽 목록의 [합격 사례 올리기]를 누릅니다.", go: to("record", "exemplars") },
      { text: "① 카드에서 합격 구분을 고르고, 같은 구분의 합격자 생기부 PDF 를 골라 [올리기]를 누릅니다.", go: to("record", "exemplars") },
      { text: "② 카드에서 추출할 파일을 고르고 [고른 N건 추출]을 누릅니다. 뽑힌 문장·명칭은 바로 저장됩니다.", go: to("record", "exemplars") },
      { text: "맨 위 '저장된 합격 사례 N건'을 누르면 ③ 표로 내려갑니다. 잘못 뽑힌 줄은 [수정]·[삭제]로 고칩니다.", go: to("record", "exemplars") },
    ] },
    { id: "a-set", title: "AI 지시문 고치기(입시 설정)", need: { area: ADM, role: "admin" }, steps: [
      { text: "왼쪽 목록 맨 아래 [생기부 설정]을 누릅니다. 자소서 지시문은 [자소서 설정], 예상질문 지시문은 [면접 설정]에 있습니다.", go: to("record", "settings") },
      { text: "AI 지시문 칸에서 고칠 지시문을 고르고 내용을 고칩니다.", go: to("record", "settings") },
      { text: "[저장]을 누르면 새 버전으로 남습니다. 되돌리려면 [이전 버전으로 되돌리기]를 누릅니다.", go: to("record", "settings") },
      { text: "지시문이 없으면 그 AI 단추가 흐려지고 단추 위 한 줄에 까닭과 이 화면으로 가는 링크가 나옵니다.", go: to("record", "settings") },
    ] },
  ] },
  essay: { name: "자소서", tasks: [
    { id: "a-q", title: "자소서 문항 정하기", need: { area: ADM, role: "admin" }, steps: [
      { text: "위 띠의 [자소서]를 누르고 왼쪽 목록 맨 아래 [자소서 설정]을 누릅니다.", go: to("essay", "settings") },
      { text: "학교 줄의 [고치기]를 누르면 '자소서 문항 고치기' 창이 뜹니다.", go: to("essay", "settings") },
      { text: "[+ 문항 추가]로 항목명·문항 내용·글자수를 넣고 [자소서 문항 저장]을 누릅니다.", go: to("essay", "settings") },
    ] },
    { id: "a-link", title: "학생에게 자소서 링크 보내기", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠의 [지원·합격]을 누르면 [합격·링크] 표가 열립니다.", go: to("apply") },
      { text: "학생 줄의 [문자]를 누르면 안내 문구와 학생 링크가 함께 복사됩니다([링크]는 링크만).", go: to("apply") },
      { text: "카카오톡이나 문자 앱에 붙여 넣어 보냅니다. 링크가 퍼졌으면 [입시 정보]의 [새 링크 만들기]를 누릅니다.", go: to("apply") },
    ] },
    { id: "a-edit", title: "학생 글 첨삭하기", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠의 [자소서]를 누르고 학생 줄을 누르면 자소서 화면이 열립니다.", go: to("essay") },
      { text: "쓰는 칸에서 문장을 끌어 고르고 오른쪽 [색·메모 달기]를 누릅니다. 학생 글은 바뀌지 않습니다.", go: to("essay") },
      { text: "글을 직접 고쳤으면 머리의 [저장하기]를 누릅니다. 학생이 더 고치지 못하게 하려면 [선생님 잠금]을 누릅니다.", go: to("essay") },
    ] },
    { id: "a-ai", title: "AI 도움·점검 받기", need: { area: ADM, role: "editor" }, steps: [
      { text: "자소서 화면 오른쪽에서 문항을 고르고 [AI 도움받기]를 누릅니다. 결과는 학생에게 보이지 않습니다.", go: to("essay") },
      { text: "[체크리스트 확인]을 누르면 점검 결과가 나옵니다. 이 결과는 학생 링크 화면에도 보입니다.", go: to("essay") },
      { text: "단추가 흐리면 그 위 한 줄이 까닭입니다(글자 수 60% 전, 지원학교 미정, AI 지시문 없음 등).", go: to("essay") },
    ] },
  ] },
  interview: { name: "면접", tasks: [
    { id: "a-iq", title: "예상질문 만들기와 학생 답 보기", need: { area: ADM, role: "viewer" }, steps: [
      { text: "위 띠의 [면접]을 누르면 [예상질문·답변] 목록이 열립니다. '미생성'이면 아직 없는 것입니다.", go: to("interview") },
      { text: "학생 줄의 [답변 확인]을 누르면 그 학생의 면접 화면이 열립니다.", go: to("interview") },
      { text: "위 종류 단추([자소서 기반]·[생기부 기반])를 고릅니다. 없으면 관리 권한이 [만들기]를 누릅니다.", go: to("interview") },
      { text: "왼쪽 질문을 누르면 질문·출제 의도·꼬리 질문과 학생 답이 나옵니다. 학생 답은 읽기만 합니다.", go: to("interview") },
    ] },
    { id: "a-asg", title: "공통과제 정하기 (외고·국제고)", need: { area: ADM, role: "admin" }, steps: [
      { text: "[면접] 왼쪽 목록의 [공통과제]를 누릅니다.", go: to("interview", "assign") },
      { text: "[+ 1과제]로 과제 줄을 더하고 내용을 씁니다.", go: to("interview", "assign") },
      { text: "[공통과제 저장]을 누릅니다. 학생 답은 학생 면접 화면 위 '공통과제 답'에서 읽습니다.", go: to("interview", "assign") },
    ] },
    { id: "a-ciq", title: "공통면접질문 보기·고치기 (외고·국제고)", need: { area: ADM, role: "editor" }, steps: [
      { text: "[예상질문·답변] 머리의 [공통면접질문]을 누르면 보기 창이 뜹니다.", go: to("interview") },
      { text: "지원학교를 고르면 그 학교 학생이 받는 질문이 나옵니다.", go: to("interview") },
      { text: "(관리) [공통 질문 고치기]를 누르면 면접 설정의 공통면접질문으로 갑니다.", go: to("interview") },
    ] },
    { id: "a-mock", title: "모의면접 일정 짜기 (외고·국제고)", need: { area: ADM, role: "editor" }, steps: [
      { text: "[면접] 왼쪽 목록의 [모의면접 일정]을 누릅니다.", go: to("interview", "mock") },
      { text: "[+ 날짜 추가]를 누르고 창에서 날짜·시작·끝·면접관을 넣어 [저장]합니다.", go: to("interview", "mock") },
      { text: "칸마다 학생을 고르면 바로 저장됩니다. 1차·2차는 저절로 붙고, 겹치면 '확인 필요'로 알립니다.", go: to("interview", "mock") },
    ] },
  ] },
  apply: { name: "지원·합격", tasks: [
    { id: "a-target", title: "지원학교 정하고 합불 넣기", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠의 [지원·합격]을 누르면 [합격·링크] 표가 열립니다.", go: to("apply") },
      { text: "학생 줄의 [입시 정보]를 눌러 지원학교를 고르고 [저장]합니다. 외고·국제고는 표의 지원학교 칸에서 바로 고릅니다. 정하지 않은 학생은 '미정'으로 보입니다.", go: to("apply") },
      { text: "1차·2차·최종 칸에서 합·불을 고르면 바로 저장됩니다. 1차가 불이면 뒤 칸도 불로 잠깁니다.", go: to("apply") },
    ] },
    { id: "a-mat", title: "입학요강 보기", need: { area: ADM, role: "viewer" }, steps: [
      { text: "[지원·합격] 왼쪽 목록의 [입학요강·기출](외고·국제고는 [입학요강])을 누릅니다.", go: to("apply", "materials") },
      { text: "위 탭으로 종류를 고르고 연도·학교로 거릅니다.", go: to("apply", "materials") },
      { text: "줄의 [보기]를 누르면 새 창에서 열립니다(10분 동안 열리는 주소).", go: to("apply", "materials") },
    ] },
    { id: "a-mat-up", title: "입학요강·기출 올리기", need: { area: ADM, role: "admin" }, steps: [
      { text: "[입학요강·기출] 화면에서 올릴 종류의 탭을 고릅니다.", go: to("apply", "materials") },
      { text: "[PDF 고르기]로 파일을 여러 개 고릅니다. 학교는 파일 이름에서 찾아 채워지고, 다르면 고칩니다.", go: to("apply", "materials") },
      { text: "[N개 올리기]를 누릅니다. 목록에서 빼려면 줄의 [숨기기]를 누릅니다(파일은 지우지 않음).", go: to("apply", "materials") },
    ] },
  ] },
  students: { name: "학생", tasks: [
    { id: "s-tabs", title: "학생 화면 읽기 — 탭마다 하는 일", need: { area: STUDENTS, role: "viewer" }, steps: [
      { text: "학생 목록에서 이름을 검색하거나 줄을 찾아 누르면 학생 화면이 [학생 정보] 탭으로 열립니다. 구분 칩·연락처·메모가 여기에 있고, 이름 옆에 학년·학교·센터가 나옵니다.", clip: "s-tab-1", go: to("students") },
      { text: "탭 이름 아래 한 줄이 그 일의 지금 상태입니다(예: [모의고사] 탭의 응시 횟수). 흐린 탭은 아직 기록이 없는 일입니다.", clip: "s-tab-2" },
      { text: "[내신] 탭은 학기별 내신 성적, [실전특강] 탭은 수강 중인 반과 평가 요약입니다. 입시 탭(생기부·자소서·면접·지원·합격)은 그 학생의 입시 화면입니다. 볼 권한이 없는 메뉴의 탭은 나오지 않습니다.", clip: "s-tab-3" },
    ] },
    { id: "s-add", title: "학생 등록하기(창)", need: { area: STUDENTS, role: "editor" }, steps: [
      { text: "학생 목록 머리의 [+ 학생 등록]을 누르면 창이 뜹니다. 한 명은 [한 명] 탭, 여러 줄을 한꺼번에 넣을 때는 [여러 명] 탭입니다.", clip: "s-add-1", go: to("students") },
      { text: "이름을 쓰고 학교·학년·센터를 적거나 고릅니다. 꼭 써야 하는 칸은 이름뿐입니다.", clip: "s-add-2", go: to("students") },
      { text: "[등록]을 누르면 목록에 바로 나옵니다. 알림의 [학생 화면 열기]를 누르면 그 학생 화면으로 갑니다.", clip: "s-add-3", go: to("students") },
    ] },
    { id: "s-edit", title: "학생 정보 고치기(창)", need: { area: STUDENTS, role: "editor" }, steps: [
      { text: "[학생 정보] 탭의 [정보 고치기]를 누르면 창이 뜹니다.", clip: "s-edit-1" },
      { text: "고칠 칸(예: [메모])을 고칩니다. 고친 채 ✕·Esc 로 닫으려 하면 버릴지 먼저 묻습니다.", clip: "s-edit-2" },
      { text: "[저장]을 누르면 창이 닫히고 학생 화면에 바로 나옵니다. 다른 분이 먼저 고쳤으면 어느 값을 둘지 고르는 창이 뜹니다.", clip: "s-edit-3" },
    ] },
    { id: "s-hist", title: "바뀐 내역 보기(옆 창)", need: { area: STUDENTS, role: "viewer" }, steps: [
      { text: "학생 화면 머리의 [바뀐 내역]을 누르면 오른쪽에 옆 창이 열립니다. 뒤 학생 화면은 그대로 보입니다.", clip: "s-hist-1" },
      { text: "언제·누가·무엇을·어느 칸을 이전 값에서 어떤 값으로 바꿨는지 한 줄씩 나옵니다. 위 [실전특강]·[학생 정보]를 누르면 그것만 보고, [전체]로 모두 봅니다.", clip: "s-hist-2" },
      { text: "✕·Esc 로 닫으면 누르던 단추 자리로 돌아갑니다.", clip: "s-hist-3" },
    ] },
    { id: "s-sheet", title: "다른 메뉴 표에서 학생 요약 보기(옆 창)", need: { area: STUDENTS, role: "viewer" }, steps: [
      { text: "다른 메뉴의 표(예: 모의고사 [성적 입력])에서 학생 이름을 누르면 오른쪽에 학생 요약 옆 창이 뜹니다. 보던 표는 그대로입니다.", clip: "s-sheet-1", go: mock("input") },
      { text: "옆 창에는 학년·학교·센터와 일마다 지금 상태가 한 줄씩 나옵니다. ✕·Esc 로 닫으면 누른 이름으로 돌아갑니다.", clip: "s-sheet-2", go: mock("input") },
      { text: "옆 창 아래 [학생 화면 열기]를 누르면 그 메뉴 탭이 켜진 학생 화면이 열리고, 왼쪽 위 [← 모의고사 목록]으로 보던 표에 돌아갑니다. Ctrl 을 누른 채 이름을 누르면 새 탭에서 바로 학생 화면이 열립니다.", clip: "s-sheet-3", go: mock("input") },
    ] },
    // 입시 탭 셋(초안, 그림은 입시 PR 들 뒤): 학생 한 명의 [자소서]·[면접]·[지원·합격] 탭은 학년도마다 카드 한 장, 줄의 단추로 입시 화면에 건너간다(students/tab_admission.ts)
    { id: "s-adm", title: "학생 화면에서 자소서·면접·지원·합격 보기", need: { area: ADM, role: "viewer" }, steps: [
      { text: "학생 화면의 [자소서] 탭을 누르면 입시 학년도마다 카드 한 장에 자소서 상태·글자 수·선생님 고침 횟수가 나옵니다. [자소서 보기]로 자소서 화면에 갑니다." },
      { text: "[면접] 탭에는 예상질문 수와 학생 답 수가 나옵니다. [면접 보기]로 면접 화면에 갑니다(아직 없으면 입력 권한에 [면접 화면에서 만들기])." },
      { text: "[지원·합격] 탭에는 지원학교(정하지 않았으면 미정)와 합불이 나옵니다. 비어 있으면 입력 권한에 [지원·합격에서 넣기]가 나옵니다." },
      { text: "'생기부 분석만' 학생은 세 탭에 '대상 아님'이 나옵니다. [생기부] 탭 위쪽 '입시 관리' 체크칸을 켜면 씁니다." },
    ] },
    { id: "s-report", title: "진단 결과표·점수 근거 보기(큰 창)", need: { area: "admission", role: "viewer" }, steps: [
      { text: "[생기부] 탭의 '진단 이력'에서 [학부모용]을 누르면 진단 결과표가 학생 화면 위 큰 창으로 열립니다.", clip: "s-rep-1" },
      { text: "학부모용 결과표는 이 창에서 [인쇄]·[PDF로 저장]을 합니다. 창 위 [교사용]·[점수 근거]로 종류를 바꿉니다(교사용은 인쇄하지 않습니다).", clip: "s-rep-2" },
      { text: "[고치러 가기]는 결과표·점수 근거를 고치는 화면으로 갑니다. ✕·Esc·뒤로 가기로 닫으면 학생 화면 그대로입니다.", clip: "s-rep-3" },
    ] },
  ] },
};

/** 그림이 있는 모든 일(차례 = 찍는 차례). 공통 글(GENERAL_BASE)은 그림 있는 단계가 있는 일만(지금 b-cond 첫 단계 하나) — 맨 뒤에 찍는다 */
export const clipTasks = (): GuideTask[] => [...Object.values(GENERAL_BY_MENU).flat(), ...Object.values(BY_MENU).flatMap((m) => m.tasks), ...GENERAL_BASE].filter((t) => t.steps.some((s) => s.clip));
/** 모든 단계의 그림 이름(겹치지 않아야 한다 — 시험이 본다) */
export const allClips = (): string[] => clipTasks().flatMap((t) => t.steps.flatMap((s) => (s.clip ? [s.clip] : [])));
/** 글 속 [ ] 안의 화면 요소 이름들 */
export const uiNames = (text: string): string[] => [...text.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
