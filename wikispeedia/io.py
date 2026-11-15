from pathlib import Path
from typing import Iterator, List, Set
import csv


def get_data_root(repo_root: Path | None = None) -> Path:
    if repo_root is None:
        repo_root = Path.cwd()
    return repo_root / 'data' / 'wikispeedia_paths-and-graph'


def get_text_root(repo_root: Path | None = None) -> Path:
    if repo_root is None:
        repo_root = Path.cwd()
    return repo_root / 'data' / 'wikispeedia_articles_plaintext'


def iter_rows(filename: str | Path, data_root: Path | None = None) -> Iterator[List[str]]:
    root = data_root if data_root is not None else get_data_root()
    path = root / filename if not isinstance(filename, Path) else filename
    with path.open(encoding='utf-8', newline='') as f:
        reader = csv.reader(f, delimiter='\t')
        for row in reader:
            if not row or row[0].startswith('#'):
                continue
            yield row


def load_articles(data_root: Path | None = None) -> Set[str]:
    return {row[0] for row in iter_rows('articles.tsv', data_root)}