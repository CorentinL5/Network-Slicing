package collector

import (
	"net"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/agent"
)

func agentSigners(conn net.Conn) func() ([]ssh.Signer, error) {
	return agent.NewClient(conn).Signers
}
