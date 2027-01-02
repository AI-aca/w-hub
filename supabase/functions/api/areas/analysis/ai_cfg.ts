// 분석 › 시험지 사진·PDF 올려 분석(항목 150) — 작업공간 설정(0037)과 한글 변환 전용 내려받기 자료.
//   anaAiSubjectsSave(관리, 센터 제한 없는 관리만): AI 분석 대상 과목(총괄 결정 11 — 보기는 anaAiReady 의 subjects).
//   anaUnitNotes(열람)·anaUnitNoteSave(관리, 센터 제한 없는 관리만): 단원 설명(원장님 프롬프트 63줄 — 선택 목록과 같은 권한 규칙).
//   anaAiHwpx(열람): 한글 변환 전용 분석(mode hwpx)의 원문 본문·그림 위치 + 쪽 그림 10분 주소(lib/exam_ai_hx.ts — 확정한 시험 없이).
import { log } from "../../lib/audit.ts";
import { defineAction } from "../../lib/registry.ts";
import { fail, str } from "../../lib/util.ts";
import { textIn } from "../../lib/paper_scope.ts";
import { aiSubjectOk, aiSubjects } from "../../lib/exam_ai_cfg.ts";
import { runDocs } from "../../lib/exam_ai_hx.ts";
import { AREA, runOf } from "../../lib/exam_ai_run.ts";
import { directPage, viewUrl } from "../../lib/exam_ai_store.ts";
import { josa } from "../../lib/josa.ts";

const levelIn = (v: unknown): "중" | "고" => (v === "중" || v === "고" ? v : fail("학교급은 중 또는 고 입니다."));
const wideOnly = (centerIds: unknown, what: string) => { if (centerIds) fail(`${josa(what, "은")} 전체 센터가 같이 쓰므로 원장님이나 전체 센터를 맡은 관리 권한만 바꿀 수 있습니다.`, 403, "forbidden"); };

