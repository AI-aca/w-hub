// 학기 기록 엑셀(areas/weekly/report.ts weeklyBackup)의 '성적기록' 줄. 기록 수천 줄을 DB 가 수업 · 칸 · 반 · 학생과 잇고 이름까지 견주어 세우면 느려서,
//   DB 에서는 수업과 학생의 차례 번호만 받고(가나다 차례는 DB 가 정한 그대로) 잇기와 줄 세우기를 여기서 한다. 값과 차례는 DB 에서 이은 것과 같다(tests/server/term_records_test.ts).
import type { Tx } from "./db.ts";

export interface ExportRecord {
  on_date: string; week_label: string; class_name: string; student_id: string; student: string; subject_id: number | null;
  att: string | null; book: boolean | null; beh: number | null; nt: number | null; hw: string | null; act_g: string | null; act: number | null; /** 소수라 글자로 온다 */ test: string | null;
}
type Raw = [number, number, string, string | null, boolean | null, number | null, number | null, string | null, string | null, number | null, string | null];

/** 수업 날짜 · 시각 → 반 차례 → 학생 이름 · 이름 번호 → 과목 차례. 수업 칸이 없는 기록은 넣지 않는다 */
export async function exportRecords(tx: Tx, termId: number): Promise<ExportRecord[]> {
  const [raw, days, cells, kids] = await Promise.all([
    tx`select r.session_id::int, r.class_id::int, r.student_id::text, r.att, r.book, r.beh, r.nt, r.hw, r.act_g, r.act, r.test
       from class.records r where r.session_id in (select id from class.sessions where term_id = ${termId})`.values() as unknown as Promise<Raw[]>,
    tx`select id::int as id, on_date::text as on_date, week_label, dense_rank() over (order by on_date, start_t)::int as at from class.sessions where term_id = ${termId}`,
    tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, k.name, k.sort::int as sort
       from class.session_cells c join class.classes k on k.id = c.class_id where c.session_id in (select id from class.sessions where term_id = ${termId})`,
    tx`select id::text as id, name, dense_rank() over (order by name, name_no)::int as at from people.students
       where id in (select r.student_id from class.records r where r.session_id in (select id from class.sessions where term_id = ${termId}))`,
  ]);
  const D = new Map(days.map((x) => [x.id as number, x])), K = new Map(kids.map((x) => [x.id as string, x])), C = new Map(cells.map((x) => [`${x.session_id}:${x.class_id}`, x]));
  const last = Number.MAX_SAFE_INTEGER; // 과목 없는 칸은 맨 뒤(DB 의 빈 값 차례)
  return raw.flatMap((x) => { const d = D.get(x[0]), c = C.get(`${x[0]}:${x[1]}`), s = K.get(x[2]); return d && c && s ? [{ x, d, c, s }] : []; })
    .sort((a, b) => (a.d.at as number) - (b.d.at as number) || (a.c.sort as number) - (b.c.sort as number) || (a.s.at as number) - (b.s.at as number)
      || ((a.c.subject_id as number | null) ?? last) - ((b.c.subject_id as number | null) ?? last) || a.x[0] - b.x[0] || a.x[1] - b.x[1] || (a.x[2] < b.x[2] ? -1 : a.x[2] > b.x[2] ? 1 : 0))
    .map(({ x, d, c, s }) => ({ on_date: d.on_date as string, week_label: d.week_label as string, class_name: c.name as string, student_id: x[2], student: s.name as string, subject_id: c.subject_id as number | null,
      att: x[3], book: x[4], beh: x[5], nt: x[6], hw: x[7], act_g: x[8], act: x[9], test: x[10] }));
}
