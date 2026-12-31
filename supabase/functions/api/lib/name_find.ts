// 사람이 적은 이름 글로 학생 찾기: 새 꼴('이름 (2)' · '이름 (학교)' · '이름 (학교 · 2)') · 옛 꼴('이름2' = 저장된 동명 번호) · 이름만. 띄어쓰기는 보지 않는다.
//   괄호 안의 숫자는 차례(lib/same_name.ts 가 센 번호)이고 괄호 없는 숫자는 저장된 번호라, 숫자가 같아도 다른 학생일 수 있다(총괄 12-29).
//   화면(web shared/core/name_find.ts)도 같은 규칙이다 — 고치면 둘 다 고친다(tests/server/name_find_test.ts 가 같은 답인지 본다).
export interface Findable { name: string; name_no: number; /** 구별 글 '(…)' 또는 빈 글 */ tag: string }
export const squash = (v: unknown): string => String(v ?? "").replace(/\s+/g, "");
/** 끝의 괄호를 떼어 [이름, 괄호 안 낱말들]. 괄호가 없으면 낱말들 = null */
export function splitTag(q: string): { base: string; parts: string[] | null } {
  const m = /^(.+?)\(([^()]*)\)$/.exec(squash(q));
  return m ? { base: m[1], parts: m[2].split("·").filter(Boolean) } : { base: squash(q), parts: null };
}
/** 글이 바로 이 학생을 가리킬 수 있는가. 여럿이 맞으면 부르는 쪽이 고르지 않는다 */
export function isNamed(q: string, s: Findable): boolean {
  const full = squash(q), name = squash(s.name), { base, parts } = splitTag(q);
  if (full === name || (s.name_no > 0 && full === `${name}${s.name_no}`)) return true;
  if (!parts?.length || base !== name) return false;
  const has = splitTag(`${s.name}${s.tag}`).parts ?? [];
  return parts.every((p) => has.includes(p));
}
/** 구별 글에서 옆 칸에 보이는 학교를 뺀 나머지(센터 · 번호) — 화면 shared/core/same_name.ts 의 tagOf 와 같은 답 */
export function tagRest(tag: string, school: string): string {
  const body = tag.slice(1, -1), s = school || "학교 없음", left = body === s ? "" : body.startsWith(`${s} · `) ? body.slice(s.length + 3) : body;
  return left && `(${left})`;
}
