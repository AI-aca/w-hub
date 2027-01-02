// 영재학교·과학고 입시 — 자소서 저장·잠금 규칙 한 곳(6-9). 선생님 화면(areas/admission/essay.ts)과 학생 링크 화면(6-11)이 이 파일을 그대로 쓴다.
//   원본(옛 과학고 저장소 eb11e38): savePersonalStatement·submitPersonalStatement·unlockPersonalStatement·get/setPsTeacherLock(backend_logic.js),
//   #btn-save-ps·#btn-submit-ps-final(script.js). 대조표 52번 3-3·5-4·6-2, 일부러 다른 곳은 4-9.
//   - 자소서는 그 해 입시 등록 줄(track_id)에 붙는다. 다른 학년도 등록 줄의 글·피드백·첨삭은 읽지도 쓰지도 않는다(두 학년도가 섞이지 않음).
//   - 저장 = 바뀐 문항마다 새 줄(같은 시각 = 한 묶음, 고치지 않음). 빈 칸으로 바꾼 글은 저장하지 않는다(원본 '저장 불가').
//   - 덮어쓰기 경고: 창을 연 뒤 다른 사람이 먼저 저장했으면(마지막 줄 번호가 다름) 저장하지 않고 알린다 → 확인하면 force 로 다시.
//   - 학생 저장·최종 제출: 선생님 잠금이면 PS_TEACHER_LOCKED, 최종제출 뒤면 ESSAY_FINAL 로 서버가 거부(studentEssayBlock). 선생님은 통과.
//   - 상태(작성전·작성중·최종제출)는 저장 뒤 서버가 DB 글로 다시 계산(essayStatus·nextEssayStatus, 6-2 계산 모듈).
//   - 상태·최종 제출·반려는 지원 학교마다(항목 116 검수 중간 1 — 영재학교가 먼저이고 떨어져도 과학고에 지원하므로, 영재학교를 제출해도 과학고 자소서는 계속 쓴다).
//     자리 = 입시 칸의 두 칸(0026): essay_status(과학고·외고 지원학교) · gifted_essay_status(영재학교 지원학교). 선생님 잠금은 학생 전체에 하나.
//   - 입시 칸(profiles)의 ver 는 합불·입시 정보(6-8)용이라 자소서 상태·잠금이 바뀌어도 올리지 않는다(합격·링크 표의 합불 고르기가 막히지 않게).
import type { Tx } from "./db.ts";
import { fail, strIn } from "./util.ts";
import { log } from "./audit.ts";
import { AREA, FOREIGN_WS } from "./admission_scope.ts";
import { type EssayRow, essayStatus, finalSubmitCheck, findSchoolConfig, nextEssayStatus, SPLIT_MARK, studentEssayBlock } from "./admission_essay.ts";
import { josa } from "./josa.ts";

export type Who = "학생" | "선생님";
export interface Detail { title: string; limit: number | null }
export interface Question { label: string; content: string; limit: number | null; details: Detail[] }
export interface Conf { id: number; name: string; admissionYear: number | null; includeSpaces: boolean; questions: Question[] }
export interface Profile { essay_status: string; essay_teacher_lock: boolean; essay_lock_note: string; essay_locked_at: string | null; student_memo: string }
/** 자소서를 쓰는 학교 하나: 과학고 지원학교(sci) · 영재학교 지원학교(gifted, 작업공간 A) · 외고·국제고 지원학교(foreign, 작업공간 B). 학교마다 자소서가 따로(글 꼬리표 = 학교 이름) */
export interface EssaySchool { kind: "sci" | "gifted" | "foreign"; name: string; conf: Conf | null; status: string }
type Kind = EssaySchool["kind"];
/** 학교 종류 → 상태 칸(0026): 영재학교만 따로, 과학고·외고(그리고 학교가 없을 때)는 essay_status */
export const statusCol = (kind: Kind | undefined): "essay_status" | "gifted_essay_status" => (kind === "gifted" ? "gifted_essay_status" : "essay_status");
/** 학생 한 명을 한 값으로 셀 때(목록 숫자 칸·상태 칸 정렬·첫 화면): 모든 학교가 최종제출이면 '최종제출', 하나라도 쓰기 시작했으면 '작성중', 아니면 '작성전'. 학교가 없으면 fallback */
export function overallStatus(sts: readonly string[], fallback: string): string {
  if (!sts.length) return fallback;
  if (sts.every((x) => x === "최종제출")) return "최종제출";
  return sts.some((x) => x === "작성중" || x === "최종제출") ? "작성중" : "작성전";
}
/** undecided = 외고·국제고(작업공간 B)에서 지원학교를 아직 정하지 않음(target = '지원학교 미정' 꼬리표, 기본 문항으로 작성·저장만 됨)
 *  schools = 이 학생이 자소서를 쓰는 학교 전부(작업공간 A: 과학고 지원학교 → 영재학교 지원학교 차례, 같은 이름은 한 번). primary = 첫 학교(꼬리표 없는 옛 글을 이 학교 글로 봄)
 *  target·conf = 고른 학교(essayCtx 의 pick, 없거나 목록에 없으면 첫 학교) — 최종 제출·AI 문항 찾기·예상질문이 이 학교를 쓴다.
 *  profile.essay_status = 고른 학교의 상태(학교마다 따로 — 0026). 학교마다의 상태는 schools[].status */
