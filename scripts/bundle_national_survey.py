#!/usr/bin/env python3
"""Bundle the reviewed official national survey Excel files, unchanged, as a classic script.

Download the files listed in SURVEY['files'] from their official URLs into one folder and run
    python3 scripts/bundle_national_survey.py --source <that folder>
Only files whose size and SHA-256 match the reviewed values below are accepted. The script writes
src/files/national-survey-2026.js, which keeps the original bytes as Base64 so that the app can read
them with the same importer as a manual upload, also from file:// and offline.

When a new year's results are published, review the publisher's terms again, add the new files and
checksums here intentionally, and update the importer for the new layout if it changed.
"""
import argparse
import base64
import hashlib
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUTPUT = ROOT / 'src/files/national-survey-2026.js'
RUNTIME_PATH = 'files/national-survey-2026.js'
GLOBAL = 'GD_BUNDLED_SURVEYS'
DATA = 'https://www.nier.go.jp/26chousakekkahoukoku/factsheet/data/'
SURVEY = {
    'id': 'nier-2026-lower-secondary',
    'title': '令和8年度 全国学力・学習状況調査 調査結果資料【全国版／中学校】',
    'publisher': '国立教育政策研究所',
    'pageUrl': 'https://www.nier.go.jp/26chousakekkahoukoku/factsheet/middle.html',
    'retrievedOn': '2026-12-06',
    'terms': {
        'name': '文部科学省ウェブサイト利用規約',
        'url': 'https://www.mext.go.jp/b_menu/1351168.htm',
        'publisherPolicyUrl': 'https://www.nier.go.jp/11_copyright/',
    },
    'files': [
        {'fileName': '26m_402.xlsx', 'title': '質問調査の回答結果集計（全国・生徒・公立）',
         'size': 78620, 'sha256': '38ab393b1760dd35de8010760fba347c5a9a0dedc4a27386656d307268297f07'},
        {'fileName': '26m_424.xlsx', 'title': 'クロス集計表（生徒質問調査－教科）全国',
         'size': 1148629, 'sha256': 'f154376887480352e33ba6ac2d7d096b088e430a32a65ee3052bdc459ac13954'},
        {'fileName': '26pm_427.xlsx', 'title': '選択肢別平均正答率・平均IRTスコア［児童生徒質問］（小・中学校共通）',
         'size': 163037, 'sha256': '7074774fce09dba1ac1c1dd61e456ec7025e4745e458faddc68e0f5ebc4773e0'},
    ],
}
HEADER = (
    '/* 国立教育政策研究所「令和8年度 全国学力・学習状況調査 調査結果資料【全国版／中学校】」の公開Excel3点を、\n'
    '   内容を変えずにBase64で収録したものです。出典と利用条件は files/licenses/THIRD-PARTY-NOTICES.md と使い方ガイドを参照してください。\n'
    '   scripts/bundle_national_survey.py で生成しています。手で編集しないでください。 */\n'
)
LINE = 120


def require(condition, message):
    if not condition:
        raise ValueError(message)


def render(files):
    survey = json.loads(json.dumps(SURVEY))
    for entry in survey['files']:
        data = files[entry['fileName']]
        require(len(data) == entry['size'] and hashlib.sha256(data).hexdigest() == entry['sha256'],
                'Unreviewed or changed official file: ' + entry['fileName'])
        encoded = base64.b64encode(data).decode('ascii')
        entry['url'] = DATA + entry['fileName']
        entry['base64'] = [encoded[i:i + LINE] for i in range(0, len(encoded), LINE)]
    body = json.dumps([survey], ensure_ascii=False, indent=1)
    return (HEADER + 'window.' + GLOBAL + ' = ' + body + ';\n').encode('utf-8')


def parse(content):
    """Return the bundled surveys after checking every file against the reviewed checksums."""
    match = re.search(r'window\.' + GLOBAL + r'\s*=\s*(.*);\s*$', content.decode('utf-8'), re.S)
    require(match is not None, 'Bundled survey script has an unexpected shape')
    surveys = json.loads(match.group(1))
    require(isinstance(surveys, list) and len(surveys) == 1, 'Unexpected bundled survey structure')
    files = {}
    for entry in surveys[0]['files']:
        files[entry['fileName']] = base64.b64decode(''.join(entry['base64']), validate=True)
    require(set(files) == {entry['fileName'] for entry in SURVEY['files']}, 'Bundled survey file list mismatch')
    require(content == render(files), 'Bundled survey script differs from the reviewed generator output')
    return surveys


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--source', type=pathlib.Path, help='Folder with the downloaded official files')
    mode.add_argument('--check', action='store_true', help='Verify the bundled script without writing it')
    args = parser.parse_args()
    if args.check:
        parse(OUTPUT.read_bytes())
    else:
        files = {entry['fileName']: (args.source / entry['fileName']).read_bytes() for entry in SURVEY['files']}
        OUTPUT.write_bytes(render(files))
    print('Verified bundled national survey files: ' + ', '.join(e['fileName'] for e in SURVEY['files']))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, OSError) as error:
        raise SystemExit(str(error))
