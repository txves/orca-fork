// The gate's stand-in plugin: runs the host call it is sent over HTTP and answers what Orca answered.
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

/** What Orca last said of each open `.gate` editor, by tab. */
let editors = {}

export default async function activate(orca) {
  orca.panels.handle('gate.ask', (_input, { panel }) => {
    editors[panel.editorFile?.tabId ?? 'none'] = panel
    return null
  })
  const server = createServer(async (request, response) => {
    let body = ''
    for await (const chunk of request) {
      body += chunk
    }
    const { method, params } = JSON.parse(body)
    if (method === 'gate.editors') {
      response.end(JSON.stringify({ result: editors }))
      editors = {}
      return
    }
    const answer = await orca.host.call(method, params).then(
      (result) => ({ result: result ?? null }),
      (error) => ({
        error: { code: error?.code ?? null, message: String(error?.message ?? error) }
      })
    )
    response.end(JSON.stringify(answer))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  // Outside the plugin folder: a write in there restarts a development plugin.
  const id = path.basename(import.meta.dirname)
  writeFileSync(path.join(tmpdir(), `orca-fork-gate-${id}.port`), String(server.address().port))
}
