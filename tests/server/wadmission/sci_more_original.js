// 옛 과학고 원본 — GitHub AI-aca/2027SCI master eb11e38 에서 손대지 않고 그대로 떼어 온 것(대조 시험 전용, 서버·화면 코드가 가져다 쓰지 않는다).
//   script.js(sha256 49d173674a40de357d4ebee19713fb89761c9a267cd1379541e02326d4131f95): L2367~L2373 + L2376~L2387 AI 도움받기 전 검사 · L4704~L4710 + L4713~L4724 체크리스트 전 검사(막히면 undefined, 통과하면 true)
//     · L3779~L3795 점수 근거 보고서 다듬기(reportOf) · L3836~L3842 역할별 근거 문장 거르기(quoteOf)
//   backend_logic.js(sha256 05376f4957ba912b72efe53cbff69d5fa57d0809a261ac0a1702086a8b6fcd49): L1108~L1243 generateScoreCardsData
//   만든 것: tests/server/wadmission/make_sci_more.mjs. 끼운 것: 감싸는 함수 머리·꼬리(totalLimit 시작값·alert 대역·return)·export 뿐.
// deno-lint-ignore-file
export function aiHelpGate(qData, rawVal, targetSchool, getCharCount) {
  let totalLimit = 0;
  const alert = () => {};
    if (qData) {
      if (qData.limit && !isNaN(parseInt(qData.limit))) {
        totalLimit = parseInt(qData.limit);
      } else if (qData.details && qData.details.length > 0) {
        totalLimit = qData.details.reduce((sum, d) => sum + (parseInt(d.limit) || 0), 0);
      }
    }
  const currentCount = getCharCount(rawVal, targetSchool);
  if (totalLimit > 0) {
    if (currentCount < (totalLimit * 0.6)) {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  } else {
    if (!rawVal || rawVal.length < 10) {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  }
  return true;
}

export function aiChecklistGate(qData, rawVal, targetSchool, getCharCount) {
  let totalLimit = 0;
  const alert = () => {};
    if (qData) {
      if (qData.limit && !isNaN(parseInt(qData.limit))) {
        totalLimit = parseInt(qData.limit);
      } else if (qData.details && qData.details.length > 0) {
        totalLimit = qData.details.reduce((sum, d) => sum + (parseInt(d.limit) || 0), 0);
      }
    }
  const currentCount = getCharCount(rawVal, targetSchool);
  if (totalLimit > 0) {
    if (currentCount < (totalLimit * 0.6)) {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  } else {
    if (!rawVal || rawVal === '') {
      alert('자소서 내용이 너무 짧거나 비어있습니다.');
      return;
    }
  }
  return true;
}

export function reportOf(res) {
      let cleanReport = res.report || res.analysisReport || '분석 리포트가 존재하지 않습니다.';
      cleanReport = cleanReport.replace(/##.*SYSTEM_DATA[\s\S]*/, '').trim();

      const cardsForMath = res.scoreCards || (res.json ? (typeof res.json === 'string' ? JSON.parse(res.json) : res.json) : []);
      let area1Math = 0; for(let i=0; i<12; i++) { if(cardsForMath[i]) area1Math += cardsForMath[i].score; }
      let area2Math = 0; for(let i=12; i<18; i++) { if(cardsForMath[i]) area2Math += cardsForMath[i].score; }
      let area3Math = 0; for(let i=18; i<30; i++) { if(cardsForMath[i]) area3Math += cardsForMath[i].score; }
      const finalScoreMath = res.totalScore || res.total || (area1Math + area2Math + area3Math) || 0;

      // AI의 수학 연산 오류 강제 치환
      cleanReport = cleanReport.replace(/\*\*학업역량.*\*\*.*점/g, '**학업역량 (210점 만점)**: ' + area1Math + ' 점');
      cleanReport = cleanReport.replace(/\*\*진로적합성.*\*\*.*점/g, '**진로적합성 (75점 만점)**: ' + area2Math + ' 점');
      cleanReport = cleanReport.replace(/\*\*인성.*\*\*.*점/g, '**인성 (115점 만점)**: ' + area3Math + ' 점');
            cleanReport = cleanReport.replace(/\*\*🔥 종합 생기부 평가 점수\*\*:.*만점/g, '**🔥 종합 생기부 평가 점수**: ' + finalScoreMath + ' 점 / 400점 만점');

      // 프론트엔드 UI에서는 ADMIN_ONLY 마크다운 텍스트 블록 전체를 무조건 날려버림 (아래 예쁜 그리드 UI 카드로 대체되므로 중복 표시 방지)
      cleanReport = cleanReport.replace(/\n*<!-- ADMIN_ONLY_START -->[\s\S]*?<!-- ADMIN_ONLY_END -->\n*(?=-{3})/g, '\n');
  return cleanReport;
}

export function quoteOf(q, role) {
                     let displayQ = q;
                     if (role !== '관리자') {
                       displayQ = displayQ.replace(/소계\s*\d+(\.\d+)?점/g, '').trim();
                     }
                     if (role === '교사') {
                       displayQ = displayQ.replace(/\(-25점\)/g, '').trim();
                     }
  return displayQ;
}

export function generateScoreCardsData(d, scores, role = '관리자') {
  const getArrText = (arr) => {
    if (!arr || arr.length === 0) return [];
    return [...new Set(arr)];
  };
  const count = (val) => {
    if (!val) return 0;
    let arr = Array.isArray(val) ? val : [val];
    return [...new Set(arr)].length;
  };
  const getNestedArrText = (obj, scorerFn) => {
    let list = [];
    if (!obj) return list;
    for (let k in obj) {
       if (scorerFn) {
           const isSemester = k.includes('-');
           const suffix = isSemester ? '학기' : '학년';
           if (role === '관리자') {
               const subtotal = scorerFn(obj[k]);
               list.push(`[${k}${suffix}] 소계 ${subtotal}점`);
           } else {
               list.push(`[${k}${suffix}]`);
           }
       }
       // 상(탁월) 매핑
       const topKeys = ['praiseArr', 'deepArr', 'giftedArr', 'topRecArr', 'proactiveArr', 'altruisticArr'];
       topKeys.forEach(key => {
         if (obj[k][key]) {
           let arr = Array.isArray(obj[k][key]) ? obj[k][key] : [obj[k][key]];
           arr.forEach(t => list.push('[상(탁월)] ' + t));
         }
       });
       
       // 중(일반) 매핑 (basicArr 포함)
       const midKeys = ['normalArr', 'basicArr', 'excellentArr', 'goodRecArr', 'sincereArr', 'friendlyArr'];
       midKeys.forEach(key => {
         if (obj[k][key]) {
           let arr = Array.isArray(obj[k][key]) ? obj[k][key] : [obj[k][key]];
           arr.forEach(t => list.push('[중(일반)] ' + t));
         }
       });

       // 하(미흡) 매핑
       const lowKeys = ['negativeArr'];
       lowKeys.forEach(key => {
         if (obj[k][key]) {
           let arr = Array.isArray(obj[k][key]) ? obj[k][key] : [obj[k][key]];
           arr.forEach(t => list.push('[하(미흡)] ' + t));
         }
       });
       
       if (Array.isArray(obj[k])) list.push(...obj[k]);
    }
    return [...new Set(list)];
  };
  const getDropText = (obj) => {
    if (!obj) return [];
    let list = [];
    if (obj.korEng) list.push(...obj.korEng);
    if (obj.socHisInfo) list.push(...obj.socHisInfo);
    if (obj.moralTech) list.push(...obj.moralTech);
    return [...new Set(list)].map(str => {
      if (String(str).includes('누락')) {
        return String(str).replace(/누락/g, '미산출 (만점 반영)');
      }
      return str;
    });
  };

  const specs = [
    { key: 'area1_item1', range: '🔍 탐색 범위: 교과학습발달상황(성취도) 표 전체 (1, 2, 3학년 총 3개 학년)', title: '1. 최근 3학기 수학 성취도', max: 40, desc: 'B등급 -15점, C등급 -20점, D/E등급 -25점', getQuote: (d) => {
        let arr = getArrText(d.mathGrades);
        const expected = ['2-1', '2-2', '3-1'];
        let textJoined = arr.join(' ');
        expected.forEach(term => {
          if (!textJoined.includes(term)) arr.push(`${term}학기 미산출 (만점 반영)`);
        });
        return arr;
    } },
    { key: 'area1_item2', range: '🔍 탐색 범위: 교과학습발달상황(성취도) 표 전체 (1, 2, 3학년 총 3개 학년)', title: '2. 최근 3학기 과학 성취도', max: 40, desc: 'B등급 -15점, C등급 -20점, D/E등급 -25점', getQuote: (d) => {
        let arr = getArrText(d.sciGrades);
        const expected = ['2-1', '2-2', '3-1'];
        let textJoined = arr.join(' ');
        expected.forEach(term => {
          if (!textJoined.includes(term)) arr.push(`${term}학기 미산출 (만점 반영)`);
        });
        return arr;
    } },
    { key: 'area1_item3', range: '🔍 탐색 범위: 교과학습발달상황(성취도) 표 전체 (1, 2, 3학년 총 3개 학년)', title: '3. 주요과목 등급 유지도', max: 25, desc: '국/영 -10점, 사/역/정 -5점, 도덕/기가 -3점 (1회당)', getQuote: (d) => getDropText(d.gradeDropsExtracted) },
    { key: 'area1_item4', range: '🔍 탐색 범위: 창의적 체험활동 중 동아리활동 (1, 2, 3학년 총 3개 학년)', title: '4. 수/과학 관련 동아리', max: 10, desc: '동아리 개수당 2점 가산', getQuote: (d) => getArrText(d.mathSciClubsExtracted) },
    { key: 'area1_item5', range: '🔍 탐색 범위: 수상경력 표 전체 (1, 2, 3학년 총 3개 학년)', title: '5. 학기당 수상 실적', max: 10, desc: '실적당 2점 가산 (교과상 제외)', getQuote: (d) => getArrText(d.totalAwardsExtracted) },
    { key: 'area1_item6', range: '🔍 탐색 범위: 수상경력 표 전체 (1, 2, 3학년 총 3개 학년)', title: '6. 수/과학 관련 수상', max: 10, desc: '실적당 4점 가산 (최대 10점)', getQuote: (d) => getArrText(d.mathSciAwardsExtracted) },
    { key: 'area1_item7', range: '🔍 탐색 범위: 교과세특 및 창의적체험활동(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '7. 수학 탐구 주제 명기', max: 10, desc: '주제 언급당 2점 가산', getQuote: (d) => getArrText(d.mathResearchExtracted) },
    { key: 'area1_item8', range: '🔍 탐색 범위: 교과세특 및 창의적체험활동(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '8. 과학 탐구 주제 명기', max: 10, desc: '주제 언급당 2점 가산', getQuote: (d) => getArrText(d.sciResearchExtracted) },
    { key: 'area1_item9', range: '🔍 탐색 범위: 독서활동상황 표 전체 (1, 2, 3학년 총 3개 학년)', title: '9. 수/과학 독서활동', max: 10, desc: '권당 2점 가산', getQuote: (d) => getArrText(d.mathSciBooksExtracted) },
    { key: 'area1_item10', range: '🔍 탐색 범위: 교과학습발달상황(세부능력 및 특기사항) 내 수학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)', title: '10. 수학 세특 교과우수성', max: 15, desc: '학기별 합산 (상:+2점, 중:+1점, 하:-1점) / 최대 15점 (학기별 최대 4점)', getQuote: (d) => getNestedArrText(d.mathSeteukExtracted, (v) => Math.min(4, count(v.deepArr)*2 + count(v.basicArr)*1 - count(v.negativeArr)*1)) },
    { key: 'area1_item11', range: '🔍 탐색 범위: 교과학습발달상황(세부능력 및 특기사항) 내 과학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)', title: '11. 과학 세특 교과우수성', max: 15, desc: '학기별 합산 (상:+2점, 중:+1점, 하:-1점) / 최대 15점 (학기별 최대 4점)', getQuote: (d) => getNestedArrText(d.sciSeteukExtracted, (v) => Math.min(4, count(v.deepArr)*2 + count(v.basicArr)*1 - count(v.negativeArr)*1)) },
    { key: 'area1_item12', range: '🔍 탐색 범위: 행동특성 및 종합의견 전체 (1, 2학년 총 2개 학년)', title: '12. 행특 수/과학 행동특성', max: 15, desc: '학년별 합산 (영재성:+5점, 우수성:+3점, 기본:+1점) / 최대 15점 (학년별 최대 8점)', getQuote: (d) => getNestedArrText(d.mathSciBehaviorExtracted, (v) => { let p = count(v.giftedArr), n = count(v.excellentArr); return Math.min(8, (p === 0 && n === 0) ? 1 : p*5 + n*3); }) },
    
    { key: 'area2_item1', range: '🔍 탐색 범위: 진로희망상황 표 전체 (1, 2, 3학년 총 3개 학년)', title: '13. 진로희망 일치성', max: 5, desc: '일치 연수당 3점 가산 (최대 5점)', getQuote: (d) => getArrText(d.careerGoalsExtracted) },
    { key: 'area2_item2', range: '🔍 탐색 범위: 창의적 체험활동 중 진로 및 동아리활동 (1, 2, 3학년 총 3개 학년)', title: '14. 진로활동 수/과학 연계', max: 15, desc: '연계 언급 1회당 1점 가산 (최대 15점)', getQuote: (d) => getArrText(d.interestMentionsExtracted) },
    { key: 'area2_item3', range: '🔍 탐색 범위: 교과학습발달상황(세부능력 및 특기사항) 내 수학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)', title: '15. 수학 교사 추천 등급', max: 15, desc: '학기별 합산 (적극추천:+3점, 일반추천:+2점) / 최대 15점 (학기별 최대 4점)', getQuote: (d) => getNestedArrText(d.mathRecommendExtracted, (v) => { let s=0; if(count(v.topRecArr)>0) s+=3; if(count(v.goodRecArr)>0) s+=2; return Math.min(4, s); }) },
    { key: 'area2_item4', range: '🔍 탐색 범위: 교과학습발달상황(세부능력 및 특기사항) 내 과학 교과 (1-1, 1-2, 2-1, 2-2 총 4개 학기)', title: '16. 과학 교사 추천 등급', max: 15, desc: '학기별 합산 (적극추천:+3점, 일반추천:+2점) / 최대 15점 (학기별 최대 4점)', getQuote: (d) => getNestedArrText(d.sciRecommendExtracted, (v) => { let s=0; if(count(v.topRecArr)>0) s+=3; if(count(v.goodRecArr)>0) s+=2; return Math.min(4, s); }) },
    { key: 'area2_item5', range: '🔍 탐색 범위: 교과학습발달상황(세부능력 및 특기사항) 내 정보 및 기타 과목 (1-1, 1-2, 2-1, 2-2 총 4개 학기)', title: '17. 정보/기타 교사 추천', max: 15, desc: '학기별 합산 (적극추천:+3점, 일반추천:+2점) / 최대 15점 (학기별 최대 4점)', getQuote: (d) => getNestedArrText(d.infoRecommendExtracted, (v) => { let s=0; if(count(v.topRecArr)>0) s+=3; if(count(v.goodRecArr)>0) s+=2; return Math.min(4, s); }) },
    { key: 'area2_item6', range: '🔍 탐색 범위: 행동특성 및 종합의견 전체 (1, 2학년 총 2개 학년)', title: '18. 탐구태도 우수성', max: 10, desc: '학년별 합산 (주도적:+5점, 성실함:+3점, 기본:+1점) / 최대 10점 (학년별 최대 5점)', getQuote: (d) => getNestedArrText(d.studyAttitudeExtracted, (v) => { let p = count(v.proactiveArr), n = count(v.sincereArr); return Math.min(5, (p === 0 && n === 0) ? 1 : p*5 + n*3); }) },
    
    { key: 'area3_item1', range: '🔍 탐색 범위: 자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '19. 협업/공동체 활동', max: 10, desc: '활동 언급당 2점 가산', getQuote: (d) => getArrText(d.groupProjectsExtracted) },
    { key: 'area3_item2', range: '🔍 탐색 범위: 자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '20. 의사소통/토론', max: 10, desc: '활동 언급당 2점 가산', getQuote: (d) => getArrText(d.logicDebatesExtracted) },
    { key: 'area3_item3', range: '🔍 탐색 범위: 자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '21. 나눔/배려/봉사', max: 10, desc: '활동 언급당 2점 가산', getQuote: (d) => getArrText(d.helpSharingExtracted) },
    { key: 'area3_item4', range: '🔍 탐색 범위: 자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '22. 리더십 역량', max: 10, desc: '리더십 언급당 2점 가산', getQuote: (d) => getArrText(d.leadershipExtracted) },
    { key: 'area3_item5', range: '🔍 탐색 범위: 자유학기(1-1), 창체 및 교과세특(수학/과학 제외)(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '23. 규칙 준수/성실성', max: 10, desc: '준수 언급당 2점 가산', getQuote: (d) => getArrText(d.ruleComplianceExtracted) },
    { key: 'area3_item6', range: '🔍 탐색 범위: 출결상황 표 전체 (1, 2, 3학년 총 3개 학년)', title: '24. 출결 상태 성실성', max: 20, desc: '미인정결석 -10점, 지각 -5점, 조퇴/결과 -3점, 기타결석 -2점', getQuote: (d) => {
        const att = d.attendanceExtracted || {};
        let result = [];
        if (att.unexcusedAbsences) result.push(`미인정결석: ${att.unexcusedAbsences}회`);
        if (att.unexcusedLates) result.push(`미인정지각: ${att.unexcusedLates}회`);
        if (att.unexcusedEarlyLeaves) result.push(`미인정조퇴및결과: ${att.unexcusedEarlyLeaves}회`);
        if (att.otherAbsences) result.push(`기타결석: ${att.otherAbsences}회`);
        return result.length ? result : [`특이사항 없음`];
    } },
    { key: 'area3_item7', range: '🔍 탐색 범위: 독서활동상황 표 전체 (1, 2, 3학년 총 3개 학년)', title: '25. 인문/일반 독서활동', max: 10, desc: '권당 1점 가산 (최대 10점)', getQuote: (d) => getArrText(d.generalBooksExtracted) },
    { key: 'area3_item8', range: '🔍 탐색 범위: 창의적 체험활동 중 봉사활동 (1, 2학년 총 2개 학년)', title: '26. 봉사활동 시간 충족도', max: 10, desc: '30시간 이상 5점, 20시간 이상 3점, 그외 1점', getQuote: (d) => getArrText(d.volunteerHoursExtracted).map(v => v + "시간") },
    { key: 'area3_item9', range: '🔍 탐색 범위: 창의적 체험활동 전체 (1, 2, 3학년 총 3개 학년)', title: '27. 예체능 활동 참여도', max: 5, desc: '활동 언급당 2점 가산 (최대 5점)', getQuote: (d) => getArrText(d.artsSportsExtracted) },
    { key: 'area3_item10', range: '🔍 탐색 범위: 창의적체험활동(1-1, 1-2, 2-1, 2-2 총 4개 학기), 행발(1, 2학년 총 2개 학년)', title: '28. 학생회/임원 활동', max: 10, desc: '학기당 2점 가산', getQuote: (d) => getArrText(d.leadershipRolesExtracted) },
    { key: 'area3_item11', range: '🔍 탐색 범위: 행동특성 및 종합의견 전체 (1, 2학년 총 2개 학년)', title: '29. 교우 관계 및 사회성', max: 10, desc: '학년별 합산 (이타성: 5점, 원만함: 3점, 기본: 2점) / 최대 10점', getQuote: (d) => getNestedArrText(d.peerRelationsExtracted, (v) => { if(count(v.altruisticArr)>0) return 5; if(count(v.friendlyArr)>0) return 3; return 2; }) },
    { key: 'area3_item12', range: '🔍 탐색 범위: 학교폭력 조치상황 및 생기부 전체 텍스트', title: '30. 부정적 평가 감점', max: 0, desc: '학교폭력 -30점, 치명적 -7점, 보통 -5점, 경미 -3점 (최대 -35점)', getQuote: (d) => getNestedArrText(d.negativeCharacterExtracted) }
  ];
  
  return specs.map(spec => ({
    title: spec.title,
    max: spec.max,
    score: scores[spec.key] !== undefined ? scores[spec.key] : 0,
    desc: spec.desc,
    quote: spec.getQuote(d)
  }));
}
