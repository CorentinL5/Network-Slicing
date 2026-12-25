# Network Studio local collector

The collector runs locally and reads information from explicitly configured SSH
targets. It supports a fixed set of Cisco IOS/IOS XE and FortiOS commands. It
does not discover addresses by scanning, open an interactive shell, send
configuration commands or upload reports.

## Requirements

Use the Go version specified in `go.mod`. Install Go from
[go.dev](https://go.dev/dl/) using your normal approved process. Use a
least-privilege SSH account authorized to run the listed commands.

Obtain each target's SSH host key through a trusted channel and put it in an
OpenSSH `known_hosts` file. Verify the fingerprint independently before adding
the key. The collector rejects unknown or changed host keys.

## Configuration

Create a local `targets.local.json` file. The address below is a documentation
address. Replace it with an explicitly authorized target.

```json
{
  "targets": [
    {
      "name": "lab-switch",
      "address": "192.0.2.10:22",
      "vendor": "cisco-ios",
      "username": "read-only",
      "useAgent": true
    }
  ]
}
```

Set `privateKeyPath` instead of `useAgent` to use an unencrypted private key
file. The collector does not accept passwords or passphrases. For encrypted
keys, load the key into your approved SSH agent. Windows uses the OpenSSH agent
named pipe. Unix uses `SSH_AUTH_SOCK`.

The supported vendor values are `cisco-ios` and `fortios`. Supply an explicit
host and port for every target. The configuration accepts up to 32 targets.

## Run

```sh
go test ./...
go run ./cmd/network-agent -config targets.local.json -known-hosts known_hosts -out report-001.json
```

The output file must be new. The collector requests mode 0600 on systems that
support Unix file permissions. On Windows, access is controlled by the
directory's inherited ACLs. Store reports in a directory restricted to the
authorized operator. Reports can contain addresses, device identifiers, software
versions and neighbor information. Review them before sharing.

The JSON report records each command, status, bounded output and exit code when
available. A failed or truncated command makes its target partial and causes
the CLI to return a nonzero exit code. An interrupt may leave a partial report.
Each command has a 15-second deadline and a combined 64 KiB output limit. Each
target has a 90-second deadline. SSH connection setup has a 10-second limit.

## Qualification

Cisco commands are `show version`, `show ip interface brief`,
`show vlan brief`, `show lldp neighbors detail` and
`show cdp neighbors detail`. FortiOS commands are `get system status`,
`get system interface physical` and `get router info routing-table all`.
The fixed command lists require qualification on each device model and firmware
release. Some devices require interactive CLI sessions or privileged modes.
The collector uses SSH exec requests without a PTY and does not elevate
privileges or handle CLI paging.

Tests use a local SSH mock. Real hardware, Windows OpenSSH agent access,
vendor-specific privilege restrictions and report parsing still require
qualification. The collector saves raw command output locally and does not
reconcile it with a Studio topology.

Command references include the
[Cisco LLDP guide](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/cdp-lldp-mac-udld/cdp-lldp-mac-udld-configuration-guide/configure-lldp.html),
[Cisco CDP guide](https://www.cisco.com/c/en/us/td/docs/switches/lan/c9000/lyr2-fwd/cdp-lldp-mac-udld/cdp-lldp-mac-udld-configuration-guide/configure-cdp.html)
and [FortiOS routing guide](https://docs.fortinet.com/document/fortigate/7.6.6/administration-guide/221343/verifying-routing-table-contents-in-nat-mode).

## V5 monitoring

Create a restricted local `monitor.local.json`. Use explicit IP addresses and
interface indices. The following addresses are examples.

```json
{
  "version": 5,
  "targets": [
    {
      "name": "lab-switch",
      "address": "192.0.2.10:161",
      "username": "read-only",
      "authEnv": "SNMP_AUTH",
      "privEnv": "SNMP_PRIV",
      "interfaces": [1, 2]
    }
  ]
}
```

Set the named environment variables through your approved secret management
process. Each value must contain 8 to 128 bytes. Do not put secret values in
the configuration. Configure SNMPv3 authPriv with SHA-256 and AES-128 on the
device. Grant read access only to the required MIB objects.

```sh
go run ./cmd/network-agent monitor -config monitor.local.json -out-dir restricted-reports -once
go run ./cmd/network-agent monitor -config monitor.local.json -out-dir restricted-reports
```

The output directory must already exist. The second command polls every 60
seconds until interrupted. It writes a new local JSON snapshot per poll.
The first sample has no rate. Later samples calculate bits per second from
64-bit octet counters. Counter decreases and device restarts suppress rates
for that sample. Three consecutive down or partial samples trigger an alert.
The agent requests only fixed system uptime and interface status, speed and
high-capacity counter OIDs. It does not scan or walk the device.

Snapshots contain local addresses. Restrict the directory and manage retention
yourself. Windows uses inherited directory ACLs. The agent does not delete old
reports automatically.

### Optional outbound metrics

Outbound push is disabled unless you supply all required TLS options.

```sh
go run ./cmd/network-agent monitor -config monitor.local.json -out-dir restricted-reports -push-url https://agent-host.example/metrics -client-cert client.pem -client-key client-key.pem
```

Use `-server-ca ca.pem` to add a private server CA to system trust. The client
verifies the server certificate and hostname and does not follow redirects.
The endpoint must verify the client certificate. Only normalized metrics are
sent. The payload omits device addresses and credentials. Target aliases remain
visible, so use non-sensitive aliases. Push failures leave the local snapshot
available. With `-once`, a push failure returns a nonzero exit code.

## V5 encrypted backup

Use an age X25519 public recipient. Keep the corresponding private identity
offline or in your approved secret store. The agent does not need it.

```sh
go run ./cmd/network-agent backup -config targets.local.json -known-hosts known_hosts -recipient age1... -out-dir restricted-reports -confirm-backup
```

This command uses the SSH targets and host-key verification described above.
It runs only `show running-config` on Cisco IOS and
`show full-configuration` on FortiOS. It does not write plaintext files.
Each available output is encrypted into a new `.age` file. The local JSON
manifest contains status and file names only. A nonzero exit indicates an
incomplete backup. Partial output can still be encrypted and marked incomplete.
The output limit is 4 MiB per command. A missing final standalone `end` also
marks the backup incomplete. Review encrypted backups using an approved offline
process and test restoration separately.

Device firmware, command output formats, permissions, SNMPv3 interoperability
and restore procedures require qualification on actual equipment. A complete
flag checks command status, output bounds and the final marker. It does not
prove that a device can restore the configuration.

### Scheduled backups and offline verification

The backup command is a one-shot command. An authorized operator can run the
compiled executable from Windows Task Scheduler or a Unix scheduler. Use
absolute paths for the configuration, known hosts and output directory.
Use a restricted service account with access to the SSH key or agent.
The scheduler must check the exit code and alert on failure. Prevent overlapping
runs and configure retention in your approved backup process. The agent does
not create scheduled tasks.

To check the integrity of an encrypted file offline, use the age CLI and
your private identity in a trusted environment. The following commands discard
the decrypted output. Check the command exit code.

```sh
age --decrypt --identity identity.txt --output /dev/null backup-file.age
```

On Windows, use `--output NUL` instead of `--output /dev/null`.
This verifies decryption only. A restoration test requires a separate,
authorized lab procedure. The backup command never writes plaintext to disk.
The device output exists in process memory before encryption. Protect the host
and restrict access to memory dumps and swap.

Compare two complete backups of the same target offline:

```sh
go run ./cmd/network-agent compare-backups -old before.age -new after.age -identity identity.txt
```

The comparison authenticates both encrypted archives and reports whether the
configuration changed and the counts of added and removed lines. A change in
line order is also detected. It never writes plaintext or displays the lines.
It is a textual comparison; it does not prove semantic equivalence.
