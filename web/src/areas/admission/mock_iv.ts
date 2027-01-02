// 입시 › 모의면접 일정 — 입력 권한 이상 전용(학생 링크 없음). 작업공간 B(외고·국제고) 7단계 PR 7-B(54번 E-16~E-18, 원본 옛 외고 사이트 mock_iv.js).
//   조건 줄 = 입시 학년도. 본문 = 확인 필요(서버 computeWarnings 5가지) · 학교별 실제 면접일(글자, 예 '10/18') · 날짜마다 칸 표(시각 × 면접관).
//   칸: 학생을 고르면 바로 저장. 차수(1차/2차)는 서버가 자동으로 정하고 학생 옆 칸에서 바꿀 수 있다. 고르기 글에 이미 잡힌 일정을 붙이고, 같은 시간 · 같은 차수가 겹치면 저장 전에 묻는다(막지는 않음 — 원본과 같음).
//      같은 칸에 두 사람이 동시에 넣으면 한 사람만 — 늦은 쪽은 409 안내 후 새로 불러옴(덮어쓰지 않음).
//   날짜: [+ 날짜 추가]·[날짜 고치기](칸 길이 20/30분·휴식 칸·면접관). 학생이 든 칸이 사라지게 고치면 서버가 거절(쉬운 말 안내). [삭제]는 확인 창(그 날 칸도 함께 삭제).
//   작업공간 A(항목 170 3단계, 짜임 문서 3·4절): 머리 탭 [영재학교 | 과학고](주소 ?kind= — 면접 목록 kindslice.ts sliceTabs 꼴, 처음은 바로 앞 면접 목록의 탭 · 없으면 영재학교).
//     탭 = 서버 kind(0041): 날짜 · 칸 · 차수 자동 · 확인 필요 · 실제 면접일이 탭마다 따로. 탭 학생 = 탭 학교 지원 + 학교 미정(두 탭 모두, '학교 미정' 표시).
//     왼쪽 목록은 나누지 않는다(한 줄). 작업공간 B 는 탭 없이 그대로(kind 를 보내지 않음)
//   숨긴 학생(끝낸 등록·보관)은 '이름 (숨김)'으로 보이고 새로 고를 목록에는 넣지 않는다(E-18). 칸 시각 계산은 서버와 한 파일(fowords slotTimes·dayLabel).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { repeat } from "lit-html/directives/repeat.js";
import { api, ApiError } from "../../shared/core/api";
import { lostKeys, sendKeys } from "../../shared/core/resend";
import { admHref, parseRoute, withQ } from "../../shared/core/route";
import { ask, errMsg, nw, openDialog, savingLeave, toast } from "../../shared/ui/ui";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import { guardLeave } from "../../shared/ui/dialog";
import { saveWait } from "../../shared/ui/leave_wait";
import { refused, saveState, type SaveSt } from "../../shared/ui/save_state";
import { leftPick, seenPick, seePick } from "../../shared/ui/pick_seen";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { deniedMain } from "../../shell/denied";
import { L } from "./state";
import { dayLabel, isFo, slotTimes } from "./fowords";
import { admYears } from "../../shared/ui/admyear";
import { oneYear, oneYearCond, oneYearReady, yearScreen } from "./yearsel";
import { oneYearAway } from "./emptyyear";
import { SL, type SliceKind } from "./kindslice";
import { isManage } from "./work";
import { KIND_KO } from "./essayschools";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";
import { autoOf, type Day, gotBy, gotText, knownWho, mockSummary, type Resp, type Slot, slotAlerts, type Stu, stuName } from "./mock_sum";


// loadingYear = 불러오는 중인 학년도("" = 없음) · seq = 요청 번호(학년도를 바꾸면 앞 요청을 기다리지 않고, 늦게 온 앞 응답은 버림 — 검수 Es150 과 같은 꼴)
// errY = 받지 못한 학년도(왼쪽 학년도를 바꾸면 그 해를 새로 부름)
const M = { ws: "", errY: "", errK: "" as Kind, loadingKind: "" as Kind, data: null as Resp | null, err: "", loadingYear: "", seq: 0, st: "" as SaveSt, msg: "", busy: false };
/** 실제 면접일 칸에 친(고른) 값이 저장된 값과 다른 동안: '학년도|학교' → 칸 값. 이 동안 칸 옆에 [저장](#216 확인 — 달력에서 고르면 칸을 떠나기 전까지 저장되지 않으므로) */
const ivEdit = new Map<string, string>();
/** 고르고 아직 저장하지 않은 면접일이 있거나 칸을 보내는 중이면, 옮기거나 창을 닫거나 로그아웃할 때 공용 물음(보내는 중이면 답을 기다린다) */
const SW = saveWait();
guardLeave({ dirty: () => ivEdit.size > 0, leaves: (old, now) => old.split("?")[0] !== now.split("?")[0], discard: () => { ivEdit.clear(); SW.drop(); }, saving: SW.now,
  msg: () => `저장하지 않은 실제 면접일이 있습니다: ${[...ivEdit.keys()].map((k) => k.slice(k.indexOf("|") + 1)).join(" · ")}. 옮기면 고른 날짜가 없어집니다.` });
