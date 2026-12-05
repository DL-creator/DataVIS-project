"""Load the directed article-link graph."""

from pathlib import Path

from .dataset_io import iter_rows


def load_link_pairs(data_root: Path | None = None) -> set[tuple[str, str]]:
    """Return unique directed link pairs from links.tsv."""
    return {(row[0], row[1]) for row in iter_rows('links.tsv', data_root)}
