#!/usr/bin/env node
/**
 * 사업 종결 최종산출물 생성기 — 준공 → 이관 → 정산
 *
 * 원장(data/*.json)과 3축 단계 정의(codes/lifecycle.json)에서 종결 단계 문서를 만든다.
 * 사람이 다시 입력하지 않는다. 원장이 바뀌면 Actions(closeout.yml)가 다시 만든다.
 *
 *   Ⅰ 준공  준공검사_개별검사표_<IN>.docx   폴·설비별 검사표(판정 반영)
 *           준공검사_결과보고_<IN>.docx     일정·단계·장비수량·지적사항·계획서 검토의견
 *   Ⅱ 이관  이관_인계인수패키지_<HO>.docx   패키지·자산목록·하자담보·단계 확인·서명란
 *           이관_총괄표.docx                단위공사별 이관 단계
 *   Ⅲ 정산  사업종결_추진현황_<YYYYMMDD>.docx  3축 종합 보고(경영진·아산시 보고용)
 *           (법정서식·집행결과 양식은 기존 generate-legal-forms.js · generate-report.js)
 *
 * 공개 저장소에서 실행되므로 성명·생년월일·사업자등록번호는 넣지 않는다.
 *
 * 사용법:  node scripts/generate-closeout.js            전체
 *          node scripts/generate-closeout.js --only 준공 | 이관 | 종합
 */
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const K = require('./lib/docx-kit');
const { p, title, h2, table, kv, 서명란, pageBreak, kdate, AlignmentType } = K;

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const ONLY = (() => { const i = argv.indexOf('--only'); return i >= 0 ? argv[i + 1] : null; })();
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const opt = (f, k) => (fs.existsSync(path.join(ROOT, f)) ? read(f)[k] : []);

const base = read('data/baseline.json');
const comp = read('data/completion.json').레코드;
const assets = read('data/assets.json').레코드;
const evidence = read('data/evidence.json').레코드;
const budget = read('data/budget.json').레코드;
const bmsExec = fs.existsSync(path.join(ROOT, 'data/bms-execution.json')) ? read('data/bms-execution.json') : null;
const ins = opt('data/inspection.json', '레코드');
const ho = opt('data/handover.json', '레코드');
const life = read('codes/lifecycle.json').축;
const checklists = read('codes/inspection-checklists.json');
const subs = read('codes/subprojects.json').코드;
const content = fs.existsSync(path.join(ROOT, 'codes/project-content.json')) ? read('codes/project-content.json') : { 단위공사: {} };
const profile = fs.existsSync(path.join(ROOT, 'codes/project-profile.json')) ? read('codes/project-profile.json') : null;
const src = opt('data/source-register.json', '레코드');
const subName = (c) => (subs.find((s) => s.코드 === c) || {}).명칭 || c;
const 축 = Object.fromEntries(life.map((x) => [x.코드, x]));
const 단계명 = (code) => { for (const a of life) { const s = a.단계.find((x) => x.코드 === code); if (s) return s.명칭; } return code; };
const 오늘 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // KST
const 머리 = '아산시 강소형 스마트시티 조성사업';
const won = (n) => (n || 0).toLocaleString('ko-KR');
const 판정표시 = { A: '합격(A)', 'U/A': '불합격(U/A)', 'N/A': '해당없음(N/A)' };
const 상태색 = (s) => (s === '완료' ? { fill: 'E2EFDA' } : s === '진행중' ? { fill: 'FFF2CC' } : {});
const files = [];

// 공통 표지 블록
const 표지 = (제목, 부제) => [
  p(머리, { align: AlignmentType.CENTER, size: 22, color: '2E5496', bold: true }),
  title(제목),
  ...(부제 ? [p(부제, { align: AlignmentType.CENTER, size: 20, color: '595959', after: 200 })] : []),
];

