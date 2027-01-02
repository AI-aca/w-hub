// 실전특강 › 운영 › 특이사항·요청(총괄 짜임 승인 12-20, 서버 areas/class/board_notes.ts · migration 0044). 보기 탭 특이사항 · 요청·건의(조건 줄 맨 앞).
//   특이사항: 강사가 수업 중 생긴 일을 남기고, 부원장(수업 admin)이 [확인]. 칸 = 날짜 · 분류 · 중요도 · 반 · 학생 · 내용 · 쓴 사람 · 상태 · 확인 · 고치기.
//     확인 칸 [확인] 은 admin 에게만(그 밖 -), 고치기 칸 [고치기] 는 쓴 사람에게만(그 밖 -) — 한 칸에 단추 한 종류(총괄 12-20 고침 가).
//   요청·건의: 강사가 필요한 것을 남기고, 부원장이 상태(답 기다림 · 보는 중 · 끝남)를 바꾸고 답글. 제목 글 링크 → 옆 창(내용 · 답글).
//     거르기 '끝나지 않은 요청' = 답 기다림 + 보는 중(상태 값은 셋뿐, 총괄 12-20 고침 라).
// 값 꼴: 분류는 한글 그대로(서버 표 값), 정도 · 상태는 영문 코드 → 화면 이름은 아래 LEVEL_KO · STATUS_KO 한 곳.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { kstDay, kstHm } from "../../shared/core/kst";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { markQ, parseRoute, qChanged } from "../../shared/core/route";
import { ask, busyFlag, errMsg, openDialog, openSheet, savingLeave, toast } from "../../shared/ui/ui";
import { longCells } from "../../shared/ui/long_cells";
import { ApiError } from "../../shared/core/api";
import { refused } from "../../shared/ui/save_state";
import { rowBase } from "./rowbase";
import { failHere } from "../../shared/ui/net";
import { grow } from "../../shared/ui/textbox";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { type App, can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, className, dupName, loadRoster, S, today } from "./state";
import { kidCol, schoolText } from "./kid_name";
import { classCond } from "./cond";
import { viewTabs } from "./inner";
import { SEL_FIT } from "./syllabus";
import { unseen } from "./unseen";
/** 답글 시각(서버 UTC 시각 글) → 한국 "YYYY-MM-DD HH:MM". 글을 앞 16자로 자르면 시각이 9시간 일렀다(한국 08:30 → 23:30, 날짜는 전날) */
const replyAt = (at: unknown): string => { const d = new Date(String(at ?? "")); return Number.isNaN(d.getTime()) ? "" : `${kstDay(d)} ${kstHm(d)}`; };

export const INCIDENT_KINDS = ["학생 생활", "건강·안전", "수업 운영", "학부모 연락", "기타"];
export const REQUEST_KINDS = ["수업 자료", "운영", "물품", "기타"];
export const LEVEL_KO: Record<string, string> = { normal: "일반", urgent: "긴급" };
export const STATUS_KO: Record<string, string> = { open: "답 기다림", review: "보는 중", done: "끝남" };

/** 특이사항의 학생 이름(같은 이름이면 구별 글까지) */
const incWho = (i: Inc): string => (i.student_id ? dupName({ student_id: i.student_id, name: i.student_name }) : i.student_name);
interface Inc { id: number; on_date: string; kind: string; level: string; class_id: number | null; student_id: string | null; student_name: string; body: string;
  by: string; mine: boolean; checked_at: string | null; checked_name: string; ver: number }
interface Req { id: number; on_date: string; kind: string; title: string; body: string; status: string; by: string; mine: boolean; ver: number; replies: number; last_reply: string | null }
interface Resp { admin: boolean; incidents: Inc[]; requests: Req[] }

/** 쓴 글이 지금 걸어 둔 조건에 가려 표에 없으면 저장 알림 뒤에 그렇다고 적는다(없으면 안 들어간 줄 알고 또 쓴다) */
const incHid = (f: { level: string; class_id: number }): string => unseen([N.inc.lv === "urgent" && f.level !== "urgent" ? LEVEL_KO.urgent : "", N.inc.cls && f.class_id !== N.inc.cls ? className(N.inc.cls) : ""]);
const reqHid = (): string => unseen([N.req.st === "review" || N.req.st === "done" ? STATUS_KO[N.req.st] : ""]);