export interface EssayCtx {
  track_id: number; student_id: string; workspace_id: string; school_year: number; track_status: string; student_status: string; target: string; conf: Conf | null; profile: Profile; undecided: boolean;
  schools: EssaySchool[]; primary: string;
}

// ── 외고·국제고: 지원학교 미정(54번 3-3·E-5) ──────────────────────────────────
//   지원학교가 비어 있으면(또는 '지원학교 미정'이면) 글은 꼬리표 '지원학교 미정'으로 저장하고, 문항은 설정의 '지원학교 미정' 학교 줄을 먼저 쓰고
//   없으면 아래 기본 세트(통합문항 1개·1,500자·공백 포함)를 쓴다. 작성·저장은 되고 막는 것은 4가지만(최종 제출·AI 도움받기·AI 체크리스트·자소서 기반 예상질문).
export const UNASSIGNED = "지원학교 미정";
export const UNASSIGNED_CONF: Conf = {
  id: 0, name: UNASSIGNED, admissionYear: null, includeSpaces: true,
  questions: [{ label: "통합문항", content: "자기주도 학습 과정, 지원 동기, 입학 후 활동 계획 등을 자유롭게 쓰세요.", limit: 1500, details: [] }],
};
/** 지원학교 미정 학생에게 막는 일(원본 blockIfTargetSchoolMissing 이 부르던 4곳) */
export type UndecidedBlock = "submit" | "help" | "checklist" | "iq_ps";
const UNDECIDED_WHAT: Record<UndecidedBlock, string> = { submit: "최종 제출", help: "AI 의견 받기", checklist: "AI 점검", iq_ps: "자소서 기반 예상질문 만들기" };
export function blockUndecided(ctx: EssayCtx, what: UndecidedBlock, who: Who = "선생님"): void {
  if (!ctx.undecided) return;
  fail(who === "학생"
    ? `지원학교가 아직 정해지지 않아 ${josa(UNDECIDED_WHAT[what], "을")} 할 수 없습니다. 지금은 지원학교 미정 기본 문항으로 자소서 작성·저장만 할 수 있습니다.`
    : `지원학교가 정해지지 않은 학생은 ${josa(UNDECIDED_WHAT[what], "을")} 할 수 없습니다. 학생 목록의 [입시 정보]에서 지원학교를 먼저 정해 주세요.`, 409, "target_unset");
}
/** 작업공간 B 학생의 지원학교 칸 → 글 꼬리표(빈 값 = '지원학교 미정'). 작업공간 A는 그대로 */
export const effTarget = (ws: string, target: string): string => (ws === FOREIGN_WS && (!target.trim() || target.trim() === UNASSIGNED) ? UNASSIGNED : target);
/** 자소서 첨삭 대기(항목 117 뼈대 5, 총괄 결정 1 · #179 검수 중간 1): 글(학교 꼬리표 school_name)마다 학생 쪽 마지막 저장(essays.writer 학생 · 옛 자료의 빈 값) 뒤에
 *  그 글에 남긴 선생님 손(선생님 글 저장 · 피드백 essay_feedback · 첨삭 annotations — 첨삭은 선생님만 단다)이 없으면 그 글은 대기. 한 글이라도 대기면 그 등록 줄은 대기.
 *  시각 비교는 SQL 안에서(마이크로초까지). 목록(admEssayList review_wait)과 홈('자소서 · 첨삭 대기', core/home.ts)이 같이 쓴다 — 돌려주는 것 = 대기인 등록 줄 번호 */
