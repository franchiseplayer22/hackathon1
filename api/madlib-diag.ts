// Temporary: reports which Mad Lib module fails to load on Vercel. Delete after diagnosis.
export default async function handler(_req: any, res: any) {
  const out: Record<string, string> = { node: process.version }
  for (const [k, load] of [
    ['web3', () => import('@solana/web3.js')],
    ['constants', () => import('../src/madlib/core/constants.js')],
    ['program', () => import('../src/madlib/core/program.js')],
    ['templates', () => import('../src/madlib/core/templates.js')],
    ['madlib', () => import('./madlib.js')],
  ] as const) {
    try { const m: any = await load(); out[k] = 'ok ' + Object.keys(m).length } catch (e: any) { out[k] = `ERR ${e?.code ?? ''} ${String(e?.message ?? e).slice(0, 300)}` }
  }
  res.status(200).json(out)
}
