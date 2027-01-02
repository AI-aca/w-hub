// 모의고사 › 성적표(원본 성적표 출력 탭 L1678~L1784): 학생 1명 = A4 2쪽. 화면 = 학생 목록(조건 줄의 센터·학년 안, 처음은 가나다순 · 칸 머리를 누르면 그 칸으로 정렬),
// 줄을 누르면 출력물 보기 창(shared/ui/paper_viewer.ts, 화면_기준 4-8)에서 성적표를 읽고 인쇄한다 — 앞·뒤 학생(← →)·인쇄·PDF로 저장·이미지로 저장·고치러 가기.
//   목록 위: 평균 칩(모든 학생·일괄 내보내기에 같이 들어감) · 일괄 (N명): [고른 학생 인쇄] [일괄 PDF (ZIP)] [일괄 ZIP 이미지] — 원본 1d05daa 의 두 묶음(문서 64)
//   주소: …/report?s=<학생>&o=1 — 창을 열면 방문 기록 하나, 뒤로 가기 = 닫기, 새로 고침·주소 공유 = 같은 창. 닫으면 목록의 그 학생 줄로 돌아간다.
// 숫자·글자는 report_view.ts(원본과 같은 구조), 계산은 계산 파일. 석차·백분위·기본 평균은 늘 시험 전체(전 센터·보존용 기록 포함).
// 평균을 직접 고르면 고른 평균이 모든 학생·일괄 내보내기에 똑같이 들어간다(C-15). 다른 시험을 열면 기본값으로 돌아간다(원본과 같음).
import { html, nothing, type TemplateResult } from "lit-html";
import { avgList, f1, fp } from "../../shared/core/mock_calc";
import { markQ } from "../../shared/core/route";
import { ask, toast } from "../../shared/ui/ui";
import { backToRow, closeViewer, openViewer, redrawViewer, viewerKey, type ViewerSpec } from "../../shared/ui/paper_viewer";
import { printPapers } from "../../shared/ui/paper";
import { can, type App } from "../../shell/app";
import { mockHref, type Opt, stuPick } from "./cond";
import { calcOf, GRADES, labelOf, M, qOf, type Sheet, shown, stuKey, toCalc, visible } from "./state";
import { avgBar, avgNote, fitPages, reportPages } from "./report_view";
import { qtip } from "../../shared/ui/qtip";
import { nameLink, noTakers } from "./results";
import { pdfName, RP, saveImages, savePdf, whoOf, zipAll } from "./report_export";
import { convNa } from "./conv_bad";
import { outReady } from "./out_ready";
import "./report.css";

type P = Opt & { i: number };
/** 줄 차례(칸 머리를 눌러 바꿈 — 원장님 12-29). 순위별 정리와 같은 규칙: 점수는 큰 것부터, 나머지는 작은 것부터 · 빈 값(미응시 · 학년 없음)은 어느 쪽이든 맨 아래 · 같으면 가나다순 ·
 *  다른 화면에 갔다 와도 그대로, 새로 고치면 처음 차례(가나다순) */