// ══════════════════════════════════════════════════════════
// Ⅰ 준공
// ══════════════════════════════════════════════════════════
function 준공산출물() {
  for (const x of ins) {
    // ── 개별 검사표 (설비마다 1쪽)
    const c = [];
    const 설비 = x.대상설비 || [];
    설비.forEach((e, i) => {
      if (i) c.push(pageBreak());
      const 항목 = checklists.검사표[e.검사표] || [];
      c.push(p(`${String(i + 1).padStart(2, '0')}. ${e.설비ID} ${e.형식 || ''} 개별 검사표`, { size: 26, bold: true, after: 120 }));
      c.push(kv([
        ['사 업 명', x.대상명],
        ['설치위치', e.구간 || ''],
        ['현장설비ID', `${e.설비ID} (${e.형식 || ''})`],
        ['검사일자', e.검사일 ? kdate(e.검사일) : '2026.  12.    .'],
        ['종합판정', e.판정 ? 판정표시[e.판정] : '(검사 전)'],
      ]));
      c.push(p('', { after: 60 }));
      c.push(table(['번호', '검사항목', '검사 방법 및 판정 기준', '결과'],
        항목.map((h) => [{ t: h.번호, align: 'c' }, h.항목, h.기준 + (h.원문주의 ? `\n※ ${h.원문주의}` : ''), { t: '', align: 'c' }]),
        [8, 18, 60, 14]));
      c.push(p('※ A(Accepted)=합격, U/A(Unaccepted)=불합격, N/A(Not Applicable)=적용안함', { size: 16, color: '595959', before: 60 }));
      if (e.비고) c.push(p('비고: ' + e.비고, { size: 18 }));
      c.push(p('', { after: 120 }));
      c.push(서명란(['시공사\n담당자', `감리단\n준공검사자(${(x.검사자 || {}).자격 || ''})`]));
    });
    files.push(K.build(ROOT, c, `준공검사_개별검사표_${x.검사ID}.docx`, 머리));

    // ── 결과보고(진행 중에는 실시현황 보고)
    const d = [];
    const 판정끝 = 설비.filter((e) => e.판정).length;
    const 종료 = !!(x.결과 && x.결과.판정);
    d.push(...표지(종료 ? '준공검사 결과 보고' : '준공검사 실시 현황', `${x.대상명}`));
    d.push(h2('1. 개요'));
    d.push(kv([
      ['준공ID / 검사ID', `${x.준공ID} / ${x.검사ID}`],
      ['계약번호', x.계약번호 || ''],
      ['수 행 사', x.수행사 || ''],
      ['계약기간', x.계약기간 ? `${kdate(x.계약기간.착수일)} ~ ${kdate(x.계약기간.완료일)}` : ''],
      ['준공계 제출', kdate(x.준공계제출일)],
      ['검사계획 보고', x.계획보고 ? `${x.계획보고.기관} ${x.계획보고.문서번호} (${kdate(x.계획보고.시행일)})` : ''],
      ['검사기간', x.검사기간 ? `${kdate(x.검사기간.시작)} ~ ${kdate(x.검사기간.종료)}` : ''],
      ['검 사 자', x.검사자 ? `${x.검사자.기관} ${x.검사자.자격}` : ''],
      ['입    회', (x.입회 || []).join(', ')],
    ], 22));
    d.push(h2('2. 단계별 추진 현황'));
    d.push(table(['단계', '내용', '상태', '일자', '비고'],
      (x.단계 || []).map((s) => [{ t: s.코드, align: 'c' }, 단계명(s.코드), { t: s.상태, align: 'c', ...상태색(s.상태) },
        { t: s.일자 || '', align: 'c' }, [s.문서번호, s.비고].filter(Boolean).join(' / ')]),
      [8, 34, 10, 14, 34]));
    d.push(h2('3. 세부 일정'));
    d.push(table(['차수', '일자', '내용'], (x.일정 || []).map((s) => [{ t: s.차수, align: 'c' }, { t: s.일자, align: 'c' }, s.내용]), [10, 16, 74]));
    d.push(h2('4. 대상 설비 판정'));
    d.push(p(`판정 완료 ${판정끝}/${설비.length} · 합격 ${설비.filter((e) => e.판정 === 'A').length} · 불합격 ${설비.filter((e) => e.판정 === 'U/A').length}`, { size: 19 }));
    d.push(table(['설비ID', '구간', '형식', '판정', '검사일'],
      설비.map((e) => [{ t: e.설비ID, align: 'c' }, e.구간 || '', { t: e.형식 || '', align: 'c' },
        { t: e.판정 ? 판정표시[e.판정] : '-', align: 'c', ...(e.판정 === 'U/A' ? { color: 'C00000', bold: true } : {}) }, { t: e.검사일 || '', align: 'c' }]),
      [14, 40, 16, 16, 14]));
    d.push(h2('5. 장비 수량 검사'));
    d.push(table(['분야', '품목', '계획', '확인'],
      (x.장비수량 || []).map((s) => [s.분야, s.품목, { t: s.계획, align: 'c' }, { t: s.확인 || '-', align: 'c' }]), [14, 46, 22, 18]));
    d.push(h2('6. 지적사항 및 조치대장'));
    const 지적 = x.지적사항 || [];
    d.push(table(['번호', '대상ID', '지적사항·근거', '조치내용·담당', '기한', '재검사·확인'],
      지적.length ? 지적.map((f) => [{ t: f.번호, align: 'c' }, { t: f.대상ID, align: 'c' }, [f.내용, f.근거].filter(Boolean).join('\n'),
        [f.조치, f.담당].filter(Boolean).join('\n'), { t: f.기한 || '', align: 'c' }, { t: `${f.상태}${f.재검사일 ? '\n' + f.재검사일 : ''}`, align: 'c' }])
        : [[{ t: '등록된 지적사항 없음', align: 'c', span: 6, color: '888888' }]],
      [7, 11, 32, 26, 11, 13]));
    if ((x.계획서검토의견 || []).length) {
      d.push(h2('7. 검사계획서 검토의견(PMO)'));
      x.계획서검토의견.forEach((t, i) => d.push(p(`${i + 1}) ${t}`, { size: 19, left: 200 })));
    }
    if (종료) {
      d.push(h2('8. 검사 결과'));
      d.push(kv([['판정', x.결과.판정], ['조서 작성일', kdate(x.결과.조서작성일)], ['결과 보고일', kdate(x.결과.보고일)], ['문서번호', x.결과.문서번호 || '']]));
    }
    d.push(p(`작성 기준일 ${kdate(오늘)} · 원장 data/inspection.json 자동 생성`, { size: 16, color: '595959', before: 240 }));
    files.push(K.build(ROOT, d, `준공검사_${종료 ? '결과보고' : '실시현황'}_${x.검사ID}.docx`, 머리));
  }
}

