import {createHash,timingSafeEqual} from 'node:crypto';

const digest=value=>createHash('sha256').update(value).digest();

export function isRunner(req){
  const token=process.env.INGEST_TOKEN;
  return Boolean(token) && timingSafeEqual(digest(req.headers.authorization || ''),digest('Bearer '+token));
}
