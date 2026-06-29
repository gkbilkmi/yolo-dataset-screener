const state = {
  root: '',
  dataset: null,
  items: [],
  selectedIds: new Set(),
  activeItem: null,
  annotation: null,
  selectedBoxIndex: null,
  dragState: null,
  isDirty: false,
  isSavingAnnotation: false,
  page: 1,
  pageSize: 20,
  total: 0,
};

const rootInput = document.getElementById('rootInput');
const splitSelect = document.getElementById('splitSelect');
const queryInput = document.getElementById('queryInput');
const classSelect = document.getElementById('classSelect');
const hasLabelCheckbox = document.getElementById('hasLabelCheckbox');
const loadBtn = document.getElementById('loadBtn');
const moveBtn = document.getElementById('moveBtn');
const deleteBtn = document.getElementById('deleteBtn');
const datasetSummary = document.getElementById('datasetSummary');
const selectionSummary = document.getElementById('selectionSummary');
const listInfo = document.getElementById('listInfo');
const grid = document.getElementById('grid');
const detailEmpty = document.getElementById('detailEmpty');
const detailContent = document.getElementById('detailContent');
const previewImage = document.getElementById('previewImage');
const previewWrap = document.getElementById('previewWrap');
const previewModal = document.getElementById('previewModal');
const previewModalOverlay = document.getElementById('previewModalOverlay');
const modalBboxStatus = document.getElementById('modalBboxStatus');
const previewModalClose = document.getElementById('previewModalClose');
const fullscreenBtn = document.getElementById('fullscreenBtn');
const overlay = document.getElementById('overlay');
const metaFilename = document.getElementById('metaFilename');
const metaSplit = document.getElementById('metaSplit');
const metaSize = document.getElementById('metaSize');
const metaLabel = document.getElementById('metaLabel');
const metaBoxCount = document.getElementById('metaBoxCount');
const bboxList = document.getElementById('bboxList');
const bboxStatus = document.getElementById('bboxStatus');
const addBboxBtn = document.getElementById('addBboxBtn');
const deleteBboxBtn = document.getElementById('deleteBboxBtn');
const modalClassWrap = document.getElementById('modalClassWrap');
const modalClassSelect = document.getElementById('modalClassSelect');
const saveBboxBtn = document.getElementById('saveBboxBtn');
const prevPageBtn = document.getElementById('prevPageBtn');
const nextPageBtn = document.getElementById('nextPageBtn');
const pageInfo = document.getElementById('pageInfo');
const pageJumpInput = document.getElementById('pageJumpInput');
const pageSizeSelect = document.getElementById('pageSizeSelect');
const selectPageBtn = document.getElementById('selectPageBtn');

const colors = ['#ef4444', '#22c55e', '#3b82f6', '#eab308', '#a855f7', '#14b8a6', '#f97316'];
const annotationCache = new Map();
let renderRaf = null;
let activeItemRequest = 0;

function scheduleRenderActiveAnnotation() {
  if (renderRaf) {
    return;
  }
  renderRaf = requestAnimationFrame(() => {
    renderRaf = null;
    renderActiveAnnotation();
  });
}

function clearAnnotationCache() {
  annotationCache.clear();
}

function cacheAnnotation(itemId, data) {
  annotationCache.set(itemId, cloneAnnotation(data));
}

async function fetchAnnotation(item) {
  const cached = annotationCache.get(item.id);
  if (cached) {
    return cloneAnnotation(cached);
  }
  const data = await fetchJson(`/api/image?${qs({ root: state.root, split: item.split, rel: item.rel })}`);
  cacheAnnotation(item.id, data);
  return cloneAnnotation(data);
}

function prefetchNeighborAnnotations(index) {
  [index - 1, index + 1].forEach((neighborIndex) => {
    if (neighborIndex < 0 || neighborIndex >= state.items.length) {
      return;
    }
    const item = state.items[neighborIndex];
    if (annotationCache.has(item.id)) {
      return;
    }
    fetchJson(`/api/image?${qs({ root: state.root, split: item.split, rel: item.rel })}`)
      .then((data) => cacheAnnotation(item.id, data))
      .catch(() => {});
  });
}

function qs(params) {
  return new URLSearchParams(params).toString();
}

async function fetchJson(url, options) {
  const res = await fetch(url, options);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || '请求失败');
  }
  return data;
}

function updateSelectionSummary() {
  selectionSummary.textContent = `已选 ${state.selectedIds.size} 张`;
  const disabled = state.selectedIds.size === 0;
  moveBtn.disabled = disabled;
  deleteBtn.disabled = disabled;
  if (state.items.length && state.items.every((item) => state.selectedIds.has(item.id))) {
    selectPageBtn.textContent = '取消全选当前页';
  } else {
    selectPageBtn.textContent = '全选当前页';
  }
}

function renderDatasetSummary() {
  if (!state.dataset) {
    datasetSummary.textContent = '';
    return;
  }
  datasetSummary.textContent = [
    `root: ${state.dataset.root}`,
    `splits: ${state.dataset.splits.join(', ')}`,
    `images: ${state.dataset.counts.images}`,
    `labels: ${state.dataset.counts.labels}`,
  ].join('\n');
}

