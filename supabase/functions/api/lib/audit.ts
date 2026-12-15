import type { Tx } from "./db.ts";

/** 변경 기록. 누가·언제·어느 작업공간/영역에서·무엇을 */
export async function log(
  tx: Tx, email: string, action: string, detail: Record<string, unknown>, workspace?: string | null, area?: string | null,
): Promise<void> {
  await tx`insert into core.audit_log (email, workspace_id, area, action, detail)
           values (${email}, ${workspace ?? null}, ${area ?? null}, ${action}, ${tx.json(detail as never)})`;
}

/** 기록 종류의 옛 이름 → 지금 이름(이름을 바꿔도 이미 쌓인 기록 행은 고치지 않는다). 보여 줄 때는 지금 이름 하나로, 세고 거를 때는 둘을 같은 종류로(항목 117 — '진단지' → '진단 결과표') */
export const ACTION_ALIAS: Readonly<Record<string, string>> = { "생기부 진단지 보기": "생기부 진단 결과표 보기" };
/** 보여 줄 이름(옛 이름이면 지금 이름) */
export const actionName = (a: string): string => ACTION_ALIAS[a] ?? a;
/** 이 종류로 거를 때 찾을 이름들(지금 이름 + 그 이름의 옛 이름) */
export const actionNames = (a: string): string[] => { const now = actionName(a); return [now, ...Object.keys(ACTION_ALIAS).filter((k) => ACTION_ALIAS[k] === now)]; };
