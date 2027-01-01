// Proves the fork's installer on a CI runner: official release -> this build over it -> official release again, one
// profile throughout. It installs and quits Orca, so it refuses to run anywhere but on a CI runner.
// node tests/tools/fork-gate/gate.mjs <official setup.exe> <fork setup.exe> <report dir>

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  closeApp,
  createTerminalTab,
  dismissOverlays,
  ensureTerminal,
  launchInstalledApp,
  typeLine
} from '../win-update-e2e/app-driver.mjs'
import { silentInstall } from '../win-update-e2e/installer-steps.mjs'
import { buildFreshProfile, createSeededRepo } from '../win-update-e2e/onboarding-profile.mjs'

const [officialSetup, forkSetup, reportDir] = process.argv.slice(2).map((arg) => path.resolve(arg))
if (!process.env.GITHUB_ACTIONS || !reportDir) {
  throw new Error(
    'Run this on a GitHub runner: gate.mjs <official setup> <fork setup> <report dir>'
  )
}
const here = import.meta.dirname
const work = path.join(process.env.RUNNER_TEMP, 'fork-gate')
const userData = path.join(work, 'profile')
const chatLog = path.join(work, 'claude.jsonl')
const inputsLog = path.join(work, 'claude-inputs.jsonl')
mkdirSync(reportDir, { recursive: true })

// --- Checks: every one runs, so one CI round names all that is broken ---
const results = []
let page
async function check(name, run) {
  const started = Date.now()
  let error
  try {
    await run()
  } catch (caught) {
    error = caught
    await shot(`failed-${String(results.length)}`)
  }
  results.push({ name, ok: !error })
  console.log(`${error ? 'FAIL' : 'ok  '} ${name} (${String(Date.now() - started)} ms)`)
  if (error) {
    console.log(
      String(error.stack ?? error)
        .split('\n')
        .slice(0, 14)
        .join('\n')
    )
  }
}
const shot = (name) =>
  page?.screenshot({ path: path.join(reportDir, `${name}.png`), timeout: 15_000 }).catch(() => {})
async function until(read, message, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs
  let last
  while (Date.now() < deadline) {
    last = await Promise.resolve(read()).catch((error) => void (last = String(error)))
    if (last) {
      return last
    }
    await sleep(250)
  }
  throw new Error(`timed out: ${message}`)
}

