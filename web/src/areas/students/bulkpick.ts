// 학생 등록 창에서 '이미 있는 학생으로'를 고른 줄의 말(bulkadd.ts). 있는 학생의 값은 덮지 않으므로, 줄에 쓴 연락처 · 메모 · 학년은 들어가지 않는다 —
// 전에는 그 말이 없이 "1명을 등록했습니다"라고만 해, 쓴 것이 들어간 줄 알았다. 고르기 전에 무엇이 빠지는지 보이고, 끝 알림도 새로 만든 학생과 따로 센다.
import { josa } from "../../shared/core/josa";

/** 있는 학생에게는 넣지 않는 칸 가운데 쓴 것 */
export const unput = (l: { sp: string; pp: string; memo: string; entry: string; grade: string }): string[] =>
  [...(l.sp.trim() || l.pp.trim() ? ["연락처"] : []), ...(l.memo.trim() ? ["메모"] : []), ...(l.entry.trim() ? ["중1 입학 연도"] : l.grade ? ["학년"] : [])];
/** 고르기 전에 보이는 한 줄(빠질 것이 없으면 빈 글) */
export const unputNote = (l: Parameters<typeof unput>[0]): string => { const w = unput(l); return w.length ? `'이미 있는 학생으로'를 고르면 지금 쓴 ${josa(w.join(" · "), "은")} 넣지 않습니다. 그 학생의 값은 그대로 둡니다.` : ""; };

/** 있는 학생을 고른 줄: 이름 · 들어가지 않은 칸 · 이번에 입시에 등록했는가 */
export interface Picked { name: string; lost: string[]; sci: boolean }
/** 끝 알림에 붙는 글. year = 입시 등록까지 함께 한 학년도 */
export function pickedText(ps: Picked[], year: number | null): string {
  if (!ps.length) return "";
  const lost = [...new Set(ps.flatMap((p) => p.lost))], on = ps.filter((p) => p.sci).length, was = ps.length - on, one = ps.length === 1;
  const adm = year === null ? "" : !was ? ` 입시 ${year}학년도에는 등록했습니다.` : !on ? ` 입시 ${year}학년도에는 이미 등록되어 있어 그대로 두었습니다.` : ` 입시 ${year}학년도에는 ${on}명을 등록했고, ${was}명은 이미 등록되어 있어 그대로 두었습니다.`;
  return `이미 있는 학생 ${one ? josa(ps[0]!.name, "을") : `${ps.length}명을`} 골라 새로 만들지 않았습니다.${lost.length ? ` ${one ? "" : "그 줄에 "}쓴 ${josa(lost.join(" · "), "은")} 넣지 않았습니다.` : ""}${adm}`;
}
