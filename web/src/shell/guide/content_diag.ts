// 온라인 진단 메뉴(위 띠 [온라인 진단], 작업공간 B)의 사용 안내 글 — content.ts 의 BY_MENU 에 그대로 들어간다(파일 400줄 한도로 나눔).
//   글 규칙은 content.ts 머리와 같다(단계 하나 = 글 한 줄 + 움직이는 그림 + [그 화면으로 가기], [ ] 안 = 그 단계가 누르는 화면 요소 이름).
//   그림 이름은 dg-…(일일보고의 d-… 와 겹치지 않게). 그림은 tests/e2e/guide_steps.ts 가 가상 자료로 찍는다(npm run guide:clips).
//   학생이 응시 화면에서 하는 일(d-student)은 선생님이 학생에게 보여 줄 수 있게 한 일로 둔다(응시 화면은 로그인 없는 ?diag=1 — [그 화면으로 가기]는 응시 관리).
//   왼쪽 목록 아래 칸 '사용 안내' 줄과 위 띠 [사용 안내]가 이 글을 '이 메뉴 사용법 · 온라인 진단'으로 연다.
import { href, withQ, type Route } from "../../shared/core/route";
import type { MenuGuide } from "./content";

const to = (...parts: string[]) => (cur: Route) => ({ menu: "diag", href: href(cur.ws, "diag", ...parts) });
const DG = "scores_diag";
const avgTab = (cur: Route) => ({ menu: "diag", href: withQ(href(cur.ws, "diag", "settings"), { t: "avg" }) }); // 설정의 [학급 평균] 탭(view.ts 주소 조건 t=avg)

