// 온라인 진단 › 성적표(성적·온라인 진단 보기): 제출한 응시 목록 → 줄을 누르면 출력물 보기 창(앞·뒤 학생 · 인쇄 · PDF).
//   종이: 총점·백분위·성취 단계(문항이 없는 영역은 백분위·단계·학급 평균을 '-' — 0/0 을 '상위 50% · 평범'으로 보이지 않게) · 영역 5(점수·상위 %·단계·학급 평균) · 난이도 · 학급 추천 · 코멘트. 확정 전 점수는 '채점 확정 전' 표시.
//   종이 아래(인쇄 안 됨): 학급 고르기·최저학급 평균 · 코멘트 고쳐 쓰기·AI 로 만들기(편집 권한만).
//   서버: diagReport · diagCommentSave · diagCommentAi(supabase/functions/api/areas/diag/report.ts·comments.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { type AvgSet, SECTIONS } from "../../shared/core/diag_calc";
import { paperSheet, printPapers } from "../../shared/ui/paper";
import { openViewer, reloadViewer, redrawViewer } from "../../shared/ui/paper_viewer";
import { sortRows, table, type Col, type TableState } from "../../shared/ui/table";
import { grow } from "../../shared/ui/textbox";
import { errMsg, toast, ymd } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { href, withQ } from "../../shared/core/route";
import { S } from "./bank/state";
import { type AttemptRow, GRADE_KO, gradeChip, paperChip, pickFirst, pt, score, waiting } from "./common";

interface Comment { kind: string; section: string; body: string; source: string; ver: number }
interface Rep {
  attempt: { id: number; paper_title: string; taker_name: string; grade: string; class_name: string; grade_status: string; total: number | null; max: number | null; test_date: string | null; is_overtime: boolean };
  overall: { pct: number; level: string; label: string; population: number };
  sections: { key: string; ko: string; s: number; m: number; pct: number; level: string }[];
  difficulties: { key: string; s: number; m: number }[];
  recommend: string | null; chosen: string; classes: string[]; class_avg: AvgSet | null; lowest: boolean; comments: Comment[];
}
const C = { ws: "", pid: -1, rows: null as AttemptRow[] | null, err: "" };
const R = { cls: new Map<string, string>(), lowest: false, cache: new Map<string, Rep>(), edit: new Map<string, string>(), busy: false, cols: [] as Col<AttemptRow>[] };
const TS: TableState = { sort: "", desc: false };

async function load(app: App): Promise<void> {
  C.pid = S.pid;
  try { C.rows = (await api<{ rows: AttemptRow[] }>("diagAttempts", { paper_id: S.pid })).rows.filter((r) => r.status === "submitted"); C.err = ""; } catch (e) { C.err = errMsg(e); }
  app.redraw();
}

export function reportMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, rows: null, err: "" });
  if (!S.pid) return withHead(head({ title: "성적표" }), pickFirst("이 시험지의 성적표", app.ws));
  if (C.pid !== S.pid) { C.rows = null; void load(app); }
  const rows = C.rows;
  const hd = head({ title: "성적표", chips: html`${paperChip()}${rows ? html`<span class="chip">${rows.length}명</span>` : nothing}`,
    actions: html`<button class="btn" @click=${() => void load(app)}>새로 불러오기</button>` });
  if (!rows) return withHead(hd, waiting(C.err, () => void load(app)));
  const cols: Col<AttemptRow>[] = [
    { key: "name", label: "이름", value: (r) => r.taker_name, left: true, cell: (r) => html`<b>${r.taker_name}</b>` },
    { key: "grade", label: "학년", value: (r) => r.grade_at ?? "" },
    { key: "cls", label: "학급", value: (r) => r.class_name || "-" },
    { key: "date", label: "응시일", value: (r) => r.test_date, cell: (r) => ymd(r.test_date) || "-" },
    { key: "score", label: "점수", value: (r) => r.total, num: true, cell: (r) => score(r.total, r.max) },
    { key: "gs", label: "채점", value: (r) => r.grade_status, cell: (r) => gradeChip(r.grade_status) },
    { key: "go", label: "성적표", value: () => null, cell: (r) => html`<button class="btn sm pv-open" @click=${(e: Event) => { e.stopPropagation(); open(app, r.id); }}>보기</button>` },
  ];
  R.cols = cols; // 보기 창의 앞·뒤 학생 = 표에 보이는 차례(고른 정렬 그대로)
  return withHead(hd, html`<div class="content diag"><div class="card"><div class="cb flush" data-testid="diag-report-list">${table(rows, cols, TS,
    { redraw: app.redraw, narrow: ["name", "go"], onRow: (r) => open(app, r.id), empty: "아직 제출한 응시가 없습니다." })}</div></div></div>`);
}

