// 분석 › 설정 › 일괄 가져오기(관리, 원본 구글시트 기록 가져오기 L2015~L2101, C-26·B-40, Q-11): 파일 여러 개(.xlsx 시트마다·CSV)를
// 문항 파일/총평 파일로 자동 구분(classify) → 과목은 파일 이름에서 추정 → 미리 보기(buildImport, 원본과 대조) → 30시험씩 서버(anaImport, 관리 권한 검사).
// 구글에 저장하지 않는다(파일을 읽기만). 같은 시험이면 문항 교체·총평 덮어씀, 바뀌기 전 내용은 직전 저장본으로 남김(일부러 다름).
// 미리 보기 때 보던 시험의 판(저장 표시 · 번호)을 같이 보내, 그사이 다른 분이 고친 시험은 서버가 그 시험만 빼고 넣는다 → 빠진 시험을 표시하고 알림 하나.
// 학교 명부에 없는 학교가 있으면 가져오지 않는다(학교 추가는 원장만, 검수 L-4 — 원본은 새로 만들었음). 서버도 같은 검사.
import { href, withQ } from "../../shared/core/route";
import { html, nothing, type TemplateResult } from "lit-html";
import { live } from "lit-html/directives/live.js";
import { api } from "../../shared/core/api";
import { buildImport, classify, type ImportFile, type ImportGroup } from "../../shared/core/paper_calc";
import { errMsg, toast } from "../../shared/ui/ui";
import { card } from "../../shared/ui/card";
import { filePick } from "../../shared/ui/file_pick";
import { accessOf, type App } from "../../shell/app";
import { A, activeSubjects, centerName, layoutOf, loadBoot, loadList, type PaperItem, schoolsOf } from "./state";
import { newCodes } from "./offlist";
import { withMemoAsk } from "./memo_ask";
import { readSheets } from "./upload";
import { pressEnd } from "../../shared/ui/leave_wait";
import { confirmP } from "./dlg";
import { josa } from "../../shared/core/josa";

interface IFile extends ImportFile { guessed: boolean }
// center = 미리 보기를 만든 센터. 센터를 바꾸면 앞 센터의 학교 목록으로 만든 미리 보기는 버린다(#161 두 번째 확인 검수 중간 1 과 같은 꼴)
const IM = { files: [] as IFile[], plan: null as null | ReturnType<typeof buildImport>, added: [] as string[], info: "", busy: false, center: 0 as number | string, seen: new Map<string, { id: number; ver: number }>(), blocked: [] as string[] };
const keyOf = (subject: string, year: number, school: string, grade: number, sem: number, term: string) => [subject, year, school, grade, sem, term].join("|");
const nameOf = (g: ImportGroup) => `${g.subject} ${g.school} ${g.year % 100}년 ${g.semester}학기 ${g.term} ${g.grade}학년`;
/** 가져올 시험들의 지금 판(미리 보기 때 한 번): 학년도 × 과목마다 시험 목록 */
async function seenOf(center: number | string, groups: ImportGroup[]): Promise<typeof IM.seen> {
  const out: typeof IM.seen = new Map();
  await Promise.all([...new Map(groups.map((g) => [`${g.subject}|${g.year}`, g])).values()].map(async (g) => {
    const r = await api<{ papers: PaperItem[] }>("anaList", { center_id: center, school_year: g.year, subject: g.subject });
    for (const p of r.papers) out.set(keyOf(g.subject, g.year, p.school, p.grade, p.semester, p.period), { id: p.id, ver: p.ver });
  }));
  return out;
}

async function pick(app: App, list: File[]): Promise<void> {
  IM.files = []; IM.plan = null; IM.info = ""; IM.blocked = [];
  const subs = activeSubjects().map((s) => s.name);
  for (const f of list) {
    let sheets;
    try { sheets = await readSheets(f); } catch (e) { toast(errMsg(e), "bad"); continue; }
    for (const sh of sheets) {
      const name = sheets.length > 1 || /\.(xlsx|xls)$/i.test(f.name) ? `${f.name} - ${sh.name}` : f.name;
      const subj = subs.find((x) => name.includes(x)) ?? "";
      IM.files.push({ name, subject: subj, guessed: !!subj, kind: classify(sh.grid), grid: sh.grid });
    }
  }
  for (const f of IM.files) if (!f.subject) {
    const prefix = f.name.split(" - ")[0];
    const sib = IM.files.find((x) => x !== f && x.subject && x.name.split(" - ")[0] === prefix);
    f.subject = sib ? sib.subject : A.subject || subs[0] || "";
    if (sib) f.guessed = true;
  }
  app.redraw();
}

