/* ======================================================
   Bookmark Editor Pro — editor.js
   ====================================================== */

// ===== State =====
let bookmarkTree = [];
let allBookmarksMap = {};          // id -> node
let currentFolderId = '1';         // default: "书签栏"
let expandedFolders = new Set(['1']);
let editingItemId = null;
let searchQuery = '';
let deleteTargetId = null;
let deleteCallback = null;

// ===== DOM References =====
const folderTreeEl     = document.getElementById('folderTree');
const bookmarkListEl   = document.getElementById('bookmarkList');
const emptyStateEl     = document.getElementById('emptyState');
const searchResultsEl  = document.getElementById('searchResults');
const searchResultList = document.getElementById('searchResultList');
const searchResultsHdr = document.getElementById('searchResultsHeader');
const breadcrumbEl     = document.getElementById('breadcrumb');
const contentInfoEl    = document.getElementById('contentInfo');
const folderCountEl    = document.getElementById('folderCount');
const searchInput      = document.getElementById('searchInput');
const searchClearBtn   = document.getElementById('searchClear');
const contentEl        = document.getElementById('content');
const sidebarEl        = document.getElementById('sidebar');
const resizeHandle     = document.getElementById('resizeHandle');
const toastContainer   = document.getElementById('toastContainer');

// ===== SVG Icon Helpers =====
const ICONS = {
  folder: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>`,
  folderOpen: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><path d="M2 10h20"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`,
  edit: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`,
  chevron: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>`,
  grip: `<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>`,
};

function getFavicon(url) {
  try {
    const u = new URL(url);
    return `<img src="https://www.google.com/s2/favicons?domain=${u.hostname}&sz=32" 
             onerror="this.parentElement.innerHTML='${ICONS.globe}'" alt="">`;
  } catch {
    return ICONS.globe;
  }
}

// ===== Utility =====
function buildBookmarksMap(nodes) {
  nodes.forEach(node => {
    allBookmarksMap[node.id] = node;
    if (node.children) buildBookmarksMap(node.children);
  });
}

function countAllFolders(nodes) {
  let c = 0;
  nodes.forEach(n => {
    if (n.children) { c += 1 + countAllFolders(n.children); }
  });
  return c;
}

function getFolderPath(id) {
  const path = [];
  let cur = allBookmarksMap[id];
  while (cur) {
    path.unshift(cur);
    cur = cur.parentId ? allBookmarksMap[cur.parentId] : null;
  }
  return path;
}

function escapeHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}

function escapeCSV(val) {
  if (val == null) return '';
  const s = String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function parseCSVLine(line) {
  const result = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { cur += ch; }
    } else {
      if (ch === '"') { inQuotes = true; }
      else if (ch === ',') { result.push(cur.trim()); cur = ''; }
      else { cur += ch; }
    }
  }
  result.push(cur.trim());
  return result;
}

function parseCSV(text) {
  // Remove BOM
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n').filter(l => l.trim());
  return lines.map(parseCSVLine);
}