export async function essayReviewWait(tx: Tx, tids: number[]): Promise<Set<number>> {
  if (!tids.length) return new Set();
  const rows = await tx`with e as (select track_id, school_name, max(saved_at) filter (where writer <> '선생님') as s, max(saved_at) filter (where writer = '선생님') as t
          from admission.essays where track_id = any(${tids}::bigint[]) group by 1, 2),
        f as (select track_id, school_name, max(updated_at) as t from admission.essay_feedback where track_id = any(${tids}::bigint[]) group by 1, 2),
        n as (select track_id, school_name, max(updated_at) as t from admission.annotations where track_id = any(${tids}::bigint[]) group by 1, 2)
    select distinct e.track_id::int as track_id from e left join f using (track_id, school_name) left join n using (track_id, school_name)
    where e.s is not null and coalesce(greatest(e.t, f.t, n.t) >= e.s, false) = false`;
  return new Set(rows.map((r) => r.track_id as number));
}
/** 자소서 목록(admEssayList)의 학교들: 작업공간 A 과학고 지원학교 → 영재학교 지원학교(같은 이름은 한 번) · B 지원학교(미정이면 꼬리표). status = 학교마다의 상태.
 *  목록과 첫 화면('자소서 · 첨삭 대기', core/home.ts)이 같이 쓴다 — 학생 한 값은 overallStatus(schools 의 상태, sciStatus) */
export function essaySchools(ws: string, target: string, gifted: string, sciStatus: string, giftedStatus: string): { kind: string; name: string; status: string }[] {
  const fo = ws === FOREIGN_WS, sci = effTarget(ws, target), g = gifted.trim();
  return [
    ...(sci ? [{ kind: fo ? "foreign" : "sci", name: sci, status: sciStatus }] : []),
    ...(!fo && g && g !== sci ? [{ kind: "gifted", name: g, status: giftedStatus }] : []),
  ];
}

/** 학생이 막혔을 때 보이는 말(원본 PS_TEACHER_LOCK_SAVE_MSG 등). 화면은 code 로 알아본다 */
export const BLOCK_MSG = {
  PS_TEACHER_LOCKED: "선생님이 자소서를 잠갔습니다. 지금은 고치기·저장·최종 제출을 할 수 없고 읽기만 할 수 있습니다.",
  ESSAY_FINAL: "최종 제출한 자소서는 고칠 수 없습니다. 고쳐야 하면 선생님께 요청하세요.",
} as const;
const NO_PROFILE: Profile = { essay_status: "작성전", essay_teacher_lock: false, essay_lock_note: "", essay_locked_at: null, student_memo: "" };

/** 끝낸·보관 학생은 읽기만(52번 E-12): 자소서를 바꾸는 동작(저장·잠금·반려·첨삭·AI·AI 초기화)은 모두 이 확인을 먼저 거친다 */
export const DONE_MSG = "입시를 끝냈거나 명단에서 뺀 학생입니다. 자소서는 볼 수만 있습니다(지원·합격 › 지원 결과 표의 [고치기]에서 다시 관리하면 고칠 수 있습니다).";
/** 막는 규칙은 하나, 말만 무엇(자소서 · 예상질문)과 누구(학생 · 선생님)에 따라 다르다 — 예상질문(admission_interview.ts)도 이 함수를 쓴다 */
const DONE_SAY = {
  essay: { 선생님: DONE_MSG, 학생: "지금은 고치거나 제출할 수 없습니다. 선생님께 요청하세요." },
  iq: { 선생님: "입시를 끝냈거나 명단에서 뺀 학생입니다. 예상질문은 볼 수만 있습니다(지원·합격 › 지원 결과 표의 [고치기]에서 다시 관리하면 만들거나 삭제할 수 있습니다).",
    학생: "지금은 답을 저장할 수 없습니다. 선생님께 요청하세요." },
} as const;
export function mustBeOpen(ctx: EssayCtx, who: Who = "선생님", what: keyof typeof DONE_SAY = "essay"): void {
  if (ctx.track_status !== "active" || ctx.student_status !== "active") fail(DONE_SAY[what][who], 409, "track_done");
}

