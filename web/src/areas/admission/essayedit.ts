// 입시 › 학생 한 명 › [자소서] 탭 = 자소서 편집창(원본 과학고 사이트 #modal-ps-editor 를 한 화면으로). 6-9.
//   머리: 학생·입시 학년도·지원학교·상태·잠금 칩 + 저장 표시(공용 saveState) + 주 단추 [저장하기] + [뷰어·PDF] [선생님 잠금/풀기] [다시 고치게 돌려주기(관리)]
//   폭 1200 부터는 세 칸(원본 모양 — 옛 과학고 · 외고 사이트는 어떤 폭에서도 세 칸): 왼쪽 [빠진 것 점검] · 가운데 쓰는 칸 · 오른쪽. 점검 결과를 보면서 의견을 쓴다. 그보다 좁으면 두 칸이고 점검은 오른쪽 탭
//   왼쪽: 문항 고르기(지원학교 문항 + '(구) [학교] 문항') · 문항 내용 · 과거 버전 · 쓰는 칸(세부 문항이면 칸마다 제목·글자 수) · 글자 수
//   오른쪽(essayside.ts): 학생 메모(읽기만) · [피드백 | AI 도움받기 | 체크리스트 | 첨삭]
//   주소: #/<작업공간>/admission/<학생 id>/essay/<등록 줄 번호>  (뷰어 = 뒤에 /view)
import { html, nothing, type TemplateResult } from "lit-html";
import { api, ApiError } from "../../shared/core/api";
import { admHref, href } from "../../shared/core/route";
import { tabOfMenu } from "../../shared/core/sturoute";
import { stuSlot } from "../../shell/stuslot";
import { ask, busyFlag, errMsg, nw, openDialog, savingLeave, toast, ymdhm } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { qSetupGo } from "./sciset";
import { label, openStudent } from "./state";
import { isManage, regOf, workCtl, workOffPage } from "./work";
import { blank, count, cur, curSchool, dirty, E, type Item, items, left, limitOf, load, oldName, openLoad, pickSchool, retry, save, saved, schools, SPLIT, splitParts, text, toSave, unsaved } from "./essaystate";
import { failView, loadingView } from "./loading";
import { schoolChips, schoolTabs, statusChips, statusOf } from "./essayschools";
import { checkPane, sidePane, threePanes } from "./essayside";
import { fitDown } from "../../shared/ui/fit";
import "./essay.css";
import { grow } from "../../shared/ui/textbox";
import { saveState } from "../../shared/ui/save_state";
import { live } from "lit-html/directives/live.js";
import { keyed } from "lit-html/directives/keyed.js"; // 문항 목록이 바뀌면 고르기 칸을 새로 그림(안 그러면 고른 문항 이름이 빈칸으로 보임)
import { layoutAnnots, mayMove, movedNote, pickQuote, segsOf } from "./annot_layout";
import { annotField, annotSync } from "./annot_field";
import { UNASSIGNED } from "./fowords";
import { leftBox } from "./essayleft";
import { admCrumb, admList } from "./crumb";
import { stuHead } from "./stuhead";
import { copyLink } from "./scilist";

export const STATUS_CLS: Record<string, string> = { 작성전: "chip", 작성중: "chip info", 최종제출: "chip ok" };

/** 탭 줄 = 학생 한 명 화면의 탭 줄 그대로(학생 정보 · 내신 · 모의고사 · 〔입시: 생기부 · 자소서 · 면접 · 지원·합격〕 · 실전특강 — 항목 117 E9, 같은 학생은 한 틀).
 *  켜진 탭 = 지금 메뉴(자소서 편집·보기 = 자소서, 예상질문 = 면접). 점수 근거는 탭이 아니라 [생기부] 탭 안. 주소는 그대로(자소서·면접 탭은 학생 화면의 그 탭으로).
 *  학생 정보를 아직 받지 않았거나 학생 권한으로 못 여는 학생(stuSlot.away)은 입시 탭만: 생기부 · 자소서 · 면접(이 화면의 주소).
 *  작업공간 A 의 '생기부 진단만' 학생(입시 관리 끔, 0025 · 항목 116)은 그때 자소서·면접 탭을 내지 않는다(학생 화면 줄은 '대상 아님'으로 흐리게) */
