"""Dataset-level integrity checks that preserve raw rows."""

from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterator

from .link_graph import load_link_pairs
from .dataset_io import iter_rows, load_articles, get_text_root
from .path_replay import (
    BACK_CLICK,
    TransitionStats,
    combine_transition_stats,
    compute_transition_stats,
    path_tokens,
)

FILE_SCHEMAS: Dict[str, int] = {
    'articles.tsv': 1,
    'categories.tsv': 2,
    'links.tsv': 2,
    'paths_finished.tsv': 5,
    'paths_unfinished.tsv': 6,
}

PATH_FILES = ('paths_finished.tsv', 'paths_unfinished.tsv')
NULL_VALUE = 'NULL'


def check_record_counts(data_root: Path | None = None) -> Dict[str, Dict[str, Any]]:
    """Count records and unexpected field counts for each tabular file."""
    results = {}
    for filename, expected in FILE_SCHEMAS.items():
        count = 0
        invalid = 0
        examples = []
        for row in iter_rows(filename, data_root):
            count += 1
            if len(row) != expected:
                invalid += 1
            if len(examples) < 2:
                examples.append(row)
        results[filename] = {
            'records': count,
            'unexpected_column_counts': invalid,
            'examples': examples,
            'expected_columns': expected,
        }
    return results


def check_articles_text(
    data_root: Path | None = None,
    repo_root: Path | None = None,
) -> Dict[str, Any]:
    """Report articles without a matching plaintext file."""
    articles = load_articles(data_root)
    text_root = get_text_root(repo_root)
    missing = sorted(
        article
        for article in articles
        if not (text_root / f'{article}.txt').is_file()
    )
    return {
        'article_count': len(articles),
        'missing_text_count': len(missing),
        'missing_text_examples': missing[:10],
    }


def check_referential_integrity(data_root: Path | None = None) -> Dict[str, Any]:
    """Check links, categories, and path files against the article universe."""
    article_rows = [row[0] for row in iter_rows('articles.tsv', data_root)]
    articles = set(article_rows)
    links = list(iter_rows('links.tsv', data_root))
    categories = list(iter_rows('categories.tsv', data_root))
    finished = list(iter_rows('paths_finished.tsv', data_root))
    unfinished = list(iter_rows('paths_unfinished.tsv', data_root))
    links_set = {(row[0], row[1]) for row in links}
    return {
        'duplicate_articles': len(article_rows) - len(articles),
        'articles': len(articles),
        'links_total': len(links),
        'links_unique': len(links_set),
        'duplicate_links': len(links) - len(links_set),
        'links_with_unknown_source': sum(row[0] not in articles for row in links),
        'links_with_unknown_target': sum(row[1] not in articles for row in links),
        'categories_total': len(categories),
        'categories_with_unknown_articles': sum(
            row[0] not in articles for row in categories
        ),
        'finished_total': len(finished),
        'unfinished_total': len(unfinished),
    }


def missing_values_summary(data_root: Path | None = None) -> Dict[str, Any]:
    """Count empty and 'NULL' fields per column without altering records."""
    summary: Dict[str, Any] = {}
    for filename in FILE_SCHEMAS:
        rows = list(iter_rows(filename, data_root))
        width = max((len(row) for row in rows), default=0)
        missing = []
        for column in range(width):
            blanks = sum(
                1
                for row in rows
                if column >= len(row) or row[column] in ('', NULL_VALUE)
            )
            if blanks:
                missing.append({'column': column, 'missing': blanks})
        summary[filename] = {
            'records': len(rows),
            'columns': width,
            'missing_by_column': missing,
        }
    return summary


def _unfinished_targets(data_root: Path | None = None) -> Iterator[str]:
    for row in iter_rows('paths_unfinished.tsv', data_root):
        if len(row) > 4:
            yield row[4]


def rating_distribution(data_root: Path | None = None) -> Counter:
    """Return counts for every finished-path rating, including NULL."""
    ratings: Counter = Counter()
    for row in iter_rows('paths_finished.tsv', data_root):
        if len(row) > 4:
            ratings[row[4]] += 1
    return ratings


def check_paths(data_root: Path | None = None) -> Dict[str, Any]:
    """Summarize ratings, back clicks, unknown references, and quitting types."""
    articles = load_articles(data_root)
    finished = list(iter_rows('paths_finished.tsv', data_root))
    unfinished = list(iter_rows('paths_unfinished.tsv', data_root))
    all_paths = finished + unfinished

    missing_ratings = sum(
        row[4] == NULL_VALUE for row in finished if len(row) > 4
    )
    back_click_sessions = 0
    unknown_visited = 0

    for row in all_paths:
        tokens = path_tokens(row)
        if BACK_CLICK in tokens:
            back_click_sessions += 1
        unknown_visited += sum(
            token != BACK_CLICK and token not in articles for token in tokens
        )

    target_counts = Counter(_unfinished_targets(data_root))
    unknown_targets = sum(
        count for target, count in target_counts.items() if target not in articles
    )
    quitting_types = Counter(
        row[5] for row in unfinished if len(row) > 5
    )

    return {
        'finished_total': len(finished),
        'finished_without_ratings': missing_ratings,
        'finished_with_ratings': len(finished) - missing_ratings,
        'sessions_with_back_clicks': back_click_sessions,
        'unknown_visited_references': unknown_visited,
        'unknown_unfinished_targets': unknown_targets,
        'unfinished_quitting_types': dict(quitting_types),
    }


def check_unknown_unfinished_targets(
    data_root: Path | None = None,
) -> Dict[str, int]:
    """Count occurrences of unfinished targets absent from the article set."""
    articles = load_articles(data_root)
    unknown = Counter(
        target
        for target in _unfinished_targets(data_root)
        if target not in articles
    )
    return dict(unknown)


def check_transitions(data_root: Path | None = None) -> TransitionStats:
    """Validate all recorded path transitions against the directed link graph."""
    links_set = load_link_pairs(data_root)
    results = [
        compute_transition_stats(
            iter_rows(filename, data_root),
            links_set,
            filename_key=filename,
        )
        for filename in PATH_FILES
    ]
    return combine_transition_stats(results)
