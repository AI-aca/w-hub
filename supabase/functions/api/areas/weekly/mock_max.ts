// 실전특강 평가 회차 × 과목의 만점: 목록(mockMaxList) · 저장(mockMaxSave, 관리 권한). 없는 칸은 과정 설정의 과목 기본 만점을 쓴다(actions.ts maxOf).
import type { Tx } from "../../lib/db.ts";
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { termOf } from "../../lib/scope.ts";
import { fail, numIn, numVal } from "../../lib/util.ts";
import { EV } from "../../lib/class_words.ts";
import { logChanges, same } from "../../lib/class_change.ts";

async function mockMaxRows(tx: Tx, termId: number) {
  return await tx`select s.id::int as session_id, s.on_date::text as on_date, s.start_t, s.week_label, b.id::int as subject_id, b.name as subject,
                         b.category, (select m.max_score::float from class.mock_max m where m.session_id = s.id and m.subject_id = b.id) as max_score,
                         (select (x.mock_default ->> b.id::text)::float from class.rules x where x.course_id = b.course_id) as default_max
                  from class.sessions s join class.session_cells c on c.session_id = s.id join class.subjects b on b.id = c.subject_id
                  where s.term_id = ${termId} and s.mock group by s.id, b.id order by s.on_date, s.start_t, b.sort, b.id`;
}

export default [
  /** 실전특강 평가 만점 목록: 학기의 평가 회차 × 그 회차에 들어 있는 과목 */
  defineAction({
    name: "mockMaxList", who: { area: "scores_weekly", need: "viewer" },
    run: async ({ tx, ws, body }) => ({ ok: true, rows: await mockMaxRows(tx, (await termOf(tx, ws, body.term_id)).id) }),
  }),

  /** 실전특강 평가 만점 저장(관리 권한). 빈 값이면 지운다. */
  defineAction({
    name: "mockMaxSave", who: { area: "scores_weekly", need: "admin" },
    run: async ({ tx, ws, body, me }) => {
      const t = await termOf(tx, ws, body.term_id);
      const sid = numIn(body.session_id, "회차"), sub = numIn(body.subject_id, "과목");
      const [ok] = await tx`select 1 from class.sessions s join class.session_cells c on c.session_id = s.id
                            where s.id = ${sid} and s.term_id = ${t.id} and s.mock and c.subject_id = ${sub} limit 1`;
      if (!ok) fail(`이 학기의 ${EV} 회차·과목이 아닙니다.`);
      const mx = body.max_score == null || body.max_score === "" ? null : numVal(body.max_score, "만점이 올바르지 않습니다.");
      if (mx != null && (!Number.isFinite(mx) || mx <= 0 || mx > 1000)) fail("만점이 올바르지 않습니다."); // from 비교보다 먼저(검수 낮음-3)
      // 같은 회차·과목 만점 저장은 차례로(동시에 두 분이 고쳐도 비교·쓰기 사이에 끼지 않게). 지금 값 = 바뀐 내역의 이전 값 · from 비교
      await tx`select pg_advisory_xact_lock(hashtext(${`weekly-max|${sid}|${sub}`}))`;
      // 회차 줄을 for update 로 잠근다: 성적 저장(recordSave·붙여넣기·되돌리기)은 같은 줄을 for share 로 잡으므로(lockCell) 만점 줄이기와 원점수 넣기가
      //   차례로 된다 — 어느 쪽이 먼저든 '만점을 넘는 원점수'가 남지 않음(검수 3절 참고)
      await tx`select 1 from class.sessions where id = ${sid} for update`;
      const [old] = await tx`select max_score::float as m from class.mock_max where session_id = ${sid} and subject_id = ${sub}`;
      const cur = (old?.m as number | undefined) ?? null;
      // from(새 화면, 칸 자동 저장): 보던 값과 지금 값이 다르면 쓰지 않고 지금 값으로 답한다(200 conflict — 내신 방식). 이미 그 값이면 그대로 성공
      if ("from" in body) {
        if (same(cur, mx)) return { ok: true, rows: await mockMaxRows(tx, t.id), max_score: cur };
        if (!same(cur, body.from)) return { ok: true, conflict: true, max_score: cur, rows: await mockMaxRows(tx, t.id) };
      }
      if (mx == null) await tx`delete from class.mock_max where session_id = ${sid} and subject_id = ${sub}`;
      else {
        const [over] = await tx`select 1 from class.records r join class.session_cells c on c.session_id = r.session_id and c.class_id = r.class_id
                                where r.session_id = ${sid} and c.subject_id = ${sub} and r.mock > ${mx} limit 1`;
        if (over) fail(`이미 입력된 원점수 중 ${mx}점보다 큰 것이 있습니다.`);
        await tx`insert into class.mock_max (session_id, subject_id, max_score, updated_by) values (${sid}, ${sub}, ${mx}, ${me.email})
                 on conflict (session_id, subject_id) do update set max_score = excluded.max_score, updated_by = excluded.updated_by, updated_at = now()`;
      }
      await log(tx, me.email, `${EV} 만점`, { session_id: sid, subject_id: sub, max_score: mx }, ws, "scores_weekly");
      if (!same(cur, mx)) {
        const [lb] = await tx`select s.on_date::text as d, b.name from class.sessions s, class.subjects b where s.id = ${sid} and b.id = ${sub}`;
        await logChanges(tx, ws, me.email, [{ course_id: t.course_id, term_id: t.id, target: "mock_max", kind: "edit", field: "max_score", session_id: sid, subject_id: sub,
          before: cur, after: mx, label: lb ? `${lb.d} ${lb.name}` : "" }]);
      }
      return { ok: true, rows: await mockMaxRows(tx, t.id), ...("from" in body ? { max_score: mx } : {}) };
    },
  }),
];
