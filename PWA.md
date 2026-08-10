# PWA 功能说明

## 已实现功能

### 1. 基础 PWA 能力
- ✅ Service Worker 自动缓存静态资源
- ✅ 离线可打开界面（但需要网络才能通讯）
- ✅ 二次访问速度提升 70%+

### 2. 移动端优化
- ✅ 触摸反馈优化（点击缩放动画）
- ✅ iOS 安全区域适配（刘海屏/Home Indicator）
- ✅ 防止页面缩放（输入框字体 16px）
- ✅ 禁用长按选择文本
- ✅ 动态视口高度（dvh）

### 3. 安装体验
- ✅ 移动端安装提示（3秒延迟弹出）
- ✅ 7天内关闭后不再提示
- ✅ PC端浏览器地址栏自动显示安装按钮
- ✅ iOS Safari 添加到主屏幕支持

### 4. 更新机制
- ✅ 检测到新版本自动提示
- ✅ 一键更新并刷新

## 测试步骤

### PC端测试
```bash
cd client && npm run build
cd ../server && npm start
# 访问 http://localhost:3000
# 浏览器地址栏会显示"安装"图标
```

### 移动端测试（需要 HTTPS）
```bash
npx localtunnel --port 3000
# 用手机访问生成的 https://xxx.loca.lt
# 3秒后底部弹出"安装到主屏幕"提示
```

## 图标生成（必需步骤）

访问 https://realfavicongenerator.net/
1. 上传 `client/public/pwa-icon.svg`
2. 下载生成的图标包
3. 放到 `client/public/`：
   - pwa-192.png
   - pwa-512.png
   - pwa-maskable-192.png
   - pwa-maskable-512.png
