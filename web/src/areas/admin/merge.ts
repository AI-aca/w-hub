// 관리 › 같은 학생 확인(항목 67): 옮겨 오기 때 같은 사람인지 애매해 남긴 확인 목록을 한 건씩 고른다.
//   탭 = 내신 · 모의고사(주소 ?s=mock) · 온라인 진단(?s=diag, 그 영역이 있는 작업공간만). 갈래 = 남은 것 · 고른 것(?d=1). 고른 건 = ?i=<번호>(없으면 첫 건).
//   왼쪽 = 건 목록, 오른쪽 = 그 건(merge_view.ts). 넓은 폭은 둘을 나란히, 767px 아래는 목록 → 한 건(?i 가 있으면 한 건만, [목록으로]).
//   고르면 바로 다음 건으로 넘어가고, 방금 한 것은 오른쪽 맨 위 한 자리(방금 한 것 + [되돌리기])에 남는다. 이 화면은 떠다니는 알림을 쓰지 않는다
//   (알림 글도 그 자리 한 곳, 화면을 바꾸면 사라짐). 되돌리기가 막히면 그 건의 [되돌리기] 자리에 까닭과 먼저 되돌릴 건으로 가는 단추.
//   내신: 규칙으로 답이 나오는 건은 갈래마다 표 하나로 묶어 한 번에 확정(merge_bulk_view.ts, ?b=<갈래>). 왼쪽 목록에는 직접 볼 건만. 확정한 묶음은 한꺼번에 되돌린다.
//   온라인 진단: [같은 이름 검색]가 아직 학생과 이어지지 않은 응시를 명단과 견주어 넣고, 오른쪽 첫 화면은 '한 번에 잇기' 표(merge_diag_view.ts, 좁은 폭은 ?b=1).
//   추천은 표시만 한다(서버 lib/merge_review.ts judge). 자동으로 합치지 않는다.
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { href, onlyHere, withQ } from "../../shared/core/route";
import { ask } from "../../shared/ui/dialog";
import { errMsg } from "../../shared/ui/ui";
import { failHandled, failHere, quietly } from "../../shared/ui/net";
import { type App, wsName } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { head, type Tab } from "../../shell/layout";
import { compareCard, doneCard, doneRow, type MBlock, type MGrp, type MItem, type MTarget, label, nm, openRow, sideList } from "./merge_view";
import { addsOf, addsText, GRPS, grpCard, grpRow, groupsOf } from "./merge_bulk_view";
import { bulkCard, bulkRow, diagCard, isBulk } from "./merge_diag_view";
import "./admin.css";

type Src = MItem["source"];
interface Cnt { open: number; done: number }
interface ListResp { items: MItem[]; counts: Record<"naesin" | "mock", Cnt> & { diag?: Cnt }; targets: MTarget[]; roster: number }
const SRC_KO: Record<Src, string> = { naesin: "내신", mock: "모의고사", diag: "온라인 진단" };
/** 서버가 한 번에 받는 건수(lib/merge_diag.ts MAX_LINK) */
const MAX_LINK = 500;
/** 서버가 한 번에 확정하는 건수(lib/merge_bulk.ts MAX_BULK) */
const MAX_BULK = 40;
const S = {
  key: "", ws: "", data: null as ListResp | null, err: "", busy: false,
  /** 방금 한 것(되돌리기 자리) */ last: null as { id: number; src: Src; text: string; batch?: string } | null,
  /** 한 줄 알림(화면을 바꾸면 지움) */ msg: null as { kind: "ok" | "bad"; text: string } | null,
  /** 되돌리기가 막힌 건(번호 → 까닭). 아는 동안은 그 건의 [되돌리기] 자리에 까닭을 보인다. 다른 되돌리기가 되면 비움 */
  blocked: new Map<number, MBlock>(),
  /** 한 번에 잇기 표에서 사람이 바꾼 체크(번호 → 고름). 없으면 기본값(1·2월 응시만 빼고 고름) */
  ck: new Map<number, boolean>(),
  /** 온라인 진단 한 건에서 고른 응시 번호(비면 묶음 전체). 다른 건을 보면 비움 */ tick: new Set<number>(),
  /** 방금 누른 일이 주소를 바꿀 때는 그 알림·막힘 안내를 남긴다 */ keep: false,
  /** 지금 보는 건(주소 ?i) — 바뀌면 알림을 지운다 */ pick: "",
  /** 오른쪽에 그린 건 · 묶음 표 */ show: null as Shown | null,
  /** 다녀오기 전에 보던 것(at = 그때의 주소 — 다른 줄을 고르면 끝). 주소에 건 번호가 없어도 맨 앞의 다른 건으로 바뀌지 않게 */ was: null as { at: string; show: Shown } | null,
};