function renderClassOptions() {
  classSelect.innerHTML = '<option value="">全部</option>';
  (state.dataset?.classes || []).forEach((item) => {
    const option = document.createElement('option');
    option.value = String(item.id);
    option.textContent = `${item.id}: ${item.name}`;
    classSelect.appendChild(option);
  });
}

function renderSplitOptions() {
  splitSelect.innerHTML = '<option value="all">all</option>';
  (state.dataset?.splits || []).forEach((split) => {
    const option = document.createElement('option');
    option.value = split;
    option.textContent = split;
    splitSelect.appendChild(option);
  });
}

function renderGrid() {
  grid.innerHTML = '';
  const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
  const activeClassLabel = classSelect.value ? ` | 类别 ${classSelect.value}` : '';
  listInfo.textContent = `当前 ${state.items.length} 张 / 总共 ${state.total} 张${activeClassLabel}`;
  pageInfo.textContent = `${state.page} / ${totalPages}`;
  prevPageBtn.disabled = state.page <= 1;
  nextPageBtn.disabled = state.page >= totalPages;
  state.items.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'card' + (state.selectedIds.has(item.id) ? ' selected' : '');

    const img = document.createElement('img');
    img.src = item.imageUrl;
    img.loading = 'lazy';

    const body = document.createElement('div');
    body.className = 'card-body';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = state.selectedIds.has(item.id);
    checkbox.addEventListener('click', (event) => {
      event.stopPropagation();
    });
    checkbox.addEventListener('change', () => {
      toggleSelection(item.id);
    });

    const filename = document.createElement('div');
    filename.className = 'filename';
    filename.textContent = item.filename;

    const split = document.createElement('div');
    split.textContent = `${item.split} · ${item.boxCount} boxes`;

    const badges = document.createElement('div');
    badges.className = 'badges';
    (item.classLabels || []).slice(0, 4).forEach((label) => {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = label;
      badges.appendChild(badge);
    });

    body.appendChild(checkbox);
    body.appendChild(filename);
    body.appendChild(split);
    body.appendChild(badges);
    card.appendChild(img);
    card.appendChild(body);
    card.addEventListener('click', () => {
      setActiveItem(item);
    });
    grid.appendChild(card);
  });
}

function toggleSelection(id) {
  if (state.selectedIds.has(id)) {
    state.selectedIds.delete(id);
  } else {
    state.selectedIds.add(id);
  }
  renderGrid();
  updateSelectionSummary();
}

function toggleSelectCurrentPage() {
  if (!state.items.length) {
    return;
  }
  const allSelected = state.items.every((item) => state.selectedIds.has(item.id));
  if (allSelected) {
    state.items.forEach((item) => state.selectedIds.delete(item.id));
  } else {
    state.items.forEach((item) => state.selectedIds.add(item.id));
  }
  renderGrid();
  updateSelectionSummary();
}

function getActiveIndex() {
  if (!state.activeItem) {
    return -1;
  }
  return state.items.findIndex((item) => item.id === state.activeItem.id);
}

function cloneAnnotation(data) {
  return {
    image: { ...data.image },
    label: {
      exists: data.label.exists,
      warnings: [...(data.label.warnings || [])],
      boxes: (data.label.boxes || []).map((box) => ({ ...box })),
    },
  };
}

function classNameForId(classId) {
  const cls = (state.dataset?.classes || []).find((item) => item.id === classId);
  return cls?.name || `class ${classId}`;
}

function getSelectedBox() {
  if (!state.annotation || state.selectedBoxIndex === null) {
    return null;
  }
  return state.annotation.label.boxes[state.selectedBoxIndex] || null;
}

function hasPendingClass() {
  return (state.annotation?.label.boxes || []).some((box) => box.pendingClass);
}

function syncBoxNorm(box, image) {
  box.cx = (box.x + box.width / 2) / image.width;
  box.cy = (box.y + box.height / 2) / image.height;
  box.w = box.width / image.width;
  box.h = box.height / image.height;
}

function clampBox(box, image) {
  const minSize = 4;
  box.width = Math.max(minSize, box.width);
  box.height = Math.max(minSize, box.height);
  box.x = Math.max(0, Math.min(box.x, image.width - minSize));
  box.y = Math.max(0, Math.min(box.y, image.height - minSize));
  box.width = Math.min(box.width, image.width - box.x);
  box.height = Math.min(box.height, image.height - box.y);
  syncBoxNorm(box, image);
}

function applyMove(origin, dx, dy, image) {
  return {
    x: Math.max(0, Math.min(origin.x + dx, image.width - origin.width)),
    y: Math.max(0, Math.min(origin.y + dy, image.height - origin.height)),
    width: origin.width,
    height: origin.height,
  };
}

