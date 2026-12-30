// 칸 머리를 눌러 정렬하는 표의 차례 상태(순수 함수). by "" = 처음 차례
export interface ColSort { by: string; desc: boolean; home?: boolean }
/** 칸 머리를 눌렀을 때의 다음 차례: 작은 것부터 → 큰 것부터 → (home 이면) 처음 차례 */
export function nextSort(v: ColSort, by: string): void {
  if (v.by !== by) { v.by = by; v.desc = false; }
  else if (v.home && v.desc) { v.by = ""; v.desc = false; }
  else v.desc = !v.desc;
}
/** 붙잡아 둔 차례(표에서 바로 적는 칸으로 정렬했을 때 — 적는 동안 줄이 옮겨 다니지 않게). 머리를 다시 누르거나 다른 표(key)를 열면 새로 셈. 새로 온 학생은 끝에 */
export function heldOrder(): <T extends { student_id: string }>(key: string, rows: T[], sort: () => T[]) => T[] {
  let was = "", ids: string[] = [];
  return (key, rows, sort) => {
    if (was !== key || !ids.length) { was = key; const L = sort(); ids = L.map((r) => r.student_id); return L; }
    const at = new Map(ids.map((id, i) => [id, i])), n = (r: { student_id: string }) => at.get(r.student_id) ?? ids.length;
    return [...rows].sort((a, b) => n(a) - n(b));
  };
}
