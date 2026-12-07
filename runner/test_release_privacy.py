from pathlib import Path
import tempfile
from unittest import TestCase

from factory import checks_pass, cmd, publication_title
from proof import collect_evidence, packet


class ReleasePrivacy(TestCase):
    def test_private_proof_is_available_after_staging_only_code(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            repo=root/'repo'
            repo.mkdir()
            cmd('git','init','-q',cwd=repo)
            (repo/'proof').mkdir()
            (repo/'proof'/'before-task.png').write_bytes(b'private screenshot')
            (repo/'proof'/'after-task.png').write_bytes(b'staged proof')
            cmd('git','add','proof/after-task.png',cwd=repo)
            (repo/'code.txt').write_text('example code\n')
            evidence=root/'evidence'
            evidence.mkdir()
            files=collect_evidence(repo,evidence,['proof/before-task.png'],cmd)
            cmd('git','add','-A',cwd=repo)
            self.assertEqual(cmd('git','diff','--cached','--name-only',cwd=repo),'code.txt')
            seen=[]
            def upload(data,name,content_type):
                seen.append((data,name,content_type))
                return '/api/task-media?path=fixture'
            run=dict(files=files,proof='Private result',sha='abcd',pr='https://github.com/example/repo/pull/1')
            report=packet(evidence,run,upload)
            self.assertIn('Private result',report)
            self.assertEqual(seen,[(b'private screenshot','before-task.png','image/png')])
            self.assertEqual(publication_title({'identifier':'TASK-1','title':'Private title'},{}),'Factory change · TASK-1')

    def test_required_ci_jobs_are_configurable(self):
        passed={'statusCheckRollup':[{'name':'unit','conclusion':'SUCCESS'},{'context':'lint','state':'SUCCESS'}]}
        self.assertTrue(checks_pass(passed,['unit','lint']))
        self.assertFalse(checks_pass(passed,['unit','browser']))
        self.assertFalse(checks_pass(passed))
