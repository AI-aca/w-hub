// 입시 정보(지원학교·담당·참고용) 고치기 한 곳 — 입시 정보 창(admProfileSave)과 학생 등록 창의 입시 줄(studentBulkSave, 대조표 118·142)이 같이 쓴다.
//   작업공간 A = 과학고 지원학교(admission.targets)·영재학교 지원학교(gifted_school)·수학/과학 담당·참고용,
//   작업공간 B = 지원학교·담당 1칸(teacher_name)·학급(class_group)·참고용. 지원학교를 바꾸면 그 학교 자소서 상태를 다시 계산한다(같은 트랜잭션).
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";
import { type AreaAccess, ROLE_RANK } from "./perm.ts";
import { sameVer } from "./scope.ts";
import { fail, str, strIn } from "./util.ts";
import { AREA, centerIds, isForeign, trackOfWs } from "./admission_scope.ts";
import { restatusForTarget, UNASSIGNED } from "./admission_essaysave.ts";
import { josa } from "./josa.ts";

export interface TrackRow { id: number; student_id: string; school_year: number; status: string; ver: number; student_status: string; center_id: number | null }

/** 입시 등록 줄 하나(작업공간·센터 확인, 잠금). 없으면 404 */
export async function trackOf(tx: Tx, ws: string, access: AreaAccess, id: unknown): Promise<TrackRow> {
  const track = trackOfWs(ws);
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) fail("학생을 고르세요.");
  const ids = centerIds(access);
  const [t] = await tx`select t.id::int as id, t.student_id::text as student_id, t.school_year, t.status, t.ver, s.status as student_status, s.center_id::int as center_id
    from people.student_tracks t join people.students s on s.id = t.student_id
    where t.id = ${n} and t.track = ${track} and s.workspace_id = ${ws} and (${ids === null} or s.center_id = any(${ids ?? []}::int[]))
    for update of t`;
  if (!t) fail("입시 관리 학생이 아닙니다(등록하지 않았거나 맡은 센터가 아닙니다).", 404, "not_found");
  return t as unknown as TrackRow;
}

/** 입시 칸 고치기(없으면 만듦). ver 가 다르면 409. 새 ver 를 돌려줌 */
export async function saveProfile(tx: Tx, trackId: number, ver: unknown, by: string, set: Record<string, unknown>): Promise<number> {
  const [p] = await tx`select ver from admission.profiles where track_id = ${trackId} for update`;
  if (p) {
    sameVer(p.ver, ver);
    const [r] = await tx`update admission.profiles set ${tx(set as never)}, ver = ver + 1, updated_at = now(), updated_by = ${by} where track_id = ${trackId} returning ver`;
    return r.ver as number;
  }
  sameVer(0, ver);
  const [r] = await tx`insert into admission.profiles ${tx({ track_id: trackId, ...set, created_by: by, updated_by: by } as never)}
    on conflict (track_id) do nothing returning ver`;
  if (!r) fail("다른 분이 먼저 고쳤습니다. 다시 불러온 뒤 해 주세요.", 409, "conflict");
  return r.ver as number;
}

type Restatus = { from: string; to: string };
export interface InfoPlan {
  /** 바뀌는 칸(기록 차례: 영재학교 지원학교 → 지원학교 → 담당들 → 참고용). 비면 바꿀 것 없음 */
  changed: string[];
  /** 입시 칸 저장 + 지원학교 줄 + 자소서 상태 다시 계산. ver = 입시 칸 번호(동시 수정 막기) */
  save: (ver: unknown, by: string) => Promise<{ essay?: Restatus; giftedEssay?: Restatus }>;
}

