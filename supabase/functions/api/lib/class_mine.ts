// 있던 줄을 고치다 답만 잃은 뒤 다시 저장(회차 · 시간대 · 특이사항 · 요청): 앞 저장이 이미 들어가 판(ver)이 올랐는데, 그것을 '다른 분이 먼저 고쳤습니다'로 알리던 것.
//   화면이 보냈지만 답을 못 받은 값들(was)을 같이 보내고, 지금 줄이 그 하나 그대로이고 마지막으로 고친 사람도 나면 내 앞 저장으로 본다(공통과제 답 stuAsgSave 와 같은 방식).
//   그 뒤에 누가 한 칸이라도 바꿨거나(값이 다름) 확인 · 반 칸 저장 등으로 판을 올렸으면(고친 사람이 다름) 전처럼 409 — 덮지 않는다.
import { sameVer } from "./scope.ts";

/** 견줄 때의 값: 빈칸 · 없음 · 고르지 않음(0) · 꺼짐은 같은 것으로 */
const norm = (v: unknown): string => (v == null || v === 0 || v === false ? "" : String(v).trim());

/** 판 견줌. row = 지금 줄(ver · updated_by 와 keys 의 칸), body = 받은 것(ver · was) */
export function sameVerOrMine(row: Record<string, unknown>, body: Record<string, unknown>, me: string, keys: string[]): void {
  if (Number(body.ver) === Number(row.ver)) return;
  const was = Array.isArray(body.was) ? body.was.slice(-20) as unknown[] : [];
  const mine = (w: unknown) => !!w && typeof w === "object" && keys.every((k) => k in w && norm((w as Record<string, unknown>)[k]) === norm(row[k]));
  if (row.updated_by === me && was.some(mine)) return;
  sameVer(Number(row.ver), body.ver);
}