// ══════════════════════════════════════════════════════════
// Ⅱ 이관
// ══════════════════════════════════════════════════════════
function 이관산출물() {
  const 자산by = {};
  for (const a of assets) (자산by[a.단위사업] = 자산by[a.단위사업] || []).push(a);
  const 자산담당 = new Set(); // 같은 단위사업 자산은 장비(자산)를 가진 첫 이관 건에 싣는다

  for (const h of ho) {
    const c0 = comp.find((c) => c.준공ID === h.준공ID) || {};
    const c = [];
    c.push(...표지('인계 · 인수 패키지', h.명칭));
    c.push(h2('1. 개요'));
    c.push(kv([
      ['이관ID / 준공ID', `${h.이관ID} / ${h.준공ID}`],
      ['단위사업', `${subName(h.단위사업)} (${h.단위사업})`],
      ['준공 상태', c0.상태 || ''],
      ['인 계 기 관', h.인계기관 || ''],
      ['인 수 기 관', h.인수기관],
      ['운 영 주 체', h.운영주체 || '(지정 전)'],
      ['이관 예정일 / 이관일', `${h.이관예정일 ? kdate(h.이관예정일) : '-'} / ${h.이관일 ? kdate(h.이관일) : '-'}`],
      ['근    거', '협약서 제5조①(재산의 귀속) · 제14조②(구축 후 3년 운영)'],
    ], 24));
    c.push(h2('2. 이관 패키지'));
    c.push(table(['No', '구분', '내용', '수량', '상태', '인수확인'],
      (h.패키지 || []).map((k, i) => [{ t: i + 1, align: 'c' }, { t: k.구분, align: 'c' }, k.내용 || '', { t: k.수량 ?? '', align: 'c' },
        { t: k.상태, align: 'c', ...상태색(k.상태) }, { t: '□', align: 'c' }]),
      [6, 16, 44, 9, 11, 14]));
    c.push(p('※ 계정·비밀번호는 이 문서에 적지 않고 봉인 전달하며, 전달 여부만 확인한다.', { size: 16, color: 'C00000', before: 60 }));

    const 담음 = (h.패키지 || []).some((k) => k.구분 === '장비(자산)');
    const 자산 = 담음 && !자산담당.has(h.단위사업) ? (자산by[h.단위사업] || []) : [];
    if (자산.length) 자산담당.add(h.단위사업);
    c.push(h2('3. 인계 자산 목록(자산관리 시스템 연동)'));
    c.push(table(['No', '자산ID', '재산명', '규격', '수량', '설치장소', '취득가액'],
      자산.length ? 자산.map((a, i) => [{ t: i + 1, align: 'c' }, { t: a.자산ID, align: 'c' }, a.재산명, a.규격 || '', { t: a.수량 || 1, align: 'c' }, a.설치장소 || '', { t: won(a.취득가액), align: 'r' }])
        .concat([[{ t: '합계', align: 'c', bold: true, fill: 'F2F2F2', span: 6 }, { t: won(자산.reduce((s, a) => s + (a.취득가액 || 0), 0)), align: 'r', bold: true, fill: 'F2F2F2' }]])
        : [[{ t: 담음 ? '같은 단위사업의 다른 이관 건에 자산이 실려 있거나 등록 자산이 없습니다.' : '자산 이관 대상 아님', align: 'c', span: 7, color: '888888' }]],
      [6, 14, 26, 18, 7, 15, 14]));
    c.push(h2('4. 하자담보 · 유지보수'));
    const 하 = h.하자담보 || {};
    c.push(kv([
      ['하자담보기간', 하.기간_년 != null ? `${하.기간_년}년 (${kdate(하.시작일)} ~ ${kdate(하.종료일)})` : '(계약조건 확인 후 기재)'],
      ['하자보수보증', 하.보증증권 === true ? '보증증권 접수' : 하.보증증권 === false ? '미접수' : '□ 증권  □ 현금  □ 면제'],
      ['무상 유지보수', 하.무상유지보수_년 != null ? `준공 후 ${하.무상유지보수_년}년` : '(계약조건 확인 후 기재)'],
    ], 24));
    c.push(h2('5. 이관 단계 확인'));
    c.push(table(['단계', '내용', '주체', '산출서류', '상태', '일자'],
      축.H.단계.map((s) => { const v = (h.단계 || []).find((x) => x.코드 === s.코드) || { 상태: '미착수' };
        return [{ t: s.코드, align: 'c' }, s.명칭, { t: s.주체, align: 'c' }, s.산출서류.join(', '), { t: v.상태, align: 'c', ...상태색(v.상태) }, { t: v.일자 || '', align: 'c' }]; }),
      [7, 22, 14, 33, 11, 13]));
    if (h.비고) c.push(p('비고: ' + h.비고, { size: 18, before: 80 }));
    c.push(p('위 시설·자산·자료 및 운영권한을 이상 없이 인계·인수하였음을 확인합니다.', { align: AlignmentType.CENTER, before: 360, size: 21 }));
    c.push(p(h.이관일 ? kdate(h.이관일) : '        .     .     .', { align: AlignmentType.CENTER, before: 160, after: 260, size: 21 }));
    c.push(서명란(['인계자\n(제일엔지니어링)', '인수자\n(아산시)', '입회자\n(수행사·감리)']));
    files.push(K.build(ROOT, c, `이관_인계인수패키지_${h.이관ID}.docx`, 머리));
  }

  // 총괄표
  const t = [];
  t.push(...표지('이관(인수인계) 총괄표', `기준일 ${kdate(오늘)} · 인수기관 아산시`));
  t.push(table(['이관ID', '단위공사', '준공', ...축.H.단계.map((s) => s.코드), '상태'],
    ho.map((h) => { const c0 = comp.find((c) => c.준공ID === h.준공ID) || {};
      return [{ t: h.이관ID, align: 'c' }, h.명칭, { t: c0.상태 || '', align: 'c' },
        ...축.H.단계.map((s) => { const v = (h.단계 || []).find((x) => x.코드 === s.코드) || { 상태: '미착수' };
          return { t: v.상태 === '완료' ? '●' : v.상태 === '진행중' ? '◐' : v.상태 === '해당없음' ? '-' : '○', align: 'c', ...상태색(v.상태) }; }),
        { t: h.상태, align: 'c' }]; }),
    [12, 30, 10, 5, 5, 5, 5, 5, 5, 5, 13]));
  t.push(p('● 완료  ◐ 진행중  ○ 미착수  - 해당없음 · ' + 축.H.단계.map((s) => `${s.코드} ${s.명칭}`).join(' · '), { size: 16, color: '595959', before: 80 }));
  files.push(K.build(ROOT, t, '이관_총괄표.docx', 머리));
}

