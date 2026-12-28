import JSZip from 'jszip';
import migrationsData from '../opcode-migrations.json';
import './style.css';

const API_URL = 'https://bfs-web.ccw.site/extensions/vapor3D';
const GITHUB_RELEASE_BASE = 'https://github.com/JoyFul721/Vapor3D/releases/download';
// Set to a same-origin proxy prefix when the CCW API is not CORS-accessible.
const PROXY_BASE = '';
const REQUEST_TIMEOUT_MS = 15000;

const fileInput = document.querySelector('#project-file');
const fileName = document.querySelector('#file-name');
const currentSelect = document.querySelector('#current-version');
const targetSelect = document.querySelector('#target-version');
const mappingNote = document.querySelector('#mapping-note');
const updateButton = document.querySelector('#update-button');
const status = document.querySelector('#status');
const summary = document.querySelector('#summary');
const dropzone = document.querySelector('.dropzone');

let selectedFile = null;
let project = null;
let ccwVersions = [];
const migrations = Array.isArray(migrationsData.migrations) ? migrationsData.migrations : [];

function setStatus(message, kind = '') {
  status.textContent = message;
  status.className = `status ${kind}`.trim();
}

function versionText(value) {
  if (typeof value === 'string') return value.replace(/^v/i, '');
  if (value && typeof value === 'object') {
    const version = value.version ?? value.name ?? value.tag ?? value.id;
    return typeof version === 'string' ? version.replace(/^v/i, '') : '';
  }
  return '';
}

function semver(value) {
  const match = String(value).match(/(?:^|[^0-9])v?(\d+\.\d+(?:\.\d+){0,2}(?:[-+][\w.-]+)?)/i);
  return match?.[1] ?? '';
}

