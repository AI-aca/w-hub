// 입시 › 생기부 › 올리기·진단 기록(항목 169, 왼쪽 목록 '사례·기록' 묶음 · 보기 전용 · 입력 이상, 작업공간 A). 짜임 docs/화면짜임/생기부_합격사례.md 3-1절.
//   옛 생기부 사이트의 '업로드 로그'·'추출 로그'는 화면 상자에만 있어 새로 고치면 사라졌다. 여기서는 이미 저장된 줄(올린 생기부 파일 · AI 작업 줄)을 읽어
//   지난 올리기·글자로 바꾸기·진단·조언·합격 사례 뽑기를 다시 본다(서버 admRecLog — 새 표 없음). 기간·실패만·학생 이름으로 거른다.
//   진단 이력·진행 표시는 이미 학생 화면에 있어 옮기지 않는다. 센터 제한이면 맡은 센터 학생 줄만(서버가 거름).
//   틀(항목 117 · 화면 점수표): 화면 종류 '보기 전용 목록'(주된 단추 없음 — 총괄 msg_fc97057afaa7 1) · 센터는 제목 옆 centerPick(생기부 진단 목록과 같은 부품, 같은 결정 3) ·
//   거름은 조건 줄(condBar) 한 곳 · 표는 공용 표(좁은 폭 차례) · 칸 하나에 정보 하나(때 = 날짜·시각 한 덩이, 파일 이름·실패 까닭은 따로 칸).
import { namedAs } from "../../shared/core/same_name";
import { html, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { admHref, parseRoute } from "../../shared/core/route";
import { errMsg, ymdhm } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import { type Col, table, type TableState } from "../../shared/ui/table";
import { deniedMain } from "../../shell/denied";
import { type App, can, centersOf, myCenters } from "../../shell/app";
import { centerPick, cf, condBar, head } from "../../shell/layout";
import { shownIn, TERM_UP } from "./state";
import { fillNarrow } from "./narrowfill";

interface LRow { at: string; what: string; label: string; status: string; error: string; student_id: string | null; name: string | null; name_no: number | null; same_tag?: string; file_name: string; center_id: number | null; stage: string | null; by_name: string }
const DAYS = [7, 30, 90, 365];
const G = { ws: "", rows: null as LRow[] | null, more: false, err: "", loading: false, seq: 0, days: 30, failed: false, q: "", center: "", tbl: { sort: "", desc: false } as TableState };

async function load(app: App): Promise<void> {
  const my = ++G.seq;
  G.loading = true; away = false;
  try {
    const r = await api<{ rows: LRow[]; more: boolean }>("admRecLog", { days: G.days, failed: G.failed, ...(G.center ? { center: Number(G.center) } : {}) });
    if (my !== G.seq) return;
    G.rows = r.rows; G.more = r.more; G.err = "";
  } catch (e) { if (my === G.seq) G.err = errMsg(e); }
  G.loading = false;
  app.redraw();
}
const again = (app: App) => { G.rows = null; void load(app); };
/** 다른 주소로 떠났다가 다시 들어오면 목록을 다시 불러온다(다른 화면에서 생기부를 올리거나 진단하면 기록이 늘어남 — 불러오는 동안은 앞 목록을 그대로 보임) */
let away = false;
addEventListener("hashchange", () => { if (parseRoute().parts.at(-1) !== "reclog") away = true; });
const RES_KO: Record<string, string> = { failed: "실패", done: "완료" };
const daysKo = (d: number) => (d === 365 ? "1년" : `${d}일`);

function cols(app: App, rows: LRow[]): Col<LRow>[] {
  const dash = html`<span class="note">-</span>`;
  return [
    { key: "at", label: "때", value: (r) => r.at, cell: (r) => html`<span class="nw">${ymdhm(r.at)}</span>` },
    { key: "n", label: "학생", left: true, value: (r) => r.name ?? "",
      cell: (r) => (r.student_id && r.name ? shownIn({ ...r, name: r.name }, { center: centersOf(app).find((c) => c.id === r.center_id)?.name ?? "" }) : dash) }, // 이름은 글(줄을 누르면 학생 화면 — 생기부 진단 · 합격 사례 목록과 같은 꼴, 총괄 msg_6534f48c2746 6)
    // 센터 · 반영 학기: 어느 센터 · 어느 학기 생기부의 기록인지(총괄 msg_6bcb07c4214f — 기록을 읽는 사람이 찾는 값만 더함)
    { key: "c", label: "센터", center: true, value: (r) => (r.center_id == null ? "" : centersOf(app).find((c) => c.id === r.center_id)?.name ?? ""), cell: (r) => centersOf(app).find((c) => c.id === r.center_id)?.name || dash },
    { key: "t", label: "반영 학기", value: (r) => r.stage ?? "", cell: (r) => (r.stage && r.stage in TERM_UP ? TERM_UP[r.stage as keyof typeof TERM_UP] : dash) },
    { key: "what", label: "무엇", value: (r) => r.label },
    { key: "res", label: "결과", value: (r) => RES_KO[r.status] ?? "진행 중",
      cell: (r) => (r.status === "failed" ? html`<span style="color:var(--bad)">실패</span>` : r.status === "done" ? "완료" : html`<span class="note">진행 중</span>`) },
    { key: "by", label: "누가", value: (r) => r.by_name, cell: (r) => r.by_name || dash },
    // 실패 까닭은 실패 줄이 있을 때만 칸을 둔다(대부분 비어 칸 사이가 벌어지지 않게) · 파일 이름은 긴 글이라 맨 끝 넓은 칸
    ...(rows.some((r) => r.error) ? [{ key: "err", label: "실패 까닭", left: true, wrap: true, value: (r: LRow) => r.error, cell: (r: LRow) => r.error || dash }] : []),
    { key: "file", label: "파일", left: true, value: (r) => r.file_name, cell: (r) => r.file_name || dash },
  ];
}

export function recLogMain(app: App): TemplateResult {
  if (!can(app, "admission", "editor")) return deniedMain({ kind: "perm", msg: "‘올리기·진단 기록’은 입시 입력 권한이 있는 분만 볼 수 있습니다.", go: { href: admHref(app.ws), label: "학생 목록으로 가기" } });
  if (G.ws !== app.ws) { Object.assign(G, { ws: app.ws, rows: null, err: "", loading: false, center: "" }); G.seq++; }
  if ((!G.rows || away) && !G.err && !G.loading) void load(app);
  const q = G.q.trim();
  const rows = (G.rows ?? []).filter((r) => !q || (r.name ?? "").includes(q) || namedAs(q, r));
  // 센터(제목 옆): 여럿 보면 '전체'와 센터를 골라 서버가 거름, 하나면 이름만 — 생기부 진단 목록과 같은 부품
  const cens = myCenters(app, "admission");
  const center = cens.length > 1
    ? centerPick({ name: "", value: G.center, options: [["", cens.length === centersOf(app).length ? "전체 센터" : "내 담당 센터 전체"], ...cens.map((c): [string, string] => [String(c.id), c.name])],
      onPick: (v) => { G.center = v; again(app); } })
    : centerPick({ name: cens[0]?.name ?? "" });
  const sum = [cens.find((c) => String(c.id) === G.center)?.name ?? "", daysKo(G.days), G.failed ? "실패만" : "", q ? `검색: ${q}` : ""].filter(Boolean).join(" · ");
  const cond = condBar(app, { summary: sum, center, first: cf(html`<select class="sel" aria-label="기간" @change=${(e: Event) => { G.days = Number((e.target as HTMLSelectElement).value); again(app); }}>
      ${DAYS.map((d) => html`<option value=${d} .selected=${live(G.days === d)}>${daysKo(d)}</option>`)}</select>`, "기간"), body: html`
    ${cf(html`<label class="chk"><input type="checkbox" .checked=${live(G.failed)} @change=${(e: Event) => { G.failed = (e.target as HTMLInputElement).checked; again(app); }}> 실패만</label>`)}
    ${cf(html`<input class="sel" type="search" aria-label="학생 이름 검색" placeholder="학생 이름 검색" .value=${live(G.q)} @input=${(e: Event) => { G.q = (e.target as HTMLInputElement).value; app.redraw(); }}>`)}` });
  const body = G.err ? failHere(G.err, () => { G.err = ""; void load(app); }) : !G.rows ? html`<div class="loading" role="status">불러오는 중…</div>` : html`
    <div class="card">${table(rows, cols(app, rows), G.tbl, { redraw: app.redraw, onRow: (r) => { if (r.student_id) location.hash = admHref(app.ws, r.student_id); }, label: "올리기·진단 기록", narrow: ["n", "what", "res"], empty: G.failed ? "이 기간에 실패한 기록이 없습니다." : "이 기간의 기록이 없습니다." })}</div>`;
  if (G.rows) fillNarrow("올리기·진단 기록", 3);
  // 머리 옆 한 마디(총괄 msg_5dd1c7a93bf0 4): 300줄이 넘으면 '앞 300줄만'으로 바뀜
  const sub = html`<span class="hfacts">${G.more ? "최근 300줄만 — 기간을 줄이세요" : "최근 것부터"}</span>`;
  return html`${head({ title: "올리기·진단 기록", chips: sub, cond })}<div class="content">${body}</div>`;
}
