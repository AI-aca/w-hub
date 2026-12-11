// 관리(원장): 계정·권한 / 센터·학교·강사 / 변경 기록
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { href, markQ, qChanged } from "../../shared/core/route";
import type { AreaDef, Center, Role, Workspace } from "../../shared/core/types";
import { ROLE_KO } from "../../shared/core/types";
import { ask, errMsg, openDialog, toast, ymdhm } from "../../shared/ui/ui";
import { type Col, table, type TableState } from "../../shared/ui/table";
import type { App, View } from "../../shell/app";
import { unknownScreen } from "../../shell/denied";
import { cf, condBar, head, screenNav } from "../../shell/layout";
import { logDetail, logDetailText, logSearchTerms } from "./log_text";
import { grow } from "../../shared/ui/textbox";

interface Mem { workspace_id: string; area: string; role: Exclude<Role, "owner">; center_ids: number[] | null }
interface User { email: string; name: string; is_owner: boolean; status: "approved" | "pending" | "blocked"; created_at: string; last_login: string | null; last_seen: string | null; memberships: Mem[]; stamp: string }
interface Users { users: User[]; areas: AreaDef[]; workspaces: Workspace[]; centers: (Center & { active: boolean })[] }
interface Org { centers: { id: number; name: string; sort: number; active: boolean; kind?: string }[]; schools: { id: number; center_id: number | null; name: string; level: string; sort: number; active: boolean }[]; staff: { id: string; name: string; email: string | null; phone: string; subjects: string[]; memo: string; active: boolean; center_id: number | null }[] }
interface Log { id: number; at: string; email: string; name: string; workspace_id: string | null; area: string | null; action: string; detail: Record<string, unknown> }

const STATUS_KO = { approved: "승인", pending: "승인 대기", blocked: "차단" } as const;
const S = {
  users: null as Users | null, org: null as Org | null, orgWs: "", logs: null as { rows: Log[]; actions: string[] } | null,
  q: "", act: "", tU: { sort: "status", desc: false } as TableState, tL: { sort: "at", desc: true } as TableState,
};

/** 목록을 새로 받음. 받았으면 true(실패면 알림 뒤 false — 부른 쪽이 창을 닫을지 가른다, 검수 R-6) */
const loadUsers = async (app: App): Promise<boolean> => {
  let ok = false;
  try { S.users = await api<Users>("userList"); ok = true; } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
  return ok;
};

// 편집 창의 저장 거절은 창 안에 보인다(검수 R-2): 알림(toast)은 열린 창(<dialog>) 뒤에 가려 안 보인다.
// 서버 문구의 앞머리로 어느 칸인지 가려 그 칸을 빨갛게 하고 바로 아래에 까닭을 적는다. 칸을 모르면 창 맨 위에 적는다.
interface FormErr { msg: string; field: string }
const FIELD_OF: [RegExp, string][] = [
  [/^((센터|학교|강사) )?이름(은|을)/, "name"], [/^메모는/, "memo"], [/^과목/, "subjects"], [/^연락처/, "phone"],
  [/^(이메일|등록된 계정의 이메일)/, "email"],
];
const formErr = (e: unknown): FormErr => { const msg = errMsg(e); return { msg, field: FIELD_OF.find(([re]) => re.test(msg))?.[1] ?? "" }; };
const BAD = "border-color:var(--bad);outline:2px solid var(--bad);outline-offset:-1px";
/** 칸 아래 까닭(그 칸이 틀렸을 때만) */
const fieldMsg = (err: FormErr | null, k: string) => err && err.field === k
  ? html`<small role="alert" data-testid="form-error" data-field=${k} style="color:var(--bad);font-weight:600">${err.msg}</small>` : nothing;
