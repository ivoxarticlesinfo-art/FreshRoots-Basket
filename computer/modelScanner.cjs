const fs = require('node:fs/promises')
const path = require('node:path')

function createIoLimiter(maxConcurrency) {
  let active = 0
  const queue = []

  return (operation) => new Promise((resolve, reject) => {
    const start = () => {
      active += 1
      Promise.resolve()
        .then(operation)
        .then(resolve, reject)
        .finally(() => {
          active -= 1
          queue.shift()?.()
        })
    }

    if (active < maxConcurrency) start()
    else queue.push(start)
  })
}

const runIo = createIoLimiter(4)

async function scanModelDirectory(folder, maxDepth, fileSystem = fs) {
  async function walk(folderPath, relativePath, depth) {
    const entries = await runIo(() => fileSystem.readdir(folderPath, { withFileTypes: true }))
    const results = await Promise.all(entries.map(async (entry) => {
      const entryPath = path.join(folderPath, entry.name)
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.gguf')) {
        const metadata = await runIo(() => fileSystem.stat(entryPath))
        const filePath = relativePath ? `${relativePath}/${entry.name}` : entry.name
        return [{
          id: `${folder.id}:${filePath}`,
          directoryId: folder.id,
          directoryName: folder.name,
          name: entry.name,
          relativePath,
          size: metadata.size,
          lastModified: metadata.mtimeMs,
        }]
      }

      if (entry.isDirectory() && depth < maxDepth && !entry.name.startsWith('.')) {
        const childPath = relativePath ? `${relativePath}/${entry.name}` : entry.name
        return walk(entryPath, childPath, depth + 1)
      }

      return []
    }))

    return results.flat()
  }

  return walk(folder.path, '', 0)
}

module.exports = { scanModelDirectory }