export function essayTabs(app: App, sid: string, tid: number) {
  openStudent(app, sid);
  const row = stuSlot.tabs?.(app, sid, tabOfMenu(app.route.menu) ?? "record");
  if (row) return row;
  const manage = isManage(regOf(sid, tid));
  return [{ key: "record", label: "생기부", href: href(app.ws, "record", sid), group: "입시" },
    ...(manage ? [{ key: "essay", label: "자소서", href: admHref(app.ws, sid, "essay", String(tid)), group: "입시" },
      { key: "interview", label: "면접", href: admHref(app.ws, sid, "interview", String(tid)), group: "입시" }] : [])];
}

export function essayMain(app: App, sid: string, tid: number): TemplateResult {
  const off = workOffPage(app, sid, tid);
  if (off) return off;
  // 앞 학생 요청이 아직 안 끝났어도 이 학생 요청을 바로 보낸다(불러오는 열쇠 = 등록 번호, 검수 Es150)
  if (E.tid && E.tid !== tid && E.loadingTid !== tid && dirty()) return otherDirty(app, tid);
  openLoad(app, tid, "edit");
  const d = E.data;
  if (E.err && E.tid === tid) return failView(app, "자소서를 열 수 없습니다", E.err, () => retry(app, tid));
  if (d && d.track_id === tid && d.student.id !== sid) return html`${head({ crumb: admCrumb(app), title: "자소서를 열 수 없습니다" })}<div class="content"><div class="card"><div class="empty">주소의 학생과 입시 등록이 서로 맞지 않습니다. 학생 목록에서 다시 열어 주세요.
    <div style="margin-top:12px"><a class="btn" href=${admList(app)}>목록으로</a></div></div></div></div>`;
  if (!d || d.track_id !== tid) return loadingView(app, sid, "자소서", tid);
  const ed = can(app, "admission", "editor"), admin = can(app, "admission", "admin"), p = d.profile, open = d.track_status === "active" && d.student_status === "active";
  const it = cur();
  // 머리 = 학생 한 명 화면 꼴(항목 117 E9): 이름 + 사실 한 줄(글자) · 칩은 상태(입시 학년도 · 지원학교 · 제출 상태 · 잠금)에만 · [← ○○ 목록]
  const sh = stuHead(app, sid, d.student.school_name);
  return html`${head({
    crumb: admCrumb(app), title: label(d.student),
    chips: html`${sh.facts}<span class="chip info">${d.school_year}학년도 입시</span>
      ${d.target === UNASSIGNED ? html`<span class="chip">지원학교 미정</span>` : schools().length > 1 ? nothing : schoolChips(schools())}
      ${statusChips(schools(), p.essay_status, STATUS_CLS)}${p.essay_teacher_lock ? html`<span class="chip warn">학생이 못 고침</span>` : nothing}
      ${workCtl(app, sid, "essay", tid)}`,
    tabs: essayTabs(app, sid, tid), tab: "essay",
    // 저장 표시(공용): 저장한 뒤 다시 고치면 '저장됨'을 지운다(아래 안내 띠가 '저장하지 않은 고친 글'을 알림)
    save: ed ? saveState(E.st === "saved" && dirty() ? "" : E.st, { detail: E.stMsg, retry: E.st === "failed" ? () => void save(app) : undefined }) : nothing,
    primary: ed ? html`<button class="btn pri" ?disabled=${!!E.busy || !open || !unsaved()} @click=${() => save(app)}>${E.busy === "save" ? "저장 중…" : "저장"}</button>` : undefined,
    actions: html`${sh.back}<a class="btn" href=${admHref(app.ws, sid, "essay", String(tid), "view")}>보기</a>
      ${ed && open ? html`<button class="btn" data-act="adm-link-copy" title="학생이 이 링크로 자소서를 씁니다" @click=${() => void copyLink({ track_id: tid }, label(d.student))}>학생 링크 복사</button>` : nothing}
      ${ed ? html`<button class="btn" ?disabled=${!!E.busy || !open} @click=${() => lockToggle(app)}>${p.essay_teacher_lock ? "다시 고치게 하기" : "학생이 못 고치게 하기"}</button>` : nothing}`, // [다시 고치게 돌려주기]는 머리가 아니라 최종 제출 안내 띠 안(머리 단추가 다섯이면 [저장하기]가 둘째 줄로 내려감 — 원장님 지적 12-23)
  })}<div class="content">
    ${callouts(app, open)}${leftBox(left(), (x) => { delete (x.what ? E.fbs : E.texts)[x.key]; app.redraw(); })}
    ${schoolTabs(schools(), curSchool()?.name ?? "", (n) => { pickSchool(n); app.redraw(); })}
    ${it ? html`<div class=${threePanes(app) ? "ps-grid three" : "ps-grid"}>${threePanes(app) ? checkPane(app, it, ed && open, admin) : nothing}${editPane(app, it, ed && open)}${sidePane(app, it, ed && open, admin)}</div>`
      : html`<div class="card"><div class="empty">${curSchool() ? html`${curSchool()!.name}의 자소서 문항이 아직 없습니다. ${qSetupGo(app)}`
        : app.ws === "yonsei" ? "지원학교가 아직 정해지지 않았습니다. 지원·합격 › 지원 결과 표의 [고치기]에서 지원학교를 먼저 정하세요."
          : "지원학교가 아직 정해지지 않았습니다. 지원·합격 › 지원 결과 표의 [고치기]에서 과학고 또는 영재학교 지원학교를 먼저 정하세요."}</div></div>`}
  </div>`;
}