/** 받은 목록(과정마다) · 거르기 */
const N = { course: 0, data: null as Resp | null, err: "", loading: 0,
  inc: { st: "all" as "all" | "open", lv: "all" as "all" | "urgent", cls: 0 }, req: { st: "all" as "all" | "todo" | "open" | "review" | "done" },
  /** 주소 ?id= 로 가리킨 특이사항(그 줄을 표시하고 한 번 그 줄까지 굴림) */
  here: 0, roll: false };
const REQ_ST = new Set(["all", "todo", "open", "review", "done"]);
/** 주소 조건(홈 '답하지 않은 특이사항·요청' — web home/go.ts): ?st= 거름, ?id= 그 글. 읽은 뒤 id 는 주소에서 뺀다(새로 고쳐도 창이 다시 열리지 않게) */
function readQ(key: "incidents" | "requests"): number {
  const q = parseRoute().q;
  if (!qChanged(`class-${key}`, q)) return 0;
  if (key === "requests" && REQ_ST.has(q.st)) N.req.st = q.st as typeof N.req.st;
  if (key === "incidents" && (q.st === "open" || q.st === "all")) N.inc.st = q.st;
  const id = Number(q.id);
  if (!Number.isInteger(id) || id <= 0) return 0;
  markQ(`class-${key}`, q.st ? { st: q.st } : {});
  return id;
}
const IST: TableState = { sort: "", desc: false };
const RST: TableState = { sort: "", desc: false };

/** 마지막으로 보낸 요청의 번호. 늦게 온 앞 답은 버린다 — 새로 받는 사이 [확인]하거나 새 글을 쓰면 그 뒤에 받은 목록이 옛것으로 되돌아갔다(걷기 01-02) */
let asked = 0;
async function load(app: App): Promise<void> {
  const cid = S.courseId, n = ++asked;
  N.loading = cid;
  try {
    const r = await api<Resp>("notesList", { course_id: cid });
    if (n === asked) { N.data = r; N.err = ""; N.course = cid; }
  } catch (e) { if (n === asked) { N.err = errMsg(e); N.course = cid; } }
  finally { if (n === asked) { N.loading = 0; app.redraw(); } }
}
/** 창을 연 채 409 를 만났을 때: 목록만 새로 받는다(못 받으면 그대로 — 다시 [저장]하면 서버가 또 막음) */
const fresh = async (app: App, e: unknown): Promise<void> => { if (e instanceof ApiError && e.code === "conflict") await load(app); };
const reload = (app: App) => { N.course = 0; return load(app); };
/** 특이사항·요청을 떠났다가(홈 · 다른 화면) 다시 오면 보이는 목록을 둔 채 새로 받는다 — 그사이 다른 분이 답하거나 상태를 바꿨을 수 있다
 *  (걷기 12-23: 선생님이 홈에 다녀와도 원장이 끝낸 요청이 '답 기다림'으로 남았다. 새로 고쳐야 바뀌었음) */
let away = false;
addEventListener("hashchange", () => { const r = parseRoute(); if (r.menu !== "class" || (r.parts[1] !== "incidents" && r.parts[1] !== "requests")) away = true; });
/** 왼쪽 '특이사항·요청' 줄 숫자: admin 에게 확인 전 특이사항 수(받아 둔 것이 있을 때만) */
export function notesBadge(): string {
  if (!N.data?.admin || N.course !== S.courseId) return "";
  const n = N.data.incidents.filter((i) => !i.checked_at).length;
  return n ? String(n) : "";
}

function ready(app: App, hd: TemplateResult): TemplateResult | null {
  if (N.course !== S.courseId && N.loading !== S.courseId) { N.data = null; N.course = 0; away = false; void load(app); } // 받은 것 표시도 비운다 — 답이 오기 전에 보던 과정으로 돌아오면 '불러오는 중'에 멈췄다
  else if (away && N.data && N.course === S.courseId && !N.loading) { away = false; void load(app); } // 다시 들어옴: 보이는 목록은 둔 채
  if (N.err && N.course === S.courseId) return html`${hd}<div class="content">${failHere(N.err, () => { void reload(app); })}</div>`;
  if (!N.data || N.course !== S.courseId) return html`${hd}<div class="loading">불러오는 중…</div>`;
  return null;
}

