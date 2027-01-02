// 내신 › 성적 화면 상태: 처음 목록(센터·과목·학교·학년도) · 고른 센터·학년도·과목·시험·학교급·학교·학년 · 그 시험의 줄.
// 5-B: 다른 분 입력 반영(5초마다 변경 번호 → 바뀐 줄만, 원본 C-12) · 함께 보는 중(15초) · 늦은 응답 막기(shared/ui/cell_queue syncGuard, 모의고사와 같은 장치).
// 계산은 하지 않는다 — 요약·점수 범위는 shared/core/naesin_calc(서버와 같은 파일)로 그때그때 낸다.
// 이 폴더는 영역 격리 규칙 때문에 scores 의 다른 파일을 가져오지 않는다(shared·shell 만).
import { api, ApiError, token } from "../../../shared/core/api";
import { thisSchoolYear } from "../../../shared/core/naesin_calc";
import { bootOf, type NaesinMarks, type NaesinPickRes, type PickBoot, type PickCenter, type PickSchool, type PickSubject } from "../../../shared/core/naesin_pick";
import { shownIn, withTag } from "../../../shared/core/same_name";
import { errMsg, every, inBackground } from "../../../shared/ui/ui";
import { syncGuard } from "../../../shared/ui/cell_queue";
import type { App } from "../../../shell/app";
import { parseRoute } from "../../../shared/core/route";
import { currentWs } from "../../../shared/core/ws";
import { kstMonth } from "../../../shared/core/kst";
export const onInput = (): boolean => { const r = parseRoute(); return r.menu === "naesin" && (r.parts[0] ?? "input") === "input"; }; // 내신 › 성적 입력 화면에 있는지(주소 뒤 조건 ?… 은 상관없음)

export type Center = PickCenter;
export type Subject = PickSubject;
export type School = PickSchool;
export interface ExamItem { id: number; semester: number; period: string; subject: string; rev: number; rows: number; scored: number }
export interface Row {
  id: number; school_id: number; school_name: string; level: string; grade_at: string; student_id: string | null; name: string; name_no: number;
  detail_subject: string; score: number | null; status: string; achievement: string; rank_grade: string; teacher_name: string; memo: string;
  ver: number; updated_at: string; updated_by: string; by_name: string; source: string; deleted?: boolean;
  /** 명단에서 뺀 학생의 줄 */
  off?: boolean;
}
/** 같은 이름 구별 글(학생 번호 → 글, 서버 lib/same_name.ts). 줄이 늘거나 줄면 다른 줄의 글도 바뀌므로 시험 전체의 것을 받는다 */
export type Same = Record<string, string>;
export interface Sheet { exam: { id: number; title: string; rev: number } | null; rows: Row[]; same?: Same; people?: number }
export const SLOTS: { sem: number; period: string }[] = [{ sem: 1, period: "중간" }, { sem: 1, period: "기말" }, { sem: 2, period: "중간" }, { sem: 2, period: "기말" }];