/** 안내 띠: 지금 쓸 수 없는 까닭은 한 줄만(최종 제출 > 선생님 잠금 > 끝낸 학생 > 열람 — 상태 자체는 머리 칩, 항목 170 · 총괄 msg_6193d5f6fc2e).
 *  지원학교 미정은 할 일이 있어 따로 한 줄. 저장하지 않은 고침은 띠 대신 머리 저장 표시(떠날 때는 essaystate.ts 가 묻거나 알림) */
function callouts(app: App, open: boolean): TemplateResult {
  const d = E.data!, p = d.profile, two = schools().length > 1, cs = curSchool();
  const line = (t: TemplateResult | string, id = "") => html`<div class="callout al-in" role="status" data-testid=${id || nothing}>${t}</div>`;
  const why = statusOf(cs, p.essay_status) === "최종제출"
    ? line(html`${two ? `${cs?.name} 자소서는 학생이 최종 제출해` : "학생이 최종 제출해"} 학생은 더 고칠 수 없습니다.${can(app, "admission", "admin")
      ? html` <button class="btn sm" title="학생이 다시 고칠 수 있게" ?disabled=${!!E.busy || !open} @click=${() => unlockFinal(app)}>${two ? `${cs?.name ?? ""} ` : ""}다시 고치게 돌려주기</button>` : nothing}`)
    : p.essay_teacher_lock ? line(html`학생이 못 고치게 해 두었습니다 — 학생은 읽기만 합니다.${p.essay_lock_note ? html` <span style="white-space:pre-wrap">메모: ${p.essay_lock_note}</span>` : nothing}`)
    : !open ? line("입시를 끝냈거나 명단에서 뺀 학생이라 볼 수만 있습니다.")
    : !can(app, "admission", "editor") ? line("열람 권한이라 볼 수만 있습니다(고치려면 관리자에게 입력 권한 요청).", "essay-viewer")
    : nothing;
  return html`${why}${d.target === UNASSIGNED ? line("지원학교 미정 — 최종 제출·AI 의견 받기·AI 점검·자소서로 만드는 예상질문은 지원학교를 정한 뒤 됩니다(지원·합격 › 지원 결과 표의 [고치기]).") : nothing}`;
}

