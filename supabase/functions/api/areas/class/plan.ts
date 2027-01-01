// 수업: 진도(주차 × 과목 × 반)와 업무 일정
import { log } from "../../lib/audit.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { defineAction } from "../../lib/registry.ts";
import { refsOf, sameVer, termOf, ymdDate } from "../../lib/scope.ts"; import { seenVer } from "../../lib/seen.ts"; import { seenOrMine, sentGone, verOrMine } from "../../lib/class_mine.ts";
import { fail, numIn, numMsg, str, strIn } from "../../lib/util.ts";
/** 고칠 줄 번호(없으면 새 줄): 빈 값·0 은 새 줄(옛 화면 그대로), 그 밖은 1 이상 정수만(검수 PR #90 중간-1) */
const rowId = (v: unknown, what: string) => (v == null || v === "" || v === 0 ? null : numIn(v, what));
import type { Tx } from "../../lib/db.ts";
import type { Me } from "../../lib/auth.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { type Change, logChanges, mustOwn, same, teacherScope } from "../../lib/class_change.ts";
import { fillWeekIdTerm, renameWeek, termData } from "./timetable.ts";
import { followWeek, sessionLabel, sessionRow } from "../../lib/class_tt.ts";
import { weekNoFor } from "../../lib/week_no.ts";

/** 주차 추가의 답만 잃은 뒤 다시: 같은 열쇠면 앞서 만든 주차가 그대로 있는가(again). 이름을 고쳐 다시 보냈으면(fix) 앞서 만든 주차를 지우고 새로 만들게 한다 —
 *  이름의 숫자가 차례를 정하므로 이름만 바꾸면 엉뚱한 자리에 남는다. 그사이 누가 이름을 바꿨거나 진도를 적었으면 지우지 않고 409 */
async function sentWeek(tx: Tx, ws: string, me: Me, t: { id: number; course_id: number }, rs: Awaited<ReturnType<typeof resendOf>>): Promise<boolean> {
  if (rs.had === "0") return !rs.fix; // 같은 이름이 이미 있어 만든 것 없이 끝났던 저장
  const [w] = rs.had ? await tx`select id::int as id, category, no, label from class.weeks where id = ${Number(rs.had)} and term_id = ${t.id} for update` : [];
  if (!w && rs.had) sentGone(rs, (await tx`select 1 from class.weeks where id = ${Number(rs.had)}`).length); // 다른 학기의 것이면 전처럼 새로 만든다
  if (!w || !rs.fix) return !!w;
  const [last] = await tx`select kind, email from class.change_log where term_id = ${t.id} and target = 'week' and ref_id = ${w.id} order by id desc limit 1`;
  const used = (await tx`select 1 from class.curriculum where week_id = ${w.id} and content <> '' limit 1`).length > 0;
  if (used || last?.kind !== "add" || last.email !== me.email) fail("앞서 보낸 주차가 이미 들어갔고, 그 뒤에 다른 곳에서 바뀌었습니다. 창을 닫고 목록에서 확인한 뒤 고쳐 주세요.", 409, "conflict");
  await tx`delete from class.weeks where id = ${w.id}`;
  await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "delete", ref_id: w.id, before: { category: w.category, no: w.no, label: w.label }, after: null, label: String(w.label) }]);
  return false;
}

