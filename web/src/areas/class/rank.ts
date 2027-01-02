// 실전특강 › 평가 › 합친 석차(짜임 글 4절 · 부록 A8, 총괄 승인 12-25): 여러 반을 합쳐 매긴 석차 — 원장님 기록표의 '합친 석차' 시트와 같은 칸.
//   석차 묶음 = 설정 › 반 [고치기]의 '석차 묶음'(classes.rank_grp)이 같은 반끼리. 비면 그 반 혼자. 셈은 서버 evalResult view=group 그대로(화면에서 다시 셈하지 않음).
// 주소: #/<ws>/class/<학기>/rank/<g~묶음 글 | 반 id>
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { EV } from "../../shared/core/class_words";
import { go } from "../../shared/core/route";
import { stuHref } from "../../shared/core/sturoute";
import { downloadXlsx, numFmt } from "../../shared/core/xlsx";
import { failHere } from "../../shared/ui/net";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { cf, head } from "../../shell/layout";
import { evalTabs } from "./care";
import { classCond, condRow, evalOn, evalOnPick, onBody, setupGo, setupHref } from "./cond";
import { f1 } from "./evaltext";
import { lostClass, lostNote } from "./kept_pick";
import { classes, className, type Klass, metaDirty, S, today } from "./state";
import { outReady } from "./out_ready";
import { kidCol, restTag, schoolTd } from "./kid_name";
import { SEL_FIT } from "./syllabus";
import { weeklyDirty } from "./week_state";

interface Row { student: { student_id: string; name: string; name_no: number }; class_id: number; rank: number; sub: Record<string, { total: number; rank: number }>; final: number | null; sci100: number | null; paused: boolean }
interface Resp { on_date: string; classes: number[]; subjects: { id: number; name: string }[]; rows: Row[] }
/** 석차 묶음 하나: key = 주소 칸, classes = 그 묶음의 반 */
export interface Grp { key: string; label: string; grp: string; classes: Klass[] }

/** 반 목록 → 석차 묶음 목록(반 차례대로, 묶음 글이 같은 반은 한 줄) */
export function rankGroups(ks: Klass[]): Grp[] {
  const out: Grp[] = [];
  for (const k of ks) {
    const g = (k.rank_grp ?? "").trim();
    const had = g ? out.find((x) => x.grp === g) : undefined;
    if (had) had.classes.push(k);
    else out.push({ key: g ? `g~${g}` : String(k.id), label: "", grp: g, classes: [k] });
  }
  for (const x of out) x.label = x.grp ? `${x.grp} (${x.classes.map((k) => k.name).join(" · ")})` : `${x.classes[0].name} (이 반만)`;
  return out;
}

const R = { key: "", dirty: "", data: null as Resp | null, err: "", seq: 0, sort: "rank", desc: false, got: 0, wait: Promise.resolve(), again: () => Promise.resolve() };
const ver = () => `${weeklyDirty.n}:${metaDirty.n}`;
const load = (app: App, key: string, g: Grp): Promise<void> => R.wait = read(app, key, g);
async function read(app: App, key: string, g: Grp): Promise<void> {
  const my = ++R.seq;
  if (R.key !== key) R.data = null;
  Object.assign(R, { key, dirty: ver(), err: "", again: () => { if (rankGroups(classes()).some((x) => x.key === g.key)) return load(app, key, g); R.dirty = ver(); return Promise.resolve(); } }); // 내보내려고 새로 받은 반 목록에 이 묶음이 없으면 묻지 않는다(알림은 화면이 보임)
  try {
    const d = await api<Resp>("evalResult", { term_id: S.termId, view: "group", ...(g.grp ? { rank_grp: g.grp } : { class_id: g.classes[0].id }), ...onBody() });
    if (R.seq === my) R.data = d;
  } catch (e) { if (R.seq === my) R.err = errMsg(e); }
  if (R.seq === my) { R.got = my; app.redraw(); }
}

