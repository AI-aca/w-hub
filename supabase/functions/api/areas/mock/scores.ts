// 성적 › 모의고사 › 성적 입력: 칸 단위 저장·붙여넣기·응시자 넣기/빼기·학년·칸 기록·되돌리기(영역 scores_mock).
// 칸 하나 = 응시 줄 × 문항. 그 칸만 저장하므로 여러 명이 같은 시험의 다른 칸을 동시에 넣어도 서로 지우지 않는다(원본 cellSet).
// 같은 칸을 두 사람이 고치면: 화면이 '고치기 전 값(from)'을 같이 보내고, 그사이 값이 바뀌었으면 거절한다(충돌 알림).
// 만점 초과·음수·숫자 아님은 저장 거절(원본 서버도 거절, D-04). 붙여넣기는 하나라도 틀리면 아무것도 넣지 않고 목록을 알린다(Q-05).
// 권한(Q-03): 점수 입력·응시자·학년 = 입력, 되돌리기·보존용 기록 고치기/빼기 = 관리. 센터 범위가 있는 계정은 그 센터 줄만.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "../../lib/perm.ts";
import { sameVer } from "../../lib/scope.ts";
import { fail, str } from "../../lib/util.ts";
import { checkScore, R9 } from "../../lib/mock_calc.ts";
import { bump, type Exam, examOf, MOCK_GRADES, sheetOut, type Subj } from "../../lib/mock_data.ts";
import { trackList, tracksOf } from "../../lib/student_tracks.ts";

const AREA = "scores_mock";
const isAdmin = (a: AreaAccess) => ROLE_RANK[a.role] >= ROLE_RANK.admin;

interface Att { id: number; student_id: string | null; center_id: number | null; ver: number; label: string }
async function attemptOf(tx: Tx, e: Exam, id: unknown, a: AreaAccess): Promise<Att> {
  const [t] = await tx`select x.id::int as id, x.student_id::text as student_id, x.center_id::int as center_id, x.ver,
                              coalesce(s.name || case when s.name_no > 0 then s.name_no::text else '' end, '보존용 기록') as label
                       from assess.attempts x left join people.students s on s.id = x.student_id
                       where x.id = ${Number(id)} and x.assessment_id = ${e.id}`;
  if (!t) fail("이 시험의 응시 줄이 아닙니다. 새로 불러온 뒤 다시 하세요.", 404, "not_found");
  if (!inCenters(a, t.center_id)) fail("담당 센터의 응시 줄이 아닙니다.", 403, "forbidden");
  if (!t.student_id && !isAdmin(a)) fail("보존용 기록(다른 센터의 과거 응시자)은 관리 권한만 고칠 수 있습니다.", 403, "forbidden");
  return t as unknown as Att;
}
async function itemOf(tx: Tx, e: Exam, id: unknown) {
  const [i] = await tx`select i.id::int as id, i.no, i.max::float as max, s.key from assess.items i join assess.sections s on s.id = i.section_id
                       where i.id = ${Number(id)} and i.assessment_id = ${e.id}`;
  if (!i) fail("이 시험의 문항이 아닙니다. 새로 불러온 뒤 다시 하세요.", 404, "not_found");
  return i as unknown as { id: number; no: string; max: number; key: Subj };
}
async function cur(tx: Tx, attId: number, itemId: number): Promise<number | null> {
  const [r] = await tx`select score::float as v from assess.item_scores where attempt_id = ${attId} and item_id = ${itemId}`;
  return r?.v ?? null;
}
/** 칸 쓰기: 빈칸이면 행을 지우고(빈칸 = 행 없음), 값이면 넣거나 바꾼다. 칸 기록(attempt_log)을 남긴다. */
async function put(tx: Tx, e: Exam, attId: number, itemId: number, before: number | null, v: number | null, by: string, field = "score"): Promise<void> {
  if (v == null) await tx`delete from assess.item_scores where attempt_id = ${attId} and item_id = ${itemId}`;
  else await tx`insert into assess.item_scores (attempt_id, item_id, score, updated_by) values (${attId}, ${itemId}, ${v}, ${by})
                on conflict (attempt_id, item_id) do update set score = excluded.score, ver = assess.item_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
  await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
           values (${e.id}, ${attId}, ${itemId}, ${field}, ${tx.json(before as never)}, ${tx.json(v as never)}, ${by})`;
}
/** 지금 과목 변경 번호(저장한 사람 화면이 자기 저장을 '다른 사람 입력'으로 알지 않게 돌려준다) */
async function revsOf(tx: Tx, examId: number) {
  const r = await tx`select key, rev from assess.sections where assessment_id = ${examId}`;
  const g = (k: string) => Number(r.find((x) => x.key === k)?.rev ?? 0);
  return { math: g("math"), sci: g("sci") };
}
const same = (a: number | null, b: number | null) => (a == null || b == null ? a === b : R9(a) === R9(b));