/** 한도를 넘은 글을 자르지 않고 거절할 때의 칸 이름 */
const KO_IS: Record<string, string> = { gifted_school: "영재학교 지원학교는", math_teacher: "수학 담당은", science_teacher: "과학 담당은", teacher_name: "담당은", class_group: "학급은" };
/** 입시 정보 고치기 계획: 보낸 칸과 지금 값을 비교해 바뀌는 칸을 정하고, save 로 저장한다(보내지 않은 칸은 그대로 — A 의 수학/과학 담당은 입시 정보 창이 늘 보냄) */
export async function admInfoPlan(tx: Tx, ws: string, t: TrackRow, b: Record<string, unknown>): Promise<InfoPlan> {
  const fo = isForeign(ws), target = strIn(b.target_school, 60, "지원학교는"), ref = b.is_reference === true;
  if (fo && target === UNASSIGNED) fail(`'${UNASSIGNED}'은 고를 수 있는 학교가 아닙니다. 아직 정하지 않았으면 지원학교를 비워 두세요.`);
  const [old] = await tx`select p.math_teacher, p.science_teacher, p.is_reference, p.gifted_school, p.teacher_name, p.class_group,
      (select x.school_name from admission.targets x where x.track_id = ${t.id} order by x.sort, x.id limit 1) as target
    from (select 1) one left join admission.profiles p on p.track_id = ${t.id}`;
  const changed: string[] = [];
  // 작업공간마다 고치는 칸: A = 수학·과학 담당·영재학교 지원학교, B = 담당 1칸·학급(보내지 않은 칸은 그대로)
  const text = (k: string, v: unknown, n: number) => strIn(v, n, KO_IS[k], old?.[k] as string | undefined);
  const keep = (k: string, v: unknown, n: number) => (v === undefined ? String(old?.[k] ?? "") : text(k, v, n));
  const set: Record<string, unknown> = fo
    ? { teacher_name: keep("teacher_name", b.teacher_name, 40), class_group: keep("class_group", b.class_group, 20), is_reference: ref }
    : { math_teacher: text("math_teacher", b.math_teacher, 40), science_teacher: text("science_teacher", b.science_teacher, 40), is_reference: ref, gifted_school: keep("gifted_school", b.gifted_school, 60) };
  const KO: Record<string, string> = { gifted_school: "영재학교 지원학교", math_teacher: "수학 담당", science_teacher: "과학 담당", teacher_name: "담당", class_group: "학급" };
  const diff = (k: string) => { if (k in set && String(old?.[k] ?? "") !== set[k]) changed.push(KO[k]); };
  diff("gifted_school"); // 6단계 기록 차례 그대로: 영재학교 지원학교 → 지원학교 → 담당들 → 참고용
  if ((old?.target ?? "") !== target) changed.push("지원학교");
  for (const k of Object.keys(KO).slice(1)) diff(k);
  if ((old?.is_reference ?? false) !== ref) changed.push("참고용 학생");
  const save = async (ver: unknown, by: string) => {
    // 지원학교만 바꿀 때도 입시 칸 번호(ver)로 덮어쓰기를 막는다(PR #55 검수 낮음 4)
    await saveProfile(tx, t.id, ver, by, set);
    let essay: Restatus | undefined, giftedEssay: Restatus | undefined;
    if (changed.includes("지원학교")) {
      // 지원학교는 한 곳(원본과 같음): 다른 이름 줄을 지우고 새 이름을 첫 줄로
      await tx`delete from admission.targets where track_id = ${t.id} and school_name <> ${target}`;
      if (target) await tx`insert into admission.targets (track_id, school_name, sort, created_by) values (${t.id}, ${target}, 0, ${by}) on conflict (track_id, school_name) do nothing`;
      // 새 학교 글 기준으로 그 학교 자소서 상태 다시 계산(최종제출 풀림 — 외고 원본). 같은 트랜잭션 — 실패하면 위 지원학교 변경도 함께 되돌아감.
      //   작업공간 A 도 같게(항목 116 검수 낮음 1): 상태가 학교마다 따로라(0026) 새 학교가 옛 학교의 '최종제출'을 이어받지 않게
      essay = await restatusForTarget(tx, t.id, ws, target, by);
    }
    // 영재학교 지원학교를 바꿔도 그 학교 자소서 상태를 다시 계산(과학고와 같게). 옛 학교 글은 지우지 않는다(화면의 '(구)' 문항)
    if (changed.includes("영재학교 지원학교")) giftedEssay = await restatusForTarget(tx, t.id, ws, String(set.gifted_school ?? ""), by, "gifted");
    return { essay, giftedEssay };
  };
  return { changed, save };
}

/** 학생 등록 창 입시 줄의 입시 칸(row.adm)에서 이 작업공간이 받는 칸 */
const ADM_KEYS = (ws: string) => (isForeign(ws) ? ["target_school", "teacher_name", "class_group", "is_reference"] : ["target_school", "gifted_school", "is_reference"]);

