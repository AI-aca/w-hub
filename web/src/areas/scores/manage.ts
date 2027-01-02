// 모의고사 › 시험 목록·가져오기(원본 L1858~L1961): 시험 목록(열기·내보내기·삭제) + 엑셀 가져오기(관리 전용, 서버도 막음 D-05).
// 가져오기: 기존 구글 시트 '성적입력 툴' 엑셀(.xlsx, 여러 개)을 읽어(tool.ts — 원본 parseTool 과 같은 결과) 서버 미리보기(mockImportCheck)를 받고,
//   [가져오기 실행]은 오류 없는 줄만 하나씩 mockImport 로 넣는다. 한 파일 = 전부 넣거나 전부 안 넣기. 칸 수 한도 없음 · 만점을 넘는 점수는 만점으로 맞춰 넣고 알린다(원본과 같음, 원장님 12-28).
// 내보내기: 시험 한 장을 같은 양식 엑셀로(다시 가져오면 같은 시험). 원본에는 없던 기능.
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError } from "../../shared/core/api";
import { sendKeys } from "../../shared/core/resend";
import { downloadXlsx } from "../../shared/core/xlsx";
import { readXlsx } from "../../shared/core/xlsx_read";
import { ask, busyFlag, dt, dtcell, errMsg, personName, toast } from "../../shared/ui/ui";
import { filePick } from "../../shared/ui/file_pick";
import { qtip } from "../../shared/ui/qtip";
import { refused } from "../../shared/ui/save_state";
import { quietly, unbound } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { calcOf, DEL_MOVED, type ExamRow, listSync, loadList, longWork, M, nameIn, savedFirst, scoredNow, type Sheet, visible } from "./state";
import { normCenter, type OddCell, readTool, type ToolExam, toolSheets } from "./tool";
import { mockHref } from "./cond";
import { outReady } from "./out_ready";
import { yearText } from "./year_text";
import "./report.css";

interface Check {
  ok: boolean; exists?: boolean; exam_id?: number | null; ver?: number; revs?: { math: number; sci: number }; rows?: number; reg?: number; keep?: number;
  new_takers?: number; untouched?: number; blank_kept?: number; cells?: number; changes?: number; errors: string[]; notes: string[];
  centers?: { text: string; name: string; kind: string; n: number }[];
  /** 0.1 단위로 맞추면서 값이 달라진 점수(틀108) */
  rounded?: { name: string; center: string; subj: "math" | "sci"; no: string; raw: number; v: number }[];
  /** 문항 만점을 넘어 만점으로 맞춘 점수 */
  capped?: { name: string; center: string; subj: "math" | "sci"; no: string; raw: number; max: number }[];
  /** 이 파일이 이미 들어가 있음(답만 잃음) */ done?: { changed: number };
  /** 답을 잃은 앞 파일이 들어가 있음 — 바꿀지 그대로 둘지 고른다(틀191). touched = 그 뒤 그 시험이 바뀌어 바꿀 수 없음 */
  sent?: { school_year: number; round: number; file: string; new_exam: boolean; changed: number; touched: boolean };
}
type How = "swap" | "keep";
interface Pend { /** 답을 잃은 뒤에 고른 파일 */ after?: boolean; how?: How; file: string; p?: ToolExam; /** 숫자로 읽지 못했거나 빈칸으로 본 글(tool.ts readTool) */ odd?: OddCell[]; err?: string; subj: "both" | "math" | "sci"; center: string; check?: Check; checking?: boolean; /** 미리 보기를 부른 번호 */ asked?: number; done?: string; /** 넣은 뒤 알릴 글(환산 만점 · 영역이 빈 문항) */ about?: string[] }
/** 답을 받지 못한 가져오기(들어갔는지 모름) — 그 뒤에 고른 파일을 넣을 때 함께 보내 서버가 찾아 본다. keys = 보낸 차례(바꾸기로 다시 보낸 것은 이어 붙음) */
interface Lost { year: number; round: number; keys: string[] }
const P = { list: [] as Pend[], running: false, lost: [] as Lost[] };
const KEYS = sendKeys();
/** 이 파일이 고친 것일 수 있는 앞 가져오기: 같은 학년도 · 차수, 없으면 마지막 것 */
const lostOf = (x: Pend): Lost | undefined => (x.after ? P.lost.find((l) => l.year === x.p!.year && l.round === x.p!.round) ?? P.lost.at(-1) : undefined);
/** 열쇠를 붙인 몸통(미리 보기 · 실행이 같음) */
function sendBody(x: Pend): Record<string, unknown> {
  const p = payload(x), key = KEYS.of(p), was = (lostOf(x)?.keys ?? []).filter((k) => k !== key).slice(-20);
  return { ...p, client_key: key, ...(was.length ? { was_keys: was, sent_how: x.how } : {}) };
}

