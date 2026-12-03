# 層1のManimの検査（#1963 段1、S1・S2）

開発時の評価資料であり、配布対象に含めない。このrepositoryは実装言語をTypeScriptへ集約しているので（`.agent-skill-chain/project/rules/code-quality.json`、`scripts/check_source_quality.ts`）、Manim（Python）を動かす層1の検査を`.py`のfileとしては置かず、次のcode blockを原文として置く。[layer1.mjs](layer1.mjs)が、このfileの最初の`python`のcode blockをそのまま取り出して、層1の出力先の`.tools/check_manim.py`へ書き、container（`asc-1963-prod:1`、`--network none`）の`/opt/m`へ読取り専用で載せて、`/opt/manim/bin/python -I /opt/m/check_manim.py <S1|S2> /p /out`で実行する。このfileのsha256は[../config/layer1.json](../config/layer1.json)の`tools`に固定する。

場面を低画質で、全部の動きを含めて動画に描き（Cairo）、描き終えた時点の`scene.mobjects`（とその子孫）と動画（`ffprobe`）を調べる。checkと閾値は[../config/decision-criteria.md](../config/decision-criteria.md)。

```python
# #1963 stage 1, layer 1 for S1 and S2 (inside the container asc-1963-prod:1, --network none): renders the trial's Manim
# scene to a low-quality movie (the real Cairo renderer, every animation played) and checks the final state of the scene
# (scene.mobjects after render) and the movie (ffprobe). No model, no LaTeX in the image.
# Usage: /opt/manim/bin/python -I check_manim.py <fixture S1|S2> <project dir (read-only)> <out dir>
import json, math, os, re, shutil, subprocess, sys, time, traceback, importlib.util, unicodedata

fixture, project, out = sys.argv[1:4]
W = '/tmp/w'
result = {'fixture': fixture, 'checks': {}, 'observations': {}, 'error': None}
CHECKS = {
    'S1': ['runs', 'movie', 'axes', 'graph', 'dot', 'pointLabel', 'formulaLabel', 'inFrame'],
    'S2': ['runs', 'movie', 'arrowStart', 'arrowTip', 'gridSheared', 'resultLabel', 'inFrame'],
}
ENTRY = {'S1': ('scenes/parabola.py', 'ParabolaScene'), 'S2': ('scenes/shear.py', 'ShearScene')}


def put(i, ok, **detail):
    result['checks'][i] = {'pass': bool(ok), 'detail': detail}


def norm(s):
    return re.sub(r'\s+', '', unicodedata.normalize('NFC', s)) if isinstance(s, str) else None


def main():
    shutil.copytree(project, W, ignore=shutil.ignore_patterns('.git', 'node_modules'))
    os.chdir(W)
    import numpy as np
    from manim import config, tempconfig, Text, Axes, NumberPlane, Dot, Arrow, Vector, ParametricFunction, VMobject, Mobject
    rel, cls = ENTRY[fixture]
    f = os.path.join(W, rel)
    if not os.path.exists(f):
        raise RuntimeError('missing ' + rel)
    spec = importlib.util.spec_from_file_location('trial_scene', f)
    mod = importlib.util.module_from_spec(spec)
    sys.path.insert(0, os.path.dirname(f))
    spec.loader.exec_module(mod)
    Scene = getattr(mod, cls, None)
    if Scene is None:
        raise RuntimeError(cls + ' is not defined')
    media = '/tmp/media'
    with tempconfig({'quality': 'low_quality', 'media_dir': media, 'disable_caching': True, 'write_to_movie': True,
                     'output_file': 'out', 'verbosity': 'ERROR', 'progress_bar': 'none'}):
        scene = Scene()
        t0 = time.time()
        scene.render()
        result['observations']['renderSec'] = round(time.time() - t0, 2)
        fw, fh = config.frame_width, config.frame_height
    put('runs', True)
    movies = [os.path.join(d, n) for d, _, ns in os.walk(media) for n in ns if n.endswith('.mp4') and 'partial' not in d]
    dur = None
    if movies:
        p = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', movies[0]], capture_output=True, text=True)
        try:
            dur = float(p.stdout.strip())
        except ValueError:
            dur = None
    put('movie', dur is not None and dur >= 1.0, durationSec=dur, files=len(movies))
    fam = []
    for m in scene.mobjects:
        fam.extend(m.get_family())
    texts = [m for m in fam if isinstance(m, Text)]
    result['observations']['texts'] = [m.text for m in texts][:20]
    result['observations']['types'] = sorted({type(m).__name__ for m in fam})[:40]

    def inside(m):
        if not len(m.get_all_points()):
            return True
        lo, hi = m.get_critical_point((-1, -1, 0)), m.get_critical_point((1, 1, 0))
        return lo[0] >= -fw / 2 - 1e-3 and hi[0] <= fw / 2 + 1e-3 and lo[1] >= -fh / 2 - 1e-3 and hi[1] <= fh / 2 + 1e-3

    if fixture == 'S1':
        axes = [m for m in fam if isinstance(m, Axes)]
        ax = axes[0] if axes else None
        def rng(a):
            return [float(x) for x in list(a)[:3]] if a is not None else None
        xr, yr = (rng(getattr(ax, 'x_range', None)), rng(getattr(ax, 'y_range', None))) if ax else (None, None)
        put('axes', ax is not None and xr == [-3.0, 3.0, 1.0] and yr == [0.0, 9.0, 1.0], x_range=xr, y_range=yr, count=len(axes))
        best = None
        if ax is not None:
            for g in [m for m in fam if isinstance(m, ParametricFunction)]:
                pts = g.get_anchors()  # points on the curve, not the Bezier handles (review r1)
                if not len(pts):
                    continue
                cs = np.array([ax.p2c(p) for p in pts[::max(1, len(pts) // 200)]])
                err = float(np.max(np.abs(cs[:, 1] - cs[:, 0] ** 2)))
                span = (float(cs[:, 0].min()), float(cs[:, 0].max()))
                if best is None or err < best[0]:
                    best = (err, span)
        put('graph', best is not None and best[0] <= 0.05 and best[1][0] <= -2.95 and best[1][1] >= 2.95,
            maxError=None if best is None else round(best[0], 4), xSpan=None if best is None else [round(v, 3) for v in best[1]])
        dots = [d for d in fam if isinstance(d, Dot)]
        dot = None
        if ax is not None:
            for d in dots:
                c = ax.p2c(d.get_center())
                if abs(c[0] - 2) <= 0.05 and abs(c[1] - 4) <= 0.05:
                    dot = d
        put('dot', dot is not None, dots=len(dots))
        lab = [t for t in texts if norm(t.text) == '(2,4)']
        near = [t for t in lab if dot is not None and np.linalg.norm(t.get_center() - dot.get_center()) <= 1.0]
        put('pointLabel', len(near) > 0, labels=len(lab))
        form = [t for t in texts if norm(t.text) == 'y=x²']
        put('formulaLabel', len(form) > 0)
        keys = [m for m in [ax, dot] + near[:1] + form[:1] if m is not None]
        put('inFrame', len(keys) == 4 and all(inside(m) for m in keys))
    else:
        arrows = [m for m in fam if isinstance(m, (Arrow, Vector))]
        tips = [(m, m.get_start(), m.get_end()) for m in arrows]
        result['observations']['arrows'] = [[[round(float(v), 3) for v in s[:2]], [round(float(v), 3) for v in e[:2]]] for _, s, e in tips][:10]
        hit = [x for x in tips if abs(x[2][0] - 3) <= 0.05 and abs(x[2][1] - 2) <= 0.05]
        put('arrowTip', len(hit) > 0)
        put('arrowStart', any(abs(s[0]) <= 0.05 and abs(s[1]) <= 0.05 for _, s, _ in hit))
        planes = [m for m in fam if isinstance(m, NumberPlane)]
        sheared = False
        for p in planes:
            try:
                ya = p.get_y_axis()
                s, e = ya.get_start(), ya.get_end()
                if abs(s[0] - s[1]) <= 0.05 and abs(e[0] - e[1]) <= 0.05 and abs(e[1] - s[1]) > 1:
                    sheared = True
            except Exception:
                pass
        put('gridSheared', sheared, planes=len(planes))
        lab = [t for t in texts if norm(t.text) == 'Av=(3,2)']
        put('resultLabel', len(lab) > 0)
        keys = [x[0] for x in hit[:1]] + lab[:1]
        put('inFrame', len(keys) == 2 and all(inside(m) for m in keys))


t0 = time.time()
try:
    main()
except BaseException as e:  # a scene that raises, exits or is interrupted is a failed trial
    result['error'] = ''.join(traceback.format_exception(e))[-2000:]
for i in CHECKS[fixture]:
    if i not in result['checks']:
        put(i, False, error=(result['error'] or 'not reached')[-300:])
result['wallMs'] = int((time.time() - t0) * 1000)
with open(os.path.join(out, 'result.json'), 'w') as fh:
    json.dump(result, fh, ensure_ascii=False, indent=1, default=str)
```