/** 다시 보내기 열쇠(항목 128, shared/core/resend) */
const KEYS = sendKeys();
/** 학년도 = 왼쪽 '입시 학년도'(화면 안 고르기 없음, 항목 117 E5) */
const yearOf = oneYear;
/** 지금 탭(작업공간 A): 'gifted' 영재학교 · 'sci' 과학고. 작업공간 B 는 ''(탭 없음) */
type Kind = "" | SliceKind;
let tab: Kind = "";
/** 지금 주소의 ?kind → 바로 앞 면접 목록의 탭 → 지원학교가 정해진 학생이 있는 탭(과학고 지원 학생뿐이면 과학고 — 면접 목록 autoKind 와 같은 규칙) → 영재학교.
 *  고른 탭은 view.ts 가 주소에 적는다 — 새로 고쳐도 그 탭 그대로(적지 않아 과학고 탭에서 새로 고치면 영재학교 탭으로 바뀌었다). 작업공간 B 는 '' */
export const mockKind = (app: App): Kind => {
  if (isFo(app.ws)) return "";
  const q = parseRoute().q.kind;
  if (q === "gifted" || q === "sci") return q;
  if (SL.iq && SL.kind) return SL.kind;
  const on = (L.data?.rows ?? []).filter((r) => String(r.school_year) === yearOf() && r.track_status === "active" && isManage(r));
  return !on.some((r) => (r.gifted_school ?? "").trim()) && on.some((r) => (r.target_school ?? "").trim()) ? "sci" : "gifted";
};
/** 서버 답의 구분과 지금 탭이 같은가(과학고 탭 = 서버 '') */
const sameKind = (d: Resp, k: Kind) => d.kind === (k === "gifted" ? "gifted" : "");

async function load(app: App): Promise<void> {
  if (M.ws !== app.ws) { M.data = null; return; } // 저장 답을 기다리는 사이 작업공간을 옮김: 돌아올 때 새로 받는다(틀299)
  const my = ++M.seq, y = yearOf(), k = tab;
  M.loadingYear = y; M.loadingKind = k; app.redraw();
  try {
    const d = await api<Resp>("admMockGet", { school_year: Number(y), ...(k ? { kind: k } : {}) });
    if (my !== M.seq) return;
    M.data = d; M.err = "";
  } catch (e) { if (my !== M.seq) return; M.err = errMsg(e); M.errY = y; M.errK = k; }
  M.loadingYear = ""; app.redraw();
}
const SEEN = newSeen();
let old = false;
/** 다른 화면에 갔다가 돌아옴: 보이던 일정은 둔 채 뒤에서 새로(그사이 다른 분이 넣은 학생 · 날짜). 고르고 아직 저장하지 않은 면접일이 있으면 쓰지 않는다 */
async function again(app: App): Promise<void> {
  const seq = M.seq, ws = M.ws, y = yearOf(), k = tab;
  const d = await behind(() => api<Resp>("admMockGet", { ws, school_year: Number(y), ...(k ? { kind: k } : {}) }), () => M.seq === seq && M.ws === ws && !!M.data && !ivEdit.size);
  if (d) { M.data = d; app.redraw(); }
}
/** 저장 하나(칸·날짜·면접일): 서버가 답한 뒤에만 '저장됨'. 409 면 남의 값을 덮지 않고 새로 불러와 알린다. del = 삭제(막히면 저장할 것이 없으므로 '저장 안 됨'을 남기지 않음) */
/** 지금 저장 중인 칸과 고른 학생(칸이 저장된 값에 묶여 있어, 끝날 때까지 고른 값을 보이게) */
const SENT = { at: "", v: "", r: 0 };
async function run(app: App, fn: () => Promise<unknown>, ok: string, del = false): Promise<boolean> {
  M.busy = true; M.st = "saving"; M.msg = ""; app.redraw();
  const done = SW.start();
  try { await fn(); done(true); M.st = "saved"; M.msg = ok; return true; } catch (e) {
    done(false);
    M.st = del && refused(e) ? "" : "failed"; M.msg = errMsg(e);
    toast(e instanceof ApiError && e.status === 409 ? `${M.msg} 최신 일정을 다시 불러왔습니다.` : M.msg, "bad");
    return false;
  } finally { M.busy = false; await load(app); }
}

/** 센터가 정해진 계정은 다른 센터 학생이 든 칸을 비우거나 바꾸거나 함께 지울 수 없다(서버 mock_iv.ts 와 같은 글) */
const OTHER_CENTER = "다른 센터 학생이 든 칸은 그 센터 담당 선생님만 바꿀 수 있습니다.";

