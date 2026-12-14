#!/usr/bin/env python3
"""
Lanternfall Engine Bundler:
  python3 build.py <scene.js> <output.html> [--title "SCENE TITLE"] [--stage "ZONE · STAGE 1"]
Validates syntax with `node --check` and bundles three.min.js + lf-engine.js + scene.js into one self-contained HTML file.
"""
import argparse
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
THREE_CANDIDATES = [
    os.path.join(HERE, "three.min.js"),
    "/home/antigravity/lanternfall/three.min.js",
]


def find_three():
    for p in THREE_CANDIDATES:
        if os.path.exists(p):
            return p
    raise FileNotFoundError("three.min.js not found in lanternfall-engine/ or /home/antigravity/lanternfall/")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scene_js", help="Path to scene script using LFEngine")
    ap.add_argument("output_html", help="Path to output self-contained HTML")
    ap.add_argument("--title", default="LANTERNFALL ENGINE SCENE")
    ap.add_argument("--stage", default="LANTERNFALL <b>&middot; ENGINE v1.0</b>")
    args = ap.parse_args()

    engine_js = os.path.join(HERE, "lf-engine.js")
    tpl_html = os.path.join(HERE, "template.html")
    three_js = find_three()

    for js in (engine_js, args.scene_js):
        res = subprocess.run(["node", "--check", js], capture_output=True, text=True)
        if res.returncode != 0:
            print(f"SYNTAX ERROR in {js}:\n{res.stderr}", file=sys.stderr)
            sys.exit(1)

    tpl = open(tpl_html, "r", encoding="utf-8").read()
    three = open(three_js, "r", encoding="utf-8").read()
    eng = open(engine_js, "r", encoding="utf-8").read()
    scn = open(args.scene_js, "r", encoding="utf-8").read()

    out = (
        tpl.replace("__TITLE__", args.title)
        .replace("__STAGE__", args.stage)
        .replace("<!--THREE_JS-->", f"<script>\n{three}\n</script>")
        .replace("<!--ENGINE_JS-->", f"<script>\n{eng}\n</script>")
        .replace("<!--SCENE_JS-->", f"<script>\n{scn}\n</script>")
    )
    os.makedirs(os.path.dirname(os.path.abspath(args.output_html)), exist_ok=True)
    open(args.output_html, "w", encoding="utf-8").write(out)
    print(f"Built {args.output_html} ({len(out):,} bytes) — OK")


if __name__ == "__main__":
    main()
