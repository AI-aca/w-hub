// 모의고사 › 성적 입력 › [학생 넣기]: 서버(mockTakerAdd)는 한 번에 500명까지 받으므로 나눠서 차례로 보낸다(학생 등록의 bulkGroups 와 같은 식).
// 이미 들어간 학생은 서버가 건너뛰므로(두 번 들어가지 않음) 답을 받지 못한 묶음은 그대로 다시 보내면 된다.

/** 서버가 한 번에 받는 수 */
export const TAKERS_AT_ONCE = 500;
const n = (x: number) => x.toLocaleString();

export interface Added<S> {
  /** 마지막으로 받은 입력표(하나도 못 보냈으면 null) */ sheet: S | null;
  /** 실제로 들어간 수 */ added: number;
  /** 답을 받은 학생(들어갔거나 이미 있던 학생) */ done: string[];
  /** 멈춘 까닭(끝까지 갔으면 null)과 멈춘 묶음의 학생 수. sure = 서버가 받지 않았다고 답함(들어가지 않은 것이 확실) */
  stop: { e: unknown; sure: boolean; size: number } | null;
}

/** 500명씩 차례로 보낸다. 한 묶음이 막히면 거기서 멈춘다. refused = 서버가 답하고 막은 것인가(shared/ui/save_state.ts) · tell = 답을 받은 학생 수 */
export async function addTakers<S extends { added: number }>(ids: string[], send: (part: string[]) => Promise<S>, refused: (e: unknown) => boolean, tell: (done: number) => void): Promise<Added<S>> {
  const all = [...new Set(ids)], out: Added<S> = { sheet: null, added: 0, done: [], stop: null };
  for (let at = 0; at < all.length; at += TAKERS_AT_ONCE) {
    const part = all.slice(at, at + TAKERS_AT_ONCE);
    tell(out.done.length);
    try { const s = await send(part); out.sheet = s; out.added += s.added; out.done.push(...part); }
    catch (e) { out.stop = { e, sure: refused(e), size: part.length }; break; }
  }
  return out;
}

/** 다 넣은 뒤 알림 — 수는 실제로 들어간 수, 이미 있던 학생은 따로 */
export function addedText(r: Added<unknown>): string {
  const there = r.done.length - r.added;
  return `${r.added ? `${n(r.added)}명을 넣었습니다.` : "새로 넣은 학생이 없습니다."}${there ? ` ${n(there)}명은 이미 들어 있었습니다.` : ""}`;
}

/** 멈춘 뒤 창에 남기는 글. 한 번에 보낸 것이 막혔으면(나누지 않음) 까닭만 */
export function stopText(r: Added<unknown>, total: number, why: string): string {
  const s = r.stop!, rest = total - r.done.length;
  if (total <= TAKERS_AT_ONCE) return why;
  return `${n(total)}명 가운데 ${n(r.done.length)}명까지 넣고 멈췄습니다. ${s.sure ? `나머지 ${n(rest)}명은 넣지 않았습니다.` : `그다음 ${n(s.size)}명은 들어갔는지 알 수 없습니다${rest > s.size ? `(나머지 ${n(rest - s.size)}명은 보내지 않음)` : ""}.`} [${n(rest)}명 넣기]를 누르면 이어서 넣습니다(이미 들어간 학생은 두 번 들어가지 않습니다). 까닭: ${why}`;
}
