// 입시 › 학생 목록 — 과학고 사이트(옛 과학고 저장소 eb11e38 대시보드)에서 옮긴 것: 1차·2차·최종 합불, 입시 정보 고치기(지원학교·담당·참고용·입시 학년도),
// 입시 관리 끝내기(원본 '숨김' — 입시에서 빼기 + 학생 링크 막기, 화면 말은 [학생]과 같은 '끝냄', PR #55 검수 낮음 2), 학생 링크·문자 문구 복사. 6-8. 목록 자체는 students.ts admList 하나(6-3 목록과 합침).
//   학생 기본 정보(이름·학교·학년·센터·연락처)는 [학생] 것을 그대로 쓴다 — 여기서는 고치지 않고, 새 학생도 만들지 않는다(등록은 [학생] › 구분).
//   권한(원본과 같게): 합불·입시 정보·링크·문자 = 입력(원본 '교사') 이상, 끝내기·새 링크·입시 학년도 바꾸기 = 관리. 열람은 보기만.
//   입시 칸(admission.profiles)은 등록 줄(입시 학년도) 하나에 한 줄 — 처음 고칠 때 만든다. 동시 수정은 ver 로 막는다(처음 = 0).
//   7단계 작업공간 B(외고·국제고): 같은 동작을 쓰되 등록 구분은 'foreign'(trackOfWs). 합불은 2칸(서류 1단계 = result_1st, 최종 2단계 = result_final — result_2nd 는
//   연쇄용으로 DB 에만, 54번 E-10), 입시 정보는 지원학교·담당 1칸(teacher_name)·학급(class_group)·참고용. 지원학교를 바꾸면 자소서 상태를 새 학교 글 기준으로 다시 계산하고
//   최종제출도 푼다(원본 동작) — 같은 트랜잭션이라 중간에 실패하면 지원학교·상태가 함께 되돌아간다. 문자 안내·머리말은 작업공간마다 다른 설정 키(smsKeyOf).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import type { Tx } from "../../lib/db.ts";
import type { AreaAccess } from "../../lib/perm.ts";
import { sameVer } from "../../lib/scope.ts";
import { fail, str } from "../../lib/util.ts";
import { AREA, centerIds, isForeign, onlyWeizAdm, trackOfWs } from "../../lib/admission_scope.ts";
import { mustManage, WORK_KO, workCounts } from "../../lib/admission_work.ts";
import { type PassKey, passCascade, type PassValue } from "../../lib/admission_essay.ts";
import { KIND_KO, kindOf, PASS_KEYS, PASS_KO, SCI_SKIPPED, SMS_NOTICE_MAX } from "../../lib/admission_sci.ts";
import { essayToken, expireLinks, lockLink } from "../../lib/admission_link.ts";
import { restatusForTarget, UNASSIGNED } from "../../lib/admission_essaysave.ts";

/** 문자 추가 안내 설정 키(작업공간 A — 6단계 그대로) */
export const SMS_KEY = "admission_sms_notice";
/** 작업공간마다 문자 안내·머리말 설정 키(같은 키를 쓰면 두 작업공간 문구가 섞인다 — 7-C 조사 4-4). 머리말은 작업공간 B만(E-8 ②, 코드에 기관 글자를 적지 않음) */
export const smsKeyOf = (ws: string): string => (isForeign(ws) ? `${SMS_KEY}_${ws}` : SMS_KEY);
export const smsHeadKeyOf = (ws: string): string => `admission_sms_head_${ws}`;
export const SMS_HEAD_MAX = 40;
/** 외고·국제고 합불 칸 이름(화면 2열) */
const FOREIGN_PASS_KO: Partial<Record<PassKey, string>> = { result_1st: "서류 1단계 합불", result_final: "최종 2단계 합불" };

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
  if (!r) fail("다른 사람이 먼저 고쳤습니다. 새로 불러온 뒤 다시 하세요.", 409, "conflict");
  return r.ver as number;
}

