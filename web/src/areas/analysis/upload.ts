// 엑셀(시트) 업로드(원본 L1388~L1485, C-25·B-14~B-16): 지금 시험의 문항·총평·작성자를 파일에서 찾아 미리보기 → 적용(화면 문항 통째로 바꿈) → 업로드 전으로 되돌리기.
// 읽기: .xlsx = shared/core/xlsx_read(4-C, 외부 도구 없음), CSV·TSV = paper_calc.parseDelimited(원본과 대조). 찾기 = paper_calc.extractExam(원본과 대조).
// 일부러 다름: 옛 .xls(바이너리)는 읽지 못한다(원본은 CDN SheetJS) — xlsx 나 CSV 로 다시 저장해 올리도록 알린다.
import { html, nothing, type TemplateResult } from "lit-html";
import { readXlsx } from "../../shared/core/xlsx_read";
import { type Extracted, extractExam, FIELD_LABEL, parseDelimited, type Sheet, toQuestions, uploadRequired } from "../../shared/core/paper_calc";
import { errMsg, toast } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { A, schoolOf } from "./state";
import { dropDraft, E, touched } from "./editor";

export const UP = { open: false, name: "", info: "", err: "", plan: null as Extracted | null, undoDirty: false };

/** 파일 → 시트 목록(원본 readSheets) */
export async function readSheets(f: File): Promise<Sheet[]> {
  if (/\.xls$/i.test(f.name)) throw new Error("옛 엑셀(.xls)은 열 수 없습니다. 엑셀에서 .xlsx 또는 CSV 로 다시 저장해 올려 주세요.");
  if (/\.xlsx$/i.test(f.name)) {
    const sheets = await readXlsx(new Uint8Array(await f.arrayBuffer()));
    return sheets.map((s) => ({ name: s.name, grid: s.rows.map((r) => r.map((c) => String(c ?? ""))) }));
  }
  const text = (await f.text()).replace(/^﻿/, "");
  return [{ name: f.name, grid: parseDelimited(text, /\.tsv$/i.test(f.name) ? "\t" : ",") }];
}

const reqNames = () => uploadRequired(E.layout, E.level).map((k) => FIELD_LABEL[k]);

async function pick(app: App, input: HTMLInputElement): Promise<void> {
  const f = input.files?.[0];
  input.value = "";
  if (!f) return;
  Object.assign(UP, { open: true, name: f.name, info: "읽는 중…", err: "", plan: null });
  app.redraw();
  try {
    const r = extractExam(await readSheets(f), { layout: E.layout, level: E.level, schoolName: schoolOf()?.name ?? "", grade: A.grade, year: A.year, sem: A.sem, period: A.period });
    if (r.errors.length && !r.qs.length && !r.comment) { UP.err = `넣을 수 없습니다\n${r.errors.join("\n")}`; UP.info = ""; }
    else if (!r.qs.length && !r.comment && !r.author) { UP.err = `읽을 내용이 없습니다\n제목 줄에 ${reqNames().join(", ")} 열이 있는지, 지금 고른 시험의 행이 있는지 확인하세요.`; UP.info = ""; }
    else { UP.plan = r; UP.info = ""; }
  } catch (e) { UP.err = errMsg(e); UP.info = ""; }
  app.redraw();
}

function apply(app: App): void {
  const p = UP.plan;
  if (!p) return;
  E.upUndo = { rows: E.rows.map((r) => ({ ...r })), comment: E.comment, author: E.author, memo: E.memo };
  UP.undoDirty = E.dirty;
  if (p.qs.length) E.rows = toQuestions(E.layout, p.qs);
  if (p.comment) E.comment = p.comment;
  if (p.author) E.author = p.author;
  touched(); UP.open = false; UP.plan = null;
  toast(`${p.qs.length ? p.qs.length + "문항" : ""}${p.comment ? (p.qs.length ? "과 " : "") + "총평" : ""}을 넣었습니다. 확인 후 저장하세요.`);
  app.redraw();
}

/** ↶ 업로드 전으로 되돌리기(B-16) */
export function undoUpload(app: App): void {
  const u = E.upUndo;
  if (!u) return;
  Object.assign(E, { rows: u.rows, comment: u.comment, author: u.author, memo: u.memo, upUndo: null, dirty: UP.undoDirty });
  if (!E.dirty) dropDraft(); else touched();
  toast("업로드 전 내용으로 되돌렸습니다.");
  app.redraw();
}

/** 파일 고르기 단추 + 숨은 파일 칸 */
export function uploadButton(app: App, label: string, disabled: boolean): TemplateResult {
  return html`<label class="btn ${disabled ? "dis" : ""}" aria-disabled=${disabled}>${label}
    <input type="file" accept=".xlsx,.xls,.csv,.tsv" style="display:none" ?disabled=${disabled} aria-label="엑셀(시트) 파일 고르기" @change=${(e: Event) => void pick(app, e.target as HTMLInputElement)}></label>`;
}

/** 업로드 상자(B-15): 안내·미리보기·[다른 파일 선택][닫기][적용] */
export function uploadBox(app: App): TemplateResult | typeof nothing {
  if (!UP.open) return nothing;
  const sc = schoolOf()?.name ?? "", p = UP.plan;
  return html`<div class="an-up" aria-label="엑셀 업로드">
    <div><b>엑셀(.xlsx) 또는 CSV 파일</b>로 지금 시험(${sc} ${A.grade}학년 ${A.sem}학기 ${A.period})의 문항을 한꺼번에 넣습니다.<br>
      반드시 <b>${reqNames().join(" · ")}</b> 열이 있어야 합니다.${E.layout === "english" ? " 문항 내용·비고 열은 있으면 함께 들어갑니다(없어도 됨)." : " 비고 열은 있으면 함께 들어갑니다."}
      총평(코멘트)·작성자는 열로 있거나 표 아래 '총평'·'작성자' 행으로 있으면 함께 들어갑니다.<br>
      <span class="note">학교·학기·중간/기말·학년 열이 있으면 지금 시험에 해당하는 행만 골라 넣습니다. 적용하면 지금 문항이 바뀌며, <b>저장</b>을 눌러야 최종 저장됩니다.</span></div>
    <div style="margin-top:8px;white-space:pre-line">${UP.info}${UP.err ? html`<span class="err">${UP.err}</span>` : nothing}
      ${p ? html`<b>미리보기</b> · ${UP.name}<br>문항 <b>${p.qs.length}개</b>${p.qs.length ? "" : " (문항은 그대로 둡니다)"} · 총평 <b>${p.comment ? "있음" : "없음"}</b> · 작성자 <b>${p.author || "없음"}</b>
        <br><span class="note">읽은 시트: ${p.used.join(", ")}</span>${p.errors.length ? html`<br><span style="color:var(--warn)">${p.errors.join("\n")}</span>` : nothing}` : nothing}</div>
    <div class="an-tools" style="margin:10px 0 0">${uploadButton(app, "다른 파일 선택", false)}<span class="sp"></span>
      <button class="btn" @click=${() => { UP.open = false; UP.plan = null; app.redraw(); }}>닫기</button>
      <button class="btn pri" ?disabled=${!p} @click=${() => apply(app)}>적용</button></div>
  </div>`;
}
