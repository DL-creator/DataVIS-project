from collections import Counter

from wikispeedia.io import iter_rows
from wikispeedia.validation import check_unknown_unfinished_targets


def main() -> None:
    unknown_targets = check_unknown_unfinished_targets()
    print("=== UNKNOWN TARGETS ===")
    print("Unique unknown targets:", len(unknown_targets))
    for target, count in sorted(unknown_targets.items(), key=lambda item: -item[1]):
        print(repr(target), count)

    ratings = Counter(row[4] for row in iter_rows('paths_finished.tsv') if len(row) > 4)
    print("\n=== RATING DISTRIBUTION ===")
    for rating, count in sorted(ratings.items()):
        print(rating, count)


if __name__ == "__main__":
    main()
