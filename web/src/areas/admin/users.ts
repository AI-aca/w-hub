// 관리 › 계정·권한: 계정 목록 · 계정 추가/편집 창(영역 권한 · 마지막 승인 원장 보호 SV6 · 동시 수정 [다시 불러오기])
import { PUSH_AREA } from "../../shared/ui/homepage_push";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { areaKo, areaRank, MENUS } from "../../shared/core/menu";
import { href } from "../../shared/core/route";
import type { AreaDef, Center, Role, Workspace } from "../../shared/core/types";
import { ROLE_KO } from "../../shared/core/types";
import { refused } from "../../shared/ui/save_state";
import { ask, dtcell, errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type Col, table, type TableState } from "../../shared/ui/table";
import type { App } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { head } from "../../shell/layout";
import { BAD, changedBox, fieldMsg, type FormErr, formErr, showChanged, showErr, topMsg } from "./form";
import { savedRows } from "./saved_rows";
import "./admin.css";

interface Mem { workspace_id: string; area: string; role: Exclude<Role, "owner">; center_ids: number[] | null }
interface User { email: string; name: string; is_owner: boolean; status: "approved" | "pending" | "blocked"; created_at: string; last_login: string | null; last_seen: string | null; memberships: Mem[]; stamp: string }
interface Users { users: User[]; areas: AreaDef[]; workspaces: Workspace[]; centers: (Center & { active: boolean })[] }

const STATUS_KO = { approved: "승인", pending: "승인 대기", blocked: "차단" } as const;
// loading = 처음 읽는 중(그리기마다 다시 부르지 않게) · err = 처음 읽기 실패(받은 자료가 없을 때만 — 그 자리에 까닭 + [다시 시도], #161)
// open = 권한 칸에서 펼친 '계정|작업공간'(H6)
const S = { users: null as Users | null, t: { sort: "status", desc: false } as TableState, loading: false, err: "", open: new Set<string>() };

/** 승인 대기 수(왼쪽 화면 목록 배지) */
export const pendingCount = (): number | "" => S.users?.users.filter((u) => u.status === "pending").length || "";
/** 처음 열 때, 그리고 다른 화면에 갔다가 다시 들어올 때 받는다(그사이 다른 분이 넣거나 고친 계정이 새로 고칠 때까지 안 보였다). 다시 받는 동안은 앞 목록을 그대로 보인다 */
const SEEN = newSeen(), SAVED = savedRows();
export const ensureUsers = (app: App): void => { const back = cameBack(SEEN); if (!S.loading && (S.users ? back : !S.err)) void loadUsers(app); };

/** 목록을 새로 받음. 받았으면 true(실패면 알림 뒤 false — 부른 쪽이 창을 닫을지 가른다, 검수 R-6) */
//   잇달아 저장하면 목록도 겹쳐 받는다. 늦게 온 앞 답은 버리고 뒤의 것을 기다린다 — 뒤에 저장한 줄이 고치기 전 모습으로 돌아갔다(걷기 01-02)
let no = 0, job: Promise<boolean> = Promise.resolve(false);
const loadUsers = (app: App): Promise<boolean> => job = readUsers(app, ++no);
const readUsers = async (app: App, n: number): Promise<boolean> => {
  let ok = false;
  S.loading = true;
  try { const d = await api<Users>("userList"); if (n !== no) return job; S.users = d; S.err = ""; SAVED.clear(); ok = true; } catch (e) { if (n !== no) return job; if (S.users) toast(errMsg(e), "bad"); else S.err = errMsg(e); }
  S.loading = false;
  app.redraw();
  return ok;
};

/** 홈 할 일의 승인 대기 줄에서 옴(?at=신청 시각): 그 계정 창을 바로 연다(홈 → 승인 두 번에 — 찾기 시험 A46). 주소에서는 지워 새로 고침 · [뒤로]에 다시 열리지 않게.
 *  앞서 받은 목록에 없으면(그 뒤에 신청함) 한 번 새로 받아 본다 */
