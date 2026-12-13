// 옛 외고 원본 함수 — GitHub 옛 외고 저장소 main bb17e28 에서 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
//   backend_logic.js(sha256 701d76c388895928136e076a438b2462eea634e5cd4d45b545590c7107cbfc12): L903~L1056 calculateRecordScore · generateScoreCardsData
//   script.js(sha256 d45806d163ca6ce3f5ad8ed0fe396a2662b97d8570914925f5358e8c795ccdd1): L612~L643 renderDashboardSummary(반별 인원) · L751~L789 목록 정렬
//     · L1733~L1734 체크리스트 글 읽기 · L1736~L1771 배제 사항 · L5309~L5324 hasCommonAssignmentForYear
//   mock_iv.js(sha256 dda677a23b12118445f6ba7897dd772d38f657dfc598acadeac27332acd377d0): L25~L34 · L48~L49 · L200~L224 computeWarnings · L432~L436 autoRound
// 끼운 것은 감싸는 함수 머리(원본이 읽는 전역 값을 매개변수로 받음)·대역(document 흉내)·export 뿐.
// deno-lint-ignore-file

// ---- backend_logic.js L903~L1056 ----
function calculateRecordScore(data) {
  const gradePoints = { 'A': 40, 'B': 36, 'C': 32, 'D': 28, 'E': 24 };
  
  const fillMissingGrades = (gradesObj) => {
    const valid = ['A', 'B', 'C', 'D', 'E'];
    const getG = (s) => { let v = (gradesObj[s]||'').toUpperCase(); return valid.includes(v) ? v : null; };
    let g21 = getG('2-1'); let g22 = getG('2-2'); let g31 = getG('3-1'); let g32 = getG('3-2');
    
    // 1개 학기 성적이 없는 경우 (같은 학년의 다른 학기 성적으로 대체)
    if (!g21 && g22) g21 = g22;
    if (!g22 && g21) g22 = g21;
    if (!g31 && g32) g31 = g32;
    if (!g32 && g31) g32 = g31;
    
    // 1개 학년의 성적이 모두 없는 경우 (다른 학년의 동일 학기 성적으로 대체)
    if (!g21 && !g22 && g31 && g32) { g21 = g31; g22 = g32; }
    if (!g31 && !g32 && g21 && g22) { g31 = g21; g32 = g22; }
    
    // 위 로직을 거치면 '1개 학기 성적만 있는 경우'도 자연스럽게 도배됨
    
    // 혹시라도 전부 비어있다면 기본값 A
    return { '2-1': g21||'A', '2-2': g22||'A', '3-1': g31||'A', '3-2': g32||'A' };
  };

  let eGrades = fillMissingGrades(data.englishGrades || {});
  let kGrades = fillMissingGrades(data.koreanGrades || {});
  let sGrades = fillMissingGrades(data.socialGrades || {});
  
  let totalEnglish = 160;
  let hasBUnder = false; // 영어, 국어, 사회 중 하나라도 B 이하인지 체크
  
  ['2-1', '2-2', '3-1', '3-2'].forEach(sem => {
    let g = eGrades[sem];
    totalEnglish -= (40 - gradePoints[g]);
    if (g !== 'A') hasBUnder = true; // 영어 성적 B 이하 시 사이렌 발동
  });
  
  let att = data.attendance || {};
  let abs = parseInt(att.unexcusedAbsences) || 0;
  let lates = parseInt(att.unexcusedLates) || 0;
  let early = parseInt(att.unexcusedEarlyLeaves) || 0;
  let res = parseInt(att.unexcusedResults) || 0;
  
  let totalAbsences = abs + Math.floor((lates + early + res) / 3);
  let deduction = Math.min(4.0, totalAbsences * 0.4);
  
  let finalScore = totalEnglish - deduction;
  
  // [2026-12-03] 동점자 표시는 생기부에 실제로 있는 성적만 보여줌 (없는 학기는 '미정', 다른 학기 성적으로 채우지 않음)
  //  - '미정'은 🚨 경고에 넣지 않음. 점수(영어 160점 계산)는 기존과 동일
  const tbRaw = (obj, s) => { const v = String((obj || {})[s] || '').toUpperCase(); return ['A', 'B', 'C', 'D', 'E'].includes(v) ? v : '미정'; };
  const kRaw = data.koreanGrades || {};
  const sRaw = data.socialGrades || {};
  const tbSequence = [
    { sem: '3-2', type: '국어', g: tbRaw(kRaw, '3-2') },
    { sem: '3-2', type: '사회', g: tbRaw(sRaw, '3-2') },
    { sem: '3-1', type: '국어', g: tbRaw(kRaw, '3-1') },
    { sem: '3-1', type: '사회', g: tbRaw(sRaw, '3-1') },
    { sem: '2-2', type: '국어', g: tbRaw(kRaw, '2-2') },
    { sem: '2-2', type: '사회', g: tbRaw(sRaw, '2-2') },
    { sem: '2-1', type: '국어', g: tbRaw(kRaw, '2-1') },
    { sem: '2-1', type: '사회', g: tbRaw(sRaw, '2-1') }
  ];
  let tbStringArr = [];
  tbSequence.forEach(tb => {
    let g = tb.g;
    if (g !== 'A' && g !== '미정') hasBUnder = true;
    tbStringArr.push(g);
  });
  
  let scoreString = `${finalScore.toFixed(1).replace('.0', '')} 점 (${tbStringArr.slice(0,4).join('-')})`;
  if (hasBUnder) scoreString += ' 🚨';
  
  return {
    totalScore: scoreString,
    deduction: deduction,
    englishScore: totalEnglish,
    tbSequence: tbSequence,
    area1: totalEnglish,
    area2: 0,
    area3: 0
  };
}
function generateScoreCardsData(d, scores, role = '관리자') {
  const cards = [];
  
  cards.push({
    key: 'english_grades',
    range: '🔍 2-1 ~ 3-2 영어 성취도',
    title: '1. 영어 내신 성적',
    max: 160,
    desc: '4개 학기 성취도 수준별 점수 합산 (A=40, B=36, C=32, D=28, E=24)',
    score: scores.englishScore,
    quote: [
      // [2026-12-03] 성적이 없는 학기는 '미정' (점수 계산은 기존처럼 다른 학기 성적으로 채움)
      `2학년 1학기: ${(d.englishGrades && d.englishGrades['2-1']) || '미정'}`,
      `2학년 2학기: ${(d.englishGrades && d.englishGrades['2-2']) || '미정'}`,
      `3학년 1학기: ${(d.englishGrades && d.englishGrades['3-1']) || '미정'}`,
      `3학년 2학기: ${(d.englishGrades && d.englishGrades['3-2']) || '미정'}`
    ]
  });

  cards.push({
    key: 'attendance_deduction',
    range: '🔍 미인정 결석, 지각, 조퇴, 결과',
    title: '2. 출결 감점',
    max: 0,
    desc: '미인정 결석 1일당 0.4점 감점 (지각/조퇴/결과 3회당 결석 1일 산정, 최대 4점 감점)',
    score: -(scores.deduction || 0),
    quote: [
      `미인정 결석: ${(d.attendance && d.attendance.unexcusedAbsences) || 0}회`,
      `미인정 지각/조퇴/결과 합산: ${((d.attendance && d.attendance.unexcusedLates) || 0) + ((d.attendance && d.attendance.unexcusedEarlyLeaves) || 0) + ((d.attendance && d.attendance.unexcusedResults) || 0)}회`
    ]
  });

  let tbWarning = false;
  let tbWarningIdx = -1;
  const tbQuotes = scores.tbSequence ? scores.tbSequence.map((tb, i) => {
    let text = `${i+1}순위 (${tb.sem} ${tb.type}): ${tb.g}`;
    if (tb.g !== 'A' && tb.g !== '미정') { // [2026-12-03] 미정(성적 없음)은 경고 제외
      tbWarning = true;
      if (tbWarningIdx === -1) tbWarningIdx = i + 1;
      text += ' 🚨 (컷오프 감점 요인)';
    }
    return text;
  }) : [];

  cards.push({
    key: 'tie_breaker',
    range: '🔍 국어 및 사회(역사) 성취도',
    title: tbWarning ? '3. 동점자 사정 우선순위 ⚠️ [컷오프 위험]' : '3. 동점자 사정 우선순위 (안정)',
    max: 0,
    desc: tbWarning 
      ? `점수 경합 시 컷오프 위험이 존재합니다. (발목 잡는 1순위: ${tbWarningIdx}순위)` 
      : '점수 경합 시 아래 순서대로 컷오프 처리됩니다. (전 과목 A로 동점자 경합 시 최상위권 유리)',
    score: 0,
    quote: tbQuotes
  });

  const sv = d.schoolViolence || '';
  cards.push({
    key: 'school_violence',
    range: '🔍 행동특성 및 종합의견, 출결 특기사항 등',
    title: '4. 기타 학폭 등 특기사항 (점수 무관)',
    max: 0,
    desc: '학교폭력 가해 기록 등 결격 사유 탐지 (160점 산출에는 미반영되나 서류 평가 시 치명적 타격)',
    score: 0,
    quote: sv && sv !== '없음' 
      ? [`⚠️ 학폭 기록 발견: ${sv}`] 
      : ['✅ 학폭 관련 특이사항 발견되지 않음']
  });

  return cards;
}

