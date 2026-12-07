"""Export application-ready data for the Lost in Wikipedia prototype."""

import argparse
import json
from collections import Counter
from pathlib import Path
from typing import Any

from preprocessing.app_data import build_app_data
from preprocessing.path_replay import PATH_SEPARATOR

DEFAULT_OUTPUT = Path('frontend/public/data/app-data.json')

EXPECTED_QUALITY = {
    'sessionsTotal': 76_193,
    'finishedSessions': 51_318,
    'unfinishedSessions': 24_875,
    'validFinishedSessions': 51_273,
    'finishedExcludedFromDetourView': 45,
    'invalidTransitionSessions': 140,
    'unknownTargetSessions': 29,
    'trailingBackClickSessions': 2_221,
    'distanceExcludedSessions': 38,
    'nullRatingFinishedSessions': 22_817,
}


def verify_export_consistency(data: dict[str, Any]) -> dict[str, bool]:
    """Check legacy Phase 2 totals and redesign export invariants."""
    quality = data['quality']
    sessions = data['sessions']
    records = data['records']
    pair_counts = data['pairCounts']
    pair_summaries = data['pairSummaries']
    shortest_routes = data['shortestRoutes']
    min_support = data['exploreConfig']['minSummarySupport']
    session_ids = {session['id'] for session in sessions}
    cell_ids = [session_id for cell in data['cells'] for session_id in cell['sessionIds']]
    record_ids = [record['id'] for record in records]
    count_by_key = {count['key']: count for count in pair_counts}
    eligible_keys = {
        count['key'] for count in pair_counts
        if count['totalCount'] >= min_support
    }
    record_counts = Counter(
        f'{record["start"]}-{record["target"]}' for record in records
    )
    record_status_counts = Counter(
        (f'{record["start"]}-{record["target"]}', record['status'])
        for record in records
    )
    summary_by_key = {summary['key']: summary for summary in pair_summaries}
    route_by_key = {route['key']: route for route in shortest_routes}

    checks = {
        name: quality[name] == expected
        for name, expected in EXPECTED_QUALITY.items()
    }
    checks['schemaVersionIs4'] = data['schemaVersion'] == 4
    checks['pairCountsCoverResolvableSessions'] = (
        sum(count['totalCount'] for count in pair_counts)
        == quality['sessionsTotal'] - quality['unknownTargetSessions']
    )
    checks['pairCountKeysAreUniqueAndConsistent'] = (
        len(count_by_key) == len(pair_counts)
        and all(
            count['key'] == f'{count["start"]}-{count["target"]}'
            and count['totalCount'] == count['finishedCount'] + count['unfinishedCount']
            for count in pair_counts
        )
    )
    checks['recordIdsAreStableAndUnique'] = (
        len(record_ids) == len(set(record_ids))
        and all(':' in record_id for record_id in record_ids)
    )
    checks['recordsArePairableAndEligible'] = all(
        record['pairable']
        and f'{record["start"]}-{record["target"]}' in eligible_keys
        for record in records
    )
    checks['detailedRecordsCoverEligiblePairs'] = set(record_counts) == eligible_keys
    checks['recordsIncludeBothStatuses'] = (
        any(record['status'] == 'finished' for record in records)
        and any(record['status'] == 'unfinished' for record in records)
    )
    checks['pairSummaryCountsMatchRecords'] = all(
        summary['totalCount'] == record_counts[summary['key']]
        and summary['finishedCount'] == record_status_counts[(summary['key'], 'finished')]
        and summary['unfinishedCount'] == record_status_counts[(summary['key'], 'unfinished')]
        for summary in pair_summaries
    )
    checks['pairSummariesCoverEligiblePairs'] = (
        set(summary_by_key) == eligible_keys
    )
    checks['shortestRoutesCoverPairSummaries'] = (
        set(route_by_key) == set(summary_by_key)
    )
    checks['shortestRoutesMatchMatrixDistance'] = all(
        route['distance'] == summary_by_key[key]['initialDistance']
        and (
            route['verification'] == 'verified'
            and len(route['articleIds']) - 1 == route['distance']
            or route['verification'] == 'unreachable'
            and route['distance'] is None
            and route['articleIds'] == []
        )
        for key, route in route_by_key.items()
    )
    checks['cellCountMatchesValidSessions'] = (
        sum(cell['count'] for cell in data['cells'])
        == quality['validFinishedSessions']
    )
    checks['excessMaximumMatchesPhase2'] = data['axes']['excessMax'] == 105
    checks['nullRatingIsExported'] = 'NULL' in data['ratings']
    checks['sessionCountMatchesValidSessions'] = (
        len(sessions) == quality['validFinishedSessions']
    )
    checks['cellLinksResolveToSessions'] = (
        len(cell_ids) == len(session_ids) and set(cell_ids) == session_ids
    )
    checks['stepMetricsAreAligned'] = all(
        len(session['rawPath'].split(PATH_SEPARATOR))
        == len(session['rawStepArticles'].split(PATH_SEPARATOR))
        == len(session['rawStepDistances'])
        == len(session['rawActionKinds'])
        == len(session['stepOpportunityShares'])
        and len(session['effectivePath'].split(PATH_SEPARATOR))
        == len(session['pathDistances'])
        == len(session['effectiveRevisitFlags'])
        for session in sessions
    )
    checks['finishedRoutesEndAtTargetDistance'] = all(
        session['pathDistances'][-1] == 0 for session in sessions if session['pathDistances']
    )

    def references(value: str) -> list[int]:
        return [int(part) for part in value.split(PATH_SEPARATOR) if part]

    article_count = len(data['articles'])
    checks['articleOutDegreeIsAligned'] = (
        len(data['articleOutDegree']) == article_count
        and all(
            degree is None or (isinstance(degree, int) and degree >= 0)
            for degree in data['articleOutDegree']
        )
    )
    checks['articleInDegreeIsAligned'] = (
        len(data['articleInDegree']) == article_count
        and all(
            degree is None or (isinstance(degree, int) and degree >= 0)
            for degree in data['articleInDegree']
        )
    )
    checks['stepOpportunitySharesAreValid'] = all(
        len(share_values) == len(session['rawActionKinds'])
        and all(
            value is None or (isinstance(value, (int, float)) and 0 <= value <= 1)
            for value in share_values
        )
        for session in sessions
        for share_values in [session['stepOpportunityShares']]
    )
    checks['articleMetadataIsAligned'] = all(
        len(data[field]) == article_count
        for field in ('articleOutLinks', 'articleCategories', 'articleTextWordCount')
    )
    checks['articleOutLinksMatchOutDegree'] = all(
        links is None and degree is None
        or links is not None and degree == len(set(links))
        for links, degree in zip(data['articleOutLinks'], data['articleOutDegree'])
    )
    checks['articleMetadataValuesAreValid'] = (
        all(
            links is None or len(links) == len(set(links))
            for links in data['articleOutLinks']
        )
        and all(
            categories is None or categories == sorted(set(categories))
            for categories in data['articleCategories']
        )
        and all(
            count is None or isinstance(count, int) and count >= 0
            for count in data['articleTextWordCount']
        )
    )
    checks['articleReferencesResolve'] = all(
        0 <= session['start'] < article_count
        and 0 <= session['target'] < article_count
        and all(
            reference == -1 or 0 <= reference < article_count
            for reference in (
                references(session['rawPath'])
                + references(session['rawStepArticles'])
                + references(session['revisitedArticles'])
            )
        )
        and all(0 <= reference < article_count for reference in references(session['effectivePath']))
        for session in sessions
    )

    failures = [name for name, passed in checks.items() if not passed]
    if failures:
        raise ValueError('Export consistency checks failed: ' + ', '.join(failures))
    return checks


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        '--output',
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f'Output JSON path (default: {DEFAULT_OUTPUT})',
    )
    args = parser.parse_args()

    data = build_app_data()
    checks = verify_export_consistency(data)
    browser_data = dict(data)
    browser_data.pop('sessions')
    browser_data.pop('cells')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(browser_data, ensure_ascii=False, separators=(',', ':')),
        encoding='utf-8',
    )

    print(f'Wrote redesign data to {args.output.resolve()}')
    print(f'Exported counts for {len(data["pairCounts"]):,} observed pairs')
    print(f'Exported {len(data["records"]):,} detailed session records with stable source IDs')
    print(f'Covers {len(data["pairSummaries"]):,} pairs and {len(data["shortestRoutes"]):,} route references')
    print(f'Passed {len(checks)} export consistency checks')


if __name__ == '__main__':
    main()
