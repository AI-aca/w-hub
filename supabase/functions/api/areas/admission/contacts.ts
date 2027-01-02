// 입시 › 지원·합격 › [연락처·담당] 표의 연락처(항목 116 전수 대조 167 — 옛 과학고 사이트 학생정보 탭: 학년도·센터·이름·현재 학교·지원학교·수학/과학 담당·학부모/학생 연락처, 문서 52 105줄).
//   담당·지원학교는 학생 목록(admList)이 이미 주므로 여기서는 연락처만 등록 줄 번호로 준다. 연락처를 고치는 곳은 [학생] 하나(같은 정보를 두 곳에 두지 않음).
//   권한: 입력 이상(옛 사이트 교사·관리자) · 맡은 센터만. 열람에게는 보내지 않는다. 목록 조건(끝낸 학생도 보기)은 admList 와 같다.
import { defineAction } from "../../lib/registry.ts";
import { admWs, AREA, centerIds, CONTACT_NEED, trackOfWs } from "../../lib/admission_scope.ts";

export default [
  defineAction({
    name: "admContacts", who: { area: AREA, need: CONTACT_NEED },
    run: async ({ tx, ws, body: b, access }) => {
      admWs(ws);
      const ids = centerIds(access!), withDone = b.include_done === true;
      const rows = await tx`select t.id::int as track_id, coalesce(s.parent_phone, '') as parent_phone, coalesce(s.student_phone, '') as student_phone
        from people.student_tracks t join people.students s on s.id = t.student_id
        where s.workspace_id = ${ws} and t.track = ${trackOfWs(ws)} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
          and (${withDone} or (t.status = 'active' and s.status = 'active'))
        order by t.id`;
      return { ok: true, rows };
    },
  }),
];
