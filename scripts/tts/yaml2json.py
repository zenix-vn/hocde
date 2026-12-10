"""Gộp mọi bài học content/**/*.yaml (trừ _course.yaml) thành một mảng JSON in ra stdout."""
import json, pathlib, sys
import yaml

root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "content")
lessons = [yaml.safe_load(p.read_text(encoding="utf-8")) for p in sorted(root.glob("*/*/**/*.yaml")) if not p.name.startswith("_")]
json.dump([l for l in lessons if isinstance(l, dict)], sys.stdout, ensure_ascii=False)