type SortKey = "name" | "center" | "school" | "grade" | "conv" | "pct" | "tot";
const SORT: { key: SortKey; asc: boolean } = { key: "name", asc: true };
const HEADS: [SortKey, string][] = [["name", "학생"], ["center", "센터"], ["school", "학교"], ["grade", "학년"], ["conv", "환산 총점"], ["pct", "환산 상위 %"], ["tot", "총점"]];
const isScore = (k: SortKey) => k === "conv" || k === "tot";
function sortVal(s: Sheet, i: number): string | number | null {
  const k = calcOf(s);
  switch (SORT.key) {
    case "center": return s.takers[i].center || null;
    case "school": return s.takers[i].school || null;
    case "grade": { const g = GRADES.indexOf(k.rows[i].grade as typeof GRADES[number]); return g < 0 ? null : g; }
    case "conv": return k.cols.conv.v[i] ?? null;
    case "pct": return k.cols.conv.pct[i] ?? null;
    case "tot": return k.cols.tot.v[i] ?? null;
    default: return null;
  }
}
/** 가나다순으로 놓인 줄을 고른 칸 차례로(창의 앞 · 다음 학생, 고른 학생 인쇄, 일괄 내려받기도 이 차례) */
function inOrder(s: Sheet, rows: P[]): P[] {
  if (SORT.key === "name") return SORT.asc ? rows : rows.reverse();
  const v = new Map(rows.map((p) => [p, sortVal(s, p.i)])), d = SORT.asc ? 1 : -1;
  return rows.sort((a, b) => { // 같으면 앞 차례(가나다순) 그대로 — sort 는 같은 값의 차례를 지킨다
    const x = v.get(a)!, y = v.get(b)!;
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    return d * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko"));
  });
}
const sortTh = (app: App, [key, label]: [SortKey, string]): TemplateResult => {
  const on = SORT.key === key;
  return html`<th class=${isScore(key) || key === "pct" ? "num sort" : "sort"} aria-sort=${on ? (SORT.asc ? "ascending" : "descending") : "none"}
    @click=${() => { Object.assign(SORT, { key, asc: on ? !SORT.asc : !isScore(key) }); app.redraw(); }}>${label}${on ? html` <span class="sort-ar">${SORT.asc ? "▲" : "▼"}</span>` : nothing}</th>`;
};
/** 학생 목록: list = 조건 줄의 센터·학년 안(칸 머리로 고른 차례), all = 이름 찾기(전체 센터, 과거 자료는 보기를 켤 때만) */
function people(s: Sheet): { list: P[]; all: P[] } {
  const opt = (i: number) => ({ i, key: stuKey(s.takers[i]), label: `${labelOf(s.takers[i])} (${s.takers[i].center})`, center: s.takers[i].center, who: { name: s.takers[i].name, name_no: s.takers[i].name_no, tag: s.takers[i].tag ?? "" } });
  const by = (a: Opt, b: Opt) => a.label.localeCompare(b.label, "ko");
  const idx = s.takers.map((_, i) => i);
  return { list: inOrder(s, idx.filter((i) => shown(s.takers[i])).map(opt).sort(by)), all: idx.filter((i) => visible(s.takers[i])).map(opt).sort(by) };
}
/** 고른 학생(인쇄용 체크) · 창을 닫은 뒤 목록에서 돌아갈 학생 · 창을 이 화면에서 열었는지(닫을 때 뒤로 가기) */
const L = { examId: 0, pick: new Set<string>(), after: "", pushed: false };

/** 보기 창 열기: 주소에 o=1 을 붙여 방문 기록 하나(뒤로 가기 = 닫기) */
function openFor(app: App, s: Sheet, key: string, center?: string): void {
  if (center && M.center && M.center !== center) { M.center = center; M.grade = ""; }
  M.stu = key; M.open = true; L.pushed = true;
  location.hash = mockHref(app, s.exam.id, "report");
}

/** 조건 줄 끝: 이름 찾기(전체 센터) — 찾으면 그 학생 성적표 창을 연다 */
export function reportCond(app: App, s: Sheet): { extra: TemplateResult; label: string } {
  const { list, all } = people(s);
  return { extra: stuPick(app, { all, list, cur: M.stu, id: "mk-rp-names", find: (hit) => openFor(app, s, hit.key, hit.center) }), label: "" };
}
/** 성적표 머리의 주 단추는 두지 않는다(내보내기 단추는 같은 무게로 본문 묶음에) */
/** 머리 단추(짜임 글 Zj4Wq8Rt2Kp6Ym3 10 — 일괄 줄을 머리로): 주된 일 = [고른 학생 인쇄], 보조 = [일괄 PDF (ZIP)] [일괄 ZIP 이미지]. 응시자가 없으면 없음 */
export function reportPrimary(_app: App, s: Sheet): TemplateResult | undefined {
  if (!calcOf(s).N) return undefined;
  const picked = people(s).list.filter((p) => L.pick.has(p.key));
  return html`<button class="btn pri" title="체크한 학생 성적표를 한 번에 인쇄(학생마다 새 쪽)" ?disabled=${!picked.length || RP.busy} @click=${() => out("인쇄", picked.map((p) => p.key), printKeys)}>고른 학생 인쇄${picked.length ? ` (${picked.length}명)` : ""}</button>`;
}
export function reportActions(app: App, s: Sheet): TemplateResult | typeof nothing {
  const k = calcOf(s);
  if (!k.N) return nothing;
  const { list } = people(s), all = (kind: "pdf" | "img") => out("내보내기", list.map((p) => p.key), (x, idx) => zipAll(app, x, toCalc(x), calcOf(x), idx, kind));
  return html`${RP.busy ? html`<span class="note" role="status">만드는 중…</span>` : nothing}
    <button class="btn" title=${`고른 센터·학년 학생 ${list.length}명 모두의 PDF를 압축 파일(ZIP) 하나로`} ?disabled=${!list.length || RP.busy} @click=${() => all("pdf")}>모두 PDF로 받기</button>
    <button class="btn" title=${`문자·카톡 전송용: 고른 센터·학년 학생 ${list.length}명 모두, 한 명마다 JPG 2장(1쪽·2쪽)을 압축 파일(ZIP) 하나로`} ?disabled=${!list.length || RP.busy} @click=${() => all("img")}>모두 이미지로 받기</button>`;
}

