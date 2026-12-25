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