/** 학교 문항 설정(원본 findSchoolConfig: 학교+학년도 → 학년도 빈 기본 세트 → 학교 이름만). 창을 열 때마다 서버가 새로 읽는다(58) */
export async function schoolConf(tx: Tx, ws: string, name: string, year: number): Promise<Conf | null> {
  if (!name) return null;
  const rows = await tx`select s.id::int as id, s.school_name as name, s.school_year as "admissionYear", s.include_spaces as "includeSpaces",
      coalesce((select json_agg(json_build_object('label', q.label, 'content', q.content, 'limit', q.limit_chars,
                  'details', coalesce((select json_agg(json_build_object('title', d.title, 'limit', d.limit_chars) order by d.sort, d.id)
                                       from admission.essay_question_details d where d.question_id = q.id), '[]'::json)) order by q.sort, q.id)
                from admission.essay_questions q where q.school_id = s.id), '[]'::json) as questions
    from admission.essay_schools s where s.workspace_id = ${ws} and s.school_name = ${name} order by s.sort, s.id`;
  return findSchoolConfig(rows as unknown as Conf[], name, year);
}

/** 자소서 화면의 바탕(등록 줄·입시 칸·지원학교들·문항 설정). 범위 확인(센터·작업공간·학생 링크)은 부르는 쪽이 먼저 한다.
 *  pick = 고를 학교 이름(영재학교·과학고 둘 다 지원한 학생). 영재학교 지원학교는 입시 칸(profiles.gifted_school)에서 읽는다 —
 *  과학고 지원학교 표(targets)에 넣지 않으므로 합격·링크의 과학고 숫자에 섞이지 않는다 */
export async function essayCtx(tx: Tx, trackId: number, lock = false, pick = "", strict = false): Promise<EssayCtx> {
  if (lock) await tx`select pg_advisory_xact_lock(hashtext(${`adm-essay|${trackId}`}))`;
  const [t] = await tx`select t.id::int as track_id, t.student_id::text as student_id, s.workspace_id, t.school_year, t.status as track_status, s.status as student_status,
      coalesce((select x.school_name from admission.targets x where x.track_id = t.id order by x.sort, x.id limit 1), '') as target,
      coalesce((select trim(g.gifted_school) from admission.profiles g where g.track_id = t.id), '') as gifted
    from people.student_tracks t join people.students s on s.id = t.student_id where t.id = ${trackId} and t.track in ('sci', 'foreign')`;
  if (!t) fail("입시 관리 학생이 아닙니다.", 404, "not_found");
  const [p] = await tx`select essay_status, gifted_essay_status, essay_teacher_lock, essay_lock_note, essay_locked_at, student_memo from admission.profiles where track_id = ${trackId}`;
  const pf = (p as unknown as Profile & { gifted_essay_status: string }) ?? { ...NO_PROFILE, gifted_essay_status: "작성전" };
  const stOf = (kind: Kind) => pf[statusCol(kind)];
  const { gifted, ...base } = t as unknown as Omit<EssayCtx, "conf" | "profile" | "undecided" | "schools" | "primary"> & { gifted: string };
  const fo = base.workspace_id === FOREIGN_WS, sci = effTarget(base.workspace_id, base.target), undecided = sci === UNASSIGNED && fo;
  const schools: EssaySchool[] = [];
  const sk: Kind = fo ? "foreign" : "sci";
  if (sci) schools.push({ kind: sk, name: sci, conf: (await schoolConf(tx, base.workspace_id, sci, base.school_year)) ?? (undecided ? UNASSIGNED_CONF : null), status: stOf(sk) });
  if (!fo && gifted && gifted !== sci) schools.push({ kind: "gifted", name: gifted, conf: await schoolConf(tx, base.workspace_id, gifted, base.school_year), status: stOf("gifted") });
  const hit = schools.find((x) => x.name === pick);
  // strict = 상태를 바꾸는 동작(최종 제출·반려): 고른 학교가 지금 지원학교가 아니면 첫 학교로 바꿔 치지 않고 멈춘다(검수 Tz4 낮음 1 — 화면을 열어 둔 사이 지원학교가 바뀜)
  if (strict && pick && !hit) fail(SCHOOL_GONE, 409, "conflict");
  const chosen = hit ?? schools[0];
  const { gifted_essay_status: _g, ...prof } = pf;
  return { ...base, target: chosen?.name ?? "", conf: chosen?.conf ?? null, profile: { ...prof, essay_status: chosen?.status ?? prof.essay_status }, undecided, schools, primary: schools[0]?.name ?? "" };
}

