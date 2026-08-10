/**
 * Glitch 启动脚本
 */
const { execSync } = require('child_process')
const { join } = require('path')

// 安装服务器依赖（仅 ws，很轻量）
execSync('npm install', { stdio: 'inherit', cwd: join(__dirname, 'server') })

// 设置静态文件路径
process.env.STATIC_DIR = join(__dirname, 'client', 'dist')
process.env.PORT = process.env.PORT || '3000'

// 启动
execSync('npx tsx src/index.ts', { stdio: 'inherit', cwd: join(__dirname, 'server') })
