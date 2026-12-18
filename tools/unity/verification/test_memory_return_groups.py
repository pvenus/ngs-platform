"""Run from the repo: python3 -m unittest discover -s tools/unity/verification -p '*_groups.py'."""
import sys
import unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[3] /
                      'unity/com.vinus.binari.assembly-runtime/Editor/SourceCompiler~'))
from production_graph import memory_return_groups

def scene(id, source, join='join', prop=None):
    return {'id':id,'stateId':source,'returnStateId':'back-'+id,'continuationStateId':join,
            'triggerProp':prop or 'prop-'+id}

class MemoryReturnGraphTests(unittest.TestCase):
    def setUp(self):
        self.first=scene('first','hub')
        self.second=scene('second','hub')
        self.memory=[{'stateId':'hub','params':self.first}]
        self.mounts=[self.second]
        self.edges={(ret,dest) for ret in ('back-first','back-second') for dest in ('hub','join')}

    def test_group_contains_all_and_is_independent_of_catalogue_order(self):
        g=memory_return_groups(self.memory,self.mounts,self.edges,{})
        swapped=memory_return_groups([{'stateId':'hub','params':self.second}],[self.first],self.edges,{})
        self.assertEqual(g, swapped)
        self.assertEqual(g,{ret:('hub','join',['first','second']) for ret in ('back-first','back-second')})

    def test_requires_both_visible_return_links_for_each_episode(self):
        for edge in self.edges:
            with self.subTest(edge=edge), self.assertRaisesRegex(ValueError,'Author both return links'):
                memory_return_groups(self.memory,self.mounts,self.edges-{edge},{})
            with self.subTest(edge=edge), self.assertRaisesRegex(ValueError,'Author both return links'):
                memory_return_groups(self.memory,self.mounts,self.edges,{edge:object()})

    def test_requires_distinct_triggers_and_shared_destination(self):
        for row in (scene('second','hub',join='different'),scene('second','hub',prop='prop-first')):
            with self.subTest(row=row), self.assertRaisesRegex(ValueError,'unique return states and trigger props'):
                memory_return_groups(self.memory,[row],self.edges,{})

    def test_cannot_skip_both(self):
        with self.assertRaisesRegex(ValueError,'only enter the continuation through its return states'):
            memory_return_groups(self.memory,self.mounts,self.edges|{('hub','join')},{})

    def test_independent_and_sequential_legacy_are_untouched(self):
        self.assertEqual(memory_return_groups(self.memory,[scene('second','back-first')],set(),{}),{})
        self.assertEqual(memory_return_groups(self.memory,[],set(),{}),{})

if __name__=='__main__':
    unittest.main()
