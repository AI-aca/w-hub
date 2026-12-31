// 발송 기록(class.sends)의 칸 저장과, 보낸 때의 리포트 종이(0063 paper — 원장님 12-31 "보낸 때의 값을 남긴다 (지금 값도 함께 보임)").
//   리포트 화면은 늘 지금 값이다. 보낸 때와 지금 종이에 찍히는 값이 다르면 그 학생을 reportData 의 sent_changed 로 알리고, 보낸 때의 종이는 reportSentPaper 로 연다(볼 수 있는 계정 = 그 리포트를 볼 수 있는 계정, 고치는 길은 없음).
import type { Tx } from "../../lib/db.ts";
import { K_MAX, latestWin, termPeriods } from "../../lib/report_periods.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf, ymdDate } from "../../lib/scope.ts";
import { same } from "../../lib/class_change.ts";
import { fail, numIn, numOpt, str, strIn, uuidIn } from "../../lib/util.ts";
import { sciMarkOf } from "../../lib/class_sci.ts";
import { SCHOOL_NAMES, SCHOOLS } from "../../lib/weekly_admit.ts";
import { badRounds, noneOf, reportsOf, spanOf, tchOf } from "../../lib/report_calc.ts";
import { kstToday } from "../../lib/week_score.ts";
import { type At, type Copy, copyChanged, copyOf, type PlanRow } from "../../lib/report_copy.ts";
import { reportClass, setOf } from "../../lib/report_range.ts";
import { novData } from "../class/report_more.ts";
import { evalData, termPre } from "./dashboard.ts";
import { followsOf } from "./focus.ts";
import { setData } from "./report_set.ts";

type T = { id: number; course_id: number };
/** reportData 응답에서 여기서 읽는 것 */
export interface Paged { k: number; nov?: boolean; students?: { student_id: string }[]; reports?: { student_id: string }[] }

/** 한 반의 리포트 자료(reportData 응답). 보낸 때의 종이도 이 함수로 만든다 — 화면이 보는 값과 담는 값이 갈리지 않게.
 *  만든 리포트(0052 report_sets)는 그 범위로(setData), 전에 저장한 기간 · 3회씩 묶음은 여기서. */
