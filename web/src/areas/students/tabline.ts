// 탭 이름 아래 한 줄(뼈대 확정 3절): 그 일의 지금 상태, 기록이 없으면 흐리게 '기록 없음'·'대상 아님'.
// 값은 학생 기본 응답(studentGet)의 summary 하나에서만 — 화면을 열 때 탭 조회 셋을 다 부르지 않는다(원장님 결정, 서버 lib/student_summary.ts).
// summary 의 묶음이 null(= 그 영역을 볼 수 없음)이면 그 탭은 숨긴다(권한 없는 탭만 숨김). 흐리게는 자리를 지킨다.
import type { App } from "../../shell/app";
import { kstDay } from "../../shared/core/kst";
import type { AdmSum, TabSummary } from "./state";
import { passWord } from "../../shared/ui/adm_school";

export type TabKey = "info" | "mock" | "naesin" | "diag" | "class" | "record" | "essay" | "interview" | "apply";
export const ADM: readonly TabKey[] = ["record", "essay", "interview", "apply"];
const UNSET = "지원학교 미정";

/** 탭 한 칸의 한 줄: dim = 흐리게(기록 없음 · 생기부 진단만 · 참고용 학생), line = 보일 글(없으면 "") */
export interface TabLine { hidden: boolean; dim: boolean; line: string }

/** 저장 시각(서버는 UTC 시각 글) → 한국 날짜 "월.일". 글을 앞에서 자르면 한국 아침 9시 전에 한 일이 전날로 보였다(작업공간 B 걷기에서 찾음 — 화면 다른 곳은 12-22, 탭은 12.21) */
const md = (at: string | null) => {
  if (!at) return "";
  const d = new Date(at), day = /^\d{4}-\d{2}-\d{2}$/.test(at) || Number.isNaN(d.getTime()) ? at : kstDay(d);
  return `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`;
};
/** 작업공간 A '생기부 진단만'(입시 관리 끔): 자소서·면접·지원·합격은 대상 아님. 참고용 학생: 자소서·면접은 대상 아님(작업공간 B 는 지원·합격도) */
const recOnly = (app: App, t: AdmSum, key: TabKey) => (app.ws !== "yonsei" && t.work_manage === false) || (t.is_reference === true && (app.ws === "yonsei" || key !== "apply"));
const hasEssay = (t: AdmSum) => !!t.essay_at || t.essay_status !== "작성전";
const res = (t: AdmSum) => [t.result_1st, t.result_2nd, t.result_final, t.gifted_school, t.gifted_1st, t.gifted_2nd, t.gifted_final].some(Boolean)
  || (!!t.target && t.target !== UNSET);

export function tabLine(app: App, sum: TabSummary | undefined, key: TabKey): TabLine {
  const none = (line: string): TabLine => ({ hidden: false, dim: true, line });
  const ok = (line: string): TabLine => ({ hidden: false, dim: false, line });
  if (key === "info" || !sum) return ok("");
  if (key === "mock") {
    const m = sum.mock;
    if (!m) return { hidden: true, dim: false, line: "" };
    return m.n ? ok(`${m.n}회 응시`) : none("기록 없음");
  }
  if (key === "naesin") {
    const n = sum.naesin;
    if (!n) return { hidden: true, dim: false, line: "" };
    return n.n && n.last ? ok(`${n.last.school_year} ${n.last.semester}학기 ${n.last.period}`) : none("기록 없음");
  }
  if (key === "diag") {
    const g = sum.diag;
    if (!g) return { hidden: true, dim: false, line: "" };
    return g.n ? ok(g.last ? `${g.n}회 · ${md(g.last)}` : `${g.n}회`) : none("기록 없음");
  }
  if (key === "class") {
    const c = sum.class;
    if (!c) return { hidden: true, dim: false, line: "" };
    return c.n ? ok(c.now || "수강 끝") : none("기록 없음");
  }
  const a = sum.admission;
  if (!a) return { hidden: true, dim: false, line: "" };
  if (!a.registered || !a.tracks.length) return none("입시 명단에 없음");
  const ts = a.tracks; // 입시 학년도 늦은 차례(서버)
  if (key === "record") {
    const t = ts.find((x) => x.diag_at || x.files > 0);
    if (!t) return none("기록 없음");
    return ok(t.diag_at ? `진단 ${md(t.diag_at)}` : `파일 ${t.files}개 · 진단 전`);
  }
  const mine = ts.filter((t) => !recOnly(app, t, key));
  if (!mine.length) return none(ts.some((t) => app.ws !== "yonsei" && t.work_manage === false) ? "생기부 진단만" : "참고용 학생");
  if (key === "essay") {
    const t = mine.find(hasEssay);
    if (!t) return none("기록 없음");
    return ok(t.essay_at ? `저장 ${md(t.essay_at)}` : t.essay_status);
  }
  if (key === "interview") {
    const t = mine.find((x) => x.iq_sets > 0);
    return t ? ok(`질문 ${t.iq}개`) : none("기록 없음");
  }
  const t = mine.find(res);
  if (!t) return none("기록 없음");
  const fin = t.result_1st === "불" ? "불" : t.result_final;
  if (fin || t.result_1st) return ok(fin ? `최종 ${passWord(fin)}` : `서류 ${passWord(t.result_1st as string)}`);
  if (t.target && t.target !== UNSET) return ok(t.target);
  // 영재학교만 넣은 학생: 합불이 있으면 합불, 없으면 학교 이름(합불이 하나도 없는데 '결과 있음'이라고 나왔다)
  const g = t.gifted_1st === "불" || t.gifted_2nd === "불" ? "불" : t.gifted_final;
  return ok(g === "합" || g === "불" ? `영재학교 최종 ${passWord(g)}` : t.gifted_2nd === "합" ? "영재학교 2차 합격" : t.gifted_1st === "합" ? "영재학교 1차 합격" : t.gifted_school || "결과 있음");
}
