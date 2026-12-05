import tempfile
import unittest
from pathlib import Path

from preprocessing.dataset_io import iter_data_lines, iter_rows, load_article_order, load_articles
from tests.support import write_tsv


class IterRowsTests(unittest.TestCase):
    def test_skips_comments_and_blank_lines(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = Path(temp_dir)
            write_tsv(
                data_root / 'sample.tsv',
                [['A', 'B'], ['C', 'D']],
                comments=['# header', '', '# another header'],
            )

            rows = list(iter_rows('sample.tsv', data_root))

        self.assertEqual(rows, [['A', 'B'], ['C', 'D']])

    def test_relative_path_is_resolved_under_data_root(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = Path(temp_dir)
            write_tsv(data_root / 'nested' / 'sample.tsv', [['A']])

            rows = list(iter_rows(Path('nested/sample.tsv'), data_root))

        self.assertEqual(rows, [['A']])

    def test_absolute_path_is_used_directly(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / 'sample.tsv'
            write_tsv(path, [['A']])

            rows = list(iter_rows(path, data_root=Path('unused')))

        self.assertEqual(rows, [['A']])

    def test_load_articles_returns_unique_identifiers(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = Path(temp_dir)
            write_tsv(data_root / 'articles.tsv', [['A'], ['B'], ['A']])

            articles = load_articles(data_root)

        self.assertEqual(articles, {'A', 'B'})

    def test_load_article_order_preserves_file_order(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            data_root = Path(temp_dir)
            write_tsv(data_root / 'articles.tsv', [['B'], ['A'], ['B']])

            articles = load_article_order(data_root)

        self.assertEqual(articles, ['B', 'A', 'B'])

    def test_iter_data_lines_skips_comments_and_blanks(self) -> None:
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / 'matrix.txt'
            path.write_text('# header\n01\n\n_1\n', encoding='utf-8')

            lines = list(iter_data_lines(path))

        self.assertEqual(lines, ['01', '_1'])


if __name__ == '__main__':
    unittest.main()