/** 나눠 넣기의 센터 [맞춰 볼 글자(normCenter — 서버와 같은 규칙), 파일에 적힌 이름 그대로]. 표기만 다른 것(띄어쓰기 · 끝의 '센터')은 처음 나온 이름 하나로 */
function centersOf(p: ToolExam): [string, string][] {
  const m = new Map<string, string>();
  for (const s of p.students) { const c = normCenter(s.center); if (!m.has(c)) m.set(c, s.center.trim()); }
  return [...m].sort((a, b) => a[1].localeCompare(b[1], "ko"));
}
/** 서버로 보낼 몸통: 고른 센터 줄만, 고르지 않은 과목 점수는 빈 배열(서버가 문항 수만큼 빈칸으로 본다) */
function payload(x: Pend): Record<string, unknown> {
  const p = x.p!;
  const rows = p.students.filter((s) => !x.center || normCenter(s.center) === x.center)
    .map((s) => ({ name: s.name, center: s.center, ...(s.sid ? { sid: s.sid } : {}), m: x.subj === "sci" ? [] : s.m, s: x.subj === "math" ? [] : s.s }));
  return { file: x.file, school_year: p.year, round: p.round, title: p.config.title, items: { math: p.config.math.items, sci: p.config.sci.items },
    areas: { math: p.config.math.areas, sci: p.config.sci.areas }, cutoffs: p.config.cutoffs, rows, subj: x.subj, center: x.center };
}
/** 고른 과목 · 센터에 드는 '빈칸이 된 글'. 이미 있는 시험은 커트라인을 넣지 않으므로 뺀다 */
const oddOf = (x: Pend, kinds: OddCell["kind"][]): OddCell[] => (x.odd ?? []).filter((o) => kinds.includes(o.kind) && (x.subj === "both" || !o.subj || o.subj === x.subj)
  && (!x.center || (!o.name && !o.center) || normCenter(o.center) === x.center) && !(x.check?.exists && o.what.startsWith("커트라인")));
const lost = (x: Pend) => oddOf(x, ["bad", "noname"]);
const oddText = (o: OddCell): string => o.kind === "noname" ? `${o.row}줄 이름 없음 · ${o.what}(${o.text})`
  : `${o.row}줄 ${o.name ? `${o.name}${o.center ? `(${o.center})` : ""} ` : ""}${o.subj === "sci" ? "과학" : "수학"} ${o.what} ‘${o.text}’`;
/** 읽지 못한 칸 n칸 · 이름이 없어 빠지는 줄 n줄 */
const lostSum = (a: OddCell[]): string => { const no = a.filter((o) => o.kind === "noname").length, bad = a.length - no;
  return [bad ? `읽지 못한 ${bad}칸은 빈칸으로 들어갑니다` : "", no ? `이름이 없는 ${no}줄은 넣지 않습니다` : ""].filter(Boolean).join(" · "); };
/** 답을 못 받은 [가져오기 실행]이 보낸 그대로(열쇠 → 몸통) */
const SENT = new Map<string, Record<string, unknown>>();
/** 들어간 것을 확인한 뒤: 보낸 그대로 한 번 더 보내 답을 받는다(같은 열쇠라 서버는 아무것도 새로 넣지 않고 앞 결과만 답한다). 답을 받으면 화면 위 '저장됐는지 알 수 없습니다' 줄이 내려간다 — 또 못 받으면 그 줄은 그대로 */
function hearAgain(key: string): void {
  const b = SENT.get(key);
  if (!b) return;
  SENT.delete(key);
  void unbound(() => api("mockImport", b)).catch(() => {});
}
/** 들어가지 않은 것을 확인한 뒤: 서버에 그 열쇠를 닫는다(보낸 것이 뒤늦게 도착해도 넣지 않게). 닫았으면 보낸 그대로 한 번 더 물어 붉은 줄을 내리고, 열쇠는 버린다(다시 실행은 새 열쇠).
 *  돌려주는 값 = 닫는 사이 들어간 것이 확인되면 그 수. 닫지 못하면 전처럼 열쇠와 붉은 줄이 남는다 */
