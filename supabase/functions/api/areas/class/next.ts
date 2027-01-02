// 실전특강 새학기 반 나누기(짜임 문서 5절 · 부록 A6 · 0040 class.next_places — 원장님 기록표 '새학기 반편성' 시트).
//   nextPlace   = 예정 표에만 쓴다(같은 과정의 다음 학기 · 다른 과정 둘 다). 한 학생은 한 줄(두 반 겹침은 거절). 정원 넘침은 막지 않고 경고(warnings).
//   nextPreview = 적용하면 무엇이 바뀌는지(등록 · 반 바꿈 · 휴회만 · 그대로 · 건너뜀, 반마다 인원).
//   예정이 있어도 그만둔 학생은 넣지 않는다(quit, 총괄 12-31 · lib/class_drop.ts quitPlans). 먼저 [다시 수강]을 누르고 적용하면 다시 듣는 날부터(시작일보다 앞이면 시작일부터) 예정한 반.
//   예정이 없는 학생(같은 과정) = 다음 학기를 듣지 않는 학생 → 적용하면 시작일 날짜로 반을 비워 그 학기에서 빠짐(원장님 결정 12-31, lib/class_drop.ts).
//   nextApply   = 다음 학기 시작일부터. 예정을 수강 등록 · 반 이력(새학기 · 휴회 줄, 날짜 = 시작일)에 옮긴다. 바뀐 것만 쓰므로 다시 돌려도 결과가 같다.
// 정원은 반 설정(classes.cap, 새 반 기본 20 — 0040)에서 읽는다. 같이 쓰기: 다음 학기마다 잠금 + from(예정 표 지문).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { enrollLog } from "../../lib/class_log.ts";
import { addMove, movesOf } from "../../lib/class_move.ts";
import { followed, followRecords, memberOf, noFollow } from "../../lib/class_follow.ts";
import { resendOf } from "../../lib/resend.ts";
import { dropKids, hasRecs, quitPlans, unplannedOf, type Unplanned } from "../../lib/class_drop.ts";
import { classOn, liveMoves, type MoveRow, QUIT, turnsOf } from "../../lib/class_on.ts";
import { ready0060, splitOn } from "../../lib/class_sci.ts";
import { NO_MATH, putSci, sciAfter, sciName } from "../../lib/class_sci_move.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { kstToday } from "../../lib/week_score.ts";
import { fail, sha256, strIn, uuidIn } from "../../lib/util.ts";

const MAX_ROWS = 500;
/** sci_class_id = 다음 학기 과학 반(0060 — 켠 과정에서만, 비면 다음 반과 같음) */
type Plan = { student_id: string; class_id: number | null; sci_class_id?: number | null; paused: boolean; note: string; ver: number; applied_at: string | null; from_term_id: number | null };

async function nextOf(tx: Tx, ws: string, id: unknown) {
  const t = await termOf(tx, ws, id);
  const [x] = await tx`select starts_on::text as starts_on from class.terms where id = ${t.id}`;
  return { ...t, starts_on: x.starts_on as string }; // 시작일이 빈 학기는 null — 쓰기 전에 notNext 가 막는다
}
/** 다음 학기가 아니면(이번 학기보다 뒤에 시작하지 않음 · 시작일 없음) 쓰지 않는다 — 지난 학기의 반을 덮어쓰지 않게. from = 이번 학기 시작일 */
function notNext(starts: string | null, from: string | null): void {
  if (!starts || (from != null && starts <= from)) fail(`이번 학기보다 뒤에 시작하는 학기가 아닙니다(시작일 ${starts ?? "없음"}). 다음 학기를 먼저 만드세요.`, 400, "not_next");
}
async function plansOf(tx: Tx, termId: number, split = false): Promise<Plan[]> {
  return await tx`select student_id::text as student_id, class_id::int as class_id,${split ? tx` sci_class_id::int as sci_class_id,` : tx``} paused, note, ver::int as ver, applied_at::text as applied_at, from_term_id::int as from_term_id
                  from class.next_places where term_id = ${termId} order by student_id` as unknown as Plan[];
}
/** 예정 표 지문(nextPlace from — 연 뒤에 다른 분이 바꿨는지) */
export async function planPrint(tx: Tx, termId: number): Promise<string> {
  const ps = await plansOf(tx, termId); // 과학 반을 고쳐도 ver 가 올라 지문이 달라진다
  return (await sha256(ps.map((p) => `${p.student_id}:${p.class_id ?? ""}:${p.paused ? 1 : 0}:${p.ver}`).join("|"))).slice(0, 16);
}
/** 반마다 예정 인원(그만둔 학생은 부르는 곳이 빼고 줌) · 정원 · 넘침(over) + 넘친 반 경고 목록. 새학기 읽기(classBoard next)·저장 응답·미리 보기가 같은 것을 돌려준다 */
export async function planCounts(tx: Tx, courseId: number, plans: Plan[], split = false) {
  const ks = await tx`select id::int as id, name, cap::int as cap from class.classes where course_id = ${courseId} and active order by sort, name, id`;
  const classes = ks.map((k) => ({ id: k.id as number, name: k.name as string, cap: (k.cap as number | null) ?? null, count: plans.filter((p) => p.class_id === k.id).length,
    ...(split ? { sci_count: plans.filter((p) => (p.sci_class_id ?? p.class_id) === k.id).length } : {}) }))
    .map((k) => ({ ...k, over: k.cap != null && k.count > k.cap }));
  return { classes, warnings: classes.filter((k) => k.over).map((k) => ({ class_id: k.id, name: k.name, count: k.count, cap: k.cap })) };
}