function compareVersions(left, right) {
  const a = left.split(/[.+-]/).slice(0, 3).map(Number);
  const b = right.split(/[.+-]/).slice(0, 3).map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

function getExtensionURLs(json) {
  const urls = json.extensionURLs;
  if (urls && typeof urls === 'object' && !Array.isArray(urls)) return urls;
  throw new Error('project.json 中没有可识别的 extensionURLs 对象。');
}

function extensionEntries(json) {
  return Object.entries(getExtensionURLs(json)).filter(([id, url]) =>
    `${id} ${url}`.toLowerCase().includes('vapor3d'),
  );
}

function inferCurrentVersion(json) {
  for (const [, url] of extensionEntries(json)) {
    const matchedVersion = ccwVersions.find((item) => item.assetUri && item.assetUri === url);
    if (matchedVersion) return matchedVersion.version;
    const fromData = typeof url === 'string' && url.startsWith('data:')
      ? decodeURIComponent(url.slice(0, 256))
      : String(url);
    const match = semver(fromData);
    if (match) return match;
  }
  return '';
}

function normalizeVersions(body) {
  if (!Array.isArray(body?.versions)) throw new Error('CCW API 响应缺少 body.versions 版本列表。');
  return body.versions.map((item) => {
    const version = versionText(item);
    if (!version) return null;
    const assetUri = typeof item === 'object' && item ? item.assetUri : undefined;
    return { version, assetUri: typeof assetUri === 'string' ? assetUri : '' };
  }).filter(Boolean);
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error.name === 'AbortError') throw new Error(`请求超时（${REQUEST_TIMEOUT_MS / 1000} 秒）：${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function syncVersionOptions() {
  const current = currentSelect.value;
  const target = targetSelect.value;
  const inferred = project ? inferCurrentVersion(project) : '';
  currentSelect.replaceChildren(new Option('选择当前版本…', ''));
  const versions = [...new Set(ccwVersions.map((item) => item.version))].sort(compareVersions);
  for (const version of versions) currentSelect.add(new Option(version, version));
  if (current && versions.includes(current)) currentSelect.value = current;
  else if (inferred && versions.includes(inferred)) currentSelect.value = inferred;

  const mappedTargets = new Set(migrations.map((migration) => versionText(migration.to)).filter(Boolean));
  const candidates = ccwVersions.filter((item) => mappedTargets.has(item.version));
  targetSelect.replaceChildren(new Option('选择目标版本…', ''));
  for (const item of candidates) {
    const allowed = !currentSelect.value || compareVersions(item.version, currentSelect.value) >= 0;
    const option = new Option(item.version, item.version);
    option.disabled = !allowed;
    targetSelect.add(option);
  }
  if (candidates.some((item) => item.version === target)) targetSelect.value = target;

  currentSelect.disabled = versions.length === 0;
  targetSelect.disabled = candidates.length === 0;
  mappingNote.textContent = migrations.length
    ? `${candidates.length} 个映射目标与 CCW 版本匹配`
    : '映射表目前为空，需先填写 opcode-migrations.json';
  updateButton.disabled = !selectedFile || !project || !currentSelect.value || !targetSelect.value;
}

async function loadVersions() {
  try {
    const url = PROXY_BASE ? `${PROXY_BASE}${new URL(API_URL).pathname}` : API_URL;
    const response = await fetchWithTimeout(url);
    if (!response.ok) throw new Error(`CCW API 返回 HTTP ${response.status}`);
    ccwVersions = normalizeVersions(await response.json());
    syncVersionOptions();
    if (ccwVersions.length) {
      setStatus('版本列表已加载。', 'success');
    } else {
      setStatus('CCW API 未返回可用版本。');
    }
  } catch (error) {
    setStatus(`无法读取 CCW 版本列表：${error.message}。若为跨域限制，请在代码中配置 PROXY_BASE。`, 'error');
    currentSelect.disabled = true;
    targetSelect.disabled = true;
  }
}

async function readProject(file) {
  selectedFile = file;
  project = null;
  summary.hidden = true;
  fileName.textContent = file.name;
  updateButton.disabled = true;
  try {
    const zip = await JSZip.loadAsync(file);
    const entry = zip.file('project.json');
    if (!entry) throw new Error('压缩包根目录缺少 project.json。');
    project = JSON.parse(await entry.async('text'));
    if (!project || typeof project !== 'object' || !Array.isArray(project.targets)) {
      throw new Error('project.json 格式无效：缺少 targets。');
    }
    if (!extensionEntries(project).length) throw new Error('project.json 中未找到 Vapor3D 扩展 URL。');
    setStatus('作品已读取。', 'success');
  } catch (error) {
    project = null;
    setStatus(`无法读取作品：${error.message || '非法 ZIP 文件或无法读取项目数据。'}`, 'error');
  }
  syncVersionOptions();
}

function findMigrationChain(from, to) {
  const queue = [{ version: from, chain: [] }];
  const visited = new Set([from]);
  while (queue.length) {
    const current = queue.shift();
    if (current.version === to) return current.chain;
    for (const migration of migrations) {
      if (versionText(migration.from) !== current.version) continue;
      const next = versionText(migration.to);
      if (!next || visited.has(next)) continue;
      visited.add(next);
      queue.push({ version: next, chain: [...current.chain, migration] });
    }
  }
  return null;
}

function applyOpcodeMigrations(json, chain) {
  let count = 0;
  for (const migration of chain) {
    if (!migration.map || typeof migration.map !== 'object' || Array.isArray(migration.map)) {
      throw new Error(`版本 ${versionText(migration.from)} → ${versionText(migration.to)} 的 map 格式无效。`);
    }
    if (Object.values(migration.map).some((opcode) => typeof opcode !== 'string')) {
      throw new Error(`版本 ${versionText(migration.from)} → ${versionText(migration.to)} 的映射目标必须是字符串。`);
    }
    for (const target of json.targets) {
      for (const block of Object.values(target.blocks ?? {})) {
        if (block && typeof block.opcode === 'string' && Object.hasOwn(migration.map, block.opcode)) {
          block.opcode = migration.map[block.opcode];
          count += 1;
        }
      }
    }
  }
  return count;
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  const chunkSize = 0x8000;
  let binary = '';
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

async function getExtensionSource(version) {
  if (document.querySelector('input[name="source"]:checked').value === 'ccw') {
    const metadata = ccwVersions.find((item) => item.version === version);
    if (!metadata?.assetUri) throw new Error(`CCW 未提供 ${version} 的 assetUri。`);
    return metadata.assetUri;
  }
  const url = `${GITHUB_RELEASE_BASE}/v${version}/vapor3d.js`;
  const response = await fetchWithTimeout(url);
  if (!response.ok) {
    if (response.status === 404) throw new Error(`GitHub Release 中找不到版本 ${version} 的 vapor3d.js（HTTP 404）。`);
    throw new Error(`下载 GitHub 扩展失败：HTTP ${response.status}`);
  }
  return `data:text/javascript;base64,${encodeBase64(await response.text())}`;
}

async function updateProject() {
  updateButton.disabled = true;
  setStatus('正在迁移 opcode 并生成压缩包…');
  try {
    const from = currentSelect.value;
    const to = targetSelect.value;
    if (compareVersions(to, from) < 0) throw new Error('目标版本不能低于当前版本。');
    const chain = findMigrationChain(from, to);
    if (!chain) throw new Error(`找不到从 ${from} 到 ${to} 的完整映射链。`);
    if (!extensionEntries(project).length) throw new Error('project.json 中未找到 Vapor3D 扩展 URL。');

    const updatedProject = structuredClone(project);
    const replacedOpcodes = applyOpcodeMigrations(updatedProject, chain);
    const source = await getExtensionSource(to);
    const extensionURLs = getExtensionURLs(updatedProject);
    const entries = extensionEntries(updatedProject);
    for (const [id] of entries) extensionURLs[id] = source;

    const zip = await JSZip.loadAsync(selectedFile);
    zip.file('project.json', JSON.stringify(updatedProject));
    const output = await zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
    const url = URL.createObjectURL(output);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${selectedFile.name.replace(/\.sb3$/i, '')}_updated.sb3`;
    anchor.click();
    URL.revokeObjectURL(url);

    summary.innerHTML = `<strong>更新完成</strong><span>替换 opcode：${replacedOpcodes}</span><span>扩展来源：${entries.length} 个 Vapor3D URL 已替换</span><span>目标版本：${to}</span>`;
    summary.hidden = false;
    setStatus('已生成更新后的作品；原文件未被修改。', 'success');
  } catch (error) {
    setStatus(error.message || '更新失败。', 'error');
  } finally {
    syncVersionOptions();
  }
}

fileInput.addEventListener('change', () => {
  const [file] = fileInput.files ?? [];
  if (file) void readProject(file);
});

for (const eventName of ['dragenter', 'dragover']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add('dragging');
  });
}
for (const eventName of ['dragleave', 'drop']) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
  });
}
dropzone.addEventListener('drop', (event) => {
  const [file] = event.dataTransfer?.files ?? [];
  if (file) void readProject(file);
});
currentSelect.addEventListener('change', syncVersionOptions);
targetSelect.addEventListener('change', syncVersionOptions);
updateButton.addEventListener('click', () => void updateProject());

void loadVersions();