async function shut(x: Pend): Promise<{ changed: number } | false> {
  const key = KEYS.of(payload(x));
  try {
    const r = await quietly(() => api<{ closed?: boolean; changed?: number }>("mockImport", { client_key: key, close: true }));
    if (r.closed === false) return { changed: r.changed ?? 0 };
    if (!r.closed) return false; // 닫기를 모르는 옛 서버
  } catch { return false; }
  hearAgain(key);
  P.lost = P.lost.map((l) => ({ ...l, keys: l.keys.filter((k) => k !== key) })).filter((l) => l.keys.length);
  KEYS.done(payload(x));
  return false;
}
const lateText = (n: number) => `넣음: 바뀐 칸 ${n}개(답이 끊겨 다시 확인함)`;
async function check(app: App, x: Pend): Promise<void> {
  if (!x.p) return;
  const me = x.asked = (x.asked ?? 0) + 1; // 과목 · 센터를 잇달아 바꾸면 앞에 고른 것의 답이 늦게 와 지금 고른 것의 미리 보기를 덮지 않게
  x.checking = true; app.redraw();
  let c: Check;
  try { c = await api<Check>("mockImportCheck", sendBody(x)); } catch (e) { c = { ok: false, errors: [errMsg(e)], notes: [] }; }
  if (me !== x.asked) return;
  x.check = c;
  if (x.check.done) { x.done = lateText(x.check.done.changed); hearAgain(KEYS.of(payload(x))); KEYS.done(payload(x)); } // 답을 못 받아 모르던 것이 들어가 있음
  x.checking = false; app.redraw();
}
async function addFiles(app: App, files: File[]): Promise<void> {
  for (const f of [...files]) {
    let x: Pend;
    try {
      const { exam: p, odd } = readTool(await readXlsx(new Uint8Array(await f.arrayBuffer()), (n) => n.includes("성적입력") || n.includes("성적표 출력")), f.name);
      x = { file: f.name, p, odd, subj: "both", center: "", after: P.lost.length > 0 };
      P.list = P.list.filter((y) => !(y.p && y.p.year === p.year && y.p.round === p.round)); // 같은 학년도·차수는 나중 파일로(원본과 같음)
    } catch (e) { x = { file: f.name, err: errMsg(e), subj: "both", center: "" }; }
    P.list.push(x);
    P.list.sort((a, b) => (a.p?.year ?? 0) - (b.p?.year ?? 0) || (a.p?.round ?? 0) - (b.p?.round ?? 0));
    app.redraw();
    if (x.p) await check(app, x);
  }
}
/** 답을 못 받은 가져오기가 들어갔는가: 보낸 열쇠로 서버에 묻는다. null = 모름(또 답을 못 받음) */
async function landed(x: Pend): Promise<{ changed: number } | false | null> {
  try { return (await api<Check>("mockImportCheck", sendBody(x))).done ?? false; } catch { return null; }
}
/** 답을 잃은 가져오기를 적어 둔다: 앞 것을 이 파일로 바꾸던 것이면 앞 열쇠에 이어 붙이고, 아니면 따로 */
function noteLost(x: Pend): void {
  const key = KEYS.of(payload(x)), old = x.how === "keep" ? undefined : lostOf(x);
  if (P.lost.some((l) => l.keys.includes(key))) return;
  P.lost = [...P.lost.filter((l) => l !== old), { year: x.p!.year, round: x.p!.round, keys: [...(old?.keys ?? []), key] }];
}
/** 앞서 올린 것을 어떻게 할지 고름. 한 앞 것은 한 파일만 대신할 수 있고, 바꾸기를 고르면 목록에 남은 앞 파일은 뺀다(함께 또 넣지 않게) */
async function pick(app: App, x: Pend, how: How): Promise<void> {
  x.how = how;
  if (how === "swap") {
    const l = lostOf(x);
    for (const y of P.list) if (y !== x && y.how === "swap" && lostOf(y) === l) { y.how = undefined; void check(app, y); }
    P.list = P.list.filter((y) => y === x || y.done || y.after || !y.p || !l || !l.keys.includes(KEYS.of(payload(y))));
  }
  await check(app, x);
}
/** 답을 못 받고 멈춘 까닭(다시 확인한 대로만 말한다) */
const LOST = { none: "답을 받지 못해 다시 확인했더니 그 파일은 아직 들어간 것이 없습니다. 아래 미리 보기를 확인한 뒤 다시 실행하세요.",
  unsure: "답을 받지 못했고, 그 파일이 들어갔는지 확인하지 못했습니다. 연결된 뒤 이 화면을 새로 고쳐 시험 목록을 먼저 보세요." };
