// 수업: 과정·학기·과목·반(설정). 읽기는 열람 이상, 고치기는 관리 이상. 강사 명부는 관리 메뉴(staffSave, 원장)에서.
import { classHome, homeChange, homeTermOf, putClassHome, ready0057 } from "../../lib/class_term_home.ts";
import { ready0044, staffTitleCol } from "../../lib/class_homeroom.ts";
import { classOther, subjectUsage, termAreas, termUsage } from "../../lib/class_usage.ts";
import { purgeTerm } from "../../lib/report_trash.ts";
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { seenOrMine, sentGone } from "../../lib/class_mine.ts";
import { defineAction } from "../../lib/registry.ts";
import { yearIn } from "../../lib/class_year.ts";
import { isLink, linksOf, saveLink } from "../../lib/class_links.ts";
import { courseOf, datesIn, refsOf, ymdDate } from "../../lib/scope.ts";
import { fail, numIn, numMsg, numOpt, str, strIn } from "../../lib/util.ts";
import { type Change, changeLogReady, diffs, logChanges, pickedTerm } from "../../lib/class_change.ts";
import { ready0060, splitOn } from "../../lib/class_sci.ts";
import { noActiveStudents, noSciStudents, SETUP_FIELDS, type SetupKind, setupSnap } from "../../lib/class_tt.ts";
import logActions from "./log.ts";

const CATS = ["수학", "과학", "기타"];

/** 0040 칸(class.classes.cap)이 있는지. 서버가 0040 보다 먼저 나가도 지금 화면(classMeta·classSetup)이 멈추지 않게(lib/naesin_rows.ts naesinReady 와 같은 방식).
 *  있다는 답만 기억한다. */
let has0040 = false;
async function capReady(tx: Tx): Promise<boolean> {
  if (has0040) return true;
  const [r] = await tx`select exists (select 1 from pg_attribute where attrelid = to_regclass('class.classes') and attname = 'cap' and not attisdropped) as ok`;
  has0040 = r.ok === true;
  return has0040;
}

/** 0052 칸(class.courses.school_year)이 있는지. 0040 과 같은 까닭 · 같은 방식 */
let has0052 = false;
async function yearReady(tx: Tx): Promise<boolean> {
  if (!has0052) has0052 = (await tx`select exists (select 1 from pg_attribute where attrelid = to_regclass('class.courses') and attname = 'school_year' and not attisdropped) as ok`)[0].ok === true;
  return has0052;
}

/** 과정 · 학기 · 과목 · 반 · 선생님 목록. 선생님 전화 · 비고는 싣지 않고 메일은 본 사람 자기 줄에만 싣는다('내 칸' 찾기에 씀).
 *  연락처는 관리 › 선생님(orgList, 관리 권한)에서만 — 열람만 하는 분께 남의 연락처가 가지 않게. */
async function meta(tx: Tx, ws: string, mail: string) {
  const courses = await tx`select id::int as id, name, ${await yearReady(tx) ? tx`school_year::int` : tx`null::int`} as school_year, sort, active${await ready0060(tx) ? tx`, split_sci` : tx``} from class.courses where workspace_id = ${ws} order by sort, id`;
  for (const c of courses) if (c.split_sci !== true) delete c.split_sci; // 켠 과정에만 싣는다(0060)
  const ids = courses.map((c) => c.id);
  const terms = await tx`select id::int as id, course_id::int as course_id, name, starts_on::text as starts_on, ends_on::text as ends_on, sort
                         from class.terms where course_id = any(${ids}) order by sort, id`;
  const subjects = await tx`select id::int as id, course_id::int as course_id, name, category, emoji, sort, active
                            from class.subjects where course_id = any(${ids}) order by sort, id`;
  // 정원·합친 석차 묶음(0040)은 0040 전 DB 에서도 반 목록이 나오게 칸이 있을 때만 읽는다(없으면 null · 빈 글)
  const extra = (await capReady(tx)) ? tx`cap::int as cap, rank_grp` : tx`null::int as cap, ''::text as rank_grp`;
  const classes = await tx`select id::int as id, course_id::int as course_id, name, short, sort, active, homeroom_staff_id, ${extra}
                           from class.classes where course_id = any(${ids}) order by sort, id`;
  // 학기마다 정한 반 담임(0057). 줄이 없는 학기는 화면이 앞 학기 것을 이어받는다 — state.ts classes()
  const homerooms = (await ready0057(tx)) ? await tx`select h.term_id::int as term_id, h.class_id::int as class_id, h.staff_id::text as staff_id from class.term_class_homerooms h
                           join class.terms t on t.id = h.term_id where t.course_id = any(${ids}) order by h.term_id, h.class_id` : [];
  const staff = await tx`select id, name, ${staffTitleCol(tx, await ready0044(tx))}, case when email = ${mail} then email end as email, subjects, active, center_id::int as center_id from org.staff where workspace_id = ${ws} order by active desc, name`;
  return { ok: true, courses, terms, subjects, classes, homerooms, staff, links: await linksOf(tx, ws) };
}

