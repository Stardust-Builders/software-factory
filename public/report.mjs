// Days follow the viewer's time zone. The hosted server has no viewer, so it reads FACTORY_TIME_ZONE.
const dateParts = new Intl.DateTimeFormat('en', {
  timeZone: globalThis.process?.env?.FACTORY_TIME_ZONE || undefined, year: 'numeric', month: '2-digit', day: '2-digit'
});

export function day(value) {
  const parts = Object.fromEntries(dateParts.formatToParts(new Date(value)).map(({type,value})=>[type,value]));
  return [parts.year, parts.month, parts.day].join('-');
}
export function reportDays(now = new Date()) {
  const today = day(now);
  return Array.from({length:30},(_,i)=>new Date(Date.parse(today+'T12:00:00Z')-(29-i)*86400000).toISOString().slice(0,10));
}

export function report(data, type, now = new Date()) {
  const days = reportDays(now);
  const usage = Object.fromEntries(days.map(date=>[date,{codex:0,claude:0,glm:0,unknown:0}]));
  for(const event of data.usage) {
    const row = usage[event.date ?? day(event.at)];
    if (!row || (type && type !== event.type)) continue;
    row.unknown += event.unknown ?? (event.tokens == null ? 1 : 0);
    if(Number.isFinite(event.tokens) && event.provider in row)row[event.provider]+=event.tokens;
  }
  const merges = data.prs.filter(pr=>pr.merged && days.includes(day(pr.merged)) && (!type || type===pr.type));
  return {usage,merges};
}

export function capacityTone(used, minutesUntilReset, windowMinutes) {
  if (!Number.isFinite(used) || minutesUntilReset <= 0) return 'neutral';
  if (used >= 100) return minutesUntilReset <= 15 ? 'watch' : 'critical';
  if (minutesUntilReset <= 15) return 'healthy';

  // Raise the warning threshold as the reset approaches, with a three-hour cap.
  const horizon = Math.min(windowMinutes * 0.2, 180);
  const urgency = Math.min(1, (minutesUntilReset - 15) / (horizon - 15));
  if (used >= 100 - 5 * urgency) return 'critical';
  if (used >= 100 - 15 * urgency) return 'watch';
  return 'healthy';
}