// --- Fixtures ---
function writePlugin(id, panels) {
  const dir = path.join(work, 'plugins', id)
  mkdirSync(dir, { recursive: true })
  cpSync(path.join(here, 'worker.mjs'), path.join(dir, 'worker.mjs'))
  for (const panel of panels) {
    writeFileSync(
      path.join(dir, `${panel}.html`),
      `<!doctype html><body>Hello from ${panel}</body>`
    )
  }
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
      // A status bar item keeps the worker running from the start.
      statusBarItems: [{ id: 'gate-status', text: `Gate ${id}`, icon: 'database' }]
    },
    capabilities: ['workspace:read', 'workspace:write', 'agent:launch'].map((kind) => ({ kind }))
  }
  writeFileSync(path.join(dir, 'orca-plugin.json'), JSON.stringify(manifest, null, 2))
  return dir
}
async function callPlugin(id, method, params) {
  const port = readFileSync(path.join(tmpdir(), `orca-fork-gate-${id}.port`), 'utf8')
  const response = await fetch(`http://127.0.0.1:${port}`, {
    method: 'POST',
    body: JSON.stringify({ method, params })
  })
  return response.json()
}
async function norca(method, params) {
  const answer = await callPlugin('norca', method, params)
  assert.ok(!answer.error, `${method}: ${JSON.stringify(answer.error)}`)
  return answer.result
}
const change = (method, params) => norca('norca.change', { method, params })
/** The call Orca's own window makes, so it works on the official build too. */
async function runtime(method, params = {}) {
  const reply = await page.evaluate((call) => window.api.runtime.call(call), { method, params })
  assert.ok(reply.ok, `${method}: ${JSON.stringify(reply.error)}`)
  return reply.result
}
function findRow(value, sessionId) {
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
const agentRow = async (sessionId) => findRow(await runtime('worktree.ps'), sessionId)
const closedThread = async (id) =>
  (await runtime('threads.list')).threads.find((thread) => thread.id === id) ?? null
/** Orca lists the chats of an earlier run a few seconds after it starts. */
const named = (sessionId, name) =>
  until(async () => {
    const closed = (await runtime('threads.list')).threads.find(
      (thread) => thread.chatSessionId === sessionId
    )
    return ((await agentRow(sessionId))?.conversationName ?? closed?.title) === name
  }, `a chat named ${name}`)
const visible = (selector) => page.locator(`${selector}:visible`)
const chatTab = (title) =>
  visible('[data-testid="sortable-tab"]').filter({ hasText: title }).first()
const openChat = (sessionId) => norca('norca.openChat', { sessionId, workspaceId: worktreeId })
const frontIs = (entityId, message) =>
  until(async () => (await norca('tabs.readActive')).tab?.entityId === entityId, message)
const sentPrompts = () => (existsSync(inputsLog) ? readFileSync(inputsLog, 'utf8') : '')

// --- Install and data evidence ---
function appFiles(exePath) {
  const asar = readFileSync(path.join(path.dirname(exePath), 'resources', 'app.asar'))
  return {
    isFork: asar.includes('norca.openProjectSettings'),
    hash: createHash('sha256').update(asar).digest('hex')
  }
}
/** The version is the same on both sides, so only the program itself tells that the copy finished. */
async function install(setup, expectFork) {
  const { exePath } = silentInstall(setup)
  const files = await until(
    () => {
      const now = appFiles(exePath)
      return now.isFork === expectFork && now
    },
    `the ${expectFork ? 'fork' : 'official'} program in ${exePath}`,
    120_000
  )
  await sleep(3_000)
  assert.deepEqual(appFiles(exePath), files, 'the installer was still copying')
  return exePath
}
/** The version and tables of every database Orca owns; Chromium keeps its own per plugin and GPU. Indexes stay out:
 *  Orca adds some half a minute after a start. */
function dataShape() {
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
async function launch(exePath, seedProfile = null) {
  for (const id of ['norca', 'other']) {
    rmSync(path.join(tmpdir(), `orca-fork-gate-${id}.port`), { force: true })
  }
  const launched = await launchInstalledApp({ exePath, userDataDir: userData, seedProfile })
  page = launched.page
  await page.setViewportSize({ width: 1400, height: 900 }).catch(() => {})
  await page.waitForFunction(() => Boolean(window.api?.plugins && document.body.innerText.trim()))
  return launched.app
}
async function approvePlugins() {
  await page.evaluate(async () => {
    for (const plugin of await window.api.plugins.list()) {
      if (plugin.consentFingerprint) {
        await window.api.plugins.consent({
          pluginKey: plugin.pluginKey,
          reviewedFingerprint: plugin.consentFingerprint,
          decision: 'approve'
        })
      }
    }
  })
}
const pluginsRun = () =>
  until(
    () =>
      ['norca', 'other'].every((id) =>
        existsSync(path.join(tmpdir(), `orca-fork-gate-${id}.port`))
      ),
    'both gate plugins running',
    60_000
  )
async function launchChat(text, delivery, call) {
  const answer = await call('agent.launch', {
    agent: 'claude',
    target: { kind: 'existing', worktree: `id:${worktreeId}` },
    surface: 'chat',
    ...(text ? { prompt: { text, delivery } } : {}),
    presentation: 'focused'
  })
  assert.equal(answer.outcome.kind, 'structured', JSON.stringify(answer))
  return answer.outcome.sessionId
}

// --- Seed ---
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })
const repo = createSeededRepo(path.join(work, 'repo'))
writeFileSync(path.join(repo.path, 'gate.txt'), 'selected in the editor\n')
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
  devPluginPaths: [writePlugin('norca', ['left-tasks', 'right-tasks']), writePlugin('other', [])],
  nativeChatProviders: { claude: true, codex: true },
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
let worktreeId
let oldChat
let oldTabs

