// 관리 › 같은 학생 확인(항목 67): 옮겨 오기 때 같은 사람인지 애매해 남긴 확인 목록을 한 건씩 고른다.
//   탭 = 내신 · 모의고사(주소 ?s=mock). 갈래 = 남은 것 · 고른 것(?d=1). 고른 건 = ?i=<번호>(없으면 첫 건).
//   왼쪽 = 건 목록, 오른쪽 = 그 건(merge_view.ts). 넓은 폭은 둘을 나란히, 767px 아래는 목록 → 한 건(?i 가 있으면 한 건만, [목록으로]).
//   고르면 바로 다음 건으로 넘어가고, 방금 한 것은 오른쪽 맨 위 한 자리(방금 한 것 + [되돌리기])에 남는다. 이 화면은 떠다니는 알림을 쓰지 않는다
//   (알림 글도 그 자리 한 곳, 화면을 바꾸면 사라짐). 되돌리기가 막히면 그 건의 [되돌리기] 자리에 까닭과 먼저 되돌릴 건으로 가는 단추.
//   추천은 표시만 한다(서버 lib/merge_review.ts judge). 자동으로 합치지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { href, withQ } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import { failHere, quietly } from "../../shared/ui/net";
import { type App, wsName } from "../../shell/app";
import { head, type Tab } from "../../shell/layout";
import { compareCard, doneCard, doneRow, type MBlock, type MItem, type MTarget, nm, openRow, sideList } from "./merge_view";
import "./admin.css";

type Src = "naesin" | "mock";
interface ListResp { items: MItem[]; counts: Record<Src, { open: number; done: number }>; targets: MTarget[] }
const SRC_KO: Record<Src, string> = { naesin: "내신", mock: "모의고사" };
const S = {
  key: "", ws: "", data: null as ListResp | null, err: "", busy: false,
  /** 방금 한 것(되돌리기 자리) */ last: null as { id: number; src: Src; text: string } | null,
  /** 한 줄 알림(화면을 바꾸면 지움) */ msg: null as { kind: "ok" | "bad"; text: string } | null,
  /** 되돌리기가 막힌 건(번호 → 까닭). 아는 동안은 그 건의 [되돌리기] 자리에 까닭을 보인다. 다른 되돌리기가 되면 비움 */
  blocked: new Map<number, MBlock>(),
  /** 방금 누른 일이 주소를 바꿀 때는 그 알림·막힘 안내를 남긴다 */ keep: false,
  /** 지금 보는 건(주소 ?i) — 바뀌면 알림을 지운다 */ pick: "",
};

const srcOf = (app: App): Src => (app.route.q.s === "mock" ? "mock" : "naesin");
const doneOf = (app: App): boolean => app.route.q.d === "1";
const pickOf = (app: App): number => Number(app.route.q.i) || 0;
const keyOf = (app: App) => `${app.ws}|${srcOf(app)}|${doneOf(app) ? 1 : 0}`;
const here = (app: App, q: { s?: Src; d?: boolean; i?: number }) =>
  withQ(href(app.ws, "admin", "merge"), { s: (q.s ?? srcOf(app)) === "mock" ? "mock" : "", d: (q.d ?? doneOf(app)) ? "1" : "", i: q.i ? String(q.i) : "" });
