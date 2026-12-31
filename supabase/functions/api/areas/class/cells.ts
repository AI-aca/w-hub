// 칸 하나 저장(새 [실전특강] 메뉴 서버 바탕 5): 시간표 반 칸(요일 틀·날짜별 회차) · 설정(과정·학기·과목·반의 칸 하나).
// 약속은 내신 칸 저장과 같다(docs/실전특강화면_서버.md 0절): from = 화면이 보던 고치기 전 값.
//   저장됨 → 200 { ok, …, ver } · 이미 그 값 → 그대로 성공(다시 보내기 안전) · 그사이 다른 분이 바꿈 → 쓰지 않고 200 { ok, conflict: true, 지금 값 }.
// 응답은 그 칸만 돌려준다(학기·설정 전체를 다시 보내지 않음). 등록은 timetable.ts 가 같이 내보낸다(handler.ts 를 고치지 않음).
// 계산을 지키는 세 가지(시간표):
//   ① 성적이 있는 반 칸은 비울 수 없다(400 has_records — 줄 저장 sessionSave 와 같은 확인, 같은 잠금 순서: 회차 줄 for update).
//   ② 회차 줄의 '실전특강 평가 회차' 표시와 날짜·시각(순서)은 여기서 바꾸지 않는다 — 줄 저장(sessionSave)으로만(커트라인·리포트 차수가 회차 번호에 묶여 있음).
//   ③ 주차 이름도 여기서 바꾸지 않는다 — 한 주를 묶으므로 줄 저장의 '같이 바꾸기'와 잠금 순서를 그대로 따른다.
// 칸 저장도 그 줄의 ver 를 올린다: 옛 화면의 줄 저장(slotSave·sessionSave)이 칸 저장 뒤의 옛 줄로 덮지 않고 409 conflict 로 멈춘다.
import type { Tx } from "../../lib/db.ts";
import type { Me } from "../../lib/auth.ts";
import { classHome, homeChange, homeTermOf, ownClass, putClassHome } from "../../lib/class_term_home.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { yearIn } from "../../lib/class_year.ts";
import { courseOf, datesIn, refsOf, termOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numOpt, strIn } from "../../lib/util.ts";
import { HAS_VAL } from "../../lib/week_fill.ts";
import { logChanges, mustOwn, pickedTerm, refName, same, teacherScope } from "../../lib/class_change.ts";
import { followDays, followed, holdCourse } from "../../lib/class_follow.ts";
import { ready0060 } from "../../lib/class_sci.ts";
import { askCellSubject, askSubjectCategory } from "../../lib/class_subject_ask.ts";
import { CELL_FIELDS, type CellSnap, cellChanges, cellsSnap, sessionLabel, sessionRow, noActiveStudents, noSciStudents, SETUP_FIELDS, setupRow, slotLabel, slotRow } from "../../lib/class_tt.ts";

const plain = (c: CellSnap | undefined) =>
  c ? { class_id: c.class_id, subject_id: (c.subject_id?.id as number | undefined) ?? null, staff_id: (c.staff_id?.id as string | undefined) ?? null, note: c.note } : null;

