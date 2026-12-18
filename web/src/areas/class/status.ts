// 수업 › 평가 › 입력 현황(회차 × 반, 입력한 학생 수/수강생 수). 칸을 누르면 그 회차·반의 성적 입력으로 간다.
// 목록 표(table.t — 입력하는 표가 아니라 보고 옮겨 가는 표). 서버 weeklyStatus 가 주는 칸마다의 날짜·과목·담당 강사를 마우스를 올리면 보이고,
// 담당 강사 계정은 처음에 [내 칸만](서버의 mine — 첫 화면 '실전특강 성적 미입력' 카드와 같은 규칙)으로 본다. 보기 전환은 조건 줄(화면_기준 3-0).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { go, markQ, parseRoute, qChanged } from "../../shared/core/route";
import { EV } from "../../shared/core/class_words";
import { downloadXlsx, type Sheet } from "../../shared/core/xlsx";
import { errMsg, nw, toast } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { cf, head } from "../../shell/layout";
import { classes, classShort, dlabel, S, staffName, subjName, today } from "./state";
import { classCond } from "./cond";
import { weeklyDirty } from "./weekly";

interface Row { session_id: number; class_id: number; total: number; filled: number; on_date: string; start_t: string; week_label: string; subject_id: number | null; staff_id: string | null }
/** only = 내 칸만 보기(null = 아직 안 고름 → 서버가 준 처음 보기 mine 을 따름) */
// err = 읽기 실패(빈 목록 '미입력 0·수강생 없음'으로 보이지 않게 그 자리에 까닭 + [다시 시도], #161)
const T = { term: 0, dirty: -1, rows: null as Row[] | null, mine: null as string | null, me: null as string | null, only: null as boolean | null, err: "" };

const Q_KEY = "class-status";

async function loadStatus(app: App): Promise<void> {
  if (T.term !== S.termId) T.only = null;
  // 학기를 빨리 바꾸면 늦게 온 앞 학기 응답은 버린다(받은 학기 번호 비교 — state.ts loadTerm 과 같은 방식)
  const t = S.termId;
  T.term = t; T.dirty = weeklyDirty.n; T.rows = null; T.err = "";
  try {
    const d = await api<{ rows: Row[]; mine?: string | null; me_staff?: string | null }>("weeklyStatus", { term_id: t });
    if (T.term !== t) return;
    T.rows = d.rows; T.mine = d.mine ?? null; T.me = d.me_staff ?? null;
  } catch (e) { if (T.term !== t) return; T.err = errMsg(e); }
  app.redraw();
}

/** 엑셀 백업(관리 권한만, 결정 4): 서버가 시트 자료를 주면 브라우저에서 .xlsx 로 만들어 내려받는다(연락처는 안 들어감). */
async function backup(app: App): Promise<void> {
  try {
    const d = await api<{ term: string; sheets: Sheet[] }>("weeklyBackup", { term_id: S.termId });
    const t = new Date(), p = (n: number) => String(n).padStart(2, "0");
    const name = `실전특강_${d.term.replace(/[\\/:*?"<>|]/g, " ").trim() || "학기"}_백업_${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}.xlsx`;
    downloadXlsx(name, d.sheets);
    toast(`${name} 을(를) 내려받습니다.`, "ok");
  } catch (e) { toast(errMsg(e), "bad"); }
  app.redraw();
}

