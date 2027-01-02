// 입시 › 생기부 진단 — 진단지 2종(학부모용·선생님용) · 합격자 근거 창 · 조언 다시 만들기. 6-4.
// 원본: 생기부분석(School-Record 7f88baf) viewResult·xShow + 서버 getAnalysis·listExemplars·advise. 대조표 52번 4-2·4-5.
// 권한(52번 4-0·D-12, 카드 P-1): 학부모용·선생님용 = 열람 이상(관리자용은 없앰). 보기마다 보낼 값은 lib/admission_report.ts 한 곳에서 고른다
//   (화면에서 숨기는 것이 아니라 서버가 그 보기에 필요한 값만 보냄 — 선생님용 응답에는 30항목 점수·배점 숫자가 없다).
// 합격자 근거 창의 사례(원본 listExemplars — 강사에게도 열림) = 열람 이상. 조언 다시 만들기(원본 D) = 관리.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail } from "../../lib/util.ts";
import { missingTermsOf, type Stage } from "../../lib/admission_score.ts";
import { ITEM_CATS } from "../../lib/admission_plan.ts";
import { admStudent, AREA, onlyWeizAdm } from "../../lib/admission_scope.ts";
import { type Claim, newAdviceJob, startStep } from "../../lib/admission_job.ts";
import { type Mode, MODES, reportOf, xClean } from "../../lib/admission_report.ts";
import { inPool } from "../../lib/admission_exauto.ts";
import { adviceSum } from "../../lib/admission_aiseen.ts";
import { ownerAsk } from "../../lib/admission_owner.ts";
import { withSame } from "../../lib/same_tag.ts";

/** 합격자 근거 창에 보내는 사례 수 상한(분류 하나). 원본은 저장된 사례를 모두 받아 무작위 7개를 골랐다 — 넘으면 최근 것이 아니라 그 분류 전체에서 무작위로 뽑아 보낸다 */
const POOL_MAX = 500;

