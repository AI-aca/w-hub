// 센터 종류 규칙(57번 4절): 평소 화면·학생 명부·강사 소속·학교·권한 범위에는 지금 운영(current) 센터만.
// 과거 자료용(past) 센터는 옛 모의고사 응시 줄에서만 쓴다. 센터 이름은 바뀔 수 있으므로 이름이 아니라 kind 로 가른다.
import type { Tx } from "./db.ts";
import { fail } from "./util.ts";

/** 고를 수 있는 센터인지 확인. keep = 지금 저장돼 있는 센터(바꾸지 않는 저장은 막지 않는다). */
export async function usableCenter(tx: Tx, ws: string, id: number | null, keep: number | null = null): Promise<void> {
  if (id == null) return;
  const [c] = await tx`select kind from org.centers where id = ${id} and workspace_id = ${ws}`;
  if (!c) fail("작업공간에 없는 센터입니다.");
  if (c.kind !== "current" && id !== keep) fail("과거 자료용 센터는 고를 수 없습니다.");
}

/** 학교의 센터 확인 + 센터를 정하지 않은 학교끼리 같은 이름 막기(틀60, 12-28). DB 의 겹침 막이(작업공간 · 센터 · 이름)는 센터가 빈 줄끼리는 걸리지 않아 같은 학교가 두 번 저장됐다.
 *  새로 넣을 때와 이름 · 센터를 바꿀 때만 본다 — 전에 이미 겹친 줄은 그대로 고칠 수 있어야 정리할 수 있다(사용 안 함 등). 두 분이 동시에 넣어도 하나만 들어가게 작업공간마다 차례로 본다. */
export async function schoolCenter(tx: Tx, ws: string, name: string, centerId: number | null, old?: { id: number; name: string; center_id: number | null }): Promise<void> {
  await usableCenter(tx, ws, centerId, old?.center_id ?? null);
  if (centerId != null || (old && old.name === name && old.center_id == null)) return;
  await tx`select pg_advisory_xact_lock(hashtext(${`school-nocenter|${ws}`}))`;
  const [same] = await tx`select 1 from org.schools where workspace_id = ${ws} and center_id is null and name = ${name} and id <> ${old?.id ?? 0} limit 1`;
  if (same) fail("센터를 정하지 않은 학교 가운데 같은 이름의 학교가 이미 있습니다. 다른 학교면 센터를 골라 넣으세요.");
}
