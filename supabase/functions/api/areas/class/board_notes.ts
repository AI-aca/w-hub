// 실전특강 › 운영 › 특이사항·요청(총괄 짜임 승인 12-20, migration 0044): 특이사항(class.incidents) · 요청·건의(class.requests + 답글 class.request_replies).
// 권한: 수업(class) 영역 — viewer 보기, editor 쓰기(특이사항 · 요청 쓰기, 자기가 쓴 것 고치기), admin 확인 · 상태 바꾸기 · 답글(원장 포함).
// 값 꼴: 분류(kind)는 한글(class.followups.kind 와 같게), 정도 · 상태는 영문 코드(level normal · urgent, status open · review · done). 화면 이름은 화면 한 곳(web areas/class/notes.ts).
// 사람 = 계정 이름으로 돌려준다(이메일은 보내지 않음). mine = 이 사람이 쓴 것(고치기 단추 판정).
import type { Tx } from "../../lib/db.ts";
import type { Me } from "../../lib/auth.ts";
import { log } from "../../lib/audit.ts";
import { type Resend, resendOf, sameAsSent } from "../../lib/resend.ts";
import { type AreaAccess, ROLE_RANK } from "../../lib/perm.ts";
import { defineAction } from "../../lib/registry.ts";
import { courseOf, refsOf, sameVer, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, str, uuidIn, strIn } from "../../lib/util.ts";
import { seenVer } from "../../lib/seen.ts";
import { splitOn } from "../../lib/class_sci.ts";
import { verOrMine } from "../../lib/class_mine.ts";

export const INCIDENT_KINDS = ["학생 생활", "건강·안전", "수업 운영", "학부모 연락", "기타"] as const;
export const REQUEST_KINDS = ["수업 자료", "운영", "물품", "기타"] as const;
const LEVELS = ["normal", "urgent"] as const;
const STATUSES = ["open", "review", "done"] as const;

const isAdmin = (me: Me, acc: AreaAccess | null) => me.is_owner || (!!acc && ROLE_RANK[acc.role] >= ROLE_RANK.admin);
const pick = <T extends string>(v: unknown, list: readonly T[], msg: string): T => {
  const s = str(v, 20);
  if (!(list as readonly string[]).includes(s)) fail(msg);
  return s as T;
};

/** 앞서 들어간 글과 이번 글이 다른데 고치기도 아니면(한 창에 열쇠가 하나이던 옛 화면, 그 뒤에 고친 글) '올렸다'고 답하지 않는다 — 쓴 글이 말없이 버려졌다 */
const sameText = (old: Record<string, unknown>, now: Record<string, unknown>): void => {
  if (Object.entries(now).some(([k, v]) => String(old[k] ?? "") !== String(v ?? ""))) fail("앞서 보낸 글이 이미 들어가 있어, 지금 쓴 글은 저장하지 않았습니다. 목록에서 그 글을 열어 고쳐 주세요.", 409, "conflict");
};
/** 답을 못 받은 앞 저장으로 들어간 줄(없거나 지워졌으면 undefined). 이번 글로 고칠 때(rs.fix)는 그사이 바뀌지 않은 줄만 */
const sentRow = (old: Record<string, unknown> | undefined, rs: Resend, now: Record<string, unknown>) => { if (old) { if (rs.fix) sameAsSent(old.ver, rs); else sameText(old, now); } return old; };

/** 학생이 이 과정 수강생인지(반을 함께 주면 그 반 학생인지 — 과학 반을 따로 두는 과정은 과학 반이 그 반인 학생도) */
async function studentIn(tx: Tx, courseId: number, sid: string | null, classId: number | null): Promise<void> {
  if (!sid) return;
  const sci = await splitOn(tx, courseId);
  const [e] = await tx`select class_id::int as class_id${sci ? tx`, sci_class_id::int as sci_class_id` : tx``} from class.enrollments where course_id = ${courseId} and student_id = ${sid}`;
  if (!e) fail("이 과정의 학생이 아닙니다.");
  if (classId != null && e.class_id !== classId && (e.sci_class_id ?? null) !== classId) fail("고른 반의 학생이 아닙니다.");
}

