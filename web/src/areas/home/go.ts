// 홈 조회(homeData)의 갈 곳(go = { menu, screen?, params? }) → 새 주소. 서버 쪽 정의: supabase/functions/api/areas/core/home.ts ·
// lib/home_recent.ts (docs/홈화면_조회.md 1절 표). 서버가 주는 go 의 모든 경우를 여기 한 곳에서 지금 화면 주소로 바꾼다.
//   admin     users {at?}                              → #/ws/admin/users[?at=신청 시각] (승인 대기 한 줄 — 그 계정 창이 바로 열림, 찾기 시험 A46)
//   class     status·alerts·focus {term_id}            → #/ws/class/:term/:screen
//   class     alerts {term_id, view, t?, f?}           → #/ws/class/:term/alerts/:view[?t=교사&f=open] (view = teacher·all — 홈 카드 수와 같은 보기·같은 교사·같은 상태, 항목 117 #10)
//   class     focus {term_id, view, t?, k}             → #/ws/class/:term/focus/:view?[t=교사&]k=리포트 구간 (view = teacher·class — 같은 까닭)
//             alerts·focus 줄 하나 {…, s}              → 위 주소 + &s=학생 (관리 대상에서 그 학생 줄만 — 줄을 누르면 전체 표가 열려 다시 찾던 것)
//   class     status {term_id, only}                   → #/ws/class/:term/status?only=1|0 (내 칸만 — 홈에서 연 길은 그 창이 기억한 고름보다 앞섬)
//   class     input {term_id, session_id, class_id}    → #/ws/class/:term/input/:session/:class (그 반·과목·회차 칸)
//   class     requests·incidents {term_id, id | st}    → #/ws/class/:term/<requests|incidents>?id=글 · ?st=todo|open (홈 '답하지 않은 특이사항·요청' — 그 글 · 처리 전/확인 전으로 거른 목록)
//   class     detail {term_id, todo, id?}              → #/ws/class/:term/detail?todo=1[&id=회차] (홈 '정할 것이 남은 수업' — 시간표 날짜별 회차를 그런 수업만 모아)
//   class     (없음) {term_id}                          → #/ws/class/:term (그 학기 첫 화면) · 학기 없음 → #/ws/class
//   class     detail {term_id, id}                     → #/ws/class/:term/detail?id=회차 (이어서 하기 '휴강 저장' 등 — 그 회차 줄)
//   class     calendar {term_id, ym}                   → #/ws/class/:term/calendar/:YYYY-MM (이어서 하기 '업무 일정 저장' — 그 달)
//   class     math·science·care·report·dash·summary … {term_id} → #/ws/class/:term/:screen (이어서 하기 — 줄 이름이 말하는 일을 하는 화면, 찾기 시험 아홉째)
//   mock      input·settings {id}                      → #/ws/mock/:id/<input|settings> · 시험 없음 → #/ws/mock
//   naesin    input {school_year?}                     → #/ws/naesin/input[?y=학년도] (여러 시험을 센 카드 — 성적 입력 첫 화면)
//   naesin    input {exam_id, center_id, school_year, subject, exam} → #/ws/naesin/input?c=&y=&s=&e= (이어서 하기 — 그 시험. 찾기 시험 여덟째: 번호를 버리고 다른 시험을 열었다)
//   naesin    input {…, blank}                         → 위 주소 + &b=센터 번호|all (홈 내신 판 — 점수 빈 줄만, 띠가 세는 범위 = 홈에서 고른 센터)
//   naesin    papers {school_year?}                    → #/ws/naesin/qlist[?y=학년도] (기출 시험 목록)
//   naesin    qinput {center_id, school_year, subject, level, school_id, grade, exam} → #/ws/naesin/qinput?c=&y=&s=&l=&sc=&g=&e= (실패한 AI 작업 — 그 시험의 문항 입력, 멈춘 분석 카드)
//   diag      grading {p, a}                           → #/ws/diag/grading?p=시험지&a=응시 (실패한 AI 작업 — 그 학생 채점 창)
//   admission exemplars                                → #/ws/record/exemplars (실패한 AI 작업 — 합격 사례 올리기)
//   students  {year} · {id}                            → #/ws/students?y=연도 · #/ws/students/:id
//   admission list · student {student_id}              → #/ws/record?g=none · #/ws/record/:student_id (입시 › 생기부, shared/core/admroute.ts)
//             list = 홈 '생기부 · 진단할 학생' 카드·할 일 → 생기부 목록을 '진단 전'으로 거른 채(두 작업공간 같은 주소 값, 뜻은 서버 카드와 같음 — A 파일만 있고 진단 없음 · B 진단 없음)
//   admission list {page, f}                           → #/ws/<essay|interview|apply>?y=all&f=칩 (홈 입시 할 일 세 묶음 '모두 보기' — 그 목록을 같은 조건의 빠른 거름 칩이 켜진 채, 항목 117 뼈대 5)
//             student {student_id, page, track_id}     → #/ws/essay/:학생/:등록 · #/ws/interview/:학생/:등록 · #/ws/apply?y=all&s=학생 (그 묶음의 학생 한 명 — 지원·합격은 그 학생 줄만 보이는 목록)
//             student {…, page: apply, year, done?}    → #/ws/apply?y=학년도&s=학생[&done=1] (이어서 하기 — 고친 그 학년도 줄 · 끝낸 등록은 '끝낸 학생도 보기'를 켠 채)
//   daily     day {d}                                  → #/ws/daily/day?d=날짜 (작업공간 B 일일보고 — 홈 '오늘 일일보고' 카드 · 이어서 하기의 그 날)
//             month {d}                                → #/ws/daily/month?d=날짜 (그 카드의 'n월 마감 전' — 그 달을 마감하는 월별 보고)
import { admHref, href, withQ } from "../../shared/core/route";

