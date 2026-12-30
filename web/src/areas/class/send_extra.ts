// 리포트 발송 기록 표의 자동 안내 문구(틀 채우기, 0050) · 학부모 연락처 칸(원장님 12-28). 연락처는 [학생] 메뉴의 것을 읽어 보이기만 한다(여기에 따로 저장하지 않음).
//   권한은 [학생] 메뉴와 같은 규칙: 학생 영역 열람이 없으면 칸이 안 보이고(부르지도 않음), 담당 센터 밖 학생은 서버(studentPhones)가 주지 않는다.
import { html, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type App, can } from "../../shell/app";

type Kid = { student_id: string };
/** src · roster = 어느 발송 기록 · 명단으로 받았나(둘 가운데 하나가 새로 오면 연락처도 새로 받는다) */
const P = { src: null as unknown, roster: null as Kid[] | null, map: null as Map<string, string> | null, err: "" };

/** 자동 안내 문구: 틀의 자리를 이 학생 것으로 채운다(자리 이름은 서버 lib/send_guide.ts GUIDE_SLOTS 와 같게). 값이 없는 자리는 비우고 남은 빈칸을 줄인다 */
export type GuideFill = Record<"이름" | "반" | "리포트" | "범위", string>;
export const fillGuide = (tpl: string, v: GuideFill): string =>
  tpl.replace(/\{(이름|반|리포트|범위)\}/g, (_, k: keyof GuideFill) => v[k]).split("\n").map((l) => l.replace(/ {2,}/g, " ").trim()).join("\n");

/** 보내기 전 확인: 틀에 없는 자리({학교} 같은 것)가 있으면 까닭 글(서버 guideSlots 와 같은 판정) */
export function guideBad(tpl: string): string {
  const ok = ["이름", "반", "리포트", "범위"], bad = [...new Set([...tpl.matchAll(/\{([^{}\n]*)\}/g)].filter((m) => !ok.includes(m[1])).map((m) => m[0]))];
  return bad.length ? `${bad.join(" · ")} 자리는 없습니다. 넣을 수 있는 자리는 ${ok.map((x) => `{${x}}`).join(" · ")} 입니다.` : "";
}

export const phoneOk = (app: App): boolean => can(app, "students", "viewer");

export function loadPhones(app: App, src: unknown, roster: Kid[]): void {
  if (P.src === src && P.roster === roster) return;
  Object.assign(P, { src, roster, map: null, err: "" });
  const mine = () => P.src === src && P.roster === roster;
  void api<{ rows: { id: string; parent_phone: string }[] }>("studentPhones", { ids: roster.map((r) => r.student_id) })
    .then((r) => { if (mine()) P.map = new Map(r.rows.map((x) => [x.id, x.parent_phone])); }, (e) => { if (mine()) P.err = errMsg(e); })
    .finally(() => app.redraw());
}

/** 연락처를 받지 못했을 때의 알림([다시 시도]) */
export const phoneErr = (app: App): TemplateResult | null => (P.err ? failHere(P.err, () => { P.src = null; app.redraw(); }) : null);

export function copyBtn(text: () => string, label: string, okMsg: string, name: string): TemplateResult {
  return html`<button class="btn sm" type="button" aria-label=${label} ?disabled=${!text().trim()} @click=${async () => {
    try { await navigator.clipboard.writeText(text()); toast(okMsg, "ok"); } catch { toast("복사하지 못했습니다. 브라우저 권한을 확인하세요.", "bad"); }
  }}>${name}</button>`;
}

export function phoneCell(r: Kid & { name: string }): TemplateResult {
  if (P.err) return html`<td>-</td>`;
  if (!P.map) return html`<td><span class="note">…</span></td>`;
  const v = P.map.get(r.student_id);
  if (v === undefined) return html`<td><span class="note">담당 센터 아님</span></td>`;
  return v ? html`<td><span class="snd-tel">${v}${copyBtn(() => v, `${r.name} 학부모 연락처 번호 복사`, "연락처를 복사했습니다.", "번호 복사")}</span></td>` : html`<td>-</td>`;
}
