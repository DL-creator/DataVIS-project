"""Build app-ready data from the existing WikiSpeedia analysis modules."""

from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

from . import analysis, dataset_io, path_replay
from .distance_matrix import DistanceMatrix, load_distance_matrix
from .bfs_routes import bfs_parents, build_adjacency

RATING_CATEGORIES = ('1', '2', '3', '4', '5', analysis.MISSING_RATING)
ACTION_CODES = {'forward': 'f', 'revisit': 'r', 'back': 'b'}
TRANSITION_KINDS = {'f': 'forward', 'r': 'revisit', 'b': 'back'}
BACK_ID = -1
SUPPORT_LIMIT = 25
BRANCH_LIMIT = 15


def _raw_rows_with_source(data_root: Path | None) -> list[tuple[str, int, list[str]]]:
    rows: list[tuple[str, int, list[str]]] = []
    for status, filename in analysis.SESSION_FILES.items():
        for row_index, row in enumerate(dataset_io.iter_rows(filename, data_root)):
            rows.append((status, row_index, row))
    return rows


def _stable_source_id(status: str, row_index: int) -> str:
    return f'{status}:{row_index}'


def _article_dictionary(
    sessions: list[analysis.SessionMetrics],
    raw_rows: list[tuple[str, int, list[str]]],
) -> list[str]:
    names = {session.start for session in sessions}
    names.update(session.target for session in sessions if session.target)
    for _status, _row_index, row in raw_rows:
        names.update(
            token for token in path_replay.path_tokens(row) if token != path_replay.BACK_CLICK
        )
    return sorted(names)


def _parse_ids(value: str) -> list[int]:
    return [int(part) for part in value.split(path_replay.PATH_SEPARATOR) if part]


def _share(count: int, total: int) -> float:
    return round(count / total, 4) if total else 0.0


def _step_metrics(
    tokens: list[str],
    target: str,
    matrix: DistanceMatrix,
    article_ids: dict[str, int],
) -> dict[str, Any]:
    history: list[str] = []
    raw_articles: list[str] = []
    raw_distances: list[int | None] = []
    action_kinds: list[str] = []

    for token in tokens:
        if token == path_replay.BACK_CLICK:
            if len(history) > 1:
                history.pop()
            kind = 'back'
        else:
            kind = 'revisit' if token in history else 'forward'
            history.append(token)

        current = history[-1] if history else None
        raw_articles.append(current or '')
        raw_distances.append(matrix.distance(current, target) if current else None)
        action_kinds.append(ACTION_CODES[kind])

    effective_path = tuple(history)
    path_revisits: list[str] = []
    seen: set[str] = set()
    for article in effective_path:
        path_revisits.append('1' if article in seen else '0')
        seen.add(article)

    return {
        'rawPath': path_replay.PATH_SEPARATOR.join(
            str(BACK_ID if token == path_replay.BACK_CLICK else article_ids[token])
            for token in tokens
        ),
        'effectivePath': path_replay.PATH_SEPARATOR.join(
            str(article_ids[article]) for article in effective_path
        ),
        'rawStepArticles': path_replay.PATH_SEPARATOR.join(
            str(BACK_ID if not article else article_ids[article])
            for article in raw_articles
        ),
        'rawStepDistances': raw_distances,
        'rawActionKinds': ''.join(action_kinds),
        'pathDistances': [
            matrix.distance(article, target) for article in effective_path
        ],
        'effectiveRevisitFlags': ''.join(path_revisits),
        'backClickPositions': [
            index for index, token in enumerate(tokens) if token == path_replay.BACK_CLICK
        ],
    }


def _route_details(
    row: list[str],
    session: analysis.SessionMetrics,
    target: str,
    matrix: DistanceMatrix,
    article_ids: dict[str, int],
) -> dict[str, Any]:
    tokens = path_replay.path_tokens(row)
    replay = path_replay.replay_tokens(tokens)
    visit_counts = Counter(replay.effective_path)
    revisited = sorted(
        article for article, count in visit_counts.items() if count > 1
    )

    return {
        **_step_metrics(tokens, target, matrix, article_ids),
        'rawLength': len(tokens),
        'effectiveLength': session.effective_length,
        'backClicks': replay.back_clicks,
        'rawRevisits': session.raw_revisits,
        'effectiveRevisits': session.effective_revisits,
        'revisitedArticles': path_replay.PATH_SEPARATOR.join(
            str(article_ids[article]) for article in revisited
        ),
        'endsWithBackClick': session.ends_with_back_click,
    }


