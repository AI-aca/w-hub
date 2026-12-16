// 시험 DB 에 넣는 지어낸 입시 AI 지시문(판 1) — AI 잠금(키 + 필요한 지시문)을 푸는 최소 묶음.
// 이미 있는 같은 판은 그대로 둔다. 실제 AI 는 부르지 않는다(작업은 가짜 응답).
/** 작업공간 A: 생기부(PDF·진단·조건) + 자소서 도움·점검 */
export const PROMPTS_A = ["pdf", "common", "area1", "area2", "area3", "gate", "essay_help", "essay_check"] as const;
/** 작업공간 B: 생기부 PDF + 진단(공통·영역1) */
export const PROMPTS_B = ["pdf", "common", "area1"] as const;

export function addPromptsSql(ws: string, keys: readonly string[]): string {
  const v = keys.map((k) => `('${ws}', 'admission', '${k}', 1, '가상 지시문 ${k}')`).join(", ");
  return `insert into ai.prompts (workspace_id, area, key, version, content) values ${v} on conflict (workspace_id, area, key, version) do nothing`;
}
export function dropPromptsSql(ws: string, keys: readonly string[]): string {
  return `delete from ai.prompts where workspace_id = '${ws}' and area = 'admission' and key in (${keys.map((k) => `'${k}'`).join(", ")})`;
}