type Change = { student_id: string; name: string; action: "등록" | "반 바꿈" | "휴회만" | "그대로" | "건너뜀"; from_class: number | null; to_class: number | null;
  pause: boolean; why: string; /** 예정이 있지만 그만둔 학생(건너뜀) */ quit?: true; /** 시작일이 아닌 날부터 넣음(시작한 뒤 다시 수강한 학생 = 다시 듣는 날) */ on?: string; /** 과학 반(켠 과정만): 지금 · 적용 뒤. 빈 값 = 수학 반과 같음 */ from_sci?: number | null; to_sci?: number | null;
  /** 반이 바뀌는데 다음 학기 기록이 이미 있음(기록은 새 반을 따라간다. 창이 알림, 막지 않음 — 총괄 12-31) */ has?: true };
/** [새 학기에 넣기]가 쓴 이력의 메모 — 다시 적용할 때 사람이 옮긴 줄과 가른다 */
const APPLY = "새학기 반 나누기";
/** 적용하면 바뀌는 것(쓰지 않음). 같은 판단을 nextApply 가 그대로 쓴다 */
async function preview(tx: Tx, nt: { id: number; course_id: number; starts_on: string }) {
  const split = await splitOn(tx, nt.course_id), r60 = await ready0060(tx);
  const plans = await plansOf(tx, nt.id, split);
  const ids = plans.map((p) => p.student_id);
  const [quits, enr, names, mv] = await Promise.all([
    quitPlans(tx, nt.id),
    tx`select student_id::text as sid, class_id::int as class_id, status, ver::int as ver${split ? tx`, sci_class_id::int as sci_class_id` : tx``} from class.enrollments where course_id = ${nt.course_id} and student_id = any(${ids}::uuid[])`,
    tx`select id::text as id, name from people.students where id = any(${ids}::uuid[])`,
    tx`select id::int as id, student_id::text as sid, on_date::text as on_date, to_class::int as to_class, kind, note from class.class_moves where course_id = ${nt.course_id} and student_id = any(${ids}::uuid[]) ${r60 ? tx`and track is null` : tx``} order by on_date, id`,
  ]);
  const smv = split ? await tx`select id::int as id, student_id::text as sid, on_date::text as on_date, kind from class.class_moves where course_id = ${nt.course_id} and student_id = any(${ids}::uuid[]) and track is not null order by on_date, id` : [];
  const sciLast = new Map(ids.map((s) => [s, liveMoves(smv.filter((m) => m.sid === s) as unknown as MoveRow[]).at(-1)])); // 바로잡은 줄은 없던 것
  const E = new Map(enr.map((e) => [e.sid as string, e])), N = new Map(names.map((n) => [n.id as string, n.name as string]));
  const changes: Change[] = plans.map((p) => {
    const e = E.get(p.student_id), name = N.get(p.student_id) ?? "";
    // 과학 반: 다음 반을 정한 줄은 예정대로(예정이 비었으면 비움), 다음 반을 비운 줄(반은 그대로)은 과학 반도 그대로
    const from_sci = (e?.sci_class_id ?? null) as number | null, to_sci = p.class_id == null ? from_sci : sciAfter(p.class_id, p.sci_class_id ?? null);
    const base = { student_id: p.student_id, name, to_class: p.class_id, ...(split ? { from_sci, to_sci } : {}) };
    if (quits.has(p.student_id)) return { ...base, action: "건너뜀", quit: true, from_class: (e?.class_id ?? null) as number | null, pause: false, why: "그만둔 학생 — [다시 수강]을 먼저 누른 뒤 적용하세요" };
    if (!e) return { ...base, action: "등록", from_class: null, pause: p.paused, why: "" };
    const st = String(e.status), cur = e.class_id as number | null;
    const mine = mv.filter((m) => m.sid === p.student_id);
    const pause = p.paused && st !== "paused";
    const pauseLate = pause && mine.some((m) => (m.kind === "휴회" || m.kind === "복귀") && (m.on_date as string) > nt.starts_on);
    // 앞선 적용이 남긴 줄이 마지막이면(그 뒤 사람이 옮긴 적 없음) 건너뛰지 않고 시작일부터 다시 넣는다: 적용한 뒤 예정을 고친 학생 · 빠졌다가 뒤늦게 예정을 넣은 학생
    const turns = turnsOf(mine as unknown as MoveRow[]), end = turns.at(-1); // 바로잡거나 되돌린 줄은 없던 것
    const again = end?.on_date === nt.starts_on && (end.to_class ?? null) === cur && (end.kind === "새학기" || (end.kind === "입반" && mine.find((m) => m.id === end.id)?.note === APPLY)), back = again && cur == null;
    // 시작한 뒤에 [다시 수강]한 학생(그 뒤 옮긴 적 없음)은 다시 듣는 날부터 예정한 반으로 — 그 사이는 비어 있다
    const ret = end?.kind === "입반" && end.on_date >= nt.starts_on && turns.at(-2)?.kind === QUIT && turns.slice(0, -2).every((m) => m.on_date < nt.starts_on) ? end.on_date : "";
    const from = ret && ret !== nt.starts_on ? { on: ret, why: `다시 듣는 날(${ret})부터` } : { why: "" };
    const se = sciLast.get(p.student_id), last = se?.on_date ?? "", sciAgain = se?.kind === "새학기" && last === nt.starts_on;
    // 과학 반은 그대로인데 수학 반이 바뀌는 학생도, 학기 시작 뒤에 과학 반을 옮겼으면 그 사이 과학 수업이 새 수학 반으로 넘어가므로 건너뛴다
    const late = split && !back && (from_sci !== to_sci ? last >= nt.starts_on && !sciAgain : from_sci != null && p.class_id != null && p.class_id !== cur && last > nt.starts_on);
    if (late) return { ...base, to_class: p.class_id ?? cur, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작일 또는 뒤에 과학 반을 옮긴 학생 — 반편성의 반 옮기기로 하세요" };
    if (from_sci === to_sci && (p.class_id == null || p.class_id === cur)) {
      if (pauseLate) return { ...base, to_class: cur, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작 뒤 휴회·복귀를 적은 학생 — 반편성의 휴회로 하세요" };
      return { ...base, to_class: cur, action: pause ? "휴회만" : "그대로", from_class: cur, pause, ...from };
    }
    if (p.class_id !== cur && !again && !ret && turns.some((m) => (m.on_date as string) >= nt.starts_on)) {
      return { ...base, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작일 또는 뒤에 반을 옮긴 학생 — 반편성의 반 옮기기로 하세요" };
    }
    if (pauseLate) return { ...base, action: "건너뜀", from_class: cur, pause: false, why: "학기 시작 뒤 휴회·복귀를 적은 학생 — 반편성의 휴회로 하세요" };
    return { ...base, action: "반 바꿈", from_class: cur, pause, ...from };
  });
  const turned = changes.filter((c) => c.action === "반 바꿈"), has = await hasRecs(tx, nt.id, turned.map((c) => c.student_id));
  for (const c of turned) if (has.has(c.student_id)) c.has = true;
  const n = (a: Change["action"]) => changes.filter((c) => c.action === a).length;
  const gone = changes.filter((c) => c.quit).length, { classes, warnings } = await planCounts(tx, nt.course_id, plans.filter((p) => !quits.has(p.student_id)), split);
  return {
    starts_on: nt.starts_on, can_apply: kstToday() >= nt.starts_on, changes, classes, warnings,
    summary: { made: n("등록"), moved: changes.filter((c) => c.action === "반 바꿈" && (c.to_class !== c.from_class || c.to_sci !== c.from_sci)).length,
      paused: changes.filter((c) => c.pause).length, same: n("그대로"), skipped: n("건너뜀") - gone, ...(gone ? { quit: gone } : {}) },
  };
}

/** 이 학기를 향한 예정 가운데 아직 수강 등록에 옮기지 않은 학생 수(적용하면 정말 바뀌는 학생만 — 예정이 없어 빠질 학생은 넣고, 그대로 · 건너뜀은 빼고). 학기 시작일 전이거나 0명이면 칸을 싣지 않는다.
 *  적용을 마친 뒤에는 첫 물음에서 끝난다(classTerm 은 화면을 열 때마다 불린다) */
export async function nextWait(tx: Tx, termId: number): Promise<{ next_wait?: number }> {
  const r60 = await ready0060(tx);
  const rows = await tx`select p.student_id::text as sid, t.course_id::int as course_id, t.starts_on::text as starts_on, c.workspace_id as ws,
      (e.student_id is null or e.status = 'left' or p.class_id is distinct from coalesce(e.class_id, 0) ${r60 ? tx`or (p.sci_class_id is distinct from e.sci_class_id and c.split_sci)` : tx``} or (p.paused and e.status <> 'paused')) as turn
    from class.next_places p join class.terms t on t.id = p.term_id join class.courses c on c.id = t.course_id left join class.enrollments e on e.course_id = t.course_id and e.student_id = p.student_id
    where p.term_id = ${termId} and p.applied_at is null and t.starts_on <= ${kstToday()}::date`;
  if (!rows.length) return {};
  const wait = new Set(rows.filter((r) => r.turn).map((r) => r.sid as string)), nt = { id: termId, course_id: rows[0].course_id as number, starts_on: rows[0].starts_on as string };
  const drop = (await unplannedOf(tx, rows[0].ws as string, nt, null)).filter((x) => x.what === "drop").length;
  const n = drop + (wait.size ? await preview(tx, nt) : { changes: [] as Change[] }).changes.filter((c) => wait.has(c.student_id) && c.action !== "그대로" && c.action !== "건너뜀").length;
  return n ? { next_wait: n } : {};
}

/** 적용하면 쓰게 될 것의 지문(차례와 상관없음): 바뀌는 학생마다 하는 일 · 날짜 · 반 · 휴회 · 이미 적힌 기록, 건너뛰는 학생, 빠질 학생. '그대로' 와 글(이름 · 까닭)은 넣지 않는다.
 *  nextPreview 가 print 로 주고, 창이 [적용]에 seen 으로 되보낸다 */
const printOf = async (changes: Change[], drops: Unplanned[]): Promise<string> => {
  const rows = [...changes.filter((c) => c.action !== "그대로").map((c) => [c.student_id, c.action, c.on ?? "", c.from_class, c.to_class, c.from_sci ?? null, c.to_sci ?? null, c.pause, !!c.quit, !!c.has]),
    ...drops.filter((x) => x.what === "drop").map((x) => [x.student_id, "빠짐", x.class_id, x.sci_class_id ?? null, !!x.has])].map((r) => JSON.stringify(r)).sort();
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rows.join("\n"))));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
};
/** 적용해도 쓸 것이 없음(모두 그대로이거나 건너뜀) */
const nothingLeft = (changes: Change[], drops: Unplanned[]): boolean => changes.every((c) => c.action === "그대로" || c.action === "건너뜀") && !drops.some((x) => x.what === "drop");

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
      const rs = await resendOf(tx, ws, "nextPlace", body.client_key, me.email, body.was_keys);
      await tx`select pg_advisory_xact_lock(hashtext(${`class-next|${nt.id}`}))`;
      const now = await planPrint(tx, nt.id);
      const split = await splitOn(tx, nt.course_id);
      const warns = async () => { const quits = await quitPlans(tx, nt.id); return (await planCounts(tx, nt.course_id, (await plansOf(tx, nt.id)).filter((p) => !quits.has(p.student_id)))).warnings; };
      // 답만 잃고 다시: 지금 지문이 내 앞 저장이 남긴 그대로면(rs.had) 다른 분이 바꾼 것이 아니다.
      //   이미 끝난 열쇠(고쳐 다시 보낸 것이 아님)면 쓰지 않고 지금 것으로 답한다 — 고친 것보다 늦게 닿은 첫 저장이 나중 값을 덮지 않게
      const ended = rs.had != null && !rs.fix;
      if (ended && rs.had === now) return { ok: true, again: true, saved: 0, removed: 0, warnings: await warns(), from: now };
      if (ended || (body.from !== now && rs.had !== now)) return { ok: true, conflict: true, rows: await plansOf(tx, nt.id, split), from: now };
      // 전부 검사한 뒤 쓴다
      const raw = body.rows as Record<string, unknown>[];
      const rows = raw.map((r) => ({ sid: uuidIn(r?.student_id, "학생"), cls: r?.class_id == null || r.class_id === "" ? null : Number(r.class_id), paused: r?.paused === true,
        // 과학 반: 안 보내면 저장돼 있던 값 그대로, 다음 반과 같으면 비움
        sci: !split || !r || !("sci_class_id" in r) ? undefined : r.sci_class_id == null || r.sci_class_id === "" ? null : Number(r.sci_class_id),
        note: strIn(r?.note, 300, "메모는") }));
      const seen = new Set<string>();
      for (const r of rows) { if (seen.has(r.sid)) fail("한 학생이 두 줄에 있습니다(두 반 겹침). 한 반만 고르세요.", 400, "dup_student"); seen.add(r.sid); }
      const ok = new Set((await tx`select student_id::text as s from class.enrollments where course_id = ${t.course_id} and student_id = any(${[...seen]}::uuid[])`).map((x) => x.s as string));
      if (rows.some((r) => !ok.has(r.sid))) fail("이번 학기 과정의 수강생이 아닌 학생이 있습니다.");
      const cls = new Set((await tx`select id::int as id from class.classes where course_id = ${nt.course_id} and active`).map((x) => x.id as number));
      if (rows.some((r) => r.cls != null && (!Number.isSafeInteger(r.cls) || !cls.has(r.cls)))) fail("다음 학기 과정의 반이 아닌 것이 있습니다(숨긴 반 포함).");
      if (rows.some((r) => r.sci != null && (!Number.isSafeInteger(r.sci) || !cls.has(r.sci)))) fail("다음 학기 과정의 반이 아닌 것이 있습니다(숨긴 반 포함).");
      if (rows.some((r) => r.sci != null && r.cls == null)) fail(NO_MATH, 400, "no_math");
      const had = new Map((split ? await plansOf(tx, nt.id, true) : []).map((p) => [p.student_id, p.sci_class_id ?? null]));
      let saved = 0, removed = 0;
      for (const r of rows) {
        if (r.cls == null && !r.paused) {
          removed += (await tx`delete from class.next_places where term_id = ${nt.id} and student_id = ${r.sid} returning 1`).length;
          continue;
        }
        const sci = sciAfter(r.cls, r.sci === undefined ? had.get(r.sid) ?? null : r.sci);
        const [x] = await tx`insert into class.next_places (term_id, student_id, class_id, paused, from_term_id, note, updated_by${split ? tx`, sci_class_id` : tx``})
                             values (${nt.id}, ${r.sid}, ${r.cls}, ${r.paused}, ${t.id}, ${r.note}, ${me.email}${split ? tx`, ${sci}` : tx``})
                             on conflict (term_id, student_id) do update set ${split ? tx`sci_class_id = excluded.sci_class_id, ` : tx``}class_id = excluded.class_id, paused = excluded.paused, from_term_id = excluded.from_term_id,
                               note = excluded.note, applied_at = null, ver = class.next_places.ver + 1, updated_at = now(), updated_by = excluded.updated_by
                             where (class.next_places.class_id, class.next_places.paused, class.next_places.note) is distinct from (excluded.class_id, excluded.paused, excluded.note)
                               ${split ? tx`or class.next_places.sci_class_id is distinct from excluded.sci_class_id` : tx``}
                             returning 1 as n`;
        if (x) saved++;
      }
      await log(tx, me.email, "새학기 반 예정 저장", { term: nt.id, from_term: t.id, saved, removed }, ws, "class");
      const warnings = await warns(), from = await planPrint(tx, nt.id);
      await rs.keep(from);
      return { ok: true, saved, removed, warnings, from };
    },
  }),

  /** 미리 보기: { next_term_id, term_id?(이번 학기) } → { ok, starts_on, can_apply, changes, classes, warnings, summary, unplanned(예정이 없는 학생과 어떻게 되는지 — lib/class_drop.ts), print(적용할 것의 지문) } */
  defineAction({
    name: "nextPreview", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const nt = await nextOf(tx, ws, body.next_term_id);
      const P = await preview(tx, nt), U = await unplannedOf(tx, ws, nt, body.term_id);
      return { ok: true, ...P, unplanned: U, print: await printOf(P.changes, U) };
    },
  }),

  /** seen = 미리 보기의 print: 그사이 예정이나 반이 달라졌으면 쓰지 않고 { stale, need_ack } 와 새 미리 보기를 준다(담임 나누기와 같음). 안 보내면(옛 화면) 견주지 않는다.
   *    답만 잃고 다시 눌렀으면 앞 적용이 들어가 쓸 것이 없다 — 그때는 묻지 않고 '0명'으로 답한다.
   *  적용: { next_term_id, term_id?, seen? } → { ok, made, moved, paused, same, dropped(새 학기에서 뺀 학생 수), quit(예정이 있지만 그만둬서 넣지 않은 학생 수 — 있을 때만), skipped: { student_id, why }[](그만둔 학생은 빼고), unplanned(빼지 않은 학생) }. 시작일 전이면 400 not_started */
  defineAction({
    name: "nextApply", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const nt = await nextOf(tx, ws, body.next_term_id);
      // 예정을 넣을 때의 이번 학기(from_term_id) 가운데 가장 늦은 시작일과 견준다
      const [src] = await tx`select max(t.starts_on)::text as starts_on from class.next_places p join class.terms t on t.id = p.from_term_id where p.term_id = ${nt.id}`;
      notNext(nt.starts_on, (src?.starts_on as string | null) ?? null);
      if (kstToday() < nt.starts_on) fail(`다음 학기 시작일(${nt.starts_on})부터 적용할 수 있습니다. 그 전에는 예정만 고칠 수 있습니다.`, 400, "not_started");
      await tx`select pg_advisory_xact_lock(hashtext(${`class-next|${nt.id}`}))`;
      // 이 과정의 수강 줄을 번호 차례로 먼저 잠근다(기록 붙여넣기 · 시간표 저장도 이 차례 — 서로 기다리다 멈추지 않게). 세기 전에 잠가야 견준 뒤 다른 분이 반을 옮기지 못한다
      await tx`select 1 from class.enrollments where course_id = ${nt.course_id} order by student_id for update`;
      const P = await preview(tx, nt), U = await unplannedOf(tx, ws, nt, body.term_id);
      if (body.seen != null && !nothingLeft(P.changes, U)) {
        const print = await printOf(P.changes, U);
        if (body.seen !== print) return { ok: true, stale: true, need_ack: true, ...P, unplanned: U, print };
      }
      const [c] = await tx`select name from class.courses where id = ${nt.course_id}`;
      const course = String(c?.name ?? "");
      const recs = noFollow();
      let made = 0, moved = 0, paused = 0, same = 0, quit = P.summary.quit ?? 0;
      for (const ch of P.changes) {
        if (ch.action === "건너뜀") continue;
        if (ch.action === "그대로") { same++; await tx`update class.next_places set applied_at = coalesce(applied_at, now()) where term_id = ${nt.id} and student_id = ${ch.student_id}`; continue; }
        const [e] = await tx`select class_id::int as class_id, status from class.enrollments where course_id = ${nt.course_id} and student_id = ${ch.student_id} for update`, was = e ? await memberOf(tx, nt.course_id, ch.student_id) : null;
        if (e?.status === "left") { quit++; continue; } // 창을 연 뒤 다른 분이 그만둠으로 바꾼 학생(줄을 잠그고 다시 봄)
        const on = ch.on ?? nt.starts_on;
        const sciTo = { course_id: nt.course_id, student_id: ch.student_id, on_date: on, kind: "새학기" as const, note: APPLY };
        // 과학 반(켠 과정): 이력(과학 · 새학기)과 칸을 같이. 바뀐 것이 없으면 아무것도 쓰지 않는다
        const putNext = async () => {
          if (!await putSci(tx, me.email, sciTo, ch.from_sci ?? null, ch.to_sci ?? null)) return false;
          await enrollLog(tx, me.email, ws, { what: "반 이동", course_id: nt.course_id, course, student_id: ch.student_id, changes: { "과학 반": [await sciName(tx, ch.from_sci ?? null), await sciName(tx, ch.to_sci ?? null)], "날짜·종류": ["", `${on} 새학기`] } });
          return true;
        };
        const st = ch.pause ? "paused" : (e && e.status === "paused" ? "paused" : "active");
        if (!e) {
          await tx`insert into class.enrollments (course_id, student_id, class_id, status, updated_by) values (${nt.course_id}, ${ch.student_id}, ${ch.to_class}, ${st}, ${me.email})`;
          await enrollLog(tx, me.email, ws, { what: "수강 추가", course_id: nt.course_id, course, student_id: ch.student_id, changes: { 과정: ["", course] } });
          await putNext();
          made++;
        } else {
          const ms: MoveRow[] = await movesOf(tx, nt.course_id, ch.student_id);
          const from = classOn({ student_id: ch.student_id, class_id: e.class_id as number | null, status: String(e.status) }, ms, on);
          // 수학 반을 바꾸는 예정일 때만 그날의 반과 견준다 — 과학 반만 · 휴회만 예정한 학생이 시작 뒤에 반을 옮겼으면 옮기기 전 날의 반이 새 반으로 바뀌던 것
          const turn = ch.to_class !== (e.class_id ?? null) && ch.to_class !== from;
          if (turn) { // 반이 없던 학생도 '입반' 한 줄 — 줄이 없으면 앞 학기에도 이 반이던 것으로 보인다
            await addMove(tx, me.email, { course_id: nt.course_id, student_id: ch.student_id, on_date: on, from_class: from, to_class: ch.to_class, kind: from == null ? "입반" : "새학기", note: APPLY });
          }
          await tx`update class.enrollments set class_id = ${ch.to_class}, status = ${st}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                   where course_id = ${nt.course_id} and student_id = ${ch.student_id}`;
          const sciMoved = await putNext();
          if (turn || sciMoved) moved++;
          // (휴회만: 반은 그대로, 아래에서 휴회 줄)
        }
        if (ch.pause) {
          await addMove(tx, me.email, { course_id: nt.course_id, student_id: ch.student_id, on_date: on, from_class: ch.to_class, to_class: ch.to_class, kind: "휴회", note: "새학기 휴회" });
          paused++;
        }
        await followRecords(tx, ws, me.email, nt.course_id, ch.student_id, was, recs); // 시작한 뒤 늦게 적용하면 그사이 옛 반에 넣은 기록이 새 반을 따라간다
        await tx`update class.next_places set applied_at = now() where term_id = ${nt.id} and student_id = ${ch.student_id}`;
      }
      const dropped = await dropKids(tx, me.email, ws, nt, course, U);
      await log(tx, me.email, "새학기 반 적용", { term: nt.id, made, moved, paused, same, dropped, quit, skipped: P.summary.skipped }, ws, "class");
      return { ok: true, made, moved, paused, same, dropped, ...(quit ? { quit } : {}), skipped: P.changes.filter((c) => c.action === "건너뜀" && !c.quit).map((c) => ({ student_id: c.student_id, why: c.why })), unplanned: U.filter((x) => x.what !== "drop"), ...followed(recs) };
    },
  }),
];