def _excess_undefined_reason(
    session: analysis.SessionMetrics,
    distance: analysis.SessionDistanceMetrics,
) -> str | None:
    if distance.excess_steps is not None:
        return None
    if session.status == 'unfinished':
        return 'unfinished session'
    if distance.initial_distance is None:
        return 'no directed distance to a known target'
    if session.invalid_transitions:
        return 'invalid transitions in replay'
    if session.back_at_start:
        return 'back click at start'
    if session.end != session.target:
        return 'replay does not end at target'
    return 'metric unavailable'


def _quality_counts(
    sessions: list[analysis.SessionMetrics],
    distances: list[analysis.SessionDistanceMetrics],
    valid_count: int,
) -> dict[str, int]:
    replay_quality = analysis.reconstruction_quality(sessions)
    finished = sum(session.status == 'finished' for session in sessions)
    unfinished = sum(session.status == 'unfinished' for session in sessions)

    return {
        'sessionsTotal': len(sessions),
        'finishedSessions': finished,
        'unfinishedSessions': unfinished,
        'validFinishedSessions': valid_count,
        'finishedExcludedFromDetourView': finished - valid_count,
        'invalidTransitionSessions': replay_quality['sessions_with_invalid_transitions'],
        'unknownTargetSessions': replay_quality['sessions_with_unknown_target'],
        'trailingBackClickSessions': replay_quality['ends_with_back_click'],
        'distanceExcludedSessions': sum(
            not distance.valid_for_goal_distance for distance in distances
        ),
        'nullRatingFinishedSessions': sum(
            session.status == 'finished'
            and session.rating == analysis.MISSING_RATING
            for session in sessions
        ),
    }


