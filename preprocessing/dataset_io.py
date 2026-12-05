"""Locate WikiSpeedia files and read comment-prefixed TSV data."""

import csv
from pathlib import Path
from typing import Iterator, List, Set

PROJECT_ROOT = Path(__file__).resolve().parents[1]
GRAPH_DIR = Path('data') / 'wikispeedia_paths-and-graph'
TEXT_DIR = Path('data') / 'wikispeedia_articles_plaintext'

Row = List[str]


def get_repo_root() -> Path:
    """Return the repository root, independent of the current directory."""
    return PROJECT_ROOT


def get_data_root(repo_root: Path | None = None) -> Path:
    """Return the directory containing the graph TSV files."""
    return (repo_root or get_repo_root()) / GRAPH_DIR


def get_text_root(repo_root: Path | None = None) -> Path:
    """Return the directory containing the plaintext article files."""
    return (repo_root or get_repo_root()) / TEXT_DIR


def _resolve_data_path(filename: str | Path, data_root: Path | None) -> Path:
    path = Path(filename)
    if path.is_absolute():
        return path
    return (data_root or get_data_root()) / path


def iter_rows(
    filename: str | Path,
    data_root: Path | None = None,
) -> Iterator[Row]:
    """Yield data rows from a TSV file, skipping blanks and comment lines."""
    path = _resolve_data_path(filename, data_root)
    with path.open(encoding='utf-8', newline='') as file:
        reader = csv.reader(file, delimiter='\t')
        for row in reader:
            if not row or row[0].startswith('#'):
                continue
            yield row


def iter_data_lines(
    filename: str | Path,
    data_root: Path | None = None,
) -> Iterator[str]:
    """Yield non-empty, non-comment lines from a data file."""
    path = _resolve_data_path(filename, data_root)
    with path.open(encoding='utf-8') as file:
        for line in file:
            stripped = line.strip()
            if stripped and not stripped.startswith('#'):
                yield stripped


def load_article_order(data_root: Path | None = None) -> List[str]:
    """Return article identifiers in file order, matching the distance matrix."""
    return [row[0] for row in iter_rows('articles.tsv', data_root)]


def load_articles(data_root: Path | None = None) -> Set[str]:
    """Return the set of article identifiers listed in articles.tsv."""
    return {row[0] for row in iter_rows('articles.tsv', data_root)}