const commentOf = (r: Rep, kind: string, section = "") => r.comments.find((c) => c.kind === kind && c.section === section);
/** 보기 창 아래에서 고치고 저장하지 않은 코멘트가 있는지(R.edit 열쇠 = 응시 id|kind|section) */
const commentDirty = (): boolean => [...R.edit].some(([k, v]) => {
  const [id, kind, section] = k.split("|"), r = R.cache.get(id);
  return v !== ((r && commentOf(r, kind, section)?.body) ?? "");
});
const pctText = (p: number) => `상위 ${pt(Math.round(p * 10) / 10)}%`;

function sheet(app: App, r: Rep): TemplateResult {
  const a = r.attempt, avg = r.class_avg;
  const info = [a.taker_name, a.grade, a.class_name, a.test_date ? ymd(a.test_date) : ""].filter(Boolean).join(" · ");
  const body = html`<div class="dr">
    ${a.grade_status !== "confirmed" ? html`<p class="dr-warn">채점 확정 전(${GRADE_KO[a.grade_status] ?? a.grade_status}) 점수입니다.</p>` : nothing}
    <div class="dr-kpi"><div><span>총점</span><b>${score(a.total, a.max)}</b></div><div><span>전체 백분위</span><b>${pctText(r.overall.pct)}</b></div>
      <div><span>성취 단계</span><b>${r.overall.level}</b></div><div><span>위치</span><b>${r.overall.label}</b></div></div>
    <p class="dr-note">모집단: 이 시험지를 제출한 ${r.overall.population}명${r.recommend ? ` · 추천 학급: ${r.recommend}` : ""}${r.chosen ? ` · 비교 학급: ${r.chosen}${r.lowest ? "(최저학급 평균)" : ""}` : ""}</p>
    <h4>영역별</h4>
    <div class="tbox"><table class="t"><thead><tr><th class="left">영역</th><th>점수</th><th>정답률</th><th>백분위</th><th>단계</th><th>학급 평균</th></tr></thead><tbody>
      ${r.sections.map((s) => html`<tr><td class="left">${s.ko}</td><td>${pt(s.s)} / ${pt(s.m)}</td><td>${s.m ? `${Math.round((s.s / s.m) * 100)}%` : "-"}</td>
        <td>${s.m ? pctText(s.pct) : "-"}</td><td>${s.m ? s.level : "-"}</td><td>${s.m && avg?.[s.key as keyof AvgSet] != null ? pt(Math.round(avg[s.key as keyof AvgSet]! * 10) / 10) : "-"}</td></tr>`)}
      <tr><td class="left"><b>합계</b></td><td><b>${score(a.total, a.max)}</b></td><td>${a.max ? `${Math.round(((a.total ?? 0) / a.max) * 100)}%` : "-"}</td><td>${pctText(r.overall.pct)}</td><td>${r.overall.level}</td>
        <td>${avg?.total != null ? pt(Math.round(avg.total * 10) / 10) : "-"}</td></tr></tbody></table></div>
    <h4>난이도별</h4>
    <div class="tbox"><table class="t"><thead><tr>${r.difficulties.map((d) => html`<th>${d.key}</th>`)}</tr></thead>
      <tbody><tr>${r.difficulties.map((d) => html`<td>${d.m ? `${pt(d.s)} / ${pt(d.m)}` : "-"}</td>`)}</tr></tbody></table></div>
    <h4>코멘트</h4>
    <div class="dr-c"><b>종합</b><p>${commentOf(r, "overall")?.body || "-"}</p></div>
    ${r.sections.map((s) => { const c = commentOf(r, "section", s.key); return c?.body ? html`<div class="dr-c"><b>${s.ko}</b><p>${c.body}</p></div>` : nothing; })}
    ${commentOf(r, "note")?.body ? html`<div class="dr-c"><b>기타사항</b><p>${commentOf(r, "note")!.body}</p></div>` : nothing}
  </div>`;
  return paperSheet({ ws: app.ws, org: wsName(app), title: `${a.paper_title} 성적표`, info }, body, { page: 1, pages: 1, cls: "dr-sheet flow" });
}

async function fetchRep(key: string): Promise<Rep> {
  const cls = R.cls.get(key) ?? "";
  const r = await api<Rep>("diagReport", { attempt_id: Number(key), ...(cls ? { cls } : {}), lowest: R.lowest });
  R.cache.set(key, r);
  return r;
}

