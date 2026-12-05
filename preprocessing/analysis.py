"""Reusable calculations for WikiSpeedia exploratory analysis."""

from collections import Counter, defaultdict
from dataclasses import dataclass
from math import log10, log1p
from pathlib import Path
from statistics import correlation, mean, median, quantiles
from typing import Iterable

from . import dataset_io, path_replay
from .link_graph import load_link_pairs
from .distance_matrix import DistanceMatrix

SESSION_FILES = {
    'finished': 'paths_finished.tsv',
    'unfinished': 'paths_unfinished.tsv',
}
MISSING_RATING = 'NULL'


@dataclass(frozen=True)
class SessionMetrics:
    """Descriptive measurements for one navigation session."""

    status: str
    start: str
    end: str
    target: str | None
    rating: str | None
    duration_seconds: int | None
    raw_clicks: int
    back_clicks: int
    effective_length: int
    raw_revisits: int
    effective_revisits: int
    back_at_start: int
    invalid_transitions: int
    starts_with_back_click: bool
    ends_with_back_click: bool
    start_known: bool
    target_known: bool
    visited_articles: tuple[str, ...]


@dataclass(frozen=True)
class SessionDistanceMetrics:
    """Goal-distance and efficiency metrics for one session."""

    status: str
    rating: str | None
    initial_distance: int | None
    current_distance: int | None
    excess_steps: int | None
    progress: int | None
    valid_for_goal_distance: bool
    valid_for_efficiency: bool


@dataclass(frozen=True)
class ArticleLength:
    """Size of a plaintext article in bytes and whitespace-delimited words."""

    bytes: int
    words: int


def _parse_int(value: str) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _count_repeats(values: Iterable[str]) -> int:
    items = list(values)
    return len(items) - len(set(items))


def summarize_sessions(data_root: Path | None = None) -> list[SessionMetrics]:
    """Measure path length, backtracking, revisits, and reconstruction flags."""
    links_set = load_link_pairs(data_root)
    articles = dataset_io.load_articles(data_root)
    sessions: list[SessionMetrics] = []

    for status, filename in SESSION_FILES.items():
        for row in dataset_io.iter_rows(filename, data_root):
            tokens = path_replay.path_tokens(row)
            replay = path_replay.replay_tokens(tokens)
            start = replay.article_tokens[0] if replay.article_tokens else ''
            end = replay.effective_path[-1] if replay.effective_path else ''

            if status == 'finished':
                target = end
                rating = row[4] if len(row) > 4 else None
            else:
                target = row[4] if len(row) > 4 else None
                rating = None

            sessions.append(SessionMetrics(
                status=status,
                start=start,
                end=end,
                target=target,
                rating=rating,
                duration_seconds=_parse_int(row[2]) if len(row) > 2 else None,
                raw_clicks=len(replay.article_tokens),
                back_clicks=replay.back_clicks,
                effective_length=len(replay.effective_path),
                raw_revisits=_count_repeats(replay.article_tokens),
                effective_revisits=_count_repeats(replay.effective_path),
                back_at_start=replay.back_at_start,
                invalid_transitions=sum(
                    transition not in links_set
                    for transition in replay.forward_transitions
                ),
                starts_with_back_click=bool(tokens and tokens[0] == path_replay.BACK_CLICK),
                ends_with_back_click=bool(tokens and tokens[-1] == path_replay.BACK_CLICK),
                start_known=start in articles,
                target_known=target in articles,
                visited_articles=replay.article_tokens,
            ))

    return sessions


def reconstruction_quality(sessions: Iterable[SessionMetrics]) -> dict[str, int]:
    """Count conditions that affect trust in replayed effective paths."""
    items = list(sessions)
    return {
        'sessions_total': len(items),
        'empty_paths': sum(not session.start for session in items),
        'starts_with_back_click': sum(
            session.starts_with_back_click for session in items
        ),
        'ends_with_back_click': sum(
            session.ends_with_back_click for session in items
        ),
        'sessions_with_back_at_start': sum(
            session.back_at_start > 0 for session in items
        ),
        'sessions_with_invalid_transitions': sum(
            session.invalid_transitions > 0 for session in items
        ),
        'sessions_with_unknown_start': sum(
            not session.start_known for session in items
        ),
        'sessions_with_unknown_target': sum(
            session.target is not None and not session.target_known
            for session in items
        ),
    }


