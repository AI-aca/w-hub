// 실전특강 반편성 읽기(classBoard, 짜임 문서 5절 · 부록 A6): 보기 now = 지금 반(반마다 학생 카드 · 반 이력) · next = 새학기 반 나누기(이번 학기 합친 석차순 명단 + 다음 학기 반 칸).
// next 의 next_class·next_paused = 새학기 예정(class.next_places, areas/class/next.ts), 반 칸 count = 예정 인원, warnings = 정원 넘침(막지 않음 — 기록표와 같음).
// 반 = 기준일(기본 오늘)의 반(반 이력, lib/class_on.ts). 석차·최종 = 결과의 합친 석차(areas/weekly/dashboard.ts groupRank — 묶음 = classes.rank_grp, 비면 반 혼자).
//   같은 과정이면 명단은 다음 학기 시작 전날까지로 본다 — 시작한 뒤에 열어도 이번 학기의 반 · 석차가 보이고, 새 학기에서 빠진 학생에게 뒤늦게 예정을 넣을 수 있게. 반이 없는 수강생도 넣는다(now_class null).
// 석차·점수는 성적(실전특강 평가) 영역 열람이 있을 때만 준다(now 는 없으면 null, next 는 석차가 본체라 403).
import type { Tx } from "../../lib/db.ts";
import { defineAction } from "../../lib/registry.ts";
import { accessMap, requireArea } from "../../lib/perm.ts";
import { termOf, ymdRead } from "../../lib/scope.ts";
import { dropTexts, quitPlans } from "../../lib/class_drop.ts";
import { classFor, classOn, fixesOf, type Member, membersOf, pausedOn, quitOf } from "../../lib/class_on.ts";
import { splitOn } from "../../lib/class_sci.ts";
import { sciAfter } from "../../lib/class_sci_move.ts";
import { kstToday } from "../../lib/week_score.ts";
import { fail, str } from "../../lib/util.ts";
import { groupRank, termPre } from "../weekly/dashboard.ts";
import { planCounts, planPrint } from "./next.ts";
import { withSci } from "./moves.ts";

type T = { id: number; course_id: number };
/** 그날의 과학 반(수학 반과 같으면 빈 값) */
const sciAt = (m: Member, on: string) => sciAfter(offOn(m, on) ? m.e.class_id : classOn(m.e, m.moves, on), classFor(m, on, true));
/** 그날 그만둔 학생인가(그만둔 날 전이면 아직 수강생) */
const offOn = (m: Member, on: string) => m.e.status === "left" && !(on < (quitOf(m.moves)?.on_date ?? ""));
type Ranked = { rank: number; final: number | null; sub: Record<number, number | null>; sci100: number | null; class_id: number };

/** 학기의 합친 석차: 묶음마다(반 하나짜리 묶음 포함) groupRank 한 번 → 학생 번호 → 석차·최종·과목 종합·과학(100) */
async function ranksOf(tx: Tx, t: T, on: string): Promise<Map<string, Ranked>> {
  const P = await termPre(tx, t);
  const out = new Map<string, Ranked>();
  const done = new Set<string>();
  for (const k of P.world.classes) {
    const g = String(k.rank_grp ?? "");
    const key = g ? `g:${g}` : `c:${k.id}`;
    if (done.has(key)) continue;
    done.add(key);
    const r = await groupRank(tx, t, g ? { rank_grp: g } : { class_id: k.id as number }, on, P);
    for (const x of r.rows) {
      out.set(x.row.student_id, { rank: x.rank, final: x.row.final, sub: Object.fromEntries(Object.entries(x.sub).map(([id, v]) => [id, v.total])),
        sci100: (x.row as unknown as { mockSci: number | null }).mockSci ?? null, class_id: (x.row as unknown as { class_id: number }).class_id });
    }
  }
  return out;
}

async function studentsOf(tx: Tx, ids: string[]) {
  const rs = await tx`select id::text as id, name, name_no::int as name_no, center_id::int as center_id, coalesce(school_name, '') as school_name
                      from people.students where id = any(${ids}::uuid[])`;
  return new Map(rs.map((r) => [r.id as string, r as unknown as { id: string; name: string; name_no: number; center_id: number | null; school_name: string }]));
}