// ---- script.js L612~L643: 반별 인원 한 줄. 결과 = box.title ----
export function dashboardSummary(STUDENTS_LIST, hideHidden, yearVal) {
  const CURRENT_MENU = 'dashboard', CURRENT_ROLE = '관리자', isStudentsDataLoading = false;
  const box = { style: {}, innerHTML: '', title: '' };
  const document = { getElementById: (id) => id === 'dashboard-class-summary' ? box : id === 'checkbox-hide-hidden' ? { checked: hideHidden } : id === 'filter-admission-year' ? { value: yearVal } : null };
function renderDashboardSummary() {
  const box = document.getElementById('dashboard-class-summary');
  if (!box) return;
  const show = CURRENT_MENU === 'dashboard' && CURRENT_ROLE !== '학생' && !isStudentsDataLoading && Array.isArray(STUDENTS_LIST) && STUDENTS_LIST.length > 0;
  if (!show) {
    box.style.display = 'none';
    box.innerHTML = '';
    box.title = '';
    return;
  }
  const hideHiddenEl = document.getElementById('checkbox-hide-hidden');
  const hideHidden = hideHiddenEl ? hideHiddenEl.checked : true;
  const yearEl = document.getElementById('filter-admission-year');
  const yearVal = yearEl ? yearEl.value : '전체';
  const list = STUDENTS_LIST.filter(s => !(hideHidden && s.is_hidden) && (yearVal === '전체' || s.admissionYear === yearVal));
  const counts = {};
  list.forEach(s => {
    const key = String(s.classGroup || '').trim() || '학급 미정';
    counts[key] = (counts[key] || 0) + 1;
  });
  const keys = Object.keys(counts).sort((a, b) => {
    if (a === '학급 미정') return 1;
    if (b === '학급 미정') return -1;
    return a.localeCompare(b, 'ko');
  });
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const totalText = `전체 ${list.length}명`;
  const classTexts = keys.map(k => `${k} ${counts[k]}명`);
  box.innerHTML = [`<strong style="color: var(--text-main);">${esc(totalText)}</strong>`].concat(classTexts.map(t => esc(t))).join(', ');
  box.title = [totalText].concat(classTexts).join(', ');
  box.style.display = 'block';
}
  renderDashboardSummary();
  return box.title;
}

