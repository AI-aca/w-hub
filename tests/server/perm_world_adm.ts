// 입시(작업공간 A 묶음 4 · 작업공간 B 묶음 10 — ws) '다른 센터' 칸을 재는 가상 자료와 요청 모양(항목 171 서버 권한 표 — tests/server/perm_table_test.ts 가 씀).
//   이 센터(센터 1)에 가상 입시 자료(생기부 파일·작업·진단 · 자소서 문항·글·최종 제출·첨삭·AI 결과 · 예상질문·학생 답·답 첨삭 · 학생 링크)를 원장 열쇠로 만들고,
//   동작마다 그 자료를 가리키는 요청 모양(BODY)을 준다. 다른 센터 계정 판과 대조(이 센터 관리자) 판이 같은 모양을 쓴다.
//   만드는 방법은 admission_api_test.ts(올리기 세 단계 · 작업 기다리기) · admission_psedit_test.ts(자소서·첨삭·AI) · admission_iq_test.ts(예상질문·답 첨삭)와 같다.
//   대조 판은 표 차례(권한표.json rows)로 부르고 자료를 바꾸는 동작이 있으므로, 서로 겹치지 않게 학생·파일·진단을 동작마다 따로 둔다
//     (예: 조언 다시 만들기 작업이 도는 학생에게 올리기 · 진단 숨기기를 하면 409 가 되므로 다른 학생 · 다른 진단).
//   모든 학생 이름에 표지(MARK)를 넣어 다른 센터 계정 응답에 섞이면 잡히게 한다. 자료는 모두 지어낸 가상 자료다.
// deno-lint-ignore-file no-explicit-any
import { deepStrictEqual } from "node:assert";
import { makeExtract, rng } from "./wadmission/gen.ts";
import { DEFAULT_SCORING, gateByStage, scoreByStage } from "../../supabase/functions/api/lib/admission_score.ts";
type J = Record<string, any>;
type R = { status: number; json: J };
export interface AdmWorldIn { W: (who: string, action: string, b?: J, ws?: string) => Promise<R>; sql: any; S: J; C: Record<string, number>; mark: string; ws?: string }

const SCH = "권한표가상과고", Q1 = "가상 동기";
const TXT = "가상 학생이 쓴 지어낸 자기소개서 문장입니다. 탐구를 좋아합니다. 가상 문장을 조금 더 씁니다.";
const AN1 = "가상 학생 답 하나입니다";
const IQ_MARK = "<<권한표예상질문>>"; // 예상질문 지시문에 넣는 표지 — 가짜 AI 가 이 글이 있으면 예상질문 JSON 으로 답함
const QS = [{ qNum: 1, mainCategory: "가상 대분류", subCategory: "가상 중분류", subTitle: "가상 소제목 하나", mainQuestion: "가상 면접 질문 하나", intention: "가상 의도", tailQuestions: [] }];
const T1 = "📝 Q1. [가상 대분류 - 가상 중분류] 가상 소제목 하나";

/** 가짜 AI 답 글(perm_table_test.ts 의 가짜 fetch 가 부름): 예상질문 지시문이면 예상질문 JSON, 아니면 묶음 1 과 같은 '{"fixes":[]}' */
export function aiText(init?: RequestInit): string {
  let text = "";
  try { text = ((JSON.parse(String(init?.body)).contents?.[0]?.parts ?? []) as J[]).map((p) => p.text ?? "").join(""); } catch { /* 글이 아니면 기본 답 */ }
  return text.includes(IQ_MARK) ? "```json\n" + JSON.stringify(QS) + "\n```" : '{"fixes":[]}';
}