async function preview(app: App): Promise<void> {
  const center = A.center, files = IM.files;
  IM.plan = null; IM.info = ""; IM.blocked = []; IM.busy = true; app.redraw();
  try {
    const r = buildImport(files, new Set(schoolsOf().map((s) => s.name)), (s) => layoutOf(s));
    const seen = await seenOf(center, r.groups);
    if (center !== A.center || files !== IM.files) return; // 기다리는 동안 센터나 파일을 바꿈
    IM.center = center; IM.seen = seen; IM.plan = r; IM.added = newCodes(r.groups.filter((g) => !r.newSchools.includes(g.school)) /* 명부에 없는 학교는 학교급을 몰라 목록과 견줄 수 없다 */, (n) => schoolsOf().find((s) => s.name === n)?.level ?? "");
    const bySubj = new Map<string, { e: number; q: number }>();
    for (const g of r.groups) { const x = bySubj.get(g.subject) ?? { e: 0, q: 0 }; x.e++; x.q += g.questions?.length ?? 0; bySubj.set(g.subject, x); }
    const years = [...new Set(r.groups.map((g) => g.year))].sort().join(", ");
    const big = r.groups.filter((g) => (g.questions?.length ?? 0) > 40);
    IM.info = `${josa(centerName(), "으로")} · ${[...bySubj].map(([k, v]) => `${k} 시험 ${v.e}개·문항 ${v.q}개`).join(" / ")} · 총평 ${r.cn}개 · 학년도 ${years}` +
      (r.newSchools.length ? `\n학교 명부에 없는 학교 ${r.newSchools.length}곳(${r.newSchools.join(", ")}) — 관리 › [센터·학교·선생님]에서 먼저 넣어야 가져올 수 있습니다` : "") +
      (big.length ? `\n문항 40개 넘는 시험 ${big.map((g) => `${g.school} ${g.year % 100}년 ${g.semester}학기 ${g.term} ${g.grade}학년(${g.questions!.length})`).join(", ")} — 같은 시험이 두 번 들어갔는지 확인` : "") +
      (r.whys.length ? `\n건너뜀 ${r.whys.length}행 — 읽지 못한 칸이 있어 넣지 않습니다` : "");
  } catch (e) { IM.plan = null; IM.info = ""; toast(errMsg(e), "bad"); } finally { IM.busy = false; app.redraw(); }
}

/** 선택 목록에 없던 값: 센터가 정해진 관리는 문항에만 들어가고 목록에는 붙지 않는다(서버 anaImport) */
const addedText = (app: App): string => accessOf(app, "analysis")?.center_ids ? `선택 목록에 없는 값 ${IM.added.length}개(문항에만 들어가고 목록에는 더하지 않음)` : `선택 목록에 새로 더해지는 값 ${IM.added.length}개`;

async function runImport(app: App): Promise<void> {
  const all = IM.plan?.groups ?? [], c = IM.center, ws = app.ws; // 여러 번에 나눠 보내는 사이 작업공간을 옮겨도 끝까지 처음 작업공간에
  if (!all.length || IM.busy || c !== A.center) return;
  const skip = IM.plan?.whys.length ?? 0, add = IM.added.length ? `${addedText(app)}: ${IM.added.slice(0, 10).join(", ")}${IM.added.length > 10 ? ` 외 ${IM.added.length - 10}개` : ""}\n` : "";
  if (!(await confirmP("가져오기 실행", `${add}${skip ? `읽지 못한 ${skip}행은 넣지 않습니다. ` : ""}${josa(centerName(), "으로")} 시험 ${all.length}개를 가져옵니다. 같은 시험의 기존 문항은 교체됩니다. 진행할까요?`, "가져오기"))) return;
  IM.busy = true; IM.blocked = []; app.redraw();
  let done = 0, qs = 0;
  try {
    for (const subject of [...new Set(all.map((g) => g.subject))]) {
      const list: ImportGroup[] = all.filter((g) => g.subject === subject);
      for (let i = 0; i < list.length; i += 30) {
        const part = list.slice(i, i + 30);
        const r = await withMemoAsk((memo_ok) => api<{ exams: number; questions: number; blocked?: { at: number; by: string }[] }>("anaImport", { ws, center_id: c, subject, memo_ok,
          groups: part.map((g) => { const p = IM.seen.get(keyOf(g.subject, g.year, g.school, g.grade, g.semester, g.term)); return { ...g, base: p?.ver ?? 0, base_id: p?.id ?? 0 }; }) }).finally(pressEnd)); // 나눠 보내는 일이라 화면을 옮겼어도 묻는다(앞 묶음만 들어간 채 멈추지 않게)
        if (!r) throw new Error("적어 둔 메모를 남기려고 그만두었습니다.");
        for (const b of r.blocked ?? []) IM.blocked.push(`${nameOf(part[b.at])}${b.by ? ` (${b.by})` : ""}`);
        done += r.exams; qs += r.questions; IM.info = `가져오는 중… ${done}/${all.length}`; app.redraw();
      }
    }
    IM.info = `완료: 시험 ${done}개, 문항 ${qs}개를 가져왔습니다.`; IM.plan = null;
    if (IM.blocked.length) toast(`${IM.blocked.length}개 시험은 그사이 다른 분이 고쳐 가져오지 않았습니다`, "", { keep: true }); // 파일은 남겨 [미리 보기]부터 다시 할 수 있게
    else { IM.files = []; toast("가져오기를 마쳤습니다.", "ok"); }
  } catch (e) { IM.info = `${done}/${all.length} 시험까지 가져온 뒤 멈췄습니다: ${errMsg(e)}`; toast(errMsg(e), "bad"); } finally { IM.busy = false; }
  await Promise.all([loadBoot(app), loadList(app, true)]);
}