function applyResize(origin, handle, point, image) {
  let x1 = origin.x;
  let y1 = origin.y;
  let x2 = origin.x + origin.width;
  let y2 = origin.y + origin.height;
  const px = point.x;
  const py = point.y;
  if (handle === 'nw' || handle === 'w' || handle === 'sw') {
    x1 = px;
  }
  if (handle === 'ne' || handle === 'e' || handle === 'se') {
    x2 = px;
  }
  if (handle === 'nw' || handle === 'n' || handle === 'ne') {
    y1 = py;
  }
  if (handle === 'sw' || handle === 's' || handle === 'se') {
    y2 = py;
  }
  const minSize = 4;
  if (x2 - x1 < minSize) {
    if (handle === 'nw' || handle === 'w' || handle === 'sw') {
      x1 = x2 - minSize;
    } else {
      x2 = x1 + minSize;
    }
  }
  if (y2 - y1 < minSize) {
    if (handle === 'nw' || handle === 'n' || handle === 'ne') {
      y1 = y2 - minSize;
    } else {
      y2 = y1 + minSize;
    }
  }
  x1 = Math.max(0, x1);
  y1 = Math.max(0, y1);
  x2 = Math.min(image.width, x2);
  y2 = Math.min(image.height, y2);
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

function appendResizeHandles(targetOverlay, box, index, image) {
  const handleSize = Math.max(6, Math.min(image.width, image.height) * 0.015);
  const centers = {
    nw: [box.x, box.y],
    n: [box.x + box.width / 2, box.y],
    ne: [box.x + box.width, box.y],
    e: [box.x + box.width, box.y + box.height / 2],
    se: [box.x + box.width, box.y + box.height],
    s: [box.x + box.width / 2, box.y + box.height],
    sw: [box.x, box.y + box.height],
    w: [box.x, box.y + box.height / 2],
  };
  const cursors = {
    nw: 'nwse-resize',
    ne: 'nesw-resize',
    se: 'nwse-resize',
    sw: 'nesw-resize',
    n: 'ns-resize',
    s: 'ns-resize',
    e: 'ew-resize',
    w: 'ew-resize',
  };
  Object.entries(centers).forEach(([handle, [cx, cy]]) => {
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', String(cx - handleSize / 2));
    rect.setAttribute('y', String(cy - handleSize / 2));
    rect.setAttribute('width', String(handleSize));
    rect.setAttribute('height', String(handleSize));
    rect.setAttribute('class', 'bbox-handle');
    rect.dataset.handle = handle;
    rect.dataset.boxIndex = String(index);
    rect.style.cursor = cursors[handle];
    targetOverlay.appendChild(rect);
  });
}

function updateModalClassSelect() {
  const box = getSelectedBox();
  if (!box || !isModalOpen()) {
    modalClassWrap.classList.add('hidden');
    return;
  }
  modalClassWrap.classList.remove('hidden');
  modalClassSelect.innerHTML = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = box.pendingClass ? '选择类别（必填）' : '切换类别';
  modalClassSelect.appendChild(placeholder);
  (state.dataset?.classes || []).forEach((cls) => {
    const option = document.createElement('option');
    option.value = String(cls.id);
    option.textContent = `${cls.id}: ${cls.name}`;
    if (!box.pendingClass && cls.id === box.classId) {
      option.selected = true;
    }
    modalClassSelect.appendChild(option);
  });
  modalClassSelect.value = box.pendingClass ? '' : String(box.classId);
}

function isModalOpen() {
  return !previewModal.classList.contains('hidden');
}

function updateBboxUiState() {
  const noSelection = state.selectedBoxIndex === null || state.isSavingAnnotation || !state.annotation;
  const modalOpen = isModalOpen();
  const pending = hasPendingClass();
  deleteBboxBtn.disabled = noSelection;
  deleteBboxBtn.classList.toggle('hidden', noSelection);
  addBboxBtn.disabled = state.isSavingAnnotation || !state.annotation || !modalOpen;
  saveBboxBtn.disabled = state.isSavingAnnotation || !state.annotation || pending || !state.isDirty;
  saveBboxBtn.classList.toggle('hidden', !modalOpen || (!state.isDirty && !pending));
  updateModalClassSelect();

  let status = '';
  let modalStatus = '';
  if (!state.annotation) {
    status = '选中图片后在此查看 bbox';
  } else if (state.isSavingAnnotation) {
    status = '保存中...';
    modalStatus = '保存中...';
  } else if (state.dragState?.type === 'draw') {
    status = '绘制中...';
    modalStatus = '拖拽绘制新框';
  } else if (state.selectedBoxIndex !== null) {
    status = pending
      ? `新框 #${state.selectedBoxIndex + 1}：请选择类别后自动保存`
      : `已选中 #${state.selectedBoxIndex + 1}，可拖拽移动/缩放，Delete 删除`;
    modalStatus = pending ? '请选择类别' : `已选中 #${state.selectedBoxIndex + 1}，拖拽编辑`;
  } else if (modalOpen) {
    status = '空白处拖拽绘制，点击框选中编辑';
    modalStatus = '空白处拖拽绘制新框';
  } else {
    status = '点击预览图进入放大编辑';
  }
  if (state.isDirty && !pending && !state.isSavingAnnotation) {
    modalStatus += ' · 有未保存修改';
  }
  bboxStatus.textContent = status;
  modalBboxStatus.textContent = modalStatus;
  previewModalOverlay.classList.toggle('editing', modalOpen && !state.isSavingAnnotation);
}

function renderBoxesInto(data, targetOverlay, targetList = null, options = {}) {
  const image = data.image;
  const boxes = data.label.boxes || [];
  const selectedIndex = options.selectedIndex ?? null;
  const interactive = options.interactive ?? false;
  const draftBox = options.draftBox ?? null;
  const backgroundImageUrl = options.backgroundImageUrl ?? null;
  targetOverlay.innerHTML = '';
  targetOverlay.setAttribute('viewBox', `0 0 ${image.width} ${image.height}`);
  targetOverlay.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  if (backgroundImageUrl) {
    const imageNode = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    imageNode.setAttribute('href', backgroundImageUrl);
    imageNode.setAttribute('x', '0');
    imageNode.setAttribute('y', '0');
    imageNode.setAttribute('width', String(image.width));
    imageNode.setAttribute('height', String(image.height));
    imageNode.style.pointerEvents = 'none';
    targetOverlay.appendChild(imageNode);
  }
  if (targetList) {
    targetList.innerHTML = '';
  }

  boxes.forEach((box, index) => {
    const color = colors[index % colors.length];
    if (interactive) {
      const hitArea = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      hitArea.setAttribute('x', box.x);
      hitArea.setAttribute('y', box.y);
      hitArea.setAttribute('width', box.width);
      hitArea.setAttribute('height', box.height);
      hitArea.setAttribute('fill', '#ffffff');
      hitArea.setAttribute('fill-opacity', '0');
      hitArea.dataset.boxIndex = String(index);
      hitArea.style.pointerEvents = 'all';
      if (box.pendingClass) {
        hitArea.style.cursor = 'pointer';
      } else {
        hitArea.style.cursor = index === selectedIndex ? 'move' : 'pointer';
      }
      targetOverlay.appendChild(hitArea);
    }

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', box.x);
    rect.setAttribute('y', box.y);
    rect.setAttribute('width', box.width);
    rect.setAttribute('height', box.height);
    rect.setAttribute('fill', 'none');
    rect.setAttribute('stroke', color);
    rect.setAttribute('stroke-width', index === selectedIndex ? '4' : '2');
    if (interactive && !box.pendingClass) {
      rect.style.pointerEvents = 'none';
      rect.style.cursor = 'pointer';
    }

    const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    text.setAttribute('x', Math.max(0, box.x));
    text.setAttribute('y', box.y > 8 ? Math.max(12, box.y - 6) : Math.min(image.height - 6, box.y + 18));
    text.setAttribute('fill', color);
    text.setAttribute('font-size', '16');
    text.style.pointerEvents = 'none';
    text.textContent = box.pendingClass ? '待选择类别' : `${box.classId}: ${box.className}`;

    targetOverlay.appendChild(rect);
    targetOverlay.appendChild(text);

    if (interactive && index === selectedIndex && !box.pendingClass) {
      appendResizeHandles(targetOverlay, box, index, image);
    }

    if (targetList) {
      const item = document.createElement('div');
      item.className = 'bbox-item' + (index === selectedIndex ? ' selected' : '');

      const info = document.createElement('div');
      info.className = 'bbox-item-info';
      info.textContent = `${box.pendingClass ? '待分类' : `${box.classId}: ${box.className}`} · (${box.x.toFixed(0)}, ${box.y.toFixed(0)}, ${box.width.toFixed(0)}×${box.height.toFixed(0)})`;
      item.appendChild(info);

      const itemActions = document.createElement('div');
      itemActions.className = 'bbox-item-actions';

      item.addEventListener('click', (event) => {
        if (event.target.tagName === 'SELECT') {
          return;
        }
        selectBox(index);
      });

      const classEditor = document.createElement('select');
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = '选择类别';
      classEditor.appendChild(placeholder);
      (state.dataset?.classes || []).forEach((cls) => {
        const option = document.createElement('option');
        option.value = String(cls.id);
        option.textContent = `${cls.id}: ${cls.name}`;
        if (!box.pendingClass && cls.id === box.classId) {
          option.selected = true;
        }
        classEditor.appendChild(option);
      });
      if (box.pendingClass) {
        classEditor.value = '';
      }
      classEditor.addEventListener('click', (event) => event.stopPropagation());
      itemActions.appendChild(classEditor);
      classEditor.addEventListener('change', async () => {
        const value = classEditor.value;
        if (!value) {
          return;
        }
        box.classId = Number(value);
        box.className = classNameForId(box.classId);
        delete box.pendingClass;
        renderActiveAnnotation();
        await persistAnnotation();
      });

      item.appendChild(itemActions);
      targetList.appendChild(item);
    }
  });

  if (draftBox) {
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', draftBox.x);
    rect.setAttribute('y', draftBox.y);
    rect.setAttribute('width', draftBox.width);
    rect.setAttribute('height', draftBox.height);
    rect.setAttribute('fill', 'rgba(37, 99, 235, 0.15)');
    rect.setAttribute('stroke', '#2563eb');
    rect.setAttribute('stroke-width', '2');
    rect.setAttribute('stroke-dasharray', '6 4');
    targetOverlay.appendChild(rect);
  }

  if (targetList && data.label.warnings?.length) {
    data.label.warnings.forEach((warning) => {
      const item = document.createElement('div');
      item.className = 'bbox-item';
      item.textContent = `warning: ${warning}`;
      targetList.appendChild(item);
    });
  }
}

function renderActiveAnnotation() {
  if (!state.annotation) {
    overlay.innerHTML = '';
    previewModalOverlay.innerHTML = '';
    bboxList.innerHTML = '';
    metaBoxCount.textContent = '0';
    updateBboxUiState();
    return;
  }
  metaBoxCount.textContent = String(state.annotation.label.boxes.length);
  renderBoxesInto(state.annotation, overlay, bboxList, {
    selectedIndex: state.selectedBoxIndex,
  });
  renderBoxesInto(state.annotation, previewModalOverlay, null, {
    selectedIndex: state.selectedBoxIndex,
    interactive: true,
    draftBox: getDraftBox(),
    backgroundImageUrl: state.annotation.image.url,
  });
  updateBboxUiState();
}

function updateActiveItemSummaryFromBoxes() {
  if (!state.activeItem || !state.annotation) {
    return;
  }
  const readyBoxes = state.annotation.label.boxes.filter((box) => !box.pendingClass);
  const classIds = [...new Set(readyBoxes.map((box) => box.classId))].sort((a, b) => a - b);
  const classLabels = classIds.map((classId) => classNameForId(classId));
  state.activeItem.boxCount = readyBoxes.length;
  state.activeItem.classIds = classIds;
  state.activeItem.classLabels = classLabels;
  const item = state.items.find((entry) => entry.id === state.activeItem.id);
  if (item) {
    item.boxCount = readyBoxes.length;
    item.classIds = classIds;
    item.classLabels = classLabels;
  }
}

function getDraftBox() {
  if (state.dragState?.type === 'draw') {
    return state.dragState.draftBox || null;
  }
  return null;
}

function selectBox(index) {
  if (!state.annotation || state.dragState) {
    return;
  }
  state.selectedBoxIndex = index;
  renderActiveAnnotation();
}

function createBoxFromDraft(draftBox) {
  if (!state.annotation || !draftBox) {
    return null;
  }
  const { image } = state.annotation;
  const { x, y, width, height } = draftBox;
  if (width < 2 || height < 2) {
    return null;
  }
  return {
    cx: (x + width / 2) / image.width,
    cy: (y + height / 2) / image.height,
    w: width / image.width,
    h: height / image.height,
    x,
    y,
    width,
    height,
    pendingClass: true,
  };
}

function assignClassToSelectedBox(classId) {
  const box = getSelectedBox();
  if (!box) {
    return;
  }
  box.classId = classId;
  box.className = classNameForId(classId);
  delete box.pendingClass;
  syncBoxNorm(box, state.annotation.image);
  state.isDirty = true;
  renderActiveAnnotation();
}

async function finishPointerEdit() {
  const drag = state.dragState;
  state.dragState = null;
  if (!drag || !state.annotation) {
    renderActiveAnnotation();
    return;
  }

  if (drag.type === 'draw') {
    const newBox = createBoxFromDraft(drag.draftBox);
    if (newBox) {
      state.annotation.label.boxes.push(newBox);
      state.selectedBoxIndex = state.annotation.label.boxes.length - 1;
      updateActiveItemSummaryFromBoxes();
      renderActiveAnnotation();
      modalClassSelect.focus();
      return;
    }
    renderActiveAnnotation();
    return;
  }

  state.isDirty = true;
  renderActiveAnnotation();
  if (!hasPendingClass()) {
    await persistAnnotation();
  }
}

function startModalDrag(event) {
  if (state.isSavingAnnotation || !state.annotation || !isModalOpen()) {
    return;
  }
  const target = event.target;
  const handle = target.dataset?.handle;
  const boxIndexRaw = target.dataset?.boxIndex;
  const point = getOverlayPoint(previewModalOverlay, event);
  if (!point) {
    return;
  }

  if (handle && boxIndexRaw !== undefined) {
    const boxIndex = Number(boxIndexRaw);
    const box = state.annotation.label.boxes[boxIndex];
    if (!box || box.pendingClass) {
      return;
    }
    event.preventDefault();
    state.selectedBoxIndex = boxIndex;
    state.dragState = {
      type: 'resize',
      boxIndex,
      handle,
      startPoint: point,
      originBox: { x: box.x, y: box.y, width: box.width, height: box.height },
    };
    previewModalOverlay.setPointerCapture(event.pointerId);
    renderActiveAnnotation();
    return;
  }

  if (boxIndexRaw !== undefined) {
    const boxIndex = Number(boxIndexRaw);
    const box = state.annotation.label.boxes[boxIndex];
    if (!box) {
      return;
    }
    event.preventDefault();
    const wasSelected = state.selectedBoxIndex === boxIndex;
    state.selectedBoxIndex = boxIndex;
    if (box.pendingClass || !wasSelected) {
      renderActiveAnnotation();
      return;
    }
    state.dragState = {
      type: 'move',
      boxIndex,
      startPoint: point,
      originBox: { x: box.x, y: box.y, width: box.width, height: box.height },
    };
    previewModalOverlay.setPointerCapture(event.pointerId);
    renderActiveAnnotation();
    return;
  }

  if (target !== previewModalOverlay && target.tagName?.toLowerCase() !== 'image') {
    return;
  }

  event.preventDefault();
  state.selectedBoxIndex = null;
  state.dragState = {
    type: 'draw',
    startPoint: point,
    draftBox: { x: point.x, y: point.y, width: 0, height: 0 },
  };
  previewModalOverlay.setPointerCapture(event.pointerId);
  renderActiveAnnotation();
}

function updateModalDrag(event) {
  if (!state.dragState || !state.annotation) {
    return;
  }
  const point = getOverlayPoint(previewModalOverlay, event);
  if (!point) {
    return;
  }
  const drag = state.dragState;
  const image = state.annotation.image;

  if (drag.type === 'draw') {
    drag.draftBox = {
      x: Math.min(drag.startPoint.x, point.x),
      y: Math.min(drag.startPoint.y, point.y),
      width: Math.abs(point.x - drag.startPoint.x),
      height: Math.abs(point.y - drag.startPoint.y),
    };
    scheduleRenderActiveAnnotation();
    return;
  }

  const box = state.annotation.label.boxes[drag.boxIndex];
  if (!box) {
    return;
  }
  if (drag.type === 'move') {
    const dx = point.x - drag.startPoint.x;
    const dy = point.y - drag.startPoint.y;
    const next = applyMove(drag.originBox, dx, dy, image);
    box.x = next.x;
    box.y = next.y;
    box.width = next.width;
    box.height = next.height;
  } else if (drag.type === 'resize') {
    const next = applyResize(drag.originBox, drag.handle, point, image);
    box.x = next.x;
    box.y = next.y;
    box.width = next.width;
    box.height = next.height;
  }
  clampBox(box, image);
  scheduleRenderActiveAnnotation();
}

async function reloadActiveAnnotation() {
  if (!state.activeItem) {
    return;
  }
  const data = await fetchJson(`/api/image?${qs({ root: state.root, split: state.activeItem.split, rel: state.activeItem.rel })}`);
  state.annotation = cloneAnnotation(data);
  state.selectedBoxIndex = null;
  state.dragState = null;
  state.isDirty = false;
  metaLabel.textContent = state.activeItem.labelRel;
  updateActiveItemSummaryFromBoxes();
  renderActiveAnnotation();
}

async function persistAnnotation() {
  if (!state.annotation || !state.activeItem || state.isSavingAnnotation) {
    return;
  }
  const boxes = state.annotation.label.boxes || [];
  if (boxes.some((box) => box.pendingClass)) {
    return;
  }
  state.isSavingAnnotation = true;
  updateBboxUiState();
  try {
    const data = await fetchJson('/api/image/annotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        root: state.root,
        split: state.activeItem.split,
        rel: state.activeItem.rel,
        boxes: boxes.map((box) => ({
          classId: box.classId,
          cx: box.cx,
          cy: box.cy,
          w: box.w,
          h: box.h,
        })),
      }),
    });
    state.activeItem.boxCount = data.boxCount;
    state.activeItem.classIds = data.classIds;
    state.activeItem.classLabels = data.classLabels;
    state.activeItem.labelRel = data.labelRel;
    metaLabel.textContent = data.labelRel;
    const item = state.items.find((entry) => entry.id === state.activeItem.id);
    if (item) {
      item.boxCount = data.boxCount;
      item.classIds = data.classIds;
      item.classLabels = data.classLabels;
      item.labelRel = data.labelRel;
    }
    state.annotation = cloneAnnotation({ image: state.annotation.image, label: data.label });
    cacheAnnotation(state.activeItem.id, state.annotation);
    state.isDirty = false;
    updateActiveItemSummaryFromBoxes();
    renderActiveAnnotation();
  } catch (error) {
    alert(error.message);
    await reloadActiveAnnotation();
  } finally {
    state.isSavingAnnotation = false;
    updateBboxUiState();
  }
}