export function mockMain(app: App): TemplateResult {
  if (!can(app, "admission", "editor")) return deniedMain({ kind: "perm", msg: "모의면접 일정은 입시 입력 권한이 있는 선생님만 볼 수 있습니다. 필요하면 관리자에게 권한을 요청하세요.", go: { href: admHref(app.ws, "interviews"), label: isFo(app.ws) ? "예상질문·답으로 가기" : "생기부로 만든 질문으로 가기" } });
  if (M.ws !== app.ws) Object.assign(M, { ws: app.ws, data: null, err: "", st: "" });
  tab = mockKind(app); old = cameBack(SEEN) || old;
  // 왼쪽 학년도나 학교 탭을 바꾸면 앞 일정은 내리고(그 칸을 고치지 않게) 새로 부른다
  if (M.data && (String(M.data.school_year) !== yearOf() || !sameKind(M.data, tab))) M.data = null;
  if (M.err && (old || M.errY !== yearOf() || M.errK !== tab)) M.err = "";
  yearScreen({ extra: admYears() });
  if (oneYearReady() && !M.data && !(M.loadingYear === yearOf() && M.loadingKind === tab) && !M.err) { old = false; void load(app); }
  else if (old && M.data) { old = false; if (!M.busy) void again(app); } // 저장하는 중이면 끝난 뒤 스스로 받는다
  const kTabs = tab ? (["gifted", "sci"] as const).map((k) => ({ key: k, label: KIND_KO[k], href: withQ(admHref(app.ws, "mock"), { ...app.route.q, kind: k }) })) : undefined;
  const tabKo = tab ? `${KIND_KO[tab]} ` : "";
  const cond = oneYearCond(app);
  const hd = head({ title: "모의면접 일정", cond, tabs: kTabs, tab: tab || undefined, save: saveState(M.st, { detail: M.msg }),
    chips: M.data ? html`<span class="chip">면접 보는 날 ${M.data.days.length}일</span><span class="chip">잡힌 학생 ${new Set(M.data.slots.map((s) => s.student_id)).size}명</span><span class="note">칸에 학생을 고르면 바로 저장</span>` : undefined,
    primary: html`<button class="btn pri" ?disabled=${M.busy || !M.data} @click=${() => dayDialog(app, null)}>+ 날짜 추가</button>` });
  if (M.err) return html`${hd}<div class="content"><div class="card"><div class="empty" role="alert">${M.err}
    <div style="margin-top:12px"><button class="btn" @click=${() => { M.err = ""; app.redraw(); }}>다시 시도</button></div></div></div></div>`;
  if (!M.data) return html`${hd}<div class="loading">불러오는 중…</div>`;
  const d = M.data;
  return html`${hd}<div class="content">
    ${d.warnings.length ? html`<div class="callout al-in" role="alert" aria-label="확인 필요"><b>확인 필요 ${d.warnings.length}건</b>
      <ul style="margin:6px 0 0;padding-left:18px">${d.warnings.map((w) => html`<li>${w}</li>`)}</ul></div>` : nothing}
    ${schoolsCard(app, d)}
    ${d.days.length ? html`${repeat(d.days, (x) => x.id, (x) => dayCard(app, d, x)) /* 날짜 · 시각 · 면접관 · 학교 모두 열쇠로 그린다: 펼쳐 둔 사이 다른 분이 앞에 하나를 더해도 그 칸이 옆 날짜 · 옆 면접관 것이 되지 않게(틀367) */}${mockSummary(app, d)}` : html`<div class="card"><div class="empty">${yearOf()}학년도 ${tabKo}모의면접 날짜가 없습니다. 위 [+ 날짜 추가]를 누르세요.${oneYearAway(app, yearOf()) ?? nothing}</div></div>`}
  </div>`;
}