export const N = {
  ws: "", err: "", pushReady: undefined as boolean | undefined, boot: null as null | PickBoot,
  center: 0, year: 0, subject: "", sem: 1, period: "중간", level: "", school: 0, grade: 0,
  /** 보던 과목(센터|과목 — 주소에 적혀 온 것도). 이 과목이 목록에서 빠지면 첫 과목으로 넘어가지 않고 알린다(subjectGone) */ known: "",
  /** 보던 센터(주소에 적혀 온 것도)와 그 이름(모르면 "") — 목록에서 빠지면 첫 센터로 넘어가지 않고 알린다(centerGone) */ seenC: 0, cname: "",
  /** 첫 화면 시험을 저절로 고를지(주소에 시험이 없을 때 — 기록 있는 가장 최근 시험, 덧붙임 9-8). autoYear = 학년도도 거슬러 찾음(주소에 학년도도 없을 때) */
  auto: true, autoYear: true, userExam: false, triedYears: [] as number[],
  list: null as ExamItem[] | null, listKey: "", marks: null as NaesinMarks | null, marksKey: "", marksAt: "", sheet: null as Sheet | null, sheetKey: "", loading: "",
  /** 다른 분 입력 반영: 변경 번호·마지막으로 받은 줄 시각·함께 보는 중·반영 알림·5초 확인 멈춤 */
  /** people = 그때 이 시험 학생들의 명부 판 번호 합(이름 · 학교를 고친 것을 안다. 배포 전 서버면 없음) */
  rev: 0, people: undefined as number | undefined, since: "", viewers: [] as string[], fresh: "", stop: null as null | (() => void), watchKey: "",
};
let G = syncGuard();
// 로그인이 바뀌면 5초 확인을 멈추고 표시를 지운다 — 다시 로그인해 화면에 들어오면 ensureWatch 가 다시 켠다(5-B 검수 L-1)
token.onChange(() => { N.stop?.(); N.stop = null; N.watchKey = ""; N.viewers = []; });
export const busy = (): boolean => G.inflight > 0;
/** 이 화면 자료의 작업공간(N.ws)으로 읽는다. 지금 작업공간으로 보내면, 저장이 끝나 다시 받는 사이 작업공간을 옮겼을 때 앞 작업공간의 시험 번호를 새 작업공간에 물어
 *  404(없는 시험입니다)가 나고, 돌아왔을 때 실패 화면이 남았다 */
const read = <T>(action: string, body: Record<string, unknown>, ws = N.ws): Promise<T> => api<T>(action, { ws, ...body });
/** 고른 센터·과목을 이 브라우저에 기억(원본 savePick 과 같음 — 다시 열거나 새로 고쳐도 그대로). 저장이 안 되는 브라우저면 기억하지 않음 */
const PICK = (ws: string) => `whub.naesin.pick.${ws}`;
export function savePick(): void { try { localStorage.setItem(PICK(N.ws), JSON.stringify({ center: N.center, subject: N.subject })); } catch { /* 저장 불가 브라우저 */ } }
function loadPick(ws: string): { center: number; subject: string } {
  try { const p = JSON.parse(localStorage.getItem(PICK(ws)) ?? "{}") as { center?: unknown; subject?: unknown }; return { center: Number(p.center) || 0, subject: String(p.subject ?? "") }; } catch { return { center: 0, subject: "" }; }
}
export function resetN(ws: string): void {
  N.stop?.();
  const p = loadPick(ws);
  Object.assign(N, { ws, err: "", boot: null, center: p.center, year: 0, subject: p.subject, sem: 1, period: "중간", level: "", school: 0, grade: 0, known: "", seenC: 0, cname: "", auto: true, autoYear: true, userExam: false, triedYears: [], list: null, listKey: "", marks: null, marksKey: "", marksAt: "", sheet: null, sheetKey: "", loading: "",
    rev: 0, people: undefined, since: "", viewers: [], fresh: "", stop: null, watchKey: "" });
  G = syncGuard();
}
export const subjectsOf = (cid: number): Subject[] => (N.boot?.subjects ?? []).filter((s) => s.center_id === cid && s.active);
/** 보던 센터가 꺼졌거나 내 담당에서 빠졌는가. 처음 고르는 것이면 첫 센터를 고른다 — 넘어가면 이어서 친 점수가 다른 센터의 같은 시험에 들어간다(틀436). 작업공간 B 는 센터를 고르는 칸이 없어 늘 첫 센터 */
export function centerGone(): boolean {
  const cs = N.boot!.centers; let c = cs.find((x) => x.id === N.center);
  if (!c && N.center && N.seenC === N.center && N.ws !== "yonsei") return true;
  c ??= cs[0]; N.center = N.seenC = c.id; N.cname = c.name;
  return false;
}
/** 보던 과목을 다른 분이 끄거나 삭제했는가(목록을 새로 받은 뒤). 고른 센터에서 처음 고르는 것이면 첫 과목을 고른다 — 넘어가면 이어서 친 점수가 다른 과목의 시험에 들어간다 */
export function subjectGone(): boolean {
  const subs = subjectsOf(N.center), at = () => `${N.center}|${N.subject}`;
  if (!subs.some((s) => s.name === N.subject)) { if (N.subject && N.known === at()) return true; N.subject = subs[0]?.name ?? ""; }
  N.known = at();
  return false;
}
export const schoolsOf = (cid: number): School[] => (N.boot?.schools ?? []).filter((s) => s.center_id === cid);
/** 고른 시험의 이름(알림에 붙임) */
export const examName = (): string => `${N.year}학년도 ${N.sem}학기 ${N.period} ${N.subject}`;
export const keyOf = (): string => `${N.center}|${N.year}|${N.sem}|${N.period}|${N.subject}`;
export const examId = (): number => N.sheet?.exam?.id ?? 0;
/** 시험을 받는 중에 누른 일(바뀐 내역 등)은 버리지 않고 다 받은 뒤 한다(항목 117 찾기 시험 A10 — 받는 중엔 '입력된 성적이 없어' 알림만 뜨고 창이 안 열렸다) */
const AFTER: (() => void)[] = [];
export function afterSheet(f: () => void): void { AFTER.push(f); }

