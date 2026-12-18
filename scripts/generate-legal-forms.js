#!/usr/bin/env node
/**
 * 법정서식 4종 생성기 — 「보조사업 실적보고서 및 정산보고서 작성지침」
 *
 *   별지 제1호  실적보고서
 *   별지 제2호  정산보고서
 *   별지 제3호  보조비목·보조세목별 총괄명세서   (정산보고서 첨부)
 *   별지 제4호  일자별 집행명세서                (정산보고서 첨부)
 *
 * 별첨4(집행결과 제출 양식)은 이 사업의 자체 양식이고, 이 파일은 보조금법령상
 * 법정서식이다. 둘 다 필요하다 — 자체 양식은 국토부·협회 제출용, 법정서식은
 * 보조금법 제27조에 따른 실적·정산 보고용.
 *
 * 사업비를 보조금·지방자치단체부담금·자기부담금으로 구분 작성한다(작성지침 §4④).
 *
 * 사용법:
 *   node scripts/generate-legal-forms.js --org JEIL
 *   node scripts/generate-legal-forms.js --org JEIL --status 확정,제출완료
 */

const fs = require('fs');
const path = require('path');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  WidthType, ShadingType, AlignmentType, BorderStyle, VerticalAlign,
  Footer, PageNumber, PageBreak, PageOrientation, convertMillimetersToTwip,
} = require('docx');

const ROOT = path.resolve(__dirname, '..');
const FONT = '맑은 고딕';
let W = 9639; // 가로 문서는 14570
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ORG = arg('--org', 'JEIL');
const STATUS = arg('--status', '확정,제출완료,검토중,보완필요').split(',').map((s) => s.trim());

const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const base = read('data/baseline.json');
const budget = read('data/budget.json').레코드;
const codes = read('codes/expense-categories.json');
const orgs = read('codes/organizations.json').코드;
const 기관명 = (orgs.find((o) => o.코드 === ORG) || {}).명칭 || ORG;

const comp = read('data/completion.json').레코드;
const assets = read('data/assets.json').레코드;
const content = fs.existsSync(path.join(ROOT, 'codes/project-content.json')) ? read('codes/project-content.json') : { 단위공사: {} };
const profile = fs.existsSync(path.join(ROOT, 'codes/project-profile.json')) ? read('codes/project-profile.json') : {};
const 성과지표 = profile.성과지표 || [];
const 정보 = profile.사업정보 || {};
const 단위 = profile.단위사업 || {};
const 제출처 = profile.제출처 || { 수신: '국토교통부장관' };
const subs = read('codes/subprojects.json').코드;
const unitMap = read('codes/bms-unit-map.json');
const bms = fs.existsSync(path.join(ROOT, 'data/bms-execution.json')) ? read('data/bms-execution.json') : null;
const wbs = fs.existsSync(path.join(ROOT, 'data/wbs-progress.json')) ? read('data/wbs-progress.json') : null;
// BMS 단위사업별 예산·집행 (bms-unit-map 기준)
const 단위사업비 = {};
for (const it of (bms ? bms.항목 : [])) {
  const k = unitMap.매핑[it.항목명] || unitMap.기본값;
  const o = (단위사업비[k] = 단위사업비[k] || { 예산: 0, 집행: 0, 항목: [] });
  o.예산 += it.예산; o.집행 += it.집행; o.항목.push(it.항목명);
}
const all = read('data/evidence.json').레코드.filter((e) => e.기관 === ORG && STATUS.includes(e.검토상태));

const num = (n) => (n ?? 0).toLocaleString('ko-KR');
const 천원 = (n) => Math.round((n ?? 0) / 1000).toLocaleString('ko-KR');
const kdate = (s) => (s ? String(s).replace(/-/g, '. ') + '.' : '        .    .    .');
const pct = (b, a) => (a > 0 ? ((b / a) * 100).toFixed(1) + '%' : '-');
const 비목순 = codes.비목.map((b) => b.코드);
const 오늘 = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // KST

// ── 재원 분류: 국비=보조금, 도비+시비=지방자치단체부담금, 자기부담금 ──
function 재원3분류(list) {
  const r = { 보조금: 0, 지방비: 0, 자부담: 0 };
  for (const e of list) {
    if (e.재원 === '국비') r.보조금 += e.집행금액;
    else if (e.재원 === '도비' || e.재원 === '시비') r.지방비 += e.집행금액;
    else if (e.재원 === '자기부담금') r.자부담 += e.집행금액;
    else r.보조금 += e.집행금액; // 미구분은 잠정적으로 보조금으로
  }
  return r;
}

// ── 조립 도구 ────────────────────────────────────────────
const r = (t, o = {}) => new TextRun({ text: String(t), font: FONT, size: o.size || 19, bold: !!o.bold, color: o.color || '000000' });
const p = (t, o = {}) => new Paragraph({
  alignment: o.align || AlignmentType.LEFT,
  spacing: { before: o.before ?? 40, after: o.after ?? 40, line: (o.size || 19) > 26 ? undefined : 300 },
  indent: o.left ? { left: o.left } : undefined,
  children: [r(t, o)],
});
const 표제 = (t, 서식) => [
  new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { after: 60 }, children: [r(`[${서식}]`, { size: 16, color: '595959' })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 260 }, children: [new TextRun({ text: t, font: FONT, size: 34, bold: true, characterSpacing: 80 })] }),
];
const 절 = (t) => new Paragraph({ spacing: { before: 280, after: 120 }, children: [r(t, { size: 22, bold: true })] });

