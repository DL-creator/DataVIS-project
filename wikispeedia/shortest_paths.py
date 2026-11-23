"""Read the fixed-width directed shortest-path distance matrix."""

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType

from .io import iter_data_lines, load_article_order

MATRIX_FILENAME = 'shortest-path-distance-matrix.txt'
UNREACHABLE = '_'
VALID_DISTANCE_CHARACTERS = frozenset('0123456789_')


@dataclass(frozen=True)
class ShortestPathMatrix:
    """Article-ordered matrix with O(1) distance lookup by identifier."""

    articles: tuple[str, ...]
    rows: tuple[str, ...]
    index: Mapping[str, int]

    def distance(self, source: str, target: str) -> int | None:
        """Return the directed shortest-path distance, or None if unavailable."""
        source_index = self.index.get(source)
        target_index = self.index.get(target)
        if source_index is None or target_index is None:
            return None
        value = self.rows[source_index][target_index]
        return None if value == UNREACHABLE else int(value)


def load_shortest_paths(data_root: Path | None = None) -> ShortestPathMatrix:
    """Load and validate the distance matrix against articles.tsv."""
    articles = tuple(load_article_order(data_root))
    rows = tuple(iter_data_lines(MATRIX_FILENAME, data_root))

    if len(rows) != len(articles):
        raise ValueError(
            f'Expected {len(articles)} matrix rows, found {len(rows)}.'
        )
    if any(len(row) != len(articles) for row in rows):
        raise ValueError('A matrix row does not match the article count.')
    if any(not set(row) <= VALID_DISTANCE_CHARACTERS for row in rows):
        raise ValueError('The distance matrix contains unexpected characters.')

    return ShortestPathMatrix(
        articles=articles,
        rows=rows,
        index=MappingProxyType({article: i for i, article in enumerate(articles)}),
    )
