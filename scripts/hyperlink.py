from wikispeedia.graph import load_links_set
from wikispeedia.io import iter_rows
from wikispeedia.paths import combine_transition_stats, compute_transition_stats

FILES = ['paths_finished.tsv', 'paths_unfinished.tsv']


def main() -> None:
    links = load_links_set()
    results = [
        compute_transition_stats(iter_rows(filename), links, filename_key=filename)
        for filename in FILES
    ]
    combined = combine_transition_stats(results)

    print("=== TRANSITION VALIDATION ===")
    for key, value in combined['stats'].items():
        print(f"{key}: {value}")

    print("\n=== EXAMPLES OF INVALID TRANSITIONS ===")
    for example in combined['examples']:
        print(example)


if __name__ == "__main__":
    main()
