// 관리 › 센터·학교·강사: 지금 작업공간의 명부 세 카드 · 편집 창(동시 수정 [다시 불러오기] SV2 · 칸별 거절 안내 SV5)
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { ask, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { stillLong } from "../../shared/ui/lenguard";
import { failHere } from "../../shared/ui/net";
import { pressEnd } from "../../shared/ui/leave_wait";
import { refused } from "../../shared/ui/save_state";
import { grow } from "../../shared/ui/textbox";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { head } from "../../shell/layout";
import { BAD, changedBox, fieldMsg, type FormErr, formErr, showChanged, showErr, topMsg } from "./form";
import { josa } from "../../shared/core/josa";
import { savedRows } from "./saved_rows";
import "./admin.css";

// stamp: 목록을 받은 때의 지문(서버 orgList). 저장할 때 돌려보내 그사이 다른 창이 바꿨으면 서버가 409 conflict 로 거절한다(SV2).
interface OrgCenter { id: number; name: string; sort: number; active: boolean; kind?: string; stamp: string }
const LEVEL_KO: Record<string, string> = { 초: "초등학교", 중: "중학교", 고: "고등학교" }; // 표의 학교급은 내신 설정 학교 목록과 같은 말(항목 117 총괄 판정 msg_a84d3e2d5e31)
interface OrgSchool { id: number; center_id: number | null; name: string; level: string; sort: number; active: boolean; stamp: string }
interface OrgStaff { id: string; name: string; title?: string; email: string | null; phone: string; subjects: string[]; memo: string; active: boolean; center_id: number | null; stamp: string }
interface Org { centers: OrgCenter[]; schools: OrgSchool[]; staff: OrgStaff[] }
type OrgKind = "center" | "school" | "staff";
const LIST = { center: "centers", school: "schools", staff: "staff" } as const;
const KO = { center: "센터", school: "학교", staff: "선생님" } as const;

// err = 처음 읽기 실패(받은 자료가 없을 때만 — 그 자리에 까닭 + [다시 시도], #161). 저장 뒤 다시 받기가 실패하면 앞 자료를 두고 알림
const S = { org: null as Org | null, ws: "", err: "", loading: false };

/** 작업공간이 바뀌었거나 다른 화면에 갔다가 다시 들어오면 새로 받는다(그사이 다른 분이 넣거나 고친 것이 새로 고칠 때까지 안 보였다). 같은 작업공간이면 다시 받는 동안 앞 명부를 그대로 보인다 */
const SEEN = newSeen(), SAVED = savedRows();
export const ensureOrg = (app: App): void => {
  const back = cameBack(SEEN);
  if (S.ws !== app.ws) { S.org = null; S.err = ""; void loadOrg(app); } else if (back && S.org && !S.loading) void loadOrg(app);
};
/** 받았으면 true(실패면 알림 뒤 false) */
//   잇달아 저장하면 목록도 겹쳐 받는다. 늦게 온 앞 답은 버리고 뒤의 것을 기다린다 — 뒤에 저장한 줄이 고치기 전 모습으로 돌아갔다(걷기 01-02)
let no = 0, job: Promise<boolean> = Promise.resolve(false);
const loadOrg = (app: App): Promise<boolean> => job = readOrg(app, ++no);
const readOrg = async (app: App, n: number): Promise<boolean> => {
  S.ws = app.ws; S.loading = true;
  let ok = false;
  try { const d = await api<Org>("orgList"); if (n !== no) return job; S.org = d; S.err = ""; SAVED.clear(); ok = true; } catch (e) { if (n !== no) return job; if (S.org) toast(errMsg(e), "bad"); else S.err = errMsg(e); }
  S.loading = false;
  app.redraw();
  return ok;
};

/** 선생님을 이름만 넣고 바로 추가(옛 사이트처럼 두 번에 — 찾기 시험 A48). 나머지 칸은 [고치기]에서. 창으로 넣는 [+ 추가]는 그대로 */
const KEYS = sendKeys(); // 추가의 화면 열쇠: 답만 잃은 뒤 고쳐서 다시 넣으면 서버가 앞서 들어간 줄을 고친다(둘이 되지 않게)
const Q = { name: "", busy: false, keys: lostKeys(KEYS), lost: [] as { name: string; n: number }[] }, L = longCells("staff-quick", { name: ["선생님 이름은", 40] });
const staffNamed = (name: string) => (S.org?.staff ?? []).filter((x) => x.name === name).length;
/** 답을 못 받은 추가가 들어갔는지 목록을 새로 읽어 본다. 보이면 그 추가는 끝난 것 — 이 칸은 창이 아니라 늘 떠 있어, 다음에 쓰는 이름은 고친 이름이 아니라 다음 선생님일 수 있다
 *  (앞 선생님의 이름이 바뀌지 않게 새로 시작). 돌려줌: 들어간 이름 · 안 보이면 "" · 목록을 못 읽으면 null */
async function landed(app: App): Promise<string | null> {
  if (!await loadOrg(app)) return null;
  const x = Q.lost.find((l) => staffNamed(l.name) > l.n);
  if (!x) return "";
  Q.lost = []; Q.keys = lostKeys(KEYS);
  if (Q.name.trim() === x.name) Q.name = "";
  toast(`${x.name} 선생님은 추가되었습니다(답만 끊겼습니다). 이름이 틀렸으면 그 줄의 [고치기]에서 고칩니다.`, "ok");
  return x.name;
}
async function quickStaff(app: App): Promise<void> {
  const name = Q.name.trim();
  if (Q.busy) return;
  if (!name) { toast("추가할 선생님 이름을 쓰세요.", "bad"); return; }
  Q.busy = true; app.redraw();
  const b = { name, subjects: [], active: true };
  if (Q.lost.length) { const x = await landed(app); if (x === null || x === name) { Q.busy = false; app.redraw(); return; } }
  const n = staffNamed(name);
  try {
    await api("staffSave", { ...b, ...Q.keys.of(b) });
    Q.keys.done(b); Q.lost = []; Q.name = ""; toast(`${name} 선생님을 추가했습니다. 센터·과목은 그 줄의 [고치기]에서 넣습니다.`, "ok"); await loadOrg(app);
  } catch (e) {
    Q.keys.lost(b, refused(e)); toast(errMsg(e), "bad");
    if (!refused(e)) { Q.lost.push({ name, n }); await landed(app); }
  }
  Q.busy = false; app.redraw();
}
const quickRow = (app: App): TemplateResult => html`<form style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px" @submit=${(e: Event) => { e.preventDefault(); if (!stillLong((e.currentTarget as HTMLElement).querySelector("input"))) void quickStaff(app); }}>
    <input aria-label="추가할 선생님 이름" placeholder="선생님 이름" data-max="40" aria-invalid=${L.bad("name")} style="flex:0 1 220px;min-width:0;margin:0" ?readonly=${Q.busy} .value=${live(Q.name)} @input=${(e: Event) => { Q.name = (e.target as HTMLInputElement).value; L.input("name", Q.name, app.redraw); }}>
    <button class="btn" type="submit" data-act="staff-quick" ?disabled=${Q.busy}>이름만 넣고 바로 추가</button>
    ${L.bad("name") === "true" ? html`<div style="flex:1 0 100%">${L.why("name")}</div>` : nothing}</form>`;

export function orgMain(app: App): TemplateResult {
  const o = S.org;
  const ws = app.me.workspaces.find((w) => w.id === app.ws)?.name ?? "";
  if (!o) return html`${head({ title: "센터·학교·선생님" })}${S.err ? html`<div class="content">${failHere(S.err, () => { S.ws = ""; S.err = ""; app.redraw(); })}</div>` : html`<div class="loading">불러오는 중…</div>`}`;
  const cn = (id: number | null) => o.centers.find((c) => c.id === id)?.name ?? "-";
  const use = (a: boolean) => a ? "지금 씀" : html`<span class="chip">안 씀</span>`;
  // 명부 셋은 표(항목 117 짜임 글 27 승인 msg_cf40a2eaba08): 줄 누르기 대신 끝 칸 [고치기]. 칸 = 이름 · 그 명부의 구분 · 사용 · 고치기
  const edit = (kind: OrgKind, r: OrgCenter | OrgSchool | OrgStaff) => html`<td><button class="btn sm" aria-label=${`${r.name} 고치기`} ?disabled=${SAVED.waiting(`${kind}:${r.id}`)} @click=${() => void reEdit(app, kind, r.id)}>${SAVED.waiting(`${kind}:${r.id}`) ? "여는 중…" : "고치기"}</button></td>`;
  const card = (kind: OrgKind, heads: string[], rows: TemplateResult[], empty: string) => html`<div class="card" data-org=${kind}>
    <div class="ch"><h3>${KO[kind]}</h3><div class="sp"></div><button class="btn sm" @click=${() => editOrg(app, kind, null)}>${kind === "staff" ? "+ 선생님 추가" : "+ 추가"}</button></div>
    <div class="cb">${kind === "staff" ? quickRow(app) : nothing}${rows.length ? html`<div class="tbox"><table class="t" aria-label=${`${KO[kind]} 목록`}><thead><tr>${heads.map((h) => html`<th ?data-wrap=${h === "비고"}>${h}</th>`)}<th>사용</th><th>고치기</th></tr></thead>
      <tbody>${rows}</tbody></table></div>` : html`<div class="note org-empty">${empty}</div>`}</div></div>`;
  return html`${head({ title: "센터·학교·선생님", chips: html`<span class="chip">${ws} 것만 보입니다</span>` })}
  <div class="content org-grid">
    ${card("center", ["센터", "구분"], o.centers.map((c) => html`<tr><td>${c.name}</td><td class="nw">${c.kind === "past" ? html`<span class="chip">과거 자료용</span>` : "지금 센터"}</td><td class="nw">${use(c.active)}</td>${edit("center", c)}</tr>`),
      "등록된 센터가 없습니다. [+ 추가]를 눌러 센터를 등록하세요.")}
    ${card("school", ["학교", "학교급", "센터"], o.schools.map((s) => html`<tr><td>${s.name}</td><td class="nw">${LEVEL_KO[s.level] ?? s.level}</td><td class="nw">${cn(s.center_id)}</td><td class="nw">${use(s.active)}</td>${edit("school", s)}</tr>`),
      "등록된 학교가 없습니다. [+ 추가]를 눌러 학교를 등록하면 학생 정보와 내신에서 고를 수 있습니다.")}
    ${card("staff", ["선생님", "직함", "센터", "과목", "이메일(구글 계정)", "연락처", "비고"], o.staff.map((s) => html`<tr><td>${s.name}</td><td>${s.title || "-"}</td><td>${s.center_id ? cn(s.center_id) : "-"}</td><td>${s.subjects.join("·") || "-"}</td>
      <td>${s.email || "-"}</td><td>${s.phone || "-"}</td><td data-wrap style="max-width:280px">${s.memo || "-"}</td><td class="nw">${use(s.active)}</td>${edit("staff", s)}</tr>`),
      "등록된 선생님이 없습니다. [+ 선생님 추가]를 눌러 선생님을 등록하세요.")}
  </div>`;
}

/** 다른 창(또는 다른 분)이 먼저 바꾸거나 지워 거절된 저장(SV2). 내신 성적이 있어 센터·학교급을 못 바꾸는 409 는 일반 거절로 본다 */
const isChanged = (e: unknown) => e instanceof ApiError && e.code === "conflict" && /^(다른 창|그사이)/.test(e.message);

/** 줄의 [고치기]: 방금 저장한 줄이면 새 명부가 온 뒤의 값으로 연다 */
const reEdit = (app: App, kind: OrgKind, id: number | string): Promise<void> => SAVED.open(`${kind}:${id}`, () => (S.loading ? job : loadOrg(app)), app.redraw, () => {
  const r = (S.org?.[LIST[kind]] as (OrgCenter | OrgSchool | OrgStaff)[] | undefined)?.find((x) => x.id === id);
  if (r) editOrg(app, kind, r); else toast(`이미 삭제된 ${KO[kind]}입니다.`, "bad");
});

function editOrg(app: App, kind: OrgKind, cur: OrgCenter | OrgSchool | OrgStaff | null): void {
  const o = S.org!;
  const f: Record<string, unknown> = cur ? { ...cur } : { active: true, level: "고", subjects: [] };
  const title = KO[kind] + (cur ? " 고치기" : " 추가");
  let err: FormErr | null = null, changed = "", busy = false;
  const keys = lostKeys(KEYS);
  const bad = (k: string) => ({ inv: err?.field === k ? "true" : "false", st: err?.field === k ? BAD : "" });
  const inp = (k: string, label: string, type = "text", ph = "") => html`<label class="fld"><span>${label}</span><input type=${type} data-f=${k} placeholder=${ph}
    aria-invalid=${bad(k).inv} style=${bad(k).st} .value=${String(f[k] ?? "")}
    @input=${(e: Event) => { f[k] = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, k)}</label>`;
  const save = async (close: () => void, redraw: () => void) => {
    const action = { center: "centerSave", school: "schoolSave", staff: "staffSave" }[kind];
    const subjects = String(Array.isArray(f.subjects) ? f.subjects.join(",") : f.subjects ?? "").split(/[,·\s]+/).filter(Boolean);
    // 편집이면 연 때의 지문(stamp)을 같이 보낸다 — 그사이 바뀌었으면 덮지 않고 거절된다
    const body = { ...f, ...(kind === "staff" ? { subjects } : {}), stamp: cur ? cur.stamp : undefined };
    busy = true; err = null; changed = ""; redraw();
    try {
      try { await api(action, cur ? body : { ...body, ...keys.of(body) }); }
      catch (e) { // 학교 이름: 그 이름으로 적힌 학생이 있으면 서버가 준 글로 한 번 묻고 함께 바꾼다
        if (!(e instanceof ApiError && e.code === "ask_records")) throw e;
        pressEnd(); // 넣은 값을 두고 묻는다 — 화면을 옮겼어도 묻는다
        if (!(await ask("학생의 학교도 함께 바꿀까요?", errMsg(e), "함께 바꾸기"))) { busy = false; redraw(); return; }
        await api(action, { ...body, with_records: true });
      }
      if (!cur) keys.done(body);
      toast("저장했습니다.", "ok"); close(); if (cur) SAVED.add(`${kind}:${cur.id}`); await loadOrg(app); if (kind === "center") await app.reloadMe();
    }
    catch (e) {
      busy = false;
      if (!cur) { if (e instanceof ApiError && e.code === "not_found") keys.done(body); else keys.lost(body, refused(e)); if (e instanceof ApiError && e.code === "conflict") void loadOrg(app); } // 앞서 들어간 줄이 바뀌어 있으면 창 뒤 목록도 새로
      if (isChanged(e)) { changed = errMsg(e); redraw(); showChanged("org-changed"); }
      else { err = formErr(e); redraw(); showErr(title, err); } // 창 뒤에 가리는 알림 대신 창 안에(검수 R-2)
    }
  };
  /** 학교 삭제: 쓰인 적 없는 학교만(서버가 세어 막고 어디에 몇 건인지 알림) */
  const del = async (close: () => void, redraw: () => void) => {
    if (!cur || !(await ask("학교를 삭제할까요?", `'${cur.name}' 학교를 명부에서 삭제합니다. 삭제한 뒤에는 되돌릴 수 없고, 필요하면 [+ 추가]로 다시 넣습니다. 이 학교를 쓰는 학생 · 성적 · 기출 분석 · 입시 자료가 하나라도 있으면 삭제되지 않습니다.`, "삭제"))) return;
    busy = true; err = null; changed = ""; redraw();
    try { const r = await api<{ gone?: boolean }>("schoolDelete", { id: cur.id, stamp: cur.stamp }); toast(r.gone ? "이미 삭제된 학교입니다." : "삭제했습니다.", "ok"); close(); SAVED.add(`${kind}:${cur.id}`); await loadOrg(app); }
    catch (e) { busy = false; if (isChanged(e)) { changed = errMsg(e); redraw(); showChanged("org-changed"); } else { err = formErr(e); redraw(); showErr(title, err); } }
  };
  /** 명부를 새로 받고 그 항목의 지금 값으로 창을 다시 연다. 못 받았으면 창을 그대로(고치던 값 유지), 그사이 지워졌으면 닫고 알린다 */
  let shut = false; // 기다리는 사이 창을 닫았거나 화면을 옮겼으면 다시 열지 않는다(142번)
  const reopen = async (close: () => void, redraw: () => void) => {
    const ok = await loadOrg(app); if (shut) return;
    if (!ok) { err = { msg: "명부를 다시 불러오지 못했습니다. 연결을 확인한 뒤 [다시 불러오기]를 다시 눌러 주세요.", field: "" }; redraw(); return; }
    const list: (OrgCenter | OrgSchool | OrgStaff)[] = S.org?.[LIST[kind]] ?? [];
    const fresh = cur ? list.find((x) => x.id === cur.id) : null;
    close();
    if (cur && !fresh) { toast(`이 ${josa(KO[kind], "은")} 그사이 삭제되었습니다. 명부를 다시 불러왔습니다.`, "bad"); return; }
    if (fresh) editOrg(app, kind, fresh);
  };
  // 연 때의 값: 고친 채 [취소]·Esc·바깥 누르기로 닫으면 한 번 묻는다(공용 창 dirty)
  const snap = JSON.stringify(f);
  openDialog(title, (close, redraw, cancel) => html`<div class="db">${changedBox("org-changed", changed, () => reopen(close, redraw))}${topMsg(err)}<div class="form">
      ${inp("name", "이름 (40자까지)")}
      ${kind === "school" ? html`<label class="fld"><span>학교급</span><select @change=${(e: Event) => { f.level = (e.target as HTMLSelectElement).value; }}>
          ${["초", "중", "고"].map((l) => html`<option .selected=${live(f.level === l)}>${l}</option>`)}</select></label>
        <label class="fld"><span>센터</span><select @change=${(e: Event) => { f.center_id = (e.target as HTMLSelectElement).value || null; }}>
          <option value="">(없음)</option>${o.centers.filter((c) => c.kind !== "past" || c.id === f.center_id).map((c) => html`<option value=${String(c.id)} .selected=${live(Number(f.center_id) === c.id)}>${c.name}</option>`)}</select></label>` : nothing}
      ${kind === "staff" ? html`<label class="fld"><span>소속 센터</span><select aria-label="소속 센터" @change=${(e: Event) => { f.center_id = (e.target as HTMLSelectElement).value || null; }}>
          <option value="">(없음)</option>${o.centers.filter((c) => (c.active && c.kind !== "past") || c.id === f.center_id).map((c) => html`<option value=${String(c.id)} .selected=${live(Number(f.center_id) === c.id)}>${c.name}</option>`)}</select></label>
        ${inp("title", "직함 (20자까지, 예: 팀장)")}<div class="fld">${inp("email", "이메일(구글 계정 · 선택)")}<div class="note" data-testid="no-cell-note">실전특강: 이 학기 시간표에 맡은 칸이 하나도 없으면 맡은 반 제한 없이 모든 반을 고칠 수 있습니다.</div></div>${inp("phone", "연락처 (30자까지)", "tel", "010-0000-0000")}
        <label class="fld"><span>과목(쉼표로 구분, 한 과목 20자·10개까지)</span><input data-f="subjects" aria-invalid=${bad("subjects").inv} style=${bad("subjects").st}
          .value=${Array.isArray(f.subjects) ? f.subjects.join(", ") : String(f.subjects ?? "")} @input=${(e: Event) => { f.subjects = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, "subjects")}</label>
        <label class="fld full"><span>비고 (500자까지)</span><textarea ${grow()} data-f="memo" aria-invalid=${bad("memo").inv} style=${bad("memo").st}
          .value=${String(f.memo ?? "")} @input=${(e: Event) => { f.memo = (e.target as HTMLTextAreaElement).value; }}></textarea>${fieldMsg(err, "memo")}</label>` : nothing}
      ${kind !== "staff" ? inp("sort", "순서", "number") : nothing}
      <label class="fld"><span>사용</span><span style="display:flex;gap:6px;align-items:center;height:34px"><input type="checkbox" .checked=${f.active !== false}
        @change=${(e: Event) => { f.active = (e.target as HTMLInputElement).checked; redraw(); }}>사용 중</span></label>
      ${kind === "center" && cur?.active && !f.active ? html`<p class="note full" role="status" data-testid="center-off" style="margin:0">'사용 중'을 끄면 이 센터는 고르는 칸에서 빠지고, 이 센터의 내신 성적과 기출 분석이 화면에 보이지 않습니다. 자료는 그대로 남고, 다시 켜면 보입니다.</p>` : nothing}
    </div></div>
    <div class="df">${kind === "school" && cur ? html`<button class="btn bad" ?disabled=${busy} @click=${() => del(close, redraw)}>삭제</button><div class="sp"></div>` : nothing}<button class="btn" @click=${cancel}>취소</button><button class="btn pri" ?disabled=${busy} @click=${() => save(close, redraw)}>저장</button></div>`, { dirty: () => JSON.stringify(f) !== snap, leave: savingLeave(() => busy), lock: () => busy, onClose: () => { shut = true; } });
}
