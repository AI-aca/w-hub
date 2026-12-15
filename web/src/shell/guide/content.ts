// 사용 안내 글(뼈대 11절): 설명 글이 아니라 '하려는 일' 목록. 일 하나 = 단계 3~5개, 단계 하나 = 글 한 줄 + 움직이는 그림(clip) + [그 화면으로 가기](go).
//   전체 사용법 = 처음 쓰는 분이 읽는 한 쪽(위 띠·왼쪽 목록·조건 줄·창·학생 한 명 찾기).
//   메뉴별 사용법은 그 메뉴를 새로 만들 때 채운다(지금은 모의고사 '성적 넣기'만). 옛 사용법 창 5개는 내용이 옮겨진 뒤에 없앤다.
// 그림은 손으로 찍지 않는다: tests/e2e/guide_steps.ts 가 단계마다(clip 이름) 가상 자료 화면을 실제로 눌러 찍는다(npm run guide:clips).
//   단계에 적힌 단추가 화면에서 없어지면 그 명령과 시험(guide.spec)이 실패한다 — 글과 그림이 화면과 어긋난 채 남지 않게.
// 이 파일은 글·주소만 둔다(화면 코드를 가져오지 않음 — 시험 쪽도 그대로 읽는다).
import { href, type Route } from "../../shared/core/route";

export interface GuideStep {
  /** 한 줄 글 */
  text: string;
  /** 움직이는 그림 이름(clips/<이름>.webm) */
  clip: string;
  /** [그 화면으로 가기] 주소(지금 주소를 보고 만든다). 없으면 단추를 두지 않는다 */
  go?: (cur: Route) => { menu: string; href: string };
}
export interface GuideTask { id: string; title: string; steps: GuideStep[] }
export interface MenuGuide { name: string; tasks: GuideTask[] }

const to = (menu: string, ...parts: string[]) => (cur: Route) => ({ menu, href: href(cur.ws, menu, ...parts) });
/** 모의고사 한 화면: 지금 모의고사 시험을 보고 있으면 그 시험 그대로(시험 번호·조건), 아니면 이 학년도 맨 뒤 시험 */
const mock = (screen: string) => (cur: Route) => {
  const id = cur.menu === "mock" && /^\d+$/.test(cur.parts[0] ?? "") ? cur.parts[0] : "0";
  const q = cur.menu === "mock" ? new URLSearchParams(cur.q).toString() : "";
  return { menu: "mock", href: href(cur.ws, "mock", id, screen) + (q ? `?${q}` : "") };
};

/** 전체 사용법(처음 쓰는 분) */
export const GENERAL: GuideTask[] = [
  { id: "g-menu", title: "할 일 고르기 — 위 띠와 왼쪽 목록", steps: [
    { text: "맨 위 남색 띠에서 할 일(메뉴)을 누릅니다. 권한이 있는 메뉴만 보입니다.", clip: "g-menu-1", go: to("mock") },
    { text: "왼쪽 목록에서 그 메뉴의 화면을 고릅니다. 켜진 화면 이름이 제목이 됩니다.", clip: "g-menu-2", go: mock("total") },
    { text: "왼쪽 목록 맨 위 단추로 목록을 접고 펼칩니다. 접으면 그림만 남습니다.", clip: "g-menu-3" },
  ] },
  { id: "g-cond", title: "무엇을 볼지 고르기 — 조건 줄", steps: [
    { text: "제목 아래 조건 줄에서 시험·학년도를 고릅니다.", clip: "g-cond-1", go: mock("input") },
    { text: "센터·학년을 고르면 그 학생만 보입니다. 석차·평균은 늘 전체 기준입니다.", clip: "g-cond-2", go: mock("total") },
    { text: "고른 조건은 같은 메뉴의 다른 화면으로 옮겨도 그대로 이어집니다.", clip: "g-cond-3", go: mock("rank") },
  ] },
  { id: "g-student", title: "학생 한 명 찾기", steps: [
    { text: "위 띠의 [학생]을 누릅니다.", clip: "g-stu-1", go: to("students") },
    { text: "조건 줄의 검색 칸에 이름(또는 학교)을 씁니다. 연도와 상관없이 전체에서 찾습니다.", clip: "g-stu-2", go: to("students") },
    { text: "줄을 누르면 그 학생 화면이 열립니다. 왼쪽에 같은 명단이 남아 옆 학생으로 바로 갑니다.", clip: "g-stu-3" },
  ] },
  { id: "g-dialog", title: "창 열고 닫기", steps: [
    { text: "단추를 누르면 화면 가운데에 창이 뜹니다. 창이 떠 있는 동안 뒤 화면은 멈춥니다.", clip: "g-dlg-1", go: mock("input") },
    { text: "창 안에서 고르거나 적습니다.", clip: "g-dlg-2", go: mock("input") },
    { text: "[닫기]·Esc·창 바깥을 누르면 닫힙니다. 고친 것이 있으면 먼저 묻고, [취소]를 누르면 창에 남습니다.", clip: "g-dlg-3", go: mock("input") },
    { text: "할 일을 마치면 아래 줄 오른쪽 단추를 누릅니다.", clip: "g-dlg-4", go: mock("input") },
  ] },
];

/** 메뉴별 사용법(위 띠 메뉴 이름 = 키). 없는 메뉴는 '이 메뉴 사용법'에 아직 없다고 적는다 */
export const BY_MENU: Record<string, MenuGuide> = {
  mock: { name: "모의고사", tasks: [
    { id: "m-open", title: "성적 넣을 시험 열기", steps: [
      { text: "위 띠의 [모의고사]를 누르면 가장 최근 시험의 [성적 입력] 화면이 열립니다.", clip: "m-open-1", go: to("mock") },
      { text: "다른 차수는 조건 줄 맨 앞의 시험 칸에서 고릅니다.", clip: "m-open-2", go: mock("input") },
      { text: "왼쪽 [시험 목록]에서는 지난 학년도 시험까지 보고 [열기]로 엽니다.", clip: "m-open-3", go: mock("manage") },
    ] },
    { id: "m-score", title: "학생 넣고 점수 쓰기", steps: [
      { text: "[+ 학생 넣기]를 누릅니다.", clip: "m-score-1", go: mock("input") },
      { text: "넣을 학생을 골라 아래 [N명 넣기]를 누릅니다. 없는 학생은 이름으로 찾습니다.", clip: "m-score-2", go: mock("input") },
      { text: "문항 칸에 점수를 쓰고 Enter 로 아래 칸에 갑니다. 칸을 떠나면 그 칸만 바로 저장됩니다.", clip: "m-score-3", go: mock("input") },
      { text: "0점은 0, 안 본 문항은 빈칸입니다. 만점을 넘으면 칸이 빨갛고 저장하지 않습니다.", clip: "m-score-4", go: mock("input") },
    ] },
    { id: "m-undo", title: "잘못 넣은 점수 되돌리기", steps: [
      { text: "머리 오른쪽 [바뀐 내역]을 누릅니다.", clip: "m-undo-1", go: mock("input") },
      { text: "옆 창에서 누가 언제 어느 칸을 바꿨는지 봅니다.", clip: "m-undo-2", go: mock("input") },
      { text: "되돌릴 줄의 [되돌리기]를 누르고 확인합니다(관리 권한).", clip: "m-undo-3", go: mock("input") },
    ] },
  ] },
};

/** 모든 단계의 그림 이름(겹치지 않아야 한다 — 시험이 본다) */
export const allClips = (): string[] => [...GENERAL, ...Object.values(BY_MENU).flatMap((m) => m.tasks)].flatMap((t) => t.steps.map((s) => s.clip));