/** 반마다 묶인 자료 건수. 반을 지우면 시간표 칸·진도·성적이 함께 지워지고(cascade) 반편성·조치 기록은 반이 비므로, 하나라도 있으면 지우지 않고 숨긴다.
 *  students = 수강 중 · 휴회 학생(있으면 숨기기도 막음 — class_tt.ts 와 같은 셈), left = 그만둔 학생(반 기록으로 남김). */
async function classUsage(tx: Tx, courseId: number) {
  const sci = await splitOn(tx, courseId) ? tx` or x.sci_class_id = k.id` : tx``; // 과학 반이 이 반인 학생도(0060)
  return await tx`select k.id::int as id,
      (select count(*)::int from class.enrollments x where (x.class_id = k.id${sci}) and x.status <> 'left') as students,
      (select count(*)::int from class.enrollments x where (x.class_id = k.id${sci}) and x.status = 'left') as "left",
      (select count(*)::int from class.slot_cells x where x.class_id = k.id) as slots,
      (select count(*)::int from class.session_cells x where x.class_id = k.id) as sessions,
      (select count(*)::int from class.curriculum x where x.class_id = k.id) as curriculum,
      (select count(*)::int from class.records x where x.class_id = k.id) as records,
      (select count(*)::int from class.followups x where x.class_id = k.id) as followups
    from class.classes k where k.course_id = ${courseId} order by k.sort, k.id`;
}


/** 지우기: 쓰인 곳이 있으면 숨기기(active=false), 없으면 삭제. 확인과 삭제 사이에 다른 저장이 끼지 않게 그 줄을 잠근다(for update). */
async function removeOrHide(tx: Tx, kind: "subject" | "class", id: number): Promise<"hidden" | "deleted"> {
  let subjUsed = 0;
  if (kind === "subject") { const [x] = await tx`select course_id::int as c from class.subjects where id = ${id} for update`; subjUsed = x ? (await subjectUsage(tx, x.c, id))[0]?.n ?? 0 : 0; }
  else { await tx`select id from class.classes where id = ${id} for update`; await noActiveStudents(tx, id); }
  // 과목: 지우면 복습 점수 · 수업 계획서 · 회차별 만점이 함께 사라지므로(cascade) 그것도 '쓰임'. 반: 지우면 반 이동 · 다음 학기 자리 · 복습 점수 · 특이사항의 반 칸이 비므로 그것도 '쓰임'(지우기 훑기 12-23)
  const used = kind === "subject"
    ? subjUsed
    : (await classOther(tx, id)) + (await tx`select 1 from class.curriculum where class_id = ${id} union all select 1 from class.session_cells where class_id = ${id}
                union all select 1 from class.enrollments where class_id = ${id} union all select 1 from class.slot_cells where class_id = ${id}
                union all select 1 from class.records where class_id = ${id} union all select 1 from class.followups where class_id = ${id} limit 1`).length;
  if (used) {
    if (kind === "subject") await tx`update class.subjects set active = false where id = ${id}`;
    else await tx`update class.classes set active = false where id = ${id}`;
    return "hidden";
  }
  if (kind === "subject") await tx`delete from class.subjects where id = ${id}`;
  else await tx`delete from class.classes where id = ${id}`;
  return "deleted";
}

