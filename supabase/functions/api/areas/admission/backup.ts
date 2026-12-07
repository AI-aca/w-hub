// 입시 › 설정 — 엑셀 백업(옛 과학고 '데이터베이스 전체 백업 (CSV)' 표 9종). 품질 고치기 1차(점수표 6절 높음, 작업 카드 6 '중복 정리' 17).
// 원본(2027SCI eb11e38): 관리자 화면의 [백업] → 표 9종(students·personal_statements·teacher_feedbacks·ai_feedback_history·ps_annotations·
//   interview_practice·parsed_records·record_basis·settings)을 CSV 로 내려받음(연락처 포함·누구나).
// W-HUB: 다른 영역의 엑셀 백업(수업 weeklyBackup)과 같은 장치 — 서버는 시트 자료만 주고 파일(.xlsx)은 화면이 공용 web/src/shared/core/xlsx.ts 로 만든다.
//   관리 권한만, 연락처는 넣지 않는다(56번 2-1 4 와 같음). 맡은 센터가 정해진 계정은 그 센터 학생만.
//   자소서·피드백·학생 답 글이 들어가므로 내려받은 사람·시각·시트별 줄 수를 감사 기록에 남긴다(글은 기록에 넣지 않음).
//   엑셀 칸 하나는 32,767자까지라 긴 글은 자르지 않고 옆 칸으로 이어 쓴다('내용 (이어서 2)' …).
//   비밀값(AI 키)·학생 링크 값은 넣지 않는다.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { admWs, AREA, centerIds } from "../../lib/admission_scope.ts";

/** 엑셀 칸 하나에 넣는 글자 수(엑셀 한도 32,767 보다 조금 작게) */
export const CELL_MAX = 32000;
type Cell = string | number | null;

/** 표 → 시트. 긴 글 칸은 자르지 않고 같은 이름의 '이어서' 칸으로 나눈다(칸마다 가장 긴 줄에 맞춰 칸 수를 정함) */
export function sheetOf(name: string, head: string[], rows: Cell[][]): { name: string; rows: Cell[][] } {
  const parts = head.map((_, i) => Math.max(1, ...rows.map((r) => (typeof r[i] === "string" ? Math.ceil((r[i] as string).length / CELL_MAX) : 1))));
  const h: Cell[] = head.flatMap((t, i) => Array.from({ length: parts[i] }, (_, k) => (k ? `${t} (이어서 ${k + 1})` : t)));
  const body = rows.map((r) => r.flatMap((v, i) => Array.from({ length: parts[i] }, (_, k) =>
    typeof v === "string" ? v.slice(k * CELL_MAX, (k + 1) * CELL_MAX) : (k ? null : v))));
  return { name, rows: [h, ...body] };
}

