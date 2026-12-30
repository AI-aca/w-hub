// 관리 › 관리 설정(왼쪽 아래 칸): 지금은 '로고' 묶음 하나(docs/화면_기준.md 4-9).
//   작업공간마다 자리 셋 — top(위 띠, 작게 · 옆에 W-HUB 글자) · doc(밝은 바탕 큰 로고: 로그인·출력물 머리·사용 안내) · icon(브라우저 탭).
//   자리마다 그 자리 바탕에서 미리 보기 + [올리기] · [삭제]. 이 메뉴는 원장 계정만 보이고, 서버(brandSave·brandClear)도 원장만 받는다.
//   받는 파일: PNG·WebP 만(SVG·JPEG 등은 거절). 보내기 전에 이 브라우저에서 긴 변을 줄인다(top 400 · doc 1200 · icon 192) —
//   서버가 머리 바이트·크기(400KB)를 다시 본다. 로고 파일은 저장소에 두지 않는다(DB 에만).
//   센터별 출력물 로고(0029, 총괄 결정 2): 큰 로고 아래 센터마다 올리기·삭제·미리 보기. 없으면 큰 로고(공통)를 쓴다 — 진단 결과표·성적표 머리(brand.ts paperLogo).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { loadBrand, logo, paperLogo, pastCenters, type Slot } from "../../shared/core/brand";
import { filePick } from "../../shared/ui/file_pick";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { type App, centersOf } from "../../shell/app";
import { head, topLogo } from "../../shell/layout";
import { aiModelsCard } from "./ai_models";

const MAX_BYTES = 400 * 1024;
export const SLOT_INFO: Record<Slot, { label: string; where: string; edge: number }> = {
  top: { label: "화면 맨 위", where: "왼쪽 위 구석(작게, 옆에 W-HUB 글자)", edge: 400 },
  doc: { label: "로그인 · 인쇄물", where: "밝은 바탕: 로그인 화면 · 출력물 머리 · 사용 안내 창 머리", edge: 1200 },
  icon: { label: "브라우저 탭", where: "브라우저 탭의 작은 그림(정사각형이 좋습니다)", edge: 192 },
  banner: { label: "성적표 배너", where: "온라인 진단 성적표 인쇄 쪽마다 오른쪽 아래(가로로 긴 그림, 없으면 붙이지 않음)", edge: 1200 },
};
const SLOTS: Slot[] = ["top", "doc", "icon", "banner"];
const busy = new Set<string>();

/** 파일 머리 바이트로 종류 확인(이름·브라우저가 준 종류만 믿지 않음). PNG·WebP 가 아니면 null */
async function kindOf(f: File): Promise<"image/png" | "image/webp" | null> {
  const b = new Uint8Array(await f.slice(0, 16).arrayBuffer());
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((x, i) => b[i] === x);
  if (png) return "image/png";
  const t = (i: number, n: number) => String.fromCharCode(...b.slice(i, i + n));
  return t(0, 4) === "RIFF" && t(8, 4) === "WEBP" ? "image/webp" : null;
}
const toB64 = (blob: Blob): Promise<string> => new Promise((ok, bad) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ""));
  r.onerror = () => bad(r.error);
  r.readAsDataURL(blob);
});

/** 긴 변을 자리 크기로 줄여(크면) 같은 종류로 다시 만든다. 줄일 필요가 없고 원본이 더 작으면 원본 그대로 */
export async function shrink(f: File, edge: number): Promise<{ b64: string; bytes: number; w: number; h: number }> {
  const kind = await kindOf(f);
  if (!kind) throw new Error("로고는 PNG·WebP 그림만 올릴 수 있습니다(SVG·JPEG 등은 받지 않음).");
  const bmp = await createImageBitmap(f).catch(() => null);
  if (!bmp) throw new Error("그림을 읽지 못했습니다. 다른 파일로 올려 주세요.");
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const made = await new Promise<Blob | null>((ok) => c.toBlob(ok, kind, 0.92));
  const out = k === 1 && (!made || f.size <= made.size) ? f : made;
  if (!out) throw new Error("그림을 줄이지 못했습니다. 다른 파일로 올려 주세요.");
  if (out.size > MAX_BYTES) throw new Error(`줄인 뒤에도 ${Math.ceil(out.size / 1024)}KB 입니다. ${MAX_BYTES / 1024}KB 까지 올릴 수 있습니다.`);
  return { b64: await toB64(out), bytes: out.size, w, h };
}

