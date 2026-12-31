// 수업 화면(평가 대시보드 학생 상세·학생 리포트)에서 그 학생의 작업공간 A 모의고사 성적을 읽기만 한다(문서 61).
// 점수는 모의고사 한 곳에서만 넣는다. 회차 연결 없이 학생·시험 기준으로 읽는다(서버 mockScoresOf, 성적·모의고사 열람 권한).
// 숫자는 모의고사 종합성적과 같은 계산(석차·상위 % = 시험 전체 응시자). 학기에 이은 회(평가 셈)만이 아니라 그 학생이 본 모의고사를 모두 보이므로 출처를 제목에 적고 바로가기를 둔다(실전특강 시험 = 모의고사, 총괄 결정 12-19).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { convGap, f1, fmax, fp } from "../../shared/core/mock_calc";
import { href, withQ } from "../../shared/core/route";
import { errMsg } from "../../shared/ui/ui";
import { failHere } from "../../shared/ui/net";
import type { App } from "../../shell/app";
import { can, wsName } from "../../shell/app";

interface Ex { id: number; school_year: number; round: number; title: string; date: string; in_mock_total: boolean; n: number; max: { mt: number; st: number; tot: number; conv: number } }
interface Row { exam_id: number; student_id: string; mt: number | null; st: number | null; tot: number | null; conv: number | null; rank: number | null; pct: number | null }
interface Got { at: number; data: { exams: Ex[]; rows: Row[] } | null; err: string }

const C = new Map<string, Got>();
const FRESH_MS = 60_000; // 다른 분이 모의고사에서 넣은 점수가 1분 안에 보이게

async function load(app: App, key: string, sid: string): Promise<void> {
  const g: Got = { at: Date.now(), data: null, err: "" };
  C.set(key, g);
  // 이 칸이 스스로 '불러오는 중' · 실패 한 줄을 보인다. 그리는 중에 시작한 읽기는 방금 누른 단추에 묶이지 않는다(net.ts '누름의 요청')
  try { g.data = await api<{ exams: Ex[]; rows: Row[] }>("mockScoresOf", { student_ids: [sid] }); }
  catch (e) { g.err = errMsg(e); }
  app.redraw();
}

/** 모의고사 영역이 켜져 있고 이 계정이 볼 수 있는지. me.areas 에는 권한 있는 영역만 오므로, 권한이 없거나 영역이 꺼져 있으면 칸을 그리지 않는다 */
const areaOn = (app: App) => app.me.areas.some((a) => a.workspace_id === app.ws && a.area === "scores_mock" && a.ready) && can(app, "scores_mock", "viewer");

export function mockFromScores(app: App, sid: string, name: string): TemplateResult | typeof nothing {
  if (!areaOn(app)) return nothing;
  // 이 학생의 가장 최근 시험 학년도 성적 추이(그 학생이 골라진 채). 아직 받지 못했거나 본 시험이 없으면 모의고사 첫 화면
  const toMock = () => {
    const last = [...(C.get(`${app.ws}:${sid}`)?.data?.exams ?? [])].sort((a, b) => b.school_year - a.school_year || b.round - a.round)[0];
    return last ? withQ(href(app.ws, "mock", String(last.id), "trend"), { s: sid }) : href(app.ws, "mock");
  };
  const title = html`<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:16px"><h4 style="margin:0">지금까지 본 모의고사 모두 <span class="note">${wsName(app)} 모의고사에서 입력 · 여기서는 보기만</span></h4>
    <a class="btn sm" href=${toMock()}>모의고사에서 보기</a></div>`;
  const key = `${app.ws}:${sid}`;
  const g = C.get(key);
  if (!g || Date.now() - g.at > FRESH_MS) void load(app, key, sid);
  const d = g?.data;
  return html`<div class="mr no-print">${title}
    ${g?.err ? failHere(g.err, () => { C.delete(key); app.redraw(); }) : !d ? html`<div class="loading">불러오는 중…</div>`
      : !d.exams.length ? html`<p class="note">${name} 학생이 본 모의고사가 아직 없습니다. 점수는 모의고사 › 성적 입력에서 넣습니다.</p>`
      : html`<div class="tbox" style="overflow:auto"><table class="t"><thead><tr><th>시험</th><th class="num">수학 합계</th><th class="num">과학 합계</th><th class="num">총점</th><th class="num">환산 점수</th><th class="num">환산 석차</th><th class="num">상위 %</th><th>열기</th></tr></thead>
        <tbody>${d.exams.map((e) => {
          const r = d.rows.find((x) => x.exam_id === e.id && x.student_id === sid);
          const cell = (v: number | null | undefined, mx: number) => html`<td class="num">${f1(v)}<small class="note">/${fmax(mx)}</small></td>`;
          return html`<tr><td class="l" style="white-space:nowrap"><b>${e.school_year}학년도 ${e.round}차</b> <span class="note">${e.title}</span>${e.in_mock_total ? nothing : html` <span class="chip">모의 종합 반영 안 함</span>`}</td>
            ${cell(r?.mt, e.max.mt)}${cell(r?.st, e.max.st)}${cell(r?.tot, e.max.tot)}${cell(r?.conv, e.max.conv)}
            <td class="num">${r?.rank != null ? `${r.rank} / ${e.n}명` : convGap(r, "점수 없음")}</td><td class="num">${r?.pct == null ? convGap(r, "-") : `상위 ${fp(r.pct, "-")}`}</td>
            <td><a class="btn sm" href=${href(app.ws, "mock", String(e.id), "total")} aria-label=${`${e.school_year}학년도 ${e.round}차 종합성적 열기`}>열기</a></td></tr>`;
        })}</tbody></table></div>
        <p class="note">석차·상위 %는 그 시험을 본 학생 모두(다른 센터 포함) 기준이고, 모의고사 종합성적과 같은 숫자입니다. 상위 % = 석차 ÷ 응시자 수 — 작을수록 잘한 것입니다.</p>`}
  </div>`;
}
