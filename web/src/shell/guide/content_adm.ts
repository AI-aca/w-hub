// 입시 네 메뉴(위 띠 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕)의 사용 안내 글 — content.ts 의 BY_MENU 에 그대로 들어간다(파일 400줄 한도로 나눔).
//   글 규칙은 content.ts 머리와 같다(글 속 [ ] 이름 = 누르는 요소, 그림은 tests/e2e/guide_steps.ts 가 찍음). 이 파일도 글·주소만 둔다.
import { href, type Route } from "../../shared/core/route";
import type { MenuGuide } from "./content";

const to = (menu: string, ...parts: string[]) => (cur: Route) => ({ menu, href: href(cur.ws, menu, ...parts) });
const ADM = "admission";

export const ADM_MENUS: Record<string, MenuGuide> = {
  // 입시 네 메뉴(위 띠 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕): 하려는 일 + 단계 그림. 옛 입시 사용 안내 글(areas/admission/guide.ts)은 하려는 일 아래에 그대로 둔다(guide.ts).
  //   작업공간마다 화면이 달라(작업공간 B = 외고·국제고: 학기 고르기·합격 사례·영재학교/과학고 구분 없음, 모의면접 일정·공통면접질문 있음) 일에 ws 를 붙여 그 작업공간에서만 보인다.
  //   AI 를 부르는 단추([올리고 진단하기]·[만들기] 등)는 그림에서 가리키기만 한다(누르지 않음).
  record: { name: "생기부", tasks: [
    { id: "r-up", title: "생기부 올리고 진단하기", ws: "weiz", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠 [생기부]를 누르면 [생기부 진단] 목록이 열립니다. 생기부를 아직 안 올린 학생은 위 칩 [생기부 없음]으로 모아 봅니다.", clip: "r-up-1", go: to("record") },
      { text: "줄의 [생기부 올리기]를 누르면 창이 뜹니다. [반영 학기](올리는 생기부가 어디까지 쓰였는지)를 고르고 [PDF 고르기]로 생기부 PDF 를 고릅니다.", clip: "r-up-2", go: to("record") },
      { text: "[올리고 진단하기]를 누르면 글자로 바꾸기 → 채점 → 조언이 차례로 진행됩니다(2~5분, 관리). [올리기만(글자로 바꾸기까지)]는 글자로 바꾸기까지만 합니다. 진단 중에 창을 닫으면 진단은 그 단계에서 쉬고, 그 학생 화면을 다시 열면 이어집니다.", clip: "r-up-3", go: to("record") },
      { text: "진단이 끝나면 줄에 점수·내신 관문과 진단 결과표([학부모용]·[교사용])가 나옵니다. 여러 명은 왼쪽 [생기부 일괄 올리기·진단]에서 한꺼번에 올립니다.", clip: "r-up-4", go: to("record", "bulk") },
    ] },
    { id: "r-rep", title: "진단 결과표·점수 근거 보고 인쇄하기", ws: "weiz", need: { area: ADM, role: "viewer" }, steps: [
      { text: "[생기부 진단] 목록 줄의 [학부모용]을 누르면 진단 결과표가 목록 위 큰 창으로 열립니다.", clip: "r-rep-1", go: to("record") },
      { text: "창 위 [교사용]·[점수 근거]로 종류를 바꿉니다. 교사용과 점수 근거는 학부모에게 보여 주거나 전달하지 않습니다.", clip: "r-rep-2", go: to("record") },
      { text: "[학부모용]으로 돌아와 [인쇄]·[PDF로 저장]으로 뽑습니다(교사용은 인쇄하지 않습니다). ✕·Esc 로 닫으면 보던 목록 그대로입니다.", clip: "r-rep-3", go: to("record") },
    ] },
    { id: "r-ex", title: "합격 사례 올리고 추출하기", ws: "weiz", need: { area: ADM, role: "admin" }, steps: [
      { text: "왼쪽 [합격 사례 올리기]를 누릅니다. ① 에서 [합격 구분]을 고르고 [PDF 고르기]로 같은 구분의 합격자 생기부를 고른 뒤 [올리기]를 누릅니다(글자로 바꾸기까지만).", clip: "r-ex-1", go: to("record", "exemplars") },
      { text: "② 에서 추출할 파일을 고르거나 [전체 고르기]를 누르고 [고른 N건 추출]을 누르면 예시 문장·명칭이 뽑혀 고르는 단계 없이 바로 저장됩니다.", clip: "r-ex-2", go: to("record", "exemplars") },
      { text: "③ 저장된 합격 사례에서 [분류]·[내용 검색]으로 찾아 확인하고, 잘못 뽑힌 것은 고치거나 지웁니다. ④ 의 원본 PDF 는 [숨긴 파일 보기]로 숨긴 것까지 봅니다.", clip: "r-ex-3", go: to("record", "exemplars") },
    ] },
  ] },
  essay: { name: "자소서", tasks: [
    { id: "e-edit", title: "자소서 보고 첨삭하기", ws: "weiz", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠 [자소서]를 누르면 입시 관리 학생의 자소서 상태·글자수 현황이 나옵니다. 줄의 [보기]는 지원학교 문항 전체를 큰 창으로 열고, [인쇄]·[PDF로 저장]으로 뽑습니다.", clip: "e-ed-1", go: to("essay") },
      { text: "창의 [고치러 가기]를 누르면 첨삭 화면이 열립니다(목록 줄의 첨삭 단추와 같음). 왼쪽이 학생 글이고, 위 [문항]에서 문항을 바꿉니다.", clip: "e-ed-2", go: to("essay") },
      { text: "학생 글을 직접 고치거나 오른쪽 [피드백] 칸에 문항별 피드백을 씁니다.", clip: "e-ed-3", go: to("essay") },
      { text: "머리의 [저장하기]를 누르고 확인 창에서 [저장]을 누릅니다. 저장해야 학생 화면에 보입니다.", clip: "e-ed-4", go: to("essay") },
      { text: "색 첨삭: 왼쪽 글에서 문장을 끌어 고른 뒤 오른쪽 [첨삭] 탭의 [색·메모 달기]를 누르고, 창에서 색과 메모를 넣어 [저장]합니다. 학생 글은 바뀌지 않습니다.", clip: "e-ed-5", go: to("essay") },
    ] },
    { id: "e-lock", title: "학생 링크 열기·선생님 잠금", ws: "weiz", need: { area: ADM, role: "editor" }, steps: [
      { text: "학생은 개별 링크에서 자소서를 씁니다. 위 띠 [지원·합격] 표의 [링크]를 누르면 그 학생 링크가 복사됩니다. 카카오톡이나 문자에 붙여 넣어 보냅니다.", clip: "e-lk-1", go: to("apply") },
      { text: "복사한 링크를 주소 창에 붙여 넣어 열면 학생이 보는 화면 그대로입니다. 학생은 여기서 자소서를 쓰고 저장·최종 제출합니다.", clip: "e-lk-2", go: to("apply") },
      { text: "위 띠 [자소서] 목록에서 줄의 [첨삭]을 누르면 그 학생의 첨삭 화면이 열립니다.", clip: "e-lk-3", go: to("essay") },
      { text: "첨삭 화면 머리의 [선생님 잠금]을 누릅니다.", clip: "e-lk-4", go: to("essay") },
      { text: "학생에게 보일 메모(300자까지)를 쓰고 [잠그기]를 누르면 학생은 읽기만 하고 저장·최종 제출을 못 합니다(선생님은 고칠 수 있음). 풀 때는 [잠금 풀기].", clip: "e-lk-5", go: to("essay") },
    ] },
  ] },
  interview: { name: "면접", tasks: [
    { id: "i-q", title: "예상질문 만들고 학생 답 확인·첨삭하기", ws: "weiz", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠 [면접]을 누르면 [예상질문·답변] 목록에 학생마다 생기부 기반·자소서 기반 예상질문과 학생 답이 있는지 나옵니다. 위 칩 [답 확인 대기]로 답을 볼 학생만 모읍니다.", clip: "i-q-1", go: to("interview") },
      { text: "줄의 [답변 확인](질문이 없으면 [만들기])을 누르면 그 학생의 예상질문 화면이 열립니다. 위 [생기부 기반]·[자소서 기반]으로 종류를 바꿉니다.", clip: "i-q-2", go: to("interview") },
      { text: "질문이 없는 종류는 [만들기]로 AI 가 만듭니다(관리, 1~2분 · 자소서 기반은 '최종제출' 뒤, 생기부 기반은 글자로 바꾼 뒤). 왼쪽 질문을 누르면 질문·출제 의도·꼬리 질문과 학생 답(학생이 링크 화면에서 씀, 읽기만)이 나옵니다. 머리의 [인쇄·PDF]는 질문과 학생 답을 한 표로 뽑습니다.", clip: "i-q-3", go: to("interview") },
      { text: "학생 답에서 문장을 끌어 고른 뒤 [색·메모 달기]를 누릅니다.", clip: "i-q-4", go: to("interview") },
      { text: "창에 메모를 쓰고 [저장]하면 첨삭이 학생 화면에 보입니다.", clip: "i-q-5", go: to("interview") },
    ] },
    { id: "i-mock", title: "모의면접 일정 짜고 공통면접질문 쓰기", ws: "yonsei", need: { area: ADM, role: "admin" }, steps: [
      { text: "위 띠 [면접] → 왼쪽 [모의면접 일정]을 누르고 [+ 날짜 추가]를 누릅니다.", clip: "i-mk-1", go: to("interview", "mock") },
      { text: "창에서 [날짜]·[시작]·[끝]·[칸 길이]를 넣고 [면접관]은 쉼표로 나눠 씁니다. 쉬는 시각은 '휴식 칸'에서 누릅니다. [저장]을 누르면 날짜마다 칸 표가 생깁니다.", clip: "i-mk-2", go: to("interview", "mock") },
      { text: "칸마다 학생을 고르면 바로 저장되고 1차·2차는 저절로 붙습니다. 날짜는 [날짜 고치기]·[삭제]로 바꿉니다.", clip: "i-mk-3", go: to("interview", "mock") },
      { text: "왼쪽 [예상질문·답변] 목록 머리의 [공통면접질문]을 누르면 학교마다 학생이 받는 공통면접질문이 보입니다. [공통 질문 고치기]로 면접 설정에 갑니다.", clip: "i-mk-4", go: to("interview") },
      { text: "[+ 1문항]을 눌러 질문을 쓰고 [이 학교 질문 저장]을 누릅니다. 학교 칸이 '전체'면 모든 학교 공통 질문입니다.", clip: "i-mk-5", go: to("interview", "settings") },
    ] },
  ] },
  apply: { name: "지원·합격", tasks: [
    { id: "p-pass", title: "지원학교·합불 넣고 링크·문자 보내기", ws: "weiz", need: { area: ADM, role: "editor" }, steps: [
      { text: "위 띠 [지원·합격]을 누르면 [합격·링크] 표가 나옵니다. 줄의 [입시 정보]를 누르면 그 학생의 입시 정보 창이 열립니다.", clip: "p-ps-1", go: to("apply") },
      { text: "창에서 [영재학교 지원학교]·[과학고 지원학교]를 쓴 뒤 [저장]을 누릅니다.", clip: "p-ps-2", go: to("apply") },
      { text: "표 위 [영재학교]·[과학고]로 구분을 고르고 1차·2차·최종 칸에서 합불을 고르면 바로 저장됩니다. 1차를 '불'로 하면 2차·최종도 '불'로 잠깁니다.", clip: "p-ps-3", go: to("apply") },
      { text: "[링크]는 학생 개별 링크를, [문자]는 안내 문구와 링크를 함께 복사합니다. 카카오톡이나 문자 앱에 붙여 넣어 보냅니다.", clip: "p-ps-4", go: to("apply") },
    ] },
  ] },
};
