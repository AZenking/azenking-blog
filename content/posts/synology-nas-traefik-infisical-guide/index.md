---
title: '群晖 NAS 自托管完全改造：Traefik 双入口隔离、Infisical 密钥管理与全链路绿锁实战'
description: '从端口满天飞、明文 .env 散落，到 13 个服务全部无端口 HTTPS 绿锁、内外网物理隔离、Infisical 统一管密钥，以及 iStoreOS + Tailscale + Surge 共存的完整避坑指南。'
pubDate: 2026-12-22
author: 'Ethan Yang'
tags: ['NAS', 'Docker', 'Traefik', 'Cloudflare', 'Tailscale', 'Infisical']
cover: ./assets/cover.jpg
coverCaption: '群晖 NAS + Traefik + Cloudflare Tunnel + Tailscale + Infisical 自托管架构'
recommend: true
---

玩群晖 NAS 自托管久了，容器数量一过 10 个，通常会同时撞上 4 个头疼的问题：

- **端口满天飞**：`3000`、`3002`、`8088`、`8096`、`9119`、`15001`……每次访问都得翻书签记端口，偶尔还会端口冲突。
- **内外网边界模糊**：哪些服务能放公网、哪些后台只能家里访问，全靠零散记忆，甚至担心 Docker 绕过防火墙。
- **明文密钥到处散落**：`TUNNEL_TOKEN`、`CF_DNS_API_TOKEN`、各种密码和 API Key 直接写死在 `compose.yaml` 或分散在好几个 `.env` 里，既不敢进 Git，改一次也麻烦。
- **证书与代理打架**：浏览器动不动弹“不安全连接”；回家用软路由、出门开 Tailscale、Mac 上还常开着 Surge，三者一碰面就各种断连。

最近我把整套 `stacks/` 彻底重构了一遍，最终做到了：**13 个服务全部无端口 + Let's Encrypt 真证书绿锁、4 个公网服务与 9 个内网服务物理隔离、所有业务密钥收口进 Infisical，宿主机只保留 5 个必要端口。**

这篇文章把整个架构设计、关键配置和真实踩到的坑，用最直白的方式整理出来。

## 一、整体架构：用 Traefik 做“双入口物理隔离”

在 **群晖 NAS + iStoreOS 软路由 + Cloudflare Tunnel + Tailscale** 这套组合里，最稳妥的不是靠 IP 白名单（`ipAllowList`），而是直接给 Traefik 开**两个物理隔离的入口点（EntryPoints）**：

![Traefik 双入口物理隔离架构图](./assets/architecture-dual-entrypoint.jpg)

为什么不单独依赖 `ipAllowList`？因为经过 Cloudflare Tunnel 进来的公网流量，到达 Traefik 时来源 IP 都是 `cloudflared` 容器的内网 IP（如 `172.x.x.x`）。如果只靠 IP 白名单判断内外网，非常容易误拦公网请求，或者不小心放行整个 Docker 网段而把后台暴露出去。

拆成双入口后，边界非常干净：

| 入口点 | 监听端口 | 宿主机映射 | 谁能访问 | 路由规则 |
| --- | --- | --- | --- | --- |
| **`public`** | `:80` | **不映射**（仅 `proxy-net` 内可见） | 仅 `cloudflared` 容器 | 只绑定允许公网访问的 4 个服务 |
| **`internal`** | `:443` | `443:443`（释放群晖 443 后） | 局域网 / Tailscale | 全部 13 个服务，启用 DNS-01 泛域名真证书 |

就算哪天在 Cloudflare 后台不小心配错了通配符 `*`，**没绑定 `public` 的 9 个管理后台也只会返回 `404`**，从根本上杜绝误放行。

最终 13 个服务的分工一目了然：

- **公网 + 内网双通（免端口）**：`vault`（Vaultwarden）、`jellyfin`、`libretv`、`infisical`
- **仅限内网 / Tailscale（免端口）**：`home`（Homepage）、`dockge`、`dozzle`、`neko`、`status`（Uptime Kuma）、`traefik`、`hermes`、`ha`（Home Assistant）、`tmm`（tinyMediaManager）

