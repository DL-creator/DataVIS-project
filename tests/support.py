"""Small fixtures shared by the unit tests."""

from collections.abc import Iterable
from pathlib import Path

DATA_FILES = (
    'articles.tsv',
    'categories.tsv',
    'links.tsv',
    'paths_finished.tsv',
    'paths_unfinished.tsv',
)


def write_tsv(
    path: Path,
    rows: Iterable[Iterable[str]],
    comments: Iterable[str] = (),
) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    lines = list(comments) + ['\t'.join(row) for row in rows]
    text = '\n'.join(lines)
    path.write_text(text + ('\n' if text else ''), encoding='utf-8')


def make_graph_root(
    base: Path,
    files: dict[str, list[list[str]]],
) -> Path:
    data_root = base / 'data' / 'wikispeedia_paths-and-graph'
    data_root.mkdir(parents=True, exist_ok=True)
    for filename in DATA_FILES:
        write_tsv(data_root / filename, files.get(filename, []))
    return data_root


def make_text_root(base: Path, articles: Iterable[str]) -> Path:
    text_root = base / 'data' / 'wikispeedia_articles_plaintext'
    text_root.mkdir(parents=True, exist_ok=True)
    for article in articles:
        (text_root / f'{article}.txt').write_text('article', encoding='utf-8')
    return text_root