/** 입시 관리 표시 바꾸기(admProfileSave 의 work_manage 갈래). 입력 이상(동작의 who)·맡은 센터(trackOf)·끝낸 등록 줄·보관 학생 거부·ver 확인·감사 기록.
 *  끄면 자료는 그대로이고 목록에서만 빠지며, 그 등록 줄로는 학생 링크가 열리지 않는다(링크 값은 만료하지 않아 다시 켜면 같은 링크가 열림). */
async function saveWork(tx: Tx, ws: string, t: TrackRow, by: string, b: Record<string, unknown>) {
  onlyWeizAdm(ws);
  if (typeof b.work_manage !== "boolean") fail("입시 관리를 켤지 끌지 고르세요.");
  const on = b.work_manage as boolean;
  if (t.status !== "active" || t.student_status !== "active") fail("입시 관리를 끝낸(또는 보관한) 학생은 구분을 바꿀 수 없습니다. 다시 관리한 뒤 바꾸세요.", 409, "done");
  const [cur] = await tx`select work_manage, ver from admission.profiles where track_id = ${t.id} for update`;
  const was = cur ? cur.work_manage as boolean : true;
  if (was === on) { sameVer(cur?.ver ?? 0, b.ver); return { ok: true, unchanged: true, ver: Number(cur?.ver ?? 0), work_manage: on }; }
  const ver = await saveProfile(tx, t.id, b.ver, by, { work_manage: on });
  await log(tx, by, "입시 구분 바꾸기", { track_id: t.id, school_year: t.school_year, changes: { [WORK_KO.manage]: [was ? "켬" : "끔", on ? "켬" : "끔"] }, link: on ? "열림" : "닫힘" }, ws, AREA);
  return { ok: true, ver, work_manage: on, counts: await workCounts(tx, t.id, t.student_id) };
}

const passIn = (v: unknown): PassValue => {
  const s = String(v ?? "");
  if (!["대기", "합", "불"].includes(s)) fail("합불은 대기·합·불 중에서 고르세요.");
  return s as PassValue;
};
const keyIn = (v: unknown): PassKey => {
  const s = String(v ?? "");
  if (!(PASS_KEYS as readonly string[]).includes(s)) fail("영재학교·과학고의 1차·2차·최종 중에서 고르세요.");
  return s as PassKey;
};

