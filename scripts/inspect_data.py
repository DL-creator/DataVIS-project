from pathlib import Path
import argparse
import json

FILES = [
    'articles.tsv', 'categories.tsv', 'links.tsv',
    'paths_finished.tsv', 'paths_unfinished.tsv',
    'shortest-path-distance-matrix.txt',
]

def preview(path, limit=12):
    lines = []
    with path.open('r', encoding='utf-8', errors='replace') as f:
        for i, line in enumerate(f):
            if i >= limit:
                break
            lines.append(line.rstrip('\r\n')[:300])
    return lines

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('data_dir', nargs='?', default='data')
    args = parser.parse_args()
    root = Path(args.data_dir)
    graph = root / 'wikispeedia_paths-and-graph'
    texts = root / 'wikispeedia_articles_plaintext'
    if not graph.is_dir():
        parser.error(f'Cannot find {graph}. Pass the directory containing both extracted folders.')
    report = {'graph_files': {}, 'plaintext': {}}
    for filename in FILES:
        path = graph / filename
        if not path.is_file():
            report['graph_files'][filename] = {'error': 'file not found'}
            continue
        info = {'bytes': path.stat().st_size, 'first_lines': preview(path)}
        report['graph_files'][filename] = info
        print(f'\n=== {filename} ({info["bytes"]:,} bytes) ===')
        for line in info['first_lines']:
            print(line)
    if texts.is_dir():
        files = sorted(texts.glob('*.txt'))
        report['plaintext'] = {'file_count': len(files), 'sample_files': []}
        for path in files[:3]:
            info = {'filename': path.name, 'bytes': path.stat().st_size, 'first_lines': preview(path, 4)}
            report['plaintext']['sample_files'].append(info)
            print(f'\n=== Article: {path.name} ===')
            for line in info['first_lines']:
                print(line)
    else:
        report['plaintext'] = {'error': f'folder not found: {texts}'}
    out = Path('wikispeedia_phase1_inspection.json')
    out.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f'\nSaved report to {out.resolve()}')

if __name__ == '__main__':
    main()