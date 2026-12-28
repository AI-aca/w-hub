// 같은 이름 학생 시험 자료(모의고사 · 내신이 같이 씀). 모두 지어낸 이름 · 학교. 센터는 자리 번호(0 · 1)로만 적고 부르는 시험이 실제 시험 DB 의 센터를 잇는다.
//   번호(no) = 저장된 번호(people.students.name_no). 만든 길에 따라 0 · 1 · 2(학생 등록) 또는 0 · 2 · 3(내신 새 학생)으로 매겨져 있다.
//   old = 옛 꼴(이름 + 저장된 번호) · now = 새 꼴(명부 전체에서, 이름 · 학교 · 센터가 모두 같은 학생 안의 저장된 번호 차례. 보관한 학생도 센다)
export interface Twin { key: string; name: string; no: number; school: string; at: 0 | 1; status?: "archived"; old: string; now: string }
const G = "가상가중", N = "가상나중";
export const TWINS: Twin[] = [
  // 번호 0 · 1: 옛 "쌍영일1" = 둘째, 새 "쌍영일 (1)" = 첫째 — 숫자가 같아도 다른 학생
  { key: "a0", name: "쌍영일", no: 0, school: G, at: 0, old: "쌍영일", now: "쌍영일 (1)" },
  { key: "a1", name: "쌍영일", no: 1, school: G, at: 0, old: "쌍영일1", now: "쌍영일 (2)" },
  // 번호 0 · 2: 옛 "쌍영이2" 와 새 "쌍영이 (2)" 가 우연히 같은 학생
  { key: "b0", name: "쌍영이", no: 0, school: G, at: 0, old: "쌍영이", now: "쌍영이 (1)" },
  { key: "b2", name: "쌍영이", no: 2, school: G, at: 0, old: "쌍영이2", now: "쌍영이 (2)" },
  // 번호 0 · 1 · 2: 옛 "셋영일이2" = 셋째, 새 "셋영일이 (2)" = 둘째
  { key: "c0", name: "셋영일이", no: 0, school: G, at: 0, old: "셋영일이", now: "셋영일이 (1)" },
  { key: "c1", name: "셋영일이", no: 1, school: G, at: 0, old: "셋영일이1", now: "셋영일이 (2)" },
  { key: "c2", name: "셋영일이", no: 2, school: G, at: 0, old: "셋영일이2", now: "셋영일이 (3)" },
  // 첫째를 보관: 남은 학생의 차례가 당겨지지 않아야 한다
  { key: "d0", name: "쌍보관", no: 0, school: G, at: 0, status: "archived", old: "쌍보관", now: "쌍보관 (1)" },
  { key: "d1", name: "쌍보관", no: 1, school: G, at: 0, old: "쌍보관1", now: "쌍보관 (2)" },
  // 학교만 다름(번호까지 같음 — 지금 가져오기는 '여럿이라 정할 수 없음') · 센터만 다름
  { key: "e0", name: "쌍학교", no: 0, school: G, at: 0, old: "쌍학교", now: `쌍학교 (${G})` },
  { key: "e1", name: "쌍학교", no: 0, school: N, at: 0, old: "쌍학교", now: `쌍학교 (${N})` },
  { key: "f0", name: "쌍센터", no: 0, school: G, at: 0, old: "쌍센터", now: "쌍센터 (센터0)" },
  { key: "f1", name: "쌍센터", no: 0, school: G, at: 1, old: "쌍센터", now: "쌍센터 (센터1)" },
  // 이름 자체가 숫자로 끝남 · 그 숫자를 번호로 읽으면 다른 학생이 되는 짝(숫자이름1 = 이름 그대로인 g1 과 번호 1 인 g3)
  { key: "g13", name: "숫자끝13", no: 0, school: G, at: 0, old: "숫자끝13", now: "숫자끝13" },
  { key: "g1", name: "숫자이름1", no: 0, school: G, at: 0, old: "숫자이름1", now: "숫자이름1" },
  { key: "g2", name: "숫자이름", no: 0, school: G, at: 0, old: "숫자이름", now: "숫자이름 (1)" },
  { key: "g3", name: "숫자이름", no: 1, school: G, at: 0, old: "숫자이름1", now: "숫자이름 (2)" },
  // 이름이 하나뿐인 학생: 아무것도 붙지 않음
  { key: "h0", name: "홀로가상", no: 0, school: G, at: 0, old: "홀로가상", now: "홀로가상" },
];
/** 새 꼴의 센터 자리를 실제 센터 이름으로 */
export const nowOf = (t: Twin, centers: [string, string]): string => t.now.replace(/센터([01])\)/, (_, i) => `${centers[Number(i)]})`);
/** 글 → 가리켜야 할 학생. 빈 글자 = 골라서는 안 됨(두 뜻이 갈리거나 여럿). 괄호 없는 숫자 = 저장된 번호, 괄호 숫자 = 차례 */
export const READS: [string, string][] = [
  ["쌍영일1", "a1"], ["쌍영일 (1)", "a0"], ["쌍영일 (2)", "a1"], ["쌍영이2", "b2"], ["쌍영이 (2)", "b2"],
  ["셋영일이2", "c2"], ["셋영일이 (2)", "c1"], ["셋영일이(3)", "c2"], ["쌍보관 (2)", "d1"], ["쌍학교", ""], [`쌍학교 (${N})`, "e1"],
  ["숫자끝13", "g13"], ["숫자이름1", ""], ["숫자이름 (2)", "g3"], ["홀로가상", "h0"], ["쌍영일 (9)", ""],
];
/** 넣기: put 은 학생 한 줄을 명부에 바로 넣고 번호를 돌려준다(시험 DB 전용). 돌려줌 = key → 학생 번호 */
export async function seedTwins(centers: [number, number], put: (r: { name: string; name_no: number; school_name: string; center_id: number; status: string }) => Promise<string>): Promise<Record<string, string>> {
  const id: Record<string, string> = {};
  for (const t of TWINS) id[t.key] = await put({ name: t.name, name_no: t.no, school_name: t.school, center_id: centers[t.at], status: t.status ?? "active" });
  return id;
}
