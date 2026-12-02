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



class CodeSigTest(unittest.TestCase):
    def test_parameter_change_outside_code_is_detected(self):
        # WF-07 2026-12-01: only a Data Table id changed; the old jsCode-only signature called both graphs equal
        old = [{'name': 'Read', 'type': 'n8n-nodes-base.dataTable', 'parameters': {'dataTableId': {'value': 'DBeYlGzIjt2zVB1d'}}}]
        new = [{'name': 'Read', 'type': 'n8n-nodes-base.dataTable', 'parameters': {'dataTableId': {'value': 'CCFLzChEcAtRuK5e'}}}]
        self.assertNotEqual(pub.code_sig(old), pub.code_sig(new))
        self.assertFalse(pub.ran_published(new, old)[0])

    def test_defaults_added_by_n8n_are_ignored(self):
        published = [{'name': 'If', 'type': 'n8n-nodes-base.if', 'parameters': {'conditions': {'conditions': [{'leftValue': 'a'}]}}}]
        ran = [{'name': 'If', 'type': 'n8n-nodes-base.if', 'parameters': {'conditions': {'conditions': [{'leftValue': 'a', 'id': 'x'}], 'options': {}}, 'looseTypeValidation': False}}]
        self.assertTrue(pub.ran_published(published, ran)[0])

    def test_same_graph_and_sticky_notes_ignored(self):
        a = [{'name': 'C', 'type': 'n8n-nodes-base.code', 'parameters': {'jsCode': 'return []', 'mode': 'x'}, 'position': [0, 0]},
             {'name': 'Note', 'type': 'n8n-nodes-base.stickyNote', 'parameters': {'content': 'a'}}]
        b = [{'name': 'C', 'type': 'n8n-nodes-base.code', 'parameters': {'mode': 'x', 'jsCode': 'return []'}, 'position': [9, 9]},
             {'name': 'Note', 'type': 'n8n-nodes-base.stickyNote', 'parameters': {'content': 'b'}}]
        self.assertEqual(pub.code_sig(a), pub.code_sig(b))

if __name__ == '__main__':
    unittest.main()
