// 사용 안내 글(뼈대 11절): 설명 글이 아니라 '하려는 일' 목록. 일 하나 = 단계 3~5개, 단계 하나 = 글 한 줄 + 움직이는 그림(clip) + [그 화면으로 가기](go).
//   전체 사용법 = 처음 쓰는 분이 읽는 한 쪽(위 띠·왼쪽 목록·조건 줄·창·학생 한 명 찾기). 예시는 메뉴마다 한 벌(GENERAL_BY_MENU) —
//   이 계정·작업공간 위 띠에 보이는 메뉴 가운데 맨 앞 메뉴의 한 벌을 보이고, 한 벌도 없으면 어느 메뉴에도 매이지 않은 공통 글(GENERAL_BASE, 그림은 조건 줄 일 둘에만 — 작업공간 A 첫 단계 하나 · 작업공간 B 세 단계).
//   메뉴별 사용법은 그 메뉴를 새로 만들 때 채운다(지금은 모의고사·실전특강·내신·일일보고·학생·홈·관리·입시 네 메뉴). 입시 네 메뉴는 하려는 일 아래에 옛 입시 사용 안내 글을 그대로 둔다(guide.ts).
// 일에 권한(need)이 있으면 그 권한이 있는 분에게만 보인다(guide.ts 가 can() 으로 거름). owner 가 붙은 일은 원장 계정에게만.
// 글 속 [ ] 안의 이름 = 그 단계가 누르는 화면 요소 이름. 누르는 동작(tests/e2e/guide_steps.ts)은 이름을 따로 적지 않고 ui() 로 이 글에서 꺼내 쓴다 —
//   글의 이름을 바꾸면 동작도 같이 바뀌고, 화면에 그 이름이 없으면 시험(guide.spec)이 실패한다. 글에 적었는데 동작이 쓰지 않은 이름도 실패.
// 그림은 손으로 찍지 않는다: guide_steps.ts 가 단계마다(clip 이름) 가상 자료 화면을 실제로 눌러 찍고, 그때 화면 뼈대 지문(clips/prints.json)도 남긴다(npm run guide:clips).
// 이 파일은 글·주소만 둔다(화면 코드를 가져오지 않음 — 시험 쪽도 그대로 읽는다).
import { href, type Route } from "../../shared/core/route";
import { ADM_MENUS } from "./content_adm";
import { condB, stuHistB, stuSheetB, stuTabsB } from "./content_b";
import { classMake, classMove } from "./content_class";
import { DIAG_MENUS } from "./content_diag";
import { mockBack, mockImport } from "./content_mock";

export type Need = { area: string; role: "viewer" | "editor" | "admin" };
export interface GuideStep {
  /** 한 줄 글. [ ] 안 = 누르는 화면 요소 이름('N' 은 수 자리) */
  text: string;
  /** 움직이는 그림 이름(clips/<이름>.webm). 없으면 글만 */
  clip?: string;
  /** [그 화면으로 가기] 주소(지금 주소를 보고 만든다). 없으면 단추를 두지 않는다 */
  go?: (cur: Route) => { menu: string; href: string };
}
/** owner = 원장 계정에게만(관리 메뉴의 일 — 관리 메뉴는 원장 계정만 씀) */
export interface GuideTask { id: string; title: string; steps: GuideStep[]; need?: Need; owner?: true; /** 이 작업공간에서만 보임(화면이 작업공간마다 다른 입시 일) */ ws?: string }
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