/** 창 맨 위 까닭(어느 칸인지 모를 때) */
const topMsg = (err: FormErr | null) => err && !err.field
  ? html`<div class="card" role="alert" data-testid="form-error" style="margin-bottom:12px;border-color:var(--bad);background:var(--bad-soft)"><div class="cb"><b>${err.msg}</b></div></div>` : nothing;
/** 그려진 뒤 틀린 칸(또는 맨 위 안내)으로 내려 보이게 하고 그 칸에 커서를 둔다 */
const showErr = (dlg: string, err: FormErr) => requestAnimationFrame(() => {
  const d = document.querySelector(`dialog[aria-label="${dlg}"]`);
  const box = d?.querySelector<HTMLElement>("[data-testid=form-error]");
  box?.scrollIntoView({ block: "nearest" });
  if (err.field) d?.querySelector<HTMLElement>(`[data-f="${err.field}"]`)?.focus();
});
const loadOrg = async (app: App) => { S.orgWs = app.ws; try { S.org = await api<Org>("orgList"); } catch (e) { toast(errMsg(e), "bad"); } app.redraw(); };
// 검색은 서버가 기록 원문(영어 칸 이름 등)에서 찾는다. 화면에 보이는 한국어(예: '문항 수'·'수학'·'송도')로도 찾히게
// 그 말에 해당하는 원래 이름들로도 함께 묻고(서버는 그대로), 모은 줄 중 원문이나 화면 글자에 검색어가 있는 줄만 남긴다.
const loadLogs = async (app: App) => {
  try {
    const terms = logSearchTerms(S.q, app.me);
    if (terms.length <= 1) { S.logs = await api("logList", { q: S.q.trim(), filter_action: S.act }); app.redraw(); return; }
    const res = await Promise.all(terms.map((q) => api<{ rows: Log[]; actions: string[] }>("logList", { q, filter_action: S.act })));
    const q = S.q.trim().toLowerCase(), byId = new Map<number, Log>();
    for (const r of res) for (const x of r.rows) byId.set(x.id, x);
    const raw = new Set(res[0].rows.map((x) => x.id)); // 원래 검색어 그대로 서버가 찾은 줄은 늘 남김
    const hit = (r: Log) => raw.has(r.id) || [r.email, r.name, r.action, logDetailText(r.detail, r.area, r.action, app.me)].some((t) => (t ?? "").toLowerCase().includes(q));
    const rows = [...byId.values()].filter(hit).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : b.id - a.id)).slice(0, 500);
    S.logs = { rows, actions: res[0].actions };
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
};

export function adminView(app: App): View {
  const sub = app.route.parts[0] ?? "users";
  const items = [["users", "계정·권한", "shield"], ["org", "센터·학교·강사", "building"], ["logs", "변경 기록", "history"]];
  const pending = S.users?.users.filter((u) => u.status === "pending").length || "";
  // 왼쪽 = 화면 목록 3개(원장 계정만 이 메뉴가 보임)
  const side = screenNav([{ items: items.map(([k, n, ic]) => ({ href: href(app.ws, "admin", k), label: n, icon: ic, on: k === sub, badge: k === "users" ? pending : "" })) }], { label: "관리 화면" });
  // 없는 하위 주소(#/…/admin/xyz)를 말없이 계정 화면으로 보이지 않는다(검수 R-16) — 판정은 shell/denied.ts unknownScreen 하나로
  const missing = unknownScreen("관리", sub, items.map(([k]) => k), { href: href(app.ws, "admin", "users"), label: "계정·권한으로 가기" });
  if (missing) return { side, main: missing };
  let main: TemplateResult;
  if (sub === "org") {
    if (S.orgWs !== app.ws) { S.org = null; void loadOrg(app); }
    main = orgMain(app);
  } else if (sub === "logs") {
    // 검색·종류는 조건 줄에서 고르고 주소(?q=&k=)에 남는다(새로 열어도 그대로, 미리 훑기 ⑨)
    if (qChanged("adminLogs", app.route.q) && ((app.route.q.q ?? "") !== S.q || (app.route.q.k ?? "") !== S.act)) { S.q = app.route.q.q ?? ""; S.act = app.route.q.k ?? ""; S.logs = null; }
    if (!S.logs) void loadLogs(app);
    main = logsMain(app);
  } else {
    if (!S.users) void loadUsers(app);
    main = usersMain(app);
  }
  return { side, main };
}

