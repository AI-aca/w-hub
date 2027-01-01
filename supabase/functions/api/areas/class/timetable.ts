// 수업: 학기 자료 한 번에 읽기 + 시간표(요약 = 요일 틀, 상세 = 날짜별 회차)
import { followDays, followed, holdCourse } from "../../lib/class_follow.ts";
import { weekNoFor } from "../../lib/week_no.ts";
import { stopScored } from "../../lib/week_fill.ts";
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { defineAction } from "../../lib/registry.ts";
import { hhmm, refsOf, termOf, timesIn, ymdDate } from "../../lib/scope.ts"; import { sameVerOrMine } from "../../lib/class_mine.ts";
import { sameNames } from "../../lib/same_name.ts";
import { schoolNames } from "../../lib/school_names.ts";
import { fail, numIn, numMsg, strIn } from "../../lib/util.ts";
import { seenVer } from "../../lib/seen.ts";
const DEL_STALE = "그사이 다른 분이 이 줄이나 반 칸을 고쳐 삭제하지 않았습니다. 바뀐 내용을 확인한 뒤 다시 삭제해 주세요."; // 시각 · 반 칸 — 반 칸 저장도 줄의 판을 올린다
/** 고칠 줄 번호(없으면 새 줄): 빈 값·0 은 새 줄(옛 화면 그대로), 그 밖은 1 이상 정수만(검수 PR #90 중간-1) */
const rowId = (v: unknown, what: string) => (v == null || v === "" || v === 0 ? 0 : numIn(v, what));
import { type Change, diffs, logChanges, mustOwn, same, teacherScope } from "../../lib/class_change.ts";
import { CELL_FIELDS, cellChanges, type CellSnap, cellsSnap, followWeek, SESSION_FIELDS, sentSession, sessionLabel, sessionRow, SLOT_FIELDS, slotLabel, slotRow, weekKey } from "../../lib/class_tt.ts";
import cells from "./cells.ts";
import { nextWait } from "./next.ts";
import { labelAfter, weekPlans, WEEKS_MAX } from "../../lib/week_label.ts";

type Cell = { class_id: number; subject_id: number | null; staff_id: string | null; note: string };

async function cellsOf(tx: Tx, ws: string, courseId: number, raw: unknown): Promise<Cell[]> {
  if (!Array.isArray(raw)) return [];
  const out: Cell[] = [];
  for (const c of raw.slice(0, 40) as Record<string, unknown>[]) {
    if (!c || typeof c !== "object" || Array.isArray(c)) fail("칸 모양이 올바르지 않습니다.");
    const r = await refsOf(tx, ws, courseId, c);
    if (r.class_id == null) fail("반이 없는 칸이 있습니다.");
    if (out.some((x) => x.class_id === r.class_id)) fail("같은 반이 두 번 들어갔습니다.");
    out.push({ class_id: r.class_id!, subject_id: r.subject_id, staff_id: r.staff_id, note: strIn(c.note, 200, "칸 메모는") });
  }
  return out;
}

/** 줄 전체 저장의 담당 강사 확인(칸 저장 cells.ts cellSave 와 같은 규칙): 달라지는 칸은 지금 자기가 맡은 칸이어야 하고, 남에게 넘기지 못한다.
 *  새로 생기는 칸도 막는다(자기 이름을 넣어 맡은 반을 늘리지 못하게). 그대로인 남의 칸은 같이 보내도 된다. 담당 강사가 아니면(teacherScope null) 보지 않는다 */
function mustOwnCells(staff: string, was: Map<number, CellSnap>, next: Cell[]): void {
  const now = new Map(next.map((c) => [c.class_id, c]));
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(id) as unknown as Record<string, unknown> | undefined, b = now.get(id) as unknown as Record<string, unknown> | undefined;
    if (a && b && CELL_FIELDS.every((k) => same(a[k], b[k]))) continue;
    mustOwn(was.get(id)?.staff_id?.id === staff && (!b || b.staff_id === staff));
  }
}

