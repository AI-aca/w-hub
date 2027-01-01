// 실전특강 › 주간 기록 › 주간 입력의 휴대폰 화면(767 아래, 항목 218): 항목 하나를 고르고 반 전체를 한 번에 넣는다(반 전체 넣기). 학생 카드(한 명씩 넣기)는 week_now.ts 그대로.
//   그리는 부분(phoneView)은 명단 · 항목 목록 · 저장 함수만 받는다 — 반 · 과목 · 회차가 무엇인지 모른다(반 짜임이 바뀌어도 부르는 쪽만 고친다).
//   저장 · 덮어쓰기 막이는 PC 표와 같은 길(week_state.ts send → recordSave). [남은 학생 모두 출석]만 여러 칸을 한 번에 넣는 길(recordsPaste)에 '고치기 전 값 = 빈 칸'을 붙여 보낸다.
//   못 보낸 칸은 휴대폰에 남기지 않는다(총괄 결정 4 — 학생 기록이 기기에 남지 않게). 그 대신 몇 칸을 아직 못 보냈는지 늘 보이는 자리에 크게 둔다(unsentBar).
import { html, nothing, type TemplateResult } from "lit-html";
import { ref } from "lit-html/directives/ref.js";
import { api } from "../../shared/core/api";
import { mySaves, netDown } from "../../shared/ui/cell_queue";
import { after, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { track } from "./busy";
import { saveErr } from "./log";
import { ABS_TIP, DEF_TIP, type Field, hm, hwOf, keep, mark, refresh, type Row, RQ, shown, status, UI, W, weeklyDirty, who } from "./week_state";

/** 고른 보기 · 항목: 반 · 과목 · 주를 바꿔도 이어지게 이 창에서만 기억한다 */
export const PH = { by: "item" as "item" | "kid", f: "att" as Field, filling: false };

export interface PhoneSheet {
  rows: Row[]; items: [Field, string][]; ed: boolean;
  /** 이름(학교 · 옮겨 온 주 포함) */
  name: (r: Row) => TemplateResult;
  key: (student: string, f: Field) => string;
  /** 숫자 칸(PC 표와 같은 것) */
  num: (r: Row, ri: number, f: "beh" | "nt" | "act" | "test") => TemplateResult;
  put: (r: Row, f: Field, raw: string) => Promise<void>;
  /** 횟수 칸의 가장 큰 수 */
  max: (f: Field) => number;
  /** 항목 줄 아래 한 줄 안내 */
  hint: (f: Field) => string;
  /** 빈 출결을 모두 출석으로 */
  present: () => void;
}

/** 치던 칸을 먼저 떠나게 한다(그 값의 저장이 앞서 나가게 — 단추를 눌러도 치던 칸을 떠나지 않는 휴대폰이 있다) */
const leave = () => { const el = document.activeElement; if (el instanceof HTMLInputElement && el.closest(".wkp")) el.blur(); };
/** 그 칸의 값 글: 보내는 중 · 보관 중인 값이 먼저. 빈 글 = 넣지 않음(교재는 지참도 넣지 않은 것과 같음) */
const rawOf = (s: PhoneSheet, r: Row, f: Field): string => {
  const v = shown(s.key(r.student.id, f), f === "book" ? r.book === true : r[f]);
  return f === "book" && v !== "true" ? "" : v;
};
const absent = (s: PhoneSheet, r: Row): boolean => rawOf(s, r, "att") === "결석";
/** 넣을 수 있는 학생 가운데 넣은 수. 휴회와 반을 옮긴 학생(앞 반에 남은 기록)은 빼고, 과제는 결석한 학생도 뺀다(D 로 굳어 넣을 칸이 없다) */
function filled(s: PhoneSheet, f: Field): [number, number] {
  const on = s.rows.filter((r) => !r.paused && !r.moved_out && !(f === "hw" && absent(s, r)));
  return [on.filter((r) => rawOf(s, r, f) !== "").length, on.length];
}
/** 고른 항목 단추가 옆으로 밀려 안 보이면 보이게(다른 반을 열어 줄이 새로 그려졌을 때) */
const seen = (el?: Element): void => { if (el) queueMicrotask(() => { const b = el.querySelector<HTMLElement>("[aria-pressed=true]"); if (b) el.scrollLeft = b.offsetLeft - el.clientWidth / 3; }); };

/** 보기 바꾸기(반 전체 · 한 명씩). [한 항목씩 쓰기] 탭(여러 주를 보는 표)과 다른 말로(총괄 결정 12-31) */
export const phoneModes = (app: App): TemplateResult => html`<div class="wkp-by" role="group" aria-label="넣는 방법">${([["item", "반 전체 넣기"], ["kid", "한 명씩 넣기"]] as const).map(([k, l]) =>
  html`<button class=${PH.by === k ? "on" : ""} aria-pressed=${PH.by === k ? "true" : "false"} @click=${() => { leave(); PH.by = k; app.redraw(); }}>${l}</button>`)}</div>`;

/** 고르는 단추 줄(출결 · 과제 · 교재). cur = 보이는 값, why = 넣지 않은 기본값(def) · 결석이라 굳은 값(abs) */
function picks(s: PhoneSheet, r: Row, f: "att" | "hw" | "book", opts: [string, string][]): TemplateResult {
  const k = s.key(r.student.id, f), raw = rawOf(s, r, f), abs = f === "hw" && absent(s, r);
  const cur = f === "att" ? raw || "출석" : f === "hw" ? hwOf(raw, abs ? "결석" : "") : raw;
  const why = abs ? "abs" : raw === "" && cur !== "" ? "def" : "";
  return html`<div class="wkp-picks" role="group" aria-label=${`${who(r.student)} ${s.items.find(([x]) => x === f)![1]}`} style=${mark(k)}>${opts.map(([v, l]) => {
    const on = cur === v;
    return html`<button class=${on ? why || "on" : ""} aria-pressed=${on && !why ? "true" : "false"} title=${on ? why === "def" ? DEF_TIP : why === "abs" ? ABS_TIP : "" : ""} ?disabled=${!s.ed || abs}
      @click=${() => { leave(); if (f === "book") void s.put(r, f, String(raw !== "true")); else if (raw !== v || RQ.has(k)) void s.put(r, f, v); }}>${l}</button>`;
  })}</div>`;
}
/** 횟수 칸: 숫자 칸 양옆에 한 번 줄이기 · 늘리기 */
function steps(s: PhoneSheet, r: Row, ri: number, f: "beh" | "nt" | "act", l: string): TemplateResult {
  const now = () => Number(rawOf(s, r, f) || 0);
  const by = (d: number) => () => { leave(); const n = now() + d; if (n >= 0 && n <= s.max(f)) void s.put(r, f, String(n)); };
  return html`<div class="wkp-steps"><button aria-label=${`${who(r.student)} ${l} 한 번 줄이기`} ?disabled=${!s.ed || now() <= 0} @click=${by(-1)}>−</button>${s.num(r, ri, f)}<button
    aria-label=${`${who(r.student)} ${l} 한 번 늘리기`} ?disabled=${!s.ed || now() >= s.max(f)} @click=${by(1)}>+</button></div>`;
}
function cell(s: PhoneSheet, r: Row, ri: number, f: Field, l: string): TemplateResult {
  if (r.paused) return html`<span class="note">휴회</span>`;
  if (f === "att") return picks(s, r, f, [["출석", "출석"], ["지각", "지각"], ["결석", "결석"]]);
  if (f === "hw") return picks(s, r, f, ["A", "B", "C", "D"].map((o) => [o, o]));
  if (f === "book") return picks(s, r, f, [["true", "미지참"]]);
  return f === "test" ? html`<div class="wkp-steps">${s.num(r, ri, f)}</div>` : steps(s, r, ri, f, l);
}

/** 반 전체 넣기: 항목 줄(일곱 모두, 넘치면 옆으로 밂) → 그 항목의 반 전체 */
export function phoneView(app: App, s: PhoneSheet): TemplateResult {
  const [f, l] = s.items.find(([k]) => k === PH.f) ?? s.items[0];
  const [done, all] = filled(s, "att"), left = all - done;
  return html`<div class="wkp">
    <div class="wkp-items" role="group" aria-label="넣을 항목" ${ref(seen)}>${s.items.map(([k, n]) => {
      const [d, a] = filled(s, k);
      return html`<button class=${k === f ? "on" : ""} aria-pressed=${k === f ? "true" : "false"} data-item=${k} @click=${() => { leave(); PH.f = k; app.redraw(); }}><b>${n}</b><span>${d}/${a}</span></button>`;
    })}</div>
    <p class="note wkp-hint">${s.hint(f)}</p>
    ${f === "att" && s.ed ? html`<button class="btn wkp-all" ?disabled=${!left || PH.filling} @click=${() => { leave(); s.present(); }}>${PH.filling ? "넣는 중…" : left ? `남은 학생 모두 출석 (${left}명)` : "출결을 모두 넣었습니다"}</button>` : nothing}
    <ul class="wkp-list" aria-label=${l}>${s.rows.map((r, ri) => html`<li><div class="wkp-name">${s.name(r)}</div>${cell(s, r, ri, f, l)}</li>`)}</ul>
  </div>`;
}

/** [남은 학생 모두 출석]: 빈 칸만 채운다. 그사이 다른 분이 넣은 칸은 서버가 빼고 알려 준다(from = 빈 칸) → 그 학생 이름을 알린다 */
export async function fillPresent(app: App, c: { sid: number; cls: number }, rows: Row[], key: PhoneSheet["key"]): Promise<void> {
  if (PH.filling) return;
  const empty = (r: Row) => !r.paused && !r.moved_out && shown(key(r.student.id, "att"), r.att) === "";
  // 누른 때 빈 칸이던 학생만. 앞 저장을 기다리는 동안 표가 새로 오면 이 rows 는 옛 줄이라, 기다린 뒤에만 고르면 방금 내가 넣은 학생까지 '다른 분이 먼저'로 알린다
  const pressed = rows.filter(empty);
  PH.filling = true; UI.pend++; app.redraw();
  let mine = true; // UI.pend 에 든 내 몫(앞 저장을 기다리는 동안은 뺀다)
  try {
    UI.pend--; mine = false;
    await mySaves(() => UI.pend);
    UI.pend++; mine = true;
    const todo = pressed.filter(empty);
    if (!todo.length) return;
    const r = await RQ.hold(() => track(api<{ blocked?: { student_id: string }[] }>("recordsPaste",
      { session_id: c.sid, class_id: c.cls, field: "att", rows: todo.map((x) => ({ student_id: x.student.id, value: "출석", from: null })) })),
      (k, x) => (todo.some((t) => key(t.student.id, "att") === k && !x.blocked?.some((b) => b.student_id === t.student.id)) ? "출석" : undefined));
    const no = new Set((r.blocked ?? []).map((b) => b.student_id));
    for (const x of todo) if (!no.has(x.student.id)) keep(key(x.student.id, "att"), "출석");
    weeklyDirty.n++;
    W.saved = `저장됨 ${hm()}`; UI.failed = false;
    if (no.size) toast(`${todo.filter((x) => no.has(x.student.id)).map((x) => who(x.student)).join(", ")}: 그사이 다른 분이 출결을 먼저 넣어 그대로 두었습니다.`, "", { keep: true });
    refresh(app);
  } catch (e) {
    toast(netDown(e) ? "인터넷 연결이 끊겨 모두 출석을 넣지 못했습니다. 연결된 뒤 다시 누르면 빈 칸만 채웁니다." : saveErr(e), "bad");
  } finally {
    if (mine) UI.pend--;
    PH.filling = false; status(); app.redraw();
  }
}

// ---- 아직 안 보낸 칸 ----
const SLOW = 2000;
/** 보낸 뒤 2초 넘게 답이 없는 칸(느린 연결) — 칸 → 보낸 때. 끊긴 것이 확실한 칸은 RQ 가 든다 */
const going = new Map<string, number>();
/** 칸 저장을 지켜본다: 2초가 지나도 답이 없으면 안 보낸 칸으로 센다 */
export async function mind(app: App, key: string, p: Promise<void>): Promise<void> {
  const at = Date.now();
  going.set(key, at);
  after(SLOW, () => { if (going.has(key)) app.redraw(); });
  try { await p; } finally { if (going.get(key) === at) { going.delete(key); app.redraw(); } }
}
const unsent = (): number => RQ.size + [...going].filter(([k, at]) => !RQ.has(k) && Date.now() - at >= SLOW).length;
/** 휴대폰에서 늘 보이는 자리(굴려도 맨 위에 붙음)에 크게. 다 보내면 사라진다. 넓은 화면은 머리의 저장 표시가 맡는다(week_phone.css 가 숨김) */
export const unsentBar = (app: App): TemplateResult | typeof nothing => {
  const n = unsent();
  return n ? html`<div class="wkp-unsent" role="status" data-testid="week-unsent"><b>아직 안 보낸 칸 ${n}개</b><span>연결되면 보냅니다. 이 창을 닫으면 사라집니다.</span>
    <button class="btn" @click=${() => void RQ.retryNow().then(() => { status(); if (!RQ.size) refresh(app); app.redraw(); })}>지금 보내기</button></div>` : nothing;
};
