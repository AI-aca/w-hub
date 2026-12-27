// 화면 점검(ui.mjs)의 단계 본문 — 차례대로 화면을 열고 누른다. 틀(단계 기록·사진·요청 막기)은 ui.mjs, 순수 부분은 ui_lib.mjs.
// 모든 서버 요청은 ui.mjs 가 건 요청 막기(ui_lib.mjs decideRequest)를 지난다 — 여기서 무엇을 눌러도 이 점검이 만든 가상 학생 밖은 바뀌지 않는다.
import { join } from "node:path";
import { essayText, fakePdf, fileLabel, UUID } from "./ui_lib.mjs";

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** h = ui.mjs run() 이 넘기는 도구(page·step·act·shoot·…)와 상태(S·rep). 들어가지 못하면 멈춘다(아무것도 만들지 않음) */
export async function runSteps(h) {
  const { page, o, S, rep, ws, web, year, prefix, runId, out, stamp, say, step, act, goto, fresh, settle, shoot, need, Skip, first, saveIds, actionOf } = h;
  const admOn = () => !!S.me?.areas?.find((a) => a.workspace_id === ws && a.area === "admission" && a.ready);
  const needAdm = () => need(admOn(), "입시 영역이 꺼져 있음(--open-closed 를 주면 이 브라우저에서만 열어 점검)");
  const aiOk = () => { need(o.ai, "AI 단계는 --ai 를 줄 때만(요금)", true); need(rep.ai, "AI 꺼짐(서버에 AI 키 없음)", true); };
  /** 입시 목록(위 띠 생기부·자소서·면접·지원·합격 = record·essay·interview·apply)을 열고 점검 학년도 + 점검 번호로 좁힌다 */
  async function narrowList(menu = "record") {
    await goto(menu);
    await page.getByLabel("입시 학년도", { exact: true }).selectOption(String(year));
    await page.getByLabel("학생 검색").fill(prefix);
    await sleep(300);
  }
  const myRow = () => page.locator(".content .tbox table.t tbody tr").filter({ hasText: `${prefix}1` }).first();
  const addFile = (p) => { if (typeof p === "string" && p && !rep.files.includes(p)) rep.files.push(p); saveIds(); };
  async function loadStudent() {
    const j = await act("admStudent", () => fresh("admission", S.sid));
    rep.ai = !!j.ai;
    S.track = (j.regs ?? []).find((x) => x.school_year === year)?.id ?? S.track;
    S.diag = (j.diagnoses ?? [])[0]?.id ?? S.diag;
    return j;
  }


    await step("login", "세션으로 들어가기·홈", async () => {
      await page.goto(web, { waitUntil: "domcontentloaded" });
      await page.locator("header.top, .gate, h1").first().waitFor({ timeout: 30_000 });
      if (await page.getByRole("heading", { name: "로그인", exact: true }).count()) throw new Error("로그인 화면이 나옴(세션이 인정되지 않음 — 만료·지문 확인)");
      await page.locator("header.top").waitFor();
      await settle();
      need(S.me, "계정 정보(me)를 받지 못함");
      if (!S.me.user?.is_owner) throw new Error("원장 계정 세션이 아님");
      S.center = (S.me.centers ?? []).find((c) => c.workspace_id === ws) ?? null;
      await shoot("홈", "virtual");
      return `입시 영역 ${rep.area_ready ? "켜짐" : "꺼짐"}${rep.area_opened_in_browser ? "(이 브라우저에서만 엶)" : ""}`;
    });
    if (!S.me) { say("들어가지 못해 멈춥니다(아무것도 만들지 않음)."); return; }

    await step("student", "학생 등록(학생 › + 학생 등록)", async () => {
      if (o.reuse) throw new Skip("--reuse 로 이미 있는 가상 학생을 씀");
      need(S.center, "쓸 수 있는 센터가 없음");
      await goto("students", "new");
      await page.getByRole("heading", { name: "학생 등록" }).waitFor();
      await page.locator('input[name="name"]').fill(`${prefix}1`);
      const cs = page.locator('select[name="center_id"]');
      if (await cs.count()) await cs.selectOption({ label: S.center.name });
      await page.locator('input[name="school_name"]').fill(`${prefix}중`);
      await shoot("등록_입력");
      const j = await act("studentSave", () => page.getByRole("button", { name: "저장", exact: true }).click());
      if (!UUID.test(String(j.id))) throw new Error("학생 번호를 받지 못함");
      S.sid = String(j.id); rep.students.push(S.sid); saveIds();
      await page.getByRole("heading", { name: `${prefix}1` }).waitFor();
      await shoot("등록_뒤");
    });

    await step("track", `입시 등록(${year}학년도)`, async () => {
      need(S.sid, "학생이 없음");
      await goto("students", S.sid);
      const card = page.getByLabel("학생 구분");
      if (!(await card.textContent()).includes(`입시 ${year}학년도`)) {
        await card.getByLabel("영재학교·과학고 입시 학년도").fill(String(year));
        await act("studentTrackSave", () => card.getByRole("button", { name: "입시 관리 대상으로 등록" }).click());
        await card.getByText(`입시 ${year}학년도`).first().waitFor();
      }
      await shoot("입시등록_뒤");
    });

    await step("adm_student", "입시 › 학생 한 명", async () => {
      needAdm(); need(S.sid, "학생이 없음");
      await loadStudent();
      need(S.track, `${year}학년도 입시 등록 줄이 없음`);
      await page.getByLabel("학생 정보").waitFor();
      await shoot("입시_학생");
      return `AI ${rep.ai ? "켜짐" : "꺼짐"}`;
    });

    await step("upload", "생기부 올리기·진단(AI)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음"); aiOk();
      await goto("admission", S.sid);
      await page.getByRole("button", { name: /^(생기부 업데이트|첫 생기부 업로드)$/ }).click();
      const box = page.getByLabel("생기부 업로드");
      await box.getByLabel("반영 학기").selectOption("B");
      await box.getByLabel("생기부 PDF").setInputFiles({ name: `${prefix}생기부.pdf`, mimeType: "application/pdf", buffer: fakePdf(`Gasang live check record ${runId}`) });
      await shoot("올리기_칸");
      // 보관함 위치는 서버가 올리기 주소와 함께 준다(admUploadUrl → { path }). 받자마자 기록 파일에 적는다(지우기 명령의 보관함 목록)
      const got = page.waitForResponse((r) => actionOf(r.request()) === "admUploadUrl", { timeout: 120_000 }).then((r) => r.json(), () => null);
      await box.getByRole("button", { name: "업로드하고 진단하기" }).click();
      addFile((await got)?.path);
      const job = page.getByLabel("작업 진행");
      await job.waitFor();
      await shoot("진행_표시");
      const states = { done: job.getByText("끝났습니다"), stop: job.getByText("멈췄습니다") };
      let end = await first({ ...states, ask: job.getByText("확인 필요") }, 15 * 60_000);
      if (end === "ask") { // 가상 PDF 는 영어 한 줄이라 학생 이름이 없다: 내 파일이므로 맞다고 하고 이어서 진단
        await shoot("이름_확인_필요");
        await page.getByRole("button", { name: "맞음, 그대로 사용" }).first().click();
        await act("admRecordOwnerOk", () => page.getByRole("dialog").getByRole("button", { name: "맞음, 그대로 사용" }).click());
        await act("admDiagStart", () => page.locator('[data-act="record-diag"]').first().click());
        end = await first(states, 15 * 60_000);
      }
      await shoot("진행_끝");
      if (end !== "done") throw new Error(end === "stop" ? "진단 작업이 멈춤(화면 안내 확인)" : "진단 작업이 15분 안에 끝나지 않음");
      await loadStudent();
      need(S.diag, "진단 이력이 없음");
    });

    await step("report", "진단 결과표 3종(학부모용·선생님용·관리자용)", async () => {
      needAdm(); need(S.sid, "학생이 없음");
      if (!S.diag) await loadStudent();
      need(S.diag, "진단이 없음(생기부 올리기·진단을 먼저 — AI 필요)");
      const seen = [];
      for (const [m, t] of [["parent", "학부모용"], ["teacher", "선생님용"], ["admin", "관리자용"]]) {
        await act("admReport", () => fresh("admission", S.sid, "report", String(S.diag), m), 60_000);
        await shoot(`진단결과표_${t}`);
        seen.push(t);
      }
      return seen.join(" · ");
    });

    await step("school", "지원학교 정하기(자소서 문항이 있는 학교)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음");
      const st = await act("admSciSettings", () => fresh("essay", "settings"));
      const sc = (st.schools ?? []).find((x) => (x.school_year == null || x.school_year === year) && (x.questions ?? []).length);
      need(sc, "자소서 문항이 정해진 학교가 없음(설정을 만들지 않음 — 실제 설정을 바꾸지 않으려고)");
      S.school = sc.school_name;
      await narrowList("apply");
      await myRow().getByRole("button", { name: /입시 정보$/ }).click();
      const d = page.getByRole("dialog", { name: "입시 정보" });
      await d.getByLabel("과학고 지원학교").fill(S.school);
      await shoot("입시정보_창");
      await act("admProfileSave", () => d.getByRole("button", { name: "저장", exact: true }).click());
      await d.waitFor({ state: "detached" });
      await shoot("합격링크_뒤");
    });

    await step("essay", "자소서 쓰기·저장(편집창)", async () => {
      needAdm(); need(S.school, "지원학교가 없음");
      await act("admEssayGet", () => fresh("admission", S.sid, "essay", String(S.track)));
      const tas = page.locator(".ps-main textarea.ps-ta");
      const n = await tas.count();
      need(n, "쓰는 칸이 없음");
      // 칸마다 그 칸의 제한 글자 수(세부 항목이면 그 항목, 아니면 문항 전체 — 화면 글자 세기 '/ N자')의 90%로 채운다(AI 도움받기 하한 60% 위)
      const limits = await tas.evaluateAll((els) => els.map((ta) => {
        const c = ta.closest(".ps-part")?.querySelector(".ps-cnt") ?? ta.closest(".ps-main")?.querySelector(".ps-row .ps-cnt");
        const m = (c?.textContent ?? "").match(/\/\s*([\d,]+)자/);
        return m ? Number(m[1].replace(/,/g, "")) : 0;
      }));
      for (let i = 0; i < n; i++) await tas.nth(i).fill(essayText(prefix, limits[i]));
      await shoot("자소서_쓰기");
      await page.getByRole("button", { name: "저장하기" }).click();
      const d = page.getByRole("dialog", { name: "자소서 저장" });
      await act("admEssaySave", () => d.getByRole("button", { name: "저장", exact: true }).click());
      await page.locator(".toast").filter({ hasText: "저장했습니다." }).first().waitFor();
      await shoot("자소서_저장뒤");
      S.essay = true;
      return `칸 ${n} · 제한 ${limits.map((x) => x || "없음").join("/")}`;
    });

    await step("essay_ai", "자소서 AI 도움받기(AI)", async () => {
      needAdm(); need(S.essay, "자소서가 없음"); aiOk();
      await goto("admission", S.sid, "essay", String(S.track));
      await page.getByRole("tablist", { name: "오른쪽 칸" }).getByRole("tab", { name: "AI 도움받기" }).click();
      // 서버가 거절하면(글이 짧음 409 등) 10분 기다리지 않고 바로 실패로 적는다
      await act("admEssayAi", () => page.getByRole("button", { name: "AI 도움받기", exact: true }).click());
      await page.getByLabel(/AI 도움받기 결과|도움받기 결과/).first().waitFor({ timeout: 10 * 60_000 });
      await shoot("AI_도움받기");
    });

    await step("iq", "예상질문 화면(+ 생기부 기반 만들기 — AI)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음");
      await goto("admission", S.sid, "interview", String(S.track));
      await page.getByRole("tablist", { name: "예상질문 종류" }).waitFor();
      await shoot("예상질문");
      if (!o.ai || !rep.ai || !S.diag) return `만들기 안 누름(${!o.ai ? "--ai 없음" : !rep.ai ? "AI 꺼짐" : "생기부 글 없음"})`;
      await page.getByRole("tablist", { name: "예상질문 종류" }).getByRole("tab", { name: /생기부/ }).click();
      const make = page.getByRole("button", { name: "만들기", exact: true });
      if (await make.isDisabled()) throw new Error("만들기 단추가 꺼져 있음(화면 안내 확인)");
      await make.click();
      // 확인 창의 '만들기'만 누른다(창 이름으로 찾음 — 다른 창의 단추를 누르지 않게)
      const dg = page.getByRole("dialog", { name: /예상질문 만들기$/ });
      await act("admIqAi", () => dg.getByRole("button", { name: "만들기", exact: true }).click());
      await page.getByRole("button", { name: "다시 만들기", exact: true }).waitFor({ timeout: 10 * 60_000 });
      await shoot("예상질문_만든뒤");
      return "생기부 기반 만듦";
    });

    await step("pass", "합불 고르기(합격·링크 › 과학고 1차 합)", async () => {
      needAdm(); need(S.track, "입시 등록이 없음"); need(S.school, "지원학교가 없음(합불은 지원학교가 있어야 고를 수 있음)");
      await narrowList("apply");
      await act("admPassSave", () => myRow().locator("select.pass").first().selectOption("합"));
      await shoot("합불_뒤");
    });

    await step("bulk", "여러 명 등록(3줄 · 입시 등록까지)", async () => {
      need(S.center, "센터가 없음");
      await goto("students", "new");
      await page.locator(".head .tabs a", { hasText: "여러 명" }).click();
      const form = page.getByRole("form").or(page.locator(".content")).first();
      const bc = form.getByLabel("기본 센터");
      if (await bc.count()) await bc.selectOption({ label: S.center.name });
      // 줄마다 붙은 이름표('1번째 줄 이름')로 찾는다(왼쪽 '이름·학교 검색' 칸과 헷갈리지 않게)
      for (let i = 0; i < 3; i++) await page.getByLabel(`${i + 1}번째 줄 이름`, { exact: true }).fill(`${prefix}b${String(i + 1).padStart(3, "0")}`);
      const sci = form.getByLabel("영재학교·과학고 입시 등록까지 함께");
      if (admOn() && await sci.count()) { await sci.check(); await form.getByLabel("입시 학년도").fill(String(year)); }
      await shoot("여러명_입력");
      const j = await act("studentBulkSave", () => form.getByRole("button", { name: "등록", exact: true }).click(), 60_000);
      const saved = (j.results ?? []).filter((x) => x.result === "saved" && UUID.test(String(x.id)));
      rep.students.push(...saved.map((x) => String(x.id))); saveIds();
      await settle();
      await shoot("여러명_뒤");
      if (saved.length !== 3) throw new Error(`저장 ${saved.length}/3`);
      return "저장 3";
    });

    await step("lists", `입시 네 목록(생기부·자소서·면접·지원·합격, ${year}학년도 · 점검 번호 검색)`, async () => {
      needAdm();
      for (const [m, v] of [["record", "생기부"], ["essay", "자소서"], ["interview", "면접"], ["apply", "지원합격"]]) { await narrowList(m); await shoot(`목록_${v}`); }
    });

    await step("tabs", "입시 왼쪽 화면(일괄·합격 사례·입학요강·입시 설정·사용 안내)", async () => {
      needAdm();
      const seen = [];
      // 일괄·합격 사례는 열릴 때 끝나지 않은 작업을 이어 가려 한다 — 남의 작업이면 요청 막기가 막고 '막음'으로 적힌다
      for (const [p, t] of [["bulk", "일괄"], ["exemplars", "합격사례"], ["materials", "입학요강"], ["settings", "입시설정"], ["guide", "사용안내"]]) {
        await goto("admission", p);
        await sleep(1500);
        await shoot(`화면_${t}`, p === "guide" ? "virtual" : "strict");
        seen.push(t);
      }
      return seen.join(" · ");
    });

    await step("backup", `엑셀 백업(이 브라우저 요청만 ${year}학년도)`, async () => {
      needAdm();
      await goto("apply", "settings"); // 입시 전체 백업은 지원·합격 설정(항목 117)
      await page.getByRole("button", { name: "엑셀로 내보내기 (백업)" }).click();
      const d = page.getByRole("dialog", { name: "엑셀로 내보내기 (백업)" });
      await shoot("백업_확인창", "strict");
      const dl = page.waitForEvent("download", { timeout: 120_000 }).then((x) => ({ x }), (e) => ({ e }));
      const j = await act("admBackup", () => d.getByRole("button", { name: "내려받기" }).click(), 120_000);
      if (j.too_big) throw new Error(`백업이 커서 나눠 받으라는 안내(${j.size_mb}MB / 한도 ${j.limit_mb}MB) — 점검 학년도에 큰 자료가 있음`);
      const w = await dl;
      if (w.e) throw w.e;
      const f = join(out, `입시_백업_점검_${runId}_${stamp}.xlsx`);
      await w.x.saveAs(f);
      return `파일 ${fileLabel(f)}`;
    });

    // 이미 열린 영역: 보기만(실제 자료). 본문은 제목만 남기고 가린다. 영역 첫 화면·왼쪽 메뉴로 들어가 머리 제목으로 그 화면이 맞는지 본다. 꺼져 있으면 건너뜀
    const areaReady = (a) => !!S.me?.areas?.find((x) => x.workspace_id === ws && x.area === a && x.ready);
    const headText = async () => (await page.locator("main .head").first().innerText({ timeout: 30_000 }).catch(() => "")).replace(/\s+/g, " ");
    const view = (k, name, area, open, title) => step(k, name, async () => {
      need(areaReady(area), `${area} 영역이 꺼져 있음(메뉴에 없음 — 보기 건너뜀)`);
      await open();
      if (await page.getByRole("heading", { name: "로그인", exact: true }).count()) throw new Error("로그인 화면으로 돌아감");
      const h = await headText();
      if (!h.includes(title)) throw new Error(`다른 화면이 열림(머리 제목에 '${title}' 없음)`);
      await shoot(name.replace(/[ ›·]+/g, "_"), "strict");
      return `머리 제목 '${title}' 확인`;
    });
    /** 수업: 영역 첫 화면(화면이 학기를 골라 수업 현황으로 감). 과정·학기가 없으면 설정 화면이 나오므로 건너뜀 */
    const openClass = async () => {
      await goto("class");
      await page.waitForURL(/#\/[^/]+\/class\/\d+\//, { timeout: 15_000 }).catch(() => {});
      await settle();
      need(/#\/[^/]+\/class\/\d+\//.test(page.url()), "수업 과정·학기가 없음(설정 화면 — 보기 건너뜀)");
    };
    await view("v_students", "학생 목록", "students", () => goto("students"), "학생");
    await view("v_class", "실전특강 › 수업 현황", "class", openClass, "수업 현황");
    await view("v_weekly", "실전특강 › 평가 대시보드", "scores_weekly", async () => {
      await openClass();
      await page.locator("aside").getByRole("link", { name: "평가 대시보드" }).first().click();
      await settle();
    }, "평가 대시보드");
    await view("v_mock", "모의고사", "scores_mock", () => goto("mock"), "모의고사");
    await view("v_naesin", "내신 › 성적", "scores_naesin", () => goto("naesin"), "내신");
    await view("v_analysis", "내신 › 기출 분석", "analysis", () => goto("naesin", "qinput"), "문항 입력");
}
