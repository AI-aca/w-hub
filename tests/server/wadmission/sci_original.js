// 옛 과학고 원본 함수 — GitHub AI-aca/2027SCI master eb11e38 에서 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
//   backend_logic.js(sha256 05376f4957ba912b72efe53cbff69d5fa57d0809a261ac0a1702086a8b6fcd49): L907~L1106 calculateRecordScore · L629~L633 점수 구간 · L638~L645 성적 누락(🚨)
//     · L1423~L1453 updatePassStatus · L1893~L1911 calcPsStatusForSchool · L1704~L1720 저장 뒤 상태 바꾸기(savePersonalStatement 3단계) · L2225~L2286 getAllPsProgress
//   script.js(sha256 49d173674a40de357d4ebee19713fb89761c9a267cd1379541e02326d4131f95): L451~L460 findSchoolConfig · L1589~L1596 getCharCount · L826~L888 목록 '글자수 현황' 칸 · L3321~L3335 최종 제출 빈 문항 검사
// 만든 것: tests/server/wadmission/make_originals.mjs. 끼운 것은 아래 '대역'(window·supabase 흉내)과 감싸는 함수 머리·export 뿐.
// deno-lint-ignore-file
// ---- 대역: 원본이 쓰는 window·supabaseClient(시험이 db.rows 에 줄을 넣는다) ----
export const db = { rows: [], updates: [] };
const ord = (rows, col, asc) => rows.map((r, i) => [r, i]).sort((x, y) => {
  const a = new Date(x[0][col]).getTime(), b = new Date(y[0][col]).getTime();
  return (asc ? a - b : b - a) || (asc ? x[1] - y[1] : y[1] - x[1]); // 같은 시각: 넣은 순서(오름차순) · 거꾸로(내림차순) = order by 시각, id
}).map((p) => p[0]);
function q(table) {
  let rows = table === "personal_statements" ? db.rows.slice() : [], upd = null;
  const api = {
    select() { return api; },
    eq(k, v) { if (upd) { db.updates.push({ table, key: k, value: v, set: upd }); return Promise.resolve({ error: null }); } rows = rows.filter((r) => r[k] === v); return api; },
    order(col, o) { rows = ord(rows, col, !o || o.ascending !== false); return api; },
    range(x, y) { return Promise.resolve({ data: rows.slice(x, y + 1), error: null }); },
    update(u) { upd = u; return api; },
    then(res, rej) { return Promise.resolve({ data: rows, error: null }).then(res, rej); },
  };
  return api;
}
export const window = { supabaseClient: { from: q }, SCHOOL_QUESTIONS_MAP: null, PS_TEACHER_EDIT_MAP: {}, getActivePsStudentYear: () => "" };
const console = { error() {}, warn() {}, log() {} };
// ---- 원본 줄 ----
function calculateRecordScore(data) {
  const scores = {};
  
  // 강제 중복 제거 유틸
  const dedupe = (arr) => [...new Set(arr || [])];
  
  // [영역 1] 학업역량 (210점 만점)
  const mathGrades = dedupe(data.mathGrades);
  let mathPenalty = 0;
  mathGrades.forEach(g => {
    if (String(g).includes('B')) mathPenalty += 15;
    else if (String(g).includes('C')) mathPenalty += 20;
    else if (String(g).includes('D') || String(g).includes('E')) mathPenalty += 25;
  });
  scores.area1_item1 = Math.max(0, 40 - mathPenalty);

  const sciGrades = dedupe(data.sciGrades);
  let sciPenalty = 0;
  sciGrades.forEach(g => {
    if (String(g).includes('B')) sciPenalty += 15;
    else if (String(g).includes('C')) sciPenalty += 20;
    else if (String(g).includes('D') || String(g).includes('E')) sciPenalty += 25;
  });
  scores.area1_item2 = Math.max(0, 40 - sciPenalty);

  const drops = data.gradeDropsExtracted || { korEng: [], socHisInfo: [], moralTech: [] };
  
  const calcDrops = (arr) => {
    let totalDrops = 0;
    dedupe(arr).forEach(str => {
      if (String(str).includes('누락')) return;
      const match = String(str).match(/[BCDE]/);
      if (match) {
        if (match[0] === 'B') totalDrops += 1;
        else if (match[0] === 'C') totalDrops += 2;
        else if (match[0] === 'D') totalDrops += 3;
        else if (match[0] === 'E') totalDrops += 4;
      }
    });
    return totalDrops;
  };

  const dropsKorEng = calcDrops(drops.korEng);
  const dropsSocHisInfo = calcDrops(drops.socHisInfo);
  const dropsMoralTech = calcDrops(drops.moralTech);
  
  scores.area1_item3 = Math.max(0, 25 - (dropsKorEng * 10) - (dropsSocHisInfo * 5) - (dropsMoralTech * 3));

  scores.area1_item4 = Math.min(10, dedupe(data.mathSciClubsExtracted).length * 2);
  scores.area1_item5 = Math.min(10, dedupe(data.totalAwardsExtracted.filter(a => !a.includes('교과'))).length * 2);
  scores.area1_item6 = Math.min(10, dedupe(data.mathSciAwardsExtracted.filter(a => !a.includes('교과'))).length * 4);
  scores.area1_item7 = Math.min(10, dedupe(data.mathResearchExtracted).length * 2);
  scores.area1_item8 = Math.min(10, dedupe(data.sciResearchExtracted).length * 2);
  scores.area1_item9 = Math.min(10, dedupe(data.mathSciBooksExtracted).length * 2);

  const evalSeteuk = (seteukObj) => {
    let s = 0;
    for (let term in (seteukObj || {})) {
      const termData = seteukObj[term];
      const pCnt = dedupe(termData.deepArr).length;
      const nCnt = dedupe(termData.basicArr).length;
      const negCnt = dedupe(termData.negativeArr).length;
      let termScore = (pCnt * 2) + (nCnt * 1) - (negCnt * 1);
      if (termScore < 0) termScore = 0;
      if (termScore > 4) termScore = 4;
      s += termScore;
    }
    return s;
  };
  scores.area1_item10 = Math.min(15, evalSeteuk(data.mathSeteukExtracted));
  scores.area1_item11 = Math.min(15, evalSeteuk(data.sciSeteukExtracted));

  const evalBehavior = (behObj) => {
    let s = 0;
    for (let year in (behObj || {})) {
      const termData = behObj[year];
      const pCnt = dedupe(termData.giftedArr).length;
      const nCnt = dedupe(termData.excellentArr).length;
      let yearScore = 0;
      if (pCnt === 0 && nCnt === 0) {
        yearScore = 1;
      } else {
        yearScore = (pCnt * 5) + (nCnt * 3);
      }
      if (yearScore > 8) yearScore = 8;
      s += yearScore;
    }
    return s;
  };
  scores.area1_item12 = Math.min(15, evalBehavior(data.mathSciBehaviorExtracted));

  // [영역 2] 진로적합성 (75점 만점)
  const careerGoals = dedupe(data.careerGoalsExtracted);
  scores.area2_item1 = Math.min(5, careerGoals.length * 3);

  scores.area2_item2 = Math.min(15, dedupe(data.interestMentionsExtracted).length * 1);

  const evalRecommend = (recObj) => {
    let s = 0;
    for (let term in (recObj || {})) {
      const termData = recObj[term];
      const pCnt = dedupe(termData.topRecArr).length;
      const nCnt = dedupe(termData.goodRecArr).length;
      let termScore = 0;
      if (pCnt > 0) termScore += 3;
      if (nCnt > 0) termScore += 2;
      if (termScore > 4) termScore = 4;
      s += termScore;
    }
    return s;
  };
  scores.area2_item3 = Math.min(15, evalRecommend(data.mathRecommendExtracted));
  scores.area2_item4 = Math.min(15, evalRecommend(data.sciRecommendExtracted));
  scores.area2_item5 = Math.min(15, evalRecommend(data.infoRecommendExtracted));

  const evalStudyAttitude = (attObj) => {
    let s = 0;
    for (let year in (attObj || {})) {
      const termData = attObj[year];
      const pCnt = dedupe(termData.proactiveArr).length;
      const nCnt = dedupe(termData.sincereArr).length;
      let yearScore = 0;
      if (pCnt === 0 && nCnt === 0) {
        yearScore = 1;
      } else {
        yearScore = (pCnt * 5) + (nCnt * 3);
      }
      if (yearScore > 5) yearScore = 5;
      s += yearScore;
    }
    return s;
  };
  scores.area2_item6 = Math.min(10, evalStudyAttitude(data.studyAttitudeExtracted));

  // [영역 3] 인성 (115점 만점)
  scores.area3_item1 = Math.min(10, dedupe(data.groupProjectsExtracted).length * 2);
  scores.area3_item2 = Math.min(10, dedupe(data.logicDebatesExtracted).length * 2);
  scores.area3_item3 = Math.min(10, dedupe(data.helpSharingExtracted).length * 2);
  scores.area3_item4 = Math.min(10, dedupe(data.leadershipExtracted).length * 2);
  scores.area3_item5 = Math.min(10, dedupe(data.ruleComplianceExtracted).length * 2);

  const att = data.attendanceExtracted || {};
  let attendancePenalty = 0;
  attendancePenalty += (att.unexcusedAbsences || 0) * 10;
  attendancePenalty += (att.unexcusedLates || 0) * 5;
  attendancePenalty += (att.unexcusedEarlyLeaves || 0) * 3;
  attendancePenalty += (att.otherAbsences || 0) * 2;
  scores.area3_item6 = Math.max(0, 20 - attendancePenalty);

  scores.area3_item7 = Math.min(10, dedupe(data.generalBooksExtracted).length * 1);

  const volunteerHours = dedupe(data.volunteerHoursExtracted);
  let volunteerScore = 0;
  volunteerHours.forEach(hrs => {
    if (hrs >= 30) volunteerScore += 5;
    else if (hrs >= 20) volunteerScore += 3;
    else volunteerScore += 1;
  });
  scores.area3_item8 = Math.min(10, volunteerScore);

  scores.area3_item9 = Math.min(5, dedupe(data.artsSportsExtracted).length * 2);
  scores.area3_item10 = Math.min(10, dedupe(data.leadershipRolesExtracted).length * 2);

  const evalPeer = (peerObj) => {
    let s = 0;
    for (let year in (peerObj || {})) {
      const termData = peerObj[year];
      if (dedupe(termData.altruisticArr).length > 0) s += 5;
      else if (dedupe(termData.friendlyArr).length > 0) s += 3;
      else s += 2;
    }
    return s;
  };
  scores.area3_item11 = Math.min(10, evalPeer(data.peerRelationsExtracted));

  const neg = data.negativeCharacterExtracted || {};
  let negativePenalty = 0;
  negativePenalty += dedupe(neg.fatalArr).length * 30;
  negativePenalty += dedupe(neg.highArr).length * 7;
  negativePenalty += dedupe(neg.midArr).length * 5;
  negativePenalty += dedupe(neg.lowArr).length * 3;
  scores.area3_item12 = -Math.min(35, negativePenalty);

  const area1 = scores.area1_item1 + scores.area1_item2 + scores.area1_item3 + 
                scores.area1_item4 + scores.area1_item5 + scores.area1_item6 + 
                scores.area1_item7 + scores.area1_item8 + scores.area1_item9 + 
                scores.area1_item10 + scores.area1_item11 + scores.area1_item12;

  const area2 = scores.area2_item1 + scores.area2_item2 + scores.area2_item3 + 
                scores.area2_item4 + scores.area2_item5 + scores.area2_item6;

  const area3 = scores.area3_item1 + scores.area3_item2 + scores.area3_item3 + 
                scores.area3_item4 + scores.area3_item5 + scores.area3_item6 + 
                scores.area3_item7 + scores.area3_item8 + scores.area3_item9 + 
                scores.area3_item10 + scores.area3_item11 + scores.area3_item12;

  const totalScore = area1 + area2 + area3;

  return { totalScore: totalScore, scores: scores, area1, area2, area3 };
}