export default [
  defineAction({
    // 진단지 한 건(보기 하나). 원본 getAnalysis + viewResult 의 보기 규칙. 열람 기록(원본 view_analysis)
    name: "admReport", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const n = Number(b.diagnosis_id), mode = String(b.mode ?? "parent") as Mode;
      if (!Number.isSafeInteger(n)) fail("진단을 고르세요.");
      if (b.mode === "admin") fail("관리자용 진단 결과표는 없앴습니다. 화면을 새로 고친 뒤 선생님용을 보세요. 항목 점수·배점은 [점수 근거]에 있습니다.", 410, "gone"); // 원장님 12-29
      if (!MODES.includes(mode)) fail("진단 결과표 종류를 고르세요.");
      const [d] = await tx`select d.id::int as id, d.student_id::text as student_id, d.record_file_id::int as record_file_id, d.engine, d.stage, d.created_at,
          d.scores_json, d.advice_json, ${adviceSum(tx)} as advice_sum, d.extracted_json, d.report_md, f.storage_path is not null and f.status = 'active' as has_file
        from admission.diagnoses d left join admission.record_files f on f.id = d.record_file_id where d.id = ${n} and d.status = 'active'`;
      if (!d) fail("없는 진단입니다.", 404, "not_found");
      onlyWeizAdm(ws); // 400점 진단지·조언 = 작업공간 A만(외고는 foreign.ts 160점 근거 카드)
      const s = await admStudent(tx, ws, access!, d.student_id);
      if (d.engine !== "record") fail("옛 과학고 채점 결과는 아직 진단 결과표로 볼 수 없습니다.", 409, "engine");
      // 센터 이름: 지난 센터(운영 중이 아님)의 학생도 결과표에 센터 이름이 나오게 서버가 준다(화면의 센터 목록은 운영 중인 센터만, #181 검수 5)
      const [cn] = s.center_id ? await tx`select name from org.centers where id = ${s.center_id}` : [];
      await log(tx, me.email, "생기부 진단 결과표 보기", { student_id: d.student_id, diagnosis_id: d.id, mode }, ws, AREA);
      return {
        ok: true,
        student: { id: s.id, name: s.name, name_no: s.name_no, same_tag: (await withSame(tx, [{ id: s.id }], "id"))[0].same_tag, center_id: s.center_id, center: (cn?.name as string | undefined) ?? "", school_name: s.school_name },
        diagnosis: { id: d.id, stage: d.stage as Stage, created_at: d.created_at, record_file_id: d.record_file_id, has_file: !!d.has_file, has_advice: !!d.advice_json, advice_sum: d.advice_sum, owner_ask: await ownerAsk(tx, d.record_file_id),
          // 성적이 빠진 학기(만점으로 셈한 학기)는 학부모용에도 알린다(원장님 12-28 — 옛 과학고 원본 보고서 머리의 누락 경고)
          no_terms: missingTermsOf(d.extracted_json, d.stage as Stage) },
        report: reportOf(d.scores_json, d.advice_json, mode, { overall: d.report_md, admin: ROLE_RANK[access!.role] >= ROLE_RANK.admin }),
      };
    },
  }),

  defineAction({
    // 합격자 근거 창(원본 xShow): 항목 번호 → 사례 분류(XCAT) → 저장된 사례(날짜 지움, 겹침 없이). 무작위 7개 고르기는 화면이(원본과 같음)
    name: "admExemplars", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b }) => {
      onlyWeizAdm(ws);
      const no = Number(b.no), cat = ITEM_CATS[no];
      if (!cat) fail("합격생 문장이 이어진 항목이 아닙니다.");
      // 합격이 빠져 보관된 자동 사례의 문장은 빼고(항목 169 — lib/admission_exauto.ts inPool)
      const rows = await tx`select e.content from admission.exemplars e where e.workspace_id = ${ws} and e.category = ${cat} and ${inPool(tx)} order by random() limit 5000`;
      // 겹침을 없앤 뒤에 한 번 더 섞는다 — 여러 번 저장된 문장이 앞에 와서 더 자주 뽑히지 않게
      const pool = [...new Set(rows.map((r) => xClean(r.content)).filter(Boolean))].map((v) => [Math.random(), v] as const).sort((a, b) => a[0] - b[0]).slice(0, POOL_MAX).map((x) => x[1]);
      return { ok: true, no, items: pool };
    },
  }),

  defineAction({
    // 조언 다시 만들기(원본 [조언 다시 만들기] → advise, D). 점수는 바뀌지 않는다. 작업 진행은 admJobGet 으로 본다
    //   seen = 화면이 보고 있는 조언의 표시(admReport 의 advice_sum). 그사이 새로 만들어졌으면 시작하지 않는다 — 못 본 새 조언을 묻지 않고 바꾸거나 AI 요금을 한 번 더 쓰지 않게
    name: "admAdviceRedo", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const n = Number(b.diagnosis_id);
      if (!Number.isSafeInteger(n)) fail("진단을 고르세요.");
      const [d] = await tx`select id::int as id, student_id::text as student_id, record_file_id::int as record_file_id, engine, stage from admission.diagnoses where id = ${n} and status = 'active'`;
      if (!d) fail("없는 진단입니다.", 404, "not_found");
      onlyWeizAdm(ws);
      await admStudent(tx, ws, access!, d.student_id);
      if (d.engine !== "record") fail("옛 과학고 채점 결과는 조언을 다시 만들 수 없습니다.", 409, "engine");
      return await newAdviceJob(tx, ws, me.email, { id: d.id, student_id: d.student_id, record_file_id: d.record_file_id, stage: d.stage as Stage }, b.seen);
    },
    after: (j) => { const { id, claim } = j as { id: string; claim: Claim | null }; void startStep(claim); return Promise.resolve({ ok: true, job_id: id }); },
  }),
];