export default [
  defineAction({
    // 합불 고르기(원본 updatePassStatus): 앞 단계를 바꾸면 뒤 단계가 따라 바뀜(lib passCascade). 1차 불이면 2차·최종은 고칠 수 없음(원본 화면 잠금을 서버도)
    //   영재학교(gifted_*)·과학고(result_*) 각각 같은 규칙. 영재학교 최종 합격이면 과학고 합불은 고칠 수 없음(과학고 지원 안 함, 원장님 12-08)
    name: "admPassSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, access, me, body: b }) => {
      const t = await trackOf(tx, ws, access!, b.track_id);
      await mustManage(tx, t.id); // 입시 관리를 끈 학생(생기부 분석만)은 합불도 쓰지 않음 — 자소서·면접 쓰기와 같은 409 work_off(#150 확인 검수 낮음 1)
      const key = keyIn(b.key), value = passIn(b.value), fo = isForeign(ws);
      // 외고·국제고는 2칸만(서류 1단계 = result_1st, 최종 2단계 = result_final). 영재학교 칸·2차 칸은 받지 않는다(2차는 연쇄로만 바뀜)
      if (fo && !(key in FOREIGN_PASS_KO)) fail("외고·국제고 합불은 서류 1단계·최종 2단계 중에서 고르세요.");
      const [cur] = await tx`select ver, result_1st, result_2nd, gifted_1st, gifted_2nd, gifted_final from admission.profiles where track_id = ${t.id} for update`;
      sameVer(cur?.ver ?? 0, b.ver);
      const kind = kindOf(key), pre = kind === "gifted" ? "gifted" : "result", ko = fo ? "서류 1단계" : KIND_KO[kind];
      if (fo && key === "result_final" && (cur?.result_1st === "불" || cur?.result_2nd === "불")) fail("서류 1단계가 '불'이면 최종 2단계는 '불'로 고정됩니다. 서류 1단계를 먼저 바꾸세요.");
      if (kind === "sci" && cur?.gifted_final === "합") fail(`${SCI_SKIPPED}. 과학고 합불을 고치려면 영재학교 최종을 먼저 바꾸세요.`);
      if ((key === `${pre}_2nd` || key === `${pre}_final`) && cur?.[`${pre}_1st`] === "불") fail(`${ko} 1차가 '불'이면 2차·최종은 '불'로 고정됩니다. 1차를 먼저 바꾸세요.`);
      if (key === `${pre}_final` && cur?.[`${pre}_2nd`] === "불") fail(`${ko} 2차가 '불'이면 최종은 '불'로 고정됩니다. 2차를 먼저 바꾸세요.`);
      const up = passCascade(key, value);
      const ver = await saveProfile(tx, t.id, b.ver, me.email, up);
      await log(tx, me.email, "합불 고치기", { track_id: t.id, [(fo ? FOREIGN_PASS_KO[key] : undefined) ?? PASS_KO[key]]: value }, ws, AREA);
      const [p] = await tx`select result_1st, result_2nd, result_final, gifted_1st, gifted_2nd, gifted_final from admission.profiles where track_id = ${t.id}`;
      return { ok: true, ver, ...p };
    },
  }),

  defineAction({
    // 입시 정보 고치기(원본 '학생 정보 수정' 중 입시 칸): 지원학교·수학/과학 담당(글자)·참고용 학생. 입시 학년도 바꾸기는 관리만(등록 줄의 학년도를 그 자리에서 바꿈)
    //   지원학교는 과학고(target_school → admission.targets)·영재학교(gifted_school → 입시 칸, 0017) 따로. 보내지 않은 쪽은 그대로 둔다
    //   이름·학교·센터·연락처는 [학생]에서 고친다(같은 정보를 두 곳에 두지 않음, 카드 '중복 정리' 1)
    name: "admProfileSave", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, access, me, body: b }) => {
      const t = await trackOf(tx, ws, access!, b.track_id);
      // 입시 관리 표시만 바꾸기(0025 · 항목 116, 작업공간 A): body.work_manage 가 있으면 이 일만 하고 다른 칸은 건드리지 않는다
      if (b.work_manage !== undefined) return await saveWork(tx, ws, t, me.email, b);
      const fo = isForeign(ws), target = str(b.target_school, 60), ref = b.is_reference === true;
      if (fo && target === UNASSIGNED) fail(`'${UNASSIGNED}'은 고를 수 있는 학교가 아닙니다. 아직 정하지 않았으면 지원학교를 비워 두세요.`);
      const [old] = await tx`select p.math_teacher, p.science_teacher, p.is_reference, p.gifted_school, p.teacher_name, p.class_group,
          (select x.school_name from admission.targets x where x.track_id = ${t.id} order by x.sort, x.id limit 1) as target
        from (select 1) one left join admission.profiles p on p.track_id = ${t.id}`;
      const changed: string[] = [];
      // 작업공간마다 고치는 칸: A = 수학·과학 담당·영재학교 지원학교, B = 담당 1칸·학급(보내지 않은 칸은 그대로)
      const keep = (k: string, v: unknown, n: number) => (v === undefined ? String(old?.[k] ?? "") : str(v, n));
      const set: Record<string, unknown> = fo
        ? { teacher_name: keep("teacher_name", b.teacher_name, 40), class_group: keep("class_group", b.class_group, 20), is_reference: ref }
        : { math_teacher: str(b.math_teacher, 40), science_teacher: str(b.science_teacher, 40), is_reference: ref, gifted_school: keep("gifted_school", b.gifted_school, 60) };
      const KO: Record<string, string> = { gifted_school: "영재학교 지원학교", math_teacher: "수학 담당", science_teacher: "과학 담당", teacher_name: "담당", class_group: "학급" };
      const diff = (k: string) => { if (k in set && String(old?.[k] ?? "") !== set[k]) changed.push(KO[k]); };
      diff("gifted_school"); // 6단계 기록 차례 그대로: 영재학교 지원학교 → 지원학교 → 담당들 → 참고용
      if ((old?.target ?? "") !== target) changed.push("지원학교");
      for (const k of Object.keys(KO).slice(1)) diff(k);
      if ((old?.is_reference ?? false) !== ref) changed.push("참고용 학생");
      let year = t.school_year, trackVer = t.ver;
      if (b.school_year != null && Number(b.school_year) !== t.school_year) {
        if (access!.role !== "admin" && access!.role !== "owner") fail("입시 학년도는 관리 권한이 있어야 바꿀 수 있습니다.", 403, "forbidden");
        year = Number(b.school_year);
        if (!Number.isInteger(year) || year < 2000 || year > 2100) fail("입시 학년도를 확인하세요(예: 2028).");
        sameVer(t.ver, b.track_ver);
        const [dup] = await tx`select 1 from people.student_tracks where student_id = ${t.student_id} and track = ${trackOfWs(ws)} and school_year = ${year}`;
        if (dup) fail(`이 학생은 이미 입시 ${year}학년도에 등록되어 있습니다. 학생 › 구분에서 확인하세요.`, 409, "conflict");
        const [r] = await tx`update people.student_tracks set school_year = ${year}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${t.id} returning ver`;
        trackVer = r.ver as number;
        changed.push("입시 학년도");
      }
      if (!changed.length) return { ok: true, unchanged: true };
      // 지원학교만 바꿀 때도 입시 칸 번호(ver)로 덮어쓰기를 막는다(PR #55 검수 낮음 4)
      if (changed.some((c) => c !== "입시 학년도")) await saveProfile(tx, t.id, b.ver, me.email, set);
      let essay: { from: string; to: string } | undefined, giftedEssay: { from: string; to: string } | undefined;
      if (changed.includes("지원학교")) {
        // 지원학교는 한 곳(원본과 같음): 다른 이름 줄을 지우고 새 이름을 첫 줄로
        await tx`delete from admission.targets where track_id = ${t.id} and school_name <> ${target}`;
        if (target) await tx`insert into admission.targets (track_id, school_name, sort, created_by) values (${t.id}, ${target}, 0, ${me.email}) on conflict (track_id, school_name) do nothing`;
        // 새 학교 글 기준으로 그 학교 자소서 상태 다시 계산(최종제출 풀림 — 외고 원본). 같은 트랜잭션 — 실패하면 위 지원학교 변경도 함께 되돌아감.
        //   작업공간 A 도 같게(항목 116 검수 낮음 1): 상태가 학교마다 따로라(0026) 새 학교가 옛 학교의 '최종제출'을 이어받지 않게
        essay = await restatusForTarget(tx, t.id, ws, target, me.email);
      }
      // 영재학교 지원학교를 바꿔도 그 학교 자소서 상태를 다시 계산(과학고와 같게). 옛 학교 글은 지우지 않는다(화면의 '(구)' 문항)
      if (changed.includes("영재학교 지원학교")) giftedEssay = await restatusForTarget(tx, t.id, ws, String(set.gifted_school ?? ""), me.email, "gifted");
      const ver = Number((await tx`select ver from admission.profiles where track_id = ${t.id}`)[0]?.ver ?? 0);
      await log(tx, me.email, "입시 정보 고치기", { track_id: t.id, changes: changed, ...(year !== t.school_year ? { school_year: [t.school_year, year] } : {}),
        ...(essay && essay.from !== essay.to ? { essay_status: [essay.from, essay.to] } : {}),
        ...(giftedEssay && giftedEssay.from !== giftedEssay.to ? { gifted_essay_status: [giftedEssay.from, giftedEssay.to] } : {}) }, ws, AREA);
      return { ok: true, ver, track_ver: trackVer, ...(essay ? { essay_status: essay.to } : {}), ...(giftedEssay ? { gifted_essay_status: giftedEssay.to } : {}) };
    },
  }),

  defineAction({
    // 입시 관리 끝내기·다시 관리(원본 숨김 toggleStudentHidden, 관리만): 입시에서만 빼기(등록 줄 '끝냄') + 학생 링크 막기. 학생 정보·자료는 그대로(지우지 않음).
    //   다시 보이기 = 등록 줄 '관리 중'. 막은 링크는 되살리지 않는다(복사하면 새 링크 — 52번 4-8 S-4)
    name: "admHide", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, access, me, body: b }) => {
      const t = await trackOf(tx, ws, access!, b.track_id);
      sameVer(t.ver, b.track_ver);
      const hide = b.hidden === true, status = hide ? "done" : "active";
      if (!hide && t.student_status !== "active") fail("[학생]에서 보관한 학생입니다. 학생 화면에서 먼저 되살려 주세요.");
      if (t.status === status) return { ok: true, track_ver: t.ver, links_closed: 0 };
      const [r] = await tx`update people.student_tracks set status = ${status}, ver = ver + 1, updated_at = now(), updated_by = ${me.email} where id = ${t.id} returning ver`;
      // 링크는 학생 단위 — 학생 잠금을 잡은 뒤 다른 active 학년도를 확인해 복수 트랙 동시 끝냄 Write Skew 를 막는다
      if (hide) await lockLink(tx, t.student_id);
      const [other] = await tx`select 1 from people.student_tracks where student_id = ${t.student_id} and track = ${trackOfWs(ws)} and status = 'active'`;
      const closed = hide && !other ? await expireLinks(tx, t.student_id) : 0;
      await log(tx, me.email, hide ? "입시 관리 끝냄" : "입시 다시 관리", { track_id: t.id, school_year: t.school_year, links_closed: closed }, ws, AREA);
      return { ok: true, track_ver: r.ver, links_closed: closed };
    },
  }),

  defineAction({
    // 학생 링크·문자 문구 복사(원본 studentLink·copySmsTemplate): 링크 값 + 문자 추가 안내(설정). 주소·문구는 화면이 만든다(lib admission_sci essayLink·smsText).
    //   renew = 새 링크(관리만): 앞 링크는 바로 막힘. 참고용 학생·끝낸 학생은 링크가 없음(원본 '-')
    name: "admLink", who: { area: AREA, need: "editor" },
    run: async ({ tx, ws, access, me, body: b }) => {
      const t = await trackOf(tx, ws, access!, b.track_id);
      const renew = b.renew === true;
      if (renew && access!.role !== "admin" && access!.role !== "owner") fail("새 링크는 관리 권한이 있어야 만들 수 있습니다.", 403, "forbidden");
      if (t.status !== "active" || t.student_status !== "active") fail("입시 관리를 끝낸 학생은 링크가 없습니다. 다시 관리한 뒤 복사하세요.");
      const [p] = await tx`select is_reference, work_manage from admission.profiles where track_id = ${t.id}`;
      if (p?.is_reference) fail("참고용 학생은 링크가 없습니다.");
      if (p && !p.work_manage) fail("생기부 분석만 하는 학생은 링크가 없습니다. 학생 화면 머리에서 입시 관리를 켠 뒤 복사하세요.");
      const r = await essayToken(tx, t.student_id, me.email, renew);
      if (!r) fail("입시 관리를 끝낸 학생은 링크가 없습니다. 다시 관리한 뒤 복사하세요.");
      const [n] = await tx`select value from core.settings where key = ${smsKeyOf(ws)}`;
      const [h] = isForeign(ws) ? await tx`select value from core.settings where key = ${smsHeadKeyOf(ws)}` : [];
      await log(tx, me.email, renew ? "학생 새 링크" : "학생 링크 복사", { track_id: t.id, created: r!.created, sms: b.sms === true }, ws, AREA);
      return { ok: true, token: r!.token, expires_at: r!.expires_at, notice: typeof n?.value === "string" ? String(n.value).slice(0, SMS_NOTICE_MAX) : "",
        ...(isForeign(ws) ? { sms_head: typeof h?.value === "string" ? String(h.value).slice(0, SMS_HEAD_MAX) : "" } : {}) };
    },
  }),
];
