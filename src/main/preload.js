'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_INVOKE = new Set([
  'app:info',
  'window:action',
  'settings:get',
  'settings:update',
  'accounts:addOffline',
  'accounts:remove',
  'accounts:setActive',
  'accounts:msStart',
  'accounts:msPoll',
  'versions:manifest',
  'versions:detail',
  'versions:list',
  'versions:install',
  'versions:delete',
  'versions:launch',
  'versions:stop',
  'versions:status',
  'versions:openDir',
  'versions:fabricLoaders',
  'versions:installFabric',
  'versions:installForge',
  'versions:forgeLoaders',
  'versions:rename',
  'java:detect',
  'content:list',
  'content:import',
  'content:toggle',
  'content:delete',
  'content:openDir',
  'resources:search',
  'resources:versions',
  'resources:install',
  'game:openDir',
  'dialog:selectDirectory',
  'dialog:selectJava',
  'shell:openExternal',
  'install:cancel',
  'downloads:probe',
  'updates:info',
  'updates:check',
  'updates:apply',
  'updates:restart',
  'updates:clear',
  'isolation:info',
  'isolation:migrate',
  'net:info',
  'net:state',
  'net:create',
  'net:join',
  'net:reset',
  'net:stop',
  'net:logs',
  'xiyue:status',
  'xiyue:install',
  'xiyue:cancel',
  'xiyue:pickZip',
  'xiyue:verify',
  'xiyue:remove',
  'xiyue:clearCache',
  'xiyue:openDir',
  'xiyue:setUrl',
  'music:api',
  'music:resolve',
  'music:download',
  'sheet:fetch',
]);

const ALLOWED_EVENTS = new Set(['install:progress', 'launch:event', 'window:state', 'updates:progress', 'resources:progress', 'xiyue:progress']);

contextBridge.exposeInMainWorld('inkBridge', {
  isElectron: true,
  platform: process.platform,
  invoke(channel, payload) {
    if (!ALLOWED_INVOKE.has(channel)) {
      return Promise.resolve({ ok: false, error: `未授权的调用: ${channel}` });
    }
    return ipcRenderer.invoke(channel, payload);
  },
  on(channel, callback) {
    if (!ALLOWED_EVENTS.has(channel) || typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
});