export function admWorld({ W, sql, S, C, mark, ws = "weiz" }: AdmWorldIn) {
  const ok200 = (r: R, m = "") => { deepStrictEqual(r.status, 200, `${m} ${JSON.stringify(r.json)}`); return r.json; };
  const A: J = {}; // 만든 자료 번호
  const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  /** 작업이 끝날 때까지(다른 센터 판의 DB 지문이 뒤에서 도는 작업에 흔들리지 않게 준비에서 모두 끝낸다) */
  async function wait(action: string, b: J): Promise<J> {
    for (let i = 0; i < 200; i++) {
      const j = ok200(await W("owner", action, b), action).job;
      if (!["queued", "running"].includes(j.status)) return j;
      await sleep(50);
    }
    throw new Error(`${action} 작업이 끝나지 않음`);
  }
  /** 이 센터 가상 학생 하나 + 입시 등록(2028) */
  async function student(suffix: string) {
    const id = ok200(await W("owner", "studentSave", { name: mark + suffix, center_id: C.A, school_name: "가상중학교" }), suffix).id as string;
    ok200(await W("owner", "studentTrackSave", { student_id: id, school_year: 2028 }), `${suffix} 입시 등록`);
    const [t] = await sql`select id::int as id from people.student_tracks where student_id = ${id} limit 1`;
    return { id, track: t.id as number };
  }
  /** 올리기 앞 두 단계(주소 → 저장소에 그대로 PUT). 등록(admRecordAdd)은 부르는 쪽이 */
  async function put(sid: string) {
    const pdf = new TextEncoder().encode("%PDF-1.4 가상 생기부");
    const u = ok200(await W("owner", "admUploadUrl", { student_id: sid, stage: "B", size: pdf.length }), "올릴 주소");
    deepStrictEqual((await fetch(u.url, { method: "PUT", body: pdf, headers: { "content-type": "application/pdf", "x-upsert": "false" } })).status, 200, "저장소에 올림");
    return u.path as string;
  }
  const profVer = async (tid: number) => Number((await sql`select ver from admission.profiles where track_id = ${tid}`)[0]?.ver ?? 0);
  const trackVer = async (tid: number) => Number((await sql`select ver from people.student_tracks where id = ${tid}`)[0].ver);

  async function setup() {
    // AI 키 · 지시문(가짜 AI 만 부름 — 밖으로 나가지 않음)
    await sql`insert into core.settings (key, value) values ('gemini_key', '"perm-test-key"'::jsonb), ('gemini_model', '"perm-test-model"'::jsonb)
      on conflict (key) do update set value = excluded.value`;
    const P: J = { pdf: "가상 PDF 지시문", advice: "ADVICE {{PLAN}} 값={{PAYLOAD}}", essay_help: "가상 지시문 essay_help", essay_check: "가상 지시문 essay_check",
      iq_ps: `${IQ_MARK} 가상 지시문 iq_ps`, iq_record: `${IQ_MARK} 가상 지시문 iq_record` };
    for (const k of Object.keys(P)) await sql`insert into ai.prompts (workspace_id, area, key, version, content) values (${ws}, 'admission', ${k}, 1, ${P[k]})`;

    // ① 자소서 · 예상질문 · 링크 · 합불: 준비에서 이미 등록한 가상 학생(S.stu · S.track)
    const tid = Number(S.track);
    ok200(await W("owner", "admEssaySchoolSave", { school_name: SCH, school_year: "", include_spaces: true, questions: [{ label: Q1, content: "가상 지원 동기 문항", limit_chars: 60, details: [] }] }), "문항");
    ok200(await W("owner", "admProfileSave", { track_id: tid, target_school: SCH, ver: 0 }), "지원학교");
    A.link = ok200(await W("owner", "admLink", { track_id: tid }), "학생 링크").token;
    ok200(await W("owner", "admEssaySave", { track_id: tid, base: 0, items: [{ school: SCH, label: Q1, content: TXT }] }), "자소서 글");
    ok200(await W("owner", "stuEssaySubmit", { link: A.link, school: SCH }), "최종 제출(반려 대조용)");
    A.essayJob = ok200(await W("owner", "admEssayAi", { track_id: tid, school: SCH, label: Q1, kind: "checklist", text: TXT, req: "perm-setup-essay" }), "자소서 AI").job_id;
    deepStrictEqual((await wait("admEssayAiJob", { track_id: tid, job_id: A.essayJob })).status, "done", "자소서 AI 끝");
    A.annot = ok200(await W("owner", "admAnnotSave", { track_id: tid, school: SCH, label: Q1, quote: "탐구를", occurrence: 0, color: "red", memo: "가상 첨삭" }), "자소서 첨삭").id;
    A.iqJob = ok200(await W("owner", "admIqAi", { track_id: tid, kind: "ps", req: "perm-setup-iq" }), "예상질문").job_id;
    deepStrictEqual((await wait("admIqAiJob", { track_id: tid, job_id: A.iqJob })).status, "done", "예상질문 끝");
    ok200(await W("owner", "stuIqSave", { link: A.link, kind: "ps", items: [{ title: T1, answer: AN1 }] }), "학생 답");
    A.iqAnnot = ok200(await W("owner", "admIqAnnotSave", { track_id: tid, kind: "ps", question_title: T1, quote: "답 하나", occurrence: 0, color: "red", memo: "가상 답 첨삭" }), "답 첨삭").id;
    // 생기부 기반 예상질문 대조(admIqAi kind record)가 쓸 글자로 바꾼 생기부(파일 없이 글자만 — admission_iq_test.ts 와 같음)
    await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${S.stu}, 'ALL', '가상 생기부 글자: 가상 탐구 활동', now(), 'gasang.pdf')`;

    // ② 생기부 파일 · 작업 · 진단: 따로 둔 가상 학생(조언 다시 만들기 작업이 돌아도 다른 동작이 막히지 않게)
    const rec = await student("진단");
    A.recStu = rec.id;
    const add = ok200(await W("owner", "admRecordAdd", { student_id: rec.id, stage: "B", path: await put(rec.id) }), "생기부 올리기");
    A.recFile = add.record_file_id; A.recJob = add.job_id;
    deepStrictEqual((await wait("admJobGet", { job_id: A.recJob })).status, "done", "글자로 바꾸기 끝");
    // 진단은 6-2 계산으로 바로 넣음(admission_api_test.ts 가 서버 진단 = 이 계산임을 따로 봄). D1 = 보기 · 조언, D2 = 숨기기
    const ex = makeExtract(rng(63), true), sc = { ...scoreByStage(ex, "B", DEFAULT_SCORING), gate: gateByStage(ex, "B") };
    for (const k of ["diag", "diagHide"]) {
      const [d] = await sql`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, gate_status, extracted_json, scores_json, created_by)
        values (${rec.id}, ${A.recFile}, 'record', 'B', ${sc.currentTotal}, ${sc.gate.status}, ${sql.json(ex)}, ${sql.json(JSON.parse(JSON.stringify(sc)))}, 'owner@test.kr') returning id::int as id`;
      A[k] = d.id;
    }
    // 원본 PDF 숨기기 대조용 파일(작업 · 진단이 걸리지 않은 파일, 글자만)
    const [f2] = await sql`insert into admission.record_files (student_id, stage, parsed_text, parsed_at, file_name) values (${rec.id}, 'B', '가상 생기부 글자 둘', now(), 'gasang2.pdf') returning id::int as id`;
    A.hideFile = f2.id;

    // ③ 올리기 등록 · 올릴 주소 · 입시 관리 끝내기: 각각 따로 둔 가상 학생(작업 · 끝냄이 다른 동작에 닿지 않게)
    const up = await student("올리기");
    A.upStu = up.id; A.upPath = await put(up.id); // 대조가 등록할 파일(저장소에만 있고 목록에는 아직 없음)
    A.urlStu = (await student("주소")).id;
    A.hideTrack = (await student("끝냄")).track;
  }

  /** 동작마다 요청 모양(부를 때 만듦 — 대조가 앞에서 바꾼 ver 등을 지금 값으로) */
  const tid = () => Number(S.track);
  const BODY: Record<string, () => J | Promise<J>> = {
    admRecordAdd: () => ({ student_id: A.upStu, stage: "B", path: A.upPath }),
    admUploadUrl: () => ({ student_id: A.urlStu, stage: "B", size: 100 }),
    admJobGet: () => ({ job_id: A.recJob }),
    admDiagGet: () => ({ diagnosis_id: A.diag }),
    admReport: () => ({ diagnosis_id: A.diag, mode: "parent" }),
    admAdviceRedo: () => ({ diagnosis_id: A.diag }),
    admDiagHide: () => ({ diagnosis_id: A.diagHide, hidden: true }),
    admRecordHide: () => ({ record_file_id: A.hideFile, hidden: true }),
    admAnnotSave: () => ({ track_id: tid(), school: SCH, label: Q1, quote: "문장입니다", occurrence: 0, color: "green", memo: "가상 대조 첨삭" }),
    admAnnotDelete: () => ({ track_id: tid(), id: A.annot }),
    admEssayAi: () => ({ track_id: tid(), school: SCH, label: Q1, kind: "help", text: TXT, req: "perm-ctl-essay" }),
    admEssayAiJob: () => ({ track_id: tid(), job_id: A.essayJob }),
    admEssayAiReset: () => ({ track_id: tid(), school: SCH, label: Q1, kind: "checklist" }),
    admEssayUnlock: () => ({ track_id: tid(), school: SCH }),
    admIqAi: () => ({ track_id: tid(), kind: "record", req: "perm-ctl-iq" }),
    admIqAiJob: () => ({ track_id: tid(), job_id: A.iqJob }),
    admIqReset: () => ({ track_id: tid(), kind: "ps" }),
    admIqAnnotSave: () => ({ track_id: tid(), kind: "ps", question_title: T1, quote: "가상", occurrence: 0, color: "green", memo: "가상 대조 답 첨삭" }),
    admIqAnnotDelete: () => ({ track_id: tid(), id: A.iqAnnot, ver: 1 }),
    admPassSave: async () => ({ track_id: tid(), key: "result_1st", value: "합", ver: await profVer(tid()) }),
    // 입시 정보 고치기(이 묶음의 자동 모양으로 이미 재던 동작): 준비가 지원학교를 넣었으므로 지금 값 그대로 보내 '바뀐 것 없음'(200)으로 — 자동 모양(지원학교 칸 없음)은 '지원학교 지움'이 되어 ver 없이 409
    admProfileSave: async () => ({ track_id: tid(), school_year: 2028, target_school: SCH, ver: await profVer(tid()) }),
    admHide: async () => ({ track_id: A.hideTrack, hidden: true, track_ver: await trackVer(A.hideTrack) }),
    // 학생 링크(로그인 없음): 링크가 곧 열쇠. 링크의 '마지막 사용' 칸은 1분에 한 번만 고치므로, 부르기 전에 같은 링크로 한 번 불러 두어
    //   그 칸이 부른 계정과 상관없이 바뀌는 것을 '이 센터 자료 바뀜'으로 세지 않게 한다
    stuHome: async () => { await W("owner", "stuHome", { link: A.link }); return { link: A.link }; },
  };
  return { setup, BODY, A };
}
