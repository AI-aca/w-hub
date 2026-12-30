// 물어보기(챗봇)가 가리킬 수 있는 화면 표: 메뉴 › 화면 › 주소 › 볼 권한 › 선생님이 부르는 다른 말.
//   화면 이름 · 주소 · 권한의 원본은 메뉴마다 왼쪽 목록을 적은 화면 파일이다(한곳에 모인 표가 없어 여기에 모았다):
//     모의고사 areas/scores/view.ts TABS · 내신 areas/scores/naesin/view.ts NAESIN_SCREENS + areas/analysis/view.ts PAPER_SCREENS · 실전특강 areas/class/view.ts SCREENS + inner.ts INNER
//     입시 areas/admission/tabs.ts · 일일보고 areas/daily/view.ts · 온라인 진단 areas/diag/view.ts · 관리 areas/admin/view.ts
//   이름이 바뀌거나 화면이 늘면 tests/server/ask_test.ts 가 어긋난 줄을 알린다.
// to = 작업공간을 뺀 주소(시험 · 학기 자리의 0 = 기본 시험 · 기본 학기). any = [영역, 단계] 가운데 하나면 보임(빈 목록 = 누구나). ws = 그 작업공간에만 있는 화면.
export type AskNeed = "viewer" | "editor" | "admin";
export interface AskScreen { to: string; menu: string; name: string; any: [string, AskNeed][]; ws?: string; owner?: true; words: string }

export const ASK_MENUS: Record<string, string> = {
  home: "홈", students: "학생", naesin: "내신", mock: "모의고사", diag: "온라인 진단", record: "생기부", essay: "자소서", interview: "면접", apply: "지원·합격",
  class: "실전특강", daily: "일일보고", admin: "관리",
};
type Row = [to: string, name: string, words: string, area?: string, need?: AskNeed, ws?: string];
const rows = (menu: string, area: string, list: Row[]): AskScreen[] =>
  list.map(([to, name, words, a, need, ws]) => ({ to: to ? `${menu}/${to}` : menu, menu, name, any: [[a || area, need ?? "viewer"]], words, ...(ws ? { ws } : {}) }));
const A = "weiz", B = "yonsei", WK = "scores_weekly", PAPER = "analysis";

