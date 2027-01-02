// 홈페이지로 보내기(항목 99)에 더하는 유형 분포 · 문항별 표(원장님 12-29). 설정 WHUB_HOMEPAGE_QUESTION_DETAIL 이 on 일 때만 쓴다(기본 꺼짐 — homepage_push.ts loadHomepageConfig). 나가는 칸의 학생 이름 막기(checkNames)는 늘 쓴다
import { fail } from "./util.ts";
import { josa } from "./josa.ts";
import { lineOf, plainNo } from "./homepage_place.ts";
import { cleanUnit, type CodeKind, countBy, KIND_LABEL, publicContent, type Question } from "./paper_calc.ts";

const r1 = (x: number) => Math.round(x * 10) / 10;
/** 문항 리포트의 문항별 표 한 줄: 번호 · 난이도 · 형태 · 유형 · 단원 · 세부 내용(빈 값은 빈 글, 세부 내용이 없으면 note 칸을 뺌) */
export interface QuestionRow { no: string; difficulty: string; form: string; type: string; unit: string; note?: string }
/** 글에 학생 이름이 있는지 보는 함수. 이름 뒤에 붙인 숫자(같은 이름 구별)와 빈칸은 떼고 본다.
 *  세 글자부터: 붙어 있으면 어디서든, 띄어 썼으면 낱말 첫머리에서 시작할 때만(긴 총평에서 낱말 둘에 걸친 글자까지 걸리지 않게). 두 글자: 낱말 첫머리일 때만 */
function nameFinder(names: string[]): (t: string) => boolean {
  const list = [...new Set(names.map((x) => x.replace(/\(\d+\)$/, "").replace(/\d+$/, "").replace(/\s+/g, "")).filter((x) => [...x].length >= 2))];
  const esc = (c: string) => c.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
  const apart = (t: string, x: string) => new RegExp(`(?<![\\p{L}\\p{N}])${[...x].map(esc).join("\\s*")}`, "u").test(t);
  return (t) => {
    const flat = t.replace(/\s+/g, ""), words = t.split(/[^\p{L}\p{N}]+/u);
    return list.some((x) => flat.includes(x) && ([...x].length > 2 ? t.includes(x) || apart(t, x) : words.some((w) => w.startsWith(x))));
  };
}
/** 안내에 적는 문항 이름: 번호(세 자리까지의 숫자일 때만), 아니면 몇 번째 줄인지 */
const rowName = (no: string, i: number): string => (plainNo(no) ? `문항 ${no}` : lineOf(i));
/** 나가는 칸에 그 센터 학생 이름이 있으면 어느 칸인지 알리고 막는다(이름은 안내에 적지 않음). 총평 · 형태 · 난이도 · 단원은 늘, 번호 · 유형 · 세부 내용은 문항별 표를 보낼 때(detail)만 나간다.
 *  선택 목록에 있는 값은 보지 않는다 — 이름과 글자가 같아도 고칠 길이 없다 */
