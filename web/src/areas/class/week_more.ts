// 실전특강 › 주간 기록의 항목별(학생 × 주차 + 학기 점수) · 입력 현황(주차 × 반·과목 n/m) · 엑셀에서 붙여넣기. 머리 · 조건 · 이번 주는 week.ts.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api } from "../../shared/core/api";
import { fix1 } from "../../shared/core/round1";
import { go, href } from "../../shared/core/route";
import { stuHref } from "../../shared/core/sturoute";
import { gridMove, inputGrid } from "../../shared/ui/grid";
import { leftPick } from "../../shared/ui/pick_seen";
import { mySaves, netDown, serverErr } from "../../shared/ui/cell_queue";
import { pressEnd } from "../../shared/ui/leave_wait";
import { grow } from "../../shared/ui/textbox";
import { ask, busyFlag, mdw, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf } from "../../shell/layout";
import { classCond } from "./cond";
import { carText } from "./evaltext";
import { track } from "./busy";
import { NOT_MINE, saveErr } from "./log";
import { className, classes, myStaff, noneHere, ownCells, S, subjName, today } from "./state";
import { noneWhy } from "./own_ask";
import { kidCol, kidTh, schoolTd, WEEK_SORT } from "./kid_name";
import { CUT_HELP, CUT_STYLE, cutNote, cutOn } from "./week_cut";
import { five, type PRead, range, readPaste } from "./week_paste";
import { ABS_TIP, AREA, BLOCKED, actLine, BOX_SEL, byKid, D, DEF_TIP, fresh, type Field, type Grid, type GRow, held, hwLine, hwOf, itemScore, KO, mark, nowWeek, numStyle, weekWord, type Pick, qKey, recValue, refresh, revAt, RQ, savedVal, seeCell, send, type Sheet, shown, type Status, toHref, UI, W, weeklyDirty, who, type Wk, myCol, staffNames, termStaff, weekStaff } from "./week_state";
import { SEL_FIT } from "./syllabus";