async function deleteSelectedBox() {
  if (!state.annotation || state.selectedBoxIndex === null) {
    return;
  }
  state.annotation.label.boxes.splice(state.selectedBoxIndex, 1);
  state.selectedBoxIndex = null;
  state.dragState = null;
  updateActiveItemSummaryFromBoxes();
  renderActiveAnnotation();
  await persistAnnotation();
}

function getOverlayPoint(targetOverlay, event) {
  if (!state.annotation) {
    return null;
  }
  if (typeof targetOverlay.createSVGPoint === 'function') {
    const point = targetOverlay.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const ctm = targetOverlay.getScreenCTM();
    if (ctm) {
      const mapped = point.matrixTransform(ctm.inverse());
      if (mapped.x < 0 || mapped.y < 0 || mapped.x > state.annotation.image.width || mapped.y > state.annotation.image.height) {
        return null;
      }
      return { x: mapped.x, y: mapped.y };
    }
  }

  const rect = targetOverlay.getBoundingClientRect();
  if (!rect.width || !rect.height) {
    return null;
  }
  const imageWidth = state.annotation.image.width;
  const imageHeight = state.annotation.image.height;
  const scale = Math.min(rect.width / imageWidth, rect.height / imageHeight);
  const displayWidth = imageWidth * scale;
  const displayHeight = imageHeight * scale;
  const offsetX = (rect.width - displayWidth) / 2;
  const offsetY = (rect.height - displayHeight) / 2;
  const localX = event.clientX - rect.left - offsetX;
  const localY = event.clientY - rect.top - offsetY;
  if (localX < 0 || localY < 0 || localX > displayWidth || localY > displayHeight) {
    return null;
  }
  return {
    x: Math.min(Math.max(0, localX / scale), imageWidth),
    y: Math.min(Math.max(0, localY / scale), imageHeight),
  };
}