/** 거름으로 줄이 가려졌으면 표 위에 몇 건 가운데 몇 건인지(위 숫자 칸은 늘 모든 기록을 센다) */
const shownLine = (all: number, n: number): TemplateResult | typeof nothing => all === n ? nothing : html`<p class="note" role="status" data-testid="notes-shown" style="margin:0 0 var(--sp-2)">모두 ${all}건 중 고른 조건에 맞는 ${n}건만 보입니다. 위의 수는 모두 센 것입니다.</p>`;

// ── 특이사항 ────────────────────────────────────────────────────────────────
export function incidentsMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor");
  const f = N.inc;
  const pin = readQ("incidents");
  if (f.cls && !classes().some((c) => c.id === f.cls)) f.cls = 0; // 다른 과정으로 옮기면 앞 과정의 반 거름을 푼다(고르기는 '모든 반'인데 줄이 비던 것)
  if (pin) { N.here = pin; N.roll = true; f.st = "open"; f.lv = "all"; f.cls = 0; } // 가리킨 글이 보이게(확인 전 · 거름 없음)
  const sel = (label: string, cur: string, opts: [string, string][], on: (v: string) => void) => html`<select class="sel fit" style=${SEL_FIT} aria-label=${label}
    @change=${(e: Event) => { on((e.target as HTMLSelectElement).value); app.redraw(); }}>${opts.map(([v, l]) => html`<option value=${v} .selected=${live(v === cur)}>${l}</option>`)}</select>`;
  const body = cf(html`${sel("상태", f.st, [["all", "모든 상태"], ["open", "확인 전"]], (v) => { f.st = v as typeof f.st; })}
    ${sel("중요도", f.lv, [["all", "모든 중요도"], ["urgent", "긴급만"]], (v) => { f.lv = v as typeof f.lv; })}
    ${sel("반", String(f.cls), [["0", "모든 반"], ...classes().map((c): [string, string] => [String(c.id), c.name])], (v) => { f.cls = Number(v); })}`);
  const summary = [f.st === "open" ? "확인 전" : "", f.lv === "urgent" ? "긴급" : "", f.cls ? className(f.cls) : ""].filter(Boolean).join(" · ") || "모든 기록";
  const hd = head({ cond: classCond(app, { summary, lead: viewTabs(app, "notes", "incidents"), body }), title: "특이사항·요청",
    primary: ed ? html`<button class="btn pri" @click=${() => editIncident(app, null)}>+ 특이사항 쓰기</button>` : undefined });
  const wait = ready(app, hd);
  if (wait) return wait;
  const d = N.data!;
  const rows = d.incidents.filter((i) => (f.st === "all" || !i.checked_at) && (f.lv === "all" || i.level === "urgent") && (!f.cls || i.class_id === f.cls));
  if (N.roll) { N.roll = false; requestAnimationFrame(() => document.querySelector("main table.t tbody tr.here")?.scrollIntoView({ block: "center" })); } // 표가 그려진 다음 그림 차례에
  const dash = "-";
  const cols: Col<Inc>[] = [
    { key: "date", label: "날짜", fit: true, value: (i) => i.on_date, cell: (i) => html`<span class="nw">${i.on_date}</span>` },
    { key: "kind", label: "분류", fit: true, value: (i) => i.kind, cell: (i) => html`<span class="nw">${i.kind}</span>` },
    { key: "level", label: "중요도", fit: true, value: (i) => LEVEL_KO[i.level] ?? i.level, cell: (i) => html`<span class=${i.level === "urgent" ? "chip bad" : "chip"}>${LEVEL_KO[i.level] ?? i.level}</span>` },
    { key: "cls", label: "반", fit: true, value: (i) => (i.class_id ? className(i.class_id) : "") || dash },
    { key: "stu", label: "학생", fit: true, value: (i) => incWho(i) || dash,
      cell: (i) => (i.student_id ? kidCol({ student_id: i.student_id, name: i.student_name }) : i.student_name) || dash },
    { key: "sch", label: "학교", fit: true, value: (i) => (i.student_id && S.schools[i.student_id]) || null, cell: (i) => (i.student_id ? html`<span data-school>${schoolText(i.student_id)}</span>` : dash) },
    { key: "body", label: "내용", wrap: true, left: true, value: (i) => i.body },
    { key: "by", label: "쓴 사람", fit: true, value: (i) => i.by || dash },
    { key: "st", label: "상태", fit: true, value: (i) => (i.checked_at ? "확인함" : "확인 전"),
      cell: (i) => html`<span class=${i.checked_at ? "chip ok" : "chip warn"} title=${i.checked_at ? `확인: ${i.checked_name || "-"}` : ""}>${i.checked_at ? "확인함" : "확인 전"}</span>` },
    { key: "check", label: "확인", act: true, value: () => "", cell: (i) => d.admin && !i.checked_at
      ? html`<button class="btn sm" aria-label=${`${i.on_date} ${i.kind} 확인`} ?disabled=${CHK.busy} @click=${() => check(app, i)}>확인</button>` : "" },
    { key: "edit", label: "고치기", act: true, value: () => "", cell: (i) => i.mine && ed
      ? html`<button class="btn sm" aria-label=${`${i.on_date} ${i.kind} 고치기`} @click=${() => editIncident(app, i)}>고치기</button>` : "" },
  ];
  const open = d.incidents.filter((i) => !i.checked_at).length, urgent = d.incidents.filter((i) => !i.checked_at && i.level === "urgent").length;
  return html`${hd}<div class="content">
    <div class="kpis"><div class="kpi"><div class="k">확인 전</div><div class="v">${open}건</div></div><div class="kpi"><div class="k">확인 전 긴급</div><div class="v">${urgent}건</div></div></div>
    ${shownLine(d.incidents.length, rows.length)}${rows.length ? html`<div class="card">${table(rows, cols, IST, { redraw: () => app.redraw(), narrow: ["date", "body"], wide: true, rowCls: (i) => (i.id === N.here ? "here" : "") })}</div>` // 표는 둥근 흰 카드 안(실전특강 표 한 꼴)
      : html`<div class="card"><div class="empty">${d.incidents.length ? "조건에 맞는 기록이 없습니다." : `특이사항이 없습니다.${ed ? " ‘+ 특이사항 쓰기’로 남깁니다." : ""}`}</div></div>`}
  </div>`;
}