export default [
  /** 반편성 읽기. { term_id, view: now|next, on_date?, next_term_id?(next) } — 응답 모양은 짜임 부록 A6(next 에는 from = 다음 과정 등록 지문을 더함) */
  defineAction({
    name: "classBoard", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      if (body.course_id != null && body.course_id !== "" && Number(body.course_id) !== t.course_id) fail("이 과정의 학기가 아닙니다.");
      const view = str(body.view, 8) || "now";
      let on = body.on_date == null || body.on_date === "" ? kstToday() : ymdRead(body.on_date);
      if (view === "now") {
        const split = await splitOn(tx, t.course_id);
        const scores = !!(await accessMap(tx, me))[ws]?.scores_weekly;
        const [classes, mem, enr] = await Promise.all([
          tx`select id::int as id, name, cap::int as cap, rank_grp from class.classes where course_id = ${t.course_id} order by sort, name, id`,
          membersOf(tx, t.course_id),
          tx`select student_id::text as sid, note, scores, ver::int as ver from class.enrollments where course_id = ${t.course_id}`,
        ]);
        const R = scores ? await ranksOf(tx, t, on) : new Map<string, Ranked>();
        const names = await studentsOf(tx, [...mem.keys()]);
        const extra = new Map(enr.map((e) => [e.sid as string, e]));
        const num = (v: unknown) => (v == null || v === "" ? null : Number(v));
        const rows = [...mem].map(([sid, m]) => {
          const x = extra.get(sid)!, sc = (x.scores ?? {}) as Record<string, unknown>, rk = R.get(sid);
          return {
            student: names.get(sid) ?? { id: sid, name: "", name_no: 0, center_id: null, school_name: "" },
            class_id: offOn(m, on) ? m.e.class_id : classOn(m.e, m.moves, on), ...(split ? { sci_class_id: sciAt(m, on) } : {}),
            status: offOn(m, on) ? "left" : pausedOn(m.e, m.moves, on) ? "paused" : "active",
            note: String(x.note ?? ""), rank: rk?.rank ?? null, final: rk?.final ?? null,
            entry: { alg: num(sc.alg), geo: num(sc.geo), com: num(sc.com), total: num(sc.total) },
            ver: x.ver as number, moves: (() => { const fx = new Map([...fixesOf(m.moves), ...fixesOf(m.sci ?? [])]), all = split ? withSci(m.moves, m.sci ?? []) : m.moves; return all.map(({ id, on_date, from_class, to_class, kind, note, by, at, ...x }) => ({ id, on_date, from_class, to_class, kind, note, by, at, fixes: fx.get(id) ?? null, ...("track" in x ? { track: x.track } : {}) })); })(),
          };
        }).sort((a, b) => a.student.name.localeCompare(b.student.name, "ko") || a.student.name_no - b.student.name_no);
        return {
          ok: true, on_date: on, scores, ...(split ? { split_sci: true } : {}),
          classes: classes.map((k) => ({ id: k.id, name: k.name, cap: k.cap ?? null, rank_grp: String(k.rank_grp ?? ""),
            count: rows.filter((r) => r.class_id === k.id && r.status !== "left").length })),
          rows,
        };
      }
      if (view !== "next") fail("보기는 now · next 입니다.");
      await requireArea(tx, me, ws, "scores_weekly", "viewer");
      const nt = await termOf(tx, ws, body.next_term_id);
      if (nt.id === t.id) fail("다음 학기를 고르세요(이번 학기와 같습니다).");
      const same = nt.course_id === t.course_id;
      const [lim] = await tx`select (starts_on - 1)::text as d from class.terms where id = ${nt.id}`;
      if (same && lim?.d && on > (lim.d as string)) on = lim.d as string;
      const split = await splitOn(tx, t.course_id), nsplit = same ? split : await splitOn(tx, nt.course_id);
      const [mem, R, plans] = await Promise.all([
        membersOf(tx, t.course_id), ranksOf(tx, t, on),
        tx`select student_id::text as sid, class_id::int as class_id,${nsplit ? tx` sci_class_id::int as sci_class_id,` : tx``} paused, applied_at::text as applied_at, note from class.next_places where term_id = ${nt.id}`,
      ]);
      const planOf = new Map(plans.map((p) => [p.sid as string, p]));
      // 앞서 다른 새 학기에서 이미 빠진 학생(on 까지의 빈 반 줄)은 반이 없어도 싣지 않는다
      const gone = same ? await dropTexts(tx, t.course_id) : new Map<string, { on: string }>();
      const live = [...mem].filter(([sid, m]) => m.e.status !== "left" && (classOn(m.e, m.moves, on) != null || (same && !((gone.get(sid)?.on ?? "9999") <= on))));
      const names = await studentsOf(tx, live.map(([sid]) => sid));
      const rows = live.map(([sid, m]) => {
        const rk = R.get(sid);
        return { student: names.get(sid)!, now_class: classOn(m.e, m.moves, on), rank: rk?.rank ?? null, sub: rk?.sub ?? {}, sci100: rk?.sci100 ?? null,
          final: rk?.final ?? null, paused: pausedOn(m.e, m.moves, on), next_class: (planOf.get(sid)?.class_id as number | null | undefined) ?? null,
          next_paused: planOf.get(sid)?.paused === true, next_note: String(planOf.get(sid)?.note ?? ""), applied: planOf.get(sid)?.applied_at != null,
          ...(split ? { now_sci_class: sciAt(m, on) } : {}), ...(nsplit ? { next_sci_class: (planOf.get(sid)?.sci_class_id as number | null | undefined) ?? null } : {}) };
      }).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.student.name.localeCompare(b.student.name, "ko") || a.student.name_no - b.student.name_no || (a.student.id < b.student.id ? -1 : 1));
      const quits = await quitPlans(tx, nt.id); // 예정이 있지만 그만둔 학생은 넣지 않으므로 인원에도 세지 않는다
      const pc = await planCounts(tx, nt.course_id, plans.filter((p) => !quits.has(p.sid as string)).map((p) => ({ class_id: p.class_id as number | null, sci_class_id: p.sci_class_id ?? null })) as never, nsplit);
      return { ok: true, on_date: on, from: await planPrint(tx, nt.id), target: { course_id: nt.course_id, term_id: nt.id, classes: pc.classes, ...(nsplit ? { split_sci: true } : {}) }, warnings: pc.warnings, rows,
        total: same ? rows.length : [...mem.values()].filter((m) => m.e.status !== "left").length }; // 수강생 모두(다른 과정의 새 학기면 rows 는 그 가운데 반이 있는 학생만)
    },
  }),
];
