// 사용 안내 글(뼈대 11절): 설명 글이 아니라 '하려는 일' 목록. 일 하나 = 단계 3~5개, 단계 하나 = 글 한 줄 + 움직이는 그림(clip) + [그 화면으로 가기](go).
//   전체 사용법 = 처음 쓰는 분이 읽는 한 쪽(위 띠·왼쪽 목록·조건 줄·창·학생 한 명 찾기). 예시는 메뉴마다 한 벌(GENERAL_BY_MENU) —
//   이 계정·작업공간 위 띠에 보이는 메뉴 가운데 맨 앞 메뉴의 한 벌을 보이고, 한 벌도 없으면 어느 메뉴에도 매이지 않은 공통 글(GENERAL_BASE, 그림은 조건 줄 첫 단계 하나).
//   메뉴별 사용법은 그 메뉴를 새로 만들 때 채운다(지금은 모의고사·실전특강). 입시 네 메뉴는 옛 입시 사용 안내 글을 '이 메뉴 사용법'에 그대로 연다(guide.ts).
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
      { text: "위 띠의 [모의고사]를 누르면 가장 최근 시험의 성적 입력 화면이 열립니다.", clip: "m-open-1", go: to("mock") },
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
      { text: "학생 줄을 누르면 오른쪽 '학생 상세' 옆 창에 그 학생의 강점·보완과 그래프가 나옵니다. 옆 창의 [다음 학생]·[앞 학생]으로 표 차례대로 넘겨 봅니다. '집중관리 대상' 칩을 눌러도 됩니다.", clip: "c-dash-3", go: cls("dash") },
    ] },
  ] },
};

/** 그림이 있는 모든 일(차례 = 찍는 차례). 공통 글(GENERAL_BASE)은 그림 있는 단계가 있는 일만(지금 b-cond 첫 단계 하나) — 맨 뒤에 찍는다 */
export const clipTasks = (): GuideTask[] => [...Object.values(GENERAL_BY_MENU).flat(), ...Object.values(BY_MENU).flatMap((m) => m.tasks), ...GENERAL_BASE].filter((t) => t.steps.some((s) => s.clip));
/** 모든 단계의 그림 이름(겹치지 않아야 한다 — 시험이 본다) */
export const allClips = (): string[] => clipTasks().flatMap((t) => t.steps.flatMap((s) => (s.clip ? [s.clip] : [])));
/** 글 속 [ ] 안의 화면 요소 이름들 */
export const uiNames = (text: string): string[] => [...text.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
