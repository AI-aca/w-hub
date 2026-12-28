// 이름이 같은 학생을 가른 이름 글: '이름 (학교)' · '이름 (1)'. 구별 글(tags: 학생 번호 → 글)은 서버 lib/same_name.ts 한 곳이 만든다 — 화면은 번호를 세지 않는다.
/** 구별 글이 줄에 실려 온 자리(모의고사 응시 줄 · 내신 줄 · 학생 고르기) */
export const withTag = (name: string, tag?: string): string => [name, tag ?? ""].filter(Boolean).join(" ");
export const tagName = (tags: Record<string, string>, id: string, name: string): string => [name, tags[id] ?? ""].filter(Boolean).join(" ");
