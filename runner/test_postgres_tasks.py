from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from factory import (CONF, WAITING_CI, NativeTasks, advance, comment_id, reply_id,
                     review_id, pr_reconciled, process_native_commands)
from task_store import TaskStoreError


class PostgresTaskFlow(TestCase):
    def setUp(self):
        pr_reconciled.clear()
        self.project=next(iter(CONF['projects']))
        self.issue=dict(id='fixture',identifier='FIX-1',title='Test task',description='Task requirements',
                        url='',native=True,createdAt='2026-12-03T08:00:00Z',updatedAt='2026-12-03T08:00:00Z',
                        state={'name':'Awaiting Approval'},comments={'nodes':[]},
                        labels={'nodes':[]},inverseRelations={'nodes':[]})
        self.run=dict(key='run',stage='Awaiting Approval',round=1,sha='abc',
                      pr='https://github.com/org/repo/pull/1',branch='factory/fixture',
                      after='2026-12-03T08:00:00Z',proof='Proof',
                      review_target=dict(repo='org/repo',number=1,base='main'))
        self.run['proof_id']=comment_id(self.run,'Awaiting Approval/abc')
        self.issue['comments']['nodes'].append(dict(id=self.run['proof_id'],body='Proof',
                                                    createdAt=self.run['after'],user={'name':'Factory'}))
        self.record=dict(issue=self.issue,run=self.run,project=self.project,commands={})
        self.command=dict(id='command',action='approve',taskId=self.issue['id'],reviewId=review_id(self.run),
                          createdAt='2026-12-03T08:01:00Z')
        self.pr=dict(state='OPEN',url=self.run['pr'],baseRefName='main',headRefOid='abc',mergedAt=None,mergeable='MERGEABLE',number=1,
                     statusCheckRollup=[{'name':'test','conclusion':'SUCCESS'}])

    def test_short_identifiers_are_persisted_and_continue_after_restart(self):
        early=deepcopy(self.record)
        late=deepcopy(self.record)
        early['issue'].update(id='early', identifier='FACTORY-AAAAAAAA')
        late['issue'].update(id='late', identifier='FACTORY-BBBBBBBB',createdAt='2026-12-04T08:00:00Z')
        early['task']={'id':'early'}
        late['task']={'id':'late'}
        rows=[dict(version=1,record=late),dict(version=1,record=early)]

        with patch.object(NativeTasks,'list',return_value=rows), \
                patch.object(NativeTasks,'save',return_value=2) as save:
            NativeTasks('https://factory.test/api/snapshot','token')
            self.assertEqual([call.args[0]['task']['shortIdentifier'] for call in save.call_args_list],
                             ['F-1','F-2'])
            save.reset_mock()
            restarted=NativeTasks('https://factory.test/api/snapshot','token')
            save.assert_not_called()
            fresh={'identifier':'FACTORY-CCCCCCCC'}
            restarted.assign_short_identifier(fresh)
            self.assertEqual(fresh['shortIdentifier'],'F-3')

    def test_approval_without_visual_proof_returns_to_build(self):
        self.run['dashboard_approval']=review_id(self.run)
        self.issue['state']['name']=WAITING_CI
        project={'repo':'org/repo','branch':'main'}
        with TemporaryDirectory() as directory:
            home=Path(directory)
            worktree=home/'trees'/self.run['key']
            worktree.mkdir(parents=True)
            with patch('factory.HOME',home), patch('factory.ghpr',return_value=self.pr), \
                    patch('factory.cmd',return_value='M\tcomponents/Settings.tsx') as cmd:
                advance(self.issue,self.run,project,Mock(),{})
            cmd.assert_called_once()
        self.assertEqual(self.run['stage'],'build')
        self.assertEqual(self.issue['state']['name'],'In Progress')
        self.assertEqual(self.run['round'],2)
        self.assertNotIn('dashboard_approval',self.run)

    def test_visual_proof_requires_both_sides_for_existing_ui(self):
        from proof import missing_visual_proof
        with TemporaryDirectory() as directory:
            root=Path(directory)
            (root/'after.png').write_bytes(b'evidence')
            (root/'before-settings.png').write_bytes(b'evidence')
            changed='M\tcomponents/Settings.tsx'
            self.assertIsNotNone(missing_visual_proof(root,'Observed settings',['after.png'],changed))
            self.assertIsNone(missing_visual_proof(root,'Observed settings',['after.png','before-settings.png'],changed))
            self.assertIsNone(missing_visual_proof(root,'Observed API response',[],'M\tapp/api/status/route.ts'))

    def test_transient_failure_keeps_task_active_until_retry_succeeds(self):
        from factory import advance_with_recovery, dashboard_task
        self.run['stage']='build'
        self.issue['state']['name']='In Progress'
        advance_args=(self.issue,self.run,{}, {}, {})
        with patch('factory.advance',side_effect=[RuntimeError('network details'),None]) as step:
            with patch('factory.time.time',return_value=100):
                advance_with_recovery(*advance_args,cooldowns={},checkpoint=Mock())
                advance_with_recovery(*advance_args,cooldowns={},checkpoint=Mock())
            step.assert_called_once()
            self.assertTrue(dashboard_task(self.issue,self.run,{'name':'Example'}, {})['runnerRetrying'])
            self.assertEqual(self.issue['comments']['nodes'][-1]['body'],'Proof')
            with patch('factory.time.time',return_value=120):
                advance_with_recovery(*advance_args,cooldowns={},checkpoint=Mock())
        self.assertNotIn('runner_retry',self.run)

    def test_approved_conflict_queues_repair_and_requires_new_approval(self):
        from factory import dashboard_task
        self.issue['state']['name']=WAITING_CI
        self.run['dashboard_approval']=review_id(self.run)
        with patch('factory.ghpr',return_value=dict(self.pr,mergeable='CONFLICTING')), \
                patch('factory.cmd') as cmd:
            advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},Mock(),{})
        cmd.assert_not_called()
        self.assertEqual(self.run['merge_repair']['head'],'abc')
        self.assertNotIn('dashboard_approval',self.run)
        task=dashboard_task(self.issue,self.run,{'name':'Example'}, {})
        self.assertEqual(task['status'],'In Progress')
        self.assertNotIn('review',task)

    def test_legacy_github_timeout_restores_the_existing_review(self):
        self.issue['state']['name']='Blocked'
        self.run['stage']='Blocked'
        self.run['prompt_id']=comment_id(self.run,'Blocked')
        self.issue['comments']['nodes'].append(dict(
            id=self.run['prompt_id'],body='Runner needs attention. https://api.github.com read timed out'))
        with patch('factory.ghpr',return_value=self.pr), patch('factory.t3') as t3:
            advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},Mock(),{})
        t3.assert_not_called()
        self.assertEqual((self.run['stage'],self.run['round']),('Awaiting Approval',1))
        self.assertEqual(self.issue['state']['name'],'Awaiting Approval')
        self.assertNotIn('dashboard_approval',self.run)

    def test_legacy_missing_proof_retries_once_with_previous_evidence(self):
        self.issue['state']['name']='Blocked'
        self.run.update(stage='Blocked',proof_retried=True)
        self.run['prompt_id']=comment_id(self.run,'Blocked')
        self.issue['comments']['nodes'].append(dict(
            id=self.run['prompt_id'],body='Evidence is still missing. Capture the changed UI.'))
        with patch('factory.ghpr',return_value=self.pr):
            advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},Mock(),{})
        self.assertEqual((self.run['stage'],self.run['round']),('build',2))
        self.assertIn('Capture the changed UI.', self.run['feedback'])
        self.assertIn('/evidence/run/1', self.run['feedback'])

    def test_receipt_and_review_survive_runner_restart(self):
        with patch.object(NativeTasks,'list',return_value=[{'record':self.record,'version':1}]):
            client=NativeTasks('https://factory.test/api/snapshot','token')
        with patch.object(client,'save',return_value=2) as save:
            client.record_command(client.entries['fixture'],self.command,{})
        saved=deepcopy(save.call_args.args[0])
        self.assertEqual(saved['task']['status'],WAITING_CI)
        self.assertTrue(saved['commands']['command']['applied'])
        with patch.object(NativeTasks,'list',return_value=[{'record':saved,'version':2}]):
            restarted=NativeTasks('https://factory.test/api/snapshot','token')
        with patch.object(restarted,'save') as save:
            restarted.record_command(restarted.entries['fixture'],self.command,{})
            save.assert_not_called()

    def test_reply_retries_the_waiting_stage_once(self):
        self.issue['state']['name']='Needs Input'
        self.run.update(stage='Needs Input',retry_stage='review')
        reply=dict(self.command,action='comment',note='Clarification',reviewId=reply_id(self.run,'Needs Input'))
        with patch.object(NativeTasks,'list',return_value=[{'record':self.record,'version':1}]):
            client=NativeTasks('https://factory.test/api/snapshot','token')
        entry=client.entries['fixture']
        with patch.object(client,'save',return_value=2) as save:
            client.record_command(entry,reply,{})
            client.record_command(entry,reply,{})
            save.assert_called_once()
        saved=entry['record']
        run=saved['run']
        self.assertEqual((run['stage'],run['round'],run['feedback']),('review',2,'Clarification'))
        self.assertEqual([message['id'] for message in saved['issue']['comments']['nodes']].count(reply['id']),1)

    @patch('factory.cmd')
    @patch('factory.ghpr')
    def test_merge_requires_stored_current_approval_and_ci(self,ghpr,cmd):
        self.issue['state']['name']=WAITING_CI
        self.run['dashboard_approval']=review_id(self.run)
        store=Mock()
        store.read.return_value={'record':{'run':{'dashboard_approval':'stale'},'task':{'status':WAITING_CI}}}
        ghpr.return_value=self.pr
        with self.assertRaises(TaskStoreError):
            advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},store,{})
        cmd.assert_not_called()
        store.read.return_value['record']['run']['dashboard_approval']=review_id(self.run)
        ghpr.return_value=dict(self.pr,statusCheckRollup=[{'name':'test','conclusion':'FAILURE'}])
        advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},store,{})
        cmd.assert_not_called()
        ghpr.return_value=self.pr
        advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},store,{})
        cmd.assert_called_once_with('gh','pr','merge','1','--repo','org/repo','--squash','--match-head-commit','abc')
        cmd.reset_mock()
        ghpr.return_value=dict(self.pr,headRefOid='changed')
        advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},store,{})
        self.assertEqual(self.issue['state']['name'],'Blocked')
        cmd.assert_not_called()

    def test_merge_requires_the_bound_target_and_known_mergeability(self):
        self.issue['state']['name']=WAITING_CI
        self.run['dashboard_approval']=review_id(self.run)
        project={'repo':'org/repo','branch':'main'}
        store=Mock()
        with patch('factory.cmd') as cmd, patch('factory.ghpr') as github:
            for fields in ({'baseRefName':'other'}, {'number':2,'url':'https://github.com/org/repo/pull/2'},
                           {'url':'https://github.com/another/repo/pull/1'}, {'mergeable':None}):
                issue,run=deepcopy((self.issue,self.run))
                github.return_value=dict(self.pr,**fields)
                advance(issue,run,project,store,{})
                self.assertEqual(issue['state']['name'],WAITING_CI if 'mergeable' in fields else 'Blocked')
            cmd.assert_not_called()
            store.read.assert_not_called()

    def test_target_is_rechecked_after_the_merge_claim(self):
        self.issue['state']['name']=WAITING_CI
        self.run['dashboard_approval']=review_id(self.run)
        store=Mock()
        store.read.return_value={'record':deepcopy(dict(run=self.run,task={'status':WAITING_CI}))}
        checkpoint=Mock()
        with patch('factory.cmd') as cmd, patch('factory.ghpr',side_effect=[self.pr,dict(self.pr,baseRefName='moved')]):
            advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},store,{},checkpoint=checkpoint)
        checkpoint.assert_called_once()
        cmd.assert_not_called()
        self.assertEqual(self.issue['state']['name'],'Blocked')

    def test_passive_review_poll_is_throttled_but_an_approval_refreshes_it(self):
        from factory import observe_pr
        with patch('factory.ghpr',return_value=self.pr) as github, patch('factory.time.monotonic',return_value=42):
            self.assertEqual(observe_pr(self.issue,self.run,{}),self.pr)
            self.assertIsNone(observe_pr(self.issue,self.run,{}))
            self.run['dashboard_approval']=review_id(self.run)
            self.assertEqual(observe_pr(self.issue,self.run,{}),self.pr)
        self.assertEqual(github.call_count,2)

    def test_older_approval_requires_reapproval_for_the_bound_target(self):
        self.issue['state']['name']=WAITING_CI
        self.run.pop('review_target')
        old_id=review_id(self.run)
        self.run['dashboard_approval']=old_id
        with patch('factory.ghpr',return_value=self.pr), patch('factory.cmd') as cmd:
            advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},Mock(),{})
        cmd.assert_not_called()
        self.assertNotEqual(review_id(self.run),old_id)
        self.assertEqual(self.issue['state']['name'],'Awaiting Approval')
        self.assertNotIn('dashboard_approval',self.run)

    def test_concurrent_withdrawal_prevents_merge_claim(self):
        self.issue['state']['name']=WAITING_CI
        self.run['dashboard_approval']=review_id(self.run)
        store=Mock()
        store.read.return_value={'record':deepcopy(dict(run=self.run,task={'status':WAITING_CI}))}
        with patch('factory.ghpr',return_value=self.pr), patch('factory.cmd') as cmd:
            with self.assertRaises(TaskStoreError):
                advance(self.issue,self.run,{'repo':'org/repo','branch':'main'},store,{},
                        checkpoint=Mock(side_effect=TaskStoreError('HTTP 409')))
        cmd.assert_not_called()

    def test_failed_command_does_not_block_the_batch(self):
        store=Mock()
        store.create.side_effect=[TaskStoreError('media unavailable'),None]
        commands=[{'id':'retry','action':'create'},{'id':'success','action':'create'}]
        with patch('factory.acknowledge_dashboard_command') as ack:
            process_native_commands(commands,store,'endpoint','token',{})
        ack.assert_called_once_with('endpoint','token',commands[1])

    def test_failed_command_checkpoint_does_not_leave_a_false_receipt(self):
        with patch.object(NativeTasks,'list',return_value=[{'record':self.record,'version':1}]):
            store=NativeTasks('https://factory.test/api/snapshot','token')
        entry=store.entries['fixture']
        with patch.object(store,'save',side_effect=[TaskStoreError('temporarily unavailable'),2]):
            with self.assertRaises(TaskStoreError):
                store.record_command(entry,self.command,{})
            self.assertNotIn(self.command['id'],entry['record']['commands'])
            store.record_command(entry,self.command,{})
        self.assertTrue(entry['record']['commands'][self.command['id']]['applied'])

    def test_redelivered_create_recovers_after_the_saved_response_was_lost(self):
        with patch.object(NativeTasks,'list',return_value=[]):
            store=NativeTasks('https://factory.test/api/snapshot','token')
        project=CONF['projects'][self.project]['name']
        command=dict(id='first',action='create',project=project,title='Fixture',description='Requirement',
                     createdAt='2026-12-04T10:00:00Z')
        durable={}
        def save_and_lose_response(record,version):
            durable.update(record=deepcopy(record),version=version+1)
            raise TaskStoreError('Connection ended after commit')
        with patch.object(store,'read',side_effect=lambda _id: durable or None), \
             patch.object(store,'save',side_effect=save_and_lose_response) as save:
            with self.assertRaises(TaskStoreError):
                store.create(command,{})
            self.assertNotIn(command['id'],store.entries)
            store.create(command,{})
            save.assert_called_once()
        self.assertTrue(store.entries[command['id']]['record']['commands'][command['id']]['applied'])
