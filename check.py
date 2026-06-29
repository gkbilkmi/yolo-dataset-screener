"""Validate config.yaml and dataset_browser app wiring."""
from __future__ import annotations

import sys
from pathlib import Path

import yaml


def main() -> int:
    base = Path(__file__).resolve().parent
    config_path = base / "config.yaml"
    checks: list[tuple[str, bool, str]] = []

    def record(name: str, ok: bool, detail: str = "") -> None:
        checks.append((name, ok, detail))

    record("config.yaml exists", config_path.exists(), str(config_path))
    if not config_path.exists():
        _print_results(checks)
        return 1

    with config_path.open(encoding="utf-8") as f:
        cfg = yaml.safe_load(f) or {}

    root = Path(str(cfg.get("dataset_root", "")).strip())
    yaml_path = Path(str(cfg.get("dataset_yaml", "")).strip())

    record("dataset_root configured", bool(str(root)), str(root))
    record("dataset_yaml configured", bool(str(yaml_path)), str(yaml_path))
    record("dataset_root exists", root.exists(), str(root))
    record("dataset_root is dir", root.is_dir() if root.exists() else False)
    record("images/ exists", (root / "images").is_dir() if root.exists() else False)
    record("labels/ exists", (root / "labels").is_dir() if root.exists() else False)
    record("dataset_yaml exists", yaml_path.exists(), str(yaml_path))

    if yaml_path.exists():
        with yaml_path.open(encoding="utf-8") as f:
            data = yaml.safe_load(f) or {}
        names = data.get("names", [])
        if isinstance(names, dict):
            names = [names[k] for k in sorted(names, key=lambda x: int(x))]
        record("dataset_yaml has names", bool(names), f"{len(names)} classes")

    try:
        from app import (
            DEFAULT_DATASET_YAML,
            DEFAULT_ROOT,
            discover_splits,
            load_class_names,
            resolve_dataset_root,
        )

        record("app imports", True)
        record("app DEFAULT_ROOT matches config", DEFAULT_ROOT == str(root), DEFAULT_ROOT)
        record(
            "app DEFAULT_DATASET_YAML matches config",
            DEFAULT_DATASET_YAML == str(yaml_path),
            DEFAULT_DATASET_YAML,
        )
        dataset_root = resolve_dataset_root(None)
        splits = discover_splits(dataset_root)
        names = load_class_names(dataset_root)
        record("resolve_dataset_root", True, str(dataset_root))
        record("discover_splits", bool(splits), ", ".join(splits))
        record("load_class_names", bool(names), f"{len(names)} classes")
    except Exception as exc:
        record("app imports", False, str(exc))

    return _print_results(checks)


def _print_results(checks: list[tuple[str, bool, str]]) -> int:
    for name, ok, detail in checks:
        status = "PASS" if ok else "FAIL"
        extra = f" ({detail})" if detail else ""
        print(f"[{status}] {name}{extra}")

    failed = sum(1 for _, ok, _ in checks if not ok)
    total = len(checks)
    print("---")
    print(f"Result: {total - failed}/{total} passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