/** [확인]을 보내고 목록을 다시 받을 때까지 표의 [확인]을 모두 막는다 — '확인 전'만 보는 표는 답이 오면 그 줄이 빠지고 같은 자리에 다음 글이 온다 */
const CHK = busyFlag();
const check = (app: App, i: Inc): Promise<void> => CHK.run(() => app.redraw(), async () => {
  try { await api("incidentCheck", { id: i.id, ver: i.ver }); toast("확인했습니다.", "ok"); } catch (e) { toast(errMsg(e), "bad"); }
  await reload(app);
});

/** 확인한 글의 내용이나 중요도를 고쳤나 — 저장하면 확인이 풀린다(서버 board_notes.ts unchecks 와 같은 셈) */
const unchecks = (r: Inc | null, f: { body: string; level: string }): boolean => !!r?.checked_at && (r.body !== f.body.trim() || r.level !== f.level);
/** 새 글의 다시 보내기 열쇠. 답을 못 받은 뒤 글을 고쳐 다시 올리면 앞 열쇠를 같이 보내 서버가 앞서 들어간 글을 고친다(전에는 창마다 열쇠가 하나라 고친 글이 버려지고도 '올렸습니다'라 했다) */
const NEW = sendKeys();
function editIncident(app: App, i: Inc | null): void {
  const need = S.rosterCourse !== S.courseId || !S.roster; // 학생 고르기(반 학생) — 아직 명부가 없으면 받아 창을 다시 그린다(아래)
  const f = { on_date: i?.on_date ?? today(), kind: i?.kind ?? INCIDENT_KINDS[0], level: i?.level ?? "normal", class_id: i?.class_id ?? 0, student_id: i?.student_id ?? "", body: i?.body ?? "" };
  const keys = lostKeys(NEW), splitSci = (S.meta?.courses.find((c) => c.id === S.courseId) as { split_sci?: boolean } | undefined)?.split_sci === true; // 과학 반을 따로 두는 과정(0060)
  const sv = busyFlag();
  const base = rowBase(i, f, (id) => { const x = N.data?.incidents.find((y) => y.id === id); return x && ({ ...x, class_id: x.class_id ?? 0, student_id: x.student_id ?? "" } as Inc); });
  const L = longCells("incident", { body: ["내용은", 2000] }), cid = S.courseId; // 확인을 푸는 물음에 답하는 동안 과정이 바뀌어도 창을 연 과정에
  const nowText = (x: Inc) => [x.on_date, x.kind, LEVEL_KO[x.level] ?? x.level, x.class_id ? className(x.class_id) : "", incWho(x), x.body, x.checked_at ? "(확인함)" : ""].filter(Boolean).join(" · ");
  const h = openDialog(i ? "특이사항 고치기" : "특이사항 쓰기", (close, redraw) => {
    const studs = (S.roster ?? []).filter((r) => r.status !== "left" && (!f.class_id || r.class_id === f.class_id || (splitSci && (r as { sci_class_id?: number | null }).sci_class_id === f.class_id)))
      .map((r) => ({ student_id: r.student_id, name: r.name }));
    // 고칠 때 적힌 학생이 그 뒤 반을 옮기거나 그만뒀어도(또는 적힌 반을 숨겼어도) 적힌 그대로 보인다 — 빈칸으로 보여 학생이 지워진 줄 알지 않게
    if (i?.student_id && f.class_id === (i.class_id ?? 0) && !studs.some((r) => r.student_id === i.student_id)) studs.unshift({ student_id: i.student_id, name: i.student_name });
    const cls = classes(true).filter((c) => c.active || c.id === i?.class_id);
    const opt = (v: string, l: string, cur: string) => html`<option value=${v} ?selected=${v === cur}>${l}</option>`;
    return html`<div class="db">${base.box(nowText)}<div class="form">
      <label class="fld"><span>날짜</span><input type="date" .value=${live(f.on_date)} @input=${(e: Event) => { f.on_date = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>분류</span><select .value=${live(f.kind)} @change=${(e: Event) => { f.kind = (e.target as HTMLSelectElement).value; }}>${INCIDENT_KINDS.map((k) => opt(k, k, f.kind))}</select></label>
      <label class="fld"><span>중요도</span><select .value=${live(f.level)} @change=${(e: Event) => { f.level = (e.target as HTMLSelectElement).value; }}>${Object.entries(LEVEL_KO).map(([v, l]) => opt(v, l, f.level))}</select></label>
      <label class="fld"><span>반</span><select .value=${live(String(f.class_id))} @change=${(e: Event) => { f.class_id = Number((e.target as HTMLSelectElement).value); f.student_id = ""; redraw(); }}>
        ${opt("0", "반을 정하지 않음", String(f.class_id))}${cls.map((c) => opt(String(c.id), c.name, String(f.class_id)))}</select></label>
      <label class="fld"><span>학생</span><select .value=${live(f.student_id)} @change=${(e: Event) => { f.student_id = (e.target as HTMLSelectElement).value; }}>
        ${opt("", "해당 학생 없음", f.student_id)}${studs.map((r) => opt(r.student_id, dupName(r), f.student_id))}</select></label>
      <label class="fld full"><span>내용</span><textarea ${grow()} aria-invalid=${L.bad("body")} .value=${live(f.body)} @input=${(e: Event) => { f.body = (e.target as HTMLTextAreaElement).value; L.input("body", f.body, redraw); }}></textarea>${L.why("body")}</label>
    </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
        if (!f.body.trim()) { toast("내용을 입력하세요.", "bad"); return; }
        if (L.stop()) return;
        if (unchecks(base.row(), f) && !await ask("확인을 풀고 저장할까요?", "이미 확인한 글입니다. 내용이나 중요도를 바꿔 저장하면 '확인 전'으로 돌아가, 부원장 · 원장이 다시 확인합니다.", "저장")) return;
        const ver = base.row()?.ver; let err: unknown, told = false;
        const b = { ...(i ? { id: i.id } : { course_id: cid }), ...f, class_id: f.class_id || "", student_id: f.student_id || "" };
        const ok = await sv.run(redraw, async () => {
          try {
            await api("incidentSave", { ...b, ...(i ? { ver, ...base.was() } : keys.of(b)) }); keys.done(b);
            return true;
          } catch (e) { err = e; if (!i) keys.lost(b, refused(e)); told = base.hit(e); if (told) redraw(); await fresh(app, e); return false; }
        }) || (base.settle(ver) && base.same()); // 답만 끊긴 내 저장이 이미 들어가 있으면 저장된 것
        if (!ok) { if (!told) toast(errMsg(err), "bad"); redraw(); }
        if (ok) { close(); toast(`${i ? "고쳤습니다." : "특이사항을 올렸습니다."}${incHid(f)}`, "ok"); await reload(app); }
      }}>${i ? "저장" : "특이사항 쓰기"}</button></div>`;
  }, { leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
  // 창은 app.redraw 로 다시 그려지지 않는다 — 명부가 창을 연 뒤에 오면 학생 칸이 '해당 학생 없음' 하나로 남았다(걷기 12-22)
  if (need) void loadRoster(app, S.courseId).then(h.redraw);
}

// ── 요청·건의 ────────────────────────────────────────────────────────────────
export function requestsMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor");
  const pin = readQ("requests");
  if (pin) requestAnimationFrame(() => openRequest(app, pin)); // 홈에서 가리킨 요청: 이 화면을 그린 뒤 옆 창으로 연다
  const f = N.req;
  const body = cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="상태" @change=${(e: Event) => { f.st = (e.target as HTMLSelectElement).value as typeof f.st; app.redraw(); }}>
    ${([["all", "모든 상태"], ["todo", "끝나지 않은 요청"], ["open", STATUS_KO.open], ["review", STATUS_KO.review], ["done", STATUS_KO.done]] as [string, string][])
      .map(([v, l]) => html`<option value=${v} .selected=${live(v === f.st)}>${l}</option>`)}</select>`);
  const summary = f.st === "all" ? "모든 상태" : f.st === "todo" ? "끝나지 않은 요청" : STATUS_KO[f.st];
  const hd = head({ cond: classCond(app, { summary, lead: viewTabs(app, "notes", "requests"), body }), title: "특이사항·요청",
    primary: ed ? html`<button class="btn pri" @click=${() => editRequest(app, null)}>+ 요청 쓰기</button>` : undefined });
  const wait = ready(app, hd);
  if (wait) return wait;
  const d = N.data!;
  const rows = d.requests.filter((q) => f.st === "all" || (f.st === "todo" ? q.status !== "done" : q.status === f.st));
  const cols: Col<Req>[] = [
    { key: "date", label: "날짜", fit: true, value: (q) => q.on_date },
    { key: "kind", label: "분류", fit: true, value: (q) => q.kind },
    { key: "title", label: "제목", left: true, value: (q) => q.title,
      cell: (q) => html`<a class="lnk" href="#" data-req=${q.id} @click=${(e: Event) => { e.preventDefault(); openRequest(app, q.id); }}>${q.title}</a>` },
    { key: "by", label: "쓴 사람", fit: true, value: (q) => q.by || "-" },
    { key: "st", label: "상태", fit: true, value: (q) => STATUS_KO[q.status] ?? q.status, cell: (q) => html`<span class=${`chip ${q.status === "done" ? "ok" : q.status === "review" ? "warn" : ""}`}>${STATUS_KO[q.status] ?? q.status}</span>` },
    { key: "n", label: "답글", num: true, value: (q) => q.replies, cell: (q) => (q.replies ? `${q.replies}개` : "") },
    { key: "last", label: "마지막 답", fit: true, value: (q) => (q.last_reply ? kstDay(new Date(q.last_reply)) : "") }, // 한국 날짜(서버 시각은 UTC 글 — 앞 10자를 자르면 한국 0~9시 답이 전날로 보였다)
  ];
  const todo = d.requests.filter((q) => q.status !== "done").length;
  return html`${hd}<div class="content">
    <div class="kpis"><div class="kpi"><div class="k">끝나지 않음</div><div class="v">${todo}건</div></div><div class="kpi"><div class="k">끝남</div><div class="v">${d.requests.length - todo}건</div></div></div>
    ${shownLine(d.requests.length, rows.length)}${rows.length ? html`<div class="card">${table(rows, cols, RST, { redraw: () => app.redraw(), narrow: ["title", "st"], wide: true })}</div>`
      : html`<div class="card"><div class="empty">${d.requests.length ? "조건에 맞는 요청이 없습니다." : `요청·건의가 없습니다.${ed ? " ‘+ 요청 쓰기’로 남깁니다." : ""}`}</div></div>`}
  </div>`;
}

function editRequest(app: App, q: Req | null, after?: () => void): void {
  const f = { on_date: q?.on_date ?? today(), kind: q?.kind ?? REQUEST_KINDS[0], title: q?.title ?? "", body: q?.body ?? "" };
  const keys = lostKeys(NEW);
  const sv = busyFlag();
  const base = rowBase(q, f, (id) => N.data?.requests.find((x) => x.id === id));
  const L = longCells("request", { title: ["제목은", 80], body: ["내용은", 2000] });
  const nowText = (x: Req) => [x.on_date, x.kind, x.title, x.body, STATUS_KO[x.status] ?? x.status].filter(Boolean).join(" · ");
  openDialog(q ? "요청 고치기" : "요청·건의 쓰기", (close, redraw) => html`<div class="db">${base.box(nowText)}<div class="form">
      <label class="fld"><span>날짜</span><input type="date" .value=${live(f.on_date)} @input=${(e: Event) => { f.on_date = (e.target as HTMLInputElement).value; }}></label>
      <label class="fld"><span>분류</span><select .value=${live(f.kind)} @change=${(e: Event) => { f.kind = (e.target as HTMLSelectElement).value; }}>
        ${REQUEST_KINDS.map((k) => html`<option value=${k} ?selected=${k === f.kind}>${k}</option>`)}</select></label>
      <label class="fld full"><span>제목</span><input aria-invalid=${L.bad("title")} .value=${live(f.title)} @input=${(e: Event) => { f.title = (e.target as HTMLInputElement).value; L.input("title", f.title, redraw); }}>${L.why("title")}</label>
      <label class="fld full"><span>내용</span><textarea ${grow()} aria-invalid=${L.bad("body")} .value=${live(f.body)} @input=${(e: Event) => { f.body = (e.target as HTMLTextAreaElement).value; L.input("body", f.body, redraw); }}></textarea>${L.why("body")}</label>
    </div></div><div class="df"><div class="sp"></div><button class="btn" @click=${close}>취소</button>
      <button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
        if (!f.title.trim()) { toast("제목을 입력하세요.", "bad"); return; }
        if (L.stop()) return;
        const ver = base.row()?.ver; let err: unknown, told = false;
        const b = { ...(q ? { id: q.id } : { course_id: S.courseId }), ...f };
        const ok = await sv.run(redraw, async () => {
          try { await api("requestSave", { ...b, ...(q ? { ver, ...base.was() } : keys.of(b)) }); keys.done(b); return true; }
          catch (e) { err = e; if (!q) keys.lost(b, refused(e)); told = base.hit(e); if (told) redraw(); await fresh(app, e); return false; }
        }) || (base.settle(ver) && base.same());
        if (!ok) { if (!told) toast(errMsg(err), "bad"); redraw(); }
        if (ok) { close(); toast(q ? "고쳤습니다." : `등록했습니다.${reqHid()}`, "ok"); await reload(app); after?.(); }
      }}>${q ? "저장" : "요청 쓰기"}</button></div>`, { leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
}

interface ReqOne { admin: boolean; request: Req; replies: { id: number; body: string; at: string; by: string }[] }

/** 요청 한 건 옆 창: 내용 · 답글 차례. admin = 상태 고르기 + 답글 쓰기 → [저장]. 쓴 사람(끝나기 전) = [고치기] */
function openRequest(app: App, id: number): void {
  let one: ReqOne | null = null, err = "";
  const f = { status: "", reply: "" };
  const L = longCells("reply", { reply: ["답글은", 1000] });
  const sv = busyFlag();
  let clash = false; // 다른 분이 상태를 먼저 바꿨음(창 안 안내)
  const KEYS = sendKeys();
  let tried: { reply: string; had: Set<number> } | null = null; // 답을 못 받은 저장 — 서버에는 들어갔을 수 있다
  const get = async (redraw: () => void) => {
    try { one = await api<ReqOne>("requestGet", { id }); f.status = one.request.status; err = ""; } catch (e) { err = errMsg(e); }
    redraw();
  };
  /** 상태 · 답글 저장. 상태는 내가 바꿨을 때만 보낸다(답글만 쓰는 창이 다른 분이 바꾼 상태를 되돌리거나 그 때문에 막히지 않게).
   *  답을 못 받은 뒤 다시 누르면 먼저 새로 받아, 내 답글이 이미 있으면 또 보내지 않는다(저장 걷기 12-23). 앞 저장이 아직 도는 중이라 새로 받은 것에 안 보이는 틈은 다시 보내기 열쇠로 서버가 막는다 */
  const answer = async (): Promise<void> => {
    clash = false;
    const was = one!.request, chose = f.status !== was.status, cur = await api<ReqOne>("requestGet", { id });
    one = cur;
    if (!chose) f.status = cur.request.status;
    if (tried && cur.replies.some((x) => !tried!.had.has(x.id) && x.by === app.me.user.name && x.body.trim() === tried!.reply)) {
      const same = f.reply.trim() === tried.reply; // 앞 저장이 들어가 있음(상태 · 답글은 한 번에 들어감)
      tried = null;
      if (same) f.reply = "";
      if (same && f.status === cur.request.status) return;
    }
    if (chose && cur.request.status !== was.status && cur.request.status !== f.status) { clash = true; throw new Error("다른 분이 상태를 먼저 바꿔 저장하지 않았습니다."); }
    const reply = f.reply.trim();
    tried = reply ? { reply, had: new Set(cur.replies.map((x) => x.id)) } : null;
    const b = { id, status: f.status !== cur.request.status ? f.status : undefined, reply };
    await api("requestAnswer", { ...b, ver: cur.request.ver, client_key: KEYS.of(b) });
    KEYS.done(b); tried = null; clash = false;
  };
  const h = openSheet("요청·건의", (_close, redraw) => {
    if (err) return html`<div class="db">${failHere(err, () => { err = ""; void get(redraw); })}</div>`;
    if (!one) return html`<div class="db"><div class="loading">불러오는 중…</div></div>`;
    const q = one.request;
    return html`<div class="db">
      <h3 style="margin:0 0 var(--sp-2)">${q.title}</h3>
      <div class="note">${q.on_date} · ${q.kind} · ${q.by || "-"} · <span class="chip">${STATUS_KO[q.status] ?? q.status}</span></div>
      <p style="white-space:pre-wrap">${q.body || "(내용 없음)"}</p>
      ${q.mine && q.status !== "done" && can(app, "class", "editor") ? html`<button class="btn sm" @click=${() => editRequest(app, q, () => void get(redraw))}>고치기</button>` : nothing}
      <h3 style="margin:var(--sp-4) 0 var(--sp-2)">답글 ${one.replies.length}개</h3>
      ${one.replies.length ? one.replies.map((r) => html`<div class="card" style="padding:var(--sp-2) var(--sp-3);margin-bottom:var(--sp-2)">
        <div class="note">${r.by || "-"} · ${replyAt(r.at)}</div><div style="white-space:pre-wrap">${r.body}</div></div>`) : html`<div class="note">아직 답글이 없습니다.</div>`}
      ${one.admin ? html`${clash ? html`<div class="callout al-in" role="alert" data-testid="req-clash" style="margin-top:var(--sp-4)"><b>다른 분이 상태를 먼저 바꿨습니다.</b> 지금 상태: ${STATUS_KO[q.status] ?? q.status}. 고른 상태와 쓴 답글은 그대로 두었습니다 — 확인한 뒤 [저장]을 다시 누르세요.</div>` : nothing}<div class="form" style="margin-top:var(--sp-4)">
        <label class="fld"><span>상태</span><select .value=${live(f.status)} @change=${(e: Event) => { f.status = (e.target as HTMLSelectElement).value; }}>
          ${Object.entries(STATUS_KO).map(([v, l]) => html`<option value=${v} ?selected=${v === f.status}>${l}</option>`)}</select></label>
        <label class="fld full"><span>답글</span><textarea ${grow()} aria-invalid=${L.bad("reply")} .value=${live(f.reply)} @input=${(e: Event) => { f.reply = (e.target as HTMLTextAreaElement).value; L.input("reply", f.reply, redraw); }}></textarea>${L.why("reply")}</label>
      </div>
      <div class="df"><div class="sp"></div><button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
        if (L.stop()) return;
        const ok = await sv.run(redraw, async () => {
          try { await answer(); return true; } catch (e) { if (!clash) toast(errMsg(e), "bad"); return false; }
        });
        if (ok) { f.reply = ""; toast("저장했습니다.", "ok"); await get(redraw); await reload(app); }
      }}>저장</button></div>` : nothing}
    </div>`;
  }, { subtitle: () => `요청 ${id}번`, dirty: () => !!f.reply.trim(), leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: L.clear });
  void get(h.redraw);
}
