// 관리 › 같은 학생 확인(항목 67): 옮겨 오기 때 같은 사람인지 애매해 남긴 확인 목록을 한 건씩 고른다.
//   탭 = 내신 · 모의고사(주소 ?s=mock). 갈래 = 남은 것 · 고른 것(?d=1). 한 건 = '이 기록'과 후보 학생을 나란히(merge_view.ts).
//   고르기: [같은 사람 — 합치기](후보마다) · [다른 사람 — 따로 두기] · [나중에]. 고르면 다음 건이 바로 열리고, 알림의 [되돌리기]나 '고른 것'에서 되돌린다.
//   추천은 표시만 한다(서버 lib/merge_review.ts judge). 자동으로 합치지 않는다.
import { html, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { href, withQ } from "../../shared/core/route";
import { errMsg, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type App, wsName } from "../../shell/app";
import { head, type Tab } from "../../shell/layout";
import { compareCard, doneTable, type MItem, type MTarget } from "./merge_view";
import "./admin.css";

type Src = "naesin" | "mock";
interface ListResp { items: MItem[]; counts: Record<Src, { open: number; done: number }>; targets: MTarget[] }
const S = { key: "", data: null as ListResp | null, err: "", at: 0, busy: false };

const srcOf = (app: App): Src => (app.route.q.s === "mock" ? "mock" : "naesin");
const doneOf = (app: App): boolean => app.route.q.d === "1";
const keyOf = (app: App) => `${app.ws}|${srcOf(app)}|${doneOf(app) ? 1 : 0}`;
const here = (app: App, q: { s?: Src; d?: boolean }) =>
  withQ(href(app.ws, "admin", "merge"), { s: (q.s ?? srcOf(app)) === "mock" ? "mock" : "", d: (q.d ?? doneOf(app)) ? "1" : "" });

/** 주소(작업공간·탭·갈래)가 바뀌었으면 새로 받는다 */
export const ensureMerge = (app: App): void => { if (S.key !== keyOf(app)) { S.key = keyOf(app); S.data = null; S.err = ""; S.at = 0; void load(app); } };
async function load(app: App): Promise<void> {
  const k = keyOf(app);
  try {
    const r = await api<ListResp>("mergeList", { source: srcOf(app), done: doneOf(app) });
    if (k !== S.key) return;
    S.data = r; S.err = "";
    if (S.at >= r.items.length) S.at = Math.max(0, r.items.length - 1);
  } catch (e) { if (k !== S.key) return; if (S.data) toast(errMsg(e), "bad"); else S.err = errMsg(e); }
  app.redraw();
}

const KO = { same: "합쳤습니다.", separate: "다른 사람으로 두었습니다.", later: "나중에 보도록 뒤로 보냈습니다." } as const;
async function choose(app: App, it: MItem, kind: "same" | "separate" | "later", to?: string): Promise<void> {
  if (S.busy) return;
  S.busy = true; app.redraw();
  try {
    const r = await api<{ kept?: string[] }>("mergeDecide", { id: it.id, kind, to });
    // 모의: 이 기록의 학생에 다른 자료가 남아 그 학생을 명부에 그대로 두었으면 알린다(같은 사람의 자료가 두 학생에 나뉨)
    const kept = r.kept?.length ? ` 이 기록의 학생(${it.own ? it.own.name : it.name})에게 다른 자료(${r.kept.join(", ")})가 남아 그 학생은 명단에 그대로 둡니다.` : "";
    toast(KO[kind] + kept, "ok", kind === "later" ? {} : { keep: true, act: { label: "되돌리기", run: () => void undoIt(app, it.id) } });
  } catch (e) { toast(errMsg(e), "bad"); }
  S.busy = false;
  await load(app);
}
async function undoIt(app: App, id: number): Promise<void> {
  try { await api("mergeUndo", { id }); toast("되돌렸습니다. 다시 고를 수 있습니다.", "ok"); } catch (e) { toast(errMsg(e), "bad"); }
  await load(app);
}

export function mergeMain(app: App): TemplateResult {
  const src = srcOf(app), done = doneOf(app), d = S.data;
  const tabs: Tab[] = (["naesin", "mock"] as const).map((s) => ({
    key: s, label: s === "naesin" ? "내신" : "모의고사", href: here(app, { s, d: false }),
    sub: d ? `남은 것 ${d.counts[s].open}건` : undefined,
  }));
  const hd = head({ title: "같은 학생 확인", chips: html`<span class="chip">${wsName(app)} 것만 보입니다</span>`, tabs, tab: src });
  if (!d) {
    return html`${hd}${S.err ? html`<div class="content">${failHere(S.err, () => { S.key = ""; S.err = ""; app.redraw(); })}</div>` : html`<div class="loading">불러오는 중…</div>`}`;
  }
  const c = d.counts[src];
  const seg = html`<div class="seg mq-seg" role="group" aria-label="보기">
    <button type="button" class=${done ? "" : "on"} aria-pressed=${!done} @click=${() => { location.hash = here(app, { d: false }); }}>남은 것 ${c.open}건</button>
    <button type="button" class=${done ? "on" : ""} aria-pressed=${done} @click=${() => { location.hash = here(app, { d: true }); }}>고른 것 ${c.done}건</button></div>`;
  if (done) return html`${hd}<div class="content mq">${seg}${doneTable(d.items, d.targets, (id) => void undoIt(app, id))}</div>`;
  if (!d.items.length) {
    return html`${hd}<div class="content mq">${seg}<div class="card mq-empty"><div class="cb">
      <p><b>남은 확인이 없습니다.</b></p><p class="note">고른 것을 되돌리려면 [고른 것 ${c.done}건]을 누르세요.</p></div></div></div>`;
  }
  const at = Math.min(S.at, d.items.length - 1), it = d.items[at];
  const step = (n: number) => { S.at = Math.max(0, Math.min(d.items.length - 1, at + n)); app.redraw(); };
  return html`${hd}<div class="content mq">${seg}
    ${compareCard(it, {
      pos: `${at + 1} / ${d.items.length}`, busy: S.busy,
      prev: at > 0 ? () => step(-1) : null, next: at < d.items.length - 1 ? () => step(1) : null,
      same: (to) => void choose(app, it, "same", to), separate: () => void choose(app, it, "separate"), later: () => void choose(app, it, "later"),
    })}</div>`;
}
