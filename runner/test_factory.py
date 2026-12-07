import unittest
from subprocess import CompletedProcess
from factory import approve,checks_pass

class MergeTests(unittest.TestCase):
    def test_sha_is_bound(self):
        self.assertTrue(approve('approve abc','abc'))
        self.assertFalse(approve('approve abc','def'))

    def test_checks_required(self):
        self.assertFalse(checks_pass({'statusCheckRollup':[]}))
        self.assertTrue(checks_pass({'statusCheckRollup':[{'name':'test','conclusion':'SUCCESS'}]}))

from unittest.mock import patch
from factory import advance

class VerificationRetryTests(unittest.TestCase):
    worker_error = ('Error: [vitest-pool]: Worker forks emitted error.\n'
                    'Caused by: Error: Worker exited unexpectedly with exit code 1 during starting state')

    @patch('factory.subprocess.run')
    def test_retries_a_worker_startup_error_once(self, run):
        from factory import cmd
        run.side_effect = [CompletedProcess([],1,'',self.worker_error),
                           CompletedProcess([],0,'Tests 199 passed','')]
        self.assertEqual(cmd('npm','test',retry_vitest_worker=True),'Tests 199 passed')
        self.assertEqual(run.call_count,2)

    @patch('factory.subprocess.run')
    def test_assertion_failure_takes_precedence_over_worker_startup_error(self, run):
        from factory import cmd
        run.return_value = CompletedProcess([],1,'\x1b[31mFAIL\x1b[0m suite.test.ts',self.worker_error)
        with self.assertRaises(RuntimeError):
            cmd('npm','test',retry_vitest_worker=True)
        run.assert_called_once()

    @patch('factory.subprocess.run')
    def test_a_second_worker_startup_error_still_blocks(self, run):
        from factory import cmd
        run.return_value = CompletedProcess([],1,'',self.worker_error)
        with self.assertRaisesRegex(RuntimeError,'during starting state'):
            cmd('npm','test',retry_vitest_worker=True)
        self.assertEqual(run.call_count,2)

class ApprovalFlow(unittest.TestCase):
    def setUp(self):
        from factory import pr_reconciled,review_id
        pr_reconciled.clear()
        self.r={'key':'pilot','review_target':dict(repo='org/repo',number=1,base='main'),'stage':'Awaiting Approval','branch':'factory/pilot','after':'2026-11-01','sha':'aabb','round':1,'auto':False,'pr':'https://github.com/org/repo/pull/1'}
        self.i={'id':'issue','state':{'name':'Awaiting Approval'},'labels':{'nodes':[]},'comments':{'nodes':[]},'inverseRelations':{'nodes':[]}}
        self.p={'repo':'org/repo','branch':'main'}
        self.pr={'mergedAt':None,'number':1,'url':self.r['pr'],'baseRefName':'main','mergeable':'MERGEABLE','headRefOid':'aabb','state':'OPEN','statusCheckRollup':[{'name':'test','conclusion':'SUCCESS'}]}
        self.review=review_id(self.r)
    def approve(self):
        self.r['dashboard_approval']=self.review
        self.i['state']['name']='In Review'
    @patch('factory.cmd')
    @patch('factory.ghpr')
    def test_a_chat_reply_cannot_approve(self,pr,cmd):
        pr.return_value=self.pr
        self.i['comments']['nodes'].append({'id':'reply','createdAt':'2026-11-02','body':'approve aabb','user':{'name':'You'}})
        advance(self.i,self.r,self.p,{}, {})
        cmd.assert_not_called()
        self.assertEqual(self.i['state']['name'],'Awaiting Approval')
    @patch('factory.cmd')
    @patch('factory.ghpr')
    def test_a_label_cannot_approve(self,pr,cmd):
        pr.return_value=self.pr
        self.r['auto']=True
        self.i['labels']['nodes']=[{'id':'approval','name':'approved'},{'name':'auto-merge'}]
        advance(self.i,self.r,self.p,{}, {})
        cmd.assert_not_called()
    @patch('factory.cmd')
    @patch('factory.ghpr')
    def test_approval_of_another_revision_does_not_merge(self,pr,cmd):
        pr.return_value=self.pr
        self.r['dashboard_approval']='pilot/1/older'
        advance(self.i,self.r,self.p,{}, {})
        cmd.assert_not_called()
    @patch('factory.cmd')
    @patch('factory.ghpr')
    def test_unchecked_approved_review_waits_for_ci(self,pr,cmd):
        self.approve()
        self.pr['statusCheckRollup']=[]
        pr.return_value=self.pr
        advance(self.i,self.r,self.p,{}, {})
        cmd.assert_not_called()
        self.assertEqual(self.r['merge_wait'],'checking')
    @patch('factory.comment')
    @patch('factory.set_status')
    @patch('factory.ghpr')
    def test_approved_issue_waits_for_real_ci(self,pr,status,comment):
        self.approve()
        self.pr['statusCheckRollup']=[]
        pr.return_value=self.pr
        advance(self.i,self.r,self.p,{}, {})
        status.assert_called_once_with(self.i,'In Review',{})
        self.assertEqual(self.r['merge_wait'],'checking')
        comment.assert_not_called()