/** 처음 받기: 기억해 둔 센터·과목이 있으면 이번 학년도 기록 점(marks)까지 naesinPick 한 번으로(기출 분석 bootPick 과 같은 꼴 — 전에는 목록만 받고
 *  곧이어 loadMarks 가 같은 동작을 다시). 화면이 고르는 학년도(목록의 더 뒤 학년도·주소)와 다르면 loadMarks 가 그 범위를 한 번 더 받는다.
 *  기억한 센터·과목을 서버가 받지 않으면(권한이 바뀜 등 400·403·404) 목록만 다시 받는다 */
async function bootPick(): Promise<{ r: NaesinPickRes; key: string }> {
  const ws = N.ws, year = N.year || thisSchoolYear(), key = N.center && N.subject ? `${N.center}|${year}|${N.subject}` : "";
  if (key) {
    try { return { r: await read<NaesinPickRes>("naesinPick", { area: "scores_naesin", center_id: N.center, school_year: year, subject: N.subject }, ws), key }; }
    catch (e) { if (!(e instanceof ApiError) || ![400, 403, 404].includes(e.status)) throw e; }
  }
  return { r: await read<NaesinPickRes>("naesinPick", { area: "scores_naesin" }, ws), key: "" };
}
export async function loadBoot(app: App): Promise<void> {
  const ws = N.ws;
  try {
    const { r, key } = await bootPick();
    if (N.ws !== ws) return; // 받는 사이 다른 작업공간의 내신을 열었음: 앞 작업공간의 센터 · 과목을 넣지 않는다
    N.boot = bootOf(r); N.pushReady = r.push_ready;
    if (key && r.marks !== undefined) { N.marks = r.marks; N.marksKey = key; N.marksAt = key; }
  } catch (e) { if (N.ws !== ws) return; N.err = errMsg(e); }
  app.redraw();
}
/** 조건 줄 기록 점(성적·문항 둘 다) + 목록 갱신 — naesinPick 한 번 */
export async function loadMarks(app: App, force = false): Promise<void> {
  if (!N.center || !N.year || !N.subject) return;
  const key = `${N.center}|${N.year}|${N.subject}`;
  if (!force && N.marksKey === key) return;
  N.marksKey = key;
  try {
    const r = await read<NaesinPickRes>("naesinPick", { area: "scores_naesin", center_id: N.center, school_year: N.year, subject: N.subject });
    if (N.marksKey === key) {
      N.boot = bootOf(r); N.pushReady = r.push_ready;
      N.marks = r.marks; N.marksAt = key; // marksKey 는 부르기 전에 바뀌므로, 받은 기록 점이 어느 범위 것인지는 marksAt
    }
  } catch (e) {
    // 첫 화면 고르기(auto)가 이 기록 점을 기다리는 중이면 '불러오는 중…'에 남지 않게 실패를 그 자리에 보인다(#161). 그 밖(점만 새로 받기)은 다음 갱신에
    if (N.marksKey === key && N.auto && N.marksAt !== key) N.err = errMsg(e);
  }
  app.redraw();
}
/** 센터·학년도의 시험 목록(호환용). marks = 기록 점도 새로(저장 뒤). 화면(view)은 false — 바로 뒤에 loadMarks 를 범위가 바뀐 때만 부르므로,
 *  여기서 또 새로 받으면 첫 화면에 naesinPick 이 두 번 갔다(처음 받기에 기록 점까지 받은 뒤 같은 범위를 다시) */