let asked = 0, again = false;
export function openAsked(app: App): void {
  const at = Number(app.route.q.at) || 0;
  if (at) { delete app.route.q.at; history.replaceState(history.state, "", href(app.ws, "admin", "users")); asked = at; again = !!S.users; }
  if (!asked || !S.users || S.loading) return;
  const u = S.users.users.find((x) => x.status === "pending" && new Date(x.created_at).getTime() === asked);
  if (!u && again) { again = false; void loadUsers(app); return; }
  asked = 0;
  if (u) queueMicrotask(() => editUser(app, u)); else toast("이미 처리된 신청입니다.");
}

export function usersMain(app: App): TemplateResult {
  const d = S.users;
  const aname = (m: Mem) => areaKo(m.area, d?.areas.find((a) => a.workspace_id === m.workspace_id && a.area === m.area)?.name);
  // 권한 칩·권한 표의 영역 차례 = 위 띠 메뉴 차례(menu.ts 한 곳), 같은 메뉴 안은 DB 차례
  const wsAt = (id: string) => d?.workspaces.findIndex((w) => w.id === id) ?? 0;
  const memOrder = (ms: Mem[]) => [...ms].sort((a, b) => wsAt(a.workspace_id) - wsAt(b.workspace_id) || areaRank(a.area) - areaRank(b.area));
  // 권한 칩: 작업공간마다 칸 하나(칸 하나에 누르는 것 하나 — 총괄 msg_8d4680aa2bfc, 머리 = 작업공간 이름 + 권한). 한 단계뿐이면 '모든 메뉴 관리'(그 작업공간 영역 전부)
  //   또는 '관리 n곳'(하나뿐이면 그 이름 '모의고사 입력'), 섞였으면 '관리 3곳 · 입력 2곳 · 열람 1곳'(H6 총괄 결정). 누르면 그 작업공간의 칩 전체를 펼친다
  const permCell = (u: User, ws: string) => {
    const own = memOrder(u.memberships).filter((m) => m.workspace_id === ws), ms = own.filter((m) => m.area !== PUSH_AREA), push = own.length > ms.length; // 홈페이지 보내기는 영역이 아니라 따로 켜는 권한 — 요약 끝에 따로 적음
    if (!own.length) return html`<span class="note">없음</span>`;
    const k = `${u.email}|${ws}`, open = S.open.has(k);
    const n = (r: Mem["role"]) => ms.filter((m) => m.role === r).length;
    const roles = (["admin", "editor", "viewer"] as const).filter((r) => n(r));
    const all = d?.areas.filter((a) => a.workspace_id === ws && a.area !== PUSH_AREA).length ?? 0;
    const sum = roles.length === 1 ? (ms.length === all ? `모든 메뉴 ${ROLE_KO[roles[0]]}` : ms.length === 1 ? `${aname(ms[0])} ${ROLE_KO[roles[0]]}` : `${ROLE_KO[roles[0]]} ${ms.length}곳`) : roles.map((r) => `${ROLE_KO[r]} ${n(r)}곳`).join(" · ");
    return html`<div class="perm-grp"><button type="button" class="chip perm-sum" aria-expanded=${open ? "true" : "false"} title=${open ? "접기" : "메뉴마다 펼쳐 보기"}
      @click=${() => { if (open) S.open.delete(k); else S.open.add(k); app.redraw(); }}>${[sum, push ? "홈페이지 보내기" : ""].filter(Boolean).join(" · ")} ${open ? "▴" : "▾"}</button>
      ${open ? ms.map((m) => html`<span class="chip">${aname(m)} ${ROLE_KO[m.role]}</span>`) : nothing}${open && push ? html`<span class="chip">홈페이지 보내기</span>` : nothing}</div>`;
  };
  const cols: Col<User>[] = [
    { key: "status", label: "상태", value: (u) => ({ pending: 0, approved: 1, blocked: 2 })[u.status],
      cell: (u) => html`<span class="chip ${u.status === "pending" ? "warn" : u.status === "blocked" ? "bad" : "ok"}">${STATUS_KO[u.status]}</span>` },
    { key: "name", label: "이름", left: true, value: (u) => u.name, cell: (u) => html`<b>${u.name || "(이름 없음)"}</b>` },
    { key: "email", label: "이메일", left: true, value: (u) => u.email },
    ...(d?.workspaces ?? []).map((w): Col<User> => ({ key: `perm:${w.id}`, label: `${w.name} 권한`, value: (u) => u.memberships.filter((m) => m.workspace_id === w.id).length,
      cell: (u) => u.is_owner ? html`<span title="원장 계정은 모든 권한이 있습니다">원장</span>` : permCell(u, w.id) })), // 이름 칸에는 이름만, 역할은 권한 칸에(요구 32)
    { key: "seen", label: "최근 접속", value: (u) => u.last_seen ?? "", cell: (u) => dtcell(u.last_seen) },
    // 줄 누르기 대신 끝 칸 [고치기](항목 117 짜임 글 26 승인 msg_cf40a2eaba08)
    { key: "edit", label: "고치기", act: true, value: () => null,
      cell: (u) => html`<button class="btn sm" aria-label=${`${u.name || u.email} 고치기`} ?disabled=${SAVED.waiting(u.email)} @click=${() => void reEdit(app, u.email)}>${SAVED.waiting(u.email) ? "여는 중…" : "고치기"}</button>` },
  ];
  const narrow = ["name", ...(d?.workspaces ?? []).map((w) => `perm:${w.id}`)]; // 좁은 폭 차례(공용 표 opt.narrow): 이름(고정 칸) 다음 작업공간별 권한(H5)
  // 주 단추는 화면에 하나 — 머리의 주 단추 자리(primary, 화면_기준 3-3)
  //   목록(영역·작업공간)을 받기 전에는 창을 그릴 수 없어 누르면 아무 일도 없었다 → 받을 때까지 잠그고 까닭을 알림(관리 걷기 12-22)
  return html`${head({ title: "계정·권한", primary: html`<button class="btn pri" ?disabled=${!d} title=${d ? "" : "계정 목록을 불러오는 중입니다"} @click=${() => editUser(app, null)}>+ 계정 추가</button>` })}
    <div class="content">
      <div class="card">${d ? table(d.users, cols, S.t, { redraw: app.redraw, narrow }) : S.err ? failHere(S.err, () => { S.err = ""; app.redraw(); }) : html`<div class="loading">불러오는 중…</div>`}</div>
    </div>`;
}

