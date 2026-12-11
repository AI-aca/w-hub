// 학생 한 명 읽기(작업공간·센터 범위 확인). 학생 명부(areas/students/actions.ts)와 학생 한 명 화면 탭 조회(areas/students/records.ts)가 같이 쓴다.
import type { Tx } from "./db.ts";
import { type AreaAccess, inCenters } from "./perm.ts";
import { fail } from "./util.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadOne(tx: Tx, ws: string, id: string, a: AreaAccess) {
  if (!UUID.test(id)) fail("학생 번호가 올바르지 않습니다. 학생 목록을 새로 불러온 뒤 다시 하세요.", 400, "bad_id");
  const [s] = await tx`select id, name, name_no, center_id::int as center_id, school_name, entry_year, student_phone, parent_phone,
                              memo, status, ver, created_at, created_by, updated_at, updated_by
                       from people.students where id = ${id} and workspace_id = ${ws}`;
  if (!s) fail("없는 학생입니다.", 404, "not_found");
  if (!inCenters(a, s.center_id)) fail("담당 센터의 학생이 아닙니다.", 403, "forbidden");
  return s;
}
