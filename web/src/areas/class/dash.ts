// 실전특강 › 평가 › 반 명단(옛 평가 대시보드): 반 고르기 → 요약 칸 · 관리 대상 한 줄(관리 대상 탭으로) · 반 명단(정렬) · 학생 상세 옆 창(강점·보완, 그래프, 항목별 표).
//   학생 이름 = 학생 요약 옆 창(어느 메뉴에서나 같음), 학생 상세 = 학생 칸 뒤 '평가 상세' 칸의 [보기](총괄 답 12-20 — 줄 누르기 없음 · 칸 이름은 총괄 12-21 63). 390 은 학생 카드.
// 커트라인은 모의고사 설정에서 넣고 여기서는 읽기만(짜임 글 4-2) — 모의고사 보기 권한이 있으면 학생 상세의 커트라인 설명 끝에 [모의고사 설정·종합성적] 링크(앱 안 화면).
// 지망 칸은 공용 칸 저장 줄(log.ts cellSave — from · 충돌 창 · 담당 강사 403 안내 · 머리 저장 표시). 학생 이름을 누르면 학생 화면으로(줄 누르기와 따로).
// 반 고르기 맨 앞 '전체'(원장님 12-31): 과정의 보이는 반 학생을 한 표에 — '반' 칸과 석차 두 칸(전체 석차 · 반 석차). 위 카드는 표에 나온 학생 모두, 학생 상세의 '반 평균'은 그 학생의 반 것.
// 1지망을 넣지 않은 학생은 1지망 칸에 '지망 없음', 1지망 판단 칸에 가장 가까운 학교, 합격선과 차이 칸에 그 학교와의 차이(원장님 12-31 · 한 칸에 한 가지, 엑셀과 같은 세 칸).
// 주소: #/weiz/class/<학기>/dash/<반 id | all>/<학생 id> — 학생 id 가 있으면 그 학생의 학생 상세 옆 창이 열린 것(바로 들어오거나 새로 고쳐도 같은 창).
// 옆 창(뼈대 9절 ③): 표는 뒤에 그대로 보인다. 옆 창도 모달이라(바깥 누르기 = 닫기) 열린 동안 다른 학생은 창 안의 [앞 학생]·[다음 학생](지금 표 정렬 차례) —
//   넘기기는 주소를 바꿔 적고(기록 칸을 늘리지 않음) 창은 그대로 두어 내용만 바꿔 그린다(keep).
//   닫으면(✕·Esc·바깥) 이 화면에서 눌러 연 창은 연 기록 칸을 되돌리고(뒤로 한 번 = 들어오기 전 화면), 주소로 바로 들어온 창은 주소에서 학생을 뺀다.
//   커서: 넘기지 않고 닫으면 연 것(줄·집중관리 칩)으로, 넘긴 뒤나 주소로 연 창은 지금 학생의 줄로(화면 밖이면 보이게 굴림).
//   주소의 반이 없거나 모양이 다르면(05 등) 바른 주소로 바꿔 적고, 명단에 없는 학생이면 학생을 빼고 알린다.
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { blankLast } from "../../shared/core/blank_last";
import { FOCUS_N, focusPick } from "../../shared/core/class_focus";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { downloadXlsx, numFmt } from "../../shared/core/xlsx";
import { go, href, parseRoute, replaceHash } from "../../shared/core/route";
import { errMsg, openSheet, toast } from "../../shared/ui/ui";
import type { DialogHandle } from "../../shared/ui/dialog";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, className, dupName, S, today } from "./state";
import { kidCol, kidView, nameCol, schoolTd } from "./kid_name";
import { classCond, condRow, EVC, evalOn, evalOnPick, onBody, setupGo, termGo } from "./cond";
import { gapDigits, lineGap } from "../../shared/core/round1";
import { ACT_WORD, type Adm, anyMock, type EvResp, type EvRow, f1, fullIn, mathGap, MOCK_OFF, NO_MOCK, nearOf, noHope, noRec, partTag, PT_DEF, pvClass, schoolLabel, scoredN, sg, sheetWay, strengths } from "./evaltext";
import { subjectBars, trendChart } from "./charts";
import { tagDirty, weeklyDirty } from "./week_state";
import { cellSave, classLogButton, heldInv, liveRaw, saveView } from "./log";
import { mockFromScores } from "./mockread";
import { outReady } from "./out_ready";
import { carriedTable } from "./carried";
import { mockHow, mockSkipTable } from "./mockskip";
import { oddBanner, ratioBanner } from "./ratio_bad";
import { fullShort, LINE_WHY, MATH_NEAR, pvSpan } from "../../shared/core/mock_full";
import { EV } from "../../shared/core/class_words";
import { mockMean } from "../../shared/core/mock_mean";
import { careAlerts, careCount, careFresh, careHref, evalTabs } from "./care";
import { SEL_FIT } from "./syllabus";
import { cameBack, newSeen } from "../../shell/fresh";
import { SCORE_HEAD, SCORE_WAY, SW_NONE, swRule } from "./rule_words";
import { clsSelect, lostClass, lostNote, seeClass } from "./kept_pick";

/** seq = 요청 번호: 같은 반을 잇달아 다시 읽을 때(1지망·2지망 저장 뒤 등) 늦게 온 앞 읽기가 뒤 결과를 덮지 않게 마지막 요청의 답만 쓴다(#161 세 번째 확인 검수 L4) */
const D = { key: "", dirty: -1, tag: 0, data: null as EvResp | null, err: "", sort: "rank", desc: false, seq: 0, got: 0, wait: Promise.resolve(), again: () => Promise.resolve() };

/** 학생 상세 옆 창: h = 열린 창 · sid = 주소의 학생 · last = 마지막으로 보인 학생(닫은 뒤 커서) · order = 지금 표 차례 · ctx = 그릴 때 쓸 것(화면을 그릴 때마다 새로)
 *  from = 누른 것(줄·칩 — 누름으로 커서가 옮겨지지 않는 브라우저가 있어 직접 기억) · pushed = 이 화면에서 줄·칩을 눌러 기록 칸을 하나 쌓았음(다음에 열리는 창이 받음) · byClick = 지금 창이 그렇게 열렸음 · stepped = 연 뒤 다른 학생으로 넘김 */
interface SheetCtx { app: App; d: EvResp; cname: string; subj: (id: number | null) => string; link: (r: EvRow) => TemplateResult | string; step: (s: string) => void; reload: () => void; base: string; term: string; cls: string }
const SH = { h: null as DialogHandle | null, sid: "", last: "", order: [] as string[], ctx: null as SheetCtx | null, pushed: false, byClick: false, stepped: false, from: null as HTMLElement | null };
/** 지금 주소가 평가 대시보드의 학생 칸까지 있는가(학생 id) */
const urlStu = (hash = location.hash): string => { const p = parseRoute(hash); return p.menu === "class" && p.parts[1] === "dash" ? p.parts[3] ?? "" : ""; };

