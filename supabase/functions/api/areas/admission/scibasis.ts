// 입시 › 학생 한 명 › [채점 근거] 탭 — 진단 결과를 옛 과학고 '점수 근거' 모양(위 종합 평가 글 + 30개 항목 카드)으로 보기. 읽기만(52번 결정 P-3, 6-10, 항목 116 고칠 것 2).
//   원본(옛 과학고 저장소 eb11e38): 생활기록부 탭의 '점수근거' → openScoreDetailsModal·getScoreDetailsBasis·renderScoreBasisCards.
//   대상 = 그 학생의 숨기지 않은 진단 전부(가장 최근이 기본, 진단 번호로 고름):
//     옛 과학고 채점(engine 'sci') — 점수는 저장된 근거 JSON 에 계산을 다시 돌려 만든다(lib/admission_scicards.ts sciBasis, 원본과 같음).
//     새 진단·옮겨 온 옛 생기부분석 결과(engine 'record') — AI 를 새로 부르지 않고 저장된 항목 점수·추출·조언으로 채운다(recordBasis).
//       옛 과학고 화면에 있었으나 채울 수 없는 칸은 missing 으로 보내 화면이 한 줄씩 알린다. 진단지(학부모용·선생님용)는 그대로 있다.
//   권한(원장님 12-29 "옛 사이트처럼 · 옛 생기부분석 학생 쪽도 마찬가지로"): 두 종류 모두 열람 · 입력도 보고, 점수 · 배점은 입시 관리만.
//     그 밖에는 종합 평가 글과 항목 제목 · 근거 문장만(점수/배점 · 탐색 범위 · 설명 · 소계 · 남은 점수 · 사례 부족은 응답에 넣지 않음, 원본 script.js renderScoreBasisCards 와 같음).
//   학생 연락처(student_phone, 원본 script.js 3763 '연락처:')는 [연락처] 표를 볼 수 있는 권한(입력 이상)에게만 — 그 밖에는 칸이 아예 오지 않는다.
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { admStudent, AREA, onlyWeizAdm, seesContact } from "../../lib/admission_scope.ts";
import { missingTermsOf } from "../../lib/admission_score.ts";
import { emptyBasis, noBasis, recordBasis, sciBasis } from "../../lib/admission_scicards.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { ownerAsk } from "../../lib/admission_owner.ts";

export default [
  defineAction({
    name: "admSciBasis", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyWeizAdm(ws); // 작업공간 A만(외고 점수 근거 카드는 foreign.ts)
      const s = await admStudent(tx, ws, access!, b.student_id);
      const admin = ROLE_RANK[access!.role] >= ROLE_RANK.admin; // 원장(owner) 포함
      const rows = await tx`select id::int as id, engine, stage, total::float8 as total, missing_terms, created_at,
          jsonb_build_object('mathGrades', extracted_json->'mathGrades', 'sciGrades', extracted_json->'sciGrades', 'allGrades', extracted_json->'allGrades') as grades from admission.diagnoses
        where student_id = ${s.id} and engine in ('sci', 'record') and status = 'active' order by created_at desc, id desc`;
      // 새 진단은 저장된 성적으로 그때그때 가린다(알림이 생기기 전 진단도 보이게). 옛 과학고 채점은 옮겨 온 표시 그대로
      const list = rows.map(({ grades, ...x }) => { const no_terms = x.engine === "record" ? missingTermsOf(grades, x.stage) : []; return { ...x, id: x.id as number, engine: x.engine as string, no_terms, missing_terms: x.engine === "record" ? no_terms.length > 0 : x.missing_terms === true }; });
      if (!list.length) return { ok: true, list: [], basis: null };
      const contact = seesContact(access!) ? (await tx`select coalesce(student_phone, '') as student_phone from people.students where id = ${s.id}`)[0] : {};
      const want = b.diagnosis_id ? Number(b.diagnosis_id) : list[0].id;
      if (!list.some((x) => x.id === want)) fail("채점 결과를 찾지 못했습니다(숨겼거나 없는 진단). 다시 불러온 뒤 해 주세요.", 404, "not_found");
      const [d] = await tx`select id::int as id, engine, stage, total::float8 as total, missing_terms, created_at, extracted_json, scores_json, advice_json, report_md, record_file_id
        from admission.diagnoses where id = ${want} and status = 'active'`;
      const missOf = (id: number) => { const x = list.find((y) => y.id === id)!; return { missing_terms: x.missing_terms, no_terms: x.no_terms }; };
      const head = { id: d.id, engine: d.engine, stage: d.stage, total: d.total, ...missOf(want), owner_ask: await ownerAsk(tx, d.record_file_id), created_at: d.created_at };
      return { ok: true, list, ...contact, basis: noBasis(d.extracted_json, d.scores_json, d.total) ? { ...head, ...emptyBasis(d.report_md, admin) } : d.engine === "sci"
        ? { ...head, ...sciBasis(d.extracted_json, d.report_md, d.total, admin), missing: [], recomputed: false }
        : { ...head, ...recordBasis(d.extracted_json, d.scores_json, d.advice_json, d.stage, d.total, admin, d.report_md ?? "") } };
    },
  }),
];
