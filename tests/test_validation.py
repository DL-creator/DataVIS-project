import tempfile
import unittest
from collections import Counter
from pathlib import Path

from preprocessing.validation import (
    check_articles_text,
    check_paths,
    check_record_counts,
    check_referential_integrity,
    check_transitions,
    check_unknown_unfinished_targets,
    missing_values_summary,
    rating_distribution,
)
from tests.support import make_graph_root, make_text_root


class ValidationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.base = Path(self.temp_dir.name)
        self.data_root = make_graph_root(self.base, {
            'articles.tsv': [['A'], ['B'], ['C'], ['A']],
            'categories.tsv': [['A', 'Subject.X'], ['Ghost', 'Subject.Y']],
            'links.tsv': [
                ['A', 'B'],
                ['A', 'B'],
                ['A', 'Missing'],
                ['Missing', 'B'],
            ],
            'paths_finished.tsv': [
                ['ip1', '1', '10', 'A;B', '3'],
                ['ip2', '2', '10', 'A;<;B', 'NULL'],
                ['', '3', '10', 'A;B', ''],
            ],
            'paths_unfinished.tsv': [
                ['ip4', '4', '10', 'A;Ghost', 'Ghost', 'timeout'],
                ['ip5', '5', '10', 'B', 'Ghost', 'restart'],
                ['ip6', '6', '10', 'A', 'C', 'timeout'],
            ],
        })
        make_text_root(self.base, ['A', 'B'])

    def test_record_counts(self) -> None:
        counts = check_record_counts(self.data_root)

        self.assertEqual(
            {name: result['records'] for name, result in counts.items()},
            {
                'articles.tsv': 4,
                'categories.tsv': 2,
                'links.tsv': 4,
                'paths_finished.tsv': 3,
                'paths_unfinished.tsv': 3,
            },
        )
        self.assertTrue(
            all(
                result['unexpected_column_counts'] == 0
                for result in counts.values()
            )
        )

    def test_record_counts_flags_unexpected_columns(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = make_graph_root(Path(temp_dir), {
                'categories.tsv': [['A', 'Subject.X'], ['C']],
            })

            result = check_record_counts(data_root)['categories.tsv']

        self.assertEqual(result['records'], 2)
        self.assertEqual(result['unexpected_column_counts'], 1)

    def test_referential_integrity(self) -> None:
        result = check_referential_integrity(self.data_root)

        self.assertEqual(result['duplicate_articles'], 1)
        self.assertEqual(result['articles'], 3)
        self.assertEqual(result['links_total'], 4)
        self.assertEqual(result['links_unique'], 3)
        self.assertEqual(result['duplicate_links'], 1)
        self.assertEqual(result['links_with_unknown_source'], 1)
        self.assertEqual(result['links_with_unknown_target'], 1)
        self.assertEqual(result['categories_total'], 2)
        self.assertEqual(result['categories_with_unknown_articles'], 1)
        self.assertEqual(result['finished_total'], 3)
        self.assertEqual(result['unfinished_total'], 3)

    def test_missing_plaintext_files(self) -> None:
        result = check_articles_text(self.data_root, repo_root=self.base)

        self.assertEqual(result['article_count'], 3)
        self.assertEqual(result['missing_text_count'], 1)
        self.assertEqual(result['missing_text_examples'], ['C'])

    def test_missing_values_summary_treats_null_and_empty_as_missing(self) -> None:
        result = missing_values_summary(self.data_root)

        self.assertEqual(
            result['paths_finished.tsv']['missing_by_column'],
            [
                {'column': 0, 'missing': 1},
                {'column': 4, 'missing': 2},
            ],
        )
        self.assertEqual(
            result['paths_unfinished.tsv']['missing_by_column'],
            [],
        )

    def test_rating_distribution_includes_null_and_empty(self) -> None:
        ratings = rating_distribution(self.data_root)

        self.assertEqual(ratings, Counter({'3': 1, 'NULL': 1, '': 1}))

    def test_path_summary(self) -> None:
        result = check_paths(self.data_root)

        self.assertEqual(result['finished_total'], 3)
        self.assertEqual(result['finished_without_ratings'], 1)
        self.assertEqual(result['finished_with_ratings'], 2)
        self.assertEqual(result['sessions_with_back_clicks'], 1)
        self.assertEqual(result['unknown_visited_references'], 1)
        self.assertEqual(result['unknown_unfinished_targets'], 2)
        self.assertEqual(
            result['unfinished_quitting_types'],
            {'timeout': 2, 'restart': 1},
        )

    def test_unknown_unfinished_targets_counts_occurrences(self) -> None:
        result = check_unknown_unfinished_targets(self.data_root)

        self.assertEqual(result, {'Ghost': 2})

    def test_transition_report(self) -> None:
        result = check_transitions(self.data_root)

        self.assertEqual(result['stats'], {
            'forward_transitions': 4,
            'back_clicks': 1,
            'back_at_start': 1,
            'invalid_forward_transitions': 1,
        })
        self.assertEqual(result['invalid_pairs'], {('A', 'Ghost'): 1})
        self.assertEqual(len(result['examples']), 1)
        self.assertEqual(result['examples'][0]['file'], 'paths_unfinished.tsv')
        self.assertEqual(result['examples'][0]['path'], 'A;Ghost')

    def test_path_checks_tolerate_short_rows(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = make_graph_root(Path(temp_dir), {
                'articles.tsv': [['A']],
                'paths_finished.tsv': [['ip', '1', '10', 'A;A']],
                'paths_unfinished.tsv': [['ip', '1', '10']],
            })

            result = check_paths(data_root)
            unknown_targets = check_unknown_unfinished_targets(data_root)

        self.assertEqual(result['finished_total'], 1)
        self.assertEqual(result['finished_without_ratings'], 0)
        self.assertEqual(result['unknown_visited_references'], 0)
        self.assertEqual(result['unknown_unfinished_targets'], 0)
        self.assertEqual(result['unfinished_quitting_types'], {})
        self.assertEqual(unknown_targets, {})


if __name__ == '__main__':
    unittest.main()
