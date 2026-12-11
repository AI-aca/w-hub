// 옛 센터 글자 → W-HUB 센터: 옮기기 작업·서버와 같은 DB 함수 org.center_match(0021)를 대조 도구에서도 쓴다(규칙을 한 곳에만 둔다).
// 함수: 작업공간에서 이름이나 옛 이름 목록(aliases)에 그 글자가 든 센터, 지금 운영 센터가 먼저(과거 자료용은 지금 운영 센터가 없을 때만).
import type postgres from "postgres";

export interface CenterHit { id: number; name: string; kind: string; display_name: string }

/** (작업공간, 글자) 쌍마다 맞는 센터 목록. 열쇠 `${ws}|${text}`. 한 번에 묻는다. */
export async function matchCenters(sql: postgres.Sql | postgres.TransactionSql, pairs: [string, string][]): Promise<Map<string, CenterHit[]>> {
  const uniq = [...new Map(pairs.filter(([w, t]) => typeof w === "string" && typeof t === "string").map((p) => [p.join("|"), p])).values()];
  const out = new Map<string, CenterHit[]>(uniq.map(([w, t]) => [`${w}|${t}`, []]));
  if (!uniq.length) return out;
  const rows = await sql`select v.ws, v.t, m.id::int as id, m.name, m.kind, m.display_name
    from unnest(${uniq.map((p) => p[0])}::text[], ${uniq.map((p) => p[1])}::text[]) as v(ws, t)
    cross join lateral org.center_match(v.ws, v.t) m order by m.id`;
  for (const r of rows) out.get(`${r.ws}|${r.t}`)!.push({ id: r.id as number, name: r.name as string, kind: r.kind as string, display_name: r.display_name as string });
  return out;
}

/** 한 곳으로 정해지면 그 센터, 없거나 둘 이상이면 null(고르지 않음). currentOnly 면 지금 운영 센터만 */
export function oneCenter(hits: CenterHit[] | undefined, currentOnly = false): CenterHit | null {
  const list = (hits ?? []).filter((c) => !currentOnly || c.kind === "current");
  return list.length === 1 ? list[0] : null;
}
