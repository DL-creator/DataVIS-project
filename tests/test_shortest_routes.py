import unittest

from wikispeedia.shortest_paths import ShortestPathMatrix
from wikispeedia.shortest_routes import bfs_parents, bfs_route, build_adjacency


class ShortestRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.adjacency = build_adjacency([
            ('A', 'B'),
            ('A', 'C'),
            ('B', 'D'),
            ('C', 'D'),
            ('D', 'E'),
        ])

    def test_adjacency_is_sorted_and_deduplicated(self) -> None:
        adjacency = build_adjacency([('B', 'A'), ('A', 'B'), ('A', 'A'), ('A', 'B')])

        self.assertEqual(adjacency['A'], ('A', 'B'))
        self.assertEqual(adjacency['B'], ('A',))

    def test_bfs_route_is_deterministic_for_tied_paths(self) -> None:
        route = bfs_route('A', 'D', self.adjacency)

        self.assertEqual(route, ('A', 'B', 'D'))

    def test_route_length_matches_precomputed_matrix(self) -> None:
        matrix = ShortestPathMatrix(
            articles=('A', 'B', 'C', 'D', 'E'),
            rows=('01123', '_0_12', '__012', '___01', '____0'),
            index={name: index for index, name in enumerate(('A', 'B', 'C', 'D', 'E'))},
        )
        route = bfs_route('A', 'E', self.adjacency)

        self.assertIsNotNone(route)
        self.assertEqual(matrix.distance('A', 'E'), len(route or ()) - 1)

    def test_unreachable_and_zero_length_routes(self) -> None:
        matrix = ShortestPathMatrix(
            articles=('A', 'E', 'X'),
            rows=('0__', '_0_', '__0'),
            index={name: index for index, name in enumerate(('A', 'E', 'X'))},
        )

        self.assertIsNone(bfs_route('E', 'A', self.adjacency))
        self.assertEqual(bfs_route('A', 'A', self.adjacency), ('A',))
        self.assertIsNone(matrix.distance('A', 'X'))

    def test_parent_tree_reaches_all_directed_descendants(self) -> None:
        parents = bfs_parents('A', self.adjacency)

        self.assertEqual(set(parents), {'A', 'B', 'C', 'D', 'E'})
        self.assertEqual(parents['D'], 'B')


if __name__ == '__main__':
    unittest.main()