const ready = (x: Pend) => !!x.p && !!x.check?.ok && !x.check.errors.length && !x.done && !x.checking && !(x.check.sent && !x.how);

/** 답을 받아 끝난 가져오기: 열쇠를 버린다. 앞 것을 바꿨거나 같은 학년도 · 차수였거나 더 넣을 파일이 없으면 앞 것도 더 묻지 않는다(남은 파일이 그 앞 것을 고친 것일 수 있으므로 그 전에는 남긴다) */
function settled(x: Pend): void {
  const l = lostOf(x), key = KEYS.of(payload(x)), over = !!l && ((x.how === "swap" && !!x.check?.sent) || (l.year === x.p!.year && l.round === x.p!.round) || !P.list.some((y) => y !== x && y.after && !y.done));
  P.lost = P.lost.filter((y) => !(over && y === l) && !y.keys.includes(key));
  hearAgain(key); // 답을 잃었다가 다시 실행해 들어간 것: 두 번째 몸통은 앞 것과 달라(was_keys) 붉은 줄이 저절로 내려가지 않는다
  KEYS.done(payload(x));
}
async function run(app: App): Promise<void> {
  const ok = P.list.filter(ready);
  if (!ok.length || P.running) return;
  const over = ok.filter((x) => x.check!.exists), swap = ok.flatMap((x) => (x.how === "swap" && x.check!.sent ? [x.check!.sent] : []));
  const miss = ok.flatMap((x) => lost(x).map((o) => ({ file: x.file, o })));
  const skip = P.list.filter((x) => x.p && !ready(x) && !x.done).length;
  const over1 = ok.reduce((a, x) => a + (x.check!.capped?.length ?? 0), 0), rn = ok.reduce((a, x) => a + (x.check!.rounded?.length ?? 0), 0);
  const msg = `${ok.length}개 파일을 가져옵니다(파일마다 전부 넣거나 전부 안 넣습니다).${swap.map((s) => ` 앞서 올린 ${s.school_year}학년도 ${s.round}차 것은 ${s.new_exam ? "그 시험을 삭제하고" : "그때 바뀐 점수를 되돌리고"} 이 파일로 바꿉니다.`).join("")}${over.length ? ` 이미 있는 ${over.map((x) => `${x.p!.year}학년도 ${x.p!.round}차`).join(", ")}는 점수를 덮어씁니다(바뀐 칸은 [바뀐 내역]에 남아 되돌릴 수 있음).` : ""}${skip ? ` 오류가 있는 ${skip}개 파일은 넣지 않습니다.` : ""}${over1 ? ` 문항 만점을 넘는 점수 ${over1.toLocaleString()}개는 문항 만점으로 맞춰서 가져옵니다(미리 보기에서 펼쳐 볼 수 있음).` : ""}${rn ? ` ${roundSum(rn)}가 있습니다(미리 보기에서 펼쳐 볼 수 있음).` : ""}`;
  if (!(await ask("가져오기 실행", miss.length ? html`<p style="margin-top:0">${msg}</p><p><b>${lostSum(miss.map((m) => m.o))}</b>(이미 점수가 있는 칸은 그 점수 그대로). 점수로 넣으려면 [취소]한 뒤 엑셀을 고쳐 다시 고르세요.</p>
    <div class="note" style="max-height:200px;overflow:auto">${miss.map((m) => html`<div>${ok.length > 1 ? `${m.file} · ` : ""}${oddText(m.o)}</div>`)}</div>` : msg, miss.length ? "그래도 가져오기" : "가져오기"))) return;
  P.running = true; app.redraw();
  let n = 0, why = "";
  try {
    for (const x of ok) {
      const c = x.check!, b = { ...sendBody(x), expect: { exists: c.exists, exam_id: c.exam_id, ver: c.ver, revs: c.revs } };
      try {
        const r = await longWork(() => api<{ changed: number; exam_id: number; about?: string[] }>("mockImport", b)); // 넣는 사이 그 시험을 열어 보아도 내가 넣은 것을 다른 분 것으로 알리지 않게
        x.done = `넣음: 바뀐 칸 ${r.changed}개`; x.about = r.about;
      } catch (e) {
        if (refused(e)) throw e;
        noteLost(x); SENT.set(KEYS.of(payload(x)), b);
        let got = await landed(x); if (got === false) got = await shut(x); // 답만 끊겼을 수 있다 — 넣지 않았다고 말하기 전에 서버에서 다시 읽는다
        if (!got) { why = got === false ? LOST.none : LOST.unsure; throw e; }
        x.done = lateText(got.changed); hearAgain(KEYS.of(payload(x)));
        KEYS.done(payload(x)); n++; app.redraw();
        continue;
      }
      settled(x);
      n++;
      app.redraw();
    }
    toast(`${n}개 파일을 가져왔습니다.`, "ok");
  } catch (e) {
    // 하나도 못 넣었으면 '0개 파일까지 넣고'라고 말하지 않는다
    toast(why ? `${n ? `${n}개 파일까지 넣고 멈췄습니다. ` : ""}${why}` : `${n ? `${n}개 파일까지 넣고 멈췄습니다(그 파일은 아무것도 넣지 않음)` : "가져오지 못했습니다(아무것도 넣지 않음)"}: ${errMsg(e)}`, "bad");
  } finally {
    P.running = false;
    await loadList(app);
    for (const x of P.list) if (x.p && !x.done) await check(app, x);
  }
}

