// 온라인 진단 설정 › 탭 '학급 목록'(문제은행 관리): 학년마다 학급 이름·차례·미달반 표시. 학년 하나를 통째로 저장한다.
// 뺀 학급은 지우지 않고 표시만(같은 이름을 다시 넣으면 되살아남). 학급 평균 계산·학급 추천은 이 목록(차례·미달반)을 쓴다.
// 다른 분이 그사이 같은 학년을 고쳤으면 저장하지 않고 다시 불러온다(서버가 학년의 줄·ver 지문으로 확인).
// 서버: diagClasses · diagClassesSave(supabase/functions/api/areas/bank/classes.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { onlyHere } from "../../shared/core/route";
import { guardLeave } from "../../shared/ui/dialog";
import { leftScreen } from "../../shared/ui/leave_wait";
import { saidAs } from "../../shared/ui/net_lost";
import { ask, errMsg, toast } from "../../shared/ui/ui";
import { goneSay } from "./common";
import { askTook, type TookAsk } from "./took_ask";
import { MORE, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { cell3, cell3Mine, enterNo, newest } from "./bank/fresh";
import { head, type Tab, withHead } from "../../shell/layout";

interface Row { id?: number; name: string; is_below: boolean; sort?: number; ver?: number; taken?: number }
/** graded = 이 학년 응시 중 성적표에 학급 추천 · 학급 평균 비교가 나오는 것(제출 · 총점 있음) 수(서버가 셈, 배포 전 서버는 없음) */
interface Grade { grade: string; stamp: string; graded?: number; rows: Row[] }
interface Resp { grades: Grade[]; removed: { id: number; grade: string; name: string }[]; conflict?: boolean; avg_ask?: Clash[]; avg_sig?: string; took_ask?: TookAsk[]; took_sig?: string; took_can?: boolean }
/** 이름을 고친 학급의 새 이름에 전에 넣어 둔 평균이 있음(숫자는 학급 평균을 볼 수 있는 분에게만 옴) */
interface Clash { from: string; to: string; now?: Avg; kept?: Avg }
type Avg = { listening: number; reading: number; writing: number; vocab: number; grammar: number; total: number | null };

const C = { ws: "", data: null as Resp | null, err: "", grade: "", edit: null as Row[] | null, newGrade: "", busy: false, at: 0, /** 보던 학년이 새로 받은 목록에 없음(다른 분이 모두 뺌) */ gone: "", /** 저장의 답이 오기 전에 고친 것을 버림 — 저장은 이미 나갔으므로 답이 오면 저장된 값을 보인다(할 일 154번) */ dropped: false }, turn = newest();

async function load(app: App): Promise<void> {
  C.at = enterNo();
  const on = turn();
  try {
    const r = await api<Resp>("diagClasses");
    if (!on()) return;
    C.err = "";
    if (dirty()) { const t = told(merge(r)); if (t) toast(`그사이 다른 분이 이 학년의 학급 목록을 고쳤습니다.${t}`, "bad"); app.redraw(); return; } // 받는 사이 고치기 시작했으면 쓴 것을 남긴다
    const had = !!cur() || (!!C.grade && C.gone === C.grade);
    C.data = r; C.edit = null; C.gone = "";
    // 보던 학년이 빠졌으면 첫 학년으로 넘어가지 않고 알린다 — 그대로 고치면 다른 학년의 학급 목록이 바뀐다(목록 143번)
    if (!cur()) { if (had) C.gone = C.grade; else C.grade = C.data.grades[0]?.grade ?? ""; }
  } catch (e) { if (!on()) return; C.err = errMsg(e); }
  app.redraw();
}
/** [다시 불러오기]: 고친 것이 있으면 먼저 묻는다 */
async function reload(app: App): Promise<void> {
  if (dirty() && !(await ask("다시 불러오기", "고친 학급 목록을 저장하지 않았습니다. 다시 불러오면 고친 내용이 없어집니다.", "버리고 불러오기", "계속 고치기"))) return;
  C.edit = null; void load(app);
}
/** 다른 분이 먼저 저장한 목록(r)에 내가 고치던 것을 얹는다. 둘 다 고친 칸은 그분 것 — 내가 쓴 이름은 lost 에. 그분이 뺀 학급을 내가 고치던 것은 새 줄로 남기고 gone 에. saved = r 은 내가 저장한 것(버린 뒤 다시 쓴 것을 얹음) */
function merge(r: Resp, saved = false): { lost: string[]; gone: string[] } {
  const base = new Map((cur()?.rows ?? []).map((x) => [x.id, x])), mine = rowsNow(), theirs = r.grades.find((g) => g.grade === C.grade)?.rows ?? [], lost: string[] = [], gone: string[] = [], used = new Set<number | undefined>();
  const next: Row[] = [];
  for (const m of mine) {
    const b = m.id ? base.get(m.id) : undefined, t = m.id ? theirs.find((x) => x.id === m.id) : theirs.find((x) => x.name === m.name.trim());
    if (t) { used.add(t.id); next.push(b ? { ...t, ...(saved ? { name: cell3Mine(b.name, m.name, t.name), is_below: cell3Mine(b.is_below, m.is_below, t.is_below) } : { name: cell3(b.name, m.name, t.name, (v) => lost.push(v)), is_below: cell3(b.is_below, m.is_below, t.is_below, () => {}) }) } : { ...t, is_below: m.is_below }); }
    else if (!b || m.name.trim() !== b.name || m.is_below !== b.is_below) {
      next.push({ name: m.name, is_below: m.is_below }); // 그분이 뺐지만 내가 고치던 학급은 새 줄로
      if (b) gone.push(m.name.trim() && m.name.trim() !== b.name ? `${b.name} → ${m.name.trim()}` : b.name);
    }
  }
  for (const t of theirs) if (!used.has(t.id) && !base.has(t.id)) next.push({ ...t }); // 그분이 새로 넣은 학급. 내가 뺀 학급은 뺀 채로
  C.data = r; C.edit = next;
  return { lost, gone };
}
/** 합친 뒤 내가 알아야 할 것: 둘 다 고친 이름 · 그분이 뺀 학급이 새 줄로 남은 것(그대로 저장하면 되살아남). 없으면 빈 글자 */
const told = ({ lost, gone }: { lost: string[]; gone: string[] }): string =>
  `${lost.length ? ` 둘 다 고친 이름은 그분 것을 보였습니다(내가 쓴 이름: ${lost.join(", ")}).` : ""}${gone.length ? ` 그분이 뺀 학급 가운데 내가 고치던 것은 새 줄로 남겼습니다(${gone.join(", ")}). 저장하면 다시 생기니, 필요 없으면 빼 주세요.` : ""}`;

const cur = (): Grade | undefined => C.data?.grades.find((g) => g.grade === C.grade);
const drop = (): void => { C.edit = null; C.dropped = true; };
const rowsNow = (): Row[] => C.edit ?? (cur()?.rows ?? []).map((r) => ({ ...r }));
const dirty = (): boolean => !!C.edit && JSON.stringify(C.edit.map((r) => [r.id ?? 0, r.name.trim(), r.is_below])) !== JSON.stringify((cur()?.rows ?? []).map((r) => [r.id, r.name, r.is_below]));
// 다른 화면·다른 설정 탭으로 옮기면(주소의 ? 앞이나 t= 가 바뀜) 저장하지 않은 학급 목록이 있으면 공용 물음. 새로 고침·탭 닫기는 ui.ts beforeunload 가 본다
const tabOf = (h: string) => new URLSearchParams(h.split("?")[1] ?? "").get("t") ?? "";
guardLeave({ dirty, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0] || tabOf(old) !== tabOf(now), discard: () => drop(),
  msg: "저장하지 않은 학급 목록이 있습니다. 옮기면 고친 내용이 없어집니다." });

