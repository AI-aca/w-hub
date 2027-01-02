// 성적 › 내신 › 다른 분 입력 반영·함께 보는 중·변경 기록·되돌리기(5-B, 영역 scores_naesin).
// 원본 서버 resultRev(S-26)·resultChanged(S-27)·resultPing(S-36)·resultLog(S-32)·resultUndo(S-33), 화면 L2568~L2590·L2828~L2842.
// 보기·반영·함께 보는 중 = 열람, 되돌리기 = 입력(Q-03). 되돌리기는 원본처럼 '그 줄(칸)의 가장 최근 기록부터만'.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { naesinExamOf } from "../../lib/naesin_scope.ts";
import { applyCell } from "../../lib/naesin_cell.ts";
import { tagged } from "../../lib/same_name.ts";
import { bump, type Field, isField, lockRow, logCmp, logRow, peopleSum, rowCmp, rowsOf, sameRow, tagsOf } from "../../lib/naesin_rows.ts";

const AREA = "scores_naesin";
const LOG_MAX = 300;

export default [
  defineAction({
    // 변경 번호만 가볍게(화면이 5초마다). 다른 분 저장으로 바뀌면 화면이 naesinChanged 로 바뀐 줄만 받는다. people = 명부에서 이름 · 학교를 고친 것을 아는 수.
    name: "naesinRev", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id);
      return { ok: true, rev: e.rev, people: await peopleSum(tx, e.id) };
    },
  }),

  defineAction({
    // 어느 시각 이후 바뀐 줄(30초 겹쳐, 삭제된 줄은 deleted=true). 원본 resultChanged. same = 바뀐 줄이 있을 때 시험 전체의 같은 이름 구별 글(학생 번호 → 글).
    //   people(앞 응답의 people)이 지금과 다르면 그사이 명부를 고친 학생의 줄도 준다. 안 보내는 옛 화면은 전과 같은 답을 받는다.
    name: "naesinChanged", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id);
      const since = str(b.since, 40);
      if (!since || Number.isNaN(Date.parse(since))) fail("since 가 올바르지 않습니다.");
      const people = await peopleSum(tx, e.id); // 줄보다 먼저 읽는다(나중에 읽으면 그사이 고친 이름이 빠진 채 새 번호만 간다)
      const rows = await rowsOf(tx, e.id, { since, renamed: b.people != null && Number(b.people) !== people });
      return { ok: true, rows, rev: e.rev, people, ...(rows.length ? { same: await tagsOf(tx, e.id) } : {}) };
    },
  }),

  defineAction({
    // 함께 보는 중(원본 resultPing, 화면 15초마다): 40초 안에 신호가 온 다른 분 이름. 10분 지난 신호는 지운다. 표는 모의고사와 같은 assess.viewers.
    name: "naesinPing", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id);
      await tx`insert into assess.viewers (assessment_id, email, name) values (${e.id}, ${me.email}, ${me.name})
               on conflict (assessment_id, email) do update set at = now(), name = excluded.name`;
      await tx`delete from assess.viewers where at < now() - interval '10 minutes'`;
      const v = await tx`select name, email from assess.viewers where assessment_id = ${e.id} and email <> ${me.email} and at > now() - interval '40 seconds' order by name`;
      return { ok: true, viewers: v.map((x) => x.name || String(x.email).split("@")[0]) };
    },
  }),

  defineAction({
    // 변경 기록(원본 resultLog): 시험의 최근 300건. 시각·입력자·동작·학생·칸·이전→이후. 옛 기록은 입력자 글자(legacy_by).
    //   학생 이름은 학생 번호로 지금 이름과 구별 글을 다시 적어 준다(who · 이름 칸의 이전 → 이후) — 저장된 기록은 고치지 않는다. 옛 기록의 '이름2'와 지금 표의 '이름 (2)'는 다른 학생일 수 있다.
    name: "naesinLog", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id);
      const rows = await tx`
        select l.id::int as id, l.at, l.email, coalesce(u.name, '') as by_name, l.legacy_by, l.action, l.field, l.before, l.after, l.attempt_id::int as attempt_id,
               coalesce(sc.name, a.school_name_at, '') as school_name, coalesce(a.grade_at, '') as grade_at,
               coalesce(s.name, a.taker_name, '') as name, coalesce(s.name_no, a.taker_no, 0)::int as name_no, a.deleted_at is not null as deleted,
               a.student_id::text as sid
        from assess.attempt_log l left join assess.attempts a on a.id = l.attempt_id left join org.schools sc on sc.id = a.school_id
             left join people.students s on s.id = a.student_id left join core.users u on u.email = l.email
        where l.assessment_id = ${e.id} order by l.at desc, l.id desc limit ${LOG_MAX}`;
      const idOf = (v: unknown): string => String((v as { id?: unknown } | null)?.id ?? "");
      const ids = rows.flatMap((r) => [String(r.sid ?? ""), ...(r.field === "student_id" ? [idOf(r.before), idOf(r.after)] : [])]).filter((x) => /^[0-9a-f-]{36}$/i.test(x));
      const tags = await tagsOf(tx, e.id, ids), names = new Map((await tx`select id::text as id, name from people.students where id = any(${ids}::uuid[])`).map((r) => [r.id as string, r.name as string]));
      const now = (v: unknown) => { const n = names.get(idOf(v)); return n === undefined ? v : { ...(v as object), name: tagged(tags, idOf(v), n) }; };
      return { ok: true, rows: rows.map(({ sid, ...r }) => ({ ...r, who: sid ? tagged(tags, sid, r.name) : `${r.name}${r.name_no || ""}`, ...(r.field === "student_id" ? { before: now(r.before), after: now(r.after) } : {}) })) };
    },
  }),

  defineAction({
    // 되돌리기(원본 resultUndo, C-13): 칸 바뀜 = 그 칸이 그 뒤에 다시 바뀌지 않았을 때만 이전 값으로. 줄 바뀜 = 추가→삭제, 삭제→되살리기, 되살리기→삭제.
    //   그 줄(칸)에 더 나중 기록이 있으면 거절("최근 기록부터"). 되돌린 것도 기록('undo')에 남고, 그것을 다시 되돌릴 수 있다.
    name: "naesinUndo", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body: b, me, access }) => {
      const e = await naesinExamOf(tx, ws, access!, b.id, true);
      const n = Number(b.log_id);
      if (!Number.isSafeInteger(n)) fail("기록을 고르세요.");
      const [l] = await tx`select id::int as id, attempt_id::int as attempt_id, field, before, after, action from assess.attempt_log where id = ${n} and assessment_id = ${e.id}`;
      if (!l || l.attempt_id == null || !["add", "edit", "paste", "delete", "restore", "undo"].includes(l.action)) fail("되돌릴 수 있는 기록이 아닙니다.");
      const r = await lockRow(tx, e.id, l.attempt_id);
      const [later] = await tx`select 1 from assess.attempt_log where attempt_id = ${r.id} and id > ${l.id} and field = ${l.field}`;
      if (later) fail("이 줄(칸)에 더 나중 기록이 있습니다. 최근 기록부터 되돌려 주세요.", 409, "not_latest");
      if (l.field === "") {
        const want = !!(l.before as { deleted?: boolean } | null)?.deleted, was = !!(l.after as { deleted?: boolean } | null)?.deleted;
        if (r.deleted !== was) fail("그 뒤에 이 줄이 바뀌었습니다. 기록을 다시 불러온 뒤 해 주세요.", 409, "conflict");
        if (!want) {
          const d = await sameRow(tx, e.id, r, r.id);
          if (d) fail("그사이 같은 학생 줄이 새로 생겨 되살릴 수 없습니다.", 409, "dup_row");
        }
        await tx`update assess.attempts set deleted_at = ${want ? tx`now()` : null}, deleted_by = ${want ? me.email : ""}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${r.id}`;
        await logRow(tx, e.id, r.id, "undo", "", { deleted: was }, { deleted: want }, me.email);
      } else {
        if (!isField(l.field)) fail("되돌릴 수 있는 칸이 아닙니다.");
        const f = l.field as Field;
        if (r.deleted) fail("삭제된 줄입니다. 먼저 되살린 뒤 되돌리세요.", 409, "row_deleted");
        if (rowCmp(r, f) !== logCmp(f, l.after)) fail("그 뒤에 이 칸이 또 바뀌었습니다. 기록을 다시 불러온 뒤 해 주세요.", 409, "cell_conflict");
        const v = l.before && typeof l.before === "object" ? (l.before as { id: unknown }).id : l.before;
        if (f === "student_id" && v == null) fail("명부 밖 이름으로는 되돌릴 수 없습니다.");
        await applyCell(tx, ws, e, access!, r, f, v, me.email, "undo");
      }
      const rev = await bump(tx, e.id, me.email);
      await log(tx, me.email, "내신 되돌리기", { id: e.id, log_id: n }, ws, AREA);
      return { ok: true, rev };
    },
  }),
];
