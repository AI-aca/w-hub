// 입시 › 생기부 진단 — 한 명 진단 시작·작업 진행 보기·진단 결과 요약. 6-3.
// 원본: 생기부분석 extract·advise(다시 진단)·jobStatus·getAnalysis. 진단지 2종(학부모용·선생님용)·조언 다시 만들기는 6-4(report.ts).
// 권한: 진단 = 관리(원본 관리자), PDF 다시 읽기만 = 입력(올리기와 같음), 진행 보기·결과 요약 = 열람.
// 결과 요약은 진단지 1쪽에 보이는 값(총점·남은 학기 최대·목표·구간·영역별·내신 관문)만 돌려준다. 30항목 점수·배점은 관리자용 진단지(6-4, P-1)에서.
// 총평(AI 문장)은 선생님용 규칙으로 거른다(점수가 든 문장을 뺌, lib/admission_pub.ts sayAi). 학생 화면은 열람·입력·관리가 같이 보므로 관리도 같다(그대로는 관리자용 진단지에서).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail } from "../../lib/util.ts";
import { missingTermsOf, type Stage, STAGES } from "../../lib/admission_score.ts";
import { sciAreas } from "../../lib/admission_scicards.ts";
import { admStudent, AREA, isForeign, recordOf } from "../../lib/admission_scope.ts";
import { claimStep, type Claim, newJob, startStep } from "../../lib/admission_job.ts";
import { shortTerms } from "../../lib/admission_terms.ts";
import { noPoints, sayAi } from "../../lib/admission_pub.ts";
import { ownerAsk } from "../../lib/admission_owner.ts";

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? v as Record<string, unknown> : {});