// ---- script.js L751~L789: 목록 정렬(생기부 점수 열만 쓴다) ----
export function sortRows(filtered, currentSortCol, currentSortDir) {
  // 선택된 컬럼 정렬 적용
  if (currentSortCol) {
    filtered.sort((a, b) => {
      let key = currentSortCol === 'recordScoreOnly' ? 'recordScore' : currentSortCol;
      let valA = a[key] || '';
      let valB = b[key] || '';
      
      if (key === 'name') {
        valA = (a.isReference ? '1_' : '0_') + valA;
        valB = (b.isReference ? '1_' : '0_') + valB;
      }
      
      if (key === 'recordScore') {
        const direction = currentSortDir === 'asc' ? 1 : -1; // [2026-12-03] 빠져 있던 정렬 방향 (없어서 목록이 비던 오류)
        let baseA = parseFloat(valA) || 0;
        let baseB = parseFloat(valB) || 0;
        if (baseA !== baseB) return (baseA - baseB) * direction;
        
        let getTb = (str) => {
          let m = String(str).match(/\((.*?)\)/);
          if (!m) return '';
          // [2026-12-03] '미정' 칸은 짝 학기(3-2↔3-1 같은 과목) 성적으로 비교 → 기존 정렬 순서와 동일
          let parts = m[1].split('-');
          if (parts.length === 4) {
            parts = parts.map((p, i) => (p === '미정' && parts[i ^ 2] !== '미정') ? parts[i ^ 2] : p);
            m[1] = parts.join('-');
          }
          return m[1].replace(/미정/g,'0').replace(/A/g,'5').replace(/B/g,'4').replace(/C/g,'3').replace(/D/g,'2').replace(/E/g,'1');
        };
        let tbA = getTb(valA);
        let tbB = getTb(valB);
        return tbA > tbB ? 1 * direction : (tbA < tbB ? -1 * direction : 0);
      }
      
      if (valA < valB) return currentSortDir === 'asc' ? -1 : 1;
      if (valA > valB) return currentSortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }
  return filtered;
}

// ---- script.js L1733~L1734 · L1736~L1771: 체크리스트 글 읽기 + 배제 사항 HTML ----
export function exclusionsOf(jsonString) {
    const cleanStr = jsonString.replace(/^\`\`\`(json)?\n?/i, '').replace(/\`\`\`$/i, '').trim();
    const data = JSON.parse(cleanStr);
    let exclusionsHTML = '';
    if (data.exclusions) {
      // [2026-11-29] 배제 사항: 새 형식(items: 0점 위험/감점 위험 + 문장 전부)과 예전 형식(detail 1개) 모두 표시
      const exEsc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const exItems = Array.isArray(data.exclusions.items) ? data.exclusions.items.filter(it => it && (it.sentence || it.reason)) : null;
      if (data.exclusions.found || (exItems && exItems.length > 0)) {
        if (exItems && exItems.length > 0) {
          const zero = exItems.filter(it => String(it.level || '').indexOf('0점') >= 0);
          const minus = exItems.filter(it => String(it.level || '').indexOf('0점') < 0);
          const row = (it, isZero) => `<li style="margin: 8px 0 0 0; list-style: none;">
              <span style="display: inline-block; padding: 1px 8px; border-radius: 10px; font-size: 12px; font-weight: bold; color: #fff; background-color: ${isZero ? '#dc2626' : '#ea580c'}; margin-right: 6px;">${isZero ? '0점 위험' : '감점 위험'}</span>
              <span style="font-weight: normal;">'${exEsc(it.sentence)}'</span>
              <div style="font-weight: normal; font-size: 13px; opacity: 0.85; margin: 2px 0 0 4px;">→ ${exEsc(it.reason)}</div>
            </li>`;
          exclusionsHTML = `<div style="background-color: #fee2e2; color: #991b1b; padding: 12px; margin-bottom: 15px; border-radius: 4px; font-weight: bold;">
          🔴 [배제 사항 발견] 자기소개서 작성 배제 사항에 해당하는 문장이 ${exItems.length}개 있습니다.
          <span style="display: block; font-weight: normal; font-size: 13px; opacity: 0.85; margin-top: 2px;">0점 위험: 성적·점수·수상·입상·자격증 등 / 감점 위험: 대회·시험 참여 사실만, 부모 지위, 기관·학원·대학명, 해외 활동 등 (요강 '자기소개서 작성 배제 사항' 기준)</span>
          <ul style="margin: 4px 0 0 0; padding: 0;">${zero.map(it => row(it, true)).join('')}${minus.map(it => row(it, false)).join('')}</ul>
        </div>`;
        } else {
          exclusionsHTML = `<div style="background-color: #fee2e2; color: #991b1b; padding: 12px; margin-bottom: 15px; border-radius: 4px; font-weight: bold;">
          🔴 [위반 감지] 감점/결격 위험 문장이 발견되었습니다.<br>
          <span style="opacity:0.8; font-weight: normal; font-size: 13px;">예시: ${exEsc(data.exclusions.detail)}</span>
        </div>`;
        }
      } else if (exItems) {
        exclusionsHTML = `<div style="background-color: #dcfce7; color: #166534; padding: 12px; margin-bottom: 15px; border-radius: 4px; font-weight: bold;">
          🟢 자기소개서 작성 배제 사항(성적·수상·인증시험·대회 참여·부모 지위·기관명 등)에 해당하는 문장이 발견되지 않았습니다.
        </div>`;
      } else {
        exclusionsHTML = `<div style="background-color: #dcfce7; color: #166534; padding: 12px; margin-bottom: 15px; border-radius: 4px; font-weight: bold;">
          🟢 (이전 기준 검사) 대회·수상·공인어학성적·영재교육원·부모 지위 관련 문장이 발견되지 않았습니다.
          <span style="display: block; font-weight: normal; font-size: 13px; opacity: 0.85; margin-top: 2px;">배제 사항 전체 기준으로 다시 확인하려면 체크리스트를 다시 생성해 주세요.</span>
        </div>`;
      }
    }
  return exclusionsHTML;
}

// ---- script.js L5309~L5324 ----
let SETTINGS_COMMON_ASSIGNMENTS = [];
export function hasCommon(list, year) { SETTINGS_COMMON_ASSIGNMENTS = list; return hasCommonAssignmentForYear(year); }
function hasCommonAssignmentForYear(admissionYear) {
  try {
    const list = Array.isArray(SETTINGS_COMMON_ASSIGNMENTS) ? SETTINGS_COMMON_ASSIGNMENTS : [];
    if (list.length === 0) return false;
    const yearStr = String(admissionYear || '');
    const match = list.find(a => a && a.year === yearStr);
    if (!match) return false;
    if (list[0] && typeof list[0].content === 'string') {
      return !!match.content; // 구버전(단일형) 구조
    }
    return Array.isArray(match.questions) && match.questions.length > 0;
  } catch (e) {
    console.warn('hasCommonAssignmentForYear error:', e);
    return false;
  }
}

// ---- mock_iv.js: st(days·slots·schools) · STUDENTS_LIST · cur(바꾸는 칸) 를 받아 원본 함수들을 돌려준다 ----
export function mockOf(st, STUDENTS_LIST, cur) {
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function allStudents() { try { return (typeof STUDENTS_LIST !== 'undefined' && Array.isArray(STUDENTS_LIST)) ? STUDENTS_LIST : []; } catch (e) { return []; } }
  function stuByLink(link) { var a = allStudents(); for (var i = 0; i < a.length; i++) if (String(a[i].studentLink) === String(link)) return a[i]; return null; }
  function yearStudents() { return allStudents().filter(function (s) { return String(s.admissionYear || '').trim() === st.year && !s.isReference; }); }
  function toMin(t) { var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : NaN; }
  function fromMin(n) { var h = Math.floor(n / 60), m = n % 60; return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; }
  function slotTimes(d) { var a = toMin(d.start_time), b = toMin(d.end_time), step = +d.slot_minutes || 30, out = []; if (isNaN(a) || isNaN(b)) return out; for (var t = a; t + step <= b && out.length < 60; t += step) out.push(fromMin(t)); return out; } // [2026-12-05] 끝 시간을 넘는 칸은 만들지 않음
  function dayLabel(ds) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ds || ''); if (!m) return ds || ''; var d = new Date(+m[1], +m[2] - 1, +m[3]); return (+m[2]) + '/' + (+m[3]) + '(' + WD[d.getDay()] + ')'; }
  function breaksOf(d) { return Array.isArray(d.breaks) ? d.breaks : []; }
  function ivsOf(d) { return Array.isArray(d.interviewers) ? d.interviewers : []; }
  function dayById(id) { for (var i = 0; i < st.days.length; i++) if (st.days[i].id === id) return st.days[i]; return null; }
  function actualDate(school) { for (var i = 0; i < st.schools.length; i++) if (st.schools[i].school === school) return st.schools[i].actual_date || ''; return ''; }
  function parseMD(text, yearHint) { var m = /(\d{1,2})\s*[\/.월]\s*(\d{1,2})/.exec(String(text || '')); if (!m) return null; return new Date(yearHint, +m[1] - 1, +m[2]); }
  function computeWarnings() {
    var bySt = {}, warns = [], cellWarn = {};
    st.slots.forEach(function (s) { var d = dayById(s.day_id); if (!d) return; (bySt[s.student_link] = bySt[s.student_link] || []).push({ s: s, d: d, when: d.day_date + ' ' + s.slot_time }); });
    Object.keys(bySt).forEach(function (link) {
      var arr = bySt[link], stu = stuByLink(link), nm = stu ? stu.name : '(알 수 없는 학생)';
      var seen = {};
      arr.forEach(function (x) {
        var k = x.d.day_date + ' ' + x.s.slot_time;
        if (seen[k]) { warns.push(nm + ' · ' + dayLabel(x.d.day_date) + ' ' + x.s.slot_time + '에 두 번 들어가 있음'); cellWarn[x.s.id] = 1; cellWarn[seen[k]] = 1; }
        else seen[k] = x.s.id;
      });
      var r1 = arr.filter(function (x) { return +x.s.round === 1; }), r2 = arr.filter(function (x) { return +x.s.round === 2; });
      if (r1.length > 1) { warns.push(nm + ' · 1차가 ' + r1.length + '번 잡혀 있음'); r1.forEach(function (x) { cellWarn[x.s.id] = 1; }); }
      if (r2.length > 1) { warns.push(nm + ' · 2차가 ' + r2.length + '번 잡혀 있음'); r2.forEach(function (x) { cellWarn[x.s.id] = 1; }); }
      if (r1.length === 1 && r2.length === 1 && r2[0].when < r1[0].when) { warns.push(nm + ' · 2차(' + dayLabel(r2[0].d.day_date) + ' ' + r2[0].s.slot_time + ')가 1차(' + dayLabel(r1[0].d.day_date) + ' ' + r1[0].s.slot_time + ')보다 먼저'); cellWarn[r1[0].s.id] = 1; cellWarn[r2[0].s.id] = 1; }
      if (stu) {
        var school = String(stu.targetSchool || '').trim(), ad = actualDate(school);
        arr.forEach(function (x) {
          var y = +String(x.d.day_date).slice(0, 4), act = parseMD(ad, y);
          if (act && new Date(x.d.day_date + 'T00:00:00') >= act) { warns.push(nm + ' · ' + dayLabel(x.d.day_date) + ' 모의면접이 ' + school + ' 실제 면접일(' + ad + ') 당일이거나 뒤'); cellWarn[x.s.id] = 1; }
        });
      }
    });
    return { list: warns, cells: cellWarn, bySt: bySt };
  }
    function autoRound(link) {
      var others = st.slots.filter(function (s) { return s.student_link === link && (!cur || s.id !== cur.id); });
      var has1 = others.some(function (s) { return +s.round === 1; }), has2 = others.some(function (s) { return +s.round === 2; });
      return (has1 && !has2) ? 2 : 1;
    }
  return { toMin, fromMin, slotTimes, dayLabel, parseMD, computeWarnings, autoRound };
}

export { calculateRecordScore, generateScoreCardsData };
