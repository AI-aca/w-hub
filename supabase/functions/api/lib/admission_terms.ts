// 입시 › 생기부 진단을 시작하기 전: 고른 반영 학기보다 생기부 글의 학기가 모자란지 가린다(서버·화면이 같은 파일을 쓴다 — 대조표 52 의 12-2).
//   서버는 글자로 바꿔 둔 파일로, 화면은 올리려는 PDF 의 글자로 부른다. 알리기만 하고 막지 않으므로 헛알림이 적은 쪽으로 좁게 본다.
import type { Stage } from "./admission_score.ts";

const NEED: Record<Stage, string[]> = { A: [], B: ["2-1"], C: ["2-1", "2-2"], ALL: ["2-1", "2-2", "3-1"] };

/** 고른 반영 학기 안의 2-1·2-2·3-1 가운데 글에 보이지 않는 학기.
 *  - 글에 'N학년' 표기가 하나도 없으면(스캔본·꼴이 다른 글) 알 수 없으므로 []
 *  - 그 학년 표기가 없으면 빠진 것. 2-2 는 '2학년 1학기'가 있는데 2학기 표기가 어디에도 없을 때만(1학년 2학기는 빼고 봄) */
export function shortTerms(text: string, stage: Stage): string[] {
  const t = text.replace(/\s+/g, "");
  if (!/[1-3]학년/.test(t)) return [];
  const has = (g: number) => t.includes(`${g}학년`) || new RegExp(`(^|[^0-9])${g}-[12]([^0-9]|$)`).test(t);
  return (NEED[stage] ?? []).filter((x) => {
    if (!has(Number(x[0]))) return true;
    return x === "2-2" && t.includes("2학년1학기") && !/2학기/.test(t.replace(/[13]학년2학기/g, "")) && !/(^|[^0-9])2-2([^0-9]|$)/.test(t);
  });
}
