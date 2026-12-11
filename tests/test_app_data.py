import tempfile
import unittest
from pathlib import Path

from preprocessing.app_data import build_app_data
from tests.support import make_graph_root, make_text_root


class AppDataTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.data_root = make_graph_root(Path(self.temp_dir.name), {
            'articles.tsv': [['A'], ['B'], ['C']],
            'categories.tsv': [
                ['A', 'subject.History'],
                ['A', 'subject.History.Local'],
                ['C', 'subject.Science'],
            ],
            'links.tsv': [['A', 'B'], ['B', 'C'], ['A', 'C']],
            'paths_finished.tsv': [
                ['ip1', '1', '10', 'A;B;C', '2'],
                ['ip2', '2', '20', 'A;C;<;C', 'NULL'],
                ['ip3', '3', '30', 'A;B;A', '3'],
            ],
            'paths_unfinished.tsv': [
                ['ip4', '4', '40', 'A;B', 'C', 'timeout'],
            ],
        })
        make_text_root(Path(self.temp_dir.name), ['A', 'B', 'C'])
        matrix_path = self.data_root / 'shortest-path-distance-matrix.txt'
        matrix_path.write_text('# matrix\n011\n_01\n__0\n', encoding='utf-8')
        self.data = build_app_data(self.data_root, min_summary_support=1)

    def test_only_valid_finished_sessions_are_exported(self) -> None:
        self.assertEqual(len(self.data['sessions']), 2)
        self.assertTrue(all(session['status'] == 'finished' for session in self.data['sessions']))
        self.assertEqual(self.data['quality']['finishedExcludedFromDetourView'], 1)
        self.assertEqual(self.data['quality']['unfinishedSessions'], 1)

    def test_articles_are_exported_as_an_id_dictionary(self) -> None:
        self.assertEqual(self.data['articles'], ['A', 'B', 'C'])
        self.assertEqual(self.data['sessions'][0]['start'], 0)
        self.assertEqual(self.data['sessions'][0]['target'], 2)

    def test_article_out_degree_is_aligned_with_articles(self) -> None:
        self.assertEqual(self.data['articleOutDegree'], [2, 1, 0])
        self.assertIn('articleOutDegree', self.data['metricDefinitions'])
        self.assertEqual(self.data['articleOutLinks'], [['B', 'C'], ['C'], []])

    def test_article_categories_and_snapshot_text_counts_are_aligned(self) -> None:
        self.assertEqual(
            self.data['articleCategories'],
            [['subject.History', 'subject.History.Local'], [], ['subject.Science']],
        )
        self.assertEqual(self.data['articleTextWordCount'], [1, 1, 1])
        self.assertIn('articleCategories', self.data['metricDefinitions'])
        self.assertIn('articleTextWordCount', self.data['metricDefinitions'])

    def test_raw_actions_and_reconstructed_route_are_separate(self) -> None:
        session = self.data['sessions'][1]

        self.assertEqual(session['rawPath'], '0;2;-1;2')
        self.assertEqual(session['backClickPositions'], [2])
        self.assertEqual(session['effectivePath'], '0;2')
        self.assertEqual(session['rawRevisits'], 1)
        self.assertEqual(session['effectiveRevisits'], 0)
        self.assertEqual(session['revisitedArticles'], '')
        self.assertEqual(session['excessSteps'], 0)

    def test_step_metrics_align_with_raw_actions_and_effective_path(self) -> None:
        session = self.data['sessions'][1]

        self.assertEqual(session['rawActionKinds'], 'ffbf')
        self.assertEqual(session['rawStepArticles'].split(';'), ['0', '2', '0', '2'])
        self.assertEqual(session['rawStepDistances'], [1, 0, 1, 0])
        self.assertEqual(session['pathDistances'], [1, 0])
        self.assertEqual(session['effectiveRevisitFlags'], '00')
        self.assertEqual(session['stepOpportunityShares'], [None, 0.5, None, 0.5])

    def test_forward_actions_keep_compact_article_ids(self) -> None:
        session = next(
            item for item in self.data['sessions']
            if item['rawPath'] == '0;1;2'
        )

        self.assertEqual(session['rawActionKinds'], 'fff')
        self.assertEqual(session['rawStepDistances'], [1, 1, 0])

    def test_cells_aggregate_by_distance_excess_and_rating(self) -> None:
        cells = {
            (cell['initialDistance'], cell['excessSteps'], cell['rating']): cell['count']
            for cell in self.data['cells']
        }

        self.assertEqual(cells, {(1, 1, '2'): 1, (1, 0, 'NULL'): 1})
        self.assertEqual(
            sum(cell['count'] for cell in self.data['cells']),
            len(self.data['sessions']),
        )
        self.assertEqual(
            sorted(session_id for cell in self.data['cells'] for session_id in cell['sessionIds']),
            [0, 1],
        )

    def test_null_rating_is_preserved_as_a_category(self) -> None:
        self.assertIn('NULL', self.data['ratings'])
        self.assertEqual(self.data['quality']['nullRatingFinishedSessions'], 1)

    def test_schema_version_and_definitions_cover_step_metrics(self) -> None:
        self.assertEqual(self.data['schemaVersion'], 4)
        self.assertIn('stepDistance', self.data['metricDefinitions'])
        self.assertIn('actionKinds', self.data['metricDefinitions'])
        self.assertIn('currentDistance', self.data['metricDefinitions'])
        self.assertIn('excessUndefinedReason', self.data['metricDefinitions'])
        self.assertIn('supportShare', self.data['metricDefinitions'])
        self.assertIn('shortestRoute', self.data['metricDefinitions'])

    def test_records_include_unfinished_sessions_with_stable_ids(self) -> None:
        records = {record['id']: record for record in self.data['records']}

        self.assertEqual(len(records), 4)
        self.assertEqual(
            sorted(records),
            ['finished:0', 'finished:1', 'finished:2', 'unfinished:0'],
        )
        unfinished = records['unfinished:0']
        self.assertEqual(unfinished['status'], 'unfinished')
        self.assertEqual(unfinished['target'], 2)
        self.assertTrue(unfinished['pairable'])
        self.assertIsNone(unfinished['rating'])
        self.assertEqual(unfinished['currentDistance'], 1)
        self.assertEqual(unfinished['progress'], 0)
        self.assertIsNone(unfinished['excessSteps'])
        self.assertEqual(unfinished['excessUndefinedReason'], 'unfinished session')

    def test_pair_counts_cover_every_resolvable_pair(self) -> None:
        counts = {count['key']: count for count in self.data['pairCounts']}

        self.assertEqual(set(counts), {'0-2', '0-0'})
        self.assertEqual(counts['0-2']['totalCount'], 3)
        self.assertEqual(counts['0-2']['finishedCount'], 2)
        self.assertEqual(counts['0-2']['unfinishedCount'], 1)
        self.assertEqual(self.data['exploreConfig']['minSummarySupport'], 1)

    def test_low_support_pairs_are_excluded_at_the_default_threshold(self) -> None:
        limited = build_app_data(data_root=self.data_root)

        self.assertEqual(limited['records'], [])
        self.assertEqual(limited['pairSummaries'], [])
        self.assertEqual(limited['shortestRoutes'], [])
        self.assertEqual(len(limited['pairCounts']), 2)

    def test_pair_summaries_cover_all_resolvable_sessions(self) -> None:
        summaries = {summary['key']: summary for summary in self.data['pairSummaries']}
        summary = summaries['0-2']

        self.assertEqual(set(summaries), {'0-2', '0-0'})
        self.assertEqual(summary['totalCount'], 3)
        self.assertEqual(summary['finishedCount'], 2)
        self.assertEqual(summary['unfinishedCount'], 1)
        self.assertEqual(summary['initialDistance'], 1)
        self.assertEqual(summary['uniqueSequenceCount'], 3)
        self.assertTrue(summary['commonArticles'])
        self.assertTrue(summary['commonTransitions'])

    def test_shortest_routes_are_verified_and_not_claimed_unique(self) -> None:
        routes = {route['key']: route for route in self.data['shortestRoutes']}
        route = routes['0-2']

        self.assertEqual(set(routes), {'0-2', '0-0'})
        self.assertEqual(route['verification'], 'verified')
        self.assertEqual(route['distance'], 1)
        self.assertEqual(route['articleIds'], [0, 2])
        self.assertIsNone(route['uniqueness'])


if __name__ == '__main__':
    unittest.main()
