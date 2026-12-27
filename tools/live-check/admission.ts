// 실제 사이트 점검(63번 4절) — 화면을 누르지 않고 서버 동작을 차례로 불러 '가상시험…' 학생으로 한 바퀴 돈다.
// 단계마다 통과/실패/건너뜀 · 걸린 시간 · 서버 응답 코드만 적는다(글 내용·이름·키·세션 글자는 적지 않는다). 실패해도 다음 단계로 가고 끝에 요약.
//
//   점검:   npx deno run -A tools/live-check/admission.ts --api=<서버 주소> [--no-ai] [--year=2099] [--out=<폴더>]
//            세션 글자는 환경 변수 WHUB_LIVE_SESSION(이름은 --session-env=로 바꿈)에서만 읽는다. 명령 줄에 세션 글자를 쓰지 않는다.
//   세션:   npx deno run -A tools/live-check/admission.ts --make-session [--out=<폴더>]
//            시험용 세션 글자를 <폴더>/live-check-session.txt 에 쓰고, 실서버에 넣을 SQL(지문만, 글자 자체는 없음)을 화면에 낸다(session.sql 참고).
//   지우기: npx deno run -A tools/live-check/admission.ts --cleanup --run=<점검 번호> [--out=<폴더>]
//            그 점검이 만든 학생 번호로 지우기 SQL(<폴더>/cleanup_<번호>.sql, cleanup.sql 규칙 그대로)을 만든다. 서버에는 학생 지우기 동작이 없어 SQL 로 지운다.
//            실서버(원장님 승인 뒤): `supabase db query --linked --yes -f <폴더>/cleanup_<번호>.sql` 로 한 번에(총괄 12-09 확인) 또는 SQL 편집기에 붙여 돌림.
//            보관함 PDF 는 <폴더>/cleanup_<번호>_storage.txt 의 명령(그 점검의 가상 학생 폴더 경로만)으로 지운다 — 대시보드를 쓰지 않아도 됨.
//            --db=<시험 DB 주소>(localhost 만)를 주면 그 SQL 을 바로 돌린다 — 로컬 시험용. 실서버 DB 에는 붙지 않는다.
//
// 지키는 것: 학생 이름은 '가상시험'으로 시작. 학년도는 기본 2099(실제 학생이 없는 학년도 — 엑셀 백업도 이 학년도만 받아 가상 학생만 들어감).
// 합격 사례·입학요강 파일은 올리지 않는다(학생에 묶이지 않아 지우기 어려움). 가상 PDF 는 그 자리에서 만든다(지어낸 영어 글 한 줄).
// AI 가 꺼져 있거나 --no-ai 면 생기부 올리기도 건너뛴다 — 서버가 올리기와 함께 '글자 바꾸기' 작업을 만들고, AI 키가 없으면 올리기를 막기 때문(admission_job.ts jobReady).

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;
export interface Opts {
  api: string; session: string; ws?: string; year?: number; noAi?: boolean; out?: string; bulk?: number;
  /** 작업 기다리기: 몇 번 · 사이 몇 ms(기본 300번 × 2초 = 10분) */
  pollTries?: number; pollMs?: number; runId?: string; quiet?: boolean;
}
export type Result = "통과" | "실패" | "건너뜀";
/** ai_unchecked = AI 를 점검하지 못하고 건너뛴 단계(AI 꺼짐·--no-ai·지시문 없음) — 통과처럼 보이지 않게 요약에 따로 센다 */
export interface StepRow { no: number; name: string; result: Result; ms: number; status?: number; code?: string; note?: string; ai_unchecked?: true }
export interface Report {
  run_id: string; api_host: string; area_ready: boolean | null; ai: boolean | null; steps: StepRow[]; students: string[]; files: string[]; // files = 보관함(records) 안 경로
  ai_unchecked: number;
}

class StepErr extends Error {
  constructor(msg: string, public status?: number, public code?: string) { super(msg); }
}
class Skip extends Error {
  constructor(msg: string, public ai = false) { super(msg); }
}