function editPane(app: App, it: Item, canEdit: boolean): TemplateResult {
  const s = curSchool()?.name, all = items().filter((i) => i.old || i.school === s || i.key === it.key), q = it.q, t = text(it.key), lim = limitOf(q), n = count(t);
  const parts = q?.details.length ? splitParts(t, q.details.length) : null;
  const setText = (v: string) => { E.texts[it.key] = v; app.redraw(); };
  // 첨삭 색을 쓰는 칸 안에(항목 116 — 원본 annot.js): 지금 칸 글 기준으로 자리를 찾아 칸 뒤 층에 칠한다(고치는 중에도 따라감)
  const shown = layoutAnnots(toSave(it), E.data!.annotations.filter((a) => a.school_name === it.school && a.question_label === it.label)).shown;
  const segs = segsOf(parts ?? [t], SPLIT, !!parts);
  const moved = movedAnnots(it, shown);
  return html`<div class="card ps-main" aria-label="자소서 쓰는 칸" style=${`--n:${parts?.length ?? 1}`} ${fitDown()}><div class="cb">
    <div class="ps-row">
      ${keyed(all.map((i) => i.key).join(), html`<select class="sel" aria-label="문항" .value=${it.key} @change=${(e: Event) => { E.key = (e.target as HTMLSelectElement).value; E.hist = ""; E.sel = null; app.redraw(); }}>
        ${all.map((i) => html`<option value=${i.key} ?selected=${i.key === it.key}>${i.old ? oldName(i) : `${i.school} · ${i.label}`}${E.texts[i.key] !== undefined && E.texts[i.key] !== saved(i.key) ? " (고침)" : ""}</option>`)}
      </select>`)}
      ${history(app, it, canEdit)}
    </div>
    ${q?.content ? html`<div class="ps-prompt">${q.content}</div>` : it.old ? html`<div class="ps-prompt note">${schools().some((x) => x.name === it.school) ? "설정에서 없어지거나 이름이 바뀐 문항에 쓴 글입니다." : `앞 지원학교(${it.school})에 쓴 글입니다.`}</div>` : nothing}
    ${parts ? q!.details.map((dt, i) => html`<div class="ps-part">
        <div class="ps-ph"><b>${dt.title || `작은 문항 ${i + 1}`}</b><span class="sp"></span>${counter(count(parts[i]), Number(dt.limit) || 0, t)}</div>
        ${annotField(parts[i], segs[i], shown, html`<textarea ${grow()} ${annotSync(segs[i], shown)} class="ps-ta ps-body" aria-label=${dt.title || `작은 문항 ${i + 1}`} ?readonly=${!canEdit} .value=${live(parts[i])}
          @input=${(e: Event) => { const a = [...parts]; a[i] = (e.target as HTMLTextAreaElement).value; setText(joinParts(a)); }}
          @select=${(e: Event) => pick(app, e, it, parts, i)} @mouseup=${(e: Event) => pick(app, e, it, parts, i)} @keyup=${(e: Event) => pick(app, e, it, parts, i)}></textarea>`)}</div>`)
      : annotField(t, segs[0], shown, html`<textarea ${grow()} ${annotSync(segs[0], shown)} class="ps-ta ps-body" aria-label="자소서 글" ?readonly=${!canEdit} .value=${live(t)} @input=${(e: Event) => setText((e.target as HTMLTextAreaElement).value)}
          @select=${(e: Event) => pick(app, e, it, null, 0)} @mouseup=${(e: Event) => pick(app, e, it, null, 0)} @keyup=${(e: Event) => pick(app, e, it, null, 0)}></textarea>`)}
    <div class="ps-row" style="margin-top:6px">
      ${counter(n, lim, t, true)}<span class="note">${(curSchool()?.conf ?? E.data!.conf)?.includeSpaces === false ? "띄어쓰기 빼고 셉니다" : "띄어쓰기 포함"}</span><span class="sp"></span>
      ${E.texts[it.key] !== undefined && blank(t) && !blank(saved(it.key)) ? html`<span class="chip warn">빈 칸으로 바뀜 (저장 불가)</span>` : nothing}
    </div>
    ${movedNote(`essay.${E.tid}.${it.key}`, moved, app.redraw)}
  </div></div>`;
}

/** 첨삭 색이 옮겨 갔을 수 있는 때(검수 Tz4 낮음 2 · Hb6Xw2Lq9Vt4Nc7 낮음 1 — 알려진 한계: 같은 문장을 그 앞에 또 쓰면 색이 앞 문장으로 옮겨 감):
 *  학생이 그 첨삭보다 뒤에 이 문항 글을 저장했고, 그 문장이 지금 두 번 이상 있거나 첨삭 때 글과 개수가 다를 때만(annot_layout mayMove).
 *  돌려주는 값 = 학생이 마지막으로 저장한 때(ms, 없으면 0) — 선생님 [확인]이 그때까지 안내를 숨긴다. 못 찾은 첨삭은 '원문 수정됨'이 따로 보인다 */
function movedAnnots(it: Item, shown: readonly { a: { created_at: string; quote: string } }[]): number {
  if (!shown.length) return 0;
  const rows = E.data!.rows.filter((r) => r.question_label === it.label && (r.school_name === it.school || !r.school_name));
  const last = rows.filter((r) => r.writer === "학생").reduce((m, r) => Math.max(m, Date.parse(r.saved_at) || 0), 0);
  const now = toSave(it);
  // 첨삭 때 글 = 그 첨삭보다 먼저 저장된 마지막 글(누가 썼든)
  const then = (at: number) => rows.filter((r) => (Date.parse(r.saved_at) || 0) <= at).sort((a, b) => Date.parse(b.saved_at) - Date.parse(a.saved_at))[0]?.content ?? null;
  return shown.some((x) => { const at = Date.parse(x.a.created_at) || 0; return last > at && mayMove(now, then(at), x.a.quote); }) ? last : 0;
}