const SEEN = newSeen();
const load = (app: App, key: string, classId: number | "all"): Promise<void> => D.wait = read(app, key, classId);
async function read(app: App, key: string, classId: number | "all"): Promise<void> {
  // 같은 반을 다시 계산할 때는 지금 화면을 그대로 둔다(칸에 쓰던 글자가 사라지지 않게). 다른 반이면 비운다.
  const same = D.key === key;
  const my = ++D.seq;
  D.key = key; D.dirty = weeklyDirty.n; D.tag = tagDirty.n; if (!same) D.data = null; D.err = ""; D.again = () => load(app, key, classId);
  try { const d = await api<EvResp>("evalClass", { term_id: S.termId, class_id: classId, ...onBody() }); if (D.seq !== my) return; D.data = { ...d, rows: d.rows.map((r) => ({ ...r, name: dupName(r) })) }; }
  catch (e) { if (D.seq !== my) return; D.err = errMsg(e); }
  D.got = my;
  app.redraw();
}

export function dashMain(app: App, cPart?: string, sPart?: string): TemplateResult {
  const cls = classes();
  const one = cls.find((c) => c.id === Number(cPart)) ?? cls.find((c) => c.id === EVC.cls) ?? cls[0];
  if (!one) return html`${head({ cond: classCond(app), title: "평가 기록 대시보드" })}<div class="content"><div class="empty">반이 없습니다.${setupGo(app, "반")}</div></div>`;
  EVC.all = cPart === "all" || (cPart === undefined && EVC.all);
  // 보던 반이 꺼졌거나 삭제됨: 말없이 첫 반으로 넘어가지 않고 알린다(할 일 목록 143번)
  const want = Number(cPart ?? EVC.cls), lost = EVC.all || cls.some((c) => c.id === want) ? null : lostClass(want);
  if (lost) {
    SH.sid = ""; queueMicrotask(sheetSync);
    return html`${head({ cond: classCond(app, { summary: lost.name, lead: evalTabs(app, "dash"), body: condRow(clsSelect([{ id: 0, name: "전체" }, ...cls], lost, (id) => go(app.ws, "class", String(S.termId), "dash", String(id || "all")), "반")) }), title: "평가 기록 대시보드" })}<div class="content">${lostNote(lost, "off")}</div>`;
  }
  if (!EVC.all) { EVC.cls = one.id; seeClass(one); }
  const k: { id: number | "all"; name: string } = EVC.all ? { id: "all", name: "전체" } : one;
  const key = `${S.termId}:${k.id}:${evalOn()}`;
  if (cameBack(SEEN) || D.key !== key || D.dirty !== weeklyDirty.n || D.tag !== tagDirty.n) void load(app, key, k.id);
  const to = (c: number | "all", s = "") => go(app.ws, "class", String(S.termId), "dash", String(c), ...(s ? [s] : []));
  const base = href(app.ws, "class", String(S.termId), "dash", String(k.id));
  const d = D.key === key ? D.data : null;
  const subj = (id: number | null) => d?.subjects.find((s) => s.id === id)?.name ?? "";
  const reload = () => { D.dirty = -1; app.redraw(); };
  const xlsx = async () => {
    let al = null as Map<string, number> | null;
    if (await outReady("내보내기", () => D.key === key && app.route.menu === "class" && app.route.parts[1] === "dash", D, () => D.dirty !== weeklyDirty.n, async () => { al = await careFresh(app, String(k.id)); }) && D.data) exportDash(D.data, k.id === "all" ? k.name : className(k.id) || k.name, al); // 반 이름은 새로 받은 것
  };
  const found = !!d && !!sPart && d.rows.some((r) => r.student_id === sPart);
  SH.sid = found ? sPart! : "";
  // 그린 뒤에(그리는 중에 주소·창을 바꾸지 않게): 반 칸이 바른 모양이 아니면 바꿔 적고, 자료를 받았는데 명단에 없는 학생이면 학생을 빼고 알림. 그다음 옆 창을 맞춤
  queueMicrotask(() => {
    if (cPart !== undefined && cPart !== String(k.id)) replaceHash(sPart && (!d || found) ? `${base}/${encodeURIComponent(sPart)}` : base);
    else if (d && !D.err && sPart && !found) { replaceHash(base); toast(`이 ${EVC.all ? "과정" : "반"} 평가 명단에 없는 학생입니다(성적이 아직 없으면 보이지 않습니다).`, "bad"); }
    sheetSync();
  });
  return html`${head({ cond: classCond(app, { summary: k.name, lead: evalTabs(app, "dash"), body: condRow(html`${cf(html`<select class="sel fit" style=${SEL_FIT} aria-label="반" @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; to(v === "all" ? v : Number(v)); }}>
    <option value="all" .selected=${live(k.id === "all")}>전체</option>${cls.map((c) => html`<option value=${String(c.id)} .selected=${live(c.id === k.id)}>${c.name}</option>`)}</select>`, "반")}${evalOnPick(app)}`) }), title: "평가 기록 대시보드", save: saveView(app, "dash"),
    // 엑셀로 내보내기(옛 평가 대시보드 단추 — 총괄 항목 175): 지금 표(화면 정렬 차례 그대로). 학생 이름 · 점수가 든 파일이라 주간 기록 백업과 같게 관리 권한만
    actions: html`${classLogButton(app, "dash", reload)}${d && can(app, "scores_weekly", "admin") && d.rows.some((r) => r.final != null) ? html`<button class="btn" @click=${xlsx}>엑셀로 내보내기</button>` : nothing}` })}
  <div class="content">${D.err ? failHere(D.err, reload) : !d ? html`<div class="loading">계산 중…</div>` : body(app, d, k.name, SH.sid, (s, el) => { SH.pushed = true; SH.from = el ?? null; to(k.id, s); }, subj, () => app.redraw(), String(k.id), reload)}</div>`;
}

