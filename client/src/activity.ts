export function recordActivity(action: '访问网站' | '切换页面' | '查看详情' | '地图设置' | '网站设置', detail: string) {
  void fetch('/api/activity/event', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, detail }),
    keepalive: true,
  }).then(response => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
  }).catch((error: unknown) => { console.error('Activity logging failed:', error) })
}
