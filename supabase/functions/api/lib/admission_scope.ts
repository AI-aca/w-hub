// 입시 — 범위 확인(작업공간·등록·센터)과 설정 읽기. 입시 동작(areas/admission)이 모두 이것을 부른다.
//   대상 = 그 작업공간의 입시 구분으로 등록된 학생(people.student_tracks, 관리 중·끝냄 모두)만(57번 2절).
//     작업공간 A = 영재학교·과학고(track 'sci'), 작업공간 B = 외고·국제고(track 'foreign', 7단계). 구분은 trackOfWs 한 곳에서만 정한다.
//   등록하지 않은 학생·다른 센터 학생·다른 작업공간 학생은 '없음'으로 보인다(있는지조차 알리지 않음). 센터 범위 = 권한의 center_ids(빈 값 = 전체).
//   작업공간 A에만 있는 기능(일괄 진단·합격 사례·400점 진단·진단지·옛 과학고 채점 근거)은 onlyWeizAdm 으로 막는다(외고에 없는 기능, 54번 E-12).
import type { Tx } from "./db.ts";
import { type AreaAccess, ROLE_RANK } from "./perm.ts";
import { fail } from "./util.ts";
import { normalizeScoring, type Scoring } from "./admission_score.ts";
import { josa } from "./josa.ts";

export const AREA = "admission";
/** 작업공간 A(영재학교·과학고) */
export const ADM_WS = "weiz";
/** 작업공간 B(외고·국제고) */
export const FOREIGN_WS = "yonsei";
/** 입시 영역이 있는 작업공간 */
export const ADM_WS_SET: ReadonlySet<string> = new Set([ADM_WS, FOREIGN_WS]);
export type AdmTrack = "sci" | "foreign";
/** 생기부 PDF 저장소(비공개). 저장소 한도는 30MB — 옛 사이트에서 옮겨 오는 파일에 18MB 를 조금 넘는 것이 있어(항목 192). 화면에서 올리기와 AI 읽기는 아래 RECORD_MAX 까지만 */
export const RECORD_BUCKET = { id: "records", maxBytes: 30 * 1024 * 1024, mime: ["application/pdf"] };
/** 화면에서 올리는 생기부 PDF 한 개 · AI 에 한 번에 보내는 PDF 한도 20MB(옛 외고 사이트 76b8f32 script.js 4482~4486 과 같게. 보내면 27MB 쯤 — AI 쪽 한도는 PDF 50MB) */
export const RECORD_MAX = 20 * 1024 * 1024;
/** 생기부 보기 짧은 주소 유효 시간(과학고 원본 eb11e38 과 같게 10분, 52번 3-4·카드 59) */
export const VIEW_SECONDS = 600;

export function admWs(ws: string): void {
  if (!ADM_WS_SET.has(ws)) fail("이 작업공간에는 입시 관리가 없습니다.", 404, "not_found");
}
/** 작업공간의 입시 등록 구분(people.student_tracks.track): A = 'sci', B = 'foreign'. 입시가 없는 작업공간이면 404 */
export function trackOfWs(ws: string): AdmTrack {
  admWs(ws);
  return ws === FOREIGN_WS ? "foreign" : "sci";
}
/** 외고·국제고(작업공간 B)인지 */
export const isForeign = (ws: string): boolean => ws === FOREIGN_WS;
/** 작업공간 A에만 있는 기능(외고·국제고에는 만들지 않음, 54번 E-12). 다른 작업공간이면 404 */
export function onlyWeizAdm(ws: string): void {
  if (ws !== ADM_WS) fail("외고·국제고 입시에는 없는 기능입니다.", 404, "not_found");
}
/** 외고·국제고(작업공간 B)에만 있는 기능(160점 채점·공통과제·공통면접질문·모의면접). 다른 작업공간이면 404 */
export function onlyForeignAdm(ws: string): void {
  if (ws !== FOREIGN_WS) fail("외고·국제고 입시에만 있는 기능입니다.", 404, "not_found");
}

/** 작업공간 전체가 같이 쓰는 입시 설정·자료(진단 기준·AI 지시문·자소서 문항·문자 안내·합격 사례·입학요강·공통과제·공통면접질문)는
 *  센터 제한 없는 관리(원장님·모든 센터 관리)만 바꾼다 — 분석 ai_cfg 의 wideOnly 와 같은 규칙. 센터 제한 관리면 403 */
export function admWideOnly(a: AreaAccess, what: string): void {
  if (a.center_ids) fail(`${josa(what, "은")} 전체 센터가 같이 쓰므로 원장님이나 전체 센터를 맡은 관리 권한만 바꿀 수 있습니다.`, 403, "forbidden");
}

