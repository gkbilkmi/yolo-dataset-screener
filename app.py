from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from PIL import Image
from starlette.requests import Request
import yaml

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config.yaml"
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def load_app_config() -> dict[str, Any]:
    if not CONFIG_PATH.exists():
        return {}
    with CONFIG_PATH.open("r", encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    return data if isinstance(data, dict) else {}


APP_CONFIG = load_app_config()
DEFAULT_ROOT = str(APP_CONFIG.get("dataset_root", "")).strip()
DEFAULT_DATASET_YAML = str(APP_CONFIG.get("dataset_yaml", "")).strip()

app = FastAPI(title="Dataset Browser")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))


def parse_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.lower() in {"1", "true", "yes", "on"}


def ensure_dir(path: Path) -> None:
    path.mkdir(parents=True, exist_ok=True)


def resolve_dataset_root(root: str | None) -> Path:
    value = (root or DEFAULT_ROOT).strip()
    path = Path(value).expanduser().resolve()
    if not path.exists() or not path.is_dir():
        raise ValueError(f"Dataset root not found: {path}")
    images_dir = path / "images"
    labels_dir = path / "labels"
    if not images_dir.is_dir() or not labels_dir.is_dir():
        raise ValueError("Dataset root must contain images/ and labels/")
    return path


def ensure_relative_path(rel: str) -> Path:
    rel_path = Path(rel)
    if rel_path.is_absolute() or ".." in rel_path.parts:
        raise ValueError("Invalid relative path")
    return rel_path


def safe_join_existing(base: Path, rel: str) -> Path:
    rel_path = ensure_relative_path(rel)
    path = base / rel_path
    resolved_base = base.resolve()
    resolved_path = path.resolve()
    if resolved_base not in resolved_path.parents and resolved_path != resolved_base:
        raise ValueError("Path escapes dataset")
    return resolved_path


def safe_join_planned(base: Path, rel: str) -> Path:
    rel_path = ensure_relative_path(rel)
    candidate = (base / rel_path).absolute()
    resolved_base = base.resolve()
    if resolved_base not in candidate.parents and candidate != resolved_base:
        raise ValueError("Path escapes dataset")
    return candidate


def discover_splits(root: Path) -> list[str]:
    return sorted([p.name for p in (root / "images").iterdir() if p.is_dir()])


def resolve_dataset_yaml(root: Path) -> Path:
    if DEFAULT_DATASET_YAML:
        configured = Path(DEFAULT_DATASET_YAML).expanduser().resolve()
        default_root = Path(DEFAULT_ROOT).expanduser().resolve() if DEFAULT_ROOT else None
        if default_root and root.resolve() == default_root:
            return configured
    return root / "dataset.yaml"


