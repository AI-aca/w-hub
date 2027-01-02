// 입시 › [입학요강·기출] 탭(6-8) — 원본 과학고 사이트(eb11e38) '입학요강 목록'·'기출문제 목록'.
//   종류 고르기(입학요강·기출문제) → 연도·학교 거르기(원본과 같게 파일 이름의 20xx·학교 이름) → 목록(최근 올린 것부터) → [보기](화면 안 창 — matview.ts, 10분 주소)·[내려받기](입력 이상).
//   관리: 올리기(PDF 여러 개, 학교는 파일 이름에서 찾아 미리 채움 — 고칠 수 있음), 이름·학교 고치기, 숨기기·숨긴 파일 보기(원본 영구 삭제 대신 — 52번 4-8 S-9).
//   올리기는 6-3·6-6 과 같은 방식(서버가 준 주소로 비공개 저장소에 바로 → 서버가 크기 확인 후 등록).
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api, ApiError, putFile } from "../../shared/core/api";
import { purgeDialog } from "./purge";
import { filePick } from "../../shared/ui/file_pick";
import { ask, busyFlag, errMsg, nw, openDialog, savingLeave, toast, ymd } from "../../shared/ui/ui";
import { moreNote, typedMore } from "../../shared/ui/typed_more";
import type { App } from "../../shell/app";
import { can } from "../../shell/app";
import { head } from "../../shell/layout";
import { MAT_KIND_KO, MAT_SCHOOLS, type MatKind, matSchoolOf, matYearOf } from "./sciwords";
import { openMat } from "./matview";
import { admWide, wideNote } from "./wide";
import { GONE } from "./state";
import { takeNew } from "./seen_fields";
import { sortTh } from "../../shared/ui/sort_th";
import { sortRows, type TableState } from "../../shared/ui/table";
import { cameBack, newSeen } from "../../shell/fresh";
import { behind } from "../../shared/ui/behind";

