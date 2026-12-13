function getGgufLoadError(fileInfo) {
  const metadata = fileInfo?.metadata
  const architecture = metadata?.general?.architecture
  if (typeof architecture !== 'string') return undefined

  const architectureMetadata = metadata[architecture]
  const blockCount = architectureMetadata?.block_count
  const nextnPredictLayers = architectureMetadata?.nextn_predict_layers
  if (
    !Number.isInteger(blockCount)
    || !Number.isInteger(nextnPredictLayers)
    || nextnPredictLayers < 1
  ) {
    return undefined
  }

  const baseLayerCount = blockCount - nextnPredictLayers
  const tensors = fileInfo.fullTensorInfo ?? fileInfo.tensorInfo ?? []
  const hasBaseLayerWeights = tensors.some(({ name }) => {
    if (typeof name !== 'string') return false
    const match = /^blk\.(\d+)\./.exec(name)
    return match !== null && Number(match[1]) < baseLayerCount
  })
  const hasMtpLayerWeights = tensors.some(({ name }) => {
    if (typeof name !== 'string') return false
    const match = /^blk\.(\d+)\./.exec(name)
    return match !== null && Number(match[1]) >= baseLayerCount
  })

  if (hasBaseLayerWeights || !hasMtpLayerWeights) return undefined

  return 'This GGUF contains only MTP (multi-token prediction) weights, not the full model. Load its matching base GGUF instead; AIYA does not support loading MTP files by themselves.'
}

module.exports = { getGgufLoadError }