function cell(t, o = {}) {
  return new TableCell({
    width: { size: o.w, type: WidthType.DXA }, columnSpan: o.span, rowSpan: o.rspan,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 44, bottom: 44, left: 70, right: 70 },
    shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
    children: String(t).split('\n').map((line) => new Paragraph({
      alignment: o.align === 'c' ? AlignmentType.CENTER : o.align === 'r' ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { before: 14, after: 14, line: 280 },
      children: [r(line, { size: o.size || 17, bold: o.bold, color: o.color })],
    })),
  });
}
function table(headers, rows, weights) {
  const s = weights.reduce((a, b) => a + b, 0);
  const cols = weights.map((x) => Math.round(W * x / s));
  cols[cols.length - 1] = W - cols.slice(0, -1).reduce((a, b) => a + b, 0);
  const body = rows.map((row) => {
    let idx = 0;
    return new TableRow({
      children: row.map((c) => {
        const o = typeof c === 'object' && c !== null ? c : { t: c };
        const span = o.span || 1;
        const wsum = cols.slice(idx, idx + span).reduce((a, b) => a + b, 0);
        idx += span;
        return cell(o.t, { w: wsum, align: o.align, bold: o.bold, fill: o.fill, color: o.color, span: o.span, rspan: o.rspan, size: o.size });
      }),
    });
  });
  const head = headers ? [new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, { w: cols[i], align: 'c', bold: true, fill: 'D9E2F3' })) })] : [];
  return new Table({ columnWidths: cols, width: { size: W, type: WidthType.DXA }, rows: [...head, ...body] });
}
const kv = (rows, lw = 22) => table(null, rows.map((row) => {
  if (row.length === 2) return [{ t: row[0], align: 'c', bold: true, fill: 'F2F2F2' }, { t: row[1] }];
  return [{ t: row[0], align: 'c', bold: true, fill: 'F2F2F2' }, { t: row[1] }, { t: row[2], align: 'c', bold: true, fill: 'F2F2F2' }, { t: row[3] }];
}), rows[0] && rows[0].length === 4 ? [16, 34, 16, 34] : [lw, 100 - lw]);
const 빈칸 = (h = 3) => table(null, [[{ t: '\n'.repeat(h) }]], [100]);

// ── 미확정 경고 ──────────────────────────────────────────
const 미확정 = [];
if (!base.사업.사업기간.confirmed) 미확정.push('사업기간');
if (!base.사업.총사업비.confirmed) 미확정.push('총사업비');
const 재원미구분 = all.filter((e) => e.재원 === '미구분').length;

function 초안배너() {
  const msg = [];
  if (미확정.length) msg.push(`기준정보 미확정: ${미확정.join(', ')}`);
  if (재원미구분) msg.push(`재원 미구분 ${num(재원미구분)}건 — 보조금으로 잠정 분류됨`);
  if (!msg.length) return [];
  return [new Paragraph({
    spacing: { after: 160 }, shading: { type: ShadingType.CLEAR, fill: 'FFF2CC', color: 'auto' },
    children: [r('※ [초안] ' + msg.join(' / ') + ' — 확정 후 재생성 필요', { size: 16, bold: true, color: 'C00000' })],
  })];
}