/** 한 학생 성적표 2쪽(보기 창·인쇄 공용) */
const pagesOf = (s: Sheet, i: number): TemplateResult => {
  const ex = toCalc(s), k = calcOf(s);
  return reportPages(ex, k, i, avgList(ex, k, i, RP.mode, RP.sel), whoOf(s, i));
};
const printKeys = (s: Sheet, idx: number[]): Promise<void> => printPapers(() => html`${idx.map((i) => pagesOf(s, i))}`, fitPages,
  idx.length === 1 ? pdfName(s, idx[0]).replace(/\.pdf$/, "") : `${s.exam.title} [${s.exam.round}차] 결과표 ${idx.length}명`);

/** 내보내기: 내 저장이 끝난 뒤의 시험을 따로 떼어 그 학생들을 찍는다(만드는 사이 값이 얹히면 문항 점수와 합계가 어긋난 종이가 되지 않게). 기다리는 사이 또 누른 것은 버린다 */
let going = false;
async function out(what: "인쇄" | "내보내기", keys: string[], fn: (s: Sheet, idx: number[]) => Promise<void>): Promise<void> {
  if (going) return;
  going = true;
  try {
    const now = await outReady(what);
    if (!now) return;
    const s = structuredClone(now), at = new Map(s.takers.map((t, i) => [stuKey(t), i])), idx = keys.flatMap((k) => at.get(k) ?? []);
    if (idx.length) await fn(s, idx);
  } finally { going = false; }
}
/** 종이를 그린 셈의 번호: 연 채로 점수가 바뀌면(내 저장의 답 · 다른 분의 입력) 셈이 새것이 되어 보이는 종이도 다시 그린다 — 찍히는 것과 보이는 것이 같게 */
const DRAWN = new WeakMap<object, number>();
let drawn = 0;
const verOf = (k: object): string => { let n = DRAWN.get(k); if (!n) DRAWN.set(k, n = ++drawn); return String(n); };

function viewerSpec(app: App, s: Sheet): ViewerSpec {
  const at = (key: string) => people(s).list.find((p) => p.key === key) ?? people(s).all.find((p) => p.key === key);
  return {
    title: "모의고사 성적표", ver: verOf(calcOf(s)),
    list: () => people(s).list,
    load: (key) => { const p = at(key); if (!p) throw new Error("이 시험에 없는 학생입니다. 목록에서 다시 고르세요."); return html`<div class="mrp-wrap">${pagesOf(s, p.i)}</div>`; },
    fit: (root) => fitPages(root),
    print: (key) => out("인쇄", [key], printKeys),
    pdf: (key) => out("내보내기", [key], (x, [i]) => savePdf(app, toCalc(x), calcOf(x), x, i)),
    more: (key) => html`<button class="btn" title="이 학생 성적표를 문자·카톡용 JPG 2장(1쪽·2쪽)으로 저장" ?disabled=${RP.busy}
      @click=${() => void out("내보내기", [key], (x, [i]) => saveImages(app, toCalc(x), calcOf(x), x, i)).then(redrawViewer)}>이미지로 저장</button>`,
    edit: can(app, "scores_mock", "editor") ? () => { M.open = false; L.pushed = false; location.hash = mockHref(app, s.exam.id, "input"); } : undefined, // 점수는 [성적 입력]에서 고친다(열람은 단추 없음 — diag·class 리포트와 같게)
    moved: (key) => { M.stu = key; markQ("mock", qOf()); },
    onClose: (key, byUser) => {
      L.after = key;
      if (byUser && L.pushed) history.back(); // 연 기록을 되돌려 주소가 목록으로(o 없음)
      else if (byUser) { M.open = false; M.stu = key; markQ("mock", qOf()); app.redraw(); }
      L.pushed = false;
      backToRow(`tr[data-stu="${CSS.escape(key)}"]`);
    },
  };
}

