// 시험지 사진·PDF 올려 분석 — 서버가 주는 점검 글(원문 점검 · AI 분석 결과 점검 · 확정 전 확인)을 선생님이 읽는 말로 바꿔 보인다.
//   서버 글(lib/exam_ai.ts analyzeOf · lib/exam_ai_qs.ts readChecks · lib/exam_ai_run.ts todoOf)에는 AI 응답의 칸 이름(question_format 등)과
//   쪽 열쇠(f1p2 = 1번 파일 2쪽)가 그대로 들어 있다. 뜻은 그대로 두고 화면에서만 바꾼다(확인 열쇠 todo key · 저장 값은 그대로).
import { AIS } from "./ai_state";

/** AI 응답 칸 이름 → 화면 이름 */
const FIELD_KO: Record<string, string> = {
  question_format: "형태", form: "형태", difficulty: "난이도", category: "범주", unit: "단원", content: "세부 내용", number: "번호", note: "메모",
  difficulty_reason: "난이도 까닭", source: "출처", qtype: "유형", variant: "변형 유무", questions: "문항 목록", shared: "공통 자료 목록", review: "확인 요청 목록",
};
const field = (k: string) => FIELD_KO[k] ?? "칸";

/** 쪽 열쇠(f1p2) → 'n쪽'(올린 차례 — 쪽 그림 보기 · 원문 쪽 고르기와 같은 번호). 모르는 열쇠는 'n번 파일 m쪽' */
export function pageName(key: string): string {
  const p = (AIS.got?.pages ?? []).find((x) => x.page_key === key);
  if (p) return `${p.seq}쪽`;
  const m = key.match(/^f(\d+)p(\d+)$/);
  return m ? `${m[1]}번 파일 ${m[2]}쪽` : key;
}
/** 쪽 열쇠 여럿 → 한 줄 '1, 2, 5~9쪽'(셋 넘게 이어지면 물결로 묶음). 목록에 없는 쪽은 'n번 파일 m쪽' 그대로 뒤에 붙인다 */
export function pageList(keys: string[]): string {
  const names = keys.map(pageName), n = names.map((s) => Number(s.match(/^(\d+)쪽$/)?.[1] ?? 0)).filter(Boolean).sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < n.length;) {
    let j = i;
    while (n[j + 1] === n[j] + 1) j++;
    if (j - i >= 2) runs.push(`${n[i]}~${n[j]}`); else for (let k = i; k <= j; k++) runs.push(String(n[k]));
    i = j + 1;
  }
  return [...(runs.length ? [`${runs.join(", ")}쪽`] : []), ...names.filter((s) => !/^\d+쪽$/.test(s))].join(", ");
}
/** AI 가 방향을 정하지 못한 쪽 안내 한 줄(없으면 빈 글). AI 가 남긴 까닭은 같은 것끼리 묶어 괄호에 */
export function orientLine(): string {
  const list = AIS.got?.checks?.orient ?? [];
  if (!list.length) return "";
  const why = new Map<string, string[]>();
  for (const o of list) if (o.note) why.set(o.note, [...(why.get(o.note) ?? []), o.page]);
  const notes = [...why].map(([t, p]) => `${pageList(p)} ${t}`).join(" · ");
  return `AI 가 방향을 못 정한 쪽: ${pageList(list.map((o) => o.page))}${notes ? `(${notes})` : ""}. [쪽 그림 보기]로 확인해 주세요.`;
}
const pageKeys = (s: string) => s.replace(/\bf\d+p\d+\b/g, (k) => pageName(k));

/** [바꿀 꼴, 바꾼 글] — 위에서부터 처음 맞는 것 하나 */
const RULES: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^id '[^']*' 은 보낸 문항에 없음$/, () => "읽은 시험지 문항 가운데 어느 것인지 이어지지 않음"],
  [/^id 가 없음$/, () => "어느 문항의 결과인지 표시가 없음"],
  [/^문항 결과가 객체가 아님$/, () => "문항 결과를 읽지 못함"],
  [/^content 가 비었거나 글자가 아님$/, () => "세부 내용이 비었거나 읽지 못함"],
  [/^unit '(.*)' 은 보낸 단원 목록에 없음$/, (m) => `단원 '${m[1]}' 은 단원 목록에 없음`],
  [/^uncertain 이 참·거짓이 아님$/, () => "확인 필요 표시를 읽지 못함"],
  [/^subject_check 값 '(.*)' 은 match·mismatch·unknown 이 아님$/, () => "AI 가 과목 확인 결과를 정해진 꼴로 주지 않음"],
  [/^scope_units 가 글자 목록이 아님$/, () => "AI 가 시험 범위 단원을 정해진 꼴로 주지 않음"],
  [/^([a-z_]+) 값 '(.*)' 은 정해진 값이 아님\((.*)\)$/, (m) => `${field(m[1])} '${m[2]}' 은 고를 수 있는 값이 아님(고를 수 있는 값: ${[...new Set(m[3].split("·"))].join("·")})`],
  [/^쪽 종류 '(.*)' 은 정해진 값이 아님$/, (m) => `쪽 종류 '${m[1]}' 은 알 수 없는 종류`],
  [/^쪽 종류\(kind\)가 없음$/, () => "쪽 종류가 없음"],
  [/^continued 가 참·거짓이 아님$/, () => "이어진 문항 표시를 읽지 못함"],
  [/^blocks 가 목록이 아님$/, () => "문항 내용을 읽지 못함"],
  [/^([a-z_]+) 가 목록이 아님$/, (m) => `${field(m[1])}을 읽지 못함`],
  [/^([a-z_]+) 가 글자가 아님$/, (m) => `${field(m[1])} 칸을 글로 읽지 못함`],
  [/^정해진 종류\(text·choices·box·table·figure\)가 아닌 블록 (\d+)개 — 한글 파일에서 빠짐$/, (m) => `글 · 선지 · 보기 · 표 · 그림이 아닌 조각 ${m[1]}개 — 한글 파일에서 빠짐`],
];
/** 서버 점검 글 하나(까닭) → 화면 글 */
export function plainReason(s: string): string {
  for (const [re, to] of RULES) { const m = s.match(re); if (m) return to(m); }
  return pageKeys(s);
}
/** 점검 줄의 번호 머리: '3' → '3번 ' · 번호가 없어 서버가 붙인 '2번째 결과' → 그대로 + ' ' */
export const numHead = (n: string | undefined) => !n ? "" : /번째 결과$/.test(n) ? `${n} ` : `${n}번 `;

/** 확정 전 확인 글(서버 todo text) → 화면 글 */
export function plainTodo(s: string): string {
  const an = s.match(/^AI 분석 응답 점검 (\d+)건\(키·자료형·허용값 — 위 '분석 응답 점검'\)$/);
  if (an) return `AI 분석 결과 점검 ${an[1]}건(위 빨간 줄 'AI 분석 결과 점검')`;
  const or = s.match(/^방향을 정하지 못한 쪽: (f\d+p\d+(?:, f\d+p\d+)*)$/);
  if (or) return `방향을 못 정한 쪽: ${pageList(or[1].split(", "))}`;
  return pageKeys(s);
}
