// 입시 › 설정 › 학교별 자소서 문항 › [여러 과학고 한 번에 고치기]: 목록에 보이는 학교(적용 학년도로 거른 것)를 한 창에 펼쳐 고치고, 한 번 눌러 바뀐 학교를 모두 저장한다.
//   옛 과학고 사이트 설정(script.js 3225~3268)이 그랬다 — 학교마다 창을 열고 닫던 것을 되살림(52번 4-8 S-10). 서버 admEssaySchoolsSave: 하나라도 안 되면 아무것도 저장하지 않는다.
//   그사이 다른 분이 고친 학교는 덮지 않는다: 그 학교 칸에 알리고, [지금 내용으로 바꾸기]를 누르면 그 학교만 새로 받은 내용이 된다(다른 학교에 고친 것은 그대로).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { type LostKeys, lostKeys, sendKeys } from "../../shared/core/resend";
import type { DialogHandle } from "../../shared/ui/dialog";
import { refused, type SaveSt } from "../../shared/ui/save_state";
import { ask, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { bodyOf, type Edit, editOf, formOf, goneOf, limitHit, type Resp, type School } from "./sciset_form";

/** 학교 한 곳: base = 연 때(또는 새로 받은 때)의 값, sent = 보냈지만 답을 못 받은 값들(서버에는 들어갔을 수 있음) */
interface One { name: string; e: Edit; base: string; keys: LostKeys; sent: string[]; open: boolean }
/** 설정 화면이 넘기는 것: 지금 목록 · 목록 다시 받기 · 화면 머리의 저장 표시 · 저장하고 받은 판 번호 적어 두기 */
interface Host { now: () => Resp | null; load: () => Promise<void>; set: (st: SaveSt, msg?: string) => void; saved: (L: { id: number; ver: number }[]) => void }

const sig = (e: Edit) => JSON.stringify(bodyOf(e));
const titleOf = (s: School) => `${s.school_name} ${s.school_year ? `${s.school_year}학년도` : "기본"}`;
const oneOf = (s: School, open = false): One => { const e = editOf(s); return { name: titleOf(s), e, base: sig(e), keys: lostKeys(sendKeys()), sent: [], open }; };
/** 저장할 것: 연 때와 다르거나, 답을 못 받은 것(되돌려 놓았어도 서버에는 앞 값이 들어갔을 수 있음) */
const changed = (o: One) => sig(o.e) !== o.base || o.sent.length > 0;

export function openAll(app: App, list: School[], kind: string, host: Host): void {
  const all = list.map((s) => oneOf(s, list.length === 1));
  let busy = false, msg = "", h: DialogHandle | null = null;
  const rd = () => { h?.redraw(); app.redraw(); };
  /** 그사이 다른 분이 고친(또는 삭제한) 학교인가 — 내가 보내고 답을 못 받은 값 그대로면 내 저장이다 */
  const clash = (o: One): "" | "changed" | "gone" => {
    const now = host.now()?.schools.find((s) => s.id === o.e.id);
    return !now ? "gone" : now.ver !== o.e.ver && !o.sent.includes(sig(editOf(now))) ? "changed" : "";
  };
  const renew = (o: One) => {
    const now = host.now()?.schools.find((s) => s.id === o.e.id), i = all.indexOf(o);
    if (now) all[i] = oneOf(now, true); else all.splice(i, 1);
    msg = ""; rd();
  };
  const block = (o: One): TemplateResult => {
    const c = clash(o);
    return html`<details class="card" data-school=${o.name} .open=${o.open} @toggle=${(ev: Event) => { o.open = (ev.target as HTMLDetailsElement).open; }}>
      <summary class="ch"><b>${o.name}</b><span class="note">문항 ${o.e.qs.length}개</span>${changed(o) ? html`<span class="chip">고침</span>` : nothing}</summary>
      <div class="cb" style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px">
        ${c ? html`<div class="callout al-in" role="status" data-testid="all-clash">${c === "gone" ? "그사이 다른 분이 이 학교의 문항 설정을 삭제했습니다." : "그사이 다른 분이 이 학교를 고쳤습니다. 이대로는 저장되지 않습니다."}
          <button class="btn sm" ?disabled=${busy} @click=${() => renew(o)}>${c === "gone" ? "이 창에서 빼기" : "지금 내용으로 바꾸기(내가 고친 것은 버림)"}</button></div>` : nothing}
        ${formOf(o.e, kind, rd, o.name, rd)}</div></details>`;
  };
  const save = async () => {
    const go = all.filter(changed);
    if (!go.length || busy) return;
    const gone = go.flatMap((o) => { const g = goneOf(o.e); return g.length ? [`· ${o.name}: ${g.join(", ")}`] : []; });
    if (gone.length && !await ask("문항 이름 확인", `문항 이름이 바뀌거나 빠진 문항이 있습니다.\n${gone.join("\n")}\n학생이 이미 쓴 자소서는 바뀌기 전 문항 이름에 남고('설정에서 없어진 문항'으로 보임), 새 문항 이름에는 이어지지 않습니다. 저장할까요?`, "저장")) return;
    const hit = go.flatMap((o) => { const l = limitHit(o.e, host.now()); return l ? [`${o.name}\n${l}`] : []; });
    if (hit.length && !await ask("글자 수 바꾸기", `${hit.join("\n")}\n이미 쓴 글은 그대로이고, 쓴 글자 수 · 넘음 표시 · AI 의견 받기 기준이 새 글자 수로 바뀝니다. 저장할까요?`, "저장")) return;
    busy = true; msg = ""; host.set("saving"); rd();
    const send = go.map((o) => { const b = { id: o.e.id, ver: o.e.ver, ...bodyOf(o.e) }; return { o, b, was: sig(o.e) }; });
    try {
      const r = await api<{ saved: { id: number; ver: number }[] }>("admEssaySchoolsSave", { schools: send.map(({ o, b }) => ({ ...b, ...o.keys.of(b) })) });
      const done = `학교 ${go.length}곳의 자소서 문항을 저장했습니다.`;
      host.saved(r.saved); busy = false; toast(done, "ok"); host.set("saved", done); h?.close();
      await host.load();
    } catch (e) {
      for (const { o, b, was } of send) { o.keys.lost(b, refused(e)); if (!refused(e)) o.sent.push(was); }
      busy = false; msg = errMsg(e); host.set("failed", msg);
      if ([404, 409].includes((e as { status?: number }).status ?? 0)) { await host.load(); for (const o of all) if (clash(o)) o.open = true; }
    }
    rd();
    if (msg) document.querySelector("[data-testid=all-msg]")?.scrollIntoView({ block: "nearest" }); // 아래쪽 학교를 보던 중이어도 알림이 보이게
  };
  h = openDialog(`여러 ${kind} 한 번에 고치기`, () => {
    const n = all.filter(changed).length;
    return html`<div class="db" style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;align-content:start">
      <p class="note" style="margin:0">학교 이름을 누르면 문항이 펼쳐집니다. 여러 곳을 고친 뒤 [바뀐 학교 모두 저장]을 한 번 누르면 모두 저장됩니다. 하나라도 틀린 곳이 있으면 아무것도 저장하지 않고 알려 드립니다.</p>
      ${msg ? html`<div class="callout al-in" role="alert" data-testid="all-msg" style="white-space:pre-line">${msg}</div>` : nothing}
      ${all.map(block)}</div>
      <div class="df"><span class="note" role="status">${n ? `고친 학교 ${n}곳` : "아직 고친 것이 없습니다."}</span><div class="sp"></div><button class="btn" ?disabled=${busy} @click=${() => h?.cancel()}>닫기</button>
        <button class="btn pri" ?disabled=${busy || !n} @click=${save}>바뀐 학교 모두 저장</button></div>`;
  }, { size: "l", dirty: () => all.some(changed), leave: savingLeave(() => busy), lock: () => busy, onClose: () => app.redraw() });
}