async function incidentOf(tx: Tx, ws: string, id: unknown) {
  const n = numIn(id, "기록 번호");
  const [r] = await tx`select i.*, i.course_id::int as course_id, i.on_date::text as on_date from class.incidents i join class.courses c on c.id = i.course_id where i.id = ${n} and c.workspace_id = ${ws} for update of i`;
  if (!r) fail("없는 기록입니다.", 404, "not_found");
  return r;
}
/** 확인한 뒤 쓴 사람이 글이나 중요도를 고치면 확인을 푼다(총괄 결정 2027-01-01) — 부원장이 읽지 않은 글이 '확인함'으로 남지 않게 */
const unchecks = (r: Record<string, unknown>, text: string, level: string): boolean => !!r.checked_at && (r.body !== text || r.level !== level);
async function requestOf(tx: Tx, ws: string, id: unknown) {
  const n = numIn(id, "요청 번호");
  const [r] = await tx`select q.*, q.course_id::int as course_id, q.on_date::text as on_date from class.requests q join class.courses c on c.id = q.course_id where q.id = ${n} and c.workspace_id = ${ws} for update of q`;
  if (!r) fail("없는 요청입니다.", 404, "not_found");
  return r;
}

export default [
  /** 한 과정의 특이사항 · 요청(최근 순, 각 최대 500줄). admin = 확인 · 상태 · 답글을 할 수 있는가 */
  defineAction({
    name: "notesList", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const incidents = await tx`
        select i.id::int as id, i.on_date::text as on_date, i.kind, i.level, i.class_id::int as class_id, i.student_id::text as student_id,
               coalesce(s.name, '') as student_name, i.body, coalesce(u.name, '') as by, i.created_by = ${me.email} as mine,
               i.checked_at, coalesce(k.name, '') as checked_name, i.ver
        from class.incidents i left join people.students s on s.id = i.student_id
             left join core.users u on u.email = i.created_by left join core.users k on k.email = i.checked_by
        where i.course_id = ${cid} order by i.on_date desc, i.id desc limit 500`;
      const requests = await tx`
        select q.id::int as id, q.on_date::text as on_date, q.kind, q.title, q.body, q.status, coalesce(u.name, '') as by, q.created_by = ${me.email} as mine, q.ver,
               (select count(*)::int from class.request_replies r where r.request_id = q.id) as replies,
               (select max(r.created_at) from class.request_replies r where r.request_id = q.id) as last_reply
        from class.requests q left join core.users u on u.email = q.created_by
        where q.course_id = ${cid} order by q.on_date desc, q.id desc limit 500`;
      return { ok: true, admin: isAdmin(me, access), incidents, requests };
    },
  }),

  /** 특이사항 쓰기 · 고치기(id 가 있으면 고치기 — 쓴 사람만, ver 확인) */
  defineAction({
    name: "incidentSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const kind = pick(body.kind, INCIDENT_KINDS, "분류를 고르세요.");
      const level = pick(body.level ?? "normal", LEVELS, "중요도를 고르세요.");
      const on = ymdDate(body.on_date);
      const text = strIn(body.body, 2000, "내용은");
      if (!text) fail("내용을 입력하세요.");
      const sid = body.student_id ? uuidIn(body.student_id, "학생") : null;
      if (body.id != null) {
        const r = await incidentOf(tx, ws, body.id);
        if (r.created_by !== me.email) fail("직접 쓴 기록만 고칠 수 있습니다.", 403, "forbidden");
        const ver = verOrMine(r, body, me.email, ["on_date", "kind", "level", "class_id", "student_id", "body"]); // 답만 잃은 내 앞 저장이면 그 위에 이어 고친다
        const ref = await refsOf(tx, ws, r.course_id, { class_id: body.class_id });
        // 적힌 반과 학생을 그대로 두고 글만 고치면 지금 반을 보지 않는다 — 그 뒤 반을 옮기거나 그만둔 학생의 옛 글을 못 고치던 것
        if (sid !== r.student_id || ref.class_id !== (r.class_id == null ? null : Number(r.class_id))) await studentIn(tx, r.course_id, sid, ref.class_id);
        const [x] = await tx`update class.incidents set on_date = ${on}, kind = ${kind}, level = ${level}, class_id = ${ref.class_id}, student_id = ${sid}, body = ${text},
                               ver = ${ver}, updated_at = now(), updated_by = ${me.email}${unchecks(r, text, level) ? tx`, checked_at = null, checked_by = null` : tx``} where id = ${r.id} returning ver`;
        await log(tx, me.email, "특이사항 고침", { id: r.id, ...(unchecks(r, text, level) ? { uncheck: true } : {}) }, ws, "class");
        return { ok: true, id: Number(r.id), ver: x.ver };
      }
      const cid = await courseOf(tx, ws, body.course_id);
      const ref = await refsOf(tx, ws, cid, { class_id: body.class_id });
      await studentIn(tx, cid, sid, ref.class_id);
      const rs = await resendOf(tx, ws, "incidentSave", body.client_key, me.email, body.was_keys); // 다시 보내기: 같은 열쇠면 또 남기지 않음. 답을 못 받고 글을 고쳐 보냈으면 앞서 들어간 글을 고친다
      const v = { on_date: on, kind, level, class_id: ref.class_id, student_id: sid, body: text };
      const old = sentRow(rs.had ? (await tx`select on_date::text as on_date, kind, level, class_id, student_id, body, ver from class.incidents where id = ${Number(rs.had)} and course_id = ${cid} for update`)[0] : undefined, rs, v);
      if (old && !rs.fix) return { ok: true, id: Number(rs.had), again: true };
      const [row] = old ? await tx`update class.incidents set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${Number(rs.had)} returning id::int as id, ver`
                          : await tx`insert into class.incidents (course_id, on_date, kind, level, class_id, student_id, body, created_by, updated_by)
                             values (${cid}, ${on}, ${kind}, ${level}, ${ref.class_id}, ${sid}, ${text}, ${me.email}, ${me.email}) returning id::int as id, ver`;
      await rs.keep(row.id as number, row.ver as number);
      await log(tx, me.email, old ? "특이사항 고침" : "특이사항 씀", { id: row.id, course: cid, level }, ws, "class");
      return { ok: true, id: row.id, ver: row.ver };
    },
  }),

  /** 특이사항 확인(admin): id · ver(화면이 본 판 — 있으면 견주고, 그사이 글이 바뀌었으면 409: 안 읽은 글이 '확인함'이 되지 않게). 이미 확인된 것은 그대로(누가 · 언제 바뀌지 않음) */
  defineAction({
    name: "incidentCheck", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      if (!isAdmin(me, access)) fail("확인은 부원장 · 원장만 합니다.", 403, "forbidden");
      const r = await incidentOf(tx, ws, body.id);
      if (r.checked_at) return { ok: true, ver: r.ver, already: true };
      seenVer(r.ver, body.ver, "그사이 글이 바뀌어 확인하지 않았습니다. 바뀐 글을 읽은 뒤 다시 확인해 주세요.");
      const [x] = await tx`update class.incidents set checked_by = ${me.email}, checked_at = now(), ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                           where id = ${r.id} returning ver`;
      await log(tx, me.email, "특이사항 확인", { id: r.id }, ws, "class");
      return { ok: true, ver: x.ver };
    },
  }),

  /** 요청 쓰기 · 고치기(고치기는 쓴 사람만, 처리 완료 뒤에는 못 고침) */
  defineAction({
    name: "requestSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const kind = pick(body.kind, REQUEST_KINDS, "분류를 고르세요.");
      const on = ymdDate(body.on_date);
      const title = strIn(body.title, 80, "제목은");
      if (!title) fail("제목을 입력하세요.");
      const text = strIn(body.body, 2000, "내용은");
      if (body.id != null) {
        const r = await requestOf(tx, ws, body.id);
        if (r.created_by !== me.email) fail("직접 쓴 요청만 고칠 수 있습니다.", 403, "forbidden");
        if (r.status === "done") fail("끝난 요청은 고칠 수 없습니다. 답글로 남기세요.");
        const ver = verOrMine(r, body, me.email, ["on_date", "kind", "title", "body"]);
        const [x] = await tx`update class.requests set on_date = ${on}, kind = ${kind}, title = ${title}, body = ${text}, ver = ${ver}, updated_at = now(), updated_by = ${me.email}
                             where id = ${r.id} returning ver`;
        await log(tx, me.email, "요청 고침", { id: r.id }, ws, "class");
        return { ok: true, id: Number(r.id), ver: x.ver };
      }
      const cid = await courseOf(tx, ws, body.course_id);
      const rs = await resendOf(tx, ws, "requestSave", body.client_key, me.email, body.was_keys), v = { on_date: on, kind, title, body: text }; // 특이사항 쓰기와 같음
      const old = sentRow(rs.had ? (await tx`select on_date::text as on_date, kind, title, body, ver from class.requests where id = ${Number(rs.had)} and course_id = ${cid} for update`)[0] : undefined, rs, v);
      if (old && !rs.fix) return { ok: true, id: Number(rs.had), again: true };
      const [row] = old ? await tx`update class.requests set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${Number(rs.had)} returning id::int as id, ver`
                          : await tx`insert into class.requests (course_id, on_date, kind, title, body, created_by, updated_by)
                             values (${cid}, ${on}, ${kind}, ${title}, ${text}, ${me.email}, ${me.email}) returning id::int as id, ver`;
      await rs.keep(row.id as number, row.ver as number);
      await log(tx, me.email, old ? "요청 고침" : "요청 씀", { id: row.id, course: cid }, ws, "class");
      return { ok: true, id: row.id, ver: row.ver };
    },
  }),

  /** 요청 한 건: 내용 + 답글(차례대로) */
  defineAction({
    name: "requestGet", who: { area: "class", need: "viewer" },
    run: async ({ tx, ws, body, me, access }) => {
      const n = numIn(body.id, "요청 번호");
      const [q] = await tx`select q.id::int as id, q.on_date::text as on_date, q.kind, q.title, q.body, q.status, q.ver, q.created_by = ${me.email} as mine,
                                  coalesce(u.name, '') as by
                           from class.requests q join class.courses c on c.id = q.course_id left join core.users u on u.email = q.created_by
                           where q.id = ${n} and c.workspace_id = ${ws}`;
      if (!q) fail("없는 요청입니다.", 404, "not_found");
      const replies = await tx`select r.id::int as id, r.body, r.created_at as at, coalesce(u.name, '') as by
                               from class.request_replies r left join core.users u on u.email = r.created_by where r.request_id = ${n} order by r.id`;
      return { ok: true, admin: isAdmin(me, access), request: q, replies };
    },
  }),

  /** 상태 바꾸기 · 답글(admin). 둘 다 주면 한 번에. 상태는 ver 확인.
   *  client_key: 답을 못 받아 다시 보낸 것이면(앞 저장이 이미 들어감) 또 쓰지 않고 again — 앞 저장이 판을 올렸으므로 판보다 먼저 본다 */
  defineAction({
    name: "requestAnswer", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      if (!isAdmin(me, access)) fail("답글 · 상태는 부원장 · 원장만 바꿉니다.", 403, "forbidden");
      const r = await requestOf(tx, ws, body.id);
      let ver = r.ver as number;
      const rs = await resendOf(tx, ws, "requestAnswer", body.client_key, me.email);
      if (rs.had) return { ok: true, again: true, ver };
      if (body.status != null) {
        const st = pick(body.status, STATUSES, "상태를 고르세요.");
        if (st !== r.status) {
          sameVer(r.ver, body.ver);
          const [x] = await tx`update class.requests set status = ${st}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${r.id} returning ver`;
          ver = x.ver;
          await log(tx, me.email, "요청 상태", { id: r.id, from: r.status, to: st }, ws, "class");
        }
      }
      const text = strIn(body.reply, 1000, "답글은");
      if (text) {
        await tx`insert into class.request_replies (request_id, body, created_by) values (${r.id}, ${text}, ${me.email})`;
        await log(tx, me.email, "요청 답글", { id: r.id }, ws, "class");
      }
      await rs.keep(r.id as number);
      return { ok: true, ver };
    },
  }),
];