// 계정·권한 -------------------------------------------------------------
function usersMain(app: App): TemplateResult {
  const d = S.users;
  const aname = (m: Mem) => d?.areas.find((a) => a.workspace_id === m.workspace_id && a.area === m.area)?.name ?? m.area;
  const wname = (id: string) => d?.workspaces.find((w) => w.id === id)?.name ?? id;
  const cols: Col<User>[] = [
    { key: "status", label: "상태", value: (u) => ({ pending: 0, approved: 1, blocked: 2 })[u.status],
      cell: (u) => html`<span class="chip ${u.status === "pending" ? "warn" : u.status === "blocked" ? "bad" : "ok"}">${STATUS_KO[u.status]}</span>` },
    { key: "name", label: "이름", value: (u) => u.name, cell: (u) => html`<b>${u.name || "(이름 없음)"}</b>${u.is_owner ? html` <span class="chip info">원장</span>` : nothing}` },
    { key: "email", label: "이메일", value: (u) => u.email },
    { key: "perm", label: "권한", value: (u) => u.memberships.length,
      cell: (u) => u.is_owner ? "전체" : u.memberships.length ? html`${u.memberships.map((m) => html`<span class="chip" style="margin:1px">${wname(m.workspace_id)} ${aname(m)} ${ROLE_KO[m.role]}</span>`)}` : html`<span class="note">없음</span>` },
    { key: "seen", label: "최근 접속", value: (u) => u.last_seen ?? "", cell: (u) => ymdhm(u.last_seen) },
  ];
  return html`${head({ title: "계정·권한", actions: html`<button class="btn pri" @click=${() => editUser(app, null)}>+ 계정 추가</button>` })}
    <div class="content">
      <p class="note" style="margin-top:0">처음 로그인한 선생님은 '승인 대기'로 들어옵니다. 눌러서 승인하고, 쓸 영역(학생·성적·수업…)과 권한 단계를 정하세요. 한 사람이 여러 영역을 가질 수 있습니다.</p>
      <div class="card" style="overflow:auto">${d ? table(d.users, cols, S.tU, { redraw: app.redraw, onRow: (u) => editUser(app, u) }) : html`<div class="loading">불러오는 중…</div>`}</div>
    </div>`;
}

