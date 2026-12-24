// 모의고사 성적 입력의 '내 과목 칸'(원장님 12-25: "과목 선생님이 넣어요" — 총괄 결정 12-25 묶음 가).
//   실전특강 학기에 이은 시험(class.term_mocks)에서, 그 학기에 담당 과목이 있는 선생님은 자기 과목 영역 칸만 고치고 응시자를 삭제하지 않는다.
//   그대로 두는 계정(null): 원장 · 모의고사 관리 · 실전특강 관리 · 담당 과목이 없는 입력 권한 · 실전특강에 잇지 않은 시험.
//   과목 ↔ 영역은 이름으로 잇는다(새 DB 칸 없음): 과목 '물리' = 과학의 영역 '물리'. 과목 이름이 '수학' · '과학'이면 그 분야 전부.
//   이름이 맞는 영역이 하나도 없으면 고칠 칸이 없다(모르는 채로 남의 칸을 열어 두지 않는다) — 화면이 그 까닭을 알린다.
import type { Tx } from "./db.ts";
import type { Me } from "./auth.ts";
import { type AreaAccess, ROLE_RANK } from "./perm.ts";
import { teacherScope } from "./class_change.ts";
import { type Subj, SUBJ_KO } from "./mock_data.ts";
import { fail } from "./util.ts";

/** 맡은 과목(실전특강 과목 이름 · 분야) */
export interface OwnSubj { name: string; key: Subj }
const ALIAS: Record<string, string> = { 생물: "생명과학", 지학: "지구과학" };
const norm = (s: string) => { const n = s.replace(/\s+/g, ""); return ALIAS[n] ?? n; };

/** 이 문항(분야 · 영역 이름)이 맡은 과목의 칸인가 */
export const ownArea = (own: OwnSubj[], key: Subj, area: string): boolean =>
  own.some((o) => o.key === key && (norm(o.name) === SUBJ_KO[key] || (norm(area) !== "" && norm(o.name) === norm(area))));

/** 이 계정이 이 시험에서 맡은 과목. null = 제한 없음(위 '그대로 두는 계정') */
export async function mockOwn(tx: Tx, ws: string, examId: number, me: Me, access: AreaAccess): Promise<OwnSubj[] | null> {
  if (me.is_owner || ROLE_RANK[access.role] !== ROLE_RANK.editor) return null; // 열람은 어차피 고칠 수 없음
  const terms = await tx`select m.term_id::int as id from class.term_mocks m where m.assessment_id = ${examId}`;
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
  fail(`맡은 과목(${ownNames(own)}) 칸만 고칠 수 있습니다. ${what} 그 과목 선생님이나 모의고사 관리 선생님께 부탁해 주세요.`, 403, "not_mine");
