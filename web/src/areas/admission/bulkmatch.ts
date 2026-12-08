// 입시 › 일괄 업로드 — 파일 이름 → 학생 연결(bulk.ts 가 씀). 원본 생기부분석 화면 index.html(7f88baf) 820~824줄 build 안의 식과 같다.
// 품질 고치기 1차(점수표 6절 중간): 원본 대조 시험 tests/e2e/admission_compare.spec.ts 가 원본(tests/server/wadmission/bulk_original.js)과 무작위로 비교한다.
//   규칙: 파일 이름(빈칸 뺌)에 이름(빈칸 뺌)이 들어 있는 학생 중 가장 긴 이름만 → 여럿이면 학교 이름(짧게, 빈칸 뺌)이 파일 이름에 있는 학생이 하나일 때만 연결.
//   안내 글만 W-HUB 말투('직접 선택하세요' → '직접 고르세요', 52번 4-6 일부러 다름 — 뜻은 같음).
//   화면 상태(api)를 가져오지 않는 순수 함수만 둔다(Node 에서 읽히게).

/** 학교 표시: 끝의 '중학교' → '중'(원본 sch). state.ts 가 다시 내보내 입시 화면 모두가 쓴다 */
export const sch = (v: string): string => String(v || "").trim().replace(/\s+/g, " ").replace(/중학교$/, "중");

/** 빈칸 모두 빼기(원본 nm) */
export const nm = (s: string): string => String(s || "").replace(/\s+/g, "");

export function matchFile<T extends { id: string; name: string; school: string }>(fileName: string, students: T[]): { sid: string; hint: string } {
  const fn = nm(fileName);
  let c = students.filter((s) => fn.includes(nm(s.name)));
  const mx = Math.max(0, ...c.map((s) => nm(s.name).length));
  c = c.filter((s) => nm(s.name).length === mx);
  let hint = c.length ? "" : "파일명에서 학생 이름을 찾지 못했습니다";
  if (c.length > 1) { const n = c.filter((s) => s.school && fn.includes(nm(sch(s.school)))); hint = "동명이인이 있어 직접 고르세요"; c = n.length === 1 ? n : []; }
  return { sid: c.length === 1 ? c[0].id : "", hint };
}