export default [
  defineAction({
    // 이미 올린 생기부로 진단(원본 '다시 진단') 또는 PDF 다시 읽기(diagnose = false). 반영 학기는 파일의 학기.
    name: "admDiagStart", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const diagnose = b.diagnose !== false;
      // 400점 진단(단계·관문·진단지)은 작업공간 A만. 외고·국제고(작업공간 B)의 진단 = 160점 AI 자동 채점(7-D, 작업 단계 fo_score — lib/admission_foai.ts,
      //   원본 evaluateStudentRecord 관리자만). PDF 읽기만은 두 작업공간이 같이 쓴다(54번 E-1·E-12)
      if (diagnose && ROLE_RANK[access!.role] < ROLE_RANK.admin) fail("진단은 관리 권한이 있어야 합니다. 관리자에게 요청하세요.", 403, "forbidden");
      const { rec } = await recordOf(tx, ws, access!, b.record_file_id);
      // 글자 바꾸기만 하던 작업이 멈춘 뒤 [다시 시작]을 눌렀는데 글자는 이미 저장돼 있는 경우도 여기로 온다(재검수 낮음 2) — 할 일이 없다고 쉬운 말로
      if (!diagnose && rec.has_text) fail("이 파일은 이미 읽어 두었습니다. 다시 시작하지 않아도 됩니다.", 409, "already_text");
      if (!rec.has_text && !rec.storage_path) fail("원본 PDF도 읽은 글도 없는 파일입니다.");
      // check(화면이 처음 부를 때): 고른 반영 학기보다 글의 학기가 모자라면 시작하지 않고 그 학기를 알려 준다 — 화면이 묻고, 그대로 진행이면 check 없이 다시 부른다
      if (diagnose && b.check === true && rec.has_text && !isForeign(ws)) {
        const [t] = await tx`select parsed_text from admission.record_files where id = ${rec.id}`;
        const short = shortTerms(String(t?.parsed_text ?? ""), rec.stage as Stage);
        if (short.length) return { need_ack: true, short_terms: short, stage: rec.stage }; // need_ack = 시작하지 않고 되물음(화면 api.ts notSaved 가 저장 안 됨으로 셈 — 앞서 안 된 저장의 붉은 알림을 거두지 않게)
      }
      // 같은 파일 두 번 진단 막기(newJob): 진행 중이면 그 작업을 돌려주고(running), 진단이 이미 있으면 redo(한 명 화면의 확인 뒤) 없이는 막음
      return await newJob(tx, ws, me.email, { student_id: rec.student_id, record_file_id: rec.id, stage: rec.stage as Stage, diagnose }, rec.has_text, b.redo === true);
    },
    // 첫 단계는 트랜잭션이 끝난(작업 줄이 저장된) 뒤에 돌린다
    after: (j) => {
      if ("short_terms" in (j as object)) return Promise.resolve({ ok: true, ...(j as { need_ack: true; short_terms: string[]; stage: string }) });
      const { id, claim, running } = j as { id: string; claim: Claim | null; running?: boolean };
      void startStep(claim);
      return Promise.resolve({ ok: true, job_id: id, running: !!running });
    },
  }),

  defineAction({
    // 작업 진행 보기(화면이 3초마다 부름) + 다음 단계 잡기(한 번 실행에 한 단계, 52번 4-4 D-8). 원본도 화면이 단계를 차례로 불렀다.
    //   끊긴 단계(STEP_LIMIT_MIN 넘게 소식 없음)는 한 번 더, 또 끊기면 쉬운 말로 실패(admission_job.ts claimStep).
    //   열람도 부를 수 있다: 작업을 만든 사람(입력·관리)이 시작한 일을 이어 줄 뿐, 새 작업을 만들지는 못한다(52번 4-4 D-8 에 적음).
    name: "admJobGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const id = String(b.job_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) fail("작업을 찾지 못했습니다.", 404, "not_found");
      const [j0] = await tx`select id::text as id, target->>'student_id' as student_id from core.jobs where id = ${id} and workspace_id = ${ws} and area = ${AREA} and kind like 'record_%'`;
      if (!j0) fail("작업을 찾지 못했습니다.", 404, "not_found");
      await admStudent(tx, ws, access!, j0.student_id);
      const claim = await claimStep(tx, id);
      const [j] = await tx`select id::text as id, kind, status, step, steps, message, error, result - 'run' - 'tries' as result, created_at, started_at, finished_at, now() as now
        from core.jobs where id = ${id}`;
      return { job: j, claim };
    },
    after: (r) => { const { job, claim } = r as { job: unknown; claim: Claim | null }; void startStep(claim); return Promise.resolve({ ok: true, job }); },
  }),

  defineAction({
    // 진단 결과 요약(진단지 1쪽 값) + 열람 기록(원본 view_analysis)
    name: "admDiagGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const n = Number(b.diagnosis_id);
      if (!Number.isSafeInteger(n)) fail("진단을 고르세요.");
      const [d] = await tx`select id::int as id, student_id::text as student_id, record_file_id::int as record_file_id, engine, stage, total::float8 as total,
          gate_status, scores_json, advice_json is not null as has_advice, advice_json->>'summary' as summary, model, created_at, jsonb_build_object('mathGrades', extracted_json->'mathGrades', 'sciGrades', extracted_json->'sciGrades', 'allGrades', extracted_json->'allGrades') as grades,
          case when engine = 'sci' then extracted_json end as basis from admission.diagnoses where id = ${n} and status = 'active'`;
      if (!d) fail("없는 진단입니다.", 404, "not_found");
      await admStudent(tx, ws, access!, d.student_id);
      const s = obj(d.scores_json), admin = ROLE_RANK[access!.role] >= ROLE_RANK.admin, g0 = obj(s.gate);
      // 저장된 관문 글도 점수 글자는 입시 관리만(lib/admission_pub.ts)
      const g = admin ? g0 : Object.fromEntries(Object.entries(g0).map(([k, v]) => [k, typeof v === "string" ? noPoints(v) : Array.isArray(v) ? v.map((x) => (typeof x === "string" ? noPoints(x) : x)) : v]));
      await log(tx, me.email, "생기부 진단 보기", { student_id: d.student_id, diagnosis_id: d.id }, ws, AREA);
      const pick = (o: Record<string, unknown>, ks: string[]) => Object.fromEntries(ks.filter((k) => k in o).map((k) => [k, o[k]]));
      return {
        ok: true,
        diagnosis: {
          id: d.id, record_file_id: d.record_file_id, engine: d.engine, stage: d.stage, stage_label: STAGES[d.stage as Stage]?.label ?? "", total: d.total,
          created_at: d.created_at, has_advice: d.has_advice, owner_ask: await ownerAsk(tx, d.record_file_id), summary: sayAi(d.summary, "teacher", admin), no_terms: d.engine === "record" ? missingTermsOf(d.grades, d.stage as Stage) : [],
          // 옮겨 온 채점 결과는 영역 점수를 저장하지 않았다 → [점수 근거]와 같은 계산으로(lib/admission_scicards.ts sciAreas)
          scores: { ...(d.engine === "sci" ? sciAreas(d.basis) : null), ...pick(s, ["currentTotal", "bestCaseTotal", "targetScore", "gapToTarget", "reachableTarget", "currentBand", "bestCaseBand", "areaCurrent", "areaMax"]) },
          gate: Object.keys(g).length ? pick(g, ["status", "message", "counted", "bCount", "cCount", "mathSciB", "belowA", "reasons"]) : null,
        },
      };
    },
  }),
];