function beginDrawMode() {
  if (!state.annotation || state.isSavingAnnotation || !isModalOpen()) {
    return;
  }
  modalBboxStatus.textContent = '在空白区域拖拽绘制新框';
}

async function setActiveItem(item) {
  const requestId = ++activeItemRequest;
  state.activeItem = item;
  state.selectedBoxIndex = null;
  state.dragState = null;
  state.isDirty = false;
  detailEmpty.classList.add('hidden');
  detailContent.classList.remove('hidden');
  metaFilename.textContent = item.rel;
  metaSplit.textContent = item.split;
  metaSize.textContent = item.width && item.height ? `${item.width} × ${item.height}` : '加载中...';
  metaLabel.textContent = item.labelRel;
  metaBoxCount.textContent = String(item.boxCount);
  previewImage.src = item.imageUrl;

  const data = await fetchAnnotation(item);
  if (requestId !== activeItemRequest) {
    return;
  }
  state.annotation = data;
  metaSize.textContent = `${data.image.width} × ${data.image.height}`;
  item.width = data.image.width;
  item.height = data.image.height;
  renderActiveAnnotation();
  prefetchNeighborAnnotations(getActiveIndex());
}

async function loadDataset() {
  state.root = rootInput.value.trim();
  state.page = 1;
  state.pageSize = Number(pageSizeSelect.value);
  clearAnnotationCache();
  state.dataset = await fetchJson(`/api/dataset?${qs({ root: state.root })}`);
  renderDatasetSummary();
  renderSplitOptions();
  renderClassOptions();
  await loadImages();
}