function editUser(app: App, u: User | null): void {
  const d = S.users;
  if (!d) return;
  const f = {
    email: u?.email ?? "", name: u?.name ?? "", status: (u?.status === "pending" ? "approved" : (u?.status ?? "approved")) as User["status"],
    is_owner: u?.is_owner ?? false,
    mem: new Map<string, Mem>((u?.memberships ?? []).map((m) => [m.workspace_id + "/" + m.area, { ...m }])),
  };
  // 편집 창을 연 때의 계정 지문: 저장할 때 같이 보내, 그사이 다른 창·다른 분이 바꿨으면 서버가 덮지 않고 거절한다(품질 97 재검수 6-1)
  const stamp = u?.stamp ?? "";
  let busy = false, changed = "", err: FormErr | null = null;
  const dlg = u ? "계정 편집" : "계정 추가";
  const row = (a: AreaDef, redraw: () => void) => {
    const k = a.workspace_id + "/" + a.area;
    const m = f.mem.get(k);
    const setRole = (r: Mem["role"] | "") => {
      if (!r) f.mem.delete(k); else f.mem.set(k, { workspace_id: a.workspace_id, area: a.area, role: r, center_ids: m?.center_ids ?? null });
      redraw();
    };
    const cens = d.centers.filter((c) => c.workspace_id === a.workspace_id && c.active && c.kind !== "past"); // 과거 자료용 센터는 권한 범위로 못 고름
    const togC = (id: number | null) => {
      if (!m) return;
      if (id == null) m.center_ids = null;
      else {
        const s = new Set(m.center_ids ?? []);
        if (s.has(id)) s.delete(id); else s.add(id);
        m.center_ids = s.size ? [...s] : null;
      }
      redraw();
    };
    return html`<div class="perm-row" data-area=${a.area}>
      <div><b>${a.name}</b>${a.ready ? nothing : html`<span class="chip" title="아직 위쪽 메뉴에 나오지 않는 영역입니다. 권한은 미리 줄 수 있습니다.">메뉴에 안 보임</span>`}</div>
      <div class="seg" role="group" aria-label=${a.name + " 권한"}>${(["", "viewer", "editor", "admin"] as const).map((r) => html`
        <button type="button" class=${(m?.role ?? "") === r ? "on" : ""} @click=${() => setRole(r)}>${r ? ROLE_KO[r] : "없음"}</button>`)}</div>
      <div class="cens">${a.uses_centers && m ? html`<button type="button" class=${m.center_ids ? "" : "on"} @click=${() => togC(null)}>전체 센터</button>
        ${cens.map((c) => html`<button type="button" class=${m.center_ids?.includes(c.id) ? "on" : ""} @click=${() => togC(c.id)}>${c.name}</button>`)}` : nothing}</div>
    </div>`;
  };
  const save = async (close: () => void, redraw: () => void) => {
    busy = true; err = null; redraw();
    try {
      await api("userSave", { email: f.email, name: f.name, status: f.status, is_owner: f.is_owner, memberships: [...f.mem.values()], stamp });
      toast("저장했습니다. 다음 접속부터 바뀐 권한이 적용됩니다.", "ok");
      close();
      await loadUsers(app);
      if (f.email === app.me.user.email) await app.reloadMe();
    } catch (e) {
      busy = false;
      fail(e, redraw);
    }
  };
  /** 거절 까닭을 창 안에 남김. 다른 창이 먼저 바꾼 것이면 [새로 불러오기] 안내(창 맨 위) */
  const fail = (e: unknown, redraw: () => void) => {
    if (e instanceof ApiError && e.code === "user_changed") {
      changed = errMsg(e); err = null; redraw();
      requestAnimationFrame(() => document.querySelector("[data-testid=user-changed]")?.scrollIntoView({ block: "nearest" }));
    } else { err = formErr(e); redraw(); showErr(dlg, err); }
  };
  /** 다른 창에서 바뀐 계정: 목록을 새로 받고 그 계정의 지금 값으로 편집 창을 다시 연다.
   *  못 받았으면 창을 닫지 않고(고치던 값이 남게) 안내, 그사이 지워졌으면 창을 닫고 알린다(검수 R-6) */
  const reopen = async (close: () => void, redraw: () => void) => {
    if (!(await loadUsers(app))) { err = { msg: "목록을 새로 불러오지 못했습니다. 연결을 확인한 뒤 [새로 불러오기]를 다시 눌러 주세요.", field: "" }; redraw(); return; }
    const fresh = S.users?.users.find((x) => x.email === (u?.email ?? f.email.trim().toLowerCase()));
    close();
    if (u && !fresh) { toast("이 계정은 그사이 삭제되었습니다. 목록을 새로 불러왔습니다.", "bad"); return; }
    editUser(app, fresh ?? null);
  };
  const del = async (close: () => void, redraw: () => void) => {
    if (!u || !(await ask("계정 삭제", `${u.email} 계정을 삭제할까요? 이 사람이 입력한 자료는 남습니다.`, "삭제"))) return;
    // 창을 연 뒤 다른 창이 이 계정을 바꿨으면 서버가 지우지 않고 알린다(검수 R-13)
    try { await api("userDelete", { email: u.email, stamp }); toast("삭제했습니다.", "ok"); close(); await loadUsers(app); } catch (e) { fail(e, redraw); }
  };
  openDialog(dlg, (close, redraw) => html`<div class="db">
      ${changed ? html`<div class="card" role="alert" data-testid="user-changed" style="margin-bottom:12px;border-color:var(--bad);background:var(--bad-soft)"><div class="cb">
        <b>${changed}</b><div style="margin-top:8px"><button class="btn pri" @click=${() => reopen(close, redraw)}>새로 불러오기</button></div></div></div>` : nothing}
      ${topMsg(err)}
      <div class="form">
        <label class="fld"><span>이메일(구글 계정)</span><input data-f="email" aria-invalid=${err?.field === "email" ? "true" : "false"} style=${err?.field === "email" ? BAD : ""}
          .value=${f.email} ?disabled=${!!u} @input=${(e: Event) => { f.email = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, "email")}</label>
        <label class="fld"><span>이름 (60자까지)</span><input data-f="name" aria-invalid=${err?.field === "name" ? "true" : "false"} style=${err?.field === "name" ? BAD : ""}
          .value=${f.name} @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, "name")}</label>
        <label class="fld"><span>상태</span><select aria-label="상태" @change=${(e: Event) => { f.status = (e.target as HTMLSelectElement).value as User["status"]; }}>
          ${(["approved", "pending", "blocked"] as const).map((s) => html`<option value=${s} ?selected=${f.status === s}>${STATUS_KO[s]}</option>`)}</select></label>
        <label class="fld"><span>원장 권한</span><span style="display:flex;gap:6px;align-items:center;height:34px"><input type="checkbox" .checked=${f.is_owner}
          @change=${(e: Event) => { f.is_owner = (e.target as HTMLInputElement).checked; redraw(); }}>모든 영역·관리 메뉴</span></label>
      </div>
      ${f.is_owner ? html`<p class="note">원장은 모든 영역을 다 씁니다.</p>` : d.workspaces.map((w) => html`<div class="perm-ws" data-ws=${w.id}><h4>${w.name}</h4>
        ${d.areas.filter((a) => a.workspace_id === w.id).map((a) => row(a, redraw))}</div>`)}
      <p class="note" style="margin-bottom:0">열람 = 보기만 · 입력 = 입력·수정 · 관리 = 보관·설정까지. 센터를 고르면 그 센터 학생만 보입니다.</p>
    </div>
    <div class="df">${u ? html`<button class="btn bad" style="margin-right:auto" @click=${() => del(close, redraw)}>삭제</button>` : nothing}
      <button class="btn" @click=${close}>취소</button><button class="btn pri" ?disabled=${busy} @click=${() => save(close, redraw)}>저장</button></div>`);
}

