"""Offline tests for scripts/n8n_publish.py safety rules (no network)."""
import copy, os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts'))
import n8n_export as ex
import n8n_publish as pub

LIVE_CODE = "const SECRET = 'live-secret-value-123';\nreturn [];"


def live_wf():
    return {'id': 'W1', 'versionId': 'v1', 'updatedAt': 't', 'nodes': [
        {'name': 'Prepare', 'parameters': {'jsCode': LIVE_CODE}},
        {'name': 'Other', 'parameters': {'x': 1}}], 'connections': {}}


def file_rec():
    rec = {'id': 'W1', 'name': 'WF', 'versionId': 'v1', 'nodes': copy.deepcopy(live_wf()['nodes']), 'connections': {},
           'settings': {'timezone': 'Asia/Riyadh', 'binaryMode': 'separate', 'executionOrder': 'v1'}}
    ex.redact(rec['nodes'])
    return rec


class PublishSafety(unittest.TestCase):
    def test_export_redacts_secret(self):
        self.assertIn(ex.REDACTED_PLACEHOLDER, file_rec()['nodes'][0]['parameters']['jsCode'])
        self.assertNotIn('live-secret-value-123', str(file_rec()))

    def test_push_restores_live_secret(self):
        body, n = pub.build_body(file_rec(), live_wf())
        self.assertEqual(n, 1)
        self.assertEqual(body['nodes'][0]['parameters']['jsCode'], LIVE_CODE)

    def test_push_refuses_when_n8n_changed_since_export(self):
        live = live_wf(); live['versionId'] = 'v2'
        with self.assertRaises(pub.Refused):
            pub.build_body(file_rec(), live)

    def test_push_refuses_placeholder_without_live_value(self):
        live = live_wf(); live['nodes'][0]['parameters']['jsCode'] = 'return [];'
        with self.assertRaises(pub.Refused):
            pub.build_body(file_rec(), live)

    def test_settings_filtered_to_api_writable_keys(self):
        body, _ = pub.build_body(file_rec(), live_wf())
        self.assertEqual(body['settings'], {'timezone': 'Asia/Riyadh', 'executionOrder': 'v1'})

    def test_wrong_workflow_refused(self):
        live = live_wf(); live['id'] = 'W2'
        with self.assertRaises(pub.Refused):
            pub.build_body(file_rec(), live)

    def test_node_diff(self):
        a = [{'name': 'A', 'p': 1}, {'name': 'B', 'p': 1}]
        b = [{'name': 'A', 'p': 2}, {'name': 'C', 'p': 1}]
        self.assertEqual(pub.node_diff(a, b), (['C'], ['B'], ['A']))


if __name__ == '__main__':
    unittest.main()