export async function loadList(app: App, marks = true): Promise<void> {
  if (marks) void loadMarks(app, true);
  const key = `${N.center}|${N.year}`;
  N.listKey = key; N.list = null;
  try {
    const r = await read<{ exams: ExamItem[] }>("naesinExamList", { center_id: N.center, school_year: N.year });
    if (N.listKey === key) N.list = r.exams;
  } catch (e) { if (N.listKey === key) { N.err = errMsg(e); } }
  app.redraw();
}
const maxAt = (rows: Row[], s = ""): string => rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), s);

/** 받은 줄 가운데 다른 분이 바꾼 것이 있을 때만 알린다. 내 저장은 답이 그 줄을 이미 화면에 얹었으므로(판이 같음) 남이 한 일이 아니다 —
 *  변경 번호만 보고 알리면, 확인이 내 저장과 엇갈렸을 때 내 저장을 남이 한 일로 알렸다 */
function noteOthers(old: Row[], got: Row[]): void {
  const was = new Map(old.map((x) => [x.id, x]));
  if (got.some((x) => { const o = was.get(x.id); return o ? o.ver < x.ver : !x.deleted; })) N.fresh = "다른 분이 입력한 내용을 반영했습니다";
}

/** 고른 시험 하나(없으면 exam = null). keep = 화면을 비우지 않고 다시 받기(충돌·다른 분 입력 뒤).
 *  받는 사이에 내 저장이 끼었으면 그 응답은 버리고 저장이 끝난 뒤 다시 받는다(4-B 검수 E). */
export async function loadSheet(app: App, keep = false, tell = false): Promise<void> {
  const key = keyOf();
  const t = G.begin();
  // 같은 범위에서 다른 시험으로 옮김: 보던 시험은 화면의 줄로 세었으므로, 고친 점수 · 상태가 든 기록 점을 새로 받는다(학교 옆 점수 수가 옛 수로 돌아가지 않게)
  if (N.sheet && N.sheetKey !== key && N.marksKey === `${N.center}|${N.year}|${N.subject}`) void loadMarks(app, true);
  if (!keep || N.sheetKey !== key) { N.sheetKey = key; N.sheet = null; N.loading = key; N.fresh = ""; N.viewers = []; } // 앞 시험의 '다른 분이 …' · '지금 같이 보는 분'이 다른 시험에 남아 보이지 않게
  try {
    const r = await read<Sheet>("naesinExamGet", { center_id: N.center, school_year: N.year, semester: N.sem, period: N.period, subject: N.subject });
    if (N.sheetKey !== key) return;
    const f = t.fresh(keep && !!N.sheet);
    if (f === "stale") return;
    if (f === "later") { void loadSheet(app, true, tell); return; }
    if (tell && N.sheet) noteOthers(N.sheet.rows, r.rows);
    N.sheet = r; N.rev = r.exam?.rev ?? 0; N.people = r.people; N.since = maxAt(r.rows, "1970-01-01T00:00:00Z"); // 시각은 서버 값만 씀(이 PC 시계가 틀려도 빠지지 않게)
  } catch (e) { if (N.sheetKey === key && t.fresh(false) === "use") N.err = errMsg(e); }
  if (N.loading === key) N.loading = "";
  if (!N.loading) for (const f of AFTER.splice(0)) f();
  if (N.sheet?.exam && N.sheetKey === key && currentWs() === N.ws) watch(app, key); // 다시 그리기 전에 켬(그리는 중 ensureWatch 가 한 번 더 받지 않게)
  app.redraw();
}

