// 이어지는 종이(.paper.flow)를 그림으로 저장할 때 쪽을 나누는 자리(순수 셈 — shared/ui/paper_pdf.ts 가 화면에서 잰 자리를 넘긴다).
//   인쇄 규칙(paper.css)과 같은 뜻: 글 한 줄 · 표 줄 · 카드 가운데서는 나누지 않고, 쪽마다 들어가는 데까지 담고, 표가 이어지면 다음 쪽 맨 위에 표 머리를 되풀이한다.
export interface CutIn {
  /** 종이 전체 높이 · 한 쪽에 담을 높이 */ height: number; page: number;
  /** 나눌 수 있는 자리(위에서부터 px) */ tops: number[];
  /** 가운데서 나누지 않을 것 [위, 아래] — 한 쪽보다 큰 것은 넘기지 않는다 */ keep: [number, number][];
  /** 되풀이할 표 머리: 머리 [위, 아래] 와 그 표의 끝 */ heads?: { top: number; bottom: number; end: number }[];
}
/** 한 쪽 = 종이의 [from, to] 부분, head = 맨 위에 되풀이할 표 머리(heads 의 차례, 없으면 -1) */
export interface Cut { from: number; to: number; head: number }

export function cutPages({ height, page, tops, keep, heads = [] }: CutIn): Cut[] {
  const out: Cut[] = [], at = [...new Set(tops)].filter((y) => y > 0 && y < height).sort((a, b) => a - b);
  const free = (y: number) => !keep.some(([a, b]) => y > a + 0.5 && y < b - 0.5);
  for (let from = 0; from < height - 1;) {
    const h = heads.findIndex((x) => from >= x.bottom - 0.5 && from < x.end - 1 && x.bottom - x.top < page / 2);
    const head = from > 0 ? h : -1, room = page - (head >= 0 ? heads[head].bottom - heads[head].top : 0);
    if (height - from <= room) { out.push({ from, to: height, head }); break; }
    const fits = at.filter((y) => y > from + 1 && y <= from + room), ok = fits.filter(free);
    const to = ok.at(-1) ?? fits.at(-1) ?? from + room; // 나눌 자리가 없으면 들어가는 데까지
    out.push({ from, to, head }); from = to;
  }
  return out;
}