// ===== Toast Notifications =====
function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icons = {
    success: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>`,
    error: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
    warning: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`,
    info: `<svg class="toast-icon" viewBox="0 0 24 24" fill="none" stroke="#4A90D9" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
  };
  el.innerHTML = `${icons[type] || icons.info}<span>${escapeHtml(message)}</span>`;
  toastContainer.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; el.style.transition = '0.3s'; }, 2800);
  setTimeout(() => el.remove(), 3200);
}

// ===== Modal Management =====
function showModal(id) { document.getElementById(id).classList.add('active'); }
function hideModal(id) { document.getElementById(id).classList.remove('active'); }

document.querySelectorAll('[data-close]').forEach(btn => {
  btn.addEventListener('click', () => hideModal(btn.dataset.close));
});
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) overlay.classList.remove('active');
  });
});

// ===== Bookmark Loading =====
async function loadBookmarks() {
  bookmarkTree = await chrome.bookmarks.getTree();
  allBookmarksMap = {};
  buildBookmarksMap(bookmarkTree);
  renderFolderTree();
  renderContent();
  folderCountEl.textContent = countAllFolders(bookmarkTree);
}

// ===== Folder Tree Rendering =====
function renderFolderTree() {
  folderTreeEl.innerHTML = '';
  const roots = bookmarkTree[0].children || [];
  roots.forEach(root => renderFolderNode(root, folderTreeEl, 0));
}

function renderFolderNode(node, container, depth) {
  if (!node.children) return; // skip bookmarks

  const isExpanded = expandedFolders.has(node.id);
  const isActive = node.id === currentFolderId;
  const childCount = node.children.filter(c => !c.children).length;
  const subFolderCount = node.children.filter(c => c.children).length;

  // Folder item
  const item = document.createElement('div');
  item.className = `folder-item${isActive ? ' active' : ''}`;
  item.dataset.id = node.id;
  item.style.paddingLeft = `${10 + depth * 16}px`;
  item.draggable = false;

  // Toggle arrow (only if has sub-folders)
  let toggleHtml = '<span style="width:16px;flex-shrink:0"></span>';
  if (subFolderCount > 0) {
    toggleHtml = `<span class="folder-toggle ${isExpanded ? 'expanded' : ''}" data-toggle="${node.id}">${ICONS.chevron}</span>`;
  }

  item.innerHTML = `
    ${toggleHtml}
    ${isActive ? ICONS.folderOpen : ICONS.folder}
    <span class="folder-name" title="${escapeHtml(node.title)}">${escapeHtml(node.title || '未命名')}</span>
    ${childCount > 0 ? `<span class="folder-badge">${childCount}</span>` : ''}
  `;

  // Click handler — select folder
  item.addEventListener('click', e => {
    if (e.target.closest('[data-toggle]')) {
      // Toggle expand/collapse
      if (expandedFolders.has(node.id)) expandedFolders.delete(node.id);
      else expandedFolders.add(node.id);
      renderFolderTree();
      return;
    }
    selectFolder(node.id);
  });

  // Drag & Drop — folder as drop target
  item.addEventListener('dragover', e => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    item.classList.add('drag-over');
  });
  item.addEventListener('dragleave', () => item.classList.remove('drag-over'));
  item.addEventListener('drop', async e => {
    e.preventDefault();
    item.classList.remove('drag-over');
    const dragId = e.dataTransfer.getData('text/bookmark-id');
    if (dragId && dragId !== node.id) {
      await moveBookmark(dragId, node.id);
    }
  });

  container.appendChild(item);

  // Children
  if (isExpanded && node.children) {
    const childContainer = document.createElement('div');
    childContainer.className = 'folder-children';
    node.children.filter(c => c.children).forEach(child => {
      renderFolderNode(child, childContainer, depth + 1);
    });
    container.appendChild(childContainer);
  }
}

// ===== Content Rendering =====
function selectFolder(id) {
  currentFolderId = id;
  // Ensure all ancestors are expanded
  let cur = allBookmarksMap[id];
  while (cur) {
    expandedFolders.add(cur.id);
    cur = cur.parentId ? allBookmarksMap[cur.parentId] : null;
  }
  renderFolderTree();
  renderContent();
}

function renderContent() {
  if (searchQuery) {
    renderSearchResults();
    return;
  }
  searchResultsEl.style.display = 'none';
  bookmarkListEl.style.display = '';
  emptyStateEl.style.display = 'none';

  const folder = allBookmarksMap[currentFolderId];
  if (!folder) return;

  // Breadcrumb
  renderBreadcrumb(currentFolderId);

  // Children
  const children = folder.children || [];
  const bookmarks = children.filter(c => !c.children);
  const folders = children.filter(c => c.children);

  contentInfoEl.textContent = `${folders.length} 个文件夹，${bookmarks.length} 个书签`;

  if (children.length === 0) {
    bookmarkListEl.style.display = 'none';
    emptyStateEl.style.display = '';
    return;
  }

  bookmarkListEl.innerHTML = '';

  // Render sub-folders first
  folders.forEach(f => {
    const el = createFolderCard(f);
    bookmarkListEl.appendChild(el);
  });

  // Render bookmarks
  bookmarks.forEach(b => {
    const el = createBookmarkCard(b);
    bookmarkListEl.appendChild(el);
  });
}

function renderBreadcrumb(folderId) {
  const path = getFolderPath(folderId);
  breadcrumbEl.innerHTML = '';
  path.forEach((p, i) => {
    if (i > 0) {
      const sep = document.createElement('span');
      sep.className = 'breadcrumb-sep';
      sep.textContent = '›';
      breadcrumbEl.appendChild(sep);
    }
    const item = document.createElement('span');
    item.className = `breadcrumb-item${i === path.length - 1 ? ' current' : ''}`;
    item.textContent = p.title || '根目录';
    if (i < path.length - 1) {
      item.addEventListener('click', () => selectFolder(p.id));
    }
    breadcrumbEl.appendChild(item);
  });
}

// ===== Bookmark & Folder Cards =====
function createFolderCard(folder) {
  const el = document.createElement('div');
  el.className = 'bookmark-item';
  el.draggable = true;
  el.dataset.id = folder.id;
  el.dataset.type = 'folder';

  const subCount = (folder.children || []).length;

  el.innerHTML = `
    <span class="drag-handle">${ICONS.grip}</span>
    <div class="bookmark-favicon">${ICONS.folder}</div>
    <div class="bookmark-info">
      <div class="bookmark-title">${escapeHtml(folder.title || '未命名文件夹')}</div>
      <div class="bookmark-url">${subCount} 个项目</div>
    </div>
    <div class="bookmark-actions">
      <button class="edit-btn" title="重命名" data-id="${folder.id}">${ICONS.edit}</button>
      <button class="delete-btn" title="删除" data-id="${folder.id}">${ICONS.trash}</button>
    </div>
  `;

  // Double-click to navigate into folder
  el.addEventListener('dblclick', e => {
    if (e.target.closest('.bookmark-actions')) return;
    selectFolder(folder.id);
  });

  // Single click to select
  el.addEventListener('click', e => {
    if (e.target.closest('.edit-btn')) {
      startInlineEdit(folder.id, 'folder');
      return;
    }
    if (e.target.closest('.delete-btn')) {
      confirmDelete(folder.id, true);
      return;
    }
  });

  // Drag
  setupDrag(el, folder.id);

  return el;
}

function createBookmarkCard(bm) {
  const el = document.createElement('div');
  el.className = 'bookmark-item';
  el.draggable = true;
  el.dataset.id = bm.id;
  el.dataset.type = 'bookmark';

  el.innerHTML = `
    <span class="drag-handle">${ICONS.grip}</span>
    <div class="bookmark-favicon">${getFavicon(bm.url)}</div>
    <div class="bookmark-info">
      <div class="bookmark-title">${escapeHtml(bm.title || bm.url)}</div>
      <div class="bookmark-url">${escapeHtml(bm.url)}</div>
    </div>
    <div class="bookmark-actions">
      <button class="edit-btn" title="编辑" data-id="${bm.id}">${ICONS.edit}</button>
      <button class="delete-btn" title="删除" data-id="${bm.id}">${ICONS.trash}</button>
    </div>
  `;

  el.addEventListener('click', e => {
    if (e.target.closest('.edit-btn')) {
      openEditBookmarkModal(bm.id);
      return;
    }
    if (e.target.closest('.delete-btn')) {
      confirmDelete(bm.id, false);
      return;
    }
  });

  // Double-click to open URL
  el.addEventListener('dblclick', e => {
    if (e.target.closest('.bookmark-actions')) return;
    window.open(bm.url, '_blank');
  });

  setupDrag(el, bm.id);

  return el;
}

// ===== Drag & Drop =====
let dragSourceId = null;

function setupDrag(el, id) {
  el.addEventListener('dragstart', e => {
    dragSourceId = id;
    e.dataTransfer.setData('text/bookmark-id', id);
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
    setTimeout(() => el.style.opacity = '0.4', 0);
  });
  el.addEventListener('dragend', () => {
    el.classList.remove('dragging');
    el.style.opacity = '';
    dragSourceId = null;
    // Remove all drag-over styles
    document.querySelectorAll('.drag-over-item, .drag-over').forEach(e => {
      e.classList.remove('drag-over-item', 'drag-over');
    });
  });
  el.addEventListener('dragover', e => {
    e.preventDefault();
    if (dragSourceId && dragSourceId !== id) {
      e.dataTransfer.dropEffect = 'move';
      el.classList.add('drag-over-item');
    }
  });
  el.addEventListener('dragleave', () => el.classList.remove('drag-over-item'));
  el.addEventListener('drop', async e => {
    e.preventDefault();
    el.classList.remove('drag-over-item');
    const srcId = e.dataTransfer.getData('text/bookmark-id');
    if (!srcId || srcId === id) return;

    const srcNode = allBookmarksMap[srcId];
    const targetNode = allBookmarksMap[id];
    if (!srcNode || !targetNode) return;

    // If target is a folder, move into it
    if (targetNode.children) {
      await moveBookmark(srcId, targetNode.id);
    } else {
      // Move to same parent, reorder
      await moveBookmark(srcId, targetNode.parentId, targetNode.index);
    }
  });
}

async function moveBookmark(id, newParentId, newIndex) {
  try {
    const moveData = { parentId: newParentId };
    if (newIndex !== undefined) moveData.index = newIndex;
    await chrome.bookmarks.move(id, moveData);
    toast('已移动', 'success');
    await loadBookmarks();
  } catch (err) {
    toast('移动失败: ' + err.message, 'error');
  }
}

// ===== Inline Edit (for folders) =====
function startInlineEdit(id, type) {
  const node = allBookmarksMap[id];
  if (!node) return;

  const cardEl = bookmarkListEl.querySelector(`[data-id="${id}"]`);
  if (!cardEl) return;

  const titleEl = cardEl.querySelector('.bookmark-title');
  const oldTitle = node.title;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'inline-edit-input';
  input.value = oldTitle;

  titleEl.replaceWith(input);
  input.focus();
  input.select();

  const finish = async (save) => {
    const newTitle = input.value.trim();
    if (save && newTitle && newTitle !== oldTitle) {
      try {
        await chrome.bookmarks.update(id, { title: newTitle });
        toast('已更新', 'success');
      } catch (err) {
        toast('更新失败: ' + err.message, 'error');
      }
    }
    await loadBookmarks();
  };

  input.addEventListener('blur', () => finish(true));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    if (e.key === 'Escape') { input.value = oldTitle; input.blur(); }
  });
}

// ===== Add Bookmark Modal =====
document.getElementById('btnAddBookmark').addEventListener('click', () => {
  document.getElementById('bookmarkModalTitle').textContent = '新建书签';
  document.getElementById('bmTitle').value = '';
  document.getElementById('bmUrl').value = '';
  populateFolderSelect('bmFolder', currentFolderId);
  // Store edit mode
  document.getElementById('bmSave').dataset.editId = '';
  showModal('bookmarkModal');
  setTimeout(() => document.getElementById('bmTitle').focus(), 100);
});

function openEditBookmarkModal(id) {
  const node = allBookmarksMap[id];
  if (!node) return;

  document.getElementById('bookmarkModalTitle').textContent = '编辑书签';
  document.getElementById('bmTitle').value = node.title;
  document.getElementById('bmUrl').value = node.url || '';
  populateFolderSelect('bmFolder', node.parentId);
  document.getElementById('bmSave').dataset.editId = id;
  showModal('bookmarkModal');
  setTimeout(() => document.getElementById('bmTitle').focus(), 100);
}

document.getElementById('bmSave').addEventListener('click', async () => {
  const title = document.getElementById('bmTitle').value.trim();
  const url = document.getElementById('bmUrl').value.trim();
  const parentId = document.getElementById('bmFolder').value;
  const editId = document.getElementById('bmSave').dataset.editId;

  if (!title) { toast('请输入标题', 'warning'); return; }
  if (!url) { toast('请输入网址', 'warning'); return; }

  try {
    if (editId) {
      await chrome.bookmarks.update(editId, { title, url });
      toast('书签已更新', 'success');
    } else {
      await chrome.bookmarks.create({ title, url, parentId });
      toast('书签已添加', 'success');
    }
    hideModal('bookmarkModal');
    await loadBookmarks();
  } catch (err) {
    toast('操作失败: ' + err.message, 'error');
  }
});

// ===== Add Folder Modal =====
document.getElementById('btnAddFolder').addEventListener('click', () => {
  document.getElementById('folderModalTitle').textContent = '新建文件夹';
  document.getElementById('fmTitle').value = '';
  populateFolderSelect('fmParent', currentFolderId);
  document.getElementById('fmSave').dataset.editId = '';
  showModal('folderModal');
  setTimeout(() => document.getElementById('fmTitle').focus(), 100);
});

document.getElementById('fmSave').addEventListener('click', async () => {
  const title = document.getElementById('fmTitle').value.trim();
  const parentId = document.getElementById('fmParent').value;
  const editId = document.getElementById('fmSave').dataset.editId;

  if (!title) { toast('请输入文件夹名称', 'warning'); return; }

  try {
    if (editId) {
      await chrome.bookmarks.update(editId, { title });
      toast('文件夹已更新', 'success');
    } else {
      await chrome.bookmarks.create({ title, parentId });
      toast('文件夹已创建', 'success');
    }
    hideModal('folderModal');
    await loadBookmarks();
  } catch (err) {
    toast('操作失败: ' + err.message, 'error');
  }
});

// ===== Folder Select Population =====
function populateFolderSelect(selectId, selectedId) {
  const select = document.getElementById(selectId);
  select.innerHTML = '';
  const roots = bookmarkTree[0].children || [];
  roots.forEach(root => addFolderOptions(root, select, 0, selectedId));
}

function addFolderOptions(node, select, depth, selectedId) {
  if (!node.children) return;
  const opt = document.createElement('option');
  opt.value = node.id;
  opt.textContent = ' '.repeat(depth) + (node.title || '根目录');
  if (node.id === selectedId) opt.selected = true;
  select.appendChild(opt);
  node.children.filter(c => c.children).forEach(child => {
    addFolderOptions(child, select, depth + 1, selectedId);
  });
}

// ===== Delete =====
function confirmDelete(id, isFolder) {
  const node = allBookmarksMap[id];
  if (!node) return;

  deleteTargetId = id;
  const msg = isFolder
    ? `确定要删除文件夹"${node.title}"及其所有内容吗？此操作无法撤销。`
    : `确定要删除书签"${node.title}"吗？此操作无法撤销。`;
  document.getElementById('deleteMessage').textContent = msg;
  showModal('deleteModal');
}

document.getElementById('confirmDelete').addEventListener('click', async () => {
  if (!deleteTargetId) return;
  try {
    await chrome.bookmarks.removeTree(deleteTargetId);
    toast('已删除', 'success');
    hideModal('deleteModal');
    deleteTargetId = null;
    await loadBookmarks();
  } catch (err) {
    toast('删除失败: ' + err.message, 'error');
  }
});

// ===== Search =====
let searchTimer = null;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const val = searchInput.value.trim();
  searchClearBtn.classList.toggle('visible', val.length > 0);
  searchTimer = setTimeout(() => {
    searchQuery = val;
    renderContent();
  }, 200);
});

searchClearBtn.addEventListener('click', () => {
  searchInput.value = '';
  searchQuery = '';
  searchClearBtn.classList.remove('visible');
  renderContent();
});

function searchBookmarks(query) {
  const results = [];
  const q = query.toLowerCase();
  function walk(nodes) {
    nodes.forEach(n => {
      if (!n.children) {
        // It's a bookmark
        if ((n.title && n.title.toLowerCase().includes(q)) ||
            (n.url && n.url.toLowerCase().includes(q))) {
          results.push(n);
        }
      } else {
        walk(n.children);
      }
    });
  }
  walk(bookmarkTree[0].children || []);
  return results;
}

function renderSearchResults() {
  bookmarkListEl.style.display = 'none';
  emptyStateEl.style.display = 'none';
  searchResultsEl.style.display = '';

  const results = searchBookmarks(searchQuery);
  breadcrumbEl.innerHTML = `<span class="breadcrumb-item current">搜索结果</span>`;
  contentInfoEl.textContent = `${results.length} 个结果`;
  searchResultsHdr.textContent = `搜索"${searchQuery}"找到 ${results.length} 个书签`;

  searchResultList.innerHTML = '';
  if (results.length === 0) {
    searchResultList.innerHTML = `<div class="empty-state" style="padding:40px;"><p>没有找到匹配的书签</p></div>`;
    return;
  }

  results.forEach(bm => {
    const el = createBookmarkCard(bm);
    searchResultList.appendChild(el);
  });
}

// ===== CSV Export =====
document.getElementById('btnExport').addEventListener('click', () => {
  const folder = allBookmarksMap[currentFolderId];
  if (!folder || !folder.children) return;

  const rows = [['title', 'url']];
  function collectBookmarks(nodes) {
    nodes.forEach(n => {
      if (!n.children) {
        rows.push([n.title || '', n.url || '']);
      } else {
        collectBookmarks(n.children);
      }
    });
  }
  collectBookmarks(folder.children);

  if (rows.length <= 1) {
    toast('当前文件夹没有书签可导出', 'warning');
    return;
  }

  const csv = rows.map(r => r.map(escapeCSV).join(',')).join('\n');
  const bom = '\uFEFF';
  const blob = new Blob([bom + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `bookmarks_${folder.title || 'export'}_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);

  toast(`已导出 ${rows.length - 1} 个书签`, 'success');
});