// ════════════════════════════════════════════════════════
// 공식 서식 공통 — 「보조사업 정산보고서 작성지침」 별지 제1~4호 구성에 맞춘다
//   1. 일반현황  2. 당해연도 협약 보조사업비(ⓐ~ⓔ)  …
// 재원 구분: 보조금(ⓐ)=국고보조금(국비), 지자체부담금(ⓑ)=시도(도비)·시군구(시비), 자기부담금(ⓒ)
// ════════════════════════════════════════════════════════
const 협약 = (() => {
  const g = base.사업.총사업비.재원별 || {};
  const a = g.국비 || 0, b1 = g.도비 || 0, b2 = g.시비 || 0, c0 = g.자기부담금 || 0;
  return { a, b1, b2, b: b1 + b2, c: c0, d: a + b1 + b2 + c0 };
})();
function 재원별(list) {
  const r0 = { a: 0, b1: 0, b2: 0, c: 0 };
  for (const e of list) {
    if (e.재원 === '국비') r0.a += e.집행금액;
    else if (e.재원 === '도비') r0.b1 += e.집행금액;
    else if (e.재원 === '시비') r0.b2 += e.집행금액;
    else if (e.재원 === '자기부담금') r0.c += e.집행금액;
    else r0.a += e.집행금액;
  }
  r0.b = r0.b1 + r0.b2; r0.d = r0.a + r0.b + r0.c;
  return r0;
}
// 집행 정본 = BMS. 재원별 집행은 e나라도움 재원 확정 전까지 협약 재원 비율로 안분한다.
const 정본집행 = (() => {
  const T = bms ? bms.합계.집행 : all.reduce((s0, e) => s0 + e.집행금액, 0);
  const k = (x) => (협약.d ? Math.round(T * x / 협약.d) : 0);
  const o = { a: k(협약.a), b1: k(협약.b1), b2: k(협약.b2), c: k(협약.c) };
  o.b2 += T - (o.a + o.b1 + o.b2 + o.c); // 반올림 차이는 시군구에
  o.b = o.b1 + o.b2; o.d = T; o.출처 = bms ? `BMS ${bms.BMS기준일시}` : '증빙 원장';
  return o;
})();
const 금 = (n) => (n === null || n === undefined ? '' : 천원(n));
const 미기재 = '(e나라도움 등록정보 확인 후 기재)';
function 일반현황() {
  const 사 = base.사업;
  return kv([
    ['중앙관서명', 사.소관부처 || '국토교통부', '전담기관', 사.전담기관 || '한국스마트도시협회'],
    ['프로그램명', 사.프로그램명 || 미기재, '단위사업명', 사.단위사업명 || 미기재],
    ['세부사업명', 사.세부사업명 || 미기재, '내역사업명', 사.내역사업명 || '-'],
    ['상위보조사업', 사.상위보조사업명 || 정보.상위보조사업명 || '강소형 스마트도시 조성사업(국토교통부)', '보조사업명', 사.사업명],
    ['사업유형', 정보.사업유형 || '-', '사업위치', 정보.사업위치 || '-'],
    ['주관기관', 정보.주관기관 || '아산시', '수행체계', 정보.수행체계 || '-'],
    ['협약기간', 정보.협약기간 || '-', '사업계획 근거', 정보.실시계획 || '-'],
    ['보조사업자', 기관명, '대표자', '상무 이성호  (인)'],
    ['보조사업 담당자', '사업관리(PMO) 담당', '제 출 일', kdate(오늘)],
    ['총 사업기간', `${kdate(사.사업기간.개시일)} ~ ${kdate(사.사업기간.종료일)}`, '당해연도 사업기간', `${kdate(오늘.slice(0, 4) + '-01-01')} ~ ${kdate(사.사업기간.종료일)}`],
  ]);
}
function 협약표() {
  const 비율 = (x) => (협약.d ? ((x / 협약.d) * 100).toFixed(1) + '%' : '-');
  return table(
    ['보조금(ⓐ)\n국고보조금', '지자체부담금(ⓑ)\n시도', '지자체부담금(ⓑ)\n시군구', '자기부담금\n(ⓒ)', '합계\n(ⓓ=ⓐ+ⓑ+ⓒ)', '보조금비율\n(ⓔ=ⓐ÷ⓓ)'],
    [[{ t: 금(협약.a), align: 'r' }, { t: 금(협약.b1), align: 'r' }, { t: 금(협약.b2), align: 'r' }, { t: 금(협약.c), align: 'r' }, { t: 금(협약.d), align: 'r', bold: true }, { t: 비율(협약.a), align: 'c' }]],
    [18, 17, 17, 14, 18, 16]);
}

