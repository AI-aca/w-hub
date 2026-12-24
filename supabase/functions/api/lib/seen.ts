// 화면이 본 것과 지금 것이 다르면 거절(저장 걷기 12-24): 지우기 · 확인처럼 '본 것'을 보고 누르는 동작이 그사이 다른 분이 고친 것까지 지우거나 확인하지 않게.
//   화면이 본 값을 보낸 때만 견준다 — 실제 사이트는 서버가 먼저, 화면이 뒤에 올라가므로 본 값을 안 보내는 옛 화면은 전처럼 된다.
//   반드시 그 줄을 잠근 뒤에 부른다(견준 뒤 바뀌지 않게).
import { fail, numIn } from "./util.ts";

/** 줄 하나의 판(ver). 안 보냈으면 지나가고, 다르면 409 conflict */
export function seenVer(now: number, sent: unknown, msg: string): void {
  if (sent == null) return;
  if (numIn(sent, "화면이 본 판") !== Number(now)) fail(msg, 409, "conflict");
}

/** 딸린 줄들(번호 · 판). 하나라도 늘거나 줄거나 고쳐졌으면 409. 차례는 보지 않는다 */
export function seenRows(now: readonly { id: number; ver: number }[], sent: unknown, msg: string): void {
  if (sent == null) return;
  if (!Array.isArray(sent) || sent.length > 1000) fail("화면이 본 줄 목록이 올바르지 않습니다.");
  const was = (sent as unknown[]).map((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    return `${numIn(r.id, "화면이 본 줄 번호")}:${numIn(r.ver, "화면이 본 판")}`;
  });
  sameSet(now.map((x) => `${Number(x.id)}:${Number(x.ver)}`), was, msg);
}

/** 응시 줄의 점수 칸(문항 · 점수, 점수가 있는 칸만). 하나라도 늘거나 줄거나 고쳐졌으면 409 */
export function seenScores(now: readonly { item_id: number; score: number }[], sent: unknown, msg: string): void {
  if (sent == null) return;
  if (!Array.isArray(sent) || sent.length > 1000) fail("화면이 본 점수 목록이 올바르지 않습니다.");
  const was = (sent as unknown[]).map((x) => {
    const r = (x ?? {}) as Record<string, unknown>;
    if (typeof r.score !== "number" || !Number.isFinite(r.score)) fail("화면이 본 점수가 올바르지 않습니다.");
    return `${numIn(r.item_id, "화면이 본 문항 번호")}:${r.score}`;
  });
  sameSet(now.map((x) => `${Number(x.item_id)}:${Number(x.score)}`), was, msg);
}

function sameSet(now: string[], was: string[], msg: string): void {
  const cur = new Set(now);
  if (was.length !== cur.size || new Set(was).size !== was.length || was.some((k) => !cur.has(k))) fail(msg, 409, "conflict");
}
