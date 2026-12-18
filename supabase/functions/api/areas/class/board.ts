// 반편성(실전특강 다시 짜기, 짜임 문서 5·6절 · 부록 A6): 지금 반(학기 중 승급·하락·휴회) · 새학기 반 나누기.
// 반 이력 = class.class_moves(0038). enrollments.class_id 는 늘 '오늘의 반'(classOn(오늘))으로 맞춘다 — 날짜가 앞으로인 이동은 그날이 와야 지금 반이 된다.
// 석차·최종(합친 석차)은 결과 계산(항목 168, evaluate)이 들어오면 붙인다 — 그 전에는 null.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, refsOf, termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, str, uuidIn } from "../../lib/util.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { classNameOf, enrollLog } from "../../lib/class_log.ts";
import { mustOwn, rosterLog, teacherScope } from "../../lib/class_change.ts";
import { classOn, type Member, membersOf, type MoveRow, pausedOn } from "../../lib/class_on.ts";
import { kstToday } from "../../lib/week_score.ts";
import { stuCols } from "../weekly/week.ts";

const MOVE_KIND = ["승급", "하락", "기타"];
const courseNameOf = async (tx: Tx, id: number) => String((await tx`select name from class.courses where id = ${id}`)[0]?.name ?? "");

/** 반 이력 한 줄 + enrollments 를 오늘의 반·상태로 맞춘다. 다른 저장(rosterWrite 의 반 바꿈)도 이 길로 이력을 남긴다 */
export async function addMove(tx: Tx, m: { course_id: number; student_id: string; on_date: string; from_class: number | null; to_class: number | null; kind: string; note: string; by: string }) {
  const [x] = await tx`insert into class.class_moves (course_id, student_id, on_date, from_class, to_class, kind, note, updated_by)
                       values (${m.course_id}, ${m.student_id}, ${m.on_date}, ${m.from_class}, ${m.to_class}, ${m.kind}, ${m.note}, ${m.by})
                       returning id::int as id, on_date::text as on_date, from_class::int as from_class, to_class::int as to_class, kind, note, updated_at::text as at, ver`;
  const [u] = await tx`select name from core.users where email = ${m.by}`;
  return { ...x, student_id: m.student_id, by: String(u?.name ?? "") } as unknown as MoveRow;
}

/** 오늘 기준으로 enrollments 를 맞춘다(반·휴회). 그만둠은 건드리지 않는다. 돌려줌: 새 ver */
async function syncEnroll(tx: Tx, courseId: number, sid: string, me: Me): Promise<{ ver: number; class_id: number | null; status: string }> {
  const mem = (await membersOf(tx, courseId)).get(sid)!;
  const today = kstToday();
  const cls = classOn(mem.e, mem.moves, today);
  const status = mem.e.status === "left" ? "left" : pausedOn(mem.e, mem.moves, today) ? "paused" : "active";
  const [x] = await tx`update class.enrollments set class_id = ${cls}, status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                       where course_id = ${courseId} and student_id = ${sid} returning ver, class_id::int as class_id, status`;
  return x as unknown as { ver: number; class_id: number | null; status: string };
}

