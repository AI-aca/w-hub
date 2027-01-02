// 입시 › 학생 링크 화면(6-11) — 로그인 없이 링크로 부르는 동작. 원본(옛 과학고 저장소 eb11e38) 학생 모드: 자기소개서(자기 한 줄)·예상질문 연습·입학요강·기출문제·사용안내.
//   - 모든 동작은 lib/admission_studentlink.ts 의 defineStudentAction 으로만 만든다(허용 목록·첫 줄 링크 확인). 학생·등록 줄은 링크가 정한 것만 쓴다(body 의 번호는 읽지 않음).
//   - 저장·잠금·끝냄 규칙은 선생님 화면과 같은 lib 한 곳(admission_essaysave.ts · admission_interview.ts)을 그대로 부른다(새 규칙을 만들지 않음).
//   - 학생에게 보내는 것 = 원본에서 학생에게 보이던 것만(52번 4-11 표): 자기 이름·학교·센터 이름·입시 학년도·지원학교·수학/과학 담당 글자·자소서 상태·선생님 잠금과 메모·글자수 현황,
//     문항 설정, 자기 자소서 줄(글·쓴 사람 '학생/선생님'·저장 시각), 선생님 피드백(읽기만), 첨삭(읽기만), 체크리스트 결과(문항마다 최근 것), 학생 메모,
//     예상질문(질문·출제 의도·꼬리 질문)과 자기 답, 그 답에 선생님이 단 첨삭(색·메모, 읽기만 — 6-14), 입학요강·기출 목록과 10분 보기 주소.
//     보내지 않는 것: 선생님 메모, 선생님 이름·이메일, AI 도움받기 결과, 합불, 진단 점수·진단지·생기부, 참고용 표시, 연락처, 다른 학생, AI 지시문·작업, 링크 값.
//   - 학생은 AI 를 부르지 않는다(원본: 학생은 체크리스트 만들기 단추가 숨겨지고 AI 도움받기 탭이 막힘). 그래서 AI 횟수 제한이 필요 없다.
//   - 감사 기록은 '학생 링크'(BY)로, 글은 넣지 않는다(문항 이름·개수만 — lib 가 남김).
import type { Tx } from "../../lib/db.ts";
import { str, fail } from "../../lib/util.ts";
import { log } from "../../lib/audit.ts";
import { signView } from "../../lib/storage.ts";
import { seenVals } from "../../lib/seen.ts";
import { AREA, isForeign, VIEW_SECONDS } from "../../lib/admission_scope.ts";
import { type EssayRow, essayCharMap, essayProgress, SPLIT_MARK } from "../../lib/admission_essay.ts";
import { essayCtx, essayRows, latestOf, overallStatus, saveEssay, type SaveItem, setProfile, submitFinal, unseenFinal, wasItems } from "../../lib/admission_essaysave.ts";
import { BASIS_KO, basisOf, iqAnswersAt, type IqBasis, type IqKind, type IqQuestion, questionTitle, saveAnswers, setKey, splitOf } from "../../lib/admission_interview.ts";
import { BY, defineStudentAction } from "../../lib/admission_studentlink.ts";
import { iqAnnotsFor } from "./iq_annots.ts";