async function exportExam(e: ExamRow): Promise<void> {
  try {
    const s = await outReady("내보내기", () => api<Sheet>("mockGet", { id: e.id })); // 누를 때마다 새로: 앞서 연 시험의 받아 둔 자료는 5초 확인이 멈춰 옛 점수 · 옛 이름일 수 있다
    if (!s) return;
    const k = calcOf(s);
    const rows = s.takers.filter((t) => visible(t) && !(t.keep && !t.name)).map((t) => ({ name: nameIn(t), center: t.center, school: t.school, sid: t.student_id ?? "", m: t.m, s: t.s }));
    const it = (x: { no: string; area: string; max: number }) => ({ no: x.no, area: x.area, max: x.max });
    downloadXlsx(`${e.school_year}학년도 ${e.round}차 ${e.title}.xlsx`, toolSheets({ year: e.school_year, round: e.round, title: s.exam.title,
      items: { math: s.items.math.map(it), sci: s.items.sci.map(it) }, cutoffs: s.cutoffs.map((c) => ({ name: c.name, math: c.math, sci: c.sci })), rows, avg: k.itemAvg }));
  } catch (err) { toast(errMsg(err), "bad"); }
}

/** 시험 삭제: 목록에서 본 판(ver)과 확인 창에 적은 응시 수를 보내, 그사이 다른 분이 고쳤으면 서버가 지우지 않는다(409) → 목록을 새로 받아 보인다.
 *  확인 창 뒤 응답을 기다리는 동안 [삭제]를 다시 누르지 못하게(?disabled=${DEL.busy}, UX 3차 점검 1) */
const DEL = busyFlag();
async function del(app: App, e: ExamRow): Promise<void> {
  if (DEL.busy) return;
  const was = await savedFirst(e.id).catch(async (err) => { toast(errMsg(err), "bad"); if (refused(err)) await loadList(app); return null; }); // 이미 지워진 시험이면 목록을 새로
  if (!was || DEL.busy) return;
  listSync(); e = M.list?.find((x) => x.id === e.id) ?? e; // 방금 고친 것이 저장된 뒤의 판으로 묻는다(내가 고친 것을 다른 분이 고쳤다고 막지 않게)
  const seen = { ver: e.ver, takers: e.takers }; // 묻는 동안 줄이 새 값으로 바뀌어도(listSync) 확인 창이 말한 것을 보낸다
  if (!(await ask("시험 삭제", `${e.school_year}학년도 ${e.round}차 시험(응시 ${e.takers}명 · 넣은 점수 ${was.n.toLocaleString()}칸)을 삭제할까요? 모든 화면에서 사라지고 실전특강 연결도 풀립니다. 응시 줄·점수 기록은 남지만, 화면에서 되살리는 기능은 없습니다.`, "삭제"))) return;
  await DEL.run(() => app.redraw(), async () => {
    try {
      if ((await scoredNow(e.id)).sig !== was.sig) { toast(DEL_MOVED, "bad"); await loadList(app); return; } // 묻는 사이 다른 분이 점수를 넣음
      const ver = seen.ver ?? (await api<Sheet>("mockGet", { id: e.id })).exam.ver; // 판이 없는 목록(배포 전 서버)이면 전처럼
      await api("mockDelete", { id: e.id, ver, takers: seen.takers, scores: was.n });
      if (M.id === e.id) { M.id = 0; M.sheet = null; }
      await loadList(app); toast("삭제했습니다.", "ok");
    } catch (err) {
      toast(errMsg(err), "bad"); // 곧바로(목록을 새로 받기 전에) — 늦으면 맨 위 실패 띠가 같은 글을 또 알림
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) await loadList(app);
    }
  });
}