/** 반 칸 하나: 과목·강사·메모 칸 저장 또는 칸 비우기(remove). 줄은 이미 잠가 둔 상태(for update)로 부른다. */
async function cellSave(tx: Tx, ws: string, me: Me, access: AreaAccess | null, t: { id: number; course_id: number }, kind: "slot" | "session", id: number,
  body: Record<string, unknown>) {
  const classId = numIn(body.class_id, "반");
  await refsOf(tx, ws, t.course_id, { class_id: classId });
  const was = await cellsSnap(tx, kind, id), before = was.get(classId);
  const ver = async () => kind === "slot"
    ? (await tx`update class.slots set ver = ver + 1 where id = ${id} returning ver`)[0].ver as number
    : (await tx`update class.sessions set ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${id} returning ver`)[0].ver as number;
  const curVer = async () => (kind === "slot" ? await tx`select ver from class.slots where id = ${id}` : await tx`select ver from class.sessions where id = ${id}`)[0].ver as number;
  // 담당 강사(편집까지 + 강사 연결 + 맡은 칸 있음)는 지금 자기가 맡은 칸만 고친다. 칸을 새로 만들거나 남에게 넘기지 못한다.
  const sc = await teacherScope(tx, ws, me, access, { term_id: t.id });
  if (sc) mustOwn(!!before && before.staff_id?.id === sc.staff);
  const label = kind === "slot" ? slotLabel(await slotRow(tx, id)) : sessionLabel(await sessionRow(tx, id));
  const base = { course_id: t.course_id, term_id: t.id, ...(kind === "slot" ? { ref_id: id } : { session_id: id }), target: (kind === "slot" ? "slot_cell" : "session_cell") as "slot_cell" };
  if (body.remove === true) {
    if (!before) return { ok: true, cell: null, ver: await curVer() };
    if (body.from && typeof body.from === "object") {
      const f = body.from as Record<string, unknown>;
      if (CELL_FIELDS.some((k) => !same((before as unknown as Record<string, unknown>)[k], f[k]))) return { ok: true, conflict: true, cell: plain(before), ver: await curVer() };
    }
    if (kind === "session" && (await tx`select 1 from class.records r where r.session_id = ${id} and r.class_id = ${classId} and ${HAS_VAL(tx)} limit 1`).length) {
      fail(`${before.cls} 칸에 입력된 성적이 있어 비울 수 없습니다.`, 400, "has_records");
    }
    if (kind === "slot") await tx`delete from class.slot_cells where slot_id = ${id} and class_id = ${classId}`;
    else await tx`delete from class.session_cells where session_id = ${id} and class_id = ${classId}`;
    const v = await ver();
    await logChanges(tx, ws, me.email, cellChanges(base, label, was, await cellsSnap(tx, kind, id)));
    return { ok: true, cell: null, ver: v };
  }
  const field = String(body.field ?? "");
  if (!CELL_FIELDS.includes(field)) fail("과목·선생님·메모 칸만 고칠 수 있습니다.");
  const val: number | string | null = field === "note" ? strIn(body.value, 200, "메모는", before?.note)
    : field === "subject_id" ? (await refsOf(tx, ws, t.course_id, { subject_id: body.value })).subject_id
    : (await refsOf(tx, ws, t.course_id, { staff_id: body.value })).staff_id;
  if (sc && field === "staff_id") mustOwn(val === sc.staff);
  const cur = before ? (before as unknown as Record<string, unknown>)[field] : null;
  if (before && same(cur, val)) return { ok: true, cell: plain(before), ver: await curVer() };
  if ("from" in body && !same(cur, body.from)) return { ok: true, conflict: true, cell: plain(before), ver: await curVer() };
  if (kind === "session" && field === "subject_id") await askCellSubject(tx, id, classId, (before?.subject_id ?? null) as { id: number; name: string } | null, val as number | null, body);
  const v = { [field]: val };
  if (kind === "slot") {
    await tx`insert into class.slot_cells ${tx({ slot_id: id, class_id: classId, ...v })} on conflict (slot_id, class_id) do update set ${tx(v)}`;
  } else {
    await tx`insert into class.session_cells ${tx({ session_id: id, class_id: classId, ...v })} on conflict (session_id, class_id) do update set ${tx(v)}`;
  }
  const n = await ver(), now = await cellsSnap(tx, kind, id);
  await logChanges(tx, ws, me.email, cellChanges(base, label, was, now));
  return { ok: true, cell: plain(now.get(classId)), ver: n };
}

type Kind = "course" | "term" | "subject" | "class";
const FIELDS = SETUP_FIELDS;
const rowOf = setupRow;
const CATS = ["수학", "과학", "기타"];