// ---- 항목별 ----
export function itemView(app: App, g: Grid, p: Pick): TemplateResult {
  const shut = noneHere(app, AREA), ed = can(app, AREA, "editor") && !shut, why = noneWhy(app, AREA, "주간 기록을");
  if (!g.rows.length) {
    return html`<div class="card"><div class="empty">이 학기에 ${className(p.cls)} 학생이 없습니다.
      ${can(app, "class", "editor") ? html`<div style="margin-top:var(--sp-3)"><a class="btn" href=${href(app.ws, "class", String(S.termId), "roster")}>학생 넣기</a></div>` : nothing}</div></div>`;
  }
  const toStudent = can(app, "students", "viewer");
  const name = (r: GRow) => html`<td class="fx c" style="left:0">${kidCol({ ...r.student, student_id: r.student.id }, toStudent ? stuHref(app.ws, "class", r.student.id) : null)}${r.moved_out ? html`<small class="note"> · 반 옮김</small>` : nothing}</td>${schoolTd(r.student.id, "c")}`;
  const scoreTd = (r: GRow) => html`<td class="c"><b>${r.score == null ? "-" : fix1(r.score).replace(/\.0$/, "")}</b>${r.car ? html`<div class="note" style="white-space:nowrap">날짜 모르는 지난 기록: ${carText(r.car)}</div>` : nothing}</td>`;
  // 넣는 칸이 없는 자리: 그 주에 이 반 수업이 없음 / 그날 이 반 학생이 아니었음(안 넣은 칸의 '-' 와 가름)
  const none = (t: string) => html`<td class="c note" data-none style="background:var(--soft)">${t}</td>`, noClass = none("수업 없음"), off = none("이 반 아님");
  if (g.item === "review") {
    const ns = Array.from({ length: g.review_n ?? 0 }, (_, i) => i + 1);
    return html`${why}${inputGrid({
      label: `${className(p.cls)} ${subjName(p.sub)} 복습 테스트 표`, cls: "wk full",
      head: html`<tr>${kidTh(WEEK_SORT, "name", app.redraw, true)}${kidTh(WEEK_SORT, "school", app.redraw)}${ns.map((n) => html`<th>${n}회 점수</th>`)}<th>${itemScore("review")}</th></tr>`,
      body: html`${repeat(g.rows, byKid, (r, ri) => html`<tr>${name(r)}${ns.map((no, j) => {
        if (!r.member[j]) return off;
        // 점수 칸 하나(원장님 답 12-31): 적으면 셈하고 비우면 안 본 것. 전에 '빼기'로 둔 점수는 흐리게 보이고 '평균에서 뺌'이라고 적는다(값을 바꿔야 평균에 듦 — 서버 review.ts)
        const v = r.values[j] as number | null, before = { score: v };
        const ks = qKey("rev", revAt(p.sub, no), p.cls, r.student.id, "score"), saved = savedVal(ks, v == null ? "" : String(v));
        const dis = !ed || r.paused[j], seen = held(ks) ? RQ.get(ks)!.raw : D.value(ks, saved), cut = cutOn((r.states?.[j] ?? "응시") !== "응시", v, seen);
        return html`<td class="c"><input class="cin" type="number" min="0" max="100" step="0.1" inputmode="decimal" placeholder="안 봄" style=${numStyle(ks, dis) || (cut ? CUT_STYLE : "")} title=${cut ? CUT_HELP : ""} ?disabled=${dis}
            .value=${live(seen)} @input=${D.input(ks)} @blur=${D.blur(ks, saved)} aria-label=${`${who(r.student)} 복습 ${no}회 점수`}
            data-k=${ks} data-gr=${ri} data-gc=${j} @keydown=${(e: KeyboardEvent) => gridMove(e, ri, j)}
            @change=${(e: Event) => { const x = (e.target as HTMLInputElement).value.trim();
              if (x !== "" && !(Number(x) >= 0 && Number(x) <= 100)) { D.drop(ks); (e.target as HTMLInputElement).value = saved; toast(`${who(r.student)} 복습 ${no}회: 0~100 점입니다. 저장하지 않았습니다.`, "bad"); return; }
              void send(app, { t: "rev", sid: r.sessions?.[j] ?? 0, cid: p.cls, sub: p.sub, st: r.student.id, f: "score", no, raw: x, label: `${who(r.student)} 복습 ${no}회`, before }); }}>${cutNote(cut)}</td>`;
      })}${scoreTd(r)}</tr>`)}`,
      viewOnly: ed || shut ? undefined : "점수는",
      note: "점수를 적은 회만 평균합니다. 비워 두면 안 본 것이고, 0 을 적으면 0점입니다. 맨 오른쪽 점수는 주마다 넣은 테스트 점수도 함께 평균한 값이고 결과 화면과 같은 계산입니다(읽기만)." + (g.rows.some((r) => r.values.some((v, j) => v != null && (r.states?.[j] ?? "응시") !== "응시")) ? ` ${CUT_HELP}` : ""),
    })}`;
  }
  const f = g.item as Field;
  // 맡은 칸만 고칠 수 있는 분에게는 다른 선생님 수업의 칸을 미리 잠근다(한 주씩 쓰기 · 서버 mustOwnCell 과 같은 규칙) — 쳐 넣은 뒤에야 막히던 것(전수조사 26번)
  const me = ed && ownCells(app, AREA) ? myStaff(app) : null;
  const others = (sid: number): boolean => { const c = me && S.term?.sessions.find((x) => x.id === sid)?.cells.find((x) => x.class_id === p.cls); return !!c && !(c.staff_id && me!.has(c.staff_id)); };
  const sids = g.weeks.flatMap((w) => (w.sessions?.length ? w.sessions.map((x) => x.session_id) : w.session_id ? [w.session_id] : [])), nShut = sids.filter(others).length;
  const lock = !nShut ? nothing : html`<div class="callout warn" data-testid="item-lock" style="margin-bottom:var(--sp-3)">${nShut === sids.length ? "선생님이 맡지 않은 수업입니다." : "선생님이 맡지 않은 주의 칸은 잠겨 있습니다."} ${NOT_MINE}</div>`;
  // 한 주에 이 반 · 과목 수업이 둘 이상이면 그 주 칸 안에 회차마다 값을 따로 둔다(열을 나누면 표가 넓어짐 — 총괄 결정 12-22). 화살표 이동 열 번호는 회차마다 하나
  const base: number[] = [];
  g.weeks.reduce((n, w) => { base.push(n); return n + Math.max(1, w.sessions?.length ?? 1); }, 0);
  const ctl = (r: GRow, ri: number, gc: number, sid: number, wk: Wk, v: string | number | boolean | null, dis: boolean, day: string, absent = false, left = false): TemplateResult => {
    const key = qKey("rec", sid, p.cls, r.student.id, f);
    const lab = `${who(r.student)} ${wk.label}${day ? ` ${day}` : ""} ${KO[f]}`;
    const go1 = (raw: string) => void send(app, { t: "rec", sid, cid: p.cls, sub: p.sub, st: r.student.id, f, no: 0, wk: wk.id, raw, label: lab, before: v });
    if (f === "book") {
      const on = shown(key, v === true) === "true";
      return html`<input type="checkbox" .checked=${live(on)} ?disabled=${dis} style=${mark(key)} aria-label=${lab} data-k=${key} data-f=${f} data-gr=${ri} data-gc=${gc}
        @keydown=${(e: KeyboardEvent) => gridMove(e, ri, gc)} @change=${(e: Event) => go1(String((e.target as HTMLInputElement).checked))}>`;
    }
    if (f === "test" || f === "beh" || f === "nt" || f === "act") {
      // 숫자 칸(주간 입력과 같은 모양 — 총괄 판정 12-20): 범위 · 흐린 글은 week_state.ts range
      const { int, max, say, hint } = range(f, g.modes), saved = savedVal(key, v == null ? "" : String(v)), seen = held(key) ? RQ.get(key)!.raw : D.value(key, saved), cut = cutOn(left, v, seen);
      return html`<input class="cin" type="number" min="0" max=${max} step=${int ? "1" : "0.1"} inputmode=${int ? "numeric" : "decimal"} placeholder=${hint} style=${numStyle(key, dis) || (cut ? CUT_STYLE : "")} title=${cut ? CUT_HELP : ""} ?disabled=${dis}
        .value=${live(seen)} @input=${D.input(key)} @blur=${D.blur(key, saved)} aria-label=${lab} data-k=${key} data-f=${f} data-gr=${ri} data-gc=${gc}
        @keydown=${(e: KeyboardEvent) => gridMove(e, ri, gc)} @change=${(e: Event) => { const x = (e.target as HTMLInputElement).value.trim(), n = Number(x);
          if (x !== "" && !(n >= 0 && n <= max && (!int || Number.isInteger(n)))) { D.drop(key); (e.target as HTMLInputElement).value = saved; toast(`${lab}: ${say}입니다. 저장하지 않았습니다.`, "bad"); return; }
          go1(x); }}>${cutNote(cut)}`;
    }
    // 넣지 않은 칸은 셈하는 기본값을 흐리게(출석 · B), 결석한 수업의 과제는 D 로 굳어 보임(주간 입력과 같음)
    const abs = f === "hw" && absent, opts = f === "att" ? ["출석", "지각", "결석"] : ["A", "B", "C", "D"];
    const put = shown(key, v == null ? "" : String(v)), cur = f === "att" ? put || "출석" : hwOf(put, abs ? "결석" : ""), def = !put && !abs;
    return html`<select class="sel" .value=${live(cur)} ?disabled=${dis || abs} data-def=${abs ? "abs" : def ? "def" : nothing} title=${abs ? ABS_TIP : def ? DEF_TIP : ""} style=${`${BOX_SEL};${mark(key)}`} aria-label=${lab} data-k=${key} data-f=${f} data-gr=${ri} data-gc=${gc}
      @mousedown=${seeCell(key, v)} @keydown=${(e: KeyboardEvent) => { seeCell(key, v)(e); gridMove(e, ri, gc); }} @blur=${leftPick} @change=${(e: Event) => go1((e.target as HTMLSelectElement).value)}>${opts.map((o) => html`<option value=${o} ?selected=${cur === o}>${o}</option>`)}</select>`;
  };
  const cellOf = (r: GRow, ri: number, j: number): TemplateResult => {
    const w = g.weeks[j], ss = w.sessions ?? [], parts = r.cells?.[j];
    if (ss.length > 1 && parts?.length === ss.length) {
      if (!parts.some((c) => c.member)) return off;
      // 회차마다 한 줄: 요일 · 값(그 회차에 이 반이 아니던 학생은 '이 반 아님')
      return html`<td class="c"><div style="display:flex;flex-direction:column;gap:var(--sp-1);align-items:center">${parts.map((c, k) => {
        const day = mdw(ss[k].on_date).slice(-3);
        return html`<div style="display:flex;align-items:center;gap:var(--sp-1)"><span class="note">${day}</span>${c.member ? ctl(r, ri, base[j] + k, c.session_id, w.week, c.v, !ed || c.paused || others(c.session_id), day, c.abs, c.cut) : html`<span class="note">이 반 아님</span>`}</div>`;
      })}</div></td>`;
    }
    if (!w.session_id) return noClass;
    if (!r.member[j]) return off;
    return html`<td class="c">${ctl(r, ri, base[j], w.session_id, w.week, r.values[j], !ed || r.paused[j] || others(w.session_id), "", parts?.[0]?.abs, parts?.[0]?.cut)}</td>`;
  };
  return html`${why}${lock}${inputGrid({
    label: `${className(p.cls)} ${subjName(p.sub)} ${KO[f]} 표`, cls: "wk full",
    head: html`<tr>${kidTh(WEEK_SORT, "name", app.redraw, true)}${kidTh(WEEK_SORT, "school", app.redraw)}${g.weeks.map((w) => html`<th title=${w.week.from ? mdw(w.week.from) : ""}>${w.week.label}</th>`)}<th>${itemScore(f)}</th></tr>`,
    body: html`${repeat(g.rows, byKid, (r, ri) => html`<tr>${name(r)}${g.weeks.map((_, j) => cellOf(r, ri, j))}${scoreTd(r)}</tr>`)}`,
    viewOnly: ed || shut ? undefined : "기록은",
    note: `한 주에 이 반 수업이 둘 이상이면 칸 안에 회차(요일)마다 따로 넣습니다. 회색 칸은 넣지 않습니다(수업 없음 = 그 주에 이 반 수업이 없음, 이 반 아님 = 그날 그 학생이 이 반이 아니었음). 흐린 글은 넣지 않은 칸의 기본값이고, 그 수업에 기록을 하나라도 넣은 뒤부터 점수에 듭니다. 맨 오른쪽 점수는 결과 화면과 같은 계산입니다(읽기만).${g.rows.some((r) => r.car) ? " ‘날짜 모르는 지난 기록’은 날짜 없이 횟수만 있는 기록이고 점수에 들어 있습니다." : ""}${f === "hw" ? ` ${hwLine(g.modes)}. 결석한 수업의 과제는 D 로 셉니다.` : f === "test" ? ` 안 본 테스트는 평균에서 뺍니다.${g.modes.test === "review" ? " 날짜를 모르는 복습 점수는 항목 ‘복습 테스트’에 있고 함께 평균합니다." : ""}` : f === "act" ? ` ${actLine(g.modes)}.` : ""}`,
  })}`;
}