/** id = 건 번호(표면 0) · grp = 갈래 표("" = 한 번에 잇기 표) · name = 왼쪽 목록 줄의 글(이름 · 학년 — 이름이 같고 학년만 다른 건이 남아 있어도 어느 건인지 알게) */
interface Shown { id: number; grp: string; name: string }
/** 보던 것이 새 목록에 그대로 있는가 */
const still = (w: Shown, L: MItem[]): boolean => w.id ? L.some((x) => x.id === w.id) : w.grp ? groupsOf(L).some((g) => g.grp === w.grp) : L.some(isBulk);
const srcOf = (app: App): Src => (app.route.q.s === "mock" || app.route.q.s === "diag" ? app.route.q.s : "naesin");
const doneOf = (app: App): boolean => app.route.q.d === "1";
const pickOf = (app: App): number => Number(app.route.q.i) || 0;
const keyOf = (app: App) => `${app.ws}|${srcOf(app)}|${doneOf(app) ? 1 : 0}`;
const here = (app: App, q: { s?: Src; d?: boolean; i?: number; b?: boolean | string }) =>
  withQ(href(app.ws, "admin", "merge"), { s: (q.s ?? srcOf(app)) === "naesin" ? "" : q.s ?? srcOf(app), b: q.b === true ? "1" : q.b || "", d: (q.d ?? doneOf(app)) ? "1" : "", i: q.i ? String(q.i) : "" });
