# YOLO Dataset Screener

**YOLO 数据集筛选器** — Web-based QA for YOLO detection datasets on Windows and Linux.

[![Python](https://img.shields.io/badge/Python-3.10+-3776AB?style=flat-square&logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat-square&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![YOLO](https://img.shields.io/badge/Format-YOLO-FF6B35?style=flat-square)](https://docs.ultralytics.com/datasets/detect/)

[中文](#中文) · [English](#english)

---

<a id="中文"></a>

## 中文

### 概述

面向 **YOLO 格式**（`images/` + `labels/` 成对 `.txt`）目标检测数据集的 Web 可视化编辑工具。通过浏览器完成样本筛选、bbox可视化与标注修正、批量暂存与删除；兼容 Ultralytics（YOLOv5 / v8 / v11/ 26）标准目录布局。以 FastAPI 提供轻量 Web 服务，**在数据所在主机**完成筛选、可视化与修订，无需来回传输数据集。

### 功能

| 模块 | 说明 |
|------|------|
| 筛选 | 按 split、类别、文件名、标签有无过滤样本 |
| 可视化 | 缩略图网格 + SVG 边界框叠加，按类别着色 |
| 标注编辑 | 全屏模式下绘制、移动、缩放框，修改类别，写回 YOLO txt |
| Pending 暂存 | 批量将 image + label 成对移至 `pending/`，与主集隔离 |
| 批量删除 | 成对删除图片及对应标签文件 |
| 类别映射 | 从 `dataset.yaml` 读取 `names` |

### 数据目录

```
dataset_root/
├── images/{split}/
├── labels/{split}/          # 与图片同名，YOLO 归一化格式 (class cx cy w h)
├── pending/                 # 自动创建
│   ├── images/{split}/
│   └── labels/{split}/
└── dataset.yaml             # 可选
```

### 安装与运行

```bash
pip install -r requirements.txt
```

复制配置模板并填写本机路径：

```bash
cp config.yaml.example config.yaml   # Linux / macOS
# copy config.yaml.example config.yaml   # Windows
```

`config.yaml` 示例：

```yaml
# Windows
dataset_root: E:\workspace\fish\fish
dataset_yaml: E:\workspace\fish\fish\fish.yaml

# Linux
# dataset_root: /data/new/fish/dataset0319
# dataset_yaml: /data/new/fish/dataset0319/dataset.yaml
```

```bash
python check.py                                              # 可选
python -m uvicorn app:app --host 0.0.0.0 --port 5000 --reload
```

| 环境 | 访问地址 |
|------|----------|
| 本机 | http://127.0.0.1:5000 |
| 远程服务器 | http://\<server-ip\>:5000（需 `--host 0.0.0.0`） |

界面左侧可临时切换数据集路径，无需重启服务。

### 快捷键

| 按键 | 功能 |
|------|------|
| `A` / `D` | 全屏预览下切换上一张 / 下一张 |
| `Delete` | 全屏预览下删除选中的边界框 |
| `Esc` | 关闭全屏预览 / 取消拖拽 |

---

<a id="english"></a>

## English

### Overview

A web-based visualization and editing tool for **YOLO-format** detection datasets (`images/` + paired `labels/` `.txt`). Filter samples, visualize bounding boxes, edit annotations, batch-stage to `pending/`, or delete pairs in the browser — compatible with Ultralytics layout (YOLOv5 / v8 / v11). A lightweight FastAPI service runs **on the host where data lives**, so filtering, visualization, and edits require no dataset transfer.

### Features

| Module | Description |
|--------|-------------|
| Filter | By split, class, filename, label presence |
| Visualize | Thumbnail grid + SVG bbox overlay, colored by class |
| Edit | Draw, move, resize boxes; change class; write back YOLO txt |
| Pending | Batch-move image + label pairs to `pending/`, isolated from main set |
| Delete | Remove image and matching label file together |
| Classes | Loaded from `dataset.yaml` `names` |

### Dataset layout

```
dataset_root/
├── images/{split}/
├── labels/{split}/          # same basename, YOLO normalized (class cx cy w h)
├── pending/
│   ├── images/{split}/
│   └── labels/{split}/
└── dataset.yaml             # optional
```

### Install & run

```bash
pip install -r requirements.txt
```

Copy the config template and set your paths:

```bash
cp config.yaml.example config.yaml   # Linux / macOS
# copy config.yaml.example config.yaml   # Windows
```

`config.yaml`:

```yaml
# Windows
dataset_root: E:\workspace\fish\fish
dataset_yaml: E:\workspace\fish\fish\fish.yaml

# Linux
# dataset_root: /data/new/fish/dataset0319
# dataset_yaml: /data/new/fish/dataset0319/dataset.yaml
```

```bash
python check.py                                              # optional
python -m uvicorn app:app --host 0.0.0.0 --port 5000 --reload
```

| Environment | URL |
|-------------|-----|
| Local | http://127.0.0.1:5000 |
| Remote server | http://\<server-ip\>:5000 (`--host 0.0.0.0` required) |

Dataset path can be changed in the UI without restart.

### Shortcuts

| Key | Action |
|-----|--------|
| `A` / `D` | Previous / next image (fullscreen preview) |
| `Delete` | Delete selected bbox (fullscreen preview) |
| `Esc` | Close fullscreen preview / cancel drag |