/** 주소의 학생에 옆 창을 맞춘다: 없으면 닫고, 처음이면 열고, 열려 있으면 내용만 다시 그린다 */
function sheetSync(): void {
  const c = SH.ctx, r = c && SH.sid ? c.d.rows.find((x) => x.student_id === SH.sid) : undefined;
  if (!c || !r) { const h = SH.h; SH.h = null; h?.close(); return; }
  if (SH.h) { if (SH.last !== r.student_id) SH.stepped = true; SH.last = r.student_id; SH.h.redraw(); return; }
  SH.last = r.student_id; SH.byClick = SH.pushed; SH.pushed = false; SH.stepped = false;
  const at = (now: string) => { const p = parseRoute(now); return p.menu === "class" && p.parts[0] === c.term && p.parts[1] === "dash" && p.parts[2] === c.cls; };
  SH.h = openSheet("학생 상세", () => {
    const x = SH.ctx, rr = x?.d.rows.find((y) => y.student_id === SH.sid);
    if (!x || !rr) return html`<div class="db"></div>`;
    const i = SH.order.indexOf(rr.student_id), prev = SH.order[i - 1], next = SH.order[i + 1];
    const step = (s: string | undefined) => { if (s) x.step(s); };
    // 끝에 닿아도 단추를 끄지 않는다(aria-disabled) — 누른 단추가 꺼지면 커서가 창 밖으로 빠짐.
    //   다시 읽기(지망 저장 뒤 등)가 실패하면 뒤 화면의 실패 띠는 모달에 가려지므로 창 안에도 [다시 시도]
    return html`<div class="db">${D.err ? failHere(D.err, x.reload, true) : nothing}<div class="ev-nav"><button class="btn sm" aria-disabled=${prev ? "false" : "true"} @click=${() => step(prev)}>◀ 앞 학생</button>
      <span class="note">${SH.order.length}명 가운데 ${i + 1}번째</span><button class="btn sm" aria-disabled=${next ? "false" : "true"} @click=${() => step(next)}>다음 학생 ▶</button></div>
      ${detail(x.app, x.d, rr, x.subj)}</div>`;
  }, {
    className: "ev-sheet",
    subtitle: () => { const x = SH.ctx, rr = x?.d.rows.find((y) => y.student_id === SH.sid); return x && rr ? html`<b>${x.link(rr)}</b> · ${x.d.class_st ? className(rr.class_id ?? null) : x.cname} · ${rankText(x.d, rr)}` : ""; },
    // 1지망·2지망 칸은 바꾸면 바로 저장(cellSave — 머리 저장 표시·충돌 창)이라 창에 '고친 것'이 남지 않고, 닫아도 저장은 끝까지 된다
    dirty: () => false, leave: null,
    keep: (now) => at(now) && !!parseRoute(now).parts[3],
    // 넘기지 않고 닫으면 누른 것(평가 상세 [보기])으로. 넘긴 뒤나 주소로 바로 연 창은 지금 학생 줄의 [보기]로(줄은 커서를 받지 않음)
    returnTo: () => {
      if (SH.byClick && !SH.stepped && SH.from?.isConnected) return SH.from;
      const row = document.querySelector<HTMLElement>(`main [data-sid="${CSS.escape(SH.last)}"] [data-act="detail"]`); // 표 줄 · 390 카드
      row?.scrollIntoView({ block: "nearest" });
      return row;
    },
    // 사람이 닫음(주소가 아직 이 창의 학기·반·학생): 눌러 연 창은 연 기록 칸을 되돌리고, 주소로 연 창은 학생만 뺀다.
    //   주소가 바뀌어 닫힌 것(다른 반·학기의 학생 주소로 옮김 — 즐겨찾기·붙여넣기·뒤로 가기)이면 그 이동을 건드리지 않는다
    onClose: () => { SH.h = null; if (at(location.hash) && urlStu() === SH.last) { if (SH.byClick) history.back(); else replaceHash(c.base); } }, // byClick 은 returnTo(닫은 뒤 부름)가 보므로 여기서 지우지 않음 — 열 때마다 새로 정함
  });
}

/** 옆 창 머리의 석차: 반 석차, '전체'로 보는 중이면 전체 석차도 */
function rankText(d: EvResp, r: EvRow): string {
  if (noRec(r)) return "기록 없음";
  const n = (own: boolean) => d.rows.filter((y) => y.final != null && !noRec(y) && (!own || y.class_id === r.class_id)).length;
  return d.class_st ? `반 ${r.crank}위 / ${n(true)}명 · 전체 ${r.rank}위 / ${n(false)}명` : `${r.rank}위 / ${n(false)}명`;
}

/** 지망 칸 하나(1지망·2지망). from = 고치기 전 학교 이름(없으면 ""). 그사이 다른 분이 바꿨으면 서버가 쓰지 않고 지금 값을 줌 → 충돌 창.
 *  저장되면 판단(1지망 합격선·지원 가능)을 다시 계산하도록 대시보드를 다시 읽는다. 서버가 막으면(담당 강사의 남의 반 학생 등) 칸을 고치기 전 값으로 */
function saveHope(app: App, r: EvRow, f: "hope1" | "hope2", prev: string, v: string): void {
  // 저장을 기다리는 사이 명단을 새로 받았으면 r 은 옛 줄이다 — 지금 줄에도 넣는다(다시 보내기가 된 뒤 새 명단이 올 때까지 앞 학교가 보이던 것)
  const tid = S.termId, put = (x: string) => { r[f] = x; const cur = D.key.startsWith(`${tid}:`) ? D.data?.rows.find((y) => y.student_id === r.student_id) : undefined; if (cur) cur[f] = x; };
  void cellSave({
    app, screen: "dash", key: `dash:hope:${S.termId}:${r.student_id}:${f}`, label: `${r.name} ${f === "hope1" ? "1지망" : "2지망"}`, raw: v, before: prev,
    put: async (from, at) => {
      const x = await api<{ value: string; conflict?: boolean }>("hopeSave", { term_id: at.term, student_id: r.student_id, field: f, value: v, from: from ?? "" });
      // 충돌(다른 분이 바꿈)도 다시 읽는다: 서버 값이 바뀌어 판단이 달라지고, 앞 저장 뒤에 나간 읽기(다른 분 값 전)가 늦게 와 충돌 창이 맞춘 값을
      //   덮지 않게 새 읽기를 세운다(요청 번호로 앞 읽기는 버려짐 — CI 6678a65 class_4b 흔들림: 충돌 뒤 1지망이 앞 값으로 돌아감)
      if (x.conflict) { weeklyDirty.n++; return { conflict: x.value }; }
      weeklyDirty.n++; // 판단을 다시 계산해 표·숫자 칸에 반영
      put(x.value ?? "");
      return { value: x.value };
    },
    show: (x) => (x ? String(x) : "고르지 않음"), set: (x) => put(String(x ?? "")),
    drop: () => { r[f] = prev; app.redraw(); },
  });
}

