// 학생 명부(작업공간별). 센터 범위가 있는 사람은 그 센터 학생만 본다.
// 와이즈만은 학생마다 구분(영재학교·과학고·실전특강·내신, 겹칠 수 있음)을 함께 돌려준다. 계산은 lib/student_tracks.ts 한 곳.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, inCenters } from "../../lib/perm.ts";
import { usableCenter } from "../../lib/centers.ts";
import { sameVer } from "../../lib/scope.ts";
import { countTracks, isTrack, TRACK_KO, trackDetailOf, trackList, tracksOf, usesTracks, yearsOf } from "../../lib/student_tracks.ts";
import { fail, str } from "../../lib/util.ts";
import { phoneIn, schoolName } from "../../lib/contact.ts";

const COLS = ["name", "name_no", "center_id", "school_name", "entry_year", "student_phone", "parent_phone", "memo"] as const;
const KO: Record<string, string> = {
  name: "이름", name_no: "동명 번호", center_id: "센터", school_name: "학교", entry_year: "입학년도",
  student_phone: "학생 연락처", parent_phone: "학부모 연락처", memo: "메모",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadOne(tx: Tx, ws: string, id: string, a: AreaAccess) {
  if (!UUID.test(id)) fail("학생 번호가 올바르지 않습니다. 학생 목록을 새로 불러온 뒤 다시 하세요.", 400, "bad_id");
  const [s] = await tx`select id, name, name_no, center_id::int as center_id, school_name, entry_year, student_phone, parent_phone,
                              memo, status, ver, created_at, created_by, updated_at, updated_by
                       from people.students where id = ${id} and workspace_id = ${ws}`;
  if (!s) fail("없는 학생입니다.", 404, "not_found");
  if (!inCenters(a, s.center_id)) fail("담당 센터의 학생이 아닙니다.", 403, "forbidden");
  return s;
}

type Ident = { name: string; name_no: number; center_id: number | null; school_name: string };
const DUP = "같은 이름·번호·센터·학교의 학생이 이미 있습니다. 동명이인이면 동명 번호를 바꾸세요.";

/** 같은 학생 찾기: 원본 생기부 진단의 '이름 | sch(학교) | 센터' + W-HUB 동명 번호. 보관하지 않은 학생만.
 *  이미 저장된 학교 이름이 정리 전 글자('가상 중학교')여도 정리해서 비교해 같은 학교가 둘로 갈라지지 않게 한다.
 *  같은 센터·이름은 차례로(내신 '명부에 새 학생'과 같은 잠금 이름) — 동시에 두 번 눌러도 하나만 들어간다. */
async function sameStudent(tx: Tx, ws: string, v: Ident, except: string | null) {
  await tx`select pg_advisory_xact_lock(hashtext(${`student-name|${ws}|${v.center_id}|${v.name}`}))`;
  const rows = await tx`select id::text as id, school_name from people.students
                        where workspace_id = ${ws} and status = 'active' and name = ${v.name} and name_no = ${v.name_no}
                          and coalesce(center_id, 0) = ${v.center_id ?? 0} and id::text <> ${except ?? ""}`;
  return rows.find((r) => schoolName(r.school_name) === schoolName(v.school_name)) ?? null;
}

/** before: 고치는 학생의 저장된 값(연락처는 바뀐 칸만 정리하려고) */
function clean(b: Record<string, unknown>, before: Record<string, unknown> | null) {
  const name = str(b.name, 40);
  if (!name) fail("이름을 입력하세요.");
  const no = Number(b.name_no ?? 0);
  if (!Number.isInteger(no) || no < 0 || no > 99) fail("동명 번호는 0~99 입니다.");
  const ey = b.entry_year == null || b.entry_year === "" ? null : Number(b.entry_year);
  if (ey != null && (!Number.isInteger(ey) || ey < 2000 || ey > 2100)) fail("입학년도가 올바르지 않습니다.");
  // 학교: 정리한 글자가 저장된 학교와 같으면(학교 칸을 바꾸지 않은 저장) 저장된 글자를 그대로 둔다.
  // 정리 전 글자로 저장된 학생('쌍중학교')이 연락처만 고쳐도 학교가 바뀐 것으로 보여, 이미 있는 '쌍중' 학생과 겹친다고 막히지 않게(검수 PR #38-2).
  const sch = schoolName(str(b.school_name, 80)).slice(0, 40);
  const school = before != null && schoolName(before.school_name) === sch ? String(before.school_name ?? "") : sch;
  return {
    name, name_no: no,
    center_id: b.center_id == null || b.center_id === "" ? null : Number(b.center_id),
    school_name: school, entry_year: ey,
    student_phone: phoneIn(str(b.student_phone, 30), before?.student_phone as string | undefined),
    parent_phone: phoneIn(str(b.parent_phone, 30), before?.parent_phone as string | undefined), memo: str(b.memo, 2000),
  };
}

export default [
  defineAction({
    name: "studentList", who: { area: "students", need: "viewer" },
    run: async ({ tx, ws, access, body }) => {
      const all = body.include_archived === true;
      const cids = access!.center_ids;
      const rows = await tx`
        select id, name, name_no, center_id::int as center_id, school_name, entry_year, status, updated_at
        from people.students
        where workspace_id = ${ws} and (${all} or status = 'active')
          and (${cids === null} or center_id = any(${cids ?? []}))
        order by name, name_no limit 5000`;
      // 연도(두 작업공간 같음): 학생마다 { 연도: 그 해 구분 } — 화면이 '연도' 고르기로 거르고, 명단·표·건수·상세 구분을 모두 이 값으로 보인다(설계 60번).
      // 아래 tracks·counts·track 은 '지금 구분'(모의고사 응시자 고르기와 같은 기준, API 호환용) — 학생 화면은 구분이 있는 작업공간인지(counts 가 null 아님)만 쓴다.
      // 자료가 없으면 빈 객체 = 연도 없음
      const ym = await yearsOf(tx, ws, rows.map((r) => String(r.id)));
      if (!usesTracks(ws)) return { ok: true, rows: rows.map((r) => ({ ...r, years: ym.get(String(r.id)) ?? {} })), counts: null };
      // 구분: 학생마다 지금 구분 목록(tracks)과 끝낸 영재학교·과학고 학년도(past_years). 건수는 보관하지 않은 학생만 센다.
      const map = await tracksOf(tx, ws, rows.map((r) => String(r.id)));
      const all2 = rows.map((r) => {
        const t = map.get(String(r.id));
        return { ...r, tracks: trackList(t), past_years: t?.done_years ?? [], years: ym.get(String(r.id)) ?? {} };
      });
      const counts = countTracks(rows.filter((r) => r.status === "active").map((r) => String(r.id)), map);
      // track 을 주면 그 구분만(none = 지금 구분 없음). 안 주면 전부(화면이 고른 구분으로 거른다)
      const f = String(body.track ?? "");
      const out = isTrack(f) ? all2.filter((r) => r.tracks.includes(f)) : f === "none" ? all2.filter((r) => !r.tracks.length) : all2;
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
      // years = 연도별 구분(두 작업공간 같음, 연세국제는 구분 없이 해만 — 검수 L-5). 학생 화면은 목록과 같은 이 값으로 상세를 보인다(M-3)
      const years = (await yearsOf(tx, ws, [String(s.id)])).get(String(s.id)) ?? {};
      return { ok: true, student: s, aliases, history, years, tracks: await trackDetailOf(tx, ws, String(s.id)) };
    },
  }),

  /** 영재학교·과학고(입시 관리 대상) 등록·끝냄·다시 관리. 관리 권한. 지우지 않는다(끝냄 = 지난 학년도). 변경 기록에 남긴다. */
  defineAction({
    name: "studentTrackSave", who: { area: "students", need: "admin" },
    run: async ({ tx, ws, access, body, me }) => {
      if (!usesTracks(ws)) fail("이 작업공간에는 학생 구분이 없습니다.");
      const s = await loadOne(tx, ws, str(body.student_id, 40), access!);
      const year = Number(body.school_year);
      if (!Number.isInteger(year) || year < 2000 || year > 2100) fail("입시 학년도를 확인하세요(예: 2028).");
      const status = body.status === "done" ? "done" : "active";
      // 학생 화면에서 '학년도'는 입시 학년도에만 쓴다(검수 M-2) — 변경 기록에도 '입시 N학년도'로 남긴다
      const lab = (st?: string) => (st ? `입시 ${year}학년도 ${st === "active" ? "관리 중" : "끝냄"}` : "(없음)");
      const [cur] = await tx`select id, status, ver from people.student_tracks where student_id = ${s.id} and track = 'sci' and school_year = ${year}`;
      if (cur) {
        sameVer(cur.ver, body.ver);
        if (cur.status === status) return { ok: true, tracks: await trackDetailOf(tx, ws, String(s.id)) };
        await tx`update people.student_tracks set status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${cur.id}`;
      } else {
        if (status === "done") fail("등록되지 않은 입시 학년도입니다.");
        try {
          await tx`insert into people.student_tracks (student_id, track, school_year, created_by, updated_by)
                   values (${s.id}, 'sci', ${year}, ${me.email}, ${me.email})`;
        } catch (e) {
          if ((e as { code?: string }).code === "23505") fail("이미 등록된 입시 학년도입니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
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
      const before = body.id ? await loadOne(tx, ws, str(body.id, 40), access!) : null;
      const v = clean(body, before);
      // 학생 센터는 지금 운영 센터만(과거 자료용 센터 불가). 이미 저장된 센터를 그대로 두는 저장은 막지 않는다.
      await usableCenter(tx, ws, v.center_id, before?.center_id ?? null);
      if (!inCenters(access!, v.center_id)) fail("담당 센터에만 학생을 둘 수 있습니다.", 403, "forbidden");
      try {
        if (before) {
          if (Number(body.ver) !== before.ver) fail("다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 저장하세요.", 409, "conflict");
          const changes: Record<string, [unknown, unknown]> = {};
          for (const k of COLS) if (String(before[k] ?? "") !== String(v[k] ?? "")) changes[KO[k]] = [before[k], v[k]];
          if (!Object.keys(changes).length) return { ok: true, id: before.id, ver: before.ver };
          if (before.status === "active" && (changes[KO.name] || changes[KO.name_no] || changes[KO.center_id] || changes[KO.school_name])
              && await sameStudent(tx, ws, v, String(before.id))) fail(DUP);
          const [r] = await tx`update people.students set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                               where id = ${before.id} returning id, ver`;
          await log(tx, me.email, "학생 변경", { id: r.id, name: v.name, changes }, ws, "students");
          return { ok: true, id: r.id, ver: r.ver };
        }
        if (await sameStudent(tx, ws, v, null)) fail(DUP);
        const [r] = await tx`insert into people.students ${tx({ ...v, workspace_id: ws, created_by: me.email, updated_by: me.email })}
                             returning id, ver`;
        await log(tx, me.email, "학생 등록", { id: r.id, name: v.name }, ws, "students");
        return { ok: true, id: r.id, ver: r.ver };
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail(DUP);
        throw e;
      }
    },
  }),

  /** 보관(삭제 대신). 성적·기록은 그대로 남는다.
   *  보관 해제 때 같은 학생(이름·동명 번호·센터·학교)이 이미 명단에 있으면 쉬운 말로 거절한다(전에는 DB 오류 23505 → 서버 오류). */
  defineAction({
    name: "studentArchive", who: { area: "students", need: "admin" },
    run: async ({ tx, ws, access, body, me }) => {
      const s = await loadOne(tx, ws, str(body.id, 40), access!);
      const archived = body.archived !== false;
      const RESTORE_DUP = "같은 학생(이름·동명 번호·센터·학교가 같음)이 이미 명단에 있어 보관을 풀 수 없습니다. 명단에 있는 학생을 먼저 보관하거나, 이 학생의 동명 번호를 바꾼 뒤 다시 하세요.";
      if (!archived && s.status !== "active"
          && await sameStudent(tx, ws, { name: s.name, name_no: s.name_no, center_id: s.center_id, school_name: s.school_name }, String(s.id))) fail(RESTORE_DUP, 409, "same_student");
      try {
        await tx`update people.students set status = ${archived ? "archived" : "active"}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                 where id = ${s.id}`;
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail(RESTORE_DUP, 409, "same_student");
        throw e;
      }
      await log(tx, me.email, archived ? "학생 보관" : "학생 복원", { id: s.id, name: s.name }, ws, "students");
      return { ok: true };
    },
  }),
];