const avgText = (a?: Avg): string => a ? `(Listening ${a.listening} · Reading ${a.reading} · Writing ${a.writing} · Vocabulary ${a.vocab} · Grammar ${a.grammar} · Total ${a.total ?? "빈 칸"})` : "";
const clashMsg = (cs: Clash[]): TemplateResult => html`${cs.map((c) => html`<p>새 이름 '${c.to}'에 전에 넣어 둔 평균${avgText(c.kept)}이 있습니다. 저장하면 그 평균을 쓰고, '${c.from}'의 지금 평균${avgText(c.now)}은 쓰지 않습니다.</p>`)}<p>다른 평균을 쓰려면 저장한 뒤 [학급 평균]에서 고치세요.</p>`;

async function save(app: App): Promise<void> {
  if (C.busy) return;
  const rows = rowsNow().map((r) => ({ ...(r.id ? { id: r.id } : {}), name: r.name.trim(), is_below: r.is_below })).filter((r) => r.name);
  const names = rows.map((r) => r.name);
  if (new Set(names).size !== names.length) { toast("같은 이름의 학급이 둘 있습니다. 이름을 바꿔 주세요.", "bad"); return; }
  // 학급이 없는 학년은 목록에 남지 않는다: 새 학년은 막고('저장했습니다'인데 사라지지 않게), 있던 학년을 통째로 비우면 묻는다(총괄 결정 12-23).
  //   뺀 학급은 지우지 않고 표시만 하며(같은 이름을 다시 넣으면 되살아남), 응시 기록은 학급을 이름 글자로 들고 있어 그대로 남는다 — 그래서 막지 않고 묻는다
  const had = cur()?.rows ?? [];
  if (!rows.length && !had.length) { toast("학급을 하나 이상 넣어 주세요.", "bad"); return; }
  if (!rows.length) {
    // taken 은 서버가 센 응시 수. 옛 서버(배포 전)는 주지 않으므로 그때는 있다 없다 말하지 않는다
    const n = had.reduce((a, r) => a + (r.taken ?? 0), 0), known = had.every((r) => typeof r.taken === "number");
    const msg = `${C.grade} 학년의 학급 ${had.length}개(${had.map((r) => r.name).join(', ')})를 모두 빼면 이 학년이 학급 목록에서 빠집니다. `
      + (!known ? "이 학급들로 남은 응시 기록은 삭제되지 않습니다. " : n ? `이 학급들로 남은 응시 기록 ${n}건은 그대로 남지만, 이 학년 응시의 학급 추천 · 학급 평균 비교에 쓸 학급이 없어집니다. ` : "이 학급들로 남은 응시 기록은 없습니다. ")
      + "같은 이름을 다시 넣으면 되살아납니다.";
    if (!(await ask("학년 빼기", msg, "모두 빼고 저장"))) return;
  } else if (dirty() && (cur()?.graded ?? 0) > 0) {
    // 학급 이름 · 미달반 · 차례를 바꾸면 이 학년 응시 성적표의 학급 추천 · 학급 평균 비교가 바뀐 목록으로 다시 계산된다(총괄 결정 12-23: 묻지 않고 바뀌는 것만 막음)
    if (!(await ask("학급 목록 바꾸기", `${C.grade} 학년 학급 목록을 바꾸면 이 학년 응시 ${cur()!.graded}건의 성적표에 나오는 학급 추천 · 학급 평균 비교가 바뀐 목록으로 다시 계산됩니다. 지난 성적표도 새 목록으로 보입니다. 응시의 점수는 그대로입니다. 저장할까요?`, "저장"))) return;
  }
  C.busy = true; C.dropped = false; app.redraw();
  const here = onlyHere(true), g = C.grade, more = typedMore(rowsNow), sent = new Map(rowsNow().map((x) => [x, x.name.trim()]));
  try {
    const stamp = cur()?.stamp ?? "0", send = () => api<Resp>("diagClassesSave", { grade: g, stamp, rows, ...said }), said = { avg_seen: "", took: "ask", took_seen: "" };
    let r = await send();
    // 서버가 저장하지 않고 되묻는 것 둘. 묻는 사이 평균 · 응시가 또 바뀌면 다시 묻는다
    //   ① 이름을 고친 학급의 새 이름에 전에 넣어 둔 평균이 있음 → 두 평균을 보임  ② 옛 이름으로 적힌 응시가 있음 → 배정 반도 바꿀지(took_ask.ts)
    while (r.avg_ask?.length || r.took_ask?.length) {
      // 답을 기다리는 사이 옮김(할 일 142번): 고친 것은 옮길 때 버렸다 — 물으면 버린 이름이 저장될 수 있다. 다른 설정 탭은 주소의 ? 뒤만 바뀌어 leftScreen 이 모르므로 따로 본다
      if (leftScreen("save")) return;
      if (!here()) { toast("화면을 옮기셔서 묻지 않았습니다. 고친 학급 목록은 저장하지 않았습니다.", "warn", { away: true }); return; }
      if (r.avg_ask?.length) { if (!(await ask("학급 평균 확인", clashMsg(r.avg_ask), "저장"))) return; said.avg_seen = r.avg_sig ?? ""; }
      else { const how = await askTook(r.took_ask!, r.took_can === true); if (!how) return; said.took = how; said.took_seen = r.took_sig ?? ""; }
      r = await send();
    }
    turn();
    if (r.conflict && C.grade === g) {
      const note = told(merge(r));
      toast(saidAs(`그사이 다른 분이 이 학년의 학급 목록을 고쳤습니다. 그분이 고친 것과 내가 쓴 것을 함께 보였으니 확인하고 다시 저장해 주세요.${note}`, { of: ["grade"] }), "bad");
      return;
    }
    if (!r.conflict && C.dropped) { // 저장하는 사이 버림: 저장된 목록을 보이고, 버린 뒤 새로 고친 것이 있으면 그것만 얹는다
      if (C.edit) { merge(r, true); if (!dirty()) C.edit = null; } else C.data = r;
      if (!cur() && !C.edit) C.grade = r.grades[0]?.grade ?? "";
      toast(C.edit ? MORE : "저장했습니다.", C.edit ? "warn" : "ok"); return;
    }
    const left = !r.conflict && C.grade === g && more() ? rowsNow() : null;
    C.data = r; C.edit = null;
    // 저장하는 동안 더 고친 것은 남긴다: 방금 새로 들어간 학급은 보낸 이름으로 서버가 준 번호를 찾아 붙인다(다음 저장이 같은 학급으로)
    if (left) { const now = cur()?.rows ?? []; C.edit = left.map((x) => (x.id || !sent.get(x) ? x : { ...x, id: now.find((y) => y.name === sent.get(x))?.id })); }
    if (!left && !cur()) C.grade = r.grades[0]?.grade ?? "";
    if (r.conflict) toast(saidAs("그사이 다른 분이 이 학년의 학급 목록을 고쳤습니다. 다시 불러온 목록을 보고 다시 고쳐 주세요.", { of: ["grade"] }), "bad");
    else toast(left ? MORE : "저장했습니다.", left ? "warn" : "ok");
  } catch (e) { toast(errMsg(e), "bad"); } finally { C.busy = false; app.redraw(); }
}