export default [
  defineAction({
    // AI 분석 대상 과목 저장(관리): subjects = 과목 이름 글자들(과목 이름에 들어 있으면 대상). reset = 설정을 지워 기본값으로.
    //   subject · on · all(화면에 보이는 과목 이름들) = 과목 하나만 켜고 끔: 지금 저장된 목록에서 그 과목만 바꾼다(두 분이 다른 과목을 같이 눌러도 둘 다 남음)
    name: "anaAiSubjectsSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      wideOnly(access!.center_ids, "AI 대상 과목");
      await tx`select pg_advisory_xact_lock(hashtext(${`ana-ai-subjects|${ws}`}))`;
      if (b.reset === true) await tx`delete from exam_analysis.ai_settings where workspace_id = ${ws}`;
      else {
        const names = (v: unknown) => {
          if (!Array.isArray(v)) fail("대상 과목 목록이 올바르지 않습니다.");
          return [...new Set((v as unknown[]).map((x) => textIn(x, 20, "과목 이름")).filter(Boolean))];
        };
        let list: string[];
        if (b.subject != null) {
          const one = textIn(b.subject, 20, "과목 이름"), cur = await aiSubjects(tx, ws);
          if (!one || typeof b.on !== "boolean") fail("켜거나 끌 과목이 올바르지 않습니다.");
          list = [...new Set([...names(b.all ?? []), ...cur.subjects, ...cur.base, one])].filter((n) => (n === one ? b.on : aiSubjectOk(cur.subjects, n)));
        } else list = names(b.subjects);
        if (!list.length) fail("대상 과목을 하나 이상 고르세요(모두 끄려면 AI 지시문을 비워 두면 됩니다).");
        if (list.length > 30) fail("대상 과목은 30개까지입니다.");
        await tx`insert into exam_analysis.ai_settings (workspace_id, subjects, updated_by, updated_at) values (${ws}, ${tx.json(list as never)}, ${me.email}, now())
          on conflict (workspace_id) do update set subjects = excluded.subjects, updated_by = excluded.updated_by, updated_at = now()`;
      }
      const now = await aiSubjects(tx, ws);
      await log(tx, me.email, "시험지 분석 AI 대상 과목 저장", { subjects: now.subjects, set: now.set }, ws, AREA);
      return { ok: true, ...now };
    },
  }),

  defineAction({
    // 단원 설명 보기(열람): 과목·학교급의 단원 이름 → 설명
    name: "anaUnitNotes", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b }) => {
      const rows = await tx`select name, note from exam_analysis.unit_notes where workspace_id = ${ws} and subject = ${str(b.subject, 20)} and level = ${levelIn(b.level)} order by name`;
      return { ok: true, notes: Object.fromEntries(rows.map((r) => [r.name as string, r.note as string])) };
    },
  }),

  defineAction({
    // 단원 설명 저장(관리, 칸을 벗어나면 자동 저장): 빈 설명이면 지운다. 단원 이름은 선택 목록에 있는 것만
    //   from = 화면이 고치기 전에 본 글. 그사이 다른 분이 바꿨으면 쓰지 않고 conflict 와 지금 글을 준다(바뀐 기록에는 글자 수만 남아 덮으면 되찾을 수 없다). from 이 없으면(새로 고치지 않은 화면) 전처럼 저장
    name: "anaUnitNoteSave", who: { area: AREA, need: "admin" },
    run: async ({ tx, ws, me, body: b, access }) => {
      wideOnly(access!.center_ids, "단원 설명");
      const subject = str(b.subject, 20), level = levelIn(b.level), name = str(b.name, 60), note = textIn(b.note, 500, "단원 설명");
      const [u] = await tx`select 1 from exam_analysis.codes where workspace_id = ${ws} and kind = 'unit' and subject = ${subject} and level = ${level} and name = ${name}`;
      if (!u) fail("선택 목록에 없는 단원입니다. 목록을 다시 열어 주세요.", 404, "not_found");
      if (typeof b.from === "string") {
        await tx`select pg_advisory_xact_lock(hashtext(${`ana-unit-note|${ws}|${subject}|${level}|${name}`}))`; // 아직 없는 줄은 잠글 수 없어 이름으로 잠근다
        const [cur] = await tx`select note from exam_analysis.unit_notes where workspace_id = ${ws} and subject = ${subject} and level = ${level} and name = ${name} for update`;
        const now = (cur?.note as string | undefined) ?? "";
        if (now !== b.from.trim() && now !== note) return { ok: true, conflict: true, name, note: now };
      }
      if (note) {
        await tx`insert into exam_analysis.unit_notes (workspace_id, subject, level, name, note, updated_by) values (${ws}, ${subject}, ${level}, ${name}, ${note}, ${me.email})
          on conflict (workspace_id, subject, level, name) do update set note = excluded.note, updated_by = excluded.updated_by, updated_at = now()`;
      } else await tx`delete from exam_analysis.unit_notes where workspace_id = ${ws} and subject = ${subject} and level = ${level} and name = ${name}`;
      await log(tx, me.email, "문항 분석 단원 설명 저장", { subject, level, chars: note.length }, ws, AREA);
      return { ok: true, name, note };
    },
  }),

  defineAction({
    // 한글 변환 전용 내려받기 자료(열람): 원문 본문(docs)·문항 번호·그림 위치 + 쪽 그림 주소(10분, 스캔 PDF 옛 길의 쪽은 PDF 원본 주소 + pdf_no)
    name: "anaAiHwpx", who: { area: AREA, need: "viewer" },
    run: async ({ tx, ws, body: b, access }) => {
      const r = await runOf(tx, ws, access!, b.run_id);
      if (!["review", "confirmed"].includes(r.status)) fail("아직 시험지 원문을 다 읽지 않았습니다.", 409, "bad_state");
      return await runDocs(tx, r.id, directPage);
    },
    after: async (x) => {
      const o = x as { pages: Record<string, string> };
      const signed = new Map(await Promise.all([...new Set(Object.values(o.pages))].map(async (p) => [p, await viewUrl(p)] as const)));
      const { pages, ...rest } = o;
      return { ok: true, ...rest, urls: Object.fromEntries(Object.entries(pages).map(([k, p]) => [k, signed.get(p)])) };
    },
  }),
];
