// 실전특강 왼쪽 아래 '바로가기'(옛 사이트의 구글 채팅 · 자료 공유 — 할 일 64번). 작업공간마다 한 줄(core.settings 'class_links:<작업공간>', 새 표 · 새 칸 없음).
// 주소는 저장소에 적지 않고 실전특강 설정에서 수업 관리 권한이 넣는다. 비면 화면에 줄이 없다. 주소는 기록(audit)에도 남기지 않는다.
import type { Tx } from "./db.ts";
import { fail, strIn } from "./util.ts";

export const LINKS = { chat: "구글 채팅", files: "자료 공유" } as const;
export type LinkKey = keyof typeof LINKS;
export type Links = Record<LinkKey, string>;
export const LINK_MAX = 500;
export const linksKey = (ws: string): string => `class_links:${ws}`;
export const isLink = (k: unknown): k is LinkKey => typeof k === "string" && Object.hasOwn(LINKS, k);

/** 넣을 수 있는 주소인가: https 만(javascript: · http 거절), 빈칸 · 주소 안의 계정 글 없음 */
export function goodLink(v: string): boolean {
  if (!/^https:\/\/[^\s]+$/i.test(v)) return false;
  try { const u = new URL(v); return u.protocol === "https:" && !!u.hostname && !u.username && !u.password; } catch { return false; }
}
/** 이 작업공간의 바로가기 주소(없거나 꼴이 틀리면 빈 글) */
export async function linksOf(tx: Tx, ws: string): Promise<Links> {
  const v = (await tx`select value from core.settings where key = ${linksKey(ws)}`)[0]?.value as Partial<Links> | undefined;
  const one = (k: LinkKey) => { const s = typeof v?.[k] === "string" ? v[k]! : ""; return goodLink(s) ? s : ""; };
  return { chat: one("chat"), files: one("files") };
}
/** 칸 하나 저장. from = 고치기 전에 보던 값(다르면 덮지 않고 지금 값을 돌려준다) */
export async function saveLink(tx: Tx, ws: string, k: LinkKey, value: unknown, from: string | undefined): Promise<{ value: string; conflict?: true; same?: true }> {
  const v = strIn(value, LINK_MAX, `${LINKS[k]} 주소는`);
  if (v && !goodLink(v)) fail("https:// 로 시작하는 주소만 넣을 수 있습니다. 주소를 다시 복사해 붙여넣어 주세요.");
  await tx`select pg_advisory_xact_lock(hashtext(${linksKey(ws)}))`;
  const now = await linksOf(tx, ws);
  if (now[k] === v) return { value: v, same: true };
  if (from !== undefined && from !== now[k]) return { value: now[k], conflict: true };
  await tx`insert into core.settings (key, value, updated_at) values (${linksKey(ws)}, ${tx.json({ ...now, [k]: v } as never)}, now())
           on conflict (key) do update set value = excluded.value, updated_at = now()`;
  return { value: v };
}
