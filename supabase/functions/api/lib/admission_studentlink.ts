// 영재학교·과학고 입시 — 학생 링크로 여는 화면(6-11)의 문지기. 로그인 없이 부를 수 있는 입시 동작은 모두 이 파일의 defineStudentAction 으로만 만든다.
//   - 허용 목록 = STUDENT_ACTIONS. 이 목록 밖 이름으로는 만들 수 없다(서버가 켜질 때 멈춤). 목록 밖 동작은 지금처럼 로그인이 있어야 한다(registry 의 who).
//   - 동작은 첫 줄에서 studentAccess 를 거친다: 링크가 맞지 않으면 아무것도 읽거나 쓰지 않고 같은 말(LINK_FAIL)·같은 상태로 끝난다.
//     쓸 수 있는 링크 = 입시 영역이 켜짐 · 링크 모양이 맞음 · 만료 전 · 그 학생이 관리 중(학생·등록 줄 모두 active) · 참고용 학생이 아님
//     · 그 등록 줄의 입시 관리가 켜짐(0025 — 끄면 링크 값은 그대로 두고 닫힘, 다시 켜면 같은 링크가 열림).
//     꺼짐·모양 틀림·없는 값·만료·끝냄·참고용 모두 같은 말 — 값이 있는지 없는지 구별되지 않게.
//   - 링크가 정하는 것 = 학생 하나 + 그 학생의 관리 중 입시 등록 줄 하나(가장 늦은 입시 학년도). 요청에 다른 학생·등록 줄 번호를 넣어도 쓰지 않는다
//     (StudentRun 에는 body 의 번호가 아니라 링크에서 정한 track_id 만 있다).
//   - 새 링크(24자) = people.student_access(purpose 'essay')의 지문(sha256)이 같은 줄(lib/admission_link.ts).
//     옛 링크(영문 대소문자·숫자, 52번 D-20 B안·L-5) = people.student_aliases 의 옛 값 → 그 학생. 출처는 학생의 작업공간과 맞아야 한다: 'sci' = 작업공간 A(10~15자), 'ysie' = 작업공간 B(9~15자, 7단계).
//     링크로 학생을 먼저 찾고 그 학생 작업공간의 입시 영역이 켜졌는지·그 작업공간 구분(trackOfWs)의 등록 줄을 본다(돌려주는 ws 도 그 작업공간). 옛 링크는 만료 칸이 없으므로
//     '그 학생에게 지금 쓸 수 있는 새 링크 줄이 있고, 막힌(만료된) 링크 줄이 하나도 없을 때'만 연다 —
//     [새 링크 만들기]·입시 관리 끝내기·만료로 링크가 한 번이라도 막히면 옛 링크도 함께, 다시 열리지 않게 막힌다(S-4·S-5).
//   - 링크 값·학생 글은 기록(감사·오류)에 넣지 않는다. 감사 기록의 사람 칸은 BY(학생 링크)로 적는다.
//   - 잘못된 값 반복 요청 늦추기는 하지 않는다(총괄 결정 12-08: core.login_fails 와 합치면 학원 안 같은 주소의 선생님 로그인을 막을 수 있음).
//     새 링크는 24자 무작위(144비트, 약 2.2×10^43 가지)라 맞히기가 사실상 안 된다. 옛 링크는 옛 DB 의 실제 값 모양(영문 대소문자·숫자 10~15자,
//     admission_sci.ts OLD_LINK_RE)만 받는다 — 모양은 미리 거르기일 뿐, 열리는지는 옮겨진 옛 값과 글자 그대로(대소문자 구별) 같은지로 정한다.
//     가장 짧은 모양만 쳐도 글자 수로 약 8.4×10^17 가지지만, 원본 일부가 암호용 난수가 아닌 Math.random 으로 만들어 실제 가짓수는 이보다 작을 수 있다
//     (PR #58 검수 낮음 3). 옛 링크도 새 링크가 막히면 함께 막힌다.
import type { Tx } from "./db.ts";
import { type Action, type Body, type Ctx, defineAction } from "./registry.ts";
import { fail, sha256 } from "./util.ts";
import { ADM_WS, ADM_WS_SET, AREA, FOREIGN_WS, trackOfWs } from "./admission_scope.ts";
import { NEW_LINK_RE, OLD_LINK_RE, SCI_OLD_LINK_RE } from "./admission_sci.ts";

/** 로그인 없이 부를 수 있는 입시 동작(허용 목록). 시험이 '로그인 없는 동작 = core 의 config·login·logout + 이 목록'인지 확인한다 */
export const STUDENT_ACTIONS = ["stuHome", "stuEssayGet", "stuEssaySave", "stuEssaySubmit", "stuMemoSave", "stuIqGet", "stuIqSave", "stuMatList", "stuMatUrl", "stuAsgGet", "stuAsgSave"] as const;
export type StudentActionName = typeof STUDENT_ACTIONS[number];