// ---- 입력 현황 ----
export function fillCond(app: App, p: Pick, vt: TemplateResult): TemplateResult {
  const to = (x: string) => go(app.ws, "class", String(S.termId), "week", "fill", String(p.cls), String(p.sub), x);
  return classCond(app, { summary: p.x === "mine" ? "내 수업만" : "모든 수업", lead: vt, body: cf(html`<select class="sel" aria-label="누구 수업" @change=${(e: Event) => to((e.target as HTMLSelectElement).value)}>
    <option value="all" .selected=${live(p.x !== "mine")}>모든 수업</option>${W.st?.me_staff ? html`<option value="mine" .selected=${live(p.x === "mine")}>내 수업만</option>` : nothing}</select>`, "누구 수업") });
}
export function fillView(app: App, st: Status, p: Pick): TemplateResult {
  const live = new Set(classes().map((k) => k.id)); // 숨긴 반은 빼고(옛 입력 현황과 같음)
  const cols = st.cols.filter((c) => live.has(c.class_id) && (p.x !== "mine" || myCol(st, c)));
  if (!cols.length) return html`<div class="card"><div class="empty">내가 맡은 수업이 없습니다. 담당 선생님은 시간표에서 정합니다.</div></div>`;
  const nw = nowWeek(st.weeks), now = nw?.id, nowWord = nw ? weekWord(nw) : "";
  const cell = (w: Wk, c: (typeof cols)[number]) => st.cells.find((x) => x.week_id === w.id && x.class_id === c.class_id && x.subject_id === c.subject_id);
  return html`<div class="tbox"><table class="t" aria-label="주간 기록 안 쓴 곳">
    <thead><tr><th class="l">주차</th><th>시작 날짜</th><th>때</th>${cols.map((c) => html`<th title=${staffNames(termStaff(st, c.class_id, c.subject_id))}>${className(c.class_id)} ${subjName(c.subject_id)}</th>`)}</tr></thead>
    <tbody>${st.weeks.map((w) => html`<tr class=${w.id === now ? "pick" : ""}>
      <td class="l">${w.label}</td><td class="nw">${w.from ? mdw(w.from) : "-"}</td><td class="nw">${w.id === now && nowWord ? html`<span class="chip info">${nowWord}</span>` : html`<span class="note">${!w.from ? "-" : w.from <= today() ? "지남" : "앞으로"}</span>`}</td>
      ${cols.map((c) => {
        const x = cell(w, c);
        if (!x || !x.session_id) return html`<td class="note">-</td>`;
        const tch = weekStaff(st, w, c.class_id, c.subject_id); // 그 주에 맡은 선생님
        if (p.x === "mine" && !tch.includes(st.me_staff!)) return html`<td class="note" title=${`${staffNames(tch) || "선생님 미정"} — 내가 맡지 않은 주`}>-</td>`;
        return html`<td title=${staffNames(tch)}><a href=${toHref(app, { view: "now", cls: c.class_id, sub: c.subject_id, x: String(w.id) })}
          aria-label=${`${w.label} ${className(c.class_id)} ${subjName(c.subject_id)} ${x.done}/${x.total}명 입력`}>${x.done}/${x.total}명</a>${(x.sessions ?? 1) > 1 ? html`<div class="note">수업 ${x.sessions}번</div>` : nothing}</td>`;
      })}</tr>`)}</tbody></table></div>
  <p class="note">넣은 학생 / 그 주 그 반 학생(휴회 빼고). ‘수업 2번’은 그 주에 수업이 두 번이라 두 번의 학생 수를 더한 것입니다. 누르면 그 주 · 그 반 · 과목의 한 주씩 쓰기로 갑니다.</p>`;
}

