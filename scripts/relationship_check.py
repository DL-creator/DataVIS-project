from wikispeedia.validation import (
    check_articles_text,
    check_paths,
    check_referential_integrity,
)


def main() -> None:
    article_checks = check_articles_text()
    referential = check_referential_integrity()
    paths = check_paths()

    print("=== ARTICLE CHECKS ===")
    print("Duplicate article identifiers:", referential['duplicate_articles'])
    print("Articles without plaintext files:", article_checks['missing_text_count'])
    print("Examples:", article_checks['missing_text_examples'])

    print("\n=== LINK CHECKS ===")
    print("Duplicate links:", referential['duplicate_links'])
    print("Links with unknown sources:", referential['links_with_unknown_source'])
    print("Links with unknown targets:", referential['links_with_unknown_target'])

    print("\n=== CATEGORY CHECKS ===")
    print("Category rows with unknown articles:",
          referential['categories_with_unknown_articles'])

    print("\n=== PATH CHECKS ===")
    print("Finished paths without ratings:", paths['finished_without_ratings'])
    print("Finished paths with ratings:", paths['finished_with_ratings'])
    print("Sessions containing back clicks:", paths['sessions_with_back_clicks'])
    print("Unknown visited-article references:", paths['unknown_visited_references'])
    print("Unknown unfinished targets:", paths['unknown_unfinished_targets'])

    print("\n=== QUITTING TYPES ===")
    print(paths['unfinished_quitting_types'])


if __name__ == "__main__":
    main()
