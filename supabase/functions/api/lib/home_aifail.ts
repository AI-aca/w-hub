// 첫 화면(areas/core/home.ts) 할 일 '실패한 AI 작업' — 실패했고 그 뒤 다시 돌려 성공하지 않은 것(docs/홈화면_조회.md 3절). 선생님이 AI 가 실패한 줄 모르고 지나가지 않게.
//   읽는 곳(쓰기 0): core.jobs(생기부 글자 바꾸기·진단·자동 채점·조언, 자소서 AI, 예상질문, 합격 사례) · exam_analysis.ai_runs(시험지 분석 — 쪽만 실패하면 작업은 'done' 이고
//     까닭은 분석 줄에 남는다) · assess.item_scores.ai_failed(온라인 진단 제출 뒤 자동 채점 — 작업 표를 쓰지 않는다).
//     온라인 진단의 코멘트 AI·문항 보조 AI 는 누른 자리에서 바로 답하고 실패를 저장하지 않아 여기에 없다.
//   실패 = status failed · 진단은 됐는데 조언만 못 만든 것(result.advice = failed) · 소식이 끊긴 채 남은 작업(STEP_LIMIT_MIN 지남 — 아무도 화면을 열지 않으면 failed 로 바뀌지 않는다).
//   빠지는 것 = 같은 대상에 더 나중 작업이 있음(성공·진행 중이면 할 일 아님, 또 실패했으면 그 새 줄 하나만) · 끝낸 등록·보관 학생·최종 결과가 정해진 학생(doneTracks) ·
//     숨긴 생기부 파일·목록에서 숨긴 학생 · 입시 관리를 끈 학생의 자소서·면접(서버가 AI 를 막음) · 취소한 분석.
//   범위 = 영역 권한·열림(A = menuAreas 결과) + 센터(학생의 센터 · 학교의 센터). 내가 돌린 것도 지금 권한·센터 밖이면 주지 않는다. 합격 사례는 그 화면처럼 센터 제한 없는 관리만,
//     온라인 진단 채점은 그 화면처럼 입력 권한만. can = 이 계정이 다시 돌릴 수 있는가(그 AI 시작 동작의 need 와 같음).
import type { Tx } from "./db.ts";
import { type AreaAccess, type Need, ROLE_RANK } from "./perm.ts";
import { AREA as ADM, centerIds, trackOfWs } from "./admission_scope.ts";
import { doneTracks } from "./admission_done.ts";
import { STEP_LIMIT_MIN } from "./admission_job.ts";
import { AREA as EXAM } from "./exam_ai_run.ts";
import { runStuck } from "./exam_ai_stuck.ts";
import { AI_JOB, AI_KO } from "./admission_essayai.ts";
import { IQ_JOB, type IqBasis, setKo } from "./admission_interview.ts";
import { type Go } from "./home_recent.ts";
import { tagged } from "./same_name.ts";
import { tagsFor } from "./same_tag.ts";

export interface AiFail { text: string; sub: string; go: Go; at: Date; can: boolean }
interface Job {
  id: string; kind: string; status: string; error: string; stale: boolean; advice: boolean; created_at: Date; at: Date;
  student: string; file: string; stage: string; diag: string; track: string; school: string; label: string; basis: string; split: boolean; ex: string;
}
const CUT = "중간에 끊겨 멈췄습니다";
const DIAG = ["record_diag", "record_fo"], IQ: string[] = [IQ_JOB.ps, IQ_JOB.record], ESSAY: string[] = [AI_JOB.help, AI_JOB.checklist];

