// 새 진도 주차의 번호(class.weeks.no): 만든 차례가 아니라 주차 이름의 숫자 차례(총괄 결정 12-21 — 실서버 크기 시험에서
//   '6주차'를 먼저 만들면 3번이 되어 주간 기록 주차 순서가 이름과 어긋나던 것). 이름에 숫자가 없으면 지금처럼 맨 뒤.
//   자리를 비우려 그 뒤 주차 번호를 하나씩 민다(번호는 차례로만 쓰고 다른 표에 저장되지 않음 — 다른 표는 주차 id 로 잇는다).
//   잠금은 부르는 쪽이 잡는다(class-week|학기|분류 — timetable.ts ensureWeek · plan.ts weekSave · plan_grid.ts weekAdd).
import type { Tx } from "./db.ts";

/** 주차 이름의 차례 숫자: '…N주…' 의 N, 없으면 이름의 첫 숫자, 숫자가 없으면 null(예: '보강') */
export function labelNum(label: string): number | null {
  const m = /(\d+)\s*주/.exec(label) ?? /(\d+)/.exec(label);
  return m ? Number(m[1]) : null;
}

/** 이 이름의 새 주차가 들어갈 번호. 같은 숫자 · 더 작은 숫자 주차 바로 뒤(가장 뒤 번호 + 1), 그런 주차가 없으면 숫자가 더 큰 첫 주차 자리.
 *  그 자리에 주차가 있으면 그 뒤 주차 번호를 하나씩 민다. 주차가 200 번을 넘게 되면 null(만들지 않음). */
export async function weekNoFor(tx: Tx, termId: number, cat: string, label: string): Promise<number | null> {
  const rows = (await tx`select id::int as id, no::int as no, label from class.weeks where term_id = ${termId} and category = ${cat} order by no desc, id desc`)
    .map((r) => ({ id: r.id as number, no: r.no as number, n: labelNum(String(r.label)) }));
  const max = rows.length ? rows[0].no : 0;
  if (max + 1 > 200) return null;
  const n = labelNum(label);
  if (n == null) return max + 1;
  const before = rows.filter((r) => r.n != null && r.n <= n);
  const after = rows.filter((r) => r.n != null && r.n > n);
  const p = before.length ? Math.max(...before.map((r) => r.no)) + 1 : after.length ? Math.min(...after.map((r) => r.no)) : max + 1;
  if (rows.some((r) => r.no === p)) {
    // 큰 번호부터 하나씩(같은 학기 · 분류 · 번호 고유 검사에 걸리지 않게)
    for (const r of rows) if (r.no >= p) await tx`update class.weeks set no = no + 1 where id = ${r.id}`;
  }
  return p;
}
