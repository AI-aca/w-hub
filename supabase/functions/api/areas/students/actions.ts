// 학생 명부(작업공간별). 센터 범위가 있는 사람은 그 센터 학생만 본다.
// 와이즈만은 학생마다 구분(영재학교·과학고·실전특강·내신, 겹칠 수 있음)을 함께 돌려준다. 계산은 lib/student_tracks.ts 한 곳.
// 수강 중(enrolled, 0015)은 두 작업공간 모두 같다: 처음 화면은 수강 중 학생만, 수강 안 함은 찾을 때만(설계 docs/인수인계/60).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, inCenters } from "../../lib/perm.ts";
import { usableCenter } from "../../lib/centers.ts";
import { sameVer } from "../../lib/scope.ts";
import { countTracks, enrolledReady, isTrack, TRACK_KO, trackDetailOf, trackList, tracksOf, usesTracks } from "../../lib/student_tracks.ts";
import { fail, str } from "../../lib/util.ts";

const COLS = ["name", "name_no", "center_id", "school_name", "entry_year", "student_phone", "parent_phone", "memo"] as const;
const KO: Record<string, string> = {
  name: "이름", name_no: "동명 번호", center_id: "센터", school_name: "학교", entry_year: "입학년도",
  student_phone: "학생 연락처", parent_phone: "학부모 연락처", memo: "메모",
};

async function loadOne(tx: Tx, ws: string, id: string, a: AreaAccess) {
  const ec = (await enrolledReady(tx)) ? tx`enrolled` : tx`true`;   // 수강 중 칸(0015 전이면 모두 true). 조각은 await 하지 않는다
  const [s] = await tx`select id, name, name_no, center_id::int as center_id, school_name, entry_year, student_phone, parent_phone,
                              memo, status, ${ec} as enrolled, ver, created_at, created_by, updated_at, updated_by
                       from people.students where id = ${id} and workspace_id = ${ws}`;
  if (!s) fail("없는 학생입니다.", 404, "not_found");
  if (!inCenters(a, s.center_id)) fail("담당 센터의 학생이 아닙니다.", 403, "forbidden");
  return s;
}

function clean(b: Record<string, unknown>) {
  const name = str(b.name, 40);
  if (!name) fail("이름을 입력하세요.");
  const no = Number(b.name_no ?? 0);
  if (!Number.isInteger(no) || no < 0 || no > 99) fail("동명 번호는 0~99 입니다.");
  const ey = b.entry_year == null || b.entry_year === "" ? null : Number(b.entry_year);
  if (ey != null && (!Number.isInteger(ey) || ey < 2000 || ey > 2100)) fail("입학년도가 올바르지 않습니다.");
  return {
    name, name_no: no,
    center_id: b.center_id == null || b.center_id === "" ? null : Number(b.center_id),
    school_name: str(b.school_name, 40), entry_year: ey,
    student_phone: str(b.student_phone, 30), parent_phone: str(b.parent_phone, 30), memo: str(b.memo, 2000),
  };
}

