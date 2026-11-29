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