export const SCHOOL_GONE = "지원학교가 바뀌었습니다. 다시 불러온 뒤 해 주세요.";
/** 학교 이름을 받아 쓰는 동작(AI 시작·첨삭 달기): 지금 지원학교도, 이 등록 줄에 글이 있는 학교((구) 문항)도 아니면 멈춘다(빈 이름은 예전처럼 둠) */
export async function mustSchool(tx: Tx, ctx: EssayCtx, school: string): Promise<void> {
  if (!school || ctx.schools.some((x) => x.name === school)) return;
  const [r] = await tx`select 1 from admission.essays where track_id = ${ctx.track_id} and school_name = ${school} limit 1`;
  if (!r) fail(SCHOOL_GONE, 409, "conflict");
}

/** 그 해 자소서 줄(저장 시각 오름차순) — 상태 계산·최신 글용. 다른 등록 줄(학년도) 글은 넣지 않는다 */
export async function essayRows(tx: Tx, trackId: number) {
  return await tx`select e.id::int as id, e.school_name, e.question_label, e.content, e.writer, e.saved_at, coalesce(u.name, '') as by_name
    from admission.essays e left join core.users u on u.email = e.saved_by where e.track_id = ${trackId} order by e.saved_at, e.id`;
}
type ERow = { id: number; school_name: string; question_label: string; content: string | null; writer: string; saved_at: string; by_name: string };

/** 문항 열쇠(학교|라벨) → 최신 글. 지원학교 문항은 꼬리표 없는 옛 글을 대신 쓴다(원본 폴백) */
export function latestOf(rows: ERow[], target: string): Map<string, ERow> {
  const m = new Map<string, ERow>();
  for (const r of rows) if (r.content !== null) m.set(`${r.school_name}|${r.question_label}`, r);
  for (const [k, r] of [...m]) if (k.startsWith("|") && !m.has(`${target}|${r.question_label}`)) m.set(`${target}|${r.question_label}`, r);
  return m;
}
/** 쓸 수 있는 문항 열쇠: 지원학교(영재학교·과학고 모두) 문항 + 이 등록 줄에 글이 있는 다른 학교 문항(원본 '(구) [학교] 문항') */
export function allowedKeys(ctx: EssayCtx, rows: ERow[]): Set<string> {
  const s = new Set(ctx.schools.flatMap((x) => (x.conf?.questions ?? []).map((q) => `${x.name}|${q.label}`)));
  for (const r of rows) if (r.school_name) s.add(`${r.school_name}|${r.question_label}`);
  return s;
}

/** 저장 뒤 상태 다시 계산(원본 3단계)을 지원 학교마다(원본 calcPsStatusForSchool 을 학교마다 — 학교 상태는 서로 섞지 않음). 입시 칸이 없으면 만든다.
 *  학교가 없으면 꼬리표 없는 옛 글로 essay_status 만. 돌려줌 = 고른 학교(ctx.target)의 지금 상태 */
async function restatus(tx: Tx, ctx: EssayCtx, by: string, rows: ERow[]): Promise<string> {
  const er: EssayRow[] = rows.map((r) => ({ student: String(ctx.track_id), school: r.school_name, question: r.question_label, content: r.content, saved_at: r.saved_at }));
  const list: EssaySchool[] = ctx.schools.length ? ctx.schools : [{ kind: "sci", name: ctx.target, conf: null, status: ctx.profile.essay_status }];
  for (const s of list) {
    const next = nextEssayStatus(s.status, essayStatus(er, s.name));
    if (!next) continue;
    await setProfile(tx, ctx.track_id, by, { [statusCol(s.kind)]: next });
    s.status = next;
  }
  const now = (list.find((s) => s.name === ctx.target) ?? list[0]).status;
  ctx.profile.essay_status = now;
  return now;
}
/** 지원학교를 바꾼 뒤 그 학교 자소서 상태 다시 계산(외고 원본: 학교 변경 → 새 학교 꼬리표 글 기준 작성전·작성중, 최종제출도 풀림).
 *  which = 바꾼 학교: main(과학고·외고 지원학교, essay_status) · gifted(영재학교 지원학교, gifted_essay_status). 다른 학교 상태는 그대로.
 *  같은 트랜잭션 안에서 부른다 — 뒤 단계가 실패하면 지원학교·상태가 함께 되돌아간다. 돌려줌 = { from, to } */