const kindIq = (v: unknown): IqKind => (v === "ps" ? "ps" : v === "record" ? "record" : fail("연습 종류를 고르세요."));
// 학생 저장 상한(PR #58 검수 낮음 2). 자소서는 저장할 때마다 과거 버전 줄이 쌓이므로(지우지 않음) 링크로 끝없이 쌓지 못하게 서버가 막는다.
//   글 길이: 문항마다 2만 자(원본 문항 제한은 수백~천여 자라 넉넉함, 선생님 저장은 10만 자 그대로).
//   간격: 같은 등록 줄의 학생 저장은 1분에 6번까지, 하루(24시간) 300줄까지. 걸리면 아무것도 저장하지 않고 쉬운 말 안내(429) —
//   쓰던 글은 화면에 그대로 있고 마지막으로 저장한 글도 남는다. 옛 이력을 지워 자리를 만드는 방식은 쓰지 않는다.
export const STU_MAX_CHARS = 20000, STU_SAVES_PER_MIN = 6, STU_ROWS_PER_DAY = 300;
const KEEP = "쓰던 글은 화면에 그대로 있고, 마지막으로 저장한 글도 남아 있습니다.";
const itemsIn = (v: unknown): SaveItem[] => {
  if (!Array.isArray(v) || v.length > 50) fail("저장할 문항의 모양이 맞지 않습니다.");
  return (v as Record<string, unknown>[]).map((x) => {
    if (!x || typeof x !== "object" || typeof x.content !== "string") fail("저장할 문항의 모양이 맞지 않습니다.");
    const label = str(x.label, 40);
    if ((x.content as string).length > STU_MAX_CHARS) fail(`'${label}' 문항 글이 너무 깁니다(2만 자까지). 글을 줄인 뒤 다시 저장해 주세요. ${KEEP}`);
    return { school: str(x.school, 60), label, content: x.content as string };
  });
};
/** 학생 저장 간격·하루 줄 수 확인(저장 전에). 학생 링크로 저장한 줄(saved_by = BY)만 센다 */
async function saveRoom(tx: Tx, trackId: number, adding: number): Promise<void> {
  const [r] = await tx`select count(distinct saved_at) filter (where saved_at > now() - interval '1 minute')::int as m,
      count(*) filter (where saved_at > now() - interval '1 day')::int as d
    from admission.essays where track_id = ${trackId} and saved_by = ${BY}`;
  if (r.m >= STU_SAVES_PER_MIN) fail(`저장이 너무 잦습니다. 1분쯤 뒤에 다시 [저장]을 눌러 주세요. ${KEEP}`, 429, "too_often");
  if (r.d + adding > STU_ROWS_PER_DAY) fail(`오늘 저장한 횟수가 너무 많아 더 저장할 수 없습니다. 내일 다시 저장하거나 선생님께 알려 주세요. ${KEEP}`, 429, "too_often");
}
/** 덮어쓰기 경고에서 선생님 이름(by_name)을 뺀다 — 학생에게는 쓴 사람 '학생/선생님'만(PR #58 검수 낮음 1, 52번 L-10) */
const noName = <T extends { ok: boolean }>(r: T): T => {
  const c = (r as { conflict?: { at: string; writer: string; what: string; last?: number } }).conflict;
  return (c ? { ...r, conflict: { at: c.at, writer: c.writer, what: c.what, last: c.last } } : r) as T;
};

