const catalogEndpoint = 'https://huggingface.co/api/models'

interface HuggingFaceModel {
  id: string
  downloads?: number
  likes?: number
  tags?: string[]
  gated?: boolean | string
}

interface HuggingFaceFile {
  rfilename: string
  size?: number
  lfs?: { size?: number }
}

export interface CatalogFile {
  path: string
  size: number
  downloadUrl: string
}

export interface CatalogModel {
  id: string
  url: string
  downloads: number
  likes: number
  license: string
  gated: boolean
  files: CatalogFile[] | null
}

function isHuggingFaceModel(value: unknown): value is HuggingFaceModel {
  if (typeof value !== 'object' || value === null || !('id' in value)) return false
  return typeof value.id === 'string'
}

function isHuggingFaceFile(value: unknown): value is HuggingFaceFile {
  if (typeof value !== 'object' || value === null || !('rfilename' in value)) return false
  return typeof value.rfilename === 'string'
}

function getLicense(tags: string[] | undefined) {
  const licenseTag = tags?.find((tag) => tag.startsWith('license:'))
  if (!licenseTag) return ''
  return licenseTag.slice('license:'.length).replaceAll('-', ' ').replaceAll('_', ' ')
}

function toCatalogModel(model: HuggingFaceModel): CatalogModel {
  return {
    id: model.id,
    url: `https://huggingface.co/${model.id}`,
    downloads: typeof model.downloads === 'number' ? model.downloads : 0,
    likes: typeof model.likes === 'number' ? model.likes : 0,
    license: getLicense(model.tags),
    gated: model.gated !== undefined && model.gated !== false,
    files: null,
  }
}

async function fetchCatalogData(url: URL | string, description: string): Promise<unknown> {
  if (window.aiyaDesktop) return window.aiyaDesktop.fetchCatalog(url.toString())

  const response = await fetch(url)
  if (!response.ok) throw new Error(`${description} failed (${response.status} ${response.statusText}).`)
  return response.json() as Promise<unknown>
}

export async function searchModels(query: string): Promise<CatalogModel[]> {
  const url = new URL(catalogEndpoint)
  url.searchParams.set('filter', 'gguf')
  url.searchParams.set('sort', 'downloads')
  url.searchParams.set('direction', '-1')
  url.searchParams.set('limit', '24')
  if (query.trim()) url.searchParams.set('search', query.trim())

  const data = await fetchCatalogData(url, 'The public model catalog request')
  if (!Array.isArray(data)) throw new Error('The public model catalog returned an unexpected response.')
  return data.filter(isHuggingFaceModel).map(toCatalogModel)
}

export async function getModelFiles(modelId: string): Promise<CatalogFile[]> {
  const url = `${catalogEndpoint}/${modelId.split('/').map(encodeURIComponent).join('/')}?blobs=true`
  const data = await fetchCatalogData(url, `Loading files for ${modelId}`)
  if (typeof data !== 'object' || data === null || !('siblings' in data) || !Array.isArray(data.siblings)) {
    throw new Error(`The model repository did not return a file list for ${modelId}.`)
  }

  return data.siblings
    .filter(isHuggingFaceFile)
    .filter((file) => file.rfilename.toLowerCase().endsWith('.gguf'))
    .map((file) => {
      const encodedPath = file.rfilename.split('/').map(encodeURIComponent).join('/')
      return {
        path: file.rfilename,
        size: file.size ?? file.lfs?.size ?? 0,
        downloadUrl: `https://huggingface.co/${modelId.split('/').map(encodeURIComponent).join('/')}/resolve/main/${encodedPath}?download=true`,
      }
    })
}
