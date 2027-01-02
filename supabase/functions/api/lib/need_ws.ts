import type { Tx } from "./db.ts";
import { fail, str } from "./util.ts";

export async function needWs(tx: Tx, raw: unknown): Promise<string> {
  if (typeof raw !== "string") fail("작업공간 형식이 올바르지 않습니다.");
  const ws = str(raw, 20);
  const [w] = await tx`select id from core.workspaces where id = ${ws}`;
  if (!w) fail("없는 작업공간입니다.");
  return ws;
}
