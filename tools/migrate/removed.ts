// 선생님이 새 사이트 화면에서 지운 것은 옮기기를 다시 돌려도 되살리지 않는다(내신 시험 · 학교 · 과목 · 선택 목록 · 학교별 자소서 문항. 완전히 삭제한 생기부 등은 purged.ts).
//   DB 구조는 그대로 — 지울 때 서버가 남긴 것만 읽는다. 지운 것이 없으면 아무것도 달라지지 않는다.
//   · 시험: 지우기 직전 내용이 직전 저장본(exam_analysis.paper_backups)에 그 사람 이름으로 남는다(areas/analysis/papers.ts anaDelete). 시험은 없고 저장본만 있으면 지운 것
//   · 학교: 변경 기록에 센터와 삭제할 때의 이름이 남는다(areas/admin/schools.ts — 쓰인 적 없는 학교만 지워진다). 이름을 바꾼 뒤 지운 학교는 옛 이름과 달라,
//     옮길 때 남긴 번호 표(school_map)의 학교가 없고 지운 이름이 옛 사이트의 어느 학교도 아닐 때 그 학교로 본다. 옛 시험 · 저장본 · 성적이 쓰는 학교는 넣는다(없으면 그 줄이 갈 곳이 없다)
//   · 과목: 변경 기록에 센터만 남고 이름은 없다(areas/naesin/exams.ts). 과목을 지운 적이 있는 센터의 없는 과목은 넣지 않는다 — 옛 시험이 쓰는 과목은 넣는다
//   · 선택 목록: 화면은 한 종류를 통째로 다시 저장한다(areas/analysis/settings.ts). 사람이 저장한 목록은 그 사람 것이므로 없는 줄을 더하지 않는다
//   · 학교별 자소서 문항: 변경 기록에 학교 · 학년도가 남는다(areas/admission/sciset.ts)
//   과목 · 선택 목록에서는 옛 사이트에 그 뒤 새로 생긴 것과 가릴 수 없어 함께 빠진다 → 미리 보기 removed 에 이름을 모두 적는다(필요하면 화면에서 더함).
import type postgres from "postgres";

export const LOGS = { school: "학교 삭제", subject: "내신 과목 저장", codes: "문항 분석 선택 목록 저장", essay: "자소서 문항 지우기" };

/** 시험 열쇠의 직전 저장본을 사람이 남겼는지(시험이 없을 때만 물을 것) */
export const PAPER_REMOVED = (k: { sid: string; year: string; subject: string; grade: string; semester: string; term: string }, by: string) => String.raw`exists (
  select 1 from exam_analysis.paper_backups rb where rb.school_id = ${k.sid} and rb.school_year = ${k.year} and rb.subject = ${k.subject} and rb.grade = ${k.grade}
    and rb.semester = ${k.semester} and rb.period = ${k.term} and rb.backup_by <> '${by}')`;
/** 그 센터에서 사람이 지운 학교인지. lost = 번호 표의 학교가 지금 없음(참 · 거짓 식) · oldNames = 그 센터의 옛 학교 이름들(고르는 문장) */
export const SCHOOL_REMOVED = (p: { ws: string; center: string; name: string; lost: string; oldNames: string }) => String.raw`exists (select 1 from core.audit_log rl
  where rl.action = '${LOGS.school}' and rl.workspace_id = ${p.ws} and rl.detail->>'center_id' = ${p.center}::text
    and (rl.detail->>'name' = ${p.name} or (${p.lost} and rl.detail->>'name' not in (${p.oldNames}))))`;
export const SUBJECT_REMOVED = (center: string) => String.raw`exists (select 1 from core.audit_log rl
  where rl.action = '${LOGS.subject}' and rl.detail->>'delete' = 'true' and rl.detail->>'center_id' = ${center}::text)`;
export const CODES_SAVED = (c: { ws: string; kind: string; subject: string; level: string }) => String.raw`exists (select 1 from core.audit_log rl
  where rl.action = '${LOGS.codes}' and rl.workspace_id = ${c.ws} and rl.detail->>'kind' = ${c.kind} and rl.detail->>'subject' = ${c.subject} and rl.detail->>'level' = ${c.level})`;
/** s = 옛 학교 설정 한 줄(jsonb: name · year) */
export const ESSAY_REMOVED = (ws: string, s: string) => String.raw`exists (select 1 from core.audit_log rl
  where rl.action = '${LOGS.essay}' and rl.workspace_id = '${ws}' and rl.detail->>'school' = ${s}->>'name' and coalesce(rl.detail->>'school_year', '0') = coalesce(${s}->>'year', '0'))`;
/** 전수 대조가 쓰는 같은 물음(읽기만) */
export const essayRemoved = async (sql: postgres.Sql | postgres.TransactionSql, ws: string, s: { name: string; year: number | null }): Promise<boolean> =>
  (await sql.unsafe(`select ${ESSAY_REMOVED(ws, "$1::text::jsonb")} as r`, [JSON.stringify({ name: s.name, year: s.year ?? null })]))[0].r === true;
/** 미리 보기: 지워서 다시 넣지 않는 학교별 문항. rows = 옛 설정 줄(x) */
export const ESSAY_REMOVED_LIST = (ws: string, rows: string) => String.raw`(select coalesce(jsonb_agg(jsonb_build_object('school', s->>'name', 'year', (s->>'year')::int) order by s->>'name', s->>'year'), '[]')
  from ${rows} q, jsonb_array_elements(q.x->'schools') s where q.x->>'key' = 'schools' and ${ESSAY_REMOVED(ws, "s")}
    and not exists (select 1 from admission.essay_schools e where e.workspace_id = '${ws}' and e.school_name = s->>'name' and coalesce(e.school_year, 0) = coalesce((s->>'year')::int, 0)))`;