/** 학생 · 학부모 연락처를 볼 수 있는 가장 낮은 권한 — [연락처] 표(contacts.ts)와 점수 근거(scibasis.ts · foreign.ts)가 같이 쓴다 */
export const CONTACT_NEED = "editor";
const seesContact = (a: AreaAccess): boolean => ROLE_RANK[a.role] >= ROLE_RANK[CONTACT_NEED];
/** 점수 근거 머리에 적는 학생 연락처. 볼 수 없는 권한이면 빈 묶음(칸이 아예 가지 않는다) */
export const contactOf = async (tx: Tx, a: AreaAccess, studentId: string): Promise<{ student_phone?: string }> =>
  seesContact(a) ? { student_phone: String((await tx`select student_phone from people.students where id = ${studentId}`)[0]?.student_phone ?? "") } : {};

/** 센터 조건(SQL 조각용): null = 전체 */
export const centerIds = (a: AreaAccess): number[] | null => a.center_ids;

/** 목록 동작(admList·admEssayList·admIqList)의 학생 한 명 거르기(body.student_id, 빼면 null = 전체).
 *  학생 한 명 화면 [입시] 탭이 같은 목록 계산을 그 학생 줄만 받으려고 쓴다. 권한·센터 범위·등록 조건은 목록과 같다. */
export function onlyStudent(b: Record<string, unknown>): string | null {
  if (b.student_id == null || b.student_id === "") return null;
  const sid = String(b.student_id);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid)) fail("학생을 고르세요.");
  return sid.toLowerCase(); // 학생 번호는 소문자로(대문자로 받아도 같은 학생 — 검수 R8kP 낮음-1)
}

export interface AdmStudent { id: string; name: string; name_no: number; center_id: number | null; school_name: string; memo: string; status: string }

/** 입시 학생 한 명(등록·센터 확인). 없으면 404 */
export async function admStudent(tx: Tx, ws: string, access: AreaAccess, id: unknown, lock = false): Promise<AdmStudent> {
  const track = trackOfWs(ws);
  const sid = String(id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(sid)) fail("학생을 고르세요.");
  const ids = centerIds(access);
  const [s] = await tx`select s.id::text as id, s.name, s.name_no, s.center_id::int as center_id, s.school_name, s.memo, s.status
    from people.students s
    where s.id = ${sid} and s.workspace_id = ${ws}
      and exists (select 1 from people.student_tracks t where t.student_id = s.id and t.track = ${track})
      and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
    ${lock ? tx`for update` : tx``}`;
  if (!s) fail("입시 관리 학생이 아닙니다(등록하지 않았거나 맡은 센터가 아닙니다).", 404, "not_found");
  return s as unknown as AdmStudent;
}

/** 생기부 파일 한 줄(학생 범위 확인 포함) */
export async function recordOf(tx: Tx, ws: string, access: AreaAccess, id: unknown) {
  const n = Number(id);
  if (!Number.isSafeInteger(n)) fail("생기부 파일을 고르세요.");
  const [r] = await tx`select id::int as id, student_id::text as student_id, stage, storage_bucket, storage_path, file_name, file_size,
                              parsed_text is not null as has_text, uploaded_at from admission.record_files where id = ${n} and status = 'active'`;
  if (!r) fail("없는 생기부 파일입니다.", 404, "not_found");
  const s = await admStudent(tx, ws, access, r.student_id);
  return { rec: r as unknown as RecordRow, student: s };
}
export interface RecordRow { id: number; student_id: string; stage: string; storage_bucket: string; storage_path: string | null; file_name: string; file_size: number; has_text: boolean; uploaded_at: string }

/** 목표 점수·점수 구간(core.settings 'admission_scoring', 없거나 모양이 틀리면 처음 값 310·290·270·250) */
export async function scoringOf(tx: Tx): Promise<Scoring> {
  const [r] = await tx`select value from core.settings where key = 'admission_scoring'`;
  return normalizeScoring(r?.value);
}

/** 진단 단계 값(A·B·C·ALL). ALL = 3학년 1학기까지(생기부 전체) — 옛 과학고 사이트처럼 한 번에 채점(계산은 옛 과학고와 차이 0, admission_calc_test).
 *  작업공간 A 도 고를 수 있다(항목 116 고칠 것 3). 화면은 빈 칸에서 시작해 선생님이 고른다(web admission/stagepick.ts) */
export const STAGE_IN = ["A", "B", "C", "ALL"] as const;
export type NewStage = typeof STAGE_IN[number];
export function stageIn(v: unknown): NewStage {
  const s = String(v ?? "");
  if (!(STAGE_IN as readonly string[]).includes(s)) fail("생기부가 어디까지 쓰였는지(반영 학기) 고르세요.");
  return s as NewStage;
}

/** 선택 기준 시각(base_at): 생략(undefined)이면 검사 안 함, 문자열 외 타입은 400 거절. 빈 문자열("")은 미저장(null)과 일치 */
export function baseAtOpt(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") return fail("확인 시각 형식이 올바르지 않습니다. 화면을 새로 열고 다시 해 주세요.");
  return v.trim();
}

/** DB updated_at(UTC ISO 문자열 또는 null)과 보낸 base_at 비교. 다르면 409 conflict */
export function sameAt(dbAt: string | null, baseAt: string | undefined): void {
  if (baseAt === undefined) return;
  if ((dbAt ?? "") !== baseAt) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
}