// --- 1. The official release makes the data ---
let exePath = await install(officialSetup, false)
let app = await launch(exePath, profile)
await check('official: a workspace with a terminal, a chat and the plugins', async () => {
  await dismissOverlays(page)
  await approvePlugins()
  // The start page is in front; the repository's own checkout is the workspace under test.
  await page.getByText('main', { exact: true }).first().click()
  await visible('[data-terminal-tab-id]')
    .or(page.getByRole('button', { name: 'New tab' }))
    .first()
    .waitFor()
  await ensureTerminal(page, { timeoutMs: 120_000 })
  await typeLine(page, 'echo made-by-official')
  worktreeId = (await runtime('worktree.ps')).worktrees.find((row) => row.isMainWorktree).worktreeId
  await pluginsRun()
  oldChat = await launchChat('reply: Answer on the official build', 'submit', runtime)
  // `launch` opens the tab behind the terminal; only a click brings it to the front on this release.
  await chatTab('Answer on').click()
  await page.getByText('Answer on the official build', { exact: true }).last().waitFor()
  await runtime('agentSession.rename', { sessionId: oldChat, name: 'Official chat' })
  // A snooze and back makes the threads database, which Orca creates on first use.
  const { thread } = await until(async () => {
    const row = await agentRow(oldChat)
    return row?.thread && !row.thread.running && row
  }, 'the chat idle')
  await runtime('threads.change', { id: thread.id, action: 'snooze', forMs: 3_600_000 })
  await runtime('threads.change', { id: thread.id, action: 'wake' })
  await chatTab('Official chat').waitFor()
  await sleep(2_000)
  oldTabs = await visible('[data-testid="sortable-tab"]').count()
  await shot('1-official')
})
await check(
  'official: refuses the fork methods, and puts the left panel in the right sidebar',
  async () => {
    const answer = await callPlugin('norca', 'tabs.readActive')
    console.log('     official answer:', JSON.stringify(answer))
    assert.ok(answer.error)
    await page.locator('[aria-label*="Gate left-tasks"]').first().waitFor({ state: 'attached' })
  }
)
await closeApp(app, 20_000)
const officialShape = dataShape()
console.log('     databases:', Object.keys(officialShape).join(', '))