def load_class_names(root: Path) -> list[str]:
    dataset_yaml = resolve_dataset_yaml(root)
    if not dataset_yaml.exists():
        return []
    with dataset_yaml.open("r", encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    names = data.get("names", [])
    if isinstance(names, dict):
        numeric_keys = sorted((int(k), v) for k, v in names.items())
        return [str(v) for _, v in numeric_keys]
    if isinstance(names, list):
        return [str(v) for v in names]
    return []


def image_rel_to_label_rel(image_rel: str) -> str:
    return str(Path(image_rel).with_suffix(".txt"))


def parse_yolo_label_meta(label_path: Path) -> dict[str, Any]:
    class_ids: set[int] = set()
    box_count = 0
    if not label_path.exists():
        return {"exists": False, "boxCount": 0, "classIds": []}

    with label_path.open("r", encoding="utf-8", errors="ignore") as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line:
                continue
            parts = line.split()
            if len(parts) != 5:
                continue
            try:
                class_ids.add(int(parts[0]))
                box_count += 1
            except ValueError:
                continue
    return {"exists": True, "boxCount": box_count, "classIds": sorted(class_ids)}


def parse_yolo_label(label_path: Path, image_width: int, image_height: int) -> dict[str, Any]:
    boxes: list[dict[str, Any]] = []
    warnings: list[str] = []
    if not label_path.exists():
        return {"exists": False, "boxes": boxes, "warnings": warnings}

    with label_path.open("r", encoding="utf-8", errors="ignore") as f:
        for idx, raw_line in enumerate(f, 1):
            line = raw_line.strip()
            if not line:
                continue
            parts = line.split()
            if len(parts) != 5:
                warnings.append(f"Line {idx}: expected 5 fields")
                continue
            try:
                class_id = int(parts[0])
                cx, cy, w, h = map(float, parts[1:])
            except ValueError:
                warnings.append(f"Line {idx}: invalid numeric values")
                continue
            if not (0 <= cx <= 1 and 0 <= cy <= 1 and 0 < w <= 1 and 0 < h <= 1):
                warnings.append(f"Line {idx}: normalized bbox out of range")
            boxes.append(
                {
                    "classId": class_id,
                    "cx": cx,
                    "cy": cy,
                    "w": w,
                    "h": h,
                    "x": (cx - w / 2.0) * image_width,
                    "y": (cy - h / 2.0) * image_height,
                    "width": w * image_width,
                    "height": h * image_height,
                }
            )
    return {"exists": True, "boxes": boxes, "warnings": warnings}


def write_yolo_label(label_path: Path, boxes: list[dict[str, Any]]) -> None:
    ensure_dir(label_path.parent)
    if not boxes:
        if label_path.exists():
            label_path.unlink()
        return

    lines = []
    for box in boxes:
        class_id = int(box["classId"])
        cx = float(box["cx"])
        cy = float(box["cy"])
        w = float(box["w"])
        h = float(box["h"])
        values = [min(max(value, 0.0), 1.0) for value in (cx, cy, w, h)]
        lines.append(f"{class_id} {' '.join(f'{value:.6f}' for value in values)}")

    with label_path.open("w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")


def summarize_boxes(boxes: list[dict[str, Any]], class_names: list[str]) -> dict[str, Any]:
    class_ids = sorted({int(box["classId"]) for box in boxes})
    class_labels = [class_names[i] if 0 <= i < len(class_names) else f"class {i}" for i in class_ids]
    return {"boxCount": len(boxes), "classIds": class_ids, "classLabels": class_labels}


def get_image_size(image_path: Path) -> tuple[int, int]:
    with Image.open(image_path) as img:
        return img.size


def summarize_image_light(root: Path, split: str, image_path: Path, class_names: list[str]) -> dict[str, Any]:
    images_dir = root / "images" / split
    rel = str(image_path.relative_to(images_dir))
    label_path = safe_join_planned(root / "labels" / split, image_rel_to_label_rel(rel))
    parsed = parse_yolo_label_meta(label_path)
    class_ids = parsed["classIds"]
    class_labels = [class_names[i] if 0 <= i < len(class_names) else f"class {i}" for i in class_ids]
    return {
        "id": f"{split}/{rel}",
        "split": split,
        "rel": rel,
        "filename": image_path.name,
        "imageUrl": f"/image?root={root}&split={split}&rel={rel}",
        "labelRel": image_rel_to_label_rel(rel),
        "hasLabel": label_path.exists(),
        "boxCount": parsed["boxCount"],
        "classIds": class_ids,
        "classLabels": class_labels,
        "width": 0,
        "height": 0,
    }


def summarize_image(root: Path, split: str, image_path: Path, class_names: list[str]) -> dict[str, Any]:
    images_dir = root / "images" / split
    rel = str(image_path.relative_to(images_dir))
    label_path = safe_join_planned(root / "labels" / split, image_rel_to_label_rel(rel))
    width, height = get_image_size(image_path)
    parsed = parse_yolo_label(label_path, width, height)
    class_ids = sorted({box["classId"] for box in parsed["boxes"]})
    class_labels = [class_names[i] if 0 <= i < len(class_names) else f"class {i}" for i in class_ids]
    return {
        "id": f"{split}/{rel}",
        "split": split,
        "rel": rel,
        "filename": image_path.name,
        "imageUrl": f"/image?root={root}&split={split}&rel={rel}",
        "labelRel": image_rel_to_label_rel(rel),
        "hasLabel": label_path.exists(),
        "boxCount": len(parsed["boxes"]),
        "classIds": class_ids,
        "classLabels": class_labels,
        "width": width,
        "height": height,
    }


def iter_images(root: Path, split: str):
    images_dir = root / "images" / split
    if not images_dir.is_dir():
        return
    for dirpath, _, filenames in os.walk(images_dir):
        for filename in sorted(filenames):
            if Path(filename).suffix.lower() not in IMAGE_EXTENSIONS:
                continue
            yield Path(dirpath) / filename


_IMAGE_INDEX_CACHE: dict[str, list[dict[str, Any]]] = {}


def invalidate_image_index(root: Path) -> None:
    _IMAGE_INDEX_CACHE.pop(str(root.resolve()), None)


def build_image_index(dataset_root: Path) -> list[dict[str, Any]]:
    class_names = load_class_names(dataset_root)
    items: list[dict[str, Any]] = []
    for split in discover_splits(dataset_root):
        for image_path in iter_images(dataset_root, split) or []:
            items.append(summarize_image_light(dataset_root, split, image_path, class_names))
    items.sort(key=lambda x: (x["split"], x["rel"]))
    return items


def get_image_index(dataset_root: Path) -> list[dict[str, Any]]:
    key = str(dataset_root.resolve())
    cached = _IMAGE_INDEX_CACHE.get(key)
    if cached is not None:
        return cached
    items = build_image_index(dataset_root)
    _IMAGE_INDEX_CACHE[key] = items
    return items


def move_pair_to_pending(root: Path, split: str, rel: str) -> dict[str, Any]:
    image_src = safe_join_existing(root / "images" / split, rel)
    label_rel = image_rel_to_label_rel(rel)
    label_src = safe_join_planned(root / "labels" / split, label_rel)
    image_dst = safe_join_planned(root / "pending" / "images" / split, rel)
    label_dst = safe_join_planned(root / "pending" / "labels" / split, label_rel)
    ensure_dir(image_dst.parent)
    ensure_dir(label_dst.parent)
    if image_dst.exists() or label_dst.exists():
        raise FileExistsError("Pending target already exists")
    image_src.rename(image_dst)
    if label_src.exists():
        label_src.rename(label_dst)
    return {"image": str(image_dst), "label": str(label_dst) if label_dst.exists() else None}


def delete_pair(root: Path, split: str, rel: str) -> dict[str, Any]:
    image_path = safe_join_existing(root / "images" / split, rel)
    label_path = safe_join_planned(root / "labels" / split, image_rel_to_label_rel(rel))
    image_path.unlink()
    label_deleted = False
    if label_path.exists():
        label_path.unlink()
        label_deleted = True
    return {"imageDeleted": True, "labelDeleted": label_deleted}


def root_or_400(root: str | None) -> Path:
    try:
        return resolve_dataset_root(root)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/", response_class=HTMLResponse)
def index(request: Request):
    return templates.TemplateResponse("index.html", {"request": request, "default_root": DEFAULT_ROOT})


@app.get("/api/dataset")
def api_dataset(root: str | None = None):
    dataset_root = root_or_400(root)
    splits = discover_splits(dataset_root)
    class_names = load_class_names(dataset_root)
    index = get_image_index(dataset_root)
    image_count = len(index)
    label_count = 0
    for split in splits:
        labels_dir = dataset_root / "labels" / split
        if labels_dir.is_dir():
            label_count += sum(1 for _ in labels_dir.rglob("*.txt"))
    return {
        "root": str(dataset_root),
        "splits": splits,
        "classes": [{"id": i, "name": name} for i, name in enumerate(class_names)],
        "counts": {"images": image_count, "labels": label_count},
    }


@app.get("/api/images")
def api_images(
    root: str | None = None,
    split: str = "all",
    query: str = "",
    classId: str | None = None,
    hasLabel: str | None = None,
    page: int = 1,
    pageSize: int = Query(default=100, le=500),
):
    dataset_root = root_or_400(root)
    query = query.strip().lower()
    class_filter = int(classId) if classId not in (None, "") else None
    page = max(page, 1)

    items = list(get_image_index(dataset_root))
    if split != "all":
        items = [item for item in items if item["split"] == split]
    if query:
        items = [item for item in items if query in item["filename"].lower() or query in item["rel"].lower()]
    if hasLabel is not None:
        want_label = parse_bool(hasLabel)
        items = [item for item in items if item["hasLabel"] == want_label]
    if class_filter is not None:
        items = [item for item in items if class_filter in item["classIds"]]

    total = len(items)
    start = (page - 1) * pageSize
    end = start + pageSize
    return {"items": items[start:end], "page": page, "pageSize": pageSize, "total": total}


@app.get("/api/image")
def api_image(root: str | None = None, split: str = "", rel: str = ""):
    dataset_root = root_or_400(root)
    try:
        image_path = safe_join_existing(dataset_root / "images" / split, rel)
        width, height = get_image_size(image_path)
        label_path = safe_join_planned(dataset_root / "labels" / split, image_rel_to_label_rel(rel))
        parsed = parse_yolo_label(label_path, width, height)
        class_names = load_class_names(dataset_root)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Image not found") from exc

    for box in parsed["boxes"]:
        class_id = box["classId"]
        box["className"] = class_names[class_id] if 0 <= class_id < len(class_names) else f"class {class_id}"

    return {
        "image": {"split": split, "rel": rel, "url": f"/image?root={dataset_root}&split={split}&rel={rel}", "width": width, "height": height},
        "label": parsed,
    }


@app.get("/image")
def image_file(root: str | None = None, split: str = "", rel: str = ""):
    dataset_root = root_or_400(root)
    try:
        image_path = safe_join_existing(dataset_root / "images" / split, rel)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Image not found") from exc
    return FileResponse(image_path)


@app.post("/api/image/annotations")
async def api_image_annotations(request: Request):
    payload = await request.json()
    dataset_root = root_or_400(payload.get("root"))
    split = str(payload.get("split", "")).strip()
    rel = str(payload.get("rel", "")).strip()
    boxes = payload.get("boxes") or []
    if not isinstance(boxes, list):
        raise HTTPException(status_code=400, detail="boxes must be a list")

    try:
        image_path = safe_join_existing(dataset_root / "images" / split, rel)
        image_width, image_height = get_image_size(image_path)
        label_path = safe_join_planned(dataset_root / "labels" / split, image_rel_to_label_rel(rel))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="Image not found") from exc

    normalized_boxes: list[dict[str, Any]] = []
    for idx, box in enumerate(boxes, 1):
        try:
            class_id = int(box["classId"])
            cx = float(box["cx"])
            cy = float(box["cy"])
            w = float(box["w"])
            h = float(box["h"])
        except (KeyError, TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail=f"Invalid bbox at index {idx}") from exc
        if not (0 <= cx <= 1 and 0 <= cy <= 1 and 0 < w <= 1 and 0 < h <= 1):
            raise HTTPException(status_code=400, detail=f"BBox out of range at index {idx}")
        normalized_boxes.append({"classId": class_id, "cx": cx, "cy": cy, "w": w, "h": h})

    write_yolo_label(label_path, normalized_boxes)
    invalidate_image_index(dataset_root)
    class_names = load_class_names(dataset_root)
    summary = summarize_boxes(normalized_boxes, class_names)
    parsed = parse_yolo_label(label_path, image_width, image_height) if normalized_boxes else {"exists": False, "boxes": [], "warnings": []}
    for box in parsed["boxes"]:
        class_id = box["classId"]
        box["className"] = class_names[class_id] if 0 <= class_id < len(class_names) else f"class {class_id}"

    return {
        "labelRel": image_rel_to_label_rel(rel),
        "exists": bool(normalized_boxes),
        **summary,
        "label": parsed,
    }