/** 전체 사용법 공통 글(어느 메뉴에도 매이지 않음, 그림은 b-cond 첫 단계 하나 — 왼쪽 위 칸과 조건 줄의 자리): 예시 한 벌이 있는 메뉴가 위 띠에 하나도 없을 때 */
export const GENERAL_BASE: GuideTask[] = [
  { id: "b-menu", title: "할 일 고르기 — 위 띠와 왼쪽 목록", steps: [
    { text: "맨 위 띠에서 할 일(메뉴)을 누릅니다. 권한이 있는 메뉴만 보입니다." },
    { text: "왼쪽 목록에서 그 메뉴의 화면을 고릅니다. 켜진 화면 이름이 제목이 됩니다." },
    { text: "왼쪽 목록 맨 위 단추로 목록을 접고 펼칩니다. 접으면 그림만 남습니다." },
  ] },
  condB,
  { id: "b-cond", title: "무엇을 볼지 고르기 — 조건 줄", ws: "weiz", steps: [
    // 공통 글에서 그림이 있는 단계는 이것 하나(총괄 결정): 메뉴 전체 고르기(왼쪽 위 칸)와 화면 조건(조건 줄)의 자리를 실전특강 화면으로 보인다
    { text: "메뉴 전체에 걸리는 고르기(실전특강 [과정]·[학기])는 왼쪽 목록 맨 위 칸에서, 그 화면만의 조건은 제목 아래 조건 줄에서 고릅니다.", clip: "b-cond-1", go: cls("summary") },
    { text: "제목 아래 조건 줄에서 학년도·날짜처럼 볼 것을 고릅니다." },
    { text: "제목 옆의 센터나 조건 줄의 학년을 고르면 그 학생만 보입니다." },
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
      { text: "맨 위 띠에서 할 일(메뉴, 예: [모의고사])을 누릅니다. 권한이 있는 메뉴만 보입니다.", clip: "g-menu-1", go: to("mock") },
      { text: "왼쪽 목록에서 그 메뉴의 화면(예: [종합성적])을 고릅니다. 켜진 화면 이름이 제목이 됩니다.", clip: "g-menu-2", go: mock("total") },
      { text: "왼쪽 목록 맨 위의 [목록 접기]를 누르면 접혀 그림만 남습니다. 접힌 목록 맨 위의 그림 단추를 누르면 다시 펼쳐집니다.", clip: "g-menu-3" },
    ] },
    { id: "g-cond", title: "무엇을 볼지 고르기 — 조건 줄", steps: [
      { text: "제목 아래 조건 줄에서 [시험]·학년도를 고릅니다.", clip: "g-cond-1", go: mock("input") },
      { text: "제목 옆의 [센터]나 조건 줄의 학년을 고르면 그 학생만 보입니다. 석차·평균은 늘 전체 기준입니다.", clip: "g-cond-2", go: mock("total") },
      { text: "고른 조건은 같은 메뉴의 다른 화면(예: [순위별 정리])으로 옮겨도 그대로 이어집니다.", clip: "g-cond-3", go: mock("rank") },
    ] },
    { id: "g-student", title: "학생 한 명 찾기", need: { area: "students", role: "viewer" }, steps: [
      { text: "위 띠의 [학생]을 누릅니다.", clip: "g-stu-1", go: to("students") },
      { text: "조건 줄의 [학생 검색] 칸에 이름(또는 학교)을 씁니다. 연도와 상관없이 전체에서 찾습니다.", clip: "g-stu-2", go: to("students") },
      { text: "줄을 누르면 그 학생 화면이 열립니다. 왼쪽에 같은 명단이 남아 옆 학생으로 바로 갑니다.", clip: "g-stu-3" },
    ] },
    { id: "g-dialog", title: "창 열고 닫기", need: { area: MOCK, role: "editor" }, steps: [
      { text: "[+ 학생 넣기]처럼 창을 여는 단추를 누르면 화면 가운데에 창이 뜹니다. 창이 떠 있는 동안 뒤 화면은 멈춥니다.", clip: "g-dlg-1", go: mock("input") },
      { text: "창 안에서 고르거나 적습니다(예: [이름 검색] 칸에 이름을 쓰고 [검색]).", clip: "g-dlg-2", go: mock("input") },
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
      { text: "0점은 0, 안 본 문항은 빈칸입니다. 만점을 넘으면 저장하지 않고 빨간 칸으로 남습니다.", clip: "m-score-4", go: mock("input") },
    ] },
    { id: "m-undo", title: "잘못 넣은 점수 되돌리기", need: { area: MOCK, role: "editor" }, steps: [
      { text: "머리 오른쪽 [바뀐 내역]을 누릅니다.", clip: "m-undo-1", go: mock("input") },
      { text: "옆 창에서 누가 언제 어느 칸을 바꿨는지 봅니다.", clip: "m-undo-2", go: mock("input") },
      { text: "되돌릴 줄의 [되돌리기]를 누르고 확인합니다.", clip: "m-undo-3", go: mock("input") },
    ] },
    ...mockBack(mock),
    { id: "m-view", title: "종합성적·석차 보기", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [종합성적]을 누르면 학생마다 영역 점수와 석차·상위 %가 나옵니다. 석차·상위 %는 늘 전체 센터 기준입니다.", clip: "m-view-1", go: mock("total") },
      { text: "[전체 접기]를 누르면 영역 칸이 접혀 합계만 보입니다. [전체 펼치기]로 다시 펼칩니다.", clip: "m-view-2", go: mock("total") },
      { text: "[순위별 정리]에서 [석차 매길 점수](수학·과학·총점·환산 총점)를 고르면 그 차례로 줄을 세웁니다.", clip: "m-view-3", go: mock("rank") },
      { text: "두 화면 모두 [엑셀로 내보내기]로 표를 엑셀 파일로 받습니다.", clip: "m-view-4", go: mock("rank") },
    ] },
    { id: "m-report", title: "성적표 보기·인쇄", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [성적표]를 누릅니다. 성적표에 넣을 평균은 '성적표 평균' 줄에서 고르고, [기본값]을 켜 두면 학년 인원에 맞춰 저절로 고릅니다.", clip: "m-rep-1", go: mock("report") },
      { text: "학생 줄의 [보기]를 누르면 성적표가 인쇄되는 모양 그대로 큰 창에 뜹니다. [다음 학생 ▶]으로 다음 학생을 봅니다. 표의 칸 머리를 누르면 그 칸 차례로 놓이고, 창에서 넘기는 차례도 같아집니다.", clip: "m-rep-2", go: mock("report") },
      { text: "창 머리의 [인쇄]·[PDF로 저장]으로 인쇄하거나 파일로 받습니다. [닫기]나 Esc 로 닫으면 목록의 그 줄로 돌아옵니다.", clip: "m-rep-3", go: mock("report") },
      { text: "여러 명은 줄 앞 칸을 고르고 [고른 학생 인쇄]를 누릅니다. [모두 PDF로 받기]는 목록 전체를 한 번에 받습니다. 시험을 보지 않은 학생도 목록과 일괄 파일에 '미응시'로 들어갑니다 — 빼려면 볼 학생만 골라 인쇄합니다.", clip: "m-rep-4", go: mock("report") },
    ] },
    { id: "m-trend", title: "학생 성적 추이 보기", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [성적 추이]를 누르고 [학생] 칸에서 학생을 고르면 차수마다 점수·석차·상위 %가 나옵니다.", clip: "m-trend-1", go: mock("trend") },
      { text: "[다음 학생]·[앞 학생]으로 옆 학생으로 갑니다.", clip: "m-trend-2", go: mock("trend") },
      { text: "조건 줄의 [학년도]·학년이나 제목 옆의 센터를 바꾸면 그 범위의 학생과 차수만 남습니다.", clip: "m-trend-3", go: mock("trend") },
    ] },
    { id: "m-set", title: "시험 설정 고치기", need: { area: MOCK, role: "editor" }, steps: [
      { text: "왼쪽 목록 맨 아래 [모의고사 설정]을 누르면 지금 고른 시험의 설정이 열립니다.", clip: "m-set-1", go: mock("settings") },
      { text: "[시행일]·환산 비율 같은 칸을 고치고 다른 칸으로 옮기면 그 칸만 바로 저장됩니다.", clip: "m-set-2", go: mock("settings") },
      { text: "[+ 문항]으로 문항 줄을 추가하고 영역·배점을 씁니다. 배점을 줄여 이미 넣은 점수가 넘치면 '배점보다 큰 점수' 창이 뜹니다. '만점으로 맞추고 저장'을 누르면 넘친 학생의 점수가 만점으로 바뀌니, 바꾸지 않으려면 '취소'를 누릅니다.", clip: "m-set-3", go: mock("settings") },
      { text: "새 시험은 [시험 목록]의 [+ 새 시험 만들기]로 만듭니다.", clip: "m-set-4", go: mock("manage") },
    ] },
    ...mockImport(mock),
  ] },
  class: { name: "실전특강", tasks: [
    { id: "c-pick", title: "과정·학기 고르기", need: { area: CLASS, role: "viewer" }, steps: [
      { text: "위 띠의 [실전특강]을 누르면 왼쪽 목록 맨 위 칸에 과정·학기가 있습니다.", clip: "c-pick-1", go: to("class") },
      { text: "[과정] 칸에서 과정을 고르면 그 과정의 기본 학기로 바뀝니다. 학기가 아직 없는 과정은 이름 뒤에 '(학기 없음)'이 붙습니다.", clip: "c-pick-2", go: cls("summary") },
      { text: "[학기] 칸에서 학기를 고릅니다. 다른 화면(예: [학생·반편성])으로 옮겨도, 주소를 저장해 다시 열어도 고른 학기가 그대로입니다.", clip: "c-pick-3", go: cls("roster") },
      { text: "왼쪽 목록 맨 위의 [목록 접기]를 누르거나 창이 좁아 왼쪽이 접히면, 같은 칸이 제목 아래 조건 줄 맨 앞에 나옵니다. 접힌 목록 맨 위의 그림 단추를 누르면 다시 펼쳐집니다.", clip: "c-pick-4", go: cls("roster") },
    ] },
    { id: "c-input", title: "주간 기록 넣기", need: { area: WEEKLY, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [주간 기록]을 누릅니다. 이번 주에 수업이 있으면 이번 주가, 없으면 기록을 넣은 가장 최근 주가 열립니다(선생님으로 이어진 계정은 맡은 반·과목). 이 과정에서 맡은 칸이 한 번도 없었으면 모든 반을 고칠 수 있고, 다른 학기에만 있으면 이 학기 기록은 고칠 수 없습니다(실전특강 관리 선생님께 요청).", clip: "c-input-1", go: cls("week") },
      { text: "조건 줄의 [주] 칸으로 주를, [반] 칸으로 반을 고릅니다. [과목] 칸에는 그 반의 과목과 담당 선생님이 나옵니다. 한 주에 그 과목 수업이 둘 이상이면 '회차' 칸이 하나 더 나옵니다.", clip: "c-input-2", go: cls("week") },
      { text: "출결·과제는 고르고, 횟수 칸은 쓰고 Enter 로 아래 칸에 갑니다. 흐린 글(출석·0·B)은 넣지 않은 칸의 기본값이라 다른 학생만 고치면 됩니다. 결석한 학생의 과제는 D 로 셉니다. 칸을 바꾸면 그 칸만 바로 저장됩니다(머리 오른쪽 '저장됨').", clip: "c-input-3", go: cls("week") },
      { text: "엑셀 표는 머리의 [엑셀에서 붙여넣기]로 한 번에 넣습니다.", clip: "c-input-4", go: cls("week") },
    ] },
    { id: "c-dash", title: "평가 기록 대시보드 › 반별 성적에서 학생 보기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [평가 기록 대시보드]를 누르면 [반별 성적]이 열립니다. 조건 줄의 [반] 칸으로 반을 고릅니다. 맨 앞의 '전체'를 고르면 모든 반 학생이 한 표에 나옵니다.", clip: "c-dash-1", go: cls("dash") },
      { text: "'반별 성적' 표의 머리(예: [석차])를 누르면 그 순서로 정렬됩니다. 한 번 더 누르면 거꾸로입니다.", clip: "c-dash-2", go: cls("dash") },
      { text: "'성적 자세히' 칸의 [자세히]를 누르면 '학생 상세' 옆 창에 그 학생의 강점·보완과 그래프가 나옵니다. 옆 창의 [다음 학생]으로 표 차례대로 넘겨 봅니다(앞 학생 단추도 있습니다).", clip: "c-dash-3", go: cls("dash") },
    ] },
    { id: "c-time", title: "시간표 만들기", need: { area: CLASS, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [시간표]를 누릅니다. 요일별 시간표가 비어 있으면 [여러 주 수업 한꺼번에 만들기]가 잠겨 있고 표 자리 맨 위에 까닭이 적힙니다.", clip: "c-time-1", go: cls("summary") },
      { text: "[+ 시간대 추가]를 누르고 창에서 [요일]·[시작]·[끝]을 정한 뒤 [저장]을 누릅니다.", clip: "c-time-2", go: cls("summary") },
      { text: "[여러 주 수업 한꺼번에 만들기]를 누르고 요일마다 날짜를 고른 뒤 [복사해 만들기]를 누르면 [날짜별 수업]에 회차가 생깁니다.", clip: "c-time-3", go: cls("summary") },
      { text: "[수업 현황]에서 다음 수업·지난 수업·반을 한눈에 봅니다.", clip: "c-time-4", go: cls("overview") },
    ] },
    { id: "c-plan", title: "진도 적기", need: { area: CLASS, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [진도·계획]을 누르면 [진도]가 열립니다. 조건 줄에서 [과목별 보기]·[반별 보기]로 표 모양을 고릅니다.", clip: "c-plan-1", go: cls("math") },
      { text: "[+ 주차 추가]를 누르고 [주차 이름]을 쓴 뒤 [저장]을 누릅니다. 비우면 'N주차'가 됩니다.", clip: "c-plan-2", go: cls("math") },
      { text: "표 칸에 진도를 쓰고 다른 곳을 누르면 그 칸만 저장됩니다. 맨 왼쪽 주차 이름을 누르면 이름을 바꾸거나 삭제합니다.", clip: "c-plan-3", go: cls("math") },
    ] },
    { id: "c-roster", title: "수강생 넣기·반 정하기", need: { area: CLASS, role: "editor" }, steps: [
      { text: "왼쪽 목록의 [학생·반편성]을 누르면 이 과정의 수강생과 반·반편성 점수가 나옵니다.", clip: "c-ros-1", go: cls("roster") },
      { text: "[+ 학생 넣기]를 누르고 [학생 검색] 칸에 이름을 써서 [검색]을 누릅니다.", clip: "c-ros-2", go: cls("roster") },
      { text: "넣을 학생을 골라 [넣기]를 누릅니다.", clip: "c-ros-3", go: cls("roster") },
      { text: "아직 반이 없는 학생은 줄의 반 칸(수학 반과 과학 반을 따로 두는 과정은 '수학 반'·'과학 반' 칸)에서 반을 고르면 바로 저장됩니다. 반에 처음 드는 학생이고 이 학기에 지난 수업이 있으면 들어온 날을 묻는 창이 열립니다. 이미 반이 있는 학생은 옮긴 날과 까닭을 묻는 창이 열립니다('반 옮기기 · 휴회 · 복귀' 안내). 그만둔 학생은 줄 끝 '그만둠'을 누르고 그만둔 날을 고릅니다. 그 전 날의 기록과 평가에는 그대로 남습니다.", clip: "c-ros-4", go: cls("roster") },
    ] },
    ...classMove(cls),
    { id: "c-status", title: "입력이 빠진 곳 찾기", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "[주간 기록]에서 조건 줄 맨 앞의 [안 쓴 곳 보기]를 누르면 주차 × 반·과목 표에 '넣은 학생 / 그 주 학생' 수가 나옵니다. 이번 주 줄은 색으로 표시됩니다. 선생님으로 이어진 계정은 '누구 수업' 칸에서 내 수업만 볼 수 있습니다.", clip: "c-stat-1", go: cls("week") },
      { text: "수를 누르면 그 주 · 그 반 · 그 과목의 [한 주씩 쓰기] 표로 갑니다.", clip: "c-stat-2", go: cls("week") },
      { text: "[한 항목씩 쓰기]를 누르면 한 항목(예: 출결)을 학생 × 주차 표로 학기 전체에 걸쳐 봅니다.", clip: "c-stat-3", go: cls("week") },
    ] },
    // 실전특강 성적표 화면은 없어졌다(주소 mock → 모의고사, class/view.ts) — 같은 일을 하는 모의고사 화면으로 안내한다
    { id: "c-sheet", title: "모의고사 점수·석차와 성적표 보기", need: { area: MOCK, role: "viewer" }, steps: [
      { text: "실전특강의 시험 점수는 모의고사에 있습니다. 위 띠의 [모의고사]를 누르고 왼쪽 목록의 [종합성적]을 누릅니다.", clip: "c-sht-1", go: mock("total") },
      { text: "조건 줄에서 [시험]과 반을 고르면 그 반 학생의 영역별 점수·환산 총점·석차가 나옵니다. 석차는 늘 시험 전체 기준입니다.", clip: "c-sht-2", go: mock("total") },
      { text: "왼쪽 목록의 [성적표]에서 학생 줄의 [보기]를 누르면 인쇄되는 모양 그대로 큰 창이 뜹니다. 창에서 [인쇄]합니다.", clip: "c-sht-3", go: mock("report") },
    ] },
    { id: "c-report", title: "학생 리포트 보기·인쇄", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [학생 리포트]를 누르면 만든 리포트 목록이 나옵니다. 볼 리포트를 누르고 반을 고릅니다. 새로 만들 때는 [리포트 만들기]로 기간과 모의고사, 누구 것을 만들지 고릅니다(입력 권한).", clip: "c-rep-1", go: cls("report") },
      { text: "그 학생 줄의 [리포트 보기]를 누르면 리포트가 큰 창으로 열립니다. [다음 학생 ▶]으로 다음 학생을 봅니다.", clip: "c-rep-2", go: cls("report") },
      { text: "창 머리의 [인쇄]·[PDF로 저장]으로 인쇄하거나 파일로 받습니다. [닫기]나 Esc 로 닫으면 목록으로 돌아옵니다.", clip: "c-rep-3", go: cls("report") },
      { text: "총평과 실행 계획 3줄은 줄의 [총평·계획 쓰기]로 옆 창을 열어 씁니다. 칸을 떠나면 바로 저장됩니다(입력 권한).", clip: "c-rep-4", go: cls("report") },
      { text: "여러 명은 줄 앞 칸을 고르고 [고른 학생 인쇄], 반 전체는 [반 전체 인쇄]를 누릅니다. 반이 둘 이상인 리포트는 '리포트 전체 인쇄'로 모든 반을 한 번에 인쇄합니다.", clip: "c-rep-5", go: cls("report") },
    ] },
    ...classMake(cls),
    { id: "c-focus", title: "관리 대상 보기(하위 학생 · 경보)", need: { area: WEEKLY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [평가 기록 대시보드]를 누르고 조건 줄 맨 앞의 [관리 대상]을 누르면 반마다 총점이나 과목 점수가 낮은 학생과 경보가 한 표에 나옵니다.", clip: "c-foc-1", go: cls("care") },
      { text: "조치를 했으면 그 줄의 [조치 기록 쓰기]를 누릅니다(입력 권한).", clip: "c-foc-2", go: cls("care") },
      { text: "창에서 [내용]을 쓰고 [저장]을 누르면 '최근 조치 기록' 칸에 나옵니다.", clip: "c-foc-3", go: cls("care") },
      { text: "점수와 경보는 화면을 열 때마다 학기 처음부터 오늘까지의 기록으로 셈합니다. 조건 줄의 [모아 보기] 칸에서 반별·선생님별을, [상태] 칸에서 처리할 것·조치함·전체를 고릅니다.", clip: "c-foc-4", go: cls("care") },
    ] },
    { id: "c-set", title: "과정·반과 평가 기준 정하기", need: { area: CLASS, role: "admin" }, steps: [
      { text: "왼쪽 목록 맨 아래 [실전특강 설정]을 누르면 [과정·반]이 열립니다. 이 화면 맨 아래의 '바로가기 주소' 칸에 구글 채팅·자료 공유 주소를 넣으면 왼쪽 목록에 새 창으로 여는 줄이 생깁니다.", clip: "c-set-1", go: cls("setup") },
      { text: "표마다 단추가 있습니다. 반은 [+ 반 추가]를 누르고 창에서 이름을 써서 [저장]합니다. 과정·학기·과목도 같습니다.", clip: "c-set-2", go: cls("setup") },
      { text: "[평가·경보 기준]에서 가중치·경보·감점 칸을 고치고 [저장]을 누릅니다. 고친 것을 버리려면 [고친 것 버리기]를 누릅니다.", clip: "c-set-3", go: cls("rules") },
      { text: "학기마다 비율이 다르면 [기준을 쓸 곳]에서 그 학기를 고른 뒤 고치고 [저장]합니다. [과정 공통으로 되돌리기]를 누르면 다시 과정 공통 기준을 씁니다.", clip: "c-set-4", go: cls("rules") },
    ] },
  ] },
  // 내신: 옛 내신 사이트에는 사용법 글이 없었다(53번 D-15). 화면 안 [사용법 안내](naesin/help.ts · analysis/help.ts)는 W-HUB 가 새로 쓴 글이라 그대로 둔다.
  //   작업공간 B 는 조건 줄에 센터 칸이 없을 뿐 화면 이름이 같다 — 글에 센터 칸을 누르는 단계를 두지 않는다
  naesin: { name: "내신", tasks: [
    { id: "n-input", title: "성적 입력", need: { area: NAESIN, role: "editor" }, steps: [
      { text: "위 띠의 [내신]을 누르면 [성적 입력] 화면이 열리고, 성적이 들어 있는 가장 최근 시험이 먼저 골라져 있습니다.", clip: "n-input-1", go: to("naesin") },
      { text: "조건 줄에서 [학년도]·[과목]·[시험]을 고릅니다.", clip: "n-input-2", go: nsn("input") },
      { text: "머리 오른쪽 [+ 줄 추가]에서 [1줄]을 고르면 앞 줄의 학교·학년이 채워진 새 줄이 생깁니다. [새 줄 이름]에 이름을 쓰고 명부 학생을 고르면 그 줄이 저장됩니다.", clip: "n-input-3", go: nsn("input") },
      { text: "그 줄의 점수 칸에 점수를 쓰고 칸을 떠나면 그 칸만 바로 저장됩니다(머리 오른쪽 '저장됨'). 위 숫자(응시·평균·만점·90점 이상)도 바로 바뀝니다.", clip: "n-input-4", go: nsn("input") },
    ] },
    { id: "n-paper", title: "문항 입력", need: { area: PAPER, role: "editor" }, steps: [
      { text: "왼쪽 목록 '기출 분석' 묶음의 [문항 입력]을 누릅니다. 조건 줄은 성적 화면에서 고른 값을 그대로 씁니다.", clip: "n-paper-1", go: nsn("qinput") },
      { text: "조건 줄에서 [학교]·[학년]·[시험]을 고르면 그 시험의 문항 표가 열립니다.", clip: "n-paper-2", go: nsn("qinput") },
      { text: "표 아래 [+ 1문항]으로 줄을 추가하고 번호·형태·세부 내용 같은 칸을 씁니다. 칸을 벗어나면 바로 저장됩니다(번호만 있는 줄은 저장되지 않음).", clip: "n-paper-3", go: nsn("qinput") },
      { text: "아래 [문항 분석 총평]에 총평을 씁니다. 다 쓰면 [문항 리포트]에서 요약·난이도 분포·문항 표를 봅니다.", clip: "n-paper-4", go: nsn("qreport") },
    ] },
    { id: "n-honor", title: "우수자 명단", need: { area: NAESIN, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [우수자 명단]을 누릅니다. 학교·학년과 상관없이 고른 시험의 센터 전체가 대상이고, 이름은 가려져 나옵니다(예: 김O현). 관리 권한은 '이름 다 보기'로 실제 이름을 볼 수 있고, 홈페이지에는 늘 가려서 나갑니다. 기준에 드는 학생이 없거나 응시가 적은 시험이면 다른 시험이 열리고 까닭이 한 줄 나옵니다.", clip: "n-honor-1", go: nsn("honor") },
      { text: "[기준 점수]에 점수를 쓰거나 [만점만]을 누릅니다. 켜진 [만점만]을 다시 누르면 90점 이상으로 돌아갑니다.", clip: "n-honor-2", go: nsn("honor") },
      { text: "기준 점수 옆에서 뺄 묶음(중1·중2·중3·고등학교)을 끕니다. '학교별' 표의 줄을 누르면 명단이 그 학교만으로 좁혀집니다.", clip: "n-honor-3", go: nsn("honor") },
    ] },
    { id: "n-trend", title: "학교별·학생별 점수 변화 보기", need: { area: NAESIN, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [학교별 점수 변화]를 누르면 모든 학년도의 시험이 이어진 평균 그래프가 나옵니다. 학교를 고르지 않으면 기록이 많은 학교 8곳과 센터 전체(점선)입니다. 시험 회차가 셋보다 적으면 그래프 없이 시험별 표만 나옵니다.", clip: "n-trend-1", go: nsn("school") },
      { text: "조건 줄의 [학교]를 고르면 그 학교만 봅니다.", clip: "n-trend-2", go: nsn("school") },
      { text: "[학생별 점수 변화]에서 [학생] 칸으로 학생을 고르면 그 학생의 점수와 같은 학교·학년 평균이 나옵니다.", clip: "n-trend-3", go: nsn("student") },
      { text: "[앞 학생]·[다음 학생] 단추로 옆 학생으로 갑니다.", clip: "n-trend-4", go: nsn("student") },
    ] },
    { id: "n-stats", title: "성적 통계 보기", need: { area: NAESIN, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [성적 통계]를 누르면 고른 시험의 응시·평균·만점·90점 이상과 점수대별 학생 수가 나옵니다. 아직 응시가 적은 시험이면 응시가 많은 시험이 대신 열리고 까닭이 한 줄 나옵니다.", clip: "n-stat-1", go: nsn("stats") },
      { text: "조건 줄의 [학교]와 [학년](예: 2학년)으로 좁힙니다. 아래 '학교·학년별' 표도 같이 바뀝니다.", clip: "n-stat-2", go: nsn("stats") },
      { text: "시험 단추(예: [1학기 중간])를 누르면 그 시험의 통계로 바뀝니다.", clip: "n-stat-3", go: nsn("stats") },
    ] },
    { id: "n-qstats", title: "출제 통계·기출 시험 목록 보기", need: { area: PAPER, role: "viewer" }, steps: [
      { text: "왼쪽 목록 '기출 분석' 묶음의 [출제 통계]를 누르면 고른 범위의 형태·단원·난이도·유형 비율이 나옵니다.", clip: "n-qst-1", go: nsn("qstats") },
      { text: "조건 줄의 [학년](예: 2학년)으로 범위를 좁힙니다. [보기·인쇄]·[이미지로 저장]으로 내보냅니다.", clip: "n-qst-2", go: nsn("qstats") },
      { text: "[기출 시험 목록]에는 문항을 넣은 시험이 줄로 나옵니다. [범위]로 넓히거나 좁히고, 줄 끝의 [문항 입력]을 누르면 그 시험의 문항 입력으로 갑니다.", clip: "n-qst-3", go: nsn("qlist") },
    ] },
    { id: "n-set", title: "과목·선택 목록 정하기", need: { area: PAPER, role: "admin" }, steps: [
      { text: "왼쪽 목록 맨 아래 [내신 설정]을 누릅니다.", clip: "n-set-1", go: nsn("qsettings") },
      { text: "[새 과목 이름]을 쓰고 [+ 과목 추가]를 누르면 과목이 생깁니다. 사용을 끄면 조건 줄에서 빠집니다.", clip: "n-set-2", go: nsn("qsettings") },
      { text: "'선택 목록'에서 [종류]를 고르고 [선택 목록] 칸에 한 줄에 하나씩 씁니다. 칸을 벗어나면 저장되고, 문항 입력의 고르기 칸에 나옵니다.", clip: "n-set-3", go: nsn("qsettings") },
    ] },
    // 시험지 사진·PDF 올려 분석(항목 150): 내신 일의 맨 뒤 — 확정하면 시험 문항이 바뀌므로 앞 일의 그림(문항 입력·출제 통계)이 바뀌지 않게
    { id: "n-ai", title: "시험지 사진·PDF 올려 분석 — 문항 표 채우기", need: { area: PAPER, role: "editor" }, steps: [
      { text: "[문항 입력]에서 [시험지 사진·PDF 올려 분석]을 누르면 창이 뜹니다. 조건 줄 값이 미리 들어 있으니 [학교]·[학년]·[학기]·[시험]·[과목]을 시험지와 맞게 고르고(지난 학년도 시험이면 학년도도), 할 일은 [분석까지(문항 분석·총평)]를 고릅니다.", clip: "n-ai-1", go: nsn("qinput") },
      { text: "[시험지 그림 고르기]로 JPG·PNG(쪽 순서대로)나 스캔 PDF 를 고릅니다. PDF 는 쪽마다 작은 그림으로 바뀌고, 그림 아래 '위로'·'아래로'로 차례를, ↻ 로 방향을 고치고 '빼기'로 뺍니다. [다음]을 누르고 정보가 맞으면 [맞습니다, 올리기]를 누릅니다.", clip: "n-ai-2", go: nsn("qinput") },
      { text: "같은 시험이 이미 있으면 경고 창이 뜹니다. 새로 분석하려면 [그래도 새로 분석]을 누릅니다. AI 가 누운 쪽을 찾으면 '쪽 방향 확인'에서 멈춥니다 — 그림이 바로 서 보이는지 보고 [이 방향으로 읽기]를 누릅니다.", clip: "n-ai-3", go: nsn("qinput") },
      { text: "시험지에 적힌 정보가 고른 값과 다르면 한 번 더 묻습니다 — 시험지가 맞으면 [시험지 정보로 바꾸기]를 누릅니다. 분석이 끝나면 검수 표가 열립니다. 경고가 붙은 칸(선택 목록에 없는 값)은 목록에서 다시 고릅니다. 아직 저장된 것은 없습니다 — 다음 '확정하기 전에 확인하기'로 이어집니다.", clip: "n-ai-4", go: nsn("qinput") },
    ] },
    { id: "n-ai-ok", title: "AI 분석을 확정하기 전에 확인하기", need: { area: PAPER, role: "editor" }, steps: [
      { text: "검수 표에 '확정 전에 확인할 것'이 나옵니다. AI 가 자주 틀리는 곳을 문항 번호와 함께 알려 줍니다 — 빠진 밑줄('옳지 않은 것은'), 빠지거나 잘못 읽은 선지, ㉠·(가) 같은 기호의 차례, 그림 자리.", clip: "n-ai-ok-1", go: nsn("qinput") },
      { text: "[원문 보기·고치기]를 누르면 쪽 그림 옆에 AI 가 읽은 글이 나옵니다. 알려 준 문항을 시험지와 견주어 틀린 글을 고칩니다. 원문을 고쳤으면 [분석 다시]를 눌러야 분석에 들어갑니다.", clip: "n-ai-ok-2", go: nsn("qinput") },
      { text: "확인한 것은 앞 칸을 누릅니다. 모두 누르면 [확정 저장]이 켜집니다. 켜지지 않으면 표에 빨간 칸(선택 목록에 없는 값)이 남았거나 AI 가 아직 다시 분석하는 중입니다. 확정하면 아래 문항 입력 표에 들어가고, 총평은 확정한 문항으로 AI 가 써서 총평 칸에 넣습니다.", clip: "n-ai-ok-3", go: nsn("qinput") },
    ] },
    { id: "n-ai-hx", title: "시험지를 한글 파일로만 바꾸기", need: { area: PAPER, role: "editor" }, steps: [
      { text: "[시험지 사진·PDF 올려 분석] 창에서 할 일을 [한글 변환만(글자 읽기까지)]으로 고르고 [시험지 그림 고르기]로 시험지를 고릅니다. 저장된 시험은 바꾸지 않고, AI 분석 대상 과목이 아니어도 됩니다.", clip: "n-ai-hx-1", go: nsn("qinput") },
      { text: "[다음] → [맞습니다, 올리기]를 누릅니다. 쪽 방향을 본 뒤 [이 방향으로 읽기]를 누르면 글자 읽기까지 하고 멈춥니다.", clip: "n-ai-hx-2", go: nsn("qinput") },
      { text: "'한글 변환' 카드에서 [원문 보기·고치기]로 원문을 확인하고 [한글 내려받기]를 누릅니다. 나중에 [분석·총평 이어 하기]로 같은 원문을 분석할 수 있습니다.", clip: "n-ai-hx-3", go: nsn("qinput") },
    ] },
  ] },
  // 일일보고(작업공간 B): 옛 운영 시트에는 사용법 글이 없었다(유형마다 붙은 짧은 안내는 사람 이름이 들어 있어 DB 설정에 둠). 화면 안에 있던 [사용법 안내] 글은 위 띠 사용 안내의 '이 메뉴 사용법'으로 옮김(daily/help.ts) — W-HUB 글
  daily: { name: "일일보고", tasks: [
    { id: "d-day", title: "오늘 보고 적기", need: { area: DAILY, role: "editor" }, steps: [
      { text: "위 띠의 [일일보고]를 누르면 오늘 날짜의 [일별 보고]가 열립니다. 위 '당일 학생수' 표는 저장한 줄로 바로 다시 셉니다.", clip: "d-day-1", go: to("daily") },
      { text: "화면 위쪽의 [+ 그날 줄]을 누르고 구분(신규·재등록·퇴원·휴원·진단·가등록)과 유형(정규·특강·별도)을 고릅니다.", clip: "d-day-2", go: day("day") },
      { text: "학생 칸에 이름을 쓰면 그 줄이 저장됩니다. 이어서 금액(수강료)·기록을 쓰고 칸을 떠나면 그 칸만 바로 저장됩니다(머리 오른쪽 '저장됨').", clip: "d-day-3", go: day("day") },
      { text: "엑셀 표는 머리의 [엑셀에서 붙여넣기]로 한 번에 넣습니다. 한 줄이라도 틀리면 아무것도 넣지 않고 틀린 곳을 알려 줍니다.", clip: "d-day-4", go: day("day") },
    ] },
    { id: "d-both", title: "여러 분이 같은 날을 함께 적기", need: { area: DAILY, role: "editor" }, steps: [
      { text: "같은 날, 같은 줄을 여러 분이 함께 적어도 됩니다. 서로 다른 칸을 고쳤으면(예: 다른 분은 금액, 나는 기록) 묻지 않고 둘 다 저장되고, 내 칸이 저장될 때 다른 분이 고친 칸도 새 값으로 바뀝니다.", clip: "d-both-1", go: day("day") },
      { text: "같은 칸을 다른 분이 먼저 고쳤으면 저장하지 않고 창이 뜹니다. '다른 분이 넣은 값'과 '내가 넣은 값'을 나란히 보여 줍니다.", clip: "d-both-2", go: day("day") },
      { text: "내 값이 맞으면 [내 값으로 바꾸기], 다른 분 값이 맞으면 [그대로 두기]를 누릅니다. 구분·유형·금액처럼 함께 정해지는 칸은 서로 다른 칸이어도 창이 뜰 수 있습니다.", clip: "d-both-3", go: day("day") },
    ] },
    { id: "d-view", title: "주별·월별 보고 보기", need: { area: DAILY, role: "viewer" }, steps: [
      { text: "왼쪽 목록의 [주별 보고]를 누르면 고른 날이 든 주(월~일)의 보고가 나옵니다.", clip: "d-view-1", go: day("week") },
      { text: "조건 줄의 [지난주]·[다음 주]로 한 주씩 옮기고, [날짜] 칸으로 날을 바로 고릅니다.", clip: "d-view-2", go: day("week") },
      { text: "[월별 보고]는 그 날이 든 달을 봅니다. 머리의 [엑셀로 내보내기]·[이미지로 저장]으로 내보냅니다.", clip: "d-view-3", go: day("month") },
    ] },
    { id: "d-close", title: "달 마감하기", need: { area: DAILY, role: "admin" }, steps: [
      { text: "[월별 보고]에서 조건 줄의 [지난달]·[다음 달]로 마감할 달을 고릅니다.", clip: "d-close-1", go: day("month") },
      { text: "머리의 [이 달 마감]을 누르고 창에서 [마감]을 누릅니다. 아직 끝나지 않은 달이면 창의 확인 칸을 먼저 눌러야 '마감'이 켜집니다. 마감한 달은 줄·비용·기준값을 넣거나 고칠 수 없습니다.", clip: "d-close-2", go: day("month") },
      { text: "고쳐야 할 때는 머리의 [마감 풀기]를 누르고 창에서 한 번 더 [마감 풀기]를 누릅니다.", clip: "d-close-3", go: day("month") },
    ] },
    { id: "d-set", title: "학생수 기준값·입력 도움 정하기", need: { area: DAILY, role: "admin" }, steps: [
      { text: "왼쪽 목록의 [일일보고 설정]을 누릅니다. 맨 위 '학생수 기준값' 표의 첫 줄이 시작 기준값입니다.", clip: "d-set-1", go: day("settings") },
      { text: "실제 학생수가 다르면 머리의 [+ 학생수 보정]을 누르고 날짜와 정규·특강·별도 학생수를 씁니다. 창에 그 날 지금 센 학생수가 나옵니다.", clip: "d-set-2", go: day("settings") },
      { text: "[넣기]를 누르면 표에 '학생수 보정' 줄이 생기고 그 날부터 새 기준이 됩니다. 마감한 달에는 넣을 수 없습니다.", clip: "d-set-3", go: day("settings") },
      { text: "'일별 보고 입력 도움'의 [진단비 기본 금액]을 고치고 칸을 벗어나면 저장됩니다. 일별 보고에서 '진단'을 고르면 이 금액이 미리 들어갑니다.", clip: "d-set-4", go: day("settings") },
      { text: "비용 구분은 [+ 구분 추가]로 줄을 추가해 이름을 쓰면 저장됩니다. 올리기 칸 '위로' · 내리기 칸 '아래로'로 차례를 바꾸고, 맨 위 구분이 새 비용 줄에 먼저 들어갑니다.", clip: "d-set-5", go: day("settings") },
    ] },
  ] },
  // 홈(항목 117 ②): 할 일 카드·줄에서 그 일로 가기 + 보기 권한뿐인 분의 '현황(보기만)'. 카드·할 일은 서버가 권한으로 골라 준다
  home: { name: "홈", tasks: [
    { id: "h-todo", title: "할 일 카드에서 바로 일하러 가기", steps: [
      { text: "위 띠의 [홈]을 누르면 맨 위 숫자 판(내신 점수 입력·기록 학생 등)과 그 아래 '지금 바로 할 일'이 나옵니다. 점수 안 넣은 학생이 있으면 '내신 점수 입력'을 눌러 그 줄만 모아 봅니다. 내 권한으로 할 수 있는 일만 보입니다.", clip: "h-todo-1", go: to("home") },
      { text: "'지금 바로 할 일' 묶음의 줄을 누르면 그 학생 · 그 일을 하는 화면으로 바로 갑니다.", clip: "h-todo-2", go: to("home") },
      { text: "묶음 머리의 수는 그 묶음의 전체 건수입니다. 줄이 많으면 묶음 아래 '모두 보기'로 그 묶음 전체 화면에 갑니다. 'AI가 못 끝낸 일'은 '더 보기'를 누르면 그 자리에서 펼쳐집니다.", clip: "h-todo-3", go: to("home") },
      { text: "오른쪽 '이어서 하기'에는 최근 30일 동안 내가 고친 것이 나옵니다. 누르면 그 화면에서 이어 합니다.", clip: "h-todo-4", go: to("home") },
    ] },
    { id: "h-view", title: "보기만 할 수 있는 일 — 다른 분이 할 일", steps: [
      { text: "열람 권한만 있는 일은 '지금 바로 할 일'이 아니라 그 아래 '다른 분이 할 일(보기만)'에 나옵니다. 숫자·줄은 같고, 고치지는 못합니다.", clip: "h-view-1", go: to("home") },
      { text: "그 줄(줄 끝 [가기])을 누르면 그 화면이 보기로 열립니다. 입력 칸·저장 단추는 없습니다.", clip: "h-view-2", go: to("home") },
      { text: "내 권한은 오른쪽 위의 내 이름(이름이 없으면 이메일)을 누르면 '내 권한'에 나옵니다. 더 필요하면 관리자에게 요청합니다.", clip: "h-view-3", go: to("home") },
    ] },
  ] },
  // 관리(항목 117 ②): 원장 계정만 보이는 메뉴라 일마다 owner(원장 계정에게만 — guide.ts). 되돌리기는 관리 변경 기록에 없고 메뉴마다 [바뀐 내역]에 있다
  admin: { name: "관리", tasks: [
    { id: "a-users", title: "계정 승인하고 권한 주기", owner: true, steps: [
      { text: "위 띠 오른쪽 [관리]를 누르면 [계정·권한]이 열립니다. 처음 로그인한 선생님은 '승인 대기'로 들어옵니다.", clip: "a-user-1", go: to("admin", "users") },
      { text: "승인 대기 줄의 [고치기]를 누르면 '계정 고치기' 창이 뜹니다. [상태]를 '승인'으로 둡니다.", clip: "a-user-2", go: to("admin", "users") },
      { text: "작업공간마다 메뉴 줄(학생·모의고사·내신·실전특강…)에서 권한(없음·[열람]·입력·관리)을 누릅니다. 센터를 쓰는 메뉴는 [전체 센터] 또는 센터를 골라 그 센터 학생만 보게 합니다. 한 사람이 여러 메뉴를 가질 수 있습니다.", clip: "a-user-3", go: to("admin", "users") },
      { text: "[승인하고 저장]을 누르면 목록에 상태와 권한이 나옵니다. 바뀐 권한은 바로 적용되고, 그 선생님 화면의 메뉴도 창으로 돌아오면 따라 바뀝니다.", clip: "a-user-4", go: to("admin", "users") },
    ] },
    { id: "a-org", title: "센터·학교·선생님 넣고 고치기", owner: true, steps: [
      { text: "관리의 왼쪽 목록에서 [센터·학교·선생님]을 누릅니다. 지금 작업공간의 센터·학교·선생님이 세 칸에 나옵니다.", clip: "a-org-1", go: to("admin", "org") },
      { text: "새로 넣을 때는 그 칸 머리의 추가 단추를 누릅니다. 선생님은 [+ 선생님 추가]를 누르고 이름을 쓰고 [소속 센터]·과목을 고르거나 적습니다.", clip: "a-org-2", go: to("admin", "org") },
      { text: "[저장]을 누르면 그 칸에 바로 나옵니다.", clip: "a-org-3", go: to("admin", "org") },
      { text: "고칠 때는 그 줄의 [고치기]를 누릅니다. 그만 쓰는 것은 '사용 중'을 끄고 저장하면 삭제하지 않고 '안 씀'으로 남습니다. 고치지 않고 닫을 때는 [취소]. 잘못 넣어 한 번도 쓰지 않은 학교는 이 창의 [삭제]로 없앨 수 있습니다.", clip: "a-org-4", go: to("admin", "org") },
    ] },
    { id: "a-logs", title: "바뀐 내역 찾아보기·되돌리기", owner: true, steps: [
      { text: "관리의 왼쪽 목록에서 [바뀐 내역]을 누릅니다. 모든 작업공간에서 누가·언제·무엇을 바꿨는지 새것부터 나옵니다.", clip: "a-log-1", go: to("admin", "logs") },
      { text: "[검색] 칸에 이름·이메일·내용을 쓰면 그 줄만 남습니다.", clip: "a-log-2", go: to("admin", "logs") },
      { text: "[종류]·[작업공간]과 기간(시작·끝 날짜)으로 더 좁힙니다.", clip: "a-log-3", go: to("admin", "logs") },
      { text: "되돌리기는 관리가 아니라 그 메뉴 화면 머리의 [바뀐 내역]에서 합니다(예: 위 띠 [모의고사]의 성적 입력).", clip: "a-log-4", go: mock("input") },
    ] },
    { id: "a-settings", title: "로고 바꾸기 — 관리 설정", owner: true, steps: [
      { text: "왼쪽 목록 맨 아래 [관리 설정]을 누릅니다. '로고'에 작업공간마다 자리 넷(화면 맨 위·로그인과 인쇄물·브라우저 탭·성적표 배너)과 센터별 출력물 로고가 있습니다.", clip: "a-set-1", go: to("admin", "settings") },
      { text: "자리의 [올리기]를 누르고 PNG·WebP 그림을 고릅니다. 올릴 때 자리에 맞게 줄여 보내고, 화면 맨 위·브라우저 탭에는 바로 보입니다.", clip: "a-set-2", go: to("admin", "settings") },
      { text: "[삭제]를 누르고 창에서 한 번 더 [삭제]를 누르면 기본 표시로 돌아갑니다.", clip: "a-set-3", go: to("admin", "settings") },
    ] },
    { id: "a-merge", title: "같은 학생 확인 — 여러 건 한 번에 정하기", owner: true, steps: [
      { text: "관리의 왼쪽 목록에서 [같은 학생 확인]을 누릅니다. 이름은 같은데 한 사람인지 분명하지 않은 옮겨 온 기록이 까닭마다 묶여 나옵니다. 묶음을 누르면 오른쪽에 표가 열립니다.", clip: "a-mrg-1", go: to("admin", "merge") },
      { text: "표는 권하는 답으로 미리 골라져 있습니다. 답이 다른 건은 줄 앞 칸을 눌러 뺍니다. 확실하지 않은 건과 '반 전체의 학년이 1 다름' 묶음은 골라져 있지 않으니 맞는 건만 고릅니다. 표 위에 명부에 새로 생기는 학생 수가 나오니 정하기 전에 봅니다.", clip: "a-mrg-2", go: to("admin", "merge") },
      { text: "표 머리의 'N건 정하기(새 학생 N명 생김)'를 누르고 창에서 [정하기]를 누릅니다. 뺀 건은 그대로 남으니 이름을 눌러 하나씩 정합니다.", clip: "a-mrg-3", go: to("admin", "merge") },
      { text: "잘못 정했으면 위 '방금' 줄의 [되돌리기]를 누르고 창에서 한 번 더 누릅니다. 나중에는 '이미 정한 것'에서 그 건을 열어 함께 정한 것을 모두 되돌립니다.", clip: "a-mrg-4", go: to("admin", "merge") },
    ] },
  ] },
  // 학생(항목 117 뼈대 9절·11절): 학생 한 명 화면의 탭마다 하는 일 + 창(등록·고치기·결과표 큰 창)·옆 창(바뀐 내역·학생 요약) 여는 법.
  //   찾기(위 띠 [학생] · [학생 검색] · 줄 누르기)는 전체 사용법의 g-student 에 있어 다시 두지 않는다. 탭 차례는 위 띠 메뉴 차례를 따르므로 글에 적지 않는다
  students: { name: "학생", tasks: [stuTabsB(to("students")),
    { id: "s-tabs", title: "학생 화면 읽기 — 탭마다 하는 일", ws: "weiz", need: { area: STUDENTS, role: "viewer" }, steps: [
      { text: "학생 목록에서 이름을 검색하거나 줄을 찾아 누르면 학생 화면이 [학생 정보] 탭으로 열립니다. 구분 칩·연락처·메모가 여기에 있고, 이름 옆에 학년·학교·센터가 나옵니다. 구분의 실전특강 칸은 수업 반 등록에서 자동으로 붙습니다. 해는 수업 기록이 있는 해, 지금 수강 중이면 반에 들어온 해부터 올해까지입니다.", clip: "s-tab-1", go: to("students") },
      { text: "탭 이름 아래 한 줄이 그 일의 지금 상태입니다(예: [모의고사] 탭의 응시 횟수). 흐린 탭은 아직 기록이 없는 일입니다.", clip: "s-tab-2" },
      { text: "[내신] 탭은 학기별 내신 성적, [실전특강] 탭은 수강 중인 반과 평가 요약입니다. 입시 탭(생기부·자소서·면접·지원·합격)은 그 학생의 입시 화면입니다. 볼 권한이 없는 메뉴의 탭은 나오지 않습니다.", clip: "s-tab-3" },
    ] },
    { id: "s-add", title: "학생 등록하기(창)", need: { area: STUDENTS, role: "editor" }, steps: [
      { text: "학생 목록 머리의 [+ 학생 등록]을 누르면 창이 뜹니다. 한 명은 [한 명] 탭, 여러 줄을 한꺼번에 넣을 때는 [여러 명] 탭입니다.", clip: "s-add-1", go: to("students") },
      { text: "이름을 쓰고 학교·학년·센터를 적거나 고릅니다. 꼭 써야 하는 칸은 이름뿐입니다('여러 명' 탭은 센터도 고릅니다). 학년은 지금 학년(3월부터 셈)으로 중1 입학 연도를 정해 저장합니다(예: 중2 → 3월부터는 작년, 1·2월에는 재작년 입학). 구분은 고르지 않습니다 — 수업 반에 넣을 때나 내신 성적을 넣을 때 저절로 붙습니다. 입시 학생이면 '입시 등록까지 함께'를 켭니다(입시 관리 권한).", clip: "s-add-2", go: to("students") },
      { text: "[등록]을 누르면 목록에 바로 나옵니다. 알림의 [학생 화면 열기]를 누르면 그 학생 화면으로 갑니다.", clip: "s-add-3", go: to("students") },
    ] },
    { id: "s-edit", title: "학생 정보 고치기(창)", need: { area: STUDENTS, role: "editor" }, steps: [
      { text: "[학생 정보] 탭의 [정보 고치기]를 누르면 창이 뜹니다.", clip: "s-edit-1" },
      { text: "고칠 칸(예: [메모])을 고칩니다. 고친 채 ✕·Esc 로 닫으려 하면 버릴지 먼저 묻습니다.", clip: "s-edit-2" },
      { text: "[저장]을 누르면 창이 닫히고 학생 화면에 바로 나옵니다. 다른 분이 먼저 고쳤으면 창이 닫히지 않고 맨 위에 안내가 나옵니다. '다른 분 내용으로 (내 것 버림)'이나 '내가 고친 칸만 내 내용으로'를 누릅니다.", clip: "s-edit-3" },
    ] },
    { id: "s-hist", title: "바뀐 내역 보기(옆 창)", ws: "weiz", need: { area: STUDENTS, role: "viewer" }, steps: [
      { text: "학생 화면 머리의 [바뀐 내역]을 누르면 오른쪽에 옆 창이 열립니다. 뒤 학생 화면은 그대로 보입니다.", clip: "s-hist-1" },
      { text: "언제·누가·무엇을·어느 칸을 이전 값에서 어떤 값으로 바꿨는지 한 줄씩 나옵니다. 위 [실전특강]·[학생 정보]를 누르면 그것만 보고, [전체]로 모두 봅니다.", clip: "s-hist-2" },
      { text: "✕·Esc 로 닫으면 누르던 단추 자리로 돌아갑니다.", clip: "s-hist-3" },
    ] },
    { id: "s-sheet", title: "다른 메뉴 표에서 학생 요약 보기(옆 창)", ws: "weiz", need: { area: STUDENTS, role: "viewer" }, steps: [
      { text: "다른 메뉴의 표(예: 모의고사 [성적 입력])에서 학생 이름을 누르면 오른쪽에 학생 요약 옆 창이 뜹니다. 보던 표는 그대로입니다.", clip: "s-sheet-1", go: mock("input") },
      { text: "옆 창에는 학년·학교·센터와 일마다 지금 상태가 한 줄씩 나옵니다. ✕·Esc 로 닫으면 누른 이름으로 돌아갑니다.", clip: "s-sheet-2", go: mock("input") },
      { text: "옆 창 아래 [학생 화면 열기]를 누르면 그 메뉴 탭이 켜진 학생 화면이 열리고, 왼쪽 위 [← 모의고사 목록]으로 보던 표에 돌아갑니다. Ctrl 을 누른 채 이름을 누르면 새 탭에서 바로 학생 화면이 열립니다.", clip: "s-sheet-3", go: mock("input") },
    ] },
    { id: "s-report", title: "진단 결과표·점수 근거 보기(큰 창)", ws: "weiz", need: { area: "admission", role: "viewer" }, steps: [
      { text: "[생기부] 탭의 '진단 기록'에서 [결과표 보기]를 누르면 진단 결과표가 학생 화면 위 큰 창으로 열립니다.", clip: "s-rep-1" },
      { text: "학부모용 결과표는 이 창에서 [인쇄]·[PDF로 저장]을 합니다. 창 위 [선생님용]·[점수 근거]로 종류를 바꿉니다(선생님용은 인쇄하지 않습니다. 점수 근거의 점수와 배점은 입시 관리 권한에만 나옵니다).", clip: "s-rep-2" },
      { text: "[고치러 가기]는 결과표·점수 근거를 고치는 화면으로 갑니다(볼 수만 있는 계정에는 없습니다). ✕·Esc·뒤로 가기로 닫으면 학생 화면 그대로입니다.", clip: "s-rep-3" },
    ] },
    stuHistB, stuSheetB(nsn("input"))] },
  ...ADM_MENUS,
  ...DIAG_MENUS,
};

/** 그림이 있는 모든 일(차례 = 찍는 차례). 공통 글(GENERAL_BASE)은 그림 있는 단계가 있는 일만(지금 b-cond-b 세 단계 · b-cond 첫 단계) — 맨 뒤에 찍는다 */
export const clipTasks = (): GuideTask[] => [...Object.values(GENERAL_BY_MENU).flat(), ...Object.values(BY_MENU).flatMap((m) => m.tasks), ...GENERAL_BASE].filter((t) => t.steps.some((s) => s.clip));
/** 모든 단계의 그림 이름(겹치지 않아야 한다 — 시험이 본다) */
export const allClips = (): string[] => clipTasks().flatMap((t) => t.steps.flatMap((s) => (s.clip ? [s.clip] : [])));
/** 글 속 [ ] 안의 화면 요소 이름들 */
export const uiNames = (text: string): string[] => [...text.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
