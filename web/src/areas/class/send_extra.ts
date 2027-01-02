// 리포트 발송 기록 표의 자동 안내 문구(틀 채우기, 0050) · 학부모 연락처 칸(원장님 12-28). 연락처는 [학생] 메뉴의 것을 읽어 보이기만 한다(여기에 따로 저장하지 않음).
//   권한은 [학생] 메뉴와 같은 규칙: 학생 영역 열람이 없으면 칸이 안 보이고(부르지도 않음), 담당 센터 밖 학생은 서버(studentPhones)가 주지 않는다.
import { html, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type App, can } from "../../shell/app";
import { copyLate } from "./copy_late";
import { classText } from "./state";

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

/** 복사할 글. fresh = 화면에 보이던 것과 다름(그사이 바뀜), warn = 복사는 했지만 확인할 것 · why = 복사하지 않은 까닭 */
type Got = { text: string; fresh?: boolean; warn?: string } | { why: string };
let pressed = 0;
/** 보낼 번호 · 글은 누를 때 새로 받은 것으로 복사한다: 화면을 연 사이 다른 분이 고친 연락처 · 이름이 옛것으로 나가던 것(틀395). 받지 못하면 복사하지 않고 알린다.
 *  받는 사이 다른 [복사]를 누르면 나중에 누른 것만 복사하고 앞 것은 알리지 않고 버린다(149번: 나중 누름을 버려, 다음 학생의 것을 눌렀는데 앞 학생의 글이 복사돼 있었다). who = 알림에 적는 학생 이름 */
async function copyNow(get: () => Promise<Got>, who: string, what: string): Promise<void> {
  const my = ++pressed, at = location.hash, say = (text: string, kind: "ok" | "warn" | "bad", away = false) => { if (my === pressed) toast(text, kind, away ? { away } : undefined); };
  let done = { text: "", kind: "ok" as "ok" | "warn" };
  try {
    const ok = await copyLate(async () => {
      const g = await get();
      if (my !== pressed) return null;
      if (location.hash !== at) { say("기다리는 사이 다른 화면으로 옮겨 복사하지 않았습니다. 다시 눌러 주세요.", "bad", true); return null; }
      if ("why" in g) { say(`${who} 학생: ${g.why} 복사하지 않았습니다.`, "bad"); return null; }
      done = g.warn ? { text: `${who} 학생: ${g.warn}`, kind: "warn" } : { text: `${who} 학생의 ${g.fresh ? "그사이 바뀐 " : ""}${what}를 복사했습니다.`, kind: "ok" };
      return g.text;
    });
    if (ok !== null) say(ok ? done.text : "복사하지 못했습니다. 브라우저 권한을 확인하세요.", ok ? done.kind : "bad");
  } catch (e) { say(`${who} 학생: 새 값을 받지 못해 복사하지 않았습니다. 다시 눌러 주세요. ${errMsg(e)}`, "bad"); }
}
const copyBtn = (get: () => Promise<Got>, who: string, what: "안내 문구" | "연락처", label: string, name: string, off = false): TemplateResult =>
  html`<button class="btn sm" type="button" aria-label=${label} ?disabled=${off} @click=${() => copyNow(get, who, what)}>${name}</button>`;

/** [글 복사]가 누를 때 새로 받는 것(report.ts freshSend). own = 고쳐 둔 글(없으면 null). 리포트에서 빠진 학생이면 null */
export interface FreshSend { plain: string; sci_class_id?: number | null; own: string | null; guide: { tpl: string } & Pick<GuideFill, "리포트" | "범위"> }
/** 안내 문구 [글 복사]. shown = 칸에 보이는 글, mine = 그 글이 치던 글 · 보내는 중인 글인지(그러면 보이는 대로), auto = 화면의 처음 글 */
export function guideCopy(r: Kid & { name: string; plain: string; class_id: number | null }, shown: () => string, mine: () => boolean, auto: string, fresh: (sid: string) => Promise<FreshSend | null>): TemplateResult {
  return copyBtn(async () => {
    const s = shown(), typed = mine(), f = await fresh(r.student_id); // 누른 때의 글 — 받는 사이 저장이 끝나도 그대로
    if (!f) return { why: "이 학생이 그사이 이 리포트에서 빠졌습니다." };
    const first = fillGuide(f.guide.tpl, { ...f.guide, 이름: f.plain, 반: classText({ class_id: r.class_id, sci_class_id: f.sci_class_id }) }), text = typed ? (s === auto ? first : s) : f.own ?? first;
    if (!text.trim()) return { why: "안내 문구가 그사이 빈 글이 됐습니다." };
    return { text, fresh: text !== s, warn: f.plain !== r.plain && text !== first && text.includes(r.plain) ? `복사했습니다. 학생 이름이 ${f.plain}(으)로 바뀌었는데, 고쳐 쓴 글에 앞 이름이 남아 있습니다. 보내기 전에 확인해 주세요.` : "" };
  }, r.name, "안내 문구", `${r.name} 안내 문구 글 복사`, "글 복사", !shown().trim());
}

/** [번호 복사]: 그 학생의 지금 연락처. 화면의 것과 다르면 칸도 바꾼다 */
async function phoneNow(app: App, sid: string, was: string): Promise<Got> {
  const v = (await api<{ rows: { id: string; parent_phone: string }[] }>("studentPhones", { ids: [sid] })).rows.find((x) => x.id === sid)?.parent_phone;
  if (v === was) return { text: v };
  if (v === undefined) P.map?.delete(sid); else P.map?.set(sid, v);
  app.redraw();
  return v ? { text: v, fresh: true } : { why: v === "" ? "학부모 연락처가 그사이 지워졌습니다." : "이제 담당 센터가 아닌 학생이라 연락처를 볼 수 없습니다." };
}

export function phoneCell(app: App, r: Kid & { name: string }): TemplateResult {
  if (P.err) return html`<td>-</td>`;
  if (!P.map) return html`<td><span class="note">…</span></td>`;
  const v = P.map.get(r.student_id);
  if (v === undefined) return html`<td><span class="note">담당 센터 아님</span></td>`;
  return v ? html`<td><span class="snd-tel">${v}${copyBtn(() => phoneNow(app, r.student_id, v), r.name, "연락처", `${r.name} 학부모 연락처 번호 복사`, "번호 복사")}</span></td>` : html`<td>-</td>`;
}