const SEEN = newSeen();
/** 이 창에서 본 묶음의 이름(key → 이름), 주소에 묶음이 없을 때 처음 보인 묶음(머무는 동안 그대로) */
const NAMES = new Map<string, string>(), FIRST = { term: 0, key: "" };
const nameOf = (r: Row) => [r.student.name, restTag(r.student.student_id)].filter(Boolean).join(" "); // 학교는 옆 칸에
type Col = { k: string; l: string; v: (r: Row) => number | string | null; fmt?: string };
/** 표와 엑셀이 같이 쓰는 칸(기록표 차례: 석차 · 이름 · 학교 · 반 · 과목마다 점수와 석차 · 모의고사 과학 평균(반별 성적의 '과학 평균'은 평가 점수라 이름을 가름) · 총점 · 상태) */
const colsOf = (d: Resp): Col[] => [
  { k: "rank", l: "석차", v: (r) => r.rank, fmt: "0" }, { k: "name", l: "이름", v: nameOf }, { k: "sch", l: "학교", v: (r) => S.schools[r.student.student_id] ?? null }, { k: "cls", l: "반", v: (r) => className(r.class_id) },
  ...d.subjects.flatMap((s): Col[] => [{ k: `s${s.id}`, l: s.name, v: (r) => r.sub[s.id]?.total ?? null, fmt: "0.0" }, { k: `r${s.id}`, l: `${s.name} 석차`, v: (r) => r.sub[s.id]?.rank ?? null, fmt: "0" }]),
  { k: "sci", l: `${EV} 과학 평균`, v: (r) => r.sci100, fmt: "0.0" }, { k: "final", l: "총점", v: (r) => r.final, fmt: "0.0" }, { k: "st", l: "상태", v: (r) => (r.paused ? "휴회" : "수강 중") },
];
function sorted(d: Resp, cols: Col[]): Row[] {
  const c = cols.find((x) => x.k === R.sort) ?? cols[0];
  return [...d.rows].sort((a, b) => {
    const x = c.v(a), y = c.v(b);
    if (x == null || y == null) return x == null ? (y == null ? a.rank - b.rank : 1) : -1; // 빈 값은 어느 정렬이든 맨 아래
    const n = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko");
    return (R.desc ? -n : n) || a.rank - b.rank;
  });
}
function exportRank(d: Resp, g: Grp): void {
  const cols = colsOf(d), nm = (g.grp || g.classes[0].name).replace(/[\\/:*?"<>|]/g, " ").trim();
  downloadXlsx(`실전특강_석차_${nm}_${today().replace(/-/g, "")}.xlsx`, [{ name: "석차", head: 1, rows: [cols.map((c) => c.l), ...sorted(d, cols).map((r) => cols.map((c) => {
    const v = c.v(r);
    return typeof v === "number" ? numFmt(v, c.fmt ?? "0.0") : v ?? "";
  }))] }]);
  toast("석차를 엑셀로 내려받습니다.", "ok");
}

export function rankMain(app: App, part?: string): TemplateResult {
  const gs = rankGroups(classes());
  if (!gs.length) return html`${head({ cond: classCond(app, { summary: "", lead: evalTabs(app, "rank") }), title: "평가 기록 대시보드" })}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  const back = cameBack(SEEN);
  if (back) R.dirty = ""; // 다른 화면에 다녀오면 보이던 석차는 둔 채 새로(그사이 다른 분이 넣은 점수)
  // 주소에 묶음이 없으면 둘 이상 합친 첫 묶음, 그것도 없으면 첫 반
  if (back || FIRST.term !== S.termId) Object.assign(FIRST, { term: S.termId, key: (gs.find((x) => x.classes.length > 1) ?? gs[0]).key });
  const want = part ? decodeURIComponent(part) : FIRST.key, g = gs.find((x) => x.key === want), off = g ? null : lostClass(Number(want)), gone = off?.name || NAMES.get(want) || "";
  const picks = (key: string) => condRow(html`${cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="같이 석차 낼 반"
    @change=${(e: Event) => go(app.ws, "class", String(S.termId), "rank", (e.target as HTMLSelectElement).value)}>
    ${gs.map((x) => html`<option value=${x.key} .selected=${live(x.key === key)}>${x.label}</option>`)}${g ? nothing : html`<option value=${want} .selected=${live(true)}>${gone || "없는 반"}</option>`}</select>`, "같이 석차 낼 반")}${evalOnPick(app)}`);
  // 보던 묶음이 새 목록에 없음(다른 분이 반을 끄거나 묶음을 바꿈): 말없이 다른 석차로 넘어가지 않고 알린다(할 일 목록 143번)
  if (!g) {
    return html`${head({ cond: classCond(app, { summary: gone, lead: evalTabs(app, "rank"), body: picks(want) }), title: "평가 기록 대시보드" })}<div class="content">${off ? lostNote(off, "off") : lostNote({ name: gone }, "grp")}</div>`;
  }
  NAMES.set(g.key, g.grp || g.classes[0].name);
  const key = `${S.termId}:${g.key}:${evalOn()}`;
  if (R.key !== key || R.dirty !== ver()) void load(app, key, g);
  const d = R.key === key ? R.data : null;
  const xlsx = async () => { if (await outReady("내보내기", () => R.key === key && app.route.menu === "class" && app.route.parts[1] === "rank", R, () => R.dirty !== ver()) && R.data) { const now = rankGroups(classes()).find((x) => x.key === g.key); if (now) exportRank(R.data, now); else app.redraw(); } }; // 반 이름은 새로 받은 것. 그사이 묶음이 없어졌으면 내보내지 않고 알림만
  const cond = classCond(app, { summary: g.label, lead: evalTabs(app, "rank"), body: picks(g.key) });
  const hd = head({ cond, title: "평가 기록 대시보드", actions: d?.rows.length && can(app, "scores_weekly", "admin") ? html`<button class="btn" @click=${xlsx}>엑셀로 내보내기</button>` : undefined });
  if (R.err) return html`${hd}<div class="content">${failHere(R.err, () => { R.key = ""; app.redraw(); })}</div>`;
  if (!d) return html`${hd}<div class="content"><div class="loading">계산 중…</div></div>`;
  const none = !gs.some((x) => x.classes.length > 1);
  const how = can(app, "class", "admin") ? html`<a class="lnk" href=${setupHref(app)}>실전특강 설정</a>의 반 [고치기]에서 '같이 석차 낼 반'을 같은 것으로 고르면 그 반끼리 한 석차로 매깁니다.`
    : "실전특강 설정에서 관리 권한이 있는 분이 반마다 같이 석차 낼 반을 정하면 그 반끼리 한 석차로 매깁니다.";
  return html`${hd}<div class="content">
    ${none ? html`<div class="callout" role="status" data-testid="rank-none" style="margin-bottom:var(--sp-3)">아직 합칠 반을 정하지 않아 반마다 따로 매긴 석차입니다. ${how}</div>` : nothing}
    ${d.rows.length ? table(app, d, g) : html`<div class="card"><div class="empty">아직 입력된 성적이 없습니다.</div></div>`}</div>`;
}

function table(app: App, d: Resp, g: Grp): TemplateResult {
  const cols = colsOf(d), toStudent = can(app, "students", "viewer"), title = g.classes.length > 1 ? "여러 반 석차" : `${g.classes[0].name} 석차`; // 합친 것이 없으면 그 반 이름으로
  const by = (k: string) => { R.desc = R.sort === k ? !R.desc : !["rank", "name", "sch", "cls", "st"].includes(k) && !k.startsWith("r"); R.sort = k; app.redraw(); };
  return html`<div class="card"><div class="ch"><b>${title}</b><span class="note">${g.classes.map((k) => k.name).join(" · ")} · ${d.rows.length}명 · 머리글을 누르면 정렬</span></div>
    <div class="tbox"><table class="t" aria-label=${title}><thead><tr>${cols.map((c) => html`<th class=${c.k === "name" ? "l sort" : c.fmt ? "num sort" : "sort"} @click=${() => by(c.k)}>${c.l}${R.sort === c.k ? html` <span class="sort-ar">${R.desc ? "▼" : "▲"}</span>` : nothing}</th>`)}</tr></thead>
    <tbody>${sorted(d, cols).map((r) => html`<tr data-sid=${r.student.student_id}>${cols.map((c) => {
      const v = c.v(r);
      if (c.k === "name") return html`<td class="l"><b>${kidCol(r.student, toStudent ? stuHref(app.ws, "class", r.student.student_id) : null)}</b></td>`;
      if (c.k === "sch") return schoolTd(r.student.student_id);
      if (c.k === "st") return html`<td><span class="chip ${r.paused ? "" : "ok"}">${v}</span></td>`;
      if (!c.fmt) return html`<td style="white-space:nowrap">${v}</td>`;
      const t = v == null ? "-" : c.fmt === "0" ? v : f1(v as number);
      return html`<td class="num">${c.k === "final" || c.k === "rank" ? html`<b>${t}</b>` : t}</td>`;
    })}</tr>`)}</tbody></table></div></div>
    <p class="note" style="margin-top:var(--sp-2)">점수가 같으면 같은 석차입니다. 휴회 학생도 석차에 들어가고, 성적 기록이 없는 학생은 나오지 않습니다. 과목 석차는 그 과목 점수가 있는 학생끼리 매깁니다.</p>`;
}