// ════════════════════════════════════════════════════════
// 별지 제1호 — 보조사업 실적보고서
// ════════════════════════════════════════════════════════
function 실적보고서() {
  const c = [];
  const 집 = 재원별(all);
  c.push(...표제('보조사업 실적보고서', '별지 제1호서식'));
  c.push(...초안배너());
  c.push(절('1. 일반현황'), 일반현황());
  c.push(절('2. 당해연도 협약 보조사업비'));
  c.push(p('(단위: 천원 · 총보조사업비 기준)', { align: AlignmentType.RIGHT, size: 16 }));
  c.push(협약표());
  c.push(p('※ 간접보조사업자(호서대·충남연구원·KAIST) 이전분을 포함한 총보조사업비 기준임', { size: 16, color: '595959', before: 60 }));

  c.push(절('3. 보조사업의 목표, 사업수행 실적 및 목표달성 여부'));
  c.push(p(`□ 사업목표 — ${profile.부제 || base.사업.세부사업명 || ''}`, { bold: true, before: 60 }));
  for (const t of (정보.사업목적 || [])) c.push(p('○ ' + t, { size: 18, left: 200 }));
  if ((정보.승인경위 || []).length) {
    c.push(p('□ 주요 추진경위', { bold: true, before: 120 }));
    c.push(table(['일자', '내용'], 정보.승인경위.map((g) => [{ t: g.일자.replace(/-/g, '.'), align: 'c' }, g.내용]), [14, 86]));
  }
  c.push(p('가. 사업성과', { bold: true, before: 160 }));
  const 준공완료 = comp.filter((x) => x.상태 === '준공완료').length;
  const 산출 = [];
  if (wbs) 산출.push(['종합 공정률(%)', 'WBS 실적공정률 (185개 과업 가중)'.replace('185', wbs.전체.과업), '100', String(wbs.전체.실적공정률), pct(wbs.전체.실적공정률, 100)]);
  if (bms) 산출.push(['사업비 집행률(%)', 'BMS 집행액 ÷ 총사업비', '100', (bms.합계.집행률 * 100).toFixed(1), pct(bms.합계.집행, bms.합계.예산)]);
  산출.push(['단위공사 준공(건)', '준공검사 완료 단위공사 수', String(comp.length), String(준공완료), pct(준공완료, comp.length)]);
  산출.push(['중요재산 취득·등재(건)', '자산대장 등재 건수(취득가액 50만원 이상)', '-', String(assets.filter((a) => a.기관 === ORG && (a.취득가액 || 0) >= 500000).length), '-']);
  const kpi = 성과지표.map((k) => {
    const cp = k.준공ID && comp.find((x) => x.준공ID === k.준공ID);
    let 실 = k.실적 ?? '', 률 = '';
    if (!실 && cp) 실 = /준공계/.test(k.목표) ? (cp.상태 === '준공완료' ? '준공완료' : `${cp.상태} ${cp.물리적진도율 ?? 0}%`) : `공정 ${cp.물리적진도율 ?? 0}%`;
    if (cp && /^\d+(\.\d+)?%$/.test(k.목표)) 률 = pct(cp.물리적진도율 ?? 0, parseFloat(k.목표));
    if (cp && /준공계/.test(k.목표)) 률 = cp.상태 === '준공완료' ? '100.0%' : '';
    return [`${k.구분 ? `[${k.구분}] ` : ''}${k.지표}`, k.산식 || '', String(k.목표 ?? ''), 실 || '준공·운영 개시 후 측정', 률];
  });
  c.push(table(['성과지표(단위)', '측정방법 또는 산식', '목표치', '실적치', '달성률'],
    [[{ t: '(산출지표 — 구축 실적)', span: 5, bold: true, fill: 'F2F2F2' }],
      ...산출.map((x) => [x[0], x[1], { t: x[2], align: 'c' }, { t: x[3], align: 'c' }, { t: x[4], align: 'c' }]),
      [{ t: `(성과지표 — ${profile.성과지표근거 || '실시계획 KPI'})`, span: 5, bold: true, fill: 'F2F2F2' }],
      ...(kpi.length ? kpi.map((x) => [x[0], x[1], { t: x[2], align: 'c' }, { t: x[3], align: 'c' }, { t: x[4], align: 'c' }])
        : [['', '', '', '', ''], ['', '', '', '', '']])],
    [24, 34, 12, 14, 16]));
  c.push(p(`※ 산출지표 기준: WBS ${wbs ? wbs.WBS기준일시 : '-'}, BMS ${bms ? bms.BMS기준일시 : '-'}`, { size: 16, color: '595959', before: 40 }));
  if (!성과지표.length) c.push(p('※ 실시계획서 성과지표를 codes/project-profile.json 성과지표에 등록하면 자동 기재됨', { size: 16, color: 'C00000' }));
  else c.push(p('※ 구축형 지표의 실적은 준공 대장(공정률·준공 여부)에서 자동 산출, 이용·운영형 지표는 서비스 개시 후 측정하여 기재', { size: 16, color: '595959' }));
  if ((profile.운영성과지표 || []).length) {
    c.push(p('□ 운영기간 성과목표(구축 후 3년, 참고)', { bold: true, before: 120 }));
    c.push(table(['구분', '성과지표', '1차년도', '2차년도', '3차년도'], profile.운영성과지표.map((x) => [x[0], x[1], { t: x[2], align: 'c' }, { t: x[3], align: 'c' }, { t: x[4], align: 'c' }]), [22, 33, 15, 15, 15]));
    c.push(p(`※ ${profile.운영성과지표근거 || ''}`, { size: 16, color: '595959', before: 40 }));
  }
  c.push(p('나. 세부추진계획 및 실적', { bold: true, before: 160 }));
  c.push(p('(단위: 천원)', { align: AlignmentType.RIGHT, size: 16 }));
  let 예T = 0, 집T = 0;
  const 세부 = subs.map((sp) => {
    const 비 = 단위사업비[sp.코드] || { 예산: 0, 집행: 0 };
    예T += 비.예산; 집T += 비.집행;
    const 공사 = comp.filter((x) => x.단위사업 === sp.코드);
    const 계획 = 공사.map((x) => {
      const k = (content.단위공사 || {})[x.준공ID] || {};
      const 내용 = (k.구축내용 || []).slice(0, 4).map((z) => `${z.항목}${z.수량 ? ' ' + z.수량 : ''}`).join(', ');
      return `- ${x.명칭}${k.계약상대자 ? ` (${k.계약상대자})` : ''}${내용 ? ': ' + 내용 : ''}`;
    }).join('\n') || (sp.비고 || '');
    const 실적 = 공사.map((x) => `${x.상태} ${x.물리적진도율 ?? 0}%`).join('\n') || '-';
    return [{ t: sp.명칭, align: 'c' }, 계획, { t: 금(비.예산), align: 'r' }, { t: 금(비.집행), align: 'r' }, { t: 실적, align: 'c' }];
  });
  세부.push([{ t: '합　계', align: 'c', bold: true, fill: 'F2F2F2' }, { t: '', fill: 'F2F2F2' }, { t: 금(예T), align: 'r', bold: true, fill: 'F2F2F2' }, { t: 금(집T), align: 'r', bold: true, fill: 'F2F2F2' }, { t: pct(집T, 예T), align: 'c', bold: true, fill: 'F2F2F2' }]);
  c.push(table(['단위사업', '추진계획(세부과제·계약상대자·구축 내용)', '사업비', '집행액', '추진실적\n(상태·공정)'], 세부, [14, 44, 14, 14, 14]));
  c.push(p('※ 사업비·집행액은 BMS 예산관리 정본을 단위사업으로 집계(codes/bms-unit-map.json). 사업관리(PMO)에는 인건비·운영비·여비 포함', { size: 16, color: '595959', before: 60 }));
  c.push(p('다. 재원조달실적', { bold: true, before: 160 }));
  c.push(p('(단위: 천원)', { align: AlignmentType.RIGHT, size: 16 }));
  const 행 = (n, z, o = {}) => [{ t: n, align: 'c', ...o }, ...[z.a, z.b1, z.b2, z.c, z.d].map((v) => ({ t: 금(v), align: 'r', ...o }))];
  const 비율행 = ['조달비율', ...[협약.a, 협약.b1, 협약.b2, 협약.c, 협약.d].map((v) => ({ t: pct(v, 협약.d), align: 'c' }))];
  c.push(table(['구분', '국고보조금', '시도(도비)', '시군구(시비)', '자기부담금', '계'],
    [행('조달계획(협약)', 협약), [{ t: 비율행[0], align: 'c' }, ...비율행.slice(1)], 행('집행실적', 정본집행, { bold: true, fill: 'F2F2F2' }), 행('증빙 확정분', 집)],
    [16, 18, 17, 17, 14, 18]));
  c.push(p(`※ 집행실적은 ${정본집행.출처} 집행액을 협약 재원 비율로 안분한 값(e나라도움 재원별 집행 확정 시 대체). 증빙 확정분은 증빙 원장 [${STATUS.join(', ')}] ${num(all.length)}건`, { size: 16, color: '595959', before: 60 }));

  c.push(절('4. 목표 달성·미달성·초과달성의 원인 분석'));
  c.push(p(`□ 종합: 단위공사 ${comp.length}건 중 준공완료 ${준공완료}건, 진행 ${comp.length - 준공완료}건` + (wbs ? ` / 종합 공정률 ${wbs.전체.실적공정률}%(계획 ${wbs.전체.계획공정률}%, 편차 ${wbs.전체.편차}%p)` : ''), { size: 18, bold: true }));
  for (const t of (profile.원인분석 || [])) c.push(p('○ ' + t, { size: 18, left: 200 }));
  c.push(p('□ 미달성분 처리: 사업기간 연장 승인 시 잔여 공정·사업비를 차기 이월(ⓠ)하여 2027. 3. 31.까지 준공, 불승인 시 기성검사·감액 후 잔액 반환', { size: 18, before: 80 }));
  c.push(절('5. 외부 지적사항 및 향후 개선계획'));
  const 지적 = profile.외부지적사항 || [];
  c.push(table(['외부 지적사항(국회, 감사원 등)', '향후 개선계획'], 지적.length ? 지적.map((x) => [x.지적, x.개선]) : [['', ''], ['', '']], [50, 50]));
  c.push(p('※ 첨부: 정산보고서(별지 제2호), 사업계획서, 그 밖에 중앙관서의 장이 정하는 서류', { size: 16, color: '595959', before: 100 }));
  c.push(...서명부('보조사업 실적을 위와 같이 보고합니다.'));
  return c;
}