// 센터·학교·강사 ----------------------------------------------------------
function orgMain(app: App): TemplateResult {
  const o = S.org;
  const ws = app.me.workspaces.find((w) => w.id === app.ws)?.name ?? "";
  if (!o) return html`${head({ title: "센터·학교·강사" })}<div class="loading">불러오는 중…</div>`;
  const cn = (id: number | null) => o.centers.find((c) => c.id === id)?.name ?? "—";
  const off = (a: boolean) => a ? nothing : html` <span class="chip">사용 안 함</span>`;
  return html`${head({ title: "센터·학교·강사", chips: html`<span class="chip">${ws} 것만 보입니다</span>` })}
  <div class="content" style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:start">
    <div class="card"><div class="ch"><h3>센터</h3><div class="sp"></div><button class="btn sm" @click=${() => editOrg(app, "center", null)}>+ 추가</button></div>
      <div class="cb" style="padding:4px 8px">${o.centers.map((c) => html`<a class="item" @click=${() => editOrg(app, "center", c)}>${c.name}${off(c.active)}${c.kind === "past" ? html` <span class="chip">과거 자료용</span>` : nothing}</a>`)}</div></div>
    <div class="card"><div class="ch"><h3>학교</h3><div class="sp"></div><button class="btn sm" @click=${() => editOrg(app, "school", null)}>+ 추가</button></div>
      <div class="cb" style="padding:4px 8px">${o.schools.length ? o.schools.map((s) => html`<a class="item" @click=${() => editOrg(app, "school", s)}>${s.name}${off(s.active)}<small>${s.level} · ${cn(s.center_id)}</small></a>`) : html`<div class="note" style="padding:8px">내신 자료를 옮겨 올 때 함께 채워집니다.</div>`}</div></div>
    <div class="card"><div class="ch"><h3>강사</h3><div class="sp"></div><button class="btn sm" @click=${() => editOrg(app, "staff", null)}>+ 추가</button></div>
      <div class="cb" style="padding:4px 8px">${o.staff.length ? o.staff.map((s) => html`<a class="item" @click=${() => editOrg(app, "staff", s)}>${s.name}${off(s.active)}<small>${[s.center_id ? cn(s.center_id) : "", s.subjects.join("·")].filter(Boolean).join(" · ")}</small></a>`) : html`<div class="note" style="padding:8px">실전특강 강사 명단을 옮겨 올 때 함께 채워집니다.</div>`}</div></div>
  </div>`;
}

