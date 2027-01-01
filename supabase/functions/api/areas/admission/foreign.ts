// 입시 › 외고·국제고(작업공간 B) 생기부 160점 채점 — 저장·보기·점수 근거 카드 4장. 7단계 PR 7-A-2.
//   계산은 lib/admission_foreign.ts 한 곳(원본 calculateRecordScore·generateScoreCardsData 를 떼어 무작위 대조 차이 0 — 7-A-1).
//   저장 = 채점 근거(영어 4학기·국어/사회 동점자 학기·출결·학폭 특기사항, 원본 score_details_json 모양)를 받아 서버가 160점·동점자 글자·🚨 를 계산해
//          admission.diagnoses(engine 'foreign', stage 'ALL') 한 줄로 넣는다. 점수는 화면이 보낸 값을 믿지 않고 늘 서버가 다시 계산한다.
//   입력 확인(PR #120 검수 N-3 ①): 성적은 A~E·'미정'·빈 값만, 출결 4칸은 0~365 정수만(음수·소수·아주 큰 값 거절) — 그래서 total 은 늘 92~160
//     (diagnoses.total 제약 -100~400 을 넘지 않음). 글자 칸은 길이 상한.
//   권한: 저장 = 관리(원본 관리자만 채점), 보기 = 열람 이상. 카드는 관리 = 점수·배점·설명까지, 그 밖 = 근거 문장만(원본 교사 보기, D-12) — 거르기는 서버가 한다.
//     총평(report_md)·성적 누락 표시(missing_terms)는 열람 이상 모두(원본과 같음 — 7-D 검수 M-2, 원본 보고서 머리 경고 642~651줄).
//     총평은 누구에게나 다듬은 글(lib/admission_reporttext.ts cleanReport — 관리자 전용 구역·SYSTEM_DATA·이름 제목·마크다운 기호 지움, PR #132 검수 M-A).
//   AI 자동 채점(7-D, 작업 단계 fo_score — lib/admission_foai.ts)도 같은 줄 모양으로 쌓인다(model 이 있으면 AI 채점 — 이력의 ai 표시).
//   학생 연락처(student_phone, 옛 외고 사이트 script.js 4043 점수 근거 창 머리 '연락처:')는 [연락처] 표와 같은 권한(입력 이상)에게만 보낸다.
//   작업공간 B 만(onlyForeignAdm). 400점 진단·진단지(작업공간 A)는 쓰지 않는다(54번 E-1·E-12).
import { log } from "../../lib/audit.ts";
import { resendOf } from "../../lib/resend.ts";
import { defineAction } from "../../lib/registry.ts";
import { ROLE_RANK } from "../../lib/perm.ts";
import { fail, strIn } from "../../lib/util.ts";
import { admStudent, AREA, contactOf, onlyForeignAdm } from "../../lib/admission_scope.ts";
import { calculateRecordScore, foreignColumns, type ForeignRecord, generateScoreCardsData, plainTie, scoreForeign, scoreText, SEMS, tieBlank } from "../../lib/admission_foreign.ts";
import { cleanReport, type ReportOpt } from "../../lib/admission_reporttext.ts";
import { askCol, ownerAsk } from "../../lib/admission_owner.ts";

/** 총평 다듬기(작업공간 A 와 같은 함수 + 깨진 구역 표시·이름 제목·마크다운 기호까지) */
export const FO_REPORT: ReportOpt = { strict: true, dropTitle: true, plain: true };

const GRADE_OK = ["", "A", "B", "C", "D", "E", "미정"];
/** 출결 한 칸 상한(1년 수업일 수 안쪽). 넘으면 잘못 넣은 값으로 본다 */
export const ATT_MAX = 365;
const ATT_KEYS = ["unexcusedAbsences", "unexcusedLates", "unexcusedEarlyLeaves", "unexcusedResults"] as const;
const ATT_KO: Record<typeof ATT_KEYS[number], string> = { unexcusedAbsences: "미인정 결석", unexcusedLates: "미인정 지각", unexcusedEarlyLeaves: "미인정 조퇴", unexcusedResults: "미인정 결과" };
const SUBJ_KO = { englishGrades: "영어", koreanGrades: "국어", socialGrades: "사회" } as const;