/** 내 저장(칸·줄 추가·삭제·붙여넣기)을 감싼다: 끝난 뒤 미뤄 둔 다시 받기를 한다 */
export async function saving<T>(app: App, fn: () => Promise<T>): Promise<T> {
  return await G.saving(fn, () => { if (N.sheet?.exam) void loadSheet(app, true, true); });
}
/** 내가 저장해서 오른 변경 번호는 따라감(하나만 올랐을 때만 — 그사이 다른 분 저장이 끼었으면 5초 확인이 받는다, 원본 rOwnRev) */
export function myRev(v: number | undefined): void { if (v != null && v === N.rev + 1) N.rev = v; }

/** 줄 하나를 화면 자료에 얹는다. 더 오래된 판(ver 가 작음)은 버린다 — 늦게 온 응답이 새 값을 옛 값으로 덮지 않게 */
export function putRow(r: Row): void {
  const s = N.sheet;
  if (!s) return;
  const i = s.rows.findIndex((x) => x.id === r.id);
  if (r.deleted) { if (i >= 0 && s.rows[i].ver <= r.ver) s.rows.splice(i, 1); return; }
  if (i < 0) s.rows.push(r);
  else if (s.rows[i].ver <= r.ver) s.rows[i] = r;
}
/** 응답에 실려 온 구별 글을 지금 보는 시험에 얹는다(다른 시험의 답은 부르는 쪽이 거른다) */
export function putSame(same: Same | undefined): void { if (same && N.sheet) N.sheet.same = same; }
/** 줄의 이름: 명부 학생은 이름 + 구별 글, 명부 밖 보존용 줄은 옛 이름 글자(이름 + 번호). same = 지금 보는 시험이 아닌 답의 줄이면 그 답의 것 */
export const nameOf = (r: Pick<Row, "student_id" | "name" | "name_no">, same = N.sheet?.same): string => (r.student_id ? withTag(r.name, same?.[r.student_id]) : `${r.name}${r.name_no || ""}`);
/** '학교' 칸이 따로 있는 표의 이름: 옆 칸에 보이는 그 학교는 이름에 다시 붙이지 않는다(센터 · 번호만). 줄의 학교와 지금 명부의 학교가 다르면 남긴다 — 빼면 두 줄이 갈리지 않는다 */
export const nameBy = (r: { name: string; tag?: string }, school: string): string => shownIn({ name: r.name, same_tag: r.tag ?? "" }, { school });
export const nameIn = (r: Row): string => (r.student_id ? nameBy({ name: r.name, tag: N.sheet?.same?.[r.student_id] }, r.school_name) : nameOf(r));
export function dropRow(id: number): void { const s = N.sheet; if (s) s.rows = s.rows.filter((x) => x.id !== id); }

/** 화면에 들어올 때마다: 이 시험의 5초 확인이 멈춰 있으면(다른 메뉴에 다녀옴, 4-B 검수 D) 새로 받고 다시 켠다 */
export function ensureWatch(app: App): void {
  if (N.sheet?.exam && N.sheetKey === keyOf() && !N.loading && N.watchKey !== keyOf()) void loadSheet(app, true);
}

/** 5초마다 변경 번호 확인, 3번에 한 번(15초) 함께 보는 중 신호. 바뀌었으면 바뀐 줄만 받아 얹는다(쓰던 칸은 drafts 가 지킨다).
 *  다른 시험·다른 화면으로 가면 멈춘다. */
