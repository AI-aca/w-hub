/** 고르는 목록에서 찾는 말이나 반을 바꿔도 이미 고른 학생은 맨 위에 남긴다 — 안 보이는 학생이 함께 저장되지 않게.
 *  was = 앞 목록(고른 학생을 여기서 찾음), now = 이번에 맞는 학생. 고른 학생이 이번에도 맞으면 새로 받은 줄을 쓴다 */
export function pickedFirst<T extends { id: string }>(was: readonly T[], now: readonly T[], on: (x: T) => boolean): T[] {
  const fresh = new Map(now.map((x) => [x.id, x]));
  return [...was.filter(on).map((x) => fresh.get(x.id) ?? x), ...now.filter((x) => !on(x) || !was.some((w) => w.id === x.id))];
}
