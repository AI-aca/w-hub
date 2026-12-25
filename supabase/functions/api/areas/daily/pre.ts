// 일일보고서 › 가등록(등록 대기): 등록으로 바꾸기 · 오지 않음 · 오지 않음 되돌리기 (입력 이상).
// 등록으로 바꾸기 = 고른 날짜에 '신규' 줄을 만들어 이름·학교·학년·학급·유형을 옮기고 새 줄이 가등록 줄을 가리킨다(pre_id). 한 거래.
//   가등록 줄을 잠그고(for update) 이미 이어졌는지 본다 — 두 분이 같은 순간에 바꿔도 등록 줄은 하나(뒤 분은 409).
//   새 줄이 들어갈 날의 달이 마감이거나, 그 날보다 뒤에 마감한 달이 있거나(학생수가 바뀌므로), 앞날이면 거절. 가등록 줄 자체는 바꾸지 않는다(가등록 수는 가등록한 날에 그대로 셈).
// 오지 않음(pre_closed) = 등록 대기 목록에서 빼기(줄은 그대로, 가등록 수에도 그대로). 숫자·표를 바꾸지 않으므로 달 마감과 상관없이 된다
//   (총괄 결정 12-15 확인 검수 중간 1: 옛 자료를 옮긴 달이 모두 마감이어도 운영실이 가등록을 정리할 수 있게).
// 등록 줄을 지우면 잇기가 풀려 다시 등록 대기로 돌아온다(entries.ts).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, numIn } from "../../lib/util.ts";
import { AREA, chainOpen, changeLog, dayIn, entryLock, entryOne, notFuture, openFor, type Row } from "../../lib/daily_data.ts";

async function preDay(tx: Tx, ws: string, id: number): Promise<string> {
  const [r] = await tx`select day::text as day from daily.entries where id = ${id} and workspace_id = ${ws}`;
  if (!r) fail("없는 가등록 줄입니다. 다시 불러온 뒤 다시 하세요.", 404, "not_found");
  return r.day;
}
const linked = async (tx: Tx, id: number) => (await tx`select id::int as id, day::text as day from daily.entries where pre_id = ${id} and deleted_at is null limit 1`)[0] ?? null;
function mustPre(r: Row): void {
  if (r.kind !== "pre") fail("가등록 줄이 아닙니다.", 400);
  if (r.deleted) fail("삭제한 가등록 줄입니다. 되살린 뒤 하세요.", 409, "deleted");
}

/** 오지 않음 / 되돌리기 공통 */
async function setClosed(tx: Tx, ws: string, email: string, body: Record<string, unknown>, to: boolean) {
  const id = numIn(body.id, "가등록 줄 번호");
  const day = await preDay(tx, ws, id);
  const r = await entryLock(tx, ws, id);
  if (r.day !== day || Number(body.ver) !== r.ver) return { ok: true, conflict: true, row: await entryOne(tx, ws, id) };
  mustPre(r);
  const l = await linked(tx, id);
  if (l) fail(`이미 등록으로 바꾼 가등록입니다(등록 ${l.day}).`, 409, "linked");
  if (r.pre_closed === to) return { ok: true, row: await entryOne(tx, ws, id), same: true };
  await tx`update daily.entries set pre_closed = ${to}, ver = ver + 1, updated_at = now(), updated_by = ${email} where id = ${id}`;
  await changeLog(tx, ws, email, "entry", id, day, "pre_closed", to ? "edit" : "undo", !to, to);
  await log(tx, email, to ? "일일보고서 가등록 오지 않음" : "일일보고서 가등록 되돌리기", { id }, ws, AREA);
  return { ok: true, row: await entryOne(tx, ws, id) };
}

export default [
  /** 등록으로 바꾸기: { id(가등록 줄), ver, day(등록한 날) } → { ok, row(새 등록 줄), pre(가등록 줄) } · 그사이 가등록 줄이 바뀜 { ok, conflict: true, pre } */
  defineAction({
    name: "dailyPreConvert", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => {
      const id = numIn(body.id, "가등록 줄 번호");
      const day = dayIn(body.day, "등록한 날");
      notFuture(day, "등록한 날");
      await preDay(tx, ws, id);
      await openFor(tx, ws, day);
      await chainOpen(tx, ws, day); // 신규 줄이 생겨 그 뒤 학생수가 바뀐다
      const r = await entryLock(tx, ws, id);
      if (Number(body.ver) !== r.ver) return { ok: true, conflict: true, pre: await entryOne(tx, ws, id) };
      mustPre(r);
      const l = await linked(tx, id);
      if (l) fail(`이미 등록으로 바꾼 가등록입니다(등록 ${l.day}).`, 409, "linked");
      if (r.pre_closed) fail("'오지 않음'으로 둔 가등록입니다. 되돌린 뒤 바꾸세요.", 409, "pre_closed");
      if (day < r.day) fail(`등록한 날(${day})이 가등록한 날(${r.day})보다 앞입니다.`);
      const [n] = await tx`insert into daily.entries (workspace_id, day, kind, sub, course, student_name, school_name, grade, class_name, pre_id, sort, created_by, updated_by)
                           values (${ws}, ${day}, 'in', 'new', ${r.course}, ${r.student_name}, ${r.school_name}, ${r.grade}, ${r.class_name}, ${id},
                                   (select coalesce(max(sort), 0) + 1 from daily.entries where workspace_id = ${ws} and day = ${day}), ${me.email}, ${me.email})
                           returning id::int as id`;
      await changeLog(tx, ws, me.email, "entry", n.id, day, "", "add", null, {
        day, type: "new", course: r.course, student_name: r.student_name, school_name: r.school_name, grade: r.grade, class_name: r.class_name, pre_id: id, pre_day: r.day,
      });
      await log(tx, me.email, "일일보고서 가등록 → 등록", { id: n.id, pre_id: id }, ws, AREA);
      return { ok: true, row: await entryOne(tx, ws, n.id), pre: await entryOne(tx, ws, id) };
    },
  }),

  /** 오지 않음(등록 대기에서 빼기): { id, ver } */
  defineAction({
    name: "dailyPreClose", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => await setClosed(tx, ws, me.email, body, true),
  }),

  /** 오지 않음 되돌리기(다시 등록 대기로): { id, ver } */
  defineAction({
    name: "dailyPreReopen", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, body, me }) => await setClosed(tx, ws, me.email, body, false),
  }),
];
