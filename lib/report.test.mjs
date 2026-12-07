import test from 'node:test';
import assert from 'node:assert/strict';
process.env.FACTORY_TIME_ZONE='Asia/Tokyo';
const {report}=await import('../public/report.mjs');
test('attributes a late UTC turn to the next day in the configured time zone and keeps missing readings visible',()=>{
  const at='2026-12-01T23:30:00Z';
  const data={usage:[{at,type:'Product',provider:'codex',tokens:9},{at,type:'Product',provider:'claude',tokens:null}],prs:[]};
  assert.deepEqual(report(data,'Product',at).usage['2026-12-02'],{codex:9,claude:0,glm:0,unknown:1});
  assert.equal(report(data,'Tool',at).usage['2026-12-02'].codex,0);
});

test('hosted reports bound daily data and retain missing readings and task costs', async () => {
  const {dashboardReports}=await import('./dashboard-data.mjs');
  const synced='2026-12-04T12:00:00Z';
  const events=[
    {at:'2026-12-03T23:00:00Z',run:'task-build-1',type:'Product',provider:'codex',model:'gpt-6.1-sol',tokens:100},
    {at:'2026-12-04T00:00:00Z',run:'task-build-1',type:'Product',provider:'codex',model:'gpt-6.1-sol',tokens:null},
    {at:'2026-10-01T00:00:00Z',run:'task-build-1',type:'Product',provider:'codex',model:'gpt-6.1-sol',tokens:100}
  ];
  const raw={synced,usage:events,prs:[],tasks:[{runKey:'task',conversation:[{body:'private detail'}]}]};
  const summary=dashboardReports(raw);
  assert.equal(summary.tasks,undefined);
  assert.equal(summary.usage.length,1);
  assert.equal(summary.usage[0].at,'2026-12-04T12:00:00Z');
  assert.deepEqual(report(summary,'Product',new Date(synced)),report(raw,'Product',new Date(synced)));
  assert.equal(summary.taskCosts.task,0.00064);
});
