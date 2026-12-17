'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.resolve(__dirname, '../miniprogram');

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(fullPath) : [fullPath];
  });
}

const files = walk(root);
const wxmlFiles = files.filter((file) => file.endsWith('.wxml'));

test('每个 WXML 事件处理函数都在同名 JS 中存在', () => {
  const missing = [];
  wxmlFiles.forEach((wxmlPath) => {
    const jsPath = wxmlPath.replace(/\.wxml$/, '.js');
    if (!fs.existsSync(jsPath)) return;
    const wxml = fs.readFileSync(wxmlPath, 'utf8');
    const js = fs.readFileSync(jsPath, 'utf8');
    const pattern = /\b(?:bind|catch)(?::?[a-zA-Z]+)="([A-Za-z_$][\w$]*)"/g;
    let match;
    while ((match = pattern.exec(wxml))) {
      const handler = match[1];
      const definition = new RegExp(`\\b${handler}\\s*\\(`);
      if (!definition.test(js)) {
        missing.push(`${path.relative(root, wxmlPath)} -> ${handler}`);
      }
    }
  });
  assert.deepEqual(missing, []);
});

test('页面和组件不再引用已废弃的门店资料或虚构销量字段', () => {
  const stale = [];
  files.filter((file) => /\.(js|wxml)$/.test(file)).forEach((file) => {
    const source = fs.readFileSync(file, 'utf8');
    ['shopName', 'contactName', 'salesCount', 'salesAmount', 'supplier'].forEach((field) => {
      if (source.includes(field)) stale.push(`${path.relative(root, file)} -> ${field}`);
    });
  });
  assert.deepEqual(stale, []);
});

test('app.json 主包和分包页面文件齐全', () => {
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'));
  const pages = [...app.pages];
  (app.subpackages || []).forEach((pkg) => {
    pkg.pages.forEach((page) => pages.push(`${pkg.root}/${page}`));
  });
  pages.forEach((page) => {
    ['.js', '.json', '.wxml', '.wxss'].forEach((extension) => {
      assert.ok(
        fs.existsSync(path.join(root, `${page}${extension}`)),
        `${page}${extension} 缺失`
      );
    });
  });
});

test('所有 usingComponents 都能解析到本地组件', () => {
  const missing = [];
  files.filter((file) => file.endsWith('.json')).forEach((jsonPath) => {
    let config;
    try {
      config = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    } catch (error) {
      assert.fail(`${path.relative(root, jsonPath)} JSON 无效: ${error.message}`);
    }
    Object.entries(config.usingComponents || {}).forEach(([, componentPath]) => {
      if (!componentPath.startsWith('.')) return;
      const base = path.resolve(path.dirname(jsonPath), componentPath);
      if (!fs.existsSync(`${base}.json`) || !fs.existsSync(`${base}.wxml`)) {
        missing.push(`${path.relative(root, jsonPath)} -> ${componentPath}`);
      }
    });
  });
  assert.deepEqual(missing, []);
});

test('静默登录只返回 OpenID，不在 App.onLaunch 阶段访问 getApp', async () => {
  const authPath = path.join(root, 'utils', 'auth.js');
  const originalLoad = Module._load;
  let cloudLoginCalls = 0;

  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === './request.js' && parent && parent.filename === authPath) {
      return {
        callCloud: async () => {
          cloudLoginCalls += 1;
          return { openid: 'fresh-openid' };
        }
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  delete require.cache[authPath];
  const auth = require(authPath);
  Module._load = originalLoad;

  const originalWx = global.wx;
  const originalGetApp = global.getApp;
  const storage = { dk_openid: 'cached-openid' };

  global.getApp = () => {
    throw new Error('onLaunch 期间 App 实例尚未就绪');
  };
  global.wx = {
    getStorageSync(key) {
      return storage[key] || '';
    },
    setStorageSync(key, value) {
      storage[key] = value;
    },
    async login() {
      return { code: 'login-code' };
    }
  };

  try {
    assert.equal(await auth.silentLogin(), 'cached-openid');
    assert.equal(cloudLoginCalls, 0);

    storage.dk_openid = '';
    assert.equal(await auth.silentLogin(), 'fresh-openid');
    assert.equal(cloudLoginCalls, 1);
    assert.equal(storage.dk_openid, 'fresh-openid');
  } finally {
    global.wx = originalWx;
    global.getApp = originalGetApp;
    delete require.cache[authPath];
  }
});
