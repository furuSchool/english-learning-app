import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { NextRequest, NextResponse } from 'next/server'
import { buildAgyEnv } from '@/lib/agy'

export async function POST(request: NextRequest) {
  const cwd = process.cwd()
  const pid = process.pid
  const port = request.nextUrl.port || process.env.PORT || '3456'
  const logDir = path.join(cwd, 'data')
  fs.mkdirSync(logDir, { recursive: true })
  const logPath = path.join(logDir, 'server.log')

  const script = [
    `kill -TERM ${pid}`,
    `for i in $(seq 25); do kill -0 ${pid} 2>/dev/null || break; sleep 0.2; done`,
    `kill -9 ${pid} 2>/dev/null || true`,
    `cd "${cwd}" && exec npm run dev -- --port ${port} > "${logPath}" 2>&1`,
  ].join('; ')

  const child = spawn('sh', ['-c', script], {
    detached: true,
    stdio: 'ignore',
    env: buildAgyEnv(),
  })
  child.unref()

  return NextResponse.json({ ok: true, port })
}
