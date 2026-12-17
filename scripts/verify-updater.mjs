import fs from 'fs'
import path from 'path'
import os from 'os'
import assert from 'assert'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const require = createRequire(import.meta.url)
const ts = require('typescript')
const ModuleCtor = require('module')

const origLoad = ModuleCtor._load
ModuleCtor._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getVersion: () => '1.8.0', getPath: () => os.tmpdir(), quit: () => {} },
      BrowserWindow: { getAllWindows: () => [] },
      dialog: {},
      net: {},
      shell: {}
    }
  }
  return origLoad.apply(this, arguments)
}

function loadTsModule(relPath) {
  const fullPath = path.join(projectRoot, relPath)
  const source = fs.readFileSync(fullPath, 'utf-8')
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true
    }
  })
  const tempPath = path.join(
    os.tmpdir(),
    `knote-upd-test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.cjs`
  )
  fs.writeFileSync(tempPath, transpiled.outputText, 'utf-8')
  try {
    return require(tempPath)
  } finally {
    fs.rmSync(tempPath, { force: true })
  }
}

const { normalizeGithubRepo, compareSemver, scanFolderForUpdate } = loadTsModule(
  'src/main/updater.ts'
)

// 1. SemVer tests
assert.strictEqual(compareSemver('1.8.1', '1.8.0'), 1)
assert.strictEqual(compareSemver('1.10.0', '1.9.9'), 1)
assert.strictEqual(compareSemver('v2.0.0', '1.8.0'), 1)
assert.strictEqual(compareSemver('1.8.0', '1.8.0'), 0)
assert.strictEqual(compareSemver('1.7.9', '1.8.0'), -1)

// 2. GitHub repo URL normalization
assert.strictEqual(normalizeGithubRepo('alice/knote'), 'alice/knote')
assert.strictEqual(normalizeGithubRepo('https://github.com/alice/knote/'), 'alice/knote')
assert.strictEqual(normalizeGithubRepo('https://github.com/alice/knote.git'), 'alice/knote')
assert.strictEqual(normalizeGithubRepo('invalid slug with spaces'), '')

// 3. Local / Cloud update folder scanner (filename + latest.json)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'knote-update-folder-'))
try {
  fs.writeFileSync(path.join(tmpDir, 'knote-1.7.0-setup.exe'), 'old')
  fs.writeFileSync(path.join(tmpDir, 'knote-1.8.0-setup.exe'), 'current')
  assert.strictEqual(scanFolderForUpdate(tmpDir, '1.8.0', 'win32'), null)

  fs.writeFileSync(path.join(tmpDir, 'knote-1.9.0-setup.exe'), 'newer')
  fs.writeFileSync(
    path.join(tmpDir, 'latest.json'),
    JSON.stringify({
      version: '1.9.0',
      file: 'knote-1.9.0-setup.exe',
      notes: '新增星連 Logo 與效能提升'
    }),
    'utf-8'
  )
  const hit = scanFolderForUpdate(tmpDir, '1.8.0', 'win32')
  assert(hit && hit.version === '1.9.0', 'Expected 1.9.0 hit')
  assert.strictEqual(hit.fileName, 'knote-1.9.0-setup.exe')
  assert(hit.releaseNotes && hit.releaseNotes.includes('星連'), 'Expected release notes from latest.json')

  // Even higher version installer overrides manifest
  fs.writeFileSync(path.join(tmpDir, 'knote-1.10.0-setup.exe'), 'newest')
  const hit2 = scanFolderForUpdate(tmpDir, '1.8.0', 'win32')
  assert(hit2 && hit2.version === '1.10.0', 'Expected 1.10.0 to win over 1.9.0')

  console.log('UPDATER VERIFICATION PASSED: semver + githubRepo + folderScanner(latest.json + multi-ver) OK')
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
