// 첫 화면(homeData, areas/core/home.ts)의 '답하지 않은 보고·요청' 할 일과 과정의 기본 학기 — home.ts 가 400줄을 넘지 않게 따로 둔다(같은 규칙 그대로 옮김).
import type { Tx } from "./db.ts";
import type { Go } from "./home_recent.ts";

/** 할 일 줄 상한(home.ts MAX_ITEMS 와 같음) */
const MAX_ITEMS = 8;
interface Item { text: string; sub: string; go: Go }

/** 과정의 기본 학기(web class/view.ts pickTerm 과 같은 규칙) — 실전특강 화면 주소는 학기 번호로 가므로 과정마다 이것으로 */
export async function courseTerm(tx: Tx, c: { id: number; name: string }, today: string) {
  const ts = await tx`select id::int as id, course_id::int as course_id, name, starts_on::text as starts_on, ends_on::text as ends_on
                      from class.terms where course_id = ${c.id} order by sort, id`;
  const t = ts.find((x) => x.starts_on && x.ends_on && x.starts_on <= today && today <= x.ends_on)
    ?? ts.filter((x) => x.starts_on && x.starts_on <= today).at(-1) ?? ts.at(-1);
  return t ? { id: t.id as number, course_id: t.course_id as number, name: String(t.name), course: String(c.name) } : null;
}

/** 실전특강 › 운영 › 보고·요청: 답할 권한(원장 · 실전특강 관리 — areas/class/board_notes.ts isAdmin)이 있는 계정의 '답하지 않은 보고·요청'.
 *  = 확인 전 특이사항 + 처리 전(접수 · 검토 중) 요청 — 그 화면 위 '확인 전' · '처리 전' 숫자와 같은 줄(작업공간의 모든 과정).
 *  확인([확인])하거나 처리 완료로 바꾸면 빠진다. 줄 = 그 글(요청은 옆 창이 열린 채, 특이사항은 '확인 전'으로 거른 표에서 그 줄). 최근 날짜부터 */
export async function board(tx: Tx, ws: string, today: string) {
  const [inc, req] = await Promise.all([
    tx`select i.id::int as id, i.course_id::int as course_id, i.on_date::text as on_date, i.kind, i.level
       from class.incidents i join class.courses c on c.id = i.course_id where c.workspace_id = ${ws} and i.checked_at is null`,
    tx`select q.id::int as id, q.course_id::int as course_id, q.on_date::text as on_date, q.title, q.status
       from class.requests q join class.courses c on c.id = q.course_id where c.workspace_id = ${ws} and q.status <> 'done'`,
  ]);
  const n = inc.length + req.length;
  if (!n) return null;
  const ids = [...new Set([...inc, ...req].map((r) => r.course_id as number))];
  const cs = await tx`select id::int as id, name, sort from class.courses where id = any(${ids}::bigint[]) order by sort, id`;
  const term = new Map<number, Awaited<ReturnType<typeof courseTerm>>>();
  for (const c of cs) term.set(c.id as number, await courseTerm(tx, c as { id: number; name: string }, today));
  const ST: Record<string, string> = { open: "접수", review: "검토 중" }; // web class/notes.ts STATUS_KO
  const rows = [
    ...inc.map((i) => ({ at: `${i.on_date}|${String(i.id).padStart(12, "0")}`, cid: i.course_id as number, screen: "incidents", id: i.id as number,
      text: `특이사항 · ${i.kind}${i.level === "urgent" ? " · 긴급" : ""}`, what: "확인 전", on: String(i.on_date) })),
    ...req.map((q) => ({ at: `${q.on_date}|${String(q.id).padStart(12, "0")}`, cid: q.course_id as number, screen: "requests", id: q.id as number,
      text: String(q.title), what: `요청 · ${ST[String(q.status)] ?? String(q.status)}`, on: String(q.on_date) })),
  ].filter((r) => term.get(r.cid)).sort((a, b) => b.at.localeCompare(a.at));
  const go = (screen: string, cid: number, extra: Record<string, string | number>): Go => ({ menu: "class", screen, params: { term_id: term.get(cid)!.id, ...extra } });
  // 모두 보기 = 가장 최근 줄의 과정 · 그 화면(처리 전 · 확인 전으로 거른 채)
  const top = rows[0];
  return {
    n: rows.length,
    items: rows.slice(0, MAX_ITEMS).map((r): Item => ({ text: r.text, sub: `${term.get(r.cid)!.course} · ${r.what} · ${r.on}`, go: go(r.screen, r.cid, { id: r.id }) })),
    more: top ? go(top.screen, top.cid, { st: top.screen === "requests" ? "todo" : "open" }) : { menu: "class" },
  };
}