export const ASK_SCREENS: AskScreen[] = [
  { to: "home", menu: "home", name: "홈", any: [], words: "첫 화면 오늘 할 일 해야 할 것 한눈에 이어서 하기 현황 숫자 카드 접속하면 처음 나오는 화면" },
  ...rows("students", "students", [["", "학생", "학생 명단 명부 학생 검색 연락처 전화번호 부모님 번호 새 학생 등록 이름 올리기 여러 명 한꺼번에 등록 학교 학년 메모 이름 정보 고치기 신규 학생 명단에 입력 퇴원 학생 보관"]]),
  ...rows("naesin", "scores_naesin", [
    ["input", "성적 입력", "학교 시험 중간고사 기말고사 점수 넣기 누가 고쳤는지 바뀐 내역 되돌리기 등급 고치기 엑셀 붙여넣기 담당 선생님 고치기 점수 안 넣은 학생만 보기"],
    ["stats", "성적 통계", "학교 시험 평균 학교마다 학년마다 응시 인원 만점 분포"],
    ["school", "학교별 추이", "학교 시험 평균 해마다 달라진 모양 흐름 그래프"],
    ["student", "학생별 추이", "학생 한 명 학교 시험 점수 흐름 오르내림 그래프"],
    ["honor", "우수자 명단", "학교 시험 90점 넘은 학생 만점 잘 본 학생 홈페이지에 올리기 보내기"],
    ["qinput", "문항 입력", "학교 시험지 문제 문항 하나씩 적기 시험지 사진 PDF 올려 분석 AI 한글 파일", PAPER],
    ["qreport", "문항 리포트", "학교 시험에 어떤 문제가 나왔는지 정리 난이도 총평 시험 분석지", PAPER],
    ["qstats", "출제 통계", "단원마다 몇 문제 나왔는지 유형 난이도 비율", PAPER],
    ["qlist", "기출 시험 목록", "적어 둔 학교 시험지 찾기 기출문제 목록", PAPER],
    ["qsettings", "내신 설정", "학교 시험 과목 목록 선택 목록 시험지 AI 지시문 시키는 말", PAPER, "admin"],
  ]),
  ...rows("mock", "scores_mock", [
    ["0/input", "성적 입력", "모의고사 점수 넣기 응시자 넣기 누가 언제 고쳤는지 바뀐 내역 되돌리기"],
    ["0/manage", "시험 목록", "새 모의고사 시험 회차 만들기 지난 시험 열기 엑셀 파일 올리기 가져오기"],
    ["0/total", "종합성적", "모의고사 점수 석차 백분위 환산 점수 전체 센터 견주기"],
    ["0/rank", "순위별 정리", "모의고사 잘 본 학생부터 석차 차례 줄 세우기"],
    ["0/report", "성적표", "모의고사 결과지 뽑기 학부모께 드릴 인쇄 PDF 이미지"],
    ["0/trend", "성적 추이", "모의고사 점수 회차 차수마다 오르내린 모양 흐름 그래프 센터별 비교"],
    ["0/settings", "모의고사 설정", "모의고사 만점 배점 문항 영역 시행일 환산 비율 커트라인 고치기", "", "editor"],
  ]),
  ...rows("record", "admission", [
    ["", "생기부 진단", "생기부 올리기 읽고 점수 매기기 채점 진단 결과표 점수 근거 원본 PDF 열기 파일 파싱"],
    ["bulk", "생기부 일괄 올리기·진단", "여러 학생 생기부 파일 한꺼번에 올리기 진단", "", "editor", A],
    ["cases", "합격 사례", "붙은 합격한 선배 서류 견본 예시 문장", "", "admin", A],
    ["reclog", "올리기·진단 기록", "생기부 올린 일 잘됐는지 실패 지난 것 보기", "", "editor", A],
    ["settings", "생기부 설정", "목표 점수 구간 기준 생기부 AI 지시문", "", "admin"],
  ]),
  ...rows("essay", "admission", [
    ["gifted", "영재학교 자소서", "자소서 첨삭 고치기 피드백 글자 수", "", "viewer", A],
    ["", "과학고 자소서", "자소서 첨삭 고치기 피드백 글자 수", "", "viewer", A],
    ["", "자소서", "자소서 첨삭 고치기 피드백 글자 수", "", "viewer", B],
    ["settings", "자소서 설정", "자소서 문항 정하기 AI 지시문", "", "admin"],
  ]),
  ...rows("interview", "admission", [
    ["", "생기부 기반 질문", "면접 예상질문 만들기 물음 뽑기 학생 답 확인", "", "viewer", A],
    ["ps", "자소서 기반 질문", "면접 예상질문 자소서 물음 뽑기 학생 답 확인", "", "viewer", A],
    ["", "예상질문·답", "면접 예상질문 만들기 물음 뽑기 학생 답 확인", "", "viewer", B],
    ["mock", "모의면접 일정", "연습 면접 날짜 시간 잡기 면접관", "", "editor"],
    ["assign", "공통과제", "면접 과제 내기 정하기", "", "admin", B],
    ["settings", "면접 설정", "공통면접질문 모두에게 묻는 질문 고치기 AI 지시문", "", "admin"],
  ]),
  ...rows("apply", "admission", [
    ["", "합격·링크", "지원학교 정하기 넣을 학교 합격 불합격 합불 학생에게 보낼 링크 문자 복사 지원학교 목록 현황 발표 몇 명 담당 선생님 고치기"],
    ["materials", "입학요강·기출", "학교마다 뽑는 방법 모집 요강 안내문 면접 기출문제", "", "viewer", A],
    ["materials", "입학요강", "학교마다 뽑는 방법 모집 요강 안내문", "", "viewer", B],
    ["settings", "지원·합격 설정", "문자 안내 문구", "", "admin"],
  ]),
  ...rows("class", "class", [
    ["0/overview", "수업 현황", "이번 주 수업 어떻게 돌아가는지 한눈에 다음 수업 진행한 회차"],
    ["0/calendar", "달력", "이번 달 수업 한 장에 펼쳐 보기 휴강"],
    ["0/summary", "시간표", "무슨 요일 몇 시 요일 틀 시간대 추가"],
    ["0/detail", "날짜별 회차", "회차 날짜 시간 바꾸기 휴강 보강"],
    ["0/byteacher", "선생님별", "한 선생님이 맡은 수업만 모아 보기"],
    ["0/math", "진도", "어디까지 나가는지 단원 주차 수업 내용"],
    ["0/syllabus", "수업 계획서", "이번 학기 수업을 어떻게 할지 글로 적기 계획"],
    ["0/letter", "학부모 안내장", "시작 전에 학부모께 보낼 알림 글"],
    ["0/week", "주간 기록", "이번 주 출결 출석 과제 숙제 테스트 점수 넣기 입력 현황 아직 안 넣은 빠진 칸 반", WK],
    ["0/mockscore", "모의고사 점수", "이 학기에 넣은 모의고사 회차 시험", WK],
    ["0/dash", "반 명단", "평가 등급 강점 보완 학생 상세", WK],
    ["0/rank", "합친 석차", "여러 반을 한데 모아 석차", WK],
    ["0/care", "관리 대상", "점수가 떨어진 학생 더 챙겨야 할 하위 경보 조치 기록", WK],
    ["0/report", "학생 리포트", "학부모께 보낼 학습 리포트 소식지 총평", WK],
    ["0/reportsend", "발송 기록", "리포트 결과지를 누구에게 보냈는지", WK],
    ["0/roster", "학생·반편성", "반 옮기기 수강생 넣기 그만둠 담임 정하기 다음 학기 반 짜기 새 학기"],
    ["0/incidents", "특이사항", "수업 중에 생긴 일 알리기 보고"],
    ["0/requests", "요청·건의", "원장님께 부탁할 것 올리기"],
    ["0/setup", "과정·반", "실전특강 설정 새 학기 과정 과목 반 만들기 열기", "", "admin"],
    ["0/rules", "평가·경보 기준", "등급을 매기는 잣대 가중치 비율 감점 고치기", WK, "admin"],
  ]),
  ...rows("daily", "daily", [
    ["day", "일별 보고", "오늘 하루 보고 상담 등록 신규 퇴원 휴원 적기 쓴 돈 비용 지출 날짜 고르기 업무 한 일"],
    ["week", "주별 보고", "이번 주 상담 등록 모아 보기"],
    ["month", "월별 보고", "이번 달 새로 온 학생 그만둔 학생 몇 명 한 달 보고 엑셀 마감"],
    ["settings", "일일보고 설정", "학생수 기준값 보정 진단비 비용 구분", "", "admin"],
  ]),
  ...rows("diag", "scores_diag", [
    ["sessions", "응시 관리", "입장 코드 발급 들어갈 번호 내주기 시험 보게 하기 레벨테스트", "", "editor"],
    ["grading", "채점 관리", "서술형 글로 쓴 답 점수 매기기 확정", "", "editor"],
    ["report", "성적표", "온라인 진단 결과지 뽑기 학부모께 드릴 인쇄 코멘트", "", "editor"],
    ["manual", "수동 입력", "종이로 본 시험 점수 옮겨 적기", "", "editor"],
    ["attempts", "응시 기록", "누가 언제 봤는지 기록 고치기 삭제 되살리기"],
    ["stats", "통계", "많이 틀린 문제 학급끼리 평균 견주기 정답률", "", "editor"],
    ["questions", "문항 관리", "문제 하나 더 넣기 지문 듣기 묶음 문항 목록 등록 고치기", "bank", "admin"],
    ["papers", "시험지 관리", "온라인 진단에 쓸 시험 새로 만들기", "bank"],
  ]),
  { to: "diag/settings", menu: "diag", name: "온라인 진단 설정", any: [["bank", "admin"], ["scores_diag", "editor"]], words: "학급 이름 늘리기 학년 추가 학급 평균 추천 기준" },
  ...([["users", "계정·권한", "새로 온 선생님 들어올 수 있게 사용자 승인 권한 주기 접속 차단 최근 접속 퇴사 담당 센터"], ["org", "센터·학교·선생님", "센터 학교 선생님 하나 더 넣기 이름 고치기"],
    ["areas", "영역 열기·닫기", "메뉴 켜기 끄기"], ["merge", "같은 학생 확인", "이름이 같은 학생 합치기 겹친 학생"], ["logs", "변경 기록", "누가 무엇을 고쳤는지 모두 보기"],
    ["settings", "관리 설정", "로고 바꾸기 AI 모델"]] as const).map(([k, name, words]): AskScreen => ({ to: `admin/${k}`, menu: "admin", name, any: [], owner: true, words })),
];