// ===== CSV Import =====
document.getElementById('btnImport').addEventListener('click', () => {
  document.getElementById('csvFileInput').click();
});

document.getElementById('csvFileInput').addEventListener('change', async e => {
  const file = e.target.files[0];
  if (!file) return;
  e.target.value = ''; // reset

  const text = await file.text();
  const rows = parseCSV(text);

  if (rows.length < 2) {
    toast('CSV 文件为空或格式不正确', 'warning');
    return;
  }

  // Detect header
  const header = rows[0].map(h => h.toLowerCase().trim());
  const titleIdx = header.indexOf('title');
  const urlIdx = header.indexOf('url');

  if (titleIdx === -1 || urlIdx === -1) {
    toast('CSV 缺少 title 或 url 列头', 'error');
    return;
  }

  const dataRows = rows.slice(1);
  let imported = 0;
  let failed = 0;

  for (const row of dataRows) {
    const title = row[titleIdx];
    const url = row[urlIdx];
    if (!title || !url) { failed++; continue; }
    try {
      await chrome.bookmarks.create({ title, url, parentId: currentFolderId });
      imported++;
    } catch {
      failed++;
    }
  }

  toast(`导入完成：${imported} 成功${failed > 0 ? `，${failed} 失败` : ''}`, imported > 0 ? 'success' : 'warning');
  await loadBookmarks();
});

