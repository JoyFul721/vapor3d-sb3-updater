import JSZip from 'jszip';
import migrationsData from '../opcode-migrations.json';
import './style.css';

const API_URL = 'https://bfs-web.ccw.site/extensions/vapor3D';
const JSDELIVR_PACKAGE_URL = 'https://data.jsdelivr.com/v1/package/gh/JoyFul721/Vapor3D';
const RELEASE_DOWNLOAD_BASE = 'https://github.com/JoyFul721/Vapor3D/releases/download';
const RELEASE_PROXY_BASE = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/github-release' : '';
const RELEASE_CORS_PROXY = 'https://corsproxy.io/?url=';
// Use Vite proxy in local dev/preview; request CCW directly in production.
const PROXY_BASE = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/ccw-api' : '';
const REQUEST_TIMEOUT_MS = 15000;

const fileInput = document.querySelector('#project-file');
const fileName = document.querySelector('#file-name');
const targetSelect = document.querySelector('#target-version');
const mappingNote = document.querySelector('#mapping-note');
const updateButton = document.querySelector('#update-button');
const status = document.querySelector('#status');
const summary = document.querySelector('#summary');
const dropzone = document.querySelector('.dropzone');

let selectedFile = null;
let project = null;
let versions = [];
let ccwVersions = null;
let githubVersions = null;
const migrations = (Array.isArray(migrationsData.migrations) ? migrationsData.migrations : [])
  .map((item) => ({ version: versionText(item.version ?? item.to ?? item.from), map: item.map }))
  .filter((item) => item.version)
  .sort((a, b) => compareVersions(a.version, b.version));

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
  throw new Error('Missing extensionURLs in project.json.');
}

function extensionEntries(json) {
  return Object.entries(getExtensionURLs(json)).filter(([id, url]) =>
    `${id} ${url}`.toLowerCase().includes('vapor3d'),
  );
}