/** 답을 잃은 앞 파일이 들어가 있을 때: 바꿀지 그대로 둘지 고르기(고르기 전에는 [가져오기 실행]에 들지 않는다) */
function sentView(app: App, x: Pend): TemplateResult | typeof nothing {
  const s = x.check?.sent;
  if (!s) return nothing;
  const row = (how: How, off: boolean, text: string) => html`<label class="mk-how"><input type="radio" name=${`how-${P.list.indexOf(x)}`} .checked=${live(x.how === how)} ?disabled=${off || P.running} @change=${() => void pick(app, x, how)}> ${text}</label>`;
  return html`<div class="mk-sent" role="radiogroup" aria-label="앞서 올린 파일을 어떻게 할까요" data-testid="mock-sent"><b>앞서 올린 파일이 이미 들어가 있습니다</b>
    <div>${s.file} · ${s.school_year}학년도 ${s.round}차 · 바뀐 칸 ${s.changed}개(답이 끊겨 알리지 못했습니다)</div>
    ${row("swap", s.touched, s.new_exam ? "앞 것을 이 파일로 바꾸기(그 시험을 삭제하고 넣습니다)" : "앞 것을 이 파일로 바꾸기(그때 바뀐 점수를 되돌리고 넣습니다)")}
    ${s.touched ? html`<div class="note">들어간 뒤에 그 시험이 바뀌어 바꿀 수 없습니다. 시험 목록에서 확인해 주세요.</div>` : nothing}
    ${row("keep", false, "앞 것은 그대로 두고 이 파일도 넣기")}</div>`;
}
function statusOf(app: App, x: Pend): TemplateResult {
  if (x.err) return html`<div class="err">${x.err}</div>`;
  if (x.done) return html`<span class="chip ok">${x.done}</span>${(x.about ?? []).map((n) => html`<div class="ok2" data-testid="mock-about">${n}</div>`)}${roundView(x)}`;
  const c = x.check;
  if (x.checking || !c) return html`<span class="note">확인 중…</span>`;
  return html`${c.exists === undefined ? nothing : c.exists ? html`<span class="chip warn">덮어쓰기</span>` : html`<span class="chip ok">새로 추가</span>`}
    ${c.cells != null ? html`<div class="ok2">넣을 점수 ${c.cells.toLocaleString()}개 · 바뀌는 점수 ${c.changes}개 · 명부 학생 ${c.reg}명${c.keep ? ` · 보존용 기록 ${c.keep}줄` : ""}${c.new_takers ? ` · 새로 들어오는 학생 ${c.new_takers}명` : ""}${c.blank_kept ? ` · 빈칸이라 있던 점수 그대로 ${c.blank_kept}개` : ""}</div>` : nothing}
    ${sentView(app, x)}
    ${c.notes.map((n) => html`<div class="ok2">${yearText(n)}</div>`)}
    ${oddView(x)}
    ${capView(x)}
    ${roundView(x)}
    ${c.errors.length ? html`<span class="chip bad">가져올 수 없음</span>` : nothing}${c.errors.map((n) => html`<div class="err">${n}</div>`)}`;
}

/** 반올림한 점수: 수를 적고, 누르면 어느 학생 · 과목 · 문항인지(가져오기는 막지 않는다 — 말없이 바꾸지 않기) */
const roundSum = (n: number): string => `소수 둘째 자리 아래를 반올림한 점수 ${n.toLocaleString()}개`;
function roundView(x: Pend): TemplateResult | typeof nothing {
  const a = x.check?.rounded ?? [];
  return a.length ? html`<details class="ok2" data-testid="mock-rounded"><summary>${roundSum(a.length)}(점수는 소수 첫째 자리까지 저장합니다)</summary>
    ${a.map((r) => html`<div>${r.name}(${r.center}) ${r.subj === "sci" ? "과학" : "수학"} ${r.no}번 ${r.raw} → ${r.v}</div>`)}</details>` : nothing;
}

