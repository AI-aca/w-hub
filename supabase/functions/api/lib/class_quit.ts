// 그만둠에 날짜(원장님 할 일 38번 · 0061): 그만두면 수강 상태(left)와 함께 반 이력에 '그만둠' 한 줄(그때 반 → 빈 반, on_date = 그만둔 날)을 남긴다.
//   그만둔 날부터 반이 없다 — 그 전 날의 주간 기록 · 평가 · 리포트에는 그대로 나온다(읽기는 lib/class_on.ts classOn).
//   다시 수강하면 '입반' 한 줄(그날부터 다시 그 반, 사이 기간은 비어 있음). 이 줄이 없는 앞선 그만둠은 전처럼 어느 날에도 나오지 않는다.
//   enrollments.class_id 는 그만둬도 그대로 둔다(다시 수강할 때 돌아갈 반).
import type { Tx } from "./db.ts";
import { addMove, moveDateOk, movesOf, ready0038 } from "./class_move.ts";
import { fixesOf, type MoveRow, QUIT, quitOf, turnsOf } from "./class_on.ts";
import { ready0060 } from "./class_sci.ts";
import { kstToday } from "./week_score.ts";

let has0061 = false;
/** 이력에 '그만둠'을 적을 수 있는 DB 인가(배포 순서가 어긋나도 그만둠 단추가 되게 — 없으면 전처럼 상태만 바꾼다) */
export async function ready0061(tx: Tx): Promise<boolean> {
  if (!has0061) has0061 = await ready0038(tx) && (await tx`select exists (select 1 from pg_constraint where conrelid = to_regclass('class.class_moves') and conname = 'class_moves_kind_check' and pg_get_constraintdef(oid) like '%그만둠%') as ok`)[0].ok === true;
  return has0061;
}

