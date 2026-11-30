/**
 * Vitest CLI 启动壳。
 *
 * Vitest 4.1.x 在 Windows 上按下述方式取得 runner：process.cwd() 的盘符大小写
 * 必须与磁盘上的规范形式一致。从 Git Bash 调用时 cwd 常为 `c:/...`，Vitest 解析
 * 成另一个路径，表现为首个 describe 处抛 `Cannot read properties of undefined
 * (reading 'config')`，所有测试文件 0 用例失败。这里把盘符规范为大写后再启动 CLI。
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const canonicalRoot = /^[a-z]:/.test(webRoot)
  ? `${webRoot[0].toUpperCase()}${webRoot.slice(1)}`
  : webRoot

process.chdir(canonicalRoot)

const cli = path.resolve(canonicalRoot, '../../node_modules/vitest/vitest.mjs')
const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: canonicalRoot,
  env: process.env,
  stdio: 'inherit',
})

process.exit(result.status ?? 1)
