"""scripts/v2_media_cleanup.py: which V2_media_blobs rows go (plan) and how the apply step batches deletes."""
import datetime as dt
import json
import os
import sys
import unittest
import urllib.parse
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts'))
import v2_media_cleanup as mc  # noqa: E402

NOW = dt.datetime(2026, 12, 10, 12, 0, tzinfo=dt.timezone.utc)


def q(id_, status='RENDERED', created='2026-12-08T10:00:00.000Z', **kw):
    return {'id': id_, 'status': status, 'created_at': created, **kw}


def blob(id_, queue_row_id, created='2026-12-08T10:00:00.000Z'):
    return {'id': id_, 'asset_key': '%032x' % id_, 'queue_row_id': queue_row_id, 'created_at': created}


class Plan(unittest.TestCase):
    def ids(self, blobs, queue, days=7):
        p = mc.plan(blobs, queue, NOW, days)
        return {d['id']: d['reason'] for d in p['delete']}, p

    def test_alive_young_row_kept(self):
        got, p = self.ids([blob(1, 10)], [q(10)])
        self.assertEqual(got, {})
        self.assertEqual(p['keep'], 1)

    def test_gone_row(self):
        got, _ = self.ids([blob(1, 10), blob(2, None)], [q(11)])
        self.assertEqual(got, {1: 'QUEUE_ROW_GONE', 2: 'QUEUE_ROW_GONE'})

    def test_dead_statuses_as_v2_m1(self):
        queue = [q(10, 'SUPERSEDED'), q(11, 'EXPIRED'), q(12, ' cancelled '), q(13, 'FAILED'), q(14, 'QUEUED'), q(15, 'DRAFT')]
        got, _ = self.ids([blob(i, 10 + i) for i in range(6)], queue)
        self.assertEqual(got, {0: 'DEAD:SUPERSEDED', 1: 'DEAD:EXPIRED', 2: 'DEAD:CANCELLED', 3: 'DEAD:FAILED'})

    def test_blank_status_is_dead(self):
        got, _ = self.ids([blob(1, 10)], [q(10, '  ')])
        self.assertEqual(got, {1: 'DEAD:BLANK'})

    def test_old_queue_row(self):
        queue = [q(10, created='2026-12-03T11:59:00Z'), q(11, created='2026-12-03T12:01:00Z'), q(12, created=None, createdAt='2026-12-01T00:00:00.000Z')]
        got, _ = self.ids([blob(1, 10), blob(2, 11), blob(3, 12)], queue)
        self.assertEqual(got, {1: 'OLDER_THAN_7_DAYS', 3: 'OLDER_THAN_7_DAYS'})
        got, _ = self.ids([blob(1, 10), blob(2, 11)], queue[:2], days=6)
        self.assertEqual(set(got), {1, 2})

    def test_no_row_date_uses_blob_date_else_kept(self):
        queue = [q(10, created=None), q(11, created='not a date')]
        got, p = self.ids([blob(1, 10, created='2026-12-01T00:00:00Z'), blob(2, 11, created=None)], queue)
        self.assertEqual(got, {1: 'OLDER_THAN_7_DAYS'})
        self.assertEqual(p['unknown_age'], 1)

    def test_ids_compared_as_strings(self):
        got, _ = self.ids([blob(1, '10')], [q(10)])
        self.assertEqual(got, {})

    def test_reasons_counted(self):
        _, p = self.ids([blob(1, 10), blob(2, 99), blob(3, 11)], [q(10), q(11, 'FAILED')])
        self.assertEqual(p['by_reason'], {'QUEUE_ROW_GONE': 1, 'DEAD:FAILED': 1})


class Apply(unittest.TestCase):
    def test_batches_of_100_with_pause(self):
        calls, sleeps = [], []

        def run(cmd, **kw):
            url = cmd[cmd.index('DELETE') + 1]
            f = json.loads(urllib.parse.parse_qs(urllib.parse.urlparse(url).query)['filter'][0])
            calls.append([c['value'] for c in f['filters']])
            self.assertEqual(f['type'], 'or')
            self.assertIn('/data-tables/TABLE/rows/delete?', url)
            return mock.Mock(returncode=0, stdout=json.dumps([{'id': v} for v in calls[-1]]), stderr='')

        with mock.patch.object(mc.subprocess, 'run', side_effect=run), mock.patch.object(mc.time, 'sleep', side_effect=sleeps.append):
            n = mc.apply('TABLE', list(range(250)), pause=2.0)
        self.assertEqual([len(c) for c in calls], [100, 100, 50])
        self.assertEqual(calls[0][0], 0)
        self.assertEqual(sleeps, [2.0, 2.0, 2.0])
        self.assertEqual(n, 250)

    def test_stops_on_error(self):
        with mock.patch.object(mc.subprocess, 'run', return_value=mock.Mock(returncode=22, stdout='', stderr='HTTP 500')), \
                mock.patch.object(mc.time, 'sleep'), mock.patch('builtins.print'):
            with self.assertRaises(SystemExit):
                mc.apply('TABLE', [1, 2], pause=0)

    def test_refuses_placeholder_table(self):
        with mock.patch.object(mc, 'BLOBS', 'TBD_V2_MEDIA_BLOBS'), mock.patch('builtins.print'):
            with self.assertRaises(SystemExit):
                mc.main([])


if __name__ == '__main__':
    unittest.main()