// ===== Sidebar Resize =====
let isResizing = false;
resizeHandle.addEventListener('mousedown', e => {
  isResizing = true;
  resizeHandle.classList.add('dragging');
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  e.preventDefault();
});

document.addEventListener('mousemove', e => {
  if (!isResizing) return;
  const newWidth = Math.max(180, Math.min(400, e.clientX));
  sidebarEl.style.width = newWidth + 'px';
});

document.addEventListener('mouseup', () => {
  if (isResizing) {
    isResizing = false;
    resizeHandle.classList.remove('dragging');
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  }
});

// ===== Keyboard Shortcuts =====
document.addEventListener('keydown', e => {
  // Ctrl/Cmd + F: Focus search
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
  // Escape: Clear search or close modal
  if (e.key === 'Escape') {
    if (document.querySelector('.modal-overlay.active')) return; // modal handles its own close
    if (searchQuery) {
      searchInput.value = '';
      searchQuery = '';
      searchClearBtn.classList.remove('visible');
      renderContent();
    }
  }
});

// ===== Enter key in modals =====
document.getElementById('bmUrl').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('bmSave').click();
});
document.getElementById('bmTitle').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('bmUrl').focus();
});
document.getElementById('fmTitle').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('fmSave').click();
});

// ===== Init =====
loadBookmarks().then(() => {
  // Listen for bookmark changes from other sources
  chrome.bookmarks.onChanged.addListener(() => loadBookmarks());
  chrome.bookmarks.onCreated.addListener(() => loadBookmarks());
  chrome.bookmarks.onRemoved.addListener(() => loadBookmarks());
  chrome.bookmarks.onMoved.addListener(() => loadBookmarks());
});