// 리포트(차수 k): 한 반 학생 모두의 리포트 자료. k 없으면 점수가 들어온 가장 최근 기간(latestWin). 모의가 3회 미만이면 차수가 없다
export async function reportOf(tx: Tx, ws: string, t: { id: number; course_id: number }, classId: number, k0: unknown) {
  const [term] = await tx`select ends_on::text as ends_on from class.terms where id = ${t.id}`;
  const kIn = numOpt(k0, "차수", 0); // 없거나 0 이면 가장 최근 기간. 참·거짓·배열·글자는 400(차수 없어도 먼저 검사)
  // 만든 리포트(0052 report_sets)의 번호면 그 범위로 — 없으면 아래(저장된 기간 · 3회씩)
  const made = kIn == null || kIn < 1 ? null : await setOf(tx, t.id, kIn);
  if (made) return await setData(tx, ws, t, classId, made);
  const P = await termPre(tx, t), W = P.world;
  // 리포트 기간(0044): 저장본이 없으면 그 학기 시험을 회차 차례로 3회씩, 있으면 그 기간의 회차
  const TP = await termPeriods(tx, t.id, W.rounds, term?.ends_on ?? null), wins = TP.wins;
  const periods = TP.list.map((p) => ({ no: p.no, name: p.name, ids: p.ids, rounds: p.rounds, ver: p.ver }));
  const kwins = wins.filter((w) => w.k >= 1);
  const nov = TP.list.find((p) => p.no === 0);
  if (nov && (k0 === 0 || k0 === "0")) {
    // 11월 진단(기간 0): 학기 평가와 따로 — report_nov.ts
    // 모의고사만 보는 리포트라 수업 범위가 없다 — 마지막 시험 날에 맡고 있던 선생님
    const [m] = await tx`select max(date)::text as d from assess.assessments where id = any(${nov.ids}::bigint[])`, day = (m?.d as string | null) ?? kstToday();
    const tch = await tchOf(tx, [t.id], classId, day, day);
    const saved0 = new Map((await tx`select student_id, body from class.reports where term_id = ${t.id} and k = 0`).map((x) => [x.student_id as string, x.body as string]));
    const N = await novData(tx, ws, t, classId, nov.ids, tch, saved0);
    return { ok: true, nov: true, wins: kwins, k: 0, win: null, periods, saved: TP.saved, mockCount: W.rounds.length, ...N };
  }
  if (!kwins.length) return { ok: true, wins: [], k: 0, win: null, students: [], reports: [], mockCount: W.rounds.length, periods, saved: TP.saved };
  const w = kwins.find((x) => x.k === kIn) ?? latestWin(kwins, W.rounds);
  const k = w.k, R = TP.roundsOf(k);
  const pname = TP.saved ? TP.list.find((p) => p.no === k)?.name : undefined;
  const d = await evalData(tx, t.id, t.course_id, classId, { upto: w.upto, pre: P });
  const follows = await followsOf(tx, t.id) as unknown as { student_id: string; on_date: string; kind: string }[];
  const saved = new Map((await tx`select student_id, body from class.reports r where term_id = ${t.id} and k = ${k}
    and not exists (select 1 from class.report_sets s where s.term_id = r.term_id and s.no = r.k and s.deleted_at is not null)`).map((x) => [x.student_id as string, x.body as string])); // 삭제한(감춘) 리포트의 글이 같은 번호의 기간에 섞이지 않게
  const tch = await tchOf(tx, [t.id], classId, ...spanOf(kwins, w), { W, on: d.on });
  const reports = await reportsOf(tx, ws, { t, d, W, R, k, pname, saved, tch, wins, follows });
  return {
    ok: true, wins: kwins, k, win: w, students: d.rows.map((r) => { const has = reports.some((x) => x.student_id === r.student_id); return { student_id: r.student_id, name: r.name, ...sciMarkOf(d, r.student_id), has, ...noneOf(W, R, r.student_id, has) }; }),
    reports, cut: d.cut, groups: SCHOOL_NAMES, schools: SCHOOLS, mockCount: W.rounds.length, periods, saved: TP.saved, act_mode: d.rules.act_mode, test_mode: d.rules.test_mode, ...badRounds(W, R),
  };
}

const headOf = async (tx: Tx, t: T, classId: number) => (await tx`select c.name as course, t.name as term, k.id::int as class_id, k.name as cls,
    (select jsonb_object_agg(z.id, z.name) from class.classes z where z.course_id = c.id) as names from class.terms t join class.courses c on c.id = t.course_id join class.classes k on k.course_id = c.id
  where t.id = ${t.id} and k.id = ${classId}`)[0] as unknown as At | undefined;
const plansOf = async (tx: Tx, t: T, k: number) => (await tx`select student_id::text as student_id, line::int as line, title, academy, home, goal from class.report_plans where term_id = ${t.id} and k = ${k} order by student_id, line`) as unknown as (PlanRow & { student_id: string })[];

/** 지금 이 학생의 종이. 리포트에 보이는 반의 것이고, 리포트가 없으면 null(보낸 날만 적힌다) */
async function copyNow(tx: Tx, ws: string, t: T, sid: string, k: number, now: number | null): Promise<Copy | null> {
  const cls = await reportClass(tx, t, k, sid, now), at = cls == null ? undefined : await headOf(tx, t, cls);
  if (!at) return null;
  const D = await reportOf(tx, ws, t, at.class_id, k);
  return D.k === k ? copyOf(D, sid, (await plansOf(tx, t, k)).filter((p) => p.student_id === sid), at) : null; // 없는 번호면 reportOf 가 다른 기간을 준다
}
/** jsonb 칸은 글자가 아니라 값으로 넣는다 */
const row = (tx: Tx, v: Record<string, unknown>) => (v.paper ? { ...v, paper: tx.json(v.paper as never) } : v) as Record<string, never>;

