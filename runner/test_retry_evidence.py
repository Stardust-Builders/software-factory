from pathlib import Path
from subprocess import CompletedProcess, TimeoutExpired
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import Mock, patch

from factory import GitHubUnavailable, advance_with_recovery, cmd
from proof import missing_visual_proof, retain_evidence


class RetryEvidence(unittest.TestCase):
    def test_retry_keeps_before_and_prefers_new_capture_at_same_path(self):
        with TemporaryDirectory() as scratch:
            previous = Path(scratch) / 'previous'
            current = Path(scratch) / 'current'
            previous.mkdir()
            current.mkdir()
            (previous / 'before-settings.png').write_bytes(b'original')
            (previous / 'settings.png').write_bytes(b'old capture')
            (current / 'settings.png').write_bytes(b'new capture')
            files = retain_evidence(previous, current, ['before-settings.png', 'settings.png'], ['settings.png'])
            self.assertEqual(files, ['settings.png', 'before-settings.png'])
            self.assertEqual((current / 'settings.png').read_bytes(), b'new capture')
            self.assertIsNone(missing_visual_proof(current, 'Observed settings', files, 'M\tcomponents/Settings.tsx'))


class GitHubRetries(unittest.TestCase):
    @patch('factory.subprocess.run')
    def test_only_transport_failures_are_classified_as_retryable(self, process):
        process.side_effect = [
            CompletedProcess([], 1, '', 'Post "https://api.github.com/graphql": read: operation timed out'),
            CompletedProcess([], 1, '', 'GraphQL: Resource not accessible by integration'),
            TimeoutExpired(['gh'], 180),
        ]
        with self.assertRaises(GitHubUnavailable):
            cmd('gh', 'pr', 'list')
        with self.assertRaises(RuntimeError) as permanent:
            cmd('gh', 'pr', 'list')
        self.assertNotIsInstance(permanent.exception, GitHubUnavailable)
        with self.assertRaises(GitHubUnavailable):
            cmd('gh', 'pr', 'list')

    @patch('factory.time.time', return_value=100)
    @patch('factory.advance', side_effect=GitHubUnavailable('timed out'))
    def test_github_outage_keeps_review_and_approval_after_retry_budget(self, _advance, _time):
        issue = {'identifier': 'F-4', 'state': {'name': 'In Review'}}
        run = {'stage': 'Awaiting Approval', 'round': 2, 'dashboard_approval': 'revision',
               'runner_retry': {'key': 'Awaiting Approval/2', 'attempt': 3, 'at': 90}}
        advance_with_recovery(issue, run, {}, Mock(), {}, cooldowns={}, checkpoint=Mock())
        self.assertEqual(issue['state']['name'], 'In Review')
        self.assertEqual(run['dashboard_approval'], 'revision')
        self.assertEqual(run['runner_retry']['at'], 160)


class SessionRecovery(unittest.TestCase):
    def advance_failed_session(self, run):
        from factory import advance
        issue = {'identifier': 'F-5', 'state': {'name': 'In Progress'}, 'inverseRelations': {'nodes': []},
                 'labels': {'nodes': []}, 'comments': {'nodes': []}, 'title': 'T', 'description': '', 'url': ''}
        failed = {'run': {'runId': 'r1', 'status': 'failed'}, 'steps': []}
        with patch('factory.t3', return_value=failed), patch('factory.prepare', return_value='/tree'), \
                patch('factory.comment', return_value='2026-12-05T00:00:00Z'), patch('factory.set_status') as status:
            advance(issue, run, {'branch': 'main'}, Mock(), {})
        return issue, status

    def test_stopped_session_restarts_with_backoff_before_stopping_the_task(self):
        from factory import MAX_SESSION_RETRIES
        route = {'provider': 'codex', 'model': 'm', 'runId': 'r1', 'announced': True}
        run = {'key': 'k', 'stage': 'build', 'round': 1, 'builder': 'codex', 'routes': {'build-1': route}}
        with patch('factory.time.time', return_value=1000):
            for expected in range(1, MAX_SESSION_RETRIES + 1):
                run['routes'][f"build-{run['round']}"] = dict(route)
                _, status = self.advance_failed_session(run)
                self.assertNotIn('Blocked', [c.args[1] for c in status.call_args_list])
                self.assertEqual((run['stage'], run['worker_retries'], run['round']), ('build', expected, 1 + expected))
            self.assertEqual(run['runner_retry']['at'], 1000 + 15 * 2 ** (MAX_SESSION_RETRIES - 1))
            self.assertEqual(run['runner_retry']['key'], f"build/{run['round']}")
            run['routes'][f"build-{run['round']}"] = dict(route)
            _, status = self.advance_failed_session(run)
        self.assertEqual(status.call_args.args[1], 'Blocked')
        self.assertEqual((run['stage'], run['error_stage']), ('Blocked', 'building'))

    @patch('factory.time.time', return_value=100)
    def test_scheduled_backoff_is_honoured(self, _time):
        run = {'stage': 'build', 'round': 3, 'runner_retry': {'key': 'build/3', 'attempt': 1, 'at': 500}}
        with patch('factory.advance') as advance:
            advance_with_recovery({'identifier': 'F-6', 'state': {'name': 'In Progress'}}, run, {}, Mock(), {},
                                  cooldowns={}, checkpoint=Mock())
        advance.assert_not_called()
        self.assertEqual(run['runner_retry']['at'], 500)


class ErrorStage(unittest.TestCase):
    def test_safety_stop_keeps_waiting_and_publishes_the_stage_it_was_in(self):
        from factory import dashboard_task, error_stage, wait_for
        for state, stage, approved, expected in (
                ('Ready for AI', 'build', False, 'queued'), ('In Progress', 'review', False, 'building'),
                ('Awaiting Approval', 'Awaiting Approval', False, 'needs'),
                ('In Review', 'Awaiting Approval', True, 'merging')):
            issue = {'id': 'i', 'identifier': 'F-7', 'title': 'T', 'updatedAt': 'now', 'url': '',
                     'state': {'name': state}, 'comments': {'nodes': []}, 'description': '',
                     'inverseRelations': {'nodes': []}}
            run = {'key': 'k', 'stage': stage, 'round': 1, 'sha': 'abc'}
            if approved:
                run['dashboard_approval'] = 'x'
            self.assertEqual(error_stage(issue, run), expected)

            def note(i, r, kind, body):
                i['comments']['nodes'].append({'id': 'c', 'body': '**Factory** · ' + body, 'createdAt': '2026-12-05T00:00:00Z'})
                return 't'
            with patch('factory.comment', side_effect=note), patch('factory.comment_id', return_value='c'), \
                    patch('factory.set_status') as status:
                wait_for(issue, run, Mock(), 'Blocked', 'The reviewed PR head changed.')
            self.assertEqual(status.call_args.args[1], 'Blocked')
            issue['state']['name'] = 'Blocked'
            task = dashboard_task(issue, run, {'name': 'P'}, {})
            self.assertEqual((run['stage'], task['status'], task['errorStage']), ('Blocked', 'Blocked', expected))
            self.assertEqual(task['attentionReason'], 'The reviewed PR head changed.')
