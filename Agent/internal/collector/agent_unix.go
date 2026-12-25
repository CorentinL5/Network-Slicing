//go:build !windows

package collector

import (
	"context"
	"errors"
	"net"
	"os"
)

func connectAgent(ctx context.Context) (net.Conn, error) {
	socket := os.Getenv("SSH_AUTH_SOCK")
	if socket == "" {
		return nil, errors.New("SSH_AUTH_SOCK is unset")
	}
	return (&net.Dialer{}).DialContext(ctx, "unix", socket)
}