/** 학교 이름은 칸이 좁을 때만 낱말 사이(서울|과학고 · 인천|과학예술|영재학교)에서 줄이 나뉜다 — 한 낱말이 칸을 붙잡으면 1280 에서 표가 넘치거나 '서울과학 / 고'로 꺾였다 */
const wbSchool = (x: string) => x.split(/(?<=\S)(?=과학(?:고|예술|영재)|영재학교)/).map((p, i) => (i ? html`<wbr>${p}` : p));
/** 머리글과 관리 대상 글도 표가 정말 좁을 때만(.fit-lnk — table_fit.ts 의 끝 단계, app.css wbr.tw) 낱말 사이(오답|노트 · 평균|보다)에서 나뉜다 — 글꼴이 넓은 컴퓨터의 1280 에서 '전체' 표(칸 19개)가 상자 안에 들게 */
const wbHead = (x: string) => x.split(/(?<=오답|이론)(?=노트)|(?<=평균)(?=보다)/).map((p, i) => (i ? html`<wbr class="tw">${p}` : p));
/** 관리 대상 칸에 적는 까닭(관리 대상 표의 종류와 같은 말 — care.ts KIND) */
/** 합격선과의 차이: 숫자면 '점'까지('+3.2점'), 글이면 그대로('0.1 미만 모자람') */
const gapPt = (m: number | null | undefined): string => lineGap(m ?? null).replace(/\d$/, "$&점");
/** 반이 5명 이하이면 반 평균보다 낮은 학생만 고르므로(class_focus.ts focusPick) 글도 그렇게 적는다. n = 성적 기록이 있는 학생 수 */
const lowWord = (n: number): string => n > FOCUS_N ? "반에서 아래 5명" : "반 평균보다 낮음";
/** 반 명단 칸(화면 표 · 엑셀 같은 칸) */
type Col = { k: string; l: string; v: (r: EvRow) => number | string | null; num?: boolean };
/** 이 학생들의 최근 모의고사 평균에 든 회의 만점: '200점', 회마다 다르면 '만점 200 · 186.7' */
const meanFull = (d: EvResp, rows: EvRow[]): string => fullShort(rows.flatMap((r) => r.trend.slice(-3).map((t) => t.round)), fullIn(d.rounds), "점");
function colsOf(d: EvResp): Col[] {
  const math = d.subjects.filter((s) => s.category === "수학"), sci = d.subjects.filter((s) => s.category === "과학");
  return [
    // 기록 없음 학생(noRec): 석차 · 과목 · 최종은 빈 값(화면 '-' · '기록 없음')
    { k: "rank", l: d.class_st ? "전체 석차" : "석차", v: (r) => noRec(r) ? null : r.rank, num: true },
    ...(d.class_st ? [{ k: "cls", l: "반", v: (r: EvRow) => className(r.class_id ?? null) }, { k: "crank", l: "반 석차", v: (r: EvRow) => noRec(r) ? null : r.crank ?? null, num: true }] : []), { k: "name", l: "이름", v: nameCol }, { k: "sch", l: "학교", v: (r) => S.schools[r.student_id] || null },
    ...math.map((s) => ({ k: `s${s.id}`, l: s.name, v: (r: EvRow) => noRec(r) ? null : r.sub[s.id] ?? null, num: true })), { k: "math", l: "수학 평균", v: (r) => noRec(r) ? null : r.math, num: true },
    ...sci.map((s) => ({ k: `s${s.id}`, l: s.name, v: (r: EvRow) => noRec(r) ? null : r.sub[s.id] ?? null, num: true })), { k: "sci", l: "과학 평균", v: (r) => noRec(r) ? null : r.sci, num: true },
    { k: "ntM", l: "오답노트 미흡", v: (r) => noRec(r) ? null : r.ntM, num: true }, { k: "ntS", l: "이론노트 미흡", v: (r) => noRec(r) ? null : r.ntS, num: true },
    { k: "mock", l: mockMean(scoredN(d.rounds), meanFull(d, d.rows)), v: (r) => r.mockRecent, num: true }, { k: "miss", l: "안 본 과목", v: (r) => r.mockPart?.length || null }, { k: "final", l: "총점", v: (r) => noRec(r) ? null : r.final, num: true },
    { k: "hope", l: "1지망", v: (r) => r.hope1 || null }, { k: "h1", l: "1지망 판단", v: (r) => r.h1?.m ?? null }, { k: "gap", l: "합격선과 차이", v: (r) => (r.hope1 ? r.h1 : nearOf(r))?.m ?? null, num: true },
  ];
}
/** 관리 대상 '반 하위 5'인 학생 → 까닭. 관리 대상과 같은 고르기(작은 반은 반 평균 아래만 — 서버 focusTop 과 한 파일). '전체'는 반마다 고른다 */
function lowWords(d: EvResp): Map<string, string> {
  const has = d.rows.filter((r) => r.final != null && !noRec(r));
  const by = d.class_st ? Object.keys(d.class_st).map((c) => has.filter((r) => String(r.class_id) === c)) : [has];
  return new Map(by.flatMap((l) => focusPick(l).map((r) => [r.student_id, lowWord(l.length)] as const)));
}
/** 화면 정렬 차례(D.sort · D.desc) */
function sorted(d: EvResp, cols: Col[]): EvRow[] {
  const sc = cols.find((c) => c.k === D.sort) ?? cols[0];
  return [...d.rows].sort((a, b) => {
    if (noRec(a) !== noRec(b)) return noRec(a) ? 1 : -1; // 기록 없음 학생은 어느 정렬이든 맨 아래
    const x = sc.k === "name" ? a.name : sc.v(a), y = sc.k === "name" ? b.name : sc.v(b); // 이름 정렬은 구별 글까지(이름이 같으면 학교 차례)
    return blankLast(x, y, D.desc); // 빈 값(모의고사를 안 봄 · 1지망 없음 · 학교 없음)은 어느 쪽이든 아래
  });
}
/** 엑셀: 시트 하나(머리 한 줄 + 학생 줄). 1지망 판단은 학교 · 판단 · 합격선과의 차이 · 수학 차이(총점은 넘고 수학만 모자랄 때만) 네 칸으로 나눔. 1지망을 넣지 않은 학생은 '지망 없음' · 가장 가까운 학교 · 그 학교와의 차이 */
function exportDash(d: EvResp, cname: string, al: Map<string, number> | null): void {
  const gap = (m: number | null | undefined) => numFmt(m ?? null, `0.${"0".repeat(gapDigits(m ?? 0))}`);
  const gaps = (a: Pick<Adm, "m" | "math"> | null | undefined) => [gap(a?.m), gap(a?.math?.m)];
  const cols = colsOf(d).filter((c) => !["miss", "hope", "h1", "gap"].includes(c.k)), low = lowWords(d);
  const rows = sorted(d, colsOf(d)).map((r) => [...cols.map((c) => { const v = c.v(r); return typeof v === "number" ? numFmt(v, c.k === "rank" || c.k === "crank" || c.k === "ntM" || c.k === "ntS" ? "0" : "0.0") : c.k === "final" && noRec(r) ? "기록 없음" : v ?? ""; }),
    ...(r.hope1 ? [r.hope1, r.h1?.pv ?? "", ...gaps(r.h1)] : ["지망 없음", schoolLabel(nearOf(r)?.gname ?? ""), ...gaps(nearOf(r))]), low.get(r.student_id) ?? "", al ? numFmt(al.get(r.student_id) ?? 0, "0") : "확인 못 함"]);
  // 파일 이름 날짜 = 실전특강 화면의 오늘(class/state today — PR 316 에서 한국 날짜 kstDay 로 바뀜)
  downloadXlsx(`실전특강_평가_${cname.replace(/[\\/:*?"<>|]/g, " ").trim()}_${today().replace(/-/g, "")}.xlsx`,
    [{ name: cname.slice(0, 30) || "반별 성적", head: 1, rows: [[...cols.map((c) => c.l), "1지망", "1지망 판단(지망 없으면 가까운 학교)", "합격선과 차이", "수학 차이(수학만 모자랄 때)", "관리 대상", "경보 건수"], ...rows] }]);
  toast(`${d.class_st ? "모든 반" : "이 반"} 평가 명단을 엑셀로 내려받습니다.`, "ok");
}