/** reportData 에 붙이는 것: sent_changed = 보낸 뒤 종이의 값이 달라진 학생, sent_gone = 이 반에서 보냈는데 지금은 이 반의 리포트에 없는 학생. 없으면 칸을 싣지 않는다 */
export async function sentMarks(tx: Tx, t: T, classId: number, D: Paged): Promise<{ sent_changed?: string[]; sent_gone?: { student_id: string; name: string }[] }> {
  const here = (D.students ?? []).map((s) => s.student_id);
  const rows = (await tx`select s.student_id::text as sid, s.paper, p.name from class.sends s join people.students p on p.id = s.student_id
    where s.term_id = ${t.id} and s.kind = 'report' and s.k = ${D.k} and s.paper is not null and (s.student_id = any(${here}::uuid[]) or (s.paper->>'class_id')::int = ${classId}) order by p.name, p.name_no`) as unknown as { sid: string; paper: Copy; name: string }[];
  if (!rows.length) return {};
  const at = await headOf(tx, t, classId), plans = await plansOf(tx, t, D.k), inn = new Set(here);
  const changed = at ? rows.filter((x) => inn.has(x.sid) && copyChanged(x.paper, copyOf(D, x.sid, plans.filter((p) => p.student_id === x.sid), at))).map((x) => x.sid) : [];
  const gone = rows.filter((x) => !inn.has(x.sid)).map((x) => ({ student_id: x.sid, name: x.name }));
  return { ...(changed.length ? { sent_changed: changed } : {}), ...(gone.length ? { sent_gone: gone } : {}) };
}

