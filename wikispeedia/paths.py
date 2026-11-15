from typing import Any, Dict, Iterator, List, Set, Tuple
from collections import Counter


def tokenize_path(path_str: str) -> List[str]:
    if not path_str:
        return []
    return path_str.split(';')


def compute_transition_stats(
    rows: Iterator[List[str]],
    links_set: Set[Tuple[str, str]],
    filename_key: str | None = None,
) -> Dict[str, Any]:
    stats = Counter()
    invalid_pairs = Counter()
    examples = []

    for row in rows:
        tokens = tokenize_path(row[3]) if len(row) > 3 else []
        history: List[str] = []

        for token in tokens:
            if token == '<':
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
                    if len(examples) < 10:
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


def combine_transition_stats(results: List[Dict[str, Any]]) -> Dict[str, Any]:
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
        'examples': examples[:10],
    }
