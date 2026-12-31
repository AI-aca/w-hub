// 수학 반 · 과학 반(과정에서 켰을 때만): 지금 반 = 수학 반이자 대표 반, 과학 반은 비어 있으면 수학 반과 같다(원장님 12-31 · 총괄 결정). 순수 함수 — DB 없이 시험.
/** 무엇을 옮길까(반 옮기기 창 → 서버) */
export type Which = "both" | "math" | "sci";
export const WHICH: readonly (readonly [Which, string])[] = [["both", "둘 다"], ["math", "수학 반"], ["sci", "과학 반"]];
/** 과학 칸이 비었을 때 보이는 글 */
export const SAME = "수학 반과 같음";
/** 글로 반을 적는 자리: 둘이 다를 때만 '수학 W1 · 과학 W2', 같거나 과학 반이 비었으면 지금처럼 'W1' */
export const twoClass = (math: string, sci?: string | null): string => (sci && math && sci !== math ? `수학 ${math} · 과학 ${sci}` : math);
/** 학생의 과학 반(비면 지금 반을 따름) */
export const sciOf = (r: { class_id: number | null; sci_class_id?: number | null }): number | null => r.sci_class_id ?? r.class_id;
/** 고를 수 있는 반: 옮겨도 달라지지 않는 반은 뺀다. 둘 다 = 두 반이 이미 모두 그 반인 것만 뺌 */
export const moveTo = <C extends { id: number; active: boolean }>(cs: readonly C[], w: Which, r: { class_id: number | null; sci_class_id?: number | null }): C[] => {
  const m = r.class_id, s = sciOf(r);
  return cs.filter((c) => c.active && (w === "math" ? c.id !== m : w === "sci" ? c.id !== s : c.id !== m || c.id !== s));
};