const go = (to: string) => { location.hash = to.replace(/^#/, ""); };
/** 누른 일 뒤 새로 받으며 옮김(알림은 남김). at = 누른 때의 onlyHere(true): 그사이 다른 화면 · 갈래로 갔으면 끌고 가지 않고 보던 것만 새로 받는다(틀109) */
const reload = (app: App, to: string, at: ReturnType<typeof onlyHere>) => {
  S.key = ""; S.keep = true;
  const was = location.hash;
  at(() => go(to));
  if (location.hash === was) app.redraw(); // 주소가 같으면 hashchange 가 없어 직접 다시 그림(주소가 바뀌면 라우터가 그림)
};

const SEEN = newSeen();
/** turn = 마지막에 받기 시작한 번호 · again = 앞 목록을 보인 채 새로 받는 중(곧 바뀔 수 있어 정하는 단추를 막는다) · old = 다녀와서 새로 받아야 함 */
let turn = 0, again = false, old = false;
/** 주소(작업공간·탭·갈래)가 바뀌었으면 새로 받는다. 알림·막힘 안내는 화면을 바꾸면 지운다.
 *  다른 화면에 갔다가 다시 들어와도 새로 받는다(그사이 다른 원장이 정한 건이 새로 고칠 때까지 남아 있었다) — 고른 체크 · 보던 건 · [되돌리기]는 그대로 */
export const ensureMerge = (app: App): void => {
  if (S.ws !== app.ws) { S.ws = app.ws; S.last = null; S.blocked.clear(); S.ck.clear(); }
  const pick = `${keyOf(app)}|${pickOf(app)}`;
  if (S.pick !== pick && !S.keep) S.msg = null;
  if (S.pick !== pick) S.tick.clear();
  S.pick = pick;
  old = cameBack(SEEN) || old;
  if (S.key !== keyOf(app) || (old && S.err && !S.data)) { S.key = keyOf(app); S.data = null; S.err = ""; S.keep = false; void load(app); }
  else if (old && S.data && !S.busy) { again = true; void load(app); } // 정하는 중이면 끝난 뒤 스스로 받는다
};
async function load(app: App): Promise<void> {
  const k = keyOf(app), my = ++turn;
  old = false;
  try {
    const r = await api<ListResp>("mergeList", { source: srcOf(app), done: doneOf(app) });
    if (my !== turn || k !== S.key) return; // 늦게 온 앞 답이 새 목록을 덮지 않게
    S.was = again && S.show ? { at: location.hash, show: S.show } : null;
    S.data = r; S.err = "";
  } catch (e) { if (my !== turn || k !== S.key) return; if (S.data) S.msg = { kind: "bad", text: errMsg(e) }; else S.err = errMsg(e); }
  again = false;
  app.redraw();
}

/** 온라인 진단 [같은 이름 검색] */
async function find(app: App): Promise<void> {
  if (S.busy) return;
  const at = onlyHere(true);
  S.busy = true; S.msg = null; app.redraw();
  try {
    const r = await api<{ added: number; removed: number }>("mergeDiagFind");
    S.msg = { kind: "ok", text: r.added || r.removed ? `새 후보 ${r.added}건${r.removed ? ` · 후보가 없어진 ${r.removed}건은 뺌` : ""}` : "새 후보가 없습니다." };
    S.busy = false;
    reload(app, here(app, { d: false }), at);
  } catch (e) { S.busy = false; S.msg = { kind: "bad", text: errMsg(e) }; app.redraw(); }
}
const picked = (it: MItem): boolean => S.ck.get(it.id) ?? (!it.unsure && it.plan?.grp !== "slip"); // 반 어긋남은 원장님이 켜야 확정
/** 온라인 진단 [고른 N건 잇기] */
async function linkAll(app: App): Promise<void> {
  const picks = (S.data?.items ?? []).filter((x) => isBulk(x) && picked(x)).map((x) => ({ id: x.id, to: x.bulk_to! }));
  if (S.busy || !picks.length || !await ask("한 번에 합치기", `고른 ${picks.length}건의 응시를 명부 학생의 것으로 합칩니다. 합친 뒤 [이미 정한 것]에서 건마다 되돌릴 수 있습니다.`, "합치기")) return;
  const at = onlyHere(true);
  S.busy = true; S.msg = null; app.redraw();
  let linked = 0, skipped = 0;
  const say = () => `${linked}건을 합쳤습니다.${skipped ? ` ${skipped}건은 그사이 명부나 응시가 바뀌어 남겨 두었습니다.` : ""}`;
  try {
    for (let i = 0; i < picks.length; i += MAX_LINK) {
      const r = await api<{ linked: number; skipped: number }>("mergeDiagLink", { picks: picks.slice(i, i + MAX_LINK) });
      linked += r.linked; skipped += r.skipped;
    }
    S.msg = { kind: "ok", text: say() };
  } catch (e) { S.msg = { kind: "bad", text: `${linked ? `${say()} 나머지는 합치지 못했습니다: ` : ""}${errMsg(e)}` }; }
  S.busy = false; S.last = null; S.ck.clear();
  reload(app, here(app, { d: false, b: app.route.q.b === "1" }), at);
}

/** 내신 갈래 하나 [고른 N건 확정]: 물음(새 학생 수) 뒤에 MAX_BULK 건씩 */
async function confirmGrp(app: App, grp: MGrp, rows: MItem[]): Promise<void> {
  const sel = rows.filter(picked), d = S.data;
  if (S.busy || !d || !sel.length) return;
  const g = GRPS[grp];
  if (!await ask("한 번에 정하기", `고른 ${sel.length}건을 '${g.ans}'(${g.name})으로 정합니다. ${addsText(addsOf(sel), d.roster)} 정한 뒤 묶음째로 되돌릴 수 있습니다.`, "정하기")) return;
  const at = onlyHere(true);
  S.busy = true; S.msg = null; S.last = null; app.redraw();
  let batch = "", done = 0, created = 0, skipped = 0, err = "";
  try {
    for (let i = 0; i < sel.length; i += MAX_BULK) {
      const r = await api<{ batch: string; done: number; created: number; skipped: number }>("mergeBulk", { batch, picks: sel.slice(i, i + MAX_BULK).map((x) => ({ id: x.id, grp })) });
      batch = r.batch; done += r.done; created += r.created; skipped += r.skipped;
    }
  } catch (e) { err = errMsg(e); }
  if (done) S.last = { id: 0, src: "naesin", batch, text: `${g.ans} ${done}건 정함 · 새 학생 ${created}명` };
  const note = [skipped ? `${skipped}건은 그사이 바뀌어 남겨 두었습니다.` : "", err ? `나머지는 정하지 못했습니다: ${err}` : ""].filter(Boolean).join(" ");
  if (note) S.msg = { kind: err ? "bad" : "ok", text: note };
  S.busy = false; S.ck.clear();
  reload(app, here(app, { d: false, i: 0 }), at);
}
/** 한 번에 확정한 묶음 모두 되돌리기. 막힌 건은 고른 것에 남고 까닭을 보인다 */
async function undoBatch(app: App, batch: string): Promise<void> {
  if (S.busy || !await ask("한 번에 정한 것 되돌리기", "한 번에 정한 것을 모두 되돌립니다. 그때 새로 만든 학생은 명단에서 빠집니다.", "되돌리기")) return;
  const at = onlyHere(true);
  S.busy = true; S.msg = null; app.redraw();
  let undone = 0, before: number | null = null, err = "";
  const left: { id: number; name: string; why: string }[] = [];
  try {
    do {
      const r: { undone: number; left: typeof left; next: number | null } = await api("mergeBulkUndo", { batch, before });
      undone += r.undone; left.push(...r.left); before = r.next;
    } while (before != null);
  } catch (e) { err = errMsg(e); }
  if (!err) S.last = null;
  S.blocked.clear();
  for (const x of left) S.blocked.set(x.id, { id: x.id, why: x.why, first: [] });
  S.msg = { kind: err || left.length ? "bad" : "ok", text: `${undone}건을 되돌렸습니다.${left.length ? ` ${left.length}건은 되돌리지 못했습니다(${left.map((x) => x.name).join(", ")}). [이미 정한 것]에서 까닭을 볼 수 있습니다.` : ""}${err ? ` 나머지는 되돌리지 못했습니다: ${err}` : ""}` };
  S.busy = false;
  reload(app, here(app, { d: left.length > 0, i: left[0]?.id ?? 0 }), at);
}

const DONE_KO = { split: "두 사람으로 나눔", same: "같은 사람으로 합침", separate: "다른 사람으로 둠", later: "나중에 보기로 뒤로 보냄" } as const;
/** 표로 묶는 건인가(온라인 진단 한 번에 잇기 · 내신 갈래) */
const inTable = (it: MItem): boolean => isBulk(it) || !!it.plan;
async function choose(app: App, it: MItem, kind: "same" | "separate" | "split" | "later", to?: string): Promise<void> {
  if (S.busy || !S.data) return;
  // 한 번에 잇기 표에서 연 건이면 고른 뒤 그 표로 돌아간다(왼쪽 목록에 없는 건)
  const at = onlyHere(true), bulk = inTable(it), list = S.data.items.filter((x) => !inTable(x)), i = list.findIndex((x) => x.id === it.id);
  const next = bulk ? null : list[i + 1] ?? list[i - 1] ?? null; // 고른 건은 목록에서 빠지니 다음 건(맨 끝이면 앞 건)
  const ids = (it.tests ?? []).map((t) => t.id).filter((x) => S.tick.has(x)), some = kind !== "later" && ids.length > 0 && ids.length < (it.tests ?? []).length;
  S.busy = true; S.msg = null; app.redraw();
  try {
    const r = await api<{ kept?: string[]; rest?: number }>("mergeDecide", { id: it.id, kind, to, ...(some ? { attempts: ids } : {}) });
    S.tick.clear();
    // 모의: 이 기록의 학생에 다른 자료가 남아 그 학생을 명단에 그대로 두었으면 함께 적는다
    const kept = r.kept?.length ? ` · ${it.own ? it.own.name : it.name}에 ${r.kept.join(", ")} 남아 명부에 그대로 둠` : "";
    S.last = kind === "later" ? null : { id: it.id, src: it.source, text: `${label(it)} — ${it.source === "diag" && kind === "same" ? "명부 학생과 이음" : kind === "separate" && it.code === "q_a1" ? "한 사람으로 둠" : DONE_KO[kind]}${some ? ` (응시 ${ids.length}건)` : ""}${kept}` };
    if (kind === "later") S.msg = { kind: "ok", text: `${label(it)} — ${DONE_KO.later}` };
    S.busy = false;
    // 응시를 골라 정했으면 남은 응시의 건을 이어서 연다
    if (r.rest) { reload(app, here(app, { i: r.rest }), at); return; }
    reload(app, here(app, { i: kind === "later" && !bulk ? (next?.id ?? it.id) : (next?.id ?? 0), b: it.plan?.grp ?? bulk }), at);
  } catch (e) {
    S.busy = false; S.msg = { kind: "bad", text: errMsg(e) };
    if (!(e instanceof ApiError && e.code === "conflict")) { app.redraw(); return; }
    // 그사이 다른 분이 정했거나 자료가 바뀜: '다시 불러오세요'라고만 하고 옛 목록을 두면 누를 곳이 없었다(걷기 01-02) → 목록을 새로 받고, 누른 건이 누구였는지 까닭과 함께 남긴다
    S.msg.text = `${label(it)} — ${S.msg.text.replace(/ ?다시 불러(오세요|온 뒤 고르세요)\.$/, "")} 목록을 다시 불러왔습니다.`;
    failHandled("mergeDecide"); // 까닭은 이 화면이 알린다 — 위 실패 띠가 '다시 불러오세요'를 겹쳐 말하지 않게
    reload(app, here(app, { i: it.id, b: it.plan?.grp ?? bulk }), at);
  }
}

/** 되돌리기. 막히면 그 건 아래에 까닭과, 같은 학생에 그 뒤 합친 다른 건(두 탭 모두)을 먼저 되돌릴 건으로 */
async function undoIt(app: App, id: number, src: Src): Promise<void> {
  if (S.busy) return;
  const at = onlyHere(true);
  S.busy = true; S.msg = null; app.redraw();
  try {
    // 조용히: 막히면 이 화면이 그 건 아래에 까닭을 보이므로 공용 실패 띠를 겹쳐 띄우지 않는다
    await quietly(() => api("mergeUndo", { id }));
    if (S.last?.id === id) S.last = null;
    S.blocked.clear(); // 먼저 되돌릴 건을 되돌렸으면 막혔던 건도 다시 해 볼 수 있다
    S.msg = { kind: "ok", text: "되돌렸습니다. 다시 고를 수 있습니다." };
    S.busy = false;
    reload(app, here(app, { s: src, d: false, i: id }), at);
  } catch (e) {
    const text = errMsg(e), m = /\(([^)]*)\)/.exec(text);
    const b: MBlock = { id, why: m ? `그 뒤 이 학생에 이어진 자료: ${m[1]}` : text, first: await blockers(app, id).catch(() => []) };
    S.blocked.set(id, b);
    const dc = S.data?.items.find((x) => x.id === id)?.decision, mate = dc ? dc.by_queue ?? dc.sib : null;
    if (mate) S.blocked.set(mate, { ...b, id: mate }); // 함께 고른 건도 같은 학생이라 똑같이 막힌다
    S.busy = false;
    reload(app, here(app, { s: src, d: true, i: id }), at);
  }
}
async function blockers(app: App, id: number): Promise<MBlock["first"]> {
  const all: { s: Src; it: MItem }[] = [];
  for (const s of S.data?.counts.diag ? ["naesin", "mock", "diag"] as const : ["naesin", "mock"] as const) for (const it of (await api<ListResp>("mergeList", { source: s, done: true })).items) all.push({ s, it });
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
    ${l ? html`<span class="mq-slot-t"><b>방금</b> ${l.text}</span><button type="button" class="btn sm" ?disabled=${S.busy} @click=${() => void (l.batch ? undoBatch(app, l.batch) : undoIt(app, l.id, l.src))}>되돌리기</button>` : nothing}
    ${m ? html`<span class=${m.kind === "bad" ? "mq-slot-t bad" : "mq-slot-t"}>${m.text}</span>` : nothing}</div>`;
}

export function mergeMain(app: App): TemplateResult {
  const src = srcOf(app), done = doneOf(app), d = S.data;
  const tabs: Tab[] = (["naesin", "mock", "diag"] as const).filter((s) => s !== "diag" || src === "diag" || d?.counts.diag).map((s) => ({
    key: s, label: SRC_KO[s], href: here(app, { s, d: false, i: 0 }), sub: d?.counts[s] ? `아직 안 정한 것 ${d.counts[s].open}건` : undefined,
  }));
  const hd = head({ title: "같은 학생 확인", chips: html`<span class="chip">${wsName(app)} 것만 보입니다</span>`, tabs, tab: src,
    actions: d?.counts.diag && src === "diag" && !done ? html`<button type="button" class="btn" data-act="find" ?disabled=${S.busy} @click=${() => void find(app)}>같은 이름 검색</button>` : undefined });
  if (!d) {
    return html`${hd}${S.err ? html`<div class="content">${failHere(S.err, () => { S.key = ""; S.err = ""; app.redraw(); })}</div>` : html`<div class="loading">불러오는 중…</div>`}`;
  }
  const c = d.counts[src] ?? { open: 0, done: 0 }, want = pickOf(app);
  // 온라인 진단 남은 것: 한 번에 이을 건은 표 하나로 묶고, 왼쪽에는 하나씩 볼 건만. 고른 건이 없으면 표가 먼저
  const bulk = done ? [] : d.items.filter(isBulk), items = done ? d.items : d.items.filter((x) => !inTable(x));
  const grps = done ? [] : groupsOf(d.items), tab = app.route.q.b;
  const was = S.was?.at === location.hash ? S.was.show : null, it0 = d.items.find((x) => x.id === (want || was?.id));
  // 보던 것을 그사이 다른 분이 정했으면 다음 건을 대신 열지 않는다(다른 학생을 정하게 됨)
  const lost = want && !it0 ? { name: S.show?.id === want ? S.show.name : "" } : was && !still(was, d.items) ? was : null;
  const it = it0 ?? (lost || bulk.length || grps.length ? null : items[0] ?? null), wide = !it && !lost && bulk.length > 0;
  const grp = it || lost ? null : grps.find((g) => g.grp === (tab || was?.grp)) ?? grps[0] ?? null;
  if (!lost) S.show = it ? { id: it.id, grp: "", name: label(it) } : grp ? { id: 0, grp: grp.grp, name: GRPS[grp.grp].name } : wide ? { id: 0, grp: "", name: "한 번에 합치기" } : null;
  const seg = html`<div class="seg mq-seg" role="group" aria-label="보기">
    <button type="button" class=${done ? "" : "on"} aria-pressed=${!done} @click=${() => go(here(app, { d: false, i: 0 }))}>아직 안 정한 것 ${c.open}건</button>
    <button type="button" class=${done ? "on" : ""} aria-pressed=${done} @click=${() => go(here(app, { d: true, i: 0 }))}>이미 정한 것 ${c.done}건</button></div>`;
  const rows = items.map((x) => (done ? doneRow(x, d.targets, here(app, { i: x.id }), x.id === it?.id) : openRow(x, here(app, { i: x.id }), x.id === it?.id)));
  if (bulk.length) rows.unshift(bulkRow(bulk.length, here(app, { i: 0, b: true }), wide || (!!it && isBulk(it))));
  rows.unshift(...grps.map((g) => grpRow(g, here(app, { i: 0, b: g.grp }), g === grp || (!!it && it.plan?.grp === g.grp))));
  const at = it ? items.indexOf(it) : -1;
  const mate = it?.decision ? items.find((x) => x.id === (it.decision!.by_queue ?? it.decision!.sib)) ?? null : null;
  const opt = it && { pos: at < 0 ? (it.plan ? GRPS[it.plan.grp].name : "한 번에 합치기") : `${at + 1} / ${items.length}`, busy: S.busy || again,
    same: (to: string) => void choose(app, it, "same", to), separate: () => void choose(app, it, "separate"), split: () => void choose(app, it, "split"), later: () => void choose(app, it, "later") };
  const batch = it?.decision?.batch ?? null;
  const body = lost
    ? html`<div class="card"><div class="empty" role="status" data-testid="mq-gone">보던 건${lost.name ? `(${lost.name})` : ""}은 이미 ${done ? "되돌려졌습니다" : "정해졌습니다"}. 다시 골라 주세요.</div></div>`
    : grp
    ? grpCard(grp, { busy: S.busy || again, roster: d.roster, redraw: app.redraw, picked, pick: (x, v) => S.ck.set(x.id, v), one: (x) => here(app, { i: x.id }), go: () => void confirmGrp(app, grp.grp, grp.items) })
    : wide
    ? bulkCard(bulk, { busy: S.busy || again, redraw: app.redraw, picked, pick: (x, v) => S.ck.set(x.id, v), one: (x) => here(app, { i: x.id }), go: () => void linkAll(app) })
    : !it
    ? html`<div class="card mq-card"><div class="cb"><p><b>${done ? "아직 정한 건이 없습니다." : "남은 확인이 없습니다."}</b></p>
      ${src === "diag" && !done ? html`<p class="note">[같은 이름 검색]을 누르면 아직 학생과 이어지지 않은 응시 가운데 명부에 같은 이름이 있는 것을 찾습니다.</p>` : nothing}</div></div>`
    : done
      ? doneCard(it, d.targets, { busy: S.busy || again, undo: () => void undoIt(app, it.id, src), block: S.blocked.get(it.id) ?? null, mate,
        batch: batch ? { n: items.filter((x) => x.decision?.batch === batch).length, undo: () => void undoBatch(app, batch) } : null })
      : src === "diag" ? diagCard(it, { ...opt!, ticked: (x) => S.tick.has(x), tick: (x, v) => { if (v) S.tick.add(x); else S.tick.delete(x); app.redraw(); } }) : compareCard(it, opt!);
  return html`${hd}<div class="content mq" data-pick=${want || (wide && tab === "1") || (grp && tab === grp.grp) ? "1" : "0"}>
    <aside class="mq-side" aria-label="건 목록">${seg}${sideList(rows, done ? "아직 정한 건이 없습니다." : "남은 확인이 없습니다.")}</aside>
    <section class="mq-pane" aria-label="고른 건">
      <a class="btn sm mq-back" href=${here(app, { i: 0 })}>목록으로</a>
      ${slot(app)}${body}
    </section></div>`;
}
