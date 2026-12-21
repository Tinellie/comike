export class TwitterAccessError extends Error {}
export class TwitterTargetAccountError extends TwitterAccessError {}

export function tweetApiAccountError(status: number, body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('message' in body)) return null
  if (status === 403 && body.message === 'User is suspended') return '账号已被封禁（User is suspended）'
  if (status === 404 && body.message === 'User is unavailable') return '账号不可用（User is unavailable）'
  return null
}
