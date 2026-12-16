// 수업: 학생·반편성 — 반 배정, 반편성 점수(대수·기하·조합 → 총점 자동), 요약 막대(인원/점수), 머리글 정렬.
// 칸 저장은 rosterSave 칸 길(field·value·from): 칸마다 따로 보내 같은 학생의 다른 칸을 두 분이 동시에 고쳐도 둘 다 남는다.
// 공용 칸 저장 줄(log.ts cellSave — 연결 끊김 보관·충돌 창·저장 표시)과 공용 입력 표(shared/ui/grid)를 쓴다. 학생 이름을 누르면 학생 요약 옆 창(센터 밖 학생은 이름 글자만).
import { html, nothing, type TemplateResult } from "lit-html";
import { stuHref } from "../../shared/core/sturoute";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { drafts } from "../../shared/ui/drafts";
import { api } from "../../shared/core/api";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { errMsg, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, centersOf } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, className, classShort, type Enr, loadRoster, S } from "./state";
import { classCond } from "./cond";
import { cellSave, classLogButton, heldRaw, saveOnce, saveView, sendingCell } from "./log";
import { stuSees } from "../../shell/studentreg";

const SC = [["alg", "대수"], ["geo", "기하"], ["com", "조합"]] as const;
type F = "class_id" | "status" | "alg" | "geo" | "com" | "note";
const F_KO: Record<F, string> = { class_id: "반", status: "수강 상태", alg: "대수", geo: "기하", com: "조합", note: "메모" };
const V = { summary: "people" as "people" | "score", sort: "name", desc: false, showLeft: false };
interface RosterResp { ok: boolean; conflict?: boolean; ver: number; scores: Enr["scores"]; value: unknown }

const nameOf = (r: Enr) => `${r.name}${r.name_no ? ` (${r.name_no})` : ""}`;
const qk = (r: Enr, f: F) => `roster:${S.courseId}:${r.student_id}:${f}`;
/** 화면 자료의 지금 값(칸마다) */
const valOf = (r: Enr, f: F): unknown => f === "class_id" ? r.class_id : f === "status" ? r.status : f === "note" ? r.note : r.scores[f] ?? null;
const setVal = (r: Enr, f: F, v: unknown) => {
  if (f === "class_id") r.class_id = v == null || v === "" ? null : Number(v);
  else if (f === "status") r.status = v === "left" ? "left" : "active";
  else if (f === "note") r.note = String(v ?? "");
  else r.scores = { ...r.scores, [f]: v == null || v === "" ? null : Number(v) };
};
const show = (f: F, v: unknown): string => v == null || v === "" ? "" : f === "class_id" ? className(Number(v)) || "미배정" : f === "status" ? (v === "left" ? "그만둠" : "수강 중") : String(v);

// 점수·메모 칸: 쓰던 글을 저장될 때까지 보관(앞 칸 저장 응답으로 화면을 다시 그려도 지워지지 않게, shared/ui/drafts.ts)
const D = drafts();
const dk = (r: Enr, k: string) => `${S.courseId}:${r.student_id}:${k}`; // 과정마다 따로(같은 학생이 다른 과정에도 있을 수 있음)

/** 칸 하나 저장. 글 칸(점수·메모)은 raw = 쓴 글, 보낼 값은 숫자·null 로 */
function save(app: App, r: Enr, f: F, raw: string, done?: { ok: () => void; drop: () => void }): void {
  const value = f === "class_id" ? (raw ? Number(raw) : null) : f === "status" || f === "note" ? raw : raw.trim() === "" ? null : Number(raw);
  void cellSave({
    app, screen: "roster", key: qk(r, f), label: `${nameOf(r)} ${F_KO[f]}`, raw, before: valOf(r, f),
    put: async (from) => {
      const x = await api<RosterResp>("rosterSave", { course_id: S.courseId, student_id: r.student_id, field: f, value, from });
      r.ver = x.ver; r.scores = x.scores;
      if (x.conflict) return { conflict: x.value };
      setVal(r, f, x.value);
      return { value: x.value };
    },
    show: (v) => show(f, v), set: (v) => setVal(r, f, v),
    ok: done?.ok, drop: done?.drop,
  });
}
const keep = (r: Enr, f: F) => {
  const k = dk(r, f), saved = heldRaw(qk(r, f)) ?? (valOf(r, f) == null ? "" : String(valOf(r, f)));
  return { v: live(D.value(k, saved)), input: D.input(k), blur: D.blur(k, saved) };
};
/** 칸 글 저장(change): 성공이면 보낸 글과 같은 보관을 바로 지우고(서버가 85.50→85.5 로 돌려줘도 남지 않게), 실패면 버린다 */
const saveText = (app: App, r: Enr, f: F, v: string) => {
  const k = dk(r, f);
  D.sending(k);
  save(app, r, f, v, { ok: () => D.saved(k, v), drop: () => D.drop(k) });
};

