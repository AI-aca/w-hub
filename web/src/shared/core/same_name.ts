// 이름이 같은 학생을 가른 이름 글: '이름 (학교)' · '이름 (1)'. 구별 글(tags: 학생 번호 → 글)은 서버 lib/same_name.ts 한 곳이 만든다 — 화면은 번호를 세지 않는다.
import { isNamed } from "./name_find.ts"; // .ts = 서버 시험(name_find_test.ts)도 이 파일을 부름

/** 줄에 실려 온 구별 글(same_tag)로 이름을 만든다. 칸이 없으면 옛 서버의 답 — 저장된 번호를 붙이던 옛 꼴 그대로 */
export const shownName = (r: { name: string; name_no?: number | null; same_tag?: string }): string =>
  r.same_tag === undefined ? r.name + (r.name_no ? ` (${r.name_no})` : "") : withTag(r.name, r.same_tag);
/** 찾는 글이 바로 이 학생을 가리키는가: 보이는 이름('이름 (2)') · 옛 꼴('이름2') · 이름만. 이름 일부로 찾는 거르기에 더해 쓴다 */
export const namedAs = (q: string, r: { name: string | null; name_no?: number | null; same_tag?: string }): boolean =>
  !!r.name && isNamed(q, { name: r.name, name_no: r.name_no ?? 0, tag: r.same_tag ?? "" });
/** 구별 글이 줄에 실려 온 자리(모의고사 응시 줄 · 내신 줄 · 학생 고르기) */
export const withTag = (name: string, tag?: string): string => [name, tag ?? ""].filter(Boolean).join(" ");
export const tagName = (tags: Record<string, string>, id: string, name: string): string => [name, tags[id] ?? ""].filter(Boolean).join(" ");
/** 구별 글에서 옆 칸에 이미 보이는 것(학교 · 센터)을 뺀 나머지. undefined = 그 칸이 없음, 빈 글 = 칸은 있는데 값이 없음 */
function rest(full: string, school?: string, center?: string | null): string {
  let body = full.slice(1, -1);
  for (const [own, none] of [[school, "학교 없음"], [center, "센터 없음"]] as const) {
    if (own === undefined) continue;
    const s = own || none;
    if (body === s) return "";
    if (body.startsWith(`${s} · `)) body = body.slice(s.length + 3);
  }
  return body && `(${body})`;
}
/** 표의 이름 칸: 같은 줄에 '학교' · '센터' 칸이 따로 있으면 그것은 이름에 다시 붙이지 않는다(총괄 msg_f3b0d83b470b). own = 옆 칸에 보이는 값 */
export const shownIn = (r: { name: string; name_no?: number | null; same_tag?: string }, own: { school?: string; center?: string | null }): string =>
  r.same_tag === undefined ? shownName(r) : withTag(r.name, rest(r.same_tag, own.school, own.center));
/** 구별 글만. school = 표에 '학교' 칸이 따로 있을 때 그 칸의 학교(빈 글이면 학교 없음) — 칸에 보이는 학교는 빼고 센터 · 번호만 남긴다 */
export const tagOf = (tags: Record<string, string>, id: string, school?: string): string => rest(tags[id] ?? "", school);