/** 같은 학생 줄을 잠그고, 화면이 본 ver 와 같은지 본다 */
async function lockEnroll(tx: Tx, courseId: number, sid: string, fromVer: unknown) {
  const [e] = await tx`select ver, class_id::int as class_id, status, scores, note from class.enrollments where course_id = ${courseId} and student_id = ${sid} for update`;
  if (!e) fail("이 과정의 수강생이 아닙니다.", 404, "not_found");
  if (fromVer != null && Number(fromVer) !== Number(e.ver)) fail("다른 분이 먼저 이 학생을 고쳤습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
  return e;
}

async function scopeOk(tx: Tx, ws: string, me: Me, access: AreaAccess | null, courseId: number, classes: (number | null)[]) {
  const sc = await teacherScope(tx, ws, me, access, { course_id: courseId });
  if (sc) mustOwn(classes.every((c) => c != null && sc.classes.has(c)));
}

async function classMove(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const cid = await courseOf(tx, ws, body.course_id);
  const sid = uuidIn(body.student_id, "학생");
  const to = (await refsOf(tx, ws, cid, { class_id: body.to_class })).class_id ?? fail("옮길 반을 고르세요.");
  const on = body.on_date == null || body.on_date === "" ? kstToday() : ymdDate(body.on_date);
  const kind = str(body.kind, 4) || "기타";
  if (!MOVE_KIND.includes(kind)) fail("종류는 승급·하락·기타 중 하나입니다.");
  const note = str(body.note, 300);
  const e = await lockEnroll(tx, cid, sid, body.from_ver);
  if (e.status === "left") fail("그만둔 학생은 옮길 수 없습니다. 먼저 다시 수강으로 바꾸세요.");
  const mem = (await membersOf(tx, cid)).get(sid)!;
  const later = mem.moves.filter((m) => m.kind !== "휴회" && m.kind !== "복귀" && m.on_date > on);
  if (later.length) fail(`이 학생은 ${later[0].on_date}에 반이 바뀐 기록이 있습니다. 그 뒤 날짜로 옮기거나 그 기록을 먼저 지우세요.`);
  const from = classOn(mem.e, mem.moves, on);
  if (from === to) fail("이미 그 반입니다.");
  await scopeOk(tx, ws, me, access, cid, [from, to]);
  const [k] = await tx`select active, cap::int as cap, name from class.classes where id = ${to}`;
  if (!k.active) fail("숨긴 반으로는 옮길 수 없습니다.", 400, "class_hidden");
  if (k.cap != null) {
    const all = await membersOf(tx, cid);
    const n = [...all].filter(([id, m]) => id !== sid && m.e.status !== "left" && classOn(m.e, m.moves, on) === to).length;
    if (n >= k.cap) fail(`${k.name} 정원(${k.cap}명)이 찼습니다.`, 400, "class_full");
  }
  const mv = await addMove(tx, { course_id: cid, student_id: sid, on_date: on, from_class: from, to_class: to, kind, note, by: me.email });
  const x = await syncEnroll(tx, cid, sid, me);
  if (x.class_id !== e.class_id) {
    await enrollLog(tx, me.email, ws, { what: "반 이동", course_id: cid, course: await courseNameOf(tx, cid), student_id: sid, changes: { 반: [await classNameOf(tx, e.class_id), await classNameOf(tx, x.class_id)] } });
    await rosterLog(tx, ws, me.email, cid, sid, "edit", { class_id: e.class_id }, { class_id: x.class_id });
  }
  await log(tx, me.email, "반 이동", { course_id: cid, student_id: sid, on_date: on, kind }, ws, "class");
  return { ok: true, ver: x.ver, class_id: x.class_id, status: x.status, move: mv };
}

async function classPause(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const cid = await courseOf(tx, ws, body.course_id);
  const sid = uuidIn(body.student_id, "학생");
  const on = body.on_date == null || body.on_date === "" ? kstToday() : ymdDate(body.on_date);
  const paused = body.paused === true ? true : body.paused === false ? false : fail("휴회는 참·거짓입니다.");
  const e = await lockEnroll(tx, cid, sid, body.from_ver);
  if (e.status === "left") fail("그만둔 학생입니다.");
  const mem = (await membersOf(tx, cid)).get(sid)!;
  if (pausedOn(mem.e, mem.moves, on) === paused) fail(paused ? "그날 이미 휴회입니다." : "그날 휴회가 아닙니다.");
  const cls = classOn(mem.e, mem.moves, on);
  await scopeOk(tx, ws, me, access, cid, [cls]);
  const mv = await addMove(tx, { course_id: cid, student_id: sid, on_date: on, from_class: cls, to_class: cls, kind: paused ? "휴회" : "복귀", note: str(body.note, 300), by: me.email });
  const x = await syncEnroll(tx, cid, sid, me);
  await log(tx, me.email, paused ? "휴회" : "복귀", { course_id: cid, student_id: sid, on_date: on }, ws, "class");
  return { ok: true, ver: x.ver, status: x.status, class_id: x.class_id, move: mv };
}

async function classBoard(tx: Tx, ws: string, body: Record<string, unknown>) {
  const cid = await courseOf(tx, ws, body.course_id);
  const on = body.on_date == null || body.on_date === "" ? kstToday() : ymdDate(body.on_date);
  const view = body.view === "next" ? "next" : "now";
  const mem = await membersOf(tx, cid);
  const classes = await tx`select id::int as id, name, cap::int as cap, rank_grp, active from class.classes where course_id = ${cid} order by sort, name, id`;
  const count = (m: Map<string, Member>, k: number, d: string) => [...m.values()].filter((x) => x.e.status !== "left" && classOn(x.e, x.moves, d) === k).length;
  const studs = await stuCols(tx, [...mem.keys()]);
  if (view === "now") {
    const en = new Map((await tx`select student_id::text as id, note, scores, ver from class.enrollments where course_id = ${cid}`).map((x) => [x.id as string, x]));
    return { ok: true, on_date: on, classes: classes.map((k) => ({ ...k, count: count(mem, k.id, on) })), rows: studs.map((s) => {
      const m = mem.get(s.id)!, x = en.get(s.id)!, sc = (x.scores ?? {}) as Record<string, number | null>;
      return { student: s, class_id: m.e.status === "left" ? m.e.class_id : classOn(m.e, m.moves, on), status: m.e.status === "left" ? "left" : pausedOn(m.e, m.moves, on) ? "paused" : "active",
        note: x.note ?? "", rank: null, final: null, entry: { alg: sc.alg ?? null, geo: sc.geo ?? null, com: sc.com ?? null, total: sc.total ?? null }, ver: x.ver, moves: m.moves };
    }) };
  }
  const nc = await courseOf(tx, ws, body.next_course_id ?? cid);
  const nt = body.next_term_id == null || body.next_term_id === "" ? null : await termOf(tx, ws, body.next_term_id);
  if (nt && nt.course_id !== nc) fail("다음 학기가 고른 과정의 학기가 아닙니다.");
  const nMem = nc === cid ? mem : await membersOf(tx, nc);
  const nDate = nt ? String((await tx`select coalesce(starts_on, current_date)::text as d from class.terms where id = ${nt.id}`)[0].d) : on;
  const nClasses = nc === cid ? classes : await tx`select id::int as id, name, cap::int as cap, rank_grp, active from class.classes where course_id = ${nc} order by sort, name, id`;
  return { ok: true, on_date: on, target: { course_id: nc, term_id: nt?.id ?? null, on_date: nDate, classes: nClasses.map((k) => ({ id: k.id, name: k.name, cap: k.cap, count: count(nMem, k.id, nDate) })) },
    rows: studs.filter((s) => mem.get(s.id)!.e.status !== "left").map((s) => {
      const m = mem.get(s.id)!, n = nMem.get(s.id);
      return { student: s, now_class: classOn(m.e, m.moves, on), rank: null, sub: {}, sci100: null, final: null, paused: pausedOn(m.e, m.moves, on),
        next_class: n && n.e.status !== "left" ? classOn(n.e, n.moves, nDate) : null };
    }) };
}

/** 새학기 반 나누기 저장: 다음 과정(또는 같은 과정 다음 학기 시작일)의 반. 정원 넘침·숨긴 반은 막는다. from = 연 때 받은 next_class 목록 지문 */
async function nextPlace(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>) {
  const cid = await courseOf(tx, ws, body.course_id);
  const nc = await courseOf(tx, ws, body.next_course_id ?? cid);
  const nt = body.next_term_id == null || body.next_term_id === "" ? null : await termOf(tx, ws, body.next_term_id);
  if (nt && nt.course_id !== nc) fail("다음 학기가 고른 과정의 학기가 아닙니다.");
  if (nc === cid && !nt) fail("같은 과정이면 다음 학기를 고르세요(그 학기 시작일부터 새 반이 됩니다).");
  void access; // 관리 권한 동작(담당 강사 범위 없음)
  const rows = (Array.isArray(body.rows) ? body.rows : []).slice(0, 500).map((r) => {
    const o = (r ?? {}) as { student_id?: unknown; class_id?: unknown };
    return { sid: uuidIn(o.student_id, "학생"), cls: o.class_id == null || o.class_id === "" ? null : numIn(o.class_id, "반") };
  });
  if (new Set(rows.map((r) => r.sid)).size !== rows.length) fail("같은 학생이 두 번 들어 있습니다.");
  const mem = await membersOf(tx, cid);
  if (rows.some((r) => !mem.has(r.sid))) fail("이 과정의 수강생이 아닌 학생이 있습니다.");
  const nClasses = new Map((await tx`select id::int as id, name, cap::int as cap, active from class.classes where course_id = ${nc}`).map((k) => [k.id as number, k]));
  if (rows.some((r) => r.cls != null && !nClasses.get(r.cls)?.active)) fail("다음 과정의 반이 아니거나 숨긴 반입니다.");
  const nDate = nt ? String((await tx`select coalesce(starts_on, current_date)::text as d from class.terms where id = ${nt.id}`)[0].d) : kstToday();
  await tx`select pg_advisory_xact_lock(hashtext(${`next-place|${nc}`}))`;
  const nMem = nc === cid ? mem : await membersOf(tx, nc);
  // 지문: 이 화면이 연 뒤 그사이 다음 반이 바뀌었으면 덮어쓰지 않는다
  const print = JSON.stringify(rows.map((r) => r.sid).sort().map((s) => [s, nMem.get(s) && nMem.get(s)!.e.status !== "left" ? classOn(nMem.get(s)!.e, nMem.get(s)!.moves, nDate) : null]));
  if ("from" in body && body.from !== print) return { ok: true, conflict: true, from: print };
  const want = new Map(rows.map((r) => [r.sid, r.cls]));
  for (const [k, c] of nClasses) {
    if (c.cap == null) continue;
    const n = [...new Set([...nMem.keys(), ...want.keys()])].filter((s) => {
      const has = want.has(s) ? want.get(s) : (nMem.get(s) && nMem.get(s)!.e.status !== "left" ? classOn(nMem.get(s)!.e, nMem.get(s)!.moves, nDate) : null);
      return has === k;
    }).length;
    if (n > c.cap) fail(`${c.name} 정원(${c.cap}명)을 넘습니다(${n}명).`, 400, "class_full");
  }
  let made = 0, moved = 0;
  for (const r of rows) {
    const n = nMem.get(r.sid);
    const now = n && n.e.status !== "left" ? classOn(n.e, n.moves, nDate) : null;
    if (now === r.cls) continue;
    if (!n) {
      if (r.cls == null) continue;
      await tx`insert into class.enrollments (course_id, student_id, class_id, updated_by) values (${nc}, ${r.sid}, ${r.cls}, ${me.email})`;
      made++;
    }
    await addMove(tx, { course_id: nc, student_id: r.sid, on_date: nDate, from_class: now, to_class: r.cls, kind: "새학기", note: "", by: me.email });
    await syncEnroll(tx, nc, r.sid, me);
    moved++;
  }
  await log(tx, me.email, "새학기 반 나누기", { course_id: cid, next_course_id: nc, next_term_id: nt?.id ?? null, made, moved }, ws, "class");
  return { ok: true, made, moved };
}

export default [
  defineAction({ name: "classBoard", who: { area: "class", need: "viewer" }, run: async ({ tx, ws, body }) => await classBoard(tx, ws, body) }),
  defineAction({ name: "classMove", who: { area: "class", need: "editor" }, run: async ({ tx, ws, body, me, access }) => await classMove(tx, ws, me, access, body) }),
  defineAction({ name: "classPause", who: { area: "class", need: "editor" }, run: async ({ tx, ws, body, me, access }) => await classPause(tx, ws, me, access, body) }),
  defineAction({ name: "nextPlace", who: { area: "class", need: "admin" }, run: async ({ tx, ws, body, me, access }) => await nextPlace(tx, ws, me, access, body) }),
];