// ════════════════════════════════════════════════════════
// 별지 제2호 — 보조사업 정산보고서 (ⓐ~ⓤ 산출)
// ════════════════════════════════════════════════════════
function 정산보고서() {
  const c = [];
  const 집 = 재원별(all);
  c.push(...표제('보조사업 정산보고서', '별지 제2호서식'));
  c.push(...초안배너());
  c.push(절('1. 일반현황'), 일반현황());
  c.push(절('2. 당해연도 협약 보조사업비'));
  c.push(p('(단위: 천원 · 총보조사업비 기준)', { align: AlignmentType.RIGHT, size: 16 }));
  c.push(협약표());

  c.push(절('3. 보조사업비 사용실적 및 보조금반환액 산출'));
  c.push(p('(단위: 천원)', { align: AlignmentType.RIGHT, size: 16 }));
  const 열 = (o) => [o.a, o.b, o.c, o.a == null ? null : (o.a || 0) + (o.b || 0) + (o.c || 0)];
  const 협 = { a: 협약.a, b: 협약.b, c: 협약.c };
  const f = { a: 정본집행.a, b: 정본집행.b, c: 정본집행.c };
  const z = { a: 0, b: 0, c: 0 };
  const m = { a: 협.a - f.a, b: 협.b - f.b, c: 협.c - f.c };
  const 행 = [
    ['당기분 협약액', 'ⓓ', 협],
    ['당기분 집행액', 'ⓕ', f],
    ['전기이월액', 'ⓖ', z],
    ['전기이월분 집행액', 'ⓗ', z],
    ['집행액 계', 'ⓘ=ⓕ+ⓗ', f],
    ['수익금 발생액', 'ⓙ', z],
    ['수익금 반환액', 'ⓚ', z],
    ['수익금 미반환액', 'ⓛ=ⓙ-ⓚ', z],
    ['당기분 집행잔액', 'ⓜ=ⓓ-ⓕ', m],
    ['전기이월잔액', 'ⓝ=ⓖ-ⓗ', z],
    ['집행잔액', 'ⓞ=ⓜ+ⓝ', m],
    ['발생이자', 'ⓟ', { a: null, b: null, c: null }],
    ['차기 이월액', 'ⓠ', z],
    ['반환대상액(이자 제외)', 'ⓡ=ⓞ+ⓟ+ⓚ-ⓠ', m],
  ];
  c.push(table(['구　분', '기호·산식', '보조금', '지자체부담금', '자기부담금', '계'],
    행.map(([n, s, o]) => { const v = 열(o); return [n, { t: s, align: 'c' }, { t: 금(v[0]), align: 'r' }, { t: 금(v[1]), align: 'r' }, { t: 금(v[2]), align: 'r' }, { t: 금(v[3]), align: 'r', bold: true }]; }),
    [22, 18, 15, 15, 14, 16]));
  c.push(p('□ 반환액', { bold: true, before: 160 }));
  c.push(table(['보조금 반환액(ⓢ)', '지자체부담금 반환액(ⓣ)', '자기부담금 정산잔액(ⓤ=ⓡ-ⓢ-ⓣ)'],
    [[{ t: 금(m.a) + ' + 이자', align: 'c' }, { t: 금(m.b) + ' + 이자', align: 'c' }, { t: 금(m.c), align: 'c' }]], [34, 33, 33]));
  c.push(p(`※ 집행액(ⓕ)은 ${정본집행.출처} 집행 ${num(정본집행.d)}원을 협약 재원 비율로 안분함. 증빙 원장 확정분은 ${num(집.d)}원(별지 제4호)으로 차액은 증빙 이관 후 일치시킴`, { size: 16, color: 'C00000', before: 60 }));
  c.push(p('※ 총 사업기간 누계를 당기분으로 산출함(전기이월 0). 발생이자(ⓟ)는 보조금 전용계좌 이자 확정 후 기재', { size: 16, color: '595959' }));
  c.push(p('※ 반환액은 재원별 사용금액 잔액 기준(작성지침 주4). 사업기간 연장 승인 시 차기 이월액(ⓠ)으로 처리', { size: 16, color: '595959' }));
  c.push(p('※ 첨부: 별지 제3호 보조비목별 총괄명세서, 별지 제4호 보조비목별 일자별 집행내역, 보조금 전용계좌 거래내역, 정산보고서 검증보고서(대상 시), 회계감사보고서(교부 10억원 이상 사업자)', { size: 16, color: '595959', before: 60 }));
  c.push(...서명부('위와 같이 보조사업비를 정산하여 보고합니다.'));
  return c;
}

