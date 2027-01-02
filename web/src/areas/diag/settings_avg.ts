// 온라인 진단 설정 › 탭 '학급 평균'(성적·온라인 진단 편집): 학년×학급의 영역 5 평균 + Total. 원본 학급 평균 시트(대조표 C-14).
//   학년 하나를 통째로 저장. 줄 = 등록 학급(학급 목록 탭) + 설정만 남은 학급. [실제 평균 넣기] = 그 학급 제출 기록의 평균을 칸에 채움(저장은 따로).
//   Total 빈 칸 = 원본의 빈 칸(학급 추천에서 '설정 없음'). 그사이 다른 분이 같은 학년을 고쳤으면 저장하지 않고 새 목록을 받는다.
//   원본 66번 변경(renderClassAvgConfig·calcRowTotal·sortTableByConfig): 영역 칸을 고치면 Total 을 영역 5개 합(소수 1자리)으로 다시 채우고, 그 뒤 Total 만 따로 고칠 수 있다.
//   칸마다 위에 회색 '실제 …'(그 학급 제출 기록의 실제 평균, 기록이 없으면 '실제 -' — 원본은 0.0). 머리글을 누르면 그 칸 값으로 정렬(처음 큰 값부터, 다시 누르면 반대).
//   사람이 따로 넣은 Total(영역 합과 다른 값)이 영역을 고쳐 합으로 바뀌면 그 줄에 'Total 을 영역 합 n 으로 바꿨습니다 [되돌리기]'(저장 전이라 화면에서만, 검수 Rv277 낮음 1).
//   서버: diagClassAvg · diagClassAvgSave(supabase/functions/api/areas/diag/classavg.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { guardLeave } from "../../shared/ui/dialog";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, busyFlag, errMsg, toast } from "../../shared/ui/ui";
import { MORE, typedMore } from "../../shared/ui/typed_more";
import { type App, can } from "../../shell/app";
import { blankLast } from "../../shared/core/blank_last";
import { josa } from "../../shared/core/josa";
import { normGrade } from "../../shared/core/diag_calc";
import { cell3, cell3Mine, enterNo, newest } from "./bank/fresh";
import { goneSay } from "./common";

/** 학급을 더하는 곳 — '학급 목록' 탭은 문제은행 관리 권한에만 있다(view.ts tabsOk.classes). 탭이 없는 분에게는 누가 하는지 */
const addClass = (app: App): string => can(app, "bank", "admin") ? "학급은 ‘학급 목록’ 탭에서 추가합니다." : "학급은 문제은행 관리 권한 선생님이 추가합니다.";

const COLS = [["listening", "Listening"], ["reading", "Reading"], ["writing", "Writing"], ["vocab", "Vocabulary"], ["grammar", "Grammar"], ["total", "Total"]] as const;
type K = (typeof COLS)[number][0];
type Vals = Record<K, string>;
interface Avg { grade: string; class_name: string; listening: number; reading: number; writing: number; vocab: number; grammar: number; total: number | null; ver: number }
interface Resp {
  avgs: Avg[]; classes: { grade: string; name: string; is_below: boolean }[]; real: Record<string, Record<K, number> & { n: number }>; grades: string[]; stamps: Record<string, string>; conflict?: boolean;
  /** 학년마다 응시한 시험지의 총점 만점(배포 전 서버는 없음) */ maxes?: Record<string, number[]>;
  /** 학년마다 성적표에 학급 추천 · 학급 평균 비교가 나오는 응시 수(배포 전 서버는 없음) */ graded?: Record<string, number>;
}
/** 이 학년 시험지의 만점 한 줄: 하나면 그 점수 기준으로 넣는다고, 여럿이면 학급 추천이 틀릴 수 있다고(총점을 설정 Total 과 그대로 견주므로). 응시가 없으면 없음 */
const maxLine = (d: Resp, grade: string) => {
  const ms = d.maxes?.[normGrade(grade)] ?? [];
  if (!ms.length) return nothing;
  return html`<p class=${ms.length > 1 ? "callout al-in" : "note"} style="margin:0;padding:10px 14px" data-testid="diag-avg-max">${ms.length === 1
    ? `이 학년 시험지의 만점(지금 ${ms[0]}점) 기준으로 넣습니다.`
    : `이 학년은 시험지마다 만점이 다릅니다(${ms.map((m) => `${m}점`).join(" · ")}). 학급 추천과 학급 평균 비교가 맞지 않을 수 있습니다.`}</p>`;
};
/** 틀린 평균 글(0 이상 수가 아님). 빈 칸은 맞음 */
const badAvg = (v: string) => { const t = v.trim(); return t !== "" && !(/^\d+(\.\d+)?$/.test(t) && Number(t) <= 99999); };
const C = { ws: "", data: null as Resp | null, err: "", grade: "", edit: null as Map<string, Vals> | null, sort: "" as K | "class" | "", desc: true, order: [] as string[],
  /** 사람이 넣은 Total 을 영역 합으로 다시 채운 줄(학급 → 넣었던 값·새 합) — 그 줄에 알림과 [되돌리기](저장 전이라 화면에서만) */ note: new Map<string, { old: string; sum: string }>(), at: 0, /** 보던 학년이 새로 받은 목록에 없음(다른 분이 모두 뺌) */ gone: "", /** 저장의 답이 오기 전에 고친 것을 버림 — 저장은 이미 나갔으므로 답이 오면 저장된 값을 보인다(할 일 154번) */ dropped: false }, turn = newest();
