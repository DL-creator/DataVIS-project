import tempfile
import unittest
from pathlib import Path

from preprocessing.distance_matrix import load_distance_matrix
from tests.support import write_tsv


def make_matrix_root(base: Path, rows: list[str]) -> Path:
    data_root = base / 'data' / 'wikispeedia_paths-and-graph'
    write_tsv(data_root / 'articles.tsv', [['A'], ['B'], ['C']])
    matrix_path = data_root / 'shortest-path-distance-matrix.txt'
    matrix_path.write_text('# comment\n' + '\n'.join(rows) + '\n', encoding='utf-8')
    return data_root


class DistanceMatrixTests(unittest.TestCase):
    def test_distance_lookup_uses_article_order(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = make_matrix_root(Path(temp_dir), ['012', '1_2', '234'])

            matrix = load_distance_matrix(data_root)

        self.assertEqual(matrix.articles, ('A', 'B', 'C'))
        self.assertEqual(matrix.distance('A', 'C'), 2)
        self.assertEqual(matrix.distance('B', 'B'), None)
        self.assertEqual(matrix.distance('A', 'Missing'), None)

    def test_row_count_must_match_article_count(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = make_matrix_root(Path(temp_dir), ['012'])

            with self.assertRaises(ValueError):
                load_distance_matrix(data_root)

    def test_unexpected_characters_are_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = make_matrix_root(Path(temp_dir), ['01X', '1_2', '234'])

            with self.assertRaises(ValueError):
                load_distance_matrix(data_root)


if __name__ == '__main__':
    unittest.main()
