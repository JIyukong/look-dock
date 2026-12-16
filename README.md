# 女装档口看款小程序（微信原生 + 云开发 CloudBase）

B 端店主看款工具：新款速递 / 爆款榜 / 库存捡漏 / 翻单预告，双品牌（welover、apecta）分区，审核制准入，**无支付、无线上下单**，意向单汇总后转发销售人工承接。

## 一、目录结构

```
dangkou-miniprogram/
├── project.config.json        # appid 已回填 wx50e154889b76f510（主体已确认）
├── cloudbaserc.json           # CloudBase 环境绑定（envId=jingxin-1-d6g7y0fil6624f129）
├── sitemap.json
├── miniprogram/               # 小程序前端
│   ├── app.js / app.json / app.wxss
│   ├── config/env.js          # ENV_ID 已回填，isCloudReady=true 走云端
│   ├── utils/                 # auth 登录、request 云函数封装、常量、工具
│   ├── services/              # product/customer/wish/favorite 业务服务（云端+mock 自动切换）
│   ├── mock/                  # 云未配置时的本地预览数据
│   ├── components/            # product-card / price-tag / empty-state / load-more
│   ├── pages/                 # 主包 tabBar：index 首页、category 分类、mine 我的
│   ├── packageScene/          # 分包：场景列表、商品列表、详情、搜索
│   └── packageUser/           # 分包：注册、审核等待、意向单、收藏
├── cloudfunctions/            # 云函数（每个含 package.json，云端安装依赖）
│   ├── login/                 # 静默登录，openid 云端获取
│   ├── customer/              # 注册资料、审核状态
│   ├── product/               # 场景/列表/详情，★服务端按审核状态裁剪价格与库存
│   ├── wish/                  # 意向单
│   └── favorite/              # 收藏
└── docs/
    ├── 数据库集合设计.md
    ├── 下午人工操作清单.md
    └── seed-products.json     # 商品种子数据
```

## 二、数据通路现状（云端已接通）

- `config/env.js` 已回填真实环境 ID，`isCloudReady=true`，service 层默认走云端；mock 降级机制保留（环境异常或日后新开空环境时自动兜底，不白屏）。
- 云端已就绪：4 集合（ADMINONLY 权限＋索引）、5 云函数（SCF/Nodejs18.15）、3 条种子商品；未审核裁剪逻辑已通过云端 invoke 验证。
- 想只看本地效果时，可临时把 env.js 的 `isCloudReady` 改为 false，所有 service 自动切 `mock/` 数据；mock 默认客户态 `pending`，可直接看「未审核隐藏价格、库存只显三档」，改成 `approved` 可预览认证后视图。

## 三、联调与上线（剩余人工项见 docs/下午人工操作清单.md）

云端资源与代码占位均已自动化完成，剩余事项：
1. 核对 AppID 主体、完成小程序企业认证。
2. 配隐私指引、订阅消息模板（mine.js 的 YOUR_TEMPLATE_ID）、微信客服。
3. 上传真实商品素材到云存储并回填 cover/images。
4. 真机自测（含控制台改 customers.status 验证审核视图）→ 提交审核。

## 四、权限与安全设计（重点）

- 价格 `priceFen`、真实库存 `stock`、预售出货日 `eta`：**云函数 product/favorite 在服务端按客户 status 裁剪**，未审核客户收到的数据里根本没有这些字段（不是前端隐藏，防抓包）。
- 未审核库存只下发三档枚举 `stockLevel`（enough/tight/empty）。
- 所有集合「仅管理端可读写」，前端只经云函数访问；AppSecret 等密钥不入前端。
- 登录 code 仅在云函数换 openid，前端不接触 session_key。

## 五、合规要点（以微信官方最新规范为准）

- 按最小必要原则，注册只收集门店名称、联系人称呼和选填备注，不收集手机号、地址或 UnionID；提交注册时才建立客户档案。
- 意向单复制会使用剪切板，后台只需申报“读取你的剪切板”；首次调用由微信官方隐私授权弹窗处理。OpenID、审核资料、收藏/意向单和客服沟通内容须在隐私指引或补充说明中如实描述。
- 订阅消息仅用户主动点击授权后发送；分享均为自然转发，无强制分享/解锁。
- 无支付与虚拟商品，不触发 iOS IAP；后续若加交易闭环再补商户号与支付类目。

## 六、后续迭代（已在项目档案登记）

- `adminSync` 云函数：Playwright 采集机按 sku 批量 upsert 商品/库存（带密钥校验）。
- 管理端客户审核工作台、爆款排序算法、翻单日历、素材批量维护。
