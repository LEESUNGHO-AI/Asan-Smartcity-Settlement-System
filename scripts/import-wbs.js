#!/usr/bin/env node
/**
 * WBS(공정관리) → 공정 스냅숏 (data/wbs-progress.json)
 * 대시보드 사업 개요의 계획·실적 공정률과 대분류별 공정을 매일 가져온다.
 * 사용법: node scripts/import-wbs.js [--file <path>] [--dry-run]
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const FILE = (() => { const i = argv.indexOf('--file'); return i >= 0 ? argv[i + 1] : null; })();
const URL = 'https://raw.githubusercontent.com/LEESUNGHO-AI/Asan-Smartcity-WBS/main/data/summary-data.json';

(async () => {
  let w;
  try {
    if (FILE) w = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    else { const r = await fetch(URL); if (!r.ok) throw new Error(`HTTP ${r.status}`); w = await r.json(); }
  } catch (e) { console.log(`WBS: ${e.message} — 기존 data/wbs-progress.json 유지`); return; }
  const pick = (x) => ({ 명칭: x.name, 과업: x.total, 완료: x.done, 진행: x.inProg, 지연: x.delayed, 대기: x.waiting,
    계획공정률: x.plannedRate, 실적공정률: x.actualRate, 편차: x.deviation });
  const out = {
    출처: 'WBS 공정관리 (LEESUNGHO-AI/Asan-Smartcity-WBS, data/summary-data.json)',
    WBS기준일시: w.meta?.generatedAtKst || null,
    갱신일시: new Date().toISOString(),
    전체: w.total ? pick(w.total) : null,
    대분류: (w.byCategory || []).map(pick),
  };
  console.log(`WBS 공정 연동 (${out.WBS기준일시 || '?'}) 계획 ${out.전체?.계획공정률}% / 실적 ${out.전체?.실적공정률}%`);
  if (!argv.includes('--dry-run')) fs.writeFileSync(path.join(ROOT, 'data/wbs-progress.json'), JSON.stringify(out, null, 2) + '\n');
})().catch((e) => { console.error(e.message); process.exit(1); });
