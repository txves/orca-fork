// The gate's repository, profile and stand-in plugins, and what it reads from an install and a profile on disk.

import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { buildFreshProfile, createSeededRepo } from '../win-update-e2e/onboarding-profile.mjs'

const here = import.meta.dirname

function writePlugin(work, id, panels) {
  const dir = path.join(work, 'plugins', id)
  mkdirSync(dir, { recursive: true })
  cpSync(path.join(here, 'worker.mjs'), path.join(dir, 'worker.mjs'))
  for (const panel of panels) {
    writeFileSync(
      path.join(dir, `${panel}.html`),
      `<!doctype html><body>Hello from ${panel}</body>`
    )
  }
  // An editor that keeps asking its worker, which notes what Orca says of the editor that asked.
  writeFileSync(
    path.join(dir, 'editor.html'),
    "<!doctype html><body><script>setInterval(() => orca.plugin.request('gate.ask'), 500)</script></body>"
  )
  const manifest = {
    manifestVersion: 2,
    id,
    name: `Gate ${id}`,
    version: '1.0.0',
    description: 'Fork gate fixture.',
    engines: { orca: '>=1.4.291' },
    execution: 'trusted-worker',
    pluginApi: 1,
    main: 'worker.mjs',
    contributes: {
      panels: panels.map((panel) => ({
        id: panel,
        title: `Gate ${panel}`,
        icon: 'database',
        entry: `${panel}.html`,
        ui: 'html',
        whenHidden: 'keep'
      })),
      customEditors: [
        {
          id: 'gate-editor',
          title: `Gate ${id} editor`,
          extensions: [`.gate-${id}`],
          entry: 'editor.html',
          contentKind: 'text',
          priority: 'default',
          frame: 'isolated'
        }
      ],
      // A status bar item keeps the worker running from the start.
      statusBarItems: [{ id: 'gate-status', text: `Gate ${id}`, icon: 'database' }]
    },
    capabilities: ['workspace:read', 'workspace:write', 'agent:launch'].map((kind) => ({ kind }))
  }
  writeFileSync(path.join(dir, 'orca-plugin.json'), JSON.stringify(manifest, null, 2))
  return dir
}

export function seed(work, chatLog) {
  const repo = createSeededRepo(path.join(work, 'repo'))
  writeFileSync(path.join(repo.path, 'gate.txt'), 'selected in the editor\n')
  mkdirSync(path.join(repo.path, 'copy'))
  for (const file of ['same.gate-norca', 'copy/same.gate-norca']) {
    writeFileSync(path.join(repo.path, file), 'the same text\n')
  }
  const stub = path.join(work, 'claude.cmd')
  writeFileSync(
    stub,
    `@echo off\r\n"${process.execPath}" "${path.join(here, '../../e2e/fixtures/structured-claude-stub.cjs')}" "${chatLog}" %*\r\n`
  )
  const profile = buildFreshProfile({ repo })
  Object.assign(profile.settings, {
    telemetry: { ...profile.settings.telemetry, optedIn: false },
    agentCliUpdateMode: 'off',
    experimentalAppRail: true,
    experimentalUnifiedSidebar: true,
    pluginSystemEnabled: true,
    pluginSystemDefaultedOn: true,
    devPluginPaths: [
      writePlugin(work, 'norca', ['left-tasks', 'right-tasks']),
      writePlugin(work, 'other', [])
    ],
    claudeCodeThemeSyncOffer: 'settled',
    agentCmdOverrides: { claude: stub }
  })
  // Orca's own tips open over the window a moment after it starts.
  profile.ui = {
    featureTipsSeenIds: [
      'chat-ui-here',
      'bots-teammate',
      'agent-session-search',
      'orca-cli',
      'cmd-j-palette',
      'voice-dictation'
    ]
  }
  return { repo, profile }
}

export function appFiles(exePath) {
  const asar = readFileSync(path.join(path.dirname(exePath), 'resources', 'app.asar'))
  return {
    isFork: asar.includes('norca.openProjectSettings'),
    hash: createHash('sha256').update(asar).digest('hex')
  }
}

/** The version and tables of every database Orca owns; Chromium keeps its own per plugin and GPU. Indexes stay out:
 *  Orca adds some half a minute after a start. */
export function dataShape(userData) {
  const shape = {}
  // SQLite keeps its own statistics in `sqlite_` tables, and makes them whenever it likes.
  const tables =
    "SELECT sql FROM sqlite_schema WHERE type != 'index' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' ORDER BY sql"
  for (const file of readdirSync(userData, { recursive: true })) {
    const full = path.join(userData, file)
    if (/^(Partitions|GPUPersistentCache)\b/.test(file) || !/\.(db|sqlite3?)$/.test(file)) {
      continue
    }
    if (!statSync(full).isFile()) {
      continue
    }
    const db = new DatabaseSync(full, { readOnly: true })
    shape[file] = [db.prepare('PRAGMA user_version').get(), db.prepare(tables).all()]
    db.close()
  }
  return shape
}

export function findRow(value, sessionId) {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  if (value.orcaSessionId === sessionId) {
    return value
  }
  for (const child of Object.values(value)) {
    const found = findRow(child, sessionId)
    if (found) {
      return found
    }
  }
  return null
}
