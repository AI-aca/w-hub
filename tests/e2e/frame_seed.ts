// 공용 틀 사진·화면 점수표(항목 117)가 같이 쓰는 가상 자료: 시험 DB 에만 넣는다(실서버에 아무것도 보내지 않음).
//   FRAME_SEED=1 이면 시험 DB 를 지우고 click_audit_seed 보통 자료를 넣는다(작업공간·센터 이름도 가상 이름으로). 아니면 앞서 적어 둔 ws.json 을 읽는다.
//   FRAME_ADM=1 이면 화면이 실제 쓰임 만큼 차게 가상 학생을 더 넣는다(총괄 12-19 '실제 한 반 분량'): 생기부 목록 24명(진단 끝 20 · 진단 전 3 · 생기부 없음 1 —
//   철 중간의 흔한 비율) · 내신 이번 시험 25줄(가상중 2학년 · 가상고 1학년 반반).
//   이어서 하기용 원장 변경 기록 12건(서로 다른 종류 · 대상 — 총괄 12-19 '시험 자료가 3건뿐인 것이 실제와 다르다').
//   내신 관문은 통과 9 · 주의 6 · 위기 5(모두 같은 수로 나뉘는 우연을 피함 — 12-19 B 같은 수 규칙이 우연한 같은 수를 잡지 않게).
//   FRAME_EXTRA_SQL = 저장소 밖 SQL 파일 경로(있으면 시험 DB 에 더 넣음) — 사진을 AI 키가 있는 상태로 찍을 때 가짜 키 값·지어낸 지시문을 넣는 데 씀.
//   그 값은 시험 DB 에만 두고 저장소에 넣지 않는다(총괄 12-19).
import { readFileSync, writeFileSync } from "node:fs";
import type { APIRequestContext } from "@playwright/test";
import { resetDb } from "./fixtures";
import { call, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";
import { calYear } from "./naesin_year";

/** 생기부 목록(FRAME_ADM=1): 작업공간 A 첫 센터에 가상 학생 24명(입시 등록) · 23명 생기부 · 20명 진단(점수·내신 관문 여러 가지). 한 번만 넣는다 */
export function seedRecordList(wsA: string): void {
  const nn = "right(s.name, 2)::int";
  sql(`do $$ declare c int; y int; begin
    if exists (select 1 from people.students where name like '가상목록%') then return; end if;
    select min(id) into c from org.centers where workspace_id = '${wsA}';
    select max(school_year) into y from people.student_tracks where track = 'sci';
    insert into people.students (workspace_id, name, center_id, school_name, entry_year)
      select '${wsA}', '가상목록' || lpad(g::text, 2, '0'), c, (array['가상중', '나래중', '다솜중'])[1 + g % 3], y - 3 from generate_series(1, 24) g;
    insert into people.student_tracks (student_id, track, school_year, status)
      select id, 'sci', y, 'active' from people.students where name like '가상목록%';
    insert into admission.record_files (student_id, stage, file_name, parsed_text, parsed_at, uploaded_by, uploaded_at)
      select s.id, case when ${nn} % 2 = 0 then 'B' else 'A' end, '가상 생기부.pdf', '가상 생기부 글자 ' || s.name, now(), 'owner@test.kr', now() - make_interval(days => ${nn})
      from people.students s where s.name like '가상목록%' and ${nn} <= 23;
    insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, model, created_by, created_by_role, created_at)
      select f.student_id, f.id, f.stage, 240 + (${nn} * 7) % 80, case when ${nn} in (3, 7, 11, 15, 18, 19) then 'warn' when ${nn} in (5, 10, 13, 17, 20) then 'fail' else 'pass' end, 'test-model', 'owner@test.kr', 'admin', f.uploaded_at + interval '5 minutes'
      from admission.record_files f join people.students s on s.id = f.student_id where s.name like '가상목록%' and ${nn} <= 20;
  end $$`);
  // 내신 이번 시험(시드의 1학기 중간 수학 — 가상학생11 의 85점 줄이 있는 시험)에 25줄 더(생기부 학생 수 27 과 같은 수가 되지 않게)
  sql(`do $$ declare e bigint; c int; begin
    if exists (select 1 from people.students where name like '가상내신%') then return; end if;
    select a.assessment_id, a.center_id into e, c from assess.attempts a join people.students s on s.id = a.student_id where s.workspace_id = '${wsA}' and a.score = 85 and a.grade_at = '중2' limit 1;
    insert into people.students (workspace_id, name, center_id, school_name, entry_year)
      select '${wsA}', '가상내신' || lpad(g::text, 2, '0'), c, (array['가상중', '가상고'])[1 + g % 2], ${calYear} - 1 from generate_series(1, 25) g;
    insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by, detail_subject, achievement, rank_grade)
      select e, s.id, c, (select id from org.schools o where o.name = s.school_name and o.workspace_id = '${wsA}'), case when s.school_name = '가상중' then '중2' else '고1' end,
        58 + (right(s.name, 2)::int * 13) % 43, '정상', (array['담당A', '담당B'])[1 + right(s.name, 2)::int % 2], 'owner@test.kr',
        -- 고등학생 줄만 상세 과목·성취도·등급(중학생은 넣지 않음 — 화면의 '고등학교' 덩이에만 그 칸)
        case when s.school_name = '가상고' then '공통수학1' else '' end,
        case when s.school_name = '가상고' then (array['A', 'B', 'C', 'D'])[1 + (100 - (58 + (right(s.name, 2)::int * 13) % 43)) / 11] else '' end,
        case when s.school_name = '가상고' then (1 + (100 - (58 + (right(s.name, 2)::int * 13) % 43)) / 6)::text else '' end
      from people.students s where s.name like '가상내신%';
    -- 이어서 하기(총괄 12-19): 원장이 최근 30일에 고친 것 — 서로 다른 종류 · 대상 12건(학생 정보 4 · 생기부 진단 3 · 생기부 올리기 2 · 구분 변경 2 · 내신 붙여넣기 1).
    --   대상은 위에서 넣은 가상 학생 · 시험. 시각은 지금보다 몇 시간씩 앞(시드가 방금 남긴 기록 3건 뒤로)
    insert into core.audit_log (at, email, workspace_id, area, action, detail)
      select now() - make_interval(hours => 5 * x.n), 'owner@test.kr', '${wsA}', x.area, x.action, jsonb_build_object(x.k, s.id)
      from (values (1, '가상내신01', 'students', '학생 변경', 'id'), (2, '가상목록04', 'admission', '생기부 진단', 'student_id'), (3, '가상내신02', 'students', '학생 변경', 'id'),
        (4, '가상목록06', 'admission', '생기부 올리기', 'student_id'), (5, '가상내신05', 'students', '구분 변경', 'id'), (6, '가상목록08', 'admission', '생기부 진단', 'student_id'),
        (7, '가상내신07', 'students', '학생 변경', 'id'), (8, '가상목록10', 'admission', '생기부 올리기', 'student_id'), (9, '가상내신09', 'students', '구분 변경', 'id'),
        (10, '가상목록12', 'admission', '생기부 진단', 'student_id'), (11, '가상내신11', 'students', '학생 변경', 'id')) as x(n, who, area, action, k)
      join people.students s on s.name = x.who and s.workspace_id = '${wsA}';
    insert into core.audit_log (at, email, workspace_id, area, action, detail) values (now() - interval '62 hours', 'owner@test.kr', '${wsA}', 'scores_naesin', '내신 성적 붙여넣기', jsonb_build_object('id', e));
  end $$`);
}

/** 작업공간 열쇠(A·B → 시험 DB 의 작업공간 id). out 폴더의 ws.json 에 적어 두고 다음 번에 읽는다 */
export async function frameWs(request: APIRequestContext, out: string): Promise<J> {
  let ws: J;
  if (process.env.FRAME_SEED) {
    resetDb();
    const { owner, me } = await seedBase(request);
    const n: J = await seedNormal(request, owner, me);
    sql(`update core.workspaces set name = case when id = '${n.wsA}' then '작업공간 A' else '작업공간 B' end; update org.centers set name = '센터 ' || id`);
    if (process.env.FRAME_EXTRA_SQL) sql(readFileSync(process.env.FRAME_EXTRA_SQL, "utf8").replaceAll("{{wsA}}", n.wsA as string));
    ws = { A: n.wsA, B: n.wsB };
    writeFileSync(`${out}/ws.json`, JSON.stringify(ws));
  } else ws = JSON.parse(readFileSync(`${out}/ws.json`, "utf8"));
  if (process.env.FRAME_ADM) { seedRecordList(ws.A as string); seedBNums(ws.B as string); }
  return ws;
}

/** 작업공간 B 홈 판의 수가 서로 겹치지 않게(총괄 결정 msg_be2c5afd2fa6 5 — 3/3줄 · 0/3명 · 3명이 같은 수로 잡힘): 재원 학생 2명 더(5명) ·
 *  그 가운데 1명의 내신 줄 더(4/4줄) · 입시 학생 3명 가운데 2명만 생기부 진단(2/3명 — 4/4줄 100% 와 겹치지 않게) ·
 *  기출 분석 5건 더(6건 — 남은 1명과 겹치지 않게). 한 번만 넣는다 */
function seedBNums(wsB: string): void {
  sql(`do $$ declare c int; e bigint; sc bigint; g text; begin
    if exists (select 1 from people.students where name like '가상B더함%') then return; end if;
    select min(id) into c from org.centers where workspace_id = '${wsB}';
    insert into people.students (workspace_id, name, center_id, school_name, entry_year)
      select '${wsB}', '가상B더함' || n, c, '가상중학교', ${calYear} - 1 from generate_series(1, 2) n;
    select a.assessment_id, a.school_id, a.grade_at into e, sc, g from assess.attempts a join people.students s on s.id = a.student_id where s.workspace_id = '${wsB}' limit 1;
    insert into assess.attempts (assessment_id, student_id, center_id, school_id, grade_at, score, status, teacher_name, updated_by)
      select e, s.id, c, sc, g, 77, '정상', '담당B', 'owner@test.kr' from people.students s where s.name = '가상B더함1';
    insert into admission.record_files (student_id, stage, file_name, parsed_text, parsed_at, uploaded_by, uploaded_at)
      select distinct t.student_id, 'A', '가상 생기부.pdf', '가상 생기부 글자 ' || s.name, now(), 'owner@test.kr', now() - interval '2 days'
      from people.student_tracks t join people.students s on s.id = t.student_id where s.workspace_id = '${wsB}';
    insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, model, created_by, created_by_role, created_at)
      select f.student_id, f.id, f.stage, 270, 'pass', 'test-model', 'owner@test.kr', 'admin', f.uploaded_at + interval '5 minutes'
      from admission.record_files f join people.students s on s.id = f.student_id where s.workspace_id = '${wsB}'
        and f.student_id::text > (select min(f2.student_id::text) from admission.record_files f2 join people.students s2 on s2.id = f2.student_id where s2.workspace_id = '${wsB}');
    insert into exam_analysis.papers (workspace_id, school_id, school_year, subject, grade, semester, period, created_by, updated_by)
      select p.workspace_id, p.school_id, p.school_year, p.subject, k.g, k.s, k.p, 'owner@test.kr', 'owner@test.kr'
      from (select * from exam_analysis.papers where workspace_id = '${wsB}' order by school_year desc, id limit 1) p
      cross join (values (1, 1, '중간'), (1, 1, '기말'), (1, 2, '중간'), (1, 2, '기말'), (2, 1, '중간'), (2, 1, '기말')) k(g, s, p)
      where (k.g, k.s, k.p) <> (p.grade, p.semester, p.period) limit 5;
  end $$`);
}

/** 센터 하나만 맡은 가상 계정(작업공간 A 모든 영역 관리, 첫 센터만) — 센터 표시가 이름만인 모양 */
export async function oneCenter(request: APIRequestContext, wsA: string): Promise<{ email: string; name: string }> {
  const one = { email: "one-center@test.kr", name: "가상한센터" };
  const owner = await token(request, OWNER.email, OWNER.name);
  const me = await call(request, owner, "me");
  const c1 = Math.min(...(me.centers as J[]).filter((c) => c.workspace_id === wsA).map((c) => Number(c.id)));
  await token(request, one.email, one.name);
  await call(request, owner, "userSave", { email: one.email, status: "approved",
    memberships: (me.areas as J[]).filter((a) => a.workspace_id === wsA).map((a) => ({ workspace_id: wsA, area: a.area, role: "admin", center_ids: [c1] })) });
  return one;
}

/** 계정 종류별 홈(총괄 결정 msg_be2c5afd2fa6 6): 진행 줄 칸 수(판 + 재원 학생)가 6~1 인 가상 계정. 원장(6 · 작업공간 B 5)은 있는 계정, 나머지는 영역만 골라 새로 만든다(관리 권한, 센터 제한 없음) */
export async function homeKinds(request: APIRequestContext, ws: J): Promise<{ tag: string; email: string; name: string; ws: "A" | "B" }[]> {
  const owner = await token(request, OWNER.email, OWNER.name);
  const kinds: [string, "A" | "B", string[]][] = [
    ["5칸-센터관리자-입시닫힘", "A", ["students", "scores_mock", "scores_naesin", "scores_weekly", "class", "analysis"]],
    ["4칸-내신모의고사", "A", ["students", "scores_mock", "scores_naesin", "analysis"]],
    ["3칸-B선생님", "B", ["students", "scores_naesin", "analysis"]],
    ["2칸-담당강사", "A", ["students", "scores_weekly", "class"]],
    ["1칸-내신만", "A", ["scores_naesin"]],
  ];
  const out: { tag: string; email: string; name: string; ws: "A" | "B" }[] = [{ tag: "6칸-원장", ...OWNER, ws: "A" }, { tag: "5칸-B원장", ...OWNER, ws: "B" }];
  for (const [i, [tag, w, areas]] of kinds.entries()) {
    const k = { email: `kind${i + 1}@test.kr`, name: `가상종류${i + 1}` };
    await token(request, k.email, k.name);
    await call(request, owner, "userSave", { email: k.email, status: "approved", memberships: areas.map((area) => ({ workspace_id: ws[w], area, role: "admin", center_ids: null })) });
    out.push({ tag, ...k, ws: w });
  }
  return out;
}