## 二、Traefik 核心配置与双 Router 写法

### 1. `infra/compose.yaml` 中的 Traefik

```yaml
services:
  traefik:
    image: traefik:v3.2
    container_name: traefik
    restart: unless-stopped
    networks:
      - proxy-net
    ports:
      # 释放群晖 443 后直接映射 443；未释放前可先用 "8443:443"
      - "443:443"
    environment:
      - CF_DNS_API_TOKEN=${CF_DNS_API_TOKEN:?请设置 CF_DNS_API_TOKEN}
    command:
      - --api.dashboard=true
      - --providers.docker=true
      - --providers.docker.exposedbydefault=false
      - --providers.docker.network=proxy-net
      - --providers.file.directory=/etc/traefik/dynamic
      - --providers.file.watch=true
      # 外网入口：不暴露宿主机端口，仅在 proxy-net 内供 cloudflared 转发
      - --entrypoints.public.address=:80
      - --entrypoints.public.forwardedHeaders.trustedIPs=172.16.0.0/12
      # 内网入口：供局域网和 Tailscale 直连 HTTPS
      - --entrypoints.internal.address=:443
      # Cloudflare DNS-01 自动申请证书（纯内网同样可用）
      - --certificatesresolvers.myresolver.acme.dnschallenge=true
      - --certificatesresolvers.myresolver.acme.dnschallenge.provider=cloudflare
      - --certificatesresolvers.myresolver.acme.email=${ACME_EMAIL:?请设置 ACME_EMAIL}
      - --certificatesresolvers.myresolver.acme.storage=/letsencrypt/acme.json
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - ./traefik-letsencrypt:/letsencrypt
      - ./traefik-dynamic:/etc/traefik/dynamic:ro
```

> [!TIP]
> **Cloudflare API Token 避坑**：`CF_DNS_API_TOKEN` **不能**和 `TUNNEL_TOKEN` 混用，也不要填 Global API Key。在个人资料 → API Tokens 创建一个自定义/模板令牌，只需要勾选 **2 个最小权限**并限定到你的域名：
> - `区域（Zone）` → `读取（Read）`（必须有，否则 Traefik 查不到 Zone ID）
> - `DNS` → `编辑（Edit）`

### 2. 业务容器如何声明“内外双通”与“仅内网”

Traefik v3 里有一个细节：**内外双通的服务一定要拆成两个 Router**，不要把 `public,internal` 写进同一个带 `tls=true` 的 Router，否则走 HTTP 的 `public` 入口也会期望 TLS 握手而报错。

```yaml
# 示例 A：允许公网 + 内网双通（如 Vaultwarden）
labels:
  - traefik.enable=true
  - traefik.docker.network=proxy-net
  - traefik.http.services.vaultwarden.loadbalancer.server.port=80
  # 外网入口（Cloudflare Tunnel -> http://traefik:80）
  - traefik.http.routers.vaultwarden-pub.rule=Host(`vault.example.com`)
  - traefik.http.routers.vaultwarden-pub.entrypoints=public
  - traefik.http.routers.vaultwarden-pub.service=vaultwarden
  # 内网 / Tailscale 入口（Let's Encrypt 真证书 HTTPS）
  - traefik.http.routers.vaultwarden-lan.rule=Host(`vault.example.com`)
  - traefik.http.routers.vaultwarden-lan.entrypoints=internal
  - traefik.http.routers.vaultwarden-lan.tls=true
  - traefik.http.routers.vaultwarden-lan.tls.certresolver=myresolver
  - traefik.http.routers.vaultwarden-lan.service=vaultwarden
```

而**仅限内网**的服务只需要 1 个绑定 `internal` 的 Router。至于像 **Home Assistant** 这种必须使用 `network_mode: host` 的容器，没法通过 Docker label 自动发现，写到 `infra/traefik-dynamic/external-services.yml` 里用 File Provider 代理即可：

