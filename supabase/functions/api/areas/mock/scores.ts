// 성적 › 모의고사 › 성적 입력: 칸 단위 저장·붙여넣기·응시자 넣기/빼기·학년·칸 기록·되돌리기(영역 scores_mock).
// 칸 하나 = 응시 줄 × 문항. 그 칸만 저장하므로 여러 명이 같은 시험의 다른 칸을 동시에 넣어도 서로 지우지 않는다(원본 cellSet).
// 같은 칸을 두 사람이 고치면: 화면이 '고치기 전 값(from)'을 같이 보내고, 그사이 값이 바뀌었으면 거절한다(충돌 알림).
// 만점 초과·음수·숫자 아님은 저장 거절(원본 서버도 거절, D-04). 붙여넣기는 틀린 칸만 빼고 넣는다(skip_bad — 아래 mockPaste).
// 권한(Q-03): 점수 입력·응시자·학년 = 입력, 되돌리기·보존용 기록 고치기/빼기 = 관리. 센터 범위가 있는 계정은 그 센터 줄만.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "../../lib/perm.ts";
import { sameVer } from "../../lib/scope.ts";
import { fail, numIn, str } from "../../lib/util.ts";
import { checkScore, R9 } from "../../lib/mock_calc.ts";
import { bump, type Exam, examOf, examTags, MOCK_GRADES, sheetOut, takerGrades, type Subj } from "../../lib/mock_data.ts";
import { trackList, tracksOf } from "../../lib/student_tracks.ts";
import { setLog } from "../../lib/mock_setup.ts";
import { wasIn } from "../../lib/mock_setcell.ts";
import { isNamed, splitTag, squash } from "../../lib/name_find.ts";
import { tagged } from "../../lib/same_name.ts";
import { seenScores } from "../../lib/seen.ts";
import { logOpts, logPage, OLD_FIELDS, UNDO_FIELDS, undoneByMe, undoWhy } from "../../lib/mock_log.ts";
import { mockOwn, notMine, ownArea, ownPart } from "../../lib/mock_own.ts";
import syncActions from "./sync.ts";
import { restorePoints, restorePreview, restoreTo } from "../../lib/mock_restore.ts";
import { josa } from "../../lib/josa.ts";

const AREA = "scores_mock";
const isAdmin = (a: AreaAccess) => ROLE_RANK[a.role] >= ROLE_RANK.admin;

interface Att { id: number; student_id: string | null; center_id: number | null; ver: number; name: string | null; grade?: string | null }
/** 알림 글의 학생 이름(화면 표와 같은 구별 글). 틀렸을 때만 부른다 */
const whoOf = (tags: Record<string, string>, t: Att): string => (t.student_id ? tagged(tags, t.student_id, t.name) : "보존용 기록");
/** 응시 줄을 잠그고 읽는다(for update): 같은 학생 줄의 칸을 동시에 저장하면 차례로 처리돼, 나중 요청은 앞 요청이 쓴 값을 보고 충돌을 판단한다.
 *  빈칸(행 없음)은 item_scores 행으로 잠글 수 없어 응시 줄을 잠근다. 잠그는 순서는 늘 응시 줄 → 과목 변경 번호(sections) → 시험(assessments). */
