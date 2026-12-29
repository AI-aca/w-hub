// 입시 › 생기부 › 올리기·진단 기록(항목 169, 보기 전용, 작업공간 A). 새 표 없이 이미 저장된 줄을 읽는다(같은 정보 두 벌 없음):
//   올림 = admission.record_files(올린 때·올린 사람·일괄 여부) · 글자로 바꾸기·진단·조언·합격 사례 뽑기 = core.jobs(상태·실패 까닭).
//   옛 생기부 사이트의 '업로드 로그'·'추출 로그' 상자는 화면 안에만 있었다(저장 안 함 — 짜임 문서 3-1). 지난 올리기·진단을 다시 볼 자리.
//   입력 이상(일괄 올리기·진단을 하는 사람), 센터 제한이면 맡은 센터 학생 줄만(합격 사례 뽑기 줄은 센터 제한 없는 관리만). 글·이름 대신 사람은 사용자 이름.
//   center_id · stage(반영 학기) = 어느 센터 · 어느 학기 생기부의 기록인지(기록에서 실제로 찾는 값 — 총괄 msg_6bcb07c4214f). 합격 사례 줄은 둘 다 빈 값.
//   center = 화면 제목 옆 센터 고르기(centerPick — 생기부 진단 목록과 같은 부품, 총괄 msg_fc97057afaa7 3): 그 센터 학생 줄만(학생이 없는 합격 사례 뽑기 줄은 빠짐). 맡지 않은 센터는 403.
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { AREA, centerIds, onlyWeizAdm } from "../../lib/admission_scope.ts";
import { withSame } from "../../lib/same_tag.ts";

const DAYS = [7, 30, 90, 365] as const;
const KIND_KO: Record<string, string> = {
  record_parse: "글자로 바꾸기", record_diag: "진단", record_advice: "조언 다시 만들기", ex_parse: "합격 사례 글자로 바꾸기", ex_extract: "합격 사례 뽑기",
};
const ROWS = 300;

export default [
  defineAction({
    name: "admRecLog", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, access, body: b }) => {
      onlyWeizAdm(ws);
      const days = Number(b.days ?? 30);
      if (!(DAYS as readonly number[]).includes(days)) fail("기간을 고르세요.");
      const failed = b.failed === true, ids = centerIds(access!), wide = ids === null;
      const center = b.center == null || b.center === "" ? null : Number(b.center);
      if (center !== null && !Number.isInteger(center)) fail("센터를 고르세요.");
      if (center !== null && ids && !ids.includes(center)) fail("맡은 센터가 아닙니다.", 403, "forbidden");
      const rows = await tx`
        with up as (
          select r.uploaded_at as at, 'upload' as what, case when r.via_bulk then '일괄 올림' else '올림' end as label, 'done' as status, '' as error,
                 r.uploaded_by as by_email, s.id::text as student_id, s.name, s.name_no, r.file_name, s.center_id, r.stage
          from admission.record_files r join people.students s on s.id = r.student_id
          where s.workspace_id = ${ws} and (${wide} or s.center_id = any(${ids ?? []}::int[])) and r.uploaded_at > now() - make_interval(days => ${days}) and r.legacy_key is null
            and (${center}::int is null or s.center_id = ${center})
        ), jb as (
          select coalesce(j.finished_at, j.created_at) as at, j.kind as what, '' as label, j.status, coalesce(j.error, '') as error,
                 j.created_by as by_email, s.id::text as student_id, s.name, s.name_no, '' as file_name, s.center_id, j.target->>'stage' as stage
          from core.jobs j left join people.students s on s.id::text = j.target->>'student_id'
          where j.workspace_id = ${ws} and j.area = ${AREA} and j.kind in ('record_parse', 'record_diag', 'record_advice', 'ex_parse', 'ex_extract')
            and j.created_at > now() - make_interval(days => ${days})
            and (case when j.kind in ('ex_parse', 'ex_extract') then ${wide} else (${wide} or s.center_id = any(${ids ?? []}::int[])) end)
            and (${center}::int is null or s.center_id = ${center})
        )
        select x.at, x.what, x.label, x.status, x.error, x.student_id, x.name, x.name_no, x.file_name, x.center_id::int as center_id, x.stage, coalesce(u.name, '') as by_name
        from (select * from up union all select * from jb) x left join core.users u on u.email = x.by_email
        where (${!failed} or x.status = 'failed')
        order by x.at desc limit ${ROWS + 1}`;
      const all = await withSame(tx, rows), out = all.slice(0, ROWS).map((r) => ({ ...r, label: r.label || KIND_KO[r.what as string] || String(r.what) }));
      return { ok: true, rows: out, more: rows.length > ROWS, days };
    },
  }),
];