export function suitabilityOf(totalScore) {
    let suitability = "서류 탈락 유력(지원 불가)";
    if (totalScore >= 305) suitability = "지원 매우 안정적(적극 권장)";
    else if (totalScore >= 280) suitability = "지원 다소 안정적(권장)";
    else if (totalScore >= 255) suitability = "지원 다소 불안정(소극 권장)";
    else if (totalScore >= 220) suitability = "지원 불안정(비권장)";
  return suitability;
}
export function isMissingOf(finalParsedData) {
    const dedupeGrades = (arr) => [...new Set(arr || [])];
    const mathGradesText = dedupeGrades(finalParsedData.mathGrades).join(' ');
    const sciGradesText = dedupeGrades(finalParsedData.sciGrades).join(' ');
    const expectedTerms = ['2-1', '2-2', '3-1'];
    let isMissing = false;
    expectedTerms.forEach(term => {
      if (!mathGradesText.includes(term) || !sciGradesText.includes(term)) isMissing = true;
    });
  return isMissing;
}

async function updatePassStatus(payload) {
  try {
    let updates = {};
    if (payload.passType === 'passRound1') {
      updates['result_1st'] = payload.passValue;
      if (payload.passValue === '불') {
        updates['result_2nd'] = '불';
        updates['result_final'] = '불';
      } else if (payload.passValue === '합' || payload.passValue === '대기') {
        updates['result_2nd'] = '대기';
        updates['result_final'] = '대기';
      }
    } else if (payload.passType === 'passRound2') {
      updates['result_2nd'] = payload.passValue;
      if (payload.passValue === '불') {
        updates['result_final'] = '불';
      } else if (payload.passValue === '합' || payload.passValue === '대기') {
        updates['result_final'] = '대기';
      }
    } else if (payload.passType === 'passFinal') {
      updates['result_final'] = payload.passValue;
    } else {
      updates[payload.passType] = payload.passValue;
    }
    
    await window.supabaseClient.from('students').update(updates).eq('student_link', payload.studentId);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.toString() };
  }
}