async function attemptOf(tx: Tx, e: Exam, id: unknown, a: AreaAccess): Promise<Att> {
  const [t] = await tx`select x.id::int as id, x.student_id::text as student_id, x.center_id::int as center_id, x.ver,
                              s.name, x.grade_at as grade
                       from assess.attempts x left join people.students s on s.id = x.student_id
                       where x.id = ${numIn(id, "응시 줄 번호")} and x.assessment_id = ${e.id} for update of x`;
  if (!t) fail("이 시험의 응시 줄이 아닙니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  canEdit(a, t as unknown as Att);
  return t as unknown as Att;
}
function canEdit(a: AreaAccess, t: Att): void {
  if (!inCenters(a, t.center_id)) fail("담당 센터의 응시 줄이 아닙니다.", 403, "forbidden");
  if (!t.student_id && !isAdmin(a)) fail("보존용 기록(다른 센터의 과거 응시자)은 관리 권한만 고칠 수 있습니다.", 403, "forbidden");
}
/** 한 번에 붙여넣을 수 있는 칸 수. 넘으면 말없이 자르지 않고 아무것도 넣지 않고 알린다(화면도 미리 막는다) */
const MAX_PASTE = 5000;
async function itemOf(tx: Tx, e: Exam, id: unknown) {
  const [i] = await tx`select i.id::int as id, i.no, i.area, i.max::float as max, s.key from assess.items i join assess.sections s on s.id = i.section_id
                       where i.id = ${numIn(id, "문항 번호")} and i.assessment_id = ${e.id}`;
  if (!i) fail("이 시험의 문항이 아닙니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
  return i as unknown as { id: number; no: string; area: string; max: number; key: Subj };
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
/** 지금 과목 변경 번호(저장한 사람 화면이 자기 저장을 '다른 사람 입력'으로 알지 않게 돌려준다). 저장의 답에는 그 저장이 올린 과목만 싣는다 —
 *  다른 분이 올린 번호까지 주면 화면이 그것도 제 것으로 따라가 그분의 값을 받지 않는다 */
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
      const e = await examOf(tx, ws, body.id, true);
      const t = await attemptOf(tx, e, body.attempt_id, access!);
      const it = await itemOf(tx, e, body.item_id);
      const own = await mockOwn(tx, ws, e.id, me, access!); // 실전특강 과목 선생님은 자기 과목 칸만(lib/mock_own.ts)
      if (own && !ownArea(own, it.key, it.area)) notMine(own, `${it.no}번(${it.area || "영역 없음"})은`);
      const c = checkScore(body.value, it.max);
      if (!c.ok) fail(`${whoOf(await examTags(tx, e.id), t)} ${it.no}번: ${c.err}. 저장하지 않았습니다.`, 400, "bad_score");
      const before = await cur(tx, t.id, it.id); // 응시 줄을 잠근 뒤 읽음(위 attemptOf) — 같은 칸 동시 저장은 하나만 통과
      const from = body.from == null || body.from === "" ? null : Number(body.from);
      const v = (c as { v: number | null }).v;
      if (same(before, v)) return { ok: true, value: v }; // 이미 그 값(다시 보내기·같은 값 동시 저장)
      // 서버 바탕 4 — S4: soft = true 면 충돌을 오류 대신 HTTP 200 { conflict: true, value(지금 값), by·by_name·at(누가·언제) } 로(내신 칸 저장과 같은 모양, 충돌 창용).
      //   soft 를 안 보내면 지금 화면 그대로 409 cell_conflict.
      if (!same(before, from) && body.soft === true) {
        const [w] = await tx`select l.email, l.at, coalesce(u.name, '') as name from assess.attempt_log l left join core.users u on u.email = l.email
                             where l.attempt_id = ${t.id} and l.item_id = ${it.id} order by l.at desc, l.id desc limit 1`;
        return { ok: true, conflict: true, value: before, by: w?.email ?? "", by_name: w?.name ?? "", at: w?.at ?? null, revs: await revsOf(tx, e.id) };
      }
      if (!same(before, from)) fail(`${whoOf(await examTags(tx, e.id), t)} ${it.no}번 칸을 그사이 다른 분이 ${josa(String(before ?? "빈칸"), "으로")} 바꿨습니다. 새 값을 확인한 뒤 다시 넣어 주세요.`, 409, "cell_conflict");
      await put(tx, e, t.id, it.id, before, v, me.email); await bump(tx, e.id, it.key, me.email);
      return { ok: true, value: v, revs: { [it.key]: (await revsOf(tx, e.id))[it.key] } };
    },
  }),

  /** 엑셀 붙여넣기: 여러 칸을 한꺼번에(칸 단위 저장과 같은 규칙). 칸마다 화면이 보던 값(from)을 같이 받는다.
   *  틀린 칸(만점 초과·음수·숫자 아님)은 넣지 않고 그 칸만 돌려준다(skipped — 원본 onGridPaste L1078 과 같음, 2027-01-01). skip_bad 를 보내지 않는 앞 화면에는 전처럼 아무것도 넣지 않고 거절한다.
   *  아무것도 넣지 않고 목록을 알리는 경우: ① 그사이 다른 분이 바꾼 칸(충돌) ② 남의 과목 칸 ③ 5,000칸 초과(화면이 5,000칸씩 나눠 차례로 보낸다).
   *  붙여넣을 응시 줄을 모두 잠그고(번호 순서) 한 번에 읽고 쓴다. */
  defineAction({
    name: "mockPaste", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id, true);
      const cells = (Array.isArray(body.cells) ? body.cells : []) as Record<string, unknown>[];
      if (!cells.length) fail("넣을 값이 없습니다.");
      for (const x of cells) { // 번호는 정수만(참·배열·1e20 이 번호로 읽히거나 500 이 나지 않게 — 검수 K5wP 중간-1)
        if (!x || typeof x !== "object" || Array.isArray(x)) fail("붙여넣을 칸 모양이 올바르지 않습니다.");
        x.attempt_id = numIn(x.attempt_id, "응시 줄 번호"); x.item_id = numIn(x.item_id, "문항 번호");
      }
      if (cells.length > MAX_PASTE) fail(`한 번에 붙여넣을 수 있는 칸은 ${MAX_PASTE}칸까지입니다(보낸 칸 ${cells.length}). 아무것도 넣지 않았습니다. 나눠서 붙여넣어 주세요.`, 400, "too_many");
      const aids = [...new Set(cells.map((x) => x.attempt_id as number))].sort((a, b) => a - b);
      const attRows = await tx`select x.id::int as id, x.student_id::text as student_id, x.center_id::int as center_id, x.ver,
                                      s.name
                               from assess.attempts x left join people.students s on s.id = x.student_id
                               where x.assessment_id = ${e.id} and x.id = any(${aids}) order by x.id for update of x`;
      const atts = new Map(attRows.map((r) => [r.id as number, r as unknown as Att]));
      if (atts.size !== new Set(cells.map((x) => String(x.attempt_id))).size) fail("이 시험의 응시 줄이 아닌 것이 있습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      for (const t of atts.values()) canEdit(access!, t);
      type It = { id: number; no: string; area: string; max: number; key: Subj };
      const items = new Map((await tx`select i.id::int as id, i.no, i.area, i.max::float as max, s.key from assess.items i join assess.sections s on s.id = i.section_id
                                      where i.assessment_id = ${e.id}`).map((r) => [r.id as number, r as unknown as It]));
      const now = new Map((await tx`select attempt_id::int as a, item_id::int as i, score::float as v from assess.item_scores
                                    where attempt_id = any(${aids}) and score is not null`).map((r) => [`${r.a}:${r.i}`, r.v as number]));
      const own = await mockOwn(tx, ws, e.id, me, access!); // 과목 선생님이면 남의 과목 칸을 바꾸는 붙여넣기는 통째로 거절(값이 같은 칸은 상관없음)
      const bad: [Att, string][] = [], skipped: { t: Att; item_id: number; subj: Subj; no: string; value: string; why: string }[] = [], clash: [Att, string][] = [], lock: string[] = [], todo: { a: number; i: number; key: Subj; before: number | null; v: number | null }[] = [];
      const seen = new Set<string>();
      for (const x of cells) {
        const t = atts.get(Number(x.attempt_id))!, it = items.get(Number(x.item_id));
        if (!it) return fail("이 시험의 문항이 아닌 것이 있습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
        const k = `${t.id}:${it.id}`;
        if (seen.has(k)) continue;
        seen.add(k);
        const c = checkScore(x.value, it.max);
        if (!c.ok) {
          bad.push([t, `${it.no}번(${str(x.value, 10)}: ${c.err})`]); skipped.push({ t, item_id: it.id, subj: it.key, no: it.no, value: str(x.value, 20), why: c.err });
          continue;
        }
        const before = now.get(k) ?? null, v = (c as { v: number | null }).v;
        if (same(before, v)) continue;
        if (own && !ownArea(own, it.key, it.area)) { lock.push(`${it.no}번(${it.area || "영역 없음"})`); continue; }
        const from = x.from == null || x.from === "" ? null : Number(x.from);
        // was = 이 화면이 앞서 보냈지만 답을 잃은 값들: 지금 값이 그것이면 다른 분이 바꾼 것이 아니다(답만 끊긴 뒤 고친 표를 다시 붙임)
        if (!same(before, from) && !wasIn(x.was).some((w) => { const c = checkScore(w, Infinity); return c.ok && same(before, (c as { v: number | null }).v); })) { clash.push([t, `${it.no}번(지금 ${before ?? "빈칸"})`]); continue; }
        todo.push({ a: t.id, i: it.id, key: it.key, before, v });
      }
      const list = (a: string[]) => `${a.slice(0, 15).join(", ")}${a.length > 15 ? " …" : ""}`;
      if (own && lock.length) notMine(own, `남의 과목 칸 ${lock.length}개가 섞여 아무것도 넣지 않았습니다: ${list([...new Set(lock)])}.`);
      const tags = bad.length || clash.length ? await examTags(tx, e.id) : {}, named = (a: [Att, string][]) => list(a.map(([t, x]) => `${whoOf(tags, t)} ${x}`));
      if (bad.length && body.skip_bad !== true) fail(`틀린 칸이 ${bad.length}개 있어 아무것도 넣지 않았습니다: ${named(bad)}`, 400, "bad_score");
      if (clash.length) fail(`그사이 다른 분이 바꾼 칸이 ${clash.length}개 있어 아무것도 넣지 않았습니다: ${named(clash)}. 새 값을 확인한 뒤 다시 붙여넣어 주세요.`, 409, "cell_conflict");
      const ups = todo.filter((x) => x.v != null), dels = todo.filter((x) => x.v == null);
      if (ups.length) {
        await tx`insert into assess.item_scores (attempt_id, item_id, score, updated_by)
                 select u.a, u.i, u.s, ${me.email} from unnest(${ups.map((x) => x.a)}::bigint[], ${ups.map((x) => x.i)}::bigint[], ${ups.map((x) => x.v)}::numeric[]) as u(a, i, s)
                 on conflict (attempt_id, item_id) do update set score = excluded.score, ver = assess.item_scores.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
      }
      if (dels.length) {
        await tx`delete from assess.item_scores sc using unnest(${dels.map((x) => x.a)}::bigint[], ${dels.map((x) => x.i)}::bigint[]) as u(a, i)
                 where sc.attempt_id = u.a and sc.item_id = u.i`;
      }
      if (todo.length) {
        await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
                 select ${e.id}, u.a, u.i, 'paste', to_jsonb(u.b), to_jsonb(u.v), ${me.email}
                 from unnest(${todo.map((x) => x.a)}::bigint[], ${todo.map((x) => x.i)}::bigint[], ${todo.map((x) => x.before)}::numeric[], ${todo.map((x) => x.v)}::numeric[]) as u(a, i, b, v)`;
      }
      for (const s of new Set(todo.map((x) => x.key))) await bump(tx, e.id, s, me.email);
      await log(tx, me.email, "모의 성적 붙여넣기", { id: e.id, cells: cells.length, changed: todo.length, ...(skipped.length ? { skipped: skipped.length } : {}) }, ws, AREA);
      return { ...(await sheetOut(tx, await examOf(tx, ws, e.id), true)), ...(own ? { own } : {}), changed: todo.length, skipped: skipped.map(({ t, ...x }) => ({ attempt_id: t.id, who: whoOf(tags, t), ...x })) }; // 바꾼 뒤 시험(고친 사람·시각)을 다시 읽어 보냄(검수 J6n9 낮음 9)
    },
  }),

  /** 응시자 넣기: 명부 학생(입력). 센터는 학생의 지금 센터. 이미 있는 학생은 건너뜀. 보존용 기록은 화면에서 만들지 않는다(가져오기·옛 자료 복사만) */
  defineAction({
    name: "mockTakerAdd", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id, true);
      const ids = [...new Set((Array.isArray(body.student_ids) ? body.student_ids : []).map((x) => str(x, 40)).filter(Boolean))];
      if (!ids.length) fail("넣을 학생을 고르세요.");
      // 넘으면 자르지 않고 거절(예전: 앞 500명만 넣고 나머지는 말없이 빠졌다). 화면은 500명씩 나눠 보낸다(taker_add.ts)
      if (ids.length > 500) fail(`학생은 한 번에 500명까지 넣을 수 있습니다(지금 ${ids.length}명). 아무도 넣지 않았습니다. 화면을 새로 고친 뒤 다시 넣어 주세요.`);
      // 잠금(보관과 차례를 정함, lib/student_live.ts)은 번호 차례로 따로 — 응시 줄을 만드는 차례(성적표 줄 차례)는 아래 읽기대로 = 화면이 보낸 학생 차례
      await tx`select 1 from people.students where id::text = any(${ids}) and workspace_id = ${ws} order by id for share`;
      const studs = await tx`select s.id::text as id, s.center_id::int as center_id, coalesce(c.name, '') as center from people.students s left join org.centers c on c.id = s.center_id
                             where s.id::text = any(${ids}) and s.workspace_id = ${ws} and s.status = 'active'
                             order by array_position(${ids}::text[], s.id::text)`; // 차례를 정하지 않으면 DB 가 주는 대로라 넣을 때마다 달라질 수 있다
      if (studs.length !== new Set(ids).size) fail("작업공간 명부에 없는 학생이 있습니다.");
      // 학년 채우기: 시험 본 날의 학교 학년(lib/mock_grade.ts). 시행일이 없거나 입학 연도를 모르면 빈칸. 넣은 뒤 손으로 바꿀 수 있다(mockTakerSave)
      const grades = await takerGrades(tx, e.id, ids);
      // 담당 센터 밖 학생이 하나라도 있으면 아무것도 넣지 않는다(예전: 그 학생 차례에서 멈춰 앞 줄까지 되돌림 — 결과 같음)
      for (const s of studs) if (!inCenters(access!, s.center_id as number | null)) fail("담당 센터의 학생이 아닙니다.", 403, "forbidden");
      // 응시 줄 · 바뀐 내역을 학생마다 따로 넣지 않고 한 번에(질의 2번 — 학생 수와 상관없이). 학생 120명이면 질의 240번 → 2번.
      //   차례(응시 줄 번호 · 바뀐 내역 번호)는 studs 차례(ord) = 화면이 보낸 학생 차례. 이미 있는 학생은 건너뜀(on conflict)
      const want = studs.map((s) => ({ sid: String(s.id), center_id: s.center_id as number | null, center: s.center as string, g: grades.get(String(s.id)) ?? null }));
      const ins = await tx`insert into assess.attempts (assessment_id, center_id, student_id, grade_at, created_by, updated_by)
                           select ${e.id}, x.center_id, x.student_id, x.grade_at, ${me.email}, ${me.email}
                           from unnest(${want.map((w) => w.center_id)}::bigint[], ${want.map((w) => w.sid)}::uuid[], ${want.map((w) => w.g)}::text[])
                                with ordinality as x(center_id, student_id, grade_at, ord)
                           order by x.ord
                           on conflict (assessment_id, student_id) where kind = 'mock' and student_id is not null do nothing
                           returning id::int as id, student_id::text as sid`;
      const got = new Map(ins.map((r) => [String(r.sid), r.id as number]));
      // 바뀐 내역(서버 바탕 4 — S2): 넣은 학생마다 한 줄(setLog 와 같은 칸 · 같은 값)
      const logs = want.filter((w) => got.has(w.sid)).map((w) => ({ a: got.get(w.sid)!, after: { student_id: w.sid, center: w.center, ...(w.g ? { grade: w.g } : {}) } }));
      if (logs.length) {
        await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, after, email)
                 select ${e.id}, (x.v->>'a')::bigint, null, 'taker_add', ${tx.json(null as never)}, x.v->'after', ${me.email}
                 from jsonb_array_elements(${tx.json(logs as never)}) with ordinality as x(v, ord) order by x.ord`;
      }
      const added = ins.length;
      if (added) { await bump(tx, e.id, "math", me.email); await log(tx, me.email, "모의 응시자 넣기", { id: e.id, added }, ws, AREA); }
      return { ...(await sheetOut(tx, await examOf(tx, ws, e.id), true)), ...(await ownPart(tx, ws, e.id, me, access!)), added }; // 바꾼 뒤 시험을 다시 읽어 보냄(고친 사람 이름) · added = 실제로 들어간 수(이미 있던 학생은 빼고)
    },
  }),

  /** 학년(그 시점 학년) 바꾸기: 초6·중1·중2·중3·빈칸 */
  defineAction({
    name: "mockTakerSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id, true);
      const t = await attemptOf(tx, e, body.attempt_id, access!);
      sameVer(t.ver, body.ver);
      const g = str(body.grade, 4);
      if (g && !MOCK_GRADES.includes(g)) fail("학년은 초6·중1·중2·중3 중에서 고르세요.");
      const [r] = await tx`update assess.attempts set grade_at = ${g || null}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where id = ${t.id} returning ver`;
      await tx`insert into assess.attempt_log (assessment_id, attempt_id, field, before, after, email) values (${e.id}, ${t.id}, 'grade', ${tx.json((t.grade ?? "") as never)}, ${tx.json(g as never)}, ${me.email})`;
      await bump(tx, e.id, "math", me.email);
      return { ok: true, ver: r.ver, grade: g, revs: { math: (await revsOf(tx, e.id)).math } };
    },
  }),

  /** 응시자 빼기(그 줄의 점수도 함께 지워짐). 점수는 칸 기록에 남는다. 보존용 기록은 관리만. 실전특강 과목 선생님은 못 뺀다(다른 과목 점수까지 지워짐) */
  defineAction({
    name: "mockTakerDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const e = await examOf(tx, ws, body.id, true);
      const t = await attemptOf(tx, e, body.attempt_id, access!);
      const own = await mockOwn(tx, ws, e.id, me, access!);
      if (own) notMine(own, "응시자를 삭제하면 다른 과목 점수까지 삭제됩니다.");
      const sc = await tx`select item_id::int as item_id, score::float as score from assess.item_scores where attempt_id = ${t.id} and score is not null`;
      seenScores(sc as unknown as { item_id: number; score: number }[], body.seen, "그사이 다른 분이 이 학생의 점수를 고쳐 삭제하지 않았습니다. 바뀐 점수를 확인한 뒤 다시 삭제해 주세요."); // 화면이 본 점수 [{ item_id, score }] — 보낸 때만
      // 바뀐 내역(서버 바탕 4 — S2): 응시 줄 한 줄(지우면 응시 줄 번호가 비워지므로 번호·학생·센터·학년을 기록 안에) + 지금처럼 점수 칸마다 한 줄
      const [info] = await tx`select coalesce(c.name, '') as center, coalesce(a.grade_at, '') as grade from assess.attempts a left join org.centers c on c.id = a.center_id where a.id = ${t.id}`;
      await setLog(tx, e.id, "taker_remove", { id: t.id, student_id: t.student_id, keep: !t.student_id, center: info.center, grade: info.grade, n: sc.length }, null, me.email, { attempt_id: t.id });
      for (const x of sc) {
        await tx`insert into assess.attempt_log (assessment_id, attempt_id, item_id, field, before, email)
                 values (${e.id}, ${t.id}, ${x.item_id}, 'taker_delete', ${tx.json(x.score as never)}, ${me.email})`;
      }
      await tx`delete from assess.attempts where id = ${t.id}`;
      await bump(tx, e.id, "math", me.email); await bump(tx, e.id, "sci", me.email);
      await log(tx, me.email, "모의 응시자 빼기", { id: e.id, attempt_id: t.id, student_id: t.student_id, scores: sc.length }, ws, AREA);
      return await sheetOut(tx, await examOf(tx, ws, e.id), true); // 바꾼 뒤 시험을 다시 읽어 보냄(고친 사람 이름)
    },
  }),

  /** 응시자 고르기 목록(입력): 기본 = 영재학교·과학고 ∪ 실전특강 지금 학생(lib/student_tracks.ts), q 가 있으면 명부 전체에서 이름 찾기
   *  (이름 일부 · 옛 꼴 '이름2' · 새 꼴 '이름 (2)' — lib/name_find.ts). tag = 같은 이름 구별 글(이미 넣은 응시자까지 함께 놓고) */
  defineAction({
    name: "mockStudents", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, access }) => {
      const e = await examOf(tx, ws, body.id);
      const q = str(body.q, 60), tag = splitTag(q), like = `%${(tag.parts ? tag.base : squash(q)).replace(/[%_\\]/g, "\\$&")}%`, cids = access!.center_ids;
      const rows = await tx`select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id, coalesce(c.name, '') as center, s.entry_year::int as entry_year
                            from people.students s left join org.centers c on c.id = s.center_id
                            where s.workspace_id = ${ws} and s.status = 'active' and (${cids === null} or s.center_id = any(${cids ?? []}))
                              and (${q === ""} or regexp_replace(s.name || case when s.name_no > 0 then s.name_no::text else '' end, '\\s', '', 'g') like ${like} or s.name like ${`%${q.replace(/[%_\\]/g, "\\$&")}%`})
                              and not exists (select 1 from assess.attempts a where a.assessment_id = ${e.id} and a.student_id = s.id)
                            order by s.name, s.name_no limit 2001`; // 하나 더 읽어 넘쳤는지 안다
      const map = await tracksOf(tx, ws, rows.map((r) => String(r.id)));
      // 기본 목록 = 영재학교·과학고 등록(입시 관리·생기부 진단만 모두, Tracks.sci) ∪ 실전특강
      const seen = rows.filter((r) => { const t = map.get(String(r.id)); return q !== "" || !!t?.sci || (!!t?.special && !t.paused); }); // 휴회만인 학생은 전처럼 이름으로 찾을 때만
      const tags = await examTags(tx, e.id, seen.map((r) => r.id as string));
      const out = seen.map((r) => ({ ...r, tag: tags[r.id as string] ?? "", tracks: trackList(map.get(String(r.id))) }))
        .filter((r) => !tag.parts || isNamed(q, r as unknown as Parameters<typeof isNamed>[1])); // 괄호까지 적었으면 그 학생만
      // 예전에는 500명에서 말없이 잘랐다 — 다 보내고, 명부에서 읽는 한도(2,000명)를 넘으면 more 로 알린다
      return { ok: true, rows: out, searched: q !== "", more: rows.length > 2000 };
    },
  }),

  /** 칸 기록(최근 200개): 누가·언제·칸·이전→이후(Q-06).
   *  서버 바탕 4 — S3: v: 2 나 거르기·넘기기 인자(before_id·attempt_id·student_id·kind·limit)를 주면 새 모양(lib/mock_log.ts: 점수·응시자·시험 설정 기록 모두,
   *  한국어 종류·칸 이름·can_undo, next_before_id). 인자가 없으면 지금 화면이 받는 응답 그대로(옛 화면이 아는 기록만). */
  defineAction({
    name: "mockLog", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      // 한 과목을 고른 시점으로 되돌리기: 시점 목록(points) · 바뀌는 칸 미리 보기(preview). 아무것도 바꾸지 않는다(lib/mock_restore.ts)
      if (body.restore === "points") return await restorePoints(tx, ws, body);
      if (body.restore === "preview") return await restorePreview(tx, ws, body, me, access!);
      const e = await examOf(tx, ws, body.id);
      if (body.v === 2 || ["before_id", "attempt_id", "student_id", "kind", "limit"].some((k) => body[k] != null && body[k] !== "")) {
        return { ok: true, ...(await logPage(tx, e.id, access!, logOpts(body), await mockOwn(tx, ws, e.id, me, access!))) };
      }
      const rows = await tx`select l.id::int as id, l.attempt_id::int as attempt_id, l.item_id::int as item_id, l.field, l.before, l.after, l.at, l.email, coalesce(u.name, '') as by_name,
                                   coalesce(s.name, case when a.id is null then '(뺀 응시자)' else '보존용 기록' end) as who, a.student_id::text as sid,
                                   coalesce(i.no, '') as no, coalesce(sec.name, '') as subject
                            from assess.attempt_log l left join assess.attempts a on a.id = l.attempt_id left join people.students s on s.id = a.student_id
                            left join assess.items i on i.id = l.item_id left join assess.sections sec on sec.id = i.section_id
                            left join core.users u on u.email = l.email
                            where l.assessment_id = ${e.id} and l.field = any(${OLD_FIELDS}) order by l.at desc, l.id desc limit 200`;
      const tags = await examTags(tx, e.id);
      return { ok: true, rows: rows.map(({ sid, ...r }) => ({ ...r, who: tagged(tags, sid, r.who) })) };
    },
  }),

  /** 칸 하나를 기록의 '이전' 값으로 되돌리기(입력 권한 — 점수를 넣을 수 있는 칸만: 과목 선생님은 자기 과목, 보존용 기록은 관리). 지금 값이 그 기록의 '이후' 값과 같을 때만(그 뒤 또 바뀌었으면 거절). 되돌린 것도 기록에 남는다. */
  defineAction({
    name: "mockRevert", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      if (body.subj != null) return await restoreTo(tx, ws, body, me, access!); // 한 과목을 고른 시점으로(lib/mock_restore.ts)
      const e = await examOf(tx, ws, body.id, true);
      const [l] = await tx`select id::int as id, attempt_id::int as attempt_id, item_id::int as item_id, field, before, after from assess.attempt_log
                           where id = ${numIn(body.log_id, "기록 번호")} and assessment_id = ${e.id}`;
      if (!l || l.attempt_id == null || l.item_id == null || !UNDO_FIELDS.includes(l.field)) fail("되돌릴 수 있는 기록이 아닙니다.");
      const t = await attemptOf(tx, e, l.attempt_id, access!);
      const it = await itemOf(tx, e, l.item_id);
      const own = await mockOwn(tx, ws, e.id, me, access!);
      if (own && !ownArea(own, it.key, it.area)) notMine(own, `${it.no}번(${it.area || "영역 없음"})은`);
      const now = await cur(tx, t.id, it.id), before = l.before == null ? null : Number(l.before);
      const why = undoWhy({ before: l.before, after: l.after }, now, it.max); // 바뀐 내역의 can_undo 와 같은 검사
      if (why?.code === "cell_conflict" && await undoneByMe(tx, { id: l.id, attempt_id: t.id, item_id: it.id, before: l.before, after: l.after }, now, me.email)) return { ok: true, again: true, value: before, revs: await revsOf(tx, e.id) };
      if (why) fail(why.msg, why.status, why.code);
      await put(tx, e, t.id, it.id, now, before, me.email, "revert");
      await bump(tx, e.id, it.key, me.email);
      await log(tx, me.email, "모의 칸 되돌리기", { id: e.id, log_id: Number(body.log_id) }, ws, AREA);
      return { ok: true, value: before, revs: await revsOf(tx, e.id) };
    },
  }),

  // 바뀐 줄만 받기(서버 바탕 4 — 속도 1): sync.ts. handler.ts 를 고치지 않으려고 이 파일에 붙여 내보낸다.
  ...syncActions,
];
