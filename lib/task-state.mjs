import {neon} from '@neondatabase/serverless';
import {pageSize} from './dashboard-data.mjs';
import {findTaskByReference} from '../public/board.mjs';

export const postgresTasks=()=>process.env.FACTORY_TASK_BACKEND==='postgres';
const database=()=>neon(process.env.FACTORY_DATABASE_URL);

export async function initializeTaskState(sql=database()){
  await sql`CREATE TABLE IF NOT EXISTS factory_tasks (
    id text PRIMARY KEY,
    version integer NOT NULL DEFAULT 1,
    record jsonb NOT NULL
  )`;
}

export function taskState(sql=database()){
  return {
    list:()=>sql`SELECT version, record FROM factory_tasks ORDER BY id`,
    async read(id){
      const [row]=await sql`SELECT version, record FROM factory_tasks WHERE id=${id}`;
      return row;
    },
    async save(id,version,record){
      if(version===0){
        const [row]=await sql`INSERT INTO factory_tasks (id, record)
          VALUES (${id}, ${JSON.stringify(record)}::jsonb)
          ON CONFLICT (id) DO NOTHING RETURNING version`;
        return row;
      }
      // Task state and its command receipts are committed in the same row.
      const [row]=await sql`UPDATE factory_tasks SET version=version+1,
        record=${JSON.stringify(record)}::jsonb
        WHERE id=${id} AND version=${version} RETURNING version`;
      return row;
    },
    async dashboard(offset=0){
      const rows=await sql`SELECT ((record->'task') - 'conversation' - 'review') ||
        CASE WHEN record->'task'->'review' IS NULL THEN '{}'::jsonb
        ELSE jsonb_build_object('review',jsonb_build_object(
          'id',record->'task'->'review'->'id','sha',record->'task'->'review'->'sha')) END AS task
        FROM factory_tasks
        ORDER BY (record->'task'->>'status' IN ('Done','Canceled','Cancelled')) ASC,
          record->'task'->>'updatedAt' DESC NULLS LAST,id
        LIMIT ${pageSize+1} OFFSET ${offset}`;
      return {tasks:rows.slice(0,pageSize).map(row=>row.task),moreTasks:rows.length>pageSize};
    },
    async findTask(reference){
      const label=reference.toUpperCase();
      const legacy=/^F-[A-F0-9]{8}$/.test(label)?'FACTORY-'+label.slice(2):label;
      const rows=await sql`SELECT record->'task' AS task FROM factory_tasks
        WHERE upper(id)=${label} OR upper(record->'task'->>'identifier') IN (${label},${legacy})
        OR upper(record->'task'->>'shortIdentifier')=${label}`;
      return findTaskByReference(rows.map(row=>row.task),reference);
    },
    async listTickets({project,status,limit,offset}){
      const conditions=[project?.toLowerCase() ?? null,status?.toLowerCase() ?? null];
      const [{total}]=await sql`SELECT count(*)::int AS total FROM factory_tasks
        WHERE (${conditions[0]}::text IS NULL OR lower(record->'task'->>'project')=${conditions[0]})
        AND (${conditions[1]}::text IS NULL OR lower(record->'task'->>'status')=${conditions[1]})`;
      if(offset>=total)return {tasks:[],total};
      const rows=await sql`SELECT (record->'task') - 'conversation' - 'review' AS task FROM factory_tasks
        WHERE (${conditions[0]}::text IS NULL OR lower(record->'task'->>'project')=${conditions[0]})
        AND (${conditions[1]}::text IS NULL OR lower(record->'task'->>'status')=${conditions[1]})
        ORDER BY record->'task'->>'updatedAt' DESC NULLS LAST,id LIMIT ${limit} OFFSET ${offset}`;
      return {tasks:rows.map(row=>row.task),total};
    }
  };
}
