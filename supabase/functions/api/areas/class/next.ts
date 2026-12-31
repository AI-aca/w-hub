// 실전특강 새학기 반 나누기(짜임 문서 5절 · 부록 A6 · 0040 class.next_places — 원장님 기록표 '새학기 반편성' 시트).
//   nextPlace   = 예정 표에만 쓴다(같은 과정의 다음 학기 · 다른 과정 둘 다). 한 학생은 한 줄(두 반 겹침은 거절). 정원 넘침은 막지 않고 경고(warnings).
//   nextPreview = 적용하면 무엇이 바뀌는지(등록 · 다시 수강 · 반 바꿈 · 휴회만 · 그대로 · 건너뜀, 반마다 인원).
//   nextApply   = 다음 학기 시작일부터. 예정을 수강 등록 · 반 이력(새학기 · 휴회 줄, 날짜 = 시작일)에 옮긴다. 바뀐 것만 쓰므로 다시 돌려도 결과가 같다.
// 정원은 반 설정(classes.cap, 새 반 기본 20 — 0040)에서 읽는다. 같이 쓰기: 다음 학기마다 잠금 + from(예정 표 지문).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { enrollLog, STATUS_KO } from "../../lib/class_log.ts";
import { addMove, movesOf, pausePeriods } from "../../lib/class_move.ts";
import { classOn, type MoveRow } from "../../lib/class_on.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { kstToday } from "../../lib/week_score.ts";
import { fail, sha256, strIn, uuidIn } from "../../lib/util.ts";

const MAX_ROWS = 500;
type Plan = { student_id: string; class_id: number | null; paused: boolean; note: string; ver: number; applied_at: string | null; from_term_id: number | null };

async function nextOf(tx: Tx, ws: string, id: unknown) {
  const t = await termOf(tx, ws, id);
  const [x] = await tx`select starts_on::text as starts_on from class.terms where id = ${t.id}`;
  return { ...t, starts_on: x.starts_on as string }; // 시작일이 빈 학기는 null — 쓰기 전에 notNext 가 막는다
}
/** 다음 학기가 아니면(이번 학기보다 뒤에 시작하지 않음 · 시작일 없음) 쓰지 않는다 — 지난 학기의 반을 덮어쓰지 않게. from = 이번 학기 시작일 */
function notNext(starts: string | null, from: string | null): void {
  if (!starts || (from != null && starts <= from)) fail(`이번 학기보다 뒤에 시작하는 학기가 아닙니다(시작일 ${starts ?? "없음"}). 다음 학기를 먼저 만드세요.`, 400, "not_next");
}
async function plansOf(tx: Tx, termId: number): Promise<Plan[]> {
  return await tx`select student_id::text as student_id, class_id::int as class_id, paused, note, ver::int as ver, applied_at::text as applied_at, from_term_id::int as from_term_id
                  from class.next_places where term_id = ${termId} order by student_id` as unknown as Plan[];
}
/** 예정 표 지문(nextPlace from — 연 뒤에 다른 분이 바꿨는지) */
export async function planPrint(tx: Tx, termId: number): Promise<string> {
  const ps = await plansOf(tx, termId);
  return (await sha256(ps.map((p) => `${p.student_id}:${p.class_id ?? ""}:${p.paused ? 1 : 0}:${p.ver}`).join("|"))).slice(0, 16);
}
/** 반마다 예정 인원 · 정원 · 넘침(over) + 넘친 반 경고 목록. 새학기 읽기(classBoard next)·저장 응답·미리 보기가 같은 것을 돌려준다 */
export async function planCounts(tx: Tx, courseId: number, plans: Plan[]) {
  const ks = await tx`select id::int as id, name, cap::int as cap from class.classes where course_id = ${courseId} and active order by sort, name, id`;
  const classes = ks.map((k) => ({ id: k.id as number, name: k.name as string, cap: (k.cap as number | null) ?? null, count: plans.filter((p) => p.class_id === k.id).length }))
    .map((k) => ({ ...k, over: k.cap != null && k.count > k.cap }));
  return { classes, warnings: classes.filter((k) => k.over).map((k) => ({ class_id: k.id, name: k.name, count: k.count, cap: k.cap })) };
}

