#!/usr/bin/env python3
"""Set the app version everywhere, including the ?v= on every script and style link.

The ?v= makes browsers fetch a whole new set of files after an update, so a
half-updated site can never mix old and new files. Usage: python3 tools/bump-version.py 1.9.0
"""
import glob, re, sys

v = sys.argv[1]
assert re.fullmatch(r'\d+\.\d+\.\d+', v), 'Use a version like 1.9.0'
def sub(path, pattern, repl):
    s = open(path).read()
    s2 = re.sub(pattern, repl, s)
    open(path, 'w').write(s2)
for f in glob.glob('js/*.js') + glob.glob('js/vendor/*.js'):
    sub(f, r"""(from\s+'|import\(')(\.{1,2}/[\w/.-]+?\.js)(?:\?v=[\d.]+)?'""", lambda m: f"{m.group(1)}{m.group(2)}?v={v}'")
sub('index.html', r'(src="js/main\.js|href="css/app\.css)(\?v=[\d.]+)?"', lambda m: f'{m.group(1)}?v={v}"')
sub('js/config.js', r"APP_VERSION = '[\d.]+'", f"APP_VERSION = '{v}'")

# version.json: the version, its notes (from the top of changelog.json), and every file the app needs.
# Settings → Updates downloads exactly these files to save a whole version on the computer.
import json, os
log = json.load(open('changelog.json'))
assert log and log[0]['version'] == v, 'Add an entry for ' + v + ' at the top of changelog.json first'
files = ['index.html', 'manifest.webmanifest', 'version.json', 'changelog.json']
for top in ('assets', 'css', 'fonts', 'js'):
    for root, _, names in os.walk(top):
        for n in names:
            if n.endswith('.txt') or n == 'LICENSE' or n.startswith('.'):
                continue
            files.append(os.path.join(root, n).replace(os.sep, '/'))
files = files[:4] + sorted(files[4:])
with open('version.json', 'w') as f:
    json.dump({'version': v, 'notes': ' '.join(log[0]['notes'][:1]), 'files': files}, f, indent=1)
    f.write('\n')
print('Version set to', v, '-', len(files), 'files listed')