export const DIAG_MENUS: Record<string, MenuGuide> = {
  diag: { name: "온라인 진단", tasks: [
    { id: "d-paper", title: "시험지 만들기", need: { area: "bank", role: "admin" }, steps: [
      { text: "왼쪽 [시험지 관리]를 누르고 머리의 [+ 새 시험지]를 누릅니다.", clip: "dg-paper-1", go: to("papers") },
      { text: "[시험지 이름]을 쓰고 구분·대상 학년·제한 시간(분)을 정한 뒤 [만들기]를 누릅니다.", clip: "dg-paper-2", go: to("papers") },
      { text: "왼쪽 위 '시험지' 칸에서 시험지를 고릅니다. 온라인 진단의 모든 화면이 고른 시험지로 바뀝니다.", clip: "dg-paper-3", go: to("papers") },
    ] },
    { id: "d-question", title: "문항 넣기 — 지문·듣기 묶음까지", need: { area: "bank", role: "admin" }, steps: [
      { text: "왼쪽 [문항 관리]를 누르고 머리의 [+ 새 문항]을 누릅니다.", clip: "dg-q-1", go: to("questions") },
      { text: "영역·유형·난이도·배점을 고르고 [질문]과 보기를 씁니다. 맞는 보기 앞의 정답 칸을 켭니다.", clip: "dg-q-2", go: to("questions") },
      { text: "[추가]를 누르면 문항 표에 줄이 생깁니다. 번호는 차례대로 저절로 매겨집니다.", clip: "dg-q-3", go: to("questions") },
      { text: "여러 문항이 같이 보는 지문·그림·듣기 소리는 [+ 새 묶음]에서 넣고, 묶을 문항을 켠 뒤 [만들기]를 누릅니다.", clip: "dg-q-4", go: to("questions") },
    ] },
    { id: "d-class", title: "학년·학급 정하기 — 처음 한 번", need: { area: "bank", role: "admin" }, steps: [
      { text: "왼쪽 맨 아래 [온라인 진단 설정]을 누르면 [학급 목록] 탭이 열립니다.", clip: "dg-cls-1", go: to("settings") },
      { text: "'새 학년(예: 중2)' 칸에 학년을 쓰고 [학년 추가]를 누릅니다.", clip: "dg-cls-2", go: to("settings") },
      { text: "[+ 1개 학급]으로 줄을 추가해 학급 이름을 위에서부터 차례대로 씁니다. 미달반 칸을 켜면 총점이 가장 낮은 학급 평균의 70%보다 낮을 때 그 반을 추천합니다. 그 학년에 견줄 학급 평균도 그 시험지의 응시 기록도 없으면 점수와 상관없이 미달반을 추천합니다(학급 평균을 정하지 않은 학년이 새 시험지를 처음 볼 때).", clip: "dg-cls-3", go: to("settings") },
      { text: "머리의 [저장]을 누릅니다. 입장 코드 발급·점수 직접 넣기의 학급 칸에 이 학급들이 나옵니다.", clip: "dg-cls-4", go: to("settings") },
    ] },
    { id: "d-take", title: "학생에게 시험 보게 하기 — 입장 코드", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [응시 관리]를 누르고 머리의 [+ 입장 코드 발급]을 누릅니다. 왼쪽 위 시험지 아래의 같은 단추도 같은 창을 엽니다.", clip: "dg-take-1", go: to("sessions") },
      { text: "[응시자 이름]을 쓰고 [학년]·[학급(있으면)]을 고른 뒤 [발급]을 누릅니다. 이름은 학생이 입장할 때 넣는 이름과 같아야 합니다.", clip: "dg-take-2", go: to("sessions") },
      { text: "입장 코드는 이 창에서 한 번만 크게 보입니다. 학생에게 알려 준 뒤 [확인]을 누르면 목록에 '코드 줌'으로 나옵니다.", clip: "dg-take-3", go: to("sessions") },
      { text: "시험 보는 PC 에서는 '응시 화면 주소'를 열어 둡니다. 이 PC 에서 바로 보게 하려면 [이 PC에서 응시 시작]을 누르고 [로그아웃하고 응시 화면으로]를 누릅니다(그대로 있으려면 [취소]).", clip: "dg-take-4", go: to("sessions") },
    ] },
    { id: "d-student", title: "학생이 시험 보는 법 — 응시 화면(학생에게 보여 주기)", need: { area: DG, role: "editor" }, steps: [
      { text: "응시 화면에서 선생님께 받은 [입장 코드]와 [이름]을 넣고 [입장]을 누릅니다. 5번 틀리면 입장이 막힙니다.", clip: "dg-stu-1", go: to("sessions") },
      { text: "본인 확인에서 이름·시험지·시험 시간이 맞으면 [시험 시작]을 누릅니다. 누르는 때부터 시간이 줄어듭니다(듣기가 있으면 먼저 소리를 확인합니다). 이어하기 코드로 들어왔으면 '시험 이어 하기'를 누릅니다 — 쓴 답은 그대로이고 시간은 처음 시작한 때부터 흐릅니다. 듣기는 처음부터 다시 들을 수 있습니다.", clip: "dg-stu-2" },
      { text: "보기를 고르거나 답을 쓰고 [다음 ▶]으로 넘깁니다(한 쪽에 여러 문항이 나오는 시험지는 '다음 쪽 ▶'). 위 문항 번호를 누르면 그 문항으로 바로 갑니다.", clip: "dg-stu-3" },
      { text: "다 풀면 위 [제출]을 누르고 묻는 창에서 한 번 더 [제출]을 누릅니다. 점수는 나오지 않습니다. 다음 학생은 [다음 응시자]를 누릅니다.", clip: "dg-stu-4" },
    ] },
    { id: "d-grade", title: "채점하고 확정하기", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [채점 관리]를 누르고 위 [채점 중]을 누르면 점수가 빈 문항이 있는 응시만 남습니다. 점수는 다 있고 확정만 남은 응시는 옆 '채점함'에 있습니다. 처음에는 '최근 1개월만'이 켜져 있습니다(최근 1개월에 본 시험이 없으면 꺼져 있습니다). '답안'은 답을 쓴 문항 수 / 모든 문항 수입니다.", clip: "dg-grade-1", go: to("grading") },
      { text: "줄의 [채점하기]를 누르면 문항별 학생 답·정답·판정이 창에 나옵니다. 빈 점수(주관형 등)를 넣고 [저장]을 누릅니다.", clip: "dg-grade-2", go: to("grading") },
      { text: "빈 점수가 없으면 [확정]을 누릅니다. AI 키가 있으면 [AI 채점 다시 하기]로 점수가 빈 서술형 문항만 다시 매기고(이미 점수가 있는 문항은 그대로), '끝나면 바로 확정'을 켜 두면 빈 점수가 없을 때 바로 확정됩니다. 시험지의 정답을 잘못 넣었으면 정답을 고친 뒤 위 [다시 채점]을 누릅니다 — 점수가 바뀌는 응시를 먼저 보여 주고, 손으로 고친 점수와 서술형 점수는 그대로 둡니다.", clip: "dg-grade-3", go: to("grading") },
    ] },
    { id: "d-manual", title: "종이 시험 — 점수 직접 넣기", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [점수 직접 넣기]를 누르고 [이름]을 쓴 뒤 [학년]을 고릅니다(시험지에 대상 학년이 있으면 저절로 들어가 있습니다). [학급] 칸에는 학급 목록에 있는 그 학년 학급만 나옵니다.", clip: "dg-man-1", go: to("manual") },
      { text: "입력 꼴([문항별]·[영역별])을 고르고 점수를 넣습니다. 점수를 넣으면 학급을 추천하고, 추천과 다른 학급을 고르면 한 번 묻습니다.", clip: "dg-man-2", go: to("manual") },
      { text: "[넣기]를 누르면 확정된 응시 기록이 되어 아래 '직접 넣은 기록'에 나옵니다. 처음부터 다시 쓰려면 [비우기]를 누릅니다.", clip: "dg-man-3", go: to("manual") },
    ] },
    { id: "d-records", title: "응시 기록 고치기·여럿 삭제·되살리기", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [응시 기록]에서 위 [응시 연도]·[학년]으로 좁힙니다. 기록이 아주 많으면 최근 것만 보인다는 알림이 뜹니다 — 오래된 기록도 그대로 있으니 시험지를 골라 찾습니다.", clip: "dg-rec-1", go: to("attempts") },
      { text: "줄의 [고치기]를 누르면 이름·학년·학급·응시일을 고치는 창이 뜹니다. 고친 뒤 [저장]을 누릅니다. 그 기록을 삭제하려면 창의 [삭제]를 누릅니다.", clip: "dg-rec-2", go: to("attempts") },
      { text: "여럿을 삭제할 때는 줄 앞 칸을 고르거나 표 머리의 [모두 고르기] 칸을 누른 뒤 [고른 N건 삭제]를 누릅니다.", clip: "dg-rec-3", go: to("attempts") },
      { text: "삭제한 기록은 [삭제한 기록 보기]를 누르고 줄 앞 칸으로 골라 [고른 N건 되살리기]를 누르면 되살아납니다. 2건 이상 한 번에 삭제한 것은 위 '한 번에 삭제한 묶음' 카드에서 '묶음 되살리기'로 한꺼번에, '펼치기'를 누른 뒤 하나씩 되살립니다.", clip: "dg-rec-4", go: to("attempts") },
    ] },
    { id: "d-avg", title: "학급 평균 정하기 — 학급 추천의 기준", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 맨 아래 [온라인 진단 설정]에서 [학급 평균] 탭을 누르고 [학년]을 고릅니다. 칸 위 회색 글자가 그 학급 학생 기록의 실제 평균입니다.", clip: "dg-avg-1", go: to("settings") },
      { text: "영역 점수를 고치면 Total 이 영역 합으로 다시 채워집니다. Total 만 따로 정하려면 영역을 다 고친 뒤 Total 을 고칩니다.", clip: "dg-avg-2", go: avgTab },
      { text: "[실제 평균 넣기]로 실제 평균을 한꺼번에 채울 수도 있습니다. 다 고쳤으면 머리의 [저장]을 누릅니다. 그 학년에 이미 본 시험이 있으면 확인 창이 뜨니 창의 '저장'을 한 번 더 누릅니다.", clip: "dg-avg-3", go: avgTab },
    ] },
    { id: "d-report", title: "성적표 보고 인쇄하기", need: { area: DG, role: "editor" }, steps: [
      { text: "왼쪽 [성적표]에서 학생 줄의 [보기]를 누르면 성적표가 큰 창으로 열립니다.", clip: "dg-rep-1", go: to("report") },
      { text: "(입력 권한이 있을 때) 창 아래 '코멘트 고치기'에서 [학습 TIP]을 쓰고 바로 옆 [저장]을 누릅니다. 성적표에 바로 나옵니다.", clip: "dg-rep-2", go: to("report") },
      { text: "창 위 [인쇄]·[PDF로 저장]으로 내보냅니다. 학급이 저장되지 않은 학생은 인쇄되지 않으니, 창 아래에서 학급을 고르고 '학급 저장'을 먼저 누릅니다. 다 보면 [닫기]를 누릅니다.", clip: "dg-rep-3", go: to("report") },
    ] },
  ] },
};