const obj = (v: unknown, what: string): Record<string, unknown> => {
  if (v == null) return {};
  if (typeof v !== "object" || Array.isArray(v)) fail(`${what} 모양이 올바르지 않습니다.`);
  return v as Record<string, unknown>;
};

/** 채점 근거 확인 → 저장할 모양(모르는 칸은 버림). 틀린 값이면 쉬운 말로 거절 */
export function basisIn(raw: unknown): ForeignRecord {
  const b = obj(raw, "채점 근거");
  const out: Record<string, unknown> = {};
  for (const [k, ko] of Object.entries(SUBJ_KO)) {
    const g = obj(b[k], `${ko} 성적`), clean: Record<string, string> = {};
    for (const sem of SEMS) {
      const v = g[sem] == null ? "" : String(g[sem]).trim().toUpperCase();
      if (!GRADE_OK.includes(v === "미정" ? "미정" : v)) fail(`${ko} ${sem} 성적은 A·B·C·D·E 중에서 고르거나 비워 두세요.`);
      if (v) clean[sem] = v;
    }
    out[k] = clean;
  }
  const a = obj(b.attendance, "출결"), att: Record<string, number> = {};
  for (const k of ATT_KEYS) {
    const v = a[k];
    if (v == null || v === "") { att[k] = 0; continue; }
    const n = typeof v === "number" ? v : /^\s*-?\d+\s*$/.test(String(v)) ? Number(v) : NaN;
    if (!Number.isInteger(n) || n < 0 || n > ATT_MAX) fail(`${ATT_KO[k]} 횟수는 0~${ATT_MAX} 사이 정수로 넣으세요.`);
    att[k] = n;
  }
  out.attendance = att;
  const sv = b.schoolViolence == null ? "" : String(b.schoolViolence);
  if (sv.length > 2000) fail("학폭 특기사항은 2,000자까지입니다.");
  out.schoolViolence = sv.trim() || "없음";
  return out as ForeignRecord;
}

