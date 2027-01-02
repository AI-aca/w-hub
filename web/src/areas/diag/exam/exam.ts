// 온라인 진단 고정 PC 응시 화면(?diag=1, 설계 Dg8 3-3·4-3) — 입장 코드 → 본인 확인 → 시험 → 제출 → 잠금 화면 [다음 응시자].
//   이 파일이 상태·차례를 쥐고 entry·paper·done 이 그린다. 서버는 주입받은 DiagExamClient 로만 부른다(가짜 클라이언트로 화면 확인 가능).
//   부팅 연결 = boot.ts(main.ts boot 첫머리 diagModeInUrl → diagBoot), 실제 클라이언트 = client.ts.
//   선생님 로그인·위 띠·주소 이동을 쓰지 않는다. 입장 코드·이름은 주소·저장소에 남기지 않고(시작할 때까지 화면 메모리에만), 세션 열쇠만 sessionStorage 에(새로 고침 뒤 이어 보기).
//   시간: 서버가 준 남은 초로 끝 시각을 잡고 1초마다 다시 그림(공용 every). 0 이 되면 쓴 답으로 바로 제출(서버도 시간을 따로 지킴).
//   답 저장: 객관식은 고르자마자, 글 칸은 1초마다 모아서(바뀐 것이 있을 때만). 저장 실패는 위 띠에 알리고 다음 차례에 다시.
//   못 보낸 답은 이 탭 저장소(ANSWERS_KEY)에도 바로 적어 둔다 — 끊긴 동안 새로 고침해도 남고, 다시 열면 서버 답 위에 얹어 다시 보낸다. 다 보내면·제출·[다음 응시자]면 지운다.
//   시작 뒤 시험지를 못 받으면(연결 끊김) 세션을 지우지 않고 [다시 불러오기] 화면 — 같은 PC 에서만 이어 들어가고, 입장 칸은 없다(새 코드·다른 사람으로 못 들어감).
//   시험 중에는 창 닫기·새로 고침 때 브라우저가 한 번 묻는다(원본 handleBeforeUnload). 제출이 끝나면 묻지 않는다.
//   듣기 소리는 시험지를 받자마자 뒤에서 미리 받아 둔다(원본 preloadBundleAudios). [듣기]를 누르면 서버가 횟수를 센 뒤에 받아 둔 소리를 튼다.
//   그림도 시험지를 받자마자 뒤에서 모두 받아 둔다(pics.ts — 서버가 준 주소는 10분만 열림).
//   끊긴 채 시간이 끝나 서버가 받지 않은 답은 끝 화면이 문항 번호와 쓴 답을 그대로 보이고, 이 탭에도 남겨 둔다(LATE_KEY).
//   다시 보내도 될 수 없는 답(선생님이 응시를 막음 · 다른 PC 에서 이어 봄 · 이미 제출됨)이 오면 다시 보내기를 멈추고 까닭을 알린다(leave — 답은 파일로 건짐).
//   답만 잃은 누름: [시험 시작]은 같은 탭의 열쇠(START_KEY)로, [그만두기]는 같은 세션으로, [듣기]는 받은 횟수로 다시 보내면 서버가 앞의 것으로 이어 준다.
//   [제출]의 답만 잃고 답을 더 고친 뒤 다시 제출되면 서버는 앞 제출을 그대로 둔다 → 끝 화면이 그 뒤에 고친 답을 보이고 파일로 남기게 한다(missed — 틀245).
//   제출이 안 되면 확인 창에 [답 파일 내려받기](answers.ts — 원본 _downloadAnswerTxt).
import { html, render, type TemplateResult } from "lit-html";
import { errMsg, every } from "../../../shared/ui/ui";
import { getFile } from "../../../shared/core/api";
import { failHandled, heldSave, unbound } from "../../../shared/ui/net";
import { ANSWERS_KEY, type DiagExamClient, type ExamPaper, LATE_KEY, SESSION_KEY, START_KEY } from "./types";
import { entryInit, type EntryState, entryView } from "./entry";
import { isDone, type PaperState, paperView } from "./paper";
import { type DoneState, doneView } from "./done";
import { playScale } from "./sound";
import { ANSWER_MAX, downloadAnswers, overAnswers, sendAnswers, shownAnswer } from "./answers";
import { keepPics } from "./pics";
import { type Layout, loadLayout, pageOf, saveLayout } from "./layout";
import "./exam.css";

