"""Load the directed article-link graph."""

from pathlib import Path

from .io import iter_rows


def load_links_set(data_root: Path | None = None) -> set[tuple[str, str]]:
    """Return unique directed link pairs from links.tsv."""
    return {(row[0], row[1]) for row in iter_rows('links.tsv', data_root)}
