// 리포트를 삭제할 때 함께 없어지는 글(손으로 고친 총평 · 실행 계획). 글 전체를 바뀐 내역(class.change_log)에 학생마다 한 줄로 남겨 다시 읽을 수 있게 한다(총괄 결정 12-30 —
// 입력 권한이면 누구나 삭제할 수 있어, 다른 반 선생님이 쓴 글도 없어진다). 조각마다 마지막으로 쓴 사람의 계정 이름을 적는다(이메일은 적지 않음).
import type { Tx } from "./db.ts";

export interface Gone { student_id: string; texts: number; plans: number; text: string }
interface Row { w: "text" | "plan"; k: number; sid: string; line: number; body: string; title: string; academy: string; home: string; goal: string; by: string }

/** 총평 · 실행 계획 줄 → 학생마다 글 하나. no = 그 리포트의 번호(다른 번호 = 합칠 때 안 보이게 남긴 글) */
export function goneText(rows: Row[], no: number): Gone[] {
  const out = new Map<string, Gone>();
  for (const r of rows) {
    const g = out.get(r.sid) ?? { student_id: r.sid, texts: 0, plans: 0, text: "" };
    const what = r.w === "text" ? "총평" : `실행 계획 ${r.line}`;
    const body = r.w === "text" ? r.body : ([["제목", r.title], ["학원에서 할 일", r.academy], ["가정에서 할 일", r.home], ["목표", r.goal]] as const).filter(([, v]) => v).map(([l, v]) => `${l}: ${v}`).join(" / ");
    if (r.w === "text") g.texts++; else g.plans++;
    g.text += `${g.text ? "\n" : ""}[${what} · 쓴 사람 ${r.by || "이름 없음"}${r.k === no ? "" : " · 합칠 때 안 보이게 된 글"}] ${body}`;
    out.set(r.sid, g);
  }
  return [...out.values()];
}

export async function goneOf(tx: Tx, term: number, no: number, ks: number[]): Promise<Gone[]> {
  const rows = await tx`select x.*, coalesce(u.name, '') as by from (
      select 'text' as w, k::int as k, student_id::text as sid, 0 as line, body, '' as title, '' as academy, '' as home, '' as goal, updated_by from class.reports where term_id = ${term} and k = any(${ks}::int[])
      union all select 'plan', k::int, student_id::text, line::int, '', title, academy, home, goal, updated_by from class.report_plans where term_id = ${term} and k = any(${ks}::int[])) x
    left join core.users u on u.email = x.updated_by order by x.sid, x.k <> ${no}, x.k, x.w desc, x.line`;
  return goneText(rows as unknown as Row[], no);
}