export default [
  defineAction({
    name: "classMeta", who: { area: ["class", "scores_weekly"], need: "viewer" },
    run: async ({ tx, ws, me }) => await meta(tx, ws, me.email),
  }),

  /** 왼쪽 '바로가기' 주소 칸 하나(작업공간에 하나, 수업 관리 권한): { link: chat · files, value, from }. 빈 글 = 그 줄을 없앰 */
  defineAction({
    name: "classLinkSave", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const link: unknown = body.link;
      if (!isLink(link)) return fail("구글 채팅 · 자료 공유 주소만 고칠 수 있습니다.");
      const r = await saveLink(tx, ws, link, body.value, "from" in body ? str(body.from, Infinity) : undefined);
      if (!r.conflict && !r.same) await log(tx, me.email, "실전특강 바로가기 주소 저장", { link, empty: !r.value }, ws, "class"); // 주소는 남기지 않는다
      return { ok: true, value: r.value, ...(r.conflict ? { conflict: true } : {}) };
    },
  }),

  /** 과정·학기·과목·반 하나를 만들거나 고치거나 지운다. kind 로 구분. */
  defineAction({
    name: "classSetup", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const kind = str(body.kind, 10);
      let id = numOpt(body.id, "항목");
      const remove = body.remove === true;
      const name = strIn(body.name, kind === "class" || kind === "subject" ? 30 : 60, "이름은"); // DB 칸 한도와 같게(과목 · 반 30자 — setupCell 도 같음)
      const sort = body.sort == null || body.sort === "" ? 0 : numMsg(body.sort, "순서가 올바르지 않습니다.", -1000000);
      if (sort > 1000000) fail("순서가 올바르지 않습니다."); // int 칸 넘침(500) 대신 400 — setupCell 과 같은 범위(검수 PR #90 중간-1)
      const active = body.active !== false;
      if (!remove && !name) fail("이름을 입력하세요.");
      // 바뀐 내역(0020): 고치기 전 사진(이 작업공간 것인지는 아래 각 갈래가 확인 — 아니면 fail 로 끝나 기록도 남지 않음)
      const sk = (["course", "term", "subject", "class"].includes(kind) ? kind : "course") as SetupKind;
      let was = id ? await setupSnap(tx, sk, id) : null;
      // 더하기의 답만 잃고 다시(항목 128): 같은 열쇠면 앞서 만든 것이 있다고 답하고, 이름 · 날짜를 고쳐 다시 보냈으면 앞서 만든 그 항목을 고친다(둘이 되지 않게). 그사이 누가 고쳤으면 409
      const rs = id || remove ? null : await resendOf(tx, ws, `classSetup.${sk}`, body.client_key, me.email, body.was_keys);
      const lastLog = async (ref: number) => !(await changeLogReady(tx)) ? 1 : Number((await tx`select max(id) as n from class.change_log where workspace_id = ${ws} and target = ${sk} and ref_id = ${ref}`)[0]?.n ?? 1);
      const sent = rs?.had ? await setupSnap(tx, sk, Number(rs.had)) : null;
      sentGone(rs, sent); // 지운 것을 되살리지 않음
      if (rs && sent && (sk === "course" || Number(sent.course_id) === Number(body.course_id))) {
        if (!rs.fix) return { ...(await meta(tx, ws, me.email)), again: true };
        sameAsSent(await lastLog(Number(rs.had)), rs);
        id = Number(rs.had); was = sent;
      }
      let home: { term: number; from: string | null; to: string | null } | null = null; // 고른 학기에 적은 반 담임
      let made = 0;
      try {
        if (kind === "course") {
          if (remove) fail("과정은 삭제하지 않습니다. 숨기기를 쓰세요.");
          const yr = yearIn(body.school_year), has = await yearReady(tx);
          // 수학 반과 과학 반을 따로 둔다(0060): 보낸 경우만 바꾼다. 끄기는 과학 반이 다른 학생이 없을 때만
          const sp = "split_sci" in body && await ready0060(tx) ? body.split_sci === true : null;
          if (id && sp === false) await noSciStudents(tx, await courseOf(tx, ws, id));
          if (id) await tx`update class.courses set name = ${name}, sort = ${sort}, active = ${active}${has && "school_year" in body ? tx`, school_year = ${yr}` : tx``}${sp != null ? tx`, split_sci = ${sp}` : tx``} where id = ${await courseOf(tx, ws, id)}`;
          else made = (await tx`insert into class.courses (workspace_id, name, sort${has ? tx`, school_year` : tx``}${sp ? tx`, split_sci` : tx``}) values (${ws}, ${name}, ${sort}${has ? tx`, ${yr}` : tx``}${sp ? tx`, true` : tx``}) returning id::int as id`)[0].id as number;
        } else if (kind === "term") {
          const cid = await courseOf(tx, ws, body.course_id);
          const s = body.starts_on ? ymdDate(body.starts_on) : null, e = body.ends_on ? ymdDate(body.ends_on) : null;
          if (!remove) datesIn(s, e);
          if (remove) {
            if (!id) fail("학기를 고르세요.");
            // 학기를 지우면 묶인 줄이 모두 함께 지워진다(cascade) → 하나라도 있으면 지우지 않고 무엇이 몇 개인지 말한다(지우기 훑기 12-23)
            const [u] = await termUsage(tx, cid, id);
            if (u && u.n > 0) fail(`이 학기에 묶인 자료가 있어 삭제할 수 없습니다: ${u.text}. 자료를 남기려면 학기를 그대로 두세요.`);
            if (u) await purgeTerm(tx, ws, me.email, { id: u.id, course_id: cid }); // u = 이 과정의 학기일 때만
            const [gone] = await tx`delete from class.terms where id = ${id} and course_id = ${cid} returning id`;
            if (gone) await logChanges(tx, ws, me.email, [{ course_id: cid, target: "term", kind: "delete", ref_id: id, before: was, after: null, label: String(was?.name ?? "") }]);
          } else if (id) await tx`update class.terms set name = ${name}, starts_on = ${s}, ends_on = ${e}, sort = ${sort} where id = ${id} and course_id = ${cid}`;
          else made = (await tx`insert into class.terms (course_id, name, starts_on, ends_on, sort) values (${cid}, ${name}, ${s}, ${e}, ${sort}) returning id::int as id`)[0].id as number;
        } else if (kind === "subject" || kind === "class") {
          const cid = await courseOf(tx, ws, body.course_id);
          const own = kind === "subject"
            ? await tx`select 1 from class.subjects where id = ${id} and course_id = ${cid}`
            : await tx`select 1 from class.classes where id = ${id} and course_id = ${cid}`;
          if ((id || remove) && !own.length) fail("없는 항목입니다.", 404, "not_found");
          if (remove) {
            const r = await removeOrHide(tx, kind, id!);
            await log(tx, me.email, kind === "subject" ? "과목 지움" : "반 지움", { id, result: r }, ws, "class");
            await logChanges(tx, ws, me.email, [r === "deleted"
              ? { course_id: cid, target: kind, kind: "delete", ref_id: id, before: was, after: null, label: String(was?.name ?? "") }
              : { course_id: cid, target: kind, kind: "edit", field: "active", ref_id: id, before: was?.active ?? true, after: false, label: String(was?.name ?? "") }]);
            return { ...(await meta(tx, ws, me.email)), result: r };
          }
          if (kind === "subject") {
            const cat = str(body.category, 4);
            if (!CATS.includes(cat)) fail("과목 구분은 수학·과학·기타 중 하나입니다.");
            const emoji = strIn(body.emoji, 4, "과목 앞 그림 글자는");
            if (id) await tx`update class.subjects set name = ${name}, category = ${cat}, emoji = ${emoji}, sort = ${sort}, active = ${active} where id = ${id}`;
            else made = (await tx`insert into class.subjects (course_id, name, category, emoji, sort) values (${cid}, ${name}, ${cat}, ${emoji}, ${sort}) returning id::int as id`)[0].id as number;
          } else {
            // 담임(집중관리 반별): 보낸 경우만 바꾼다. 같은 작업공간 강사만.
            const hr = "homeroom_staff_id" in body ? (await refsOf(tx, ws, cid, { staff_id: body.homeroom_staff_id })).staff_id : undefined;
            // 약어: 보낸 경우만 바꾼다(10자). 이름·약어가 바뀌면 바꾸기 전·뒤를 감사 기록에 남긴다.
            const short = "short" in body ? strIn(body.short, 10, "짧은 이름은") : undefined;
            // 정원(반편성의 n/정원 · 새학기 반 나누기 넘침 경고, 비면 없음)·합친 석차 묶음(같은 글의 반끼리 한 석차, 비면 반 혼자): 보낸 경우만 바꾼다
            const cap = "cap" in body ? numOpt(body.cap, "정원") : undefined;
            if (cap != null && cap > 200) fail("정원은 1~200 명입니다.");
            const grp = "rank_grp" in body ? strIn(body.rank_grp, 20, "같이 석차 낼 반 이름은") : undefined;
            let cls = id;
            if (id) {
              const [old] = await tx`select name, short, active from class.classes where id = ${id} for update`;
              if (old.active && !active) await noActiveStudents(tx, id);
              await tx`update class.classes set name = ${name}, sort = ${sort}, active = ${active} where id = ${id}`;
              if (short !== undefined) await tx`update class.classes set short = ${short} where id = ${id}`;
              const now = { name, short: short ?? old.short };
              if (old.name !== now.name || old.short !== now.short) {
                await log(tx, me.email, "반 이름 바꿈", { id, course_id: cid, from: { name: old.name, short: old.short }, to: now }, ws, "class");
              }
            } else {
              cls = made = (await tx`insert into class.classes (course_id, name, short, sort) values (${cid}, ${name}, ${short ?? ""}, ${sort}) returning id::int as id`)[0].id as number;
            }
            // 반 담임: 학기를 보내면 그 학기에만(0057), 보내지 않으면(옛 화면 · 학기가 없는 과정) 과정의 반 담임
            const ht = hr !== undefined ? await homeTermOf(tx, await pickedTerm(tx, cid, body.term_id)) : null;
            if (hr !== undefined && ht != null) {
              await tx`select 1 from class.classes where id = ${cls} for update`;
              home = { term: ht, from: await classHome(tx, ht, cls!), to: hr as string | null };
              if (home.from !== home.to) await putClassHome(tx, ht, cls!, home.to, me.email);
            } else if (hr !== undefined) await tx`update class.classes set homeroom_staff_id = ${hr} where id = ${cls}`;
            if (cap !== undefined) await tx`update class.classes set cap = ${cap} where id = ${cls}`;
            if (grp !== undefined) await tx`update class.classes set rank_grp = ${grp} where id = ${cls}`;
          }
        } else fail("알 수 없는 설정입니다.");
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail("같은 이름이 이미 있습니다.");
        throw e;
      }
      await log(tx, me.email, "수업 설정", { kind, id, name, remove }, ws, "class");
      if (!remove && (id || made)) {
        const ref = (id || made) as number, now = await setupSnap(tx, sk, ref);
        const course = Number(now?.course_id ?? ref);
        await logChanges(tx, ws, me.email, id && was && now
          ? diffs({ course_id: course, target: sk, kind: "edit", ref_id: ref, label: String(was.name ?? "") }, { split_sci: false, ...was }, { split_sci: false, ...now }, SETUP_FIELDS[sk])
          : [{ course_id: course, target: sk, kind: "add", field: "", ref_id: ref, before: null, after: now, label: String(now?.name ?? "") } as Change]);
        if (home && home.from !== home.to) await logChanges(tx, ws, me.email, [await homeChange(tx, course, ref, String(now?.name ?? ""), home)]);
        await rs?.keep(ref, await lastLog(ref));
      }
      return await meta(tx, ws, me.email);
    },
  }),

  /** 반마다 묶인 자료 건수(학생·시간표·진도·성적·조치). 설정 화면에서 지우기 전에 보여 준다. */
  defineAction({
    name: "classUsage", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      // terms · subjects = 지우기 전에 묶인 것 수(화면 확인 창), 반 줄의 other = 지우면 반 칸이 비는 기록 수
      const usage = await Promise.all((await classUsage(tx, cid)).map(async (r) => ({ ...r, other: await classOther(tx, r.id as number) })));
      return { ok: true, usage, terms: await termUsage(tx, cid), subjects: await subjectUsage(tx, cid), areas: await termAreas(tx, cid) };
    },
  }),

  /** 반 순서 바꾸기: ids 에 적힌 차례대로 sort = 1, 2, 3 … 이 과정의 반 전부를 보내야 한다. */
  defineAction({
    name: "classOrder", who: { area: "class", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const cid = await courseOf(tx, ws, body.course_id);
      const ids = Array.isArray(body.ids) ? body.ids.map((x) => numIn(x, "반")) : [], from = Array.isArray(body.from) ? body.from.map(Number).join() : null; // from = 화면이 보던 순서
      const rs = await resendOf(tx, ws, "classOrder", body.client_key, me.email, body.was_keys);
      // 반 줄을 id 순서로 먼저 잠근다: 두 창이 서로 반대 순서로 보내도 교착(40P01 → 500) 없이 차례로.
      // for no key update: 순서(sort)만 바꾸므로 열쇠를 바꾸지 않는 잠금이면 충분하다. for update 는 칸·성적 줄을 넣을 때의
      // 외래 키 잠금(KEY SHARE)과도 부딪혀, 칸을 반 번호 거꾸로 넣는 회차 저장(sessionSave)과 교착이 났다(검수 PR #96 높음-1).
      const have = (await tx`select id::int as id from class.classes where course_id = ${cid} order by id for no key update`).map((r) => r.id as number);
      if (!ids.length || new Set(ids).size !== ids.length) fail("이 과정의 반 전부를 한 번씩 보내야 합니다.");
      // 화면을 연 뒤에 다른 분이 반을 더하거나 지운 것 — 화면이 목록을 다시 받는다(409)
      if (ids.length !== have.length || !ids.every((x) => have.includes(x))) fail("그사이 반이 늘거나 줄어 순서를 바꾸지 않았습니다. 반 목록을 확인한 뒤 다시 눌러 주세요.", 409, "conflict");
      const old = (await tx`select id::int as id from class.classes where course_id = ${cid} order by sort, id`).map((r) => r.id as number);
      const same = seenOrMine(rs, old.join(), ids.join(), from, "그사이 반 순서가 바뀌어 저장하지 않았습니다. 지금 순서를 확인한 뒤 다시 눌러 주세요.");
      for (const [i, x] of ids.entries()) await tx`update class.classes set sort = ${i + 1} where id = ${x}`;
      await rs.keep(ids.join());
      if (!same) await logChanges(tx, ws, me.email, [{ course_id: cid, target: "class", kind: "order", field: "sort", before: old, after: ids }]);
      await log(tx, me.email, "반 순서 바꿈", { course_id: cid, ids }, ws, "class");
      return { ...(await meta(tx, ws, me.email)), ...(same ? { again: true } : {}) };
    },
  }),

  ...logActions, // 바뀐 내역 읽기·되돌리기(서버 바탕 5): classLog · classUndo — handler.ts 를 고치지 않으려고 여기서 같이 내보낸다
];
