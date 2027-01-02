// 입시 › 지원·합격 › [연락처·담당] 표(항목 116 전수 대조 167 — 옛 과학고 사이트 학생정보 탭, 문서 52 105줄):
//   학년도·센터·학생·현재 학교·영재학교/과학고 지원학교·수학/과학 담당·학부모/학생 연락처를 한 표에. 입력 이상만(서버 admContacts 도 입력 이상).
//   담당·지원학교는 학생 목록(admList) 값, 연락처는 admContacts 를 등록 줄 번호로 붙인다. 고치기: 담당·지원학교는 [입시 정보], 연락처는 [학생](같은 정보를 두 곳에 두지 않음).
//   요청 번호(seq): 작업공간·끝낸 학생 보기가 바뀌면 앞 요청을 기다리지 않고 부르고, 늦게 온 앞 응답은 버린다(essaylist.ts EL 과 같은 꼴).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { errMsg } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { Col } from "../../shared/ui/table";
import { type App, can, centersOf } from "../../shell/app";
import { cameBack, newSeen } from "../../shell/fresh";
import { L, label, type ListResp, type Row, sch, shownIn } from "./state";
import { editDialog } from "./scilist";
import { foEditDialog } from "./foreign_pass";
import { classCell, targetCell } from "./foreign_list";
import { foTarget, isFo } from "./fowords";

interface Contact { track_id: number; parent_phone: string; student_phone: string }
export const INFO = { on: false, ws: "", done: false, data: null as Map<number, Contact> | null, loading: false, err: "", seq: 0,
  /** 어느 목록(L.data)과 함께 받은 연락처인지. 비우면 다음에 그릴 때 새로 받는다 */ of: null as ListResp | null };
const SEEN = newSeen();

export async function loadContacts(app: App, withDone: boolean): Promise<void> {
  const my = ++INFO.seq;
  if (INFO.ws !== app.ws || INFO.done !== withDone) INFO.data = null;
  INFO.ws = app.ws; INFO.done = withDone; INFO.of = L.data; INFO.loading = true;
  try {
    const r = await api<{ rows: Contact[] }>("admContacts", { include_done: withDone });
    if (my !== INFO.seq) return;
    INFO.data = new Map(r.rows.map((x) => [x.track_id, x])); INFO.err = "";
  } catch (e) { if (my !== INFO.seq) return; INFO.err = errMsg(e); }
  INFO.loading = false;
  app.redraw();
}
/** 지금 [연락처·담당] 표인지(ok = 지원·합격 목록). 입력 이상만 — 맞으면 열쇠(작업공간·끝낸 학생 보기)가 바뀌었거나 아직 없을 때 연락처를 받는다.
 *  보고 전화하는 번호라 학생 목록을 새로 받았을 때([정보 고치기] 뒤 등), 이 표를 다시 열었을 때, 다른 화면에 갔다가 돌아왔을 때도 새로 받는다 — 보이던 번호는 답이 올 때까지 그대로(틀403) */
export function infoMode(app: App, ok: boolean, withDone: boolean): boolean {
  const on = ok && INFO.on && can(app, "admission", "editor");
  if (cameBack(SEEN, on ? "on" : "")) INFO.of = null;
  if (!on) return false;
  const other = INFO.ws !== app.ws || INFO.done !== withDone, old = INFO.of !== L.data;
  // 열쇠가 바뀌거나 새로 받을 때가 되면 앞 실패는 지운다(다른 작업공간·끝낸 학생 보기로 옮겨도 앞 오류가 남아 다시 받지 않던 것 — PR #195 검수 4)
  if (other || old) INFO.err = "";
  // 목록을 받는 중이면 그 목록이 온 뒤에 한 번만 받는다
  if (!INFO.err && (other || (old ? !(L.loading && INFO.data) : !INFO.data && !INFO.loading))) void loadContacts(app, withDone);
  return on;
}
/** 표 고르기 [합격·링크 | 연락처·담당](입력 이상 — 학생 한 명 화면의 '학생 정보' 탭과 헷갈리지 않게 이 이름) + 합격·링크면 그 오른쪽에 학교 구분(kind), 연락처·담당이면 연락처를 받지 못했을 때 알림 */
export function infoBar(app: App, withDone: boolean, kind: TemplateResult | typeof nothing): TemplateResult | typeof nothing {
  const row = (x: unknown) => html`<div class="kindbar" style="margin:0 0 8px">${x}</div>`;
  if (!can(app, "admission", "editor")) return kind === nothing ? nothing : row(kind);
  const b = (on: boolean, l: string) => html`<button role="tab" aria-selected=${INFO.on === on ? "true" : "false"} class=${INFO.on === on ? "on" : ""}
      @click=${() => { INFO.on = on; L.tbl.sort = ""; app.redraw(); }}>${l}</button>`;
  // 두 고르기는 한 줄(원장님 12-29 '굳이 아래 두면서 공간을 낭비하는 이유는?')
  return html`${row(html`<div class="seg" role="tablist" aria-label="지원·합격 표" style="margin-right:var(--sp-3)">${b(false, "지원 결과")}${b(true, "연락처")}</div>${INFO.on ? nothing : kind}`)}
    ${INFO.on && INFO.err ? failHere(INFO.err, () => { INFO.err = ""; void loadContacts(app, withDone); }) : nothing}`;
}