export interface DiagExamOpt {
  /** 세션 열쇠 저장소(기본 sessionStorage) */ storage?: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** 머리 글(로고가 없을 때). 기본 'W-HUB 온라인 진단' */ head?: string;
  /** 머리 로고 주소(있으면 글 대신 그림) */ logo?: () => string;
  /** [시험 시작]을 서버에 보내기 바로 전(이 PC 의 선생님 로그인 풀기 — boot.ts). 실패해도 시작은 한다 */ beforeStart?: () => Promise<void>;
}
export interface DiagExamHandle { reset: () => void; stop: () => void; redraw: () => void }
type Phase = { at: "entry"; s: EntryState } | { at: "loading" } | { at: "retry"; err: string; busy: boolean } | { at: "paper"; s: PaperState } | { at: "done"; s: DoneState };

export function mountDiagExam(root: HTMLElement, client: DiagExamClient, opt: DiagExamOpt = {}): DiagExamHandle {
  const store = opt.storage ?? sessionStorage;
  let ph: Phase = { at: "entry", s: entryInit() };
  let session = "", who = "", deadline = 0, stopTimer: (() => void) | null = null;
  let dirty = false, saving = false;
  /** 한도를 넘겨 앞부분만 제출된 답이 있을 때: 쓴 글 전체 내려받기([다음 응시자]를 누르기 전까지) */
  let full: (() => void) | null = null;
  /** 서버가 받았는지 모르는 [제출]에 실어 보낸 답들. 그 뒤 답 저장이 되면 제출되지 않은 것이므로 비운다 */
  let sent: Record<string, string>[] = [];
  /** 앞서 제출된 시험에 다시 보낸 답 가운데 앞 [제출]과 다른 것(없으면 null). 앞에 보낸 것을 모르면 쓴 답을 모두 보인다 */
  function missed(p: ExamPaper, now: Record<string, string>): { ids: Set<string>; sure: boolean } | null {
    const diff = (b: Record<string, string>, id: string) => (b[id] ?? "") !== (now[id] ?? "");
    const ids = p.questions.map((q) => q.id).filter((id) => (sent.length ? sent.some((b) => diff(b, id)) : !!now[id]));
    return ids.length ? { ids: new Set(ids), sure: sent.length > 0 && ids.every((id) => sent.every((b) => diff(b, id))) } : null;
  }
  const overText = (o: { no: number | string; n: number }[]) => o.map((x) => `${x.no}번 답은 ${ANSWER_MAX.toLocaleString()}자까지입니다(지금 ${x.n.toLocaleString()}자).`).join(" ");
  /** 미리 받은 듣기 소리(묶음 id → 이 화면 안 주소). 세션이 바뀌면 비운다 */
  const sounds = new Map<string, string>();
  let dropPics = () => {};
  const dropSounds = () => { for (const u of sounds.values()) URL.revokeObjectURL(u); sounds.clear(); dropPics(); };
  /** 쪽을 옮기면 듣던 소리가 끊김 */
  const CUT = "듣기가 나오는 중입니다. 옮기면 소리가 끊기고, 쓴 듣기 횟수는 돌아오지 않습니다.";
  const NO_PIC = "그림을 불러오지 못했습니다. 손을 들어 선생님께 알려 주세요.";
  function preload(p: ExamPaper, forSession: string): void {
    for (const [bid, url] of Object.entries(p.audio_urls ?? {})) {
      if (sounds.has(bid)) continue;
      void getFile(url).then((b) => {
        if (b && session === forSession && !sounds.has(bid)) sounds.set(bid, URL.createObjectURL(b));
      }).catch(() => undefined); // 못 받으면 [듣기] 때 서버 주소로 튼다
    }
  }
  /** 이 탭의 열쇠(START_KEY). 저장소를 못 쓰면 화면을 연 동안만 */
  let tab = "";
  function tabKey(): string {
    try { tab ||= store.getItem(START_KEY) ?? ""; } catch { /* 무시 */ }
    if (!tab) {
      tab = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
      try { store.setItem(START_KEY, tab); } catch { /* 무시 */ }
    }
    return tab;
  }
  const codeOf = (e: unknown) => (e as { code?: unknown }).code;
  /** 서버가 받았는지 모르는 실패(끊김 · 시간 넘김 · 서버 오류) */
  const lost = (e: unknown) => { const st = (e as { status?: unknown }).status; return typeof st !== "number" || st === 0 || st >= 500; };
  const gone = (e: unknown) => codeOf(e) === "session_closed" || codeOf(e) === "submitted";
  /** 다시 보내도 될 수 없는 답이면 true — 다시 보내기를 멈추고 까닭을 알린다. 앞서 [그만두기]의 답을 잃었던 것이면 그만두기를 마저 끝낸다 */
  function leave(s: PaperState, e: unknown): boolean {
    if (!gone(e)) return false;
    if (paperS() !== s || s.closed || s.quitting) return true;
    if (s.quitTried && codeOf(e) !== "submitted") { s.quitTried = false; void quitNow(s, "그만둔 시험입니다. 다시 보려면 선생님께 이어하기 코드를 받으세요."); return true; }
    stopTimer?.(); stopTimer = null; dirty = false;
    Object.assign(s, { closed: codeOf(e) === "submitted" ? "submitted" : "closed", confirm: false, quit: false, ask: null, submitting: false, audio: null, saveNote: "", err: "" });
    draw();
    return true;
  }
  /** 시험 중 · 받지 않은 답을 보이는 동안 창 닫기 경고 */
  const warn = (e: BeforeUnloadEvent) => { if (ph.at === "paper" && !ph.s.submitting || ph.at === "done" && (ph.s.late?.length || ph.s.kept)) { e.preventDefault(); e.returnValue = ""; } };
  globalThis.addEventListener?.("beforeunload", warn);

  const draw = () => render(frame(), root);
  const head = () => { const u = opt.logo?.() ?? ""; return u ? html`<img class="dx-logo" src=${u} alt=${opt.head ?? "W-HUB 온라인 진단"}>` : html`<b>${opt.head ?? "W-HUB 온라인 진단"}</b>`; };
  const frame = (): TemplateResult => html`<div class="dx-wrap"><header class="dx-top">${head()}</header>
    <main class="dx-main">${ph.at === "entry" ? entryView(ph.s, entryOn) : ph.at === "paper" ? paperView(ph.s, paperOn)
      : ph.at === "done" ? doneView(ph.s, { next: reset, download: () => full?.() }) : ph.at === "retry" ? retryView(ph.err, ph.busy) : html`<p class="dx-card note" role="status">불러오는 중…</p>`}</main></div>`;
  const paperS = (): PaperState | null => (ph.at === "paper" ? ph.s : null);
  /** 시험지를 못 받았을 때: 세션은 그대로 두고 같은 세션으로 다시 받기만 한다 */
  const retryView = (err: string, busy: boolean): TemplateResult => html`<section class="dx-card" aria-label="시험지 다시 불러오기">
    <h1 class="dx-h">시험지를 불러오지 못했습니다</h1>
    <p class="dx-warn" role="alert">${err}</p>
    <p class="note">시험은 이 PC 에 이어져 있습니다. 인터넷 연결을 확인하고 [다시 불러오기]를 누르세요. 저장한 답은 그대로 있고, 시험 시간은 계속 흐릅니다.</p>
    <div class="dx-btns"><button class="btn pri" ?disabled=${busy} @click=${() => void again()}>${busy ? "불러오는 중…" : "다시 불러오기"}</button></div>
  </section>`;
  /** 못 보낸 답 적어 두기 · 지우기 · 읽기(이 세션 것만) */
  const keepLocal = (answers: Record<string, string>) => { try { store.setItem(ANSWERS_KEY, JSON.stringify({ session, answers })); } catch { /* 저장소가 가득 참 등 — 화면 메모리에는 남음 */ } };
  const dropLocal = () => { try { store.removeItem(ANSWERS_KEY); } catch { /* 무시 */ } };
  const keepLate = (name: string, title: string, answers: Record<string, string>) => {
    try {
      const was: unknown = JSON.parse(store.getItem(LATE_KEY) ?? "[]");
      store.setItem(LATE_KEY, JSON.stringify([...(Array.isArray(was) ? was : []), { name, title, answers }]));
    } catch { /* 저장소가 가득 참 등 — 끝 화면에는 보임 */ }
  };
  function readLocal(): Record<string, string> | null {
    try {
      const v = JSON.parse(store.getItem(ANSWERS_KEY) ?? "null") as { session?: unknown; answers?: unknown } | null;
      if (!v || v.session !== session || !v.answers || typeof v.answers !== "object") return null;
      return Object.fromEntries(Object.entries(v.answers as Record<string, unknown>).filter(([, a]) => typeof a === "string")) as Record<string, string>;
    } catch { return null; }
  }

  function toEntry(err = ""): void {
    stopTimer?.(); stopTimer = null; session = ""; who = ""; dirty = false; full = null; sent = [];
    store.removeItem(SESSION_KEY); dropLocal(); dropSounds();
    ph = { at: "entry", s: { ...entryInit(), err } };
    draw();
  }
  /** [다음 응시자]: 이 PC 의 세션을 비우고 입장 코드 화면으로 */
  function reset(): void { dropTab(); toEntry(); }
  /** 이 탭의 열쇠도 비움: 이 PC 에서 그 응시가 끝났을 때([다음 응시자] · [그만두기]) */
  function dropTab(): void { tab = ""; try { store.removeItem(START_KEY); } catch { /* 무시 */ } }

  const entryOn = {
    input: (v: string) => { if (ph.at === "entry") { ph.s.code = v.toUpperCase(); draw(); } },
    name: (v: string) => { if (ph.at === "entry") { ph.s.name = v; draw(); } },
    back: () => toEntry(),
    sound: () => {
      if (ph.at !== "entry" || ph.s.sound === "playing") return;
      const s = ph.s;
      s.sound = "playing"; s.soundErr = ""; draw();
      playScale((err) => { s.sound = err ? "" : "played"; s.soundErr = err ?? ""; draw(); });
    },
    heard: (v: boolean) => { if (ph.at === "entry") { ph.s.heard = v; draw(); } },
    enter: async () => {
      if (ph.at !== "entry") return;
      const s = ph.s;
      s.busy = true; s.err = ""; draw();
      try {
        const r = await client.enter(s.code.trim(), s.name.trim(), tabKey());
        s.last = r;
        if (r.ok) { s.examinee = r.examinee; s.step = "confirm"; s.last = null; }
      } catch (e) { s.err = errMsg(e); } finally { s.busy = false; draw(); }
    },
    start: async () => {
      if (ph.at !== "entry" || !ph.s.examinee) return;
      const s = ph.s;
      s.busy = true; s.err = ""; draw();
      try {
        await opt.beforeStart?.().catch(() => undefined);
        const r = await client.start(s.code.trim(), s.name.trim(), tabKey());
        if (!r.ok) { Object.assign(s, { step: "code", last: r, examinee: null, busy: false }); draw(); return; }
        session = r.session; who = r.examinee.name; s.code = ""; s.name = "";
        store.setItem(SESSION_KEY, session);
      } catch (e) { s.err = `${errMsg(e)}${lost(e) ? " 연결되면 바로 다시 누르세요. 이미 시작됐으면 그 시험이 이어서 열립니다." : ""}`; s.busy = false; draw(); return; }
      await openOrRetry();
    },
  };

  /** 시험지 불러오기. 세션이 끝났으면(제출·폐기·기한) 입장 화면, 그 밖(연결 끊김 등)은 세션을 두고 [다시 불러오기] */
  async function openOrRetry(): Promise<void> {
    try { await open(); } catch (e) {
      if (gone(e)) { toEntry(`이어서 열지 못했습니다: ${errMsg(e)}`); return; }
      ph = { at: "retry", err: errMsg(e), busy: false }; draw();
    }
  }
  async function again(): Promise<void> {
    if (ph.at !== "retry" || ph.busy) return;
    ph.busy = true; draw();
    await openOrRetry();
  }
  /** 시험지 불러오기 → 시험 화면 + 시간 세기 */
  async function open(): Promise<void> {
    const p: ExamPaper = await client.load(session);
    const mine = readLocal(), ids = new Set(p.questions.map((q) => q.id));
    const local = mine ? Object.fromEntries(Object.entries(mine).filter(([k, v]) => ids.has(k) && v !== (p.answers[k] ?? ""))) : {};
    if (!Object.keys(local).length) dropLocal();
    const limited = p.remaining_sec != null;
    deadline = Date.now() + Math.max(0, p.remaining_sec ?? 0) * 1000;
    if (!who) who = p.name;
    ph = { at: "paper", s: { paper: p, idx: 0, answers: { ...p.answers, ...local }, remaining: p.remaining_sec ?? 0, limited, ask: null, audio: null, audioBusy: false, confirm: false, submitting: false, saveNote: "", err: "",
      layout: loadLayout(), failed: 0, quit: false, quitting: false, quitTried: false, closed: "" } };
    preload(p, session);
    dropPics();
    dropPics = keepPics(p, () => paperS()?.paper === p, () => { const s = paperS(); if (s?.err === NO_PIC) s.err = ""; draw(); });
    dirty = Object.keys(local).length > 0; // 끊긴 동안 쓴 답은 다음 차례에 서버로
    stopTimer?.();
    stopTimer = every(1000, tick);
    draw();
  }
  function tick(): boolean {
    const s = paperS();
    if (!s) return false;
    if (s.limited) s.remaining = Math.max(0, Math.round((deadline - Date.now()) / 1000));
    // 시간 끝: 쓴 답으로 제출. 실패하면(연결 끊김) 다음 차례에 다시 — 시계를 멈추지 않는다
    if (s.limited && s.remaining <= 0) { if (!s.submitting) void submit(true); draw(); return true; }
    if (dirty && !saving && !(s.quit && s.quitTried)) void flush();
    draw();
    return true;
  }
  async function flush(): Promise<void> {
    const s = paperS();
    if (!s || saving || !dirty) return;
    saving = true; dirty = false;
    const over = overAnswers(s.paper, s.answers); // 넘긴 답이 있으면 이 PC 에 적어 둔 전체 글을 지우지 않는다
    try {
      // 못 보낸 답은 이 화면에 있고 저절로 다시 보낸다(saveNote 로 알림). 보기를 누르며 나간 저장의 답을 잃으면 '저장됐는지 알 수 없습니다 · [다시 불러오기]' 붉은 줄이 떴는데, 그 뒤 다른 답까지 담아 저장돼도 줄이 남았다
      await heldSave(() => client.save(session, sendAnswers(s.answers))); sent = [];
      s.saveNote = over.length ? `${overText(over)} 지금은 앞 ${ANSWER_MAX.toLocaleString()}자까지만 저장되어 있습니다.` : "";
      if (!dirty && !over.length) dropLocal();
    } catch (e) {
      // 늦게 온 거절이 지금 시험의 것이 아니면 여기서 끝낸다 — 그사이 제출하고 [다음 응시자]가 시작했으면 그 학생의 시험을 끝내거나 위 붉은 띠로 [제출]을 누르라 하지 않게,
      //   내 [제출]의 답을 기다리는 중이면 '이미 제출된 시험 · 이어 쓸 수 없습니다'라고 하지 않게(그 답이 스스로 알린다)
      if (paperS() !== s || (s.submitting && gone(e))) { failHandled("diagSave"); return; }
      dirty = true;
      if (leave(s, e)) return;
      if (s.limited && codeOf(e) === "time_over") { deadline = Date.now(); return; } // 서버 시각으로는 끝났다 — 다음 차례에 쓴 답으로 제출(이 PC 시계가 느린 때)
      s.saveNote = `답을 저장하지 못했습니다(${errMsg(e)}). 연결을 확인해 주세요 — 답은 이 화면에 남아 있고 다시 저장합니다.`;
    } finally { saving = false; draw(); }
  }
  async function submit(auto: boolean): Promise<void> {
    const s = paperS();
    if (!s || s.submitting) return;
    const over = overAnswers(s.paper, s.answers);
    const timeUp = s.limited && Date.now() >= deadline; // 시간이 끝난 뒤 [제출]을 다시 누른 것도 줄일 시간이 없으니 막지 않는다
    if (over.length && !auto && !timeUp) { s.err = `제출 안 됨 · ${overText(over)} 쓴 글은 그대로 있습니다. 줄인 뒤 다시 제출하세요.`; s.confirm = true; draw(); return; }
    s.submitting = true; s.err = ""; s.ask = null; draw();
    const body = sendAnswers(s.answers);
    try {
      const r = await client.submit(session, body), lost = new Set(r.late); // 시간이 끝난 제출은 막을 수 없어 넘긴 답은 앞 10,000자까지 내고 끝 화면에서 알린다(총괄 결정 12-28)
      const name = who, paper = s.paper, all = { ...s.answers };
      const miss = r.again ? missed(paper, body) : null, rowsOf = (has: (id: string) => boolean) => paper.questions.filter((q) => has(q.id)).map((q) => ({ no: q.no, answer: shownAnswer(q, all[q.id]) }));
      const kept = miss && { rows: rowsOf((id) => miss.ids.has(id)), sure: miss.sure };
      full = kept || over.length ? () => downloadAnswers(name, paper, all, kept ? "again" : "cut") : null;
      const late = rowsOf((id) => lost.has(id)), keep = kept ? rowsOf(() => true) : late;
      if (keep.length) keepLate(name, paper.title, Object.fromEntries(keep.map((x) => [x.no, x.answer])));
      stopTimer?.(); stopTimer = null; dirty = false;
      store.removeItem(SESSION_KEY); dropLocal(); dropSounds();
      ph = { at: "done", s: { name: who, title: s.paper.title, auto, cut: over.filter((x) => ![...late, ...(kept?.rows ?? [])].some((l) => l.no === String(x.no))).map((x) => x.no), late, kept } };
      draw();
    } catch (e) {
      s.submitting = false;
      if (leave(s, e)) return;
      if (lost(e)) sent.push(body);
      s.err = `제출하지 못했습니다: ${errMsg(e)}`; s.failed++; s.confirm = true; draw();
    }
  }
  /** 그만두기: 답을 저장해야 닫는다. 답을 잃었으면 같은 세션으로 다시 보내 끝낸다(서버가 이미 그만둔 응시로 알아봄) */
  async function quitNow(s: PaperState, note = ""): Promise<void> {
    s.quitting = true; s.err = ""; draw();
    // 서버가 답을 저장하고 세션을 닫는다(응시 관리에 '그만둠(이어하기 가능)') — 다시 보려면 이어하기 코드
    try { await client.save(session, sendAnswers(s.answers), true); } catch (e) {
      s.quitting = false;
      if (gone(e)) s.quitTried = false; // 다시 보내도 안 됨 — 끝난 까닭을 알림
      if (leave(s, e)) return;
      if (lost(e)) s.quitTried = true;
      s.quit = true; s.err = `답을 저장하지 못해 그만둘 수 없습니다: ${errMsg(e)}`; draw(); return;
    }
    dropTab(); toEntry(note);
  }

  // 같은 묶음 안에서 옮기면 듣던 소리를 그대로 둔다(끊기면 들은 횟수만 줄어든다). 다른 묶음·묶음 없는 문항만 있는 쪽으로 가면 멈춤
  const cuts = (s: PaperState, i: number, l: Layout): boolean => {
    const pg = pageOf(i, s.paper.questions.length, l.size);
    return !!s.audio && !s.paper.questions.slice(pg.from, pg.to).some((q) => q.bundle_id === s.audio!.bundle);
  };
  /** 물을 것이 있으면 묻고, 없으면 바로 한다. 머무르면 듣던 소리도 이어진다 */
  const askFirst = (s: PaperState, lines: string[], run: () => void): void => { if (!lines.length) { run(); return; } s.ask = { title: "쪽을 옮길까요?", lines, no: "머무르기", yes: "옮기기", run }; draw(); };
  function move(s: PaperState, i: number): void {
    if (cuts(s, i, s.layout)) s.audio = null;
    s.idx = i; draw();
    // 여러 문항 쪽이면 누른 문항으로 내려간다
    const pg = pageOf(i, s.paper.questions.length, s.layout.size);
    if (pg.to - pg.from > 1) document.getElementById(`dx-q-${s.paper.questions[i].id}`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }
  /** 듣기: 서버가 횟수를 세고 소리를 튼다 */
  async function listen(bid: string): Promise<void> {
    const s = paperS(), b = s?.paper.bundles.find((x) => x.id === bid);
    if (!s || !b || s.audioBusy || s.closed || b.played >= b.max_play) return;
    s.audioBusy = true; s.err = ""; draw();
    try {
      const r = await client.playAudio(session, bid, b.played);
      b.played = Math.max(0, b.max_play - r.left);
      const url = sounds.get(bid) ?? r.url;
      s.audio = url ? { bundle: bid, url } : null;
    } catch (e) { if (!leave(s, e)) s.err = `${errMsg(e)}${lost(e) ? " 소리를 받지 못한 이번 누름은 듣기 횟수에서 빠지지 않습니다. 다시 [듣기]를 누르세요." : ""}`; } finally { s.audioBusy = false; draw(); }
  }
  const paperOn = {
    // 쪽을 옮기기 전에 묻는다(원본 updatePage 7143 ~ 7162): 듣던 소리가 끊김 · 이 쪽에 답하지 않은 문항이 있음. 같은 쪽 안의 번호를 누르면 묻지 않고 그 문항으로 내려간다
    go: (i: number) => {
      const s = paperS();
      if (!s || s.ask || i < 0 || i >= s.paper.questions.length) return;
      const qs = s.paper.questions, now = pageOf(s.idx, qs.length, s.layout.size), to = pageOf(i, qs.length, s.layout.size);
      const blank = now.page === to.page ? [] : qs.slice(now.from, now.to).filter((q) => !isDone(q, s.answers[q.id])).map((q) => `${q.no}번`);
      askFirst(s, [...(cuts(s, i, s.layout) ? [CUT] : []), ...(blank.length ? [`이 쪽에 아직 답하지 않은 문항이 있습니다(${blank.join(" · ")}).`] : [])], () => move(s, i));
    },
    answerAsk: (yes: boolean) => { const s = paperS(), a = s?.ask; if (!s || !a) return; s.ask = null; if (yes && !s.submitting && !s.closed) a.run(); draw(); },
    // 쪽 모양을 바꿔 듣던 묶음이 안 보이게 될 때도 소리가 끊기므로 묻는다
    layout: (l: Layout) => { const s = paperS(); if (s && !s.ask) askFirst(s, cuts(s, s.idx, l) ? [CUT] : [], () => { s.layout = l; saveLayout(l); move(s, s.idx); }); },
    download: () => { const s = paperS(); if (s) downloadAnswers(who, s.paper, s.answers); },
    answer: (qid: string, v: string) => {
      const s = paperS();
      if (!s || s.submitting || s.closed) return;
      s.answers[qid] = v; dirty = true; keepLocal(s.answers);
      // 고르기 답의 바로 저장은 누른 칸에 묶지 않는다(칸 저장과 같음) — 묶이면 저장이 도는 동안 그 칸이 바쁜 모양이 되어 누름이 버려지는데,
      //   다음 문항으로 넘어가도 같은 자리 보기는 같은 input 을 다시 써서 다음 문항의 같은 번호 보기를 눌러도 고른 것이 안 남았다(12-23 B 선생님 하루 걷기)
      if (s.paper.questions.find((q) => q.id === qid)?.kind === "choice") void unbound(flush);
      draw();
    },
    // 틀기 전에 묻는다(원본 playBundleAudio 12659): 확인해야 횟수를 쓴다
    play: (bid: string) => {
      const s = paperS(), b = s?.paper.bundles.find((x) => x.id === bid);
      if (!s || !b || s.ask || s.audioBusy || s.submitting || s.closed || b.played >= b.max_play) return;
      s.ask = { title: "지금 들을까요?", no: "돌아가기", yes: "듣기 시작", run: () => void listen(bid),
        lines: ["먼저 문항의 내용을 확인한 뒤 들으세요.", `남은 듣기는 ${b.max_play - b.played}번입니다. 한 번 시작하면 멈추거나 되돌릴 수 없습니다.`, ...(s.audio ? ["지금 나오는 다른 듣기는 끊깁니다."] : [])] };
      draw();
    },
    /** 소리가 끝났을 때 — 다시 [듣기]를 누를 수 있게 */
    ended: () => { const s = paperS(); if (s && s.audio) { s.audio = null; draw(); } },
    // 소리를 못 틀면 말없이 넘어가지 않는다(서버는 이미 한 번 들은 것으로 셈 — 선생님이 보고 이어하기 등으로 정함)
    audioFailed: () => { const s = paperS(); if (s && s.audio) { s.audio = null; s.err = "듣기 소리를 틀지 못했습니다. 손을 들어 선생님께 알려 주세요."; draw(); } },
    imageFailed: () => { const s = paperS(); if (s && !s.err) { s.err = NO_PIC; draw(); } },
    askSubmit: () => { const s = paperS(); if (s) { s.confirm = true; s.err = ""; draw(); } },
    cancelSubmit: () => { const s = paperS(); if (s && !s.submitting) { s.confirm = false; s.err = ""; draw(); } },
    submit: () => void submit(false),
    askQuit: () => { const s = paperS(); if (s && !s.submitting) { s.quit = true; s.err = ""; draw(); } },
    cancelQuit: () => { const s = paperS(); if (s && !s.quitting) { s.quit = false; s.err = ""; draw(); } },
    // 그만두기(원본 cancelExam): 답을 저장해야 닫는다 — 못 하면 그대로 두고 답 파일을 내려받게 한다. 서버 세션은 그대로(선생님이 이어하기 코드·폐기)
    quit: async () => {
      const s = paperS();
      if (!s || s.quitting) return;
      const over = overAnswers(s.paper, s.answers);
      if (over.length) { s.err = `그만두지 못했습니다 · ${overText(over)} 줄인 뒤 그만두거나, 답 파일을 내려받고 줄이세요.`; draw(); return; }
      await quitNow(s);
    },
    // 더 이어 쓸 수 없는 응시: 쓴 답은 이 탭에 남겨 두고 입장 화면으로
    exit: () => {
      const s = paperS();
      if (!s?.closed) return;
      keepLate(who, s.paper.title, Object.fromEntries(s.paper.questions.map((q) => [q.no, shownAnswer(q, s.answers[q.id])])));
      toEntry();
    },
  };

  // 처음: 이 탭에 세션이 남아 있으면(새로 고침 등) 그 시험을 이어 연다. 못 열면(제출 끝·기한 지남) 입장 화면으로
  const kept = store.getItem(SESSION_KEY);
  if (kept) {
    session = kept; ph = { at: "loading" }; draw();
    void openOrRetry();
  } else draw();
  return { reset, stop: () => { stopTimer?.(); stopTimer = null; globalThis.removeEventListener?.("beforeunload", warn); dropSounds(); }, redraw: () => draw() };
}
