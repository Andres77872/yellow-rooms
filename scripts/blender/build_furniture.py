# Yellow Rooms — furniture asset pipeline, legacy entry point.
#
# Exports native furniture from assets-src/library/Yellow Rooms.blend through
# build_pack.py. Both commands also write public/models/furniture/manifest.json.
#
#   blender --background --factory-startup --python scripts/blender/build_furniture.py
#   blender --background --factory-startup --python scripts/blender/build_pack.py -- furniture
#
# Optional positional args after `--`:
#   -- <glbOutDir> <blendOut> <previewPng>
# <blendOut> optionally saves a pack copy at a new path.
# `-` skips a positional slot (e.g. `-- <glbOutDir> - <previewPng>`).
# YR_SKIP_PREVIEW=1 skips the Cycles contact sheet.

import os
import sys

sys.dont_write_bytecode = True  # no scripts/blender/__pycache__ in the tree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_pack  # noqa: E402

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
args = ["furniture"]
for flag, value in zip(("--out", "--blend", "--preview"), ARGV):
    if value != "-":
        args += [flag, value]
build_pack.run(args)