const go = (to: string) => { location.hash = to.replace(/^#/, ""); };
/** 누른 일 뒤 새로 받으며 옮김(알림은 남김) */
const reload = (app: App, to: string) => {
  S.key = ""; S.keep = true;
  const was = location.hash;
  go(to);
  if (location.hash === was) app.redraw(); // 주소가 같으면 hashchange 가 없어 직접 다시 그림(주소가 바뀌면 라우터가 그림)
};

/** 주소(작업공간·탭·갈래)가 바뀌었으면 새로 받는다. 알림·막힘 안내는 화면을 바꾸면 지운다 */
export const ensureMerge = (app: App): void => {
  if (S.ws !== app.ws) { S.ws = app.ws; S.last = null; S.blocked.clear(); }
  const pick = `${keyOf(app)}|${pickOf(app)}`;
  if (S.pick !== pick && !S.keep) S.msg = null;
  S.pick = pick;
  if (S.key !== keyOf(app)) { S.key = keyOf(app); S.data = null; S.err = ""; S.keep = false; void load(app); }
};
async function load(app: App): Promise<void> {
  const k = keyOf(app);
  try {
    const r = await api<ListResp>("mergeList", { source: srcOf(app), done: doneOf(app) });
    if (k !== S.key) return;
    S.data = r; S.err = "";
  } catch (e) { if (k !== S.key) return; if (S.data) S.msg = { kind: "bad", text: errMsg(e) }; else S.err = errMsg(e); }
  app.redraw();
}

const DONE_KO = { same: "같은 사람으로 합침", separate: "다른 사람으로 둠", later: "나중에 보기로 뒤로 보냄" } as const;
async function choose(app: App, it: MItem, kind: "same" | "separate" | "later", to?: string): Promise<void> {
  if (S.busy || !S.data) return;
  const list = S.data.items, at = list.findIndex((x) => x.id === it.id);
  const next = list[at + 1] ?? list[at - 1] ?? null; // 고른 건은 목록에서 빠지니 다음 건(맨 끝이면 앞 건)
  S.busy = true; S.msg = null; app.redraw();
  try {
    const r = await api<{ kept?: string[] }>("mergeDecide", { id: it.id, kind, to });
    // 모의: 이 기록의 학생에 다른 자료가 남아 그 학생을 명단에 그대로 두었으면 함께 적는다
    const kept = r.kept?.length ? ` · ${it.own ? it.own.name : it.name}에 ${r.kept.join(", ")} 남아 명단에 그대로 둠` : "";
    S.last = kind === "later" ? null : { id: it.id, src: it.source, text: `${nm(it.name, it.no)} — ${DONE_KO[kind]}${kept}` };
    if (kind === "later") S.msg = { kind: "ok", text: `${nm(it.name, it.no)} — ${DONE_KO.later}` };
    S.busy = false;
    reload(app, here(app, { i: kind === "later" ? (next?.id ?? it.id) : (next?.id ?? 0) }));
  } catch (e) { S.busy = false; S.msg = { kind: "bad", text: errMsg(e) }; app.redraw(); }
}

/** 되돌리기. 막히면 그 건 아래에 까닭과, 같은 학생에 그 뒤 합친 다른 건(두 탭 모두)을 먼저 되돌릴 건으로 */
async function undoIt(app: App, id: number, src: Src): Promise<void> {
  if (S.busy) return;
  S.busy = true; S.msg = null; app.redraw();
  try {
    // 조용히: 막히면 이 화면이 그 건 아래에 까닭을 보이므로 공용 실패 띠를 겹쳐 띄우지 않는다
    await quietly(() => api("mergeUndo", { id }));
    if (S.last?.id === id) S.last = null;
    S.blocked.clear(); // 먼저 되돌릴 건을 되돌렸으면 막혔던 건도 다시 해 볼 수 있다
    S.msg = { kind: "ok", text: "되돌렸습니다. 다시 고를 수 있습니다." };
    S.busy = false;
    reload(app, here(app, { s: src, d: false, i: id }));
  } catch (e) {
    const text = errMsg(e), m = /\(([^)]*)\)/.exec(text);
    const b: MBlock = { id, why: m ? `그 뒤 이 학생에 이어진 자료: ${m[1]}` : text, first: await blockers(app, id).catch(() => []) };
    S.blocked.set(id, b);
    const dc = S.data?.items.find((x) => x.id === id)?.decision, mate = dc ? dc.by_queue ?? dc.sib : null;
    if (mate) S.blocked.set(mate, { ...b, id: mate }); // 함께 고른 건도 같은 학생이라 똑같이 막힌다
    S.busy = false;
    reload(app, here(app, { s: src, d: true, i: id }));
  }
}
async function blockers(app: App, id: number): Promise<MBlock["first"]> {
  const all: { s: Src; it: MItem }[] = [];
  for (const s of ["naesin", "mock"] as const) for (const it of (await api<ListResp>("mergeList", { source: s, done: true })).items) all.push({ s, it });
  const me = all.find((x) => x.it.id === id)?.it.decision;
  if (!me?.to) return [];
  const main = me.by_queue ?? id, mate = me.by_queue ?? me.sib;
  return all.filter(({ it }) => it.id !== id && it.id !== main && it.id !== mate && it.decision?.to === me.to && it.decision.by_queue !== main)
    .map(({ s, it }) => ({ label: `${SRC_KO[s]} ${nm(it.name, it.no)}`, href: here(app, { s, d: true, i: it.id }) }));
}

/** 오른쪽 맨 위 한 자리: 방금 한 것 + [되돌리기], 또는 한 줄 알림 */
function slot(app: App): TemplateResult {
  const l = S.last, m = S.msg;
  if (!l && !m) return html``;
  return html`<div class="mq-slot" role="status">
    ${l ? html`<span class="mq-slot-t"><b>방금</b> ${l.text}</span><button type="button" class="btn sm" ?disabled=${S.busy} @click=${() => void undoIt(app, l.id, l.src)}>되돌리기</button>` : nothing}
    ${m ? html`<span class=${m.kind === "bad" ? "mq-slot-t bad" : "mq-slot-t"}>${m.text}</span>` : nothing}</div>`;
}

export function mergeMain(app: App): TemplateResult {
  const src = srcOf(app), done = doneOf(app), d = S.data;
  const tabs: Tab[] = (["naesin", "mock"] as const).map((s) => ({
    key: s, label: SRC_KO[s], href: here(app, { s, d: false, i: 0 }), sub: d ? `남은 것 ${d.counts[s].open}건` : undefined,
  }));
  const hd = head({ title: "같은 학생 확인", chips: html`<span class="chip">${wsName(app)} 것만 보입니다</span>`, tabs, tab: src });
  if (!d) {
    return html`${hd}${S.err ? html`<div class="content">${failHere(S.err, () => { S.key = ""; S.err = ""; app.redraw(); })}</div>` : html`<div class="loading">불러오는 중…</div>`}`;
  }
  const c = d.counts[src], items = d.items, want = pickOf(app);
  const it = items.find((x) => x.id === want) ?? items[0] ?? null;
  const seg = html`<div class="seg mq-seg" role="group" aria-label="보기">
    <button type="button" class=${done ? "" : "on"} aria-pressed=${!done} @click=${() => go(here(app, { d: false, i: 0 }))}>남은 것 ${c.open}건</button>
    <button type="button" class=${done ? "on" : ""} aria-pressed=${done} @click=${() => go(here(app, { d: true, i: 0 }))}>고른 것 ${c.done}건</button></div>`;
  const rows = items.map((x) => (done ? doneRow(x, d.targets, here(app, { i: x.id }), x.id === it?.id) : openRow(x, here(app, { i: x.id }), x.id === it?.id)));
  const at = it ? items.indexOf(it) : -1;
  const mate = it?.decision ? items.find((x) => x.id === (it.decision!.by_queue ?? it.decision!.sib)) ?? null : null;
  const body = !it
    ? html`<div class="card mq-card"><div class="cb"><p><b>${done ? "아직 고른 건이 없습니다." : "남은 확인이 없습니다."}</b></p></div></div>`
    : done
      ? doneCard(it, d.targets, { busy: S.busy, undo: () => void undoIt(app, it.id, src), block: S.blocked.get(it.id) ?? null, mate })
      : compareCard(it, {
        pos: `${at + 1} / ${items.length}`, busy: S.busy,
        same: (to) => void choose(app, it, "same", to), separate: () => void choose(app, it, "separate"), later: () => void choose(app, it, "later"),
      });
  return html`${hd}<div class="content mq" data-pick=${want ? "1" : "0"}>
    <aside class="mq-side" aria-label="건 목록">${seg}${sideList(rows, done ? "아직 고른 건이 없습니다." : "남은 확인이 없습니다.")}</aside>
    <section class="mq-pane" aria-label="고른 건">
      <a class="btn sm mq-back" href=${here(app, { i: 0 })}>목록으로</a>
      ${slot(app)}${body}
    </section></div>`;
}