async function calcPsStatusForSchool(studentLink, schoolName) {
  const school = String(schoolName || '').trim(); // 지원학교가 비어 있으면 꼬리표 없는 글로 판정
  const { data: rows, error } = await window.supabaseClient.from('personal_statements')
    .select('question_no, version_label, content, updated_at')
    .eq('student_link', studentLink)
    .order('updated_at', { ascending: false });
  if (error) throw new Error('자소서 상태 계산 실패: ' + (error.message || String(error)));
  const seen = new Set();
  for (const r of (rows || [])) {
    if (r.content === null || r.content === undefined) continue;
    const label = String(r.version_label || '').trim();
    if (label !== '' && label !== school) continue;
    const key = label + '|' + String(r.question_no);
    if (seen.has(key)) continue; // 최신 본문만 판정
    seen.add(key);
    if (String(r.content).replace(/\s+/g, '').length > 0) return '작성중';
  }
  return '작성전';
}

// 저장 뒤 상태 바꾸기(savePersonalStatement 3단계): 바꾼 값은 db.updates 에 남는다
export async function statusAfterSave(student, studentId) {
    if (student) {
      try {
        const calcStatus = await calcPsStatusForSchool(studentId, student.target_school);
        const curStatus = student.cover_letter_status || '';
        let nextStatus = null;
        if (curStatus === '최종제출') {
          if (calcStatus === '작성전') nextStatus = '작성전';
        } else if (calcStatus !== curStatus) {
          nextStatus = calcStatus;
        }
        if (nextStatus) {
          await window.supabaseClient.from('students').update({ cover_letter_status: nextStatus }).eq('student_link', studentId);
        }
      } catch (stErr) {
        console.warn('자소서 상태 재계산 실패 (자소서 저장은 완료됨):', stErr);
      }
    }
}

