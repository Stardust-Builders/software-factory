import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import tasks from '../api/tasks.js';
import {sign} from './auth.mjs';

test('review comments are accepted only after a durable enqueue and acked by receipt', async t => {
  Object.assign(process.env, {
    FACTORY_OWNER_EMAIL:'owner@example.test', FACTORY_SESSION_SECRET:randomUUID(),
    AUTH_GOOGLE_ID:'test', AUTH_GOOGLE_SECRET:'test', INGEST_TOKEN:randomUUID(),
    RUNTIME_CACHE_DISABLE_BUILD_CACHE:'true', FACTORY_ORIGINS:'https://factory.example.test',
    FACTORY_TASK_BACKEND:'postgres', FACTORY_DATABASE_URL:'postgresql://user:password@ep-test.factory-test.example/factory'
  });
  const origin='https://factory.example.test';
  const session=await sign({email:process.env.FACTORY_OWNER_EMAIL},'session','5m',origin);
  process.env.VERCEL_OIDC_TOKEN=await sign({},'queue-test','1h',origin);
  delete process.env.VERCEL_OIDC_TOKEN_FILE;
  const headers={host:new URL(origin).host,origin,'content-type':'application/json',
    cookie:'__Host-factory_session='+session};
  const runner={authorization:'Bearer '+process.env.INGEST_TOKEN,'x-factory-task-backend':'postgres'};
  const command={action:'comment',id:randomUUID(),taskId:'task',reviewId:'revision',note:'Please revise.'};
  const record={task:{id:'task',status:'Awaiting Approval',review:{id:'revision'}}};

  async function request(method,headers,body){
    const res={setHeader(){},status(code){this.code=code;return this;},json(data){this.data=data;},end(){}};
    await tasks({method,headers,body},res);
    return res;
  }

  let stored;
  let unavailable=true;
  let acknowledged=false;
  const receipt='lease+/=';
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(new URL(url).hostname==='api.factory-test.example'){
      return Response.json({fields:[{name:'version',dataTypeID:23},{name:'record',dataTypeID:3802}],
        rows:[[1,JSON.stringify(record)]]});
    }
    assert.equal(options.headers.Authorization,'Bearer '+process.env.VERCEL_OIDC_TOKEN);
    if(options.method==='DELETE'){
      assert.ok(url.endsWith('/lease/'+encodeURIComponent(receipt)));
      acknowledged=true;
      return new Response(null,{status:204});
    }
    if(options.headers.Accept){
      const envelope={body:Buffer.from(stored).toString('base64'),receiptHandle:receipt};
      return new Response('invalid envelope\n'+JSON.stringify(envelope)+'\n');
    }
    assert.equal(options.headers['Vqs-Idempotency-Key'],command.id);
    if(unavailable)return new Response(null,{status:503});
    stored=options.body;
    return new Response(null,{status:201});
  });
  const unconfigured=process.env.FACTORY_TASK_BACKEND;
  delete process.env.FACTORY_TASK_BACKEND;
  assert.equal((await request('GET',runner)).code,503);
  assert.equal((await request('POST',headers,command)).code,503);
  process.env.FACTORY_TASK_BACKEND=unconfigured;
  assert.equal((await request('GET',{authorization:runner.authorization})).code,409);
  assert.equal((await request('POST',headers,{...command,reviewId:'old'})).code,409);
  assert.equal((await request('POST',headers,command)).code,503);
  unavailable=false;
  assert.equal((await request('POST',headers,command)).code,202);
  const [pending]=(await request('GET',runner)).data;
  assert.equal(pending.note,command.note);
  assert.equal(pending.id,command.id);
  assert.equal(pending.receiptHandle,receipt);
  assert.equal((await request('PATCH',runner,{id:command.id})).code,400);
  assert.equal(acknowledged,false);
  assert.equal((await request('PATCH',runner,pending)).code,204);
  assert.equal(acknowledged,true);
});

test('intake rejects empty and invalid media before enqueueing', async () => {
  const {acceptTask}=await import('./task-intake.mjs');
  const create={id:randomUUID(),action:'create',project:'Example',title:'Task',description:'Requirement'};
  const outcomes=[];
  const options={projects:[{name:'Example'}],enqueue:command=>outcomes.push(command)};
  const submit=async file=>{
    const res={status(code){this.code=code;return this;},json(){},end(){}};
    await acceptTask({body:{...create,attachments:[{name:'proof.png',type:'image/png',...file}]}},res,options);
    return res.code;
  };
  assert.equal(await submit({data:''}),400);
  assert.equal(await submit({data:'Zh=='}),400);
  assert.equal(await submit({type:'image/svg+xml',data:'Zg=='}),400);
  assert.equal(await submit({data:'Zg=='}),202);
  assert.equal(outcomes.length,1);
});

test('hosted presence reports postgres or an explicit unconfigured state', async () => {
  const {default:snapshot}=await import('../api/snapshot.js');
  process.env.INGEST_TOKEN=randomUUID();
  process.env.RUNTIME_CACHE_DISABLE_BUILD_CACHE='true';
  const presence=async()=>{
    const res={setHeader(){},status(code){this.code=code;return this;},json(data){this.data=data;},end(){}};
    await snapshot({method:'GET',query:{presence:'1'},headers:{authorization:'Bearer '+process.env.INGEST_TOKEN}},res);
    return res;
  };
  process.env.FACTORY_TASK_BACKEND='postgres';
  assert.equal((await presence()).data.taskBackend,'postgres');
  delete process.env.FACTORY_TASK_BACKEND;
  assert.equal((await presence()).data.taskBackend,'unconfigured');
});