function watch(app: App, key: string): void {
  N.stop?.();
  N.watchKey = key;
  const ws = N.ws;
  let tick = 0;
  const ping = async (id: number) => {
    const v = (await read<{ viewers: string[] }>("naesinPing", { id }, ws)).viewers;
    if (keyOf() === key && v.join() !== N.viewers.join()) { N.viewers = v; app.redraw(); } // 시험을 옮긴 뒤 늦게 온 앞 시험의 이름은 얹지 않는다
  };
  const id0 = examId();
  void inBackground(() => ping(id0)); // 첫 신호도 5초 확인과 같은 배경 요청(누른 링크의 요청으로 잡히면 그 링크가 잠깐 눌리지 않았다)
  N.stop = every(5000, async () => {
    if (keyOf() !== key || examId() !== id0 || !onInput()) { if (N.watchKey === key) N.watchKey = ""; return false; }
    if (++tick % 3 === 0) await ping(id0);
    const r = await read<{ rev: number; people?: number }>("naesinRev", { id: id0 }, ws);
    if (keyOf() !== key) { if (N.watchKey === key) N.watchKey = ""; return false; } // 묻는 사이 시험을 옮김: 아래 G.begin() 이 새 시험의 답을 낡은 것으로 만들어 '불러오는 중'에 멈췄다
    if (r.rev === N.rev && (r.people === undefined || N.people === undefined || r.people === N.people)) return true; // people 이 다르면 명부에서 이름 · 학교를 고친 것(시험의 변경 번호는 그대로다)
    const t = G.begin();
    const ch = await read<{ rows: Row[]; rev: number; people?: number; same?: Same }>("naesinChanged", { id: id0, since: N.since, people: N.people }, ws);
    if (keyOf() !== key || t.fresh(true) !== "use") return true; // 받는 사이 내 저장이 끼었음 → 다음 차례에
    if (N.sheet) noteOthers(N.sheet.rows, ch.rows);
    for (const x of ch.rows) putRow(x);
    putSame(ch.same);
    N.since = maxAt(ch.rows, N.since); N.rev = ch.rev; N.people = ch.people;
    if (ch.rows.length) app.redraw();
    return true;
  });
}

const ORDER = [...SLOTS].reverse(); // 2학기 기말 → 2학기 중간 → 1학기 기말 → 1학기 중간
/** 기록이 없을 때의 지금 학기 시험(3~5월 1학기 중간 · 6~8월 1학기 기말 · 9~10월 2학기 중간 · 그 밖 2학기 기말) */
export function nowSlot(d = new Date()): { sem: number; period: string } {
  const m = kstMonth(d);
  return m >= 3 && m <= 5 ? SLOTS[0] : m >= 6 && m <= 8 ? SLOTS[1] : m >= 9 && m <= 10 ? SLOTS[2] : SLOTS[3];
}
/** 첫 화면 시험 고르기(N.auto 일 때, 이 학년도 기록 점을 받은 뒤 부른다): 기록 있는 가장 최근 시험 → 없으면 자료 있는 앞 학년도 → 그래도 없으면 처음 학년도의 지금 학기.
 *  true = 학년도를 바꿔 기록 점을 다시 받아야 함(그동안 화면은 기다림) */
export function autoPick(years: number[]): boolean {
  const hit = ORDER.find((x) => (N.marks?.scores ?? []).some((m) => m.semester === x.sem && m.period === x.period && m.rows > 0));
  if (hit) { N.sem = hit.sem; N.period = hit.period; N.auto = false; return false; }
  if (!N.triedYears.includes(N.year)) N.triedYears.push(N.year);
  const back = N.autoYear ? years.filter((y) => y < N.year && !N.triedYears.includes(y)).sort((a, b) => b - a)[0] : undefined;
  if (back) { N.year = back; N.marks = null; return true; }
  const first = N.triedYears[0];
  const now = nowSlot();
  N.sem = now.sem; N.period = now.period; N.auto = false;
  if (first !== N.year) { N.year = first; N.marks = null; return true; }
  return false;
}
/** 고른 학교(번호 글)의 이름 */
export const schoolName = (id: string): string => N.boot?.schools.find((s) => String(s.id) === id)?.name ?? "내가 고른 학교";