function normalizeVersions(body) {
  const payload = Array.isArray(body?.versions) ? body : body?.body;
  if (!Array.isArray(payload?.versions)) throw new Error('Missing body.versions in CCW response.');
  return payload.versions.map((item) => {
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
    if (error.name === 'AbortError') throw new Error(`Timeout (${REQUEST_TIMEOUT_MS / 1000}s): ${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function syncVersionOptions() {
  const target = targetSelect.value;
  const sorted = [...new Set(versions)].sort(compareVersions).reverse();

  targetSelect.replaceChildren(new Option('Select version', ''));
  for (const version of sorted) targetSelect.add(new Option(version, version));
  if (target && sorted.includes(target)) targetSelect.value = target;

  targetSelect.disabled = sorted.length === 0;
  const applicable = targetSelect.value
    ? migrations.filter((item) => compareVersions(item.version, targetSelect.value) <= 0).length
    : 0;
  mappingNote.textContent = targetSelect.value
    ? `${applicable} opcode map${applicable === 1 ? '' : 's'}`
    : `${migrations.length} opcode map${migrations.length === 1 ? '' : 's'}`;
  updateButton.disabled = !selectedFile || !project || !targetSelect.value;
}

async function loadVersions() {
  const source = document.querySelector('input[name="source"]:checked').value;
  try {
    if (source === 'ccw') {
      versions = (await loadCcwVersions()).map((item) => item.version);
      syncVersionOptions();
      setStatus(versions.length ? 'CCW versions loaded' : 'No CCW versions available', versions.length ? 'success' : '');
      return;
    }

    const response = await fetchWithTimeout(JSDELIVR_PACKAGE_URL);
    if (!response.ok) throw new Error(`jsDelivr version index HTTP ${response.status}`);
    const packageInfo = await response.json();
    versions = (Array.isArray(packageInfo?.versions) ? packageInfo.versions : [])
      .filter((version) => /^\d+(?:\.\d+){1,3}$/.test(version));
    syncVersionOptions();
    setStatus(versions.length ? 'GitHub Release versions loaded' : 'No GitHub Release versions available', versions.length ? 'success' : '');
  } catch (error) {
    console.error('[vapor3d] loadVersions failed', error);
    setStatus(`Load failed: ${error.message}`, 'error');
    targetSelect.disabled = false;
  }
}
async function loadCcwVersions() {
  if (ccwVersions) return ccwVersions;
  const url = PROXY_BASE ? `${PROXY_BASE}${new URL(API_URL).pathname}` : API_URL;
  const response = await fetchWithTimeout(url);
  if (!response.ok) throw new Error(`CCW API HTTP ${response.status}`);
  ccwVersions = normalizeVersions(await response.json());
  return ccwVersions;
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
    if (!entry) throw new Error('Missing project.json.');
    project = JSON.parse(await entry.async('text'));
    if (!project || typeof project !== 'object' || !Array.isArray(project.targets)) {
      throw new Error('Invalid project.json.');
    }
    if (!extensionEntries(project).length) throw new Error('No Vapor3D extension URL found.');
    setStatus('Project loaded', 'success');
  } catch (error) {
    project = null;
    setStatus(`Read failed: ${error.message || 'Invalid ZIP'}`, 'error');
  }
  syncVersionOptions();
}

function applyOpcodeMigrations(json, chain) {
  let count = 0;
  for (const migration of chain) {
    if (!migration.map || typeof migration.map !== 'object' || Array.isArray(migration.map)) {
      throw new Error(`Invalid map for ${migration.version}.`);
    }
    if (Object.values(migration.map).some((opcode) => typeof opcode !== 'string')) {
      throw new Error(`Invalid opcode target in ${migration.version} map.`);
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
  const source = document.querySelector('input[name="source"]:checked').value;
  if (source === 'ccw') {
    const metadata = (await loadCcwVersions()).find((item) => item.version === version);
    if (!metadata?.assetUri) throw new Error(`No CCW assetUri for ${version}.`);
    return metadata.assetUri;
  }

  const releasePath = `/JoyFul721/Vapor3D/releases/download/v${version}/vapor3d.js`;
  const releaseUrl = `${RELEASE_DOWNLOAD_BASE}/v${version}/vapor3d.js`;
  const url = RELEASE_PROXY_BASE
    ? `${RELEASE_PROXY_BASE}${releasePath}`
    : `${RELEASE_CORS_PROXY}${encodeURIComponent(releaseUrl)}`;
  const response = await fetchWithTimeout(url);
  if (!response.ok) throw new Error(`GitHub Release asset HTTP ${response.status} for ${version}.`);
  return `data:text/javascript;base64,${encodeBase64(await response.text())}`;
}
async function updateProject() {
  updateButton.disabled = true;
  setStatus('Working...');
  try {
    const to = targetSelect.value;
    if (!extensionEntries(project).length) throw new Error('No Vapor3D extension URL found.');
    const chain = migrations.filter((item) => compareVersions(item.version, to) <= 0);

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
    const sourceName = document.querySelector('input[name="source"]:checked').value;
    anchor.download = `${selectedFile.name.replace(/\.sb3$/i, '')}_${sourceName}_${to}.sb3`;
    anchor.click();
    URL.revokeObjectURL(url);

    summary.innerHTML = `<strong>Done</strong><span>Opcodes replaced: ${replacedOpcodes}</span><span>Version: ${to}</span>`;
    summary.hidden = false;
    setStatus('Downloaded', 'success');
  } catch (error) {
    setStatus(error.message || 'Update failed.', 'error');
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
targetSelect.addEventListener('change', syncVersionOptions);
for (const input of document.querySelectorAll('input[name="source"]')) {
  input.addEventListener('change', () => {
    versions = [];
    syncVersionOptions();
    setStatus('Loading versions...');
    void loadVersions();
  });
}
updateButton.addEventListener('click', () => void updateProject());

void loadVersions();
