// 시험을 만들거나 문항을 넣은 직후 알릴 글 — 환산 만점이 몇 점인지 · 영역이 빈 문항이 몇 개인지. 서버 · 화면이 같은 파일(web/src/shared/core/mock_tell.ts). 순수 함수.
// 비율 · 배점은 바꾸지 않는다. 만점 셈은 mock_full.ts, 점수에 드는 문항은 계산(mock_calc.ts calc)과 같이 영역 목록에 있는 영역의 문항만.
import { fmax, parseRatio, ratioOk } from "./mock_calc.ts";
import { FULL, fullOf } from "./mock_full.ts";

type Two<T> = { math: T; sci: T };
export interface TellItem { area: string; max: number }
export interface Told { max: Two<number>; /** 두 과목 배점이 다 있고 비율이 바를 때만 */ full: number | null; none: Two<number> }

/** 과목 만점(점수에 드는 문항만) · 환산 만점 · 점수에 들지 않는 문항 수 */
export function tell(items: Two<TellItem[]>, areas: Two<string[]>, conv: Two<unknown>): Told {
  const on = (s: "math" | "sci") => items[s].filter((x) => areas[s].includes(x.area));
  const sum = (s: "math" | "sci") => on(s).reduce((a, x) => a + (Number(x.max) || 0), 0);
  const max = { math: sum("math"), sci: sum("sci") };
  return { max, full: max.math && max.sci && ratioOk(conv.math) && ratioOk(conv.sci) ? fullOf(max.math, max.sci, { km: parseRatio(conv.math), ks: parseRatio(conv.sci) }) : null,
    none: { math: items.math.length - on("math").length, sci: items.sci.length - on("sci").length } };
}
/** 영역이 비어 점수에 들지 않는 문항 알림(없으면 빈 글) */
export function noneText(n: Two<number>): string {
  const all = n.math + n.sci;
  return all ? `영역이 빈 문항 ${all}개(${[n.math ? `수학 ${n.math}` : "", n.sci ? `과학 ${n.sci}` : ""].filter(Boolean).join(" · ")})는 점수와 만점에 들어가지 않습니다. [모의고사 설정]의 문항 표에서 영역을 고르세요.` : "";
}
/** 만든 직후 알릴 글(한 줄에 하나) */
export function tellLines(t: Told, conv: Two<unknown>): string[] {
  const how = `수학 ${fmax(t.max.math)}점 × ${conv.math} + 과학 ${fmax(t.max.sci)}점 × ${conv.sci}`;
  return [t.full == null ? "" : `환산 만점은 ${t.full}점입니다(${how}).${t.full === FULL ? "" : ` 보통은 ${FULL}점입니다. [모의고사 설정]의 기본 정보에서 환산 비율을, 문항 표에서 배점을 확인하세요.`}`, noneText(t.none)].filter(Boolean);
}
/** 확인할 것이 있는가(만점이 200 이 아니거나 영역이 빈 문항이 있음) */
export const tellOdd = (t: Told): boolean => (t.full != null && t.full !== FULL) || t.none.math + t.none.sci > 0;
