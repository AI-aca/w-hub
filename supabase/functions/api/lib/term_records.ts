// 한 학기의 주간 기록 줄을 셈이 쓰는 꼴로 잇는다(areas/weekly/dashboard.ts termRows 만 씀).
//   기록은 수천 줄이라 DB 가 줄마다 수업 칸을 찾고 날짜 · 시각 · 학생 차례로 줄을 세우면 읽는 시간의 대부분이 거기에 든다.
//   같은 때 읽는 수업 목록(날짜 · 시각 · 번호 차례)과 수업 칸으로 여기서 이으면 값과 차례가 DB 에서 이은 것과 같다(tests/server/term_records_test.ts 가 줄마다 견줌).

/** DB 에서 온 기록 한 줄: 수업 · 반 · 학생 · 출결 · 교재 · 태도 · 노트 · 과제 · 발표(글자) · 발표 · 테스트 */
export type RawRecord = [number, number, string, string | null, boolean | null, number | null, number | null, string | null, string | null, number | null, number | null];
export interface Kind { /** 'class' 수업 · 'holiday' 휴강 */ kind: string }
export interface TermCell { session_id: number; class_id: number; subject_id: number | null; staff_id: string | null; on_date: string }
export interface TermRecord {
  session_id: number; class_id: number; student_id: string; subject_id: number | null; /** 수업 칸이 있음 */ hc: boolean;
  att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act_g: string | null; act: number | null; test: number | null;
}

/** 휴강을 뺀 줄(kind 칸은 읽는 쪽이 쓰지 않아 뗀다) */
export const classOnly = <T extends Kind>(rows: readonly T[]): Omit<T, "kind">[] => rows.filter((x) => x.kind === "class").map(({ kind: _, ...x }) => x);

/** 기록 줄에 과목을 잇고 수업 차례(days 의 차례) → 반 → 학생 번호 차례로 세운다. 학생 번호(uuid)는 소문자 글자 차례가 DB 차례와 같다 */
export function recordsOf(raw: readonly RawRecord[], days: readonly { id: number }[], cells: readonly Pick<TermCell, "session_id" | "class_id" | "subject_id">[]): TermRecord[] {
  const at = new Map(days.map((d, i) => [d.id, i])), sub = new Map<number, Map<number, number | null>>();
  for (const c of cells) { const m = sub.get(c.session_id) ?? new Map<number, number | null>(); sub.set(c.session_id, m.set(c.class_id, c.subject_id)); }
  const rank = (r: RawRecord) => at.get(r[0]) ?? days.length;
  return [...raw].sort((a, b) => rank(a) - rank(b) || a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0)).map((x) => {
    const m = sub.get(x[0]);
    return { session_id: x[0], class_id: x[1], student_id: x[2], subject_id: m?.get(x[1]) ?? null, hc: !!m?.has(x[1]), att: x[3], book: x[4], beh: x[5], nt: x[6], hw: x[7], act_g: x[8], act: x[9], test: x[10] };
  });
}