// ════════════════════════════════════════════════════════
// 별지 제3호 — 보조비목별 총괄명세서 (+ 보조사업비 변동 현황)
// ════════════════════════════════════════════════════════
function 총괄명세서() {
  const c = [];
  c.push(...표제('보조비목별 총괄명세서', '별지 제3호서식'));
  c.push(...초안배너());
  c.push(kv([['보조사업자', 기관명, '보조사업명', base.사업.사업명]]));
  if (bms) {
    c.push(절(`가. 보조비목별 총괄 (BMS 정본, ${bms.BMS기준일시})`));
    c.push(p('(단위: 원)', { align: AlignmentType.RIGHT, size: 16 }));
    const 증 = {};
    for (const e of all) 증[e.비목코드] = (증[e.비목코드] || 0) + e.집행금액;
    let 증T = 0;
    const rows0 = bms.비목별.map((b) => { 증T += 증[b.비목코드] || 0; return [{ t: `${b.비목}(${b.비목코드})`, align: 'c' }, { t: num(b.예산), align: 'r' }, { t: num(b.집행), align: 'r' }, { t: num(b.잔액), align: 'r' }, { t: pct(b.집행, b.예산), align: 'c' }, { t: num(증[b.비목코드] || 0), align: 'r' }]; });
    rows0.push([{ t: '합　계', align: 'c', bold: true, fill: 'F2F2F2' }, { t: num(bms.합계.예산), align: 'r', bold: true, fill: 'F2F2F2' }, { t: num(bms.합계.집행), align: 'r', bold: true, fill: 'F2F2F2' }, { t: num(bms.합계.잔액), align: 'r', bold: true, fill: 'F2F2F2' }, { t: pct(bms.합계.집행, bms.합계.예산), align: 'c', bold: true, fill: 'F2F2F2' }, { t: num(증T), align: 'r', bold: true, fill: 'F2F2F2' }]);
    c.push(table(['보조비목', '예산(A)', '집행액(B)', '집행잔액(A-B)', '집행률', '증빙 확정분'], rows0, [16, 18, 18, 18, 11, 19]));
    c.push(p('※ 증빙 확정분이 집행액보다 적은 비목은 증빙 이관(e나라도움 집행내역 대조) 후 별지 제4호에 반영 필요', { size: 16, color: 'C00000', before: 60 }));
    c.push(절('나. 보조세목별 명세 (증빙 원장 기준)'));
  }
  c.push(p('(단위: 원)', { align: AlignmentType.RIGHT, size: 16, before: 100 }));
  const 집행 = {};
  for (const e of all) 집행[`${e.비목코드}-${e.세목코드}`] = (집행[`${e.비목코드}-${e.세목코드}`] || 0) + e.집행금액;
  const sorted = [...budget].sort((a, b) => (비목순.indexOf(a.비목코드) - 비목순.indexOf(b.비목코드)) || a.세목코드.localeCompare(b.세목코드));
  let A = 0, B = 0;
  const rows = sorted.map((b) => {
    const v = 집행[`${b.비목코드}-${b.세목코드}`] || 0; A += b.예산집행계획; B += v;
    return [{ t: `${b.보조비목}(${b.비목코드})`, align: 'c' }, { t: `${b.보조세목}(${b.세목코드})`, align: 'c' },
      { t: num(b.예산집행계획), align: 'r' }, { t: num(v), align: 'r' }, { t: num(b.예산집행계획 - v), align: 'r' }, { t: pct(v, b.예산집행계획), align: 'c' }];
  });
  rows.push([{ t: '합　계', align: 'c', bold: true, fill: 'F2F2F2', span: 2 },
    { t: num(A), align: 'r', bold: true, fill: 'F2F2F2' }, { t: num(B), align: 'r', bold: true, fill: 'F2F2F2' },
    { t: num(A - B), align: 'r', bold: true, fill: 'F2F2F2' }, { t: pct(B, A), align: 'c', bold: true, fill: 'F2F2F2' }]);
  c.push(table(['보조비목', '보조세목', '예산집행계획(A)', '집행액(B)', '집행잔액(A-B)', '집행률(B/A)'], rows, [16, 18, 18, 18, 18, 12]));
  c.push(p(`※ 집행액은 증빙 원장 검토상태 [${STATUS.join(', ')}] ${num(all.length)}건의 합계임`, { size: 16, color: '595959', before: 80 }));
  c.push(절('보조사업비 변동 현황'));
  const 변동 = budget.filter((b) => b.변경사유 || b.변경이력);
  c.push(table(['보조비목', '보조세목', '예산집행계획', '사　유'],
    변동.length ? 변동.map((b) => [`${b.보조비목}(${b.비목코드})`, `${b.보조세목}(${b.세목코드})`, { t: num(b.예산집행계획), align: 'r' }, b.변경사유 || JSON.stringify(b.변경이력)])
      : [['', '', '', '실시계획 변경(비목 변경) 승인 시 기재']], [18, 20, 20, 42]));
  return c;
}