const one = (t: TemplateResult | string) => html`<span style="white-space:nowrap">${t}</span>`;
const dash = html`<span class="note">-</span>`;
const phone = (r: Row, k: "parent_phone" | "student_phone") => {
  const v = INFO.data?.get(r.track_id)?.[k];
  return !INFO.data ? html`<span class="note">…</span>` : v ? one(v) : dash;
};

/** [연락처·담당] 표의 칸. 작업공간 B(외고·국제고, 문서 54 92줄 TABLE_COLUMNS.info): 센터 칸 없음(센터 1곳) · 학급 · 지원학교 1칸 · 담당자 1칸 */
export function infoCols(app: App): Col<Row>[] {
  const cn = (id: number | null) => centersOf(app).find((c) => c.id === id)?.name ?? "-";
  const txt = (v: string) => (v ? v : dash);
  const fo = isFo(app.ws), contact: Col<Row>[] = [
    { key: "pp", label: "학부모 연락처", value: (r) => INFO.data?.get(r.track_id)?.parent_phone || null, cell: (r) => phone(r, "parent_phone") },
    { key: "sp", label: "학생 연락처", value: (r) => INFO.data?.get(r.track_id)?.student_phone || null, cell: (r) => phone(r, "student_phone") },
  ];
  if (fo) return [
    { key: "n", label: "학생", value: (r) => (r.is_reference ? "1_" : "0_") + label(r), cell: (r) => one(html`<b>${r.is_reference ? html`<span class="chip">참고</span> ` : nothing}${shownIn(r, { school: r.school_name })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "cg", label: "학급", value: (r) => r.class_group || "~", cell: classCell },
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true, cell: (r) => one(String(r.school_year)) },
    { key: "t", label: "지원학교", value: (r) => foTarget(r.target_school) || null, cell: (r) => one(targetCell(r)) },
    { key: "tn", label: "담당 선생님", value: (r) => r.teacher_name || null, cell: (r) => txt(r.teacher_name ?? "") },
    ...contact,
    { key: "m", label: "지원학교 · 담당", value: () => null, cell: (r) => html`<button class="btn sm" aria-label=${`${label(r)} 지원학교 · 담당 고치기`} @click=${(e: Event) => { e.stopPropagation(); foEditDialog(app, r); }}>고치기</button>` },
  ];
  return [
    { key: "n", label: "학생", value: (r) => (r.is_reference ? "1_" : "0_") + label(r),
      cell: (r) => one(html`<b>${r.is_reference ? html`<span class="chip">참고</span> ` : nothing}${shownIn(r, { school: r.school_name, center: cn(r.center_id) })}</b>${r.track_status === "done" ? html` <span class="chip">끝냄</span>` : nothing}`) },
    { key: "c", label: "센터", center: true, value: (r) => cn(r.center_id), cell: (r) => one(cn(r.center_id)) },
    { key: "s", label: "현재 학교", value: (r) => sch(r.school_name), cell: (r) => one(sch(r.school_name)) },
    { key: "y", label: "입시 학년도", value: (r) => r.school_year, num: true, cell: (r) => one(String(r.school_year)) },
    { key: "tg", label: "영재학교 지원학교", value: (r) => r.gifted_school || null, cell: (r) => txt(r.gifted_school) },
    { key: "ts", label: "과학고 지원학교", value: (r) => r.target_school || null, cell: (r) => txt(r.target_school) },
    { key: "tm", label: "수학 선생님", value: (r) => r.math_teacher || null, cell: (r) => txt(r.math_teacher) },
    { key: "tc", label: "과학 선생님", value: (r) => r.science_teacher || null, cell: (r) => txt(r.science_teacher) },
    ...contact,
    { key: "m", label: "지원학교 · 담당", value: () => null, cell: (r) => html`<button class="btn sm" aria-label=${`${label(r)} 지원학교 · 담당 고치기`} @click=${(e: Event) => { e.stopPropagation(); editDialog(app, r); }}>고치기</button>` },
  ];
}
