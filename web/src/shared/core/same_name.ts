// 이름이 같은 학생을 가른 이름 글: '이름 (학교)' · '이름 (1)'. 구별 글(tags: 학생 번호 → 글)은 서버 lib/same_name.ts 한 곳이 만든다 — 화면은 번호를 세지 않는다.
/** 구별 글이 줄에 실려 온 자리(모의고사 응시 줄 · 내신 줄 · 학생 고르기) */
export const withTag = (name: string, tag?: string): string => [name, tag ?? ""].filter(Boolean).join(" ");
export const tagName = (tags: Record<string, string>, id: string, name: string): string => [name, tags[id] ?? ""].filter(Boolean).join(" ");
/** 구별 글만. school = 표에 '학교' 칸이 따로 있을 때 그 칸의 학교(빈 글이면 학교 없음) — 칸에 보이는 학교는 빼고 센터 · 번호만 남긴다 */
export function tagOf(tags: Record<string, string>, id: string, school?: string): string {
  const full = tags[id] ?? "", body = full.slice(1, -1), sc = school || "학교 없음";
  return school === undefined ? full : body === sc ? "" : body.startsWith(`${sc} · `) ? `(${body.slice(sc.length + 3)})` : full;
}
