// 시간표 간략·상세와 진도 표 읽기(실전특강 다시 짜기, 짜임 문서 2·9절 · 부록 A4·A5). 읽기만 — 저장은 지금 동작(sessionCellSave·sessionSave·sessionsFromSlots·currSave·weekSave) 그대로.
//   간략: 같은 틀(요일·시간·반·과목·강사)이 이어진 주끼리 '기간'으로 묶는다. 휴강만 빠진 주는 앞 기간에 넣고 휴강 수만 센다(학기 중 틀이 바뀌면 기간이 나뉨).
//   상세: 수업 줄마다 반 칸(과목 · 그 반 그 과목 몇 번째 · 강사), 휴강 줄은 사유, 시험 날(eval_rounds)은 회차 번호.
//   진도: 학기 주차(수학 줄) × 반(과목 하나를 고름) 또는 × 과목(반 하나를 고름). 이번 주 = 오늘까지 마지막 수업의 주차.
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { refsOf, termOf } from "../../lib/scope.ts";
import { fail, str } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { termWeeks } from "../weekly/week.ts";
import { kstToday } from "../../lib/week_score.ts";

const dow = (d: string) => new Date(d + "T00:00:00Z").getUTCDay();
const monday = (d: string) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
const canEdit = (me: Me, a: AreaAccess | null) => me.is_owner || (!!a && ROLE_RANK[a.role] >= ROLE_RANK.editor);

async function world(tx: Tx, termId: number) {
  const W = await termWeeks(tx, termId);
  const ss = await tx`select id::int as id, on_date::text as on_date, start_t, end_t, kind, note, ver from class.sessions where term_id = ${termId} order by on_date, start_t, id`;
  const cells = await tx`select c.session_id::int as session_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.staff_id::text as staff_id
                         from class.session_cells c join class.sessions s on s.id = c.session_id where s.term_id = ${termId}`;
  const [t] = await tx`select course_id::int as course_id from class.terms where id = ${termId}`;
  const classes = await tx`select id::int as id, name from class.classes where course_id = ${t.course_id} and active order by sort, name, id`;
  const subjects = await tx`select id::int as id, name, category from class.subjects where course_id = ${t.course_id} and active order by sort, id`;
  const staff = await tx`select f.id::text as id, f.name from org.staff f join class.courses c on c.workspace_id = f.workspace_id where c.id = ${t.course_id} order by f.name`;
  const exams = await tx`select no::int as no, on_date::text as on_date from class.eval_rounds where term_id = ${termId} order by no`;
  const wkOf = new Map(W.sessions.map((s) => [s.id, s.wk]));
  return { W, ss: ss as unknown as { id: number; on_date: string; start_t: string; end_t: string; kind: string; note: string; ver: number }[],
    cells: cells as unknown as { session_id: number; class_id: number; subject_id: number | null; staff_id: string | null }[], classes, subjects, staff, exams, wkOf, course_id: t.course_id as number };
}