/** 원장 보호(SV6): 내 계정이거나 승인된 원장이 이 계정 하나뿐이면 원장 해제·상태 바꾸기·삭제가 서버에서 거절된다 → 창에서 미리 알린다 */
function ownerGuard(app: App, u: User | null, users: User[]): string {
  if (!u) return "";
  if (u.email === app.me.user.email) return "내 계정입니다. 내 원장 권한과 승인 상태는 바꿀 수 없고, 내 계정은 삭제할 수 없습니다.";
  const last = u.is_owner && u.status === "approved" && !users.some((x) => x.email !== u.email && x.is_owner && x.status === "approved");
  return last ? "승인된 원장이 이 계정 하나뿐입니다. 원장 권한을 끄거나 상태를 바꾸거나 삭제하려면 먼저 다른 계정을 원장으로 승인해 주세요." : "";
}

/** 권한 이름(분석 · 수업…)이 위 띠 메뉴 이름과 다르면 그 메뉴를 같이 적는다(찾기 시험 A46 — 어느 화면의 권한인지 모름) */
function menuHint(a: AreaDef): TemplateResult | typeof nothing {
  const names = MENUS.filter((m) => m.areas.includes(a.area)).map((m) => m.name);
  return names.length && !areaKo(a.area, a.name).startsWith(names.join()) ? html`<div class="note" style="word-break:keep-all">메뉴 ${names.join(" · ")}</div>` : nothing;
}