async function loadImages() {
  if (!state.root) {
    return;
  }
  const params = {
    root: state.root,
    split: splitSelect.value,
    query: queryInput.value.trim(),
    page: String(state.page),
    pageSize: String(state.pageSize),
  };
  if (classSelect.value) {
    params.classId = classSelect.value;
  }
  if (hasLabelCheckbox.checked) {
    params.hasLabel = 'true';
  }
  const data = await fetchJson(`/api/images?${qs(params)}`);
  state.items = data.items;
  state.total = data.total;
  state.page = data.page;
  state.selectedIds.clear();
  state.activeItem = null;
  state.annotation = null;
  clearAnnotationCache();
  state.selectedBoxIndex = null;
  state.dragState = null;
  state.isDirty = false;
  renderGrid();
  updateSelectionSummary();
  detailEmpty.classList.remove('hidden');
  detailContent.classList.add('hidden');
}

function getSelectedItems() {
  return state.items.filter((item) => state.selectedIds.has(item.id)).map((item) => ({ split: item.split, rel: item.rel }));
}

async function runAction(endpoint, label) {
  const items = getSelectedItems();
  if (!items.length) {
    return;
  }
  const ok = window.confirm(`${label} ${items.length} 张图片？对应 labels 会同步处理。`);
  if (!ok) {
    return;
  }
  const data = await fetchJson(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ root: state.root, items }),
  });
  const failed = data.results.filter((x) => !x.ok);
  const succeeded = data.results.filter((x) => x.ok).map((x) => `${x.split}/${x.rel}`);
  if (failed.length) {
    alert(`${label} 完成，但有 ${failed.length} 个失败：\n` + failed.slice(0, 10).map((x) => `${x.rel}: ${x.error}`).join('\n'));
  }
  if (succeeded.length) {
    state.items = state.items.filter((item) => !succeeded.includes(`${item.split}/${item.rel}`));
    succeeded.forEach((id) => state.selectedIds.delete(id));
    if (state.activeItem && succeeded.includes(`${state.activeItem.split}/${state.activeItem.rel}`)) {
      state.activeItem = null;
      state.annotation = null;
      detailEmpty.classList.remove('hidden');
      detailContent.classList.add('hidden');
    }
    state.total = Math.max(0, state.total - succeeded.length);
    renderGrid();
    updateSelectionSummary();
  }
}