/** 홈 입시 할 일이 여는 목록(위 띠 입시 메뉴 중 생기부 말고 셋) */
const ADM_PAGES = new Set(["essay", "interview", "apply"]);
/** 보기를 주소로 받는 실전특강 화면과 그 보기(web class/alerts.ts MODE_OF · class/focus.ts focusMain 의 주소 칸) */
const VIEWS: Record<string, Set<string>> = { alerts: new Set(["teacher", "class", "all"]), focus: new Set(["teacher", "class"]) };

export interface Go { menu: string; screen?: string; params?: Record<string, string | number> }

const s = (v: string | number | undefined): string => (v == null ? "" : String(v));

/** 갈 곳 → 주소(#/…). 모르는 메뉴는 홈으로(누르면 늘 갈 곳이 있게).
 *  center = 홈 제목 옆에서 고른 센터: 센터로 나뉘는 목록(내신 · 기출 · 학생 · 입시)은 그 센터로 연다 — 카드 수는 그 센터 것인데 열면 다른 센터가 나오던 것 */
export function goHref(ws: string, g: Go, center = ""): string {
  const p = g.params ?? {};
  switch (g.menu) {
    case "admin":
      return withQ(href(ws, "admin", g.screen || "users"), { at: s(p.at) });
    case "class": {
      const term = s(p.term_id);
      if (!term) return href(ws, "class");
      if (g.screen === "input" && s(p.session_id) && s(p.class_id)) return href(ws, "class", term, "input", s(p.session_id), s(p.class_id));
      const q = { t: s(p.t), f: s(p.f), k: s(p.k), only: s(p.only), st: s(p.st), id: s(p.id), todo: s(p.todo), s: s(p.s) };
      if (g.screen && VIEWS[g.screen]?.has(s(p.view))) return withQ(href(ws, "class", term, g.screen, s(p.view)), q);
      if (g.screen === "calendar" && s(p.ym)) return href(ws, "class", term, "calendar", s(p.ym));
      return g.screen ? withQ(href(ws, "class", term, g.screen), q) : href(ws, "class", term);
    }
    case "mock":
      return (g.screen === "input" || g.screen === "settings") && s(p.id) ? href(ws, "mock", s(p.id), g.screen) : href(ws, "mock");
    case "naesin":
      if (g.screen === "qinput") {
        return withQ(href(ws, "naesin", "qinput"), { c: s(p.center_id), y: s(p.school_year), s: s(p.subject), l: s(p.level), sc: s(p.school_id), g: s(p.grade), e: s(p.exam) });
      }
      return withQ(href(ws, "naesin", g.screen === "papers" ? "qlist" : "input"), { c: s(p.center_id) || center, y: s(p.school_year), s: s(p.subject), e: s(p.exam), b: p.blank == null ? "" : s(p.blank || "all") });
    case "students":
      return s(p.id) ? href(ws, "students", s(p.id)) : withQ(href(ws, "students"), { y: s(p.year), c: center });
    case "admission": {
      const page = ADM_PAGES.has(s(p.page)) ? s(p.page) : "";
      if (g.screen === "student" && s(p.student_id)) {
        if ((page === "essay" || page === "interview") && s(p.track_id)) return href(ws, page, s(p.student_id), s(p.track_id));
        // 지원·합격 할 일(최종 합불 미입력 등)은 넣는 곳 — 그 학생 줄만 보이는 합격·링크 목록(찾기 시험 A35)
        return page === "apply" ? withQ(href(ws, "apply"), { y: s(p.year) || "all", s: s(p.student_id), done: s(p.done) }) : admHref(ws, s(p.student_id));
      }
      if (g.screen === "exemplars") return admHref(ws, "exemplars");
      if (g.screen === "list" && page) return withQ(href(ws, page), { y: "all", f: s(p.f), c: center });
      return g.screen === "list" ? withQ(admHref(ws), { g: "none", y: "all", c: center }) : admHref(ws);
    }
    case "diag":
      return withQ(href(ws, "diag", "grading"), { p: s(p.p), a: s(p.a) });
    case "daily":
      return withQ(href(ws, "daily", g.screen === "month" ? "month" : "day"), { d: s(p.d) });
    default:
      return href(ws, "home");
  }
}
