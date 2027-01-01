// 성적 추이 그래프의 값 글자 자리(총괄 결정 01-01): 꺾은선이 글자를 지나가지 않게 점마다 놓을 자리를 고른다. 화면 부품을 쓰지 않는다(계산만 — 브라우저 없이도 시험).
//   보통은 점 위. 양옆 점보다 아래에 있는 점(골짜기)은 점 아래. 그 자리가 선 · 다른 글자 · 맨 아래 회차 이름 · 왼쪽 눈금에 닿으면 반대쪽, 그다음 옆으로 비킨 자리.
//   어디에 놓아도 닿으면(회차가 아주 많음) 가장 덜 닿는 자리.
export interface Spot { x: number; y: number }
interface Box { x0: number; y0: number; x1: number; y1: number }
/** 13px 굵은 글자의 폭(어림, 조금 넉넉하게) */
export const textW = (t: string): number => [...t].reduce((w, c) => w + (/\d/.test(c) ? 7.8 : c === "." ? 4 : c === "%" ? 12.5 : c === "-" ? 6 : 13), 0);
const UP = 10, DOWN = 2, GAP = 1.5; // 글자의 잉크: 밑줄 위 10 · 아래 2. 선과 1.5 이상 띄움
/** 선분이 상자 안을 지나는 길이 */
function inside(b: Box, ax: number, ay: number, bx: number, by: number): number {
  let t0 = 0, t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, b.x0, b.x1], [ay, by - ay, b.y0, b.y1]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return 0; continue; }
    const a = (lo - p) / d, c = (hi - p) / d;
    t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
  }
  return t1 <= t0 ? 0 : (t1 - t0) * Math.hypot(bx - ax, by - ay);
}
const cross = (a: Box, b: Box): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
/** pts = 점의 자리(점수가 없는 회차는 null — 선이 끊긴다) · text = 값 글자 · room = 글자가 있어도 되는 자리(눈금 오른쪽 · 회차 이름 위) · width = 글자 폭(화면은 실제 글꼴로 잰다 — trend_view.ts). 돌려주는 것 = 가운데 맞춤 글자의 x 와 밑줄 y */
export function labelSpots(pts: (Spot | null)[], text: string[], room: Box, width: (t: string) => number = textW): (Spot | null)[] {
  const segs = pts.flatMap((p, i) => (p && pts[i + 1] ? [[p, pts[i + 1]!] as const] : [])), put: Box[] = [];
  return pts.map((p, i) => {
    if (!p) return null;
    const w = width(text[i]) / 2, near = [pts[i - 1], pts[i + 1]].filter((q): q is Spot => !!q), valley = near.length === 2 && near.every((q) => q.y < p.y);
    const above = p.y - 9, below = p.y + 9 + UP, side = [w * 0.55, w, w + 6].flatMap((d) => [d, -d]);
    const rows = valley ? [below, above] : [above, below];
    const tries: Spot[] = [...rows.map((y) => ({ x: p.x, y })), ...side.flatMap((d) => rows.map((y) => ({ x: p.x + d, y }))), ...[4, -3, 11].flatMap((d) => [{ x: p.x + w + 8, y: p.y + d }, { x: p.x - w - 8, y: p.y + d }]), { x: p.x, y: p.y - 14 }];
    let best = tries[0], least = Infinity;
    for (const s of tries) {
      const b: Box = { x0: s.x - w - GAP, x1: s.x + w + GAP, y0: s.y - UP - GAP, y1: s.y + DOWN + GAP };
      const out = Math.max(0, room.x0 - b.x0) + Math.max(0, b.x1 - room.x1) + Math.max(0, room.y0 - b.y0) + Math.max(0, b.y1 - room.y1);
      const bad = out * 20 + segs.reduce((n, [q, r]) => n + inside(b, q.x, q.y, r.x, r.y), 0) + put.reduce((n, o) => n + cross(b, o), 0)
        + pts.reduce((n, q) => n + (q && q !== p ? cross(b, { x0: q.x - 5, x1: q.x + 5, y0: q.y - 5, y1: q.y + 5 }) : 0), 0);
      if (bad < least - 1e-6) { least = bad; best = s; }
      if (!bad) break;
    }
    put.push({ x0: best.x - w, x1: best.x + w, y0: best.y - UP, y1: best.y + DOWN });
    return best;
  });
}