function body(app: App, d: EvResp, cname: string, pick: string, choose: (s: string, el?: HTMLElement) => void, subj: (id: number | null) => string, redraw: () => void, cls: string, reload: () => void): TemplateResult {
  const st = d.st, list = d.rows.filter((r) => r.final != null && !noRec(r)); // 성적 기록 n명 · 집중 · 합격선 = 기록 있는 학생만(서버 list 와 같게)
  const cw = d.cat_weights ?? {};
  const all = !!d.class_st, here = all ? "이 과정" : cname;
  if (!list.length) return html`<div class="card"><div class="empty">${d.rows.length ? html`${here}에 아직 입력된 성적이 없습니다. ${termGo(app, "week", "주간 기록")}에서 기록하면 여기에 바로 반영됩니다.` : html`${here}에 배정된 수강생이 없습니다. ${termGo(app, "roster", "학생·반편성")}에서 넣습니다.`}</div></div>`;
  const low = lowWords(d), fset = new Set(low.keys()), al = careAlerts(app, cls);
  const cols = colsOf(d);
  const rows = sorted(d, cols);
  const sortBy = (k: string) => { D.desc = D.sort === k ? !D.desc : !["rank", "crank", "cls", "name", "sch", "ntM", "ntS", "hope"].includes(k); D.sort = k; redraw(); };
  // 학생 이름 → 학생 요약 옆 창(data-sheet — 다른 메뉴 표와 같게, main.ts sheetClick. 학생 열람 권한이 있을 때만, 검수 6).
  //   줄을 누르면 여는 학생 상세 옆 창과 겹치지 않게 줄은 이름(링크) 누름을 받지 않는다. 학생 상세 옆 창(dialog) 안의 이름은 sheetClick 이 가로채지 않아 학생 화면으로 바로 간다
  const toStudent = can(app, "students", "viewer");
  const link = (r: EvRow) => kidView(r, toStudent ? stuHref(app.ws, "class", r.student_id) : null); // 목록 학생 이름 한 꼴(kid_name.ts)
  const inRow = (r: EvRow) => kidCol(r, toStudent ? stuHref(app.ws, "class", r.student_id) : null); // 표 · 카드: 학교는 따로
  SH.order = rows.map((r) => r.student_id);
  const base = href(app.ws, "class", String(S.termId), "dash", cls);
  // 옆 창 안에서 넘기기는 주소를 바꿔 적음(기록 칸을 늘리지 않음 — 20명을 넘겨도 [뒤로] 한 번)
  SH.ctx = { app, d, cname, subj, link, step: (s) => replaceHash(`${base}/${encodeURIComponent(s)}`), reload, base, term: String(S.termId), cls };
  // 학생 상세 = '성적 자세히' 칸의 단추 [자세히](한 줄이어야 1280 에서 표가 상자 안에 든다. 줄 누르기 없음 — 틀 기준 12-20: 이름은 학생 요약, 같은 곳 두 번째 길 없음). 닫으면 커서가 이 링크로 돌아옴
  const see = (r: EvRow) => html`<a class="btn sm" href=${`${base}/${encodeURIComponent(r.student_id)}`} data-act="detail" aria-label=${`${r.name} 성적 자세히`}
    @click=${(e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); choose(r.student_id, e.currentTarget as HTMLElement); }}>자세히</a>`;
  // 안 본 과목 표시는 모의고사 평균 바로 뒤의 제 칸에 둔다(한 칸에 한 가지. 엑셀에는 전부터 없는 칸). 판단에 쓴 회의 것은 학생 상세의 학교 표에 있다
  const dash1 = html`<span class="note">-</span>`, near1 = (r: EvRow) => { const n = nearOf(r); return n ? html`<span class="note" title="1지망이 없어 합격선과의 차이가 가장 작은 학교를 적었습니다">${wbSchool(schoolLabel(n.gname))}</span>` : dash1; };
  const h1 = (r: EvRow) => !r.hope1 ? near1(r) : r.h1?.pv ? html`<span class="chip ${pvClass(r.h1.pv)}">${r.h1.pv}</span>` : dash1;
  // 경보는 '관리 대상' 칸과 따로(한 칸에 한 가지). 표 위 한 줄의 건수와 같은 자료라, 그 자료가 오기 전에는 0 으로 적지 않는다
  const alertCell = (r: EvRow) => !al ? html`<span class="note">…</span>` : al.get(r.student_id) ? html`<a class="lnk" href=${careHref(app, "class", cls, "all", r.student_id)} aria-label=${`${r.name} 경보 ${al.get(r.student_id)}건 관리 대상으로`}>${al.get(r.student_id)}건</a>` : "-";
  const nPart = list.filter((r) => r.mockPart?.length).length;
  const pass = list.filter((r) => r.h1?.pv === "안전").length;
  const near = list.filter((r) => r.h1?.pv === "근접").length;
  // 1지망 카드: 1지망을 넣은 학생 가운데 통과 · 근접 · 지망 없음. 한 명도 안 넣었으면 값 자리에 '지망 없음 n명'(원장님 12-31). 인원은 표의 학생 모두로 센다
  const hoped = d.rows.filter((r) => r.hope1).length, none = d.rows.length - hoped, judged = list.some((r) => r.h1?.m != null);
  return html`<div class="kpis k5">
    <div class="kpi"><div class="k">${cname} 인원</div><div class="v">${d.rows.length}<small>명</small></div><div class="s">성적 기록 ${list.length}명</div></div>
    <div class="kpi"><div class="k">총점 평균</div><div class="v">${f1(st.final)}</div><div class="s">수학 ${cw["수학"] ?? 60}% + 과학 ${cw["과학"] ?? 40}%</div></div>
    <div class="kpi"><div class="k">${mockMean(scoredN(d.rounds), meanFull(d, list))}</div><div class="v">${f1(st.mockRecent)}</div><div class="s">시험마다 정한 환산 비율로 계산 · 저마다 최근 3번까지${nPart ? ` · 안 본 과목 있는 학생 ${nPart}명` : ""}</div></div>
    <div class="kpi"><div class="k">1지망 합격선을 넘은 학생</div><div class="v">${!hoped ? html`<small style="margin-left:0">지망 없음</small> ${none}<small>명</small>` : judged ? html`${pass}<small>명</small>` : "-"}</div><div class="s">${!hoped ? list.some((r) => r.rec?.m != null) ? "가장 가까운 학교를 표에 적음" : "" : judged ? `1지망 넣은 ${hoped}명 가운데 · ${pvSpan(list.map((r) => r.h1)).near} 안쪽으로 모자란 학생 ${near}명${list.some((r) => r.h1?.math) ? "(총점은 넘고 수학만 모자란 학생 포함)" : ""} · 지망 없음 ${none}명` : `1지망 넣은 학생 ${hoped}명 · 지망 없음 ${none}명`}</div></div>
    <div class="kpi"><div class="k">노트 미흡(학생 한 명당)</div><div class="v">${f1(st.note)}<small>번</small></div><div class="s">오답노트 ${f1(st.ntM)}번 · 이론노트 ${f1(st.ntS)}번</div></div>
  </div>
  ${careLine(app, cls)}
  ${anyMock(d.rounds, today()) ? nothing : html`<div class="callout" role="status" data-testid="no-term-mock" style="margin-bottom:var(--sp-3)">${NO_MOCK}</div>`}
  ${ratioBanner(d.rounds.filter((x) => x.bad && x.has).map((x) => ({ name: `${x.round}회`, bad: x.bad! })))}${oddBanner(d.rounds.filter((x) => x.full && x.has).map((x) => ({ name: `${x.round}회`, full: x.full! })))}
  ${d.mock_miss?.length ? html`<div class="callout" role="status" data-testid="mock-miss" style="margin-bottom:var(--sp-3)">${EV}에 같은 이름의 과목 칸이 없어 ${EV} 점수를 빼고 셈한 과목: <b>${d.mock_miss.join(", ")}</b>. 과목 이름을 ${EV} 설정의 영역 이름과 같게 하면 들어갑니다.</div>` : nothing}
  ${phone() ? cards(rows, fset, al, inRow, see) : html`<div class="card" style="margin-bottom:12px"><div class="ch"><b style="white-space:nowrap">반별 성적</b><span class="note">${SCORE_HEAD} · 머리글을 누르면 정렬 · 1지망이 없으면 1지망 판단 칸에 가장 가까운 학교${all ? " · 전체 석차 = 이 표의 학생 모두 가운데 · 반 석차 = 그 반 안에서" : ""}</span></div>
    <div class="tbox"><table class="t ev dense"><thead><tr>${cols.map((c) => html`<th class=${c.num ? "num sort" : c.k === "name" ? "l sort" : "sort"} @click=${() => sortBy(c.k)}>${wbHead(c.l)}${D.sort === c.k ? html` <span class="sort-ar">${D.desc ? "▼" : "▲"}</span>` : nothing}</th>${c.k === "sch" ? html`<th class="c">성적 자세히</th><th class="c" title="총점이 반에서 아래 5명 · 반이 5명 이하이면 반 평균보다 낮은 학생만(관리 대상 › 반별)">관리 대상</th><th class="c" title="관리 대상 화면에 있는 이 학생의 경보 건수">경보</th>` : nothing}`)}</tr></thead>
    <tbody>${rows.map((r) => html`<tr class=${r.student_id === pick ? "pick" : ""} data-sid=${r.student_id}>${cols.map((c) => {
      const v = c.v(r);
      if (c.k === "name") return html`<td class=${all ? "l nw" : "l"}><b>${inRow(r)}</b></td>`;
      if (c.k === "sch") return html`${schoolTd(r.student_id)}<td class="c ev-w">${see(r)}</td><td class="c ev-w">${low.has(r.student_id) ? html`<a class="lnk" href=${careHref(app, "class", cls, "all", r.student_id)} aria-label=${`${r.name} 관리 대상으로`}>${wbHead(low.get(r.student_id)!)}</a>` : "-"}</td><td class="c ev-w">${alertCell(r)}</td>`;
      if (c.k === "cls") return html`<td style="white-space:nowrap">${v}</td>`;
      if (c.k === "rank" || c.k === "crank") return html`<td class="num">${v ?? html`<span class="note">-</span>`}</td>`;
      if (c.k === "final" && noRec(r)) return html`<td class="num"><span class="note">기록 없음</span></td>`;
      if (c.k === "gap") return html`<td class="num">${v == null ? dash1 : html`${lineGap(v as number)}${mathGap(r.hope1 ? r.h1 : nearOf(r), "")}`}</td>`;
      if (c.k === "hope") return html`<td>${r.hope1 ? wbSchool(schoolLabel(r.hope1)) : html`<span class="note">지망 없음</span>`}</td>`;
      if (c.k === "h1") return html`<td>${h1(r)}</td>`; // 이름은 한 줄로 두고 학교 이름 칸이 좁을 때만 띄어쓰기에서 꺾인다(글꼴이 넓은 컴퓨터의 1280 에서도 표가 상자 안에)
      if (c.k === "mock") return html`<td class="num">${f1(v as number | null)}</td>`;
      if (c.k === "miss") return html`<td>${v ? partTag(r.mockPart, r.trend, "있음") : dash1}</td>`;
      if (c.k === "ntM" || c.k === "ntS") return html`<td class="num">${v == null ? html`<span class="note">-</span>` : v ? html`<b style="color:var(--warn)">${v}</b>` : html`<span class="note">0</span>`}</td>`;
      return html`<td class="num">${c.k === "final" ? html`<b>${f1(v as number | null)}</b>` : f1(v as number | null)}</td>`;
    })}</tr>`)}</tbody></table></div></div>`}`;
}

