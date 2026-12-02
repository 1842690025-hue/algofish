import { COMMUNITY_API_ORIGIN } from './community-config.js';

const PUBLIC_PATHS = new Set([
  '/api/visitor-fish',
  '/api/opinions',
  '/api/opinions/avatars',
  '/api/opinions/mine',
]);

export function communityApiUrl(path) {
  if (!COMMUNITY_API_ORIGIN) throw new Error('共享评论服务尚未配置。');
  const origin = new URL(COMMUNITY_API_ORIGIN);
  if (origin.protocol !== 'https:' || origin.username || origin.password
    || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('共享评论服务地址无效。');
  }
  const url = new URL(path, origin);
  if (url.origin !== origin.origin || !PUBLIC_PATHS.has(url.pathname)) {
    throw new Error('不支持的共享评论请求。');
  }
  return url.href;
}
