// 실전특강 수강 바뀐 내역(반 이동 W2반 → W3반 등) — 남기기와 읽기를 이 한 곳에서 한다.
// 저장은 기존 변경 기록 표(core.audit_log, lib/audit.ts)에 영역 'class' 로 남긴다(새 표를 만들지 않음).
//   action 이름은 그대로 둔다: '수강생 추가'(수강 추가) · '수강생 저장'(반 화면 한 학생 저장) — lib/student_tracks.ts 의 '처음 알려진 해'가 '수강생 저장'을 읽는다.
//   무엇을 했는지는 detail.what(수강 추가 · 반 이동 · 수강 빼기 · 다시 수강 · 수강생 저장 · 휴회 · 복귀 — 뒤 둘은 areas/class/moves.ts)에 쓴다.
//   detail: { what, course_id, course(그때 과정 이름), student_id, changes: { 칸 이름: [전, 후] } } — 반 이름은 그때의 이름(뒤에 반 이름이 바뀌어도 읽히게).
// 읽기: 학생 한 명(students 영역 studentGet 의 바뀐 내역)과 과정 하나(rosterHistory). 사람은 이메일이 아니라 계정 이름으로 준다.
// 이 변경 전에 남은 기록(무엇에서 무엇으로가 없는 '수강생 저장'·여러 명을 한 줄로 남긴 '수강생 추가')은 changes 가 없어 읽기에서 뺀다.
import type { Tx } from "./db.ts";
import { log } from "./audit.ts";

export const ENROLL_ACTIONS = ["수강생 추가", "수강생 저장"];
export const STATUS_KO: Record<string, string> = { active: "수강 중", left: "그만둠", paused: "휴회" };
export type EnrollWhat = "수강 추가" | "반 이동" | "수강 빼기" | "다시 수강" | "수강생 저장" | "휴회" | "복귀" | "휴회 고침" | "휴회 거둠";

export async function enrollLog(
  tx: Tx, email: string, ws: string,
  d: { what: EnrollWhat; course_id: number; course: string; student_id: string; changes: Record<string, [unknown, unknown]> },
): Promise<void> {
  await log(tx, email, d.what === "수강 추가" ? "수강생 추가" : "수강생 저장", d, ws, "class");
}

/** 여러 학생을 한꺼번에 넣은 기록: enrollLog 와 같은 줄을 한 문장으로(학생마다 따로 보내면 수백 명일 때 오래 걸린다 — 틀107) */
export async function enrollAddLogs(tx: Tx, email: string, ws: string, course_id: number, course: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await tx`insert into core.audit_log ${tx(ids.map((student_id) => ({ email, workspace_id: ws, area: "class", action: "수강생 추가",
    detail: tx.json({ what: "수강 추가", course_id, course, student_id, changes: { 과정: ["", course] } } as never) })))}`;
}

/** 반 번호 → 지금 이름(기록에 그때 이름으로 적으려고). 빈 값은 '' */
export async function classNameOf(tx: Tx, id: number | null): Promise<string> {
  if (id == null) return "";
  const [k] = await tx`select name from class.classes where id = ${id}`;
  return k ? String(k.name) : "";
}

/** 수강 바뀐 내역. student_id 또는 course_id 로 거른다(둘 다 주면 둘 다). 최근 것부터.
 *  names = 학생 지금 이름·동명 번호를 붙임(과정 단위 rosterHistory). 학생 한 명 화면은 이미 아는 학생이라 붙이지 않는다.
 *  학생 표는 학생 번호(uuid)로 바로 찾는다(id::text 로 견주면 줄마다 학생 표 전체를 읽음 — 검수 R8kP 중간-2). */
export async function enrollHistory(tx: Tx, ws: string, f: { student_id?: string; course_id?: number }, limit = 200, names = true) {
  const sid = f.student_id ?? null, cid = f.course_id == null ? null : String(f.course_id);
  const who = names
    ? tx`left join lateral (select x.name, x.name_no from people.students x
           where x.id = case when l.detail->>'student_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (l.detail->>'student_id')::uuid end
             and x.workspace_id = ${ws}) s on true`
    : tx`left join lateral (select null::text as name, null::int as name_no) s on true`;
  // 기록 표에서 먼저 최근 limit 줄만 고른 뒤 사람·학생 이름을 붙인다(이름 찾기를 limit 줄에만)
  const rows = await tx`
    select l.id::int as id, l.at, coalesce(u.name, '') as by_name, coalesce(l.detail->>'what', l.action) as what,
           (l.detail->>'course_id')::int as course_id, coalesce(l.detail->>'course', '') as course,
           l.detail->>'student_id' as student_id, coalesce(s.name, '') as name, coalesce(s.name_no, 0)::int as name_no,
           l.detail->'changes' as changes
    from (select a.id, a.at, a.email, a.action, a.detail from core.audit_log a
          where a.workspace_id = ${ws} and a.area = 'class' and a.action = any(${ENROLL_ACTIONS})
            and jsonb_typeof(a.detail->'changes') = 'object' and a.detail->'changes' <> '{}'::jsonb
            and (${sid === null} or a.detail->>'student_id' = ${sid ?? ""})
            and (${cid === null} or a.detail->>'course_id' = ${cid ?? ""})
          order by a.at desc, a.id desc limit ${limit}) l
         left join core.users u on u.email = l.email ${who}
    order by l.at desc, l.id desc`;
  // 그만둔 값 이름은 화면과 같은 '그만둠'(12-23 전 기록은 '빠짐'으로 남아 있어 읽을 때 바꿈)
  for (const r of rows) {
    const st = (r.changes as Record<string, [unknown, unknown]> | null)?.["수강 상태"];
    if (Array.isArray(st)) r.changes["수강 상태"] = st.map((v) => (v === "빠짐" ? STATUS_KO.left : v));
  }
  return rows;
}
