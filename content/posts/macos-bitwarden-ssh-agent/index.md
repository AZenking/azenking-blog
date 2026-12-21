---
title: 'macOS 优雅配置 Bitwarden SSH Agent：从入门排坑到多仓库与服务器统一管理'
description: '记录 macOS 上配置 Bitwarden SSH Agent 的实践，包括终端和 GUI 应用接入、GitHub 443 端口、密钥选择及服务器 SSH 配置。'
pubDate: 2026-12-21
author: 'Ethan Yang'
tags: ['macOS', 'SSH', 'Bitwarden', '安全']
postType: 'article'
---
在本地长期维护多台服务器和多个代码托管平台时，把私钥明文散落在 `~/.ssh/` 目录下既不安全，换机同步也很繁琐。Bitwarden 桌面端内置的 **SSH Agent** 可以把私钥统一加密托管在密码库中，需要认证时再由本地代理弹窗授权签名，私钥由 Bitwarden 加密托管，SSH 签名请求通过本地代理完成；导入已有密钥时，剪贴板和本机原始文件也应妥善处理。

本文记录在 macOS 上落地 Bitwarden SSH Agent 的完整实践：从基础环境打通、代理 Fake-IP 导致 GitHub 22 端口断开的排坑，到多代码仓库与多台普通服务器的模块化 `~/.ssh/config` 最佳实践。

## 一、基础配置：让终端与 GUI 应用同时生效

### 1. 开启桌面端 SSH 代理并托管密钥

打开 Bitwarden 桌面客户端，进入 **Settings → App settings**，勾选 **Enable SSH agent**，并按需设置 **Ask for authorization when using SSH agent**（决定每次调用密钥时是否弹窗确认）。



随后在密码库中新增条目，将 **Type** 设为 **SSH key**，可以直接生成新的密钥对，或点击底部的 **Import key from clipboard** 导入已有私钥（支持 OpenSSH / PKCS#8 格式，公钥与指纹会自动生成）。再将生成的 **Public key** 复制并添加到 GitHub 或目标服务器的 `~/.ssh/authorized_keys` 中。



### 2. 配置 `SSH_AUTH_SOCK`（终端生效）

Bitwarden 的本地 socket 路径取决于安装方式，在 `~/.zshrc` 中添加对应的一行：

```zsh
# .dmg 官网安装包 或 Homebrew (brew install --cask bitwarden)
export SSH_AUTH_SOCK="$HOME/.bitwarden-ssh-agent.sock"

# Mac App Store 版本
export SSH_AUTH_SOCK="$HOME/Library/Containers/com.bitwarden.desktop/Data/.bitwarden-ssh-agent.sock"
```

执行 `source ~/.zshrc` 后，运行 `ssh-add -L` 即可看到 Bitwarden 中托管的公钥列表。

### 3. 配置 `IdentityAgent`（兼容 GUI 应用）

从 Dock 或 Finder 启动的编辑器与 Git 客户端通常不会读取 `~/.zshrc`。为了让所有 GUI 应用同样走 Bitwarden，需要在 `~/.ssh/config` 中显式声明 `IdentityAgent`：

```sshconfig
Host *
    # .dmg / Homebrew 版本（App Store 版替换为对应容器路径）
    IdentityAgent ~/.bitwarden-ssh-agent.sock
```

保存后彻底退出（`Cmd + Q`）并重启相关 GUI 应用即可生效。

## 二、常见排坑：代理 Fake-IP 导致 GitHub 22 端口断开

配置完成后运行 `ssh -T git@github.com` 测试连接，如果开了 Clash / Mihomo / Surge 等代理软件的 TUN 模式，经常会直接遇到如下报错：

```text
Connection closed by 198.18.1.117 port 22
```

`198.18.0.0/15` 是代理工具在 Fake-IP 模式下分配的虚拟地址段。这个报错说明 **SSH 的 22 端口连接被代理节点或分流规则直接切断了**，请求甚至还没走到 Bitwarden 密钥验证阶段。

最省心的解决办法是改走 GitHub 官方提供的 **443 端口**（几乎所有代理节点都会正常放行 443）：

```sshconfig
Host github.com
    HostName ssh.github.com
    Port 443
    User git
```

再次执行 `ssh -T git@github.com`，Bitwarden 会弹出 **Confirm SSH key usage** 授权确认框，点击 **Authorize** 后终端返回 `Hi <USER>! You've successfully authenticated` 即代表链路打通。



如果切换 443 端口后依然异常，可以用 `ssh -vT git@github.com` 快速定位断在哪一层：

- 卡在 `Connecting to ...` 或报 `kex_exchange_identification: Connection closed`：仍是网络或代理问题，可在 `Host github.com` 下加 `ProxyCommand nc -X 5 -x 127.0.0.1:<端口> %h %p` 显式走本地 SOCKS5，或在代理配置里将 `github.com` / `ssh.github.com` 加入 `fake-ip-filter`。
- 日志已出现 `Offering public key` 但最终报 `Permission denied (publickey)`：网络已通，重点检查 Bitwarden 是否已解锁、公钥是否已正确添加到远端账户。

## 三、多代码仓库：别过度设计，也别乱用全局规则

当 Bitwarden 里同时存有多把密钥（例如 `github` 和 `codeup`）时，很多人会纠结要不要逐个配置绑定规则。其实可以按规模分两档处理：

