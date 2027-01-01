// 모의고사 설정에서 받지 않는 세 가지(총괄 2027-01-01): 같은 문항번호 둘 · 같은 이름 커트라인 둘 · 만점보다 큰 커트라인.
//   저장하는 길(칸 하나 · 줄 더하기 · 붙여넣기 · 엑셀로 새 시험)은 '이번 저장으로 새로 어기거나 더 나빠지는 것'만 막고 어느 줄인지 알린다(fresh).
//   겹침은 같은 번호 · 같은 이름의 개수가 늘었을 때만, 만점을 넘는 값은 그 줄의 점수가 커졌을 때만 — 셋을 둘로 줄이거나 넘친 줄의 이름만 고치는 저장은 받는다.
//   통째 저장(mockConfigSave)은 쓰는 화면이 없어 보지 않는다. 이미 그렇게 저장된 시험은 그대로 열리고 다른 칸도 고칠 수 있으며, 설정 화면이 알리기만 한다. 순수 함수 — 화면과 서버가 같이 쓴다(web shared/core/mock_dup.ts).
import { parseRatio, R9, ratioOk } from "./mock_calc.ts";
import { josa } from "./josa.ts";
import { FULL } from "./mock_full.ts";
import { round1 } from "./round1.ts";
import { tell, type TellItem } from "./mock_tell.ts";

/** key = 무엇이 틀렸나(앞뒤를 견주는 데 씀), n = 얼마나(겹친 개수 · 넘친 점수), text = 어느 줄인지 */
export interface SetBad { key: string; n: number; text: string }
/** id 는 저장된 줄만(새 줄은 없음) */
export interface CutIn { id?: number; name: string; math: number | null; sci: number | null }
type Two<T> = { math: T; sci: T };

function twice(names: string[], same: (n: string) => string, say: (name: string, rows: string) => string, tag: string): SetBad[] {
  const at = new Map<string, number[]>();
  names.forEach((n, i) => { const k = same(n); if (k) at.set(k, [...(at.get(k) ?? []), i]); });
  return [...at].filter(([, l]) => l.length > 1).map(([k, l]) => ({ key: `${tag}|${k}`, n: l.length, text: say(names[l[0]].trim(), l.map((i) => i + 1).join(" · ")) }));
}
/** 1 과 01 은 같은 번호 */
const noKey = (n: string) => n.trim().split("-").map((x) => (/^\d+$/.test(x) ? String(Number(x)) : x)).join("-");
export const dupNos = (items: readonly { no: string }[], ko: string): SetBad[] => twice(items.map((x) => x.no), noKey, (n, l) => `${ko} 문항번호 ${josa(n, "이")} 겹칩니다(${l}번째 줄)`, `no|${ko}`);
/** 띄어쓰기만 다른 이름은 같은 이름 */
export const dupCuts = (cuts: readonly { name: string }[]): SetBad[] => twice(cuts.map((x) => x.name), (n) => n.replace(/\s+/g, ""), (n, l) => `커트라인 이름 ${josa(`'${n}'`, "이")} 겹칩니다(${l}번째 줄)`, "cut");

/** 커트라인 칸의 만점(환산 점수). 두 과목 배점이 다 있으면 과목 만점 × 비율, 한 과목만 있는 시험은 환산이 200점 눈금이라 200. 배점이 없거나 비율이 틀리면 null(견주지 않음) */
export function cutLimit(items: Two<TellItem[]>, areas: Two<string[]>, conv: Two<unknown>): Two<number | null> {
  const { max } = tell(items, areas, conv), on = ratioOk(conv.math) && ratioOk(conv.sci), both = max.math > 0 && max.sci > 0;
  const of = (s: "math" | "sci") => (!on || !(max[s] > 0) ? null : both ? round1(max[s] * parseRatio(conv[s])) : FULL);
  return { math: of("math"), sci: of("sci") };
}
export const overCuts = (cuts: readonly CutIn[], lim: Two<number | null>): SetBad[] => cuts.flatMap((c, i) => ([["math", "수학"], ["sci", "과학"]] as const).flatMap(([s, ko]) => {
  const v = c[s], m = lim[s];
  return v == null || m == null || R9(v) <= R9(m) ? [] : [{ key: `over|${s}|${c.id ?? `새 ${i}`}`, n: R9(v), text: `커트라인 '${c.name}'(${i + 1}번째 줄)의 ${ko} ${josa(String(v), "이")} ${ko} 환산 만점 ${m}점보다 큽니다` }];
}));
/** 이번 저장으로 새로 생기거나 더 나빠진 것만 */
export const fresh = (before: SetBad[], after: SetBad[]): SetBad[] => { const had = new Map(before.map((x) => [x.key, x.n])); return after.filter((x) => x.n > (had.get(x.key) ?? -Infinity)); };
/** 알림 글(15개까지) */
export const badText = (l: SetBad[]): string => l.slice(0, 15).map((x) => x.text).join(" / ") + (l.length > 15 ? ` … 외 ${l.length - 15}개` : "");