export default [
  /** 요일 틀 반 칸 하나(과목·강사·메모) 또는 칸 비우기. 받음: { ok, cell(반 칸 또는 null), ver(줄의 새 ver), prev_ver(이 저장 직전 ver — 화면이 본 판과 다르면 그사이 다른 저장이 끼었음) } */
  defineAction({
    name: "slotCellSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const id = numIn(body.slot_id, "시간대");
      const [s] = await tx`select ver from class.slots where id = ${id} and term_id = ${t.id} for update`;
      if (!s) fail("없는 시간대입니다.", 404, "not_found");
      return { ...(await cellSave(tx, ws, me, access, t, "slot", id, body)), prev_ver: s.ver };
    },
  }),

  /** 날짜별 회차의 반 칸 하나(과목·강사·메모) 또는 칸 비우기. 회차 줄을 잠근다(성적 칸 저장·회차 삭제·줄 저장과 같은 순서). 휴강 회차는 칸이 없다 */
  defineAction({
    name: "sessionCellSave", who: { area: "class", need: "editor" }, retry: 2,
    run: async ({ tx, ws, body, me, access }) => {
      const t = await termOf(tx, ws, body.term_id);
      const id = numIn(body.session_id, "회차");
      const sub = body.field === "subject_id" && body.remove !== true;
      if (sub) await holdCourse(tx, t.course_id);
      const [s] = await tx`select kind, ver, on_date::text as on_date from class.sessions where id = ${id} and term_id = ${t.id} for update`;
      if (!s) fail("없는 회차입니다.", 404, "not_found");
      if (s.kind === "holiday") fail("휴강 회차에는 반 칸이 없습니다. 회차를 수업으로 바꾼 뒤 넣으세요.", 400, "holiday");
      const r = await cellSave(tx, ws, me, access, t, "session", id, body);
      // 새 반에 이 과목 수업이 생기면 앞 반에 남겨 둔 그날 기록이 따라간다(lib/class_follow.ts)
      return { ...r, prev_ver: s.ver, ...(sub && !("conflict" in r) ? followed(await followDays(tx, ws, me.email, t.course_id, [s.on_date as string], 0)) : {}) };
    },
  }),

  /** 설정 칸 하나(과정·학기·과목·반의 이름·약어·순서·담임·구분·목록에 보이기·학기 날짜). 만들기·지우기는 그대로 classSetup.
   *  받음: { ok, row(그 항목 — classMeta 와 같은 모양), value } / { ok, conflict: true, value(지금 값), row }. 같은 이름 400 duplicate */
  defineAction({
    name: "setupCell", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const kind = String(body.kind ?? "") as Kind;
      if (!FIELDS[kind]) fail("알 수 없는 설정입니다.");
      const id = numIn(body.id, "항목");
      const field = String(body.field ?? "");
      if (!FIELDS[kind].includes(field)) fail("고칠 수 없는 칸입니다.");
      // 이 작업공간 것인지 + 줄 잠금(같은 칸 동시 저장은 차례로)
      const [own] = kind === "course" ? await tx`select id::int as course_id from class.courses where id = ${id} and workspace_id = ${ws} for update`
        : kind === "term" ? await tx`select t.course_id::int as course_id from class.terms t join class.courses c on c.id = t.course_id where t.id = ${id} and c.workspace_id = ${ws} for update of t`
        : kind === "subject" ? await tx`select x.course_id::int as course_id from class.subjects x join class.courses c on c.id = x.course_id where x.id = ${id} and c.workspace_id = ${ws} for update of x`
        : await tx`select x.course_id::int as course_id from class.classes x join class.courses c on c.id = x.course_id where x.id = ${id} and c.workspace_id = ${ws} for update of x`;
      if (!own) fail("없는 항목입니다.", 404, "not_found");
      const cid = await courseOf(tx, ws, own.course_id);
      const row = (await rowOf(tx, kind, id))!;
      // 반 담임은 고른 학기 것을 읽고 그 학기에만 쓴다(0057). 학기를 보내지 않으면 과정의 반 담임
      const ht = kind === "class" ? await homeTermOf(tx, await pickedTerm(tx, cid, body.term_id)) : null;
      if (ht != null) row.homeroom_staff_id = await classHome(tx, ht, id);
      const cur = row[field] ?? (field === "split_sci" ? false : null); // 꺼진 과정의 줄에는 이 칸이 없다
      const max = kind === "course" || kind === "term" ? 60 : 30;
      let val: unknown;
      if (field === "name") { val = strIn(body.value, max, "이름은", String(row.name)); if (!val) fail("이름을 입력하세요."); }
      else if (field === "short") val = strIn(body.value, 10, "짧은 이름은", String(row.short ?? ""));
      else if (field === "emoji") val = strIn(body.value, 4, "과목 앞 그림 글자는", String(row.emoji ?? ""));
      else if (field === "category") { val = String(body.value ?? ""); if (!CATS.includes(val as string)) fail("과목 구분은 수학·과학·기타 중 하나입니다."); }
      else if (field === "sort") { val = numIn(body.value, "순서", -1000000); if ((val as number) > 1000000) fail("순서가 올바르지 않습니다."); } // int 칸 넘침 500 대신 400(검수 중간-1)
      else if (field === "split_sci") {
        if (typeof body.value !== "boolean") fail("수학 반과 과학 반을 따로 두는지는 참·거짓입니다.");
        if (!(await ready0060(tx))) fail("아직 준비되지 않았습니다(DB 0060).", 503, "not_ready");
        val = body.value;
        if (!val) await noSciStudents(tx, cid);
      }
      else if (field === "active") { if (typeof body.value !== "boolean") fail("목록에 보이기는 참·거짓입니다."); val = body.value; }
      else if (field === "starts_on" || field === "ends_on") val = body.value == null || body.value === "" ? null : ymdDate(body.value);
      // 정원(비우면 없음) · 석차 묶음: classSetup 과 같은 범위(전에는 담임 갈래로 넘어가 '강사' 오류 — 화면이 생기며 찾음 12-25)
      else if (field === "cap") { val = numOpt(body.value, "정원"); if (((val as number | null) ?? 0) > 200) fail("정원은 1~200 명입니다."); }
      else if (field === "school_year") val = yearIn(body.value);
      else if (field === "rank_grp") val = strIn(body.value, 20, "같이 석차 낼 반 이름은", String(row.rank_grp ?? "")).trim();
      else val = (await refsOf(tx, ws, cid, { staff_id: body.value })).staff_id; // 담임
      // 이어받던 분을 그대로 골라도 이 학기 것으로 적는다(앞 학기를 고쳐도 따라 바뀌지 않게)
      if (same(cur, val) && ht != null && field === "homeroom_staff_id" && !(await ownClass(tx, ht, id))) {
        await putClassHome(tx, ht, id, (val ?? null) as string | null, me.email);
        await log(tx, me.email, "수업 설정", { kind, id, name: row.name, field, term: ht }, ws, "class");
        return { ok: true, row, value: cur };
      }
      if (same(cur, val)) return { ok: true, row, value: cur };
      if ("from" in body && !same(cur, body.from)) return { ok: true, conflict: true, value: cur, row };
      // 시작일 · 끝나는 날은 지금 DB 의 나머지 하나와 견준다(화면은 뒤로 미룰 때 끝나는 날부터 보낸다 — setup.ts saveCells)
      if (field === "starts_on") datesIn(val as string | null, row.ends_on as string | null);
      if (field === "ends_on") datesIn(row.starts_on as string | null, val as string | null);
      if (kind === "class" && field === "active" && row.active === true && val === false) await noActiveStudents(tx, id);
      if (field === "category") await askSubjectCategory(tx, id, String(row.name ?? ""), String(cur ?? ""), String(val), body);
      if (ht != null && field === "homeroom_staff_id") {
        const to = (val ?? null) as string | null;
        await putClassHome(tx, ht, id, to, me.email);
        await logChanges(tx, ws, me.email, [await homeChange(tx, cid, id, String(row.name ?? ""), { term: ht, from: cur as string | null, to })]);
        await log(tx, me.email, "수업 설정", { kind, id, name: row.name, field, term: ht }, ws, "class");
        return { ok: true, row: { ...row, homeroom_staff_id: to }, value: to };
      }
      const set = { [field]: val };
      try {
        if (kind === "course") await tx`update class.courses set ${tx(set)} where id = ${id}`;
        else if (kind === "term") await tx`update class.terms set ${tx(set)} where id = ${id}`;
        else if (kind === "subject") await tx`update class.subjects set ${tx(set)} where id = ${id}`;
        else await tx`update class.classes set ${tx(set)} where id = ${id}`;
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail("같은 이름이 이미 있습니다.", 400, "duplicate");
        throw e;
      }
      const now = (await rowOf(tx, kind, id))!;
      if (ht != null) now.homeroom_staff_id = row.homeroom_staff_id;
      const ref = field === "homeroom_staff_id";
      await logChanges(tx, ws, me.email, [{
        course_id: cid, target: kind, kind: "edit", field, ref_id: id, label: String(row.name ?? ""),
        before: ref ? await refName(tx, "staff", cur) : cur, after: ref ? await refName(tx, "staff", val) : val,
      }]);
      // 관리 › 변경 기록은 classSetup 과 같게(반 이름·약어는 바꾸기 전·뒤)
      if (kind === "class" && (field === "name" || field === "short")) {
        await log(tx, me.email, "반 이름 바꿈", { id, course_id: cid, from: { name: row.name, short: row.short }, to: { name: now.name, short: now.short } }, ws, "class");
      }
      await log(tx, me.email, "수업 설정", { kind, id, name: now.name, field }, ws, "class");
      return { ok: true, row: now, value: now[field] ?? null };
    },
  }),
];
