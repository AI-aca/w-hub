// 시험지 원문(② 전사 — 사람이 고친 것 우선)으로 만든 한글 파일 본문 → 작성기 문항(원장님 지시문 5단계: 본문은 원문 blocks, ③ content 는 분석표 전용).
//   서버(lib/exam_ai_fig.ts figuresNow)가 확정 때 이은 원문 문항을 문항 줄마다 QDoc 으로 주고, 화면(web ai_hwpx.ts)이 그림을 잘라 이 함수로 작성기 문항을 만든다.
//   공통 지문·공통 그림(pre)은 문항 번호 앞에 원문 차례 그대로(글은 글 문단, 보기·표·그림은 그 모양으로). 배점은 원문 points.
//   그림은 figs 차례 번호(f) — 잘라 둔 그림이 없으면 그 그림만 빠진다(화면이 내려받기 전에 개수로 알림). 그림 선지는 기호(label)를 그림 앞 줄에.
import { stripTailPoints } from "./tidy.ts";
import type { HwpxBlock, HwpxQuestion } from "./types.ts";

/** 한글 파일 본문 블록(정답 없음). 그림은 figs 의 차례 번호(f)와 그림 선지 기호(label) */
export type DocBlock = { type: "text"; text: string } | { type: "box"; title: string; lines: string[] } | { type: "table"; rows: string[][] }
  | { type: "choices"; labels: string[]; items: string[] } | { type: "figure"; f: number; label: string };
/** 문항 줄 하나의 원문 본문: 줄 번호 · 배점 · 공통 자료(인쇄된 범위와 블록) · 본문 블록 */
export interface QDoc { row_id: number; points: string; pre: { applies_to: string; blocks: DocBlock[] }[]; blocks: DocBlock[] }

/** 원문 본문 → 작성기 문항. number·tag 는 저장된 문항 줄의 것(번호는 확정한 번호, 단원·난이도는 표시를 켰을 때만 넘김). cut(f) = 자른 그림(없으면 null) */
export function sourceQuestion(d: QDoc, base: { number: string; tag?: string }, cut: (f: number) => HwpxBlock | null): HwpxQuestion {
  const conv = (bs: DocBlock[]): HwpxBlock[] => bs.flatMap((b): HwpxBlock[] => {
    if (b.type !== "figure") return [b];
    const c = cut(b.f);
    return c ? [{ ...c, label: b.label }] : [];
  });
  // 본문 끝 배점 표기가 points 와 같으면 뺀다(번호 줄 오른쪽 배점과 두 번 나오지 않게 — tidy.ts)
  const body = d.blocks.map((b): DocBlock => (b.type === "text" ? { ...b, text: stripTailPoints(b.text, d.points) } : b));
  return { number: base.number, tag: base.tag, points: d.points || undefined, pre: d.pre.flatMap((x) => conv(x.blocks)), blocks: conv(body) };
}