type Change = { student_id: string; name: string; action: "등록" | "다시 수강" | "반 바꿈" | "휴회만" | "그대로" | "건너뜀"; from_class: number | null; to_class: number | null;
  pause: boolean; why: string };
/** 적용하면 바뀌는 것(쓰지 않음). 같은 판단을 nextApply 가 그대로 쓴다 */
async function preview(tx: Tx, nt: { id: number; course_id: number; starts_on: string }) {
  const plans = await plansOf(tx, nt.id);
  const ids = plans.map((p) => p.student_id);
  const [enr, names, mv] = await Promise.all([
    tx`select student_id::text as sid, class_id::int as class_id, status, ver::int as ver from class.enrollments where course_id = ${nt.course_id} and student_id = any(${ids}::uuid[])`,
    tx`select id::text as id, name from people.students where id = any(${ids}::uuid[])`,
    tx`select student_id::text as sid, on_date::text as on_date, kind from class.class_moves where course_id = ${nt.course_id} and student_id = any(${ids}::uuid[]) order by on_date, id`,
  ]);
  const E = new Map(enr.map((e) => [e.sid as string, e])), N = new Map(names.map((n) => [n.id as string, n.name as string]));
  const changes: Change[] = plans.map((p) => {
    const e = E.get(p.student_id), name = N.get(p.student_id) ?? "";
    const base = { student_id: p.student_id, name, to_class: p.class_id };
    if (!e) return { ...base, action: "등록", from_class: null, pause: p.paused, why: "" };
    const st = String(e.status), cur = e.class_id as number | null;
    if (st === "left") return { ...base, action: "다시 수강", from_class: cur, pause: p.paused, why: "" };
    const mine = mv.filter((m) => m.sid === p.student_id);
    const pause = p.paused && st !== "paused";
    const pauseLate = pause && mine.some((m) => (m.kind === "휴회" || m.kind === "복귀") && (m.on_date as string) > nt.starts_on);
    if (p.class_id == null || p.class_id === cur) {
      if (pauseLate) return { ...base, to_class: cur, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작 뒤 휴회·복귀를 적은 학생 — 반편성의 휴회로 하세요" };
      return { ...base, to_class: cur, action: pause ? "휴회만" : "그대로", from_class: cur, pause, why: "" };
    }
    if (mine.some((m) => m.kind !== "휴회" && m.kind !== "복귀" && (m.on_date as string) >= nt.starts_on)) {
      return { ...base, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작일 또는 뒤에 반을 옮긴 학생 — 반편성의 반 옮기기로 하세요" };
    }
    if (pauseLate) return { ...base, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작 뒤 휴회·복귀를 적은 학생 — 반편성의 휴회로 하세요" };
    return { ...base, action: "반 바꿈", from_class: cur, pause, why: "" };
  });
  const n = (a: Change["action"]) => changes.filter((c) => c.action === a).length;
  const { classes, warnings } = await planCounts(tx, nt.course_id, plans);
  return {
    starts_on: nt.starts_on, can_apply: kstToday() >= nt.starts_on, changes, classes, warnings,
    summary: { made: n("등록") + n("다시 수강"), moved: changes.filter((c) => c.action === "반 바꿈" && c.to_class !== c.from_class).length,
      paused: changes.filter((c) => c.pause).length, same: n("그대로"), skipped: n("건너뜀") },
  };
}

/** 예정을 넣지 않은 학생: 이번 학기 과정에서 반이 있는 수강생(새 학기 반 나누기의 왼쪽 명단) 가운데 다음 학기 예정이 없는 학생. 적용은 이 학생들을 건드리지 않는다 —
 *  stays = 다음 학기 과정에 이미 등록돼 있음(같은 과정이면 늘 그렇다): 지금 반(class_id) 그대로 다음 학기에 남음. 아니면 다음 학기 어디에도 나오지 않음.
 *  이번 학기는 body.term_id, 안 보냈으면 예정을 넣을 때의 학기들 */
type Unplanned = { student_id: string; name: string; stays: boolean; class_id: number | null };
async function unplannedOf(tx: Tx, ws: string, nt: { id: number; course_id: number }, termId: unknown): Promise<Unplanned[]> {
  const src = termId == null || termId === "" ? (await tx`select distinct t.course_id::int as c from class.next_places p join class.terms t on t.id = p.from_term_id where p.term_id = ${nt.id}`).map((r) => r.c as number)
    : [(await termOf(tx, ws, termId)).course_id];
  return await tx`select s.id::text as student_id, s.name, x.student_id is not null as stays, x.class_id::int as class_id
                  from people.students s left join class.enrollments x on x.course_id = ${nt.course_id} and x.student_id = s.id and x.status <> 'left'
                  where s.id in (select e.student_id from class.enrollments e where e.course_id = any(${src}::bigint[]) and e.status <> 'left' and e.class_id is not null)
                    and not exists (select 1 from class.next_places p where p.term_id = ${nt.id} and p.student_id = s.id)
                  order by s.name, s.name_no, s.id` as unknown as Unplanned[];
}

/** 이 학기를 향한 예정 가운데 아직 수강 등록에 옮기지 않은 학생 수(적용하면 정말 바뀌는 학생만 — 그대로 · 건너뜀은 빼고). 학기 시작일 전이거나 0명이면 칸을 싣지 않는다.
 *  적용을 마친 뒤에는 첫 물음에서 끝난다(classTerm 은 화면을 열 때마다 불린다) */
export async function nextWait(tx: Tx, termId: number): Promise<{ next_wait?: number }> {
  const rows = await tx`select p.student_id::text as sid, t.course_id::int as course_id, t.starts_on::text as starts_on
    from class.next_places p join class.terms t on t.id = p.term_id left join class.enrollments e on e.course_id = t.course_id and e.student_id = p.student_id
    where p.term_id = ${termId} and p.applied_at is null and t.starts_on <= ${kstToday()}::date
      and (e.student_id is null or e.status = 'left' or p.class_id is distinct from coalesce(e.class_id, 0) or (p.paused and e.status <> 'paused'))`;
  if (!rows.length) return {};
  const wait = new Set(rows.map((r) => r.sid as string));
  const P = await preview(tx, { id: termId, course_id: rows[0].course_id as number, starts_on: rows[0].starts_on as string });
  const n = P.changes.filter((c) => wait.has(c.student_id) && c.action !== "그대로" && c.action !== "건너뜀").length;
  return n ? { next_wait: n } : {};
}

export default [
  /** 예정 저장: { term_id(이번 학기), next_term_id, rows: { student_id, class_id|null, paused?, note? }[], from } →
   *  { ok, saved, removed, warnings, from } | { ok, conflict, rows, from }. 반·휴회가 다 비면 그 학생 예정을 지운다 */
  defineAction({
    name: "nextPlace", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const nt = await nextOf(tx, ws, body.next_term_id);
      if (nt.id === t.id) fail("다음 학기를 고르세요(이번 학기와 같습니다).");
      const [cur] = await tx`select starts_on::text as starts_on from class.terms where id = ${t.id}`;
      notNext(nt.starts_on, (cur?.starts_on as string | null) ?? null);
      if (!Array.isArray(body.rows) || !body.rows.length) return fail("저장할 줄이 없습니다.");
      if (body.rows.length > MAX_ROWS) fail(`한 번에 ${MAX_ROWS}명까지 저장합니다.`);
      await tx`select pg_advisory_xact_lock(hashtext(${`class-next|${nt.id}`}))`;
      const now = await planPrint(tx, nt.id);
      if (body.from !== now) return { ok: true, conflict: true, rows: await plansOf(tx, nt.id), from: now };
      // 전부 검사한 뒤 쓴다
      const raw = body.rows as Record<string, unknown>[];
      const rows = raw.map((r) => ({ sid: uuidIn(r?.student_id, "학생"), cls: r?.class_id == null || r.class_id === "" ? null : Number(r.class_id), paused: r?.paused === true,
        note: strIn(r?.note, 300, "메모는") }));
      const seen = new Set<string>();
      for (const r of rows) { if (seen.has(r.sid)) fail("한 학생이 두 줄에 있습니다(두 반 겹침). 한 반만 고르세요.", 400, "dup_student"); seen.add(r.sid); }
      const ok = new Set((await tx`select student_id::text as s from class.enrollments where course_id = ${t.course_id} and student_id = any(${[...seen]}::uuid[])`).map((x) => x.s as string));
      if (rows.some((r) => !ok.has(r.sid))) fail("이번 학기 과정의 수강생이 아닌 학생이 있습니다.");
      const cls = new Set((await tx`select id::int as id from class.classes where course_id = ${nt.course_id} and active`).map((x) => x.id as number));
      if (rows.some((r) => r.cls != null && (!Number.isSafeInteger(r.cls) || !cls.has(r.cls)))) fail("다음 학기 과정의 반이 아닌 것이 있습니다(숨긴 반 포함).");
      let saved = 0, removed = 0;
      for (const r of rows) {
        if (r.cls == null && !r.paused) {
          removed += (await tx`delete from class.next_places where term_id = ${nt.id} and student_id = ${r.sid} returning 1`).length;
          continue;
        }
        const [x] = await tx`insert into class.next_places (term_id, student_id, class_id, paused, from_term_id, note, updated_by)
                             values (${nt.id}, ${r.sid}, ${r.cls}, ${r.paused}, ${t.id}, ${r.note}, ${me.email})
                             on conflict (term_id, student_id) do update set class_id = excluded.class_id, paused = excluded.paused, from_term_id = excluded.from_term_id,
                               note = excluded.note, applied_at = null, ver = class.next_places.ver + 1, updated_at = now(), updated_by = excluded.updated_by
                             where (class.next_places.class_id, class.next_places.paused, class.next_places.note) is distinct from (excluded.class_id, excluded.paused, excluded.note)
                             returning 1 as n`;
        if (x) saved++;
      }
      await log(tx, me.email, "새학기 반 예정 저장", { term: nt.id, from_term: t.id, saved, removed }, ws, "class");
      const { warnings } = await planCounts(tx, nt.course_id, await plansOf(tx, nt.id));
      return { ok: true, saved, removed, warnings, from: await planPrint(tx, nt.id) };
    },
  }),

  /** 미리 보기: { next_term_id, term_id?(이번 학기) } → { ok, starts_on, can_apply, changes, classes, warnings, summary, unplanned(예정을 넣지 않은 학생) } */
  defineAction({
    name: "nextPreview", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const nt = await nextOf(tx, ws, body.next_term_id);
      return { ok: true, ...(await preview(tx, nt)), unplanned: await unplannedOf(tx, ws, nt, body.term_id) };
    },
  }),

  /** 적용: { next_term_id, term_id? } → { ok, made, moved, paused, same, skipped: { student_id, why }[], unplanned }. 시작일 전이면 400 not_started */
  defineAction({
    name: "nextApply", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const nt = await nextOf(tx, ws, body.next_term_id);
      // 예정을 넣을 때의 이번 학기(from_term_id) 가운데 가장 늦은 시작일과 견준다
      const [src] = await tx`select max(t.starts_on)::text as starts_on from class.next_places p join class.terms t on t.id = p.from_term_id where p.term_id = ${nt.id}`;
      notNext(nt.starts_on, (src?.starts_on as string | null) ?? null);
      if (kstToday() < nt.starts_on) fail(`다음 학기 시작일(${nt.starts_on})부터 적용할 수 있습니다. 그 전에는 예정만 고칠 수 있습니다.`, 400, "not_started");
      await tx`select pg_advisory_xact_lock(hashtext(${`class-next|${nt.id}`}))`;
      const P = await preview(tx, nt);
      const [c] = await tx`select name from class.courses where id = ${nt.course_id}`;
      const course = String(c?.name ?? "");
      let made = 0, moved = 0, paused = 0, same = 0;
      for (const ch of P.changes) {
        if (ch.action === "건너뜀") continue;
        if (ch.action === "그대로") { same++; await tx`update class.next_places set applied_at = coalesce(applied_at, now()) where term_id = ${nt.id} and student_id = ${ch.student_id}`; continue; }
        const [e] = await tx`select class_id::int as class_id, status from class.enrollments where course_id = ${nt.course_id} and student_id = ${ch.student_id} for update`;
        const st = ch.pause ? "paused" : (e && e.status === "paused" ? "paused" : "active");
        if (!e) {
          await tx`insert into class.enrollments (course_id, student_id, class_id, status, updated_by) values (${nt.course_id}, ${ch.student_id}, ${ch.to_class}, ${st}, ${me.email})`;
          await enrollLog(tx, me.email, ws, { what: "수강 추가", course_id: nt.course_id, course, student_id: ch.student_id, changes: { 과정: ["", course] } });
          made++;
        } else {
          const ms: MoveRow[] = await movesOf(tx, nt.course_id, ch.student_id);
          const from = e.status === "left" ? e.class_id as number | null : classOn({ student_id: ch.student_id, class_id: e.class_id as number | null, status: String(e.status) }, ms, nt.starts_on);
          if (ch.to_class !== from && (ms.length || from != null)) {
            await addMove(tx, me.email, { course_id: nt.course_id, student_id: ch.student_id, on_date: nt.starts_on, from_class: from, to_class: ch.to_class, kind: from == null ? "입반" : "새학기", note: "새학기 반 나누기" });
          }
          // 휴회한 채 그만둔 학생이 다시 수강하면 열린 휴회도 닫는다(roster.ts rosterWrite 와 같게)
          const open = e.status === "left" && st === "active" ? pausePeriods(ms).at(-1) : undefined;
          if (open && !open.end) {
            await addMove(tx, me.email, { course_id: nt.course_id, student_id: ch.student_id, on_date: open.start > nt.starts_on ? open.start : nt.starts_on, from_class: ch.to_class, to_class: ch.to_class, kind: "복귀", note: "다시 수강" });
          }
          await tx`update class.enrollments set class_id = ${ch.to_class}, status = ${st}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                   where course_id = ${nt.course_id} and student_id = ${ch.student_id}`;
          if (e.status === "left") { made++; await enrollLog(tx, me.email, ws, { what: "다시 수강", course_id: nt.course_id, course, student_id: ch.student_id, changes: { "수강 상태": [STATUS_KO.left, st === "paused" ? "휴회" : "수강 중"] } }); }
          else if (ch.to_class !== from) moved++;
          // (휴회만: 반은 그대로, 아래에서 휴회 줄)
        }
        if (ch.pause) {
          await addMove(tx, me.email, { course_id: nt.course_id, student_id: ch.student_id, on_date: nt.starts_on, from_class: ch.to_class, to_class: ch.to_class, kind: "휴회", note: "새학기 휴회" });
          paused++;
        }
        await tx`update class.next_places set applied_at = now() where term_id = ${nt.id} and student_id = ${ch.student_id}`;
      }
      await log(tx, me.email, "새학기 반 적용", { term: nt.id, made, moved, paused, same, skipped: P.summary.skipped }, ws, "class");
      return { ok: true, made, moved, paused, same, skipped: P.changes.filter((c) => c.action === "건너뜀").map((c) => ({ student_id: c.student_id, why: c.why })), unplanned: await unplannedOf(tx, ws, nt, body.term_id) };
    },
  }),
];
