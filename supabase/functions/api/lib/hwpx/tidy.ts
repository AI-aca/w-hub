// AI 원문·분석 결과의 작은 정리 — 서버(lib/exam_ai*.ts)와 한글 파일 작성기(builder·source)가 같이 쓴다.
//   cleanNo: 문항 번호 끝 마침표·앞뒤 공백('7.' → '7' · '서술형 1.' → '서술형 1'). 번호 표·리포트·한글 파일 번호 서식이 섞이지 않게.
//   stripTailPoints: 본문 끝의 배점 표기('… 값은? [4점]')가 points 와 같은 수이면 뺀다(한글 파일에 배점이 두 번 나오지 않게).
//     본문 중간의 수·점수 표현, points 와 다른 수, points 가 없는 문항의 표기는 그대로 둔다.

/** 문항 번호 정리: 띄어쓰기 하나로 · 앞뒤 공백 · 끝 마침표(. ． 。) 제거 */
export function cleanNo(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim().replace(/\s*[.．。]+$/, "").trim();
}

/** 배점 글('[4점]' · '4점' · '4.5') 의 수. 없으면 null */
export function pointsNum(v: unknown): number | null {
  const m = /\d+(?:\.\d+)?/.exec(String(v ?? ""));
  return m ? Number(m[0]) : null;
}

/** 글 끝의 배점 표기: [4점] (4점) ［4점］ （4점） 【4점】 <4점> — 괄호가 있는 것만 */
const TAIL_PTS = /\s*[[(［（【<〈]\s*(\d+(?:\.\d+)?)\s*점\s*[\])］）】>〉]\s*$/;

/** 본문 끝 배점 표기가 points 와 같은 수이면 뺀다. 다르거나 points 가 없으면 그대로 */
export function stripTailPoints(text: string, points: unknown): string {
  const p = pointsNum(points);
  if (p === null) return text;
  const m = TAIL_PTS.exec(text);
  return m && Number(m[1]) === p ? text.slice(0, m.index) : text;
}