/** all = 이 문항 글 전부. 10만 자를 넘으면 서버가 받지 않으므로 '저장은 됩니다'라고 하지 않는다 */
const counter = (n: number, lim: number, all: string, total = false) => { const no = all.length > 100000, over = !!lim && n > lim; return html`<span class=${over || (no && total) ? "ps-cnt over" : "ps-cnt"}>${total ? "전체 " : ""}${n.toLocaleString()}자${lim ? ` / ${lim.toLocaleString()}자` : ""}${over ? ` — 제한을 넘었습니다${no ? "" : "(저장은 됩니다)"}` : ""}${no && total ? " — 10만 자를 넘어 저장되지 않습니다. 글을 줄여 주세요" : ""}</span>`; };
const joinParts = (a: string[]) => a.join(SPLIT);
/** 첨삭할 문장 고르기: 칸 안 위치 → 저장 글(칸마다 앞뒤 공백 뺀 글) 안 위치 + 몇 번째 같은 문장인지(공용 annot_layout.ts pickQuote = 원본 annot.js onSelectEnd) */
function pick(app: App, e: Event, it: Item, parts: string[] | null, i: number): void {
  const ta = e.target as HTMLTextAreaElement, prev = E.sel;
  const q = pickQuote(ta.value, ta.selectionStart, ta.selectionEnd, parts, i, SPLIT);
  E.sel = q ? { key: it.key, ...q } : null;
  if (prev?.quote !== E.sel?.quote) app.redraw();
}

/** 과거 버전(원본 '타임머신'): 이 문항의 저장 줄을 최신부터, 글이 같은 줄은 한 번만. 고르면 그 글로 칸을 되돌린다(저장해야 최신본이 됨) */
function history(app: App, it: Item, canEdit: boolean): TemplateResult {
  const d = E.data!;
  const rows = d.rows.filter((r) => r.content !== null && r.question_label === it.label && (r.school_name === it.school || (!r.school_name && it.school === d.target))).reverse();
  const list: typeof rows = [];
  for (const r of rows) if (r.content !== list.at(-1)?.content) list.push(r);
  if (!list.length) return html`<span class="note">저장한 글이 아직 없습니다.</span>`;
  return html`<select class="sel" aria-label="이전 버전" .value=${E.hist} @change=${async (e: Event) => {
    const sel = e.target as HTMLSelectElement, r = list.find((x) => String(x.id) === sel.value);
    sel.value = "";
    if (!r || !canEdit) { if (r) showOld(r); return; }
    if (await ask("이전 버전으로 되돌리기", html`${nw(ymdhm(r.saved_at))} 에 저장한 글로 칸을 되돌리시겠습니까? 저장하지 않으면 지금 저장된 글이 그대로 남습니다.`, "되돌리기")) { E.texts[it.key] = r.content ?? ""; app.redraw(); }
  }}><option value="">이전 버전 ${list.length}개</option>
    ${list.map((r, i) => html`<option value=${String(r.id)}>${ymdhm(r.saved_at)} · ${r.writer === "학생" ? "학생" : r.writer === "선생님" ? `선생님${r.by_name ? `(${r.by_name})` : ""}` : "옮겨 온 글"} 저장${i === 0 ? " (최신)" : ""}</option>`)}</select>`;
}
const showOld = (r: { saved_at: string; content: string | null }) => openDialog(`이전 버전 — ${ymdhm(r.saved_at)}`, () =>
  html`<div class="db"><div class="ps-read">${(r.content ?? "").split(SPLIT).join("\n\n")}</div></div>`, { leave: null });

