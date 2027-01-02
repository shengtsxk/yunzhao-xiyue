/* 渠道配置
 * 体验服（trial 为真）：不检查更新、不推送更新图标、不自动应用热更新（桌面/Android 引导器也会跳过本地热更目录）
 * 正式服（trial 为假）：保持自动检查与热更新
 */
window.YUNZHAO_CHANNEL = {
  trial: false,
  label: '正式服',
  updatesEnabled: true,
};