```yaml
http:
  routers:
    homeassistant:
      rule: "Host(`ha.example.com`)"
      entryPoints:
        - internal
      tls:
        certResolver: myresolver
      service: homeassistant
  services:
    homeassistant:
      loadBalancer:
        servers:
          - url: "http://192.168.100.2:8123"
```

### 3. Cloudflare Tunnel 路由收口

在新版 Cloudflare Zero Trust 的 Tunnel 路由表单里，**`Service URL` 要带 `http://` 前缀**，只保留需要公网访问的 4 个子域名，全部统一指向：

```text
http://traefik:80
```

> [!WARNING]
> **Infisical 放公网的安全底线**：它保管着你所有服务的密钥。建好管理员账号后务必**立刻关闭公开注册（`Allow user signups`）并开启 2FA**，同时强烈建议在 Cloudflare Zero Trust → **Access** 里给它加一层邮箱验证码 / SSO 门禁。

## 三、释放群晖 443 端口：彻底告别 `:8443`

一切跑通后，内网访问还带着 `:8443`（不带端口会直接撞上群晖 Web Station 的默认页面和自签名证书）。想和公网一样免端口访问，只需要把群晖系统 Nginx 占用的 `80 / 443` 挪到 `81 / 444`（**DSM 管理后台的 `5000 / 5001` 完全不受影响**）：

```bash
# 1. 备份模板
sudo mkdir -p /root/nginx-backup && sudo cp /usr/syno/share/nginx/*.mustache /root/nginx-backup/

# 2. 将 80 / 443 替换为 81 / 444
sudo sed -i -e 's/80/81/g' -e 's/443/444/g' \
  /usr/syno/share/nginx/DSM.mustache \
  /usr/syno/share/nginx/server.mustache \
  /usr/syno/share/nginx/WWWService.mustache

# 3. 关键：用 systemctl restart nginx 才会真正重载新配置！
sudo systemctl restart nginx && sleep 1 && sudo netstat -tulnp | grep ':443 '
```

> [!NOTE]
> 实测坑点：在较新的 DSM 上，执行 `synosystemctl restart nginx` 后 `nginx: master` 依然可能加载着内存里的老配置继续占着 `443`；换成 **`systemctl restart nginx`** 后 `443` 立刻释放、`444` 正常监听。另外，可以把第 2、3 步放进 DSM「控制面板 → 任务计划 → 触发的任务（开机 / `root`）」，防止系统升级后还原。

随后把 Traefik 的 `"8443:443"` 改成 `"443:443"`，并清掉各处 `homepage.href` 里的 `:8443`，内网就能直接 `https://home.example.com` 绿锁秒开。

## 四、Infisical 统一管密钥：打破冷启动“鸡生蛋”循环

把 `TUNNEL_TOKEN`、`CF_DNS_API_TOKEN`、`HERMES_*` 等密钥全部抽离出 `compose.yaml` 放进自托管 **Infisical** 后，会立刻遇到一个经典死锁：

- Traefik 启动需要 `CF_DNS_API_TOKEN`；
- 而 Infisical 网页域名又走 Traefik 反代；
- 并且 Docker Compose 的 `depends_on` 只能控制启动顺序，不能把一个容器的密钥自动注入到另一个容器的 `${VAR}` 里。

![Infisical 密钥同步与冷启动流程](./assets/infisical-bootstrap-flow.jpg)

最干净的解法是**剪断域名环**：给 `infisical` 多绑一个**仅限本机回环**的直连端口 `"127.0.0.1:8085:8080"`（不暴露局域网和公网），这样 CLI 和同步脚本就能绕开 Traefik 直接拉取密钥：

