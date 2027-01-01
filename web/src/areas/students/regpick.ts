// [학생 등록] 창의 셋째 탭 '이미 있는 학생'(찾기 시험 A · B22): 입시 메뉴에서 연 창에서만. 학생 명단에 이미 있는 학생을 골라 입시 명단에 넣는다(새 학생을 만들지 않음).
//   서버 길은 여러 명 등록과 같다(studentBulkSave 의 existing_id 줄 — 권한·센터 범위·보관 학생 거절·같은 학년도 등록 줄이 있으면 그대로 두기가 같음).
//   입시 등록은 할 수 있을 때만(shell/studentreg.ts newRegOk — 입시 입력 권한만 있어도 맡은 센터 학생은 됨) — 아니면 까닭을 보이고 단추를 막는다(여러 명 등록의 체크칸과 같은 규칙).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { gradeOf } from "../../shared/core/grade";
import { type LostKeys, lostKeys, sendKeys } from "../../shared/core/resend";
import { namedAs, shownName } from "../../shared/core/same_name";
import { admYearAway, admYearOf, admYearSel } from "../../shared/ui/admyear";
import { failHere } from "../../shared/ui/net";
import { refused } from "../../shared/ui/save_state";
import { errMsg, toast } from "../../shared/ui/ui";
import { can, centersOf, type App } from "../../shell/app";
import { NEW_REG_WHY, newRegOk, type StudentRegOpt } from "../../shell/studentreg";

interface Stu { id: string; name: string; name_no: number; same_tag?: string; school_name: string; center_id: number | null; entry_year: number | null; status: string }
type Res = { key: string; result: string; sci?: boolean; message?: string };

/** 입시 학년도는 학생 학년으로 정한다(중3 = 다음 학년도 — 학생 화면 [입시 등록]과 같은 admYearOf). 보던 명단의 학년도(r.year)를 쓰지 않는다:
 *  같은 중2 가 넣는 화면에 따라 2027 또는 2028 로 들어가던 것(찾기 시험 여섯째 3절). 다르면 넣기 전에 알린다(admYearAway) */
/** 창 안 탭 하나의 값(창이 열려 있는 동안). alive = 창이 열려 있음(닫힌 뒤 온 응답은 쓰지 않음) */
export interface PickState { rows: Stu[] | null; err: string; q: string; id: string; year: string; yearSet: boolean; busy: boolean; note: string; alive: boolean; /** 고른 학생의 다시 보내기 열쇠(학생을 바꾸면 새로 — 앞 학생의 등록을 고치지 않게) */ lk: { id: string; keys: LostKeys } }
const KEYS = sendKeys();
export const pickNew = (): PickState => ({ rows: null, err: "", q: "", id: "", year: admYearOf(null), yearSet: false, busy: false, note: "", alive: true, lk: { id: "", keys: lostKeys(KEYS) } });
export const pickDirty = (P: PickState): boolean => !!(P.q.trim() || P.id);

const SHOW = 30;

/** 입시 입력 권한이 있으면 입시 창에서 온 것으로 보냄: 서버가 입시에 넣을 수 있는 센터의 학생만 준다(학생 권한이 없어도 됨) */
const viaOf = (app: App) => (can(app, "admission", "editor") ? { via: "admission" } : {});

async function load(app: App, P: PickState, redraw: () => void): Promise<void> {
  try {
    const d = await api<{ rows: Stu[] }>("studentList", viaOf(app));
    P.rows = d.rows.filter((s) => s.status === "active"); P.err = "";
  } catch (e) { P.err = errMsg(e); P.rows = []; }
  if (P.alive) redraw();
}

