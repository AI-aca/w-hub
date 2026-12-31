// 모의고사 성적 입력의 '내 과목 칸'(원장님 12-25: "과목 선생님이 넣어요" — 총괄 결정 12-25 묶음 가).
//   실전특강 과정과 학년도가 같은 시험(class.course_year)에서, 그 과정의 학기에 담당 과목이 있는 선생님은 자기 과목 영역 칸만 고치고 응시자를 삭제하지 않는다.
//   그대로 두는 계정(null): 원장 · 모의고사 관리 · 실전특강 관리 · 담당 과목이 없는 입력 권한 · 학년도가 같은 실전특강 과정이 없는 시험.
//   과목 ↔ 영역은 이름으로 잇는다(새 DB 칸 없음): 과목 '물리' = 과학의 영역 '물리'. 과목 이름이 '수학' · '과학'이면 그 분야 전부.
//   이름이 맞는 영역이 하나도 없으면 고칠 칸이 없다(모르는 채로 남의 칸을 열어 두지 않는다) — 화면이 그 까닭을 알린다.
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, ROLE_RANK } from "./perm.ts";
import { teacherScope } from "./class_change.ts";
import { type Subj, SUBJ_KO } from "./mock_data.ts";
import { fail } from "./util.ts";
import { sameSubj, subjKey } from "./subject_name.ts";

/** 맡은 과목(실전특강 과목 이름 · 분야) */
export interface OwnSubj { name: string; key: Subj }

/** 이 문항(분야 · 영역 이름)이 맡은 과목의 칸인가 */
export const ownArea = (own: OwnSubj[], key: Subj, area: string): boolean =>
  own.some((o) => o.key === key && (subjKey(o.name) === SUBJ_KO[key] || sameSubj(area, o.name)));

/** 이 계정이 이 시험에서 맡은 과목. null = 제한 없음(위 '그대로 두는 계정') */
export async function mockOwn(tx: Tx, ws: string, examId: number, me: Me, access: AreaAccess): Promise<OwnSubj[] | null> {
  if (me.is_owner || ROLE_RANK[access.role] !== ROLE_RANK.editor) return null; // 열람은 어차피 고칠 수 없음
  // 그 학년도 과정의 모든 학기(평가에 넣지 않은 시험도 — 총괄 결정 12-29) + 전에 이 시험을 넣어 둔 학기
  const terms = await tx`select t.id::int as id from class.terms t join class.courses c on c.id = t.course_id
                         join assess.assessments a on a.id = ${examId} and a.workspace_id = c.workspace_id and a.kind = 'mock'
                         where class.course_year(c.id) = a.school_year or exists (select 1 from class.term_mocks m where m.term_id = t.id and m.assessment_id = a.id)
                            or exists (select 1 from class.course_mocks x where x.course_id = c.id and x.assessment_id = a.id)`;
  if (!terms.length) return null;
  if ((await tx`select 1 from core.memberships where email = ${me.email} and workspace_id = ${ws} and area = 'class' and role = 'admin'`).length) return null;
  const sc = await teacherScope(tx, ws, me, access, { term_ids: terms.map((t) => t.id as number) });
  const ids = sc ? [...new Set([...sc.cells].map((k) => Number(k.split(":")[1])))] : [];
  if (!ids.length) return null;
  const subs = await tx`select distinct name, category from class.subjects where id = any(${ids}::bigint[]) and category in ('수학', '과학') order by name`;
  return subs.length ? subs.map((s) => ({ name: String(s.name), key: s.category === "수학" ? "math" : "sci" })) : null;
}
/** 화면에 보낼 모양: 시험 한 장 응답에 덧붙인다(제한이 없으면 아무 칸도 더하지 않음) */
export async function ownPart(tx: Tx, ws: string, examId: number, me: Me, access: AreaAccess): Promise<{ own?: OwnSubj[] }> {
  const own = await mockOwn(tx, ws, examId, me, access);
  return own ? { own } : {};
}
export const ownNames = (own: OwnSubj[]): string => [...new Set(own.map((o) => o.name))].join(" · ");
export const notMine = (own: OwnSubj[], what: string): never =>
  fail(`맡은 과목(${ownNames(own)}) 칸만 고칠 수 있습니다. ${what} 그 과목 선생님이나 모의고사 관리 선생님께 요청하세요.`, 403, "not_mine");
/** 문항을 삭제하거나 영역을 바꾸기 전에: 과목 선생님은 점수가 든 남의 과목 문항에는 하지 않는다(점수가 함께 지워지거나, 영역이 자기 과목이 되어 남의 점수가 열리므로).
 *  점수가 없는 문항은 그대로 된다(시험을 만드는 중). its = 삭제하거나 영역을 바꿀 문항의 지금 모양 */
export async function guardItems(tx: Tx, ws: string, examId: number, me: Me, access: AreaAccess, its: { id: number; s: Subj; no: string; area: string }[]): Promise<void> {
  const own = its.length ? await mockOwn(tx, ws, examId, me, access) : null;
  const others = own ? its.filter((x) => !ownArea(own, x.s, x.area)) : [];
  if (!own || !others.length) return;
  const has = new Set((await tx`select distinct item_id::int as i from assess.item_scores where item_id = any(${others.map((x) => x.id)}::bigint[]) and score is not null`).map((r) => r.i as number));
  const hit = others.find((x) => has.has(x.id));
  if (hit) notMine(own, `${hit.no}번(${hit.area || "영역 없음"}) 점수는`);
}
