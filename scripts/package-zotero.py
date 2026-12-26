import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
package = root / 'public/pubbug-zotero.xpi'
with ZipFile(package, 'w') as archive:
    for name in ('manifest.json', 'bootstrap.js', 'locale/en-US/pubbug.ftl', 'icon.png'):
        source = root / ('extension/icon32.png' if name == 'icon.png' else 'zotero/' + name)
        archive.writestr(ZipInfo(name), source.read_bytes(), compress_type=ZIP_DEFLATED)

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