// ════════════════════════════════════════════════════════
// 별지 제4호 — 보조비목별 일자별 집행내역 (비목별 소계)
// ════════════════════════════════════════════════════════
function 일자별명세서() {
  const c = [];
  c.push(...표제('보조비목별 일자별 집행내역', '별지 제4호서식'));
  c.push(...초안배너());
  c.push(kv([['보조사업자', 기관명, '보조사업명', base.사업.사업명]]));
  c.push(p(`(단위: 원 · 총 ${num(all.length)}건)`, { align: AlignmentType.RIGHT, size: 16, before: 100 }));
  const rows = [];
  let 총 = 0;
  for (const 코드 of [...new Set([...비목순, ...all.map((e) => e.비목코드)])]) {
    const list = all.filter((e) => e.비목코드 === 코드).sort((a, b) => a.세목코드.localeCompare(b.세목코드) || a.집행일자.localeCompare(b.집행일자));
    if (!list.length) continue;
    let 소 = 0;
    for (const e of list) {
      소 += e.집행금액;
      rows.push([{ t: `${e.보조비목}(${e.비목코드})`, align: 'c' }, { t: `${e.보조세목}(${e.세목코드})`, align: 'c' },
        { t: e.집행일자.replace(/-/g, '.'), align: 'c' }, { t: num(e.집행금액), align: 'r' }, e.사용목적 || '', { t: e.지급방식 || '', align: 'c' }]);
    }
    총 += 소;
    rows.push([{ t: `${list[0].보조비목} 소계 (${num(list.length)}건)`, align: 'c', bold: true, fill: 'F2F2F2', span: 3 }, { t: num(소), align: 'r', bold: true, fill: 'F2F2F2' }, { t: '', fill: 'F2F2F2', span: 2 }]);
  }
  rows.push([{ t: '합　계', align: 'c', bold: true, fill: 'D9E2F3', span: 3 }, { t: num(총), align: 'r', bold: true, fill: 'D9E2F3' }, { t: '', fill: 'D9E2F3', span: 2 }]);
  c.push(table(['보조비목', '보조세목', '집행일자', '집행금액', '사용목적', '지급방식'], rows, [14, 16, 12, 14, 32, 12]));
  return c;
}

