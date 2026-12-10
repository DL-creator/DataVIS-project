"""Breadth-first shortest routes on the directed Wikipedia link graph."""

from collections import defaultdict, deque
from collections.abc import Iterable, Mapping
from pathlib import Path

from .link_graph import load_link_pairs

Adjacency = Mapping[str, tuple[str, ...]]
Parents = dict[str, str | None]


def build_adjacency(
    links: Iterable[tuple[str, str]] | None = None,
    data_root: Path | None = None,
) -> dict[str, tuple[str, ...]]:
    """Return a deterministic adjacency list for directed links."""
    pairs = load_link_pairs(data_root) if links is None else links
    grouped: dict[str, set[str]] = defaultdict(set)
    for source, target in pairs:
        grouped[source].add(target)
    return {
        source: tuple(sorted(targets))
        for source, targets in grouped.items()
    }


def bfs_parents(start: str, adjacency: Adjacency) -> Parents:
    """Return one shortest-path parent tree from a starting article."""
    parents: Parents = {start: None}
    queue = deque([start])

    while queue:
        source = queue.popleft()
        for target in adjacency.get(source, ()):
            if target in parents:
                continue
            parents[target] = source
            queue.append(target)

    return parents


def bfs_route(start: str, target: str, adjacency: Adjacency) -> tuple[str, ...] | None:
    """Return one shortest directed route, or None when no route exists."""
    if start == target:
        return (start,)

    parents = bfs_parents(start, adjacency)
    if target not in parents:
        return None

    route: list[str] = []
    current: str | None = target
    while current is not None:
        route.append(current)
        current = parents[current]
    route.reverse()
    return tuple(route)