class CapacityRecovery(unittest.TestCase):
    def test_reset_or_backoff(self):
        from limits import next_retry
        snapshot={'claude':{'windows':[{'used':100,'reset':2000}]}}
        self.assertEqual(next_retry(snapshot,'claudeAgent',0,1000),2060)
        self.assertEqual(next_retry({},'codex',10,1000),4600)

    def test_capacity_is_required_even_with_label(self):
        from factory import available_providers, choose_provider
        snapshot={'claude':{'windows':[{'used':0},{'used':100}]},
                  'codex':{'windows':[{'used':87}]}}
        scores=available_providers(snapshot,{})
        self.assertEqual(choose_provider('build',{}, {'claude'},scores),'codex')
        self.assertEqual(choose_provider('review',{'builder':'codex'},set(),scores),'codex')
        self.assertEqual(available_providers(dict(snapshot,codex={'windows':[{'used':100}]}),{}),{})
        snapshot['claude']['windows'][1]['used']=95
        self.assertEqual(choose_provider('review',{'builder':'codex'},set(),
                                         available_providers(snapshot,{})),'claudeAgent')
        snapshot['claude']['stale']=True
        self.assertEqual(available_providers(snapshot,{'codex':float('inf')}),{})

    def test_glm_takes_routine_builds_and_never_reviews(self):
        from factory import available_providers, choose_provider, stage_providers
        providers={'codex':'gpt-6.1-sol','claudeAgent':'claude-sonnet-5-5','glm':'z-ai/glm-5.3'}
        open_lanes={'claude':{'windows':[{'used':40}]},'codex':{'windows':[{'used':20}]}}
        spent={'claude':{'windows':[{'used':100}]},'codex':{'windows':[{'used':100}]}}

        def builder(snapshot,run,tier,labels=frozenset(),stage='build'):
            scores=stage_providers(stage,labels,available_providers(snapshot,{}),run=run,tier=tier)
            return choose_provider(stage,run,labels,scores) if scores else None

        with patch.dict('factory.CONF',providers=providers):
            # GLM needs no usage reading to be available.
            self.assertEqual(available_providers(spent,{}),{'glm':0})
            self.assertEqual(available_providers(spent,{'glm':float('inf')}),{})
            # Low OpenRouter credit takes GLM out of rotation; a failed reading does not.
            self.assertEqual(available_providers(dict(spent,glm={'credit':{'left':0.4,'total':25}}),{}),{})
            self.assertEqual(available_providers(dict(spent,glm={'credit':{'left':0.4},'stale':True}),{}),{'glm':0})
            self.assertEqual(available_providers(dict(spent,glm={'credit':{'left':21.8,'total':25}}),{}),{'glm':0})
            # Routine work goes to GLM on the first build and the first fix, saving subscription quota.
            self.assertEqual(builder(open_lanes,{'round':1},'routine'),'glm')
            self.assertEqual(builder(open_lanes,{'round':2},'routine'),'glm')
            # A third build, a merge repair, harder work, or an ungraded task stays on a subscription.
            self.assertEqual(builder(open_lanes,{'round':3},'routine'),'codex')
            self.assertEqual(builder(open_lanes,{'round':1,'merge_repair':{'head':'abc123'}},'routine'),'codex')
            self.assertEqual(builder(open_lanes,{'round':1},'complex'),'codex')
            self.assertEqual(builder(open_lanes,{'round':1},'sensitive'),'codex')
            self.assertEqual(builder(open_lanes,{'round':1},None),'codex')
            # Labels override the profile in both directions.
            self.assertEqual(builder(open_lanes,{'round':1},'complex',{'glm'}),'glm')
            self.assertEqual(builder(open_lanes,{'round':1},'routine',{'claude'}),'claudeAgent')
            # When both subscriptions are spent, GLM builds anything rather than stall.
            self.assertEqual(builder(spent,{'round':3},'complex'),'glm')
            # Reviews of GLM work stay on a subscription lane, and wait when none has room.
            self.assertEqual(builder(open_lanes,{'round':1,'builder':'glm'},None,stage='review'),'codex')
            self.assertIsNone(builder(spent,{'round':1,'builder':'glm'},None,stage='review'))
        with patch.dict('factory.CONF',providers=providers,glmRole='fallback'):
            self.assertEqual(builder(open_lanes,{'round':1},'routine'),'codex')
            self.assertEqual(builder(spent,{'round':1},'routine'),'glm')
        with patch.dict('factory.CONF',providers=providers,glmRole='builds'):
            self.assertEqual(builder(open_lanes,{'round':4},'complex'),'glm')
        with patch.dict('factory.CONF',providers={'glm':'z-ai/glm-5.3'}):
            self.assertEqual(builder({},{'round':1,'builder':'glm'},None,stage='review'),'glm')

    @patch('factory.prepare')
    @patch('factory.t3')
    @patch('factory.sample',return_value={'claude':{'windows':[{'used':100}]}})
    def test_no_capacity_creates_no_workflow(self,sample,t3,prepare):
        issue={'state':{'name':'In Progress'},'inverseRelations':{'nodes':[]}}
        run={'stage':'review','builder':'codex','round':1}
        advance(issue,run,{}, {}, {})
        self.assertTrue(run['capacity_wait'])
        self.assertEqual(run['routes'],{})
        t3.assert_not_called()
        prepare.assert_not_called()

    @patch('factory.comment')
    @patch('factory.prepare',return_value='/existing/tree')
    @patch('routing.select',return_value=('gpt-model','capacity test'))
    @patch('pathlib.Path.is_file',return_value=True)
    @patch('pathlib.Path.read_text',return_value='skill')
    @patch('factory.sample',return_value={'codex':{'windows':[{'used':87}]},
                                          'claude':{'windows':[{'used':100}]}})
    @patch('factory.t3')
    def test_paused_legacy_review_moves_once_to_fresh_session(self,t3,*_):
        import json
        run=dict(key='ticket',builder='codex',stage='review',round=1,sha='abcd',
                 quota_wait=dict(id='old',provider='claudeAgent',retryAt=9999999999),
                 routes={'review-1':{'model':'claude-original'}})
        issue=dict(identifier='T-1',title='Example',description='',url='ticket',
                   state={'name':'In Progress'},labels={'nodes':[]},inverseRelations={'nodes':[]})
        active={'run':{'runId':'new','status':'running'},'steps':[{'threadId':'fresh'}]}
        t3.side_effect=[{'run':{'status':'paused'}},{},{'run':{'status':'cancelled'}},
                        {'run':{'runId':'new'}},active,active]
        for _ in range(2):advance(issue,run,{'branch':'main'},{},{})
        starts=[c.args for c in t3.call_args_list if c.args[0]=='start']
        self.assertEqual(len(starts),1)
        self.assertEqual(starts[0][3],'ticket-review-1-attempt-2')
        payload=json.loads(starts[0][-1])
        self.assertEqual(payload['provider'],'codex')
        self.assertIn('abcd',payload['brief'])
        self.assertEqual(run['active_worker']['threadId'],'fresh')
        self.assertEqual(run['routes']['review-1-attempt-1']['runId'],'old')


