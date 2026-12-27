import { randomUUID } from 'node:crypto'
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { imageExtension } from '../crawler/images.js'
import { catalogOrigin, isLoginPage, LoginRequiredError } from '../crawler/parser.js'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024

export async function saveCorporateBoothImage(
  id: string,
  imageUrl: string,
  mediaRoot: string,
  cookieHeader: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  if (!/^\d+$/.test(id)) throw new Error(`Invalid corporate booth id: ${id}`)
  let url = new URL(imageUrl)
  if (url.origin !== catalogOrigin || !/^\/Booth\/Image\/\d+\/?$/i.test(url.pathname)) {
    throw new Error(`Unsupported corporate booth image URL: ${url.pathname}`)
  }

  const timeout = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
  let response: Response | undefined

  for (let redirects = 0; redirects <= 5; redirects++) {
    response = await fetchImpl(url, {
      redirect: 'manual',
      headers: {
        ...(url.origin === catalogOrigin && cookieHeader ? { Cookie: cookieHeader } : {}),
        Referer: `${catalogOrigin}/Booth/${id}`,
      },
      signal: timeout,
    })
    if ([401, 403].includes(response.status)) {
      await response.body?.cancel()
      throw new LoginRequiredError()
    }
    if (response.status === 404) {
      await response.body?.cancel()
      return null
    }
    if (![301, 302, 303, 307, 308].includes(response.status)) break
    const location = response.headers.get('location')
    await response.body?.cancel()
    if (!location) throw new Error('企业摊位图片重定向缺少 Location')
    const next = new URL(location, url)
    if (/noimage/i.test(next.pathname)) return null
    if (isLoginPage(next.href, '')) throw new LoginRequiredError()
    const azureImage = /^[a-z0-9-]+\.blob\.core\.windows\.net$/i.test(next.hostname)
    if (
      next.protocol !== 'https:' ||
      next.username ||
      next.password ||
      (next.origin !== catalogOrigin && !azureImage)
    ) {
      throw new Error(`企业摊位图片重定向目标不受支持：${next.hostname}`)
    }
    if (redirects === 5) throw new Error('企业摊位图片重定向次数超过限制')
    url = next
  }

  if (!response) throw new Error('企业摊位图片请求没有收到响应')
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`企业摊位图片下载失败：HTTP ${response.status}`)
  }

  const arrayBuffer = await response.arrayBuffer()
  if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('企业摊位图片超过 20 MiB 限制')
  }
  const body = Buffer.from(arrayBuffer)
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (!contentType.startsWith('image/') && !contentType.startsWith('application/octet-stream')) {
    if (isLoginPage(url.href, body.toString('utf8'))) throw new LoginRequiredError()
    return null
  }

  const ext = imageExtension(body)
  const filename = `${id}.${ext}`
  const directory = join(mediaRoot, 'corporate-booths')
  await mkdir(directory, { recursive: true })
  const temporary = join(directory, `${filename}.${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, body, { flag: 'wx' })
    await rename(temporary, join(directory, filename))
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
  }
  return filename
}
