// 입시 › 학생 한 명 › [채점 근거] 탭 = 옛 과학고 채점 결과 보기(52번 결정 P-3, 6-10). 읽기만.
//   원본(옛 과학고 저장소 eb11e38): 생활기록부 탭의 '점수근거' → openScoreDetailsModal·getScoreDetailsBasis·renderScoreBasisCards.
//   옛 결과(admission.diagnoses 의 engine 'sci')는 단계·관문·조언이 없어 진단지 3종으로 바꾸지 않고 원본 화면 그대로(30항목 카드 + 보고서) 보인다.
//   점수는 저장된 근거 JSON 에 계산을 다시 돌려 만든다(lib/admission_scicards.ts). 새로 진단한 결과는 [생기부 진단] 탭의 진단지로 본다.
//   권한: 열람 이상(원본 교사·관리자). 관리 = 원본 '관리자' 보기(점수/배점·설명·소계), 그 밖 = '교사' 보기(근거 문장만) — 거르기는 서버가 한다.
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { admStudent, AREA, onlyWeizAdm } from "../../lib/admission_scope.ts";
import { sciBasis } from "../../lib/admission_scicards.ts";

export default [
  defineAction({
    name: "admSciBasis", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws); // 옛 과학고 채점 근거 = 작업공간 A만(외고 점수 근거 카드는 foreign.ts)
      const s = await admStudent(tx, ws, access!, b.student_id);
      const list = await tx`select id::int as id, total::float8 as total, missing_terms, created_at from admission.diagnoses
        where student_id = ${s.id} and engine = 'sci' and status = 'active' order by created_at desc, id desc`;
      if (!list.length) return { ok: true, list: [], basis: null };
      const want = b.diagnosis_id ? Number(b.diagnosis_id) : list[0].id;
      if (!list.some((x) => x.id === want)) fail("옛 과학고 채점 결과를 찾지 못했습니다. 새로 불러온 뒤 다시 하세요.", 404, "not_found");
      const [d] = await tx`select id::int as id, total::float8 as total, missing_terms, created_at, extracted_json, report_md from admission.diagnoses where id = ${want} and status = 'active'`;
      const admin = ROLE_RANK[access!.role] >= ROLE_RANK.admin; // 원장(owner) 포함
      return { ok: true, list, admin, basis: { id: d.id, total: d.total, missing_terms: d.missing_terms, created_at: d.created_at, ...sciBasis(d.extracted_json, d.report_md, d.total, admin) } };
    },
  }),
];
