"""Report unknown unfinished targets and finished-path ratings."""

from preprocessing.validation import (
    check_unknown_unfinished_targets,
    rating_distribution,
)


def main() -> None:
    unknown_targets = check_unknown_unfinished_targets()
    print("=== UNKNOWN TARGETS ===")
    print("Unique unknown targets:", len(unknown_targets))
    for target, count in sorted(unknown_targets.items(), key=lambda item: -item[1]):
        print(repr(target), count)

    ratings = rating_distribution()
    print("\n=== RATING DISTRIBUTION ===")
    for rating, count in sorted(ratings.items()):
        print(rating, count)


if __name__ == "__main__":
    main()
