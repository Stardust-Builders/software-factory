import {read,write,mergePath} from '../lib/storage.mjs';
import {createHash,timingSafeEqual} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest();

export default async function handler(req,res){
  if(req.method!=='POST')return res.status(405).end();
  if(!process.env.INGEST_TOKEN || !timingSafeEqual(hash(req.headers.authorization||''),hash('Bearer '+process.env.INGEST_TOKEN)))return res.status(401).end();
  const {url,merged}=req.body||{};
  if(typeof url!=='string'||!/^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+$/.test(url)||!Number.isFinite(Date.parse(merged)))return res.status(400).end();
  await write(mergePath(url),{merged});
  res.status(204).end();
}
