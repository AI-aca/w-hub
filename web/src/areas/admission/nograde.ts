// 입시 › 생기부 목록의 '빠진 학기' 칸(두 작업공간 같은 것 — 총괄 2027-01-01): 성적이 없는 학기를 채워 셈한 점수를 목록에서도 알 수 있게.
//   점수 셈 · 차례 · 거르기는 그대로. 성적이 하나도 없으면 '성적 없음', 일부만 없으면 '일부 성적 없음', 어느 학기인지는 마우스 글로(학생 화면 진단 기록과 같은 말).
import { html } from "lit-html";
import type { Col } from "../../shared/ui/table";
import { nw, ymd } from "../../shared/ui/ui";
import { type Last, noTermText, type Row } from "./state";

/** 작업공간 B 의 셈(서버 fillMissingGrades): 학생 화면 '성적 누락 안내'도 이 글을 쓴다 */
export const FO_FILL = "빈 학기는 다른 학기 성적으로 채우고, 채울 성적이 없으면 A 로 보고 셈한 점수입니다.";
/** 좁은 화면에서 접힐 때는 '일부 성적 / 없음' 두 줄까지만 */
const SOME = "일부 성적 없음";
export function noGradeOf(x: Last): { text: string; why: string } | null {
  const ts = x.no_terms ?? [];
  if (x.total == null || (!x.no_grade && !ts.length && !x.miss)) return null;
  const why = !ts.length ? (x.no_grade ? "반영할 성적이 생기부에 한 과목도 없어 만점으로 본 점수입니다." : "성적이 빠진 학기를 만점으로 본 점수입니다")
    : x.engine === "foreign" ? `${ts.join(" · ")} 성적이 없습니다. ${FO_FILL}` : noTermText(ts);
  return { text: x.no_grade ? "성적 없음" : SOME, why };
}
/** 목록의 날짜 칸: 좁은 화면(1280)에서 표가 넘칠 때만 '2027-01-01 / (금)' 두 줄 — 칸이 늘어 끝 칸(생기부 원본)이 카드 밖으로 나갔다 */
export const dayCell = (v: string) => { const [d, w] = ymd(v).split(" "); return html`${nw(d)} ${nw(w)}`; };
export const noTermCol: Col<Row> = {
  key: "nt", label: "빠진 학기", value: (r) => (r.last && noGradeOf(r.last) ? (r.last.no_grade ? 2 : 1) : null),
  cell: (r) => { const n = r.last && noGradeOf(r.last); return n ? html`<span class="chip warn" style="white-space:inherit" title=${n.why}><span>${n.text === SOME ? html`${nw("일부 성적")} 없음` : n.text}</span></span>` : ""; },
};
