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


def _progress_link_share(
    article: str,
    target: str,
    matrix: DistanceMatrix,
    adjacency: dict[str, tuple[str, ...]],
) -> float | None:
    """Share of an article's outgoing links that reduce remaining target distance.

    Unreachable neighbours count in the denominator because they are available
    links, but they never count as progress-making. The share is undefined when
    the article's own remaining distance is unknown or it has no outgoing links.
    """
    if not article or not target:
        return None
    remaining = matrix.distance(article, target)
    neighbours = adjacency.get(article)
    if remaining is None or not neighbours:
        return None
    progress = 0
    for neighbour in neighbours:
        neighbour_distance = matrix.distance(neighbour, target)
        if neighbour_distance is not None and neighbour_distance < remaining:
            progress += 1
    return round(progress / len(neighbours), 6)


def _step_metrics(
    tokens: list[str],
    target: str,
    matrix: DistanceMatrix,
    article_ids: dict[str, int],
    adjacency: dict[str, tuple[str, ...]],
) -> dict[str, Any]:
    history: list[str] = []
    raw_articles: list[str] = []
    raw_distances: list[int | None] = []
    action_kinds: list[str] = []
    opportunity_shares: list[float | None] = []

    for token in tokens:
        before = history[-1] if history else None
        if token == path_replay.BACK_CLICK:
            if len(history) > 1:
                history.pop()
            kind = 'back'
            opportunity = None
        else:
            kind = 'revisit' if token in history else 'forward'
            opportunity = (
                _progress_link_share(before, target, matrix, adjacency)
                if before is not None else None
            )
            history.append(token)

        current = history[-1] if history else None
        raw_articles.append(current or '')
        raw_distances.append(matrix.distance(current, target) if current else None)
        action_kinds.append(ACTION_CODES[kind])
        opportunity_shares.append(opportunity)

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
        'stepOpportunityShares': opportunity_shares,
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
    adjacency: dict[str, tuple[str, ...]],
) -> dict[str, Any]:
    tokens = path_replay.path_tokens(row)
    replay = path_replay.replay_tokens(tokens)
    visit_counts = Counter(replay.effective_path)
    revisited = sorted(
        article for article, count in visit_counts.items() if count > 1
    )

    return {
        **_step_metrics(tokens, target, matrix, article_ids, adjacency),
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


def _article_in_degrees(
    articles: list[str],
    data_root: Path | None,
) -> list[int | None]:
    """Return distinct incoming link counts aligned with the article dictionary."""
    adjacency = build_adjacency(data_root=data_root)
    known = dataset_io.load_articles(data_root)
    incoming: Counter[str] = Counter()
    for targets in adjacency.values():
        incoming.update(targets)
    return [
        incoming[article] if article in known else None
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
    min_summary_support: int = 1,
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
    adjacency = build_adjacency(data_root=data_root)
    article_out_degrees = _article_out_degrees(articles, data_root)
    article_in_degrees = _article_in_degrees(articles, data_root)
    article_out_links = _article_out_links(articles, data_root)
    article_text_word_counts = _article_text_word_counts(articles, data_root)
    # For hub-quality we need max out-degree among outgoing neighbours by article id.
    out_degree_by_id = {i: d for i, d in enumerate(article_out_degrees) if d is not None}
    max_neighbor_out_degree: list[int | None] = [None] * len(articles)
    for i, links in enumerate(article_out_links):
        if not links:
            max_neighbor_out_degree[i] = None
            continue
        max_deg = None
        for name in links:
            j = article_ids.get(name)
            if j is None:
                continue
            deg = out_degree_by_id.get(j)
            if deg is None:
                continue
            max_deg = deg if max_deg is None else max(max_deg, deg)
        max_neighbor_out_degree[i] = max_deg

    all_sessions: list[dict[str, Any]] = []
    records: list[dict[str, Any]] = []
    for session, distance, (status, row_index, row) in zip(sessions, distances, raw_rows):
        source_id = _stable_source_id(status, row_index)
        route_details = _route_details(
            row, session, session.target or '', matrix, article_ids, adjacency
        )
        target_id = article_ids[session.target] if session.target is not None else None
        pairable = bool(
            session.start_known and target_id is not None and session.target_known
        )
        start_id = article_ids[session.start]
        start_out_degree = article_out_degrees[start_id]
        # First forward/revisit click (not back).
        # Skip index 0: the initial article occurrence, not a navigation action.
        first_click_id = None
        raw_ids = _parse_ids(route_details['rawStepArticles'])
        kinds = route_details['rawActionKinds']
        for i, code in enumerate(kinds):
            if i == 0:
                # The initial article (index 0) is not a navigation transition;
                # the first actual forward hyperlink starts at index 1.
                continue
            aid = raw_ids[i] if i < len(raw_ids) else -1
            if code in ('f', 'r') and aid >= 0:
                first_click_id = aid
                break
        first_click_out_degree = article_out_degrees[first_click_id] if first_click_id is not None and 0 <= first_click_id < len(article_out_degrees) else None
        if isinstance(start_out_degree, int) and isinstance(first_click_out_degree, int):
            first_click_out_degree_change = first_click_out_degree - start_out_degree
        else:
            first_click_out_degree_change = None
        # Hub quality: outdeg(first) / max outdeg among start outgoing neighbours.
        # The operational definition requires the first click to be a neighbour of the start article.
        # If the first click is not a neighbour, the ratio can exceed 1, which violates
        # the expected range [0, 1]. In that case, hub quality is set to None.
        first_click_hub_quality = None
        if first_click_id is not None and isinstance(first_click_out_degree, int):
            denom = max_neighbor_out_degree[start_id]
            if isinstance(denom, int) and denom > 0:
                # Check if the first click article is among the start's outgoing neighbours.
                # The first click article is the one reached after the first 'f' or 'r' action.
                # rawStepArticles[i] is the article after action i.
                start_article_name = articles[start_id]
                start_links = set(article_out_links[start_id]) if start_id < len(article_out_links) else set()
                first_click_article_name = None
                if route_details['rawStepArticles']:
                    raw_step_articles = route_details['rawStepArticles'].split(';')
                    # first_click_id is the article ID index; find the step where the first
                    # forward/revisit click occurred and get the article at that step.
                    # rawStepArticles has an entry for each step including the landing page.
                    # The first click is the first 'f' or 'r' action, and rawStepArticles at that
                    # index gives the destination article.
                    try:
                        # first_click_id is already the article ID; find its position in rawStepArticles
                        # by looking for this ID in the rawStepArticles list
                        for step, art_str in enumerate(raw_step_articles):
                            try:
                                art_id = int(art_str)
                                if art_id == first_click_id:
                                    first_click_article_name = articles[art_id]
                                    break
                            except (ValueError, TypeError):
                                continue
                    except TypeError:
                        pass
                if first_click_article_name and first_click_article_name in start_links:
                    first_click_hub_quality = round(first_click_out_degree / denom, 6)

        effective_ids = _parse_ids(route_details['effectivePath'])
        visited_degrees = [article_out_degrees[i] for i in effective_ids if 0 <= i < len(article_out_degrees) and isinstance(article_out_degrees[i], int)]
        mean_visited_out_degree = round(sum(visited_degrees) / len(visited_degrees), 6) if visited_degrees else None
        max_visited_out_degree = max(visited_degrees) if visited_degrees else None
        visited_words = [article_text_word_counts[i] for i in effective_ids if 0 <= i < len(article_text_word_counts) and isinstance(article_text_word_counts[i], int)]
        mean_visited_word_count = round(sum(visited_words) / len(visited_words), 6) if visited_words else None

        # Progress-making click shares based on shortest-path distance to target after each recorded action.
        # We only consider forward/revisit clicks where both before/after distances are known.
        # The initial article occurrence (index 0) is not a navigation action; transitions start at index 1.
        progress_making = distance_preserving = distance_increasing = 0
        denom_clicks = 0
        first_click_progress = None
        prev_dist = distance.initial_distance
        for i, code in enumerate(kinds):
            if i == 0:
                # Skip the initial state; prev_dist is already set to initial_distance.
                # rawStepDistances[0] is the distance after the first action, but the first
                # action itself is the transition from the starting article, not a forward click
                # between two recorded article occurrences.
                prev_dist = route_details['rawStepDistances'][0] if 0 < len(route_details['rawStepDistances']) else prev_dist
                continue
            if code == 'b':
                # back click moves along effective stack; distance after action is known from rawStepDistances
                prev_dist = route_details['rawStepDistances'][i] if i < len(route_details['rawStepDistances']) else prev_dist
                continue
            after = route_details['rawStepDistances'][i] if i < len(route_details['rawStepDistances']) else None
            if prev_dist is not None and after is not None:
                delta = int(prev_dist) - int(after)
                if first_click_progress is None:
                    first_click_progress = delta
                denom_clicks += 1
                if after < prev_dist:
                    progress_making += 1
                elif after == prev_dist:
                    distance_preserving += 1
                else:
                    distance_increasing += 1
            elif first_click_progress is None and prev_dist is not None and after is None:
                first_click_progress = None
            prev_dist = after

        # Compute shares ensuring they sum to 1 (independent rounding can cause
        # pms + ps + is != 1 due to 6-decimal-place rounding of three values
        # that should sum to denom_clicks exactly).
        if denom_clicks > 0:
            pms_raw = progress_making / denom_clicks
            ps_raw = distance_preserving / denom_clicks
            # is_raw = 1 - pms_raw - ps_raw exactly (since counts sum to denom_clicks)
            inc_raw = 1 - pms_raw - ps_raw

            # Round two shares, derive the third to guarantee sum = 1
            pms = round(pms_raw, 6)
            ps = round(ps_raw, 6)
            inc = round(inc_raw, 6)
            # Adjust last share so pms + ps + inc rounds to 1.0
            if round(pms + ps + inc, 6) != 1.0:
                # Find which share has the largest deviation from its raw value
                # and adjust it to make the sum exact
                pms_floor = round(pms_raw, 6)
                ps_floor = round(ps_raw, 6)
                inc_floor = round(inc_raw, 6)
                deviations = [
                    (abs(pms - pms_raw), 'pms'),
                    (abs(ps - ps_raw), 'ps'),
                    (abs(inc - inc_raw), 'inc'),
                ]
                deviations.sort(key=lambda x: x[0], reverse=True)
                adjust_key = deviations[0][1]
                if adjust_key == 'pms':
                    pms = round(1 - ps - inc, 6)
                elif adjust_key == 'ps':
                    ps = round(1 - pms - inc, 6)
                else:
                    inc = round(1 - pms - ps, 6)
            increase_share = inc
        else:
            pms = ps = inc = None
            increase_share = None

        records.append({
            'id': source_id,
            'status': session.status,
            'start': start_id,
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
            'startOutDegree': start_out_degree if isinstance(start_out_degree, int) else None,
            'firstClickOutDegree': first_click_out_degree if isinstance(first_click_out_degree, int) else None,
            'firstClickOutDegreeChange': first_click_out_degree_change,
            'firstClickHubQuality': first_click_hub_quality,
            'meanVisitedOutDegree': mean_visited_out_degree,
            'maxVisitedOutDegree': max_visited_out_degree,
            'meanVisitedWordCount': mean_visited_word_count,
            'firstClickProgress': first_click_progress,
            'progressMakingClickShare': pms,
            'distancePreservingClickShare': ps,
            'distanceIncreasingClickShare': inc,
            'meanProgressMakingLinkShare': None,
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
    article_categories = _article_categories(articles, data_root)

    return {
        'schemaVersion': 4,
        'ratings': list(RATING_CATEGORIES),
        'quality': _quality_counts(sessions, distances, len(all_sessions)),
        'articles': articles,
        'articleOutDegree': article_out_degrees,
        'articleInDegree': article_in_degrees,
        'articleOutLinks': article_out_links,
        'articleCategories': article_categories,
        'articleTextWordCount': article_text_word_counts,
        'axes': {
            'initialDistances': initial_distances,
            'excessMin': min(excess_values, default=0),
            'excessMax': max(excess_values, default=0),
        },
        'metricDefinitions': {
            'initialDistance': 'Directed shortest-path distance from the recorded start to the recorded target. This is a lower bound, not a reconstructed route.',
            'excessSteps': 'Effective route length minus one minus initial shortest-path distance. Defined only for finished sessions with a reachable target and a valid replay. Missing values are not zero.',
            'currentDistance': 'Directed shortest distance from the final effective article to the explicit target. Defined only for unfinished sessions with a known reachable target.',
            'progress': 'Initial distance minus current distance. Defined only when both distances are available.',
            'excessUndefinedReason': 'Human-readable reason why excessSteps is unavailable for a record.',
            'rawPath': 'Recorded actions as article IDs in order, with -1 for a back click. Resolve IDs through the articles array.',
            'effectivePath': 'Article IDs reconstructed by applying back clicks to the recorded actions.',
            'stepDistance': 'Shortest directed distance from the current article to the recorded target after each recorded action or effective-path step.',
            'actionKinds': 'Aligned with raw actions: f = forward article click, r = article already in the replay stack, b = back click.',
            'supportShare': 'Fraction of pairable sessions for the selected task containing a reported article, transition, or branch outcome. Observed share only.',
            'shortestRoute': 'One BFS route on links.tsv with length verified against the distance matrix. It is a reference, not necessarily observed or unique.',
            'articleOutDegree': 'Distinct outgoing hyperlinks for each article in the original WikiSpeedia link graph. Null means the article identifier is not present in articles.tsv; zero is a valid article with no outgoing links.',
            'articleInDegree': 'Distinct incoming hyperlinks for each article in the original WikiSpeedia link graph. Null means the article identifier is not present in articles.tsv; zero is a valid article with no incoming links.',
            'articleOutLinks': 'Distinct directed hyperlink destinations from links.tsv, expressed as their URL-encoded article identifiers. Null means the source is not present in articles.tsv; an empty list means no outgoing links.',
            'articleCategories': 'Hierarchical categories from categories.tsv. An empty list means the dataset lists no category; null means the identifier is not in articles.tsv.',
            'articleTextWordCount': 'Whitespace-delimited tokens in the corresponding bundled plaintext article file, excluding the #copyright marker. Rough snapshot text-volume proxy.',
            'firstClickHubQuality': 'Operational definition: out-degree of first chosen article divided by maximum out-degree among start article outgoing neighbours. Missing when undefined. Not claimed to reproduce a published metric.',
            'firstClickOutDegreeChange': 'Out-degree of first chosen article minus out-degree of start article (connectivity change).',
            'progressMakingClickShare': 'Share of forward/revisit clicks that reduce remaining shortest-path distance to target; denominator includes only forward/revisit clicks with known before/after distances.',
            'stepOpportunityShares': 'Aligned with raw actions. For each forward/revisit action, the share of outgoing hyperlinks at the article where the decision was made whose directed distance to the target is smaller than that article\'s remaining distance. Back clicks, the starting article, unreachable targets, and articles without outgoing links are null. Unreachable neighbours remain in the denominator but are never progress-making.',
        },
        'cells': cells,
        'sessions': all_sessions,
        'exploreConfig': {'minSummarySupport': min_summary_support},
        'pairCounts': pair_counts,
        'records': detailed_records,
        'pairSummaries': pair_summaries,
        'shortestRoutes': shortest_routes,
    }
