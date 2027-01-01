// 학교 이름을 바꿀 때 그 이름으로 적힌 학생의 학교도 함께(총괄 결정 12-31). 학생의 학교는 글자로 따로 적혀 있어(people.students.school_name) 학교 목록만 고치면 옛 이름으로 남는다.
//   막는 것이 아니다: 학생이 있으면 아무것도 쓰지 않고 409 ask_records 와 물을 글을 준다. 화면이 그 글로 묻고, 바꾸겠다고 하면 with_records: true 를 붙여 다시 보낸다.
//   같은 이름의 학교가 센터마다 따로 있으면 그 센터의 학생만(남의 센터 학교의 학생은 그대로).
import { schoolName } from "./contact.ts";
import type { Tx } from "./db.ts";
import { josa } from "./josa.ts";
import { fail } from "./util.ts";

type School = { id: number; name: string; center_id: number | null };
type Kid = { id: string; name: string; name_no: number; center_id: number | null; school_name: string; status: string };
const one = (s: Kid) => `${s.name.replace(/\s+/g, " ").trim()}|${s.name_no}|${s.center_id ?? 0}`;

/** 학교 줄(잠근 뒤)의 이름을 to 로 바꾼 다음 부른다. 바꾼 학생 수(없으면 빈 것) — '학교 저장' 기록에 붙인다 */
export async function renameKids(tx: Tx, ws: string, by: string, old: School | undefined, to: string, body: Record<string, unknown>): Promise<{ was?: string; students?: number }> {
  const from = schoolName(old?.name), next = schoolName(to);
  if (!old || !from || from === next) return {};
  const twins = (await tx`select name, center_id::int as c from org.schools where workspace_id = ${ws} and id <> ${old.id}`).filter((x) => schoolName(x.name) === from).map((x) => x.c as number | null);
  const mine = (c: number | null) => !twins.length || c === old.center_id || (old.center_id == null && !twins.includes(c));
  const all = await tx`select id::text as id, name, name_no, center_id::int as center_id, school_name, status from people.students
                       where workspace_id = ${ws} and school_name <> '' order by name, name_no for update` as unknown as Kid[];
  const kids = all.filter((s) => schoolName(s.school_name) === from && mine(s.center_id));
  if (!kids.length) return { was: old.name };
  const there = new Set(all.filter((s) => s.status === "active" && schoolName(s.school_name) === next).map(one));
  const clash = kids.filter((s) => s.status === "active" && there.has(one(s)));
  if (clash.length) {
    fail(`'${next}'에 이름이 같은 학생이 이미 있어 바꿀 수 없습니다: ${clash.slice(0, 5).map((s) => s.name).join(", ")}${clash.length > 5 ? ` 밖 ${clash.length - 5}명` : ""}. 학생 화면의 [정보 고치기]에서 '같은 이름 구별 번호'를 먼저 넣어 주세요.`, 409, "same_student");
  }
  const out = kids.filter((s) => s.status !== "active").length;
  if (body.with_records !== true) {
    fail(`학교가 '${from}'${josa(from, "으로").slice(from.length)} 적힌 학생이 ${kids.length}명 있습니다${out ? `(명단에서 뺀 학생 ${out}명 포함)` : ""}. 학교 이름을 바꾸면 이 학생들의 학교도 '${next}'${josa(next, "으로").slice(next.length)} 바뀝니다.`, 409, "ask_records");
  }
  const ids = kids.map((s) => s.id);
  await tx`update people.students set school_name = ${next}, ver = ver + 1, updated_at = now(), updated_by = ${by} where id = any(${ids}::uuid[])`;
  // 학생마다 바뀐 내역 한 줄(학생 화면). '학생 변경'과 다른 이름 — 한 번 누른 일이 '이어서 하기'를 채우지 않게
  await tx`insert into core.audit_log ${tx(kids.map((s) => ({ email: by, workspace_id: ws, area: "students", action: "학교 이름 함께 바꾸기", detail: tx.json({ id: s.id, name: s.name, changes: { 학교: [s.school_name, next] } }) })))}`;
  return { was: old.name, students: kids.length };
}