function addDialog(app: App): void {
  const st = { q: "", rows: [] as { id: string; name: string; name_no: number; center_id: number | null; school_name: string }[], pick: new Set<string>(), busy: false };
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  const search = async (redraw: () => void) => {
    try { st.rows = (await api<{ rows: typeof st.rows }>("rosterCandidates", { course_id: S.courseId, q: st.q })).rows; } catch (e) { toast(errMsg(e), "bad"); }
    redraw();
  };
  const d = openDialog("학생 추가", (close, redraw) => html`<div class="db">
    <div class="bar"><input class="sel" type="search" placeholder="이름·학교" aria-label="학생 찾기" .value=${st.q} @input=${(e: Event) => { st.q = (e.target as HTMLInputElement).value; }}
      @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") void search(redraw); }}><button class="btn" @click=${() => search(redraw)}>찾기</button></div>
    <div style="max-height:320px;overflow:auto">${st.rows.length ? st.rows.map((r) => html`<label class="item"><input type="checkbox" .checked=${st.pick.has(r.id)}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) st.pick.add(r.id); else st.pick.delete(r.id); redraw(); }}>
      ${r.name}${r.name_no ? ` (${r.name_no})` : ""}<small>${r.school_name} ${cn(r.center_id)}</small></label>`) : html`<div class="note">학생 명부에서 찾습니다. 명부에 없으면 학생 메뉴에서 먼저 등록하세요.</div>`}</div>
  </div><div class="df"><span class="note">${st.pick.size}명 선택</span><div class="sp"></div><button class="btn" @click=${close}>취소</button>
    <button class="btn pri" ?disabled=${!st.pick.size || st.busy} @click=${async () => {
      st.busy = true; redraw();
      try {
        S.roster = (await saveOnce(app, "roster", () => api<{ rows: Enr[] }>("rosterAdd", { course_id: S.courseId, student_ids: [...st.pick] }))).rows;
        toast(`${st.pick.size}명을 넣었습니다.`, "ok"); close(); app.redraw();
      } catch (e) { toast(errMsg(e), "bad"); st.busy = false; redraw(); }
    }}>넣기</button></div>`, { leave: savingLeave(() => st.busy) });
  void search(d.redraw);
}

function summary(rows: Enr[]): TemplateResult {
  const cls = classes();
  if (V.summary === "score") {
    const avg = (k: string) => { const v = rows.map((r) => r.scores[k]).filter((x): x is number => x != null); return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(1) : "-"; };
    return html`<span>총점 평균 <b>${avg("total")}</b></span>${SC.map(([k, n]) => html`<span>${n} 평균 <b>${avg(k)}</b></span>`)}`;
  }
  const un = rows.filter((r) => !cls.some((c) => c.id === r.class_id)).length;
  return html`<span>총 학생 <b>${rows.length}</b>명</span>${cls.map((c) => html`<span title=${c.name}>${classShort(c)} <b>${rows.filter((r) => r.class_id === c.id).length}</b>명</span>`)}<span>미배정 <b>${un}</b>명</span>`;
}