const SECS = COLS.filter(([k]) => k !== "total").map(([k]) => k);
/** 영역을 고친 줄: Total = 영역 5개 합(원본 calcRowTotal, 빈 칸은 0). 영역이 모두 비면 Total 도 빈 칸(설정 없음) */
const withTotal = (v: Vals): Vals => (SECS.every((k) => v[k].trim() === "") ? { ...v, total: "" } : { ...v, total: SECS.reduce((a, k) => a + (parseFloat(v[k]) || 0), 0).toFixed(1) });
/** 머리글 정렬(원본 sortTableByConfig: 처음 누르면 큰 값부터 · 학급은 이름 차례). 누른 때의 차례를 기억한다 — 고치는 동안 줄이 움직이지 않게(원본도 누를 때만 줄을 옮김) */
function sortBy(k: K | "class", rows: { cls: string; v: Vals }[]): void {
  C.desc = C.sort === k ? !C.desc : k !== "class"; C.sort = k;
  const num = (v: string): number | null => { const n = parseFloat(v); return Number.isNaN(n) ? null : n; };
  C.order = [...rows].sort((a, b) => (k === "class" ? blankLast(a.cls, b.cls, C.desc) : blankLast(num(a.v[k]), num(b.v[k]), C.desc))).map((r) => r.cls);
}
const sorted = <T extends { cls: string }>(rows: T[]): T[] => {
  if (!C.sort) return rows;
  const at = (c: string) => { const i = C.order.indexOf(c); return i < 0 ? C.order.length : i; };
  return [...rows].sort((a, b) => at(a.cls) - at(b.cls));
};
const sv = busyFlag();