export default [
  defineAction({
    // 160점 채점 저장(관리): 근거 → 서버 계산 → 진단 한 줄(지난 결과는 지우지 않고 이력으로 남음, 목록은 가장 최근 것)
    name: "admForeignSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      onlyForeignAdm(ws);
      const s = await admStudent(tx, ws, access!, b.student_id, true);
      const basis = basisIn(b.basis), report = strIn(b.report, 20000, "총평은");
      let fileId: number | null = null;
      if (b.record_file_id != null && b.record_file_id !== "") {
        const n = Number(b.record_file_id);
        const [f] = Number.isSafeInteger(n) ? await tx`select id::int as id from admission.record_files where id = ${n} and student_id = ${s.id} and status = 'active'` : [];
        if (!f) fail("이 학생의 생기부 파일이 아닙니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
        fileId = f.id as number;
      }
      // 다시 보내기(항목 128): 같은 열쇠로 앞서 저장한 채점이 있으면 이력을 한 줄 더 남기지 않고 그 채점을 돌려준다
      const rs = await resendOf(tx, ws, "admForeignSave", b.client_key, me.email);
      if (rs.had) {
        const [o] = await tx`select id::int as id, created_at, total::float8 as total, tb_string, alert from admission.diagnoses where id = ${Number(rs.had)} and student_id = ${s.id}`;
        if (o) return { ok: true, id: o.id, created_at: o.created_at, total: o.total, tb_string: o.tb_string, alert: o.alert, text: scoreText(o.total, o.tb_string, o.alert), again: true };
      }
      const sc = scoreForeign(basis), col = foreignColumns(sc);
      const [d] = await tx`insert into admission.diagnoses (student_id, record_file_id, engine, stage, total, tb_string, alert, extracted_json, scores_json, report_md, created_by, created_by_role)
        values (${s.id}, ${fileId}, 'foreign', 'ALL', ${col.total}, ${col.tb_string}, ${col.alert}, ${tx.json(basis as never)}, ${tx.json(calculateRecordScore(basis) as never)},
                ${report || null}, ${me.email}, ${access!.role}) returning id::int as id, created_at`;
      await rs.keep(d.id as number);
      await log(tx, me.email, "외고 생기부 채점 저장", { student_id: s.id, diagnosis_id: d.id, total: col.total, alert: col.alert }, ws, AREA);
      return { ok: true, id: d.id, created_at: d.created_at, ...col, text: scoreText(col.total, col.tb_string, col.alert) };
    },
  }),

  defineAction({
    // 점수 근거 보기: 그 학생의 160점 채점 이력 + 고른 것(없으면 가장 최근)의 카드 4장
    name: "admForeignGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      onlyForeignAdm(ws);
      const s = await admStudent(tx, ws, access!, b.student_id);
      const list = await tx`select d.id::int as id, d.total::float8 as total, d.tb_string, d.alert, d.missing_terms, d.created_at, coalesce(u.name, '') as by_name, d.model <> '' as ai,
          coalesce((select ${askCol(tx)} from admission.record_files f join people.students s on s.id = f.student_id where f.id = d.record_file_id), false) as owner_ask
        from admission.diagnoses d left join core.users u on u.email = d.created_by
        where d.student_id = ${s.id} and d.engine = 'foreign' and d.status = 'active' order by d.created_at desc, d.id desc`;
      const rows = list.map((r) => ({ id: r.id as number, total: r.total as number | null, tb_string: r.tb_string as string, alert: r.alert as boolean, missing_terms: r.missing_terms === true, created_at: r.created_at, by_name: r.by_name as string, ai: r.ai === true, owner_ask: r.owner_ask === true, text: scoreText(r.total as number | null, String(r.tb_string), r.alert === true) }));
      if (!rows.length) return { ok: true, list: [], basis: null };
      const want = b.diagnosis_id ? Number(b.diagnosis_id) : rows[0].id;
      if (!rows.some((x) => x.id === want)) fail("진단 기록을 찾지 못했습니다. 다시 불러온 뒤 해 주세요.", 404, "not_found");
      const [d] = await tx`select id::int as id, extracted_json, report_md, missing_terms, created_at, record_file_id from admission.diagnoses where id = ${want}`;
      const data = (d.extracted_json ?? {}) as ForeignRecord, sc = scoreForeign(data);
      // 점수가 빈 기록(옮겨 올 때 근거가 비었거나 깨짐): 빈 근거로 다시 셈하면 모두 A 로 채워 160점이 나온다 — 점수도 근거 카드도 지어내지 않는다
      const none = rows.find((x) => x.id === want)!.total == null;
      const cards = none ? [] : plainTie(tieBlank(generateScoreCardsData(data, sc), sc.tbSequence));
      const admin = ROLE_RANK[access!.role] >= ROLE_RANK.admin; // 원장(owner) 포함
      return {
        ok: true, list: rows, admin, ...await contactOf(tx, access!, s.id as string),
        basis: {
          id: d.id, created_at: d.created_at, ...(none ? { total: null, tb_string: "", alert: false } : foreignColumns(sc)),
          // 성적 누락: AI 채점(옮겨 온 옛 채점 포함)이 2-1·2-2·3-1 성적 칸을 못 찾음(원본 보고서 머리 경고 — admission_foai.ts missingTerms). 손 채점 줄은 늘 false
          missing_terms: d.missing_terms === true, owner_ask: await ownerAsk(tx, d.record_file_id),
          // 관리 = 점수·배점·설명까지, 그 밖 = 근거 문장만(원본 교사 보기)
          cards: admin ? cards : cards.map((c) => ({ key: c.key, range: c.range, title: c.title, quote: c.quote })),
          // 총평(report_md): 원본처럼 열람 이상 모두 읽는다(7-D 검수 M-2 — 원본 점수 근거 창 'AI 종합 평가 리포트'는 관리자 전용 블록 밖). 채점 입력 칸(input)은 관리만
          // 누구에게나 다듬은 글만(PR #132 검수 M-A): 옮겨 온 옛 보고서의 관리자 전용 구역·SYSTEM_DATA·이름 제목·마크다운 기호를 지움. DB 원문은 그대로
          report: cleanReport(d.report_md ?? "", FO_REPORT),
          ...(admin ? { input: data } : {}),
        },
      };
    },
  }),
];
