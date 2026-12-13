const fs = require('node:fs')
const path = require('node:path')

function findVisualStudioCode(options = {}) {
  const platform = options.platform ?? process.platform
  const existsSync = options.existsSync ?? fs.existsSync
  const environment = options.environment ?? process.env
  if (platform !== 'win32') return null

  const candidates = [
    environment.LOCALAPPDATA && path.join(environment.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
    environment.LOCALAPPDATA && path.join(environment.LOCALAPPDATA, 'Programs', 'Microsoft VS Code Insiders', 'Code - Insiders.exe'),
    environment.ProgramFiles && path.join(environment.ProgramFiles, 'Microsoft VS Code', 'Code.exe'),
    environment['ProgramFiles(x86)'] && path.join(environment['ProgramFiles(x86)'], 'Microsoft VS Code', 'Code.exe'),
  ].filter(Boolean)

  const executablePath = candidates.find((candidate) => existsSync(candidate))
  if (!executablePath) return null
  return {
    name: path.basename(path.dirname(executablePath)).includes('Insiders') ? 'Visual Studio Code Insiders' : 'Visual Studio Code',
    executablePath,
  }
}

module.exports = { findVisualStudioCode }