export async function restatusForTarget(tx: Tx, trackId: number, ws: string, newTarget: string, by: string, which: "main" | "gifted" = "main"): Promise<{ from: string; to: string }> {
  await tx`select pg_advisory_xact_lock(hashtext(${`adm-essay|${trackId}`}))`;
  const col = statusCol(which === "gifted" ? "gifted" : "sci");
  const [p] = await tx`select essay_status, gifted_essay_status from admission.profiles where track_id = ${trackId}`;
  const from = String(p?.[col] ?? "작성전");
  const rows = await essayRows(tx, trackId) as unknown as ERow[];
  const er: EssayRow[] = rows.map((r) => ({ student: String(trackId), school: r.school_name, question: r.question_label, content: r.content, saved_at: r.saved_at }));
  const name = which === "gifted" ? newTarget.trim() : effTarget(ws, newTarget);
  const to = name ? essayStatus(er, name) : "작성전";
  if (to !== from) await setProfile(tx, trackId, by, { [col]: to });
  return { from, to };
}

/** 입시 칸 고치기(없으면 만듦). ver 는 올리지 않는다(위 머리말) */
export async function setProfile(tx: Tx, trackId: number, by: string, set: Record<string, unknown>): Promise<void> {
  await tx`insert into admission.profiles ${tx({ track_id: trackId, ...set, created_by: by, updated_by: by } as never)}
    on conflict (track_id) do update set ${tx(set as never)}, updated_at = now(), updated_by = ${by}`;
}

export interface SaveItem { school: string; label: string; content: string }
export interface FbItem { school: string; label: string; feedback: string; ver: number }
export type SaveResult =
  | { ok: true; saved: number; feedback: number; status: string; last: number }
  | { ok: false; conflict: { at: string; writer: string; by_name: string; what: "essay" | "feedback"; /** 지금 있는 마지막 줄 — 화면이 이것까지 보고 '그래도 저장'을 고른다 */ last?: number } };

/** 화면이 보냈지만 답을 못 받은 글들(body.was) 읽기: 20개까지, 모양이 틀린 것은 없는 것으로(그러면 전처럼 한 번 묻는다) */
export const wasItems = (v: unknown): SaveItem[] => (Array.isArray(v) ? v.slice(-20) as Record<string, unknown>[] : []).filter((x) => typeof x?.content === "string")
  .map((x) => ({ school: String(x.school ?? ""), label: String(x.label ?? ""), content: x.content as string }));
