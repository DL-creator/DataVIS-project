from pathlib import Path
from typing import Set, Tuple
from .io import iter_rows


def load_links_set(data_root: Path | None = None) -> Set[Tuple[str, str]]:
    return {(row[0], row[1]) for row in iter_rows('links.tsv', data_root)}