// ---- 엑셀에서 붙여넣기(이번 주 한 항목 한 열) ----
/** 넣기 전 미리 보기: 몇 번째 줄이 어느 학생에게 어떤 값으로 들어가는지. 줄 수가 학생 수와 다르면 위에 눈에 띄게 */
function preview(p: PRead, total: number, nowOf: (st: string) => string): TemplateResult {
  const n = p.lines.length;
  const off = p.byName || n === total ? "" : n > total ? `붙여넣은 줄(${n})이 학생(${total}명)보다 많습니다. 넣지 않습니다 — 복사한 자리를 확인해 주세요.`
    : `붙여넣은 줄(${n})이 학생(${total}명)보다 적습니다. 아래쪽 학생 ${total - n}명은 그대로 둡니다 — 차례가 맞는지 확인해 주세요.`;
  return html`${off ? html`<div class="callout al-in" role="alert" style="margin-top:var(--sp-2)"><b>${off}</b></div>` : nothing}
    <div class="tbox" style="margin-top:var(--sp-2);max-height:260px;overflow:auto"><table class="t" aria-label="넣기 전 미리 보기">
      <thead><tr><th>줄</th><th>학생</th><th>지금 값</th><th>넣을 값</th></tr></thead>
      <tbody>${p.lines.map((l) => html`<tr><td>${l.no}</td><td>${l.stu?.shown ?? "-"}</td><td>${(l.stu && nowOf(l.stu.id)) || "-"}</td>
        <td>${l.bad ? html`<b style="color:var(--bad)">${l.value} — ${l.bad}</b>` : !l.stu ? html`<b style="color:var(--bad)">${l.value || "빈 줄"} — 학생이 없는 줄</b>` : l.value === "" ? html`<span class="note">빈 줄 — 그대로 둠</span>` : html`<b>${l.value}</b>`}</td></tr>`)}</tbody></table></div>`;
}
/** 붙여넣을 수 있는 항목(교재는 체크 칸이라 빠짐 — 서버와 같음) */
const PASTE_F: Field[] = ["hw", "act", "test", "nt", "beh", "att"];
export function pasteDialog(app: App, sh: Sheet, cls: number): void {
  if (!sh.cell) return;
  const sid = sh.cell.session_id, list = sh.rows.filter((r) => !r.paused);
  const stus = (L: Sheet["rows"]) => L.map((r) => ({ id: r.student.id, name: r.student.name, shown: who(r.student) }));
  // 글 · 항목 · 알림은 이 창의 것이다: 답을 기다리는 사이 닫고 다른 반의 창을 열어도 섞이지 않게(앞 창이 새 창의 글을 앞 반에 넣던 것, 할 일 161번)
  const f = { pt: "", pf: PASTE_F.includes(W.pf) ? W.pf : "hw" as Field, msg: "" };
  let shut = false;
  /** 넣지 못한 까닭: 창이 닫혔으면 볼 곳이 없으므로 어느 반의 것인지 적어 알림으로 */
  const fail = (m: string): void => { f.msg = m; if (shut) toast(`${className(cls)} ${subjName(sh.cell!.subject_id)} 붙여넣기: ${m}`, "bad", { away: true, keep: true }); };
  // 창을 열 때 보던 값(칸마다 서버에 같이 보냄 — 칸 하나 저장의 from 과 같음). 방금 내가 저장했는데 표가 아직 옛것이면 저장한 값
  const seen = new Map<string, unknown>();
  // 답이 아직 안 온 내 칸 저장: 그 값이 '보던 값'이다(아래 apply 가 끝나기를 기다린 뒤 견준다 — 모의고사 · 내신 붙여넣기와 같음)
  const mine = new Map<string, { at: string; was: unknown }>();
  const see = (st: string, r: Record<string, unknown>) => { for (const f of PASTE_F) seen.set(`${st}:${f}`, r[f] ?? null); };
  for (const r of list) {
    see(r.student.id, r as unknown as Record<string, unknown>);
    for (const f of PASTE_F) { const x = fresh(qKey("rec", sid, cls, r.student.id, f)); if (x !== undefined) seen.set(`${r.student.id}:${f}`, x); }
    for (const f of PASTE_F) { const k = qKey("rec", sid, cls, r.student.id, f), q = RQ.has(k) ? undefined : RQ.current(k), at = `${r.student.id}:${f}`; if (q) { mine.set(k, { at, was: seen.get(at) }); seen.set(at, recValue(f, q.raw)); } }
  }
  const sv = busyFlag();
  openDialog("엑셀에서 붙여넣기", (close, redraw, cancel) => {
    const fields: [Field, string][] = [["hw", "과제 (A~D)"], ["act", five(sh.modes) ? "발표 점수 (0~5)" : "발표 횟수"], ["test", "테스트 점수"],
      ["nt", "노트 미흡 횟수"], ["beh", "태도 지적 횟수"], ["att", "출결 (출석/지각/결석)"]];
    const read = (t = f.pt, item = f.pf) => readPaste(t, stus(list), item, stus(sh.rows.filter((r) => r.paused)), sh.modes);
    /** 창을 열 때 보던 값(칸에 보이는 글). 빈칸은 "" */
    const nowOf = (st: string, item = f.pf) => { const v = seen.get(`${st}:${item}`); return v == null ? "" : String(v); };
    const apply = async () => {
      const t = f.pt, item = f.pf; // 누른 때의 글과 항목(아래에서 기다린다)
      if (UI.pend) { await sv.run(redraw, () => mySaves(() => UI.pend)); pressEnd(); } // 붙여넣은 값을 두고 묻는다 — 화면을 옮겼어도 묻는다
      for (const [k, x] of mine) if (RQ.has(k)) seen.set(x.at, x.was); // 끝내 못 보낸 칸은 전처럼 표의 값(답을 잃은 값은 was 로 보냄)
      mine.clear();
      const p = read(t, item), n = p.lines.length, bad = p.lines.filter((l) => l.bad);
      const rows = p.lines.filter((l) => l.stu && l.value !== "" && !l.bad).map((l) => ({ student_id: l.stu!.id, value: l.value }));
      const blank = p.lines.filter((l) => l.stu && l.value === "").length;
      const over = rows.filter((r) => { const now = nowOf(r.student_id, item); return now !== "" && now !== r.value && !(Number(now) === Number(r.value)); });
      if (p.unknown.length) fail(`이 주 이 반에서 찾지 못했거나 동명이인인 이름: ${p.unknown.join(", ")}. 아무것도 넣지 않았습니다.`);
      else if (!p.byName && n > list.length) fail(`줄 수(${n})가 학생 수(${list.length})보다 많습니다. 아무것도 넣지 않았습니다.`);
      else if (bad.length) fail(`${bad.slice(0, 5).map((l) => `${l.no}번째 줄${l.stu ? ` ${who(list.find((r) => r.student.id === l.stu!.id)!.student)}` : ""} ‘${l.value}’: ${l.bad}`).join(" / ")}${bad.length > 5 ? ` 외 ${bad.length - 5}줄` : ""}. 아무것도 넣지 않았습니다.`);
      else if (!rows.length) fail("읽을 수 있는 값이 없습니다. 한 줄에 값 하나, 또는 '이름 값' 형식으로 붙여넣어 주세요.");
      // 이미 값이 든 칸을 다른 값으로 바꾸게 되면 먼저 묻는다(모의고사 · 내신 붙여넣기와 같은 규칙 — 총괄 12-27)
      else if (over.length && !(await ask("이미 값이 있는 칸을 바꿉니다", `이미 값이 있는 ${over.length}칸이 바뀝니다 — ${over.slice(0, 5).map((r) => who(list.find((x) => x.student.id === r.student_id)!.student)).join(", ")}${over.length > 5 ? ` 외 ${over.length - 5}명` : ""}. 계속할까요?`, "계속", "취소"))) return;
      else {
        try {
          const at = new Map(rows.map((r) => [qKey("rec", sid, cls, r.student_id, item), r]));
          // 답을 잃은 앞 값(was)을 같이 보낸다: 저장은 됐는데 답만 끊긴 뒤 고친 표를 다시 붙이면, 앞서 보낸 내 값을 다른 분이 고친 칸으로 보던 것(틀193)
          const got = await sv.run(redraw, () => RQ.hold(() => track(api<{ records: Record<string, unknown>[]; blocked?: { student_id: string }[] }>("recordsPaste",
            { session_id: sid, class_id: cls, field: item, rows: [...at].map(([k, r]) => ({ ...r, from: seen.get(`${r.student_id}:${item}`) ?? null, was: RQ.tried(k) })) })),
            (k, x) => { const r = at.get(k); return r && (x.records.find((y) => String(y.student_id) === r.student_id)?.[item] ?? null); },
            new Map([...at].map(([k, r]) => [k, recValue(item, r.value)]))));
          if (!got) return;
          weeklyDirty.n++;
          for (const r of got.records) see(String(r.student_id), r); // 같은 창에서 다시 붙여넣으면 지금 값이 보던 값
          BLOCKED.clear();
          for (const b of got.blocked ?? []) BLOCKED.add(qKey("rec", sid, cls, b.student_id, item));
          if (got.blocked?.length) { // 막힌 칸이 표에 보이게 창을 닫고 알림 하나로
            f.pt = ""; refresh(app); close();
            toast(`${got.blocked.length}칸은 그사이 다른 분이 고쳐 붙여넣지 않았습니다`, "", { keep: true });
            return;
          }
          f.msg = `${rows.length}명에게 넣었습니다${p.byName ? "(이름으로 맞춤)" : "(표 순서대로)"}.${blank ? ` 빈 줄 ${blank}명은 있던 값을 그대로 두었습니다.` : ""}`;
          f.pt = "";
          refresh(app);
        } catch (e) { fail(`${saveErr(e)} ${netDown(e) || serverErr(e) ? "붙여넣은 값이 저장됐는지 알 수 없습니다. 연결되면 [넣기]를 다시 눌러 주세요." : "아무것도 넣지 않았습니다."}`); }
      }
      redraw();
    };
    const pv = f.pt.trim() === "" ? null : read();
    return html`<div class="db">
      <div class="note" style="margin-bottom:var(--sp-2)">${sh.week.label}${(sh.sessions?.length ?? 0) > 1 ? ` ${mdw(sh.cell!.on_date)}` : ""} ${className(cls)} ${subjName(sh.cell!.subject_id)}에 들어갑니다. 점수만 복사하면 위에서부터 차례로(휴회 학생 빼고), 이름과 점수를 같이 복사하면 이름에 맞춰 들어갑니다. 하나라도 틀린 값이 있으면 아무것도 넣지 않습니다.</div>
      <div style="display:flex;gap:var(--sp-2);flex-wrap:wrap;align-items:flex-start">
        <select class="sel" style=${SEL_FIT} aria-label="붙여넣을 항목" @change=${(e: Event) => { f.pf = W.pf = (e.target as HTMLSelectElement).value as Field; f.msg = ""; redraw(); }}>
          ${fields.map(([k, l]) => html`<option value=${k} .selected=${live(k === f.pf)}>${l}</option>`)}</select>
        <textarea ${grow()} class="cellta" style="flex:1;min-width:240px;border-color:var(--input-line)" aria-label="붙여넣을 내용" placeholder="엑셀에서 복사한 내용을 붙여넣으세요"
          .value=${live(f.pt)} @input=${(e: Event) => { f.pt = (e.target as HTMLTextAreaElement).value; f.msg = ""; redraw(); }}></textarea>
      </div>
      ${f.msg ? html`<div class="note" style="margin-top:var(--sp-2)"><b>${f.msg}</b></div>` : nothing}
      ${pv ? preview(pv, list.length, nowOf) : nothing}
    </div><div class="df"><button class="btn" @click=${cancel}>닫기</button><button class="btn pri" ?disabled=${sv.busy} @click=${apply}>넣기</button></div>`;
  }, { dirty: () => f.pt.trim() !== "", leave: savingLeave(() => sv.busy), lock: () => sv.busy, onClose: () => { shut = true; } });
}
