// 입시 › 설정 — 엑셀 백업(옛 과학고 '데이터베이스 전체 백업 (CSV)' 표 9종). 품질 고치기 1차(점수표 6절 높음, 작업 카드 6 '중복 정리' 17).
// 원본(옛 과학고 저장소 eb11e38): 관리자 화면의 [백업] → 표 9종(students·personal_statements·teacher_feedbacks·ai_feedback_history·ps_annotations·
//   interview_practice·parsed_records·record_basis·settings)을 CSV 로 내려받음(연락처 포함·누구나).
// W-HUB: 다른 영역의 엑셀 백업(수업 weeklyBackup)과 같은 장치 — 서버는 시트 자료만 주고 파일(.xlsx)은 화면이 공용 web/src/shared/core/xlsx.ts 로 만든다.
//   관리 권한만. 학생 시트에 학생 · 학부모 연락처를 [학생] 정보에 있는 값 그대로 넣는다(원본처럼 — 원장님 12-28, 전에는 뺐음. 수업 백업은 지금처럼 뺌). 맡은 센터가 정해진 계정은 그 센터 학생만.
//   자소서·피드백·학생 답 글이 들어가므로 내려받은 사람·시각·시트별 줄 수를 감사 기록에 남긴다(글은 기록에 넣지 않음).
//   엑셀 칸 하나는 32,767자까지라 긴 글은 자르지 않고 옆 칸으로 이어 쓴다('내용 (이어서 2)' …).
//   비밀값(AI 키)·학생 링크 값은 넣지 않는다.
// 품질 2차(검수 중간 2): 크기 한도. 무거운 글 칸을 읽기 전에 글자 크기(UTF-8 바이트)를 먼저 재고, 한도를 넘으면 글을 자르지 않고
//   학년도별(그래도 크면 학년도 × '자소서 쪽'·'생기부 쪽') 크기를 돌려준다 → 화면이 '학년도를 골라 나눠 내려받으세요'와 나눠 받는 단추를 보인다.
//   한도 근거(보고서): 서버 함수 메모리 256MB·응답까지 시간. 글은 메모리에서 여러 벌(DB 행 · 시트 · JSON 응답, 한글은 UTF-16 으로 1글자 2바이트)이
//   동시에 있으므로 한 번에 다루는 글을 BACKUP_MAX(UTF-8 20MB, 한글 약 670만 자)로 두면 가장 무거운 때도 약 100MB 안쪽이다.
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail } from "../../lib/util.ts";
import { AREA, centerIds, isForeign, trackOfWs } from "../../lib/admission_scope.ts";
import { passWord } from "../../lib/admission_sci.ts";
import { type IqBasis, type IqKind, setKo, splitBasis } from "../../lib/admission_interview.ts";

/** 엑셀 칸 하나에 넣는 글자 수(엑셀 한도 32,767 보다 조금 작게) */
export const CELL_MAX = 32000;
/** 한 번에 내려받는 글 크기 한도(UTF-8 바이트, 위 근거) */
export const BACKUP_MAX = 20 * 1024 * 1024;
/** 나눠 받는 갈래: 자소서 쪽(자소서·피드백·AI 결과·첨삭·예상질문·답·답 첨삭) · 생기부 쪽(생기부 파일·진단) */
export const BACKUP_PARTS = { essay: "자소서 쪽", record: "생기부 쪽" } as const;
type Part = keyof typeof BACKUP_PARTS;
const MB = (n: number) => Math.round((n / 1024 / 1024) * 10) / 10;
type Cell = string | number | null;

/** 표 → 시트(머리 줄 하나). 긴 글 칸은 자르지 않고 같은 이름의 '이어서' 칸으로 나눈다(칸마다 가장 긴 줄에 맞춰 칸 수를 정함) */
export function sheetOf(name: string, head: string[], rows: Cell[][]): { name: string; rows: Cell[][]; head: number } {
  const parts = head.map((_, i) => Math.max(1, ...rows.map((r) => (typeof r[i] === "string" ? Math.ceil((r[i] as string).length / CELL_MAX) : 1))));
  const h: Cell[] = head.flatMap((t, i) => Array.from({ length: parts[i] }, (_, k) => (k ? `${t} (이어서 ${k + 1})` : t)));
  const body = rows.map((r) => r.flatMap((v, i) => Array.from({ length: parts[i] }, (_, k) =>
    typeof v === "string" ? v.slice(k * CELL_MAX, (k + 1) * CELL_MAX) : (k ? null : v))));
  return { name, rows: [h, ...body], head: 1 }; // head = 머리 줄 수(화면 xlsx.ts 가 굵게 · 틀 고정)
}

