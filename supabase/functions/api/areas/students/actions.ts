// 학생 명부(작업공간별). 센터 범위가 있는 사람은 그 센터 학생만 본다.
// 작업공간 A는 학생마다 구분(영재학교·과학고·실전특강·내신, 겹칠 수 있음)을 함께 돌려준다. 계산은 lib/student_tracks.ts 한 곳.
import type { Tx } from "../../lib/db.ts";
import { actionName, log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { type AreaAccess, inCenters, ROLE_RANK } from "../../lib/perm.ts";
import { usableCenter } from "../../lib/centers.ts";
import { sameVer } from "../../lib/scope.ts";
import { admRegsOf, admTrackKo, TRACK_WS, countTracks, isTrack, trackDetailOf, trackList, tracksOf, usesAdmTrack, usesTracks, yearsOf } from "../../lib/student_tracks.ts";
import { isForeign, trackOfWs } from "../../lib/admission_scope.ts";
import { Fail, fail, str } from "../../lib/util.ts";
import { schoolName } from "../../lib/contact.ts";
import { areaOpen } from "../../lib/area_open.ts";
import { admInfoAllowed, admInfoForNew, admInfoOf } from "../../lib/admission_info.ts";
import { type BulkResult, NEW_AREAS, newStudentAccess } from "../../lib/new_student.ts";
import { admRegScope, mustRegCenter, newRegScope, regPickRows } from "../../lib/student_adm_reg.ts";
import { enrollHistory, enrollLog, STATUS_KO } from "../../lib/class_log.ts";
import { quitMove } from "../../lib/class_quit.ts";
import { expireLinks, lockLink } from "../../lib/admission_link.ts";
import { loadOne } from "../../lib/student_one.ts";
import { landedOf } from "../../lib/resend.ts";
import { fixTrack, noTrackLeft, type SentTrack, sentStudent, sentTrack } from "../../lib/student_resend.ts";
import { centerOf, changesOf, clean, DUP, KO, nameLock, nameOf, sameName, sameStudent } from "../../lib/student_ident.ts";
import records from "./records.ts";
import { studentHistory } from "../../lib/student_history.ts";
import { tabSummary } from "../../lib/student_summary.ts";
import { tagsFor, withNumber, withSame } from "../../lib/same_tag.ts";
import { classTextCol, ready0060 } from "../../lib/class_sci.ts";

export { NAME_SPACE } from "../../lib/student_ident.ts";
/** 여러 명 등록에서 고른 '이미 있는 학생'이 그사이 명단에서 빠짐 */
const GONE = "명단에서 뺀 학생입니다. 그 학생을 쓰려면 학생 화면에서 [명단에 다시 넣기]를 누르고, 새 학생으로 넣으려면 [등록]을 다시 누르세요.";
type Ctx = { tx: Tx; ws: string; access: AreaAccess; me: Parameters<typeof admRegScope>[1] };

/** 새 학생 한 명(studentSave 의 새로 만들기 — 한 명 화면과 여러 명 등록이 같이 쓴다). 같은 학생이면 DUP 로 거절 */
async function newStudent({ tx, ws, access, me }: Ctx, body: Record<string, unknown>, from = ""): Promise<{ id: string; ver: number; fixed?: string }> {
  const { had, rs } = await sentStudent(tx, ws, body, me.email); // 답만 잃고 다시 온 것이면 앞서 들어간 학생을 고친다(lib/student_resend.ts)
  if (had && !rs.fix) return { id: String(had.id), ver: had.ver as number };
  const v = clean(body, null), old = had ? String(had.id) : null, changes = had ? changesOf(had, v) : null;
  // 학생 센터는 지금 운영 센터만(과거 자료용 센터 불가)
  await usableCenter(tx, ws, v.center_id, null);
  if (!inCenters(access, v.center_id)) fail("담당 센터에만 학생을 둘 수 있습니다.", 403, "forbidden");
  try {
    if (await sameStudent(tx, ws, v, old)) fail(DUP);
    const [r] = changes && !Object.keys(changes).length ? [had!]
      : old ? await tx`update people.students set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${old} returning id, ver`
      : await tx`insert into people.students ${tx({ ...v, workspace_id: ws, created_by: me.email, updated_by: me.email })} returning id, ver`;
    if (r !== had) await log(tx, me.email, old ? "학생 변경" : "학생 등록", { id: r.id, name: v.name, ...(changes ? { changes } : from ? { from } : {}) }, ws, "students");
    await rs.keep(String(r.id), r.ver as number);
    return { id: String(r.id), ver: r.ver as number, ...(had ? { fixed: String(had.name) } : {}) };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") fail(DUP);
    throw e;
  }
}

/** 입시 등록·끝냄·다시 관리(studentTrackSave — 한 명 화면과 여러 명 등록이 같이 쓴다). 작업공간 A = 영재학교·과학고('sci'), B = 외고·국제고('foreign', 7단계) */
async function saveSciTrack({ tx, ws, access, me }: Ctx, studentId: string, body: { school_year?: unknown; status?: unknown; ver?: unknown; adm_work?: unknown; client_key?: unknown; was_keys?: unknown }, scope?: AreaAccess, given?: SentTrack) {
  if (!usesAdmTrack(ws)) fail("이 작업공간에는 학생 구분이 없습니다."); const track = trackOfWs(ws), reg = scope ?? await admRegScope(tx, me, ws, access); // 묶음 등록은 한 번만 물어 넘김
  const s = await loadOne(tx, ws, studentId, access); mustRegCenter(reg, (s.center_id ?? null) as number | null);
  const year = Number(body.school_year);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) fail("입시 학년도를 확인하세요(예: 2028).");
  const status = body.status === "done" ? "done" : "active";
  if (status === "active" && (await tx`select status from people.students where id = ${s.id} for share`)[0]?.status !== "active") fail("명단에서 뺀 학생입니다. 명단에 다시 넣으면 입시에 등록할 수 있습니다.", 409, "archived"); // 새 등록·다시 관리만 막음(입시 목록은 보관 아닌 학생만 — #220 검수 5), 끝냄은 받음. 여러 명 등록의 existing_id 줄도 여기를 탐. 줄을 잠그고 지금 상태로 봄(보관과 차례 — lib/student_live.ts)
  // 새로 등록할 때의 구분(작업공간 A · 검수 낮음 3 — 한 명·여러 명 등록이 같은 선택): 입시 관리(기본) / 생기부 진단만(입시 칸을 꺼진 채로 만듦)
  const admWork = body.adm_work === undefined || body.adm_work === "manage" ? "manage" : body.adm_work === "record" ? "record" : fail("입시 구분은 입시 관리·생기부 진단만 중에서 고르세요.");
  // 학생 화면에서 '학년도'는 입시 학년도에만 쓴다(검수 M-2) — 변경 기록에도 '입시 N학년도'로 남긴다
  const lab = (st?: string) => (st ? `입시 ${year}학년도 ${st === "active" ? "관리 중" : "끝냄"}` : "(없음)");
  const sent = given ?? (status === "active" && body.ver === undefined ? await sentTrack(tx, ws, String(s.id), body, me.email) : null);
  if (sent?.had) { // 답만 잃고 다시 온 등록: 그대로면 끝난 것, 고쳤으면 앞서 들어간 줄을 고침(둘이 되지 않게)
    if (sent.fix) { await log(tx, me.email, "구분 변경", { id: s.id, name: s.name, changes: { [admTrackKo(ws)]: await fixTrack(tx, ws, String(s.id), sent, year, admWork === "manage", me.email) } }, ws, "students"); await sent.keep(); }
    return await trackOut(tx, ws, String(s.id));
  }
  const [cur] = await tx`select id, status, ver from people.student_tracks where student_id = ${s.id} and track = ${track} and school_year = ${year} for update`;
  let linksClosed = 0;
  if (cur) {
    sameVer(cur.ver, body.ver);
    if (cur.status === status) return await trackOut(tx, ws, String(s.id));
    if (ROLE_RANK[access.role] < ROLE_RANK.admin) fail("여기서 입시를 끝내거나 다시 관리하려면 학생 관리 권한이 필요합니다. 입시 관리 권한이 있으면 지원·합격의 '지원학교 · 담당' 창에서 할 수 있습니다.", 403, "forbidden");
    await tx`update people.student_tracks set status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${cur.id}`;
    if (status === "done") {
      // 링크는 학생 단위 — 학생 잠금을 잡은 뒤 다른 active 학년도를 확인해 복수 트랙 동시 done Write Skew 와 링크 발급 경합을 막는다
      await lockLink(tx, String(s.id));
      const [other] = await tx`select 1 from people.student_tracks where student_id = ${s.id} and track = ${track} and status = 'active'`;
      if (!other) linksClosed = await expireLinks(tx, String(s.id));
    }
  } else {
    if (status === "done") fail("등록되지 않은 입시 학년도입니다.");
    try {
      const [t] = await tx`insert into people.student_tracks (student_id, track, school_year, created_by, updated_by)
               values (${s.id}, ${track}, ${year}, ${me.email}, ${me.email}) returning id`;
      if (ws === TRACK_WS && admWork === "record") {
        await tx`insert into admission.profiles (track_id, work_manage, created_by, updated_by) values (${t.id}, false, ${me.email}, ${me.email})`;
      }
      await sent?.keep(Number(t.id));
    } catch (e) {
      if ((e as { code?: string }).code === "23505") fail("이미 등록된 입시 학년도입니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
      throw e;
    }
  }
  await log(tx, me.email, "구분 변경", {
    id: s.id, name: s.name, changes: { [admTrackKo(ws)]: [lab(cur?.status), lab(status)] }, ...(!cur && ws === TRACK_WS && admWork === "record" ? { adm_work: "생기부 분석만" } : {}),
    ...(linksClosed ? { links_closed: linksClosed } : {}),
  }, ws, "students");
  return await trackOut(tx, ws, String(s.id), linksClosed);
}
/** 등록 뒤 돌려줌: 작업공간 A = 구분 상세(tracks), B = 외고 입시 등록 줄(adm_regs) · links_closed = 끝냄으로 닫은 학생 링크 수(있을 때만, #220 검수 4) */
const trackOut = async (tx: Tx, ws: string, id: string, linksClosed = 0) => ({ ok: true, tracks: await trackDetailOf(tx, ws, id), ...(isForeign(ws) ? { adm_regs: await admRegsOf(tx, ws, id) } : {}), ...(linksClosed ? { links_closed: linksClosed } : {}) });

export const BULK_MAX = 100;

/** 명단(센터 범위)과 학생마다 { 연도: 그 해 구분 }. 학생 화면 명단(studentList)과 첫 화면(areas/core/home.ts)이 같이 쓴다.
 *  연도(두 작업공간 같음): 화면이 '연도' 고르기로 거르고, 명단·표·건수·상세 구분을 모두 이 값으로 보인다(설계 60번). 자료가 없으면 빈 객체 = 연도 없음 */
export async function studentRows(tx: Tx, ws: string, cids: number[] | null, all: boolean) {
  const rows = await tx`
    select id, name, name_no, center_id::int as center_id, school_name, entry_year, status, updated_at
    from people.students
    where workspace_id = ${ws} and (${all} or status = 'active')
      and (${cids === null} or center_id = any(${cids ?? []}))
    order by name, name_no limit 5000`;
  return { rows, ym: await yearsOf(tx, ws, rows.map((r) => String(r.id))) };
}

/** 한 명의 구별 글(same_tag) — 명단(studentRows)에서 이름이 같은 학생을 함께 놓고 갈라 명단과 같은 글이 된다.
 *  all = 명단에서 뺀 학생도 함께 보고 있음(그 학생이 명단에서 뺀 학생이면 늘 그렇다) */
async function oneTag(tx: Tx, ws: string, cids: number[] | null, s: { id?: unknown; name?: unknown; status?: unknown }, all: boolean): Promise<string> {
  const same = await tx`select id from people.students where workspace_id = ${ws} and name = ${String(s.name)}
    and (${all || s.status !== "active"} or status = 'active') and (${cids === null} or center_id = any(${cids ?? []}))`;
  return (await tagsFor(tx, same, "id"))[String(s.id)] ?? "";
}

export default [
  defineAction({
    name: "studentList", who: { area: ["students", "admission"], need: "viewer" },
    run: async ({ tx, ws, body, me }) => {
      if (body.via === "admission") return { ok: true, counts: null, rows: await regPickRows(tx, me, ws) }; // 입시 [+ 학생 등록] 창의 '이미 있는 학생'. 아래 명단은 전과 같이 학생 권한으로만
      const access = await areaOpen(tx, me, ws, "students") ?? fail("이 작업을 할 권한이 없습니다.", 403, "forbidden");
      const { rows: rows0, ym } = await studentRows(tx, ws, access.center_ids, body.include_archived === true);
      const rows = await withSame(tx, rows0, "id");
      if (!usesTracks(ws)) return { ok: true, rows: rows.map((r) => ({ ...r, years: ym.get(String(r.id)) ?? {} })), counts: null };
      // 구분: 학생마다 지금 구분 목록(tracks)과 끝낸 영재학교·과학고 학년도(past_years). 건수는 보관하지 않은 학생만 센다.
      const map = await tracksOf(tx, ws, rows.map((r) => String(r.id)), access.center_ids);
      const all2 = rows.map((r) => {
        const t = map.get(String(r.id));
        return { ...r, tracks: trackList(t), ...(t?.paused ? { paused: true } : {}), past_years: t?.done_years ?? [], years: ym.get(String(r.id)) ?? {} };
      });
      const counts = countTracks(rows.filter((r) => r.status === "active").map((r) => String(r.id)), map);
      // track 을 주면 그 구분만(none = 지금 구분 없음). 안 주면 전부(화면이 고른 구분으로 거른다)
      const f = String(body.track ?? "");
      // 옛 값 'sci'(0025 전 화면·주소) = 입시 관리 ∪ 생기부 진단만(영재학교·과학고 등록 모두 — 검수 낮음 1)
      const out = isTrack(f) ? all2.filter((r) => r.tracks.includes(f))
        : f === "sci" ? all2.filter((r) => r.tracks.includes("manage") || r.tracks.includes("record")) : f === "none" ? all2.filter((r) => !r.tracks.length) : all2;
      return { ok: true, rows: out, counts };
    },
  }),

  defineAction({
    name: "studentGet", who: { area: "students", need: "viewer" },
    run: async ({ tx, ws, access, body, me }) => {
      const s = await loadOne(tx, ws, str(body.id, 40), access!);
      const aliases = await tx`select source, source_key from people.student_aliases where student_id = ${s.id} order by source`;
      // 학생 정보 줄 + 입시 화면에서 바꾼 구분. 담당 센터 학생일 때만(loadOne 이 먼저 거름)
      const own = await studentHistory(tx, ws, String(s.id));
      // 실전특강 수강 바뀐 내역(수강 추가·반 이동 W2반 → W3반·수강 빼기, lib/class_log.ts)도 같은 목록에 — 수업 화면(rosterHistory 와 같은 수업 영역 열람)을 볼 수 있는 사람에게만 — 성적·주말반 화면에는 반편성 점수·메모·반 이동이 없다(검수 R8kP 높음-2).
      // 같은 모양(action·detail.changes)으로 넣고 detail.course 에 과정 이름(그때 이름). 이 줄은 이메일 없이 이름만.
      const seeClass = !!(await areaOpen(tx, me, ws, "class"));
      const cls = seeClass
        ? (await enrollHistory(tx, ws, { student_id: String(s.id) }, 50, false)).map((r) => ({
          at: r.at, email: "", name: r.by_name, action: r.what, detail: { course_id: r.course_id, course: r.course, changes: r.changes }, area: "class" }))
        : [];
      const active_classes = seeClass || ROLE_RANK[access!.role] >= ROLE_RANK.admin
        ? (await tx`select e.course_id::int as course_id, c.name as course, c.active as course_active, e.status,
                          e.class_id::int as class_id, ${classTextCol(tx, await ready0060(tx))} as class_name
                   from class.enrollments e join class.courses c on c.id = e.course_id and c.workspace_id = ${ws} left join class.classes k on k.id = e.class_id
                   where e.student_id = ${s.id} and e.status <> 'left'
                   order by c.active desc, c.sort, c.name`).map(({ status, ...x }) => ({ ...x, ...(status === "paused" ? { paused: true } : {}) })) // 휴회한 반도 들어 있는 반
        : [];
      const history = [...own.map((l) => ({ ...l, at: l.at, action: actionName(l.action) })), ...cls].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, 50); // 동작은 지금 이름으로
      const [who] = await tx`select coalesce(name, '') as name from core.users where email = ${s.updated_by}`;
      // years = 연도별 구분(두 작업공간 같음, 작업공간 B는 구분 없이 해만 — 검수 L-5). 학생 화면은 목록과 같은 이 값으로 상세를 보인다(M-3)
      const years = (await yearsOf(tx, ws, [String(s.id)])).get(String(s.id)) ?? {};
      return { ok: true, student: { ...s, same_tag: await oneTag(tx, ws, access!.center_ids, s, body.include_archived === true), updated_by_name: who?.name ?? "" }, aliases, history, years, tracks: await trackDetailOf(tx, ws, String(s.id), access!.center_ids),
        ...(isForeign(ws) ? { adm_regs: await admRegsOf(tx, ws, String(s.id)) } : {}), active_classes,
        // 탭 상태 한 줄·흐린 탭(뼈대 확정 3절). 볼 수 없는 묶음은 null — 화면은 그 탭을 숨긴다(lib/student_summary.ts)
        summary: await tabSummary(tx, me, ws, String(s.id), (s.center_id ?? null) as number | null) };
    },
  }),

  /** 영재학교·과학고(입시 관리 대상) 등록·끝냄·다시 관리. 관리 권한(등록만은 학생 입력 + 입시 입력도 — admRegScope). 지우지 않는다(끝냄 = 지난 학년도). 변경 기록에 남긴다. */
  defineAction({
    name: "studentTrackSave", who: { area: "students", need: "editor" },
    run: ({ tx, ws, access, body, me }) => saveSciTrack({ tx, ws, access: access!, me }, str(body.student_id, 40), body),
  }),

  /** 저장. ver 로 동시 수정을 막는다(다른 사람이 먼저 바꿨으면 다시 불러오라고 알림). */
  defineAction({
    name: "studentSave", who: { area: "students", need: "editor" },
    run: async ({ tx, ws, access, body, me }) => {
      // 새 학생은 여러 명 등록과 같은 길(newStudent)
      if (!body.id) return { ok: true, ...(await newStudent({ tx, ws, access: access!, me }, body)) };
      const before = await loadOne(tx, ws, str(body.id, 40), access!);
      const v = clean(body, before);
      // 학생 센터는 지금 운영 센터만(과거 자료용 센터 불가). 이미 저장된 센터를 그대로 두는 저장은 막지 않는다.
      await usableCenter(tx, ws, v.center_id, before.center_id ?? null);
      if (!inCenters(access!, v.center_id)) fail("담당 센터에만 학생을 둘 수 있습니다.", 403, "forbidden");
      try {
        if (Number(body.ver) !== before.ver) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 저장하세요.", 409, "conflict");
        const changes = changesOf(before, v);
        if (!Object.keys(changes).length) return { ok: true, id: before.id, ver: before.ver };
        if (before.status === "active" && (changes[KO.name] || changes[KO.name_no] || changes[KO.center_id] || changes[KO.school_name])
            && await sameStudent(tx, ws, v, String(before.id))) fail(DUP);
        // 번호 비교와 고치기를 한 문장으로(읽은 뒤 고치기 전에 다른 저장이 끼어들면 여기서 0줄 → 409). 따로 하면 동시 저장 둘이 모두 통과해 앞 저장이 말없이 덮였다(#185·#186 검수 확인 6-①)
        const [r] = await tx`update people.students set ${tx(v)}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                             where id = ${before.id} and ver = ${before.ver} returning id, ver`;
        if (!r) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 저장하세요.", 409, "conflict");
        await log(tx, me.email, "학생 변경", { id: r.id, name: v.name, changes }, ws, "students");
        return { ok: true, id: r.id, ver: r.ver };
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail(DUP);
        throw e;
      }
    },
  }),

  /** 여러 명 등록(원본 생기부분석 viewNew '학생 등록(여러 명)' — + 줄 추가·+ 5줄 추가·한 번에 등록).
   *  줄마다 한 명 만들기(newStudent)를 그대로 부르고, 켜면 영재학교·과학고 입시 등록(saveSciTrack)까지 한다. 권한·센터 범위·같은 학생 규칙이 한 명 만들기와 같다.
   *  한 줄이 실패해도 나머지는 저장한다(줄마다 savepoint). 같은 학생으로 보이는 줄은 저장하지 않고 그 학생을 돌려준다 —
   *  화면이 사람에게 '이미 있는 학생으로'(existing_id: 새로 만들지 않고 입시 등록만) · '동명이인으로 새로'(동명 번호 next_no) · '빼기' 중에서 고르게 한다. */
  defineAction({
    name: "studentBulkSave", who: { area: NEW_AREAS, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      // via = 창을 연 다른 영역. 그 영역의 입력 권한만 있어도 새 학생을 만든다(lib/new_student.ts)
      const { st, make, from } = await newStudentAccess(tx, me, ws, body.via);
      // 줄 모양이 아닌 것(글자·null)도 빼지 않고 '실패' 줄로 돌려준다 — 결과 개수 = 보낸 줄 수(검수 Tz4K 2-8 낮음)
      const rows = Array.isArray(body.rows) ? (body.rows as unknown[]) : [];
      if (!rows.length) fail("등록할 줄이 없습니다. 이름을 한 명 이상 입력하세요.");
      if (rows.length > BULK_MAX) fail(`한 번에 ${BULK_MAX}명까지 등록할 수 있습니다. 나눠서 등록하세요.`);
      const sci = body.sci === true;
      // 영재학교·과학고 등록의 구분(0025 · 항목 116): manage = 입시 관리(기본) / record = 생기부 진단만. 입시 화면에서 넣을 때 그 화면이 미리 고른다
      const admWork = body.adm_work === undefined || body.adm_work === "manage" ? "manage" : body.adm_work === "record" ? "record" : fail("입시 구분은 입시 관리·생기부 진단만 중에서 고르세요.");
      if (sci) {
        if (!usesAdmTrack(ws)) fail("이 작업공간에는 학생 구분이 없습니다.");
        const y = Number(body.school_year);
        if (!Number.isInteger(y) || y < 2000 || y > 2100) fail("입시 학년도를 확인하세요(예: 2028).");
      }
      const scope = sci ? await newRegScope(tx, me, ws, st) : undefined; // 새 학생도 이미 있는 학생도 입시 입력만으로(맡은 센터 안)
      const isRow = (r: unknown): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r);
      const admAcc = rows.some((r) => isRow(r) && r.adm != null) ? await areaOpen(tx, me, ws, "admission", "editor") : null; // 입시 칸(row.adm: 지원학교·참고용, B 는 + 담당·학급 — 대조표 118·142)은 입시 영역 고치기(입력) 권한으로. 없으면 그 칸을 보낸 줄 전체가 까닭과 함께 실패
      // 같은 이름 잠금(sameStudent 와 같은 열쇠)을 줄을 돌기 전에 '정렬한 순서'로 모두 잡는다. 줄 순서대로 잡으면 두 사람이 같은 이름들을 반대 순서로 동시에 보낼 때 서로 물려(교착) 한쪽이 서버 오류가 났다(검수 Tz4K 2-2). 잡은 뒤 sameStudent 가 같은 잠금을 다시 잡아도 바로 통과한다.
      const keys = new Set<string>();
      for (const r of rows) {
        if (!isRow(r)) continue;
        // '이미 있는 학생으로' 줄의 입시 등록도 학생마다 같은 순서로(두 사람이 같은 학생들을 반대 순서로 등록해도 물리지 않게)
        if (str(r.existing_id, 40)) { if (sci) keys.add(`student-sci|${str(r.existing_id, 40)}`); continue; }
        let nm = "";
        try { nm = nameOf(r.name); } catch { continue; } // 40자 넘는 이름은 그 줄이 실패(같은 학생 찾기를 하지 않음)
        if (nm) keys.add(nameLock(ws, centerOf(r.center_id), nm));
      }
      const out: BulkResult[] = [];
      try {
        for (const k of [...keys].sort()) await tx`select pg_advisory_xact_lock(hashtext(${k}))`;
        for (const [i, r0] of rows.entries()) {
          if (!isRow(r0)) { out.push({ key: String(i), result: "failed", message: "줄 모양이 올바르지 않습니다." }); continue; }
          const r = r0;
          const key = str(r.key, 40) || String(i);
          if (!str(r.name, 1000)) { out.push({ key, result: "no_name" }); continue; }
          try {
            out.push(await tx.savepoint(async (sp) => {
              const c: Ctx = { tx: sp as unknown as Tx, ws, access: make, me };
              const info = admInfoOf(ws, r.adm) ?? (r.was_keys && r.adm ? r.adm as Record<string, unknown> : null), adm = info && admInfoAllowed(admAcc, sci); // 학생을 만들기 전에 거절(줄 전체 실패)
              const existing = str(r.existing_id, 40);
              const one: { id: string; fixed?: string } = existing ? { id: String((await loadOne(c.tx, ws, existing, make)).id) } : await newStudent(c, r, from), id = one.id;
              // 고르는 사이 다른 분이 명단에서 뺀 학생: 등록했다고 하지 않고 그 줄을 까닭과 함께 돌려준다(입시 등록을 켜지 않은 때는 묻지 않아 된 것처럼 알렸다)
              if (existing && (await c.tx`select status from people.students where id = ${id} for share`)[0]?.status !== "active") fail(GONE, 409, "archived");
              let reg = false;
              if (!sci && r.was_keys) await noTrackLeft(c.tx, ws, id, r, me.email);
              if (sci) {
                // 이미 그 학년도 등록 줄이 있으면(관리 중·끝냄) 그대로 둔다 — 끝낸 등록을 다시 관리하려면 학생 화면에서
                const [cur] = await c.tx`select 1 from people.student_tracks where student_id = ${id} and track = ${trackOfWs(ws)} and school_year = ${Number(body.school_year)}`;
                const sent = await sentTrack(c.tx, ws, id, r, me.email); // 답만 잃고 다시 온 줄
                if (!cur || sent.fix) await saveSciTrack(c, id, { school_year: body.school_year, adm_work: admWork }, scope, sent);
                reg = !cur || !!sent.had;
                if (info && (sent.fix || !sent.had)) await admInfoForNew(c.tx, ws, adm!, id, Number(body.school_year), info, me.email, reg); // 같은 savepoint — 실패하면 이 줄 전체가 되돌아감
                if (sent.fix || !sent.had) await sent.keep();
              }
              return { key, result: existing ? "existing" : "saved", id, sci: reg, ...(one.fixed === undefined ? {} : { fixed: one.fixed }) } as BulkResult;
            }));
          } catch (e) {
            if (!(e instanceof Fail)) throw e;
            if (e.message !== DUP) { out.push({ key, result: "failed", message: e.message }); continue; }
            // 같은 학생: 한 명 만들기와 같은 규칙(sameStudent)으로 그 학생과, 동명이인으로 새로 만들 때 쓸 수 있는 가장 작은 동명 번호
            const v = clean(r, null);
            const hit = await sameStudent(tx, ws, v, null);
            const [s] = hit ? await tx`select id::text as id, name, name_no, school_name, center_id::int as center_id from people.students where id = ${hit.id}` : [];
            const used = new Set((await tx`select name_no, school_name from people.students where workspace_id = ${ws} and status = 'active' and ${sameName(tx, v.name)}
                and coalesce(center_id, 0) = ${v.center_id ?? 0}`).filter((x) => schoolName(x.school_name) === schoolName(v.school_name)).map((x) => Number(x.name_no)));
            let next = 1;
            while (used.has(next) && next < 99) next++;
            if (!s) { out.push({ key, result: "failed", message: DUP }); continue; }
            out.push({ key, result: "same", same: { id: s.id, name: s.name, name_no: s.name_no, same_tag: (await withNumber(tx, [{ id: s.id }]))[0].same_tag, school_name: s.school_name, center_id: s.center_id }, next_no: next });
          }
        }
      } catch (e) {
        // 그래도 물리면(이미 있는 학생 줄의 입시 등록이 엇갈릴 때 등) 서버 오류 대신 쉬운 말. 이 묶음은 저장되지 않는다.
        if ((e as { code?: string }).code === "40P01") fail("다른 분이 같은 학생을 저장하는 중입니다. 잠시 뒤 다시 눌러 주세요.", 409, "busy");
        throw e;
      }
      // 앞서 보내고 답을 못 받은 줄(고치거나 뺀 것 — past_keys) 가운데 이미 들어간 학생: 화면이 이름을 알린다. 이번 줄이 가리키는 학생은 뺌
      const ids = (await landedOf(tx, ws, "studentNew", body.past_keys, me.email)).filter((id) => !out.some((x) => "id" in x && x.id === id));
      const past = ids.length ? (await tx`select id::text as id, name from people.students where workspace_id = ${ws} and id::text = any(${ids}) and status = 'active' order by name, id`).map((s) => ({ id: s.id as string, name: s.name as string })) : [];
      const n = (k: string) => out.filter((x) => x.result === k).length;
      // 기록: 숫자만(이름은 줄마다 '학생 등록'·'구분 변경' 기록에 이미 남음)
      await log(tx, me.email, "학생 여러 명 등록", { rows: rows.length, saved: n("saved"), existing: n("existing"), same: n("same"), no_name: n("no_name"), failed: n("failed"),
        sci: sci ? Number(body.school_year) : null, ...(sci && admWork === "record" ? { adm_work: "생기부 분석만" } : {}) }, ws, "students");
      return { ok: true, results: out, ...(past.length ? { past } : {}) };
    },
  }),

  /** 보관(삭제 대신). 성적·기록은 그대로 남는다.
   *  보관 해제 때 같은 학생(이름·동명 번호·센터·학교)이 이미 명단에 있으면 쉬운 말로 거절한다(전에는 DB 오류 23505 → 서버 오류). */
  defineAction({
    name: "studentArchive", who: { area: "students", need: "admin" },
    run: async ({ tx, ws, access, body, me }) => {
      const s = await loadOne(tx, ws, str(body.id, 40), access!);
      const archived = body.archived !== false;
      if (body.leave_classes !== undefined && typeof body.leave_classes !== "boolean") {
        fail("실전특강 반 정리 여부는 참·거짓으로 보내 주세요.");
      }
      const leaveClasses = body.leave_classes === true;
      const RESTORE_DUP = "같은 학생(이름·동명 번호·센터·학교가 같음)이 이미 명단에 있어 다시 넣을 수 없습니다. 명단에 있는 학생을 먼저 명단에서 빼거나, 이 학생의 동명 번호를 바꾼 뒤 다시 하세요.";
      if (!archived && s.status !== "active"
          && await sameStudent(tx, ws, { name: s.name, name_no: s.name_no, center_id: s.center_id, school_name: s.school_name }, String(s.id))) fail(RESTORE_DUP, 409, "same_student");
      try {
        await tx`update people.students set status = ${archived ? "archived" : "active"}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                 where id = ${s.id}`;
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail(RESTORE_DUP, 409, "same_student");
        throw e;
      }
      const linksClosed = archived ? await expireLinks(tx, String(s.id)) : 0;
      let leftClasses = 0;
      if (archived && leaveClasses) {
        const activeEnrolls = await tx`
          select e.course_id::int as course_id, c.name as course, e.class_id::int as class_id, e.status
          from class.enrollments e join class.courses c on c.id = e.course_id and c.workspace_id = ${ws}
          where e.student_id = ${s.id} and e.status <> 'left'
          order by e.course_id
          for update of e`;
        if (activeEnrolls.length) {
          await tx`
            update class.enrollments set status = 'left', ver = ver + 1, updated_at = now(), updated_by = ${me.email}
            where student_id = ${s.id} and status <> 'left'
              and course_id = any(${activeEnrolls.map((e) => e.course_id)}::bigint[])`;
          for (const e of activeEnrolls) {
            const at = { course_id: e.course_id as number, student_id: String(s.id) }, day = await quitMove(tx, me.email, at, { left: true, cls: e.class_id as number | null, day: null, note: "명단에서 뺌" });
            await enrollLog(tx, me.email, ws, { what: "수강 빼기", ...at, course: String(e.course), changes: { "수강 상태": [STATUS_KO[String(e.status)], STATUS_KO.left], ...(day ? { "그만둔 날": ["", day] } : {}) } });
          }
          leftClasses = activeEnrolls.length;
        }
      }
      await log(tx, me.email, archived ? "학생 보관" : "학생 복원",
        { id: s.id, name: s.name, ...(linksClosed ? { links_closed: linksClosed } : {}), ...(leftClasses ? { left_classes: leftClasses } : {}) }, ws, "students");
      return { ok: true, ...(linksClosed ? { links_closed: linksClosed } : {}), ...(archived && leaveClasses ? { left_classes: leftClasses } : {}) };
    },
  }),
  // 학생 한 명 화면의 [성적]·[실전특강]·[입시] 탭 조회(records.ts). handler.ts 를 고치지 않으려고 여기서 같이 내보낸다(내신 results.ts 와 같은 방식)
  ...records,
];