### 场景 A：2～3 把密钥、对应不同平台

密钥较少且服务端账号配置清楚时，可以先不额外配置 `IdentityFile`；客户端会尝试可用身份，具体尝试顺序及何时触发 Bitwarden 授权取决于服务器接受的公钥、客户端配置和 Bitwarden 授权设置。可用 `ssh -vT` 检查实际提供的身份。

### 场景 B：同平台多账号，或密钥超过 5 把

当出现同平台多账号（例如个人与工作两个 GitHub 账号），或密钥数量较多触发服务器 `Too many authentication failures` 上限时，才需要精准绑定。做法是**只把公钥（`.pub`）导出到本地 `~/.ssh/pub/` 作为过滤器**，私钥依然只留在 Bitwarden 中：

```zsh
# 在 Bitwarden 复制对应公钥后依次写入
mkdir -p ~/.ssh/pub
pbpaste > ~/.ssh/pub/github.com.pub
pbpaste > ~/.ssh/pub/codeup.aliyun.com.pub
```

然后在 `~/.ssh/config` 中为每个 Host 显式指定对应的公钥路径，并把平台共有的设置合并；有特殊端口的主机单独写差异项。OpenSSH token 的支持范围可能随版本变化，不依赖 `%n` 可让这段配置更直观：

```sshconfig
# 1. 只写差异项（放前面，优先级更高）
Host github.com
    HostName ssh.github.com
    Port 443

# 2. 同类 Git 平台合并共有设置；每个 Host 单独指定公钥文件
Host github.com codeup.aliyun.com gitlab.com
    User git
    IdentitiesOnly yes
    IdentityFile ~/.ssh/pub/github.com.pub
    IdentityFile ~/.ssh/pub/codeup.aliyun.com.pub
```

这里有两个容易踩的坑值得提前避开：

- **不要把 `IdentitiesOnly yes` 写死在全局 `Host *` 里**：否则临时 IP 连接可能被限定为不存在的公钥文件，无法按预期使用 agent 中的密钥。把 `IdentitiesOnly yes` 局部作用域限制在 Git 平台组或特定服务器组更稳妥。
- **不要在 `Host *` 里全局开启 `ForwardAgent yes`**：Agent forwarding 会让远端在转发会话期间访问本地 agent 执行签名请求（受密钥和授权策略限制），因此只应对信任的主机按需开启（如上方授权弹窗中的橙色 `Warning: Agent Forwarding` 所示）；确实需要时仅对受信任的特定主机开启，跨跳板机优先使用 `ProxyJump`。

## 四、普通服务器：`config.d` 模块化与免重复弹窗优化

面对内网机器、VPS 或工作服务器，把所有配置堆在一个文件里很快会失控。利用 OpenSSH 原生的 `Include` 指令按环境拆分到 `~/.ssh/config.d/`，再配合**前缀通配符**让同组服务器共用一把 Bitwarden 密钥，维护成本最低。

例如新建 `~/.ssh/config.d/servers.conf`：

```sshconfig
# 单台机器只写别名、IP 和差异项（放通配符上面优先匹配）
Host lab-nas
    HostName 10.0.24.10
    Port 2222

Host lab-node1
    HostName 10.0.24.20

# 内网机器通过跳板机直连（签名全程在本地完成，不暴露 Agent 给跳板机）
Host lab-internal
    HostName 192.168.10.5
    ProxyJump lab-node1

# 同组机器统一复用 User 和同一把公钥，无需为每台机器建 .pub
Host lab-*
    User ubuntu
    IdentitiesOnly yes
    IdentityFile ~/.ssh/pub/homelab.pub
```

最后，在主 `~/.ssh/config` 最底部的 `Host *` 中加上**连接复用（`ControlMaster`）与心跳保活**。这对 Bitwarden SSH Agent 的日常体验提升极大：连上一台机器后，10 分钟内再开新终端标签页，或执行 `scp`、`rsync`、编辑器远程连接，都会直接复用现有 SSH 通道，既能秒连，又不会反复弹出 Bitwarden 授权窗口。

## 五、完整配置参考

最终的 `~/.ssh/config` 保持精简，具体主机按环境放进 `~/.ssh/config.d/*.conf`，公钥统一收纳在 `~/.ssh/pub/`：

```sshconfig
# 引入按环境拆分的服务器配置（如 servers.conf、work.conf）
Include ~/.ssh/config.d/*.conf

# Git 平台差异项（放前面，遵循 OpenSSH 先匹配生效原则）
Host github.com
    HostName ssh.github.com
    Port 443

# Git 平台公共规则
Host github.com codeup.aliyun.com
    User git
    IdentitiesOnly yes
    IdentityFile ~/.ssh/pub/github.com.pub

# 全局兜底放最底部：不锁死临时 IP 连接，并开启连接复用减少重复弹窗
Host *
    IdentityAgent ~/.bitwarden-ssh-agent.sock
    ServerAliveInterval 60
    ServerAliveCountMax 3
    ControlMaster auto
    ControlPath ~/.ssh/cm-%C
    ControlPersist 10m
```

其中 `ControlPath ~/.ssh/cm-%C` 使用连接参数的哈希值命名 socket，能降低 socket 路径过长的风险。整套配置落地后，私钥完全由 Bitwarden 加密托管，终端与 GUI 体验一致，新增仓库或服务器也只需增补两三行即可。