function goToPage(page) {
  const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
  const targetPage = Math.min(Math.max(page, 1), totalPages);
  if (targetPage === state.page) {
    return;
  }
  state.page = targetPage;
  loadImages();
}

async function navigateActive(delta) {
  if (!state.items.length) {
    return;
  }
  let index = getActiveIndex();
  if (index === -1) {
    index = delta > 0 ? 0 : state.items.length - 1;
  } else {
    index += delta;
    if (index < 0 || index >= state.items.length) {
      return;
    }
  }
  await setActiveItem(state.items[index]);
}

function closePreviewModal() {
  previewModal.classList.add('hidden');
  state.dragState = null;
  state.isDirty = false;
  renderActiveAnnotation();
}

function openPreviewModal() {
  if (!state.activeItem) {
    return;
  }
  previewModal.classList.remove('hidden');
  renderActiveAnnotation();
}

loadBtn.addEventListener('click', loadDataset);
splitSelect.addEventListener('change', () => {
  state.page = 1;
  loadImages();
});
classSelect.addEventListener('change', () => {
  state.page = 1;
  loadImages();
});
hasLabelCheckbox.addEventListener('change', () => {
  state.page = 1;
  loadImages();
});
pageSizeSelect.addEventListener('change', () => {
  state.pageSize = Number(pageSizeSelect.value);
  state.page = 1;
  loadImages();
});
queryInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    state.page = 1;
    loadImages();
  }
});
prevPageBtn.addEventListener('click', () => {
  if (state.page > 1) {
    state.page -= 1;
    loadImages();
  }
});
nextPageBtn.addEventListener('click', () => {
  const totalPages = Math.max(1, Math.ceil(state.total / state.pageSize));
  if (state.page < totalPages) {
    state.page += 1;
    loadImages();
  }
});
pageJumpInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    const page = Number(pageJumpInput.value);
    if (Number.isFinite(page) && page >= 1) {
      goToPage(page);
    }
  }
});
selectPageBtn.addEventListener('click', toggleSelectCurrentPage);
moveBtn.addEventListener('click', () => runAction('/api/actions/move-to-pending', '移动到 pending'));
deleteBtn.addEventListener('click', () => runAction('/api/actions/delete', '删除'));
addBboxBtn.addEventListener('click', beginDrawMode);
deleteBboxBtn.addEventListener('click', () => {
  deleteSelectedBox();
});
saveBboxBtn.addEventListener('click', () => {
  persistAnnotation();
});
modalClassSelect.addEventListener('change', async () => {
  const value = modalClassSelect.value;
  if (!value) {
    return;
  }
  assignClassToSelectedBox(Number(value));
  await persistAnnotation();
});
previewModalOverlay.addEventListener('pointerdown', startModalDrag);
previewModalOverlay.addEventListener('pointermove', updateModalDrag);
previewModalOverlay.addEventListener('pointerup', async (event) => {
  if (!state.dragState) {
    return;
  }
  if (previewModalOverlay.hasPointerCapture(event.pointerId)) {
    previewModalOverlay.releasePointerCapture(event.pointerId);
  }
  await finishPointerEdit();
});
previewModalOverlay.addEventListener('pointercancel', async (event) => {
  if (!state.dragState) {
    return;
  }
  if (previewModalOverlay.hasPointerCapture(event.pointerId)) {
    previewModalOverlay.releasePointerCapture(event.pointerId);
  }
  state.dragState = null;
  renderActiveAnnotation();
});
previewModalOverlay.addEventListener('click', (event) => {
  event.stopPropagation();
});
fullscreenBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  openPreviewModal();
});
previewWrap.addEventListener('click', () => {
  openPreviewModal();
});
previewModalClose.addEventListener('click', closePreviewModal);
previewModal.addEventListener('click', (event) => {
  if (event.target === previewModal) {
    closePreviewModal();
  }
});

document.addEventListener('keydown', async (event) => {
  const tagName = document.activeElement?.tagName;
  const isTyping = tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';
  if (!isTyping && (event.key === 'a' || event.key === 'A')) {
    event.preventDefault();
    await navigateActive(-1);
    return;
  }
  if (!isTyping && (event.key === 'd' || event.key === 'D')) {
    event.preventDefault();
    await navigateActive(1);
    return;
  }
  if (isModalOpen() && !isTyping && (event.key === 'Delete' || event.key === 'Backspace')) {
    if (state.selectedBoxIndex !== null) {
      event.preventDefault();
      await deleteSelectedBox();
    }
    return;
  }
  if (!isTyping && event.key === 'Escape') {
    if (state.dragState) {
      state.dragState = null;
      renderActiveAnnotation();
      return;
    }
    if (isModalOpen()) {
      event.preventDefault();
      closePreviewModal();
    }
  }
});

loadDataset().catch((error) => {
  datasetSummary.textContent = error.message;
});