const MAX = 20 * 1024 * 1024 /* 서버 lib/admission_mat.ts MAT_BUCKET 과 같게 */, NAME_MAX = 200;
/** 올릴 수 없는 까닭("" = 올림). 이름이 길면 서버가 잘라 넣지 않고 거절하므로, 파일을 다 보낸 뒤가 아니라 고를 때 알린다(틀96) */
const refuse = (f: File): string => {
  const n = [...f.name.normalize("NFC").trim()].length;
  return !/\.pdf$/i.test(f.name) ? "PDF 파일만 올릴 수 있습니다." : f.size > MAX ? "파일이 20MB를 넘습니다. 용량을 줄여 주세요."
    : n > NAME_MAX ? `파일 이름은 ${NAME_MAX}자까지입니다(지금 ${n}자). 파일 이름을 줄인 뒤 다시 고르세요.` : "";
};
interface Mat { id: number; school_name: string; file_name: string; file_size: number; created_at: string; by_name: string }
/** path = 저장소에 올린 위치(등록 응답을 못 받아도 남김 — 다시 보내면 새로 올리지 않고 같은 위치로 다시 등록, 항목 128 L11) */
//  kind = 고를 때의 자료 종류. 올리는 동안 다른 탭으로 옮겨도 이 종류로 들어가고, 이 종류 탭에만 보인다(틀111)
interface Up { file: File; kind: MatKind; name: string; school: string; state: "" | "up" | "done" | "fail"; msg: string; path?: string }
const M = {
  ws: "", kind: "guide" as MatKind, archived: false, rows: null as Mat[] | null, err: "", loading: false, seq: 0,
  year: "", school: "", ups: [] as Up[], busy: false,
  /** 작업공간 B(외고·국제고, 7단계): 학교 목록은 서버가 준 것(설정의 학교별 문항 학교 — 코드에 학교 이름을 적지 않음). 과학고 목록일 때는 null */
  schools: null as string[] | null,
  /** 작업공간 A: 영재학교 학교 목록(서버가 학생 입시 정보의 '영재학교 지원학교'·이미 올린 자료의 학교에서 읽어 보냄 — 코드에 적지 않음) */
  gifted: [] as string[],
};
/** 학교 고르기 목록: 작업공간 B 는 서버 목록, A 는 과학고 21곳(원본) + 영재학교 */
const schoolList = (): readonly string[] => M.schools ?? [...MAT_SCHOOLS, ...M.gifted];
const findSchool = (name: string) => matSchoolOf(name, M.schools ?? undefined, M.gifted);
/** 학교 고르기 칸의 선택지: 작업공간 A 에 영재학교가 있으면 '과학고'·'영재학교' 두 묶음 */
const schoolOpts = (cur: string) => (M.schools || !M.gifted.length ? schoolList().map((s) => html`<option value=${s} ?selected=${cur === s}>${s}</option>`)
  : html`<optgroup label="과학고">${MAT_SCHOOLS.map((s) => html`<option value=${s} ?selected=${cur === s}>${s}</option>`)}</optgroup>
    <optgroup label="영재학교">${M.gifted.map((s) => html`<option value=${s} ?selected=${cur === s}>${s}</option>`)}</optgroup>`);
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)}MB`;
/** 학교 칸이 비면 파일 이름에서(원본은 파일 이름만 봄), 그래도 없으면 '기타' */
const schoolOf = (m: Mat) => m.school_name || findSchool(m.file_name) || "기타";

// 요청 번호: 자료 종류·숨긴 파일 보기를 바꾸면 새로 부르고, 늦게 온 앞 종류 응답은 버린다(검수 Es150 과 같은 꼴 — 예전에는 앞 종류 목록이 새 종류 탭 아래 들어올 수 있었음)
interface ListRes { rows: Mat[]; schools?: string[]; gifted?: string[] }
async function load(app: App): Promise<void> {
  if (M.ws !== app.ws) { M.rows = null; return; } // 답을 기다리는 사이 작업공간을 옮김: 돌아오면 새로 받는다(옮긴 작업공간의 파일을 앞 자리에 싣지 않음, 틀299)
  const my = ++M.seq;
  M.loading = true; app.redraw();
  try {
    const r = await api<ListRes>("admMatList", { kind: M.kind, archived: M.archived });
    if (my !== M.seq) return;
    put(r);
  } catch (e) { if (my !== M.seq) return; M.err = errMsg(e); }
  M.loading = false; app.redraw();
}
function put(r: ListRes): void {
  // 작업공간 B: 이미 올린 자료의 학교도 고르기에(설정의 학교만 넣어 표에 있는 학교가 고르기에 없던 것 — 찾기 시험 여덟째). 작업공간 A 는 서버가 gifted 에 넣어 준다
  M.rows = r.rows; M.schools = r.schools ? [...new Set([...r.schools, ...r.rows.map((m) => m.school_name.trim()).filter((n) => n && n !== "기타")])] : null; M.gifted = r.gifted ?? []; M.err = "";
}
const SEEN = newSeen();
/** 다른 화면에 갔다가 돌아옴: 보이던 표는 둔 채 뒤에서 새로(그사이 다른 분이 올리거나 숨긴 파일) */
async function again(app: App): Promise<void> {
  const seq = M.seq, ws = M.ws;
  const r = await behind(() => api<ListRes>("admMatList", { ws, kind: M.kind, archived: M.archived }), () => M.seq === seq && M.ws === ws && !!M.rows);
  if (r) { put(r); app.redraw(); }
}
const reset = (app: App) => { M.rows = null; M.year = ""; M.school = ""; void load(app); };

const MS: TableState = { sort: "", desc: false };
const inCond = (m: Mat) => (!M.year || matYearOf(m.file_name) === M.year) && (!M.school || schoolOf(m) === M.school);
export function materialsMain(app: App): TemplateResult {
  const fo = app.ws === "yonsei"; // 작업공간 B: 입학요강만(기출문제 없음, 54번 E-12) — 화면 이름도 '입학요강'
  const hd = head({ title: fo ? "입학요강" : "입학요강·지난 입학시험" }); // 제목 = 화면 이름. 고른 자료 종류는 아래 탭이 보인다(화면_기준 3장 3번)
  // 작업공간을 바꾸면 앞 작업공간 요청은 버리고(번호 올림) 바로 새로 부른다
  if (M.ws !== app.ws) Object.assign(M, { ws: app.ws, rows: null, err: "", ups: [], archived: false, kind: "guide", schools: null, gifted: [], loading: false, seq: M.seq + 1 });
  const back = cameBack(SEEN);
  if (back && M.err) M.err = "";
  if (!M.rows && !M.loading && !M.err) void load(app);
  else if (back && M.rows && !M.loading) void again(app);
  // wide = 올리기·고치기·숨기기까지(센터 제한 관리는 숨긴 파일 보기까지만 — 모든 센터가 같이 쓰는 자료, 서버 admWideOnly)
  const admin = can(app, "admission", "admin"), ed = can(app, "admission", "editor"), wide = admin && admWide(app);
  const kinds = html`<div class="kindbar" style="margin:0 0 8px"><div class="seg" role="tablist" aria-label="자료 종류">${(Object.keys(MAT_KIND_KO) as MatKind[]).map((k) =>
    html`<button role="tab" aria-selected=${M.kind === k ? "true" : "false"} class=${M.kind === k ? "on" : ""} @click=${() => { M.kind = k; if (!M.busy) M.ups = M.ups.filter((u) => u.state === "fail"); reset(app); }}>${MAT_KIND_KO[k]}</button>`)}</div></div>`;
  const all = M.rows ?? [];
  const years = [...new Set([...all.map((m) => matYearOf(m.file_name)), M.year].filter(Boolean))].sort().reverse(); // 고른 연도 · 학교는 새 목록에 없어도 고르기에 남긴다(칸이 비어 보이면 무엇으로 거른 표인지 알 수 없음)
  const th = sortTh(MS, app.redraw), list = sortRows(all.filter(inCond),
    [{ key: "n", label: "", value: (m) => m.file_name }, { key: "s", label: "", value: (m) => schoolOf(m) || null }, { key: "z", label: "", value: (m) => m.file_size }, { key: "at", label: "", value: (m) => m.created_at }, { key: "by", label: "", value: (m) => m.by_name || null }], MS);
  return html`${hd}<div class="content">
    ${fo ? nothing : kinds}
    ${wide ? uploadCard(app) : admin ? wideNote(fo ? "입학요강" : "입학요강·지난 입학시험") : nothing}
    <div class="card" aria-label=${`${MAT_KIND_KO[M.kind]} 목록`}><div class="cb">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
        <select class="sel" aria-label="연도" style="width:auto" .value=${M.year} @change=${(e: Event) => { M.year = (e.target as HTMLSelectElement).value; app.redraw(); }}>
          <option value="">모든 연도</option>${years.map((y) => html`<option value=${y} ?selected=${M.year === y}>${y}</option>`)}</select>
        <select class="sel" aria-label="학교" style="width:auto" .value=${M.school} @change=${(e: Event) => { M.school = (e.target as HTMLSelectElement).value; app.redraw(); }}>
          <option value="">전체 학교</option>${schoolOpts(M.school)}${M.school && M.school !== "기타" && !schoolList().includes(M.school) ? html`<option value=${M.school} selected>${M.school}</option>` : nothing}<option value="기타" ?selected=${M.school === "기타"}>기타</option></select>
        <span class="note">${M.archived ? "숨긴 파일" : "파일"} ${list.length}개</span>
        <div class="sp" style="flex:1"></div>
        ${admin ? html`<label class="note" style="display:flex;gap:6px;align-items:center"><input type="checkbox" .checked=${M.archived}
          @change=${(e: Event) => { M.archived = (e.target as HTMLInputElement).checked; reset(app); }}>숨긴 파일 보기</label>` : nothing}
      </div>
      ${M.err ? html`<div class="empty" role="alert">${M.err}<div style="margin-top:12px"><button class="btn" @click=${() => { M.err = ""; void load(app); }}>다시 시도</button></div></div>` : !M.rows ? html`<div class="loading">불러오는 중…</div>` : html`<div class="tbox"><table class="t mat-t many">
        <thead><tr>${th("n", "파일 이름")}${th("s", "학교", "fit")}${th("z", "크기", "fit")}${th("at", "올린 날", "fit")}${th("by", "올린 사람", "fit")}<th class="fit">보기</th>${ed ? html`<th class="fit">내려받기</th>` : nothing}${wide ? html`<th class="fit">고치기</th><th class="fit">${M.archived ? "다시 보이기" : "숨기기"}</th><th class="fit">완전히 삭제</th>` : nothing}</tr></thead>
        <tbody>${list.length ? list.map((m) => html`<tr>
          <td class="l" data-wrap style="text-align:left;overflow-wrap:anywhere"><b>${m.file_name}</b></td><td class="fit">${schoolOf(m)}</td><td class="num fit">${mb(m.file_size)}</td><td class="fit">${nw(ymd(m.created_at))}</td><td class="fit">${m.by_name || "-"}</td>
          <td class="fit"><button class="lnk" style="min-height:24px" aria-label=${`${m.file_name} 보기`} @click=${() => void openMat(m.file_name, () => matUrl(m, false))}>보기</button></td>
          ${ed ? html`<td class="fit"><button class="btn sm" aria-label=${`${m.file_name} 내려받기`} @click=${() => void download(m)}>내려받기</button></td>` : nothing}
          ${wide ? html`<td class="fit"><button class="btn sm" aria-label=${`${m.file_name} 고치기`} @click=${() => editDialog(app, m)}>고치기</button></td>
            <td class="fit"><button class="btn sm" ?disabled=${ARC.busy} aria-label=${`${m.file_name} ${M.archived ? "다시 보이기" : "숨기기"}`} @click=${() => archive(app, m)}>${M.archived ? "다시 보이기" : "숨기기"}</button></td>
            <td class="fit"><button class="btn sm bad" ?disabled=${ARC.busy} aria-label=${`${m.file_name} 완전히 삭제`} @click=${() => purge(app, m)}>완전히 삭제</button></td>` : nothing}
          </tr>`) : html`<tr><td colspan=${6 + (ed ? 1 : 0) + (wide ? 3 : 0)} class="empty">${all.length ? "조건에 맞는 파일이 없습니다." : admin ? "파일이 없습니다." : "파일이 없습니다. 관리 권한 선생님이 올리면 여기에 보입니다."}</td></tr>`}</tbody></table></div>`}
    </div></div>
  </div>`;
}

/** 10분 주소: 보기(창 안) · 내려받기(파일 이름으로 받기) */
const matUrl = async (m: Mat, dl: boolean): Promise<string> => (await api<{ url: string }>("admMatUrl", { id: m.id, download: dl })).url;
async function download(m: Mat): Promise<void> {
  try { location.assign(await matUrl(m, true)); } catch (e) { toast(errMsg(e), "bad"); }
}
/** 숨기기·다시 보이기: 응답 동안 다시 누르지 못하게(?disabled=${ARC.busy}) */
const ARC = busyFlag();
async function archive(app: App, m: Mat): Promise<void> {
  const to = !M.archived;
  if (ARC.busy) return;
  if (to && !await ask("파일 숨기기", `[${m.file_name}] 파일을 숨길까요? 목록에서 빠지지만 삭제하지는 않습니다(관리는 '숨긴 파일 보기'에서 다시 보이게 할 수 있음).`, "숨기기")) return;
  await ARC.run(() => app.redraw(), async () => {
    try { await api("admMatArchive", { id: m.id, archived: to }); toast(to ? "숨겼습니다." : "다시 보이게 했습니다.", "ok"); } catch (e) { toast(errMsg(e), "bad"); }
    await load(app); // 다시 읽기까지 막는다(그 줄이 목록에서 빠지기 전에 다시 누르지 못하게)
  });
}
function purge(app: App, m: Mat): void {
  purgeDialog({ file: m.file_name, words: { gone: "저장소의 파일, 이 목록의 줄(학생 링크의 입학요강 목록에서도 사라집니다)", keep: "없음" }, action: "admMatPurge", body: { id: m.id }, after: () => load(app) });
}
function editDialog(app: App, m: Mat): void {
  const f = { name: m.file_name, school: m.school_name, err: "", kept: false }, base = { name: f.name, school: f.school }; // base = 창을 연 때의 값(그사이 다른 분이 바꿨으면 서버가 저장하지 않음)
  const sv = { busy: false }; // 저장 응답을 기다리는 동안(닫거나 옮기면 '저장은 끝까지 됩니다' — leave) 저장 단추를 막음
  openDialog("파일 고치기", (close, redraw, cancel) => html`<div class="db" style="display:grid;gap:10px;min-width:min(420px,80vw)">
    <label class="fld"><span>파일 이름</span><input aria-label="파일 이름" data-max="200" .value=${f.name} @input=${(e: Event) => { f.name = (e.target as HTMLInputElement).value; }}></label>
    <label class="fld"><span>학교(비우면 파일 이름에서 찾음)</span><select class="sel" aria-label="자료 학교" .value=${f.school} @change=${(e: Event) => { f.school = (e.target as HTMLSelectElement).value; }}>
      <option value="">(파일 이름에서)</option>${schoolOpts(f.school)}</select></label>
    ${f.err ? html`<div class="note" role="alert" style="color:var(--bad)">${f.err}</div>` : nothing}${moreNote(f.kept)}</div>
    <div class="df"><button class="btn" @click=${cancel}>닫기</button><button class="btn pri" ?disabled=${sv.busy} @click=${async () => {
      const more = typedMore(() => [f.name, f.school]);
      sv.busy = true; f.kept = false; redraw();
      try {
        const r = await api<{ file_name: string; school: string }>("admMatSave", { id: m.id, file_name: f.name, school: f.school, seen: { file_name: base.name, school: base.school } });
        Object.assign(base, { name: r.file_name, school: r.school }); f.err = ""; Object.assign(m, { file_name: r.file_name, school_name: r.school }); // 목록이 새로 오기 전에 바로 다시 열어도 방금 저장한 값으로(119번과 같은 꼴)
        toast("저장했습니다.", "ok"); f.kept = more(); if (!f.kept) close(); void load(app).then(() => { const x = M.rows?.find((y) => y.id === m.id); if (x && !inCond(x)) toast(GONE, "ok", { away: true }); });
      } catch (e) {
        f.err = errMsg(e);
        if (e instanceof ApiError && e.code === "conflict") { await load(app); const x = M.rows?.find((y) => y.id === m.id); f.err += ` ${takeNew(f, base, x && { name: x.file_name, school: x.school_name }, { name: "파일 이름", school: "학교" })}`; }
      } finally { sv.busy = false; redraw(); }
    }}>저장</button></div>`, { leave: savingLeave(() => sv.busy) });
}

function uploadCard(app: App): TemplateResult {
  const pick = (fs: File[]) => {
    for (const file of fs) {
      const bad = refuse(file);
      M.ups.push({ file, kind: M.kind, name: file.name, school: findSchool(file.name), state: bad ? "fail" : "", msg: bad });
    }
    app.redraw();
  };
  const ups = M.ups.filter((u) => u.kind === M.kind), ready = ups.filter((u) => u.state === "");
  return html`<div class="card" aria-label=${`${MAT_KIND_KO[M.kind]} 올리기`}><div class="cb">
    <h2 style="font-size:var(--fs-l);margin:0 0 6px">${MAT_KIND_KO[M.kind]} 올리기 <span class="note">(관리 권한)</span></h2>
    <p class="note" style="margin:0 0 8px">PDF 를 고르면 학교를 파일 이름에서 찾아 채웁니다. 다르면 고친 뒤 올리세요. 로그인한 선생님만 볼 수 있습니다.</p>
    ${filePick({ name: `${MAT_KIND_KO[M.kind]} PDF 고르기`, label: "PDF 고르기", accept: "application/pdf,.pdf", multiple: true, disabled: M.busy, hint: "20MB 까지", onFiles: pick })}
    ${ups.length ? html`<div class="tbox" style="margin-top:8px"><table class="t"><thead><tr><th>파일</th><th>크기</th><th>학교</th><th>상태</th><th>다시 보내기</th><th>빼기</th></tr></thead><tbody>
      ${ups.map((u, i) => html`<tr><td class="l">${u.name}</td><td>${mb(u.file.size)}</td>
        <td><select class="sel" aria-label=${`${i + 1}번째 파일 학교`} style="width:auto" ?disabled=${u.state !== ""} .value=${live(u.school)}
          @change=${(e: Event) => { u.school = (e.target as HTMLSelectElement).value; }}><option value="">기타(학교 없음)</option>
          ${schoolOpts(u.school)}</select></td>
        <td>${u.state === "done" ? html`<span class="chip ok">완료</span>` : u.state === "up" ? html`<span class="chip info">올리는 중</span>`
          : u.state === "fail" ? html`<span class="chip bad" title=${u.msg}>실패</span> <span class="note">${u.msg}</span>` : html`<span class="chip">대기</span>`}</td>
        <td class="fit">${u.state === "fail" ? html`<button class="btn sm" aria-label=${`${i + 1}번째 파일 다시 보내기`} ?disabled=${M.busy} @click=${() => { u.state = ""; u.msg = ""; void upload(app); }}>다시 보내기</button>` : "-"}</td>
        <td class="fit">${u.state === "" || u.state === "fail" ? html`<button class="btn sm bad" aria-label=${`${i + 1}번째 파일 빼기`} ?disabled=${M.busy} @click=${() => { M.ups = M.ups.filter((x) => x !== u); app.redraw(); }}>빼기</button>` : "-"}</td></tr>`)}
    </tbody></table></div>
    <div style="margin-top:8px;display:flex;gap:8px"><button class="btn pri" ?disabled=${M.busy || !ready.length} @click=${() => upload(app)}>${ready.length}개 올리기</button>
      ${ups.some((u) => u.state === "done" || u.state === "fail") && !M.busy ? html`<button class="btn" @click=${() => { M.ups = M.ups.filter((u) => u.state === "" || u.kind !== M.kind); app.redraw(); }}>끝난 줄 빼기</button>` : nothing}</div>` : nothing}
  </div></div>`;
}
/** 올리기를 누른 때의 작업공간 · 자료 종류로 끝까지 보낸다 — 보낼 때 화면의 것을 읽으면, 올리는 사이 탭 · 작업공간을 옮겼을 때 남은 파일이 옮긴 쪽에 들어간다(틀111) */
async function upload(app: App): Promise<void> {
  const ws = app.ws, kind = M.kind, bad: Up[] = [], list = M.ups.filter((u) => u.state === "" && u.kind === kind);
  M.busy = true;
  for (const u of list) {
    u.state = "up"; app.redraw();
    try {
      const no = refuse(u.file);
      if (no) throw new Error(no); // [다시 보내기]를 눌러도 같은 까닭이면 보내지 않음
      if (!u.path) {
        const p = await api<{ path: string; url: string }>("admMatUploadUrl", { ws, kind, size: u.file.size });
        await putFile(p.url, u.file);
        u.path = p.path;
      }
      await api("admMatAdd", { ws, kind, path: u.path, file_name: u.name, school: u.school }); // 같은 위치면 서버가 새 줄 없이 앞 등록을 알려 줌
      u.state = "done";
    } catch (e) {
      u.state = "fail"; u.msg = errMsg(e); bad.push(u);
      // 서버가 4xx 로 확실히 거절했으면 올린 위치를 잊고 [다시 보내기]는 파일부터 새로 올린다(#168 확인 검수 N7). 연결 끊김·5xx 는 같은 위치로 다시 등록
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) u.path = "";
    }
    app.redraw();
  }
  M.busy = false;
  // 안 들어간 파일은 줄에만 적으면 다른 탭 · 화면에 있을 때 모른다 — 어느 파일이 왜 안 들어갔는지 알린다
  if (bad.length) toast(`${MAT_KIND_KO[kind]} ${bad.length}개가 안 들어갔습니다. ${bad.slice(0, 3).map((u) => `[${u.name}] ${u.msg}`).join(" ")}${bad.length > 3 ? ` 그 밖에 ${bad.length - 3}개.` : ""}`, "bad");
  if (M.ws === app.ws) void load(app); else app.redraw(); // 작업공간을 옮겼으면 그 화면을 열 때 새로 받는다(지금 받으면 앞 작업공간 자리에 옮긴 쪽 목록이 들어감)
}