/** 만점으로 맞춘 점수: 수는 서버가 적은 글(notes)에 있고, 여기는 누르면 어느 학생 · 과목 · 문항인지 */
function capView(x: Pend): TemplateResult | typeof nothing {
  const a = x.check?.capped ?? [];
  return a.length ? html`<details class="ok2" data-testid="mock-capped"><summary>만점으로 맞춘 점수 ${a.length.toLocaleString()}개 보기</summary>
    ${a.map((r) => html`<div>${r.name}(${r.center}) ${r.subj === "sci" ? "과학" : "수학"} ${r.no}번 ${r.raw} → ${r.max}</div>`)}</details>` : nothing;
}

/** 빈칸이 된 글: 읽지 못한 칸 · 이름 없는 줄은 하나씩, 안 봄으로 적은 글은 수만 */
function oddView(x: Pend): TemplateResult {
  const a = lost(x), b = oddOf(x, ["blank"]);
  return html`${a.length ? html`<div class="err" data-testid="mock-odd">${lostSum(a)}. 점수로 넣으려면 엑셀을 고쳐 다시 고르세요.${a.slice(0, 5).map((o) => html`<div>${oddText(o)}</div>`)}
      ${a.length > 5 ? html`<details><summary>나머지 ${a.length - 5}개</summary>${a.slice(5).map((o) => html`<div>${oddText(o)}</div>`)}</details>` : nothing}</div>` : nothing}
    ${b.length ? html`<div class="ok2" data-testid="mock-absent">안 본 것으로 적은 글(${[...new Set(b.map((o) => o.text))].slice(0, 5).join(", ")}) ${b.length}칸은 빈칸으로 봅니다.</div>` : nothing}`;
}

