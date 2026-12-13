const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { findVisualStudioCode } = require('../computer/codeEditor.cjs')

test('detects the per-user Visual Studio Code installation', () => {
  const expected = path.join('C:\\Users\\User', 'AppData', 'Local', 'Programs', 'Microsoft VS Code', 'Code.exe')
  const result = findVisualStudioCode({
    platform: 'win32',
    environment: { LOCALAPPDATA: 'C:\\Users\\User\\AppData\\Local' },
    existsSync: (candidate) => candidate === expected,
  })

  assert.deepEqual(result, { name: 'Visual Studio Code', executablePath: expected })
})

test('does not claim Visual Studio Code exists on unsupported platforms', () => {
  const result = findVisualStudioCode({
    platform: 'linux',
    environment: { LOCALAPPDATA: 'C:\\Users\\User\\AppData\\Local' },
    existsSync: () => true,
  })
  assert.equal(result, null)
})