async function getAllPsProgress() {
  try {
    let allStatements = [];
    let from = 0;
    const pageSize = 1000;
    
    // 수파베이스 기본 1000건 제한(Pagination) 돌파 로직
    while (true) {
      const { data: statements, error } = await window.supabaseClient
        .from('personal_statements')
        .select('student_link, question_no, content, updated_at, version_label, writer') // version_label 추가, [2026-11-25] writer(저장한 사람) 추가
        .order('updated_at', { ascending: true })
        .range(from, from + pageSize - 1);
        
      if (error || !statements || statements.length === 0) break;
      allStatements = allStatements.concat(statements);
      if (statements.length < pageSize) break;
      from += pageSize;
    }

    const progressMap = {};
    allStatements.forEach(row => {
      if (!progressMap[row.student_link]) progressMap[row.student_link] = {};
      
      const vLabel = (row.version_label || '').trim();
      if (!progressMap[row.student_link][vLabel]) progressMap[row.student_link][vLabel] = {};
      
      // Null 방어: 실제 텍스트가 있을 때만 덮어쓰기
      if (row.content !== null && row.content !== undefined) {
        // 타입 충돌 방지를 위해 강제 String 캐스팅 후 태그 제거
        const cleanText = String(row.content).replace(/\[상세분할\]/g, '');
        const noSpaceText = cleanText.replace(/\s+/g, '');
        
        // 3단 구조로 덮어쓰기 (student_link -> version_label -> question_no)
        progressMap[row.student_link][vLabel][row.question_no] = {
          withSpace: cleanText.length,
          noSpace: noSpaceText.length
        };
      }
    });
    // [2026-11-25] 학생별 선생님 자소서 저장 횟수: [저장하기] 한 번에 여러 문항이 저장되면 서버 시각이 조금씩 달라지므로 10초 안에 이어진 저장은 1회로 셈
    const teacherTimes = {};
    allStatements.forEach(row => {
      if (row.writer !== '선생님') return;
      const ts = new Date(row.updated_at).getTime();
      if (!ts) return;
      (teacherTimes[row.student_link] = teacherTimes[row.student_link] || []).push(ts);
    });
    const teacherEditMap = {};
    Object.keys(teacherTimes).forEach(link => {
      const arr = teacherTimes[link].sort((x, y) => x - y);
      let count = 0, prev = -Infinity;
      arr.forEach(ts => { if (ts - prev > 10000) count++; prev = ts; });
      teacherEditMap[link] = { count: count };
    });
    window.PS_TEACHER_EDIT_MAP = teacherEditMap;
    return progressMap;
  } catch (err) {
    console.error('getAllPsProgress error:', err);
    return {}; // 에러 시 안전하게 빈 객체 반환
  }
}

