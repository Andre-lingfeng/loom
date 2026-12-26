# 第三方组件与参考边界

本轮延续织识已有研究台，新增的导入、原文定位、判断版本、备份流程和交互由项目代码实现。未从限制非商业用途的项目复制代码、样式、插图、模型或数据集。公开可浏览与获准复制是两件事。

## 新增的直接依赖

| 包 | 锁定版本 | 用途 | 随源码保留的许可 |
| --- | --- | --- | --- |
| [fflate](https://github.com/101arrowz/fflate) | 0.8.4 | 本地读取 DOCX，离线包还原 PDF worker | [MIT](licenses/fflate-MIT.txt) |
| [undici](https://github.com/nodejs/undici) | 7.30.5 | Node 服务对外请求与连接控制 | [MIT](licenses/undici-MIT.txt) |
| [esbuild](https://github.com/evanw/esbuild) | 0.28.2 | 构建离线文件，仅用于开发构建 | [MIT](licenses/esbuild-MIT.txt) |

三个许可文件来自锁文件对应的已安装软件包。MIT 允许商业使用和修改，分发时应保留版权及授权声明。各依赖的许可适用于其自身，织识项目本身的授权由权利人决定。

## 分发时保留什么

- 网页构建时，`scripts/copy-pdf-worker.mjs` 复制原版 PDF.js worker，调用 `scripts/licenses.mjs` 输出 `public/third-party-licenses.txt`。手册页底部可打开该文件。它列出直接运行依赖、部分上游运行及构建依赖，以及 Next.js 编译目录内附带的许可文件。
- 离线 HTML 构建时，`scripts/build-local.mjs` 根据 esbuild 输出清单取得实际打包模块，加上 PDF worker 与 Tailwind 的基础样式。许可嵌入文件，页面底部可以展开。涉及 React、React DOM、Scheduler、fflate、Lucide、PDF.js 和 Tailwind。Lucide 的 ISC 文本包含来自 Feather 的 MIT 版权归属。PDF.js 使用 Apache-2.0，浏览器主模块经打包和压缩，worker 按原字节还原。
- 许可脚本检查清单内的包是否有许可文本和经审查的许可标识，缺少时停止构建。Next.js 内置组件的声明按原文件收录，未逐项重新鉴定。caniuse-lite 的浏览器兼容数据使用 CC BY 4.0，保留来源及许可。
- 源码快照与离线 HTML 不带预装的 `node_modules`、操作系统镜像或第三方模型。另行制作的 Linux 运维包随附精简服务依赖、Node.js 运行时和相应许可清单。自行转交服务端依赖、原生库或镜像时，需另行核对对应平台的传递依赖、原生库以及基础镜像的许可与源码提供义务。

## 参考范围

[第五阶段记录](../evals/PHASE5.md) 保留 Open Notebook、LlamaIndex、Haystack 等项目的许可文件标识及具体参考点。仅参考可选发送范围、命中位置附近的上下文和条件过滤等方法。没有集成这些项目的运行包。旧资料中的候选清单不表示已经授权或集成。

用户导入资料、研究原文、品牌标识和第三方服务分别受相应权利与条款约束。以上为本轮工程核对范围，不能替代对整个旧仓库、商标或用户资料的商用法律审查。

## 交互研究记录

查阅 [DawnUI](https://github.com/csuyincs-creator/dawnui/tree/fd3a5a3dce0560cdc41053b831cd1b07e5f2c47a) 的公开说明、界面示例与组件目录。作者为清晨方白晓。[仓库许可](https://github.com/csuyincs-creator/dawnui/blob/fd3a5a3dce0560cdc41053b831cd1b07e5f2c47a/LICENSE.md) 为 PolyForm Noncommercial 1.0.0，商业使用需另获许可。调研关注用户能否辨认对应出处、判断发送范围、从失败中恢复。织识基于原有文档锚点、选段和请求生命周期独立实现。未引入该项目的组件、素材、样式、代码、包或远程服务。本项用于说明设计调研来源，无第三方文件随包分发。
