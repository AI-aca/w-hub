// 홈 조회(homeData)의 갈 곳(go = { menu, screen?, params? }) → 새 주소. 서버 쪽 정의: supabase/functions/api/areas/core/home.ts ·
// lib/home_recent.ts (docs/홈화면_조회.md 1절 표). 서버가 주는 go 의 모든 경우를 여기 한 곳에서 지금 화면 주소로 바꾼다.
//   admin     users                                    → #/ws/admin/users
//   class     status·alerts·focus {term_id}            → #/ws/class/:term/:screen
//   class     input {term_id, session_id, class_id}    → #/ws/class/:term/input/:session/:class (그 반·과목·회차 칸)
//   class     (없음) {term_id}                          → #/ws/class/:term (그 학기 첫 화면) · 학기 없음 → #/ws/class
//   mock      input {id}                               → #/ws/mock/:id/input · 시험 없음 → #/ws/mock
//   naesin    input {school_year?|exam_id?}            → #/ws/naesin/input[?y=학년도] (시험 번호만 오면 성적 입력 첫 화면)
//   naesin    papers {school_year?}                    → #/ws/naesin/qlist[?y=학년도] (기출 시험 목록)
//   students  {year} · {id}                            → #/ws/students?y=연도 · #/ws/students/:id
//   admission list · student {student_id}              → #/ws/record?g=none · #/ws/record/:student_id (입시 › 생기부, shared/core/admroute.ts)
//             list = 홈 '진단 전 입시 학생' 카드·할 일 → 생기부 목록을 '진단 전'으로 거른 채(두 작업공간 같은 주소 값, 뜻은 서버 카드와 같음 — A 파일만 있고 진단 없음 · B 진단 없음)
import { admHref, href, withQ } from "../../shared/core/route";

export interface Go { menu: string; screen?: string; params?: Record<string, string | number> }

const s = (v: string | number | undefined): string => (v == null ? "" : String(v));

/** 갈 곳 → 주소(#/…). 모르는 메뉴는 홈으로(누르면 늘 갈 곳이 있게) */
export function goHref(ws: string, g: Go): string {
  const p = g.params ?? {};
  switch (g.menu) {
    case "admin":
      return href(ws, "admin", g.screen || "users");
    case "class": {
      const term = s(p.term_id);
      if (!term) return href(ws, "class");
      if (g.screen === "input" && s(p.session_id) && s(p.class_id)) return href(ws, "class", term, "input", s(p.session_id), s(p.class_id));
      return g.screen ? href(ws, "class", term, g.screen) : href(ws, "class", term);
    }
    case "mock":
      return g.screen === "input" && s(p.id) ? href(ws, "mock", s(p.id), "input") : href(ws, "mock");
    case "naesin":
      return withQ(href(ws, "naesin", g.screen === "papers" ? "qlist" : "input"), { y: s(p.school_year) });
    case "students":
      return s(p.id) ? href(ws, "students", s(p.id)) : withQ(href(ws, "students"), { y: s(p.year) });
    case "admission":
      if (g.screen === "student" && s(p.student_id)) return admHref(ws, s(p.student_id));
      return g.screen === "list" ? withQ(admHref(ws), { g: "none", y: "all" }) : admHref(ws);
    default:
      return href(ws, "home");
  }
}
