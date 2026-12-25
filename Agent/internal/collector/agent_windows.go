//go:build windows

package collector

import (
	"context"
	"net"

	"github.com/Microsoft/go-winio"
)

func connectAgent(ctx context.Context) (net.Conn, error) {
	return winio.DialPipeContext(ctx, `\\.\pipe\openssh-ssh-agent`)
}