export default [
  defineAction({
    name: "admBackup", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const track = trackOfWs(ws), fo = isForeign(ws);
      const ids = centerIds(access!);
      const year = b.school_year == null || b.school_year === "" ? null : Number(b.school_year);
      if (year !== null && !Number.isSafeInteger(year)) fail("학년도를 고르세요.");
      const part = b.part == null || b.part === "" ? null : String(b.part) as Part;
      if (part !== null && !(part in BACKUP_PARTS)) fail("나눠 받을 갈래를 고르세요.");
      // 이 계정이 볼 수 있는 입시 등록 줄(학생 × 입시 학년도). 학년도를 고르면 그 학년도만
      await tx`create temp table _bk on commit drop as
        select t.id as tid, t.school_year, t.status as track_status, s.id as sid,
          -- 이름 · 동명 번호가 같은 학생이 또 있으면 이름에 학교 · 센터를 붙인다(이름만 있는 시트에서 두 학생의 줄을 가를 수 없었다)
          case when tw.y then s.name || case when s.name_no > 0 then s.name_no::text else '' end || ' (' || concat_ws(' · ', nullif(s.school_name, ''), c.name) || ')' else s.name end as name,
          case when tw.y then 0 else s.name_no end as name_no, s.school_name, s.status as student_status, coalesce(c.name, '') as center,
          coalesce(s.student_phone, '') as student_phone, coalesce(s.parent_phone, '') as parent_phone
        from people.student_tracks t join people.students s on s.id = t.student_id left join org.centers c on c.id = s.center_id
          cross join lateral (select exists (select 1 from people.students o where o.workspace_id = s.workspace_id and o.name = s.name and o.name_no = s.name_no and o.id <> s.id) as y) tw
        where s.workspace_id = ${ws} and t.track = ${track} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))`;
      // 크기 재기(글은 읽지 않음): 학년도마다 자소서 쪽 · 생기부 쪽. 생기부 파일·진단은 학생에 붙으므로 두 학년도에 등록된 학생은 두 학년도 모두에 들어간다
      const size = await tx`select b.school_year,
          sum(coalesce((select sum(octet_length(coalesce(e.content, ''))) from admission.essays e where e.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(coalesce(f.feedback, ''))) from admission.essay_feedback f where f.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(coalesce(a.body::text, ''))) from admission.ai_results a where a.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(coalesce(a.quote, '')) + octet_length(coalesce(a.memo, ''))) from admission.annotations a where a.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(coalesce(i.questions_json::text, ''))) from admission.interviews i where i.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(coalesce(a.answer, ''))) from admission.interview_answers a where a.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(a.question_title) + octet_length(a.quote) + octet_length(a.memo)) from admission.interview_annotations a where a.track_id = b.tid), 0)
            + coalesce((select sum(octet_length(a.answer)) from admission.assignment_answers a where a.track_id = b.tid), 0))::float8 as essay,
          sum(coalesce((select sum(octet_length(coalesce(f.parsed_text, ''))) from admission.record_files f where f.student_id = b.sid), 0)
            + coalesce((select sum(octet_length(coalesce(d.report_md, '')) + octet_length(coalesce(d.extracted_json::text, ''))) from admission.diagnoses d where d.student_id = b.sid), 0))::float8 as record
        from _bk b group by b.school_year order by b.school_year desc`;
      const years = size.map((r) => ({ school_year: r.school_year as number, essay: Number(r.essay), record: Number(r.record) }));
      // 고른 범위의 생기부 쪽은 학생마다 한 번만 센다(두 학년도에 등록된 학생을 학년도별 합으로 더하면 두 번 세져 '전체'가 실제보다 커 보였다 — 검수 Tz4K 1-3 낮음)
      const [rec] = part === "essay" ? [{ record: 0 }] : await tx`select coalesce(sum(
            coalesce((select sum(octet_length(coalesce(f.parsed_text, ''))) from admission.record_files f where f.student_id = b.sid), 0)
            + coalesce((select sum(octet_length(coalesce(d.report_md, '')) + octet_length(coalesce(d.extracted_json::text, ''))) from admission.diagnoses d where d.student_id = b.sid), 0)), 0)::float8 as record
        from (select distinct sid from _bk where ${year === null} or school_year = ${year ?? 0}) b`;
      const chosen = years.filter((y) => year === null || y.school_year === year).reduce((n, y) => n + (part === "record" ? 0 : y.essay), 0) + Number(rec.record);
      if (chosen > BACKUP_MAX) {
        // 글을 자르지 않는다 — 나눠 받을 수 있는 묶음(학년도, 그래도 크면 학년도 × 갈래)과 크기를 알려 준다
        return { ok: true, too_big: true, size_mb: MB(chosen), limit_mb: MB(BACKUP_MAX),
          years: years.map((y) => ({ school_year: y.school_year, mb: MB(y.essay + y.record), essay_mb: MB(y.essay), record_mb: MB(y.record),
            fits: y.essay + y.record <= BACKUP_MAX, essay_fits: y.essay <= BACKUP_MAX, record_fits: y.record <= BACKUP_MAX })) };
      }
      if (year !== null) await tx`create temp table _bky on commit drop as select * from _bk where school_year = ${year}`;
      const BK = year !== null ? tx`_bky` : tx`_bk`;
      const E = part !== "record", R = part !== "essay";
      const who = (r: Record<string, unknown>) => (Number(r.name_no) ? `${r.name}${r.name_no}` : String(r.name));
      const stu = await tx`select b.*, coalesce(p.is_reference, false) as ref, coalesce(p.math_teacher, '') as math, coalesce(p.science_teacher, '') as sci,
          coalesce(p.teacher_name, '') as teacher, coalesce(p.class_group, '') as cls, coalesce(p.result_1st, '') as r1, coalesce(p.result_2nd, '') as r2, coalesce(p.result_final, '') as rf,
          coalesce(p.gifted_school, '') as gs, coalesce(p.gifted_1st, '') as g1, coalesce(p.gifted_2nd, '') as g2, coalesce(p.gifted_final, '') as gf,
          coalesce(p.essay_status, '') as essay_status, coalesce(p.gifted_essay_status, '') as gifted_essay_status, coalesce(p.student_memo, '') as smemo, coalesce(p.essay_teacher_lock, false) as lock, coalesce(p.essay_lock_note, '') as note,
          coalesce((select string_agg(x.school_name, ', ' order by x.sort, x.id) from admission.targets x where x.track_id = b.tid), '') as targets
        from ${BK} b left join admission.profiles p on p.track_id = b.tid order by b.school_year desc, b.name, b.name_no`;
      const essays = !E ? [] : await tx`select b.name, b.name_no, b.school_year, e.school_name, e.question_label, e.writer, to_char(e.saved_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, coalesce(e.content, '') as content
        from admission.essays e join ${BK} b on b.tid = e.track_id order by b.name, b.name_no, b.school_year, e.saved_at, e.id`;
      const fbs = !E ? [] : await tx`select b.name, b.name_no, b.school_year, f.school_name, f.question_label, to_char(f.updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, f.feedback
        from admission.essay_feedback f join ${BK} b on b.tid = f.track_id order by b.name, b.name_no, b.school_year, f.school_name, f.question_label`;
      const ais = !E ? [] : await tx`select b.name, b.name_no, b.school_year, a.kind, a.school_name, a.question_label, to_char(a.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, a.body
        from admission.ai_results a join ${BK} b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.created_at, a.id`;
      const anns = !E ? [] : await tx`select b.name, b.name_no, b.school_year, a.school_name, a.question_label, a.quote, a.occurrence, a.color, a.memo, a.created_by_role, to_char(a.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at
        from admission.annotations a join ${BK} b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.created_at, a.id`;
      const ivs = !E ? [] : await tx`select b.name, b.name_no, b.school_year, i.kind, i.basis, i.base_version, to_char(i.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, i.questions_json::text as q
        from admission.interviews i join ${BK} b on b.tid = i.track_id order by b.name, b.name_no, b.school_year, i.kind, i.basis desc`;
      const ans = !E ? [] : await tx`select b.name, b.name_no, b.school_year, a.kind, a.basis, a.question_title, to_char(a.updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, a.answer
        from admission.interview_answers a join ${BK} b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.kind, a.basis desc, a.question_title`;
      // 예상질문 답 첨삭(6-14, 0022): 자소서 첨삭 시트와 같은 칸. 쓴 사람 = 단 계정(옛 자료에서 옮긴 줄은 옮기기 표시)
      const ians = !E ? [] : await tx`select b.name, b.name_no, b.school_year, a.kind, a.basis, a.question_title, a.quote, a.occurrence, a.color, a.memo, a.created_by, to_char(a.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at
        from admission.interview_annotations a join ${BK} b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.kind, a.question_title, a.created_at, a.id`;
      // 외고·국제고 공통과제 답(7단계, 0023): 등록 줄(학생 × 입시 학년도)에 붙음. 작업공간 A에는 없음
      const asg = !E || !fo ? [] : await tx`select b.name, b.name_no, b.school_year, a.label, to_char(a.updated_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, a.answer
        from admission.assignment_answers a join ${BK} b on b.tid = a.track_id order by b.name, b.name_no, b.school_year, a.label`;
      // 모의면접 일정은 학생에 붙는다(그 학년도 등록을 바꾼 학생의 칸도 남도록) — 이 계정이 볼 수 있는 학생 것만
      const mocks = !E ? [] : await tx`select s.name, s.name_no, d.school_year, d.kind, to_char(d.day_date, 'YYYY-MM-DD') as day, d.category, m.slot_time, m.interviewer, m.round
        from admission.mock_interview_slots m join admission.mock_interview_days d on d.id = m.day_id join (select distinct sid, name, name_no from _bk) s on s.sid = m.student_id
        where m.workspace_id = ${ws} and (${year === null} or d.school_year = ${year ?? 0}) order by d.day_date, m.slot_time, m.interviewer, m.id`;
      const cqs = !E || !fo ? [] : await tx`select school_year, school_name, question from admission.common_interview_questions
        where workspace_id = ${ws} and (${year === null} or school_year = ${year ?? 0}) order by school_year desc, school_name, sort_order, id`;
      const tasks = !E || !fo ? [] : await tx`select school_year, label, content from admission.assignments
        where workspace_id = ${ws} and (${year === null} or school_year = ${year ?? 0}) order by school_year desc, sort, id`;
      // 생기부 파일·진단은 학생에 붙는다(등록 줄이 아님) — 이 계정이 볼 수 있는 입시 학생 것만
      const files = !R ? [] : await tx`select s.name, s.name_no, f.stage, f.file_name, to_char(f.uploaded_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at, f.status, coalesce(f.parsed_text, '') as text
        from admission.record_files f join (select distinct sid, name, name_no from ${BK}) s on s.sid = f.student_id order by s.name, s.name_no, f.uploaded_at, f.id`;
      const diags = !R ? [] : await tx`select s.name, s.name_no, d.stage, d.engine, d.total::float8 as total, case when d.scores_json->'gate'->>'counted' = '0' then '성적 없음' else d.gate_status end as gate_status, d.missing_terms, d.status, to_char(d.created_at at time zone 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS') as at,
          coalesce(d.report_md, '') as report, d.extracted_json::text as ex
        from admission.diagnoses d join (select distinct sid, name, name_no from ${BK}) s on s.sid = d.student_id order by s.name, s.name_no, d.created_at, d.id`;
      const qs = await tx`select e.school_name, e.school_year, e.include_spaces, q.label, q.content, q.limit_chars,
          coalesce((select string_agg(d.title || coalesce(' (' || d.limit_chars || '자)', ''), ' / ' order by d.sort, d.id) from admission.essay_question_details d where d.question_id = q.id), '') as details
        from admission.essay_schools e join admission.essay_questions q on q.school_id = e.id where e.workspace_id = ${ws} order by e.sort, e.school_name, e.school_year, q.sort, q.id`;
      const ST: Record<string, string> = { active: "관리 중", done: "끝냄", archived: "숨김" };
      const yn = (v: unknown) => (v ? "예" : "");
      const KIND: Record<string, string> = { help: "도움받기", checklist: "체크리스트", ps: "자소서", record: "생기부" };
      // 예상질문 종류 칸: 작업공간 A 생기부 기반은 기준까지('생기부(영재학교용)' · '생기부(과학고용)', 항목 116 (나)) — 두 묶음이 섞이지 않게.
      //   자소서 기반은 영재학교용 묶음만 '자소서(영재학교용)'(두 학교 학생의 과학고용 묶음은 '자소서' — 학생마다 학교를 다시 읽지 않음)
      const iqKo = (r: { kind: string; basis: string }) => (splitBasis(ws, r.kind as IqKind) || (r.kind === "ps" && r.basis === "gifted") ? setKo(ws, r.kind as IqKind, r.basis as IqBasis) : KIND[r.kind] ?? r.kind);
      // 질문 제목 앞 그림 글자는 엑셀에서만 뗀다(화면 nopic.ts 와 같은 까닭). 저장된 제목은 학생 답을 질문에 잇는 열쇠라 그대로 둔다
      const qt = (r: { question_title?: unknown }) => String(r.question_title ?? "").replace(/^📝\s*/u, "");
      const pw = (...v: unknown[]) => v.map((x) => passWord(String(x))); // 합불은 화면과 같은 낱말(합격 · 불합격 · 발표 전). 넣지 않은 칸은 빈 채로
      const all = [
        // 작업공간 B 는 그 화면의 칸으로(과학고 · 영재학교 이름의 빈 칸이 나오고 학급이 없었다). 합불은 서류 · 최종 두 칸
        fo ? sheetOf("학생", ["학생", "학교", "학생 연락처", "학부모 연락처", "학급", "입시 학년도", "입시 관리", "학생 상태", "참고용", "지원학교", "담당 선생님", "서류 전형", "최종 합격", "자소서 상태", "학생이 못 고치게 함", "학생에게 보일 메모", "학생 메모"],
          stu.map((r) => [who(r), r.school_name, String(r.student_phone), String(r.parent_phone), r.cls, r.school_year, ST[r.track_status] ?? r.track_status, r.student_status === "active" ? "명단에 있음" : "명단에서 뺌", yn(r.ref), r.targets,
            r.teacher, ...pw(r.r1, r.rf), r.essay_status, yn(r.lock), r.note, r.smemo])) : sheetOf("학생", ["학생", "센터", "학교", "학생 연락처", "학부모 연락처", "입시 학년도", "입시 관리", "학생 상태", "참고용", "영재학교 지원학교", "과학고 지원학교", "수학 담당", "과학 담당", "담당 선생님",
          "영재학교 1차", "영재학교 2차", "영재학교 최종", "과학고 1차", "과학고 2차", "과학고 최종", "자소서 상태", "영재학교 자소서 상태", "학생이 못 고치게 함", "학생에게 보일 메모", "학생 메모"],
          stu.map((r) => [who(r), r.center, r.school_name, String(r.student_phone), String(r.parent_phone), r.school_year, ST[r.track_status] ?? r.track_status, r.student_status === "active" ? "명단에 있음" : "명단에서 뺌", yn(r.ref), r.gs, r.targets,
            r.math, r.sci, r.teacher, ...pw(r.g1, r.g2, r.gf, r.r1, r.r2, r.rf), r.essay_status, r.gs ? r.gifted_essay_status : "", yn(r.lock), r.note, r.smemo])),
        sheetOf("자소서", ["학생", "입시 학년도", "학교", "문항", "쓴 사람", "저장 시각", "내용"],
          essays.map((r) => [who(r), r.school_year, r.school_name, r.question_label, r.writer, r.at, r.content])),
        sheetOf("피드백", ["학생", "입시 학년도", "학교", "문항", "고친 시각", "피드백"], fbs.map((r) => [who(r), r.school_year, r.school_name, r.question_label, r.at, r.feedback])),
        sheetOf("AI 결과", ["학생", "입시 학년도", "종류", "학교", "문항", "만든 시각", "내용"],
          ais.map((r) => [who(r), r.school_year, KIND[r.kind] ?? r.kind, r.school_name, r.question_label, r.at, r.body])),
        sheetOf("첨삭", ["학생", "입시 학년도", "학교", "문항", "고른 글", "몇 번째", "색", "메모", "쓴 사람", "만든 시각"],
          anns.map((r) => [who(r), r.school_year, r.school_name, r.question_label, r.quote, r.occurrence, r.color, r.memo, r.created_by_role, r.at])),
        sheetOf("예상질문", ["학생", "입시 학년도", "종류", "기준", "만든 시각", "질문(JSON)"], ivs.map((r) => [who(r), r.school_year, iqKo(r as never), r.base_version, r.at, r.q])),
        sheetOf("예상질문 답", ["학생", "입시 학년도", "종류", "질문 제목", "고친 시각", "답"], ans.map((r) => [who(r), r.school_year, iqKo(r as never), qt(r), r.at, r.answer])),
        sheetOf("예상질문 첨삭", ["학생", "입시 학년도", "종류", "질문 제목", "고른 글", "몇 번째", "색", "메모", "쓴 사람", "만든 시각"],
          ians.map((r) => [who(r), r.school_year, iqKo(r as never), qt(r), r.quote, r.occurrence, r.color, r.memo, r.created_by, r.at])),
        ...(fo ? [sheetOf("공통과제 답", ["학생", "입시 학년도", "과제", "고친 시각", "답"], asg.map((r) => [who(r), r.school_year, r.label, r.at, r.answer]))] : []),
        sheetOf("모의면접 일정", ["학생", "입시 학년도", ...(fo ? [] : ["학교 구분"]), "날짜", "구분", "시각", "면접관", "차수"],
          mocks.map((r) => [who(r), r.school_year, ...(fo ? [] : [r.kind === "gifted" ? "영재학교" : "과학고"]), r.day, r.category, r.slot_time, r.interviewer, `${r.round}차`])),
        ...(fo ? [sheetOf("공통면접질문", ["입시 학년도", "지원학교", "질문"], cqs.map((r) => [r.school_year, r.school_name, r.question])),
          sheetOf("공통과제", ["입시 학년도", "과제", "내용"], tasks.map((r) => [r.school_year, r.label, r.content]))] : []),
        sheetOf("생기부 파일", ["학생", "반영 학기", "파일 이름", "업로드한 시각", "숨김", "읽은 글"],
          files.map((r) => [who(r), r.stage, r.file_name, r.at, r.status === "archived" ? "숨김" : "", r.text])),
        // 작업공간 B 의 그 글은 선생님이 쓴 총평(메모 report_md)이다
        sheetOf("진단", ["학생", "반영 학기", "종류", "점수", "내신으로 지원", "빠진 학기 있음", "숨김", "진단 시각", fo ? "총평" : "옛 과학고 보고서", "근거(JSON)"],
          diags.map((r) => [who(r), r.stage, r.engine === "sci" ? "옛 과학고 채점" : r.engine === "foreign" ? "외고 160점 채점" : "생기부 진단", r.total, r.gate_status, yn(r.missing_terms), r.status === "archived" ? "숨김" : "", r.at, r.report, r.ex])),
        sheetOf("자소서 문항 설정", ["학교", "학년도", "띄어쓰기 포함", "문항", "문항 내용", "글자 제한", "세부 항목"],
          qs.map((r) => [r.school_name, r.school_year ?? "기본", r.include_spaces ? "예" : "아니오", r.label, r.content, r.limit_chars, r.details])),
      ];
      // 갈래를 고르면 그 갈래 시트만(학생·자소서 문항 설정 시트는 늘 넣음)
      const ESSAY = ["자소서", "피드백", "AI 결과", "첨삭", "예상질문", "예상질문 답", "예상질문 첨삭", "공통과제 답", "모의면접 일정", "공통면접질문", "공통과제"], RECORD = ["생기부 파일", "진단"];
      const sheets = all.filter((x) => (E || !ESSAY.includes(x.name)) && (R || !RECORD.includes(x.name)));
      // 기록: 누가·언제·무엇(학년도·갈래·시트별 줄 수·글 크기). 글은 넣지 않는다. 실서버에서 크기를 보려고 mb 를 남긴다(검수 중간 2)
      await log(tx, me.email, "입시 엑셀 백업", { sheets: sheets.map((x) => `${x.name}:${x.rows.length - 1}`), school_year: year, part, mb: MB(chosen) }, ws, AREA);
      return { ok: true, sheets, school_year: year, part };
    },
  }),
];