// ══════════════════════════════════════════════════════════
// Ⅲ 종합 — 사업 종결 추진현황 보고
// ══════════════════════════════════════════════════════════
function 종합보고() {
  let 검증 = { 결과: [], 오류: 0, 경고: 0 };
  try {
    let raw;
    try { raw = execSync('node scripts/validate.js --json', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); }
    catch (e) { raw = String(e.stdout || ''); }
    검증 = JSON.parse(raw.slice(raw.indexOf('{')));
  } catch (e) { console.error('검증 결과를 읽지 못했습니다:', e.message); }
  const 축of = (rule) => (/^R-(09|12|26)/.test(rule) ? '준공' : /^R-(27|28)/.test(rule) ? '이관' : '정산');
  const 규칙집계 = {};
  for (const f of 검증.결과 || []) {
    const k = f.rule.replace(/[a-z]$/, '');
    const g = (규칙집계[k] = 규칙집계[k] || { 규칙: k, 축: 축of(k), 오류: 0, 경고: 0, 근거: f.law, 예: f.message });
    if (f.level === 'ERROR') g.오류++; else g.경고++;
  }

  const 증빙집행 = evidence.reduce((s, e) => s + (e.집행금액 || 0), 0);
  // 사업비 정본은 BMS. 없으면 증빙 원장 기준으로 대신한다.
  const 예산 = bmsExec ? bmsExec.합계.예산 : budget.reduce((s, b) => s + (b.예산집행계획 || 0), 0);
  const 집행 = bmsExec ? bmsExec.합계.집행 : 증빙집행;
  const 완료 = comp.filter((c) => ['준공완료', '인계완료'].includes(c.상태)).length;
  const 문서필요 = comp.reduce((s, c) => s + c.문서.filter((d) => d.필수여부 !== false).length, 0);
  const 문서확보 = comp.reduce((s, c) => s + c.문서.filter((d) => d.필수여부 !== false && ['제출완료', '확정'].includes(d.상태)).length, 0);
  const 인수 = ho.filter((h) => h.상태 === '인수완료').length;
  const 보고 = assets.filter((a) => a.보고 && a.보고.취득보고일).length;
  const 확정 = evidence.filter((e) => e.검토상태 === '확정').length;
  const 축건 = (a, lvl) => Object.values(규칙집계).filter((g) => g.축 === a).reduce((s, g) => s + g[lvl], 0);

  const c = [];
  c.push(...표지('사업 종결(준공·이관·정산) 추진현황', `기준일 ${kdate(오늘)} · 정산시스템 원장 자동 생성`));
  c.push(h2('1. 사업 개요'));
  c.push(kv([
    ['사 업 명', base.사업.사업명],
    ['세부사업명', base.사업.세부사업명 || ''],
    ['사업기간', `${kdate(base.사업.사업기간.개시일)} ~ ${kdate(base.사업.사업기간.종료일)}${base.사업.사업기간.confirmed ? '' : ' (미확정)'}`],
    ['총사업비', `${won(base.사업.총사업비.금액)}원 (${['국비', '도비', '시비'].map((k) => `${k} ${base.재원비율[k]}%`).join(' · ')})`],
    ['수행체계', '국토교통부 — 아산시(상위보조사업자) — 간접보조사업자 제일엔지니어링(설계·사업관리·구축)·KAIST·충남연구원·호서대 (승인 2차 실시계획서 추진조직도)'],
    ...(profile ? [
      ['비　　전', [profile.부제 || profile.브랜드, profile.비전 || ''].filter(Boolean).join(' — ')],
      ['기간 연장', profile.사업기간 && profile.사업기간.연장 ? `${kdate(profile.사업기간.연장.신청종료일)}까지 연장 신청 (${profile.사업기간.연장.상태})` : '-'],
      ['운영기간', profile.운영기간 ? `${kdate(profile.운영기간.개시 || profile.운영기간.개시일)} ~ ${kdate(profile.운영기간.종료 || profile.운영기간.종료일)} (협약서 제14조②, 성과물 소유권 아산시 귀속 제5조①)` : '-'],
    ] : []),
    ['종결 순서', '준공(C1~C8) → 이관(H1~H7) → 정산(S1~S8)'],
    ['원본 접수', `Slack #준공서류 채널 ${src.length}건 (단위공사·서류 자동 판별)`],
  ], 18));

  c.push(h2('2. 3축 종합'));
  c.push(table(['구분', '핵심 지표', '현황', '오류', '경고'], [
    [{ t: 'Ⅰ 준공', align: 'c', bold: true }, '준공완료 / 필수문서 / 검사기록', `${완료}/${comp.length}건 · ${문서확보}/${문서필요}종 · ${ins.length}건`, { t: 축건('준공', '오류'), align: 'c' }, { t: 축건('준공', '경고'), align: 'c' }],
    [{ t: 'Ⅱ 이관', align: 'c', bold: true }, '아산시 인수완료 / 운영주체 지정', `${인수}/${ho.length}건 · ${ho.filter((h) => h.운영주체).length}건`, { t: 축건('이관', '오류'), align: 'c' }, { t: 축건('이관', '경고'), align: 'c' }],
    [{ t: 'Ⅲ 정산', align: 'c', bold: true }, `집행률(${bmsExec ? 'BMS' : '증빙'}) / 증빙 반영 / 증빙 확정 / 중요재산 보고`, `${예산 ? ((집행 / 예산) * 100).toFixed(1) : '-'}% · ${집행 ? ((증빙집행 / 집행) * 100).toFixed(1) : '-'}% · ${won(확정)}/${won(evidence.length)}건 · ${보고}/${assets.length}건`, { t: 축건('정산', '오류'), align: 'c' }, { t: 축건('정산', '경고'), align: 'c' }],
  ], [12, 34, 34, 10, 10]));
  c.push(p(bmsExec ? `※ 사업비 집행은 BMS 정본(${bmsExec.BMS기준일시 || ''}) 기준. 증빙 원장 반영분 ${won(증빙집행)}원과의 차이는 증빙 미반영분(R-30).` : '※ BMS 연동 전 — 증빙 원장 기준 집행률.', { size: 16, color: '595959', before: 60 }));

  c.push(h2('3. 단위사업별 추진 내용'));
  const bmsFor = (names) => { if (!bmsExec || !names || !names.length) return null; const rows = names.map((n) => bmsExec.항목.find((i) => i.항목명 === n)).filter(Boolean); if (!rows.length) return null; const 예 = rows.reduce((a, i) => a + i.예산, 0); const 집 = rows.reduce((a, i) => a + i.집행, 0); return `BMS 예산 ${won(예)}원 · 집행 ${won(집)}원 (${예 ? ((집 / 예) * 100).toFixed(1) : '-'}%)`; };
  comp.forEach((x, i) => {
    const k = content.단위공사[x.준공ID] || {};
    const 만료 = (k.계약기간 || {}).만료;
    c.push(p(`${i + 1}) ${x.명칭}  —  ${k.계약상대자 || x.수행사 || ''}`, { bold: true, size: 20, before: 160 }));
    if (k.개요) c.push(p(k.개요, { size: 18, left: 300 }));
    c.push(p(`· 공정 ${x.물리적진도율 ?? 0}% · 계약만료 ${만료 ? kdate(만료) : '확인 필요'} · ${bmsFor(k.BMS항목) || 'BMS 대응 항목 없음'}`, { size: 18, left: 300, color: '1F3864' }));
    (k.특기검사 || []).filter((t) => ['쟁점', '기술협상', '분쟁', '인증', '자산', '운영'].includes(t.구분)).forEach((t) => c.push(p(`· [${t.구분}] ${t.항목}: ${t.기준}`, { size: 18, left: 300 })));
    if ((k.확인필요 || []).length) c.push(p(`· 확인 필요: ${k.확인필요.join('; ')}`, { size: 18, left: 300, color: '7F6000' }));
  });

  c.push(h2('4. 단위공사별 종결 현황'));
  const insBy = Object.fromEntries(ins.map((x) => [x.준공ID, x]));
  const hoBy = Object.fromEntries(ho.map((x) => [x.준공ID, x]));
  const 진행 = (rec) => { if (!rec) return '-'; const n = (rec.단계 || []).filter((d) => d.상태 === '완료').length; const m = (rec.단계 || []).length; const on = (rec.단계 || []).find((d) => d.상태 === '진행중'); return `${n}/${m}${on ? `\n(${on.코드} 진행)` : ''}`; };
  c.push(table(['준공ID', '단위공사', '계약상대자', '준공 상태', '필수문서', '준공검사', '이관', '계약만료'],
    comp.map((x) => { const 필 = x.문서.filter((d) => d.필수여부 !== false); const 확 = 필.filter((d) => ['제출완료', '확정'].includes(d.상태)).length;
      const kk = content.단위공사[x.준공ID] || {}; const 만료 = (kk.계약기간 || {}).만료;
      return [{ t: x.준공ID, align: 'c' }, x.명칭, kk.계약상대자 || x.수행사 || '', { t: x.상태, align: 'c' }, { t: `${확}/${필.length}`, align: 'c', ...(확 < 필.length ? { color: 'C00000' } : {}) },
        { t: 진행(insBy[x.준공ID]), align: 'c' }, { t: 진행(hoBy[x.준공ID]), align: 'c' }, { t: 만료 ? kdate(만료) : (x.비고 || '').replace('준공예정 ', ''), align: 'c' }]; }),
    [12, 24, 16, 10, 9, 10, 9, 10]));

  if (ins.length) {
    c.push(h2('5. 준공검사 진행'));
    for (const x of ins) {
      c.push(p(`■ ${x.대상명} (${x.검사ID})`, { bold: true, size: 20 }));
      c.push(p(`검사기간 ${kdate((x.검사기간 || {}).시작)} ~ ${kdate((x.검사기간 || {}).종료)} · 대상설비 ${(x.대상설비 || []).length}건 · 판정 ${(x.대상설비 || []).filter((e) => e.판정).length}건 · 지적 ${(x.지적사항 || []).length}건`, { size: 19, left: 200 }));
      (x.계획서검토의견 || []).forEach((t, i) => c.push(p(`${i + 1}) ${t}`, { size: 18, left: 400 })));
    }
  }

  c.push(h2(bmsExec ? '6. 정산 — 사업비 집행(BMS 정본)' : '6. 정산 — 보조비목별 집행(증빙 원장)'));
  if (bmsExec) {
    c.push(table(['보조비목', '항목수', '예산', '집행', '잔액', '집행률'],
      bmsExec.비목별.map((b) => [`${b.비목}(${b.비목코드 || '-'})`, { t: b.항목수, align: 'c' }, { t: won(b.예산), align: 'r' }, { t: won(b.집행), align: 'r' }, { t: won(b.잔액), align: 'r', ...(b.잔액 < 0 ? { color: 'C00000' } : {}) }, { t: (b.집행률 * 100).toFixed(1) + '%', align: 'c' }])
        .concat([[{ t: '합계', align: 'c', bold: true, fill: 'F2F2F2' }, { t: bmsExec.항목.length, align: 'c', bold: true, fill: 'F2F2F2' }, { t: won(bmsExec.합계.예산), align: 'r', bold: true, fill: 'F2F2F2' }, { t: won(bmsExec.합계.집행), align: 'r', bold: true, fill: 'F2F2F2' }, { t: won(bmsExec.합계.잔액), align: 'r', bold: true, fill: 'F2F2F2' }, { t: (bmsExec.합계.집행률 * 100).toFixed(1) + '%', align: 'c', bold: true, fill: 'F2F2F2' }]]),
      [24, 9, 18, 18, 18, 13]));
    const 경고 = bmsExec.항목.filter((i) => i.품질경고);
    if (경고.length) c.push(p(`※ BMS 데이터 확인 필요: ${경고.map((i) => `${i.항목명}(${i.품질경고.join(', ')})`).join(' / ')}`, { size: 16, color: 'C00000', before: 60 }));
    c.push(p('※ 세목 단위 총괄명세서(증빙 원장 기준)는 별지 제3호 총괄명세서로 자동 생성된다.', { size: 16, color: '595959', before: 40 }));
  } else {
    const 집행by = {};
    for (const e of evidence) 집행by[`${e.비목코드}-${e.세목코드}`] = (집행by[`${e.비목코드}-${e.세목코드}`] || 0) + e.집행금액;
    c.push(table(['보조비목', '보조세목', '예산집행계획', '집행액', '집행률'],
      budget.map((b) => { const v = 집행by[`${b.비목코드}-${b.세목코드}`] || 0;
        return [`${b.보조비목}(${b.비목코드})`, `${b.보조세목}(${b.세목코드})`, { t: won(b.예산집행계획), align: 'r' }, { t: won(v), align: 'r' }, { t: b.예산집행계획 ? ((v / b.예산집행계획) * 100).toFixed(1) + '%' : '-', align: 'c' }]; }),
      [20, 22, 22, 22, 14]));
  }

  c.push(h2('7. 검증 지적사항(축별)'));
  const 행 = Object.values(규칙집계).sort((a, b) => ['준공', '이관', '정산'].indexOf(a.축) - ['준공', '이관', '정산'].indexOf(b.축) || b.오류 - a.오류);
  c.push(table(['축', '규칙', '오류', '경고', '근거', '예시'],
    행.length ? 행.map((g) => [{ t: g.축, align: 'c' }, { t: g.규칙, align: 'c' }, { t: g.오류, align: 'c', ...(g.오류 ? { color: 'C00000', bold: true } : {}) }, { t: g.경고, align: 'c' }, g.근거 || '', (g.예 || '').slice(0, 70)])
      : [[{ t: '지적사항 없음', align: 'c', span: 6 }]],
    [8, 9, 8, 8, 25, 42]));

  c.push(h2('8. 제출 패키지 점검'));
  const 패키지 = fs.existsSync(path.join(ROOT, 'codes/submission-package.json')) ? read('codes/submission-package.json').묶음 : [];
  const 출력 = fs.existsSync(path.join(ROOT, 'output')) ? fs.readdirSync(path.join(ROOT, 'output')).map((n) => n.normalize('NFC')) : [];
  for (const g of 패키지) {
    c.push(p(`□ ${g.묶음}`, { bold: true, before: 120, size: 20 }));
    c.push(p(`근거: ${g.근거} / 기한: ${g.기한}`, { size: 17, color: '595959', left: 200 }));
    c.push(table(['서　류', '작성·확보 주체', '상태'], g.서류.map((d) => {
      const n = d.산출물 ? 출력.filter((o) => o.startsWith(d.산출물)).length : 0;
      const 상태 = d.산출물 ? (n ? `자동생성 ${n}건\n(서명·날인 필요)` : '생성 대기') : '외부 확보 필요';
      return [d.서류, d.작성, { t: 상태, align: 'c', color: d.산출물 ? (n ? '1A6B3C' : 'C00000') : '7F6000' }];
    }), [44, 34, 22]));
  }

  c.push(h2('9. 회신 대기 확인사항'));
  const 질의 = (base.미확정사항 || []).filter((x) => x.상태 !== '회신완료');
  c.push(table(['질의', '항목', '확인처', '중요도', '상태'],
    질의.map((x) => [{ t: x.질의번호 || '-', align: 'c' }, x.항목, { t: x.확인처, align: 'c' }, { t: x.중요도, align: 'c' }, { t: x.상태, align: 'c' }]), [8, 52, 18, 10, 12]));

  c.push(h2('10. 다음 단계'));
  const 다음 = [];
  for (const x of ins) { const s = (x.단계 || []).find((d) => d.상태 !== '완료' && d.상태 !== '해당없음'); if (s) 다음.push(`${x.대상명}: ${s.코드} ${단계명(s.코드)}${s.일자 ? ` (${kdate(s.일자)})` : ''}`); }
  for (const h of ho.filter((y) => { const c0 = comp.find((cc) => cc.준공ID === y.준공ID); return c0 && c0.상태 === '준공완료' && y.상태 !== '인수완료'; })) {
    const s = (h.단계 || []).find((d) => d.상태 !== '완료' && d.상태 !== '해당없음'); if (s) 다음.push(`${h.명칭}: 이관 ${s.코드} ${단계명(s.코드)}`);
  }
  const 임박 = comp.map((x) => ({ x, d: ((content.단위공사[x.준공ID] || {}).계약기간 || {}).만료 })).filter((o) => o.d && o.d >= 오늘 && !['준공완료', '인계완료'].includes(o.x.상태));
  if (임박.length) 다음.push(`계약 만료 대응: ${임박.map((o) => `${o.x.명칭}(${kdate(o.d)})`).join(', ')} — 준공계 접수 또는 일시정지·변경계약`);
  if (profile && profile.사업기간 && profile.사업기간.연장 && /대기/.test(profile.사업기간.연장.상태 || '')) 다음.push(`사업기간 연장(${kdate(profile.사업기간.연장.신청종료일)}) 승인 통보 시 단위 계약 변경계약 및 원장 기준일 갱신`);
  if (assets.length > 보고) 다음.push(`중요재산 취득보고 ${assets.length - 보고}건 (통합관리지침 §46①)`);
  if (질의.length) 다음.push(`기준정보 확정 질의 ${질의.length}건 회신 (R-01 해소)`);
  (다음.length ? 다음 : ['없음']).forEach((t, i) => c.push(p(`${i + 1}) ${t}`, { size: 19, left: 200 })));

  c.push(p(`㈜제일엔지니어링종합건축사사무소 PMO · 원장 커밋 기준 자동 생성(${kdate(오늘)})`, { align: AlignmentType.CENTER, size: 16, color: '595959', before: 400 }));
  files.push(K.build(ROOT, c, `사업종결_추진현황_${오늘.replace(/-/g, '')}.docx`, 머리));
}

// ══════════════════════════════════════════════════════════
(async () => {
  console.log('사업 종결 최종산출물 생성 (준공 → 이관 → 정산)');
  if (!ONLY || ONLY === '준공') 준공산출물();
  if (!ONLY || ONLY === '이관') 이관산출물();
  if (!ONLY || ONLY === '종합') 종합보고();
  const done = await Promise.all(files);
  console.log(`완료: ${done.length}건 → output/`);
})().catch((e) => { console.error(e); process.exit(1); });
