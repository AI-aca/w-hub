// 홈페이지로 보내기(항목 99)에 더하는 유형 분포 · 문항별 표(원장님 12-29). 설정 WHUB_HOMEPAGE_QUESTION_DETAIL 이 on 일 때만 쓴다(기본 꺼짐 — homepage_push.ts loadHomepageConfig).
import { fail } from "./util.ts";
import { cleanUnit, countBy, publicContent, type Question } from "./paper_calc.ts";

const r1 = (x: number) => Math.round(x * 10) / 10;
/** 문항 리포트의 문항별 표 한 줄: 번호 · 난이도 · 형태 · 유형 · 단원 · 세부 내용(빈 값은 빈 글, 세부 내용이 없으면 note 칸을 뺌) */
export interface QuestionRow { no: string; difficulty: string; form: string; type: string; unit: string; note?: string }
/** 세부 내용에 학생 이름이 들어 있는 문항 번호. 두 글자 이름은 낱말 첫머리일 때만(다른 낱말 속 두 글자까지 걸리지 않게) */
export function namedRows(rows: QuestionRow[], names: string[]): string[] {
  const list = [...new Set(names.map((x) => x.replace(/\s+/g, "")).filter((x) => [...x].length >= 2))];
  const hit = (t: string) => list.some((x) => [...x].length > 2 ? t.replace(/\s+/g, "").includes(x) : t.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(x)));
  return rows.flatMap((r, i) => (r.note && hit(r.note) ? [r.no || `${i + 1}번째 줄`] : []));
}
/** 받는 쪽은 글 번호를 12자까지만, 글자 · 숫자로 시작하고 빈칸과 ( ) - . , · 만 섞인 것을 받는다 */
const NO_MAX = 12, NO_OK = /^[\p{L}\p{Nd}][\p{L}\p{Nd} ()\-.,·]*$/u;
/** 보낼 번호: 빈칸 여러 개는 하나로, 숫자 뒤의 마침표는 뗀다("13." → "13" — 받는 쪽은 "13." 을 13 과 다른 글 번호로 본다) */
export const sendNo = (no: string): string => no.trim().replace(/\s+/g, " ").replace(/^(\d+)\s*\.$/, "$1");
/** 받는 쪽이 같은 번호로 보는 값: 숫자 · 숫자 뒤 "번"은 정수로("01" · "1 번" = 1), 그 밖은 글자 그대로("서술형1" 과 "서술형 1" 은 다른 번호) */
const sameNo = (no: string): string => { const m = no.match(/^(\d+)\s*번?$/); return m ? String(BigInt(m[1])) : no; };
const some = (xs: string[]) => `${xs.slice(0, 10).join(", ")}${xs.length > 10 ? ` 밖 ${xs.length - 10}개` : ""}`;
/** 받는 쪽이 글 전체를 거절하는 번호를 먼저 막는다: 빈 번호 · 12자 넘음 · 받지 않는 글자 · 겹침. 번호는 sendNo 를 거친 값 */
function checkNos(nos: string[]): void {
  const blank = nos.flatMap((n, i) => (n.trim() ? [] : [`${i + 1}번째 줄`]));
  if (blank.length) fail(`문항 번호가 비어 있어 보내지 않았습니다(${some(blank)}). 번호를 적어 저장한 뒤 다시 보내 주세요.`, 400, "question_no_blank");
  const long = nos.flatMap((n, i) => (n.length > NO_MAX ? [`${i + 1}번째 줄`] : []));
  if (long.length) fail(`문항 번호가 ${NO_MAX}자를 넘어 보내지 않았습니다(${some(long)}). 번호를 ${NO_MAX}자까지로 줄여 저장한 뒤 다시 보내 주세요.`, 400, "question_no_long");
  const odd = nos.flatMap((n, i) => (NO_OK.test(n) ? [] : [`${i + 1}번째 줄`]));
  if (odd.length) fail(`문항 번호에 홈페이지가 받지 않는 글자가 있어 보내지 않았습니다(${some(odd)}). 번호는 글자나 숫자로 시작하고 빈칸 · 괄호 · - . , · 만 섞어 쓸 수 있습니다. 고쳐 저장한 뒤 다시 보내 주세요.`, 400, "question_no_char");
  const at = new Map<string, number[]>();
  nos.forEach((n, i) => { const k = sameNo(n); at.set(k, [...(at.get(k) ?? []), i + 1]); });
  const twice = [...at].filter(([, v]) => v.length > 1).map(([k, v]) => `${k} — ${v.join(" · ")}번째 줄`);
  if (twice.length) fail(`같은 문항 번호가 둘 이상 있어 보내지 않았습니다(${some(twice)}). 번호를 서로 다르게 고쳐 저장한 뒤 다시 보내 주세요. 서술형은 '서술형 1' 처럼 적어 주세요.`, 400, "question_no_twice");
}
export function detailOf(qs: Question[], names: string[]): { type_dist: { label: string; count: number; ratio: number }[]; questions: QuestionRow[] } {
  const questions = qs.map((q) => {
    const note = publicContent(q.content); // '[메모]' 뒤(내부 메모)는 나가지 않는다
    return { no: sendNo(q.no), difficulty: q.difficulty, form: q.form, type: q.qtype, unit: cleanUnit(q.unit), ...(note ? { note } : {}) };
  });
  checkNos(questions.map((q) => q.no));
  const bad = namedRows(questions, names);
  if (bad.length) fail(`세부 내용에 학생 이름과 같은 글자가 있어 보내지 않았습니다(문항 ${bad.slice(0, 10).join(", ")}${bad.length > 10 ? ` 밖 ${bad.length - 10}개` : ""}). 그 글자를 고친 뒤 다시 보내 주세요.`, 400, "student_name");
  return { type_dist: countBy(qs, "qtype").filter(([k]) => k !== "(미입력)").sort((x, y) => y[1] - x[1]).map(([label, count]) => ({ label, count, ratio: r1(count * 100 / qs.length) })), questions };
}
