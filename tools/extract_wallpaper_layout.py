#!/usr/bin/env python3
"""Print, as JSON, the layout tables in layout/wallpapers/make_wallpapers.py.

Used by tests/layout.test.js to check that src/layout.js and the wallpaper script still agree.
The script is parsed, never imported or run.   python3 tools/extract_wallpaper_layout.py <path>
"""
import ast, json, sys
src = open(sys.argv[1], encoding='utf-8').read()
tree = ast.parse(src)
ns = {}
colour_names = ['MOD', 'NAV', 'SYM', 'NUM', 'SYS', 'MOUSE']
for c in colour_names: ns[c] = c   # symbolic
def seq(start, labels): return {start + i: s for i, s in enumerate(labels)}
ns['seq'] = seq
out = {}
for node in tree.body:
    if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
        name = node.targets[0].id
        if name in ('BASE', 'BASE_HOLDS', 'ROWS', 'STAGGER'):
            out[name] = eval(compile(ast.Expression(node.value), 'x', 'eval'), {'__builtins__': {}}, ns)
    if isinstance(node, ast.FunctionDef) and node.name == 'layers':
        ret = [n for n in ast.walk(node) if isinstance(n, ast.Return) and isinstance(n.value, ast.Dict)][0]
        ns2 = dict(ns); ns2['apps'] = ['App 1', 'App 2', 'App 3', 'App 4', 'App 5']; ns2['dict'] = dict
        out['LAYERS'] = eval(compile(ast.Expression(ret.value), 'x', 'eval'), {'__builtins__': {}}, ns2)
    if isinstance(node, ast.FunctionDef) and node.name == 'geometry':
        pass
out['BASE_HOLDS'] = {str(k): list(v) for k, v in out['BASE_HOLDS'].items()}
for lay in out['LAYERS'].values():
    lay['keys'] = {str(k): v for k, v in lay['keys'].items()}
json.dump(out, sys.stdout, ensure_ascii=False, indent=0)
