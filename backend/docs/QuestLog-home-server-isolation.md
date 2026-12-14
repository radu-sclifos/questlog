# QuestLog - Home-server isolation plan

Status: proposed; not implemented or validated on the HP EliteDesk.

## Objective

Publish QuestLog through Cloudflare Tunnel while minimizing the risk of lateral movement into the household network following a vulnerability in the application, its dependencies, or container runtime.

Keep the EliteDesk connected by Ethernet. Retain the Tenda RX9 Pro as the main router, with its Wi-Fi disabled, and the ASUS RT-AX58U as an access point. Avoid additional hardware, double NAT and virtual machines for this initial approach.

This plan complements [the pre-release instructions](QuestLog-instructions-pre-release.md); it does not replace application security or release checks.

## Network constraints

- The existing Tenda and ASUS firmware do not expose general-purpose Ethernet VLAN segmentation.
- ASUS Guest Network in AP mode does not provide the standard Access Intranet restriction.
- ASUS router mode introduces double NAT; guest isolation from the upstream Tenda LAN is unverified and the standard guest network is wireless.
- A dedicated VLAN/firewall enforced outside the host remains a stronger security boundary.

## 1. Host preparation

- Install a supported minimal Linux distribution and apply security updates.
- Create a dedicated unprivileged QuestLog service account without sudo or membership in privileged groups. Keep administrative access separate.
- Enable SSH key authentication, restrict SSH to the authorized administration device, and disable password/root SSH access after verifying key access.
- Disable unnecessary host services; keep secrets outside Git and restrict file permissions.
- Configure security update maintenance, persistent logs, and off-host database backups with a tested restore procedure.

## 2. Rootless Docker and container hardening

- Run Docker Engine and Compose in rootless mode under the dedicated account. Do not leave a rootful daemon/socket available to application services.
- Run application processes as non-root inside containers where supported.
- Drop unnecessary capabilities (prefer cap_drop: ALL), set no-new-privileges, retain seccomp and applicable AppArmor/SELinux confinement.
- Avoid privileged containers, host networking/PID namespaces, Docker socket mounts and unnecessary host bind mounts.
- Use read-only root filesystems where compatible, writable volumes only where required, and resource limits appropriate to the server. Verify rootless cgroup support.
- Pin and maintain container images and dependencies; scan for vulnerabilities. Verify runtime compatibility before selecting exact images/settings.

Rootless Docker reduces host privilege exposure; it does not automatically block access to the household LAN. Containers still share the host kernel.

## 3. Container networks and ingress

Proposed logical topology:

- cloudflared: outbound Cloudflare connectivity and a dedicated shared network with the reverse proxy.
- Reverse proxy: serve Angular and proxy /api to Spring on the same public origin.
- Spring: dedicated database connectivity plus narrowly scoped Internet egress for IGDB/Twitch when required.
- PostgreSQL: database-only internal network; no Internet connectivity or published port.

Use separate Compose networks and internal: true wherever external connectivity is unnecessary. A multi-homed container can still act as a pivot if compromised; network membership alone is not a directional firewall policy. Do not publish service ports on the physical LAN. Preserve the immediate trusted-proxy address and CF-Connecting-IP handling described in the pre-release instructions.

| Flow | Target policy |
| --- | --- |
| cloudflared -> Cloudflare | Allow required tunnel traffic |
| cloudflared -> reverse proxy | Allow only required HTTP service |
| reverse proxy -> Spring | Allow API port |
| Spring -> PostgreSQL | Allow database port |
| Spring -> IGDB/Twitch | Allow required HTTPS egress |
| PostgreSQL -> Internet | Deny |
| Containers -> household LAN / host administration | Deny |
| Household administration device -> host SSH | Allow explicitly |
| Internet -> directly exposed host ports | Deny |

Use Cloudflare Tunnel without public port forwarding. Do not advertise the household subnet or expose SSH/database/admin interfaces through the public application route.

## 4. Host-enforced network policy

Configure root-managed nftables independently of the QuestLog account. The rules must remain effective if an attacker escapes a container with unprivileged host access.

- Deny unsolicited inbound traffic except the explicit administration path.
- Deny new outbound connections from the host and workloads to the household network (currently 192.168.0.0/24), other private/internal ranges and link-local destinations where not explicitly required.
- Preserve legitimate established/related responses, including authorized SSH sessions, without allowing arbitrary new LAN connections.
- Allow only necessary infrastructure traffic (DHCP, DNS, time synchronization and gateway-related operation); narrow any local DNS exception to the appropriate address, port and protocol.
- Handle IPv6 explicitly: equivalent restrictions or disable unused IPv6 connectivity; test both protocol families.
- Prefer default-deny workload egress with explicit service exceptions where practical; use a controlled proxy or maintained destination policy if domain-level restrictions are needed. Do not assume static IP lists for external APIs remain stable.
- Account for RootlessKit/user-space networking: traffic may be generated by host-side processes and traverse host OUTPUT rather than a conventional bridge FORWARD chain. Inspect the actual packet paths, cover host-originated and forwarded traffic where applicable, and ensure loopback/host service access is controlled separately.
- Do not blindly rely on UFW or DOCKER-USER rules written for rootful bridge networking. Do not disable Docker-managed rules without a tested replacement.
- Make rules persistent, ensure they load before public workloads start, and retain console access and a rollback procedure when testing.

The router remains the next hop for Internet packets; denying access to the router's IP as a destination does not mean blocking all Internet packets routed through it.

## 5. Acceptance tests (before public exposure)

Perform tests from each relevant container network and from the unprivileged host service account, not just from the administrator account.

- [ ] Required application, database, IGDB/Twitch and tunnel flows work.
- [ ] Containers cannot initiate TCP, UDP or other relevant traffic to household devices, the router administration interface or host administration services.
- [ ] The unprivileged host account cannot bypass LAN restrictions.
- [ ] PostgreSQL cannot reach the Internet; no service is unintentionally reachable from the LAN or directly from the public Internet.
- [ ] Authorized SSH works, unauthorized access fails; required DNS, DHCP and updates still work.
- [ ] IPv4 and IPv6 restrictions are verified against known reachable test services (ping alone is insufficient).
- [ ] Rules survive reboot and Docker restart/recreation; a failed firewall setup prevents public startup.
- [ ] Rootless daemon identity, user privileges, mounts, capabilities and resource limits are verified.
- [ ] Backups restore successfully; existing pre-release tests pass, including trusted proxy and rate limiting.

Record actual commands, results, firewall counters and any exceptions. Do not enable the public tunnel route until these checks pass.

## 6. Residual risk and decision

| Incident | Expected boundary |
| --- | --- |
| Application compromise / code execution in container | Container hardening and host egress policy |
| Escape to unprivileged host account | Root-managed host firewall and OS permissions |
| Host root or kernel compromise | Local isolation can be bypassed; household LAN is not guaranteed safe |

No quantitative probability of compromise is established. This architecture reduces risk but is not equivalent to isolation enforced by a separate network device. If reliable protection even after complete host compromise is required, use a dedicated firewall/VLAN or a VPS instead.

Implementation order: host baseline -> rootless Compose deployment -> network restrictions -> verification -> public release. Keep changes scoped; do not redesign application authentication as part of this work.

## References

- [Docker rootless mode](https://docs.docker.com/engine/security/rootless/)
- [Docker packet filtering and firewalls](https://docs.docker.com/engine/network/packet-filtering-firewalls/)
- [Docker Compose networks](https://docs.docker.com/reference/compose-file/networks/)
- [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/)
- [ASUS Guest Network limitations](https://www.asus.com/support/faq/1042732/)