export default [
  defineStudentAction({
    // 첫 화면(원본 학생의 자기소개서 표 한 줄 + 예상질문 연습 칸): 자기 것 하나만
    name: "stuHome",
    run: async ({ tx, link }) => {
      const c = await essayCtx(tx, link.track_id);
      const [s] = await tx`select s.name, s.school_name, coalesce(o.name, '') as center from people.students s left join org.centers o on o.id = s.center_id where s.id = ${link.student_id}`;
      const rows = (await essayRows(tx, c.track_id) as unknown as { school_name: string; question_label: string; content: string | null; saved_at: string }[])
        .map((r) => ({ student: "me", school: r.school_name, question: r.question_label, content: r.content === null ? null : r.content.split(SPLIT_MARK).join(""), saved_at: r.saved_at }));
      const [t] = await tx`select math_teacher, science_teacher, teacher_name, class_group from admission.profiles where track_id = ${c.track_id}`;
      // 작업공간 B(외고·국제고): 담당 1칸·학급·그 학년도 공통과제가 있는지(메뉴 '과제 및 예상질문 연습', 54번 E-6). 지원학교 미정이면 undecided
      const fo = isForeign(link.ws);
      const [asg] = fo ? await tx`select exists (select 1 from admission.assignments where workspace_id = ${link.ws} and school_year = ${c.school_year}) as has` : [];
      // 묶음 열쇠마다 문항 수: 'ps' · 'record'(작업공간 A 과학고용) · 'record_gifted'(영재학교용, 항목 116 (나))
      const iq = await tx`select i.kind, i.basis, jsonb_array_length(i.questions_json)::int as count from admission.interviews i where i.track_id = ${c.track_id}`;
      const cm = essayCharMap(rows as EssayRow[]).me;
      return {
        // 학교마다 상태·글자수 현황(항목 116 검수 중간 1·낮음 2). essay_status = 학생 한 명의 값(모든 학교가 최종제출이어야 '최종제출' — 선생님 목록과 같은 규칙) · progress = 첫 학교
        student: { name: s.name, school_name: s.school_name, center: s.center }, school_year: c.school_year, target: c.target,
        schools: c.schools.map((x) => ({ kind: x.kind, name: x.name, status: x.status, progress: essayProgress(x.conf as never, x.name, cm) })),
        essay_status: overallStatus(c.schools.map((x) => x.status), c.profile.essay_status), locked: c.profile.essay_teacher_lock,
        progress: essayProgress(c.conf as never, c.target, cm),
        math_teacher: t?.math_teacher ?? "", science_teacher: t?.science_teacher ?? "", // 원본 학생 예상질문 표의 수학·과학 담당 칸
        interviews: Object.fromEntries(iq.map((r) => [setKey(r.kind as IqKind, r.basis as IqBasis), r.count])),
        ws: link.ws,
        ...(fo ? { teacher_name: t?.teacher_name ?? "", class_group: t?.class_group ?? "", has_common_assignment: asg?.has === true, undecided: c.undecided } : {}),
      };
    },
  }),

  defineStudentAction({
    // 자소서 쓰기 창(원본 #modal-ps-editor 학생 보기) 한 번에
    name: "stuEssayGet",
    run: async ({ tx, link }) => {
      const c = await essayCtx(tx, link.track_id);
      const [s] = await tx`select s.name, s.school_name from people.students s where s.id = ${link.student_id}`;
      const [p] = await tx`select updated_at from admission.profiles where track_id = ${c.track_id}`;
      const rows = (await essayRows(tx, c.track_id)).map((r) => ({ id: r.id, school_name: r.school_name, question_label: r.question_label, content: r.content, writer: r.writer, saved_at: r.saved_at }));
      const fb = await tx`select school_name, question_label, feedback, updated_at from admission.essay_feedback where track_id = ${c.track_id} and feedback <> ''`;
      const an = await tx`select id::int as id, school_name, question_label, quote, occurrence, color, memo, created_at from admission.annotations where track_id = ${c.track_id} order by created_at, id`;
      const ck = await tx`select distinct on (school_name, question_label) school_name, question_label, body, created_at
        from admission.ai_results where track_id = ${c.track_id} and kind = 'checklist' order by school_name, question_label, created_at desc, id desc`;
      const latest = latestOf(rows as never, c.primary);
      return {
        student: { name: s.name, school_name: s.school_name }, school_year: c.school_year, target: c.target, conf: c.conf, schools: c.schools,
        profile: { essay_status: c.profile.essay_status, locked: c.profile.essay_teacher_lock, lock_note: c.profile.essay_teacher_lock ? c.profile.essay_lock_note : "",
          student_memo: c.profile.student_memo, memo_at: p?.updated_at ?? null },
        rows, feedback: fb, annotations: an, checklist: ck,
        latest: Object.fromEntries([...latest].map(([k, r]) => [k, r.id])), base: rows.reduce((m, r) => Math.max(m, r.id as number), 0),
      };
    },
  }),

  defineStudentAction({
    // 저장하기(원본 학생 저장): 바뀐·빈 칸 아닌 문항만. 선생님 잠금·최종 제출·끝냄이면 lib 가 거부. 다른 사람이 먼저 저장했으면 conflict(last = 그때 마지막 줄) → 화면이 묻고 그 last 를 base 로 다시 보냄(묻는 사이 또 저장됐으면 다시 conflict). force 는 옛 화면만
    name: "stuEssaySave",
    run: async ({ tx, link, body: b }) => {
      const c = await essayCtx(tx, link.track_id, true), items = itemsIn(b.items);
      await saveRoom(tx, c.track_id, items.length);
      return noName(await saveEssay(tx, c, { who: "학생", by: BY, items, base: Number(b.base ?? 0), force: b.force === true, was: wasItems(b.was) }));
    },
  }),

  defineStudentAction({
    // 최종 제출(원본 🚀): 저장하지 않은 고친 글이 있으면 먼저 저장 → 제출(한 트랜잭션: 저장이 막히면 제출도 안 됨)
    name: "stuEssaySubmit",
    run: async ({ tx, link, body: b }) => {
      // 학생이 보고 있는 지원학교(영재학교·과학고 둘 다 지원)의 문항을 검사. 지금 지원학교가 아니면 409(다른 학교를 제출하지 않음)
      const c = await essayCtx(tx, link.track_id, true, str(b.school, 60), true);
      const items = itemsIn(b.items ?? []);
      let saved = 0;
      if (items.length) {
        await saveRoom(tx, c.track_id, items.length);
        const r = noName(await saveEssay(tx, c, { who: "학생", by: BY, items, base: Number(b.base ?? 0), force: b.force === true, was: wasItems(b.was) }));
        if (!r.ok) return r;
        saved = r.saved;
      }
      // 고친 글 없이 제출해도 본 글(base)과 견준다: 그사이 선생님이 고친 글을 못 본 채 최종본으로 잠그지 않게(틀353). base 를 안 보내면 전처럼
      const late = b.base == null || b.force === true || saved ? null : await unseenFinal(tx, c, Number(b.base) || 0, [...items, ...wasItems(b.was)]);
      if (late) return noName(late);
      await submitFinal(tx, c, BY);
      return { saved, status: "최종제출" };
    },
  }),

  defineStudentAction({
    // 학생 메모 저장(원본 saveStudentMemo — 학생만, 5000자). 잠금·최종 제출과 상관없이 쓸 수 있다(원본과 같음). 끝낸 학생은 링크가 막혀 여기 오지 않는다
    // seen = 쓰기 시작할 때 화면에 있던 메모: 다른 기기에서 먼저 저장한 메모를 모르고 덮지 않게 지금과 다르면 409(안 보내는 옛 화면은 전처럼)
    name: "stuMemoSave",
    run: async ({ tx, link, body: b }) => {
      if (typeof b.memo !== "string") fail("메모를 써 주세요.");
      const memo = b.memo as string;
      if (memo.length > 5000) fail("메모가 너무 깁니다(5000자까지).");
      const c = await essayCtx(tx, link.track_id, true);
      if (c.profile.student_memo === memo) return { changed: false };
      seenVals({ memo: c.profile.student_memo }, b.seen == null ? null : { memo: b.seen }, "다른 기기에서 먼저 메모를 저장했습니다.");
      await setProfile(tx, c.track_id, BY, { student_memo: memo });
      await log(tx, BY, "학생 메모 저장", { track_id: c.track_id, chars: memo.length }, c.workspace_id, AREA);
      return { changed: true };
    },
  }),

  defineStudentAction({
    // 예상질문 연습(원본 openInterviewPractice 학생 보기): 묶음(종류 × 기준)마다 질문(제목·질문·출제 의도·꼬리 질문) + 지금 질문에 쓴 자기 답
    //   작업공간 A 생기부 기반은 기준(영재학교용·과학고용, 항목 116 (나))마다 따로 — 묶음에 basis·ko(기준 이름) · answers_updated_at 열쇠 = 묶음 열쇠(setKey)
    name: "stuIqGet",
    run: async ({ tx, link }) => {
      const c = await essayCtx(tx, link.track_id);
      const [s] = await tx`select s.name, s.school_name from people.students s where s.id = ${link.student_id}`;
      const sets = (await tx`select kind, basis, questions_json as q from admission.interviews where track_id = ${c.track_id} order by kind, basis desc`).map((x) => ({
        kind: x.kind as IqKind, basis: x.basis as IqBasis, ko: splitOf(c, x.kind as IqKind, x.basis as IqBasis) ? BASIS_KO[x.basis as IqBasis] : "",
        questions: (Array.isArray(x.q) ? x.q as IqQuestion[] : []).map((q) => ({ title: questionTitle(q), mainQuestion: q.mainQuestion ?? "", intention: q.intention ?? "", tailQuestions: q.tailQuestions ?? [] })),
      }));
      const ans = await tx`select kind, basis, question_title as title, answer,
          to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as updated_at
        from admission.interview_answers where track_id = ${c.track_id}`;
      const ok = new Set(sets.flatMap((x) => x.questions.map((q) => `${x.kind}|${x.basis}|${q.title}`)));
      const filtered = ans.filter((a) => ok.has(`${a.kind}|${a.basis}|${a.title}`));
      const maxAt = (k: IqKind, b: IqBasis) => filtered.filter((a) => a.kind === k && a.basis === b).map((a) => String(a.updated_at)).sort().at(-1) ?? null;
      const answers_updated_at: Record<string, string | null> = { ps: maxAt("ps", ""), record: maxAt("record", "") };
      for (const x of sets) answers_updated_at[setKey(x.kind, x.basis)] = maxAt(x.kind, x.basis);
      return {
        student: { name: s.name, school_name: s.school_name }, target: c.target,
        sets: sets.map((x) => ({ ...x, answers_updated_at: answers_updated_at[setKey(x.kind, x.basis)] })),
        answers: filtered,
        annotations: await iqAnnotsFor(tx, c.track_id, ok),
        answers_updated_at,
      };
    },
  }),

  defineStudentAction({
    // 답변 저장하기(원본 saveStudentAnswers): 규칙은 lib saveAnswers 한 곳(지금 질문만·바뀐 것만·2만 자·끝냄 거부·base_at 동시 수정 보호)
    name: "stuIqSave",
    run: async ({ tx, link, body: b }) => {
      const c = await essayCtx(tx, link.track_id, true);
      const kind = kindIq(b.kind), basis = await basisOf(tx, c, kind, b.basis, true);
      const r = await saveAnswers(tx, c, BY, kind, basis, b.items as { title: string; answer: string }[], b.base_at, b.was);
      return { ...r, answers_updated_at: await iqAnswersAt(tx, c.track_id, kind, basis) };
    },
  }),

  defineStudentAction({
    // 입학요강·기출 목록(원본 PDF 목록, 학생도 봄). 올린 사람은 보내지 않는다. 숨긴 파일은 없음
    name: "stuMatList",
    run: async ({ tx, link, body: b }) => {
      const kind = b.kind === "exam" ? "exam" : b.kind === "guide" ? "guide" : fail("자료 종류를 고르세요.");
      if (kind === "exam" && isForeign(link.ws)) return { rows: [] }; // 외고·국제고는 기출문제 메뉴가 없음(54번 E-12)
      const rows = await tx`select id::int as id, school_name, file_name, file_size::float8 as file_size, created_at from admission.materials
        where workspace_id = ${link.ws} and kind = ${kind} and status = 'active' order by created_at desc, id desc`;
      return { rows };
    },
  }),

  defineStudentAction({
    // 보기 주소(비공개 저장소의 10분 주소, 원본처럼 화면 안에서 봄). 학생은 내려받기 주소를 받지 않는다
    name: "stuMatUrl",
    run: async ({ tx, link, body: b }) => {
      const n = Number(b.id);
      if (!Number.isSafeInteger(n) || n <= 0) fail("파일을 고르세요.");
      const [m] = await tx`select storage_bucket, storage_path from admission.materials where id = ${n} and workspace_id = ${link.ws} and status = 'active'
        and (kind = 'guide' or ${!isForeign(link.ws)})`;
      if (!m) fail("없는 파일입니다.", 404, "not_found");
      return { bucket: m.storage_bucket, path: m.storage_path };
    },
    after: async (prep) => {
      const p = prep as { bucket: string; path: string };
      return { ok: true, url: await signView(p.bucket, p.path, VIEW_SECONDS), seconds: VIEW_SECONDS };
    },
  }),
];
