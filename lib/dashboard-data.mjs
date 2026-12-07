import {day,reportDays} from '../public/report.mjs';
import {estimateCost} from '../public/board.mjs';

export const pageSize = 50;

export function taskOffset(value) {
  return typeof value==='string' && /^\d{1,9}$/.test(value)?Number(value):0;
}

export function dashboardReports(snapshot) {
  const dates=new Set(reportDays(new Date(snapshot.synced)));
  const buckets=new Map();
  const eventsByRun=new Map();
  const models=new Map();
  for(const route of snapshot.routes ?? []){
    if(!models.has(route.ticket))models.set(route.ticket,route.model);
  }
  for(const event of snapshot.usage){
    const run=event.run?.split('-')[0];
    if(run){
      if(!eventsByRun.has(run))eventsByRun.set(run,[]);
      eventsByRun.get(run).push(event);
    }
    const date=day(event.at);
    if(!dates.has(date))continue;
    const {type,provider,model}=event;
    const key=JSON.stringify([date,type,provider,model]);
    if(!buckets.has(key))buckets.set(key,{date,at:date+'T12:00:00Z',type,provider,model,tokens:0,unknown:0});
    const bucket=buckets.get(key);
    if(Number.isFinite(event.tokens))bucket.tokens+=event.tokens;
    else bucket.unknown++;
  }
  const taskCosts=Object.fromEntries((snapshot.taskCostKeys ?? snapshot.tasks ?? [])
    .filter(task=>eventsByRun.has(task.runKey))
    .map(task=>[task.runKey,estimateCost(eventsByRun.get(task.runKey),models.get(task.identifier))]));
  const {tasks,taskCostKeys,usage,prs,...meta}=snapshot;
  return {...meta,taskCosts,usage:[...buckets.values()],prs:prs.filter(pr=>pr.merged && dates.has(day(pr.merged)))};
}
