// 생기부분석 화면 index.html(GitHub 7f88baf, sha256 c1960629c1a3925f1a333c1e07fd1e2950eae5ee338df25cd9166078f7308b34) 의 일괄 업로드 파일 이름 → 학생 연결 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
//   433줄 sch · 677줄 nm · 820~824줄(build 안 files.map 의 몸통). 만든 것: tests/server/wadmission/make_ex_original.mjs.
//   끼운 것: 감싸는 함수 머리·export, 원본이 화면 상태에서 읽던 BULK.students 를 인자로 받는 자리.
// deno-lint-ignore-file
const sch = (v) => String(v || '').trim().replace(/\s+/g, ' ').replace(/중학교$/, '중');
const nm = (s) => String(s || '').replace(/\s+/g, '');
export function matchO(students, file) {
  const BULK = { students };
  const fn = nm(file.name); let c = BULK.students.filter((s) => fn.includes(nm(s.name)));
  const mx = Math.max(0, ...c.map((s) => nm(s.name).length)); c = c.filter((s) => nm(s.name).length === mx);
  let hint = c.length ? '' : '파일명에서 학생 이름을 찾지 못했습니다';
  if (c.length > 1) { const n = c.filter((s) => s.school && fn.includes(nm(sch(s.school)))); hint = '동명이인이 있어 직접 선택하세요'; c = n.length === 1 ? n : []; }
  return { file, sid: c.length === 1 ? c[0].id : '', hint, state: 'wait', msg: '' };
}
