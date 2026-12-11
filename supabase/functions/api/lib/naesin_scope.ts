// 내신(성적 › 내신 · 분석) 공통 범위 검사. 센터 범위·작업공간은 여기 한 곳에서 확인한다(53번 F-03·C-24).
//   센터 = 같은 작업공간의 지금 운영 센터(과거 자료용 센터는 옛 모의고사 전용, 57번 4절) + 계정의 센터 범위(memberships.center_ids).
//   원본의 '센터 비밀번호 + access:산본=청라' 는 옮기지 않는다 — 누가 어느 센터를 보는지는 계정마다 원장님이 정한다(Q-02).
import type { Tx } from "./db.ts";
import { type AreaAccess, inCenters } from "./perm.ts";
import { fail, str } from "./util.ts";
import { PERIODS, type Period } from "./naesin_calc.ts";
import type { Me } from "./auth.ts";
import { areaOpen } from "./area_open.ts";

/** 성적내신·분석이 같이 쓰는 관리 동작(과목 저장·과목 순서)의 센터 범위(검수 K4mN 중간-1):
 *  '관리 권한 있고 열린' 영역마다 따로 확인해 그 범위를 합친다(registry 가 넘긴 access 는 앞 영역 하나뿐). 단계가 모자라거나 닫힌 영역의 범위는 넣지 않는다. */
export async function naesinAdminScope(tx: Tx, me: Me, ws: string, access: AreaAccess): Promise<AreaAccess> {
  const opened: AreaAccess[] = [];
  for (const area of ["scores_naesin", "analysis"]) { const a = await areaOpen(tx, me, ws, area, "admin"); if (a) opened.push(a); }
  if (!opened.length) opened.push(access); // registry 를 지났으면 생기지 않음(같은 검사) — 그래도 전보다 넓히지 않게 그 권한만
  return { role: "admin", center_ids: opened.some((a) => !a.center_ids) ? null : [...new Set(opened.flatMap((a) => a.center_ids!))] };
}

/** 이 계정이 이 작업공간에서 볼 수 있는 내신 센터 id 목록(지금 운영·사용 중만) */
export async function naesinCenters(tx: Tx, ws: string, access: AreaAccess): Promise<number[]> {
  const rows = await tx`select id::int as id from org.centers where workspace_id = ${ws} and kind = 'current' and active order by sort, name`;
  return rows.map((r) => r.id as number).filter((id) => inCenters(access, id));
}

/** 센터 하나를 받아 확인: 이 작업공간의 지금 운영·사용 중 센터이고 계정 범위 안 */
export async function naesinCenter(tx: Tx, ws: string, access: AreaAccess, v: unknown): Promise<number> {
  const id = Number(v);
  if (typeof v === "boolean" || Array.isArray(v) || !Number.isSafeInteger(id)) fail("센터를 고르세요.");
  const [c] = await tx`select kind, active from org.centers where id = ${id} and workspace_id = ${ws}`;
  if (!c) fail("작업공간에 없는 센터입니다.", 404, "not_found");
  if (c.kind !== "current") fail("과거 자료용 센터에는 내신 자료가 없습니다.");
  if (!c.active) fail("쓰지 않는 센터입니다."); // naesinCenters 와 같은 조건(검수 L-6)
  if (!inCenters(access, id)) fail("담당 센터가 아닙니다.", 403, "forbidden");
  return id;
}

export const yearIn = (v: unknown): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) fail("학년도는 2000~2100 입니다.");
  return n;
};
export const semIn = (v: unknown): number => {
  const n = Number(v);
  if (n !== 1 && n !== 2) fail("학기는 1 또는 2 입니다.");
  return n;
};
export const periodIn = (v: unknown): Period => {
  const s = str(v, 4);
  if (!(PERIODS as string[]).includes(s)) fail("시험은 중간 또는 기말입니다.");
  return s as Period;
};

/** 과목: 그 센터의 과목 목록에 있는 이름(형식 포함). active 를 주면 사용 중인 과목만 */
export async function subjectIn(tx: Tx, centerId: number, v: unknown, active = false): Promise<{ name: string; layout: string }> {
  const name = str(v, 20);
  if (!name) fail("과목을 고르세요.");
  const [s] = await tx`select name, layout, active from exam_analysis.subjects where center_id = ${centerId} and name = ${name}`;
  if (!s) fail("이 센터의 과목이 아닙니다.");
  if (active && !s.active) fail("쓰지 않는 과목입니다. 관리에서 과목을 켠 뒤 쓰세요.");
  return { name: s.name, layout: s.layout };
}

/** 내신 시험 하나(작업공간·센터 범위 확인 포함). 없으면 404.
 *  lock = 쓰기(5-B): 시험 줄을 먼저 잠근다(for no key update). 모든 쓰기의 잠금 순서를 '시험 → 응시 줄 → 변경 번호' 하나로(4-B 검수 15-9 #3) */
export async function naesinExamOf(tx: Tx, ws: string, access: AreaAccess, id: unknown, lock = false) {
  const n = Number(id);
  if (typeof id === "boolean" || Array.isArray(id) || !Number.isSafeInteger(n)) fail("시험을 고르세요.");
  const [e] = lock
    ? await tx`select id::int as id, center_id::int as center_id, school_year, semester, period, subject, rev, ver, status
               from assess.assessments where id = ${n} and workspace_id = ${ws} and kind = 'naesin' for no key update`
    : await tx`select id::int as id, center_id::int as center_id, school_year, semester, period, subject, rev, ver, status
               from assess.assessments where id = ${n} and workspace_id = ${ws} and kind = 'naesin'`;
  if (!e || e.status !== "active") fail("없는 시험입니다.", 404, "not_found");
  if (!inCenters(access, e.center_id)) fail("담당 센터가 아닙니다.", 403, "forbidden");
  return e as { id: number; center_id: number; school_year: number; semester: number; period: Period; subject: string; rev: number; ver: number };
}
