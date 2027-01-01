// 입시 › 외고·국제고(작업공간 B) 공통과제 — 설정(학년도별 과제 묶음)·학생 답 보기·학생 링크로 답 쓰기. 7단계 PR 7-A-2(54번 E-6).
//   원본: 설정의 common_assignments(학년도별 과제 묶음 JSON) + common_assignments_answers(학생 한 줄에 답 묶음). W-HUB 는 과제 한 줄·답 한 줄(0023).
//   권한: 설정 = 관리, 답 보기 = 열람 이상, 답 쓰기 = 학생 링크만(선생님은 읽기만 — 원본과 같음).
//   학년도: 학생 답은 그 학생 입시 등록 줄의 학년도 과제에만 쓴다. 화면이 들고 있는 학년도가 등록 줄 학년도와 다르면 거절(학년도를 바꾼 뒤 옛 창에서 저장하는 일을 막음).
//     그 학년도 과제가 하나도 없으면 '미생성'(generated = false, 원본 hasCommonAssignmentForYear).
//   동시 수정: 설정은 학년도 묶음 전체의 지문(sig)으로, 학생 답은 과제마다 ver 로 막는다(다르면 409, 덮어쓰지 않음).
//   작업공간 B 만(onlyForeignAdm). 학생 링크 동작은 lib/admission_studentlink.ts 허용 목록(stuAsgGet·stuAsgSave)으로만.
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { admWideOnly, AREA, centerIds, onlyForeignAdm } from "../../lib/admission_scope.ts";
import { essayCtx, mustBeOpen } from "../../lib/admission_essaysave.ts";
import { BY, defineStudentAction } from "../../lib/admission_studentlink.ts";
import { ctxOf } from "./essay.ts";
import { josa } from "../../lib/josa.ts";

export const ASG_MAX = 20, ASG_CONTENT_MAX = 5000, ANSWER_MAX = 20000;

const yearIn = (v: unknown): number => {
  const y = Number(v);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) fail("입시 학년도를 확인하세요(예: 2027).");
  return y;
};
/** 그 학년도 과제 묶음(차례대로)과 묶음 지문(줄 번호·ver 를 이은 것 — 누가 고치면 바뀜) */
async function setOf(tx: Tx, ws: string, year: number) {
  const items = await tx`select id::int as id, label, content, sort, ver from admission.assignments where workspace_id = ${ws} and school_year = ${year} order by sort, id`;
  return { items, sig: items.map((r) => `${r.id}.${r.ver}`).join(",") };
}
/** 저장할 과제 묶음 확인: 0~20개, 이름 1~40자(겹치면 안 됨), 내용 5,000자 */
function itemsIn(v: unknown): { label: string; content: string }[] {
  if (!Array.isArray(v)) fail("과제 목록 모양이 올바르지 않습니다.");
  const list = v as unknown[];
  if (list.length > ASG_MAX) fail(`과제는 ${ASG_MAX}개까지입니다.`);
  const seen = new Set<string>();
  return list.map((x0, i) => {
    const x = (x0 && typeof x0 === "object" ? x0 : {}) as Record<string, unknown>;
    const label = str(x.label, 100).replace(/\s+/g, " ");
    if (!label || label.length > 40) fail(`${i + 1}번째 과제 이름을 1~40자로 넣으세요.`);
    if (seen.has(label)) fail(`과제 이름 ${josa(`'${label}'`, "이")} 두 번 있습니다.`);
    seen.add(label);
    const content = String(x.content ?? "").replace(/\r\n/g, "\n").trim();
    if (content.length > ASG_CONTENT_MAX) fail(`${i + 1}번째 과제 내용은 ${ASG_CONTENT_MAX.toLocaleString()}자까지입니다.`);
    return { label, content };
  });
}
/** 한 학생(등록 줄)의 그 학년도 과제와 답 */
async function answersOf(tx: Tx, ws: string, trackId: number, year: number) {
  const { items } = await setOf(tx, ws, year);
  const ans = await tx`select label, answer, ver, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at
    from admission.assignment_answers where track_id = ${trackId}`;
  const by = new Map(ans.map((a) => [a.label as string, a]));
  return {
    school_year: year, generated: items.length > 0,
    items: items.map((q) => { const a = by.get(q.label as string); return { label: q.label, content: q.content, answer: a?.answer ?? "", ver: a?.ver ?? 0, updated_at: a?.updated_at ?? null }; }),
  };
}