function open(app: App, id: number): void {
  const list = () => sortRows(C.rows ?? [], R.cols, TS).map((r) => ({ key: String(r.id), label: `${r.taker_name}${r.class_name ? ` (${r.class_name})` : ""}` }));
  const print = (key: string) => { const r = R.cache.get(key); return r ? printPapers(() => sheet(app, r), undefined, `${r.attempt.taker_name} 성적표`) : undefined; };
  openViewer({
    title: "진단 성적표", list, load: async (key) => sheet(app, await fetchRep(key)), print,
    pdf: (key) => { toast("인쇄 창이 열리면 대상(프린터)에서 ‘PDF로 저장’을 고르세요."); return print(key); },
    edit: can(app, "scores_diag", "editor") ? () => { location.hash = withQ(href(app.ws, "diag", "grading"), { p: S.pid }); } : undefined,
    below: (key) => below(app, key), dirty: commentDirty, moved: () => { R.edit.clear(); }, onClose: () => { R.edit.clear(); }, width: 794,
  }, String(id));
}

/** 종이 아래(인쇄 안 됨): 비교 학급 · 코멘트 고치기 */
function below(app: App, key: string): TemplateResult {
  const r = R.cache.get(key);
  if (!r) return html``;
  const ed = can(app, "scores_diag", "editor");
  const kinds = [{ kind: "overall", section: "", label: "종합" }, ...SECTIONS.map((s) => ({ kind: "section", section: s, label: r.sections.find((x) => x.key === s)?.ko ?? s })), { kind: "note", section: "", label: "기타사항" }];
  const k = (kind: string, section: string) => `${key}|${kind}|${section}`;
  const saveOne = async (kind: string, section: string) => {
    const cur = commentOf(r, kind, section);
    R.busy = true; redrawViewer();
    try {
      const x = await api<{ comments: Comment[]; conflict?: boolean }>("diagCommentSave", { attempt_id: Number(key), kind, section, body: R.edit.get(k(kind, section)) ?? "", ver: cur?.ver ?? 0 });
      r.comments = x.comments; R.edit.delete(k(kind, section));
      if (x.conflict) toast("그사이 다른 분이 이 코멘트를 고쳤습니다. 새 글을 보고 다시 고쳐 주세요.", "bad"); else toast("저장했습니다.", "ok");
      reloadViewer();
    } catch (e) { toast(errMsg(e), "bad"); }
    R.busy = false; redrawViewer();
  };
  const ai = async () => {
    R.busy = true; redrawViewer();
    try {
      const x = await api<{ comments: Comment[]; warn?: string }>("diagCommentAi", { attempt_id: Number(key), cls: R.cls.get(key) ?? "" });
      r.comments = x.comments;
      if (x.warn) toast(x.warn, "bad"); else toast("AI 코멘트를 만들었습니다.", "ok"); // 일부만 읽었으면 못 만든 칸과 지시문 확인 까닭
      reloadViewer();
    }
    catch (e) { toast(errMsg(e), "bad"); }
    R.busy = false; redrawViewer();
  };
  return html`<div class="dr-below" data-testid="diag-report-below">
    <div class="diag-row"><label class="diag-inline">비교 학급 <select class="sel" aria-label="비교 학급" .value=${live(R.cls.get(key) ?? r.chosen)} @change=${(e: Event) => {
        R.cls.set(key, (e.target as HTMLSelectElement).value); reloadViewer(); }}>
        <option value="">(자동)</option>${[...new Set([...r.classes, r.chosen].filter(Boolean))].map((c) => html`<option value=${c} ?selected=${c === (R.cls.get(key) ?? r.chosen)}>${c}</option>`)}</select></label>
      <label class="diag-inline"><input type="checkbox" .checked=${live(R.lowest)} @change=${(e: Event) => { R.lowest = (e.target as HTMLInputElement).checked; reloadViewer(); }}>최저학급 평균과 비교</label></div>
    ${ed ? html`<div class="diag-row diag-gap"><b>코멘트 고치기</b><div class="sp"></div>
        <button class="btn" data-testid="diag-comment-ai" ?disabled=${R.busy || r.attempt.total == null} @click=${() => void ai()}>AI 로 종합·영역 코멘트 만들기</button></div>
      ${kinds.map((c) => {
        const cur = commentOf(r, c.kind, c.section), v = R.edit.get(k(c.kind, c.section)) ?? cur?.body ?? "", dirty = R.edit.has(k(c.kind, c.section)) && v !== (cur?.body ?? "");
        return html`<div class="dr-edit"><span class="cf-l">${c.label}${cur?.source === "ai" ? html` <span class="chip">AI</span>` : nothing}</span>
          <textarea ${grow()} aria-label=${`${c.label} 코멘트`} data-testid=${`diag-comment-${c.kind}${c.section ? `-${c.section}` : ""}`} maxlength="10000" .value=${live(v)}
            @input=${(e: Event) => { R.edit.set(k(c.kind, c.section), (e.target as HTMLTextAreaElement).value); redrawViewer(); }}></textarea>
          <button class="btn sm" ?disabled=${R.busy || !dirty} @click=${() => void saveOne(c.kind, c.section)}>저장</button></div>`;
      })}` : nothing}
  </div>`;
}