async function lockToggle(app: App): Promise<void> {
  const d = E.data!;
  if (d.profile.essay_teacher_lock) {
    if (!(await ask("다시 고치게 하기", "학생이 이 자소서를 다시 고칠 수 있게 할까요? 고치고 저장할 수 있습니다.", "다시 고치게 하기"))) return;
    const no = await lockSend(app, false, ""); if (no) toast(no, "bad");
    return;
  }
  let note = "", err = "", open = true;
  const sv = busyFlag();
  /** 잠그지 못했으면 창을 닫지 않고 까닭을 보임(쓴 메모가 남게) */
  const go = async (close: () => void, redraw: () => void): Promise<void> => {
    err = ""; err = (await sv.run(redraw, () => lockSend(app, true, note, close))) ?? "";
    if (err && !open) toast(err, "bad"); else redraw();
  };
  openDialog("학생이 못 고치게 하기", (close, redraw, cancel) => html`<div class="db"><p style="margin-top:0">이렇게 하면 학생은 자소서를 읽기만 할 수 있고 저장·최종 제출을 할 수 없습니다(선생님은 고칠 수 있습니다).</p>
    <label class="note" for="ps-lock-note">학생에게 보일 메모(선택, 300자까지)</label>
    <textarea ${grow()} id="ps-lock-note" class="ps-ta" data-max="300" @input=${(e: Event) => { note = (e.target as HTMLTextAreaElement).value; }}></textarea>
    ${err ? html`<div class="note" role="alert" style="color:var(--bad);margin-top:8px">${err}</div>` : nothing}</div>
    <div class="df"><button class="btn" @click=${cancel}>취소</button><button class="btn pri" ?disabled=${sv.busy} @click=${() => void go(close, redraw)}>${sv.busy ? "바꾸는 중…" : "못 고치게 하기"}</button></div>`, { leave: savingLeave(() => sv.busy), onClose: () => { open = false; } });
}
const LOST = "다른 분이 먼저 학생이 못 고치게 해 두었습니다. 여기 쓴 메모는 들어가지 않았습니다. 메모를 바꾸려면 이 창을 닫고 [다시 고치게 하기]를 누른 뒤 다시 해 주세요.";
/** 못 하면 까닭(글)을 돌려준다. done = 서버가 받은 뒤(창 닫기) */
async function lockSend(app: App, lock: boolean, note: string, done?: () => void): Promise<string> {
  E.busy = "lock"; app.redraw();
  try {
    const r = await api<{ changed: boolean; note_lost?: boolean }>("admEssayLock", { track_id: E.tid, lock, note });
    if (r.note_lost) { await load(app, E.tid); return LOST; } // 창을 닫지 않음(쓴 메모가 남게). 뒤 화면에는 먼저 잠근 분의 메모가 보임
    done?.();
    toast(!r.changed ? (lock ? "이미 학생이 못 고치는 상태입니다." : "이미 학생이 고칠 수 있는 상태입니다.") : lock ? "학생은 이제 읽기만 할 수 있습니다." : "학생이 다시 고칠 수 있습니다.", "ok");
    await load(app, E.tid);
    return "";
  } catch (e) { return errMsg(e); } finally { E.busy = ""; app.redraw(); }
}
async function unlockFinal(app: App): Promise<void> {
  // 학교마다 따로(지금 보는 학교만 — 다른 학교 제출은 그대로)
  const school = curSchool()?.name ?? "", which = schools().length > 1 ? `${school} 자소서의 ` : "";
  if (!(await ask("다시 고치게 돌려주기", `학생에게 ${which}글을 돌려줄까요? 상태가 '작성중'으로 바뀌고 학생이 다시 고칠 수 있습니다.${which ? " 다른 학교 자소서는 그대로입니다." : ""}`, "돌려주기"))) return;
  E.busy = "unlock"; app.redraw();
  try { await api("admEssayUnlock", { track_id: E.tid, school }); toast("학생이 다시 고칠 수 있게 돌려주었습니다.", "ok"); await load(app, E.tid); } catch (e) {
    toast(errMsg(e), "bad");
    if (e instanceof ApiError && e.status === 409) await load(app, E.tid); // 이미 돌려준 글이면 지금 상태를 새로 보인다
  } finally { E.busy = ""; app.redraw(); }
}

/** 다른 학생 자소서를 고치다 저장하지 않은 채 이 학생을 열 때 */
/** 다른 학생 자소서에 저장하지 않은 글이 있을 때(편집·뷰어 같이 씀 — 뷰어도 끝없는 '불러오는 중' 대신 이 안내) */
export function otherDirty(app: App, tid: number): TemplateResult {
  const d = E.data!;
  return html`${head({ crumb: admCrumb(app), title: "저장하지 않은 글이 있습니다" })}<div class="content"><div class="card"><div class="cb">
    <p style="margin-top:0">${label(d.student)} 학생 자소서에 저장하지 않은 고친 글이 있습니다. 먼저 돌아가 저장하거나, 버리고 이 학생을 여세요.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn pri" href=${admHref(app.ws, d.student.id, "essay", String(d.track_id))}>${label(d.student)} 학생으로 돌아가기</a>
      <button class="btn" @click=${() => { E.texts = {}; E.fbs = {}; void load(app, tid); }}>고친 글 버리고 열기</button></div></div></div></div>`;
}
