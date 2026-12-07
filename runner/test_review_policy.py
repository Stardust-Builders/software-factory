from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch

from factory import advance, cmd, routine_documentation


class ReviewPolicy(TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name)
        cmd('git','init','-q',cwd=self.path)
        cmd('git','config','user.email','factory@example.invalid',cwd=self.path)
        cmd('git','config','user.name','Factory Tests',cwd=self.path)
        (self.path/'README.md').write_text('Existing instructions.\n')
        self.commit()
        cmd('git','update-ref','refs/remotes/origin/main','HEAD',cwd=self.path)
        self.project = {'branch':'main'}

    def commit(self):
        cmd('git','add','-A',cwd=self.path)
        cmd('git','commit','-qm','Test revision',cwd=self.path)
        return cmd('git','rev-parse','HEAD',cwd=self.path)

    def test_small_documentation_and_always_review(self):
        (self.path/'README.md').write_text('Updated instructions.\n')
        run = {'round':1,'sha':self.commit()}
        self.assertTrue(routine_documentation(run,self.project,self.path))
        self.assertFalse(routine_documentation(run,dict(self.project,reviewMode='always'),self.path))
        run['routes'] = {'build-1':{'triage':{'tier':'sensitive','effort':'small','readiness':'ready'}}}
        self.assertFalse(routine_documentation(run,self.project,self.path))
        run['routes']['build-1']['triage']['tier'] = 'routine'
        self.assertTrue(routine_documentation(run,self.project,self.path))
        run['round'] = 2
        self.assertFalse(routine_documentation(run,self.project,self.path))

    def test_agent_instructions_and_source_code_require_review(self):
        (self.path/'docs').mkdir()
        (self.path/'docs/AGENTS.md').write_text('Instructions for agents.\n')
        run = {'round':1,'sha':self.commit()}
        self.assertFalse(routine_documentation(run,self.project,self.path))
        (self.path/'production.py').write_text('print("started")\n')
        run['sha'] = self.commit()
        self.assertFalse(routine_documentation(run,self.project,self.path))

    def test_readme_symlink_requires_review(self):
        readme=self.path/'README.md'
        readme.unlink()
        readme.symlink_to('other.md')
        self.assertFalse(routine_documentation({'round':1,'sha':self.commit()},self.project,self.path))

    def test_publish_stage_still_creates_a_revision_bound_approval(self):
        (self.path/'README.md').write_text('Updated instructions.\n')
        sha = self.commit()
        issue = {'id':'task','identifier':'F-1','title':'Update README','native':True,
                 'state':{'name':'In Progress'},'comments':{'nodes':[]},'inverseRelations':{'nodes':[]}}
        run = {'stage':'publish','round':1,'key':'task','sha':sha,'branch':'factory/task',
               'files':[],'proof':'Verified the README matches the documented command.'}
        pr = {'url':'https://github.com/example/repo/pull/1','state':'OPEN','headRefOid':sha,'number':1,'baseRefName':self.project['branch']}
        project = dict(self.project,repo='example/repo')

        def run_command(*args, **kwargs):
            if args[:2]==('git','push'):
                return ''
            return cmd(*args,**kwargs)

        with patch('factory.prepare',return_value=self.path), patch('factory.cmd',side_effect=run_command), \
                patch('factory.ghpr',return_value=pr), patch('factory.t3') as worker:
            advance(issue,run,project,Mock(),{},checkpoint=Mock())
        worker.assert_not_called()
        self.assertEqual(run['stage'],'Awaiting Approval')
        self.assertEqual(issue['state']['name'],'Awaiting Approval')
        self.assertEqual(run['proof_checked'],f'task/1/{sha}')
        self.assertNotIn('dashboard_approval',run)
        self.assertTrue(any('directly to your approval' in item['body'] for item in issue['comments']['nodes']))
