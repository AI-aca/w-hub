// 실전특강 되돌리기 판정 하나(PR #90 검수 중간-2): 바뀐 내역 목록의 can_undo 와 되돌리기(classUndo)가 같은 함수로 판단한다
// (PR #89 undoWhy 와 같은 생각). 목록 한 쪽(50~100줄)은 필요한 지금 값을 종류마다 한 번에 읽는다(줄마다 조회하지 않음).
// 되돌리기 대상: 성적 칸(record) · 반편성 칸(roster) · 진도 칸(curr)의 edit·paste·undo. 나머지는 보기만(400 not_undoable).
// 판정 순서 = 되돌리기가 실제로 거절하는 순서: 대상 → 영역 권한(편집·열림) → 칸이 지금 있음 → 가장 최근 기록 → 지금 값 = 기록의 '이후'
//   → 되돌린 값을 지금 넣을 수 있음(만점·평가 회차·반이 이 과정에 있음·숨긴 반) → 담당 강사 범위(그 학기·그 칸 / 반편성은 지금 반과 돌아갈 반 모두).
import { ready0044 } from "./class_homeroom.ts";
import { ready0057 } from "./class_term_home.ts";
import { ready0060 } from "./class_sci.ts";
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { areaOpen } from "./area_open.ts";
import { EV } from "./class_words.ts";
import { seenScore } from "./week_score.ts";
import { ownKid, same, type Target, teacherScope, type TeacherScope } from "./class_change.ts";

export const UNDO: Target[] = ["record", "roster", "curr"];
export const UNDO_KINDS = ["edit", "paste", "undo"];

/** 같은 칸의 더 나중 기록이 있는가(진도 칸은 그 주차를 지운 기록도). 대상마다 따로 된 exists 로 나눠 색인을 탄다(검수 중간-3 —
 *  case 한 식이면 기본 키를 줄마다 훑었다): 성적 = change_log_rec_later_idx, 반편성 = change_log_ros_later_idx, 진도·주차 = change_log_ref_idx. */
export const LATER = (tx: Tx) => tx`(
     (l.target = 'record' and exists (select 1 from class.change_log m where m.session_id = l.session_id and m.class_id = l.class_id
        and m.student_id = l.student_id and m.target = 'record' and m.field = l.field and m.id > l.id))
  or (l.target = 'roster' and exists (select 1 from class.change_log m where m.student_id = l.student_id and m.course_id = l.course_id
        and m.target = 'roster' and m.field = l.field and m.term_id is not distinct from l.term_id and m.id > l.id))
  or (l.target = 'curr' and exists (select 1 from class.change_log m where m.ref_id = l.ref_id and m.target = 'curr'
        and m.subject_id = l.subject_id and m.class_id = l.class_id and m.field = l.field and m.id > l.id))
  or (l.target = 'curr' and exists (select 1 from class.change_log m where m.ref_id = l.ref_id and m.target = 'week' and m.kind = 'delete' and m.id > l.id)))`;

export interface Why { status: number; code: string; msg: string }
/** 판정에 쓰는 기록 한 줄(classLog 의 줄 · classUndo 가 읽은 줄 같은 모양) */
export interface ULog {
  id: number; target: string; kind: string; field: string; course_id: number; term_id: number | null;
  session_id: number | null; class_id: number | null; subject_id: number | null; student_id: string | null; ref_id: number | null;
  before: unknown; after: unknown; later: boolean; email: string;
}

const W = (status: number, code: string, msg: string): Why => ({ status, code, msg });
const NOT_LATEST = W(409, "not_latest", "이 칸을 그 뒤에 고친 기록이 있어 되돌릴 수 없습니다. 가장 최근 기록부터 되돌려 주세요.");
const CONFLICT = W(409, "cell_conflict", "지금 값이 그 기록의 '이후' 값과 달라 되돌릴 수 없습니다. 다시 불러와 확인해 주세요.");
const MINE = W(403, "not_mine", "담당하신 반·과목의 칸만 고칠 수 있습니다.");
const REC_F = ["att", "book", "beh", "nt", "hw", "act", "test", "mock", "act_g"];
const recVal = (f: string, v: unknown) => (v == null ? null : f === "test" || f === "mock" ? Number(v) : v);

