# Encrypted Chat - Deploy to Fly.io

## 前置准备

Fly.io 需要信用卡注册（免费额度够用，不会扣费）。

## 部署步骤

### 1. 安装 Flyctl CLI

打开 PowerShell（管理员）：
```powershell
iwr https://fly.io/install.ps1 -useb | iex
```

### 2. 注册 / 登录

```bash
flyctl auth signup
# 或已有账号：
flyctl auth login
```

### 3. 部署

```bash
cd "项目目录"
flyctl launch
```

- 当提示 `copy existing configuration` → 选 **yes**（会自动读取 fly.toml）
- 当提示 `deploy now` → 选 **yes**
- 等待 3-5 分钟构建完成

### 4. 获取公网 URL

```bash
flyctl open
```

会打开 `https://encrypted-chat-app.fly.dev`，手机和 PC 都打开这个 URL 即可使用。

## 后续更新

修改代码后重新部署：
```bash
git add . && git commit -m "update"
flyctl deploy
```

## 自定义域名（可选）

```bash
flyctl certs create your-domain.com
```

然后在 DNS 添加 CNAME 记录指向 `encrypted-chat-app.fly.dev`。