def _pair_counts(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    for record in records:
        if record['pairable']:
            grouped[(record['start'], record['target'])].append(record)

    counts: list[dict[str, Any]] = []
    for (start, target), group in sorted(grouped.items()):
        finished = sum(record['status'] == 'finished' for record in group)
        counts.append({
            'key': f'{start}-{target}',
            'start': start,
            'target': target,
            'totalCount': len(group),
            'finishedCount': finished,
            'unfinishedCount': len(group) - finished,
            'initialDistance': next(
                (
                    record['initialDistance'] for record in group
                    if record['initialDistance'] is not None
                ),
                None,
            ),
        })
    return counts


def _pair_summaries(records: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    for record in records:
        if record['pairable']:
            grouped[(record['start'], record['target'])].append(record)

    summaries: list[dict[str, Any]] = []
    for (start, target), group in sorted(grouped.items()):
        total = len(group)
        finished = sum(record['status'] == 'finished' for record in group)
        initial_distance = next(
            (record['initialDistance'] for record in group if record['initialDistance'] is not None),
            None,
        )
        article_counts: Counter[int] = Counter()
        transition_counts: Counter[tuple[int, int, str]] = Counter()
        branch_counts: dict[int, Counter[tuple[int, str]]] = defaultdict(Counter)
        branch_session_counts: Counter[int] = Counter()
        revisit_counts: Counter[int] = Counter()
        max_revisits: dict[int, int] = {}

        for record in group:
            effective = _parse_ids(record['effectivePath'])
            article_counts.update(set(effective))

            raw_tokens = _parse_ids(record['rawPath'])
            raw_articles = _parse_ids(record['rawStepArticles'])
            session_transitions: set[tuple[int, int, str]] = set()
            for index in range(len(raw_tokens)):
                kind = TRANSITION_KINDS[record['rawActionKinds'][index]]
                to_id = raw_articles[index]
                from_id = record['start'] if index == 0 else raw_articles[index - 1]
                if to_id == BACK_ID or from_id == BACK_ID:
                    continue
                session_transitions.add((from_id, to_id, kind))
            transition_counts.update(session_transitions)

            effective_flags = record['effectiveRevisitFlags']
            branch_articles: set[int] = set()
            session_effective_transitions: set[tuple[int, tuple[int, str]]] = set()
            for index in range(1, len(effective)):
                from_id = effective[index - 1]
                to_id = effective[index]
                kind = 'revisit' if effective_flags[index] == '1' else 'forward'
                session_effective_transitions.add((from_id, (to_id, kind)))
                branch_articles.add(from_id)
            for from_id, outcome in session_effective_transitions:
                branch_counts[from_id][outcome] += 1
            branch_session_counts.update(branch_articles)

            revisited = _parse_ids(record['revisitedArticles'])
            revisit_counts.update(revisited)
            occurrences = Counter(effective)
            for article_id in revisited:
                max_revisits[article_id] = max(
                    max_revisits.get(article_id, 0), occurrences[article_id]
                )

        common_articles = sorted(
            (
                {
                    'articleId': article_id,
                    'sessionCount': count,
                    'share': _share(count, total),
                }
                for article_id, count in article_counts.items()
            ),
            key=lambda item: (-item['sessionCount'], item['articleId']),
        )
        transitions = sorted(
            (
                {
                    'fromId': from_id,
                    'toId': to_id,
                    'kind': kind,
                    'sessionCount': count,
                    'share': _share(count, total),
                }
                for (from_id, to_id, kind), count in transition_counts.items()
            ),
            key=lambda item: (-item['sessionCount'], item['fromId'], item['toId'], item['kind']),
        )
        branches = sorted(
            (
                {
                    'articleId': article_id,
                    'sessionCount': branch_session_counts[article_id],
                    'share': _share(branch_session_counts[article_id], total),
                    'outgoing': sorted(
                        (
                            {
                                'toId': to_id,
                                'kind': kind,
                                'sessionCount': count,
                                'share': _share(count, total),
                            }
                            for (to_id, kind), count in outgoing.items()
                        ),
                        key=lambda item: (-item['sessionCount'], item['toId'], item['kind']),
                    )[:SUPPORT_LIMIT],
                }
                for article_id, outgoing in branch_counts.items()
                if len(outgoing) > 1
            ),
            key=lambda item: (-item['sessionCount'], item['articleId']),
        )
        repeated = sorted(
            (
                {
                    'articleId': article_id,
                    'sessionCount': count,
                    'share': _share(count, total),
                    'maxOccurrences': max_revisits[article_id],
                }
                for article_id, count in revisit_counts.items()
            ),
            key=lambda item: (-item['sessionCount'], item['articleId']),
        )

        summaries.append({
            'key': f'{start}-{target}',
            'start': start,
            'target': target,
            'totalCount': total,
            'finishedCount': finished,
            'unfinishedCount': total - finished,
            'initialDistance': initial_distance,
            'uniqueSequenceCount': len({record['rawPath'] for record in group}),
            'commonArticles': common_articles[:SUPPORT_LIMIT],
            'commonTransitions': transitions[:SUPPORT_LIMIT],
            'branchPoints': branches[:BRANCH_LIMIT],
            'repeatedVisits': repeated,
            'omittedArticleCount': max(0, len(common_articles) - SUPPORT_LIMIT),
            'omittedTransitionCount': max(0, len(transitions) - SUPPORT_LIMIT),
            'omittedBranchCount': max(0, len(branches) - BRANCH_LIMIT),
        })

    return summaries


def _article_out_degrees(
    articles: list[str],
    data_root: Path | None,
) -> list[int | None]:
    """Return distinct outgoing link counts aligned with the article dictionary."""
    adjacency = build_adjacency(data_root=data_root)
    known = dataset_io.load_articles(data_root)
    return [
        len(adjacency.get(article, ())) if article in known else None
        for article in articles
    ]


def _article_out_links(
    articles: list[str],
    data_root: Path | None,
) -> list[list[str] | None]:
    """Return original directed hyperlink destinations aligned with articles."""
    adjacency = build_adjacency(data_root=data_root)
    known = dataset_io.load_articles(data_root)
    return [
        list(adjacency.get(article, ())) if article in known else None
        for article in articles
    ]


def _article_categories(
    articles: list[str],
    data_root: Path | None,
) -> list[list[str] | None]:
    """Return the dataset's hierarchical categories aligned with articles."""
    known = dataset_io.load_articles(data_root)
    categories: dict[str, set[str]] = defaultdict(set)
    for row in dataset_io.iter_rows('categories.tsv', data_root):
        if len(row) >= 2:
            categories[row[0]].add(row[1])
    return [
        sorted(categories.get(article, set())) if article in known else None
        for article in articles
    ]


def _article_text_word_counts(
    articles: list[str],
    data_root: Path | None,
) -> list[int | None]:
    """Count whitespace-separated tokens in the bundled plaintext snapshot."""
    text_root = (
        dataset_io.get_text_root()
        if data_root is None
        else data_root.parent / dataset_io.TEXT_DIR.name
    )
    counts: list[int | None] = []
    for article in articles:
        path = text_root / f'{article}.txt'
        if not path.is_file():
            counts.append(None)
            continue
        tokens = path.read_text(encoding='utf-8').split()
        counts.append(sum(token != '#copyright' for token in tokens))
    return counts


def _route_from_parents(
    target: str,
    parents: dict[str, str | None],
) -> tuple[str, ...] | None:
    if target not in parents:
        return None
    route: list[str] = []
    current: str | None = target
    while current is not None:
        route.append(current)
        current = parents[current]
    route.reverse()
    return tuple(route)


def _shortest_routes(
    summaries: list[dict[str, Any]],
    articles: list[str],
    article_ids: dict[str, int],
    matrix: DistanceMatrix,
    data_root: Path | None,
) -> list[dict[str, Any]]:
    adjacency = build_adjacency(data_root=data_root)
    parent_cache: dict[str, dict[str, str | None]] = {}
    routes: list[dict[str, Any]] = []

    for summary in summaries:
        start_name = articles[summary['start']]
        target_name = articles[summary['target']]
        distance = matrix.distance(start_name, target_name)

        if start_name not in parent_cache:
            parent_cache[start_name] = bfs_parents(start_name, adjacency)
        route_names = _route_from_parents(target_name, parent_cache[start_name])

        if distance is None:
            if route_names is not None:
                raise ValueError(
                    f'BFS found a route for {start_name} -> {target_name} with no matrix distance.'
                )
            verification = 'unreachable'
            article_route: list[int] = []
        else:
            if route_names is None or len(route_names) - 1 != distance:
                raise ValueError(
                    f'BFS route length does not match matrix for {start_name} -> {target_name}.'
                )
            verification = 'verified'
            article_route = [article_ids[name] for name in route_names]

        routes.append({
            'key': summary['key'],
            'start': summary['start'],
            'target': summary['target'],
            'distance': distance,
            'articleIds': article_route,
            'verification': verification,
            'uniqueness': None,
        })

    return routes


def build_app_data(
    data_root: Path | None = None,
    *,
    min_summary_support: int = 5,
) -> dict[str, Any]:
    """Export session records, pair summaries, routes, and legacy detour aggregates."""
    if min_summary_support < 1:
        raise ValueError('min_summary_support must be at least 1.')
    sessions = analysis.summarize_sessions(data_root)
    matrix = load_distance_matrix(data_root)
    distances = analysis.add_distance_metrics(sessions, matrix)
    raw_rows = _raw_rows_with_source(data_root)

    if len(raw_rows) != len(sessions):
        raise ValueError('Raw row count does not match summarized session count.')

    articles = _article_dictionary(sessions, raw_rows)
    article_ids = {name: index for index, name in enumerate(articles)}

    all_sessions: list[dict[str, Any]] = []
    records: list[dict[str, Any]] = []
    for session, distance, (status, row_index, row) in zip(sessions, distances, raw_rows):
        source_id = _stable_source_id(status, row_index)
        route_details = _route_details(row, session, session.target or '', matrix, article_ids)
        target_id = article_ids[session.target] if session.target is not None else None
        pairable = bool(
            session.start_known and target_id is not None and session.target_known
        )
        records.append({
            'id': source_id,
            'status': session.status,
            'start': article_ids[session.start],
            'target': target_id,
            'targetKnown': session.target_known,
            'pairable': pairable,
            'rating': session.rating if session.rating is not None else None,
            'durationSeconds': session.duration_seconds,
            'initialDistance': (
                int(distance.initial_distance)
                if distance.initial_distance is not None else None
            ),
            'currentDistance': (
                int(distance.current_distance)
                if distance.current_distance is not None else None
            ),
            'excessSteps': (
                int(distance.excess_steps) if distance.excess_steps is not None else None
            ),
            'excessUndefinedReason': _excess_undefined_reason(session, distance),
            'progress': int(distance.progress) if distance.progress is not None else None,
            'invalidTransitions': session.invalid_transitions,
            'trailingBackClick': session.ends_with_back_click,
            **route_details,
        })

        if not distance.valid_for_efficiency or session.target is None:
            continue

        session_id = len(all_sessions)
        all_sessions.append({
            'id': session_id,
            'sourceId': source_id,
            'status': session.status,
            'start': article_ids[session.start],
            'target': article_ids[session.target],
            'rating': session.rating or analysis.MISSING_RATING,
            'durationSeconds': session.duration_seconds,
            'initialDistance': int(distance.initial_distance),
            'excessSteps': int(distance.excess_steps),
            **route_details,
        })

    grouped: dict[tuple[int, int, str], list[int]] = defaultdict(list)
    for session in all_sessions:
        key = (session['initialDistance'], session['excessSteps'], session['rating'])
        grouped[key].append(session['id'])

    cells = [
        {
            'initialDistance': initial_distance,
            'excessSteps': excess_steps,
            'rating': rating,
            'count': len(session_ids),
            'sessionIds': session_ids,
        }
        for (initial_distance, excess_steps, rating), session_ids in sorted(grouped.items())
    ]

    initial_distances = sorted({session['initialDistance'] for session in all_sessions})
    excess_values = [session['excessSteps'] for session in all_sessions]
    pair_counts = _pair_counts(records)
    eligible_keys = {
        count['key'] for count in pair_counts
        if count['totalCount'] >= min_summary_support
    }
    detailed_records = [
        record for record in records
        if record['pairable']
        and f'{record["start"]}-{record["target"]}' in eligible_keys
    ]
    pair_summaries = _pair_summaries(detailed_records)
    shortest_routes = _shortest_routes(
        pair_summaries, articles, article_ids, matrix, data_root
    )
    article_out_degrees = _article_out_degrees(articles, data_root)
    article_out_links = _article_out_links(articles, data_root)
    article_categories = _article_categories(articles, data_root)
    article_text_word_counts = _article_text_word_counts(articles, data_root)

    return {
        'schemaVersion': 4,
        'ratings': list(RATING_CATEGORIES),
        'quality': _quality_counts(sessions, distances, len(all_sessions)),
        'articles': articles,
        'articleOutDegree': article_out_degrees,
        'articleOutLinks': article_out_links,
        'articleCategories': article_categories,
        'articleTextWordCount': article_text_word_counts,
        'axes': {
            'initialDistances': initial_distances,
            'excessMin': min(excess_values, default=0),
            'excessMax': max(excess_values, default=0),
        },
        'metricDefinitions': {
            'initialDistance': (
                'Directed shortest-path distance from the recorded start to the '
                'recorded target. This is a lower bound, not a reconstructed route.'
            ),
            'excessSteps': (
                'Replayed articles minus one, minus initial distance. Defined only '
                'for finished sessions with a reachable target and a valid replay.'
            ),
            'currentDistance': (
                'Directed shortest distance from the final effective article to the '
                'explicit target. Defined only for unfinished sessions with a known '
                'reachable target.'
            ),
            'progress': (
                'Initial distance minus current distance. Defined only when both '
                'distances are available.'
            ),
            'excessUndefinedReason': (
                'Human-readable reason why excessSteps is unavailable for a record.'
            ),
            'rawPath': (
                'Recorded actions as article IDs in order, with -1 for a back click. '
                'Resolve IDs through the articles array.'
            ),
            'effectivePath': (
                'Article IDs reconstructed by applying back clicks to the recorded actions.'
            ),
            'stepDistance': (
                'Shortest directed distance from the current article to the recorded '
                'target after each recorded action or effective-path step.'
            ),
            'actionKinds': (
                'Aligned with raw actions: f = forward article click, r = article '
                'already in the replay stack, b = back click.'
            ),
            'supportShare': (
                'Fraction of pairable sessions for the selected task containing a '
                'reported article, transition, or branch outcome. Observed share only.'
            ),
            'shortestRoute': (
                'One BFS route on links.tsv with length verified against the distance '
                'matrix. It is a reference, not necessarily observed or unique.'
            ),
            'articleOutDegree': (
                'Distinct outgoing hyperlinks for each article in the original '
                'WikiSpeedia link graph. Null means the article identifier is not '
                'present in articles.tsv; zero is a valid article with no outgoing links.'
            ),
            'articleOutLinks': (
                'Distinct directed hyperlink destinations from links.tsv, expressed '
                'as their URL-encoded article identifiers. Null means the source is '
                'not present in articles.tsv; an empty list means no outgoing links.'
            ),
            'articleCategories': (
                'Hierarchical categories from categories.tsv. An empty list means the '
                'dataset lists no category; null means the identifier is not in articles.tsv.'
            ),
            'articleTextWordCount': (
                'Whitespace-delimited tokens in the corresponding bundled plaintext '
                'article file, excluding the #copyright marker. This rough snapshot '
                'text-volume measure includes headings and extraction artifacts; null '
                'means no corresponding text file is available.'
            ),
        },
        'cells': cells,
        'sessions': all_sessions,
        'exploreConfig': {'minSummarySupport': min_summary_support},
        'pairCounts': pair_counts,
        'records': detailed_records,
        'pairSummaries': pair_summaries,
        'shortestRoutes': shortest_routes,
    }
