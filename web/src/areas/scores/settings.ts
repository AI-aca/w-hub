// 성적 › 모의고사 › 시험 설정(관리 권한, Q-03. 원본 L1091~L1206): 기본 정보·시행일(Q-08)·환산 비율·'모의 종합 반영 안 함'(Q-09)·
// 실전특강 회차 연결(Q-01)·영역 이름·문항(번호·영역·배점)·학교별 합격 커트라인 줄(그룹 번호 Q-10).
// [시험 설정 저장]을 눌러야 반영된다(성적 입력은 칸마다 자동 저장). 문항을 바꾼 과목에 그사이 다른 분이 점수를 넣었으면 서버가 거절한다.
// 배점을 줄여 이미 넣은 점수가 만점을 넘으면 깎지 않고 거절 + 목록(원본은 깎음 — 일부러 다름, D-04).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { fmax, ITEM_NO, parseRatio } from "../../shared/core/mock_calc";
import { go } from "../../shared/core/route";
import { ask, errMsg, personName, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { type Cutoff, type Item, loadList, loadSheet, M, type Sheet, type Subj, SUBJ_KO } from "./state";

interface LinkOpt { id: number; on_date: string; start_t: string; week_label: string; course: string; term: string; exam_id: number | null }
interface Form {
  key: string; year: string; round: string; title: string; date: string; conv: { math: string; sci: string }; memo: string; inTotal: boolean; link: string;
  areas: Record<Subj, string>; items: Record<Subj, Item[]>; cutoffs: Cutoff[]; busy: boolean; err: string; opts: LinkOpt[] | null;
  /** 설정 화면을 연 때의 과목 변경 번호 — 그사이 다른 분이 그 과목 점수를 넣었으면 서버가 문항 변경을 거절한다 */
  revs: Record<Subj, number>;
}
let F: Form | null = null;
const GRP = ["서울·경기·한과영", "인천·대구", "대전·세종", "광주"]; // 실전특강 커트라인 그룹(3-2 C)과 같은 번호

function formOf(s: Sheet): Form {
  const e = s.exam;
  return { key: `${e.id}:${e.ver}`, revs: { ...e.revs }, year: String(e.school_year), round: String(e.round), title: e.title, date: e.date, conv: { ...e.conv }, memo: e.memo,
    inTotal: e.in_mock_total, link: e.class_session_id ? String(e.class_session_id) : "", areas: { math: e.areas.math.join(", "), sci: e.areas.sci.join(", ") },
    items: { math: s.items.math.map((x) => ({ ...x })), sci: s.items.sci.map((x) => ({ ...x })) }, cutoffs: s.cutoffs.map((c) => ({ ...c })), busy: false, err: "", opts: null };
}
const areaList = (t: string) => t.split(",").map((x) => x.trim()).filter(Boolean);
const num = (v: string): number | null => (v.trim() === "" ? null : Number(v));

async function loadOpts(app: App, f: Form): Promise<void> {
  try { f.opts = (await api<{ rows: LinkOpt[] }>("mockLinkOptions")).rows; } catch (e) { f.err = errMsg(e); f.opts = []; }
  app.redraw();
}

async function save(app: App, s: Sheet, f: Form): Promise<void> {
  const bad = (["math", "sci"] as Subj[]).flatMap((sb) => f.items[sb].filter((x) => !ITEM_NO.test(x.no)).map((x) => `${SUBJ_KO[sb]} '${x.no}'`));
  if (bad.length) { f.err = `문항번호는 1 또는 1-1 형식입니다: ${bad.join(", ")}`; app.redraw(); return; }
  // 지우는 문항에 점수가 있으면 확인(원본 B-23)
  const gone = (["math", "sci"] as Subj[]).flatMap((sb) => s.items[sb].filter((o) => !f.items[sb].some((x) => x.id === o.id)).map((o) => {
    const i = s.items[sb].indexOf(o), n = s.takers.filter((t) => (sb === "math" ? t.m : t.s)[i] != null).length;
    return n ? `${SUBJ_KO[sb]} ${o.no}번(${n}명)` : "";
  })).filter(Boolean);
  if (gone.length && !(await ask("문항 지우기", `지우는 문항의 점수도 함께 지워집니다: ${gone.join(", ")}. 저장할까요?`, "저장"))) return;
  f.busy = true; f.err = ""; app.redraw();
  try {
    M.sheet = await api<Sheet>("mockConfigSave", {
      id: s.exam.id, ver: s.exam.ver, revs: f.revs, school_year: Number(f.year), round: Number(f.round), title: f.title, date: f.date, conv: f.conv, memo: f.memo,
      in_mock_total: f.inTotal, class_session_id: f.link || null, areas: { math: areaList(f.areas.math), sci: areaList(f.areas.sci) },
      items: { math: f.items.math, sci: f.items.sci }, cutoffs: f.cutoffs.map((c) => ({ name: c.name, math: c.math, sci: c.sci, grp: c.grp })),
    });
    F = null; toast("시험 설정을 저장했습니다.", "ok"); await loadList(app);
  } catch (e) { f.err = errMsg(e); f.busy = false; }
  app.redraw();
}

function itemTable(app: App, f: Form, sb: Subj): TemplateResult {
  const areas = areaList(f.areas[sb]), its = f.items[sb];
  const add = (n: number) => { const last = its.at(-1); for (let i = 0; i < n; i++) its.push({ id: null, no: String((Number(last?.no.split("-")[0]) || its.length) + i + 1), area: areas[0] ?? "", max: last?.max ?? 0 }); app.redraw(); };
  const total = its.reduce((a, x) => a + (Number(x.max) || 0), 0);
  return html`<div class="card"><div class="ch"><h3>${SUBJ_KO[sb]} 문항</h3><span class="note">${its.length}문항 · 만점 ${fmax(total)}</span><div class="sp"></div>
      ${[1, 5, 10].map((n) => html`<button class="btn sm" @click=${() => add(n)}>+${n}문항</button>`)}</div>
    <div class="cb" style="max-height:420px;overflow:auto"><table class="t mk-items"><thead><tr><th>번호</th><th>영역</th><th>배점</th><th></th></tr></thead><tbody>
      ${its.map((x, i) => html`<tr>
        <td><input class="sel" aria-label=${`${SUBJ_KO[sb]} ${i + 1}번째 문항번호`} .value=${x.no} @input=${(e: Event) => { x.no = (e.target as HTMLInputElement).value.trim(); }}></td>
        <td><select class="sel" aria-label=${`${SUBJ_KO[sb]} ${x.no} 영역`} @change=${(e: Event) => { x.area = (e.target as HTMLSelectElement).value; app.redraw(); }}>
          <option value="" ?selected=${!x.area}>-</option>${areas.map((a) => html`<option ?selected=${a === x.area}>${a}</option>`)}${x.area && !areas.includes(x.area) ? html`<option selected>${x.area}</option>` : nothing}</select></td>
        <td><input class="sel" type="number" min="0" step="0.5" aria-label=${`${SUBJ_KO[sb]} ${x.no} 배점`} .value=${String(x.max)} @change=${(e: Event) => { x.max = Number((e.target as HTMLInputElement).value) || 0; app.redraw(); }}></td>
        <td><button class="btn sm" aria-label=${`${SUBJ_KO[sb]} ${x.no} 문항 지우기`} @click=${() => { its.splice(i, 1); app.redraw(); }}>✕</button></td></tr>`)}
    </tbody></table>${its.length ? nothing : html`<div class="note">문항이 없습니다. +문항으로 추가하세요.</div>`}</div></div>`;
}

export function settingsMain(app: App, s: Sheet): TemplateResult {
  const key = `${s.exam.id}:${s.exam.ver}`;
  if (!F || !F.key.startsWith(`${s.exam.id}:`) || (F.key !== key && !F.busy)) F = formOf(s);
  const f = F;
  if (!f.opts) void loadOpts(app, f);
  const km = parseRatio(f.conv.math), ks = parseRatio(f.conv.sci);
  const mt = f.items.math.reduce((a, x) => a + (Number(x.max) || 0), 0), st = f.items.sci.reduce((a, x) => a + (Number(x.max) || 0), 0);
  const inp = (label: string, v: string, set: (x: string) => void, type = "text") => html`<label>${label}<input class="sel" type=${type} aria-label=${label} .value=${v} @input=${(e: Event) => set((e.target as HTMLInputElement).value)} @change=${() => app.redraw()}></label>`;
  const optLabel = (o: LinkOpt) => `${o.on_date} ${o.start_t}${o.week_label ? ` · ${o.week_label}` : ""} · ${o.course} ${o.term}`;
  return html`<div class="content mk-set">
    <div class="pickbar"><span class="note">바꾼 뒤 <b>시험 설정 저장</b>을 눌러야 반영됩니다. 마지막 저장: ${personName(s.exam.updated_by, s.exam.updated_by_name, app.me.user) || "-"}</span><div class="sp"></div>
      <button class="btn" @click=${async () => {
        if (!(await ask("시험 삭제", `${s.exam.school_year}학년도 ${s.exam.round}차 시험을 목록에서 지웁니다. 응시자·점수는 DB 에 '삭제' 표시로 남아 원장님 요청으로 되살릴 수 있습니다. 실전특강 연결은 풀립니다. 지울까요?`, "삭제"))) return;
        try { await api("mockDelete", { id: s.exam.id, ver: s.exam.ver }); toast("시험을 지웠습니다.", "ok"); F = null; M.id = 0; M.sheet = null; await loadList(app); go(app.ws, "scores"); } catch (e) { toast(errMsg(e), "bad"); }
      }}>시험 삭제</button>
      <button class="btn pri" ?disabled=${f.busy} @click=${() => save(app, s, f)}>${f.busy ? "저장 중…" : "시험 설정 저장"}</button></div>
    ${f.err ? html`<div class="card" style="margin-bottom:12px;border-color:var(--bad)"><div class="cb" style="color:var(--bad)"><b>${f.err}</b>
      <button class="btn sm" style="margin-left:8px" @click=${async () => { F = null; await loadSheet(app, s.exam.id, true); }}>새로 불러오기(고친 내용 버림)</button></div></div>` : nothing}
    <div class="mk-cols">
      <div class="card"><div class="ch"><h3>기본 정보</h3></div><div class="cb frm">
        ${inp("학년도", f.year, (x) => { f.year = x; }, "number")}${inp("차수", f.round, (x) => { f.round = x; }, "number")}${inp("시험 이름", f.title, (x) => { f.title = x; })}
        ${inp("시행일", f.date, (x) => { f.date = x; }, "date")}${inp("수학 환산 비율", f.conv.math, (x) => { f.conv.math = x; })}${inp("과학 환산 비율", f.conv.sci, (x) => { f.conv.sci = x; })}
        <label>메모<textarea class="cellta" aria-label="메모" .value=${f.memo} @input=${(e: Event) => { f.memo = (e.target as HTMLTextAreaElement).value; }}></textarea></label>
        <div class="note">성적표 제목: [ ${f.year}학년도 영재학교 대비 ] ${f.title} [${f.round}차] 결과표</div>
        <div class="note">환산 만점: 수학 ${fmax(mt * km)} + 과학 ${fmax(st * ks)} = <b>${fmax(mt * km + st * ks)}</b>${mt + st ? nothing : html` <span class="chip warn">배점 없음</span>`}</div>
      </div></div>
      <div class="card"><div class="ch"><h3>모의 종합·실전특강 연결</h3></div><div class="cb frm">
        <label style="flex-direction:row;gap:6px;align-items:center"><input type="checkbox" .checked=${!f.inTotal} @change=${(e: Event) => { f.inTotal = !(e.target as HTMLInputElement).checked; if (!f.inTotal) f.link = ""; app.redraw(); }}> 모의 종합 반영 안 함(형성평가 등)</label>
        <label>실전특강 모의 회차
          <select class="sel" aria-label="실전특강 모의 회차" ?disabled=${!f.inTotal} @change=${(e: Event) => { f.link = (e.target as HTMLSelectElement).value; app.redraw(); }}>
            <option value="" ?selected=${!f.link}>잇지 않음</option>
            ${(f.opts ?? []).filter((o) => !o.exam_id || o.exam_id === s.exam.id || String(o.id) === f.link).map((o) => html`<option value=${String(o.id)} ?selected=${String(o.id) === f.link}>${optLabel(o)}</option>`)}
            ${f.link && f.opts && !f.opts.some((o) => String(o.id) === f.link) && s.exam.link ? html`<option value=${f.link} selected>${optLabel({ ...s.exam.link, exam_id: s.exam.id })}</option>` : nothing}
          </select></label>
        <div class="note">이으면 그 회차의 실전특강 쪽 모의 원점수·만점은 이 시험에서 읽습니다(실전특강 입력표에서는 고칠 수 없음). 과목 원점수 = 실전특강 과목 이름과 같은 영역의 점수 합, 만점 = 그 영역 만점.
          커트라인 줄의 그룹 번호를 정하면 그 총점이 실전특강 1지망 판단의 안전선이 됩니다.</div>
      </div></div>
    </div>
    <div class="card" style="margin-top:12px"><div class="ch"><h3>영역 이름</h3><span class="note">쉼표로 구분, 과목마다 10개까지(순서대로 성적표에 표시)</span></div><div class="cb frm">
      ${inp("수학 영역", f.areas.math, (x) => { f.areas.math = x; })}${inp("과학 영역", f.areas.sci, (x) => { f.areas.sci = x; })}</div></div>
    <div class="mk-cols" style="margin-top:12px">${itemTable(app, f, "math")}${itemTable(app, f, "sci")}</div>
    <div class="card" style="margin-top:12px"><div class="ch"><h3>학교별 합격 커트라인(환산 점수)</h3><span class="note">최대 20줄, 이름이 빈 줄은 저장하지 않음</span><div class="sp"></div>
      <button class="btn sm" ?disabled=${f.cutoffs.length >= 20} @click=${() => { f.cutoffs.push({ name: "", math: null, sci: null, grp: null }); app.redraw(); }}>+ 줄</button></div>
      <div class="cb"><table class="t mk-cut"><thead><tr><th>구분(학교)</th><th>수학 환산</th><th>과학 환산</th><th>총점</th><th>실전특강 그룹</th><th></th></tr></thead><tbody>
        ${f.cutoffs.map((c, i) => html`<tr>
          <td><input class="sel" aria-label=${`커트라인 ${i + 1} 이름`} .value=${c.name} @input=${(e: Event) => { c.name = (e.target as HTMLInputElement).value; }}></td>
          <td><input class="sel" type="number" aria-label=${`커트라인 ${i + 1} 수학`} .value=${c.math == null ? "" : String(c.math)} @change=${(e: Event) => { c.math = num((e.target as HTMLInputElement).value); app.redraw(); }}></td>
          <td><input class="sel" type="number" aria-label=${`커트라인 ${i + 1} 과학`} .value=${c.sci == null ? "" : String(c.sci)} @change=${(e: Event) => { c.sci = num((e.target as HTMLInputElement).value); app.redraw(); }}></td>
          <td class="num">${c.math == null && c.sci == null ? "-" : fmax((c.math ?? 0) + (c.sci ?? 0))}</td>
          <td><select class="sel" aria-label=${`커트라인 ${i + 1} 그룹`} @change=${(e: Event) => { const v = (e.target as HTMLSelectElement).value; c.grp = v === "" ? null : Number(v); }}>
            <option value="" ?selected=${c.grp == null}>잇지 않음</option>${GRP.map((g, gi) => html`<option value=${String(gi)} ?selected=${c.grp === gi}>${g}</option>`)}</select></td>
          <td><button class="btn sm" aria-label=${`커트라인 ${i + 1} 지우기`} @click=${() => { f.cutoffs.splice(i, 1); app.redraw(); }}>✕</button></td></tr>`)}
      </tbody></table></div></div>
  </div>`;
}