export default [
  /** 발송 기록 칸 하나: { term_id, student_id, kind, k, field: sent_on | note | guide(안내 문구, 0050), value, from }. 보낸 날을 넣으면 보낸 사람 = 이 계정, 비우면 보낸 사람도 비움.
   *  리포트는 비어 있던 보낸 날을 적는 순간의 종이 내용을 서버가 만들어 함께 담는다(0063 paper). 날짜만 고치면 그대로 두고, 비우면 같이 비운다.
   *  guide 는 null 이 자동 문구(틀을 채운 글), 글(빈 글도)이 손으로 고친 글: value null = 자동으로 되돌림, from null = 자동이던 줄 */
  defineAction({
    name: "sendSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = uuidIn(body.student_id, "학생");
      const kind = body.kind === "report" ? "report" : body.kind === "letter" ? "letter" : fail("리포트 · 안내장 가운데 고르세요.");
      const k = kind === "letter" ? 0 : numIn(body.k, "리포트 번호", 0);
      if (k < 0 || k > K_MAX) fail("리포트 번호가 올바르지 않습니다.");
      const [e] = await tx`select class_id::int as class_id from class.enrollments where course_id = ${t.course_id} and student_id = ${sid}`;
      if (!e) fail("이 과정의 학생이 아닙니다.");
      const f = String(body.field ?? "");
      if (f !== "sent_on" && f !== "note" && f !== "guide") fail("보낸 날 · 메모 · 안내 문구 칸만 고칠 수 있습니다.");
      await tx`select pg_advisory_xact_lock(hashtext(${`class-send|${t.id}|${sid}|${kind}|${k}`}))`;
      const [cur] = await tx`select sent_on::text as sent_on, note, guide, ver from class.sends where term_id = ${t.id} and student_id = ${sid} and kind = ${kind} and k = ${k}`;
      if (f === "guide") {
        const old = (cur?.guide ?? null) as string | null, next = body.value == null ? null : strIn(body.value, 1000, "안내 문구는", old);
        if (old === next) return { ok: true, ver: Number(cur?.ver ?? 0), value: old };
        if ("from" in body && old !== (body.from == null ? null : str(body.from, Infinity))) return { ok: true, conflict: true, value: old, ver: Number(cur?.ver ?? 0) };
        const [x] = await tx`insert into class.sends ${tx({ term_id: t.id, student_id: sid, kind, k, guide: next, updated_by: me.email })}
                             on conflict (term_id, student_id, kind, k) do update set guide = excluded.guide, ver = class.sends.ver + 1, updated_at = now(), updated_by = excluded.updated_by returning ver`;
        await log(tx, me.email, next === null ? "안내 문구 자동으로 되돌림" : "안내 문구 고침", { term_id: t.id, k, field: f }, ws, "class");
        return { ok: true, ver: Number(x.ver), value: next };
      }
      const now = cur ? String(cur[f] ?? "") : "";
      const val = f === "note" ? strIn(body.value, 200, "메모는", now) : body.value ? ymdDate(body.value) : "";
      if (same(now, val)) return { ok: true, ver: Number(cur?.ver ?? 0), value: now };
      if ("from" in body && !same(now, str(body.from, Infinity))) return { ok: true, conflict: true, value: now, ver: Number(cur?.ver ?? 0) };
      const paper = kind === "report" && f === "sent_on" && val && !now ? await copyNow(tx, ws, t, sid, k, e.class_id as number | null) : null;
      // 만든 리포트에 이 학생의 종이가 없으면(기록 없음) 보낸 날을 새로 적지 않는다(총괄 결정 12-31). 전에 저장한 기간은 그 뒤 반을 옮긴 학생이 지금 반으로 찾아지지 않으므로 막지 않는다
      if (kind === "report" && f === "sent_on" && val && !now && !paper && await setOf(tx, t.id, k)) fail("이 학생은 기록이 없어 리포트가 없습니다. 보낸 날을 적지 않았습니다.");
      const v = f === "note" ? { note: val } : { sent_on: val || null, sent_by: val ? me.email : "", ...(kind === "report" && !(now && val) ? { paper } : {}) };
      const [x] = cur
        ? await tx`update class.sends set ${tx(row(tx, v))}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                   where term_id = ${t.id} and student_id = ${sid} and kind = ${kind} and k = ${k} returning ver`
        : await tx`insert into class.sends ${tx({ term_id: t.id, student_id: sid, kind, k, ...row(tx, v), updated_by: me.email })} returning ver`;
      await log(tx, me.email, kind === "report" ? "리포트 발송 기록" : "안내장 발송 기록", { term_id: t.id, k, field: f }, ws, "class");
      const [nm] = await tx`select coalesce((select name from core.users where email = s.sent_by), '') as sent_by from class.sends s
                            where term_id = ${t.id} and student_id = ${sid} and kind = ${kind} and k = ${k}`;
      return { ok: true, ver: Number(x.ver), value: val, sent_by: nm?.sent_by ?? "" };
    },
  }),

  /** 보낸 때의 종이 하나(보기만): { term_id, student_id, k } → { paper, sent_on, sent_by }. 삭제한(감춘) 리포트의 것은 주지 않는다 */
  defineAction({
    name: "reportSentPaper", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => {
      const t = await termOf(tx, ws, body.term_id), sid = uuidIn(body.student_id, "학생"), k = numIn(body.k, "리포트 번호", 0);
      const [x] = await tx`select s.paper, s.sent_on::text as sent_on, coalesce(u.name, '') as sent_by from class.sends s left join core.users u on u.email = nullif(s.sent_by, '')
        where s.term_id = ${t.id} and s.student_id = ${sid} and s.kind = 'report' and s.k = ${k} and s.paper is not null
          and not exists (select 1 from class.report_sets r where r.term_id = s.term_id and r.no = s.k and r.deleted_at is not null)`;
      if (!x) fail("보낸 때의 리포트가 없습니다. 보낸 날을 비웠거나 리포트가 삭제됐습니다.", 404, "not_found");
      return { ok: true, paper: x.paper, sent_on: x.sent_on, sent_by: x.sent_by };
    },
  }),
];
