# 镜心时装 · StallLook

微信小程序与店主管理后台。WELOVER 和 APECTA 共用受邀客户身份，分别保留收藏、选款与报单。支持整套搭配、每周上新、商品长图和每款最多 24 张原图保存。交易由档口线下确认。

## 版本

main 为 StallLook 开发主干，1.0.1 对应本次迁移。旧版完整保留在 [archive/pre-stalllook-20261225](https://github.com/JIyukong/look-dock/tree/archive/pre-stalllook-20261225)。推送代码不会自动发布小程序。

## 开发

- miniprogram 是微信原生小程序。微信开发者工具导入仓库根目录。源码默认不连接云环境。
- cloudfunctions/stallShowroom 处理受邀准入和展厅业务。operations 提供店主管理、电脑端界面和同步工具。
- erp 提供数据核对和接入。将获准读取的数据库名独立写入 erp/private/expected-database.txt，连接配置保存在根目录 .env。凭据只在本机配置，禁止提交 .env、私有素材和业务导出。
- tools 包含候选构建与验证脚本。tests 包含单元测试和本地模拟。

使用 Node.js 22 或更新版本，在仓库根目录运行以下命令。

```sh
npm ci --prefix operations
npm ci --prefix cloudfunctions/stallShowroom
node --test tests/*.test.js
```

候选版本通过 node tools/candidate.js ENV_ID BUCKET_ID 构建。将两个参数替换为已授权环境和存储桶标识。按输出的版本名执行 node tools/verify-candidate.js VERSION。环境配置、运行产物和正式业务资料不随源码分发。管理云函数和电脑端必须使用同一候选版本。微信提审和正式发布分别操作。