/** 칸마다 이름·최대 글자 수(입시 칸 DB 검사와 같음 — 0015·0017·0023) */
const ADM_TEXT: Record<string, [string, number]> = { target_school: ["지원학교", 60], gifted_school: ["영재학교 지원학교", 60], teacher_name: ["담당 선생님", 40], class_group: ["학급", 20] };

/** 등록 줄에 입시 칸이 있는가(빈 글자·참고용 꺼짐은 '보내지 않음'). 모양이 틀리면 그 줄 실패 —
 *  글자 칸에 글자가 아닌 값·최대 글자 수를 넘는 값, 참고용에 참·거짓이 아닌 값은 말없이 바꾸지 않고 어느 칸인지 알려 실패(PR #195 검수 5) */
export function admInfoOf(ws: string, adm: unknown): Record<string, unknown> | null {
  if (adm === undefined || adm === null) return null;
  if (typeof adm !== "object" || Array.isArray(adm)) fail("입시 칸 모양이 올바르지 않습니다.");
  const a = adm as Record<string, unknown>;
  const pick = Object.fromEntries(ADM_KEYS(ws).filter((k) => k in a && a[k] != null).map((k) => [k, a[k]]));
  for (const [k, v] of Object.entries(pick)) {
    if (k === "is_reference") { if (typeof v !== "boolean") fail("참고용 학생은 켜기·끄기로만 보낼 수 있습니다."); continue; }
    const [ko, max] = ADM_TEXT[k];
    if (typeof v !== "string") fail(`${ko} 칸에 글자가 아닌 값이 왔습니다.`);
    if (str(v, Infinity).length > max) fail(`${josa(ko, "은")} ${max}자까지입니다. 줄여서 다시 등록하세요.`);
  }
  return Object.entries(pick).some(([k, v]) => (k === "is_reference" ? v === true : str(v, 1000) !== "")) ? pick : null;
}

/** 입시 칸을 보낼 수 있는가(줄을 만들기 전에 묻는다): 입시 영역 고치기(입력) 이상이 아니면 그 줄 전체를 까닭과 함께 실패로(그 칸만 빼고 저장하지 않음) */
export function admInfoAllowed(adm: AreaAccess | null, sci: boolean): AreaAccess {
  if (!sci) fail("입시 등록을 켜야 지원학교·참고용을 함께 넣을 수 있습니다. 입시 등록을 켜거나 입시 칸을 비우세요.");
  if (!adm || ROLE_RANK[adm.role] < ROLE_RANK.editor) {
    fail("입시 정보를 고칠 권한이 없어 이 줄을 저장하지 않았습니다(지원학교·참고용). 입시 칸을 비우고 다시 등록하거나 관리자에게 요청하세요.", 403, "forbidden");
  }
  return adm!;
}

/** 방금 등록한 입시 줄에 입시 칸 넣기(studentBulkSave 의 줄 savepoint 안). 맡은 센터는 입시 영역 권한으로 다시 확인(trackOf).
 *  그 학년도에 이미 등록돼 있던 학생(fresh = false)이면 넣지 않고 그 줄을 실패로 — 지금 값을 모르는 채 덮어쓰지 않는다(입시 정보 창에서 고침) */
export async function admInfoForNew(tx: Tx, ws: string, adm: AreaAccess, studentId: string, year: number, info: Record<string, unknown>, by: string, fresh: boolean) {
  if (!fresh) fail(`이 학생은 이미 입시 ${year}학년도에 등록되어 있어 지원학교·참고용은 여기서 넣지 않았습니다. 지원·합격 › 합격·링크 › [입시 정보]에서 고치세요.`);
  const [r] = await tx`select id::int as id from people.student_tracks where student_id = ${studentId} and track = ${trackOfWs(ws)} and school_year = ${year}`;
  const t = await trackOf(tx, ws, adm, r?.id);
  const plan = await admInfoPlan(tx, ws, t, info);
  if (!plan.changed.length) return;
  const [p] = await tx`select ver from admission.profiles where track_id = ${t.id}`; // 같은 줄에서 방금 만든 칸(생기부 진단만)이면 그 번호
  await plan.save(p?.ver ?? 0, by);
  await log(tx, by, "입시 정보 고치기", { track_id: t.id, changes: plan.changed, via: "학생 등록" }, ws, AREA);
}