/** 고르기 칸을 펼친 때의 학교: 펼쳐 둔 사이 새 명단이 와도 보고 고른 값을 앞 값으로 보낸다(지금 값을 보내면 다른 분이 방금 넣은 학교를 묻지 않고 덮음, 목록 98번) */
const opened = { key: "", was: "" };
/** 학교 고르기(영재학교 8곳). 입력 권한이 있을 때만 바꿀 수 있다. */
function schoolSel(app: App, d: EvResp, r: EvRow, f: "hope1" | "hope2", ed: boolean): TemplateResult {
  const key = `dash:hope:${S.termId}:${r.student_id}:${f}`, cur = liveRaw(key) ?? r[f], hold = () => { Object.assign(opened, { key, was: r[f] ?? "" }); }; // 저장 중에 화면을 옮겼다 와도 고른 학교가 보이게(틀101)
  return html`<select class="sel" aria-label=${f === "hope1" ? "1지망" : "2지망"} aria-invalid=${heldInv(key)} ?disabled=${!ed} .value=${live(cur ?? "")} @focus=${hold} @mousedown=${hold}
    @change=${(e: Event) => { const el = e.target as HTMLSelectElement, mine = opened.key === key, prev = mine ? opened.was : r[f] ?? ""; r[f] = el.value; if (mine) opened.was = el.value; saveHope(app, r, f, prev, el.value); app.redraw(); }}>
    <option value="">고르지 않음</option>${d.groups.map((g) => html`<option value=${g} ?selected=${cur === g}>${schoolLabel(g)}</option>`)}</select>`;
}

/** 학교 이름 → 지원 가능 표의 줄 번호(서버 groups = 학교 8곳 차례). 없으면 null */
const schoolAt = (d: EvResp, name: string | null | undefined): number | null => { const i = d.groups.indexOf(name ?? ""); return i < 0 ? null : i; };

function admTable(d: EvResp, r: EvRow): TemplateResult {
  if (r.adm.every((a) => a.cut == null)) return html`<p class="note" data-testid="adm-none">합격선이 하나도 없습니다. ${EV} 설정에 커트라인을 넣으면 학교마다 판단이 보입니다.</p>`;
  const g1 = schoolAt(d, r.hope1), g2 = schoolAt(d, r.hope2);
  return html`<div class="tbox" style="overflow:auto"><table class="t"><thead><tr><th>영재학교</th><th class="num">합격선</th><th class="num">학생 평균</th><th class="num">차이</th><th>판단</th><th>지망</th></tr></thead>
    <tbody>${r.adm.map((a) => html`<tr><td data-wrap="mid"><b>${schoolLabel(a.gname)}</b></td>
      <td class="num">${a.cut == null ? html`<span class="note">합격선 없음</span>` : f1(a.cut)}</td><td class="num" style="white-space:nowrap">${f1(a.stu)}${partTag(a.part, r.trend)}</td><td class="num" style=${a.m == null ? "" : a.m >= 0 ? "color:var(--ok);font-weight:800" : "color:var(--warn);font-weight:800"}>${lineGap(a.m)}${mathGap(a)}</td>
      <td>${a.pv ? html`<span class="chip ${pvClass(a.pv)}">${a.pv}</span>` : html`<span class="note">-</span>`}</td>
      <td style="white-space:nowrap">${g1 === a.gi ? html`<span class="chip info">1지망</span>` : nothing} ${g2 === a.gi ? html`<span class="chip">2지망</span>` : nothing}</td></tr>`)}</tbody></table></div>`;
}