def add_distance_metrics(
    sessions: Iterable[SessionMetrics],
    matrix: DistanceMatrix,
) -> list[SessionDistanceMetrics]:
    """Attach directed goal distances and guarded path-efficiency metrics."""
    results: list[SessionDistanceMetrics] = []

    for session in sessions:
        target = session.target
        initial = (
            matrix.distance(session.start, target)
            if session.start_known and target and session.target_known
            else None
        )
        current = (
            matrix.distance(session.end, target)
            if session.status == 'unfinished'
            and target
            and session.target_known
            else None
        )

        valid_efficiency = (
            session.status == 'finished'
            and initial is not None
            and session.invalid_transitions == 0
            and session.back_at_start == 0
            and session.end == target
        )
        excess = (
            (session.effective_length - 1) - initial
            if valid_efficiency else None
        )
        progress = (
            initial - current
            if initial is not None and current is not None else None
        )

        results.append(SessionDistanceMetrics(
            status=session.status,
            rating=session.rating,
            initial_distance=initial,
            current_distance=current,
            excess_steps=excess,
            progress=progress,
            valid_for_goal_distance=initial is not None,
            valid_for_efficiency=valid_efficiency,
        ))

    return results


def describe(values: Iterable[float | None]) -> dict[str, float | int | None]:
    """Return compact descriptive statistics, ignoring missing values."""
    data = sorted(value for value in values if value is not None)
    if not data:
        return {
            'count': 0,
            'mean': None,
            'median': None,
            'p25': None,
            'p75': None,
            'min': None,
            'max': None,
        }

    if len(data) > 1:
        quartiles = quantiles(data, n=4, method='inclusive')
        p25, p75 = quartiles[0], quartiles[2]
    else:
        p25 = p75 = float(data[0])

    return {
        'count': len(data),
        'mean': mean(data),
        'median': median(data),
        'p25': p25,
        'p75': p75,
        'min': data[0],
        'max': data[-1],
    }


def summarize_pairs(
    pairs: Iterable[tuple[str, float | None]],
) -> dict[str, dict[str, float | int | None]]:
    """Group values by a label and describe each group."""
    grouped: dict[str, list[float]] = defaultdict(list)
    for label, value in pairs:
        if value is not None:
            grouped[label].append(value)
    return {label: describe(grouped[label]) for label in sorted(grouped)}


def degree_counts(data_root: Path | None = None) -> tuple[Counter, Counter]:
    """Return incoming and outgoing link counts per article."""
    incoming: Counter = Counter()
    outgoing: Counter = Counter()
    for row in dataset_io.iter_rows('links.tsv', data_root):
        if len(row) > 1:
            outgoing[row[0]] += 1
            incoming[row[1]] += 1
    return incoming, outgoing


def visit_counts(
    sessions: Iterable[SessionMetrics],
    status: str | None = None,
) -> Counter:
    """Count raw article visits across sessions, optionally by status."""
    visits: Counter = Counter()
    for session in sessions:
        if status is not None and session.status != status:
            continue
        visits.update(session.visited_articles)
    return visits


def article_lengths(
    text_root: Path | None = None,
    article_ids: Iterable[str] | None = None,
) -> dict[str, ArticleLength]:
    """Measure plaintext size without modifying or normalizing article files."""
    root = text_root or dataset_io.get_text_root()
    identifiers = article_ids if article_ids is not None else dataset_io.load_articles()
    lengths: dict[str, ArticleLength] = {}

    for article in identifiers:
        path = root / f'{article}.txt'
        if not path.is_file():
            continue
        raw = path.read_bytes()
        lengths[article] = ArticleLength(
            bytes=len(raw),
            words=len(raw.decode('utf-8', errors='replace').split()),
        )

    return lengths


def pearson_correlation(
    pairs: Iterable[tuple[float, float]],
) -> float | None:
    """Return Pearson's r for finite pairs, or None when undefined."""
    data = list(pairs)
    if len(data) < 2:
        return None
    xs, ys = zip(*data)
    if len(set(xs)) < 2 or len(set(ys)) < 2:
        return None
    return correlation(xs, ys)


def length_visit_correlation(
    lengths: dict[str, ArticleLength],
    visits: Counter,
) -> float | None:
    """Correlate log article bytes with log visit counts."""
    pairs = [
        (log10(length.bytes), log1p(visits[article]))
        for article, length in lengths.items()
    ]
    return pearson_correlation(pairs)


def length_by_visit_group(
    lengths: dict[str, ArticleLength],
    visits: Counter,
    top_fraction: float = 0.1,
) -> dict[str, dict[str, float | int | None]]:
    """Compare article sizes for the most-visited articles and the rest."""
    if not lengths:
        return {}

    ordered = sorted(lengths, key=lambda article: visits[article], reverse=True)
    cutoff = max(1, int(len(ordered) * top_fraction))
    top_articles = set(ordered[:cutoff])

    return {
        'most_visited': describe([
            lengths[article].bytes for article in ordered if article in top_articles
        ]),
        'other_articles': describe([
            lengths[article].bytes for article in ordered if article not in top_articles
        ]),
    }