export default [
  defineAction({
    // 설정: 학년도마다 과제 묶음 + 지문(sig)
    name: "admAsgSettings", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws }) => {
      onlyForeignAdm(ws);
      const years = (await tx`select distinct school_year from admission.assignments where workspace_id = ${ws} order by school_year desc`).map((r) => r.school_year as number);
      const sets = [];
      for (const y of years) sets.push({ school_year: y, ...(await setOf(tx, ws, y)) });
      return { ok: true, sets, max: ASG_MAX, content_max: ASG_CONTENT_MAX };
    },
  }),

  defineAction({
    // 학년도 묶음 통째 저장(한 트랜잭션): 빠진 과제는 지우고(학생 답은 남김) · 바뀐 과제는 ver+1 · 새 과제는 넣음. sig 가 다르면 409
    name: "admAsgSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyForeignAdm(ws);
      admWideOnly(access!, "공통과제");
      const year = yearIn(b.school_year), items = itemsIn(b.items);
      await tx`select pg_advisory_xact_lock(hashtext(${`adm-asg|${ws}|${year}`}))`;
      const cur = await setOf(tx, ws, year);
      if (String(b.sig ?? "") !== cur.sig) fail("그사이 다른 분이 이 학년도 과제를 고쳤습니다. 다시 불러온 뒤 저장하세요.", 409, "conflict");
      const keep = new Set(items.map((i) => i.label));
      const gone = cur.items.filter((r) => !keep.has(r.label as string)).map((r) => r.id as number);
      if (gone.length) await tx`delete from admission.assignments where id = any(${gone}::bigint[])`;
      for (const [i, it] of items.entries()) {
        const old = cur.items.find((r) => r.label === it.label);
        if (!old) await tx`insert into admission.assignments (workspace_id, school_year, label, content, sort, created_by, updated_by) values (${ws}, ${year}, ${it.label}, ${it.content}, ${i}, ${me.email}, ${me.email})`;
        else if (old.content !== it.content || old.sort !== i) {
          await tx`update admission.assignments set content = ${it.content}, sort = ${i}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${old.id}`;
        }
      }
      await log(tx, me.email, "공통과제 저장", { school_year: year, count: items.length, removed: gone.length }, ws, AREA);
      return { ok: true, school_year: year, ...(await setOf(tx, ws, year)) };
    },
  }),

  defineAction({
    // 학생 목록 칸: 등록 줄마다 그 학년도 과제 수·답한 과제 수(과제가 없으면 generated = false → 화면 '미생성')
    name: "admAsgList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, access }) => {
      onlyForeignAdm(ws);
      const ids = centerIds(access!);
      const rows = await tx`select t.id::int as track_id, t.school_year,
          (select count(*)::int from admission.assignments a where a.workspace_id = ${ws} and a.school_year = t.school_year) as total,
          (select count(*)::int from admission.assignment_answers x join admission.assignments a on a.workspace_id = ${ws} and a.school_year = t.school_year and a.label = x.label
            where x.track_id = t.id and trim(x.answer) <> '') as answered
        from people.student_tracks t join people.students s on s.id = t.student_id
        where s.workspace_id = ${ws} and t.track = 'foreign' and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))`;
      return { ok: true, rows: rows.map((r) => ({ ...r, generated: r.total > 0 })) };
    },
  }),

  defineAction({
    // 한 학생의 과제와 답(선생님은 읽기만)
    name: "admAsgAnswers", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyForeignAdm(ws);
      const c = await ctxOf(tx, ws, access!, b.track_id);
      return { ok: true, track_id: c.track_id, ...(await answersOf(tx, ws, c.track_id, c.school_year)) };
    },
  }),

  defineStudentAction({
    // 학생: 과제 및 예상질문 연습 › 공통과제(자기 등록 줄 학년도 것만)
    name: "stuAsgGet",
    run: async ({ tx, link }) => {
      onlyForeignAdm(link.ws);
      const c = await essayCtx(tx, link.track_id);
      return await answersOf(tx, link.ws, c.track_id, c.school_year);
    },
  }),

  defineStudentAction({
    // 학생 답 저장: 바뀐 과제만, 과제마다 ver 확인(다르면 409 — 다른 창에서 먼저 저장함). 학년도가 등록 줄과 다르면 거절
    name: "stuAsgSave",
    run: async ({ tx, link, body: b }) => {
      onlyForeignAdm(link.ws);
      const c = await essayCtx(tx, link.track_id, true);
      mustBeOpen(c, "학생", "iq");
      if (Number(b.school_year) !== c.school_year) fail("입시 학년도가 바뀌었습니다. 화면을 다시 불러온 뒤 저장해 주세요.", 409, "year_mismatch");
      if (!Array.isArray(b.items) || (b.items as unknown[]).length > ASG_MAX) fail("저장할 답의 모양이 맞지 않습니다.");
      const { items: set } = await setOf(tx, link.ws, c.school_year);
      if (!set.length) fail("이 학년도 공통과제가 아직 만들어지지 않았습니다. 선생님께 요청하세요.", 409, "not_generated");
      const labels = new Set(set.map((r) => r.label as string));
      let saved = 0;
      for (const x0 of b.items as unknown[]) {
        const x = (x0 && typeof x0 === "object" ? x0 : {}) as Record<string, unknown>;
        const label = str(x.label, 40), answer = typeof x.answer === "string" ? x.answer : fail("답은 글자로 보내 주세요.");
        if (!labels.has(label)) fail(`'${label}' 과제가 없습니다. 화면을 다시 불러온 뒤 저장해 주세요.`, 409, "conflict");
        if (answer.length > ANSWER_MAX) fail(`'${label}' 답이 너무 깁니다(${ANSWER_MAX.toLocaleString()}자까지).`);
        const [cur] = await tx`select ver, answer from admission.assignment_answers where track_id = ${c.track_id} and label = ${label} for update`;
        if ((cur?.answer ?? "") === answer) continue; // 이미 그 답(응답을 못 받은 내 앞 저장을 다시 보냄 등) — 판이 달라도 충돌 아님(항목 128 L8)
        // was = 화면이 보냈지만 답을 못 받은 내 답들: 지금 답이 그 하나면 내 앞 저장이라, 더 고쳐 보내도 남의 것으로 치지 않는다
        const sent = !!cur && Array.isArray(x.was) && x.was.slice(-20).includes(cur.answer);
        if ((cur?.ver ?? 0) !== Number(x.ver ?? 0) && !sent) fail("다른 창에서 먼저 저장한 답이 있습니다. 다시 불러온 뒤 저장해 주세요(쓰던 글은 화면에 그대로 있습니다).", 409, "conflict");
        if (cur) await tx`update admission.assignment_answers set answer = ${answer}, ver = ver + 1, updated_at = now(), updated_by = ${BY} where track_id = ${c.track_id} and label = ${label}`;
        else {
          const r = await tx`insert into admission.assignment_answers (track_id, label, answer, updated_by) values (${c.track_id}, ${label}, ${answer}, ${BY})
            on conflict (track_id, label) do nothing returning id`;
          if (!r.length) fail("다른 창에서 먼저 저장한 답이 있습니다. 다시 불러온 뒤 저장해 주세요(쓰던 글은 화면에 그대로 있습니다).", 409, "conflict");
        }
        saved++;
      }
      if (saved) await log(tx, BY, "공통과제 답 저장", { track_id: c.track_id, count: saved }, link.ws, AREA);
      return { saved, ...(await answersOf(tx, link.ws, c.track_id, c.school_year)) };
    },
  }),
];