/** body = 창 본문 · foot = 아래 줄([취소]·[입시 명단에 넣기]) */
export function pickForm(app: App, P: PickState, r: StudentRegOpt, redraw: () => void, close: () => void, cancel: () => void): { body: TemplateResult; foot: TemplateResult } {
  if (P.rows === null && !P.err) { P.err = " "; void load(app, P, redraw); } // 한 번만 부름(받는 동안 err = 빈칸 한 개)
  const canReg = newRegOk(app), fo = app.ws === "yonsei";
  const what = fo ? "외고·국제고" : "영재학교·과학고";
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "센터 없음";
  const text = (s: Stu) => `${shownName(s)}${s.school_name ? ` · ${s.school_name}` : ""} · ${cn(s.center_id)}`;
  const q = P.q.trim();
  const hits = (P.rows ?? []).filter((s) => !q || (s.name + s.school_name).includes(q) || namedAs(q, s));
  const one = (P.rows ?? []).find((s) => s.id === P.id);
  const choose = (s: Stu) => () => { P.id = s.id; P.note = ""; if (!P.yearSet) P.year = admYearOf(s.entry_year); redraw(); };
  const body = html`<div class="card" aria-label="이미 있는 학생"><div class="cb">
    <p class="note" style="margin:0 0 10px">학생 명단에 이미 있는 학생을 골라 ${what} 입시 명단에 넣습니다. 새 학생을 만들지 않습니다.</p>
    ${canReg ? nothing : html`<div class="callout al-in" role="status">${NEW_REG_WHY} 관리자에게 요청하세요.</div>`}
    <div style="display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-bottom:10px">
      <input type="search" aria-label="학생 검색" placeholder="학생 이름·학교" style="flex:1 1 200px;min-width:0;margin:0" .value=${live(P.q)} @input=${(e: Event) => { P.q = (e.target as HTMLInputElement).value; redraw(); }}>
      <label style="display:flex;gap:6px;align-items:center;white-space:nowrap">입시 학년도
        ${admYearSel({ value: P.year, style: "width:auto", onChange: (v) => { P.year = v; P.yearSet = true; redraw(); } })}</label>
    </div>
    ${P.rows === null ? html`<div class="loading" role="status">불러오는 중…</div>`
      : P.err.trim() ? failHere(P.err, () => { P.rows = null; P.err = ""; redraw(); })
      : !hits.length ? html`<div class="empty">${q ? "찾는 학생이 없습니다. 새 학생이면 [한 명] 탭에서 등록하세요." : "학생 명단이 비어 있습니다."}</div>`
      : html`<div role="radiogroup" aria-label="넣을 학생" style="display:flex;flex-direction:column;gap:2px;max-height:300px;overflow:auto">
          ${hits.slice(0, SHOW).map((s) => html`<label style="display:flex;gap:8px;align-items:center;padding:4px 2px">
            <input type="radio" name="reg-pick" .checked=${live(P.id === s.id)} @change=${choose(s)}>${text(s)}</label>`)}
        </div>${hits.length > SHOW ? html`<p class="note" style="margin:6px 0 0">${hits.length}명 중 ${SHOW}명만 보입니다. 이름을 더 넣어 찾으세요.</p>` : nothing}`}
    ${one ? html`<p class="note" data-testid="pick-year" style="margin:8px 0 0">${P.yearSet ? "직접 고른 학년도입니다." : gradeOf(one.entry_year) ? `${one.name} 학생의 지금 학년(${gradeOf(one.entry_year)})으로 정한 학년도입니다.` : `${one.name} 학생은 학년이 적혀 있지 않아 다음 학년도(${P.year})로 두었습니다. 다르면 바꾸세요.`}</p>${admYearAway(r.year, P.year, `${one.name} 학생은`)}` : nothing}
    ${P.note ? html`<div role="status" style="margin-top:8px;color:var(--bad)">${P.note}</div>` : nothing}
  </div></div>`;
  const send = async () => {
    if (!one) { P.note = "넣을 학생을 고르세요."; redraw(); return; }
    const y = Number(P.year);
    P.busy = true; P.note = ""; redraw();
    if (P.lk.id !== one.id) P.lk = { id: one.id, keys: lostKeys(KEYS) };
    const lk = P.lk.keys, pay = [one.id, y, r.work ?? "manage"];
    try {
      const d = await api<{ results: Res[] }>("studentBulkSave", { ...viaOf(app), rows: [{ key: "0", existing_id: one.id, name: one.name, ...lk.of(pay) }], sci: true, school_year: y, adm_work: r.work ?? "manage" });
      const x = d.results[0];
      if (x?.result === "existing" && x.sci) {
        lk.done(pay);
        toast(`${one.name} 학생을 ${y}학년도 ${what} 입시 명단에 넣었습니다.`, "ok", { away: !P.alive });
        r.done?.(1, true, [{ id: one.id, name: one.name, name_no: one.name_no, school_name: one.school_name, center_id: one.center_id, entry_year: one.entry_year ?? null }]);
        if (P.alive) close();
        return;
      }
      P.note = x?.result === "existing" ? `이미 ${y}학년도 입시 명단에 있는 학생입니다(끝낸 입시를 다시 관리하려면 학생 화면 [학생 정보] 탭에서).` : x?.message || "넣지 못했습니다.";
    } catch (e) { lk.lost(pay, refused(e)); P.note = errMsg(e); }
    P.busy = false;
    if (P.alive) redraw(); else if (P.note) toast(`입시 명단에 넣기: ${P.note}`, "bad", { away: true });
  };
  const foot = html`${one ? html`<span class="note" data-testid="pick-who">고른 학생: <b>${shownName(one)}</b></span><div class="sp"></div>` : nothing}<button class="btn" type="button" @click=${cancel}>취소</button>
    <button class="btn pri" type="button" data-act="reg-pick-save" ?disabled=${P.busy || !canReg || !one} @click=${() => void send()}>${P.busy ? "넣는 중…" : one ? `${P.year}학년도 명단에 넣기` : "입시 명단에 넣기"}</button>`;
  return { body, foot };
}
