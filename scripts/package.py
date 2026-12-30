"""Build reproducible Chrome archives from two release builds."""
from pathlib import Path
import json
import zipfile

root = Path(__file__).resolve().parents[1]
out = root / 'release'
out.mkdir(exist_ok=True)
version = json.loads((root / 'package.json').read_text())['version']

for folder, edition in [('dist', 'unpacked'), ('dist-store', 'store')]:
    src = root / folder
    manifest = json.loads((src / 'manifest.json').read_text())
    assert manifest['version'] == version
    assert manifest['host_permissions'] == ['https://web.telegram.org/*']
    assert ('key' in manifest) == (edition == 'unpacked')
    path = out / f'tg-translate-{version}-{edition}.zip'
    with zipfile.ZipFile(path, 'w') as z:
        for f in sorted(src.rglob('*')):
            if not f.is_file():
                continue
            name = f.relative_to(src).as_posix()
            info = zipfile.ZipInfo(name)
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            z.writestr(info, f.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
    with zipfile.ZipFile(path) as z:
        assert 'manifest.json' in z.namelist() and z.testzip() is None
    print(path.name)