@app.post("/api/actions/delete")
async def api_delete(request: Request):
    payload = await request.json()
    dataset_root = root_or_400(payload.get("root"))
    results = []
    for item in payload.get("items") or []:
        split = str(item.get("split", "")).strip()
        rel = str(item.get("rel", "")).strip()
        try:
            result = delete_pair(dataset_root, split, rel)
            results.append({"split": split, "rel": rel, "ok": True, **result})
        except Exception as exc:
            results.append({"split": split, "rel": rel, "ok": False, "error": str(exc)})
    if any(item["ok"] for item in results):
        invalidate_image_index(dataset_root)
    return {"results": results}


@app.post("/api/actions/move-to-pending")
async def api_move_to_pending(request: Request):
    payload = await request.json()
    dataset_root = root_or_400(payload.get("root"))
    results = []
    for item in payload.get("items") or []:
        split = str(item.get("split", "")).strip()
        rel = str(item.get("rel", "")).strip()
        try:
            result = move_pair_to_pending(dataset_root, split, rel)
            results.append({"split": split, "rel": rel, "ok": True, **result})
        except Exception as exc:
            results.append({"split": split, "rel": rel, "ok": False, "error": str(exc)})
    if any(item["ok"] for item in results):
        invalidate_image_index(dataset_root)
    return {"results": results}


@app.exception_handler(HTTPException)
async def http_exception_handler(_: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"error": exc.detail})
