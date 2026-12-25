// 옮겨 오기의 '부딪힘'(conflict) 멈춤 장치. 미리 보기·시험 실행·넣기 어디서든 부딪힘이 있으면 넣지 않고 멈추고, 종류마다 줄 수와 예 몇 개(옛 번호·칸 이름만)를 보여 준다.
//   부딪힘 두 가지:
//     ① 따라잡기 부딪힘(report.catchup — record·sci·ysie): W-HUB 에서 사람이 고친 줄과 옛 자료의 값이 다름. 넘기면 그 줄만 빼고 넣는다(덮지 않음).
//        넘기는 길은 --allow-conflicts=<지금 본 줄 수> 와 --conflict-reason="<까닭>" 둘 다뿐. 수가 다르면(그사이 늘거나 줄면) 다시 멈춘다. 까닭은 실행 기록에 남는다.
//     ② 막는 부딪힘(blockers.conflict_* · relink_conflict — mock_exams·naesin_*): 새 사이트에 따로 만든 같은 시험이 있음 등. 작업 SQL 이 넣기를 막으므로 넘길 수 없다.
type J = Record<string, unknown>;
export interface Conflicts { n: number; by_type: Record<string, number>; examples: string[]; /** 넘길 수 없는 것(②)의 수 */ blocked: number }
export interface AllowConflicts { n: number; reason: string }
export const MAX_EXAMPLES = 5;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? v as J : {});

/** 미리 보기 결과 또는 실행 요약(report)에서 부딪힘을 센다 */
export function conflictsOf(r: unknown): Conflicts {
  const cu = obj(obj(r).catchup), blockers = obj(obj(r).blockers), by_type: Record<string, number> = {}, examples: string[] = [];
  for (const [t, c] of Object.entries(obj(cu.by_type))) if (Number(obj(c).conflict ?? 0) > 0) by_type[t] = Number(obj(c).conflict);
  // 종류마다 하나씩 먼저 보이게(한 종류가 예를 다 차지하지 않게)
  const byT = new Map<string, string[]>();
  for (const k of (Array.isArray(cu.conflicts) ? cu.conflicts : []) as string[]) byT.set(k.split(":")[0], [...(byT.get(k.split(":")[0]) ?? []), k]);
  for (let i = 0; examples.length < MAX_EXAMPLES && [...byT.values()].some((v) => v.length > i); i++) for (const v of byT.values()) if (v[i] && examples.length < MAX_EXAMPLES) examples.push(v[i]);
  let blocked = 0;
  for (const [k, v] of Object.entries(blockers)) {
    if (!/^conflict_|_conflict$/.test(k)) continue;
    const n = Array.isArray(v) ? v.length : Number(v ?? 0);
    if (!(n > 0)) continue;
    by_type[k] = n;
    blocked += n;
    const ex = Array.isArray(v) ? v : obj(obj(r).conflict_examples)[k];
    if (Array.isArray(ex)) for (const x of ex.slice(0, MAX_EXAMPLES - examples.length)) examples.push(typeof x === "string" ? x : JSON.stringify(x));
  }
  return { n: Math.max(Object.values(by_type).reduce((a, x) => a + x, 0), Number(obj(cu.total).conflict ?? 0) + blocked), by_type, examples, blocked };
}

/** 멈춰야 하면 까닭 글, 아니면 null. allow = 일부러 넘기기(①만) */
export function conflictStop(c: Conflicts, allow?: AllowConflicts): string | null {
  if (!c.n) return allow ? `--allow-conflicts=${allow.n} 을 주셨는데 부딪힘이 없습니다. 옵션을 빼고 다시 하세요.` : null;
  const what = `부딪힘(conflict) ${c.n}줄 — ${Object.entries(c.by_type).map(([t, n]) => `${t} ${n}`).join(" · ")}. 예${c.examples.length < c.n ? ` ${c.examples.length}개` : ""}: ${c.examples.join(", ")}.`;
  if (c.blocked) return `${what} 새 사이트에 따로 있는 시험과 겹치는 것이라 넘길 수 없습니다. 겹친 것을 먼저 정리하세요.`;
  if (!allow) return `${what} 새 사이트에서 사람이 고친 줄과 옛 자료가 다릅니다. 확인한 뒤 그 줄만 빼고 넣으려면 --allow-conflicts=${c.n} 과 --conflict-reason="<까닭>" 을 함께 넘기세요.`;
  return allow.n === c.n ? null : `${what} --allow-conflicts=${allow.n} 과 수가 다릅니다(그사이 바뀜). 다시 확인하세요.`;
}

/** 명령 줄 --allow-conflicts=<수> · --conflict-reason=<까닭>. 하나만 있거나 모양이 틀리면 접속하기 전에 멈춘다 */
export function allowOpt(args: string[]): AllowConflicts | undefined {
  const val = (k: string) => args.find((a) => a === `--${k}` || a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const n = val("allow-conflicts"), reason = val("conflict-reason")?.trim();
  if (n === undefined && reason === undefined) return undefined;
  const bad = (m: string) => new Error(`${m} 아무것도 하지 않았습니다.`);
  if (n === undefined || !/^[1-9]\d{0,5}$/.test(n)) throw bad("--allow-conflicts 에는 미리 보기에서 확인한 부딪힘 줄 수를 적어야 합니다(예: --allow-conflicts=2).");
  if (!reason || reason.length < 5 || /^<.*>$/.test(reason)) throw bad("--conflict-reason 에 넘기는 까닭을 5자 이상 적어야 합니다(실행 기록에 남으니 이름·연락처는 적지 않습니다).");
  if (reason.length > 200) throw bad("--conflict-reason 은 200자까지입니다.");
  return { n: Number(n), reason };
}
