// 공용 틀 사진·화면 점수표(항목 117)가 같이 쓰는 가상 자료: 시험 DB 에만 넣는다(실서버에 아무것도 보내지 않음).
//   FRAME_SEED=1 이면 시험 DB 를 지우고 click_audit_seed 보통 자료를 넣는다(작업공간·센터 이름도 가상 이름으로). 아니면 앞서 적어 둔 ws.json 을 읽는다.
//   FRAME_ADM=1 이면 생기부 목록에 값이 있는 줄·없는 줄이 섞이게 가상 학생을 더 넣는다.
//   FRAME_EXTRA_SQL = 저장소 밖 SQL 파일 경로(있으면 시험 DB 에 더 넣음) — 사진을 AI 키가 있는 상태로 찍을 때 가짜 키 값·지어낸 지시문을 넣는 데 씀.
//   그 값은 시험 DB 에만 두고 저장소에 넣지 않는다(총괄 12-19).
import { readFileSync, writeFileSync } from "node:fs";
import type { APIRequestContext } from "@playwright/test";
import { resetDb } from "./fixtures";
import { call, type J, OWNER, seedBase, seedNormal, sql, token } from "./click_audit_seed";

/** 목록 화면에 값이 있는 줄·없는 줄이 섞이게(FRAME_ADM=1): 작업공간 A 첫 센터에 가상 학생 24명(입시 등록) · 16명 생기부 · 10명 진단(점수·내신 관문 여러 가지). 한 번만 넣는다 */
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
      select s.id, case when ${nn} % 2 = 0 then 'B' else 'A' end, '가상 생기부.pdf', '가상 생기부 글자', now(), 'owner@test.kr', now() - make_interval(days => ${nn})
      from people.students s where s.name like '가상목록%' and ${nn} <= 16;
    insert into admission.diagnoses (student_id, record_file_id, stage, total, gate_status, model, created_by, created_by_role, created_at)
      select f.student_id, f.id, f.stage, 240 + (${nn} * 7) % 80, (array['pass', 'pass', 'warn', 'fail'])[1 + ${nn} % 4], 'test-model', 'owner@test.kr', 'admin', f.uploaded_at + interval '5 minutes'
      from admission.record_files f join people.students s on s.id = f.student_id where s.name like '가상목록%' and ${nn} <= 10;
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
  if (process.env.FRAME_ADM) seedRecordList(ws.A as string);
  return ws;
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
