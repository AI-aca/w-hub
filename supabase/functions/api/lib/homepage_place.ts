// 홈페이지로 보내기: 보낼 글의 칸 자리(groups[1].rows[0].score · analysis.questions[1].note)를 쉬운 말로. 개인정보 검사와 받는 쪽 거절 안내가 같이 쓴다(homepage_push.ts)
/** 칸 이름 → 쉬운 말(받는 쪽 규격 2·3·6절의 칸). 모르는 칸은 칸 이름 그대로 */
const FIELD_KO: Record<string, string> = {
  title: "제목", summary: "요약", caption: "설명", criteria: "기준", body: "본문", school_name: "학교", grade: "학년", exam_name: "시험 이름", year: "학년도",
  semester: "학기", subject: "과목", center_id: "센터", analysis: "분석 내용", kind: "글 종류", consent_checked: "동의 확인", idempotency_key: "보내기 번호",
  groups: "명단 전체", name: "이름", school: "학교", score: "점수", label: "묶음 이름", rows: "명단 줄",
};
/** 기출 분석(analysis 아래)의 칸 · 그 줄 안의 칸 */
const PART_KO: Record<string, string> = {
  overview: "총평", difficulty: "상위 난이도 글", trend: "출제 경향", total_questions: "문항 수", unit_weights: "단원별 비중", form_dist: "형태 나눔", difficulty_dist: "난이도 나눔",
  type_dist: "유형 분포", questions: "문항별 표",
};
const CELL_KO: Record<string, string> = {
  no: "번호", difficulty: "난이도", form: "형태", type: "유형", unit: "단원", note: "세부 내용", weight: "비중", level: "난이도", label: "이름", count: "문항 수", ratio: "비율",
};
/** 표에서 자기 칸만 읽는다(constructor·__proto__ 처럼 물려받은 이름이 코드로 와도 표 밖 값이 글에 섞이지 않게) */
export const ko = (t: Record<string, string>, k: string): string | undefined => (Object.hasOwn(t, k) ? t[k] : undefined);
/** 자리를 읽는 데 쓰는 칸만 */
export interface Placed { kind?: string; groups?: { label: string }[]; analysis?: { questions?: { no: string }[] } }

/** 문항별 표의 몇 번째 줄(i 는 0부터)인지. 문항 번호는 세 자리까지의 숫자일 때만 적는다(번호 칸에 적힌 이름 · 전화번호가 안내에 나오지 않게) */
export const plainNo = (no: string): boolean => /^\d{1,3}\s?번?$/.test(no);
export const lineOf = (i: number, part = "문항별 표"): string => `${part} ${i + 1}번째 줄`;
/** 칸 자리 → 쉬운 말. 명단 자리는 보낸 본문의 묶음 이름·줄 번호로(받는 쪽 4절: 번호는 보낸 순서). 줄의 값(이름·학교)은 읽지 않는다.
 *  기출 분석은 문항 번호와 몇 번째 줄인지로(번호는 plainNo 일 때만) */
export function placeKo(f: string, p: Placed): string {
  const a = /^analysis\.([a-z_]+)(?:\[(\d+)\](?:\.([a-z_]+))?)?$/.exec(f), part = a && ko(PART_KO, a[1]);
  if (a && part) {
    if (a[2] == null) return part;
    const i = Number(a[2]), no = a[1] === "questions" ? String(p.analysis?.questions?.[i]?.no ?? "") : "";
    const row = plainNo(no) ? `문항 ${no}(${i + 1}번째 줄)` : lineOf(i, part);
    return a[3] ? `${row}의 ${ko(CELL_KO, a[3]) ?? a[3]}` : row;
  }
  if (f === "summary" && p.kind === "exam_analysis") return "총평 첫 줄"; // 요약은 총평 첫 줄에서 만든다 — 화면에 요약 칸이 없다
  const m = /^groups\[(\d+)\](?:\.(label|rows)(?:\[(\d+)\](?:\.([a-z_]+))?)?)?$/.exec(f);
  if (!m) return ko(FIELD_KO, f) ?? f;
  const i = Number(m[1]), label = p.kind === "exam_honors_list" ? p.groups?.[i]?.label : undefined;
  const grp = `${label ?? `${i + 1}번째`} 묶음`;
  if (m[2] === "label") return `${grp} 이름`;
  if (m[2] === "rows" && m[3] == null) return `${grp} 명단`;
  if (m[3] == null) return grp;
  const row = `${grp} ${Number(m[3]) + 1}번째 줄`;
  return m[4] ? `${row} ${ko(FIELD_KO, m[4]) ?? m[4]}` : row;
}
