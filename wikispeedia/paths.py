"""Parse recorded navigation paths and validate forward transitions."""

from collections import Counter
from typing import Any, Dict, Iterable, Iterator, List, Set, Tuple

BACK_CLICK = '<'
PATH_SEPARATOR = ';'
MAX_EXAMPLES = 10

Row = List[str]
TransitionStats = Dict[str, Any]


def tokenize_path(path: str) -> List[str]:
    """Split a recorded path into article and back-click tokens."""
    return path.split(PATH_SEPARATOR) if path else []


def path_tokens(row: Row) -> List[str]:
    """Return tokens from a path row, tolerating short or malformed rows."""
    return tokenize_path(row[3]) if len(row) > 3 else []


def compute_transition_stats(
    rows: Iterator[Row],
    links_set: Set[Tuple[str, str]],
    filename_key: str | None = None,
) -> TransitionStats:
    """Validate forward moves while replaying back clicks as a history stack."""
    stats = Counter()
    invalid_pairs = Counter()
    examples = []

    for row in rows:
        history: List[str] = []

        for token in path_tokens(row):
            if token == BACK_CLICK:
                stats['back_clicks'] += 1
                if len(history) > 1:
                    history.pop()
                else:
                    stats['back_at_start'] += 1
                continue

            if history:
                stats['forward_transitions'] += 1
                source, target = history[-1], token
                if (source, target) not in links_set:
                    stats['invalid_forward_transitions'] += 1
                    invalid_pairs[(source, target)] += 1
                    if len(examples) < MAX_EXAMPLES:
                        examples.append({
                            'file': filename_key,
                            'source': source,
                            'target': target,
                            'path': row[3],
                        })

            history.append(token)

    return {
        'stats': dict(stats),
        'invalid_pairs': dict(invalid_pairs),
        'invalid_pairs_counter': invalid_pairs,
        'examples': examples,
    }


def combine_transition_stats(
    results: Iterable[TransitionStats],
) -> TransitionStats:
    """Merge transition reports from multiple path files."""
    stats = Counter()
    invalid_pairs = Counter()
    examples = []

    for result in results:
        stats.update(result['stats'])
        invalid_pairs.update(result['invalid_pairs_counter'])
        examples.extend(result['examples'])

    return {
        'stats': dict(stats),
        'invalid_pairs': dict(invalid_pairs),
        'invalid_pairs_counter': invalid_pairs,
        'examples': examples[:MAX_EXAMPLES],
    }