export default [
  defineAction({
    name: "studentList", who: { area: "students", need: "viewer" },
    run: async ({ tx, ws, access, body }) => {
      const all = body.include_archived === true;
      const cids = access!.center_ids;
      const ec = (await enrolledReady(tx)) ? tx`enrolled` : tx`true`;
      const rows = await tx`
        select id, name, name_no, center_id::int as center_id, school_name, entry_year, status, ${ec} as enrolled, updated_at
        from people.students
        where workspace_id = ${ws} and (${all} or status = 'active')
          and (${cids === null} or center_id = any(${cids ?? []}))
        order by name, name_no limit 5000`;
      // 구분이 없는 작업공간(연세국제): 수강 중만 거르기(enrolled = 'yes'·'no', 안 주면 전부 — 화면이 거른다)
      if (!usesTracks(ws)) {
        const en = body.enrolled === "yes" ? true : body.enrolled === "no" ? false : null;
        return { ok: true, rows: en === null ? rows : rows.filter((r) => r.enrolled === en), counts: null };
      }
      // 구분: 학생마다 지금 구분 목록(tracks)과 끝낸 영재학교·과학고 학년도(past_years). 건수는 보관하지 않은 학생만 센다.
      const map = await tracksOf(tx, ws, rows.map((r) => String(r.id)));
      const all2 = rows.map((r) => {
        const t = map.get(String(r.id));
        return { ...r, enrolled: r.enrolled !== false, tracks: trackList(t), past_years: t?.done_years ?? [] };
      });
      const counts = countTracks(rows.filter((r) => r.status === "active").map((r) => String(r.id)), map);
      // track 을 주면 그 구분만(수강 중만. none = 수강 중이고 지금 구분 없음, left = 수강 안 함). 안 주면 전부(화면이 고른 구분으로 거른다)
      const f = String(body.track ?? "");
      const out = isTrack(f) ? all2.filter((r) => r.tracks.includes(f))
        : f === "none" ? all2.filter((r) => r.enrolled && !r.tracks.length)
        : f === "left" ? all2.filter((r) => !r.enrolled) : all2;
      return { ok: true, rows: out, counts };
    },
  }),

  defineAction({
    name: "studentGet", who: { area: "students", need: "viewer" },
    run: async ({ tx, ws, access, body }) => {
      const s = await loadOne(tx, ws, str(body.id, 40), access!);
      const aliases = await tx`select source, source_key from people.student_aliases where student_id = ${s.id} order by source`;
      const history = await tx`select at, email, action, detail from core.audit_log
                               where workspace_id = ${ws} and area = 'students' and detail->>'id' = ${s.id} order by at desc limit 50`;
      return { ok: true, student: s, aliases, history, tracks: await trackDetailOf(tx, ws, String(s.id)) };
    },
  }),

  /** 영재학교·과학고(입시 관리 대상) 등록·끝냄·다시 관리. 관리 권한. 지우지 않는다(끝냄 = 지난 학년도). 변경 기록에 남긴다. */
  defineAction({
    name: "studentTrackSave", who: { area: "students", need: "admin" },
    run: async ({ tx, ws, access, body, me }) => {
      if (!usesTracks(ws)) fail("이 작업공간에는 학생 구분이 없습니다.");
      const s = await loadOne(tx, ws, str(body.student_id, 40), access!);
      const year = Number(body.school_year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) fail("학년도를 확인하세요(예: 2028).");
      const status = body.status === "done" ? "done" : "active";
      const lab = (st?: string) => (st ? `${year}학년도 ${st === "active" ? "관리 중" : "끝냄"}` : "(없음)");
      const [cur] = await tx`select id, status, ver from people.student_tracks where student_id = ${s.id} and track = 'sci' and school_year = ${year}`;
      if (cur) {
        sameVer(cur.ver, body.ver);
        if (cur.status === status) return { ok: true, tracks: await trackDetailOf(tx, ws, String(s.id)) };
        await tx`update people.student_tracks set status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${cur.id}`;
      } else {
        if (status === "done") fail("등록되지 않은 학년도입니다.");
        try {
          await tx`insert into people.student_tracks (student_id, track, school_year, created_by, updated_by)
                   values (${s.id}, 'sci', ${year}, ${me.email}, ${me.email})`;
        } catch (e) {
          if ((e as { code?: string }).code === "23505") fail("이미 등록된 학년도입니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
          throw e;
        }
      }
      await log(tx, me.email, "구분 변경", { id: s.id, name: s.name, changes: { [TRACK_KO.sci]: [lab(cur?.status), lab(status)] } }, ws, "students");
      return { ok: true, tracks: await trackDetailOf(tx, ws, String(s.id)) };
    },
  }),

  /** 저장. ver 로 동시 수정을 막는다(다른 사람이 먼저 바꿨으면 다시 불러오라고 알림). */
  defineAction({
    name: "studentSave", who: { area: "students", need: "editor" },
    run: async ({ tx, ws, access, body, me }) => {
      const v = clean(body);
      const before = body.id ? await loadOne(tx, ws, str(body.id, 40), access!) : null;
      // 학생 센터는 지금 운영 센터만(과거 자료용 센터 불가). 이미 저장된 센터를 그대로 두는 저장은 막지 않는다.
      await usableCenter(tx, ws, v.center_id, before?.center_id ?? null);
      if (!inCenters(access!, v.center_id)) fail("담당 센터에만 학생을 둘 수 있습니다.", 403, "forbidden");
      try {
        if (before) {
          if (Number(body.ver) !== before.ver) fail("다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.", 409, "conflict");
          const changes: Record<string, [unknown, unknown]> = {};
          for (const k of COLS) if (String(before[k] ?? "") !== String(v[k] ?? "")) changes[KO[k]] = [before[k], v[k]];
          if (!Object.keys(changes).length) return { ok: true, id: before.id, ver: before.ver };
          const [r] = await tx`update people.students set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                               where id = ${before.id} returning id, ver`;
          await log(tx, me.email, "학생 변경", { id: r.id, name: v.name, changes }, ws, "students");
          return { ok: true, id: r.id, ver: r.ver };
        }
        const [r] = await tx`insert into people.students ${tx({ ...v, workspace_id: ws, created_by: me.email, updated_by: me.email })}
                             returning id, ver`;
        await log(tx, me.email, "학생 등록", { id: r.id, name: v.name }, ws, "students");
        return { ok: true, id: r.id, ver: r.ver };
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail("같은 이름·번호·센터·학교의 학생이 이미 있습니다. 동명이인이면 동명 번호를 바꾸세요.");
        throw e;
      }
    },
  }),

  /**
   * 수강 중 / 수강 안 함 바꾸기 — 한 명 또는 여러 명 한꺼번에(학생 탭). 입력 권한, 담당 센터 학생만.
   * 하나라도 바꿀 수 없으면 아무것도 바꾸지 않는다. 이미 그 값인 학생은 건너뛴다. 학생마다 변경 기록을 남긴다.
   * 수업 수강 등록·성적·입시 등록은 건드리지 않는다(구분 근거는 그대로, 처음 화면에 보이는지만 바뀜).
   */
  defineAction({
    name: "studentEnroll", who: { area: "students", need: "editor" },
    run: async ({ tx, ws, access, body, me }) => {
      if (!(await enrolledReady(tx))) fail("수강 표시 준비(DB 0015)가 아직 안 됐습니다. 관리자에게 알려 주세요.", 503, "not_ready");
      if (typeof body.enrolled !== "boolean") fail("수강 중인지(enrolled)를 정하세요.");
      const en = body.enrolled as boolean;
      const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).map((x) => str(x, 40)).filter(Boolean))];
      if (!ids.length) fail("학생을 고르세요.");
      if (ids.length > 1000) fail("한 번에 1000명까지 바꿀 수 있습니다.");
      if (ids.some((x) => !/^[0-9a-f-]{36}$/i.test(x))) fail("학생 번호가 올바르지 않습니다.");
      const rows = await tx`select id::text as id, name, center_id::int as center_id, status, enrolled from people.students
                            where workspace_id = ${ws} and id = any(${ids}::uuid[]) for update`;
      if (rows.length !== ids.length) fail("이 작업공간에 없는 학생이 있습니다. 새로 불러온 뒤 다시 하세요.", 404, "not_found");
      if (rows.some((r) => !inCenters(access!, r.center_id))) fail("담당 센터의 학생이 아닌 학생이 있습니다.", 403, "forbidden");
      if (rows.some((r) => r.status !== "active")) fail("보관한 학생은 먼저 보관을 해제하세요.");
      const todo = rows.filter((r) => r.enrolled !== en);
      if (todo.length) {
        await tx`update people.students set enrolled = ${en}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                 where id = any(${todo.map((r) => r.id)}::uuid[])`;
        const lab = (b: boolean) => (b ? "수강 중" : "수강 안 함");
        for (const r of todo) await log(tx, me.email, "수강 변경", { id: r.id, name: r.name, changes: { 수강: [lab(!en), lab(en)] } }, ws, "students");
      }
      return { ok: true, changed: todo.length, same: rows.length - todo.length };
    },
  }),

  /** 보관(삭제 대신). 성적·기록은 그대로 남는다. */
  defineAction({
    name: "studentArchive", who: { area: "students", need: "admin" },
    run: async ({ tx, ws, access, body, me }) => {
      const s = await loadOne(tx, ws, str(body.id, 40), access!);
      const archived = body.archived !== false;
      await tx`update people.students set status = ${archived ? "archived" : "active"}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
               where id = ${s.id}`;
      await log(tx, me.email, archived ? "학생 보관" : "학생 복원", { id: s.id, name: s.name }, ws, "students");
      return { ok: true };
    },
  }),
];