/** 'MM-DD HH:MM'(한국 시각) */
const when = (d: Date) => new Date(d.getTime() + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ");
/** 까닭 한 마디: 첫 문장만(뒤의 '어디를 누르세요'는 그 화면에 있음), 60자까지 */
export const oneWord = (msg: string): string => {
  const s = (msg.trim().split(/(?<=[.!?])\s+/)[0] ?? "").replace(/\.$/, "");
  return !s ? "까닭이 남지 않았습니다" : s.length > 60 ? `${s.slice(0, 59)}…` : s;
};
const can = (a: AreaAccess, need: Need) => ROLE_RANK[a.role] >= ROLE_RANK[need];

/** 더 나중 작업 j 가 실패 b 를 대신하는가(같은 대상을 다시 돌린 것). 생기부는 같은 파일이거나 같은 반영 학기(잘못 올린 파일 대신 새 파일을 올린 경우) */
function covers(j: Job, b: Job): boolean {
  if (j.id === b.id || j.created_at <= b.created_at || j.status === "stopped") return false;
  const doc = !!b.student && j.student === b.student && (j.file === b.file || j.stage === b.stage);
  if (b.kind === "record_advice" || b.advice) return (j.kind === "record_advice" && j.diag === b.diag) || (doc && DIAG.includes(j.kind));
  if (DIAG.includes(b.kind)) return doc && DIAG.includes(j.kind);
  if (b.kind === "record_parse") return doc && (j.kind === "record_parse" || DIAG.includes(j.kind));
  if (b.ex) return j.ex === b.ex && (j.kind === b.kind || (b.kind === "ex_parse" && j.kind === "ex_extract"));
  return j.kind === b.kind && j.track === b.track && j.school === b.school && j.label === b.label && j.basis === b.basis;
}

/** 입시: 생기부 · 자소서 · 예상질문 · 합격 사례 */
async function admissionFails(tx: Tx, ws: string, acc: AreaAccess): Promise<AiFail[]> {
  const cols = tx`j.id::text as id, j.kind, j.status, coalesce(j.error, '') as error, j.created_at, coalesce(j.finished_at, j.heartbeat_at, j.created_at) as at,
    (j.status in ('queued', 'running') and coalesce(j.heartbeat_at, j.started_at, j.created_at) < now() - make_interval(mins => ${STEP_LIMIT_MIN})) as stale,
    (j.status = 'done' and coalesce(j.result->>'advice', '') = 'failed') as advice, coalesce(j.target->>'student_id', '') as student, coalesce(j.target->>'record_file_id', '') as file,
    coalesce(j.target->>'stage', '') as stage, coalesce(j.result->>'diagnosis_id', j.target->>'diagnosis_id', '') as diag, coalesce(j.target->>'track_id', '') as track,
    coalesce(j.target->>'school', '') as school, coalesce(j.target->>'label', '') as label, coalesce(j.target->>'basis', '') as basis, coalesce(j.target->>'split', '') = 'true' as split,
    coalesce(j.target->>'exemplar_file_id', '') as ex`;
  const bad = await tx<Job[]>`select * from (select ${cols} from core.jobs j where j.workspace_id = ${ws} and j.area = ${ADM}) x where x.status = 'failed' or x.stale or x.advice`;
  if (!bad.length) return [];
  const from = bad.reduce((a, b) => (b.created_at < a ? b.created_at : a), bad[0].created_at);
  const later = await tx<Job[]>`select ${cols} from core.jobs j where j.workspace_id = ${ws} and j.area = ${ADM} and j.created_at >= ${from}`;
  const open = bad.filter((b) => !later.some((j) => covers(j, b)));

  // 학생·등록: 볼 수 있는 센터만, 끝난 것은 뺌
  const ids = centerIds(acc), uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const tracks = await tx`select t.id::int as id, t.id::text as key, s.id::text as student, s.name, s.name_no, t.status, coalesce(p.work_manage, true) as manage, p.diag_hidden_at is not null as hidden
    from people.student_tracks t join people.students s on s.id = t.student_id left join admission.profiles p on p.track_id = t.id
    where s.workspace_id = ${ws} and t.track = ${trackOfWs(ws)} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
      and (s.id::text = any(${uniq(open.map((b) => b.student))}::text[]) or t.id::text = any(${uniq(open.map((b) => b.track))}::text[]))
    order by t.school_year desc, t.id desc`;
  const done = await doneTracks(tx, ws, tracks.map((t) => t.id as number)), tags = await tagsFor(tx, tracks, "student");
  // 생기부는 학생의 일: 관리 중인 등록 가운데 가장 큰 입시 학년도 줄로 본다(홈 '진단 전'·생기부 목록과 같은 줄)
  const ofStudent = (sid: string) => tracks.find((t) => t.student === sid && t.status === "active");
  const files = new Map((await tx`select f.id::text as id, f.status, f.parsed_text is not null as text from admission.record_files f where f.id::text = any(${uniq(open.map((b) => b.file))}::text[])`)
    .map((f) => [f.id as string, f]));
  const diags = await tx`select d.id::text as id, d.student_id::text as student, coalesce(d.record_file_id::text, '') as file, d.stage, d.status, d.created_at from admission.diagnoses d
    where d.student_id::text = any(${uniq(open.map((b) => b.student))}::text[])`;
  const wide = ids === null && can(acc, "admin"), exIds = wide ? uniq(open.map((b) => b.ex)) : [];
  const exs = new Map((exIds.length ? await tx`select f.id::text as id, f.display_name, f.school_name from admission.exemplar_files f
      where f.workspace_id = ${ws} and f.status = 'active' and f.id::text = any(${exIds}::text[])` : []).map((f) => [f.id as string, f]));

  const out: AiFail[] = [];
  for (const b of open) {
    const add = (what: string, who: string, go: Go, need: Need) =>
      out.push({ text: `${what} · ${who}`, sub: `${when(b.at)} · ${b.stale ? CUT : oneWord(b.advice ? "진단은 저장했고 조언만 만들지 못했습니다" : b.error)}`, go, at: b.at, can: can(acc, need) });
    if (b.ex) {
      const f = exs.get(b.ex);
      if (f) add(b.kind === "ex_parse" ? "합격 사례 글자로 바꾸기" : "합격 사례 뽑기", String(f.display_name || f.school_name || `${b.ex}번 파일`), { menu: "admission", screen: "exemplars" }, "admin");
    } else if (b.student) {
      const t = ofStudent(b.student), advice = b.kind === "record_advice" || b.advice;
      if (!t || t.hidden || done.has(t.id as number)) continue;
      const f = files.get(b.file);
      if (f && f.status !== "active") continue;
      if (b.kind === "record_parse" && f?.text) continue;
      if (advice && !diags.some((d) => d.id === b.diag && d.status === "active")) continue;
      // 그 뒤에 같은 생기부·같은 반영 학기의 진단이 저장됨(손으로 넣은 채점 포함) → 할 일이 아님
      if (!b.advice && diags.some((d) => d.student === b.student && d.status === "active" && d.created_at > b.at && (d.file === b.file || d.stage === b.stage))) continue;
      add(advice ? "생기부 조언" : b.kind === "record_parse" ? "생기부 글자로 바꾸기" : b.kind === "record_fo" ? "생기부 자동 채점" : "생기부 진단", tagged(tags, t.student, t.name),
        { menu: "admission", screen: "student", params: { student_id: b.student } }, b.kind === "record_parse" ? "editor" : "admin");
    } else if (b.track) {
      const t = tracks.find((x) => x.key === b.track);
      if (!t || !t.manage || done.has(t.id as number)) continue;
      const go = (page: string): Go => ({ menu: "admission", screen: "student", params: { student_id: String(t.student), page, track_id: t.id as number } });
      if (ESSAY.includes(b.kind)) add(`자소서 ${AI_KO[b.kind === AI_JOB.help ? "help" : "checklist"]}`, `${tagged(tags, t.student, t.name)} ${b.label}`.trim(), go("essay"), "editor");
      else if (IQ.includes(b.kind)) {
        const kind = b.kind === IQ_JOB.ps ? "ps" : "record", basis: IqBasis = b.basis === "gifted" ? "gifted" : "";
        add(`면접 예상질문 ${b.split ? setKo(ws, kind, basis, true) : setKo(ws, kind, basis)}`, tagged(tags, t.student, t.name), go("interview"), "admin");
      }
    }
  }
  return out;
}

/** 내신 시험지 분석(centers = 분석 화면이 보여 주는 센터) */
async function examFails(tx: Tx, ws: string, acc: AreaAccess, centers: number[]): Promise<AiFail[]> {
  const rows = await tx`select r.status, r.error as run_error, coalesce(j.error, '') as error, j.status in ('queued', 'running') as cut, coalesce(j.finished_at, j.heartbeat_at, j.created_at) as at,
      s.id::int as school_id, s.name as school, s.level, s.center_id::int as center_id, r.school_year, r.subject, r.grade, r.semester, r.period
    from exam_analysis.ai_runs r join core.jobs j on j.id = r.job_id join org.schools s on s.id = r.school_id left join exam_analysis.papers p on p.id = r.paper_id
    where r.workspace_id = ${ws} and s.center_id = any(${centers}::bigint[]) and ${runStuck(tx)}
      and exists (select 1 from exam_analysis.subjects x where x.workspace_id = ${ws} and x.active and x.center_id = s.center_id and x.name = r.subject)`;
  return rows.map((r) => ({
    text: `${r.status === "confirmed" ? "문항 분석 총평" : "문항 분석"} · ${r.school} ${r.grade}학년 ${r.subject}`,
    sub: `${r.school_year} ${r.semester}학기 ${r.period} · ${when(r.at)} · ${r.cut ? CUT : oneWord(String(r.run_error || r.error))}`,
    go: { menu: "naesin", screen: "qinput", params: { center_id: r.center_id, school_year: r.school_year, subject: r.subject, level: r.level, school_id: r.school_id, grade: r.grade, exam: `${r.semester}-${r.period}` } },
    at: r.at as Date, can: can(acc, "editor"),
  }));
}

/** 온라인 진단: 제출한 응시의 서술형 자동 채점을 AI 가 하지 못한 것(점수를 넣거나 다시 채점하면 빠짐) */
async function diagFails(tx: Tx, ws: string): Promise<AiFail[]> {
  const rows = await tx`select a.id::int as id, p.id::int as paper_id, p.name as paper, a.taker_name, f.n, f.at
    from assess.attempts a join assess.assessments x on x.id = a.assessment_id join bank.papers p on p.assessment_id = x.id
      join lateral (select count(*)::int as n, max(s.updated_at) as at from assess.item_scores s where s.attempt_id = a.id and s.score is null and s.ai_failed) f on f.n > 0
    where x.workspace_id = ${ws} and x.kind = 'diag' and a.kind = 'diag' and a.status = 'submitted' and a.grade_status = 'ungraded' and a.deleted_at is null`;
  return rows.map((r) => ({ text: `온라인 진단 채점 · ${r.taker_name}`, sub: `${r.paper} · ${when(r.at)} · ${r.n}문항을 채점하지 못했습니다`,
    go: { menu: "diag", screen: "grading", params: { p: r.paper_id, a: r.id } }, at: r.at as Date, can: true }));
}

/** 볼 수 있는 실패한 AI 작업, 최근 것부터 */
export async function aiFails(tx: Tx, ws: string, A: Record<string, AreaAccess>, examCenters: number[]): Promise<AiFail[]> {
  if (!A.admission && !A.analysis && !A.scores_diag) return [];
  // 실패가 없는 것이 보통이라 가벼운 확인 한 번으로 볼 것이 있는 데만 읽는다(홈 0.5초). 여기서는 넉넉히 잡고, 정확한 조건은 아래 함수가 본다
  const [has] = await tx`select
    exists (select 1 from core.jobs j where j.workspace_id = ${ws} and j.area = ${ADM} and (j.status in ('failed', 'queued', 'running') or j.result->>'advice' = 'failed')) as adm,
    (exists (select 1 from core.jobs j where j.workspace_id = ${ws} and j.area = ${EXAM} and j.status in ('failed', 'queued', 'running'))
      or exists (select 1 from exam_analysis.ai_runs r where r.workspace_id = ${ws} and r.error <> '' and r.status not in ('confirmed', 'cancelled', 'failed'))) as exam,
    exists (select 1 from assess.attempts a where a.kind = 'diag' and a.grade_status = 'ungraded' and a.status = 'submitted' and a.deleted_at is null) as diag`;
  const got = await Promise.all([
    has.adm && A.admission ? admissionFails(tx, ws, A.admission) : [],
    has.exam && A.analysis && examCenters.length ? examFails(tx, ws, A.analysis, examCenters) : [],
    has.diag && A.scores_diag && can(A.scores_diag, "editor") ? diagFails(tx, ws) : [],
  ]);
  return got.flat().sort((a, b) => b.at.getTime() - a.at.getTime());
}
