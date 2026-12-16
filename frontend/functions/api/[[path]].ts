export async function onRequest(context) {
  const backend = context.env.RENDER_BACKEND_URL
  if (!backend) return new Response('Backend URL is not configured', { status: 500 })
  const url = new URL(context.request.url)
  const target = new URL(url.pathname + url.search, backend)
  const headers = new Headers(context.request.headers)
  headers.delete('host')
  const response = await fetch(target, {
    method: context.request.method,
    headers,
    body: context.request.method === 'GET' || context.request.method === 'HEAD'
      ? undefined
      : context.request.body,
  })
  const out = new Headers(response.headers)
  out.delete('content-length')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: out,
  })
}