export function rosterMain(app: App): TemplateResult {
  const ed = can(app, "class", "editor");
  const toStudent = can(app, "students", "viewer");
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "";
  // 무엇을 볼지(요약 종류 · 그만둔 학생)는 조건 줄(화면_기준 3-0)
  const cond = classCond(app, {
    summary: [V.summary === "score" ? "점수 정보" : "인원 정보", V.showLeft ? "그만둔 학생 포함" : ""].filter(Boolean).join(" · "),
    body: html`${cf(html`<select class="sel" style="width:auto" aria-label="요약 종류" @change=${(e: Event) => { V.summary = (e.target as HTMLSelectElement).value as typeof V.summary; app.redraw(); }}>
      <option value="people" ?selected=${V.summary === "people"}>인원 정보</option><option value="score" ?selected=${V.summary === "score"}>점수 정보</option></select>`)}
      ${cf(html`<label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${V.showLeft} @change=${(e: Event) => { V.showLeft = (e.target as HTMLInputElement).checked; app.redraw(); }}>그만둔 학생도 보기</label>`)}`,
  });
  const hd = (chips?: TemplateResult) => head({ cond, title: "학생·반편성", chips, save: saveView(app, "roster"),
    actions: html`${classLogButton(app, "roster", () => loadRoster(app, S.courseId))}${ed ? html`<button class="btn pri" @click=${() => addDialog(app)}>+ 학생 추가</button>` : nothing}` });
  // 명단을 못 받았으면 알림만 두고 '불러오는 중…'에 남지 않고 그 자리에 까닭 + [다시 시도](#161)
  if (!S.roster) return S.rosterErr ? html`${hd()}<div class="content">${failHere(S.rosterErr, () => { S.rosterErr = ""; S.rosterCourse = 0; app.redraw(); })}</div>` : html`${hd()}<div class="loading">불러오는 중…</div>`;
  const all = S.roster.filter((r) => V.showLeft || r.status === "active");
  const val = (r: Enr): string | number => V.sort === "name" ? r.name : V.sort === "center" ? cn(r.center_id) : V.sort === "class" ? className(r.class_id) : (r.scores[V.sort] ?? -1);
  const rows = [...all].sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "ko"); return V.desc ? -c : c; });
  const th = (k: string, label: string) => html`<th class="click" @click=${() => { V.desc = V.sort === k ? !V.desc : k !== "name" && k !== "center" && k !== "class"; V.sort = k; app.redraw(); }}>${label}${V.sort === k ? (V.desc ? " ▼" : " ▲") : ""}</th>`;
  const busy = (r: Enr, f: F) => (sendingCell(qk(r, f)) ? "saving" : "");
  const num = (r: Enr, i: number, f: F, c: number) => { const d = keep(r, f); return html`<td class="inp ${busy(r, f)}"><input type="number" step="0.5" min="0" aria-label=${`${nameOf(r)} ${F_KO[f]}`}
    ?readonly=${!ed} data-gr=${i} data-gc=${c} .value=${d.v} @input=${d.input} @blur=${d.blur} @keydown=${(e: KeyboardEvent) => gridMove(e, i, c)}
    @change=${(e: Event) => saveText(app, r, f, (e.target as HTMLInputElement).value)}></td>`; };
  const body = html`${repeat(rows, (r) => r.student_id, (r, i) => { const n = keep(r, "note"); const cls = heldRaw(qk(r, "class_id")) ?? (r.class_id == null ? "" : String(r.class_id)); return html`<tr class=${r.status === "left" ? "past" : ""}>
    <td><b>${toStudent && stuSees(app, r.center_id) ? html`<a href=${stuHref(app.ws, "class", r.student_id)} data-sheet=${r.student_id} title="학생 요약 보기">${nameOf(r)}</a>` : nameOf(r)}</b></td><td>${cn(r.center_id)}</td><td>${r.school_name}</td>
    <td class="inp ${busy(r, "class_id")}" style="padding:0;min-width:96px"><select aria-label=${`${nameOf(r)} 반`} ?disabled=${!ed} .value=${live(cls)} data-gr=${i} data-gc=${0} @keydown=${(e: KeyboardEvent) => gridMove(e, i, 0)}
      @change=${(e: Event) => save(app, r, "class_id", (e.target as HTMLSelectElement).value)}>
      <option value="" ?selected=${!cls}>미배정</option>${classes(true).filter((c) => c.active || c.id === r.class_id).map((c) => html`<option value=${String(c.id)} ?selected=${String(c.id) === cls}>${c.name}</option>`)}</select></td>
    ${SC.map(([k], j) => num(r, i, k, j + 1))}<td class="tot">${r.scores.total ?? ""}</td>
    <td class="inp ${busy(r, "note")}" style="padding:0"><input class="cellin" aria-label=${`${nameOf(r)} 메모`} ?readonly=${!ed} data-gr=${i} data-gc=${4} .value=${n.v} @input=${n.input} @blur=${n.blur}
      @keydown=${(e: KeyboardEvent) => gridMove(e, i, 4)} @change=${(e: Event) => saveText(app, r, "note", (e.target as HTMLInputElement).value)}></td>
    <td class="c">${ed ? html`<button class="chip ${r.status === "left" ? "" : "ok"}" aria-label=${`${nameOf(r)} 수강 상태: ${r.status === "left" ? "그만둠" : "수강 중"} (누르면 바꿈)`}
      @click=${() => save(app, r, "status", r.status === "left" ? "active" : "left")}>${r.status === "left" ? "그만둠" : "수강 중"}</button>` : r.status === "left" ? "그만둠" : "수강 중"}</td>
  </tr>`; })}`;
  return html`${hd(html`<span class="chip">${all.length}명</span>`)}
  <div class="content">
    <div class="bar sumbar">${summary(all)}</div>
    ${rows.length ? inputGrid({
      label: "학생·반편성 표", cls: "roster",
      head: html`<tr>${th("name", "이름")}${th("center", "센터")}<th>학교</th>${th("class", "반")}${SC.map(([k, n]) => th(k, n))}${th("total", "총점")}<th style="min-width:160px">메모</th><th>상태</th></tr>`,
      body,
    }) : html`<div class="card"><div class="empty">${S.roster.length ? "수강 중인 학생이 없습니다. 그만둔 학생은 조건 줄의 ‘그만둔 학생도 보기’로 봅니다." : `수강생이 없습니다. ${ed ? "‘+ 학생 추가’로 학생 명부에서 고르세요." : ""}`}</div></div>`}
    <div class="note" style="margin-top:8px">${ed ? "점수를 고치면 총점이 자동으로 계산되어 저장됩니다. Enter·화살표로 칸을 옮깁니다. 머리글을 누르면 정렬되고, 이름을 누르면 학생 요약이 옆에 열립니다." : "보기 전용입니다. 머리글을 누르면 정렬됩니다."}</div>
  </div>`;
}