// ════════════════════════════════════════════════════════
// 중요재산 현황 — 국고보조금 운영관리지침 서식(취득 후 15일 이내, 매년 6·12월 변동 보고)
// ════════════════════════════════════════════════════════
function 중요재산현황() {
  const c = [];
  const W0 = W; W = 14570; // A4 가로
  c.push(...표제('중요재산 현황', '국고보조금 운영관리지침 중요재산 현황 서식'));
  c.push(...초안배너());
  c.push(kv([['중앙관서명', base.사업.소관부처 || '국토교통부', '세부사업명', base.사업.세부사업명 || base.사업.사업명], ['보조사업자', 기관명, '기 준 일', kdate(오늘)]]));
  const list = assets.filter((a) => a.기관 === ORG && (a.취득가액 || 0) >= 500000).sort((a, b) => (b.취득가액 || 0) - (a.취득가액 || 0));
  const 비 = 협약.d ? { a: 협약.a / 협약.d, b: 협약.b / 협약.d, c: 협약.c / 협약.d } : { a: 1, b: 0, c: 0 };
  let T = 0;
  const rows = list.map((a, i) => {
    const v = a.취득가액 || 0; T += v;
    return [{ t: i + 1, align: 'c' }, a.재산명, { t: a.재산구분 || '', align: 'c' }, (단위[a.단위사업] || {}).목적 || '스마트도시 서비스', (단위[a.단위사업] || {}).주소 || a.설치장소 || '', { t: `${a.수량 || 1}`, align: 'c' },
      { t: num(v), align: 'r' }, { t: num(Math.round(v * 비.a)), align: 'r' }, { t: num(Math.round(v * 비.b)), align: 'r' }, { t: num(Math.round(v * 비.c)), align: 'r' },
      { t: (a.취득일 || '').replace(/-/g, '.'), align: 'c' }, { t: (a.처분제한 && (a.처분제한.만료일 || a.처분제한.기간)) || '', align: 'c' }, { t: a.관리주체 || 기관명, align: 'c' }];
  });
  rows.push([{ t: `계 ${list.length}건`, span: 6, align: 'c', bold: true, fill: 'F2F2F2' }, { t: num(T), align: 'r', bold: true, fill: 'F2F2F2' },
    { t: num(Math.round(T * 비.a)), align: 'r', bold: true, fill: 'F2F2F2' }, { t: num(Math.round(T * 비.b)), align: 'r', bold: true, fill: 'F2F2F2' }, { t: num(Math.round(T * 비.c)), align: 'r', bold: true, fill: 'F2F2F2' }, { t: '', span: 3, fill: 'F2F2F2' }]);
  c.push(p('(단위: 원)', { align: AlignmentType.RIGHT, size: 16, before: 100 }));
  c.push(table(['No', '재산명', '유형', '목적(용도)', '주소(설치장소)', '수량', '취득가액 계', '국고보조금', '지자체부담금', '자기부담금', '취득일자', '처분제한기간', '소유자구분'], rows,
    [3, 18, 5, 9, 12, 4, 9, 9, 9, 4, 8, 8, 5]));
  c.push(p('※ 재원별 취득가액은 협약 재원 비율(국비 50%·지방비 50%)로 안분한 값임. 계약별 실제 재원으로 확정 후 보고', { size: 15, color: 'C00000', before: 60 }));
  c.push(p('※ 현재가액·처분제한기간은 아산시 재산 등재 및 중앙관서 고시 기준으로 기재. 50만원 미만 물품 제외', { size: 15, color: '595959' }));
  W = W0;
  c.landscape = true;
  return c;
}

// ── 서명부 ──────────────────────────────────────────────
function 서명부(문구) {
  return [
    p(문구, { align: AlignmentType.CENTER, before: 400, size: 21 }),
    p(kdate(오늘), { align: AlignmentType.CENTER, before: 200, after: 240, size: 21 }),
    p(`보조사업자 : ${기관명}`, { align: AlignmentType.CENTER, size: 20, bold: true }),
    p('상무  이 성 호  (인)', { align: AlignmentType.CENTER, size: 20, bold: true, after: 300 }),
    p(`${제출처.수신} 귀하`, { align: AlignmentType.CENTER, size: 21, bold: true }),
    ...(제출처.경유 ? [p(`(경유: ${제출처.경유})`, { align: AlignmentType.CENTER, size: 18 })] : []),
  ];
}

// ── 빌드 ────────────────────────────────────────────────
function build(children, file) {
  const doc = new Document({
    styles: { default: { document: { run: { font: FONT, size: 19 } } } },
    sections: [{
      properties: { page: { ...(children.landscape ? { size: { orientation: PageOrientation.LANDSCAPE } } : {}), margin: { top: convertMillimetersToTwip(20), bottom: convertMillimetersToTwip(20), left: convertMillimetersToTwip(20), right: convertMillimetersToTwip(20) } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: ['- ', PageNumber.CURRENT, ' -'], font: FONT, size: 16, color: '595959' })] })] }) },
      children,
    }],
  });
  return Packer.toBuffer(doc).then((b) => {
    const out = path.join(ROOT, 'output', file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, b);
    console.log('  ' + file);
  });
}

(async () => {
  console.log(`법정서식 생성 — ${기관명} / 확정대상 ${all.length}건`);
  const d = 오늘.replace(/-/g, '');
  await build(실적보고서(), `[별지1호]실적보고서_${ORG}_${d}.docx`);
  await build(정산보고서(), `[별지2호]정산보고서_${ORG}_${d}.docx`);
  await build(총괄명세서(), `[별지3호]총괄명세서_${ORG}_${d}.docx`);
  await build(일자별명세서(), `[별지4호]일자별집행내역_${ORG}_${d}.docx`);
  await build(중요재산현황(), `중요재산현황_${ORG}_${d}.docx`);
  const 집행 = all.reduce((s, e) => s + e.집행금액, 0);
  console.log(`  집행액 ${num(집행)}원 · 집행률 ${pct(집행, base.사업.총사업비.금액)}`);
  if (미확정.length || 재원미구분) console.log(`  ⚠ 초안 — ${[...미확정, 재원미구분 ? '재원미구분' : ''].filter(Boolean).join(', ')}`);
})().catch((e) => { console.error(e); process.exit(1); });