/** currSave 의 본체(되돌리기 areas/class/log.ts 도 같은 길 — kind "undo"). access = 수업 영역 권한 */
export async function currWrite(tx: Tx, ws: string, me: Me, access: AreaAccess | null, body: Record<string, unknown>, kind: "edit" | "undo" = "edit") {
  const [w] = await tx`select w.id::int as id, w.term_id::int as term_id, w.label from class.weeks w where w.id = ${numIn(body.week_id, "주차")}`;
  if (!w) fail("없는 주차입니다.", 404, "not_found");
  const t = await termOf(tx, ws, w.term_id);
  const r = await refsOf(tx, ws, t.course_id, body);
  if (r.class_id == null || r.subject_id == null) fail("반과 과목이 필요합니다.");
  // 같은 칸 저장은 차례로(칸 줄이 아직 없을 때도). 지금 값 = 비교·바뀐 내역의 이전 값
  await tx`select pg_advisory_xact_lock(hashtext(${`class-curr|${w.id}|${r.subject_id}|${r.class_id}`}))`;
  const [cur] = await tx`select content, important, ver from class.curriculum where week_id = ${w.id} and subject_id = ${r.subject_id} and class_id = ${r.class_id}`;
  const was = { content: cur ? String(cur.content) : "", important: cur ? cur.important === true : false };
  const cellMode = "field" in body;
  const sc = await teacherScope(tx, ws, me, access, { term_id: t.id }); // 담당 강사는 맡은 반 · 과목 칸만(두 길 모두)
  if (sc) mustOwn(sc.cells.has(`${r.class_id}:${r.subject_id}`));
  let content: string, important: boolean, f = "";
  if (cellMode) {
    f = String(body.field ?? "");
    if (f !== "content" && f !== "important") fail("진도·중요 칸만 고칠 수 있습니다.");
    const val = f === "content" ? strIn(body.value, 1000, "진도는", was.content) : body.value === true ? true : body.value === false ? false : fail("중요 표시는 참·거짓입니다.");
    const now = was[f as "content" | "important"];
    if (same(now, val)) return { ok: true, ver: (cur?.ver as number | undefined) ?? 0, value: now };
    if ("from" in body && !same(now, body.from)) return { ok: true, conflict: true, value: now, ver: (cur?.ver as number | undefined) ?? 0 };
    content = f === "content" ? val as string : was.content;
    important = f === "important" ? val as boolean : was.important;
  } else {
    content = strIn(body.content, 1000, "진도는", was.content);
    important = body.important === true;
  }
  let ver: number;
  if (cur) {
    if (!cellMode) sameVer(cur.ver, body.ver);
    const [x] = await tx`update class.curriculum set content = ${content}, important = ${important}, ver = ver + 1, updated_at = now(), updated_by = ${me.email}
                         where week_id = ${w.id} and subject_id = ${r.subject_id} and class_id = ${r.class_id} returning ver`;
    ver = x.ver as number;
  } else {
    if (!cellMode && Number(body.ver ?? 0) !== 0) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
    await tx`insert into class.curriculum (week_id, subject_id, class_id, content, important, updated_by)
             values (${w.id}, ${r.subject_id}, ${r.class_id}, ${content}, ${important}, ${me.email})`;
    ver = 1;
  }
  await log(tx, me.email, "진도 저장", { term_id: t.id, week_id: w.id, subject_id: r.subject_id, class_id: r.class_id }, ws, "class");
  // 바뀐 내역(0020): 바뀐 칸마다(진도·중요). 칸 줄을 처음 만들었으면 row_new — 되돌려 빈 칸이 되면 줄을 지워 저장 전과 같게
  const [nm] = await tx`select (select name from class.classes where id = ${r.class_id}) as cls, (select name from class.subjects where id = ${r.subject_id}) as sub`;
  const base = { course_id: t.course_id, term_id: t.id, target: "curr" as const, kind, ref_id: w.id, subject_id: r.subject_id, class_id: r.class_id,
    row_new: !cur, label: `${w.label} ${nm?.cls ?? ""} ${nm?.sub ?? ""}`.trim() };
  const list: Change[] = (["content", "important"] as const).filter((k) => !same(was[k], k === "content" ? content : important))
    .map((k) => ({ ...base, field: k, before: was[k], after: k === "content" ? content : important }));
  // 빈 칸 줄을 처음 만든 저장(이전·이후가 같은 빈 값)은 남기지 않는다 — 바뀐 것이 없으면 바뀐 내역도 없다(검수 낮음-2)
  await logChanges(tx, ws, me.email, list);
  return cellMode ? { ok: true, ver, value: f === "content" ? content : important } : { ok: true, ver };
}

const EV_STALE = "그사이 다른 분이 이 일정을 고쳐 삭제하지 않았습니다. 바뀐 내용을 확인한 뒤 다시 삭제해 주세요.";
const WEEK_STALE = "그사이 다른 분이 이 주차의 이름이나 진도를 고쳐 삭제하지 않았습니다. 바뀐 내용을 확인한 뒤 다시 삭제해 주세요.";