export default [
  /** 칸 하나 저장. from = 화면이 보고 있던 값(빈칸 null) — 그사이 다른 사람이 바꿨으면 거절 */
  defineAction({
    name: "mockCell", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      const t = await attemptOf(tx, e, body.attempt_id, access!);
      const it = await itemOf(tx, e, body.item_id);
      const c = checkScore(body.value, it.max);
      if (!c.ok) fail(`${t.label} ${it.no}번: ${c.err}이라 저장하지 않았습니다.`, 400, "bad_score");
      const before = await cur(tx, t.id, it.id);
      const from = body.from == null || body.from === "" ? null : Number(body.from);
      if (!same(before, from)) fail(`${t.label} ${it.no}번 칸을 그사이 다른 분이 ${before ?? "빈칸"}(으)로 바꿨습니다. 새 값을 확인한 뒤 다시 넣어 주세요.`, 409, "cell_conflict");
      const v = (c as { v: number | null }).v;
      if (!same(before, v)) { await put(tx, e, t.id, it.id, before, v, me.email); await bump(tx, e.id, it.key, me.email); }
      return { ok: true, value: v, revs: await revsOf(tx, e.id) };
    },
  }),

  /** 엑셀 붙여넣기: 여러 칸을 한꺼번에. 하나라도 틀리면(만점 초과·음수·숫자 아님) 아무것도 넣지 않고 틀린 칸 목록을 알린다(Q-05) */
  defineAction({
    name: "mockPaste", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      const cells = (Array.isArray(body.cells) ? body.cells : []).slice(0, 5000) as Record<string, unknown>[];
      if (!cells.length) fail("넣을 값이 없습니다.");
      const bad: string[] = [], todo: [Att, Awaited<ReturnType<typeof itemOf>>, number | null][] = [];
      const atts = new Map<number, Att>(), items = new Map<number, Awaited<ReturnType<typeof itemOf>>>();
      for (const x of cells) {
        const aid = Number(x.attempt_id), iid = Number(x.item_id);
        if (!atts.has(aid)) atts.set(aid, await attemptOf(tx, e, aid, access!));
        if (!items.has(iid)) items.set(iid, await itemOf(tx, e, iid));
        const t = atts.get(aid)!, it = items.get(iid)!, c = checkScore(x.value, it.max);
        if (!c.ok) bad.push(`${t.label} ${it.no}번(${str(x.value, 10)}: ${c.err})`);
        else todo.push([t, it, c.v]);
      }
      if (bad.length) fail(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${bad.slice(0, 15).join(", ")}${bad.length > 15 ? " …" : ""}`, 400, "bad_score");
      const touched = new Set<Subj>();
      for (const [t, it, v] of todo) {
        const before = await cur(tx, t.id, it.id);
        if (!same(before, v)) { await put(tx, e, t.id, it.id, before, v, me.email, "paste"); touched.add(it.key); }
      }
      for (const s of touched) await bump(tx, e.id, s, me.email);
      await log(tx, me.email, "모의 성적 붙여넣기", { id: e.id, cells: todo.length }, ws, AREA);
      return await sheetOut(tx, e, true);
    },
  }),

  /** 응시자 넣기: 명부 학생(입력). 센터는 학생의 지금 센터. 이미 있는 학생은 건너뜀. 보존용 기록은 화면에서 만들지 않는다(가져오기·옛 자료 복사만) */
  defineAction({
    name: "mockTakerAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      const ids = (Array.isArray(body.student_ids) ? body.student_ids : []).map((x) => str(x, 40)).filter(Boolean).slice(0, 500);
      if (!ids.length) fail("넣을 학생을 고르세요.");
      const studs = await tx`select id::text as id, center_id::int as center_id from people.students
                             where id::text = any(${ids}) and workspace_id = ${ws} and status = 'active'`;
      if (studs.length !== new Set(ids).size) fail("작업공간 명부에 없는 학생이 있습니다.");
      let added = 0;
      for (const s of studs) {
        if (!inCenters(access!, s.center_id as number | null)) fail("담당 센터의 학생이 아닙니다.", 403, "forbidden");
        const r = await tx`insert into assess.attempts (assessment_id, center_id, student_id, created_by, updated_by)
                           values (${e.id}, ${s.center_id}, ${s.id}, ${me.email}, ${me.email})
                           on conflict (assessment_id, student_id) where kind = 'mock' and student_id is not null do nothing returning id`;
        added += r.length;
      }
      if (added) { await bump(tx, e.id, "math", me.email); await log(tx, me.email, "모의 응시자 넣기", { id: e.id, added }, ws, AREA); }
      return await sheetOut(tx, e, true);
    },
  }),

  /** 학년(그 시점 학년) 바꾸기: 초6·중1·중2·중3·빈칸 */
  defineAction({
    name: "mockTakerSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      const t = await attemptOf(tx, e, body.attempt_id, access!);
      sameVer(t.ver, body.ver);
      const g = str(body.grade, 4);
      if (g && !MOCK_GRADES.includes(g)) fail("학년은 초6·중1·중2·중3 중에서 고르세요.");
      const [r] = await tx`update assess.attempts set grade_at = ${g || null}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where id = ${t.id} returning ver`;
      await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, after, email) values (${e.id}, ${t.id}, 'grade', ${tx.json(g as never)}, ${me.email})`;
      await bump(tx, e.id, "math", me.email);
      return { ok: true, ver: r.ver, grade: g, revs: await revsOf(tx, e.id) };
    },
  }),

  /** 응시자 빼기(그 줄의 점수도 함께 지워짐). 점수는 칸 기록에 남는다. 보존용 기록은 관리만. */
  defineAction({
    name: "mockTakerDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      const t = await attemptOf(tx, e, body.attempt_id, access!);
      const sc = await tx`select item_id::int as item_id, score::float as score from assess.item_scores where attempt_id = ${t.id} and score is not null`;
      for (const x of sc) {
        await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, email)
                 values (${e.id}, ${t.id}, ${x.item_id}, 'taker_delete', ${tx.json(x.score as never)}, ${me.email})`;
      }
      await tx`delete from assess.attempts where id = ${t.id}`;
      await bump(tx, e.id, "math", me.email); await bump(tx, e.id, "sci", me.email);
      await log(tx, me.email, "모의 응시자 빼기", { id: e.id, attempt_id: t.id, student_id: t.student_id, scores: sc.length }, ws, AREA);
      return await sheetOut(tx, e, true);
    },
  }),

  /** 응시자 고르기 목록(입력): 기본 = 영재학교·과학고 ∪ 실전특강 지금 학생(lib/student_tracks.ts), q 가 있으면 명부 전체에서 이름 찾기 */
  defineAction({
    name: "mockStudents", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, access }) => {
      const e = await examOf(tx, ws, body.id);
      const q = str(body.q, 40), cids = access!.center_ids;
      const rows = await tx`select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id, coalesce(c.name, '') as center
                            from people.students s left join org.centers c on c.id = s.center_id
                            where s.workspace_id = ${ws} and s.status = 'active' and (${cids === null} or s.center_id = any(${cids ?? []}))
                              and (${q === ""} or s.name like ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"})
                              and not exists (select 1 from assess.attempts a where a.assessment_id = ${e.id} and a.student_id = s.id)
                            order by s.name, s.name_no limit 2000`;
      const map = await tracksOf(tx, ws, rows.map((r) => String(r.id)));
      const out = rows.map((r) => ({ ...r, tracks: trackList(map.get(String(r.id))) }))
        .filter((r) => q !== "" || r.tracks.includes("sci") || r.tracks.includes("special"));
      return { ok: true, rows: out.slice(0, 500), searched: q !== "" };
    },
  }),

  /** 칸 기록(최근 200개): 누가·언제·칸·이전→이후(Q-06) */
  defineAction({
    name: "mockLog", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body }) => {
      const e = await examOf(tx, ws, body.id);
      const rows = await tx`select l.id::int as id, l.attempt_id::int as attempt_id, l.item_id::int as item_id, l.field, l.before, l.after, l.at, l.email,
                                   coalesce(s.name || case when s.name_no > 0 then s.name_no::text else '' end, case when a.id is null then '(뺀 응시자)' else '보존용 기록' end) as who,
                                   coalesce(i.no, '') as no, coalesce(sec.name, '') as subject
                            from assess.attempt_log l left join assess.attempts a on a.id = l.attempt_id left join people.students s on s.id = a.student_id
                            left join assess.items i on i.id = l.item_id left join assess.sections sec on sec.id = i.section_id
                            where l.assessment_id = ${e.id} order by l.at desc, l.id desc limit 200`;
      return { ok: true, rows };
    },
  }),

  /** 칸 하나를 기록의 '이전' 값으로 되돌리기(관리). 지금 값이 그 기록의 '이후' 값과 같을 때만(그 뒤 또 바뀌었으면 거절). 되돌린 것도 기록에 남는다. */
  defineAction({
    name: "mockRevert", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id);
      const [l] = await tx`select attempt_id::int as attempt_id, item_id::int as item_id, field, before, after from assess.attempt_log
                           where id = ${Number(body.log_id)} and assessment_id = ${e.id}`;
      if (!l || l.attempt_id == null || l.item_id == null || !["score", "paste", "revert"].includes(l.field)) fail("되돌릴 수 있는 칸 기록이 아닙니다.");
      const t = await attemptOf(tx, e, l.attempt_id, access!);
      const it = await itemOf(tx, e, l.item_id);
      const now = await cur(tx, t.id, it.id), after = l.after == null ? null : Number(l.after), before = l.before == null ? null : Number(l.before);
      if (!same(now, after)) fail("그 뒤에 이 칸이 또 바뀌었습니다. 칸 기록을 새로 불러온 뒤 다시 하세요.", 409, "cell_conflict");
      const c = checkScore(before, it.max);
      if (!c.ok) fail(`되돌릴 값이 지금 배점에 맞지 않습니다(${c.err}).`, 400, "bad_score");
      await put(tx, e, t.id, it.id, now, before, me.email, "revert");
      await bump(tx, e.id, it.key, me.email);
      await log(tx, me.email, "모의 칸 되돌리기", { id: e.id, log_id: Number(body.log_id) }, ws, AREA);
      return { ok: true, value: before, revs: await revsOf(tx, e.id) };
    },
  }),
];
