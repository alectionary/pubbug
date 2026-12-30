import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
package = root / 'public/pubbug-zotero.xpi'
with ZipFile(package, 'w') as archive:
    for name in ('manifest.json', 'bootstrap.js', 'locale/en-US/pubbug.ftl', 'icon.png'):
        source = root / ('extension/icon32.png' if name == 'icon.png' else 'zotero/' + name)
        content = source.read_bytes()
        if name == 'bootstrap.js':
            engine = (root / 'zotero/match.mjs').read_bytes().replace(b'export function ', b'function ')
            rows = json.loads((root / "extension/index.json").read_text())
            cases = json.loads((root / "data/ledger.json").read_text())["cases"]
            statuses = {next((s[6:] for s in c["aliases"] if s.startswith("/pcve/PB-")), "CHK-" + c["slug"]): c["status"] for c in cases}
            for row in rows:
                if row["id"] in statuses:
                    row["status"] = statuses[row["id"]]
            snapshot = json.dumps(rows, separators=(",", ":")).encode()
            content = engine + b'\nvar PubBugSnapshot = ' + snapshot + b';\n' + content
        archive.writestr(ZipInfo(name), content, compress_type=ZIP_DEFLATED)

manifest = json.loads((root / 'zotero/manifest.json').read_text())
app = manifest['applications']['zotero']
update = {
    'version': manifest['version'],
    'update_link': 'https://pubbug.org/' + package.name,
    'update_hash': 'sha256:' + hashlib.sha256(package.read_bytes()).hexdigest(),
    'applications': {'zotero': {k: app[k] for k in ('strict_min_version', 'strict_max_version')}},
}
feed = {'addons': {app['id']: {'updates': [update]}}}
(root / 'public/pubbug-zotero.json').write_text(json.dumps(feed, indent=2) + '\n')
