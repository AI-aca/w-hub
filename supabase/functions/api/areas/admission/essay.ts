// 입시 › 자소서(선생님 화면) — 6-9. 원본(옛 과학고 저장소 eb11e38): 대시보드 자소서 칸(psProgress·선생님 수정·🔒)·자소서 편집창(#modal-ps-editor)·뷰어/PDF·첨삭(annot.js)·
//   AI 도움받기/체크리스트·락 해제·선생님 잠금. 대조표 52번 3-3, 일부러 다른 곳은 4-9.
//   - 저장·잠금 규칙은 lib/admission_essaysave.ts 한 곳(학생 링크 화면 6-11 도 같은 것을 씀). AI 는 lib/admission_essayai.ts.
//   - 자소서·피드백·첨삭·AI 결과는 등록 줄(그 해 입시 학년도, track_id)에 붙는다. 다른 등록 줄 것은 읽지도 쓰지도 않는다.
//   - 권한(원본 교사·관리자와 같게): 보기 = 열람 이상, 저장·피드백·첨삭·잠금·AI = 입력 이상, 최종 제출 반려·AI 결과 초기화 = 관리.
//   - 끝낸·보관 학생(52번 E-12)은 읽기만: 바꾸는 동작은 모두 lib 의 mustBeOpen 한 곳에서 거부한다(보기·AI 진행 보기는 됨).
//   - 학생 메모는 학생만 쓴다(원본과 같음, 여기서는 읽기만). 감사 기록에는 글을 넣지 않는다(문항 이름·글자 수만).
import { doneTracks } from "../../lib/admission_done.ts";
import { defineAction } from "../../lib/registry.ts";
import type { Tx } from "../../lib/db.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { log } from "../../lib/audit.ts";
import { resendOf, sameAsSent } from "../../lib/resend.ts";
import { fail, numIn, str, strIn } from "../../lib/util.ts";
import { AREA, centerIds, isForeign, onlyStudent, trackOfWs } from "../../lib/admission_scope.ts";
import { aiReady, softBlock } from "../../lib/admission_ai.ts";
import { type EssayRow, essayCharMap, essayProgress, findSchoolConfig, teacherEditCounts } from "../../lib/admission_essay.ts";
import { blockUndecided, type Conf, effTarget, type EssayCtx, essayCtx, essayReviewWait, essayRows, essaySchools, type FbItem, latestOf, mustBeOpen, mustSchool, overallStatus, saveEssay, type SaveItem, setLock, UNASSIGNED, UNASSIGNED_CONF, unlockFinal } from "../../lib/admission_essaysave.ts";
import { type AiKind, essayAiJob, essayBlock, runEssayAi, type AiStart, startEssayAi } from "../../lib/admission_essayai.ts";
import { mustManage } from "../../lib/admission_work.ts";
import { withSame } from "../../lib/same_tag.ts";

/** 등록 줄 확인(작업공간·맡은 센터) 뒤 자소서 바탕. lock = 저장처럼 줄마다 차례로. 예상질문(interview.ts)도 같은 확인을 쓴다.
 *  school = 고를 지원학교(영재학교·과학고 둘 다 지원한 학생 — lib essayCtx 의 pick). 비우면 첫 학교 */
export async function ctxOf(tx: Tx, ws: string, access: AreaAccess, id: unknown, lock = false, school = "", strict = false): Promise<EssayCtx> {
  const track = trackOfWs(ws);
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) fail("학생을 고르세요.");
  const ids = centerIds(access);
  const [t] = await tx`select t.id from people.student_tracks t join people.students s on s.id = t.student_id
    where t.id = ${n} and t.track = ${track} and s.workspace_id = ${ws} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))`;
  if (!t) fail("입시 관리 학생이 아닙니다(등록하지 않았거나 맡은 센터가 아닙니다).", 404, "not_found");
  return await essayCtx(tx, n, lock, school, strict);
}
const keyIn = (b: Record<string, unknown>) => {
  const school = str(b.school, 60), label = str(b.label, 40);
  if (!label) fail("문항을 고르세요.");
  return { school, label };
};
const kindIn = (v: unknown): AiKind => (v === "checklist" ? "checklist" : v === "help" ? "help" : fail("AI 종류를 고르세요."));