/** 링크가 맞지 않을 때 늘 같은 말(값이 있는지·왜 막혔는지 알리지 않음) */
export const LINK_FAIL = "열 수 없는 링크입니다. 주소를 다시 확인하거나 선생님께 새 링크를 받아 주세요.";
/** 감사 기록·저장 줄의 사람 칸(학생은 계정이 없음) */
export const BY = "학생 링크";

export interface StudentLink { student_id: string; track_id: number; ws: string }
export interface StudentRun { tx: Tx; body: Body; ctx: Ctx; link: StudentLink }

const closed = (): never => fail(LINK_FAIL, 404, "link_closed");

/** 링크 확인 — 학생용 동작의 첫 줄. 맞으면 그 학생·그 등록 줄, 아니면 LINK_FAIL */
export async function studentAccess(tx: Tx, body: Body): Promise<StudentLink> {
  const v = typeof body.link === "string" ? body.link : "";
  const isNew = NEW_LINK_RE.test(v), isOld = !isNew && OLD_LINK_RE.test(v);
  if (!isNew && !isOld) closed();
  // ① 링크 → 학생(그 학생의 작업공간). 옛 링크는 별칭 출처가 그 작업공간의 옛 사이트일 때만: 'sci' = 작업공간 A(10~15자), 'ysie' = 작업공간 B(9~15자)
  let sid = "", accessId = 0, ws = "";
  if (isNew) {
    const [a] = await tx`select x.id::int as id, x.student_id::text as sid, s.workspace_id as ws from people.student_access x join people.students s on s.id = x.student_id
      where x.token_hash = ${await sha256(v)} and x.purpose = 'essay' and x.expires_at > now()`;
    if (a) { sid = a.sid as string; accessId = a.id as number; ws = a.ws as string; }
  } else {
    const list = await tx`select a.student_id::text as sid, s.workspace_id as ws,
        (select x.id::int from people.student_access x where x.student_id = a.student_id and x.purpose = 'essay' and x.expires_at > now() order by x.created_at desc, x.id desc limit 1) as live,
        exists (select 1 from people.student_access x where x.student_id = a.student_id and x.purpose = 'essay' and x.expires_at <= now()) as blocked
      from people.student_aliases a join people.students s on s.id = a.student_id
      where a.source_key = ${v} and ((a.source = 'sci' and s.workspace_id = ${ADM_WS} and ${SCI_OLD_LINK_RE.test(v)})
                                     or (a.source = 'ysie' and s.workspace_id = ${FOREIGN_WS}))
      limit 2`;
    const a = list.length === 1 ? list[0] : null; // 두 출처에 같은 값이 있으면 어느 학생인지 정할 수 없으므로 닫는다
    if (a && a.live && !a.blocked) { sid = a.sid as string; accessId = a.live as number; ws = a.ws as string; }
  }
  if (!sid || !ADM_WS_SET.has(ws)) closed();
  // ② 그 작업공간의 입시 영역이 켜져 있어야 함
  const [on] = await tx`select exists (select 1 from core.workspace_areas where workspace_id = ${ws} and area = ${AREA} and ready) as ok`;
  if (!on.ok) closed();
  // ③ 그 학생의 관리 중 입시 등록 줄(그 작업공간 구분, 가장 늦은 학년도) · 학생도 관리 중 · 참고용 아님
  const track = trackOfWs(ws);
  const [t] = await tx`select t.id::int as track_id from people.student_tracks t join people.students s on s.id = t.student_id
      left join admission.profiles p on p.track_id = t.id
    where t.student_id = ${sid} and t.track = ${track} and t.status = 'active' and s.status = 'active' and s.workspace_id = ${ws}
      and not coalesce(p.is_reference, false) and coalesce(p.work_manage, true)
      and t.school_year = (select max(x.school_year) from people.student_tracks x where x.student_id = ${sid} and x.track = ${track} and x.status = 'active')`;
  if (!t) closed();
  await tx`update people.student_access set last_used = now() where id = ${accessId} and (last_used is null or last_used < now() - interval '1 minute')`;
  return { student_id: sid, track_id: t.track_id as number, ws };
}

/** 학생용 동작 만들기: who = public, 첫 줄 = 링크 확인. 허용 목록 밖 이름이면 서버가 켜지지 않는다 */
export function defineStudentAction(a: { name: StudentActionName; run: (r: StudentRun) => Promise<unknown>; after?: Action["after"] }): Action {
  if (!(STUDENT_ACTIONS as readonly string[]).includes(a.name)) throw new Error(`학생용 허용 목록 밖 동작: ${a.name}`);
  return defineAction({
    name: a.name, who: "public", after: a.after,
    run: async ({ tx, body, ctx }) => {
      const link = await studentAccess(tx, body); // 이것이 첫 줄: 링크가 맞지 않으면 아래는 돌지 않는다
      return { ok: true, ...(await a.run({ tx, body, ctx, link }) as object) };
    },
  });
}