/** 저장 글자('10/18'·'10.18'·'10월 18일' — 서버 parseMD 와 같은 읽기) → 날짜 칸 값(입시 학년도 앞 해 = 면접을 보는 해). 못 읽으면 "" */
const mdIso = (t: string, schoolYear: number): string => {
  const m = /(\d{1,2})\s*[\/.월]\s*(\d{1,2})/.exec(t);
  if (!m) return "";
  // 그 달에 없는 날('2/30'·'9/31')은 날짜가 아님 — 만든 날짜를 다시 읽어 월·일이 그대로일 때만(#216 검수 1)
  const y = schoolYear - 1, mo = +m[1], da = +m[2], d = new Date(y, mo - 1, da);
  return d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === da ? `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : "";
};
/** 날짜 칸 값 → 저장 글자('10/18'). 서버의 확인 필요 셈(parseMD, 원본과 같은 읽기)이 그대로 읽는 꼴이라 DB·서버는 그대로 */
const isoMd = (v: string): string => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(v); return m ? `${+m[1]}/${+m[2]}` : ""; };

/** 학교별 실제 면접일: 날짜 칸(2절 표 21). 칸을 떠나거나 Enter 를 누르면 저장 — 모의면접이 실제 면접일 당일이거나 뒤면 '확인 필요'에 나온다.
 *  키보드로 칠 때 브라우저는 숫자 하나마다 change 를 내므로(치는 중 '10/1' 이 먼저 저장됨) change 로는 저장하지 않는다(#216 검수 7).
 *  저장 글자가 날짜 칸 값('10/18')과 글자까지 같지 않으면(날짜로 못 읽는 '10월 말' · 뒤에 글이 붙은 '10/18 오후 2시') 칸 옆에 저장된 글 그대로 보이고,
 *  날짜로 읽힌 경우엔 새 날짜를 저장하면 붙은 글이 사라진다는 것도 함께 적는다(#216 검수 2) */
function schoolsCard(app: App, d: Resp): TemplateResult {
  const names = [...new Set([...d.school_names, ...d.schools.map((s) => s.school_name)])];
  if (!names.length) return html`${nothing}`;
  return html`<div class="card" style="margin-bottom:12px" aria-label="실제 면접일"><div class="ch"><h3>학교별 실제 면접일</h3><span class="note">모의면접이 이날이거나 뒤면 '확인 필요'에 나옵니다.</span></div>
    <div class="tbox"><table class="t"><thead><tr><th>지원학교</th><th>실제 면접일</th></tr></thead><tbody>
      ${repeat(names, (n) => n, (n) => { const s = d.schools.find((x) => x.school_name === n), saved = s?.actual_date ?? "", iso = mdIso(saved, d.school_year);
        // 칸 값이 화면에 그린 값과 같거나 지금 보내는 중인 값이면 보내지 않음(Enter 뒤 칸을 떠날 때 두 번 저장하지 않게). 비우면 비운 값으로 저장
        const key = `${d.school_year}|${n}`, edit = ivEdit.get(key);
        const commit = (el: HTMLInputElement) => {
          if (M.busy || el.value === iso || el.value === el.dataset.sent) return;
          el.dataset.sent = el.value;
          ivEdit.delete(key); // 저장이 끝나면 다시 받은 값으로 그림(실패하면 아래에서 칸을 서버 값으로 되돌림)
          // 보낸 값은 이 저장이 끝나면(되든 막히든) 잊는다: 빈 글로 되돌려 두면 막힌 뒤 비운 것이, 남겨 두면 다른 분이 바꾼 뒤 같은 날을 다시 넣은 것이 나가지 않았다
          // 저장하지 못하면 칸을 서버 값으로 되돌린다 — 그사이 학년도를 바꿨으면 그 칸은 다른 해 칸이라 건드리지 않음(#163 확인 검수 N5). 저장 중 칸은 고른 날짜 그대로.
          //   일정을 다시 받는 사이에 새로 넣은 날짜(ivEdit)가 있으면 되돌리지 않는다: 그 날짜가 지워지고 [저장]을 눌러도 나가지 않았다
          void run(app, () => api("admMockSchoolSave", { school_year: d.school_year, school_name: n, actual_date: isoMd(el.value), ver: s?.ver ?? 0 }), `${n} 실제 면접일을 저장했습니다.`)
            .then((ok) => { delete el.dataset.sent; if (!ok && !ivEdit.has(key) && M.data?.school_year === d.school_year) el.value = mdIso(M.data.schools.find((x) => x.school_name === n)?.actual_date ?? "", d.school_year); });
        };
        // 날짜 칸은 머리 · 칸 모두 왼쪽: 날짜 칸 글자를 가운데로 하면 칸 안 구획(연 · 월 · 일) 자리가 글자 폭마다 달라져 왼쪽 끝을 눌러 첫 구획으로 가는 손놀림이 빗나감
        return html`<tr><td class="l">${nw(n)}</td>
        <td style="text-align:left"><input class="sel" type="date" style="max-width:220px" aria-label=${`${n} 실제 면접일`} .value=${iso} ?disabled=${M.busy}
          @keydown=${(e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); commit(e.target as HTMLInputElement); } }}
          @blur=${(e: Event) => { if (ivEdit.has(key) && !document.querySelector("dialog[open]")) commit(e.target as HTMLInputElement); /* 떠날 때 묻는 창이 떠서 칸을 벗어난 것 · [버리고 옮기기]로 버린 날짜는 저장하지 않는다 */ }}
          @input=${(e: Event) => { const v = (e.target as HTMLInputElement).value; if (v === iso) ivEdit.delete(key); else ivEdit.set(key, v); app.redraw(); }}>
          ${edit !== undefined && edit !== iso ? html`<button class="btn sm pri" style="margin-left:6px" aria-label=${`${n} 면접일 저장`} ?disabled=${M.busy}
            @mousedown=${(e: Event) => e.preventDefault()} @click=${(e: Event) => { const el = (e.currentTarget as HTMLElement).closest("td")?.querySelector("input"); if (el) commit(el); }}>저장</button>` : nothing}
          ${saved && isoMd(iso) !== saved.trim() ? html`<span class="note" style="margin-left:6px">저장된 글: ${saved}${iso ? " — 날짜를 새로 저장하면 날짜만 남습니다" : ""}</span>` : nothing}</td></tr>`; })}

    </tbody></table></div></div>`;
}

function dayCard(app: App, d: Resp, x: Day): TemplateResult {
  const slotAt = (t: string, who: string) => d.slots.find((s) => s.day_id === x.id && s.slot_time === t && s.interviewer === who);
  const warn = new Set(d.warn_cells), byId = new Map(d.students.map((s) => [s.id, s]));
  const pick = d.students.filter((s) => !s.hidden && !s.other_center && !s.ref), got = gotBy(d);
  /** 칸(학생 · 차수)을 펼칠 때 보던 값과 그 자리의 번호 · 판. 펼쳐 둔 사이 새 일정을 받아 그 칸이 다른 분의 값이 되었으면 펼칠 때의 것으로 보내, 서버가 덮지 않고 알리게 한다(틀363) */
  const see = (e: Event, key: string, now: string, s: Slot | undefined) => seePick(e, key, `${now}|${s?.id ?? ""}`, s?.ver ?? 0);
  const base = (key: string, now: string, s: Slot | undefined): Pick<Slot, "id" | "ver"> | undefined => {
    const o = seenPick(key), i = o?.val.lastIndexOf("|") ?? 0;
    return !o || o.val.slice(0, i) === now ? s : { id: Number(o.val.slice(i + 1)), ver: o.ver }; // 번호 0 = 펼칠 때 빈 칸
  };
  /** 칸 저장(학생 v · 차수 r — 안 고르면 서버가 자동). 같은 시간 · 같은 차수가 겹치면 먼저 묻고, [취소]면 저장된 값 그대로 */
  const put = async (t: string, who: string, s: Pick<Slot, "id" | "ver"> | undefined, v: string, r?: 1 | 2) => {
    const others = (got.get(v) ?? []).filter((g) => g.s.id !== s?.id), al = v ? slotAlerts(others, x.day_date, t, r ?? autoOf(others)) : [];
    if (al.length && !await ask("그대로 저장할까요?", html`<p style="margin:0 0 6px"><b>${stuName(byId.get(v))}</b> · ${dayLabel(x.day_date)} ${t} ${who}</p>${al.map((m) => html`<p style="margin:0">${m}</p>`)}`, "그대로 저장")) { app.redraw(); return; }
    Object.assign(SENT, { at: `${x.id}|${t}|${who}`, v, r: r ?? 0 }); // 저장이 오가는 동안 고른 값을 보인다
    await run(app, () => api("admMockSlotSave", { day_id: x.id, slot_time: t, interviewer: who, slot_id: s?.id || "", ver: s?.ver ?? 0, student_id: v, ...(r ? { round: r } : {}) }), "칸을 저장했습니다.");
    SENT.at = ""; app.redraw();
  };
  const cell = (t: string, who: string) => {
    if (x.breaks.includes(t)) return html`<td><span class="chip">쉬는 시간</span></td>`;
    const s = slotAt(t, who), cur = s ? byId.get(s.student_id) : undefined;
    const at = `${x.id}|${t}|${who}`, on = SENT.at === at ? SENT.v : s?.student_id ?? ""; // 저장이 오가는 동안은 고른 학생
    const opts = cur && !pick.includes(cur) ? [cur, ...pick] : pick;
    const lab = (o: Stu) => `${stuName(o)}${o.undecided ? " · 학교 미정" : o.target_school ? ` · ${o.target_school}` : ""}`;
    const more = (o: Stu) => (got.get(o.id) ?? []).filter((g) => g.s.id !== s?.id).map(gotText).join(" · "); // 이미 잡힌 다른 일정
    const shown = s ? (cur ? lab(cur) : stuName(undefined)) : "빈 칸";
    const locked = !!cur?.other_center; // 다른 센터 학생 칸: 고를 수 없고, 까닭을 칸 아래 글로 보임(title 은 손가락으로는 안 보임)
    const rd = s ? (SENT.at === at && SENT.r ? SENT.r : s.round) === 2 ? 2 : 1 : 0;
    // 차수 자리는 빈 칸에도 비워 둔다: 빈 칸 줄 · 학생이 든 줄의 상자 왼쪽 끝을 같게(총괄 msg_dae8b0cd3cc4 (다))
    return html`<td style=${s && warn.has(s.id) ? "outline:2px solid var(--warn);outline-offset:-2px" : ""}>
      <span style="display:inline-grid;grid-template-columns:204px 72px;gap:4px;align-items:center;white-space:nowrap" title=${locked ? OTHER_CENTER : nothing}>
      <select class="sel" style="width:100%;text-align:center;text-align-last:center" title=${shown} aria-label=${`${dayLabel(x.day_date)} ${t} ${who} 학생`} aria-description=${locked ? OTHER_CENTER : nothing} ?disabled=${M.busy || locked}
        @mousedown=${(e: Event) => see(e, `mock|${at}`, on, s)} @keydown=${(e: Event) => see(e, `mock|${at}`, on, s)} @blur=${leftPick}
        @change=${(e: Event) => void put(t, who, base(`mock|${at}`, on, s), (e.target as HTMLSelectElement).value)}>
        <option value="" .selected=${live(!on)}>빈 칸</option>
        ${opts.map((o) => html`<option value=${o.id} .selected=${live(on === o.id)}>${lab(o)}${o.id !== on && more(o) ? ` · ${more(o)}` : ""}</option>`)}
        ${s && !cur ? html`<option value=${s.student_id} .selected=${live(on === s.student_id)}>${stuName(undefined)}</option>` : nothing}</select>
      ${!s ? nothing : locked || !cur ? html`<span class="chip">${rd}차</span>` : html`<select class="sel" style="width:100%" aria-label=${`${dayLabel(x.day_date)} ${t} ${who} 차수`} ?disabled=${M.busy}
        @mousedown=${(e: Event) => see(e, `round|${at}`, `${on}|${rd}`, s)} @keydown=${(e: Event) => see(e, `round|${at}`, `${on}|${rd}`, s)} @blur=${leftPick}
        @change=${(e: Event) => void put(t, who, base(`round|${at}`, `${on}|${rd}`, s), s.student_id, (e.target as HTMLSelectElement).value === "2" ? 2 : 1)}>
        <option value="1" .selected=${live(rd === 1)}>1차</option><option value="2" .selected=${live(rd === 2)}>2차</option></select>`}</span>
      ${locked ? html`<div class="note" style="max-width:260px;white-space:normal">${OTHER_CENTER}</div>` : nothing}</td>`;
  };
  return html`<div class="card" style="margin-bottom:12px" aria-label=${`${dayLabel(x.day_date)} 모의면접`}><div class="ch">
      <h3>${nw(dayLabel(x.day_date))}${x.category ? ` · ${x.category}` : ""}</h3>
      <span class="note">${x.start_time}~${x.end_time} · 한 명에 ${x.slot_minutes}분 · 면접관 ${x.interviewers.length}명 · 잡힌 학생 ${new Set(d.slots.filter((s) => s.day_id === x.id).map((s) => s.student_id)).size}명</span><div class="sp"></div>
      <button class="btn sm" data-act="mock-day-edit" ?disabled=${M.busy} @click=${() => dayDialog(app, x, d)}>날짜 고치기</button></div>
    <div class="tbox"><table class="t"><thead><tr><th>시각</th>${x.interviewers.map((w) => html`<th>${w}</th>`)}</tr></thead><tbody>
      ${repeat(x.times, (t) => t, (t) => html`<tr><td>${nw(t)}</td>${repeat(x.interviewers, (w) => w, (w) => cell(t, w))}</tr>`)}
    </tbody></table></div></div>`;
}

async function delDay(app: App, d: Resp, x: Day): Promise<void> {
  const of = (r: Resp | null) => (r?.slots ?? []).filter((s) => s.day_id === x.id).map((s) => ({ id: s.id, ver: s.ver }));
  const sig = (L: { id: number; ver: number }[]) => L.map((s) => `${s.id}:${s.ver}`).sort().join();
  let seen = of(d), n = seen.length;
  const other = new Set(d.students.filter((s) => s.other_center).map((s) => s.id));
  const o = d.slots.filter((s) => s.day_id === x.id && other.has(s.student_id)).length;
  if (o) { toast(`이 날짜에 다른 센터 학생이 든 칸이 ${o}개 있어 삭제할 수 없습니다. ${OTHER_CENTER}`, "bad"); return; }
  const askDel = (was?: number) => ask("모의면접 날짜 삭제", `${was == null ? "" : was === n ? "그사이 다른 분이 잡힌 학생을 바꿨습니다. " : `그사이 다른 분이 잡힌 학생을 바꿔 ${was}명에서 ${n}명이 되었습니다. `}${dayLabel(x.day_date)} 모의면접 날짜를 삭제할까요?${n ? ` 이 날 잡힌 학생 ${n}명의 자리도 함께 삭제됩니다.` : ""}`, "삭제");
  if (!await askDel()) return;
  // 지우기 직전에 다시 받아, 그사이 배정이 달라졌으면 지우지 않고 다시 묻는다. 받은 뒤 지우기까지의 짧은 틈은 본 칸들(slots)을 같이 보내 서버가 막는다(저장 걷기 12-24)
  for (;;) {
    try { await load(app); if (M.err) throw new Error(M.err); } catch (e) { toast(errMsg(e), "bad"); return; }
    const was = seen;
    seen = of(M.data); n = seen.length;
    if (sig(seen) === sig(was)) break;
    if (!await askDel(was.length)) return;
  }
  await run(app, () => api("admMockDayDelete", { id: x.id, ver: x.ver, slots: seen }), "삭제했습니다.", true);
}

/** 날짜 추가·고치기 창: 날짜·구분·시작·끝·칸 길이·휴식 칸(칸 시각 중 고름)·면접관(쉼표로 나눔).
 *  새 날짜의 처음 값 · 구분 단추 · 전에 쓴 면접관 추천은 옛 외고 사이트 mock_iv.js 346~371 과 같다. 작업공간 A 는 옛 사이트에 없던 화면이라 시각 · 길이 · 구분은 따로 두고 면접관 추천만 같다.
 *  고치기 창에는 [날짜 삭제](날짜 머리에는 단추 하나 — 총괄 msg_d037b7478786 나). 다른 센터 학생이 든 칸이 있으면 미리 막고 까닭을 창 안 글로(서버도 막음) */
function dayDialog(app: App, x: Day | null, d?: Resp): void {
  const other = new Set((d?.students ?? []).filter((s) => s.other_center).map((s) => s.id));
  const otherN = x && d ? d.slots.filter((s) => s.day_id === x.id && other.has(s.student_id)).length : 0;
  const fo = isFo(app.ws), known = knownWho(M.data);
  const f = { date: x?.day_date ?? "", cat: x?.category ?? (fo ? "외고" : ""), start: x?.start_time ?? (fo ? "17:00" : "09:00"), end: x?.end_time ?? (fo ? "22:00" : "12:00"), min: String(x?.slot_minutes ?? (fo ? 20 : 30)),
    breaks: new Set(x?.breaks ?? []), who: (x?.interviewers ?? (known.length ? known.slice(0, 2) : ["면접관 1"])).join(", "), err: "", busy: false, kept: false };
  const whoNow = () => f.who.split(",").map((s) => s.trim()).filter(Boolean);
  /** 단추로 칸에 넣기: 직접 친 것과 같은 길(input)로 — 창을 닫을 때 고친 것으로 묻게. 칸에 커서를 옮기지는 않는다(폰 글자판이 뜨지 않게) */
  const fill = (e: Event, lab: string, v: string, redraw: () => void) => {
    const el = (e.currentTarget as HTMLElement).closest(".db")?.querySelector<HTMLInputElement>(`input[aria-label="${lab}"]`);
    if (!el) return;
    el.dispatchEvent(new Event("focusin", { bubbles: true })); el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); redraw();
  };
  let at = x ? { id: x.id, ver: x.ver } : null; // 이어 저장할 판
  const keys = lostKeys(KEYS); // 답을 못 받고 값을 고쳐 다시 넣어도 날짜가 둘이 되지 않게
  const times = () => slotTimes({ start_time: f.start, end_time: f.end, slot_minutes: Number(f.min) });
  /** 정해 둔 쉬는 시간 가운데 칸 길이가 min 이면 칸 시각에 없어 빠지는 것 */
  const lost = (min = f.min) => { const t = slotTimes({ start_time: f.start, end_time: f.end, slot_minutes: Number(min) }); return [...f.breaks].filter((b) => !t.includes(b)).sort(); };
  /** 한 명에 몇 분을 바꿈: 빠지는 쉬는 시간이 있으면 먼저 알리고 묻는다(말없이 빠지던 것). [취소] = 앞 값 그대로 */
  const setMin = async (sel: HTMLSelectElement, redraw: () => void) => {
    const to = sel.value, out = lost(to);
    if (out.length) {
      sel.value = f.min;
      if (!await ask("쉬는 시간이 빠집니다", `${to}분으로 바꾸면 정해 둔 쉬는 시간 ${out.join(" · ")} 이 빠집니다. 바꾼 뒤 쉬는 시간을 다시 골라 주세요. 바꿀까요?`, "바꾸기")) return;
      for (const b of out) f.breaks.delete(b);
    }
    f.min = to; redraw();
  };
  const inp = (lab: string, type: string, v: string, set: (s: string) => void) => html`<label class="fld"><span>${lab}</span>
    <input type=${type} aria-label=${lab} .value=${live(v)} @input=${(e: Event) => set((e.target as HTMLInputElement).value)}></label>`;
  const y = x?.school_year ?? Number(yearOf()); // 창을 연 때 보던 학년도(저장할 때 다시 읽지 않음)
  const k = tab; // 창을 연 때의 탭(새 날짜의 구분 — 고칠 때는 서버가 그 날짜의 구분 그대로)
  openDialog(x ? "날짜 고치기" : `${k ? `${KIND_KO[k]} ` : ""}모의면접 날짜 추가`, (close, redraw, cancel) => html`<div class="db" style="display:grid;gap:10px;min-width:min(440px,80vw)">
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(160px,100%),1fr));gap:8px">
      ${inp("날짜", "date", f.date, (s) => { f.date = s; })}${inp("구분(선택)", "text", f.cat, (s) => { f.cat = s; if (fo) redraw(); })}
      ${inp("시작", "time", f.start, (s) => { f.start = s; redraw(); })}${inp("끝", "time", f.end, (s) => { f.end = s; redraw(); })}
      <label class="fld"><span>한 명에 몇 분</span><select class="sel" aria-label="한 명에 몇 분" .value=${f.min} @change=${(e: Event) => void setMin(e.target as HTMLSelectElement, redraw)}>
        <option value="20" ?selected=${f.min === "20"}>20분</option><option value="30" ?selected=${f.min === "30"}>30분</option></select></label>
      ${fo ? html`<div class="fld"><span>자주 쓰는 구분</span><div class="seg" role="group" aria-label="자주 쓰는 구분">${["외고", "국제고", "기타"].map((c) => html`<button type="button" class=${f.cat.trim() === c ? "on" : ""} aria-pressed=${f.cat.trim() === c ? "true" : "false"} @click=${(e: Event) => fill(e, "구분(선택)", c, redraw)}>${c}</button>`)}</div></div>` : nothing}</div>
    <div class="fld"><span>쉬는 시간(누르면 쉼)</span><div style="display:flex;flex-wrap:wrap;gap:6px">${times().length ? times().map((t) => html`<label class="chk"><input type="checkbox" .checked=${live(f.breaks.has(t))}
      @change=${(e: Event) => { if ((e.target as HTMLInputElement).checked) f.breaks.add(t); else f.breaks.delete(t); }}>${t}</label>`) : html`<span class="note">시작·끝 사이에 칸이 없습니다.</span>`}</div></div>
    <label class="fld"><span>면접관(쉼표로 나눔, 20명까지)</span><input aria-label="면접관" .value=${live(f.who)} @input=${(e: Event) => { f.who = (e.target as HTMLInputElement).value; redraw(); }}></label>
    ${known.some((n) => !whoNow().includes(n)) ? html`<div class="fld"><span>전에 쓴 이름(누르면 들어감)</span><div style="display:flex;flex-wrap:wrap;gap:6px">${known.filter((n) => !whoNow().includes(n)).map((n) => html`<button type="button" class="btn sm" @click=${(e: Event) => fill(e, "면접관", [...whoNow(), n].join(", "), redraw)}>+ ${n}</button>`)}</div></div>` : nothing}
    ${f.err ? html`<div class="note" role="alert" style="color:var(--bad)">${f.err}</div>` : nothing}${moreNote(f.kept)}
    ${x && otherN ? html`<div class="note">이 날짜에 다른 센터 학생이 든 칸이 ${otherN}개 있어 날짜를 삭제할 수 없습니다. ${OTHER_CENTER}</div>` : nothing}</div>
    <div class="df">${x && d ? html`<button class="btn bad" data-act="mock-day-delete" ?disabled=${f.busy || M.busy || otherN > 0} @click=${() => { close(); void delDay(app, d, x); }}>날짜 삭제</button><div class="sp"></div>` : nothing}<button class="btn" @click=${cancel}>닫기</button><button class="btn pri" ?disabled=${f.busy} @click=${async () => {
      // 시작 · 끝을 바꿔 빠지는 쉬는 시간은 저장할 때 묻는다(시각을 치는 중에는 묻지 않음)
      const out = lost();
      if (out.length && !await ask("쉬는 시간이 빠집니다", `시작 · 끝을 바꿔 정해 둔 쉬는 시간 ${out.join(" · ")} 이 빠집니다. 저장할까요?`, "저장")) return;
      for (const b of out) f.breaks.delete(b);
      const more = typedMore(() => [f.date, f.cat, f.start, f.end, f.min, [...f.breaks].sort(), f.who]);
      f.busy = true; f.err = ""; f.kept = false; redraw();
      const b = { ...at, school_year: y, day_date: f.date, category: f.cat, start_time: f.start, end_time: f.end,
        slot_minutes: Number(f.min), breaks: times().filter((t) => f.breaks.has(t)), interviewers: whoNow() };
      const nb = k ? { ...b, kind: k } : b;
      try {
        const r = await api<{ id: number | string; ver: number }>("admMockDaySave", at ? b : { ...nb, ...keys.of(nb) }); // 새 날짜는 다시 보내기 열쇠(항목 128)
        if (!at) keys.done(nb);
        M.st = "saved"; M.msg = "날짜를 저장했습니다."; toast("저장했습니다.", "ok"); f.kept = more(); if (f.kept) { M.st = ""; M.msg = ""; }
        if (x) Object.assign(x, { ver: r.ver, day_date: b.day_date, category: b.category, start_time: b.start_time, end_time: b.end_time, slot_minutes: b.slot_minutes, breaks: b.breaks, interviewers: b.interviewers }); // 목록이 새로 오기 전에 바로 다시 열어도 방금 저장한 값으로(119번과 같은 꼴)
        at = { id: Number(r.id), ver: r.ver }; if (!f.kept) close(); // 저장하는 동안 더 고친 것이 있으면 닫지 않고 새 판 번호로 이어 저장
        await load(app);
      } catch (e) { if (!at) keys.lost(nb, refused(e)); f.err = errMsg(e); if (e instanceof ApiError && e.status === 409) void load(app); }
      f.busy = false; redraw();
    }}>저장</button></div>`, { leave: savingLeave(() => f.busy) });
}
