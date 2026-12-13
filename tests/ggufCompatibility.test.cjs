const test = require('node:test')
const assert = require('node:assert/strict')
const { getGgufLoadError } = require('../computer/ggufCompatibility.cjs')

function createFileInfo(tensors) {
  return {
    metadata: {
      general: { architecture: 'qwen35' },
      qwen35: { block_count: 65, nextn_predict_layers: 1 },
    },
    tensorInfo: tensors.map((name) => ({ name })),
  }
}

test('rejects MTP-only GGUF files before native model loading', () => {
  const fileInfo = createFileInfo([
    'output.weight',
    'token_embd.weight',
    'blk.64.attn_q.weight',
    'blk.64.nextn.eh_proj.weight',
  ])

  assert.match(getGgufLoadError(fileInfo), /only MTP .* not the full model/)
})

test('allows complete base models that also contain an MTP layer', () => {
  const fileInfo = createFileInfo([
    'blk.0.attn_q.weight',
    'blk.63.ffn_down.weight',
    'blk.64.nextn.eh_proj.weight',
  ])

  assert.equal(getGgufLoadError(fileInfo), undefined)
})

test('leaves GGUFs without MTP metadata unchanged', () => {
  const fileInfo = createFileInfo(['blk.0.attn_q.weight'])
  delete fileInfo.metadata.qwen35.nextn_predict_layers

  assert.equal(getGgufLoadError(fileInfo), undefined)
})

test('does not reject MTP metadata when tensor information is unavailable', () => {
  const fileInfo = createFileInfo([])

  assert.equal(getGgufLoadError(fileInfo), undefined)
})
