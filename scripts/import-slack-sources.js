#!/usr/bin/env node
/**
 * Slack #준공서류 채널 → 원본 접수대장(data/source-register.json)
 *
 * 채널에 올라온 파일 목록을 읽어 파일명으로 단위공사(준공ID)·서류명을 판별해 기록한다.
 * 원본 파일은 받지 않는다(공개 저장소). 목록·판별 결과만 남긴다.
 * 판별(수기)·반영·비고 칸은 다시 가져와도 그대로 둔다.
 *
 * 필요: SLACK_BOT_TOKEN (scope: channels:history, files:read — 비공개 채널이면 groups:history)
 * 토큰이 없으면 아무것도 바꾸지 않고 끝낸다.
 *
 *   node scripts/import-slack-sources.js                 채널에서 가져오기
 *   node scripts/import-slack-sources.js --file list.json   [{id,name,title,filetype,size,created}] 목록으로 반영
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const REG = path.join(ROOT, 'data/source-register.json');
const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'codes/source-rules.json'), 'utf8'));
const argv = process.argv.slice(2);
const fileArg = (() => { const i = argv.indexOf('--file'); return i >= 0 ? argv[i + 1] : null; })();
const CHANNEL = process.env.SLACK_SOURCE_CHANNEL || rules.채널;

const norm = (s) => String(s || '').toLowerCase().replace(/[_\-]+/g, ' ');
function 판별(name, title) {
  const s = norm(name) + ' ' + norm(title);
  const hit = (list) => list.find((r) => r.키워드.some((k) => s.includes(norm(k))));
  const u = hit(rules.단위공사);
  const d = hit(rules.문서);
  return { 준공ID: u ? u.준공ID : null, 문서명: d ? d.문서명 : null, 판별: u || d ? '자동' : '미분류' };
}

function get(url, token) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { Authorization: 'Bearer ' + token } }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    }).on('error', reject);
  });
}

async function fromSlack(token) {
  const files = [];
  let cursor = '';
  for (let page = 0; page < 50; page++) {
    const u = `https://slack.com/api/conversations.history?channel=${CHANNEL}&limit=200${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`;
    const j = await get(u, token);
    if (!j.ok) throw new Error('Slack API: ' + j.error);
    for (const m of j.messages || []) for (const f of m.files || []) files.push(f);
    cursor = j.response_metadata && j.response_metadata.next_cursor;
    if (!cursor) break;
  }
  return files;
}

(async () => {
  let files;
  if (fileArg) files = JSON.parse(fs.readFileSync(fileArg, 'utf8'));
  else {
    const token = process.env.SLACK_BOT_TOKEN;
    if (!token) { console.log('SLACK_BOT_TOKEN 없음 — 접수대장을 그대로 둡니다.'); return; }
    try { files = await fromSlack(token); } catch (e) {
      console.log('Slack 읽기 실패 — 접수대장을 그대로 둡니다: ' + e.message); return;
    }
  }
  const reg = JSON.parse(fs.readFileSync(REG, 'utf8'));
  const byId = new Map(reg.레코드.map((r) => [r.파일ID, r]));
  let 신규 = 0;
  for (const f of files) {
    if (!f || !f.id || f.mode === 'tombstone') continue;
    const old = byId.get(f.id);
    const auto = 판별(f.name, f.title);
    const rec = {
      파일ID: f.id,
      파일명: f.name || f.title || f.id,
      제목: f.title || null,
      형식: f.filetype || null,
      크기: Number.isInteger(f.size) ? f.size : null,
      게시일시: new Date((f.created || 0) * 1000).toISOString(),
      준공ID: old && old.판별 === '수기' ? old.준공ID : auto.준공ID,
      문서명: old && old.판별 === '수기' ? old.문서명 : auto.문서명,
      판별: old && old.판별 === '수기' ? '수기' : auto.판별,
      반영: old ? old.반영 ?? null : null,
      비고: old ? old.비고 ?? null : null,
    };
    if (!old) 신규++;
    byId.set(f.id, rec);
  }
  reg.레코드 = [...byId.values()].sort((a, b) => a.게시일시.localeCompare(b.게시일시));
  reg.갱신일시 = new Date().toISOString();
  fs.writeFileSync(REG, JSON.stringify(reg, null, 2) + '\n');
  const 미분류 = reg.레코드.filter((r) => r.판별 === '미분류').length;
  console.log(`원본 접수대장: 전체 ${reg.레코드.length}건 · 신규 ${신규}건 · 미분류 ${미분류}건`);
})().catch((e) => { console.error(e); process.exit(1); });
