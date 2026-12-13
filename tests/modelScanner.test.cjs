const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { scanModelDirectory } = require('../computer/modelScanner.cjs')

function file(name) {
  return { name, isFile: () => true, isDirectory: () => false }
}

function directory(name) {
  return { name, isFile: () => false, isDirectory: () => true }
}

test('scans GGUF files concurrently while respecting hidden folders and depth', async () => {
  const root = path.join('models', 'root')
  const nested = path.join(root, 'nested')
  const deep = path.join(nested, 'deep')
  const extraFiles = Array.from({ length: 8 }, (_, index) => file(`part-${index}.GGUF`))
  const tree = new Map([
    [root, [file('main.gguf'), file('readme.txt'), ...extraFiles, directory('nested'), directory('.hidden')]],
    [nested, [file('child.GGUF'), directory('deep')]],
    [deep, [file('too-deep.gguf')]],
  ])
  let activeStats = 0
  let maximumConcurrentStats = 0
  const fileSystem = {
    async readdir(folderPath) {
      await new Promise((resolve) => setTimeout(resolve, 2))
      return tree.get(folderPath) ?? []
    },
    async stat() {
      activeStats += 1
      maximumConcurrentStats = Math.max(maximumConcurrentStats, activeStats)
      await new Promise((resolve) => setTimeout(resolve, 5))
      activeStats -= 1
      return { size: 1024, mtimeMs: 42 }
    },
  }

  const models = await scanModelDirectory({
    id: 'models',
    name: 'Models',
    path: root,
  }, 1, fileSystem)

  assert.deepEqual(models.map((model) => model.name), [
    'main.gguf',
    'part-0.GGUF',
    'part-1.GGUF',
    'part-2.GGUF',
    'part-3.GGUF',
    'part-4.GGUF',
    'part-5.GGUF',
    'part-6.GGUF',
    'part-7.GGUF',
    'child.GGUF',
  ])
  assert.equal(models[0].relativePath, '')
  assert.equal(models[models.length - 1].relativePath, 'nested')
  assert.equal(maximumConcurrentStats, 4)
  assert.ok(models.every((model) => model.size === 1024 && model.lastModified === 42))
})
