export const SUMMARY_TIME_ZONE='America/Bogota';

// Scheduled work starts at 21:00 Colombia. Callbacks may drain the queue during this hour.
export function isSummaryProcessingWindow(now=new Date()){
  const date=new Date(now);
  if(!Number.isFinite(date.getTime()))return false;
  const hour=Number(new Intl.DateTimeFormat('en-US',{timeZone:SUMMARY_TIME_ZONE,hour:'2-digit',hourCycle:'h23'}).format(date));
  return hour===21;
}
