import unittest
import json
import re
import tempfile
from pathlib import Path
from unittest.mock import patch
import guard

ROOT = Path(__file__).resolve().parents[2]
LAYOUT = guard.load_layout(ROOT)

COMPOSE = """services:
  caddy:
    image: caddy:2-alpine
    volumes:
      - ./caddy:/etc/caddy:ro
      - ./sites:/srv/sites:ro
      - caddy_data:/data
  crm:
    volumes:
      - ./other:/srv/sites/crm-only
"""


def layout(caddyfile, compose=COMPOSE):
    return guard.site_layout(caddyfile, compose)


class AdmissionTests(unittest.TestCase):
    def check(self, paths, labels=(), layout=LAYOUT, **kwargs):
        files = [{'filename': path, 'status': 'modified'} for path in paths]
        pr = {'state': 'open', 'head': {'sha': 'a' * 40}, 'changed_files': len(files),
              'labels': [{'name': label} for label in labels]}
        pr.update(kwargs)
        return guard.evaluate(pr, files, 'a' * 40, layout)

    def assert_needs_label(self, paths, layout=LAYOUT):
        # Решение Влада 10.12: вместо его метки — полностью зелёный CI; метки ни на что не влияют.
        for labels in ((), ('сайты: инфраструктура',)):
            result = self.check(paths, labels, layout=layout)
            self.assertTrue(result['needsGreenCi'], paths)
            self.assertGreater(result['protectedFiles'], 0)

    # --- Четыре обязательных сценария (05.11), допуск по зелёному CI (10.12) ---

    def test_clean_site_without_label_fails(self):
        for path in ('sites/avokado3/index.html', 'sites/alvi/prices.html',
                     'sites/palitra-love/assets/app.js'):
            with self.subTest(path=path):
                self.assert_needs_label([path])

    def test_workshop_site_without_label_passes(self):
        for path in ('sites/avokado/index.html', 'sites/avokado2/index.html',
                     'sites/taisabai/index.html', 'sites/drafts/peptides/index.html',
                     'sites/drafts/new-client/index.html', 'sites/synapse/cabinet.html',
                     'sites/synapse/track.js', 'sites/synapse/company-links.js',
                     'sites/chat/inbox.html', 'sites/vhod/index.html', 'panel/index.html',
                     'ops/crm/server.js', 'ops/content/server.js', 'ops/content/site-store.js',
                     'ops/content/seed/alvi-price.json', 'ops/crm/company-links.js',
                     'ops/content/client-bot-config.js', 'ops/crm/Dockerfile',
                     'ops/tasks-mcp/server.js', 'specs/100-x/spec.md', 'docs/production-sites/PLAN.md',
                     'tools/spec-kit/gate.py', 'README.md'):
            with self.subTest(path=path):
                self.assertFalse(self.check([path])['needsGreenCi'])

    def test_protection_itself_without_label_fails(self):
        for path in ('tools/protect-prod-sites/guard.py', 'tools/protect-prod-sites/test_guard.py',
                     '.github/workflows/protect-prod-sites.yml', '.github/workflows/protect-prod-sites-tests.yml',
                     '.github/workflows/new.yaml', '.github/CODEOWNERS', 'caddy/Caddyfile',
                     'caddy/sites/new.caddy', 'Caddyfile', 'docker-compose.yml', 'compose.prod.yaml',
                     'ops/synapse-sync', 'ops/synapse-sync.README.md', 'ops/release/x.sh', 'ops/autosync/x.sh'):
            with self.subTest(path=path):
                self.assert_needs_label([path])

    def test_unknown_folder_is_protected(self):
        for path in ('sites/new-client/index.html', 'sites/board/index.html', 'sites/site-seo.test.cjs'):
            with self.subTest(path=path):
                self.assert_needs_label([path])

    # --- Вывод из Caddyfile ---

    def test_current_caddyfile_mapping(self):
        rows = {row['domain']: row for row in LAYOUT['domains']}
        self.assertEqual(rows['avokado38.ru']['dirs'], ['sites/avokado3'])
        self.assertEqual(rows['spaalvi-38.ru']['dirs'], ['sites/alvi'])
        self.assertEqual(rows['palitra-love.ru']['dirs'], ['sites/palitra-love'])  # через snippet
        for domain in ('avokado38.ru', 'spaalvi-38.ru', 'palitra-love.ru', 'www.avokado38.ru'):
            self.assertTrue(rows[domain]['clean'], domain)
        for domain, row in rows.items():
            if domain.endswith('synapsebusiness.ru'):
                self.assertFalse(row['clean'], domain)
        self.assertTrue({'sites/avokado3', 'sites/alvi', 'sites/palitra-love'} <= LAYOUT['clean'])
        for folder in ('sites/avokado', 'sites/avokado2', 'sites/taisabai', 'sites/synapse', 'sites/chat'):
            self.assertNotIn(folder, LAYOUT['clean'])

    def test_every_bought_domain_in_caddyfile_is_protected(self):
        # Независимая сверка: каждый адрес верхнего уровня без synapse с root/import дал папку.
        text = (ROOT / guard.CADDYFILE).read_text(encoding='utf-8')
        heads = re.findall(r'^([^\s#(][^\n{]*)\{\s*$', text, flags=re.M)
        bought = {h.strip() for head in heads for h in head.replace(',', ' ').split()
                  if 'synapse' not in h}
        rows = {row['domain']: row for row in LAYOUT['domains']}
        self.assertTrue(bought)
        for domain in bought:
            self.assertTrue(rows[domain]['clean'], domain)
            for folder in rows[domain]['dirs']:
                self.assertIn(folder, LAYOUT['clean'])

    def test_new_bought_domain_becomes_protected_automatically(self):
        caddy = ('new.synapsebusiness.ru {\n  root * /srv/sites/nebo\n  file_server\n}\n'
                 'nebo-studio.ru, www.nebo-studio.ru {\n  root * /srv/sites/nebo\n  file_server\n}\n')
        found = layout(caddy)
        self.assertEqual(found['clean'], {'sites/nebo'})
        self.assert_needs_label(['sites/nebo/index.html'], layout=found)
        self.assertTrue(self.check(['sites/other/x'], layout=found)['needsGreenCi'])

    def test_snippets_quotes_and_placeholders(self):
        caddy = ('{\n  email a@b\n}\n(site) {\n  root * /srv/sites/shop\n  file_server\n}\n'
                 'shop.synapsebusiness.ru {\n  respond `a { b\n}` 200\n  redir https://x{uri}\n  import site\n}\n'
                 'shop.ru {\n  header X "{ not a block"\n  import site\n}\n')
        found = layout(caddy)
        self.assertEqual(found['clean'], {'sites/shop'})

    def test_whole_tree_root_protects_everything_below(self):
        found = layout('client.ru {\n  root * /srv/sites\n  file_server\n}\n'
                       'x.synapsebusiness.ru {\n  root * /srv/sites/x\n}\n')
        self.assert_needs_label(['sites/x/index.html'], layout=found)

    def test_unmappable_clean_site_fails_closed(self):
        bad = [
            'client.ru {\n  root * {$ROOT}\n  file_server\n}\n',              # placeholder
            'client.ru {\n  root * /srv/elsewhere\n  file_server\n}\n',       # root вне репозитория
            'client.ru {\n  import /data/extra/*.conf\n  file_server\n}\n',   # неизвестный файл
            'client.ru {\n  file_server\n}\n',                                # без root
            'client.ru {\n  root * /srv/sites/a\n',                           # незакрытый блок
            'import /etc/other.caddy\n',                                      # верхний уровень
            '',                                                               # пусто
        ]
        for caddy in bad:
            with self.subTest(caddy=caddy), self.assertRaises(ValueError):
                layout(caddy)
        with self.assertRaises(ValueError):
            guard.site_layout('a.ru {\n  root * /srv/sites/a\n}\n', 'services:\n  web:\n    image: x\n')

    def test_layout_error_requires_label_for_everything(self):
        error = ValueError('broken Caddyfile')
        for path in ('docs/a.md', 'sites/avokado/index.html', 'ops/crm/server.js'):
            with self.subTest(path=path):
                self.assert_needs_label([path], layout=error)
        with patch.object(guard, 'load_layout', side_effect=OSError('missing')):
            self.assertTrue(guard.needs_green_ci(['docs/a.md']))

    def test_workshop_mount_of_other_service_is_ignored(self):
        found = layout('a.synapsebusiness.ru {\n  root * /srv/sites/a\n}\n')
        self.assertNotIn('other', found['trees'])
        self.assertFalse(self.check(['other/x.js'], layout=found)['needsGreenCi'])

    def test_domain_rule(self):
        for address in ('avokado38.ru', 'https://palitra-love.ru', 'client.ru:443', '{$DOMAIN}', ':80'):
            self.assertTrue(guard.is_bought_domain(address), address)
        for address in ('alvi.synapsebusiness.ru', 'https://SYNAPSE.synapsebusiness.ru:443',
                        'synapse-demo.ru'):
            self.assertFalse(guard.is_bought_domain(address), address)

    # --- Общие свойства допуска ---

    def test_mixed_pr_needs_label_once(self):
        self.check(['ops/crm/server.js', 'sites/avokado/a'])
        self.assert_needs_label(['ops/crm/server.js', 'sites/alvi/index.html'])

    def test_labels_do_not_change_admission(self):
        for labels in ([], ['сайт alvi'], ['сайты: инфраструктура'], ['любая']):
            with self.subTest(labels=labels):
                self.assertTrue(self.check(['sites/alvi/index.html'], labels)['needsGreenCi'])
                self.assertFalse(self.check(['ops/crm/server.js'], labels)['needsGreenCi'])

    def test_rename_out_of_clean_site(self):
        pr = {'state': 'open', 'head': {'sha': 'a'}, 'changed_files': 1, 'labels': []}
        files = [{'filename': 'sites/avokado/a', 'status': 'renamed', 'previous_filename': 'sites/alvi/a'}]
        self.assertTrue(guard.evaluate(pr, files, 'a', LAYOUT)['needsGreenCi'])
        files[0]['previous_filename'] = None
        with self.assertRaises(ValueError):
            guard.evaluate(pr, files, 'a', LAYOUT)

    def test_deleted_file(self):
        pr = {'state': 'open', 'head': {'sha': 'a'}, 'changed_files': 1, 'labels': []}
        self.assertTrue(guard.evaluate(pr, [{'filename': 'sites/alvi/index.html', 'status': 'removed'}],
                                       'a', LAYOUT)['needsGreenCi'])

    def test_bootstrap_workflow_rechecks_label_events(self):
        workflow = (ROOT / '.github/workflows/protect-prod-sites-tests.yml').read_text(encoding='utf-8')
        self.assertRegex(workflow, r'pull_request:\s+types: \[[^\]]*\blabeled\b[^\]]*\bunlabeled\b')

    def test_trusted_workflow_reads_base_checkout(self):
        workflow = (ROOT / '.github/workflows/protect-prod-sites.yml').read_text(encoding='utf-8')
        self.assertIn('pull_request_target', workflow)
        self.assertIn('ref: ${{ github.event.pull_request.base.sha }}', workflow)

    def test_partial_stale_closed(self):
        for kwargs in ({'changed_files': 2}, {'changed_files': 3001},
                       {'head': {'sha': 'old'}}, {'state': 'closed'}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                self.check(['ops/tasks-mcp/a'], **kwargs)

    def test_bad_paths(self):
        for path in ('../sites/alvi/a', '/sites/alvi/a', 'sites\\alvi\\a', ''):
            with self.subTest(path=path), self.assertRaises(ValueError):
                guard.needs_green_ci([path], LAYOUT)

    def test_api_pagination_and_race(self):
        pr = {'state': 'open', 'head': {'sha': 'a'}, 'changed_files': 101, 'labels': [], 'updated_at': '1'}
        files = [{'filename': 'sites/alvi/' + str(i), 'status': 'modified'} for i in range(101)]
        with patch.object(guard, 'fetch_json', side_effect=[pr, files[:100], files[100:], pr]) as api, \
                patch.object(guard, 'wait_for_ci', return_value=['checks']) as ci:
            self.assertEqual(guard.check_remote('owner/repo', 1, 'a')['greenChecks'], ['checks'])
            self.assertEqual(api.call_count, 4)
            ci.assert_called_once_with('owner/repo', 'a')
        with patch.object(guard, 'fetch_json', side_effect=[pr, files[:100], files[100:], {**pr, 'head': {'sha': 'b'}}]):
            with self.assertRaises(ValueError):
                guard.check_remote('owner/repo', 1, 'a')
        # Ordinary files are admitted without waiting for CI.
        plain = [{'filename': 'ops/crm/server.js', 'status': 'modified'}]
        with patch.object(guard, 'fetch_json', side_effect=[{**pr, 'changed_files': 1}, plain, {**pr, 'changed_files': 1}]), \
                patch.object(guard, 'wait_for_ci') as ci:
            guard.check_remote('owner/repo', 1, 'a')
            ci.assert_not_called()

    def test_status_targets_exact_head(self):
        event = {'pull_request': {'number': 1, 'head': {'sha': 'a' * 40}}}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'event.json'
            path.write_text(json.dumps(event), encoding='utf-8')
            argv = ['guard', '--event', str(path), '--repo', 'owner/repo', '--publish-status']
            with patch('sys.argv', argv), patch.object(guard, 'publish_status') as status:
                with patch.object(guard, 'check_remote', side_effect=ValueError('missing label')):
                    with self.assertRaises(ValueError):
                        guard.main()
                self.assertEqual([c.args for c in status.call_args_list], [
                    ('owner/repo', 'a' * 40, 'pending'), ('owner/repo', 'a' * 40, 'failure')])
            with patch('sys.argv', argv), patch.object(guard, 'publish_status') as status:
                with patch.object(guard, 'check_remote', return_value={'files': 1}):
                    guard.main()
                self.assertEqual(status.call_args_list[-1].args, ('owner/repo', 'a' * 40, 'success'))

    def test_unrelated_repo_metadata_does_not_change_admission(self):
        pr = {'state': 'open', 'head': {'sha': 'a', 'repo': {'pushed_at': '1'}},
              'base': {'sha': 'b'}, 'changed_files': 1, 'labels': [], 'updated_at': '1'}
        latest = {**pr, 'head': {'sha': 'a', 'repo': {'pushed_at': '2'}}, 'updated_at': '2'}
        files = [{'filename': 'ops/tasks-mcp/a', 'status': 'modified'}]
        with patch.object(guard, 'fetch_json', side_effect=[pr, files, latest]):
            guard.check_remote('owner/repo', 1, 'a')
        latest['base'] = {'sha': 'changed'}
        with patch.object(guard, 'fetch_json', side_effect=[pr, files, latest]):
            with self.assertRaises(ValueError):
                guard.check_remote('owner/repo', 1, 'a')

    # --- Ожидание зелёного CI для чистовых сайтов и защиты (10.12) ---

    def run_ci(self, snapshots, timeout=300, settle=60, statuses=(), workflows=None, own_suite=99):
        clock = {'t': 0}
        def sleep(seconds):
            clock['t'] += seconds
        responses = iter(snapshots)
        last = {'v': None}
        sha = 'a' * 40
        def current():
            if last['v'] is None:
                last['v'] = next(responses)
            return last['v']
        def fetch(repo, endpoint):
            if endpoint.startswith('/actions/runs?head_sha=' + sha):
                last['v'] = next(responses, last['v'])
                if workflows is not None:
                    runs = list(workflows)
                else:
                    runs = []
                    for suite in sorted({r['check_suite']['id'] for r in last['v']} - {own_suite}):
                        by_name = {}
                        for r in last['v']:
                            if r['check_suite']['id'] == suite and r.get('id', 0) >= by_name.get(r['name'], {}).get('id', 0):
                                by_name[r['name']] = r
                        jobs = list(by_name.values())
                        done = all(r.get('status') == 'completed' for r in jobs)
                        green = all(r.get('conclusion') in guard.GREEN for r in jobs)
                        runs.append({'id': suite, 'path': '.github/workflows/w%d.yml' % suite,
                                     'event': 'pull_request', 'check_suite_id': suite,
                                     'status': 'completed' if done else 'in_progress',
                                     'conclusion': ('success' if green else 'failure') if done else None})
                return {'total_count': len(runs), 'workflow_runs': runs}
            if endpoint.startswith('/commits/' + sha + '/status'):
                return {'total_count': len(statuses), 'statuses': list(statuses)}
            self.assertTrue(endpoint.startswith('/commits/' + sha + '/check-runs?filter=all&per_page=100&page='))
            return {'total_count': len(current()), 'check_runs': current() if endpoint.endswith('page=1') else []}
        with patch.object(guard, 'fetch_json', side_effect=fetch):
            return guard.wait_for_ci('owner/repo', sha, timeout=timeout, settle=settle,
                                     interval=20, sleep=sleep, clock=lambda: clock['t'])

    @staticmethod
    def done(name, conclusion='success', suite=1, run_id=1):
        return {'id': run_id, 'name': name, 'status': 'completed', 'conclusion': conclusion,
                'check_suite': {'id': suite}, 'app': {'slug': 'github-actions'}}

    def required(self):
        return [self.done('guard-tests', suite=2), self.done('process-check', suite=3)]

    def test_ci_all_green_after_settle(self):
        running = {'name': 'checks', 'status': 'in_progress', 'conclusion': None, 'check_suite': {'id': 1},
                   'app': {'slug': 'github-actions'}}
        own = {'name': 'site-path-approval', 'status': 'in_progress', 'conclusion': None, 'check_suite': {'id': 99},
               'app': {'slug': 'github-actions'}}
        result = self.run_ci([[own], [own, running] + self.required(),
                              [own, self.done('checks'), self.done('spec', 'skipped', suite=4)] + self.required()])
        self.assertEqual(result, ['checks', 'guard-tests', 'process-check', 'spec'])

    def test_ci_red_fails_immediately(self):
        for conclusion in ('failure', 'cancelled', 'timed_out', 'action_required', None):
            with self.subTest(conclusion=conclusion), self.assertRaises(ValueError) as error:
                self.run_ci([[self.done('checks', conclusion)] + self.required()])
            self.assertIn('checks', str(error.exception))

    def test_required_checks_must_succeed_not_skip(self):
        with self.assertRaises(ValueError) as error:
            self.run_ci([[self.done('guard-tests', 'skipped', suite=2), self.done('process-check', suite=3)]])
        self.assertIn('guard-tests', str(error.exception))
        # Missing required check: wait, then fail closed.
        with self.assertRaises(ValueError):
            self.run_ci([[self.done('process-check', suite=3), self.done('checks')]])

    def test_ci_never_finishes_or_never_starts_fails_closed(self):
        for runs in ([], [{'name': 'checks', 'status': 'queued', 'check_suite': {'id': 1},
                           'app': {'slug': 'github-actions'}}],
                     [self.done('site-path-approval', suite=99)]):
            with self.subTest(runs=runs), self.assertRaises(ValueError):
                self.run_ci([runs])

    def test_ci_rerun_supersedes_only_within_same_workflow_run(self):
        old = self.done('guard-tests', 'cancelled', suite=2, run_id=1)
        new = self.done('guard-tests', suite=2, run_id=2)
        self.assertEqual(self.run_ci([[new, old, self.done('process-check', suite=3)]]),
                         ['guard-tests', 'process-check'])
        with self.assertRaises(ValueError):
            self.run_ci([[{**old, 'id': 3}, new, self.done('process-check', suite=3)]])
        # A same-named green job from another workflow does not hide the red one.
        with self.assertRaises(ValueError):
            self.run_ci([[old, self.done('guard-tests', suite=5, run_id=9), self.done('process-check', suite=3)]])

    def test_only_trusted_workflow_runs_are_skipped(self):
        # A PR job named like the admission job is still checked.
        with self.assertRaises(ValueError):
            self.run_ci([self.required() + [self.done('site-path-approval', 'failure', suite=7)]])
        self.assertEqual(self.run_ci([self.required() + [self.done('site-path-approval', 'failure', suite=99)]]),
                         ['guard-tests', 'process-check'])

    def test_newer_workflow_run_supersedes_older_event(self):
        # process-check failed on 'opened', then passed after the description was edited.
        old = self.done('process-check', 'failure', suite=3, run_id=1)
        new = self.done('process-check', suite=4, run_id=2)
        wf = lambda suite, conclusion: {'id': suite, 'path': '.github/workflows/spec-kit.yml', 'event': 'pull_request',
                                        'check_suite_id': suite, 'status': 'completed', 'conclusion': conclusion}
        tests = {'id': 2, 'path': '.github/workflows/t.yml', 'event': 'pull_request', 'check_suite_id': 2,
                 'status': 'completed', 'conclusion': 'success'}
        runs = [old, new, self.done('guard-tests', suite=2)]
        self.assertEqual(self.run_ci([runs], workflows=[wf(3, 'failure'), wf(4, 'success'), tests]),
                         ['guard-tests', 'process-check'])
        with self.assertRaises(ValueError):
            self.run_ci([runs], workflows=[wf(3, 'success'), wf(2, 'failure')])
        # A failed push-triggered run of the same workflow is not hidden by a newer PR run.
        push = {**wf(3, 'failure'), 'event': 'push'}
        with self.assertRaises(ValueError):
            self.run_ci([runs], workflows=[push, wf(4, 'success'), tests])

    def test_runs_for_other_prs_and_unknown_suites_still_count(self):
        wf = lambda suite, pr, conclusion: {'id': suite, 'path': '.github/workflows/spec-kit.yml',
                                            'event': 'pull_request', 'pull_requests': [{'number': pr}],
                                            'check_suite_id': suite, 'status': 'completed', 'conclusion': conclusion}
        tests = {'id': 2, 'path': 't', 'event': 'pull_request', 'check_suite_id': 2,
                 'status': 'completed', 'conclusion': 'success'}
        runs = [self.done('process-check', 'failure', suite=3, run_id=1),
                self.done('process-check', suite=4, run_id=2), self.done('guard-tests', suite=2)]
        with self.assertRaises(ValueError):
            self.run_ci([runs], workflows=[wf(3, 1, 'failure'), wf(4, 2, 'success'), tests])
        # An Actions run not (yet) listed as a workflow run is not dropped.
        with self.assertRaises(ValueError):
            self.run_ci([self.required() + [self.done('late', 'failure', suite=77)]],
                        workflows=[{**tests, 'check_suite_id': s, 'id': s, 'path': 'w%d' % s} for s in (2, 3)])

    def test_workflow_without_jobs_is_not_invisible(self):
        broken = {'id': 50, 'path': '.github/workflows/broken.yml', 'event': 'pull_request',
                  'check_suite_id': 50, 'status': 'completed', 'conclusion': 'startup_failure'}
        queued = {**broken, 'status': 'queued', 'conclusion': None}
        ok = [{'id': s, 'path': 'w%d' % s, 'event': 'pull_request', 'check_suite_id': s,
               'status': 'completed', 'conclusion': 'success'} for s in (2, 3)]
        for extra in (broken, queued):
            with self.subTest(extra=extra['status']), self.assertRaises(ValueError):
                self.run_ci([self.required()], workflows=ok + [extra])

    def test_legacy_statuses_are_checked(self):
        with self.assertRaises(ValueError):
            self.run_ci([self.required()], statuses=[{'context': 'ext', 'state': 'failure'}])
        with self.assertRaises(ValueError):
            self.run_ci([self.required()], statuses=[{'context': 'ext', 'state': 'pending'}])
        self.assertEqual(self.run_ci([self.required()], statuses=[
            {'context': guard.STATUS_CONTEXT, 'state': 'pending'}, {'context': 'ext', 'state': 'success'}]),
            ['guard-tests', 'process-check'])

    def test_check_runs_are_paginated_fail_closed(self):
        pages = {1: {'total_count': 150, 'check_runs': [self.done('x%d' % i, run_id=i) for i in range(100)]},
                 2: {'total_count': 150, 'check_runs': [self.done('red', 'failure', run_id=500)]},
                 3: {'total_count': 150, 'check_runs': []}}
        def fetch(repo, endpoint):
            return pages[int(endpoint.rsplit('=', 1)[1])]
        with patch.object(guard, 'fetch_json', side_effect=fetch), self.assertRaises(ValueError):
            guard.fetch_all('owner/repo', '/commits/a/check-runs?per_page=100', 'check_runs')
        pages[2]['check_runs'] = [self.done('x%d' % i, run_id=i) for i in range(100, 150)]
        with patch.object(guard, 'fetch_json', side_effect=fetch):
            self.assertEqual(len(guard.fetch_all('owner/repo', '/x?per_page=100', 'check_runs')), 150)
        with patch.object(guard, 'fetch_json', return_value={'check_runs': []}), self.assertRaises(ValueError):
            guard.fetch_all('owner/repo', '/x?per_page=100', 'check_runs')

    def test_unprivileged_selftest_does_not_wait_for_ci(self):
        event = {'pull_request': {'number': 1, 'head': {'sha': 'a' * 40}}}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'event.json'
            path.write_text(json.dumps(event), encoding='utf-8')
            for argv, wait in ((['guard', '--event', str(path), '--repo', 'owner/repo'], False),
                               (['guard', '--event', str(path), '--repo', 'owner/repo', '--publish-status'], True)):
                with patch('sys.argv', argv), patch.object(guard, 'publish_status'), \
                        patch.object(guard, 'check_remote', return_value={'files': 1}) as check:
                    guard.main()
                    self.assertEqual(check.call_args.kwargs, {'wait': wait})

    def test_trusted_workflow_can_read_checks_and_wait(self):
        workflow = (ROOT / '.github/workflows/protect-prod-sites.yml').read_text(encoding='utf-8')
        self.assertIn('checks: read', workflow)
        self.assertIn('actions: read', workflow)
        self.assertRegex(workflow, r'timeout-minutes: (?:1[89]|[2-9]\d)')

    def test_status_rejects_invalid_target(self):
        with self.assertRaises(ValueError):
            guard.publish_status('owner/repo', '../main', 'success')


if __name__ == '__main__':
    unittest.main()