export function importBox(app: App): TemplateResult {
  if ((IM.plan || IM.blocked.length) && !IM.busy && IM.center !== A.center) { IM.plan = null; IM.info = ""; IM.blocked = []; }
  // 파일 이름에 다른 센터 이름이 들어 있으면 그 센터 자료로 보인다고 알린다(센터 이름은 서버가 주는 목록 — 코드에 적지 않음)
  const other = (name: string) => A.boot?.centers.find((c) => c.id !== A.center && !!c.name && name.includes(c.name));
  const subs = activeSubjects().map((s) => s.name);
  return card("기록 가져오기", html`<div class="note">기출 문항 기록(문항 · 총평) 파일용입니다. 학생 점수는 <a class="lnk" href=${withQ(href(app.ws, "naesin", "input"), { c: A.center })}>성적 입력</a>에서 엑셀 칸을 붙여넣습니다.</div>
    <div class="an-tools">${filePick({ name: "가져올 파일 고르기", accept: ".xlsx,.csv,.tsv", multiple: true, onFiles: (fs) => pick(app, fs) })}
      <button class="btn" ?disabled=${!IM.files.length || IM.busy} @click=${() => void preview(app)}>미리 보기</button>
      <button class="btn pri" ?disabled=${!IM.plan?.groups.length || !!IM.plan?.newSchools.length || IM.busy} @click=${() => void runImport(app)}>가져오기 실행</button></div>
    ${IM.files.map((f, i) => !f.kind ? html`<div class="note">－ ${f.name} · 학교·학기·중간/기말·학년 제목 줄이 없어 건너뜀 (분석 보고서 탭 등)</div>`
      : html`<div><span class="chip ok">읽음</span> ${f.name} · ${f.kind === "question" ? "문항" : "총평"} ${f.grid.length - 1}행 · 과목
        <select class="sel" style="width:auto" aria-label=${`${f.name} 과목`} ?disabled=${IM.busy} @change=${(e: Event) => { IM.files[i].subject = (e.target as HTMLSelectElement).value; IM.files[i].guessed = true; IM.plan = null; IM.info = ""; IM.blocked = []; app.redraw(); }}>
          ${subs.map((x) => html`<option .selected=${live(x === f.subject)}>${x}</option>`)}</select>
        ${f.guessed ? nothing : html`<span style="color:var(--warn)">← 과목 확인</span>`}
        ${other(f.name) ? html`<span style="color:var(--warn)">← ${other(f.name)!.name} 자료로 보여요. ${other(f.name)!.name} 센터에서 가져오세요</span>` : nothing}</div>`)}
    ${IM.info ? html`<div style="margin-top:8px;white-space:pre-line">${IM.plan ? html`<b>미리 보기</b> (아직 저장되지 않았습니다. 내용이 맞으면 <b>가져오기 실행</b>을 누르세요)<br>` : nothing}${IM.info}${IM.plan?.whys.length ? html`<details open><summary>건너뛰는 ${IM.plan.whys.length}행</summary><div class="note" style="max-height:200px;overflow:auto">${IM.plan.whys.map((w) => html`<div>${w}</div>`)}</div></details>` : nothing}</div>` : nothing}
    ${IM.plan && IM.added.length ? html`<div class="callout al-in" style="margin-top:8px" data-testid="im-added"><div><b>${addedText(app)}</b> — 잘못 적은 값이면 파일을 고쳐 다시 고르세요<div class="note" style="max-height:200px;overflow:auto">${IM.added.map((t) => html`<div>${t}</div>`)}</div></div></div>` : nothing}
    ${IM.blocked.length ? html`<div class="note" style="margin-top:8px"><b>그사이 다른 분이 고쳐 가져오지 않은 시험</b> — 지금 내용을 확인한 뒤 가져오려면 [미리 보기]부터 다시 하세요</div>
      ${IM.blocked.map((x) => html`<div><span class="chip warn">안 가져옴</span> ${x}</div>`)}` : nothing}`,
    `엑셀(.xlsx)·CSV 파일 여러 개 → ${josa(centerName(), "으로")} 들어갑니다`);
}
