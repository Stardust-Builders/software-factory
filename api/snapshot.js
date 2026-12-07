import {dashboardReports,taskOffset} from '../lib/dashboard-data.mjs';
import {configuredProjects} from '../lib/projects.mjs';
import {postgresTasks,taskState} from '../lib/task-state.mjs';
import {googleEnabled,verify} from '../lib/auth.mjs';
import {liveStatus,markDashboardOpen,readLiveSnapshot,writeLiveSnapshot} from '../lib/live-cache.mjs';
import {timingSafeEqual,createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest();
const same=(a,b)=>Boolean(b)&&timingSafeEqual(hash(a||''),hash(b));

export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  const writing=req.method==='POST';
  const presence=req.method==='GET' && req.query?.presence==='1';
  if(!writing && req.method!=='GET') return res.status(405).end();
  const auth=req.headers.authorization||'';
  const allowed=writing||presence?same(auth,'Bearer '+(process.env.INGEST_TOKEN||''))&&process.env.INGEST_TOKEN:
    googleEnabled()?(await verify(req,'session'))?.email===process.env.FACTORY_OWNER_EMAIL.toLowerCase():
    same(Buffer.from(auth.replace(/^Basic /,''),'base64').toString(), (process.env.DASHBOARD_USER||'admin')+':'+process.env.DASHBOARD_PASSWORD)&&process.env.DASHBOARD_PASSWORD;
  if(!allowed){
    if(!writing && !presence && googleEnabled())return res.status(401).json({login:'/api/auth/login'});
    if(!writing && !presence)res.setHeader('WWW-Authenticate','Basic realm="Factory"');
    return res.status(401).end();
  }
  try {
    if(presence)return res.json({...await liveStatus(),taskBackend:postgresTasks()?'postgres':'unconfigured'});
    if(!postgresTasks())return res.status(503).json({error:'Set FACTORY_TASK_BACKEND=postgres to use the hosted dashboard.'});
    if(writing){
      const snapshot=req.body;
      if(!snapshot||!Array.isArray(snapshot.usage)||!Array.isArray(snapshot.prs)||
         !Array.isArray(snapshot.attention)||!Number.isFinite(Date.parse(snapshot.synced)))return res.status(400).end();
      await writeLiveSnapshot(dashboardReports(snapshot));
      return res.status(204).end();
    }
    if(typeof req.query?.task==='string'){
      const ref=req.query.task.trim();
      if(!ref || ref.length>120)return res.status(400).end();
      const task=await taskState().findTask(ref);
      return task?res.json(task):res.status(404).end();
    }
    await markDashboardOpen();
    const snapshot=await readLiveSnapshot();
    const offset=taskOffset(req.query?.offset);
    const page=await taskState().dashboard(offset);
    const projects=configuredProjects() ?? snapshot?.projects ?? [];
    return res.json({...{usage:[],prs:[],attention:[],synced:null},...snapshot,projects,...page,
      taskOffset:offset,taskDetails:true});
  } catch(error){
    console.error('Factory live snapshot unavailable',error.name);
    return res.status(503).json({error:'The dashboard cannot read live data right now.'});
  }
}