export default [
  defineAction({
    name: "admBackup", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, access }) => {
      admWs(ws);
      const ids = centerIds(access!);
      // 이 계정이 볼 수 있는 입시 등록 줄(학생 × 입시 학년도)
      await tx`create temp table _bk on commit drop as
        select t.id as tid, t.school_year, t.status as track_status, s.id as sid, s.name, s.name_no, s.school_name, s.status as student_status, coalesce(c.name, '') as center
        from people.student_tracks t join people.students s on s.id = t.student_id left join org.centers c on c.id = s.center_id
        where s.workspace_id = ${ws} and t.track = 'sci' and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))`;
      const who = (r: Record<string, unknown>) => (Number(r.name_no) ? `${r.name}${r.name_no}` : String(r.name));
      const stu = await tx`select b.*, coalesce(p.is_reference, false) as ref, coalesce(p.math_teacher, '') as math, coalesce(p.science_teacher, '') as sci,
          coalesce(p.teacher_name, '') as teacher, coalesce(p.result_1st, '') as r1, coalesce(p.result_2nd, '') as r2, coalesce(p.result_final, '') as rf,
          coalesce(p.essay_status, '') as essay_status, coalesce(p.student_memo, '') as smemo, coalesce(p.essay_teacher_lock, false) as lock, coalesce(p.essay_lock_note, '') as note,
          coalesce((select string_agg(x.school_name, ', ' order by x.sort, x.id) from admission.targets x where x.track_id = b.tid), '') as targets
        from _bk b left join admission.profiles p on p.track_id = b.tid order by b.school_year desc, b.name, b.name_no`;
      const essays = await tx`select b.name, b.name_no, b.school_year, e.school_name, e.question_label, e.writer, to_char(e.saved_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, coalesce(e.content, '') as content
        from admission.essays e join _bk b on b.tid = e.track_id order by b.name, b.name_no, b.school_year, e.saved_at, e.id`;
      const fbs = await tx`select b.name, b.name_no, b.school_year, f.school_name, f.question_label, to_char(f.updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, f.feedback
        from admission.essay_feedback f join _bk b on b.tid = f.track_id order by b.name, b.name_no, b.school_year, f.school_name, f.question_label`;
      const ais = await tx`select b.name, b.name_no, b.school_year, a.kind, a.school_name, a.question_label, to_char(a.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, a.body
        from admission.ai_results a join _bk b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.created_at, a.id`;
      const anns = await tx`select b.name, b.name_no, b.school_year, a.school_name, a.question_label, a.quote, a.occurrence, a.color, a.memo, a.created_by_role, to_char(a.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at
        from admission.annotations a join _bk b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.created_at, a.id`;
      const ivs = await tx`select b.name, b.name_no, b.school_year, i.kind, i.base_version, to_char(i.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, i.questions_json::text as q
        from admission.interviews i join _bk b on b.tid = i.track_id order by b.name, b.name_no, b.school_year, i.kind`;
      const ans = await tx`select b.name, b.name_no, b.school_year, a.kind, a.question_title, to_char(a.updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, a.answer
        from admission.interview_answers a join _bk b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.kind, a.question_title`;
      // 생기부 파일·진단은 학생에 붙는다(등록 줄이 아님) — 이 계정이 볼 수 있는 입시 학생 것만
      const files = await tx`select s.name, s.name_no, f.stage, f.file_name, to_char(f.uploaded_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, f.status, coalesce(f.parsed_text, '') as text
        from admission.record_files f join (select distinct sid, name, name_no from _bk) s on s.sid = f.student_id order by s.name, s.name_no, f.uploaded_at, f.id`;
      const diags = await tx`select s.name, s.name_no, d.stage, d.engine, d.total::float8 as total, d.gate_status, d.missing_terms, d.status, to_char(d.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at,
          coalesce(d.report_md, '') as report, d.extracted_json::text as ex
        from admission.diagnoses d join (select distinct sid, name, name_no from _bk) s on s.sid = d.student_id order by s.name, s.name_no, d.created_at, d.id`;
      const qs = await tx`select e.school_name, e.school_year, e.include_spaces, q.label, q.content, q.limit_chars,
          coalesce((select string_agg(d.title || coalesce(' (' || d.limit_chars || '자)', ''), ' / ' order by d.sort, d.id) from admission.essay_question_details d where d.question_id = q.id), '') as details
        from admission.essay_schools e join admission.essay_questions q on q.school_id = e.id where e.workspace_id = ${ws} order by e.sort, e.school_name, e.school_year, q.sort, q.id`;
      const ST: Record<string, string> = { active: "관리 중", done: "끝냄", archived: "숨김" };
      const yn = (v: unknown) => (v ? "예" : "");
      const KIND: Record<string, string> = { help: "도움받기", checklist: "체크리스트", ps: "자소서", record: "생기부" };
      const sheets = [
        sheetOf("학생", ["학생", "센터", "학교", "입시 학년도", "입시 관리", "학생 상태", "참고용", "지원학교", "수학 담당", "과학 담당", "담당 교사", "1차", "2차", "최종", "자소서 상태", "선생님 잠금", "잠금 메모", "학생 메모"],
          stu.map((r) => [who(r), r.center, r.school_name, r.school_year, ST[r.track_status] ?? r.track_status, r.student_status === "active" ? "사용 중" : "보관", yn(r.ref), r.targets,
            r.math, r.sci, r.teacher, r.r1, r.r2, r.rf, r.essay_status, yn(r.lock), r.note, r.smemo])),
        sheetOf("자소서", ["학생", "입시 학년도", "학교", "문항", "쓴 사람", "저장 시각", "내용"],
          essays.map((r) => [who(r), r.school_year, r.school_name, r.question_label, r.writer, r.at, r.content])),
        sheetOf("피드백", ["학생", "입시 학년도", "학교", "문항", "고친 시각", "피드백"], fbs.map((r) => [who(r), r.school_year, r.school_name, r.question_label, r.at, r.feedback])),
        sheetOf("AI 결과", ["학생", "입시 학년도", "종류", "학교", "문항", "만든 시각", "내용"],
          ais.map((r) => [who(r), r.school_year, KIND[r.kind] ?? r.kind, r.school_name, r.question_label, r.at, r.body])),
        sheetOf("첨삭", ["학생", "입시 학년도", "학교", "문항", "고른 글", "몇 번째", "색", "메모", "쓴 사람", "만든 시각"],
          anns.map((r) => [who(r), r.school_year, r.school_name, r.question_label, r.quote, r.occurrence, r.color, r.memo, r.created_by_role, r.at])),
        sheetOf("예상질문", ["학생", "입시 학년도", "종류", "기준", "만든 시각", "질문(JSON)"], ivs.map((r) => [who(r), r.school_year, KIND[r.kind] ?? r.kind, r.base_version, r.at, r.q])),
        sheetOf("예상질문 답", ["학생", "입시 학년도", "종류", "질문 제목", "고친 시각", "답"], ans.map((r) => [who(r), r.school_year, KIND[r.kind] ?? r.kind, r.question_title, r.at, r.answer])),
        sheetOf("생기부 파일", ["학생", "반영 학기", "파일 이름", "업로드한 시각", "숨김", "바꾼 글자"],
          files.map((r) => [who(r), r.stage, r.file_name, r.at, r.status === "archived" ? "숨김" : "", r.text])),
        sheetOf("진단", ["학생", "반영 학기", "종류", "점수", "내신 관문", "빠진 학기 있음", "숨김", "진단 시각", "옛 과학고 보고서", "근거(JSON)"],
          diags.map((r) => [who(r), r.stage, r.engine === "sci" ? "옛 과학고 채점" : "생기부 진단", r.total, r.gate_status, yn(r.missing_terms), r.status === "archived" ? "숨김" : "", r.at, r.report, r.ex])),
        sheetOf("자소서 문항 설정", ["학교", "학년도", "띄어쓰기 포함", "문항", "문항 내용", "글자 제한", "세부 항목"],
          qs.map((r) => [r.school_name, r.school_year ?? "기본", r.include_spaces ? "예" : "아니오", r.label, r.content, r.limit_chars, r.details])),
      ];
      await log(tx, me.email, "입시 엑셀 백업", { sheets: sheets.map((s) => `${s.name}:${s.rows.length - 1}`) }, ws, AREA);
      return { ok: true, sheets };
    },
  }),
];