type OrgKind = "center" | "school" | "staff";
function editOrg(app: App, kind: OrgKind, cur: Record<string, unknown> | null): void {
  const o = S.org!;
  const f: Record<string, unknown> = cur ? { ...cur } : { active: true, level: "고", subjects: [] };
  const title = { center: "센터", school: "학교", staff: "강사" }[kind] + (cur ? " 편집" : " 추가");
  let err: FormErr | null = null;
  const bad = (k: string) => ({ inv: err?.field === k ? "true" : "false", st: err?.field === k ? BAD : "" });
  const inp = (k: string, label: string, type = "text") => html`<label class="fld"><span>${label}</span><input type=${type} data-f=${k}
    aria-invalid=${bad(k).inv} style=${bad(k).st} .value=${String(f[k] ?? "")}
    @input=${(e: Event) => { f[k] = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, k)}</label>`;
  const save = async (close: () => void, redraw: () => void) => {
    const action = { center: "centerSave", school: "schoolSave", staff: "staffSave" }[kind];
    const body = kind === "staff" ? { ...f, subjects: String(Array.isArray(f.subjects) ? f.subjects.join(",") : f.subjects ?? "").split(/[,·\s]+/).filter(Boolean) } : f;
    err = null; redraw();
    try { await api(action, body); toast("저장했습니다.", "ok"); close(); await loadOrg(app); if (kind === "center") await app.reloadMe(); }
    catch (e) { err = formErr(e); redraw(); showErr(title, err); } // 창 뒤에 가리는 알림 대신 창 안에(검수 R-2)
  };
  openDialog(title, (close, redraw) => html`<div class="db">${topMsg(err)}<div class="form">
      ${inp("name", "이름 (40자까지)")}
      ${kind === "school" ? html`<label class="fld"><span>학교급</span><select @change=${(e: Event) => { f.level = (e.target as HTMLSelectElement).value; }}>
          ${["초", "중", "고"].map((l) => html`<option ?selected=${f.level === l}>${l}</option>`)}</select></label>
        <label class="fld"><span>센터</span><select @change=${(e: Event) => { f.center_id = (e.target as HTMLSelectElement).value || null; }}>
          <option value="">(없음)</option>${o.centers.filter((c) => c.kind !== "past" || c.id === f.center_id).map((c) => html`<option value=${String(c.id)} ?selected=${f.center_id === c.id}>${c.name}</option>`)}</select></label>` : nothing}
      ${kind === "staff" ? html`<label class="fld"><span>소속 센터</span><select aria-label="소속 센터" @change=${(e: Event) => { f.center_id = (e.target as HTMLSelectElement).value || null; }}>
          <option value="">(없음)</option>${o.centers.filter((c) => (c.active && c.kind !== "past") || c.id === f.center_id).map((c) => html`<option value=${String(c.id)} ?selected=${Number(f.center_id) === c.id}>${c.name}</option>`)}</select></label>
        ${inp("email", "연결할 계정 이메일(선택)")}${inp("phone", "연락처 (30자까지)")}
        <label class="fld"><span>과목(쉼표로 구분, 한 과목 20자·10개까지)</span><input data-f="subjects" aria-invalid=${bad("subjects").inv} style=${bad("subjects").st}
          .value=${Array.isArray(f.subjects) ? f.subjects.join(", ") : String(f.subjects ?? "")} @input=${(e: Event) => { f.subjects = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, "subjects")}</label>
        <label class="fld full"><span>메모 (500자까지)</span><textarea ${grow()} data-f="memo" aria-invalid=${bad("memo").inv} style=${bad("memo").st}
          .value=${String(f.memo ?? "")} @input=${(e: Event) => { f.memo = (e.target as HTMLTextAreaElement).value; }}></textarea>${fieldMsg(err, "memo")}</label>` : nothing}
      ${kind !== "staff" ? inp("sort", "순서", "number") : nothing}
      <label class="fld"><span>사용</span><span style="display:flex;gap:6px;align-items:center;height:34px"><input type="checkbox" .checked=${f.active !== false}
        @change=${(e: Event) => { f.active = (e.target as HTMLInputElement).checked; }}>사용 중</span></label>
    </div></div>
    <div class="df"><button class="btn" @click=${close}>취소</button><button class="btn pri" @click=${() => save(close, redraw)}>저장</button></div>`);
}