/** 알림 글의 이름: '위 띠 로고' · '성적표 배너'(배너는 로고가 아님) */
const what = (slot: Slot) => (slot === "banner" ? SLOT_INFO[slot].label : `${SLOT_INFO[slot].label} 로고`);
async function upload(app: App, ws: string, slot: Slot, files: File[], center?: { id: number; name: string }): Promise<void> {
  const key = `${ws}/${slot}${center ? `/${center.id}` : ""}`;
  if (busy.has(key)) return;
  busy.add(key); app.redraw();
  try {
    const r = await shrink(files[0], SLOT_INFO[slot].edge);
    await api("brandSave", { ws, slot, data: r.b64, ...(center ? { center: center.id } : {}) });
    await loadBrand();
    // 세로가 가로의 2배를 넘으면 머리(높이 고정) 안에서 아주 좁게 보인다 — 올린 것은 두고 알리기만(가로로 긴 그림 권함)
    const tall = slot !== "icon" && r.h > r.w * 2 ? " 세로로 긴 그림이라 화면 맨 위·인쇄물 머리에서는 아주 좁게 보입니다. 가로로 긴 그림을 권합니다." : "";
    toast(`${center ? `${center.name} ` : ""}${what(slot)}를 올렸습니다(${r.w}×${r.h}, ${Math.ceil(r.bytes / 1024)}KB).${tall}`, "ok");
  } catch (e) { toast(e instanceof Error && !("code" in e) ? e.message : errMsg(e), "bad"); }
  busy.delete(key); app.redraw();
}
async function clear(app: App, ws: string, wsLabel: string, slot: Slot, center?: { id: number; name: string }): Promise<void> {
  const after = center ? "삭제하면 위의 로그인 · 인쇄물 로고(없으면 글자 표시)를 씁니다." : slot === "banner" ? "삭제하면 성적표에 배너를 붙이지 않습니다." : ws === "weiz" && slot === "top" ? "삭제하면 기본 그림(원 + W)으로 돌아갑니다." : "삭제하면 글자 표시(W · W-HUB)로 돌아갑니다.";
  const key = `${ws}/${slot}${center ? `/${center.id}` : ""}`;
  // 올리기·삭제 응답을 기다리는 동안 다시 누른 삭제는 묻지도 보내지도 않는다(UX 3차 점검 1)
  if (busy.has(key)) return;
  if (!(await ask("로고 삭제", `${wsLabel}${center ? ` ${center.name}` : ""}의 ${what(slot)}를 삭제할까요? ${after}`, "삭제")) || busy.has(key)) return;
  busy.add(key); app.redraw();
  try {
    await api("brandClear", { ws, slot, ...(center ? { center: center.id } : {}) });
    await loadBrand();
    toast(`${center ? `${center.name} ` : ""}${what(slot)}를 삭제했습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { busy.delete(key); app.redraw(); }
}

/** 그 자리 바탕에서 미리 보기: 위 띠(남색 띠 + W-HUB 글자) · 큰 로고(밝은 바탕) · 탭 그림(32px·16px) · 성적표 배너(밝은 바탕 오른쪽, 없으면 '없음') */
function preview(ws: string, slot: Slot): TemplateResult {
  const l = logo(ws, slot);
  const mark = (cls: string) => (l ? html`<img class=${cls} src=${l.url} alt="">` : html`<i class="brand-txt">W</i>`);
  if (slot === "top") return html`<div class="bpv bpv-top">${!l && ws === "weiz" ? topLogo(ws) : mark("brand-top")}<b>W-HUB</b></div>`;
  if (slot === "banner") return html`<div class="bpv bpv-doc bpv-banner">${l ? html`<img class="brand-doc" src=${l.url} alt="">` : html`<span class="note">없음</span>`}</div>`;
  if (slot === "doc") return html`<div class="bpv bpv-doc">${l ? mark("brand-doc") : html`<span class="brand-txt-doc"><i class="brand-txt">W</i><b>W-HUB</b></span>`}</div>`;
  return html`<div class="bpv bpv-icon">${l ? html`<img class="bpv-i32" src=${l.url} alt=""><img class="bpv-i16" src=${l.url} alt="">` : html`<i class="brand-txt">W</i>`}</div>`;
}

/** 센터별 출력물 로고: 센터마다 미리 보기(센터 로고, 없으면 지금 쓰이는 공통 로고·글자) + 올리기 · 삭제.
 *  지난 센터(운영 중이 아님 — brandGet 이 원장에게 준 목록)는 접힌 묶음에 같은 칸으로(옛 결과표처럼 지난 센터 학생에게도 센터 로고, #181 검수 5) */
function centerLogos(app: App, ws: string, wsLabel: string): TemplateResult {
  const cs = centersOf(app, ws), old = pastCenters(ws);
  if (!cs.length && !old.length) return html``;
  return html`<div class="brand-centers" role="group" aria-label=${`${wsLabel} 센터별 출력물 로고`}>
    <h5>센터별 출력물 로고 <span class="note">없으면 위의 로그인 · 인쇄물 로고를 씁니다 · 진단 결과표·성적표 머리</span></h5>
    <div class="brand-grid">${cs.map((c) => centerCard(app, ws, wsLabel, c))}</div>
    ${old.length ? html`<details class="brand-past"><summary class="note">지난 센터 ${old.length}곳</summary>
      <div class="brand-grid">${old.map((c) => centerCard(app, ws, wsLabel, c))}</div></details>` : nothing}</div>`;
}
function centerCard(app: App, ws: string, wsLabel: string, c: { id: number; name: string }): TemplateResult {
      const own = logo(ws, "doc", c.id), used = paperLogo(ws, c.id), b = busy.has(`${ws}/doc/${c.id}`), who = { id: c.id, name: c.name };
      return html`<div class="brand-cslot" data-center=${c.id} role="group" aria-label=${`${wsLabel} ${c.name} 출력물 로고`}>
        <div class="brand-slot-h"><b>${c.name}</b>${own ? html`<span class="chip ok">올림</span>` : html`<span class="chip">${used ? "공통 로고 씀" : "글자 표시"}</span>`}</div>
        <div class="bpv bpv-doc">${used ? html`<img class=${own ? "brand-doc" : "brand-doc brand-inherit"} src=${used.url} alt="">`
          : html`<span class="brand-txt-doc"><i class="brand-txt">W</i><b>W-HUB</b></span>`}</div>
        <div class="brand-act">${filePick({ label: b ? "올리는 중…" : "올리기", name: `${wsLabel} ${c.name} 출력물 로고 파일`, accept: "image/png,image/webp", disabled: b,
          onFiles: (fs) => upload(app, ws, "doc", fs, who) })}
          <button class="btn bad" ?disabled=${!own || b} @click=${() => void clear(app, ws, wsLabel, "doc", who)}>삭제</button></div>
      </div>`;
}

export function settingsMain(app: App): TemplateResult {
  const wss = app.me.workspaces;
  return html`${head({ title: "관리 설정" })}
  <div class="content">
    <div class="card" aria-label="로고"><div class="ch"><h3>로고</h3><span class="note">작업공간마다 자리 넷 · PNG·WebP · ${MAX_BYTES / 1024}KB 까지(올릴 때 크기를 줄여 보냄)</span></div>
      <div class="cb">${wss.map((w) => html`<div class="brand-ws" data-ws=${w.id}><h4>${w.name}</h4><div class="brand-grid">
        ${SLOTS.map((slot) => {
          const key = `${w.id}/${slot}`, on = !!logo(w.id, slot), b = busy.has(key), info = SLOT_INFO[slot];
          return html`<div class="brand-slot" data-slot=${slot} role="group" aria-label=${`${w.name} ${info.label} 로고`}>
            <div class="brand-slot-h"><b>${info.label}</b>${on ? html`<span class="chip ok">올림</span>` : html`<span class="chip">${slot === "banner" ? "없음" : w.id === "weiz" && slot === "top" ? "기본 그림" : "글자 표시"}</span>`}</div>
            ${preview(w.id, slot)}
            <p class="note">${info.where} · 긴 변 ${info.edge}px 로 줄임</p>
            <div class="brand-act">${filePick({ label: b ? "올리는 중…" : "올리기", name: `${w.name} ${info.label} 로고 파일`, accept: "image/png,image/webp", disabled: b,
              onFiles: (fs) => upload(app, w.id, slot, fs) })}
              <button class="btn bad" ?disabled=${!on || b} @click=${() => void clear(app, w.id, w.name, slot)}>삭제</button></div>
          </div>`;
        })}</div>${centerLogos(app, w.id, w.name)}</div>`)}
      ${wss.length ? nothing : html`<div class="empty">작업공간이 없습니다.</div>`}</div></div>
    ${aiModelsCard(app)}
  </div>`;
}