export function manageMain(app: App): TemplateResult {
  const list = M.list ?? [];
  const ed = can(app, "scores_mock", "editor"), adm = can(app, "scores_mock", "admin");
  const ys = [...new Set(list.map((e) => e.school_year))].sort((a, b) => b - a);
  // 시행일: 요일은 뺀다(1280 에서 표가 카드 안에 들게). 빈 날은 '-' 가 아니라 비었다고 읽히게
  // 표 안 할 일은 한 모양(btn sm) — 삭제만 틀의 지우기 색(.bad). 화면 제목과 같은 카드 제목은 뺌(항목 117 총괄 판정 msg_d25bb3d6a1a7)
  return html`<div class="content">
    <div class="card" style="margin-bottom:14px"><div class="cb">
      ${list.length && !adm ? html`<p class="note" role="note" data-testid="who-makes" style="margin:0 0 8px">${ed ? "시험 삭제는 관리 권한이 있는 분이 합니다." : html`<b>보기 전용입니다.</b> 시험은 입력 권한이 있는 분이 만들고, 삭제는 관리 권한이 있는 분이 합니다.`}</p>` : nothing}
      ${list.length ? html`<div class="tbox"><table class="t"><thead><tr><th>학년도</th><th>차수</th><th>시험 이름</th><th>시행일</th><th>응시</th><th>고친 때</th><th>고친 사람</th><th>성적 입력</th>${ed ? html`<th>설정</th>` : nothing}<th>점수 엑셀</th>${adm ? html`<th>삭제</th>` : nothing}</tr></thead><tbody>
        ${ys.map((y) => list.filter((e) => e.school_year === y).sort((a, b) => a.round - b.round).map((e, i) => html`<tr>
          <td>${i === 0 ? html`<b>${y}</b>` : html`<span class="note">${y}</span>`}</td><td><b>${e.round}차</b></td><td>${e.title}</td><td>${e.date ? dt(e.date) : html`<span class="note nw">정하지 않음</span>`}</td><td class="num">${e.takers}명</td>
          <td class="note">${dtcell(e.updated_at)}</td><td class="note">${personName(e.updated_by, e.updated_by_name, app.me.user)}</td>
          <td class="act"><a class="btn sm" href=${mockHref(app, e.id, "input")} @click=${() => { M.year = e.school_year; }}>열기</a></td>
          ${ed ? html`<td class="act"><a class="btn sm" href=${mockHref(app, e.id, "settings")} aria-label=${`${e.school_year}학년도 ${e.round}차 설정`} @click=${() => { M.year = e.school_year; }}>설정</a></td>` : nothing}
          <td class="act"><button class="btn sm" title="문항 · 점수가 모두 든 엑셀을 받습니다(다시 가져오면 같은 시험)" @click=${() => exportExam(e)}>점수 엑셀 받기</button></td>
          ${adm ? html`<td class="act"><button class="btn sm bad" ?disabled=${DEL.busy} @click=${() => del(app, e)}>삭제</button></td>` : nothing}</tr>`))}
      </tbody></table></div>` : html`<div class="empty">아직 시험이 없습니다.${adm ? " 오른쪽 위 [+ 새 시험 만들기]로 만들거나, 아래 [엑셀 파일 고르기]로 점수를 넣어 둔 성적입력 엑셀을 가져오세요." : ed ? " 오른쪽 위 [+ 새 시험 만들기]로 만드세요." : " 시험은 입력 권한이 있는 분이 만듭니다."}</div>`}
      <p class="note" style="margin:var(--sp-2) 0 0">점수 엑셀 · 결과 엑셀 ${qtip("점수 엑셀 받기 = 그 시험의 문항과 점수를 엑셀로 받기(다시 가져오면 같은 시험). 계산 결과는 [종합성적]·[순위별 정리]의 [엑셀로 내보내기]로 받습니다. 보존용 기록은 '과거 자료 보기'를 켰을 때만 들어갑니다.")}</p>
    </div></div>
    ${adm ? html`<div class="card mk-imp"><div class="ch"><h3>엑셀 가져오기 <span class="note" style="font-weight:400">관리 전용</span></h3></div><div class="cb">
      <p class="note" style="margin:0">엑셀(.xlsx) 파일을 여러 개 고릅니다 ${qtip(html`성적을 넣어 둔 엑셀(.xlsx) 파일을 여러 개 한꺼번에 고르세요. 학년도·차수·문항·배점·학생 점수·커트라인을 읽습니다. 문항 만점을 넘는 점수는 만점으로 맞춰 넣고 어느 점수인지 보여 드립니다. 우리 센터 학생은 학생 명부의 학생(이름·센터)과 이어야 하고, 과거 자료용 센터 줄은 성적 보존용 기록으로 들어갑니다.`)}</p>
      <div style="margin:8px 0 12px">${filePick({ label: "엑셀 파일 고르기", name: "가져올 엑셀 파일", accept: ".xlsx", multiple: true,
        hint: "여러 개를 한꺼번에 고를 수 있습니다(.xlsx)", onFiles: (fs) => addFiles(app, fs) })}</div>
      ${P.list.length ? html`<div class="tbox"><table class="t"><thead><tr><th>파일</th><th>학년도</th><th>차수</th><th>수학</th><th>과학</th><th>학생</th><th>커트라인</th><th>넣을 과목</th><th>넣을 센터</th><th>미리 보기</th></tr></thead><tbody>
        ${P.list.map((x) => x.p ? html`<tr>
          <td class="l" style="max-width:200px;overflow:hidden;text-overflow:ellipsis" title=${x.file}>${x.file}</td><td>${x.p.year}</td><td>${x.p.round}차</td>
          <td>${x.p.config.math.items.length}문항</td><td>${x.p.config.sci.items.length}문항</td><td>${x.p.students.length}명</td><td>${x.p.config.cutoffs.length}줄</td>
          <td><select class="sel" style="width:auto" aria-label="넣을 과목" ?disabled=${!!x.done || P.running} @change=${(e: Event) => { x.subj = (e.target as HTMLSelectElement).value as Pend["subj"]; void check(app, x); }}>
              ${[["both", "수학 · 과학"], ["math", "수학만"], ["sci", "과학만"]].map(([v, l]) => html`<option value=${v} .selected=${live(x.subj === v)}>${l}</option>`)}</select></td>
          <td><select class="sel" style="width:auto" aria-label="넣을 센터" ?disabled=${!!x.done || P.running} @change=${(e: Event) => { x.center = (e.target as HTMLSelectElement).value; void check(app, x); }}>
              <option value="">전체 센터</option>${centersOf(x.p).map(([c, name]) => html`<option value=${c} .selected=${live(x.center === c)}>${name}</option>`)}</select></td>
          <td>${statusOf(app, x)}</td></tr>` : html`<tr><td>${x.file}</td><td colspan="9">${statusOf(app, x)}</td></tr>`)}
      </tbody></table></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px">
        <button class="btn" ?disabled=${P.running} @click=${() => { P.list = []; app.redraw(); }}>목록 비우기</button>
        <button class="btn pri" ?disabled=${P.running || !P.list.some(ready)} @click=${() => run(app)}>${P.running ? "가져오는 중…" : "가져오기 실행"}</button></div>` : nothing}
    </div></div>` : nothing}
  </div>`;
}