/** 읽는 글: '그만둠 (12월 30일까지 수강)' — 그만둔 날의 전날. 올해가 아니면 연도도 */
export function quitText(on: string, today = kstToday()): string {
  const d = new Date(Date.parse(`${on}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  return `그만둠 (${d.slice(0, 4) === today.slice(0, 4) ? "" : `${d.slice(0, 4)}년 `}${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일까지 수강)`;
}
export interface Quit { on: string; text: string }
/** 지금 그만둔 학생 가운데 날짜가 있는 학생 → 그만둔 날과 읽는 글. studentId 를 주면 그 학생만 */
export async function quitTexts(tx: Tx, courseId: number, studentId: string | null = null): Promise<Map<string, Quit>> {
  const out = new Map<string, Quit>(), by = new Map<string, MoveRow[]>();
  if (!await ready0061(tx)) return out;
  for (const m of await tx`select m.id::int as id, m.student_id::text as student_id, m.on_date::text as on_date, m.from_class::int as from_class, m.to_class::int as to_class, m.kind
                           from class.class_moves m join class.enrollments e on e.course_id = m.course_id and e.student_id = m.student_id
                           where m.course_id = ${courseId} and e.status = 'left' and (${studentId}::uuid is null or m.student_id = ${studentId}::uuid) ${await ready0060(tx) ? tx`and m.track is null` : tx``}`) {
    by.set(m.student_id as string, [...(by.get(m.student_id as string) ?? []), m as unknown as MoveRow]);
  }
  for (const [sid, ms] of by) { const q = quitOf(ms); if (q) out.set(sid, { on: q.on_date, text: quitText(q.on_date) }); }
  return out;
}

type At = { course_id: number; student_id: string };
/** 그만둠 · 다시 수강을 반 이력에 적는다(수강 상태를 바꾸는 저장 안에서, 줄을 잠근 채). 적은 날짜(적은 것이 없으면 null)를 돌려준다.
 *  left = 바뀐 뒤 그만둠인가 · cls = 바뀐 뒤의 반 · day = 고른 날(null = 오늘) · undo = 바뀐 내역의 되돌리기(그 줄을 '바로잡음'으로 없던 것이 되게 — 사이 기간이 비지 않는다) */
export async function quitMove(tx: Tx, email: string, at: At, o: { left: boolean; cls: number | null; day: string | null; undo?: boolean; note?: string }): Promise<string | null> {
  if (!await ready0061(tx)) return null;
  const ms = await movesOf(tx, at.course_id, at.student_id), live = turnsOf(ms), end = live.at(-1), today = kstToday();
  const put = (kind: MoveRow["kind"], on_date: string, from_class: number | null, to_class: number | null, note = o.undo ? "되돌리기" : o.note ?? "") =>
    addMove(tx, email, { ...at, on_date, from_class, to_class, kind: kind as Parameters<typeof addMove>[2]["kind"], note });
  // 그 줄을 없던 것으로: 같은 날짜의 '바로잡음' 줄을 붙인다. 뒤 날짜의 줄이 있어 짝이 어긋나면(fixesOf 는 날짜 차례의 마지막 줄과 짝짓는다) 그 줄을 지운다 — 누가 언제 했는지는 바뀐 내역에 남는다
  const cancel = async (m: MoveRow) => {
    const id = Math.max(...ms.map((x) => x.id)) + 1;
    if (fixesOf([...ms, { ...m, id, kind: "바로잡음" }]).get(id) === m.id) await put("바로잡음", m.on_date, m.to_class, m.from_class);
    else await tx`delete from class.class_moves where id = ${m.id}`;
  };
  // 바로 앞에 한 일이 되돌리기였으면(가장 나중에 적은 줄이 바로잡음) 그때 없던 것이 된 줄 — 그것을 다시 되돌릴 때 앞서 적은 날짜를 쓴다
  const top = o.undo ? [...ms].sort((a, b) => a.id - b.id).at(-1) : undefined, was = top?.kind === "바로잡음" ? ms.find((m) => m.id === fixesOf(ms).get(top.id)) : undefined;
  if (o.left) {
    if (o.undo) {
      // 다시 수강을 되돌림: 그 '입반' 줄을 없던 것으로 → 앞의 그만둠 줄이 다시 살아난다
      if (end && end.kind === "입반" && live.at(-2)?.kind === QUIT) { await cancel(end); return live.at(-2)!.on_date; }
      // 그만둠을 되돌린 것을 다시 되돌림: 앞서 적었던 그만둔 날로
      if (was?.kind === QUIT && !(end && was.on_date < end.on_date)) { await put(QUIT, was.on_date, o.cls, null); return was.on_date; }
    }
    const day = o.day ?? today;
    moveDateOk(ms, QUIT, day);
    await put(QUIT, day, o.cls, null);
    return day;
  }
  if (end?.kind !== QUIT) return null; // 날짜 없이 그만둔 학생: 전처럼 이력을 남기지 않는다
  if (o.undo && was?.kind === "입반" && was.on_date >= end.on_date) { await put("입반", was.on_date, null, o.cls); return was.on_date; }
  if (o.undo) {
    await cancel(end);
    if (end.from_class !== o.cls) await put("기타", today, end.from_class, o.cls); // 그만둔 동안 반을 바꿔 둔 학생
    return null;
  }
  if (o.cls == null) return null; // 반이 없던 학생: 반을 넣을 때 '입반'이 남는다
  const day = o.day ?? today;
  moveDateOk(ms, "입반", day);
  await put("입반", day, null, o.cls, o.undo ? "되돌리기" : o.note || "다시 수강");
  return day;
}

/** 이미 그만둔 학생의 그만둔 날을 고친다(날짜 없이 그만둔 학생이면 그 날짜로 한 줄을 남긴다) → 앞서 적힌 날(없었으면 null) */
export async function quitDay(tx: Tx, email: string, at: At, cls: number | null, day: string): Promise<string | null> {
  const ms = await movesOf(tx, at.course_id, at.student_id), q = quitOf(ms);
  moveDateOk(ms.filter((m) => m.id !== q?.id), QUIT, day);
  // 날짜만 바꾸면 뒤에 적은 '바로잡음'의 짝이 어긋날 때(다시 수강을 되돌린 학생의 그만둔 날을 뒤로 고침)는 그 줄을 없던 것으로 하고 새 날짜로 한 줄을 적는다
  const pairs = (l: MoveRow[]) => JSON.stringify([...fixesOf(l)].sort((a, b) => a[0] - b[0]));
  if (q && pairs(ms) === pairs(ms.map((m) => (m.id === q.id ? { ...m, on_date: day } : m)))) await tx`update class.class_moves set on_date = ${day}, ver = ver + 1, updated_at = now(), updated_by = ${email} where id = ${q.id}`;
  else if (q) {
    await addMove(tx, email, { ...at, on_date: q.on_date, from_class: null, to_class: q.from_class, kind: "바로잡음", note: "그만둔 날을 고침" });
    await addMove(tx, email, { ...at, on_date: day, from_class: q.from_class, to_class: null, kind: QUIT, note: "" });
  } else await addMove(tx, email, { ...at, on_date: day, from_class: cls, to_class: null, kind: QUIT, note: "" });
  return q?.on_date ?? null;
}

/** 이미 다시 수강 중인 학생의 다시 듣는 날: 같은 날이거나 날짜 줄이 없으면 null(고칠 것 없음) · 내 앞 저장이 아니거나(mine) 고칠 수 없으면 false · 고쳤으면 앞 날짜 */
export async function backDay(tx: Tx, email: string, at: At, day: string, mine: boolean): Promise<string | null | false> {
  const ms = await movesOf(tx, at.course_id, at.student_id), live = turnsOf(ms), end = live.at(-1);
  if (end?.kind !== "입반" || live.at(-2)?.kind !== QUIT || end.on_date === day) return null;
  if (!mine) return false;
  moveDateOk(ms.filter((m) => m.id !== end.id), "입반", day);
  await tx`update class.class_moves set on_date = ${day}, ver = ver + 1, updated_at = now(), updated_by = ${email} where id = ${end.id}`;
  return end.on_date;
}

/** 그만둔 날과 그 뒤 수업에 적힌 기록 · 복습 점수의 수(명단에 안 나와 보이지 않게 되는 칸 — 화면이 알린다) */
export async function lateCount(tx: Tx, at: At, day: string): Promise<number> {
  const [r] = await tx`select (select count(*) from class.records r join class.sessions s on s.id = r.session_id join class.terms t on t.id = s.term_id
        where t.course_id = ${at.course_id} and r.student_id = ${at.student_id} and s.on_date >= ${day}::date and num_nonnulls(r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g, r.test, r.mock) > 0)
      + (select count(*) from class.review_scores v join class.sessions s on s.id = v.session_id join class.terms t on t.id = v.term_id
        where t.course_id = ${at.course_id} and v.student_id = ${at.student_id} and s.on_date >= ${day}::date and (v.score is not null or v.state <> '응시')) as n`;
  return Number(r.n);
}