export function statusMain(app: App): TemplateResult {
  if (T.term !== S.termId || T.dirty !== weeklyDirty.n) void loadStatus(app);
  // 홈에서 연 길(주소 ?only=1|0 — home/go.ts)은 이 창이 기억한 '내 칸만'보다 앞선다. 왼쪽 목록(조건 없음)으로 들어오면 기억 그대로(항목 117 누름 점검 #10)
  const q = parseRoute().q;
  if (qChanged(Q_KEY, q.only ? { only: q.only } : {}) && (q.only === "1" || q.only === "0")) T.only = q.only === "1";
  const now = today();
  const at = new Map((T.rows ?? []).map((r) => [`${r.session_id}:${r.class_id}`, r]));
  // 내 칸 = 이 계정과 이어진 강사가 맡은 칸. 맡은 칸이 하나도 없으면 [내 칸만]을 보이지 않는다
  const me = T.me, hasMine = !!me && (T.rows ?? []).some((r) => r.staff_id === me);
  const only = hasMine && (T.only ?? T.mine != null);
  const mineCell = (sid: number, cid: number) => at.get(`${sid}:${cid}`)?.staff_id === me;
  const ss = S.term!.sessions.filter((s) => s.kind === "class" && s.cells.length && (!only || s.cells.some((c) => mineCell(s.id, c.class_id))));
  const cls = classes().filter((c) => !only || ss.some((s) => mineCell(s.id, c.id)));
  let full = 0, part = 0, none = 0;
  for (const s of ss) if (s.on_date <= now) for (const c of s.cells) {
    if (only && !mineCell(s.id, c.class_id)) continue;
    const r = at.get(`${s.id}:${c.class_id}`);
    if (!r || !r.total) continue;
    if (r.filled >= r.total) full++; else if (r.filled) part++; else none++;
  }
  const setOnly = (v: boolean) => { T.only = v; markQ(Q_KEY, { only: v ? "1" : "0" }); app.redraw(); };
  const cond = classCond(app, hasMine ? { summary: only ? "내 칸만" : "모든 칸", body: cf(html`<div class="seg" role="group" aria-label="보기">
    <button class=${only ? "" : "on"} aria-pressed=${only ? "false" : "true"} @click=${() => setOnly(false)}>모든 칸</button>
    <button class=${only ? "on" : ""} aria-pressed=${only ? "true" : "false"} @click=${() => setOnly(true)}>내 칸만</button></div>`) } : undefined);
  return html`${head({ cond, title: "미입력 현황",
    chips: T.rows ? html`<span class="chip ok">완료 ${full}</span><span class="chip warn">일부 ${part}</span><span class="chip bad">미입력 ${none}</span>` : undefined,
    actions: html`${can(app, "scores_weekly", "admin") ? html`<button class="btn" @click=${() => void backup(app)}>엑셀로 내보내기</button>` : nothing}<button class="btn" @click=${() => void loadStatus(app)}>다시 불러오기</button>` })}
  <div class="content">${!T.rows ? (T.err ? failHere(T.err, () => void loadStatus(app)) : html`<div class="loading">불러오는 중…</div>`) : ss.length ? html`<div class="tbox"><table class="t st" aria-label="회차 × 반 입력 현황">
    <thead><tr><th>주차</th><th>날짜</th>${cls.map((c) => html`<th class="c" title=${c.name}>${classShort(c)}</th>`)}</tr></thead>
    <tbody>${ss.map((s) => html`<tr class=${s.on_date > now ? "past" : ""}>
      <td><b>${s.week_label}</b></td><td>${nw(dlabel(s.on_date))}${s.mock ? html` <span class="chip warn">${EV}</span>` : nothing}</td>
      ${cls.map((c) => {
        if (!s.cells.some((x) => x.class_id === c.id)) return html`<td class="c note">—</td>`;
        const r = at.get(`${s.id}:${c.id}`);
        if (only && r?.staff_id !== me) return html`<td class="c note" title="다른 선생님 칸">·</td>`;
        const tot = r?.total ?? 0, n = r?.filled ?? 0;
        const k = !tot ? "" : n >= tot ? "ok" : n ? "warn" : s.on_date <= now ? "bad" : "";
        // 마우스를 올리면: 날짜·시작·과목·담당 강사(서버가 준 칸 그대로)
        const tip = [`${dlabel(r?.on_date ?? s.on_date)} ${r?.start_t ?? s.start_t}`, c.name, subjName(r?.subject_id ?? null), staffName(r?.staff_id ?? null) || "담당 미정", "눌러서 입력"].filter(Boolean).join(" · ");
        return html`<td class="c"><button class="chip ${k}" aria-label=${`${s.week_label} ${c.name} ${tot ? `${n}/${tot}명 입력` : "수강생 없음"}`} title=${tip}
          @click=${() => go(app.ws, "class", String(S.termId), "input", String(s.id), String(c.id))}>${tot ? `${n}/${tot}` : "수강생 없음"}</button></td>`;
      })}</tr>`)}</tbody></table></div>
    <div class="note" style="margin-top:8px">숫자 = 입력한 학생 / 반 수강생. 지난 회차의 빈칸은 빨강, 일부만 넣은 칸은 주황입니다. 칸을 누르면 그 입력표로 가고, 마우스를 올리면 과목·담당 선생님이 보입니다.${hasMine ? " 조건 줄에서 ‘내 칸만’으로 내가 맡은 칸만 볼 수 있습니다." : ""}</div>`
    : html`<div class="card"><div class="empty">${only ? "이 학기에 내가 맡은 수업 칸이 없습니다. 조건 줄에서 ‘모든 칸’을 고르면 전체를 봅니다." : "수업 회차가 없습니다. 시간표 › 날짜별 회차에서 회차를 먼저 만드세요."}</div></div>`}</div>`;
}