/** 저장(원본 #btn-save-ps + savePersonalStatement). base = 창을 열 때(또는 '그래도 저장'을 고를 때) 본 마지막 자소서 줄 번호. was = 보냈지만 답을 못 받은 내 글들. 학생은 피드백을 보내지 않는다 */
export async function saveEssay(tx: Tx, ctx: EssayCtx, p: { who: Who; by: string; items: SaveItem[]; feedback?: FbItem[]; base: number; force: boolean; was?: SaveItem[] }): Promise<SaveResult> {
  if (p.who === "학생") {
    // 선생님 잠금이 먼저, 그다음 저장하려는 학교마다 최종제출인지(학교마다 따로 — 영재학교를 제출해도 과학고 글은 저장된다). 지금 지원학교가 아닌 학교((구) 문항)는 첫 학교 상태를 따른다
    const stOf = (school: string) => (ctx.schools.find((x) => x.name === school) ?? ctx.schools[0])?.status ?? ctx.profile.essay_status;
    const sts = p.items.length ? p.items.map((i) => stOf(i.school)) : [ctx.profile.essay_status];
    const b = studentEssayBlock({ essay_teacher_lock: ctx.profile.essay_teacher_lock, essay_status: sts.includes("최종제출") ? "최종제출" : "" });
    if (b) fail(BLOCK_MSG[b], 423, b);
    if (p.feedback?.length) fail("선생님 의견은 선생님만 쓸 수 있습니다.", 403, "forbidden");
  }
  mustBeOpen(ctx, p.who);
  const rows = await essayRows(tx, ctx.track_id) as unknown as ERow[];
  const ok = allowedKeys(ctx, rows), latest = latestOf(rows, ctx.primary);
  const items = p.items.filter((i) => {
    if (!ok.has(`${i.school}|${i.label}`)) fail(`'${i.label}' 문항은 이 학생의 문항이 아닙니다. 다시 불러온 뒤 해 주세요.`, 409, "conflict");
    if (i.content.length > 100000) fail(`'${i.label}' 문항 글이 너무 깁니다(10만 자까지).`);
    const prev = latest.get(`${i.school}|${i.label}`)?.content ?? "";
    return i.content !== prev && i.content.split(SPLIT_MARK).join("").trim() !== ""; // 바뀌었고 빈 칸이 아닌 것만
  });
  const fbs: FbItem[] = [];
  for (const f of p.feedback ?? []) {
    if (!ok.has(`${f.school}|${f.label}`)) fail(`'${f.label}' 문항은 이 학생의 문항이 아닙니다. 다시 불러온 뒤 해 주세요.`, 409, "conflict");
    if (f.feedback.length > 20000) fail(`'${f.label}' 문항 의견이 너무 깁니다(2만 자까지).`);
    const [cur] = await tx`select f.ver, f.feedback, f.updated_at, coalesce(u.name, '') as by_name from admission.essay_feedback f left join core.users u on u.email = f.updated_by
      where f.track_id = ${ctx.track_id} and f.school_name = ${f.school} and f.question_label = ${f.label}`;
    if ((cur?.feedback ?? "") === f.feedback) continue;
    if ((cur?.ver ?? 0) !== f.ver && !p.force) return { ok: false, conflict: { at: cur!.updated_at, writer: "선생님", by_name: cur!.by_name, what: "feedback" } };
    fbs.push(f);
  }
  const last = rows.reduce((m, r) => Math.max(m, r.id), 0);
  // 창을 연 뒤(base 뒤) 들어온 글 가운데 내가 지금 보내는 글과 같은 것은 충돌로 치지 않는다 — 응답을 못 받은 내 앞 저장(항목 128 L8). 그 뒤에 더 고쳤으면 앞에 보낸 글(was)로 알아본다
  const mine = new Map(p.items.map((i) => [`${i.school}|${i.label}`, i.content]));
  const sent = (x: ERow) => x.writer === p.who && !!p.was?.some((i) => i.school === x.school_name && i.label === x.question_label && i.content === x.content);
  const other = rows.filter((x) => x.id > p.base && mine.get(`${x.school_name}|${x.question_label}`) !== x.content && !sent(x)).reduce((m, x) => Math.max(m, x.id), 0);
  if (items.length && other && !p.force) {
    const r = rows.find((x) => x.id === other)!;
    return { ok: false, conflict: { at: r.saved_at, writer: r.writer || "이름 없음", by_name: r.by_name, what: "essay", last } };
  }
  let newLast = last;
  if (items.length) {
    const ins = await tx`insert into admission.essays ${tx(items.map((i) => ({ track_id: ctx.track_id, school_name: i.school, question_label: i.label, content: i.content, writer: p.who, saved_by: p.by })) as never)}
      returning id::int as id, school_name, question_label, content, writer, saved_at`;
    newLast = Math.max(...ins.map((r) => r.id as number));
    rows.push(...(ins as unknown as ERow[]));
  }
  for (const f of fbs) {
    await tx`insert into admission.essay_feedback (track_id, school_name, question_label, feedback, updated_by) values (${ctx.track_id}, ${f.school}, ${f.label}, ${f.feedback}, ${p.by})
      on conflict (track_id, school_name, question_label) do update set feedback = excluded.feedback, ver = admission.essay_feedback.ver + 1, updated_at = now(), updated_by = excluded.updated_by`;
  }
  const status = await restatus(tx, ctx, p.by, rows);
  if (items.length || fbs.length) {
    await log(tx, p.by, p.who === "학생" ? "자소서 저장(학생)" : "자소서 저장", { track_id: ctx.track_id, questions: items.map((i) => i.label), feedback: fbs.map((f) => f.label) }, ctx.workspace_id, AREA);
  }
  return { ok: true, saved: items.length, feedback: fbs.length, status, last: newLast };
}

