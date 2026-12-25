package collector

import (
	"context"
	"errors"
	"io"
	"net"
	"os"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

const outputLimit = 64 * 1024
const connectTimeout = 10 * time.Second
const commandTimeout = 15 * time.Second
const targetTimeout = 90 * time.Second

type CommandResult struct {
	Command   string `json:"command"`
	Status    string `json:"status"`
	Stdout    string `json:"stdout,omitempty"`
	Stderr    string `json:"stderr,omitempty"`
	ExitCode  *int   `json:"exitCode,omitempty"`
	Truncated bool   `json:"truncated,omitempty"`
}

type TargetResult struct {
	Name     string          `json:"name"`
	Address  string          `json:"address"`
	Vendor   string          `json:"vendor"`
	Status   string          `json:"status"`
	Commands []CommandResult `json:"commands"`
}

type Report struct {
	Version     int            `json:"version"`
	CollectedAt time.Time      `json:"collectedAt"`
	Targets     []TargetResult `json:"targets"`
}

// outputBudget bounds stdout and stderr together even when SSH writes concurrently.
type outputBudget struct {
	mu        sync.Mutex
	remaining int
	truncated bool
}
type boundedWriter struct {
	budget *outputBudget
	data   []byte
}

func (w *boundedWriter) Write(p []byte) (int, error) {
	w.budget.mu.Lock()
	defer w.budget.mu.Unlock()
	n := len(p)
	if n > w.budget.remaining {
		n = w.budget.remaining
		w.budget.truncated = true
	}
	w.data = append(w.data, p[:n]...)
	w.budget.remaining -= n
	// Continue draining the SSH channel after the limit is reached.
	return len(p), nil
}

func cleanText(data []byte) string {
	if utf8.Valid(data) {
		return string(data)
	}
	return strings.ToValidUTF8(string(data), "\uFFFD")
}

func signers(ctx context.Context, target Target) ([]ssh.AuthMethod, func(), error) {
	if target.UseAgent {
		conn, err := connectAgent(ctx)
		if err != nil {
			return nil, func() {}, errors.New("SSH agent unavailable")
		}
		if deadline, ok := ctx.Deadline(); ok {
			_ = conn.SetDeadline(deadline)
		}
		return []ssh.AuthMethod{ssh.PublicKeysCallback(agentSigners(conn))}, func() { _ = conn.Close() }, nil
	}
	file, err := os.Open(target.PrivateKeyPath)
	if err != nil {
		return nil, func() {}, errors.New("private key unavailable")
	}
	defer file.Close()
	key, err := io.ReadAll(io.LimitReader(file, 1024*1024+1))
	if err != nil || len(key) > 1024*1024 {
		return nil, func() {}, errors.New("invalid private key file")
	}
	signer, err := ssh.ParsePrivateKey(key)
	if err != nil {
		return nil, func() {}, errors.New("invalid or encrypted private key")
	}
	return []ssh.AuthMethod{ssh.PublicKeys(signer)}, func() {}, nil
}

// Collect connects only to the explicitly configured target. It never opens a
// shell, requests a PTY, accepts commands from configuration, or writes device state.
func Collect(ctx context.Context, target Target, knownHostsPath string) TargetResult {
	return collect(ctx, target, knownHostsPath, commands(target.Vendor), outputLimit)
}

// CollectBackup uses a separate, fixed read-only command. Callers must encrypt
// the returned content immediately and must never write it to a plaintext file.
func CollectBackup(ctx context.Context, target Target, knownHostsPath string) TargetResult {
	var command string
	switch target.Vendor {
	case "cisco-ios":
		command = "show running-config"
	case "fortios":
		command = "show full-configuration"
	}
	if command == "" {
		return TargetResult{Name: target.Name, Address: target.Address, Vendor: target.Vendor, Status: "invalid_target", Commands: []CommandResult{}}
	}
	return collect(ctx, target, knownHostsPath, []string{command}, 4*1024*1024)
}

func collect(ctx context.Context, target Target, knownHostsPath string, commandList []string, limit int) TargetResult {
	result := TargetResult{Name: target.Name, Address: target.Address, Vendor: target.Vendor,
		Status: "invalid_target", Commands: []CommandResult{}}
	if ValidateTarget(target) != nil {
		return result
	}
	hostKey, err := knownhosts.New(knownHostsPath)
	if err != nil {
		result.Status = "known_hosts_unavailable"
		return result
	}
	ctx, cancel := context.WithTimeout(ctx, targetTimeout)
	defer cancel()
	auth, closeAuth, err := signers(ctx, target)
	if err != nil {
		result.Status = "authentication_unavailable"
		return result
	}
	defer closeAuth()
	dialer := net.Dialer{Timeout: connectTimeout}
	conn, err := dialer.DialContext(ctx, "tcp", target.Address)
	if err != nil {
		result.Status = "connection_failed"
		return result
	}
	defer conn.Close()
	finished := make(chan struct{})
	defer close(finished)
	go func() {
		select {
		case <-ctx.Done():
			_ = conn.Close()
		case <-finished:
		}
	}()
	deadline := time.Now().Add(connectTimeout)
	if end, ok := ctx.Deadline(); ok && end.Before(deadline) {
		deadline = end
	}
	_ = conn.SetDeadline(deadline)
	config := &ssh.ClientConfig{User: target.Username, Auth: auth, HostKeyCallback: hostKey}
	clientConn, channels, requests, err := ssh.NewClientConn(conn, target.Address, config)
	if err != nil {
		result.Status = "ssh_handshake_failed"
		return result
	}
	client := ssh.NewClient(clientConn, channels, requests)
	defer client.Close()
	result.Status = "ok"
	for _, command := range commandList {
		if ctx.Err() != nil {
			result.Commands = append(result.Commands, CommandResult{Command: command, Status: "timeout"})
			result.Status = "partial"
			continue
		}
		deadline := time.Now().Add(commandTimeout)
		if end, ok := ctx.Deadline(); ok && end.Before(deadline) {
			deadline = end
		}
		_ = conn.SetDeadline(deadline)
		commandResult := runCommand(client, command, limit)
		if commandResult.Status != "ok" {
			result.Status = "partial"
		}
		result.Commands = append(result.Commands, commandResult)
	}
	return result
}

func runCommand(client *ssh.Client, command string, limit int) CommandResult {
	result := CommandResult{Command: command, Status: "command_failed"}
	session, err := client.NewSession()
	if err != nil {
		return result
	}
	defer session.Close()
	budget := &outputBudget{remaining: limit}
	stdout, stderr := &boundedWriter{budget: budget}, &boundedWriter{budget: budget}
	session.Stdout, session.Stderr = stdout, stderr
	err = session.Run(command)
	result.Stdout, result.Stderr = cleanText(stdout.data), cleanText(stderr.data)
	result.Truncated = budget.truncated
	if err == nil {
		code := 0
		result.ExitCode = &code
		result.Status = "ok"
	} else {
		var exit *ssh.ExitError
		var timeout net.Error
		if errors.As(err, &exit) {
			code := exit.ExitStatus()
			result.ExitCode = &code
		} else if errors.As(err, &timeout) && timeout.Timeout() {
			result.Status = "timeout"
		}
	}
	if result.Truncated {
		result.Status = "output_truncated"
	}
	return result
}

func CollectAll(ctx context.Context, config Config, knownHostsPath string) Report {
	report := Report{Version: 1, CollectedAt: time.Now().UTC(), Targets: make([]TargetResult, 0, len(config.Targets))}
	for _, target := range config.Targets {
		if ctx.Err() != nil {
			break
		}
		report.Targets = append(report.Targets, Collect(ctx, target, knownHostsPath))
	}
	return report
}
