import unittest

from preprocessing.path_replay import (
    combine_transition_stats,
    compute_transition_stats,
    path_tokens,
    replay_path,
    replay_tokens,
    tokenize_path,
)


def path_row(path: str) -> list[str]:
    return ['ip', '1', '10', path, 'NULL']


class TokenizePathTests(unittest.TestCase):
    def test_empty_path_has_no_tokens(self) -> None:
        self.assertEqual(tokenize_path(''), [])

    def test_back_clicks_are_kept_as_tokens(self) -> None:
        self.assertEqual(tokenize_path('A;B;<;C'), ['A', 'B', '<', 'C'])

    def test_short_row_has_no_tokens(self) -> None:
        self.assertEqual(path_tokens(['ip', '1', '10']), [])


class ComputeTransitionStatsTests(unittest.TestCase):
    def test_back_click_pops_history(self) -> None:
        result = compute_transition_stats(
            iter([path_row('A;B;<;C')]),
            {('A', 'B'), ('A', 'C')},
        )

        self.assertEqual(result['stats'], {
            'back_clicks': 1,
            'forward_transitions': 2,
        })
        self.assertEqual(result['invalid_pairs'], {})

    def test_back_click_at_start_is_counted_without_popping(self) -> None:
        result = compute_transition_stats(
            iter([path_row('<;A;<;<;B')]),
            {('A', 'B')},
        )

        self.assertEqual(result['stats'], {
            'back_clicks': 3,
            'back_at_start': 3,
            'forward_transitions': 1,
        })

    def test_invalid_forward_transition_is_flagged_with_example(self) -> None:
        result = compute_transition_stats(
            iter([path_row('A;X;A')]),
            {('A', 'B')},
            filename_key='paths_finished.tsv',
        )

        self.assertEqual(result['stats'], {
            'forward_transitions': 2,
            'invalid_forward_transitions': 2,
        })
        self.assertEqual(
            result['invalid_pairs'],
            {('A', 'X'): 1, ('X', 'A'): 1},
        )
        self.assertEqual(len(result['examples']), 2)
        self.assertEqual(result['examples'][0]['file'], 'paths_finished.tsv')
        self.assertEqual(result['examples'][0]['path'], 'A;X;A')

    def test_malformed_row_is_tolerated(self) -> None:
        result = compute_transition_stats(iter([['ip', '1']]), set())

        self.assertEqual(result['stats'], {})
        self.assertEqual(result['invalid_pairs'], {})
        self.assertEqual(result['examples'], [])

    def test_combine_counts_events_and_caps_examples(self) -> None:
        long_path = ';'.join(['A', *[f'X{index}' for index in range(12)]])
        first = compute_transition_stats(iter([path_row(long_path)]), set())
        second = compute_transition_stats(iter([path_row('A;B')]), set())

        combined = combine_transition_stats([first, second])

        self.assertEqual(combined['stats']['forward_transitions'], 13)
        self.assertEqual(combined['stats']['invalid_forward_transitions'], 13)
        self.assertEqual(sum(combined['invalid_pairs_counter'].values()), 13)
        self.assertEqual(len(combined['examples']), 10)


class ReplayPathTests(unittest.TestCase):
    def test_back_click_pops_effective_path_but_not_raw_tokens(self) -> None:
        replay = replay_tokens(['A', 'B', '<', 'C'])

        self.assertEqual(replay.article_tokens, ('A', 'B', 'C'))
        self.assertEqual(replay.effective_path, ('A', 'C'))
        self.assertEqual(
            replay.forward_transitions,
            (('A', 'B'), ('A', 'C')),
        )
        self.assertEqual(replay.back_clicks, 1)
        self.assertEqual(replay.back_at_start, 0)

    def test_back_click_at_start_does_not_pop(self) -> None:
        replay = replay_path('<;A;<;B')

        self.assertEqual(replay.effective_path, ('A', 'B'))
        self.assertEqual(replay.back_clicks, 2)
        self.assertEqual(replay.back_at_start, 2)

    def test_empty_path_produces_empty_replay(self) -> None:
        replay = replay_path('')

        self.assertEqual(replay.article_tokens, ())
        self.assertEqual(replay.effective_path, ())
        self.assertEqual(replay.forward_transitions, ())


if __name__ == '__main__':
    unittest.main()