/** 학생 상세 옆 창의 본문(제목 줄의 이름·반·석차는 옆 창 머리) */
function detail(app: App, d: EvResp, r: EvRow, subj: (id: number | null) => string): TemplateResult {
  const st = d.class_st?.[String(r.class_id)] ?? d.st, sw = strengths(r, st, d.subjects, d);
  const subs = d.subjects.filter((s) => r.comp[s.id]);
  const W = d.weights ?? {};
  // 칸 값은 성적 입력의 횟수가 아니라 100점으로 바꾼 점수다(서버 lib/weekly_eval.ts): 그래서 '태도 지적'·'발표' 대신 '태도 점수'·'발표 점수', 마우스를 올리면 계산식
  const items: [keyof EvRow["comp"][string], string, string][] = [["attendance", "출결", "att"], ["textbook", "교재", "book"], ["attitude", "태도 점수", "beh"], ["activity", ACT_WORD, "act"], ["homework", "과제", "hw"], ["test", "테스트", "test"], ["mock", EV, "mock"]];
  const byCount = d.act_mode === "count", pt = d.points ?? PT_DEF;
  const HOW: Record<string, string> = { att: `100 − 결석×${pt.abs} − 지각×${pt.late}`, book: `100 − 교재 미지참×${pt.book}`, beh: `100 − 성적 입력의 '태도 지적' 횟수×${pt.beh}`, act: byCount ? `발표 횟수×${pt.act}(기본점수 없음, 100까지)` : "넣은 값(0~5점)의 평균×20", hw: "과제 등급 점수 평균", test: d.test_mode === "week" ? "위클리테스트 점수 평균(본 것만)" : "복습 테스트와 주간 테스트 점수의 평균(본 것만)", mock: mockHow(d.mock_mode) };
  const wsum = items.reduce((a, [, , k]) => a + Number(W[k] ?? 0), 0) || 1;
  const ed = can(app, "scores_weekly", "editor");
  const g1 = schoolAt(d, r.hope1);
  const cutPts = g1 == null ? [] : Object.entries(d.cut).filter(([, v]) => v[g1] != null).map(([k, v]) => ({ round: Number(k), value: v[g1] as number }));
  const now = today(), off = !anyMock(d.rounds, now) && Number(d.weights.mock) > 0;
  const weeks = d.weeks.filter((w) => w.from <= now); // 지난 주차까지
  const mini = (l: string, v: number | null, a: number | null) => html`<div><span>${l}</span><b>${f1(v)}</b><em>${v != null && a != null ? `반 평균보다 ${sg(v - a)}` : ""}</em></div>`;
  const nr = noRec(r); // 기록 없음: 최종 · 수학 · 과학은 빈 값('-') — 최근 모의고사 평균은 그대로
  return html`<div class="mini4">${mini(nr ? "총점 · 기록 없음" : "총점", nr ? null : r.final, st.final)}${mini("수학 과목 점수", nr ? null : r.math, st.math)}${mini("과학 과목 점수", nr ? null : r.sci, st.sci)}${mini(mockMean(r.trend.length, meanFull(d, [r])), r.mockRecent, st.mockRecent)}</div>
    <p class="note" style="margin:4px 0 12px">${r.mockPart?.length ? html`최근 3개 회차에 안 본 과목이 있는 회차(${r.mockPart.map((m) => `${m}회 ${r.trend.find((t) => t.round === m)?.part?.join("·") ?? ""} 안 봄`).join(", ")})가 있어 안 본 과목은 0점으로 계산했습니다${partTag(r.mockPart, r.trend)}` : nothing}</p>
    <div class="hope"><label>1지망 ${schoolSel(app, d, r, "hope1", ed)}</label><label>2지망 ${schoolSel(app, d, r, "hope2", ed)}</label>
      <div class="rec"><span class="note">우리 판단 · 지원 가능(합격선 기준)</span>
        <b>${r.rec ? html`${r.rec.gname} <span class="chip ${pvClass(r.rec.pv)}">${r.rec.pv}</span>` : anyMock(d.rounds, now) ? `${EV} 설정에 커트라인을 넣으면 보입니다` : NO_MOCK}</b>
        ${r.h1?.pv ? html`<span class="note">1지망 ${r.hope1} → ${r.h1.pv} (합격선 ${gapPt(r.h1.m)}${mathGap(r.h1)})</span>` : nothing}
        ${(() => { const g = schoolAt(d, r.hope2), a = g != null ? r.adm[g] : null; return a?.pv ? html`<span class="note">2지망 ${r.hope2} → ${a.pv} (합격선 ${gapPt(a.m)}${mathGap(a)})</span>` : nothing; })()}</div></div>
    <h4>지원 가능 영재학교</h4>${anyMock(d.rounds, now) ? admTable(d, r) : html`<p class="note">${NO_MOCK}</p>`}
    <p class="note" style="margin:4px 0 12px">합격선은 ${LINE_WHY}으로 정한 점수입니다. 합격선에 못 미쳐도 합격할 수 있습니다. 안전: 합격선 이상(환산 총점과 수학 환산 모두) · 근접: ${pvSpan(r.adm).near} 안쪽으로 모자람 · 소신: ${pvSpan(r.adm).far} 안쪽으로 모자람 · 도전: 그 아래. ${MATH_NEAR} 학생 점수는 합격선이 있는 최근 3회 ${EV} 환산 총점 평균입니다. 합격선은 ${EV} 설정의 커트라인 줄을 학교마다 읽습니다(그 학교가 든 줄이 없거나 둘 이상이면 ‘합격선 없음’).${can(app, "scores_mock", "viewer") ? html` <a href=${href(app.ws, "mock")} title="모의고사 시험 목록으로 갑니다. 시험을 열고 설정에서 커트라인을, 종합성적에서 점수를 봅니다">모의고사 설정·종합성적</a>` : nothing}</p>
    <div class="two">
      <div><h4>강점</h4><ul class="sw">${sw.good.length ? sw.good.map((x) => html`<li>${x.t}</li>`) : html`<li class="note">${SW_NONE.good}</li>`}</ul></div>
      <div><h4>보완할 점</h4><ul class="sw bad">${sw.bad.length ? sw.bad.map((x) => html`<li>${x.t}</li>`) : html`<li class="note">${SW_NONE.bad}</li>`}</ul></div>
    </div>
    ${sw.good.length && sw.bad.length ? nothing : html`<p class="note" style="margin:4px 0 12px" data-testid="sw-rule">${swRule(EV)}</p>`}
    <div class="two">
      <div><h4>${EV} 점수 변화(${fullShort([...Object.keys(st.round).map(Number), ...r.trend.map((t) => t.round)], fullIn(d.rounds), "점")})${partTag(r.trend.filter((t) => t.part).map((t) => t.round), r.trend)}</h4>${trendChart(r, st, { cut: cutPts, cutName: "합격선", full: fullIn(d.rounds) })}</div>
      <div><h4>과목 점수</h4>${subjectBars(r, st, d.subjects)}</div>
    </div>
    ${mockSkipTable(app, r.class_id ?? EVC.cls, d, r)}
    <h4>항목별 점수 <span class="note" style="font-weight:400">100점으로 바꾼 점수 · 태도 점수 = 100 − 태도 지적×${pt.beh} · ${ACT_WORD} = ${byCount ? `발표 횟수×${pt.act}, 100까지` : "넣은 값(0~5점)의 평균×20"}</span></h4>
    <div class="tbox" style="overflow:auto"><table class="t"><thead><tr><th>과목</th>${items.map(([, l, k]) => html`<th class="num" title=${HOW[k]}>${l}<br><small style="font-size:var(--fs-xs);white-space:normal">(전체의 ${Math.round(Number(W[k] ?? 0) / wsum * 100)}%)</small></th>`)}<th class="num">노트 미흡 횟수</th><th class="num">노트 감점</th><th class="num">과목 점수</th><th class="num">반 평균 대비</th></tr></thead>
      <tbody>${subs.map((s) => { const c = r.comp[s.id], a = st.sub[s.id]; return html`<tr><td class="l">${s.name}</td>
        ${items.map(([f]) => { const v = c[f] as number | null; return html`<td class="num" style=${v != null && v < 60 ? "color:var(--bad)" : ""}>${f1(v)}</td>`; })}
        <td class="num">${c.nt ? html`<b style="color:var(--warn)">${c.nt}</b>` : "0"}</td><td class="num">${c.nt ? html`<b style="color:var(--warn)">−${f1(c.ded)}</b>` : "0"}</td><td class="num"><b>${f1(c.total)}</b></td><td class="num">${a != null ? sg(c.total - a) : ""}</td></tr>`; })}</tbody></table></div>
    <p class="note" style="margin:4px 0 12px">빨간 숫자: 60점 아래</p>
    ${carriedTable(app, d, r)}
    <h4>노트정리 미흡 (주차별)</h4>
    <div class="tbox" style="overflow:auto"><table class="t"><thead><tr><th>구분</th>${weeks.map((w) => html`<th class="c">${w.label}</th>`)}<th class="c">합계</th></tr></thead>
      <tbody>${([["수학 오답노트", r.ntBy.m, r.ntM], ["과학 이론노트", r.ntBy.s, r.ntS]] as [string, Record<string, number>, number][]).map(([l, o, t]) => html`<tr><td class="l"><b>${l}</b></td>
        ${weeks.map((w) => html`<td class="c">${o[w.no] ? html`<b style="color:var(--warn)">${o[w.no]}</b>` : html`<span class="note">0</span>`}</td>`)}<td class="c"><b>${t}</b></td></tr>`)}</tbody></table></div>
    <p class="note" style="margin:4px 0 0">노트 미흡으로 적힌 횟수입니다. 기록을 쓰지 않은 주도 0으로 보입니다.</p>
    <p class="note" style="margin-top:10px">${SCORE_WAY} 넣지 않은 과제는 B 로 셉니다. ${sheetWay(d) ? `넣지 않은 발표${anyMock(d.rounds, now) ? ` · ${EV}` : ""}는 0점으로 셈합니다. 테스트를 한 번도 안 본 과목은 테스트를 빼고 남은 비율로 셈합니다.${off ? ` ${MOCK_OFF}.` : ""}` : `넣지 않은 ${byCount ? "" : "발표 · "}테스트${off ? "" : ` · ${EV}`}는 빼고 남은 비율로 셈합니다.${off ? ` ${MOCK_OFF}.` : ""}`}${subj(r.weak) ? ` 가장 낮은 과목: ${subj(r.weak)}` : ""}</p>
    ${mockFromScores(app, r.student_id, r.name)}`;
}