class DashboardCommands(unittest.TestCase):
    @patch('factory.dashboard_request')
    def test_acknowledgement_returns_the_queue_receipt(self,request):
        from factory import acknowledge_dashboard_command
        acknowledge_dashboard_command('endpoint','token',dict(id='request',receiptHandle='receipt'))
        request.assert_called_once_with('endpoint','token','PATCH',{'id':'request','receiptHandle':'receipt'})

    def test_hosted_requests_name_the_task_backend(self):
        from factory import dashboard_request
        with patch('factory.urlopen') as open_url:
            open_url.return_value.__enter__.return_value.read.return_value=b'[]'
            dashboard_request('https://factory.test/api/snapshot','token','GET')
        self.assertEqual(open_url.call_args.args[0].get_header('X-factory-task-backend'),'postgres')


class TaskBackend(unittest.TestCase):
    def tick(self,backend,presence=None):
        import factory,os
        with patch.dict(os.environ,{}), patch('factory.LOCAL',False), \
                patch('factory.cloud_connection',return_value=('https://factory.test/api/snapshot','token')), \
                patch('factory.load',return_value={}), \
                patch('factory.dashboard_presence',return_value=presence or {}):
            os.environ.pop('FACTORY_TASK_BACKEND',None)
            if backend:os.environ['FACTORY_TASK_BACKEND']=backend
            return factory.tick()

    def test_a_runner_without_a_backend_stops_with_a_clear_error(self):
        from task_store import TaskStoreError
        with self.assertRaisesRegex(TaskStoreError,'not configured'):self.tick(None)

    def test_an_unsupported_backend_is_rejected(self):
        from task_store import TaskStoreError
        with self.assertRaisesRegex(TaskStoreError,'task backend is linear'):self.tick('linear')

    def test_a_dashboard_that_is_not_configured_does_not_match(self):
        from task_store import TaskStoreError
        with self.assertRaisesRegex(TaskStoreError,'do not match'):self.tick('postgres',{'taskBackend':'unconfigured'})


class ConfigCompatibility(unittest.TestCase):
    def test_keys_from_older_configs_are_accepted_and_ignored(self):
        import json
        from settings import EXAMPLE_PATH,validate_config
        config=json.loads(EXAMPLE_PATH.read_text())
        self.assertNotIn('approvalLabel',config)
        validate_config(config)
        validate_config(dict(config,team='team-id',approver='operator',approvalLabel='label-id'))