/** 기록마다 되돌릴 수 없는 까닭(없으면 null). me 의 지금 권한·담당 범위로 본다. revOf = 날짜 붙은 복습 점수를 '테스트' 칸으로 보는 학기인가(lib/week_test.ts) */
export async function undoWhy(tx: Tx, ws: string, me: Me, logs: ULog[], revOf: (course: number, term: number) => Promise<boolean>): Promise<Map<number, Why | null>> {
  const out = new Map<number, Why | null>();
  const sw = await areaOpen(tx, me, ws, "scores_weekly", "editor"), cls = await areaOpen(tx, me, ws, "class", "editor");
  // 담당 강사 범위: 성적·진도는 그 학기, 반편성은 그 과정(쓰기 함수 recordSave·currWrite·rosterWrite 와 같은 단위)
  const scopes = new Map<string, TeacherScope | null>();
  const scope = async (area: "sw" | "cls", f: { term_id?: number; course_id?: number }) => {
    const k = `${area}:${f.term_id ?? ""}:${f.course_id ?? ""}`;
    if (!scopes.has(k)) scopes.set(k, await teacherScope(tx, ws, me, area === "sw" ? sw : cls, f));
    return scopes.get(k)!;
  };
  const rec = logs.filter((l) => l.target === "record"), ros = logs.filter((l) => l.target === "roster"), cur = logs.filter((l) => l.target === "curr");
  // 성적: 칸(회차 × 반)·회차·만점·지금 값
  const ss = rec.map((l) => Number(l.session_id)), ks = rec.map((l) => Number(l.class_id)), st = rec.map((l) => String(l.student_id));
  const cells = new Map((rec.length ? await tx`select sc.session_id::int as s, sc.class_id::int as k, sc.subject_id::int as sub, sc.staff_id::text as staff,
        x.mock, x.term_id::int as term_id, t.course_id::int as course_id,
        coalesce((select m.max_score::float from class.mock_max m where m.session_id = sc.session_id and m.subject_id = sc.subject_id),
                 (select (r.mock_default ->> sc.subject_id::text)::float from class.rules r where r.course_id = t.course_id)) as mx
      from class.session_cells sc join class.sessions x on x.id = sc.session_id join class.terms t on t.id = x.term_id
      join unnest(${ss}::bigint[], ${ks}::bigint[]) as u(s, k) on sc.session_id = u.s and sc.class_id = u.k` : []).map((r) => [`${r.s}:${r.k}`, r]));
  const recNow = new Map((rec.length ? await tx`select r.session_id::int as s, r.class_id::int as k, r.student_id::text as st, r.att, r.book, r.beh, r.nt, r.hw, r.act, r.act_g,
        r.test::float as test, r.mock::float as mock from class.records r
      join unnest(${ss}::bigint[], ${ks}::bigint[], ${st}::uuid[]) as u(s, k, st) on r.session_id = u.s and r.class_id = u.k and r.student_id = u.st` : [])
    .map((r) => [`${r.s}:${r.k}:${r.st}`, r]));
  // '테스트' 칸에 보이는 날짜 붙은 복습 점수(한 수업에 둘이면 앞 차수 — week_test.ts marksOn 과 같음): 있으면 그것이 지금 값
  const tl = rec.filter((l) => l.field === "test"), rev = new Set<number>();
  for (const [t, c] of new Map(tl.filter((l) => l.term_id != null).map((l) => [Number(l.term_id), l.course_id]))) if (await revOf(c, t)) rev.add(t);
  const ml = tl.filter((l) => rev.has(Number(l.term_id)));
  const mark = new Map((ml.length ? await tx`select distinct on (u.s, u.k, v.student_id) u.s::int as s, u.k::int as k, v.student_id::text as st, v.score::float as score, v.state
      from unnest(${ml.map((l) => Number(l.session_id))}::bigint[], ${ml.map((l) => Number(l.class_id))}::bigint[], ${ml.map((l) => String(l.student_id))}::uuid[]) as u(s, k, st)
      join class.session_cells sc on sc.session_id = u.s and sc.class_id = u.k
      join class.review_scores v on v.session_id = u.s and v.student_id = u.st and v.subject_id = sc.subject_id order by u.s, u.k, v.student_id, v.no` : [])
    .map((r) => [`${r.s}:${r.k}:${r.st}`, seenScore(r as unknown as { score: number | null; state: string })]));
  // 반편성: 지금 수강 줄 · 돌아갈 반
  const rc = ros.map((l) => l.course_id), rs = ros.map((l) => String(l.student_id));
  const enr = new Map((ros.length ? await tx`select e.course_id::int as c, e.student_id::text as st, e.class_id::int as class_id, e.status, e.scores, e.note,
      ${(await ready0044(tx)) ? tx`e.prev_class, e.homeroom_staff_id::text as homeroom_staff_id` : tx`''::text as prev_class, null::text as homeroom_staff_id`}${(await ready0060(tx)) ? tx`, case when (select c.split_sci from class.courses c where c.id = e.course_id) then e.sci_class_id::int end as sci_class_id` : tx``}
      from class.enrollments e join unnest(${rc}::bigint[], ${rs}::uuid[]) as u(c, st) on e.course_id = u.c and e.student_id = u.st` : []).map((r) => [`${r.c}:${r.st}`, r]));
  // 담임을 학기마다 적은 기록(0057 — 줄에 학기가 있음)은 그 학기 담임과 견준다. 그 학기 줄이 없으면 과정의 담임
  const hl = ros.filter((l) => l.field === "homeroom_staff_id" && l.term_id != null);
  const homes = new Map((hl.length && await ready0057(tx) ? await tx`select h.term_id::int as t, h.student_id::text as st, h.staff_id::text as staff from class.term_student_homerooms h
      join unnest(${hl.map((l) => Number(l.term_id))}::bigint[], ${hl.map((l) => String(l.student_id))}::uuid[]) as u(t, st) on h.term_id = u.t and h.student_id = u.st` : []).map((r) => [`${r.t}:${r.st}`, (r.staff ?? null) as string | null]));
  // 기록의 '이전' {id, name} 은 반 칸이면 반 번호, 담임 칸이면 선생님 번호(글자) — 칸마다 제 표에서만 찾는다(담임 번호를 반 번호로 읽어 목록이 통째로 안 열리던 것, 12-29)
  const backId = (l: ULog) => (l.before as { id?: unknown } | null)?.id ?? null;
  const ids = [...new Set([...[...ros, ...cur].map((l) => l.class_id), ...ros.filter((l) => l.field === "class_id" || l.field === "sci_class_id").map(backId)].filter((x) => x != null).map(Number).filter(Number.isSafeInteger))];
  const classes = new Map((ids.length ? await tx`select id::int as id, course_id::int as course_id, active from class.classes where id = any(${ids}::bigint[])` : []).map((r) => [r.id as number, r]));
  const hids = [...new Set(ros.filter((l) => l.field === "homeroom_staff_id").map(backId).filter((x) => x != null).map(String))];
  const staff = new Set((hids.length ? await tx`select id::text as id from org.staff where workspace_id = ${ws} and id::text = any(${hids}::text[])` : []).map((r) => r.id as string));
  // 진도: 주차(학기) · 지금 칸 값 · 과목
  const wk = [...new Set(cur.map((l) => Number(l.ref_id)))];
  const weeks = new Map((wk.length ? await tx`select id::int as id, term_id::int as term_id from class.weeks where id = any(${wk}::bigint[])` : []).map((r) => [r.id as number, r]));
  const cw = cur.map((l) => Number(l.ref_id)), cs = cur.map((l) => Number(l.subject_id)), ck = cur.map((l) => Number(l.class_id));
  const curNow = new Map((cur.length ? await tx`select c.week_id::int as w, c.subject_id::int as s, c.class_id::int as k, c.content, c.important from class.curriculum c
      join unnest(${cw}::bigint[], ${cs}::bigint[], ${ck}::bigint[]) as u(w, s, k) on c.week_id = u.w and c.subject_id = u.s and c.class_id = u.k` : [])
    .map((r) => [`${r.w}:${r.s}:${r.k}`, r]));
  const subIds = [...new Set(cur.map((l) => Number(l.subject_id)))];
  const subs = new Map((subIds.length ? await tx`select id::int as id, course_id::int as course_id from class.subjects where id = any(${subIds}::bigint[])` : []).map((r) => [r.id as number, r]));

  for (const l of logs) {
    out.set(l.id, await one(l));
  }
  return out;

  async function one(l: ULog): Promise<Why | null> {
    if (!UNDO.includes(l.target as Target) || !UNDO_KINDS.includes(l.kind)) return W(400, "not_undoable", "이 기록은 보기만 합니다(되돌리기는 성적·반편성·진도 칸만).");
    const f = l.field;
    if (l.target === "record") {
      if (!sw) return W(403, "forbidden", "이 기록을 되돌릴 권한이 없습니다.");
      if (!REC_F.includes(f)) return W(400, "not_undoable", "이 기록은 보기만 합니다.");
      const c = cells.get(`${l.session_id}:${l.class_id}`);
      if (!c) return W(404, "not_found", "없는 회차 칸입니다. 그사이 회차가 삭제됐거나 반 칸이 빠졌습니다. 다시 불러오세요.");
      const sc = await scope("sw", { term_id: c.term_id });
      if (sc && c.staff !== sc.staff) return MINE;
      if (l.later) return NOT_LATEST;
      const at = `${l.session_id}:${l.class_id}:${l.student_id}`, r = recNow.get(at);
      if (!same(f === "test" && rev.has(Number(l.term_id)) && mark.has(at) ? mark.get(at) : recVal(f, r?.[f]), l.after)) return CONFLICT;
      if (f === "mock" && l.before != null) {
        if (!c.mock) return W(400, "bad_request", `${EV} 회차가 아닙니다.`);
        if (c.mx != null && Number(l.before) > Number(c.mx)) return W(400, "bad_request", `만점(${c.mx})을 넘을 수 없습니다.`);
      }
      return null;
    }
    if (!cls) return W(403, "forbidden", "이 기록을 되돌릴 권한이 없습니다.");
    if (l.target === "roster") {
      const e = enr.get(`${l.course_id}:${l.student_id}`);
      if (!e) return W(404, "not_found", "이 과정의 수강생이 아닙니다.");
      if (l.later) return NOT_LATEST;
      const s0 = (e.scores ?? {}) as Record<string, unknown>, hk = `${l.term_id}:${l.student_id}`;
      const now: Record<string, unknown> = { class_id: e.class_id, sci_class_id: e.sci_class_id ?? null, status: e.status, note: e.note ?? "", alg: s0.alg ?? null, geo: s0.geo ?? null, com: s0.com ?? null,
        prev_class: e.prev_class ?? "", homeroom_staff_id: homes.has(hk) ? homes.get(hk)! : e.homeroom_staff_id ?? null };
      if (!(f in now)) return W(400, "not_undoable", "이 기록은 보기만 합니다.");
      if (!same(now[f], l.after)) return CONFLICT;
      const back = f === "class_id" || f === "sci_class_id" || f === "homeroom_staff_id" ? backId(l) : l.before;
      const next = { ...now, [f]: back };
      const at = f === "sci_class_id" ? "sci_class_id" : "class_id"; // 견줄 반 칸(과학 반을 되돌릴 때는 과학 반)
      const nk = next[at] == null ? null : Number(next[at]);
      if (f === at && nk != null && classes.get(nk)?.course_id !== l.course_id) return W(400, "bad_request", "이 과정의 반이 아닙니다.");
      if (f === "homeroom_staff_id" && back != null && !staff.has(String(back))) return W(400, "bad_request", "이 작업공간의 선생님이 아닙니다."); // 그사이 지워진 선생님(rosterWrite 와 같은 규칙)
      const sc = await scope("cls", { course_id: l.course_id, ...(l.term_id != null ? { term_id: l.term_id } : {}) });
      // 넣을 반은 어느 반이든(화면이 먼저 물음). 내가 한 반 바꿈이면 지금 다른 선생님 반에 있어도 · 미배정으로도 되돌린다(잘못 넣은 것을 스스로 바로잡게)
      const kid = (now[at] ?? e.class_id) as number | null;
      if (sc && !(f === at && l.email === me.email) && !(ownKid(sc, kid) && (f !== "class_id" || nk != null))) return MINE;
      // 숨긴 반: 새로 배정하거나 그 반에서 '수강 중'으로 되돌리지 못함(rosterWrite 와 같은 규칙)
      if (nk != null && next.status !== "left" && (nk !== now[at] || e.status === "left") && classes.get(nk)?.active === false) {
        return W(400, "class_hidden", "숨긴 반에는 수강 중인 학생을 둘 수 없습니다. 설정에서 반을 '목록에 보이기'로 되살리거나 다른 반을 고르세요.");
      }
      return null;
    }
    // 진도 칸
    const w = weeks.get(Number(l.ref_id));
    const c = curNow.get(`${l.ref_id}:${l.subject_id}:${l.class_id}`);
    if (!w || l.later) return NOT_LATEST; // 주차가 지워졌으면 그 주 진도 기록은 되돌리지 못함
    if (f !== "content" && f !== "important") return W(400, "not_undoable", "이 기록은 보기만 합니다.");
    const now = { content: c ? String(c.content) : "", important: c ? c.important === true : false };
    if (!same(now[f], l.after)) return CONFLICT;
    if (classes.get(Number(l.class_id))?.course_id !== l.course_id || subs.get(Number(l.subject_id))?.course_id !== l.course_id) {
      return W(400, "bad_request", "이 과정의 반·과목이 아닙니다.");
    }
    const sc = await scope("cls", { term_id: w.term_id });
    if (sc && !sc.cells.has(`${l.class_id}:${l.subject_id}`)) return MINE;
    return null;
  }
}