const phone = () => typeof matchMedia === "function" && matchMedia("(max-width:767px)").matches;

/** 표 위 한 줄: 이 반('전체'면 모든 반)의 관리 대상(반 하위 5 · 경보) 수 → 관리 대상 탭(그 반으로 거른 채). 옛 '집중관리 대상 5명' 칩 카드 대신(같은 것 두 번 두지 않음) */
function careLine(app: App, cls: string): TemplateResult {
  const c = careCount(app, cls);
  return html`<p style="margin:0 0 var(--sp-2)" data-testid="care-line">${c ? html`<a class="lnk" href=${careHref(app, "class", cls, c.open ? "open" : "all")}>관리할 일 ${c.n}건 가운데 ${c.open}건 남음</a>` : "관리 대상 세는 중…"}</p>`;
}

/** 390: 학생 카드(석차 · 이름 · 최종 · 수학 · 과학 · 1지망 판단 · 평가 상세 보기). 나머지는 학생 상세 옆 창 */
function cards(rows: EvRow[], fset: Set<string>, al: Map<string, number> | null, link: (r: EvRow) => TemplateResult | string, see: (r: EvRow) => TemplateResult): TemplateResult {
  return html`<div role="list" aria-label="반별 성적">${rows.map((r) => html`<div class="card" role="listitem" data-sid=${r.student_id} style="margin-bottom:var(--sp-3)">
    <div class="ch"><b>${noRec(r) ? "" : `${r.rank}위 `}${link(r)}</b>${r.crank != null ? html` <span class="note">${className(r.class_id ?? null)}${noRec(r) ? "" : ` ${r.crank}위`}</span>` : nothing}${S.schools[r.student_id] ? html` <span class="note">${S.schools[r.student_id]}</span>` : nothing}${fset.has(r.student_id) ? html` <span class="chip warn">관리 대상</span>` : nothing}${al?.get(r.student_id) ? html` <span class="chip warn">경보 ${al.get(r.student_id)}건</span>` : nothing}<span style="margin-left:auto">${see(r)}</span></div>
    <div class="cb"><div>${noRec(r) ? html`총점 <span class="note">기록 없음</span>` : html`총점 <b>${f1(r.final)}</b> · 수학 평균 ${f1(r.math)} · 과학 평균 ${f1(r.sci)}`}</div>
      <div class="note">1지망 ${!r.hope1 ? noHope(r) : r.h1 && r.h1.pv ? html`<span class="chip ${pvClass(r.h1.pv)}">${r.h1.pv}</span> ${r.hope1}${r.h1.m == null ? "" : html` · 합격선 ${gapPt(r.h1.m)}${mathGap(r.h1)}`}` : "-"}</div></div></div>`)}</div>`;
}
