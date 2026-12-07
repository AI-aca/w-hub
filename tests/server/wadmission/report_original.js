// 생기부분석(School-Record) 화면 index.html(7f88baf, sha256 c1960629c1a3925f1a333c1e07fd1e2950eae5ee338df25cd9166078f7308b34) 의 진단지 그리기 부분 — 손대지 않고 그대로 떼어 온 것(대조 시험 전용).
// 284·286~287·430·433·1391~1392·1408~1527 줄. 만든 것: tests/server/wadmission/make_report_original.mjs.
// 대역: $('#main') = 글자를 받는 상자, api = 넘겨준 진단 한 건, centerLogo = 로고 대신 글자(그림은 비교하지 않음). 누르기 동작(단추)은 돌지 않는다.
// deno-lint-ignore-file
let __app = null, __data = null;
const $ = (s) => (s === "#main" ? __app : {});
const api = async () => __data;
const centerLogo = (n) => ["LOGO", String(n || "")];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TERM_UP = { A: '1-2까지', B: '2-1까지', C: '2-2까지' };
const TERM_KO = { A: '1학년 2학기', B: '2학년 1학기', C: '2학년 2학기' };
const exList = (a) => (Array.isArray(a) ? a : []).map((t) => String(t ?? '').replace(/\s*[(（]\s*합격자\s*기록\s*사례\s*[)）]/g, '').replace(/\s*[(（]\s*학교에\s*개설된\s*것\s*중에서\s*[)）]/g, '').replace(/\s*[(（][^()（）]*(?:\d{4}\s*[.\-\/년]|\d{1,2}\s*월|\d{1,2}\s*일|\d+\s*시간)[^()（）]*[)）]/g, '').replace(/\s{2,}/g, ' ').trim()).filter((t) => t && !/\d{4}\s*[.\-\/]\s*\d{1,2}|(?:19|20)\d\d\s*(?:년|학년도)|\d{1,2}\s*월\s*\d{1,2}\s*일/.test(t) && !/[가-힣]{2,}(?:초등학교|중학교|고등학교|대학교)/.test(t));
const sch = (v) => String(v || '').trim().replace(/\s+/g, ' ').replace(/중학교$/, '중');
const XCAT = { 4: 'clubs', 5: 'all_awards', 6: 'sci_awards', 7: 'math_research', 8: 'sci_research', 9: 'books_mathsci', 10: 'seteuk_math', 11: 'seteuk_sci', 12: 'behavior_gifted', 13: 'career', 14: 'interest_activity', 15: 'rec_math', 16: 'rec_sci', 17: 'rec_info', 18: 'study_proactive', 19: 'group_project', 20: 'debate', 21: 'help_share', 22: 'leadership', 23: 'rule_comply', 25: 'books_general', 28: 'officer_roles', 29: 'peer_good' };
const xClean = (t) => String(t || '').replace(/\s*[(（\[][^)）\]]*\d{4}\s*[.\-\/년]\s*\d{1,2}[^)）\]]*[)）\]]/g, '').replace(/\d{4}\s*[.\-\/]\s*\d{1,2}\s*[.\-\/]\s*\d{1,2}\.?/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.])/g, '$1').trim();
async function viewResult(aid, mode = 'parent') {
  const app = $('#main'); app.innerHTML = '<div class="card">불러오는 중…</div>';
  const { analysis: a, student: stu } = await api('getAnalysis', { analysisId: aid });
  const s = a.scores_json, adv = a.advice_json, g = s.gate;
  const adm = mode === 'admin', par = mode === 'parent';
  const fname = `[리포트] ${stu.name} ${sch(stu.school)} ${TERM_KO[a.stage]}까지${mode === 'teacher' ? ' 교사용' : ''}`.replace(/\s+/g, ' ');
  const areaNames = ['학업역량', '진로적합성', '인성'];
  const pub = (t) => { const x = adm ? String(t ?? '') : String(t ?? '').replace(/\s*[(（\[]?\s*(?:최대\s*)?[+＋]\s*\d+(?:\.\d+)?\s*점\s*[)）\]]?/g, '').trim(); return par ? x.replace(/\s*[(（\[]?\s*(?:연결\s*)?항목\s*\d+(?:\s*[·,~、및과와]\s*\d+)*\s*번?\s*[)）\]]?/g, '').trim() : x; };
  const T = (t) => esc(pub(t));
  const pc1 = (c, m) => (Math.max(0, c) / m * 100).toFixed(1) + '%';
  const remOf = (i) => s.items.filter((x) => x.area === i + 1).reduce((t, x) => t + x.remaining, 0);
  const rows = [0, 1, 2].map((i) => ({ name: '영역 ' + (i + 1) + ' · ' + areaNames[i], cur: s.areaCurrent[i], max: s.areaMax[i], rem: remOf(i) }));
  const bar = (r, tot) => { const c = Math.max(0, r.cur), p1 = c / r.max * 100, p2 = Math.min(r.rem, r.max - c) / r.max * 100;
    return `<div class="ar ${tot ? 'tot' : ''}"><div class="ar-h"><b>${r.name}</b><span class="ar-n"><em>${r.cur}</em> / ${r.max}점</span></div>
      <div class="trk"><i class="a" style="width:${p1}%"></i><i class="b" style="left:${p1}%;width:${p2}%"></i></div>
      <div class="ar-f"><span>달성 ${Math.round(p1)}%</span><span>남은 학기에 최대 +${r.rem}점</span><span>만점까지 ${r.max - c}점</span></div></div>`; };
    const cell = (i) => { const mx = i.no === 30 ? 0 : i.max; const pct = mx > 0 ? Math.max(0, i.current) / mx * 100 : 0;
    return `<div class="cell ${i.status}${!par && XCAT[i.no] ? ' xp' : ''}" data-no="${i.no}"><div class="ct">${i.no}. ${esc(i.title)}</div><div class="cv">${adm ? `<b>${i.current}</b><span>${i.no === 30 ? '점 (감점)' : '/ ' + mx + '점'}</span>` : mx > 0 ? `<b>${pct.toFixed(1)}</b><span>%</span>` : `<b style="font-size:16px">${i.status === 'penalized' ? '감점 발생' : '감점 없음'}</b>`}</div><div class="mb"><i style="width:${pct}%"></i></div></div>`; };
  const grp = [[1, 12, 0], [13, 18, 1], [19, 30, 2]].map(([lo, hi, ai]) => `<div class="grp"><div class="sub"><b>영역 ${ai + 1} · ${areaNames[ai]}</b><span>${s.areaCurrent[ai]} / ${s.areaMax[ai]}점</span></div><div class="cells">${s.items.filter((x) => x.no >= lo && x.no <= hi).map(cell).join('')}</div></div>`).join('');
  const gateSum = (x) => { const MS = /수학|과학|물리|화학|생명|지구/; let ms = 0, ob = 0, oc = 0; (x.belowA || []).forEach((t) => { const p = String(t).trim().split(/\s+/), gr = p[p.length - 1], sub = p.slice(1, -1).join(' '); if (MS.test(sub)) ms++; else if (gr === 'B') ob++; else oc++; }); return [ms && `수학·과학 B 이하 ${ms}개`, ob && `수학·과학 외 B ${ob}개`, oc && `수학·과학 외 C 이하 ${oc}개`].filter(Boolean).join(' / '); };
  const gateHtml = g ? `<div class="gate ${g.status}"><b class="t">${g.status === 'fail' ? '위기' : g.status === 'warn' ? '주의 (B 2개)' : '현재 통과'}</b>
    <div>${esc(g.status === 'fail' ? '내신 기준에서 위기 단계입니다. 남은 학기 성취도 관리가 가장 중요합니다.' : g.message)}</div>
    <div class="muted" style="margin-top:4px;font-size:14px">반영 과목 ${g.counted}개</div>
    <div style="margin-top:4px;font-size:14px"><b>B 이하 과목:</b> ${g.belowA?.length ? esc(g.belowA.join(', ')) : '없음 (전 과목 A)'}</div>
    ${gateSum(g) ? `<ul class="tight"><li>${esc(gateSum(g))}</li></ul>` : ''}</div>` : '';
  // 점수 링: 현재(진한 색) + 남은 학기 최대(연한 색) + 목표 눈금
  const R = 78, C = 2 * Math.PI * R, pc = Math.max(0, s.currentTotal) / 400, pb = Math.max(pc, Math.min(1, s.bestCaseTotal / 400)), tg = Math.min(1, s.targetScore / 400);
  const ta = tg * 2 * Math.PI, tx1 = 94 + (R - 9) * Math.cos(ta), ty1 = 94 + (R - 9) * Math.sin(ta), tx2 = 94 + (R + 9) * Math.cos(ta), ty2 = 94 + (R + 9) * Math.sin(ta);
  const ring = `<div class="ring"><svg viewBox="0 0 188 188"><defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#06b6d4"/><stop offset="1" stop-color="#10b981"/></linearGradient></defs>
    <circle cx="94" cy="94" r="${R}" fill="none" stroke="#dbe7ee" stroke-width="15"/>
    <circle cx="94" cy="94" r="${R}" fill="none" stroke="#a7e8d3" stroke-width="15" stroke-dasharray="${pb * C} ${C}" stroke-linecap="round"/>
    <circle cx="94" cy="94" r="${R}" fill="none" stroke="url(#rg)" stroke-width="15" stroke-dasharray="${pc * C} ${C}" stroke-linecap="round"/>
    <line x1="${tx1}" y1="${ty1}" x2="${tx2}" y2="${ty2}" stroke="#0f172a" stroke-width="3" stroke-linecap="round"/></svg>
    <div class="c"><span>현재 점수</span><b>${s.currentTotal}</b><span>/ 400점</span></div></div>`;
  const hero = `<div class="hero">${ring}<div class="hs">
    <div><span>목표 ${s.targetScore}점까지 <small style="font-size:11.5px">(3-1학기 생기부 기준)</small></span><b>${s.gapToTarget > 0 ? s.gapToTarget + '점 부족' : '달성'}</b></div>
    <div><span>남은 학기 최대 도달</span><b>${s.bestCaseTotal}점</b></div>
    <div><span>반영 학기</span><b class="sm">${TERM_KO[a.stage]}까지 반영</b></div>
    <div><span>최대 도달 시 지원 구간</span><b class="sm">${esc(s.bestCaseBand)}</b></div></div></div>
    <div class="lg2" style="margin-top:8px"><span><i style="background:#10b981"></i>현재 점수</span><span><i style="background:#a7e8d3"></i>남은 학기 최대 도달</span><span><i style="background:#0f172a"></i>목표 점수 위치</span></div>`;
  const itm = (no) => s.items.find((y) => y.no === no);
  const adviceItems = adv ? `
    <div class="sum">${T(adv.summary)}</div>
    <div class="sub"><b>우선 보완 항목별 방법</b><small>우선순위 순</small></div>
    ${(adv.itemAdvice || []).filter((x) => x.no !== 27).slice(0, 6).map((x) => { const it = itm(x.no); return `<div class="adv"><div class="ar2"><b>${par ? '' : x.no + '. '}${esc(x.title)}</b>${it ? (adm ? `<span class="w">현재 ${it.current}/${it.max}점 · 최대 +${it.remaining}점</span>` : it.max > 0 ? `<span class="w">달성 ${pc1(it.current, it.max)}</span>` : '') : ''}</div><div>${T(x.advice)}</div>
      ${exList(x.examples).length ? `<div class="ex"><b>합격자 기록 사례</b><div class="chips">${exList(x.examples).map((e) => `<span>${esc(e)}</span>`).join('')}</div></div>` : ''}</div>`; }).join('')}`
    : `<p class="muted">조언을 만들지 못했습니다. <button id="reAdv" class="ghost noprint">다시 만들기</button></p>`;
  const act = (t, i) => typeof t === 'string'
    ? `<div class="ac"><div class="n">${i + 1}</div><div><b>${T(t)}</b></div></div>`
    : `<div class="ac"><div class="n">${i + 1}</div><div><div class="ar2"><b>${T(t.what)}</b>${!par && t.why && T(t.why).trim() ? `<span class="w">${T(t.why)}</span>` : ''}</div>${t.how ? `<div class="h">${T(t.how)}</div>` : ''}</div></div>`;
  const chk = (r) => (r.checks || []).length ? `<div class="sub"><b>학기 말 점검</b></div><ul class="wn">${r.checks.map((c) => `<li>${T(c)}</li>`).join('')}</ul>` : '';
  const terms = adv ? (adv.roadmap || []) : [];
  const newRm = terms.length > 0 && terms[0] && terms[0].actions === undefined && terms[0].what !== undefined; // 새 형식: 학기 구분 없는 우선순위 목록
  const task = (t, i) => `<div class="ac"><div class="n">${i + 1}</div><div><div class="ar2"><b>${T(t.what)}</b><span style="display:flex;gap:6px;flex-shrink:0">${t.term === '매 학기' ? '<span class="w">매 학기</span>' : String(t.term).split(' · ').map((x) => `<span class="w">권장 ${esc(x)}</span>`).join('')}</span></div>${t.how ? `<div class="h">${T(t.how)}</div>` : ''}${!par && t.why ? `<div class="h" style="color:var(--sub);font-size:12.5px">${esc(t.why)}</div>` : ''}</div></div>`;
  const termCard = (r) => `<div class="rt"><div class="rt-h"><span class="pill">${esc(r.term)}학기</span>${r.focus ? `<span class="f">${T(r.focus)}</span>` : ''}</div>${(r.actions || []).map(act).join('')}</div>${chk(r)}`;
  const [clSrc, clAlt] = centerLogo(stu.center_name);
  const head3 = () => `<div class="rh"><div class="rh-c">생활기록부 진단 리포트</div><img class="rlogo" src="${clSrc}" alt="${clAlt}"></div>`;
  const foot = (n, m) => `<div class="pf"><span>${m || '생활기록부 진단 · ' + esc(stu.name)}</span><span></span></div>`;

  const rmNote = '<p class="muted" style="margin:2px 0 8px;font-size:13px">대회·활동 이름은 예시이며 학교마다 개설 여부가 다릅니다. 합격을 보장하지 않습니다.</p>';
  const gateNote = g ? `<div class="gate ${g.status}" style="margin-top:0"><b>가장 먼저: 남은 학기 전 과목 올A 관리</b><br>남은 학기(${esc(g.remainingTerms.join(', '))})는 수학·과학 B 1개도 안 되고, 그 외 과목도 B 3개 이상 또는 C 1개 이상이면 서류 평가에서 불리해질 가능성이 높습니다.</div>` : '';
  // 감점 주의는 AI 문장 대신 점수표(감점형 항목)에 근거한 고정 문구만 쓴다.
  const penaltyLines = [[[24], '무단(미인정) 결석·지각·조퇴가 생기지 않도록 출결을 관리하십시오.'], [[30], '학교폭력·징계 관련 기록이나 인성 결함을 지적하는 표현(예: 이기적, 산만함, \'~하려는 노력이 필요함\')이 생기부에 기재되지 않도록 학교생활을 관리하십시오.']].filter(([nos]) => nos.some((n) => itm(n))).map(([, t]) => t);
  const blk = (title, small, lines) => (lines.length ? `<div class="sub"><b>${title}</b><small>${small}</small></div><ul class="wn">${lines.map((t) => `<li>${T(t)}</li>`).join('')}</ul>` : '');
  const penalty = blk('감점 주의', '지켜야 할 점수', penaltyLines);
  const rmHead = `<div class="sec" style="margin-top:4px">${par ? '⑤' : '⑥'} ${newRm ? '남은 학기 실행 계획 (우선순위 순)' : '남은 학기별 실행 계획 추천'}</div>${rmNote}${newRm ? '<p class="muted" style="margin:0 0 8px;font-size:13px">권장 학기는 점수가 반영되는 학기 안에서 앞 학기부터 배정했습니다. 순서대로 실행하되, 학교 일정에 맞춰 같은 학기 안에서 조정해도 됩니다.</p>' : ''}${gateNote}`;
  const finalChk = newRm ? blk('전체 점검 및 감점 주의', '실행 계획을 마친 뒤 확인 · 지켜야 할 점수', [...(adv.finalChecks || []), ...penaltyLines]) : '';
  const rmPages = newRm
    ? `<section class="page">${head3()}${rmHead}<div class="rt2">${terms.map((t, j) => task(t, j)).join('')}</div>${finalChk}${foot(4)}</section>`
    : terms.length
    ? terms.map((r, i) => `<section class="page">${head3()}${i === 0 ? rmHead : ''}${termCard(r)}${i === terms.length - 1 ? penalty : ''}${foot(4 + i)}</section>`).join('\n  ')
    : `<section class="page">${head3()}${rmHead}<p class="muted">실행 계획이 아직 없습니다.</p>${penalty}${foot(4)}</section>`;

  app.innerHTML = `\n  <div class=\"row noprint\" style="margin-bottom:12px"><a href="#/student/${a.student_id}">← ${esc(stu.name)} 학생</a><span style="flex:1"></span>
    <button class="line" id="orig">원본 생기부 PDF 열기</button>${adv ? '<button class="line" id="reAdv2" style="background:#64748b;border-color:#64748b;color:#fff">조언 다시 만들기</button>' : ''}${par ? '<button id="pdfdl">PDF 다운로드</button><button class="line" id="pdf" style="background:#0891b2;border-color:#0891b2;color:#fff">인쇄</button>' : ''}</div>
  <div class="tabs noprint"><a data-m="parent" class="${par ? 'on' : ''}">학부모용</a><a data-m="teacher" class="${mode === 'teacher' ? 'on' : ''}">교사용</a><a data-m="admin" class="${adm ? 'on' : ''}">관리자용</a></div>
  ${adm ? '<div class="admwarn">관리자 전용 보기 · 항목별 점수·배점 포함 · 학부모에게 제공하지 마세요</div>' : mode === 'teacher' ? '<div class="admwarn">교사용 보기 · 인쇄·PDF 불가 · 학부모에게 제공하지 마세요</div>' : ''}
  ${par ? '' : '<style>@media print{.page,.admwarn{display:none!important}.pnote{display:block!important}}</style><div class="pnote" style="display:none;font-size:18px;padding:40px">교사용·관리자용 화면은 인쇄할 수 없습니다. 학부모용 탭에서 인쇄해 주세요.</div>'}

  <section class="page">
    ${head3()}
    <div class="rs"><h2>${esc(stu.name)}</h2><div class="meta"><span class="pill none">${esc(sch(stu.school) || '학교 미입력')}</span><span class="pill none">${esc(stu.center_name || '')}</span><span class="pill">반영 학기 ${TERM_UP[a.stage]}</span></div></div>
    ${g ? '<div class="sec" style="margin-top:4px">① 내신(성취도) 관문 <small>※ 내신 등급 산정에서 음악·미술·체육 등의 과목은 제외됩니다.</small></div>' : ''}
    ${gateHtml}
    <div class="sec">② 생기부 총점 <small>내신 관문 통과 후 평가</small></div>
    ${hero}
    <div class="sec">③ 영역별 현황</div>
    <div class="lg2"><span><i style="background:linear-gradient(90deg,#06b6d4,#10b981)"></i>현재 점수</span><span><i style="background:repeating-linear-gradient(135deg,#a7e8d3 0 3px,#d1f4e7 3px 6px)"></i>남은 학기에 더 얻을 수 있는 점수</span><span><i style="background:#e8eef3"></i>올리기 어려운 부분</span></div>
    ${rows.map((r) => bar(r)).join('')}
    ${bar({ name: '전체 합계', cur: s.currentTotal, max: 400, rem: s.bestCaseTotal - s.currentTotal }, true)}
    ${foot(1)}
  </section>

  ${par ? '' : `  <section class="page">
    ${head3()}
    <div class="sec" style="margin-top:4px">④ 30개 항목 한눈에</div>
    <div class="lg2 lg3"><span><i style="background:#fff5e0;border-color:#facb48"></i>보완하면 더 얻을 수 있는 항목</span><span><i style="background:#eaefff;border-color:#9dadfa"></i>현재 감점이 없는 감점형 항목</span><span><i style="background:#feeded;border-color:#fb9595"></i>현재 감점이 발생한 감점형 항목</span><span><i style="background:#f3f6f9;border-color:#cfd6e0"></i>더 올릴 수 없는 항목</span></div>
    ${grp}
    ${foot(2)}
  </section>`}

  <section class="page">
    ${head3()}
    <div class="sec" style="margin-top:4px">${par ? '④' : '⑤'} 종합 의견</div>
    ${adviceItems}
    ${adm && adv && (adv.exampleShortage || []).length ? `<p class="muted" style="font-size:12.5px;margin-top:8px"><b>사례 부족 분류(관리자 전용):</b> ${adv.exampleShortage.map((x) => `${esc(x.label)} ${x.have}/${x.need}건`).join(' · ')} — 합격 사례를 더 추출하면 채워집니다.</p>` : ''}
    ${foot(3)}
  </section>

  ${rmPages}`;
  if (!par) app.querySelectorAll('.cell.xp').forEach((c) => (c.onclick = () => xShow(+c.dataset.no, (c.querySelector('.ct').textContent.replace(/^\d+\.\s*/, '').replace(/\s*▸$/, '')))));
  app.querySelectorAll('.tabs a').forEach((t) => t.onclick = () => { if (t.dataset.m === 'admin' && role !== 'director') return uiAlert('관리자에게 문의하세요.'); location.hash = '#/result/' + aid + '/' + t.dataset.m; });
  const ask = async (act) => await uiConfirm(`${par ? '학부모용' : '교사용'} 진단지입니다. ${act}하시겠습니까?` + (par ? '' : '\n(교사용은 학부모에게 제공하지 마세요.)'));
  if ($('#pdf')) $('#pdf').onclick = async () => { if (!await ask('인쇄')) return; const ot = document.title; document.title = fname; window.onafterprint = () => { document.title = ot; window.onafterprint = null; }; print(); };
  if ($('#pdfdl')) $('#pdfdl').onclick = async (ev) => { if (await ask('PDF 다운로드')) downloadPdf(ev.target, fname); };
  $('#orig').onclick = () => openRecordViewer(stu.name + ' 학생 생기부 (' + TERM_KO[a.stage] + '까지)', () => api('recordUrl', { analysisId: aid }), safeFn('[생기부] ' + [stu.name, sch(stu.school), TERM_KO[a.stage] + '까지'].filter(Boolean).join(' ')) + '.pdf');
  const reAdv = async (btn) => { if (role !== 'director') return uiAlert('관리자에게 문의하세요.'); btn.disabled = true; btn.textContent = '만드는 중… (몇 분 걸릴 수 있습니다)'; try { await apiJob('advise', { analysisId: aid }); viewResult(aid); } catch (e) { uiAlert(e.message); viewResult(aid); } };
  if ($('#reAdv')) $('#reAdv').onclick = (ev) => reAdv(ev.target);
  if ($('#reAdv2')) $('#reAdv2').onclick = async (ev) => { if (role !== 'director') return uiAlert('관리자에게 문의하세요.'); if (await uiConfirm('조언(보완 방법·실행 계획)만 새로 만듭니다. 점수는 바뀌지 않습니다.')) reAdv(ev.target); };
}
/** 원본 진단지 HTML: analysis = { student_id, stage, scores_json, advice_json }, student = { name, school, center_name } */
export async function viewResultHtml(analysis, student, mode) {
  __app = { innerHTML: "", querySelectorAll: () => [] };
  __data = { analysis, student };
  await viewResult(1, mode);
  return __app.innerHTML;
}
export { esc, exList, xClean, sch, XCAT, TERM_KO, TERM_UP };
