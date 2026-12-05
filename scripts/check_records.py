from preprocessing.validation import check_record_counts


def main() -> None:
    counts = check_record_counts()
    for filename, result in counts.items():
        print(f"\n{'=' * 60}")
        print(filename)
        print("Records:", result['records'])
        print("Unexpected column counts:", result['unexpected_column_counts'])
        print("Examples:")
        for example in result['examples']:
            print(example)


if __name__ == "__main__":
    main()
