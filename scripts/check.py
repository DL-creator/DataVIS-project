"""Validate recorded navigation transitions against the link graph."""

from preprocessing.validation import check_transitions


def main() -> None:
    combined = check_transitions()

    print("=== TRANSITION VALIDATION ===")
    for key, value in combined['stats'].items():
        print(f"{key}: {value}")

    print("\n=== MOST COMMON FLAGGED TRANSITIONS ===")
    for (source, target), count in combined['invalid_pairs_counter'].most_common(20):
        print(f"{source} -> {target}: {count}")

    print("\n=== UNIQUE FLAGGED TRANSITION PAIRS ===")
    print(len(combined['invalid_pairs']))

    print("\n=== EXAMPLES OF FLAGGED TRANSITIONS ===")
    for example in combined['examples']:
        print(example)


if __name__ == "__main__":
    main()