export function checkNames(qs: Question[], comment: string, names: string[], codes: (k: CodeKind) => string[], detail: boolean): void {
  const hit = nameFinder(names), at = comment.split(/\r?\n/).flatMap((t, i) => (hit(t) ? [`총평 ${i + 1}번째 줄`] : []));
  const picks = (["difficulty", "form", "qtype", "unit"] as const).filter((k) => detail || k !== "qtype").map((k) => ({ k, known: new Set(codes(k)) }));
  qs.forEach((q, i) => {
    const row = rowName(sendNo(q.no), i);
    if (detail && hit(q.no)) at.push(`${row}의 번호`);
    for (const { k, known } of picks) if (!known.has(q[k]) && hit(q[k])) at.push(`${row}의 ${KIND_LABEL[k]}`);
    if (detail && hit(publicContent(q.content))) at.push(`${row}의 세부 내용`);
  });
  if (at.length) fail(`학생 이름과 같은 글자가 있어 보내지 않았습니다(${some(at)}). 그 글자를 고친 뒤 다시 보내 주세요.`, 400, "student_name");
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
  const out = nos.flatMap((n, i) => { const k = sameNo(n); return /^\d+$/.test(k) && (BigInt(k) < 1n || BigInt(k) > 200n) ? [`${i + 1}번째 줄`] : []; });
  if (out.length) fail(`숫자로 된 문항 번호는 1부터 200까지만 보낼 수 있어 보내지 않았습니다(${some(out)}). 번호를 고쳐 저장한 뒤 다시 보내 주세요.`, 400, "question_no_range");
  const at = new Map<string, number[]>();
  nos.forEach((n, i) => { const k = sameNo(n); at.set(k, [...(at.get(k) ?? []), i + 1]); });
  const twice = [...at].filter(([, v]) => v.length > 1).map(([k, v]) => `${k} — ${v.join(" · ")}번째 줄`);
  if (twice.length) fail(`같은 문항 번호가 둘 이상 있어 보내지 않았습니다(${some(twice)}). 번호를 서로 다르게 고쳐 저장한 뒤 다시 보내 주세요. 서술형은 '서술형 1' 처럼 적어 주세요.`, 400, "question_no_twice");
}
/** 받는 쪽의 글자 수 한도. 한 칸이라도 넘으면 글 전체가 거절된다 — 잘라서 보내지 않고 어느 칸인지 알린다 */
const ROW_MAX: [Exclude<keyof QuestionRow, "no">, string, number][] = [["difficulty", "난이도", 10], ["form", "형태", 30], ["type", "유형", 30], ["unit", "단원", 60], ["note", "세부 내용", 300]];
const COMMENT_MAX = 2000;
const over = (what: string, max: number, n: number) => `${josa(what, "이")} ${max.toLocaleString()}자를 넘습니다(지금 ${n.toLocaleString()}자)`;
const tooLong = (xs: string[]) => fail(`홈페이지가 받는 글자 수를 넘어 보내지 않았습니다. ${some(xs)}. 줄여 저장한 뒤 다시 보내 주세요.`, 400, "too_long");
function checkRows(rows: QuestionRow[]): void {
  const xs = rows.flatMap((r, i) => ROW_MAX.flatMap(([k, what, max]) => { const n = (r[k] ?? "").length; return n > max ? [`${rowName(r.no, i)}의 ${over(what, max, n)}`] : []; }));
  if (xs.length) tooLong(xs);
}
/** 총평(내부 메모를 뗀 글)은 문항별 표를 끄고 보낼 때도 본다 */
export function checkComment(comment: string): void { if (comment.length > COMMENT_MAX) tooLong([over("총평", COMMENT_MAX, comment.length)]); }
/** 나눔 줄이 받는 쪽 한도(max)를 넘으면 앞 max-1 줄 + '그 외'(나머지를 더한 값). 이미 '그 외'라는 값이 있으면 그 줄에 합친다 */
export function foldRest(xs: [string, number][], max: number): [string, number][] {
  if (xs.length <= max) return xs;
  const top = xs.filter(([k]) => k !== "그 외").slice(0, max - 1), sum = (a: [string, number][]) => a.reduce((n, [, c]) => n + c, 0);
  return [...top, ["그 외", sum(xs) - sum(top)]];
}
export function detailOf(qs: Question[]): { type_dist: { label: string; count: number; ratio: number }[]; questions: QuestionRow[] } {
  const questions = qs.map((q) => {
    const note = publicContent(q.content); // '[메모]' 뒤(내부 메모)는 나가지 않는다
    return { no: sendNo(q.no), difficulty: q.difficulty, form: q.form, type: q.qtype, unit: cleanUnit(q.unit), ...(note ? { note } : {}) };
  });
  checkNos(questions.map((q) => q.no));
  checkRows(questions);
  return { type_dist: foldRest(countBy(qs, "qtype").filter(([k]) => k !== "(미입력)").sort((x, y) => y[1] - x[1]), 10).map(([label, count]) => ({ label, count, ratio: r1(count * 100 / qs.length) })), questions };
}