async function load(app: App): Promise<void> {
  C.at = enterNo();
  const on = turn();
  try {
    const r = await api<Resp>("diagClassAvg");
    if (!on()) return;
    C.err = "";
    if (avgDirty()) { merge(r); app.redraw(); return; } // 받는 사이 고치기 시작했으면 친 값을 남긴다
    const had = !!C.data?.grades.includes(C.grade) || (!!C.grade && C.gone === C.grade);
    C.data = r; C.edit = null; C.note.clear(); C.gone = "";
    // 보던 학년이 빠졌으면 첫 학년으로 넘어가지 않고 알린다 — 그대로 치면 다른 학년의 평균이 바뀐다(목록 143번)
    if (!r.grades.includes(C.grade)) { if (had) C.gone = C.grade; else C.grade = r.grades[0] ?? ""; }
  } catch (e) { if (!on()) return; C.err = errMsg(e); }
  app.redraw();
}
/** [다시 불러오기]: 고친 것이 있으면 먼저 묻는다 */
async function reload(app: App): Promise<void> {
  if (avgDirty() && !(await ask("다시 불러오기", "고친 학급 평균을 저장하지 않았습니다. 다시 불러오면 고친 내용이 없어집니다.", "버리고 불러오기", "계속 고치기"))) return;
  C.edit = null; C.note.clear(); void load(app);
}
/** 다른 분이 먼저 저장한 평균(r)에 내가 친 칸을 얹는다. 둘 다 고친 칸은 그분 것 — 내가 친 값은 돌려주는 목록에. saved = r 은 내가 저장한 것(버린 뒤 다시 친 칸을 얹음) */
function merge(r: Resp, saved = false): string[] {
  const lost: string[] = [], of = (d: Resp | null, cls: string): Vals => { const a = d?.avgs.find((x) => x.grade === C.grade && x.class_name === cls); return Object.fromEntries(COLS.map(([k]) => [k, str(a?.[k])])) as Vals; };
  const next = new Map<string, Vals>();
  for (const [cls, m] of C.edit ?? []) {
    const b = of(C.data, cls), t = of(r, cls), auto = SECS.some((k) => m[k] !== b[k]) && m.total === withTotal(m).total;
    let v = Object.fromEntries(COLS.map(([k, l]) => [k, k === "total" && auto ? t.total : saved ? cell3Mine(b[k], m[k], t[k]) : cell3(b[k], m[k], t[k], (x) => lost.push(`${cls} ${l} ${x || "빈 칸"}`))])) as Vals;
    if (auto && SECS.some((k) => v[k] !== t[k])) v = withTotal(v); // Total 이 영역 합을 따라가던 줄은 섞인 값으로 다시 더한다
    if (COLS.some(([k]) => v[k] !== t[k])) next.set(cls, v); else C.note.delete(cls);
  }
  C.data = r; C.edit = next.size ? next : null;
  if (!r.grades.includes(C.grade)) { C.gone = C.grade; C.edit = null; C.note.clear(); } // 학년이 통째로 빠짐: 얹을 줄이 없다
  return lost;
}
const str = (v: number | null | undefined) => (v == null ? "" : String(v));
/** 이 학년의 줄(등록 학급 차례 → 설정만 있는 학급) */
function rowsOf(d: Resp, g: string): { cls: string; below: boolean; listed: boolean; v: Vals }[] {
  const avg = new Map(d.avgs.filter((a) => a.grade === g).map((a) => [a.class_name, a]));
  const listed = d.classes.filter((c) => c.grade === g);
  const names = [...listed.map((c) => c.name), ...[...avg.keys()].filter((n) => !listed.some((c) => c.name === n))];
  return names.map((n) => {
    const a = avg.get(n), e = C.edit?.get(n);
    const v = e ?? (Object.fromEntries(COLS.map(([k]) => [k, str(a?.[k])])) as Vals);
    return { cls: n, below: listed.find((c) => c.name === n)?.is_below ?? false, listed: listed.some((c) => c.name === n), v };
  });
}

export const avgDirty = (): boolean => !!C.edit?.size;
const drop = (): void => { C.edit = null; C.note.clear(); C.dropped = true; };
// 다른 화면·다른 설정 탭으로 옮기면(주소의 ? 앞이나 t= 가 바뀜) 저장하지 않은 학급 평균이 있으면 공용 물음. 새로 고침·탭 닫기는 ui.ts beforeunload 가 본다
const tabOf = (h: string) => new URLSearchParams(h.split("?")[1] ?? "").get("t") ?? "";
guardLeave({ dirty: avgDirty, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0] || tabOf(old) !== tabOf(now), discard: () => drop(),
  msg: "저장하지 않은 학급 평균이 있습니다. 옮기면 고친 내용이 없어집니다." });