// 변경 기록 ---------------------------------------------------------------
function logsMain(app: App): TemplateResult {
  const l = S.logs;
  const cols: Col<Log>[] = [
    { key: "at", label: "시각", value: (r) => r.at, cell: (r) => ymdhm(r.at) },
    { key: "who", label: "누가", value: (r) => r.name || r.email, cell: (r) => html`${r.name || r.email}<div class="note">${r.name ? r.email : ""}</div>` },
    { key: "action", label: "무엇을", value: (r) => r.action, cell: (r) => html`<b>${r.action}</b>` },
    { key: "detail", label: "내용", value: (r) => JSON.stringify(r.detail), cell: (r) => html`<span class="note" style="word-break:break-word">${logDetail(r.detail, r.area, r.action, app.me)}</span>` },
  ];
  const pick = () => { markQ("adminLogs", { q: S.q.trim(), k: S.act }); void loadLogs(app); };
  const cond = condBar(app, { summary: [S.q.trim() ? `검색: ${S.q.trim()}` : "", S.act || "전체 종류"].filter(Boolean).join(" · "), body: html`
    ${cf(html`<input class="sel" type="search" aria-label="검색" placeholder="이름·이메일·내용 검색" .value=${S.q} @change=${(e: Event) => { S.q = (e.target as HTMLInputElement).value; pick(); }}>`)}
    ${cf(html`<select class="sel" aria-label="종류" @change=${(e: Event) => { S.act = (e.target as HTMLSelectElement).value; pick(); }}>
      <option value="">전체 종류</option>${(l?.actions ?? []).map((a) => html`<option ?selected=${a === S.act}>${a}</option>`)}</select>`)}` });
  return html`${head({ title: "변경 기록", cond, chips: html`<span class="chip">최근 500건</span>` })}<div class="content">
    <div class="card" style="overflow:auto">${l ? table(l.rows, cols, S.tL, { redraw: app.redraw }) : html`<div class="loading">불러오는 중…</div>`}</div></div>`;
}
