from pathlib import Path
from typing import Dict, Any
from collections import Counter
from .io import iter_rows, load_articles, get_text_root


FILE_SCHEMAS: Dict[str, int] = {
    'articles.tsv': 1,
    'categories.tsv': 2,
    'links.tsv': 2,
    'paths_finished.tsv': 5,
    'paths_unfinished.tsv': 6,
}


def check_record_counts(data_root: Path | None = None) -> Dict[str, Dict[str, Any]]:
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


def check_articles_text(data_root: Path | None = None, repo_root: Path | None = None) -> Dict[str, Any]:
    articles = load_articles(data_root)
    text_root = get_text_root(repo_root)
    missing = []
    for a in articles:
        if not (text_root / f'{a}.txt').is_file():
            missing.append(a)
    return {
        'article_count': len(articles),
        'missing_text_count': len(missing),
        'missing_text_examples': missing[:10],
    }


def check_referential_integrity(data_root: Path | None = None) -> Dict[str, Any]:
    article_rows = [row[0] for row in iter_rows('articles.tsv', data_root)]
    articles = set(article_rows)
    links = list(iter_rows('links.tsv', data_root))
    categories = list(iter_rows('categories.tsv', data_root))
    finished = list(iter_rows('paths_finished.tsv', data_root))
    unfinished = list(iter_rows('paths_unfinished.tsv', data_root))
    links_set = set((r[0], r[1]) for r in links)
    return {
        'duplicate_articles': len(article_rows) - len(articles),
        'articles': len(articles),
        'links_total': len(links),
        'links_unique': len(links_set),
        'duplicate_links': len(links) - len(links_set),
        'links_with_unknown_source': sum(r[0] not in articles for r in links),
        'links_with_unknown_target': sum(r[1] not in articles for r in links),
        'categories_total': len(categories),
        'categories_with_unknown_articles': sum(r[0] not in articles for r in categories),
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
            blanks = sum(1 for row in rows if column >= len(row) or row[column] in ('', 'NULL'))
            if blanks:
                missing.append({'column': column, 'missing': blanks})
        summary[filename] = {
            'records': len(rows),
            'columns': width,
            'missing_by_column': missing,
        }
    return summary


def check_paths(data_root: Path | None = None) -> Dict[str, Any]:
    articles = load_articles(data_root)
    finished = list(iter_rows('paths_finished.tsv', data_root))
    unfinished = list(iter_rows('paths_unfinished.tsv', data_root))
    all_paths = finished + unfinished
    missing_ratings = sum(r[4] == 'NULL' for r in finished)
    back_click_sessions = 0
    unknown_visited = 0
    for row in all_paths:
        tokens = row[3].split(';') if len(row) > 3 else []
        if '<' in tokens:
            back_click_sessions += 1
        for a in tokens:
            if a != '<' and a not in articles:
                unknown_visited += 1
    unknown_unfinished_targets = sum(r[4] not in articles for r in unfinished if len(r) > 4)
    types = Counter(r[5] for r in unfinished if len(r) > 5)
    return {
        'finished_total': len(finished),
        'finished_without_ratings': missing_ratings,
        'finished_with_ratings': len(finished) - missing_ratings,
        'sessions_with_back_clicks': back_click_sessions,
        'unknown_visited_references': unknown_visited,
        'unknown_unfinished_targets': unknown_unfinished_targets,
        'unfinished_quitting_types': dict(types),
    }


def check_unknown_unfinished_targets(data_root: Path | None = None) -> Dict[str, int]:
    articles = load_articles(data_root)
    unknown = Counter(r[4] for r in iter_rows('paths_unfinished.tsv', data_root) if len(r) > 4 and r[4] not in articles)
    return dict(unknown)