export async function termData(tx: Tx, termId: number) {
  const slots = await tx`select id::int as id, weekday, start_t, end_t, sort, ver from class.slots where term_id = ${termId} order by weekday = 0, weekday, start_t, sort, id`;
  const slotCells = await tx`select c.slot_id::int as slot_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id, c.note
                             from class.slot_cells c join class.slots s on s.id = c.slot_id where s.term_id = ${termId}`;
  const sessions = await tx`select id::int as id, on_date::text as on_date, start_t, end_t, kind, week_label, note, important, mock, ver
                            from class.sessions where term_id = ${termId} order by on_date, start_t, id`;
  const sessCells = await tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id, c.note
                             from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${termId}`;
  const weeks = await tx`select id::int as id, category, no, label from class.weeks where term_id = ${termId} order by category, no`;
  const curriculum = await tx`select c.week_id::int as week_id, c.subject_id::int as subject_id, c.class_id::int as class_id, c.content, c.important, c.ver, c.updated_at
                              from class.curriculum c join class.weeks w on w.id = c.week_id where w.term_id = ${termId}`;
  const events = await tx`select id::int as id, on_date::text as on_date, title, status, note, important, ver from calendar.events
                          where term_id = ${termId} order by on_date, id`;
  const [t] = await tx`select course_id::int as id from class.terms where id = ${termId}`;
  return {
    ok: true, same: await sameNames(tx, t.id as number), schools: await schoolNames(tx, t.id as number),
    slots: slots.map((s) => ({ ...s, cells: slotCells.filter((c) => c.slot_id === s.id) })),
    sessions: sessions.map((s) => ({ ...s, cells: sessCells.filter((c) => c.session_id === s.id) })),
    weeks, curriculum, events,
  };
}

/** 수업 줄의 학기 주차(sessions.week_id, 0038)를 주차 이름으로 맞춘다: 같은 학기·같은 이름의 진도 '수학' 주차 줄(짜임 8-6 — 학기 주차 = 수학 줄).
 *  이름이 비거나 맞는 줄이 없으면 비운다. 저장·이름 바꾸기·주차 일괄 생성 뒤에 부른다. */
async function fillWeekId(tx: Tx, ids: number[]) {
  if (!ids.length) return;
  await tx`update class.sessions s set week_id = (select w.id from class.weeks w where w.term_id = s.term_id and w.category = '수학' and w.label = s.week_label and s.week_label <> '' order by w.id limit 1)
           where s.id = any(${ids}::bigint[])`;
}
/** 시간표 주차 이름 → 같은 학기·같은 이름의 진도 주차(수학 줄 = 학기 주차, 짜임 8-2)가 없으면 만든다(총괄 결정 12-21 msg_4c859afcf4a4:
 *  선생님이 같은 주차를 진도에서 또 만들어야 주간 기록이 열리던 것). 없는 것만 더하고 있는 진도 주차는 건드리지 않는다.
 *  시간표 회차를 지워도 진도 주차·주간 기록은 지우지 않는다(여기서는 만들기만). 번호는 수학 줄의 다음 번호(200 을 넘으면 만들지 않음).
 *  만들면 그 학기 회차 주차를 다시 맞춘다. 진도 주차 추가(plan_grid.ts weekAdd · plan.ts weekSave)와 같은 잠금을 잡아, 두 저장이 같은 이름·같은 번호를 두 번 만들지 않는다.
 *  cat = '과학'(주차 일괄 생성만 — 총괄 결정 12-22 msg_dea4d287c1b3): 요일 틀에 과학 과목이 있으면 과학 진도 주차도 같은 이름으로(없는 것만).
 *  학기 주차(회차의 week_id)는 수학 줄이라 과학 주차는 회차에 붙이지 않는다. */
export async function ensureWeek(tx: Tx, ws: string, email: string, t: { id: number; course_id: number }, label: string, cat: "수학" | "과학" = "수학") {
  if (!label) return;
  await tx`select pg_advisory_xact_lock(hashtext(${`class-week|${t.id}|${cat}`}))`;
  if ((await tx`select 1 from class.weeks where term_id = ${t.id} and category = ${cat} and label = ${label} limit 1`).length) return;
  const no = await weekNoFor(tx, t.id, cat, label); // 이름의 숫자 차례 자리(week_no.ts). 200 번을 넘으면 만들지 않음
  if (no == null) return;
  const [x] = await tx`insert into class.weeks (term_id, category, no, label) values (${t.id}, ${cat}, ${no}, ${label}) returning id::int as id`;
  await logChanges(tx, ws, email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "add", field: "", ref_id: x.id, before: null, after: { category: cat, no, label }, label }]);
  if (cat === "수학") await fillWeekIdTerm(tx, t.id); // 이 이름을 이미 쓰던 회차(앞서 만든 회차 포함)도 새 주차에 붙인다
}
/** 회차의 주차 이름이 old → now 로 모두 바뀐 뒤: 진도 주차도 새로 만들지 않고 이름만 바꾼다(진도 글이 그대로 붙어 있고 빈 주차가 남지 않게).
 *  이미 now 라는 주차가 있으면 그 주차로 옮긴 것이라 그대로 둔다. 과학 주차는 수학 주차(학기 주차)를 따라간다 */
export async function renameWeek(tx: Tx, ws: string, email: string, t: { id: number; course_id: number }, old: string, now: string, cats: ("수학" | "과학")[] = ["수학", "과학"]) {
  for (const cat of cats) {
    await tx`select pg_advisory_xact_lock(hashtext(${`class-week|${t.id}|${cat}`}))`;
    if ((await tx`select 1 from class.weeks where term_id = ${t.id} and category = ${cat} and label = ${now} limit 1`).length) return;
    const [x] = await tx`update class.weeks set label = ${now}
                         where id = (select id from class.weeks where term_id = ${t.id} and category = ${cat} and label = ${old} order by id limit 1) returning id::int as id`;
    if (x) await logChanges(tx, ws, email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "edit", field: "label", ref_id: x.id as number, before: old, after: now, label: old }]);
  }
}
/** 학기의 모든 수업 줄 주차를 다시 맞춘다(진도 수학 주차를 더하거나 이름을 바꾼 뒤 — areas/class/plan.ts weekSave). 지운 주차는 FK on delete set null 이 비운다. */
export async function fillWeekIdTerm(tx: Tx, termId: number) {
  await tx`update class.sessions s set week_id = (select w.id from class.weeks w where w.term_id = s.term_id and w.category = '수학' and w.label = s.week_label and s.week_label <> '' order by w.id limit 1)
           where s.term_id = ${termId} and s.week_id is distinct from (select w.id from class.weeks w where w.term_id = s.term_id and w.category = '수학' and w.label = s.week_label and s.week_label <> '' order by w.id limit 1)`;
}

type SlotRow = { id: number; weekday: number; start_t: string; end_t: string };
const WEEKS_BAD = `몇 주는 1~${WEEKS_MAX} 사이 정수로 넣어 주세요.`;
/** 요일 틀(slots)을 한 주 날짜(dates — 요일 → 날짜)에 복사해 회차를 만든다. dates 에 없는 요일(휴강이라 건너뛰는 날)은 넣지 않는다. 주차 일괄 생성이 주마다 부른다 */
async function fillWeek(tx: Tx, ws: string, me: { email: string }, t: { id: number; course_id: number }, all: SlotRow[], dates: Record<string, unknown>, label: string) {
  const slots = all.filter((s) => dates[String(s.weekday)]);
  let n = 0, existed = 0, filled = 0;
  const made: Change[] = [];
  await ensureWeek(tx, ws, me.email, t, label); // 같은 이름의 진도 주차가 없으면 같이 만든다(아래 fillWeekId 가 새 회차를 붙임)
  // 요일 틀에 과학 과목이 있으면 과학 진도 주차도 같은 이름으로(없는 것만 — 총괄 결정 12-22)
  if ((await tx`select 1 from class.slot_cells c join class.slots s on s.id = c.slot_id join class.subjects j on j.id = c.subject_id
                where s.term_id = ${t.id} and j.category = '과학' limit 1`).length) await ensureWeek(tx, ws, me.email, t, label, "과학");
  // 다시 눌러도·응답을 못 받아 다시 보내도 같은 주가 두 벌이 되지 않게(항목 128): 학기마다 차례로 보고,
  //   '이 요청 전에 있던' 같은 날·같은 시작·끝 시각 수업 회차를 반복 전에 한 번만 읽어 시간대와 맞춘다.
  //   짝짓기(#168 확인 검수 N1): 같은 시각 시간대가 여러 줄이면(반마다 줄을 따로 둠) 번호 차례가 아니라 **반 칸이 겹치는 것끼리** —
  //   겹치는 반이 많은 짝부터. 겹치는 회차가 없는 시간대는 반 칸이 하나도 없는 있던 회차만 이어받고, 그것도 없으면 새로 만든다
  //   (다른 반만 든 회차에 붙이면 그 반이 같은 시각 두 회차에 들어간다). 시간대의 반은 복사되는 칸(숨기지 않은 반)만 본다.
  //   맞는 회차가 있으면 새로 만들지 않고, 그 시간대의 빠진 반 칸만 채운다(이미 있는 반 칸은 그대로). 휴강 회차는 보지 않는다(따로 고침)
  await tx`select pg_advisory_xact_lock(hashtext(${`class-week|${t.id}`}))`;
  for (const s of slots) timesIn(s.start_t, s.end_t, `요일별 시간표의 ${"일월화수목금토"[s.weekday]}요일 시간대를 먼저 고치세요. `); // 뒤바뀐 시간대가 회차로 퍼지지 않게
  const ons = [...new Set(slots.map((s) => ymdDate(dates[String(s.weekday)])))];
  const had = new Map<string, number[]>();
  for (const r of await tx`select id::int as id, on_date::text as on_date, start_t::text as start_t, end_t::text as end_t from class.sessions
                           where term_id = ${t.id} and kind = 'class' and on_date = any(${ons}::date[]) order by id`) {
    const k = `${r.on_date}|${r.start_t}|${r.end_t}`;
    had.set(k, [...(had.get(k) ?? []), r.id as number]);
  }
  const hadIds = [...had.values()].flat(), slotIds = slots.map((s) => s.id as number);
  const sessCls = new Map<number, Set<number>>(), slotCls = new Map<number, Set<number>>();
  for (const r of hadIds.length ? await tx`select session_id::int as id, class_id::int as k from class.session_cells where session_id = any(${hadIds}::bigint[])` : []) {
    sessCls.set(r.id as number, (sessCls.get(r.id as number) ?? new Set()).add(r.k as number));
  }
  for (const r of await tx`select c.slot_id::int as id, c.class_id::int as k from class.slot_cells c join class.classes k on k.id = c.class_id
                           where c.slot_id = any(${slotIds}::bigint[]) and k.active`) {
    slotCls.set(r.id as number, (slotCls.get(r.id as number) ?? new Set()).add(r.k as number));
  }
  const keyOf = (s: Record<string, unknown>) => `${ymdDate(dates[String(s.weekday)])}|${s.start_t}|${s.end_t}`;
  const pick = new Map<number, number>(); // 시간대 번호 → 이어받을 있던 회차 번호
  for (const [k, ses] of had) {
    const sl = slots.filter((s) => keyOf(s) === k).map((s) => s.id as number);
    const over = (a: number, b: number) => [...(slotCls.get(a) ?? [])].filter((x) => sessCls.get(b)?.has(x)).length;
    const pairs = sl.flatMap((a) => ses.map((b) => ({ a, b, o: over(a, b) }))).filter((p) => p.o > 0).sort((x, y) => y.o - x.o || x.a - y.a || x.b - y.b);
    const took = new Set<number>();
    for (const p of pairs) if (!pick.has(p.a) && !took.has(p.b)) { pick.set(p.a, p.b); took.add(p.b); }
    const empty = ses.filter((b) => !took.has(b) && !(sessCls.get(b)?.size));
    for (const a of sl) if (!pick.has(a) && empty.length) { const b = empty.shift()!; pick.set(a, b); took.add(b); }
  }
  for (const s of slots) {
    const on = ymdDate(dates[String(s.weekday)]);
    const old = pick.get(s.id as number);
    const id = old ?? (await tx`insert into class.sessions (term_id, on_date, start_t, end_t, week_label, updated_by)
                                values (${t.id}, ${on}, ${s.start_t}, ${s.end_t}, ${label}, ${me.email}) returning id::int as id`)[0].id as number;
    const was = old != null ? await cellsSnap(tx, "session", id) : null;
    const c = await tx`insert into class.session_cells (session_id, class_id, subject_id, staff_id, note)
             select ${id}, c.class_id, c.subject_id, c.staff_id, c.note from class.slot_cells c
             join class.classes k on k.id = c.class_id where c.slot_id = ${s.id} and k.active
             on conflict (session_id, class_id) do nothing`; // 숨긴 반의 요약 칸은 새 회차로 복사하지 않는다
    if (old != null) {
      existed++; filled += c.count;
      // 있던 회차에 채운 반 칸도 바뀐 내역에 남긴다(#168 확인 검수 N2 — 회차 저장 sessionSave 와 같은 꼴, 시간표 기록은 보기만)
      if (c.count) made.push(...cellChanges({ course_id: t.course_id, term_id: t.id, target: "session_cell", session_id: id }, sessionLabel(await sessionRow(tx, id)), was!, await cellsSnap(tx, "session", id)));
      continue;
    }
    n++;
    await fillWeekId(tx, [id]);
    const row = await sessionRow(tx, id);
    made.push({ course_id: t.course_id, term_id: t.id, target: "session", kind: "bulk", session_id: id, field: "", before: null, after: row, label: sessionLabel(row) });
  }
  return { n, existed, filled, made };
}

export default [
  defineAction({
    name: "classTerm", who: { area: ["class", "scores_weekly"], need: "viewer" },
    run: async ({ tx, ws, body }) => { const t = await termOf(tx, ws, body.term_id); return { ...(await termData(tx, t.id)), ...(await nextWait(tx, t.id)) }; },
  }),

  /** 학기에 이은 모의고사 회차의 날짜(읽기만 — 시간표의 모의고사 · 해설 칸, 시간표 요약의 정상주 / 모의고사주. 총괄 항목 175).
   *  날짜 = 모의고사 시행일(assess.assessments.date), 없으면 회차에 적은 날(term_mock_plan.on_date). 둘 다 없으면 뺀다. 아직 점수가 없는 시험도 보이고, 과정 밖 학생만 본 시험은 없다(0064). id · ver · assessment_id 는 해설 날 고치기(termMockSave)가 쓴다.
   *  review_on = 손으로 정한 해설 날(0045). 정하지 않은 회는 칸을 보내지 않는다(화면이 다음 수업 날로 셈). 점수는 주지 않는다(모의고사 메뉴 것) */
  defineAction({
    name: "termMockDays", who: { area: ["class", "scores_weekly"], need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id);
      const days = await tx`select m.id::int as id, m.ver::int as ver, m.assessment_id::int as assessment_id, m.no::int as no, coalesce(a.date, m.on_date)::text as date, m.review_on::text as review_on
                            from class.term_mock_plan m join assess.assessments a on a.id = m.assessment_id
                            where m.term_id = ${t.id} and coalesce(a.date, m.on_date) is not null order by m.no`;
      return { ok: true, days: days.map(({ review_on, ...d }) => (review_on ? { ...d, review_on } : d)) };
    },
  }),

  /** 요약(요일 틀) 한 줄 저장: 요일·시간 + 반별 칸. 고칠 때 cells 를 안 보내면 반 칸은 그대로 둔다(칸은 slotCellSave 로 따로 고침).
   *  담당 강사는 자기 칸만 바꾼다(403 not_mine — mustOwnCells) */
  defineAction({
    name: "slotSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const wd = numMsg(body.weekday, "요일을 고르세요.", 0);
      if (!Number.isInteger(wd) || wd < 0 || wd > 6) fail("요일을 고르세요.");
      const v = { weekday: wd, start_t: hhmm(body.start_t), end_t: hhmm(body.end_t) };
      if (!v.start_t || !v.end_t) fail("시작 시각과 끝 시각을 모두 넣으세요."); else timesIn(v.start_t, v.end_t); // 비면 '토요일 ~' 줄이 생기고 그 줄로 만든 회차도 시각이 없음
      let id = rowId(body.id, "시간대");
      // 다시 보내기(항목 128): 같은 화면 열쇠로 앞서 만든 시간대가 있으면 또 만들지 않는다(lib/resend.ts). 답을 못 받고 값을 고쳐 보냈으면 그 줄을 고친다(rs.fix). 처음 것이 그사이 지워졌으면(#168 확인 검수 N4) 새로 만들고 keep 이 열쇠를 새 번호로 덮는다
      const rs = id ? null : await resendOf(tx, ws, "slotSave", body.client_key, me.email, body.was_keys);
      const [old] = rs?.had ? await tx`select ver from class.slots where id = ${Number(rs.had)} and term_id = ${t.id} for update` : [];
      if (old && !rs!.fix) return { ...(await termData(tx, t.id)), again: true };
      if (old) { sameAsSent(old.ver, rs!); id = Number(rs!.had); }
      const given = !id || body.cells !== undefined, cells = given ? await cellsOf(tx, ws, t.course_id, body.cells) : [];
      const sc = given ? await teacherScope(tx, ws, me, access, { term_id: t.id }) : null;
      let was: Record<string, unknown> | null = null, wasCells = new Map();
      if (id) {
        const [s] = await tx`select ver, (select email from class.change_log where ref_id = ${id} and target in ('slot', 'slot_cell') order by id desc limit 1) as updated_by from class.slots where id = ${id} and term_id = ${t.id} for update`;
        if (!s) fail("없는 시간대입니다.", 404, "not_found");
        was = await slotRow(tx, id); wasCells = await cellsSnap(tx, "slot", id);
        if (!old) sameVerOrMine({ ...s, ...was }, body, me.email, SLOT_FIELDS); // 이 표에는 고친 사람 칸이 없어 바뀐 내역의 마지막 줄로
        if (sc) mustOwnCells(sc.staff, wasCells, cells);
        await tx`update class.slots set ${tx(v)}, ver = ver + 1 where id = ${id}`;
        if (given) await tx`delete from class.slot_cells where slot_id = ${id}`;
      } else {
        if (sc) mustOwnCells(sc.staff, new Map(), cells);
        [{ id }] = await tx`insert into class.slots ${tx({ ...v, term_id: t.id })} returning id::int as id`;
      }
      await rs?.keep(id!, old ? old.ver + 1 : 1);
      for (const c of cells) await tx`insert into class.slot_cells ${tx({ ...c, slot_id: id })}`;
      await log(tx, me.email, "시간표 요약 저장", { term_id: t.id, slot_id: id }, ws, "class");
      // 바뀐 내역(0020): 줄(요일·시각)과 반 칸마다(보기만 — 시간표 기록은 되돌리기 없음)
      const now = await slotRow(tx, id), base = { course_id: t.course_id, term_id: t.id, ref_id: id };
      await logChanges(tx, ws, me.email, [
        ...(was ? diffs({ ...base, target: "slot", kind: "edit", label: slotLabel(was) }, was, now!, SLOT_FIELDS)
          : [{ ...base, target: "slot" as const, kind: "add" as const, field: "", before: null, after: now, label: slotLabel(now) }]),
        ...cellChanges({ ...base, target: "slot_cell" }, slotLabel(now), wasCells, await cellsSnap(tx, "slot", id)),
      ]);
      return await termData(tx, t.id);
    },
  }),

  /** 시간대 삭제: id · ver(화면이 본 판 — 있으면 견주고 다르면 409). 반 칸도 같이 지워지므로 칸 내용까지 바뀐 내역에 남긴다 */
  defineAction({
    name: "slotDelete", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = numIn(body.id, "시간대");
      const [r] = await tx`select id::int as id, ver from class.slots where id = ${sid} and term_id = ${t.id} for update`;
      if (!r) fail("없는 시간대입니다.", 404, "not_found");
      seenVer(r.ver, body.ver, DEL_STALE);
      const was = await slotRow(tx, sid), wasCells = await cellsSnap(tx, "slot", sid);
      await tx`delete from class.slots where id = ${sid}`;
      const base = { course_id: t.course_id, term_id: t.id, ref_id: r.id as number };
      await logChanges(tx, ws, me.email, [{ ...base, target: "slot", kind: "delete", before: was, after: null, label: slotLabel(was) },
        ...cellChanges({ ...base, target: "slot_cell" }, slotLabel(was), wasCells, new Map())]);
      await log(tx, me.email, "시간표 요약 삭제", { term_id: t.id, slot_id: r.id }, ws, "class");
      return await termData(tx, t.id);
    },
  }),

  /** 상세(날짜별 회차) 저장. 휴강이면 칸 없이 메모만(있던 칸은 비움). 수업 회차를 고칠 때 cells 를 안 보내면 반 칸은 그대로 둔다.
   *  담당 강사는 자기 칸만 바꾼다(403 not_mine — mustOwnCells). 휴강으로 바꿔 남의 칸이 비워지는 것도 막는다 */
  defineAction({
    name: "sessionSave", who: { area: "class", need: "editor" }, retry: 2,
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const kind = body.kind === "holiday" ? "holiday" : "class";
      const v = {
        on_date: ymdDate(body.on_date), start_t: hhmm(body.start_t), end_t: hhmm(body.end_t), kind,
        week_label: strIn(body.week_label, 30, "주차 이름은"), note: strIn(body.note, 300, "메모는"), important: body.important === true, mock: kind === "class" && body.mock === true,
        updated_by: me.email,
      };
      if (kind === "class") timesIn(v.start_t, v.end_t); // 휴강은 시각을 보이지 않아 보지 않음
      let id = rowId(body.id, "회차");
      const given = !id || kind === "holiday" || body.cells !== undefined;
      const cells = kind === "holiday" || !given ? [] : await cellsOf(tx, ws, t.course_id, body.cells);
      const sc = given ? await teacherScope(tx, ws, me, access, { term_id: t.id }) : null;
      await holdCourse(tx, t.course_id); const sent = id ? null : await sentSession(tx, ws, t.id, body, me.email); // 다시 보내기 · 답을 못 받고 고쳐 보냄
      if (sent?.again) return { ...(await termData(tx, t.id)), renamed: 0, again: true };
      if (sent?.id) id = sent.id;
      let renamed = 0, was: Record<string, unknown> | null = null, wasCells = new Map(), others: number[] = []; // 날짜가 옮긴 날을 넘어가면 그 회차의 기록도 새 반으로(끝의 followDays — lib/class_follow.ts)
      if (id) {
        // '같이 바꾸기'면 이 회차와 같은 주차 이름 회차를 회차 번호 순서로 먼저 모두 잠근다. 두 분이 같은 주의 다른 회차를 동시에
        // '같이 바꾸기' 해도 잠그는 순서가 같아 서로 기다리다 멈추지(교착) 않는다. 뒤에 온 분은 앞사람이 끝난 뒤 판(ver)이 달라 409.
        if (body.rename_week === true) {
          await tx`select id from class.sessions where term_id = ${t.id}
                     and (id = ${id} or week_label = (select x.week_label from class.sessions x where x.id = ${id} and x.term_id = ${t.id} and x.week_label <> ''))
                   order by id for update`;
        }
        // for update: 성적 칸 저장이 회차 줄을 잠그므로, 아래 '성적 있는 반 칸' 확인과 칸 지우기 사이에 성적이 들어오지 않는다(D1)
        const [s] = await tx`select ver, week_label, updated_by from class.sessions where id = ${id} and term_id = ${t.id} for update`;
        if (!s) fail("없는 회차입니다.", 404, "not_found");
        was = await sessionRow(tx, id); wasCells = await cellsSnap(tx, "session", id);
        if (!sent) sameVerOrMine({ ...s, ...was }, body.rename_week === true && s.week_label !== v.week_label ? { ver: body.ver } : body, me.email, SESSION_FIELDS); // 주차 이름을 또 바꾸며 '같이 바꾸기'면 내 앞 저장이어도 409 — 앞 저장이 옮겨 간 주차의 다른 회차까지 바뀐다
        if (sc) mustOwnCells(sc.staff, wasCells, cells);
        // 주차 이름을 바꾸면서 '같은 주차 다른 회차도 같이'를 고르면(화면이 물음) 같은 이름의 다른 회차도 바꾼다.
        // 평가는 주차 이름으로 한 주를 묶으므로 한 줄만 바뀌면 같은 주가 둘로 갈라진다. 빈 이름(날짜로 묶음)은 묶음이 아니라 바꾸지 않는다.
        const old = String(s.week_label ?? "");
        if (body.rename_week === true && old.trim() && old !== v.week_label) {
          others = (await tx`update class.sessions set week_label = ${v.week_label}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                                  where term_id = ${t.id} and week_label = ${old} and id <> ${id} returning id::int as id`).map((x) => x.id as number);
          renamed = others.length;
        }
        // 성적이 입력된 반의 칸은 지우지 않는다(칸을 지우면 그 칸의 성적도 지워지므로 막는다).
        const keep = cells.map((c) => c.class_id);
        if (given) await stopScored(tx, id, { except: keep }, "비우거나 휴강으로 바꿀", (k) => `${k} 칸에 입력된 성적이 있어 비우거나 휴강으로 바꿀 수 없습니다.`);
        await tx`update class.sessions set ${tx(v)}, ver = ver + 1, updated_at = now() where id = ${id}`;
        if (given) await tx`delete from class.session_cells where session_id = ${id} and not (class_id = any(${keep}))`;
      } else {
        if (sc) mustOwnCells(sc.staff, new Map(), cells);
        [{ id }] = await tx`insert into class.sessions ${tx({ ...v, term_id: t.id })} returning id::int as id`;
      }
      await sent?.keep(id!);
      // 옛 이름을 쓰는 회차가 하나도 안 남으면 주차 이름을 고친 것 — 진도 주차도 이름만 바꾼다. 남아 있으면('이 회차만') 다른 주로 옮긴 것
      const was0 = String(was?.week_label ?? "");
      if (was0.trim() && v.week_label && was0 !== v.week_label
        && !(await tx`select 1 from class.sessions where term_id = ${t.id} and week_label = ${was0} limit 1`).length) await renameWeek(tx, ws, me.email, t, was0, v.week_label);
      if (was?.kind === "class" && kind === "class") await followWeek(tx, t.id, weekKey(was0, was.on_date), weekKey(v.week_label, v.on_date), [id!, ...others]); // 만든 리포트의 시작 주 · 끝 주도 새 이름으로
      await ensureWeek(tx, ws, me.email, t, v.week_label); await fillWeekId(tx, [id!, ...others]); // 이 주차가 진도에 없으면 같이 만든다(새 회차 · 이름 바꾸기 모두)
      for (const c of cells) {
        await tx`insert into class.session_cells ${tx({ ...c, session_id: id })}
                 on conflict (session_id, class_id) do update set subject_id = excluded.subject_id, staff_id = excluded.staff_id, note = excluded.note`;
      }
      await log(tx, me.email, kind === "holiday" ? "휴강 저장" : "시간표 상세 저장", { term_id: t.id, session_id: id, on_date: v.on_date, ...(renamed ? { week_label: v.week_label, renamed } : {}) }, ws, "class");
      // 바뀐 내역(0020): 회차 줄 칸들 · '같이 바꾸기'로 바뀐 다른 회차의 주차 이름 · 반 칸마다(보기만)
      const now = await sessionRow(tx, id), base = { course_id: t.course_id, term_id: t.id };
      const list: Change[] = was ? diffs({ ...base, target: "session", kind: "edit", session_id: id, label: sessionLabel(now) }, was, now!, SESSION_FIELDS)
        : [{ ...base, target: "session", kind: "add", session_id: id, field: "", before: null, after: now, label: sessionLabel(now) }];
      for (const o of others) list.push({ ...base, target: "session", kind: "edit", session_id: o, field: "week_label", before: was?.week_label ?? "", after: v.week_label, label: sessionLabel(await sessionRow(tx, o)) });
      list.push(...cellChanges({ ...base, target: "session_cell", session_id: id }, sessionLabel(now), wasCells, await cellsSnap(tx, "session", id)));
      await logChanges(tx, ws, me.email, list);
      return { ...followed(await followDays(tx, ws, me.email, t.course_id, [v.on_date], was && was.on_date !== v.on_date ? id : 0)), ...(await termData(tx, t.id)), renamed };
    },
  }),

  /** 회차 삭제: id · ver(시간대 삭제와 같음) */
  defineAction({
    name: "sessionDelete", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      // 회차 줄을 먼저 잠근다: 성적 칸 저장(recordSave·recordsPaste)도 이 줄을 잠그므로, 성적 확인과 지우기 사이에 성적이 들어와 함께 지워지지 않는다(D1).
      const [s] = await tx`select id, ver from class.sessions where id = ${numIn(body.id, "회차")} and term_id = ${t.id} for update`;
      if (!s) fail("없는 회차입니다.", 404, "not_found");
      await stopScored(tx, Number(s.id), {}, "이 회차를 삭제할", () => "성적(복습 테스트 포함)이 입력된 회차는 삭제할 수 없습니다. 성적을 먼저 비우세요.");
      seenVer(s.ver, body.ver, DEL_STALE);
      const was = await sessionRow(tx, s.id as number), wasCells = await cellsSnap(tx, "session", s.id as number);
      const [r] = await tx`delete from class.sessions where id = ${s.id} returning id, on_date::text as on_date`;
      const base = { course_id: t.course_id, term_id: t.id, session_id: Number(s.id) };
      await logChanges(tx, ws, me.email, [{ ...base, target: "session", kind: "delete", before: was, after: null, label: sessionLabel(was) },
        ...cellChanges({ ...base, target: "session_cell" }, sessionLabel(was), wasCells, new Map())]);
      await log(tx, me.email, "시간표 상세 삭제", { term_id: t.id, session_id: r.id, on_date: r.on_date }, ws, "class");
      return await termData(tx, t.id);
    },
  }),

  /** 주차 일괄 생성: 요약(요일 틀)을 요일별 날짜에 복사. dates = { "6": "2027-01-09", "0": "2027-01-10" } = 첫 주 날짜.
   *  weeks(1~20) = 몇 주를 이어 만들지(한 주씩 뒤로, 주차 이름의 숫자도 하나씩). weeks 를 보내면 이 학기 시간표에 휴강으로 적힌 날은 건너뛴다(lib/week_label.ts weekPlans).
   *  weeks 가 없으면(옛 화면) 한 주만, 휴강을 보지 않고 예전 그대로 */
  defineAction({
    name: "sessionsFromSlots", who: { area: "class", need: "editor" }, retry: 2,
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const dates = (body.dates ?? {}) as Record<string, unknown>;
      const slots = await tx`select id::int as id, weekday, start_t::text as start_t, end_t::text as end_t from class.slots where term_id = ${t.id} order by id`;
      if (!slots.length) fail("먼저 시간표 요약에 시간대를 하나 이상 넣으세요.");
      const days = [...new Set(slots.map((s) => String(s.weekday)))];
      for (const d of days) if (!dates[d]) fail("모든 요일의 날짜를 고르세요.");
      const label = strIn(body.week_label, 30, "주차 이름은"), first: Record<string, string> = {};
      for (const d of days) {
        const on = ymdDate(dates[d]);
        if (new Date(on + "T00:00:00Z").getUTCDay() !== Number(d)) fail(`${on} 의 요일이 맞지 않습니다.`);
        first[d] = on;
      }
      const many = body.weeks != null && body.weeks !== "", weeks = many ? numMsg(body.weeks, WEEKS_BAD) : 1;
      if (!Number.isInteger(weeks) || weeks < 1 || weeks > WEEKS_MAX) fail(WEEKS_BAD);
      if (weeks > 1 && labelAfter(label, 1) == null) fail("여러 주를 만들려면 주차 이름에 숫자를 넣어 주세요(예: 3주차).");
      const off = new Map<string, string[]>();
      if (many) for (const h of await tx`select on_date::text as on_date, week_label from class.sessions where term_id = ${t.id} and kind = 'holiday' order by id`) off.set(h.on_date as string, [...(off.get(h.on_date as string) ?? []), String(h.week_label)]);
      const plans = weekPlans(label, first, weeks, off), skipped = plans.flatMap((p) => p.skip).sort();
      await holdCourse(tx, t.course_id); let n = 0, existed = 0, filled = 0;
      const made: Change[] = [];
      for (const p of plans) {
        if (!p.label && !Object.keys(p.dates).length) continue; // 그 주 수업 날이 모두 휴강
        const r = await fillWeek(tx, ws, me, t, slots as unknown as SlotRow[], p.dates, p.label);
        n += r.n; existed += r.existed; filled += r.filled; made.push(...r.made);
      }
      const labels = plans.filter((p) => Object.keys(p.dates).length).map((p) => p.label);
      await logChanges(tx, ws, me.email, made); // 주차 일괄 생성: 만든 회차마다 한 줄 + 있던 회차에 채운 반 칸마다 한 줄(보기만)
      await log(tx, me.email, "주차 일괄 생성", { term_id: t.id, week_label: label, count: n, existed, filled, ...(many ? { weeks, skipped } : {}) }, ws, "class");
      return { ...followed(await followDays(tx, ws, me.email, t.course_id, plans.flatMap((p) => Object.values(p.dates)), 0)), ...(await termData(tx, t.id)), created: n, existed, filled, labels, skipped };
    },
  }),
  ...cells, // 칸 하나 저장(서버 바탕 5): slotCellSave · sessionCellSave · setupCell — handler.ts 를 고치지 않으려고 여기서 같이 내보낸다
];
