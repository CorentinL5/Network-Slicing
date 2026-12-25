package collector

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

func testSigner(t *testing.T) (ssh.Signer, ed25519.PrivateKey) {
	t.Helper()
	_, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return signer, key
}

// The server listens only on loopback and accepts only the generated test key.
func mockServer(t *testing.T, large bool) (Target, string, func() []string) {
	t.Helper()
	hostKey, _ := testSigner(t)
	userKey, privateKey := testSigner(t)
	dir := t.TempDir()
	keyBytes, err := x509.MarshalPKCS8PrivateKey(privateKey)
	if err != nil {
		t.Fatal(err)
	}
	keyPath := filepath.Join(dir, "key")
	if err := os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyBytes}), 0600); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	hosts := filepath.Join(dir, "known_hosts")
	if err := os.WriteFile(hosts, []byte(knownhosts.Line([]string{listener.Addr().String()}, hostKey.PublicKey())+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	serverConfig := &ssh.ServerConfig{PublicKeyCallback: func(_ ssh.ConnMetadata, key ssh.PublicKey) (*ssh.Permissions, error) {
		if string(key.Marshal()) != string(userKey.PublicKey().Marshal()) {
			return nil, os.ErrPermission
		}
		return nil, nil
	}}
	serverConfig.AddHostKey(hostKey)
	var mu sync.Mutex
	var received []string
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		server, channels, requests, err := ssh.NewServerConn(conn, serverConfig)
		if err != nil {
			_ = conn.Close()
			return
		}
		defer server.Close()
		go ssh.DiscardRequests(requests)
		for channel := range channels {
			if channel.ChannelType() != "session" {
				_ = channel.Reject(ssh.UnknownChannelType, "")
				continue
			}
			ch, reqs, err := channel.Accept()
			if err != nil {
				continue
			}
			for req := range reqs {
				if req.Type != "exec" {
					_ = req.Reply(false, nil)
					continue
				}
				var payload struct{ Command string }
				if ssh.Unmarshal(req.Payload, &payload) != nil {
					_ = req.Reply(false, nil)
					continue
				}
				mu.Lock()
				received = append(received, payload.Command)
				mu.Unlock()
				_ = req.Reply(true, nil)
				if large {
					_, _ = ch.Write([]byte(strings.Repeat("x", outputLimit+100)))
				} else {
					_, _ = ch.Write([]byte("test output"))
				}
				_, _ = ch.SendRequest("exit-status", false, ssh.Marshal(struct{ Status uint32 }{0}))
				_ = ch.Close()
			}
		}
	}()
	target := Target{Name: "lab", Address: listener.Addr().String(), Vendor: "cisco-ios", Username: "reader", PrivateKeyPath: keyPath}
	return target, hosts, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), received...)
	}
}

func TestCollectUsesVerifiedHostAndFixedCommands(t *testing.T) {
	target, hosts, received := mockServer(t, false)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	result := Collect(ctx, target, hosts)
	if result.Status != "ok" || len(result.Commands) != len(commands(target.Vendor)) {
		t.Fatalf("unexpected result: %+v", result)
	}
	if strings.Join(received(), "|") != strings.Join(commands(target.Vendor), "|") {
		t.Fatalf("unexpected commands: %v", received())
	}
	for _, command := range result.Commands {
		if command.Status != "ok" || command.Stdout != "test output" {
			t.Fatalf("unexpected command result: %+v", command)
		}
	}
}

func TestCollectRejectsUnknownHostKey(t *testing.T) {
	target, hosts, received := mockServer(t, false)
	wrongKey, _ := testSigner(t)
	if err := os.WriteFile(hosts, []byte(knownhosts.Line([]string{target.Address}, wrongKey.PublicKey())+"\n"), 0600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	result := Collect(ctx, target, hosts)
	if result.Status != "ssh_handshake_failed" || len(received()) != 0 {
		t.Fatalf("unexpected result: %+v", result)
	}
}

func TestCollectBoundsOutput(t *testing.T) {
	target, hosts, _ := mockServer(t, true)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	result := Collect(ctx, target, hosts)
	if result.Status != "partial" || len(result.Commands) != len(commands(target.Vendor)) {
		t.Fatalf("unexpected result: %+v", result)
	}
	for _, command := range result.Commands {
		if command.Status != "output_truncated" || !command.Truncated || len(command.Stdout)+len(command.Stderr) > outputLimit {
			t.Fatal("output limit not enforced")
		}
	}
}