async function timetableView(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const t = await termOf(tx, ws, body.term_id);
  const X = await world(tx, t.id);
  const subName = new Map(X.subjects.map((s) => [s.id as number, String(s.name)]));
  const stfName = new Map(X.staff.map((s) => [String(s.id), String(s.name)]));
  if (body.view === "detail") {
    const r = await refsOf(tx, ws, t.course_id, { class_id: body.class_id });
    const month = body.month == null || body.month === "" ? null : str(body.month, 7);
    if (month != null && !/^\d{4}-\d{2}$/.test(month)) fail("달은 YYYY-MM 입니다.");
    const cnt = new Map<string, number>(), nth = new Map<string, number>();
    for (const s of X.ss.filter((x) => x.kind === "class")) for (const c of X.cells.filter((x) => x.session_id === s.id && x.subject_id != null)) {
      const k = `${c.class_id}:${c.subject_id}`;
      cnt.set(k, (cnt.get(k) ?? 0) + 1);
      nth.set(`${s.id}:${c.class_id}`, cnt.get(k)!);
    }
    const wk = new Map(X.W.weeks.map((w) => [w.id, w]));
    const rows = X.ss.filter((s) => month == null || s.on_date.startsWith(month)).map((s) => ({
      session_id: s.id, on_date: s.on_date, dow: dow(s.on_date), week: wk.get(X.wkOf.get(s.id) ?? -1) ?? null, start_t: s.start_t, end_t: s.end_t, kind: s.kind, note: s.note, ver: s.ver,
      exam: ((e) => e ? { round_no: e.no as number } : null)(X.exams.find((e) => e.on_date === s.on_date)),
      cells: X.cells.filter((c) => c.session_id === s.id && (r.class_id == null || c.class_id === r.class_id))
        .map((c) => ({ class_id: c.class_id, subject_id: c.subject_id, nth: s.kind === "class" ? nth.get(`${s.id}:${c.class_id}`) ?? null : null, staff_id: c.staff_id })),
    }));
    return { ok: true, view: "detail", classes: X.classes.filter((k) => r.class_id == null || k.id === r.class_id), subjects: X.subjects, staff: X.staff, rows, can_edit: canEdit(me, access) };
  }
  // 간략: 주(학기 주차, 없으면 그 주 월요일)마다 틀 = (요일·시작·끝 → 반마다 과목·강사)
  type Slot = { dow: number; start_t: string; end_t: string; cells: Map<number, { subject: string | null; staff: string | null }> };
  const weeks = new Map<string, { key: string; no: number | null; from: string; slots: Map<string, Slot>; holidays: { on_date: string; note: string; slot: string }[] }>();
  for (const s of X.ss) {
    const wid = X.wkOf.get(s.id);
    const key = wid != null ? `w${wid}` : `d${monday(s.on_date)}`;
    const w = weeks.get(key) ?? { key, no: wid != null ? X.W.weeks.find((x) => x.id === wid)?.no ?? null : null, from: s.on_date, slots: new Map<string, Slot>(), holidays: [] as { on_date: string; note: string; slot: string }[] };
    weeks.set(key, w);
    const sk = `${dow(s.on_date)}|${s.start_t}|${s.end_t}`;
    if (s.kind === "holiday") { w.holidays.push({ on_date: s.on_date, note: s.note, slot: sk }); continue; }
    const sl = w.slots.get(sk) ?? { dow: dow(s.on_date), start_t: s.start_t, end_t: s.end_t, cells: new Map() };
    for (const c of X.cells.filter((x) => x.session_id === s.id)) sl.cells.set(c.class_id, { subject: c.subject_id != null ? subName.get(c.subject_id) ?? null : null, staff: c.staff_id ? stfName.get(c.staff_id) ?? null : null });
    w.slots.set(sk, sl);
  }
  const sig = (m: Map<string, Slot>) => [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => k + JSON.stringify([...v.cells.entries()].sort((a, b) => a[0] - b[0]))).join("~");
  const list = [...weeks.values()].sort((a, b) => a.from.localeCompare(b.from));
  const only = body.week_id == null || body.week_id === "" ? null : list.find((w) => w.key === `w${Number(body.week_id)}`) ?? fail("없는 주차입니다.", 404, "not_found");
  const periods: { weeks: [number | null, number | null]; from: string; holidays: number; slots: Map<string, Slot>; sig: string }[] = [];
  for (const w of only ? [only] : list) {
    const p = periods.at(-1), s = sig(w.slots);
    // 휴강 때문에 칸이 빠진 주: 빠진 칸이 모두 그 주 휴강 자리이고 나머지가 같으면 앞 기간에 넣는다
    const sub = p && [...w.slots.keys()].every((k) => p.slots.has(k) && sig(new Map([[k, w.slots.get(k)!]])) === sig(new Map([[k, p.slots.get(k)!]])))
      && [...p.slots.keys()].filter((k) => !w.slots.has(k)).every((k) => w.holidays.some((h) => h.slot === k));
    if (p && (p.sig === s || sub)) { p.weeks[1] = w.no; p.holidays += w.holidays.length; continue; }
    periods.push({ weeks: [w.no, w.no], from: w.from, holidays: w.holidays.length, slots: w.slots, sig: s });
  }
  const today = kstToday();
  const inScope = (d: string) => (only ? (only.from <= d && d <= (X.W.weeks.find((x) => `w${x.id}` === only.key)?.to ?? only.from)) : true);
  return { ok: true, view: "brief", classes: X.classes,
    periods: periods.map((p) => ({ weeks: p.weeks, from: p.from, holidays: p.holidays,
      rows: [...p.slots.values()].sort((a, b) => ((a.dow + 6) % 7) - ((b.dow + 6) % 7) || a.start_t.localeCompare(b.start_t))
        .map((s) => ({ dow: s.dow, start_t: s.start_t, end_t: s.end_t, cells: X.classes.map((k) => ({ class_id: k.id, ...(s.cells.get(k.id as number) ?? { subject: null, staff: null }) })) })) })),
    todo: { exams: X.exams.filter((e) => inScope(e.on_date) && (only || e.on_date >= today)).map((e) => ({ round_no: e.no, on_date: e.on_date })),
      holidays: X.ss.filter((s) => s.kind === "holiday" && inScope(s.on_date) && (only || s.on_date >= today)).map((s) => ({ on_date: s.on_date, note: s.note })),
      no_staff: X.cells.filter((c) => c.subject_id != null && c.staff_id == null && X.ss.some((s) => s.id === c.session_id && s.kind === "class" && inScope(s.on_date))).length } };
}

async function planGrid(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const t = await termOf(tx, ws, body.term_id);
  const X = await world(tx, t.id);
  const today = kstToday();
  const past = X.W.sessions.filter((s) => s.kind === "class" && s.on_date <= today && s.wk != null).at(-1);
  const weeks = X.W.weeks.map((w) => ({ ...w, now: past?.wk === w.id }));
  const view = body.view === "class" ? "class" : "compare";
  const r = await refsOf(tx, ws, t.course_id, { class_id: body.class_id, subject_id: body.subject_id });
  if (view === "compare" && r.subject_id == null) fail("과목을 고르세요.");
  if (view === "class" && r.class_id == null) fail("반을 고르세요.");
  const cols = view === "compare" ? X.classes.map((k) => ({ class_id: k.id as number, label: String(k.name) })) : X.subjects.map((s) => ({ subject_id: s.id as number, label: String(s.name) }));
  const ids = X.W.weeks.map((w) => w.id);
  const cells = ids.length ? await tx`select c.week_id::int as week_id, c.class_id::int as class_id, c.subject_id::int as subject_id, c.content as text, c.important, c.ver,
                                             coalesce(u.name, '') as by, c.updated_at::text as at
                                      from class.curriculum c left join core.users u on u.email = c.updated_by where c.week_id = any(${ids}::bigint[])
                                        and (${view} <> 'compare' or c.subject_id = ${r.subject_id ?? 0}) and (${view} <> 'class' or c.class_id = ${r.class_id ?? 0})` : [];
  return { ok: true, view, weeks, cols, cells, can_edit: canEdit(me, access) };
}

export default [
  defineAction({ name: "timetableView", who: { area: "class", need: "viewer" }, run: async ({ tx, ws, body, me, access }) => await timetableView(tx, ws, me, access, body) }),
  defineAction({ name: "planGrid", who: { area: "class", need: "viewer" }, run: async ({ tx, ws, body, me, access }) => await planGrid(tx, ws, me, access, body) }),
];