/** 줄의 [고치기]: 방금 저장한 계정이면 새 목록이 온 뒤의 값으로 연다 */
const reEdit = (app: App, email: string): Promise<void> => SAVED.open(email, () => (S.loading ? job : loadUsers(app)), app.redraw, () => {
  const u = S.users?.users.find((x) => x.email === email);
  if (u) editUser(app, u); else toast("이미 삭제된 계정입니다.", "bad");
});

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
  const guard = ownerGuard(app, u, d.users);
  let busy = false, changed = "", err: FormErr | null = null, lastAt = ""; // lastAt = 마지막 센터를 끄려던 영역(그 줄 아래에 까닭)
  // 승인 대기 계정은 상태가 '승인'으로 골라진 채 열린다 — 아직 승인 전이라는 것과 저장해야 승인된다는 것을 단추 · 상태 칸에(찾기 시험 A46)
  const wait = u?.status === "pending";
  const dlg = u ? "계정 고치기" : "계정 추가";
  const row = (a: AreaDef, redraw: () => void) => {
    const k = a.workspace_id + "/" + a.area;
    const m = f.mem.get(k);
    const setRole = (r: Mem["role"] | "") => {
      if (!r) f.mem.delete(k); else f.mem.set(k, { workspace_id: a.workspace_id, area: a.area, role: r, center_ids: m?.center_ids ?? null });
      redraw();
    };
    // 닫은 센터 · 과거 자료용 센터는 새로 못 고르지만, 이 계정에 이미 골라져 있던 것은 보여 끌 수 있게 한다(안 보이는 채 저장에 들어가지 않게)
    const had = u?.memberships.find((x) => x.workspace_id === a.workspace_id && x.area === a.area)?.center_ids ?? [];
    const cens = d.centers.filter((c) => c.workspace_id === a.workspace_id && ((c.active && c.kind !== "past") || had.includes(c.id)));
    const cenKo = (c: (typeof cens)[number]) => `${c.name}${c.kind === "past" ? "(과거 자료)" : c.active ? "" : "(닫음)"}`;
    const togC = (id: number | null) => {
      if (!m) return;
      lastAt = "";
      if (id == null) m.center_ids = null;
      else {
        const s = new Set(m.center_ids ?? []);
        if (s.has(id)) s.delete(id); else s.add(id);
        if (s.size) m.center_ids = [...s]; else lastAt = k; // 마지막 하나는 꺼지지 않는다 — 끄면 모든 센터를 보게 되므로 [전체 센터]는 직접 눌러야 켜진다
      }
      redraw();
    };
    return html`<div class="perm-row" data-area=${a.area}>
      <div><b>${areaKo(a.area, a.name)}</b>${menuHint(a)}${a.ready ? nothing : html`<span class="chip" title="아직 맨 위 메뉴에 나오지 않습니다. 권한은 미리 줄 수 있습니다.">메뉴에 안 보임</span>`}</div>
      <div class="seg" role="group" aria-label=${areaKo(a.area, a.name) + " 권한"}>${(a.area === PUSH_AREA ? ["", "admin"] as const : ["", "viewer", "editor", "admin"] as const).map((r) => html`
        <button type="button" class=${(m?.role ?? "") === r ? "on" : ""} @click=${() => setRole(r)}>${!r ? "없음" : a.area === PUSH_AREA ? "보낼 수 있음" : ROLE_KO[r]}</button>`)}</div>
      <div class="cens">${a.uses_centers && m ? html`<button type="button" class=${m.center_ids ? "" : "on"} @click=${() => togC(null)}>전체 센터</button>
        ${cens.map((c) => html`<button type="button" class=${m.center_ids?.includes(c.id) ? "on" : ""} @click=${() => togC(c.id)}>${cenKo(c)}</button>`)}${lastAt === k && m.center_ids ? html`<span class="note bad" role="alert" data-testid="last-center">센터는 하나 이상 골라야 합니다. 모든 센터를 보게 하려면 [전체 센터]를 누르세요.</span>` : nothing}` : nothing}</div>
    </div>`;
  };
  // 계정 추가의 답만 끊긴 이메일들: 들어갔을 수 있다. 주소를 고쳐 다시 넣으면 앞 주소의 계정이 권한을 가진 채 남으므로 알린다(지우는 것은 사람이)
  const sent = new Set<string>(), mail = () => f.email.trim().toLowerCase();
  const save = async (close: () => void, redraw: () => void) => {
    busy = true; err = null; redraw();
    try {
      await api("userSave", { email: f.email, name: f.name, status: f.status, is_owner: f.is_owner, memberships: [...f.mem.values()], stamp });
      toast("저장했습니다. 바뀐 권한은 바로 적용됩니다(그 선생님 화면의 메뉴도 창으로 돌아오면 따라 바뀝니다).", "ok"); // 서버는 부를 때마다 권한을 새로 읽는다(perm.ts accessMap) — 다시 로그인할 필요 없음(관리 걷기 2)
      close();
      SAVED.add(mail());
      await loadUsers(app);
      const left = [...sent].filter((x) => x !== mail() && S.users?.users.some((y) => y.email === x));
      if (left.length) toast(`앞서 보낸 ${left.join(", ")} 계정도 이미 들어가 있습니다. 잘못 쓴 주소면 그 줄의 [고치기]에서 삭제해 주세요.`, "bad", { keep: true, away: true });
      if (f.email === app.me.user.email) await app.reloadMe();
    } catch (e) {
      busy = false;
      if (!u && !refused(e)) sent.add(mail());
      fail(e, redraw);
    }
  };
  /** 거절 까닭을 창 안에 남김(원장 보호 거절 400 도 창을 닫지 않는다). 다른 창이 먼저 바꾼 것이면 [다시 불러오기] 안내(창 맨 위) */
  const fail = (e: unknown, redraw: () => void) => {
    if (e instanceof ApiError && e.code === "user_changed") { changed = errMsg(e); err = null; redraw(); showChanged("user-changed"); }
    else { err = formErr(e); redraw(); showErr(dlg, err); }
  };
  /** 다른 창에서 바뀐 계정: 목록을 새로 받고 그 계정의 지금 값으로 편집 창을 다시 연다.
   *  못 받았으면 창을 닫지 않고(고치던 값이 남게) 안내, 그사이 지워졌으면 창을 닫고 알린다(검수 R-6) */
  let shut = false; // 기다리는 사이 창을 닫았거나 화면을 옮겼으면 다시 열지 않는다(142번)
  const reopen = async (close: () => void, redraw: () => void) => {
    const ok = await loadUsers(app); if (shut) return;
    if (!ok) { err = { msg: "목록을 다시 불러오지 못했습니다. 연결을 확인한 뒤 [다시 불러오기]를 다시 눌러 주세요.", field: "" }; redraw(); return; }
    const fresh = S.users?.users.find((x) => x.email === (u?.email ?? f.email.trim().toLowerCase()));
    close();
    if (u && !fresh) { toast("이 계정은 그사이 삭제되었습니다. 목록을 다시 불러왔습니다.", "bad"); return; }
    editUser(app, fresh ?? null);
  };
  const del = async (close: () => void, redraw: () => void) => {
    if (!u || busy) return;
    // 지울 수 없는 원장 계정은 확인 창을 띄우지 않고 창 안에서 까닭을 알린다(SV6). 까닭(guard)은 같은 안내 카드 안에 이어서 보인다
    if (guard) { err = { msg: "삭제할 수 없습니다.", field: "" }; redraw(); showErr(dlg, err); return; }
    if (!(await ask("계정 삭제", `${u.email} 계정을 삭제할까요? 이 사람이 입력한 자료는 남습니다.`, "삭제")) || busy) return;
    // 창을 연 뒤 다른 창이 이 계정을 바꿨으면 서버가 지우지 않고 알린다(검수 R-13)
    busy = true; redraw();
    try { await api("userDelete", { email: u.email, stamp }); toast("삭제했습니다.", "ok"); close(); SAVED.add(u.email); await loadUsers(app); } catch (e) { busy = false; fail(e, redraw); } finally { busy = false; redraw(); }
  };
  // 연 때의 값: 고친 채 [취소]·Esc·바깥 누르기로 닫으면 한 번 묻는다(공용 창 dirty)
  const shot = () => JSON.stringify({ ...f, mem: [...f.mem.values()] });
  const snap = shot();
  openDialog(dlg, (close, redraw, cancel) => {
    // 원장 보호 계정을 원장 해제·승인 밖 상태로 바꾸려 하면 안내를 빨갛게(저장해도 거절됨)
    // 원장 보호 계정에서 칸을 모르는 거절(서버 400·삭제 막음)은 따로 쌓지 않고 이 안내 카드 하나에 합친다(검수 낮음 2)
    const merged = !!guard && !!err && !err.field;
    const risky = !!guard && (merged || !f.is_owner || f.status !== "approved");
    return html`<div class="db">
      ${changedBox("user-changed", changed, () => reopen(close, redraw))}
      ${merged ? nothing : topMsg(err)}
      ${guard ? html`<div class="card" data-testid="owner-guard" data-risky=${risky ? "true" : "false"} role=${risky ? "alert" : "note"}
        style=${`margin-bottom:12px;border-color:var(${risky ? "--bad" : "--warn"});background:var(${risky ? "--bad-soft" : "--warn-soft"})`}><div class="cb">
        ${merged ? html`<b data-testid="form-error">${err!.msg}</b><div style="margin-top:4px">${guard}</div>` : html`<b>${guard}</b>`}${risky && !merged ? html`<div style="margin-top:4px">이대로 저장하면 거절됩니다. 원장 권한을 켜고 상태를 '승인'으로 두세요.</div>` : nothing}</div></div>` : nothing}
      <div class="form">
        <label class="fld"><span>이메일(구글 계정)</span><input data-f="email" aria-invalid=${err?.field === "email" ? "true" : "false"} style=${err?.field === "email" ? BAD : ""}
          .value=${f.email} ?disabled=${!!u} @input=${(e: Event) => { f.email = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, "email")}</label>
        <label class="fld"><span>이름 (60자까지)</span><input data-f="name" aria-invalid=${err?.field === "name" ? "true" : "false"} style=${err?.field === "name" ? BAD : ""}
          .value=${f.name} @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; }}>${fieldMsg(err, "name")}</label>
        <label class="fld"><span>상태</span><select aria-label="상태" @change=${(e: Event) => { f.status = (e.target as HTMLSelectElement).value as User["status"]; redraw(); }}>
          ${(["approved", "pending", "blocked"] as const).map((s) => html`<option value=${s} .selected=${live(f.status === s)}>${STATUS_KO[s]}</option>`)}</select>${wait ? html`<small class="note">지금은 승인 대기 — 저장해야 바뀝니다</small>` : nothing}</label>
        <label class="fld"><span>원장 권한</span><span style="display:flex;gap:6px;align-items:center;height:34px"><input type="checkbox" aria-label="원장 권한" .checked=${f.is_owner}
          @change=${(e: Event) => { f.is_owner = (e.target as HTMLInputElement).checked; redraw(); }}>모든 메뉴와 관리</span></label>
      </div>
      ${f.status === "approved" && !f.is_owner && !f.mem.size ? html`<div class="callout al-in" role="status" data-testid="no-perm" style="margin-top:12px">고른 권한이 없습니다. 이대로 저장하면 이 선생님은 들어와도 볼 메뉴가 없습니다.</div>` : nothing}
      ${f.is_owner ? html`<p class="note">원장은 모든 메뉴를 다 씁니다.</p>` : d.workspaces.map((w) => html`<div class="perm-ws" data-ws=${w.id}><h4>${w.name}</h4>
        ${d.areas.filter((a) => a.workspace_id === w.id).sort((a, b) => areaRank(a.area) - areaRank(b.area) || a.sort - b.sort).map((a) => row(a, redraw))}</div>`)}
      <p class="note" style="margin-bottom:0">열람 = 보기만 · 입력 = 넣기·고치기 · 관리 = 명단에서 빼기·설정까지. 센터를 고르면 그 센터 학생만 보입니다. 홈페이지 보내기는 다른 메뉴의 관리 권한과 따로 켭니다.</p>
    </div>
    <div class="df">${u ? html`<button class="btn bad" style="margin-right:auto" ?disabled=${busy} @click=${() => del(close, redraw)}>삭제</button>` : nothing}
      <button class="btn" @click=${cancel}>취소</button><button class="btn pri" ?disabled=${busy} @click=${() => save(close, redraw)}>${wait && f.status === "approved" ? "승인하고 저장" : "저장"}</button></div>`;
  }, { dirty: () => shot() !== snap, leave: savingLeave(() => busy), lock: () => busy, onClose: () => { shut = true; } });
}
