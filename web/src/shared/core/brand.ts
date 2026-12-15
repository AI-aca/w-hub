// 로고 자리(docs/화면_기준.md 4-9): 작업공간마다 top(위 띠) · doc(밝은 바탕 큰 로고 — 로그인·출력물 머리·사용 안내) · icon(브라우저 탭).
// 로고 파일은 저장소에 없다 — 서버(brandGet, 로그인 없이)가 DB 에서 준다. 없으면 글자 표시(W + W-HUB)가 기본이고 깨져 보이지 않는다.
// 브라우저가 받은 것을 기억해(localStorage) 다음부터는 판(고친 때)만 견주고, 바뀐 자리만 다시 받는다.
import { api } from "./api";

export type Slot = "top" | "doc" | "icon";
export interface Logo { v: string; mime: string; w: number; h: number; url: string }
interface Item { ws: string; slot: Slot; v: string; mime: string; w: number; h: number; b64?: string }

const KEY = "whub_brand";
let logos = new Map<string, Logo & { b64: string }>();
const listeners = new Set<() => void>();
let loaded = false;

function readCache(): void {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Item & { b64: string }>;
    logos = new Map(Object.entries(raw).filter(([, x]) => x && x.b64 && /^image\/(png|webp)$/.test(x.mime))
      .map(([k, x]) => [k, { v: x.v, mime: x.mime, w: x.w, h: x.h, b64: x.b64, url: `data:${x.mime};base64,${x.b64}` }]));
  } catch { logos = new Map(); }
}
function writeCache(): void {
  const o: Record<string, unknown> = {};
  for (const [k, x] of logos) o[k] = { v: x.v, mime: x.mime, w: x.w, h: x.h, b64: x.b64 };
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* 넘치면 기억하지 않음(다음에 다시 받음) */ }
}
readCache();

/** 서버에서 판을 견주고 바뀐 것만 받는다. 실패해도 기억한 것(없으면 글자)으로 그대로 보인다 */
export async function loadBrand(): Promise<void> {
  const have: Record<string, string> = {};
  for (const [k, x] of logos) have[k] = x.v;
  try {
    const r = await api<{ items: Item[] }>("brandGet", { have, ws: "" });
    const next = new Map<string, Logo & { b64: string }>();
    for (const it of r.items) {
      const k = `${it.ws}/${it.slot}`;
      const b64 = it.b64 ?? logos.get(k)?.b64;
      if (!b64 || !/^image\/(png|webp)$/.test(it.mime)) continue;
      next.set(k, { v: it.v, mime: it.mime, w: it.w, h: it.h, b64, url: `data:${it.mime};base64,${b64}` });
    }
    const changed = next.size !== logos.size || [...next].some(([k, x]) => logos.get(k)?.v !== x.v);
    logos = next;
    if (changed) { writeCache(); for (const f of listeners) f(); }
  } catch { /* 로고는 없어도 된다 */ }
  loaded = true;
}
export const brandLoaded = (): boolean => loaded;
export function onBrand(f: () => void): () => void { listeners.add(f); return () => listeners.delete(f); }
export function logo(ws: string, slot: Slot): Logo | null {
  const x = logos.get(`${ws}/${slot}`);
  return x ? { v: x.v, mime: x.mime, w: x.w, h: x.h, url: x.url } : null;
}
/** 로그인 화면처럼 작업공간을 아직 모를 때: 로고가 있는 작업공간들의 그 자리 로고(작업공간 차례대로) */
export function logosOf(slot: Slot): (Logo & { ws: string })[] {
  return [...logos].filter(([k]) => k.endsWith("/" + slot)).map(([k, x]) => ({ ws: k.split("/")[0], v: x.v, mime: x.mime, w: x.w, h: x.h, url: x.url }));
}

const DEFAULT_ICON = document.querySelector<HTMLLinkElement>("link[rel=icon]")?.href ?? "";
/** 브라우저 탭 그림: 그 작업공간의 icon 로고, 없으면 기본(W) */
export function applyIcon(ws: string): void {
  const el = document.querySelector<HTMLLinkElement>("link[rel=icon]");
  if (!el) return;
  const want = logo(ws, "icon")?.url ?? DEFAULT_ICON;
  if (el.href !== want) el.href = want;
}