export function avgTab(app: App): { body: TemplateResult; primary?: TemplateResult; actions?: TemplateResult } {
  if (C.ws !== app.ws) { Object.assign(C, { ws: app.ws, data: null, err: "", grade: "", edit: null, sort: "", desc: true, order: [], note: new Map(), gone: "" }); void load(app); } else if (C.at !== enterNo() && !sv.busy) void load(app);
  const d = C.data;
  if (!d) return { body: html`<div class="content">${C.err ? html`<div class="card"><div class="empty" role="alert">${C.err}</div></div>` : html`<div class="loading">불러오는 중…</div>`}</div>` };
  const rows = C.grade ? rowsOf(d, C.grade) : [], gone = !!C.grade && C.gone === C.grade, grades = gone ? [...d.grades, C.grade] : d.grades;
  const put = (cls: string, k: K, v: string, cur: Vals) => {
    C.edit ??= new Map();
    if (k === "total") { C.edit.set(cls, { ...cur, total: v }); C.note.delete(cls); app.redraw(); return; }
    const n = withTotal({ ...cur, [k]: v }), was = C.note.get(cls);
    // 지금 Total 이 영역 합과 달랐으면(사람이 따로 넣은 값) 말없이 덮지 않고 알림 — 이어서 고치면 처음 넣었던 값을 그대로 기억
    const hand = cur.total.trim() !== "" && Number(cur.total) !== Number(withTotal(cur).total);
    if (was) C.note.set(cls, { old: was.old, sum: n.total }); else if (hand && n.total !== cur.total) C.note.set(cls, { old: cur.total, sum: n.total });
    C.edit.set(cls, n); app.redraw();
  };
  const undo = (cls: string, cur: Vals) => { const x = C.note.get(cls); if (!x) return; C.edit ??= new Map(); C.edit.set(cls, { ...cur, total: x.old }); C.note.delete(cls); app.redraw(); };
  const tnote = (cls: string, cur: Vals) => { const x = C.note.get(cls); return x ? html`<small class="diag-tnote" role="status" data-testid="diag-avg-tnote">Total 을 영역 합 ${josa(x.sum || "빈 칸", "으로")} 바꿨습니다
    <button class="btn sm" data-testid="diag-avg-tundo" @click=${() => undo(cls, cur)}>되돌리기</button></small>` : nothing; };
  const th = (k: K | "class", l: string) => html`<th class=${k === "class" ? "l sort" : "sort"} data-testid=${`diag-avg-sort-${k}`} @click=${() => { sortBy(k, rows); app.redraw(); }}>${l}${C.sort === k ? html`<span class="sort-ar"> ${C.desc ? "▼" : "▲"}</span>` : nothing}</th>`;
  const real = (cls: string, k: K) => { const x = d.real[`${C.grade}|${cls}`]; return html`<span class="diag-real">실제 ${x ? Number(x[k]).toFixed(1) : "-"}</span>`; };
  const fillReal = () => {
    let n = 0;
    for (const r of rows) {
      const x = d.real[`${C.grade}|${r.cls}`];
      if (!x) continue;
      C.edit ??= new Map(); n++;
      C.edit.set(r.cls, Object.fromEntries(COLS.map(([k]) => [k, String(x[k])])) as Vals); C.note.delete(r.cls);
    }
    toast(n ? `${n}개 학급에 실제 평균을 넣었습니다. 확인한 뒤 [저장]을 누르세요.` : "제출한 응시 기록이 있는 학급이 없습니다.", n ? "ok" : "bad");
    app.redraw();
  };
  const save = async () => {
    // 평균은 0 이상 수만(서버도 같은 검사 — 음수가 저장되던 것, 설정 걷기 3). 틀린 칸을 말하고 저장하지 않는다
    const bad = rows.flatMap((r) => COLS.filter(([k]) => badAvg(r.v[k])).map(([, l]) => `${r.cls} ${l}`));
    if (bad.length) { toast(`${bad[0]}${bad.length > 1 ? ` 외 ${bad.length - 1}칸` : ""}: 학급 평균은 0 이상 숫자로 넣어 주세요.`, "bad"); return; }
    // 학급 평균을 바꾸면 이 학년 응시 성적표의 학급 추천 · 학급 평균 비교가 다시 계산된다 → 먼저 묻는다(총괄 결정 12-23). 걸리는 응시가 없으면 묻지 않음
    const n = d.graded?.[C.grade] ?? 0;
    if (n && !(await ask("학급 평균 바꾸기", `${C.grade} 학년 학급 평균을 바꾸면 이 학년 응시 ${n}건의 성적표에 나오는 학급 추천 · 학급 평균 비교가 새 평균으로 다시 계산됩니다. 지난 성적표도 새 평균으로 보입니다. 응시 기록은 그대로입니다. 저장할까요?`, "저장"))) return;
    const body = { grade: C.grade, stamp: d.stamps[C.grade] ?? "", rows: rows.map((r) => ({ class_name: r.cls, ...Object.fromEntries(COLS.map(([k]) => [k, r.v[k].trim() === "" ? null : r.v[k].trim()])) })) };
    const g = C.grade, more = typedMore(() => [...(C.edit ?? [])]);
    C.dropped = false;
    try {
      const r = await sv.run(app.redraw, () => api<Resp>("diagClassAvgSave", body));
      if (!r) return;
      turn();
      if (r.conflict && C.grade === g) {
        const lost = merge(r);
        toast(saidAs(`그사이 다른 분이 이 학년의 학급 평균을 고쳤습니다. 그분이 고친 값과 내가 친 값을 함께 보였으니 확인하고 다시 저장해 주세요.${lost.length ? ` 둘 다 고친 칸은 그분 값을 보였습니다(내가 친 값: ${lost.join(", ")}).` : ""}`, { of: ["grade"] }), "bad");
        app.redraw(); return;
      }
      if (!r.conflict && C.dropped) { merge(r, true); const on = avgDirty(); toast(on ? MORE : "저장했습니다.", on ? "warn" : "ok"); app.redraw(); return; } // 저장하는 사이 버림: 저장된 값 위에, 버린 뒤 새로 친 칸만 얹는다
      const left = !r.conflict && C.grade === g && more(); // 저장하는 동안 더 고친 값은 칸에 남긴다
      C.data = r; if (!left) { C.edit = null; C.note.clear(); }
      if (r.conflict) toast(saidAs("그사이 다른 분이 이 학년의 학급 평균을 고쳤습니다. 다시 불러온 값을 보고 다시 고쳐 주세요.", { of: ["grade"] }), "bad"); else toast(left ? MORE : "저장했습니다.", left ? "warn" : "ok");
    } catch (e) { toast(errMsg(e), "bad"); }
    app.redraw();
  };
  const primary = C.grade && rows.length ? html`<button class="btn pri" data-testid="diag-avg-save" ?disabled=${sv.busy || !avgDirty()} @click=${() => void save()}>저장</button>` : undefined;
  // [다시 불러오기]는 머리 오른쪽 보통 단추(학급 목록 탭과 같은 자리, 총괄 msg_e737452f8470)
  const actions = html`<button class="btn" ?disabled=${sv.busy} @click=${() => void reload(app)}>다시 불러오기</button>`;
  return { primary, actions, body: html`<div class="content diag">
    <div class="card"><div class="ch"><h3>학년</h3><span class="note">학년마다 따로 저장합니다. ${addClass(app)}</span></div><div class="cb diag-row">
      <select class="sel fit" aria-label="학년" data-testid="diag-avg-grade" .value=${live(C.grade)} @change=${(e: Event) => {
        if (avgDirty()) { toast("고친 학급 평균을 먼저 저장하거나 다시 불러오세요.", "bad"); (e.target as HTMLSelectElement).value = C.grade; return; }
        C.grade = (e.target as HTMLSelectElement).value; C.sort = ""; app.redraw(); }}>
        ${grades.length ? nothing : html`<option value="">학년이 없습니다</option>`}${grades.map((g) => html`<option value=${g} ?selected=${g === C.grade}>${g}</option>`)}</select>
      <button class="btn" ?disabled=${!rows.length} @click=${fillReal}>실제 평균 넣기</button>
      ${avgDirty() ? html`<span class="chip warn">저장 안 됨</span><button class="btn sm" @click=${() => { drop(); app.redraw(); }}>고친 것 버리기</button>` : nothing}</div></div>
    ${gone ? html`<div class="card"><div class="empty" role="alert" data-testid="pick-gone">${goneSay("학년", C.grade)}</div></div>` : C.grade ? html`<div class="card"><div class="ch"><h3>${C.grade} 학급 평균</h3><span class="note">Total 을 비우면 학급 추천에서 ‘설정 없음’으로 봅니다.</span></div>
      <div class="cb flush">${maxLine(d, C.grade)}<div class="tbox"><table class="t wide" data-testid="diag-avg"><thead><tr>${th("class", "학급")}${COLS.map(([k, l]) => th(k, l))}</tr></thead>
      <tbody>${rows.length ? sorted(rows).map((r) => html`<tr><td class="l"><b>${r.cls}</b>${r.below ? html` <span class="chip">미달반</span>` : nothing}${r.listed ? nothing : html` <span class="chip warn">목록에 없음</span>`}</td>
        ${COLS.map(([k, l]) => html`<td>${real(r.cls, k)}<input class="diag-score" inputmode="decimal" aria-label=${`${r.cls} ${l}`} aria-invalid=${badAvg(r.v[k]) ? "true" : nothing} .value=${live(r.v[k])} @input=${(e: Event) => put(r.cls, k, (e.target as HTMLInputElement).value, r.v)}>${k === "total" ? tnote(r.cls, r.v) : nothing}</td>`)}</tr>`)
        : html`<tr><td colspan="7" class="empty">이 학년에 학급이 없습니다. ${addClass(app)}</td></tr>`}</tbody></table></div></div></div>` : nothing}
  </div>` };
}
