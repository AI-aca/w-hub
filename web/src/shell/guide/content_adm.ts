// 사용 안내 — 입시 네 메뉴(생기부 · 자소서 · 면접 · 지원·합격)의 하려는 일(content.ts 의 BY_MENU 에 그대로 펼쳐 넣는다 — content.ts 가 400줄을 넘지 않게 나눔).
// 글의 규칙(한 단계 한 동작 · [ ] = 누르는 화면 요소 이름 · 그림은 guide_steps.ts 가 찍음)은 content.ts 머리와 같다.
import { href, type Route } from "../../shared/core/route";
import type { MenuGuide } from "./content";

const to = (menu: string, ...parts: string[]) => (cur: Route) => ({ menu, href: href(cur.ws, menu, ...parts) });
const ADM = "admission";

export const ADM_GUIDE: Record<string, MenuGuide> = {
  // 입시 네 메뉴(초안, 총괄 지시 12-17): 하려는 일 → 단계(한 단계 한 동작). 그림(clip)은 입시 PR 들이 들어간 뒤 한 번에 찍는다 — 지금은 글·주소만.
  //   guide.ts 는 아직 입시 네 메뉴에 옛 안내 글(areas/admission/guide.ts · foreign_guide.ts)을 연다. 이 글을 그 자리에 붙이는 것은 그림을 찍을 때 같이 한다.
  //   이름은 12-17 에 정한 것: 올리기 · 진단(AI) · 점수 저장(손으로 넣는 점수) · 미정 · 합격·링크 · 왼쪽 위 입시 학년도 칸 하나(네 메뉴 같이).
  //   한 작업공간에만 있는 일은 only(A = 영재학교·과학고, B = 외고·국제고) — 사용 안내 창이 그 작업공간에서만 보인다.
  record: { name: "생기부", tasks: [
    { id: "a-up", title: "생기부 올리고 진단 받기", need: { area: ADM, role: "editor" }, only: "A", steps: [
      { text: "위 띠의 [생기부]를 누르면 [생기부 진단] 학생 목록이 열립니다. 왼쪽 위 칸에서 입시 학년도를 고릅니다.", go: to("record") },
      { text: "학생 줄을 누르면 그 학생의 생기부 화면이 열립니다.", go: to("record") },
      { text: "[생기부 올리기]를 누릅니다(이미 올린 적이 있으면 [생기부 다시 올리기]).", go: to("record") },
      { text: "[반영 학기]에서 이 생기부가 어디까지 쓰였는지 고르고, [PDF 고르기]로 파일을 고릅니다.", go: to("record") },
      { text: "[올리고 진단하기]를 누릅니다. 글자로 바꾸기 → 채점 → 조언까지 2~5분 걸리고, 끝나면 '진단 이력'에 한 줄이 생깁니다(관리 권한). 입력 권한은 [올리기]로 글자로 바꾸기까지만 합니다.", go: to("record") },
    ] },
    { id: "a-bulk", title: "여러 명 한꺼번에 올리기", need: { area: ADM, role: "editor" }, only: "A", steps: [
      { text: "왼쪽 목록의 [생기부 일괄 올리기·진단]을 누릅니다.", go: to("record", "bulk") },
      { text: "[반영 학기]를 고르고 PDF 를 여러 개 고릅니다. 파일 이름에 학생 이름 전체와 학교를 넣으면 학생이 저절로 연결됩니다.", go: to("record", "bulk") },
      { text: "표의 '연결된 학생'을 확인하고 [올리기 시작]을 누릅니다. '확인 필요'로 나온 줄은 맞으면 [맞음, 그대로 사용]을 누릅니다.", go: to("record", "bulk") },
      { text: "(관리) 아래 '올린 생기부 진단'에서 학생을 고르고 [선택한 N명 진단]을 누릅니다. 두 명씩 차례로 진단합니다.", go: to("record", "bulk") },
    ] },
    { id: "a-report", title: "진단 결과표 보고 뽑기(학부모용·교사용)", need: { area: ADM, role: "viewer" }, only: "A", steps: [
      { text: "[생기부 진단] 목록이나 학생 화면 '진단 이력' 줄의 [학부모용]을 누르면 결과표가 큰 창으로 열립니다.", go: to("record") },
      { text: "창 위 [교사용]을 누르면 항목별 달성 비율이 있는 교사용으로 바뀝니다. 교사용은 학부모에게 보여 주지 않습니다.", go: to("record") },
      { text: "학부모용에서 [인쇄]나 [PDF로 저장]을 누릅니다. 교사용에는 이 단추가 없습니다.", go: to("record") },
    ] },
    { id: "a-basis", title: "점수 근거 보기", need: { area: ADM, role: "viewer" }, only: "A", steps: [
      { text: "학생 화면 위 [점수 근거]를 누릅니다(또는 '진단 이력' 줄의 [점수 근거]).", go: to("record") },
      { text: "위쪽 칸에서 어느 진단을 볼지 고릅니다. 처음에는 가장 최근 진단입니다.", go: to("record") },
      { text: "아래 항목마다 근거 문장이 나옵니다. 점수·배점은 관리 권한에만 보입니다.", go: to("record") },
    ] },
    { id: "a-fo-score", title: "생기부 올리고 진단·점수 넣기", need: { area: ADM, role: "admin" }, only: "B", steps: [
      { text: "[생기부 진단] 목록에서 학생 줄을 누르면 160점 점수와 근거 카드 4장이 나옵니다.", go: to("record") },
      { text: "AI 로 읽으려면 [생기부 올리기]로 PDF 를 올리고 [진단]을 누릅니다.", go: to("record") },
      { text: "손으로 넣을 때는 아래 입력 칸에 성취도·출결을 넣고 머리의 [점수 저장]을 누릅니다. 저장할 때마다 이력에 새 줄로 쌓입니다.", go: to("record") },
    ] },
    { id: "a-ex", title: "합격 사례 올리기", need: { area: ADM, role: "admin" }, only: "A", steps: [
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
    { id: "a-asg", title: "공통과제 정하기", need: { area: ADM, role: "admin" }, only: "B", steps: [
      { text: "[면접] 왼쪽 목록의 [공통과제]를 누릅니다.", go: to("interview", "assign") },
      { text: "[+ 1과제]로 과제 줄을 더하고 내용을 씁니다.", go: to("interview", "assign") },
      { text: "[공통과제 저장]을 누릅니다. 학생 답은 학생 면접 화면 위 '공통과제 답'에서 읽습니다.", go: to("interview", "assign") },
    ] },
    { id: "a-ciq", title: "공통면접질문 보기·고치기", need: { area: ADM, role: "editor" }, only: "B", steps: [
      { text: "[예상질문·답변] 머리의 [공통면접질문]을 누르면 보기 창이 뜹니다.", go: to("interview") },
      { text: "지원학교를 고르면 그 학교 학생이 받는 질문이 나옵니다.", go: to("interview") },
      { text: "(관리) [공통 질문 고치기]를 누르면 면접 설정의 공통면접질문으로 갑니다.", go: to("interview") },
    ] },
    { id: "a-mock", title: "모의면접 일정 짜기", need: { area: ADM, role: "editor" }, only: "B", steps: [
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
      { text: "[입학요강·기출](외고·국제고는 [입학요강]) 화면에서 올릴 종류의 탭을 고릅니다.", go: to("apply", "materials") },
      { text: "[PDF 고르기]로 파일을 여러 개 고릅니다. 학교는 파일 이름에서 찾아 채워지고, 다르면 고칩니다.", go: to("apply", "materials") },
      { text: "[N개 올리기]를 누릅니다. 목록에서 빼려면 줄의 [숨기기]를 누릅니다(파일은 지우지 않음).", go: to("apply", "materials") },
    ] },
  ] },
};
