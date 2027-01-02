// 실전특강 '바로가기'(옛 사이트 왼쪽 아래의 구글 채팅 · 자료 공유 — 할 일 64번): 왼쪽 목록의 [운영] 묶음 아래 바깥 링크 둘 + 실전특강 설정 › 과정·반 맨 아래의 주소 칸.
//   주소는 작업공간마다 하나(서버 lib/class_links.ts). 저장소에는 적지 않는다. 비면 그 줄이 없고, 둘 다 비면 묶음째 없다. 새 창으로 열고 어디서 왔는지 보내지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { drafts } from "../../shared/ui/drafts";
import { icon } from "../../shared/ui/icons";
import { type App, can } from "../../shell/app";
import { cellSave, heldInv, heldRaw, keptNote, sendingCell } from "./log";
import { hereAt, loadMeta, S } from "./state";

const LINKS = [["chat", "구글 채팅", "list"], ["files", "자료 공유", "grid"]] as const; // 그림은 이 목록의 다른 줄과 겹치지 않게(접으면 그림만 남음)
type Key = typeof LINKS[number][0];
const D = drafts(), MAX = 500; // 서버 LINK_MAX
/** 서버 goodLink 와 같은 규칙: https 로 시작하고 빈칸이 없음 */
const good = (v: string): boolean => /^https:\/\/[^\s]+$/i.test(v);

/** 왼쪽 목록 아래 묶음(주소가 있는 것만) */
export function outLinks(): TemplateResult | undefined {
  const L = S.meta?.links, xs = LINKS.filter(([k]) => good(L?.[k] ?? ""));
  if (!xs.length) return undefined;
  return html`<div class="sgrp" role="group" aria-labelledby="snav-out" data-testid="out-links"><div class="grp" id="snav-out">바로가기</div>${xs.map(([k, l, i]) =>
    html`<a class="item nav" href=${L![k]} target="_blank" rel="noopener noreferrer" title=${`${l} — 새 창으로 열립니다`} aria-label=${`${l}(새 창)`}>${icon(i)}<span class="tx">${l}</span></a>`)}</div>`;
}

/** before = 쓰기 시작할 때 보이던 주소: 쓰는 사이 새로 받아 다른 분의 주소가 실려 왔어도 묻고 덮는다 */
function save(app: App, k: Key, label: string, before: string, raw: string): void {
  const key = `link:${app.ws}:${k}`, value = raw.trim(), at = hereAt(), set = (v: unknown) => { if (S.meta?.links) S.meta.links[k] = String(v ?? ""); };
  D.sending(key);
  void cellSave({ app, at, screen: "setup", key, label: `${label} 주소`, raw: value, before,
    put: async (from) => {
      const r = await api<{ conflict?: boolean; value: string }>("classLinkSave", { link: k, value, from: String(from ?? "") });
      if (r.conflict) return { conflict: r.value };
      set(r.value);
      return { value: r.value };
    },
    show: (v) => String(v ?? "") || "(빈칸)", set, ok: () => D.saved(key, raw), drop: () => D.drop(key, raw), keep: true,
    check: (v) => ([...String(v ?? "")].length > MAX ? `주소는 ${MAX}자까지입니다.` : !v || good(String(v)) ? "" : "https:// 로 시작하는 주소만 넣을 수 있습니다."), again: () => void loadMeta(app) });
}

/** 실전특강 설정 › 과정·반 맨 아래 카드. 옛 서버(주소를 안 보냄)면 없음 */
export function linksCard(app: App): TemplateResult | typeof nothing {
  const L = S.meta?.links, edit = can(app, "class", "admin");
  if (!L) return nothing;
  return html`<section class="card" data-testid="links-card"><div class="ch"><h3>바로가기 주소</h3><span class="note">왼쪽 목록 아래에 새 창으로 여는 줄이 생깁니다 · 모든 과정에 같이 쓰임</span></div><div class="cb"><div class="form">
    ${LINKS.map(([k, l]) => { const key = `link:${app.ws}:${k}`, saved = L[k]; return html`<label class="fld full ${sendingCell(key) ? "saving" : ""}"><span>${l}</span>
      <input type="url" data-max=${MAX} placeholder="https://" autocomplete="off" aria-label=${`${l} 주소`} aria-invalid=${heldInv(key)} ?readonly=${!edit} .value=${live(D.value(key, heldRaw(key) ?? saved))}
        @input=${D.input(key)} @blur=${D.blur(key, saved)} @change=${(e: Event) => save(app, k, l, D.from(key) ?? saved, (e.target as HTMLInputElement).value)}>${keptNote(key)}</label>`; })}
    </div><p class="note">주소를 비우면 그 줄이 왼쪽 목록에서 없어집니다.</p></div></section>`;
}