export function reportMain(app: App, s: Sheet): TemplateResult {
  if (RP.examId !== s.exam.id) Object.assign(RP, { examId: s.exam.id, mode: "default", sel: [] });
  if (L.examId !== s.exam.id) { L.examId = s.exam.id; L.pick.clear(); }
  if (!M.open && L.after) { M.stu = L.after; L.after = ""; markQ("mock", qOf()); } // 창을 닫고 돌아온 목록: 마지막에 본 학생 줄
  const k = calcOf(s), ex = toCalc(s);
  if (!k.N) { if (viewerKey()) closeViewer(); return noTakers(app, s, "report"); }
  const { list, all } = people(s);
  // 보기 창 ↔ 주소(o=1). 그리기 중에 창을 열고 닫지 않게 다음 틈에
  const target = M.open ? (list.find((p) => p.key === M.stu) ?? all.find((p) => p.key === M.stu)) : undefined;
  queueMicrotask(() => {
    if (target) openViewer(viewerSpec(app, s), target.key); // 열려 있으면 학생·차례만 새것으로
    else if (viewerKey()) closeViewer();
  });
  const cur = list.find((x) => x.key === M.stu) ?? list[0];
  const picked = list.filter((p) => L.pick.has(p.key));
  if (!cur) return html`<div class="content"><div class="card"><div class="empty">고른 센터·학년에 해당하는 학생이 없습니다. 제목 옆에서 [전체 센터]를, 조건 줄에서 [전체 학년]을 고르세요.</div></div></div>`;
  const onPick = async (key: string, e: Event) => {
    const cb = e.target as HTMLInputElement;
    if (key === "default") { // 기본값으로 되돌리기
      if (RP.mode === "default") { cb.checked = true; return; }
      RP.mode = "default"; toast("기본값으로 돌아갔습니다."); app.redraw(); return;
    }
    const box = cb.closest(".avgbar")!;
    const sel = [...box.querySelectorAll<HTMLInputElement>("input[data-avg]:checked")].map((x) => x.dataset.avg!).filter((x) => x !== "default");
    if (!sel.length) { cb.checked = true; toast("평균은 하나 이상 골라야 합니다."); return; }
    if (RP.mode === "default") {
      cb.checked = !cb.checked; // 확인 전에는 그대로
      if (!(await ask("평균 직접 고르기", "기본값은 학생마다 '자기 학년 평균 + 윗학년 평균'이 자동으로 들어갑니다(학년이 없으면 전체 평균). 평균을 직접 고르면 고른 평균이 모든 학생 성적표에 똑같이 들어갑니다(모두 PDF로 받기·모두 이미지로 받기 포함). 직접 고르시겠습니까? [기본값]을 누르면 언제든 되돌릴 수 있습니다.", "직접 고르기"))) return;
      RP.mode = "pick";
    }
    RP.sel = sel; app.redraw();
  };
  const allOn = list.length > 0 && picked.length === list.length;
  const toggle = (key: string, on: boolean) => { if (on) L.pick.add(key); else L.pick.delete(key); app.redraw(); };
  const conv = k.cols.conv;
  // 표 위 안내는 고르기 줄의 [설명] 하나에. 백분위 뜻(석차 ÷ 응시자 수)은 [사용 안내] › 모의고사 사용법 글 '종합성적·순위별 정리'에 있다
  return html`<div class="content">
    <div class="mk-avgrow">${avgBar(ex, k, cur.i, { mode: RP.mode, sel: RP.sel }, onPick)}${qtip(html`${[...avgNote(ex, k, cur.i, { mode: RP.mode, sel: RP.sel }), "석차·상위 %·평균은 이 시험을 본 전체 센터 학생 기준입니다. 성적표 칸의 [보기]로 성적표를 엽니다."].map((t) => html`<span class="mk-note">${t}</span>`)}`)}</div>
    <div class="card"><div class="tbox"><table class="t mk-rp-list" aria-label="성적표 학생 목록">
      <thead><tr><th class="c" style="width:36px"><input type="checkbox" aria-label="모두 고르기" .checked=${allOn} @change=${(e: Event) => { const on = (e.target as HTMLInputElement).checked; for (const p of list) toggle(p.key, on); }}></th>
        ${HEADS.map((h) => sortTh(app, h))}<th>성적표</th></tr></thead>
      <tbody>${list.map((p) => { const r = k.rows[p.i], on = L.pick.has(p.key);
        return html`<tr data-stu=${p.key} class=${p.key === cur.key ? "pick" : ""}>
          <td class="c"><input type="checkbox" aria-label=${`${labelOf(s.takers[p.i])} 고르기`} .checked=${on} @change=${(e: Event) => toggle(p.key, (e.target as HTMLInputElement).checked)}></td>
          <td>${nameLink(app, s.takers[p.i])}</td>
          <td>${s.takers[p.i].center}</td><td>${s.takers[p.i].school || "-"}</td><td>${r.grade || "-"}</td>
          <td class="num">${f1(conv.v[p.i])}</td><td class="num">${fp(conv.pct[p.i], convNa(s.exam, "미응시"))}</td><td class="num">${f1(k.cols.tot.v[p.i])}</td>
          <td><button class="lnk pv-open" aria-label=${`${labelOf(s.takers[p.i])} 성적표 보기`} @click=${() => openFor(app, s, p.key)}>보기</button></td></tr>`; })}</tbody>
    </table></div></div>
  </div>`;
}