1. **按栈建文件夹**：在 Infisical 的 `Production` 环境下建 `/infra`、`/media`、`/copilot` 三个文件夹，录入所有变量。
2. **群晖安装单文件 CLI**（DSM 没有 `apt` / `brew`，直接下载官方静态二进制到 `/usr/local/bin/infisical`）：
   ```bash
   # 无浏览器 NAS 登录一定要加 -i 参数，改用终端交互式输入
   cd /volume1/docker/stacks
   infisical login --domain=http://127.0.0.1:8085 -i
   infisical init
   ```
3. **配合 Container Manager 图形界面使用**：由于群晖 Container Manager 点“启动”只会读取同目录的 `.env`，编写一个 `sync-secrets.sh` 支持两种模式：
   - `./sync-secrets.sh`：**导出模式**，从 `http://127.0.0.1:8085` 导出各栈 `.env` 并自动 `chmod 600`（导出为空或失败时绝不覆盖原文件），供 Container Manager / Dockge 直接使用。
   - `./sync-secrets.sh --run <stack>`：**无盘模式**，不落盘 `.env`，直接用 `infisical run` 注入启动。
   - `./sync-secrets.sh --bootstrap`：**冷启动编排**，自动创建 `proxy-net` → 启动 `tools` → 等 `127.0.0.1:8085/api/status` 就绪 → 无盘启动 `infra / media / copilot`。

> [!TIP]
> **防死锁离线备份**：把 `tools/compose.yaml` 中 Infisical 自身的 `ENCRYPTION_KEY`、`AUTH_SECRET`、`POSTGRES_PASSWORD` 单独存一份到 **NAS 之外**（比如 Apple 密码或加密备忘录），防止极端情况下 NAS 损坏后解不开备份数据库。

## 五、iStoreOS + Tailscale + macOS Surge 共存

域名和证书就绪后，让“在家、出门、Mac 开代理”三种场景都丝滑互通，只需三步：

### 1. iStoreOS 内网 DNS
在 **网络 → DHCP/DNS → 主机名**（或 AdGuard Home 的 DNS 重写）中，把 **9 个内网子域名** 单独指向 `192.168.100.2`。之所以不写 `*.example.com` 泛解析，是为了让 4 个公网域名在家在外都能统一免端口走 Cloudflare。

如果软路由开了 OpenClash Fake-IP 模式，记得把 `+.example.com` 加进 `fake-ip-filter`，并在分流规则最前面加上 `DOMAIN-SUFFIX,example.com,DIRECT`。

### 2. Tailscale 子网路由 + Split DNS（Tailscale 装在 NAS 上）
在群晖 SSH 执行一次（状态会持久化，无需放进任务计划）：

```bash
sudo /var/packages/Tailscale/target/bin/tailscale up --advertise-routes=192.168.100.0/24
```

随后去 Tailscale 后台做两件事：
1. **Machines** → 找到 NAS → **Edit route settings** → 启用 `192.168.100.0/24`。
2. **DNS → Nameservers → Add nameserver → Custom**：填入 iStoreOS 的 IP（如 `192.168.100.1`），打开 **`Restrict to domain`** 并填 `example.com`。

这样手机关掉 Wi-Fi 只开 Tailscale，就能和在家里一样免端口、绿锁访问全部内网域名。

### 3. 解决 macOS Surge 与 Tailscale DNS 冲突
在 Mac 上同时开 Surge 增强模式和 `Use Tailscale DNS settings`，两者会抢系统 DNS 导致 Surge 策略失效。**不需要回退 Tailscale 后台配置**，只需在这台 Mac 上：

1. 取消勾选菜单栏 Tailscale 图标里的 **`Use Tailscale DNS settings`**。
2. 在 Surge 配置文件里补充：

```ini
[General]
# 把 Tailscale 与内网网段排除出 Surge TUN，直接走 Tailscale 网卡
tun-excluded-routes = 100.64.0.0/10, 192.168.100.0/24

[Rule]
DOMAIN-SUFFIX,example.com,DIRECT
IP-CIDR,192.168.100.0/24,DIRECT,no-resolve
IP-CIDR,100.64.0.0/10,DIRECT,no-resolve

[Host]
home.example.com = 192.168.100.2
dockge.example.com = 192.168.100.2
dozzle.example.com = 192.168.100.2
neko.example.com = 192.168.100.2
status.example.com = 192.168.100.2
traefik.example.com = 192.168.100.2
hermes.example.com = 192.168.100.2
ha.example.com = 192.168.100.2
tmm.example.com = 192.168.100.2
```

