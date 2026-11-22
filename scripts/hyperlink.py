"""Show transition-validation statistics and example failures."""

from wikispeedia.validation import check_transitions


def main() -> None:
    combined = check_transitions()

    print("=== TRANSITION VALIDATION ===")
    for key, value in combined['stats'].items():
        print(f"{key}: {value}")

    print("\n=== EXAMPLES OF INVALID TRANSITIONS ===")
    for example in combined['examples']:
        print(example)


if __name__ == "__main__":
    main()
