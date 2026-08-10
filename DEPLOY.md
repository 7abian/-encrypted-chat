# Encrypted Chat - Deploy to Glitch

## 部署

1. 登录 [glitch.com](https://glitch.com)
2. 右上角 **New Project** → **Import from GitHub**
3. 粘贴仓库地址: `https://github.com/7abian/-encrypted-chat`
4. 点击 **Import**
5. Glitch 自动运行 `npm start`，完成后会显示你的项目 URL

## 查看 URL

项目页面顶部 → **Share** → 复制链接（如 `https://encrypted-chat.glitch.me`）

手机和 PC 都打开这个 URL 即可使用。

## 防止休眠

Glitch 免费项目在 5 分钟无流量后会休眠。

**解决方法**: 去 [cron-job.org](https://cron-job.org) 创建免费定时任务，每 **4 分钟** GET 一次你的 URL。

## 更新代码

```bash
git add . && git commit -m "update"
git push
```

然后在 Glitch 项目页 → **Tools** → **Import and Export** → **Import from GitHub** 重新导入。