export default [
  /** 주차 추가·이름 바꾸기·삭제(삭제하면 그 주 진도도 지움) */
  defineAction({
    name: "weekSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const cat = str(body.category, 4);
      if (!["수학", "과학"].includes(cat)) fail("수학·과학 중 하나를 고르세요.");
      if (body.remove === true) {
        // 함께 지워지는 그 주 진도 글을 바뀐 내역의 before 에 남긴다(지우기 훑기 12-23 — 전에는 주차 이름만 남아 글을 되찾을 길이 없었다)
        //   주차 줄을 먼저 잠근다: 진도 글 넣기가 이 줄을 기다리므로, 견주기와 지우기 사이에 들어온 글이 함께 지워지지 않는다
        const [w] = await tx`select label from class.weeks where id = ${numIn(body.id, "주차")} and term_id = ${t.id} for update`;
        if (!w) fail("없는 주차입니다.", 404, "not_found");
        const gone = await tx`select c.name as cls, s.name as subj, k.content, k.class_id::int as class_id, k.subject_id::int as subject_id, k.ver::int as ver from class.curriculum k join class.classes c on c.id = k.class_id join class.subjects s on s.id = k.subject_id
          where k.week_id = ${numIn(body.id, "주차")} and k.content <> '' order by s.sort, c.sort for update of k`;
        // 화면이 본 이름(from) · 글(seen = '반:과목:판')과 다르면 지우지 않는다(셋째 길 걷기 01-02 — 못 본 다른 분의 글이 말없이 함께 지워짐). 보내지 않는 옛 화면은 전처럼
        if ((typeof body.from === "string" && body.from !== w.label) || (Array.isArray(body.seen) && body.seen.map(String).sort().join() !== gone.map((g) => `${g.class_id}:${g.subject_id}:${g.ver}`).sort().join())) fail(WEEK_STALE, 409, "conflict");
        const [r] = await tx`delete from class.weeks where id = ${numIn(body.id, "주차")} and term_id = ${t.id} returning id::int as id, category, no, label`;
        if (!r) fail("없는 주차입니다.", 404, "not_found");
        // 바뀐 내역: 주차 삭제(그 주 진도 칸도 함께 지워짐) — 이 줄이 그 주 진도 칸 기록의 되돌리기를 막는다(not_latest)
        await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "delete", ref_id: r.id, before: { category: r.category, no: r.no, label: r.label, ...(gone.length ? { note: gone.map((g) => `${g.subj} ${g.cls}: ${g.content}`).join(" / ").slice(0, 2000) } : {}) }, after: null, label: String(r.label) }]);
        await log(tx, me.email, "진도 주차 삭제", { term_id: t.id, category: cat, no: r.no }, ws, "class");
        return await termData(tx, t.id);
      }
      const wid = rowId(body.id, "주차");
      const label = strIn(body.label, 30, "주차 이름은");
      let renamed = 0; // 주차 이름을 따라 같이 바뀐 회차 수
      try {
        if (wid != null) {
          // 이름 바꾸기: 화면이 보던 이름(from)이 지금 이름과 다르면 덮지 않는다. 열쇠에는 '='를 붙여 남긴다(빈 이름도 남게)
          const rs = await resendOf(tx, ws, "weekName", body.client_key, me.email, body.was_keys);
          // 학기 주차(수학 줄)의 이름을 고치면 그 이름의 회차도 같이 바꾼다 — 회차는 이름으로 주차에 붙어, 주차만 바꾸면 그 주 점수가 주간 기록에서 안 보였다.
          //   잠그는 차례는 회차 저장(sessionSave)과 같게: 회차(번호 차례) → 주차 열쇠 → 주차 줄
          const [p] = await tx`select label, category from class.weeks where id = ${wid} and term_id = ${t.id}`;
          if (!p) fail("없는 주차입니다.", 404, "not_found");
          const old = String(p.label), term = p.category === "수학" && !!old.trim() && old !== label;
          const ss = term ? await tx`select id::int as id from class.sessions where term_id = ${t.id} and week_label = ${old} order by id for update` : [];
          await tx`select pg_advisory_xact_lock(hashtext(${`class-week|${t.id}|${p.category}`}))`;
          const [o] = await tx`select label from class.weeks where id = ${wid} and term_id = ${t.id} for update`;
          if (o && o.label !== old) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
          const same = seenOrMine(rs, `=${old}`, `=${label}`, typeof body.from === "string" ? `=${body.from.trim()}` : null, `그사이 주차 이름이 바뀌어 저장하지 않았습니다(지금 이름: ${old || "비어 있음"}). 그래도 바꾸려면 [저장]을 한 번 더 누르세요.`);
          await rs.keep(`=${label}`);
          if (same) return { ...(await termData(tx, t.id)), renamed, again: true };
          // 회차가 붙어 있는 것은 같은 이름 가운데 첫 줄(fillWeekId) — 같은 이름의 뒤 줄을 고칠 때는 회차를 옮기지 않는다
          const mine = ss.length > 0 && !(await tx`select 1 from class.weeks where term_id = ${t.id} and category = '수학' and label = ${old} and id < ${wid} limit 1`).length;
          if (mine) {
            if (!label) fail("수업 회차가 있는 주차는 이름을 비울 수 없습니다.");
            if ((await tx`select 1 from class.weeks where term_id = ${t.id} and category = '수학' and label = ${label} limit 1`).length) fail(`'${label}' 주차가 이미 있습니다. 다른 이름을 쓰세요.`);
          }
          const [r] = await tx`update class.weeks set label = ${label} where id = ${wid} and term_id = ${t.id} returning id::int as id`;
          if (!r) fail("없는 주차입니다.", 404, "not_found");
          if (mine) {
            const ids = ss.map((s) => s.id as number);
            await tx`update class.sessions set week_label = ${label}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = any(${ids}::bigint[])`;
            await followWeek(tx, t.id, old.trim(), label.trim(), ids); // 만든 리포트의 시작 주 · 끝 주도 새 이름으로
            const list: Change[] = [];
            for (const s of ids) list.push({ course_id: t.course_id, term_id: t.id, target: "session", kind: "edit", session_id: s, field: "week_label", before: old, after: label, label: sessionLabel(await sessionRow(tx, s)) });
            await logChanges(tx, ws, me.email, list);
            await renameWeek(tx, ws, me.email, t, old, label, ["과학"]); // 시간표가 같은 이름으로 함께 만든 과학 주차
            renamed = ids.length;
          }
          if (o && o.label !== label) await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "edit", field: "label", ref_id: r.id, before: o.label, after: label, label: String(o.label) }]);
        } else {
          const rs = await resendOf(tx, ws, "weekSave", body.client_key, me.email, body.was_keys); // 다시 보내기(항목 128): 이름을 비우면 다음 번호가 붙어, 답만 잃고 다시 누르면 주차가 둘 생기던 것
          // 진도 주차 더하기(plan_grid.ts weekAdd) · 시간표 저장이 같은 이름의 진도 주차를 같이 만드는 것(timetable.ts ensureWeek)과 같은 잠금 — 다음 번호를 두 저장이 같이 잡지 않게
          await tx`select pg_advisory_xact_lock(hashtext(${`class-week|${t.id}|${cat}`}))`;
          if (await sentWeek(tx, ws, me, t, rs)) return { ...(await termData(tx, t.id)), renamed, again: true };
          const [m] = await tx`select coalesce(max(no), 0) + 1 as n from class.weeks where term_id = ${t.id} and category = ${cat}`;
          const given = !(body.no == null || body.no === "" || body.no === 0);
          // 번호를 주지 않고 이름을 주면 이름의 숫자 차례 자리(week_no.ts — 같은 이름이 이미 있으면 자리를 만들지 않음). 이름도 없으면 지금처럼 맨 뒤
          const byName = !given && !!label && !(await tx`select 1 from class.weeks where term_id = ${t.id} and category = ${cat} and label = ${label} limit 1`).length;
          const no = given ? numMsg(body.no, "주차 번호가 올바르지 않습니다.", 0) : byName ? await weekNoFor(tx, t.id, cat, label) ?? fail("주차는 200개까지입니다.") : Number(m.n);
          if (!Number.isInteger(no) || no < 0 || no > 200) fail("주차 번호가 올바르지 않습니다.");
          // 같은 줄에 같은 이름 주차가 이미 있으면(시간표 저장이 같이 만든 주차 등) 또 만들지 않는다 — 없는 것만 더함(총괄 결정 12-21). 그대로 성공
          const nm = label || no + "주차";
          if (!(await tx`select 1 from class.weeks where term_id = ${t.id} and category = ${cat} and label = ${nm} limit 1`).length) {
            const [x] = await tx`insert into class.weeks (term_id, category, no, label) values (${t.id}, ${cat}, ${no}, ${nm}) returning id::int as id, label`;
            await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "week", kind: "add", field: "", ref_id: x.id, before: null, after: { category: cat, no, label: x.label }, label: String(x.label) }]);
            await rs.keep(x.id as number);
          } else await rs.keep(0);
        }
      } catch (e) {
        if ((e as { code?: string }).code === "23505") fail("같은 주차가 이미 있습니다.");
        throw e;
      }
      if (cat === "수학") await fillWeekIdTerm(tx, t.id); // 학기 주차 = 수학 줄(짜임 8-2): 같은 이름 수업을 이 주차에 붙인다
      await log(tx, me.email, "진도 주차 저장", { term_id: t.id, category: cat, label, ...(renamed ? { renamed } : {}) }, ws, "class");
      return { ...(await termData(tx, t.id)), renamed };
    },
  }),

  /** 진도 칸 하나 저장(칸을 벗어나면 자동 저장). 두 가지 길:
   *   (옛 화면) content·important + ver(새 칸은 0) — 그대로(응답 { ok, ver }, 409 conflict).
   *   (새 화면, 서버 바탕 5) field(content·important) + value + from — 그 칸만 비교. 응답 { ok, ver, value } · 그사이 바뀜 → 200 { ok, conflict: true, value, ver }.
   *   담당 강사(편집까지 + 강사 연결 + 맡은 칸)는 두 길 모두 맡은 반·과목 칸만(403 not_mine). */
  defineAction({
    name: "currSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me, access }) => await currWrite(tx, ws, me, access, body),
  }),

  /** 업무 일정 한 줄 저장·삭제(상태 진행 중/완료 포함) */
  defineAction({
    name: "eventSave", who: { area: "class", need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      if (body.remove === true) {
        const [r] = await tx`select id, ver from calendar.events where id = ${numIn(body.id, "일정")} and term_id = ${t.id} for update`;
        if (!r) fail("없는 일정입니다.", 404, "not_found");
        seenVer(r.ver, body.ver, EV_STALE); // 화면이 본 뒤 다른 분이 고쳤으면 지우지 않는다(보내지 않는 옛 화면은 전처럼)
        await tx`delete from calendar.events where id = ${r.id}`;
        await log(tx, me.email, "업무 일정 삭제", { term_id: t.id, id: r.id }, ws, "class");
        return await termData(tx, t.id);
      }
      const eid = rowId(body.id, "일정");
      const v = {
        on_date: ymdDate(body.on_date), title: strIn(body.title, 500, "일정 제목은"), status: body.status === "done" ? "done" : "todo",
        note: strIn(body.note, 500, "일정 메모는"), important: body.important === true, updated_by: me.email,
      };
      if (eid != null) {
        const [e] = await tx`select ver, updated_by, on_date::text as on_date, title, note, important from calendar.events where id = ${eid} and term_id = ${t.id} for update`; // 같은 ver 두 창 동시 저장: 잠금 없으면 둘 다 통과해 앞 것이 덮임
        if (!e) fail("없는 일정입니다.", 404, "not_found");
        const ver = verOrMine(e, body, me.email, ["on_date", "title", "note", "important"]);
        await tx`update calendar.events set ${tx(v)}, ver = ${ver}, updated_at = now() where id = ${eid}`;
      } else {
        const rs = await resendOf(tx, ws, "eventSave", body.client_key, me.email, body.was_keys); // 다시 보내기(항목 128): 같은 열쇠면 일정을 또 만들지 않는다. 답을 못 받고 값을 고쳐 보냈으면 앞서 들어간 줄을 고친다
        const [old] = rs.had ? await tx`select ver from calendar.events where id = ${Number(rs.had)} and term_id = ${t.id} for update` : [];
        if (old && !rs.fix) return { ...(await termData(tx, t.id)), again: true };
        if (old) sameAsSent(old.ver, rs);
        else if (rs.had) sentGone(rs, (await tx`select 1 from calendar.events where id = ${Number(rs.had)}`).length);
        const [e] = old ? await tx`update calendar.events set ${tx(v)}, ver = ver + 1, updated_at = now() where id = ${Number(rs.had)} returning id::int as id, ver` : await tx`insert into calendar.events ${tx({ ...v, workspace_id: ws, course_id: t.course_id, term_id: t.id, created_by: me.email })} returning id::int as id, ver`;
        await rs.keep(e.id as number, e.ver as number);
      }
      await log(tx, me.email, "업무 일정 저장", { term_id: t.id, on_date: v.on_date }, ws, "class");
      return await termData(tx, t.id);
    },
  }),
];
