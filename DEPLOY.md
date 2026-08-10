# Encrypted Chat - Deploy to Render.com

## 一键部署

1. 把项目推送到 GitHub（公开或私有仓库）
2. 打开 [render.com](https://render.com) 注册账号（GitHub 登录即可，无需信用卡）
3. 点击 **New + → Web Service**
4. 连接你的 GitHub 仓库
5. Render 会自动读取 `render.yaml` 配置
6. 点击 **Apply** 等待部署完成（约 3-5 分钟）
7. 获取你的公网 URL（如 `https://encrypted-chat.onrender.com`）
8. 手机和 PC 都打开这个 URL 即可使用

## 防止免费套餐休眠

Render 免费套餐在 15 分钟无流量后会休眠（唤醒需 30-60 秒）。

**解决方法**：注册 [cron-job.org](https://cron-job.org)（免费），创建一个每 10 分钟访问一次你 URL 的定时任务，保持服务始终在线。

## 自定义域名（可选）

在 Render Dashboard → Settings → Custom Domains 中添加你自己的域名。