// --- 2. This build over it ---
exePath = await install(forkSetup, true)
app = await launch(exePath)
const rail = page.getByRole('button', { name: 'Gate left-tasks', exact: true })
await check('upgrade: keeps the workspace, terminal, chat and plugin approval', async () => {
  await dismissOverlays(page)
  await pluginsRun()
  await until(
    async () => (await visible('[data-testid="sortable-tab"]').count()) === oldTabs,
    `${String(oldTabs)} tabs`,
    60_000
  )
  await named(oldChat, 'Official chat')
  await shot('2-upgraded')
})
await check('left panel: opens from its own rail button in place of the list', async () => {
  await rail.click()
  await until(
    async () => (await rail.getAttribute('aria-pressed')) === 'true',
    'the button pressed'
  )
  await sleep(1_500)
  await shot('3-left-panel')
})
await check('left panel: only the right panel has a right sidebar button', async () => {
  const labels = await page.evaluate(() =>
    [...document.querySelectorAll('[aria-label*="-tasks"]')].map((item) => item.ariaLabel)
  )
  assert.equal(labels.filter((label) => label.includes('Gate left-tasks')).length, 1, `${labels}`)
  assert.ok(
    labels.some((label) => label.includes('Gate right-tasks')),
    `${labels}`
  )
})
await check('left panel: drags wider, and keeps its width and place after a reload', async () => {
  const edge = async () =>
    page.evaluate(() => {
      const frame = [...document.querySelectorAll('iframe, webview')].find((element) => {
        const box = element.getBoundingClientRect()
        return box.width > 100 && box.left < 200
      })
      const box = frame?.getBoundingClientRect()
      return box ? { left: box.left, right: box.right, y: box.top + 200 } : null
    })
  const before = await until(edge, 'the panel frame')
  await page.mouse.move(before.right, before.y)
  await page.mouse.down()
  await page.mouse.move(before.right + 60, before.y, { steps: 4 })
  await page.mouse.move(before.right + 120, before.y, { steps: 4 })
  await page.mouse.up()
  const after = await until(edge, 'the panel frame')
  assert.ok(Math.abs(after.right - before.right - 120) < 8, JSON.stringify({ before, after }))
  await page.reload()
  const reloaded = await until(edge, 'the panel frame after a reload', 60_000)
  assert.ok(Math.abs(reloaded.right - after.right) < 2, JSON.stringify({ after, reloaded }))
  await shot('4-left-panel-wide')
})
await check("left panel: Ctrl+B shows Orca's list again, and once more the panel", async () => {
  await visible('[data-testid="sortable-tab"]').first().click()
  await page.keyboard.press('Control+b')
  await until(async () => (await rail.getAttribute('aria-pressed')) === 'false', 'the list back')
  await sleep(600)
  await shot('5-list-back')
  await page.keyboard.press('Control+b')
  await until(async () => (await rail.getAttribute('aria-pressed')) === 'true', 'the panel back')
})
await check('front tab: terminal, chat and editor give their id and selected text', async () => {
  await createTerminalTab(page)
  await typeLine(page, 'echo picked-in-terminal')
  await sleep(2_000)
  const screen = (await norca('tabs.readActive')).tab.entityId
  const box = await visible(`[data-terminal-tab-id="${screen}"] .xterm-screen`)
    .first()
    .boundingBox()
  await page.mouse.move(box.x + 2, box.y + 4)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 60, box.y + 120, { steps: 8 })
  await page.mouse.up()
  const terminal = (await norca('tabs.readActive')).tab
  assert.equal(terminal.contentType, 'terminal')
  assert.match(terminal.selectedText, /picked-in-terminal/)

  // The chat's tab is behind the terminal here, as it is when a task's chat is clicked in the panel.
  await openChat(oldChat)
  await frontIs(oldChat, 'the open chat in front')
  const answer = page.getByText('Answer on the official build', { exact: true }).last()
  await answer.waitFor()
  await answer.click({ clickCount: 3 })
  const chat = await until(async () => {
    const { tab } = await norca('tabs.readActive')
    return tab.selectedText && tab
  }, 'text selected in the chat')
  assert.match(chat.selectedText, /Answer on the official build/)
  console.log('     chat tab:', JSON.stringify(chat))

  await norca('editor.open', { workspaceId: worktreeId, path: 'gate.txt' })
  await visible('.monaco-editor .view-lines').first().click()
  await page.keyboard.press('Control+a')
  const editor = await until(async () => {
    const { tab } = await norca('tabs.readActive')
    return tab.contentType === 'editor' && tab.selectedText && tab
  }, 'text selected in the editor')
  assert.match(editor.selectedText, /selected in the editor/)
  assert.match(editor.entityId, /gate\.txt/)
})
let chat
await check('new chat: starts in main as an unsent draft and takes its name', async () => {
  chat = await launchChat('', null, change)
  await norca('norca.draftChat', {
    sessionId: chat,
    workspaceId: worktreeId,
    text: 'Draft from the task page\n\n- a point'
  })
  await change('agentSession.rename', { sessionId: chat, name: 'Task from Notion' })
  const drafted = () =>
    until(
      () =>
        page.evaluate(() =>
          [
            ...document.querySelectorAll(
              '[data-native-chat-root="true"] [role="textbox"], [data-native-chat-root="true"] textarea'
            )
          ].some(
            (box) =>
              box.checkVisibility() &&
              /Draft from the task page[^]*a point/.test(box.value ?? box.innerText)
          )
        ),
      'the draft in the composer'
    )
  await drafted()
  await visible('[data-testid="sortable-tab"]').filter({ hasText: 'Task from Notion' }).waitFor()
  await sleep(1_000)
  assert.ok(!sentPrompts().includes('Draft from the task page'), 'the draft was sent')
  await shot('6-new-chat-draft')
  await page.reload()
  await pluginsRun()
  await drafted()
})
await check('complete: refuses a running chat, then closes its tab once it is idle', async () => {
  await page.locator('[data-native-chat-root="true"]:visible').getByRole('textbox').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('slow work')
  await page.keyboard.press('Enter')
  const row = await until(async () => {
    const now = await agentRow(chat)
    return now?.thread?.running && now
  }, 'the chat running')
  console.log('     agent row:', JSON.stringify(row))
  const refused = await callPlugin('norca', 'norca.change', {
    method: 'threads.change',
    params: { id: row.thread.id, action: 'done' }
  })
  assert.match(refused.error?.message ?? '', /thread_running/)
  await visible('[data-native-chat-critical-action="stop"]').click()
  await until(async () => !(await agentRow(chat))?.thread?.running, 'the chat idle')
  await change('threads.change', { id: row.thread.id, action: 'done' })
  await visible('[data-testid="sortable-tab"]')
    .filter({ hasText: 'Task from Notion' })
    .waitFor({ state: 'detached' })
  const closed = await until(() => closedThread(row.thread.id), 'the closed thread')
  console.log('     closed thread:', JSON.stringify(closed))
  assert.equal(closed.state, 'done')
  assert.equal(closed.chatSessionId, chat)
})
await check('open: brings a completed chat back in a tab', async () => {
  await openChat(chat)
  await chatTab('Task from Notion').waitFor()
  await frontIs(chat, 'the completed chat in front')
})
await check('snooze: hides a chat until a date years away', async () => {
  const { thread } = await until(async () => {
    const row = await agentRow(chat)
    return row?.thread && row
  }, 'the chat row')
  await change('threads.change', { id: thread.id, action: 'snooze', forMs: 8_640_000_000_000 })
  const state = await until(async () => {
    const now = (await agentRow(chat))?.thread?.state ?? (await closedThread(thread.id))?.state
    return now === 'snoozed' && now
  }, 'the chat snoozed')
  assert.equal(state, 'snoozed')
  await shot('7-snoozed')
})
await check('delete: removes a chat for good', async () => {
  const gone = await launchChat('reply: Soon deleted', 'submit', change)
  await page.getByText('Soon deleted', { exact: true }).last().waitFor()
  await until(async () => !(await agentRow(gone))?.thread?.running, 'the chat idle')
  await sleep(1_500)
  await change('agentSession.delete', { sessionId: gone })
  await until(async () => !(await agentRow(gone)), 'the chat row gone')
})
await check("project settings: opens the project's own page", async () => {
  await norca('norca.openProjectSettings', { projectId: repo.id })
  await until(
    () => page.evaluate((name) => document.body.innerText.includes(name), repo.displayName),
    'the page'
  )
  await sleep(1_000)
  await shot('8-project-settings')
  await page.keyboard.press('Escape')
})
await check('guards: another plugin may read the front tab but act on no chat', async () => {
  assert.ok(!(await callPlugin('other', 'tabs.readActive')).error)
  for (const [method, params] of [
    ['norca.read', { method: 'worktree.ps', params: {} }],
    ['norca.change', { method: 'agentSession.delete', params: { sessionId: oldChat } }],
    ['norca.openChat', { sessionId: oldChat, workspaceId: worktreeId }],
    ['norca.draftChat', { sessionId: oldChat, workspaceId: worktreeId, text: 'x' }],
    ['norca.openProjectSettings', { projectId: repo.id }]
  ]) {
    assert.equal((await callPlugin('other', method, params)).error?.code, 'not_permitted', method)
  }
  assert.ok(
    (await callPlugin('norca', 'norca.change', { method: 'worktree.rm', params: {} })).error
  )
})
await check('front tab: keeps its id, and the left panel its place, after a restart', async () => {
  await norca('editor.open', { workspaceId: worktreeId, path: 'gate.txt' })
  const front = async () => (await norca('tabs.readActive')).tab
  const before = await until(async () => {
    const tab = await front()
    return tab?.contentType === 'editor' && tab
  }, 'the editor in front')
  await sleep(2_000)
  await closeApp(app, 20_000)
  app = await launch(exePath)
  await pluginsRun()
  assert.equal((await until(front, 'a tab in front', 60_000)).id, before.id)
  const button = page.getByRole('button', { name: 'Gate left-tasks', exact: true })
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
})
await closeApp(app, 20_000)
const forkShape = dataShape()
await check('data: this build leaves every database as the official one made it', () => {
  const added = Object.keys(forkShape).filter((file) => !officialShape[file])
  console.log('     made on first use:', added.join(', ') || 'none')
  assert.deepEqual({ ...forkShape, ...officialShape }, forkShape)
})

// --- 3. And back ---
exePath = await install(officialSetup, false)
app = await launch(exePath)
await check('downgrade: the official release reads everything this build wrote', async () => {
  await dismissOverlays(page)
  await pluginsRun()
  await visible('[data-testid="sortable-tab"]').first().waitFor({ timeout: 60_000 })
  await named(oldChat, 'Official chat')
  await named(chat, 'Task from Notion')
  await chatTab('Official chat').click()
  await page.getByText('Answer on the official build', { exact: true }).last().waitFor()
  await launchChat('reply: Answer after going back', 'submit', runtime)
  await chatTab('Answer after').click()
  await page.getByText('Answer after going back', { exact: true }).last().waitFor()
  await shot('9-downgraded')
})
await closeApp(app, 20_000)
await check('data: the official release leaves every database as this build had it', () => {
  const after = dataShape()
  assert.deepEqual({ ...after, ...forkShape }, after)
})

const failed = results.filter((result) => !result.ok)
console.log(`\n${String(results.length - failed.length)}/${String(results.length)} passed`)
process.exit(failed.length > 0 ? 1 : 0)