window.findSchoolConfig = function(name, year) {
  if (!window.SCHOOL_QUESTIONS_MAP) return null;
  const safeName = String(name || '').trim();
  const safeYear = String(year || '').trim();
  let matched = window.SCHOOL_QUESTIONS_MAP.find(s => String(s.name).trim() === safeName && String(s.admissionYear || '').trim() === safeYear);
  if (matched) return matched;
  matched = window.SCHOOL_QUESTIONS_MAP.find(s => String(s.name).trim() === safeName && !String(s.admissionYear || '').trim());
  if (matched) return matched;
  return window.SCHOOL_QUESTIONS_MAP.find(s => String(s.name).trim() === safeName);
};

function getCharCount(text, schoolName, admissionYear) {
  if (!text) return 0;
  const schoolConf = window.findSchoolConfig(schoolName, admissionYear !== undefined ? admissionYear : window.getActivePsStudentYear());
  if (schoolConf && schoolConf.includeSpaces === false) {
    return text.replace(/\s+/g, '').length;
  }
  return text.length;
}

// 목록 '글자수 현황' 칸: td.innerHTML 에 그린 글자를 돌려준다
export function psProgressCell(student, PS_PROGRESS_MAP) {
  const col = { key: "psProgress" }, td = { innerHTML: "" };
  if (false) {}
      else if (col.key === 'psProgress') {
        const targetSchoolName = student.targetSchool;
        const schoolConf = window.findSchoolConfig(targetSchoolName, student.admissionYear);
        
        let totalLimit = 0;
        let totalWritten = 0;
        
        if (schoolConf && schoolConf.questions) {
          const includeSpaces = schoolConf.includeSpaces !== false;
          
          schoolConf.questions.forEach(q => {
            // 1. 단일 문항 limit 추출
            let qLimit = parseInt(q.limit);
            
            // 2. 소문항(details) 중첩 구조 처리: 단일 limit이 없는 경우 소문항 limit 모두 합산
            if (isNaN(qLimit) || qLimit <= 0) {
              if (q.details && q.details.length > 0) {
                qLimit = q.details.reduce((sum, d) => sum + (parseInt(d.limit) || 0), 0);
              } else {
                qLimit = 0;
              }
            }
            
            totalLimit += qLimit;
            
            const qNum = String(q.label).trim();
            const tSchool = (student.targetSchool || '').trim();
            let written = 0;
            
            if (PS_PROGRESS_MAP && PS_PROGRESS_MAP[student.studentLink]) {
              const studentProgress = PS_PROGRESS_MAP[student.studentLink];
              // 1. 현재 타겟 학교 꼬리표가 붙은 최신 데이터 우선 조회
              // 2. 없으면 과거 마이그레이션 예외 처리된 꼬리표 없는('') 데이터로 폴백
              const counts = (studentProgress[tSchool] && studentProgress[tSchool][qNum]) 
                             || (studentProgress[''] && studentProgress[''][qNum]);
                             
              if (counts) {
                written = includeSpaces ? counts.withSpace : counts.noSpace;
              }
            }
            
            // [2026-11-30] 제한 글자수를 넘어도 실제 글자수 그대로 합산 (넘친 글자가 숨겨지지 않도록)
            totalWritten += written;
          });
        }
        
        if (totalLimit === 0) {
          td.innerHTML = `<span class="text-muted" style="font-size:12px;">정보없음</span>`;
        } else {
          const percent = Math.round((totalWritten / totalLimit) * 100);
          const percentWidth = percent > 100 ? 100 : percent;
          
          // UI: 육안 검증을 위해 명확한 수치 표기 복구 및 정돈된 폭(width) 설정
          td.innerHTML = `
            <div style="position: relative; width: 120px; height: 24px; background: rgba(255,255,255,0.08); border-radius: 4px; overflow: hidden; border: 1px solid rgba(255,255,255,0.1); margin: 0 auto;">
              <div style="width: ${percentWidth}%; height: 100%; background: linear-gradient(90deg, #5b21b6, #7c3aed); transition: width 0.5s ease;"></div>
              <span style="position: absolute; width: 100%; text-align: center; left: 0; top: 0; line-height: 24px; font-size: 12px; font-weight: 700; color: #ffffff; letter-spacing: 0.5px;">
                ${totalWritten} / ${totalLimit}자
              </span>
            </div>
          `;
        }
      }
  return td.innerHTML;
}
// 최종 제출 빈 문항 검사: 처음 빈 문항 라벨(없으면 null)
export function unwrittenOf(matchedSchool, currentQNum, currentTextAreaVal, hData) {
    let unwrittenQuestionLabel = null;
    for (const q of matchedSchool.questions) {
      const label = q.label.trim();
      let qText = '';
      if (label === currentQNum) {
        qText = currentTextAreaVal;
      } else {
        const savedData = hData.current.find(c => String(c.qNum) === label);
        qText = savedData ? (savedData.text || '').trim() : '';
      }
      if (qText.replace(/\[상세분할\]/g, '').trim() === '') {
        unwrittenQuestionLabel = label;
        break;
      }
    }
  return unwrittenQuestionLabel;
}
export { calculateRecordScore, updatePassStatus, calcPsStatusForSchool, getAllPsProgress, getCharCount };
