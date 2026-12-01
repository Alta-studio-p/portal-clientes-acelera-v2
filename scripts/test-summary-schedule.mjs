import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isSummaryProcessingWindow} from '../lib/summary-schedule.mjs';
import {dispatchSummaries} from '../lib/claude-summary-store.mjs';

assert.equal(isSummaryProcessingWindow('2026-12-02T01:59:59Z'),false);
assert.equal(isSummaryProcessingWindow('2026-12-02T02:00:00Z'),true);
assert.equal(isSummaryProcessingWindow('2026-12-02T02:59:59Z'),true);
assert.equal(isSummaryProcessingWindow('2026-12-02T03:00:00Z'),false);
assert.equal(isSummaryProcessingWindow('2026-12-02T12:00:00Z'),false);
assert.equal(isSummaryProcessingWindow('2027-01-01T02:00:00Z'),true);
assert.equal(isSummaryProcessingWindow('invalid'),false);
const config=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
assert.equal(config.crons.find(c=>c.path==='/api/internal/claude-summary').schedule,'0 2 * * *');
const hook=readFileSync(new URL('../app/api/internal/fathom-followup/route.ts',import.meta.url),'utf8');
assert(!hook.includes('dispatchSummaries'));
const callback=readFileSync(new URL('../app/api/internal/claude-summary/route.ts',import.meta.url),'utf8');
assert.match(callback,/result.status===200&&!job.fixture\)after/);
const prior=process.env.CLAUDE_SUMMARIES_ENABLED;process.env.CLAUDE_SUMMARIES_ENABLED='1';
try{
  const noWork=async()=>{throw Error('Outside schedule must not read, send mail or start jobs');};
  for(const now of ['2026-12-02T01:00:00Z','2026-12-02T15:00:00Z','2026-12-02T03:00:00Z'])assert.deepEqual(await dispatchSummaries(noWork,{now:new Date(now)}),{status:'outside_schedule',started:0});
}finally{if(prior===undefined)delete process.env.CLAUDE_SUMMARIES_ENABLED;else process.env.CLAUDE_SUMMARIES_ENABLED=prior;}
console.log('PASS: 21:00 Colombia cron, UTC boundaries, no daytime processing, queued webhooks and callback continuation.');