const annotId = (v: unknown): number => {
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : fail("첨삭을 고르세요.");
};
/** 첨삭을 열 때 받은 번호(마지막 고친 때). 없으면 옛 화면 — 새로 불러오게 */
const baseAtIn = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v) ? v : fail("다시 불러온 뒤 해 주세요(버전 없음)."));
/** 고치기·지우기가 0줄이면: 줄이 있으면 다른 선생님이 먼저 고친 것(409, 예상질문 답 첨삭과 같은 글), 없으면 이미 지운 것(404) */
async function annotMissed(tx: Tx, id: number, trackId: number, what: string): Promise<never> {
  const [x] = await tx`select 1 from admission.annotations where id = ${id} and track_id = ${trackId}`;
  if (x) fail(`다른 분이 이 첨삭을 먼저 고쳤습니다. 다시 불러온 뒤 ${what}.`, 409, "conflict");
  return fail("이미 삭제된 첨삭입니다. 다시 불러온 뒤 확인하세요.", 404, "not_found");
}

export default [
  defineAction({
    // 자소서 목록(원본 대시보드의 자소서 칸): 등록 줄마다 상태·잠금·글자수 현황(지원학교 문항 합)·선생님 수정 횟수·마지막 저장
    name: "admEssayList", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const track = trackOfWs(ws), fo = isForeign(ws);
      const ids = centerIds(access!), withDone = b.include_done === true, only = onlyStudent(b);
      const tracks = await tx`select t.id::int as track_id, s.id::text as student_id, s.name, s.name_no, s.center_id::int as center_id, s.school_name,
          t.school_year, t.status as track_status, s.status as student_status, coalesce(p.is_reference, false) as is_reference,
          coalesce(p.essay_status, '작성전') as essay_status, coalesce(p.gifted_essay_status, '작성전') as gifted_status, coalesce(p.essay_teacher_lock, false) as locked, coalesce(p.essay_lock_note, '') as lock_note,
          coalesce((select x.school_name from admission.targets x where x.track_id = t.id order by x.sort, x.id limit 1), '') as target, trim(coalesce(p.gifted_school, '')) as gifted
        from people.student_tracks t join people.students s on s.id = t.student_id left join admission.profiles p on p.track_id = t.id
        where s.workspace_id = ${ws} and t.track = ${track} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
          and (${withDone} or (t.status = 'active' and s.status = 'active')) and (${only === null} or s.id = ${only}::uuid)
        order by t.school_year desc, s.name, s.name_no`;
      const tids = tracks.map((t) => t.track_id as number);
      const rv = await essayReviewWait(tx, tids), over = await doneTracks(tx, ws, tids); // 첨삭 대기(최종제출 + 글마다 학생 마지막 저장 뒤 그 글에 선생님 손 없음 · 끝난 학생 빼고) — 홈 할 일과 같은 조건
      // 글은 문항마다 마지막 것만 보낸다(글자 수는 마지막 글로 셈 — essayCharMap). 앞 글은 시각 · 쓴 사람만(선생님 수정 횟수 · 마지막 저장)
      // 글자 수만 필요하므로 글 대신 길이를 읽는다(원본 getAllPsProgress 와 같은 계산: 표지 빼고 띄어쓰기 포함·제외)
      const rows = tids.length ? await tx`select e.track_id::text as student, e.school_name as school, e.question_label as question, e.writer, e.saved_at,
          case when row_number() over (partition by e.track_id, e.school_name, e.question_label, e.content is null order by e.saved_at desc, e.id desc) = 1
            then regexp_replace(e.content, '\\[상세분할\\]', '', 'g') end as content
        from admission.essays e where e.track_id = any(${tids}::bigint[]) order by e.saved_at, e.id` : [];
      const confs = await tx`select s.school_name as name, s.school_year as "admissionYear", s.include_spaces as "includeSpaces",
          coalesce((select json_agg(json_build_object('label', q.label, 'limit', q.limit_chars,
            'details', coalesce((select json_agg(json_build_object('limit', d.limit_chars)) from admission.essay_question_details d where d.question_id = q.id), '[]'::json)) order by q.sort, q.id)
            from admission.essay_questions q where q.school_id = s.id), '[]'::json) as questions
        from admission.essay_schools s where s.workspace_id = ${ws} order by s.sort, s.id`;
      const er = rows as unknown as EssayRow[], map = essayCharMap(er), edits = teacherEditCounts(er);
      const lastAt: Record<string, string> = {};
      for (const r of er) lastAt[r.student] = r.saved_at;
      return {
        ok: true,
        rows: (await withSame(tx, tracks)).map((t) => {
          // 외고·국제고 지원학교 미정: 글 꼬리표 '지원학교 미정' + 그 기본 문항(설정 줄, 없으면 기본 세트)으로 센다. target 칸은 그대로(빈 값 = 화면의 '미지정')
          // 작업공간 A: 과학고 지원학교 → 영재학교 지원학교 차례로 학교마다 상태·글자수 현황(편집창의 학교들과 같음 — lib essayCtx, 항목 116 검수 낮음 2).
          //   essay_status = 학생 한 명의 값(lib overallStatus: 모든 학교가 최종제출이어야 '최종제출') · progress·essay_school = 첫 학교(학생 화면 [입시] 탭 등 옛 칸)
          const { gifted, gifted_status, ...row } = t;
          const k = String(t.track_id), sci = effTarget(ws, t.target), undecided = fo && sci === UNASSIGNED;
          const schools = essaySchools(ws, t.target, gifted, t.essay_status, gifted_status).map((s) => {
            const conf = findSchoolConfig(confs as unknown as Conf[], s.name, t.school_year) ?? (undecided ? UNASSIGNED_CONF : null);
            return { ...s, progress: essayProgress(conf, s.name, map[k]), has_conf: !!conf };
          });
          const first = schools[0];
          const st = overallStatus(schools.map((s) => s.status), t.essay_status);
          return { ...row, essay_status: st, review_wait: st === "최종제출" && rv.has(t.track_id as number) && !over.has(t.track_id as number), essay_school: first?.name ?? "", progress: first?.progress ?? null,
            schools, teacher_edits: edits[k] ?? 0, last_at: lastAt[k] ?? null, has_conf: !!first?.has_conf, ...(fo ? { undecided } : {}) };
        }),
      };
    },
  }),

  defineAction({
    // 편집창·뷰어 한 번에: 학생·지원학교 문항 설정·그 해 자소서 줄 전부(과거 버전용)·피드백(ver)·첨삭·AI 결과(문항마다 최근 것)·잠금·상태·base(마지막 줄 번호)
    name: "admEssayGet", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      const [s] = await tx`select s.id::text as id, s.name, s.name_no, s.school_name, s.center_id::int as center_id from people.students s where s.id = ${c.student_id}`;
      const rows = await essayRows(tx, c.track_id);
      const fb = await tx`select f.school_name, f.question_label, f.feedback, f.ver, f.updated_at, coalesce(u.name, '') as by_name
        from admission.essay_feedback f left join core.users u on u.email = f.updated_by where f.track_id = ${c.track_id}`;
      const an = await tx`select id::int as id, school_name, question_label, quote, occurrence, color, memo, created_by_role, created_at, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as base_at
        from admission.annotations where track_id = ${c.track_id} order by created_at, id`;
      const ai = await tx`select distinct on (kind, school_name, question_label) id::int as id, kind, school_name, question_label, body, created_at
        from admission.ai_results where track_id = ${c.track_id} order by kind, school_name, question_label, created_at desc, id desc`;
      const jobs = await tx`select id::text as id, kind, target->>'school' as school, target->>'label' as label from core.jobs
        where workspace_id = ${ws} and area = ${AREA} and kind in ('essay_help', 'essay_check') and target->>'track_id' = ${String(c.track_id)}
          and status in ('queued', 'running') order by created_at desc`;
      const latest = latestOf(rows as never, c.primary);
      return {
        ok: true, student: (await withSame(tx, [s], "id"))[0], track_id: c.track_id, school_year: c.school_year, track_status: c.track_status, student_status: c.student_status,
        target: c.target, conf: c.conf, schools: c.schools, profile: c.profile, rows, feedback: fb, annotations: an, ai, jobs,
        latest: Object.fromEntries([...latest].map(([k, r]) => [k, r.id])), base: rows.reduce((m, r) => Math.max(m, r.id as number), 0),
        ai_ready: await aiReady(tx),
        // AI 도움·점검을 지금 시작할 수 없는 까닭(시작할 때 서버가 멈추는 판정과 같음 — 화면이 잠그고 까닭 한 줄)
        ready: { help: await softBlock(essayBlock(tx, ws, "help")), checklist: await softBlock(essayBlock(tx, ws, "checklist")) },
      };
    },
  }),

  defineAction({
    // 저장하기(원본 #btn-save-ps): 바뀐 문항 글 + 바뀐 피드백. 다른 사람이 먼저 저장했으면 저장하지 않고 conflict 로 알림 → 화면이 묻고 force 로 다시
    name: "admEssaySave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id, true);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      const items: SaveItem[] = (Array.isArray(b.items) ? b.items : []).map((x: Record<string, unknown>) => ({ school: str(x.school, 60), label: str(x.label, 40), content: String(x.content ?? "") }));
      const feedback: FbItem[] = (Array.isArray(b.feedback) ? b.feedback : []).map((x: Record<string, unknown>) => ({ school: str(x.school, 60), label: str(x.label, 40), feedback: String(x.feedback ?? ""), ver: Number(x.ver ?? 0) }));
      if (items.length > 50 || feedback.length > 50) fail("한 번에 저장할 문항이 너무 많습니다.");
      return await saveEssay(tx, c, { who: "선생님", by: me.email, items, feedback, base: Number(b.base ?? 0), force: b.force === true });
    },
  }),

  defineAction({
    // 선생님 잠금(원본 🔒): 잠그면 학생은 읽기만(6-11 이 lib 규칙으로 거부). 메모 300자
    name: "admEssayLock", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id, true);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      const r = await setLock(tx, c, me.email, b.lock === true, String(b.note ?? ""));
      return { ok: true, changed: r.changed, note_lost: !!r.note_lost, locked: b.lock === true };
    },
  }),

  defineAction({
    // 최종 제출 반려 및 락 해제(원본 관리자만)
    name: "admEssayUnlock", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      // school = 반려할 학교(영재학교·과학고 둘 다 지원한 학생 — 그 학교만 풂). 비우면 첫 학교, 지금 지원학교가 아니면 409(다른 학교를 풀지 않음)
      const c = await ctxOf(tx, ws, access!, b.track_id, true, str(b.school, 60), true);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      await unlockFinal(tx, c, me.email);
      return { ok: true, status: "작성중" };
    },
  }),

  defineAction({
    // 첨삭 달기·고치기(원본 annot.js — 선생님이 문장을 골라 색·메모). 학생 글은 바뀌지 않는다. id 가 있으면 그 첨삭의 색·메모만 고친다
    name: "admAnnotSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      mustBeOpen(c);
      const color = ["red", "green", "blue"].includes(String(b.color)) ? String(b.color) : fail("색을 고르세요.");
      const memo = strIn(b.memo, 2000, "메모는");
      if (b.id) {
        // 두 선생님이 같은 첨삭을 고치면 나중 것이 말없이 덮던 것을 막는다(총괄 msg_359c0fe7c4a9 — 예상질문 답 첨삭 iq_annots.ts 와 같은 409·같은 알림).
        //   표에 번호 칸이 없어 마지막 고친 때(updated_at, 마이크로초)를 번호로 쓴다 — 고칠 때마다 반드시 늘림(같은 때 두 번 고쳐도 다름)
        const id = annotId(b.id), at = baseAtIn(b.base_at);
        const r = await tx`update admission.annotations set color = ${color}, memo = ${memo}, updated_at = greatest(now(), updated_at + interval '1 microsecond')
          where id = ${id} and track_id = ${c.track_id} and to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${at} returning id::int as id, to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as base_at`;
        if (!r.length) return await annotMissed(tx, id, c.track_id, "고치세요");
        await log(tx, me.email, "자소서 첨삭 고치기", { track_id: c.track_id, id }, ws, AREA);
        return { ok: true, id, base_at: r[0].base_at };
      }
      const k = keyIn(b), quote = String(b.quote ?? ""), occ = Number(b.occurrence ?? 0);
      await mustSchool(tx, c, k.school);
      if (!quote.trim() || quote.length > 2000) fail("첨삭할 문장을 다시 골라 주세요(2,000자까지).");
      if (!Number.isSafeInteger(occ) || occ < 0) fail("첨삭할 문장을 다시 골라 주세요.");
      const rs = await resendOf(tx, ws, "admAnnotSave", b.client_key, me.email, b.was_keys); // 다시 보내기(항목 128): 같은 열쇠면 형광펜을 또 달지 않는다. 답을 못 받고 색 · 메모를 고쳐 보냈으면 앞서 단 것을 고친다
      // 처음 것이 그사이 지워졌으면(#168 확인 검수 N4) 새로 달고 keep 이 열쇠를 새 번호로 덮는다
      // 첨삭 표에는 판 칸이 없어 마지막 고친 때(백만분의 1초까지)를 판으로 쓴다
      const at = tx`(extract(epoch from updated_at) * 1000000)::bigint::text as at`;
      const [sent] = rs.had ? await tx`select ${at} from admission.annotations where id = ${Number(rs.had)} and track_id = ${c.track_id} for update` : [];
      if (sent && !rs.fix) return { ok: true, id: Number(rs.had), again: true };
      if (sent) sameAsSent(sent.at, rs);
      const [r] = sent
        ? await tx`update admission.annotations set school_name = ${k.school}, question_label = ${k.label}, quote = ${quote}, occurrence = ${occ}, color = ${color}, memo = ${memo}, updated_at = greatest(now(), updated_at + interval '1 microsecond')
            where id = ${Number(rs.had)} returning id::int as id, ${at}`
        : await tx`insert into admission.annotations (track_id, school_name, question_label, quote, occurrence, color, memo, created_by_role, created_by)
            values (${c.track_id}, ${k.school}, ${k.label}, ${quote}, ${occ}, ${color}, ${memo}, '선생님', ${me.email}) returning id::int as id, ${at}`;
      await rs.keep(r.id as number, Number(r.at));
      await log(tx, me.email, sent ? "자소서 첨삭 고치기" : "자소서 첨삭 달기", { track_id: c.track_id, question: k.label, id: r.id }, ws, AREA);
      return { ok: true, id: r.id };
    },
  }),

  defineAction({
    name: "admAnnotDelete", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      mustBeOpen(c);
      // 지우기도 연 때의 번호와 같을 때만 — 그사이 다른 선생님이 고친 첨삭을 모르고 지우지 않게(409)
      const id = annotId(b.id), at = baseAtIn(b.base_at);
      const r = await tx`delete from admission.annotations where id = ${id} and track_id = ${c.track_id} and to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') = ${at} returning id`;
      if (!r.length) return await annotMissed(tx, id, c.track_id, "삭제하세요");
      await log(tx, me.email, "자소서 첨삭 삭제", { track_id: c.track_id, id }, ws, AREA);
      return { ok: true };
    },
  }),

  defineAction({
    // AI 도움받기·항목별 체크리스트 시작. req = 화면이 누를 때마다 만든 요청 번호(같은 요청이 두 번 와도 작업 하나). 시작은 바로 돌려주고 AI 는 뒤에서
    name: "admEssayAi", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      const k = keyIn(b), req = str(b.req, 64), kind = kindIn(b.kind);
      blockUndecided(c, kind); // 외고 지원학교 미정: AI 도움받기·체크리스트 막음(54번 3-3)
      await mustSchool(tx, c, k.school); // 모르는 학교면 첫 학교 설정으로 돌리지 않고 멈춤
      return await startEssayAi(tx, c, me.email, { kind, school: k.school, label: k.label, text: String(b.text ?? "").slice(0, 100000), req, redo: b.redo === true });
    },
    after: (s) => {
      const st = s as AiStart;
      void runEssayAi(st);
      return Promise.resolve({ ok: true, job_id: st.id, again: !!st.again, running: !!st.running });
    },
  }),

  defineAction({
    // AI 작업 진행 보기(화면이 몇 초마다). 끝났으면 결과 글까지
    name: "admEssayAiJob", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      const id = str(b.job_id, 64);
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) fail("작업을 고르세요."); // 없거나 모양이 틀린 번호는 DB 까지 가지 않고 400
      return { ok: true, job: await essayAiJob(tx, ws, c.track_id, id) };
    },
  }),

  defineAction({
    // AI 결과 초기화(원본 [초기화], 관리만): 이 문항의 그 종류 결과를 모두 삭제
    name: "admEssayAiReset", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      const c = await ctxOf(tx, ws, access!, b.track_id);
      await mustManage(tx, c.track_id); // 입시 관리를 끈 학생(생기부 진단만)은 쓰기·AI 막음
      const k = keyIn(b), kind = kindIn(b.kind);
      mustBeOpen(c);
      // last_id = 화면이 보인 가장 새 결과(admEssayGet 과 같은 차례). 보낸 때만 견주고, 여기서 읽은 것만 지운다(읽은 뒤 나온 새 결과는 남음)
      const had = await tx`select id::int as id from admission.ai_results where track_id = ${c.track_id} and kind = ${kind} and school_name = ${k.school} and question_label = ${k.label}
        order by created_at desc, id desc for update`;
      if (b.last_id != null && had.length && had[0].id !== numIn(b.last_id, "화면이 본 결과 번호")) fail("그사이 결과가 바뀌어 삭제하지 않았습니다. 지금 결과를 확인한 뒤 다시 눌러 주세요.", 409, "conflict");
      const r = had.length ? await tx`delete from admission.ai_results where id = any(${had.map((x) => x.id as number)}::bigint[]) returning id` : [];
      await log(tx, me.email, "자소서 AI 결과 초기화", { track_id: c.track_id, question: k.label, kind, count: r.length }, ws, AREA);
      return { ok: true, deleted: r.length };
    },
  }),
];