/** 지어낸 한 쪽 PDF(영어 글 한 줄). 실제 학생 글 없음 */
export function fakePdf(line: string): Uint8Array {
  const text = line.replace(/[()\\]/g, " ");
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** 지시문이 없어 서버가 막은 응답인가(정확히 409 + code prompt_missing 일 때만 — 다른 409 는 실패) */
export const isPromptMissing = (status?: number, code?: string) => status === 409 && code === "prompt_missing";

const nowId = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, "0"); return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`; };
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export async function run(o: Opts): Promise<Report> {
  const ws = o.ws ?? "weiz", year = o.year ?? 2099, out = o.out ?? Deno.makeTempDirSync({ prefix: "whub-live-check-" });
  const tries = o.pollTries ?? 300, gap = o.pollMs ?? 2000, runId = o.runId ?? nowId(), bulkN = o.bulk ?? 100;
  const say = (s: string) => { if (!o.quiet) console.log(s); };
  const rep: Report = { run_id: runId, api_host: new URL(o.api).host, area_ready: null, ai: null, steps: [], students: [], files: [], ai_unchecked: 0 };
  // 학생 번호·보관함 경로는 만들 때마다 바로 적는다(중간에 끊겨도 지우기가 찾게). 같은 점검 번호로 다시 돌리거나 화면 점검(ui.mjs)과 같은 폴더를 써도
  // 앞 실행이 적은 번호를 지우지 않고 합친다(검수 K7 PR #79 높음 2 — 덮어쓰면 지우기 SQL 이 앞 학생을 놓침). 다른 점검 번호의 파일이면 멈춘다
  const idFile = `${out}/live-check-${runId}.json`;
  const saveIds = () => {
    let prev: J | null = null;
    try { prev = JSON.parse(Deno.readTextFileSync(idFile)); } catch (e) { if (!(e instanceof Deno.errors.NotFound)) throw e; }
    if (prev && prev.run_id !== runId) throw new Error(`기록 파일의 점검 번호가 ${runId} 가 아닙니다(덮어쓰지 않음).`);
    const uni = (a: unknown, b: string[]) => [...new Set([...(Array.isArray(a) ? a.map(String) : []), ...b])];
    Deno.writeTextFileSync(idFile, JSON.stringify({ run_id: runId, students: uni(prev?.students, rep.students), files: uni(prev?.files, rep.files) }, null, 1));
  };

  async function call(action: string, body: J = {}): Promise<J> {
    let res: Response;
    try {
      res = await fetch(o.api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, token: o.session, ws, ...body }) });
    } catch (_) { throw new StepErr("서버에 닿지 않음", 0, "network"); }
    let j: J = {};
    try { j = await res.json(); } catch { /* 빈 응답 */ }
    if (res.status !== 200 || j.ok === false) throw new StepErr(`${action} 응답 ${res.status}`, res.status, String(j.code ?? ""));
    return j;
  }
  async function step(name: string, fn: () => Promise<string | void>): Promise<boolean> {
    const t0 = Date.now(), no = rep.steps.length + 1;
    let row: StepRow;
    try {
      const note = await fn();
      row = { no, name, result: "통과", ms: Date.now() - t0, ...(note ? { note } : {}) };
    } catch (e) {
      if (e instanceof Skip) row = { no, name, result: "건너뜀", ms: 0, note: e.message, ...(e.ai ? { ai_unchecked: true as const } : {}) };
      // 지시문이 없어 서버가 막은 것(409 prompt_missing)은 고장이 아니라 '건너뜀(지시문 없음)'. 다른 409 는 그대로 실패(검수 #72 의견)
      else if (e instanceof StepErr && isPromptMissing(e.status, e.code)) {
        row = { no, name, result: "건너뜀", ms: Date.now() - t0, status: 409, code: e.code, note: "지시문 없음 — AI 는 점검하지 못함", ai_unchecked: true };
      } else if (e instanceof StepErr) row = { no, name, result: "실패", ms: Date.now() - t0, status: e.status, ...(e.code ? { code: e.code } : {}), note: e.message };
      else row = { no, name, result: "실패", ms: Date.now() - t0, note: "프로그램 오류: " + String((e as Error).message ?? e).slice(0, 120) };
    }
    rep.steps.push(row);
    say(`${String(no).padStart(2)} ${row.result} ${name} (${(row.ms / 1000).toFixed(1)}초${row.status != null ? `, 응답 ${row.status}` : ""}${row.code ? ` ${row.code}` : ""})${row.note ? ` — ${row.note}` : ""}`);
    return row.result === "통과";
  }
  function need(v: unknown, why: string, ai = false): asserts v { if (!v) throw new Skip(why, ai); }
  async function waitJob(get: () => Promise<J | null>): Promise<J> {
    for (let i = 0; i < tries; i++) {
      const j = await get();
      if (j && (j.status === "done" || j.status === "failed")) {
        if (j.status === "failed") throw new StepErr("작업 실패", 200, "job_failed");
        return j;
      }
      await sleep(gap);
    }
    throw new StepErr("작업이 시간 안에 끝나지 않음", 200, "timeout");
  }
  /** 생기부 올리기 세 단계(주소 → 저장소에 바로 → 등록). 돌려줌 = 파일 번호·작업 번호.
   *  반영 학기 = 2학년 2학기까지(C): 작업공간 A 생기부 기반 예상질문(영재학교용)이 이 단계 생기부만 읽는다(항목 116 (나)) */
  async function upload(sid: string, bulk: boolean): Promise<{ record_file_id: number; job_id: string }> {
    const pdf = fakePdf(`Gasang live check record ${runId}`);
    const u = await call("admUploadUrl", { student_id: sid, stage: "C", size: pdf.length });
    const put = await fetch(u.url, { method: "PUT", body: pdf.buffer as ArrayBuffer, headers: { "content-type": "application/pdf", "x-upsert": "false" } });
    await put.body?.cancel();
    if (put.status !== 200) throw new StepErr(`보관함 올리기 응답 ${put.status}`, put.status, "storage");
    rep.files.push(String(u.path)); saveIds();
    const a = await call("admRecordAdd", { student_id: sid, stage: "C", path: u.path, ...(bulk ? { bulk: true } : {}) });
    return { record_file_id: Number(a.record_file_id), job_id: String(a.job_id ?? "") };
  }

  const S: J = { ai: false };
  say(`점검 번호 ${runId} · 서버 ${rep.api_host} · 학년도 ${year}${o.noAi ? " · AI 단계 건너뜀(--no-ai)" : ""}`);

  const okMe = await step("계정·영역 확인", async () => {
    const me = await call("me");
    if (!me.user?.is_owner) throw new StepErr("원장 계정 세션이 아님(영역이 꺼져 있으면 원장만 통과)", 200, "not_owner");
    const a = (me.areas as J[]).find((x) => x.workspace_id === ws && x.area === "admission");
    rep.area_ready = a ? !!a.ready : null;
    S.center = (me.centers as J[]).find((c) => c.workspace_id === ws)?.id;
    if (!S.center) throw new StepErr("쓸 수 있는 센터가 없음", 200, "no_center");
    return `입시 영역 ${rep.area_ready ? "켜짐" : "꺼짐"}`;
  });
  if (!okMe) { say("\n계정 확인에 실패해 아무것도 만들지 않고 멈춥니다."); return rep; }
  await step("학생 등록", async () => {
    const r = await call("studentSave", { name: `가상시험${runId}-1`, center_id: S.center, school_name: "가상시험중" });
    S.sid = String(r.id); rep.students.push(S.sid); saveIds();
  });
  await step("입시 등록", async () => {
    need(S.sid, "학생이 없음");
    await call("studentTrackSave", { student_id: S.sid, school_year: year });
  });
  await step("학생 화면 열기", async () => {
    need(S.sid, "학생이 없음");
    const r = await call("admStudent", { student_id: S.sid });
    S.track = (r.regs as J[]).find((x) => x.school_year === year)?.id;
    rep.ai = !!r.ai; S.ai = !!r.ai && !o.noAi;
    if (!S.track) throw new StepErr("입시 등록 줄이 보이지 않음", 200, "no_track");
    return `AI ${r.ai ? "켜짐" : "꺼짐"}`;
  });
  await step("18MB 넘는 PDF 거절", async () => {
    need(S.track, "입시 등록이 없음");
    try { await call("admUploadUrl", { student_id: S.sid, stage: "B", size: 19 * 1024 * 1024 }); } catch (e) {
      if (e instanceof StepErr && e.status === 400) return "응답 400(거절)";
      throw e;
    }
    throw new StepErr("거절되지 않음", 200, "not_rejected");
  });
  const aiWhy = o.noAi ? "--no-ai" : "AI 꺼짐(올리기도 서버가 막으므로 건너뜀)";
  await step("생기부 PDF 올리기(작은 것)", async () => {
    need(S.track, "입시 등록이 없음"); need(S.ai, aiWhy, true);
    const r = await upload(S.sid, false);
    S.file = r.record_file_id; S.parseJob = r.job_id;
  });
  await step("원본 보기 주소(10분)", async () => {
    need(S.file, "올린 파일이 없음");
    const r = await call("admRecordUrl", { record_file_id: S.file });
    const g = await fetch(r.url);
    const head = new Uint8Array(await g.arrayBuffer()).slice(0, 5);
    if (g.status !== 200 || new TextDecoder().decode(head) !== "%PDF-") throw new StepErr(`원본 받기 응답 ${g.status}`, g.status, "view");
    return `주소 유효 ${r.seconds}초`;
  });
  await step("글자 바꾸기(AI)", async () => {
    need(S.parseJob, "작업이 없음", true);
    const j = await waitJob(async () => (await call("admJobGet", { job_id: S.parseJob })).job);
    // 가상 PDF 는 영어 한 줄이라 학생 이름이 없다 → '확인 필요'로 멈추는 것이 맞고, 내 파일이므로 [맞음, 그대로 사용]을 누른 것과 같게 한다
    if (!j.result?.owner_ask) return;
    await call("admRecordOwnerOk", { record_file_id: S.file });
    return "이름이 없어 확인 필요 → 맞음으로 확인";
  });
  await step("진단·조언(AI)", async () => {
    need(S.file && S.ai, S.file ? aiWhy : "올린 파일이 없음", true);
    const r = await call("admDiagStart", { record_file_id: S.file });
    const j = await waitJob(async () => (await call("admJobGet", { job_id: r.job_id })).job);
    S.diag = j.result?.diagnosis_id;
    if (!S.diag) throw new StepErr("진단 번호가 없음", 200, "no_diag");
    const d = await call("admDiagGet", { diagnosis_id: S.diag });
    return d.diagnosis?.has_advice ? "조언 있음" : "조언 없음(조언 지시문 확인)";
  });
  await step("진단지 3종(학부모·선생님·관리자)", async () => {
    need(S.diag, "진단이 없음");
    const n: string[] = [];
    for (const mode of ["parent", "teacher", "admin"]) {
      const r = await call("admReport", { diagnosis_id: S.diag, mode });
      n.push(`${mode} 칸 ${Object.keys(r.report ?? {}).length}`);
    }
    return n.join(" · ");
  });
  await step("지원학교 정하기(자소서 문항이 있는 학교)", async () => {
    need(S.track, "입시 등록이 없음");
    const st = await call("admSciSettings");
    const sc = (st.schools as J[]).find((x) => (x.school_year == null || x.school_year === year) && (x.questions as J[]).length);
    need(sc, "자소서 문항이 정해진 학교가 없음(설정을 만들지 않음 — 실제 설정을 바꾸지 않으려고)");
    const r = await call("admProfileSave", { track_id: S.track, target_school: sc.school_name, ver: 0 });
    S.school = sc.school_name;
    S.pver = Number(r.ver ?? 0);
  });
  await step("자소서 저장", async () => {
    need(S.pver != null && S.track, "지원학교가 없음");
    const g = await call("admEssayGet", { track_id: S.track });
    const q = (g.conf?.questions as J[] | undefined)?.[0];
    need(q, "문항이 없음");
    const lim = Number(q.limit) > 0 ? Number(q.limit) : 500;
    S.essay = { school: String(g.target ?? g.conf?.name ?? ""), label: String(q.label), text: "가상 시험 글입니다. ".repeat(Math.ceil(lim * 0.8 / 11)).slice(0, Math.floor(lim * 0.8)) };
    await call("admEssaySave", { track_id: S.track, base: g.base ?? 0, items: [{ school: S.essay.school, label: S.essay.label, content: S.essay.text }] });
  });
  for (const [kind, name] of [["help", "자소서 AI 도움받기"], ["checklist", "자소서 체크리스트"]] as const) {
    await step(`${name}(AI)`, async () => {
      need(S.essay, "자소서가 없음"); need(S.ai, aiWhy, true);
      const r = await call("admEssayAi", { track_id: S.track, school: S.essay.school, label: S.essay.label, kind, text: S.essay.text, req: `${runId}-${kind}` });
      await waitJob(async () => (await call("admEssayAiJob", { track_id: S.track, job_id: r.job_id })).job);
    });
  }
  await step("학생 링크(자소서 화면 열기·최종 제출)", async () => {
    need(S.track, "입시 등록이 없음");
    need(rep.area_ready, "영역 꺼짐 — 학생 링크는 영역이 켜져 있어야 열림");
    const l = await call("admLink", { track_id: S.track, renew: true });
    const res = await fetch(o.api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "stuHome", link: l.token }) });
    await res.body?.cancel();
    if (res.status !== 200) throw new StepErr(`학생 화면 응답 ${res.status}`, res.status, "link");
    if (!S.essay) return "자소서가 없어 제출은 안 함";
    const sb = await fetch(o.api, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "stuEssaySubmit", link: l.token, items: [] }) });
    await sb.body?.cancel();
    if (sb.status !== 200) throw new StepErr(`학생 최종 제출 응답 ${sb.status}`, sb.status, "submit");
    S.submitted = true;
    return "학생 화면 열림 · 최종 제출";
  });
  for (const [kind, name] of [["ps", "예상질문(자소서)"], ["record", "예상질문(생기부)"]] as const) {
    await step(`${name}(AI)`, async () => {
      need(S.track, "입시 등록이 없음"); need(S.ai, aiWhy, true);
      if (kind === "ps") need(S.submitted, "자소서가 최종제출이 아님(학생이 링크로 제출해야 함 — 영역이 꺼져 있으면 학생 링크가 닫힘)", true);
      if (kind === "record") need(S.file, "생기부 글이 없음");
      // 작업공간 A 생기부 기반은 기준을 고른다: 올린 생기부(2학년 2학기까지)를 읽는 영재학교용(과학고용은 3학년 1학기까지 생기부가 있어야 함)
      const basis = kind === "record" && ws !== "yonsei" ? { basis: "gifted" } : {};
      const r = await call("admIqAi", { track_id: S.track, kind, ...basis, req: `${runId}-iq-${kind}` });
      await waitJob(async () => (await call("admIqAiJob", { track_id: S.track, job_id: r.job_id })).job);
    });
  }
  await step("합불·영재학교 결과 저장", async () => {
    need(S.track, "입시 등록이 없음");
    let ver = Number(S.pver ?? 0);
    // 합불은 그 구분의 지원학교가 있어야 고를 수 있다(작업공간 A) — 가상 학교 이름으로 채운다. 과학고는 앞에서 정한 학교가 있으면 그대로
    if (ws !== "yonsei") ver = Number((await call("admProfileSave", { track_id: S.track, target_school: S.school ?? "가상시험과학고", gifted_school: "가상시험영재학교", ver })).ver);
    for (const [key, value] of [["gifted_final", "불"], ["result_1st", "합"]]) ver = Number((await call("admPassSave", { track_id: S.track, key, value, ver })).ver);
  });
  await step(`여러 명 등록 ${bulkN}줄`, async () => {
    need(S.center, "센터가 없음");
    const rows = Array.from({ length: bulkN }, (_, i) => ({ key: String(i), name: `가상시험${runId}-b${String(i + 1).padStart(3, "0")}`, center_id: S.center, school_name: "가상시험중" }));
    const r = await call("studentBulkSave", { rows, sci: true, school_year: year });
    const list = (Object.values(r).find((v) => Array.isArray(v)) ?? []) as J[];
    const saved = list.filter((x) => x.result === "saved");
    S.bulk = saved.map((x) => String(x.id));
    rep.students.push(...S.bulk); saveIds();
    if (saved.length !== bulkN) throw new StepErr(`저장 ${saved.length}/${bulkN}`, 200, "bulk_partial");
    return `저장 ${saved.length}`;
  });
  await step(`엑셀 백업(${year}학년도만)`, async () => {
    const r = await call("admBackup", { school_year: year });
    if (r.too_big) throw new StepErr(`너무 큼(약 ${r.size_mb}MB) — 나눠 받기 안내`, 200, "too_big");
    const f = `${out}/입시_백업_점검_${runId}.xlsx`;
    // 화면과 같은 엑셀 만들기(web 공용 xlsx.ts). 화면용 파일이라 타입 검사에 끌려오지 않게 주소로 불러온다
    const { xlsxBytes } = await import(new URL("../../web/src/shared/core/xlsx.ts", import.meta.url).href);
    Deno.writeFileSync(f, xlsxBytes(r.sheets ?? []));
    return `시트 ${(r.sheets ?? []).length}개 · 파일 ${f}`;
  });
  await step("일괄 진단(AI, 가상 학생 2명)", async () => {
    need(S.ai, aiWhy, true); need(S.bulk?.length >= 2, "여러 명 등록 학생이 없음");
    for (const sid of S.bulk.slice(0, 2)) {
      const u = await upload(sid, true);
      await waitJob(async () => (await call("admJobGet", { job_id: u.job_id })).job);
      const ck = await call("admRecordCheck", { record_file_id: u.record_file_id });
      if (ck.check === "ask") await call("admRecordOwnerOk", { record_file_id: u.record_file_id });
      const d = await call("admDiagStart", { record_file_id: u.record_file_id });
      await waitJob(async () => (await call("admJobGet", { job_id: d.job_id })).job);
    }
  });

  saveIds();
  const n = (r: Result) => rep.steps.filter((s) => s.result === r).length;
  rep.ai_unchecked = rep.steps.filter((s) => s.ai_unchecked).length;
  Deno.writeTextFileSync(`${out}/live-check-${runId}-report.json`, JSON.stringify(rep, null, 1));
  say(`\n요약: 통과 ${n("통과")} · 실패 ${n("실패")} · 건너뜀 ${n("건너뜀")} · 만든 가상 학생 ${rep.students.length}명`);
  say(`AI 는 점검하지 못함 ${rep.ai_unchecked}단계${rep.ai_unchecked ? " — AI 키·지시문을 넣은 뒤 다시 돌려 0 이어야 AI 까지 통과" : ""}`);
  say(`기록: ${out}/live-check-${runId}-report.json`);
  say(`지우기: npx deno run -A tools/live-check/admission.ts --cleanup --run=${runId} --out=${out}`);
  return rep;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const RUN_ID = /^[0-9A-Za-z]{1,20}$/;
/** 지우기 SQL: cleanup.sql(함수) + 이 점검이 만든 학생 번호 + 점검 번호(이름이 '가상시험<점검 번호>-' 로 시작하는 학생만). 모양이 아니면 넣지 않는다 */
export function cleanupSql(ids: string[], runId: string): string {
  const tpl = Deno.readTextFileSync(new URL("./cleanup.sql", import.meta.url));
  const ok = ids.filter((x) => UUID.test(x));
  if (!ok.length) throw new Error("지울 학생 번호가 없습니다.");
  if (!RUN_ID.test(runId)) throw new Error("점검 번호 모양이 다릅니다(영문·숫자 20자 이하).");
  return tpl.replace("'{}'::uuid[] -- ← 학생 번호들", `array[${ok.map((x) => `'${x}'`).join(", ")}]::uuid[]`).replace("'' -- ← 점검 번호", `'${runId}'`);
}
/**
 * 보관함 PDF 지우기 명령(Supabase CLI). 그 점검의 가상 학생 폴더('<학생 번호>/…pdf')인 경로만 — 다른 경로는 넣지 않는다.
 * 명령 모양은 Supabase CLI 안내(storage rm, ss:/// 주소, --experimental) 기준이며 이 PC 에는 CLI 가 없어 돌려 보지 못했다(미확인 — 먼저 ls 로 확인).
 */
export function storageCmds(ids: string[], files: string[]): string[] {
  const mine = new Set(ids.filter((x) => UUID.test(x)));
  return files.filter((p) => /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+\.pdf$/.test(p) && mine.has(p.slice(0, 36)))
    .map((p) => `supabase storage rm --linked --experimental "ss:///records/${p}"`);
}

async function sha256(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
}

if (import.meta.main) {
  const arg = (k: string) => Deno.args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const flag = (k: string) => Deno.args.includes(`--${k}`);
  // 기본 저장 위치는 새 임시 폴더(저장소 폴더에 세션 글자·백업 파일이 떨어지지 않게)
  const out = arg("out") ?? (flag("cleanup") ? "" : Deno.makeTempDirSync({ prefix: "whub-live-check-" }));
  if (flag("make-session")) {
    const tok = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0")).join("");
    Deno.writeTextFileSync(`${out}/live-check-session.txt`, tok);
    console.log(`세션 글자를 ${out}/live-check-session.txt 에 썼습니다(공유·커밋 금지, 끝나면 지움).`);
    console.log(`session.sql 의 '<지문>' 자리에 넣을 값: ${await sha256(tok)}`);
  } else if (flag("cleanup")) {
    const id = arg("run");
    if (!id || !out) throw new Error("--run=<점검 번호> 와 --out=<점검 때 쓴 폴더> 가 필요합니다.");
    const saved = JSON.parse(Deno.readTextFileSync(`${out}/live-check-${id}.json`));
    const ids = saved.students as string[];
    const text = cleanupSql(ids, id);
    const f = `${out}/cleanup_${id}.sql`, fs = `${out}/cleanup_${id}_storage.txt`;
    Deno.writeTextFileSync(f, text);
    const cmds = storageCmds(ids, (saved.files ?? []) as string[]);
    Deno.writeTextFileSync(fs, [
      "# 보관함 PDF 지우기(이 점검의 가상 학생 폴더만). 먼저 ls 로 경로를 확인한 뒤 한 줄씩. 실서버는 원장님 승인 뒤.",
      "# 예: supabase storage ls --linked --experimental \"ss:///records/<학생 번호>/\"", ...cmds, ""].join("\n"));
    console.log(`지우기 SQL: ${f} (학생 ${ids.length}명). 실서버는 원장님 승인 뒤 \`supabase db query --linked --yes -f ${f}\` 로 한 번에 돌리거나 SQL 편집기에 붙여 돌립니다.`);
    console.log(`보관함 PDF: ${fs} (${cmds.length}줄, 가상 학생 폴더만). 결과의 unlisted_fake_students 가 0 이 아니면 목록에 없는 가상 학생이 남은 것(지우지 않음 — 확인).`);
    console.log("점검 계정 지우기: 마지막 점검을 지운 뒤 SQL 맨 끝의 안내(session.sql 2번)대로.");
    const db = arg("db");
    if (db) {
      // 시험 DB 확인은 공통 규칙 한 곳(tests/local/db_local.mjs, #169 검수 Rv169 지적 6): 주소를 postgres.js 와 같은 방식으로 읽어 판정하고,
      //   클라이언트를 만든 뒤 첫 접속 전에 그 클라이언트가 쓸 값(sql.options)을 한 번 더 본다
      const { envBad, optionsBad, urlBad } = await import("../../tests/local/db_local.mjs");
      const bad: string[] = [...urlBad("--db", db), ...envBad({ ...Deno.env.toObject(), SUPABASE_DB_URL: "" })];
      if (bad.length) throw new Error(`--db 는 내 PC 시험 DB(localhost)만 됩니다(${bad.join(" · ")}).`);
      const { default: postgres } = await import("postgres");
      const sql = postgres(db, { prepare: false, max: 1, onnotice: () => {} });
      const late: string[] = optionsBad((sql as unknown as { options: unknown }).options);
      if (late.length) { await sql.end({ timeout: 0 }); throw new Error(`--db 는 내 PC 시험 DB(localhost)만 됩니다(${late.join(" · ")}).`); }
      try { const r = await sql.unsafe(text).simple(); console.log(JSON.stringify(r.at(-1))); } finally { await sql.end(); }
    }
  } else {
    const api = arg("api");
    if (!api) throw new Error("--api=<서버 주소> 가 필요합니다.");
    const env = arg("session-env") ?? "WHUB_LIVE_SESSION";
    const session = Deno.env.get(env) ?? "";
    if (!session) throw new Error(`세션 글자를 환경 변수 ${env} 에 넣어 주세요.`);
    const rep = await run({ api, session, noAi: flag("no-ai"), year: arg("year") ? Number(arg("year")) : undefined, out, bulk: arg("bulk") ? Number(arg("bulk")) : undefined });
    if (rep.steps.some((s) => s.result === "실패")) Deno.exitCode = 1;
  }
}
