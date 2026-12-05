"""Parse recorded navigation paths and replay back-click semantics."""

from collections import Counter
from dataclasses import dataclass
from typing import Any, Dict, Iterable, Iterator, List, Set, Tuple

BACK_CLICK = '<'
PATH_SEPARATOR = ';'
MAX_EXAMPLES = 10

Row = List[str]
TransitionStats = Dict[str, Any]


@dataclass(frozen=True)
class PathReplay:
    """The result of replaying a token sequence with back-click handling."""

    article_tokens: tuple[str, ...]
    effective_path: tuple[str, ...]
    forward_transitions: tuple[tuple[str, str], ...]
    back_clicks: int
    back_at_start: int


def tokenize_path(path: str) -> List[str]:
    """Split a recorded path into article and back-click tokens."""
    return path.split(PATH_SEPARATOR) if path else []


def path_tokens(row: Row) -> List[str]:
    """Return tokens from a path row, tolerating short or malformed rows."""
    return tokenize_path(row[3]) if len(row) > 3 else []


def replay_tokens(tokens: Iterable[str]) -> PathReplay:
    """Apply back clicks as stack pops and collect forward transitions."""
    article_tokens: List[str] = []
    history: List[str] = []
    transitions: List[tuple[str, str]] = []
    back_clicks = 0
    back_at_start = 0

    for token in tokens:
        if token == BACK_CLICK:
            back_clicks += 1
            if len(history) > 1:
                history.pop()
            else:
                back_at_start += 1
            continue

        if history:
            transitions.append((history[-1], token))
        history.append(token)
        article_tokens.append(token)

    return PathReplay(
        article_tokens=tuple(article_tokens),
        effective_path=tuple(history),
        forward_transitions=tuple(transitions),
        back_clicks=back_clicks,
        back_at_start=back_at_start,
    )


def replay_path(path: str) -> PathReplay:
    """Replay a raw path string."""
    return replay_tokens(tokenize_path(path))


def replay_row(row: Row) -> PathReplay:
    """Replay the path field of a path row."""
    return replay_tokens(path_tokens(row))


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
        replay = replay_tokens(path_tokens(row))

        if replay.back_clicks:
            stats['back_clicks'] += replay.back_clicks
        if replay.back_at_start:
            stats['back_at_start'] += replay.back_at_start

        for source, target in replay.forward_transitions:
            stats['forward_transitions'] += 1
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