这样既保留了手机端的 Split DNS，Mac 上的 Surge 分流也完全不受影响。

## 六、实战踩到的最意外的坑：Home Assistant `400 Bad Request`

配置完反向代理后，其他 12 个服务一次全通，唯独 `ha.example.com` 一直报 `400: Bad Request`。日志里清楚写着：

```text
A request from a reverse proxy was received from 172.23.0.8,
but your HTTP integration is not set-up for reverse proxies
```

按照老经验往 `configuration.yaml` 里加了 `http:`、`use_x_forwarded_for: true`、`trusted_proxies: [172.16.0.0/12]`，重启后依然报一模一样的错。查了 `/config/.HA_VERSION` 和 `/config/.storage/http` 才破案：

> **Home Assistant 2026.8+（实测 `2026.12.3`）已将 HTTP 配置永久迁移至 UI / `.storage/http`（`"yaml_migration_done": true`），写在 `configuration.yaml` 里的 `http:` 会被直接忽略。**

解决办法很简单：
- 要么直连 `http://192.168.100.2:8123` → **设置 → 系统 → 网络 → HTTP server** 开启 `Trust X-Forwarded-For` 并填入信任网段；
- 要么**先停容器**，直接给 `.storage/http` 的 `data.stable` 写入 `use_x_forwarded_for` 和 `trusted_proxies` 再启动：

```bash
docker stop homeassistant && python3 -c 'import json; p="/volume1/docker/stacks/copilot/homeassistant/config/.storage/http"; d=json.load(open(p)); d["data"]["stable"]["use_x_forwarded_for"]=True; d["data"]["stable"]["trusted_proxies"]=["172.16.0.0/12","192.168.100.0/24","127.0.0.1"]; json.dump(d, open(p,"w"), indent=2); print("OK")' && docker start homeassistant
```

改完立刻变 `200`，同时把 `configuration.yaml` 里失效的 `http:` 段删掉保持整洁。

## 七、收尾清理：宿主机只留 5 个端口

全部 13 个域名在局域网和公网都验证通过（可以用 `dig` 或 Cloudflare DoH 绕开本地 Fake-IP 确认那 9 个内网域名公网返回 `NXDOMAIN`）后，就可以大胆把 `compose.yaml` 里不再需要的宿主机 `ports:` 全部删掉。

清理后，整台 NAS 只剩下这 **5 个必要端口**：

- **`traefik`**：`443:443`（内网 / Tailscale HTTPS 总入口）
- **`infisical`**：`127.0.0.1:8085:8080`（仅本机回环，供同步脚本直连）
- **`jellyfin`**：`8096:8096`（方便电视/播放器按需直连）
- **`neko`**：`19037:3002`（WebSocket 端口）
- **`hermes`**：`8642:8642`（API 端口）

其余 9 个服务（`dockge`、`dozzle`、`homepage`、`neko` UI、`uptime-kuma`、`libretv`、`tinymediamanager`、`vaultwarden`、`hermes` UI）全部收口到 Docker 内部网络 `proxy-net` 中，不再直接暴露在宿主机上。

## 结语

整套方案改完后，日常维护心智负担降到了最低：
- **访问**：记一个 `https://home.example.com` 就够了，全站免端口、真绿锁；
- **安全**：公网只露出 4 个必要服务，其余 9 个在公网 DNS 和 Traefik 入口两层都彻底隔离；
- **密钥**：只有一个真源（Infisical），改完点一下任务计划同步即可。

如果你也在折腾群晖 / Homelab，希望这篇从零到收尾的踩坑记录能帮你少走弯路。