/** 최종 제출로 잠길 글 가운데 학생이 못 본 것(틀353): 고른 지원학교(ctx.target) 문항의 지금 글이 화면을 연 뒤(base 뒤)에 들어왔고 내가 보낸 글도 아니면 그 줄. 없으면 null */
export async function unseenFinal(tx: Tx, ctx: EssayCtx, base: number, sent: SaveItem[]): Promise<SaveResult | null> {
  const rows = await essayRows(tx, ctx.track_id) as unknown as ERow[], latest = latestOf(rows, ctx.primary);
  const r = (ctx.conf?.questions ?? []).map((q) => latest.get(`${ctx.target}|${q.label}`))
    .find((x) => x && x.id > base && !sent.some((i) => i.school === ctx.target && i.label === x.question_label && i.content === x.content));
  return r ? { ok: false, conflict: { at: r.saved_at, writer: r.writer || "이름 없음", by_name: r.by_name, what: "essay", last: rows.reduce((m, x) => Math.max(m, x.id), 0) } } : null;
}
/** 최종 제출(학생만, 6-11 이 부름 — 원본 #btn-submit-ps-final): 막힘 확인 → 고른 지원학교(ctx.target) 문항이 모두 써졌는지 DB 최신 글로 다시 검사 → 그 학교만 '최종제출'.
 *  영재학교·과학고 둘 다 지원한 학생은 학생이 보고 있는 학교 문항만 검사하고 그 학교만 잠근다(다른 학교 자소서는 계속 쓸 수 있음 — 0026) */
export async function submitFinal(tx: Tx, ctx: EssayCtx, by: string): Promise<void> {
  const b = studentEssayBlock(ctx.profile);
  if (b) fail(BLOCK_MSG[b], 423, b);
  mustBeOpen(ctx, "학생");
  blockUndecided(ctx, "submit", "학생");
  const latest = latestOf(await essayRows(tx, ctx.track_id) as unknown as ERow[], ctx.primary);
  const c = finalSubmitCheck((ctx.conf?.questions ?? []).map((q) => q.label), (l) => latest.get(`${ctx.target}|${l}`)?.content);
  if (!c.ok) fail(c.reason === "NO_QUESTIONS" ? "지원학교 문항이 아직 정해지지 않았습니다. 선생님께 요청하세요." : `'${c.label}' 문항이 비어 있습니다. 모든 문항을 쓴 뒤 제출하세요.`, 409, c.reason);
  await setProfile(tx, ctx.track_id, by, { [statusCol(chosenKind(ctx))]: "최종제출" });
  await log(tx, by, "자소서 최종 제출", { track_id: ctx.track_id, ...(ctx.schools.length > 1 ? { school: ctx.target } : {}) }, ctx.workspace_id, AREA);
}
const chosenKind = (ctx: EssayCtx): Kind | undefined => ctx.schools.find((x) => x.name === ctx.target)?.kind;

/** 최종 제출 반려(원본 '최종 제출 반려 및 락 해제', 관리만): 고른 학교(ctx.target)의 상태만 '작성중'으로 — 다른 학교 제출은 그대로 */
export async function unlockFinal(tx: Tx, ctx: EssayCtx, by: string): Promise<void> {
  mustBeOpen(ctx);
  if (ctx.profile.essay_status !== "최종제출") fail("최종 제출 상태가 아닙니다. 다시 불러온 뒤 확인하세요.", 409, "conflict");
  await setProfile(tx, ctx.track_id, by, { [statusCol(chosenKind(ctx))]: "작성중" });
  await log(tx, by, "자소서 최종 제출 반려", { track_id: ctx.track_id, ...(ctx.schools.length > 1 ? { school: ctx.target } : {}) }, ctx.workspace_id, AREA);
}

/** 선생님 잠금(59, 원본 setPsTeacherLock): 잠그기(메모 300자)·풀기. 최종제출과 별개. 이미 그 상태면 그대로 알린다(창을 열 때·누를 때 DB 를 새로 읽음) */
export async function setLock(tx: Tx, ctx: EssayCtx, by: string, lock: boolean, note: string): Promise<{ changed: boolean; note_lost?: boolean }> {
  mustBeOpen(ctx);
  const memo = strIn(note, 300, "학생에게 보일 메모는");
  // 이미 그 상태면 그대로 둔다. note_lost = 다른 분이 먼저 잠가 이 메모는 들어가지 않음(같은 메모면 앞에 보낸 것이 들어간 것)
  if (ctx.profile.essay_teacher_lock === lock) return { changed: false, note_lost: lock && !!memo && memo !== ctx.profile.essay_lock_note };
  await setProfile(tx, ctx.track_id, by, lock ? { essay_teacher_lock: true, essay_lock_note: memo, essay_locked_at: new Date().toISOString() }
    : { essay_teacher_lock: false, essay_lock_note: "", essay_locked_at: null });
  await log(tx, by, lock ? "자소서 선생님 잠금" : "자소서 선생님 잠금 풀기", { track_id: ctx.track_id, note_chars: lock ? memo.length : 0 }, ctx.workspace_id, AREA);
  return { changed: true };
}