/** tabs = 이 분이 볼 수 있는 설정 탭(학급 목록 · 학급 평균 — view.ts 가 권한으로 정함) */
export function settingsMain(app: App, tabs: Tab[]): TemplateResult {
  if (C.ws !== app.ws) { Object.assign(C, { ws: app.ws, data: null, err: "", grade: "", edit: null, gone: "" }); void load(app); } else if (C.at !== enterNo() && !C.busy) void load(app);
  const hd = head({
    title: "온라인 진단 설정", tabs, tab: "classes",
    primary: C.data && C.grade && (C.gone !== C.grade || C.edit) ? html`<button class="btn pri" data-testid="diag-classes-save" ?disabled=${C.busy || !dirty()} @click=${() => void save(app)}>저장</button>` : undefined,
    actions: html`<button class="btn" ?disabled=${C.busy} @click=${() => void reload(app)}>다시 불러오기</button>`,
  });
  if (!C.data) return withHead(hd, html`<div class="content">${C.err ? html`<div class="card"><div class="empty" role="alert">${C.err}</div></div>` : html`<div class="loading">불러오는 중…</div>`}</div>`);
  const grades = C.data.grades.map((g) => g.grade);
  if (C.grade && !grades.includes(C.grade)) grades.push(C.grade);
  const rows = rowsNow(), gone = !!C.grade && C.gone === C.grade && !C.edit;
  const set = (next: Row[]) => { C.edit = next; app.redraw(); };
  const removed = C.data.removed.filter((r) => r.grade === C.grade);
  return withHead(hd, html`<div class="content diag">
    <div class="card"><div class="ch"><h3>학년</h3><span class="note">학년을 고른 뒤 학급을 차례대로 넣고 저장하세요. 학년마다 따로 저장합니다.</span></div><div class="cb diag-row">
      <select class="sel fit" aria-label="학년" data-testid="diag-grade" .value=${live(C.grade)} @change=${(e: Event) => {
        if (dirty()) { toast("고친 학급 목록을 먼저 저장하거나 다시 불러오세요.", "bad"); (e.target as HTMLSelectElement).value = C.grade; return; }
        C.grade = (e.target as HTMLSelectElement).value; C.edit = null; app.redraw(); }}>
        ${grades.length ? nothing : html`<option value="">학년이 없습니다</option>`}${grades.map((g) => html`<option value=${g} ?selected=${g === C.grade}>${g}</option>`)}</select>
      <input class="diag-grade-in" aria-label="새 학년 이름" placeholder="새 학년(예: 중2)" data-max="20" .value=${live(C.newGrade)} @input=${(e: Event) => { C.newGrade = (e.target as HTMLInputElement).value; app.redraw(); }}>
      <button class="btn" ?disabled=${!C.newGrade.trim() || dirty()} @click=${() => {
        const g = C.newGrade.replace(/\s+/g, "").replace(/학년$/, "");
        if (!g) return;
        C.grade = g; C.newGrade = ""; C.edit = (cur()?.rows ?? []).map((r) => ({ ...r })); if (!C.edit.length) C.edit = [{ name: "", is_below: false }]; app.redraw(); }}>학년 추가</button>
    </div></div>
    ${gone ? html`<div class="card"><div class="empty" role="alert" data-testid="pick-gone">${goneSay("학년", C.grade)}</div></div>` : C.grade ? html`<div class="card"><div class="ch"><h3>${C.grade} 학급</h3><span class="chip">${rows.filter((r) => r.name.trim()).length}개</span>
      ${dirty() ? html`<span class="chip warn">저장 안 됨</span>` : nothing}<span class="note">위에 있을수록 앞 학급입니다.</span></div>
      <div class="cb"><div class="diag-classes" data-testid="diag-classes">${rows.map((r, i) => html`<div class="diag-class">
        <span class="diag-n">${i + 1}</span>
        <input aria-label=${`${i + 1}번째 학급 이름`} data-max="40" placeholder="학급 이름" aria-invalid=${r.name.trim() && rows.some((x, j) => j !== i && x.name.trim() === r.name.trim()) ? "true" : nothing} .value=${live(r.name)} @input=${(e: Event) => { const n = rowsNow(); n[i].name = (e.target as HTMLInputElement).value; C.edit = n; app.redraw(); }}>
        <span class="diag-class-act"><label class="diag-inline"><input type="checkbox" aria-label=${`${i + 1}번째 학급 미달반`} .checked=${live(r.is_below)} @change=${(e: Event) => { const n = rowsNow(); n[i].is_below = (e.target as HTMLInputElement).checked; set(n); }}>미달반</label>
        <button class="btn sm" aria-label=${`${i + 1}번째 학급 위로`} ?disabled=${i === 0} @click=${() => { const n = rowsNow(); [n[i - 1], n[i]] = [n[i], n[i - 1]]; set(n); }}>위로</button>
        <button class="btn sm" aria-label=${`${i + 1}번째 학급 아래로`} ?disabled=${i === rows.length - 1} @click=${() => { const n = rowsNow(); [n[i + 1], n[i]] = [n[i], n[i + 1]]; set(n); }}>아래로</button>
        <button class="btn sm bad" aria-label=${`${i + 1}번째 학급 빼기`} @click=${() => { const n = rowsNow(); n.splice(i, 1); set(n); }}>빼기</button></span></div>`)}</div>
        <div class="diag-row diag-gap"><button class="btn sm" @click=${() => set([...rowsNow(), { name: "", is_below: false }])}>+ 1개 학급</button>
          ${C.edit ? html`<button class="btn sm" @click=${() => { drop(); app.redraw(); }}>고친 것 버리기</button>` : nothing}</div>
        <p class="note diag-gap">미달반은 총점이 가장 낮은 학급 평균의 70%보다 낮을 때 추천합니다. 그 학년에 견줄 학급 평균도 그 시험지의 응시 기록도 없으면 점수와 상관없이 미달반을 추천합니다(학급 평균을 정하지 않은 학년이 새 시험지를 처음 볼 때).</p>
        ${removed.length ? html`<p class="note diag-gap">뺀 학급: ${removed.map((r) => r.name).join(", ")} — 같은 이름을 다시 넣고 저장하면 되살아납니다.</p>` : nothing}
      </div></div>` : nothing}
  </div>`);
}
