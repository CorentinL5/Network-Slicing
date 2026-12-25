package backup

import (
	"context"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"filippo.io/age"
	"network-studio-agent/internal/collector"
)

func TestEncryptedBackupAndIncompleteOutput(t *testing.T) {
	identity, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	config := collector.Config{Targets: []collector.Target{{Name: "sw1", Address: "192.0.2.1:22", Vendor: "cisco-ios"}}}
	zero := 0
	collect := func(context.Context, collector.Target, string) collector.TargetResult {
		return collector.TargetResult{Status: "ok", Commands: []collector.CommandResult{{Command: "show running-config", Status: "ok", ExitCode: &zero, Stdout: "secret configuration\nend\n"}}}
	}
	manifest := Run(context.Background(), config, "", dir, identity.Recipient(), collect)
	if !manifest.Complete || len(manifest.Targets) != 1 || manifest.Targets[0].EncryptedFile == "" {
		t.Fatal("missing encrypted backup")
	}
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != 1 {
		t.Fatal("unexpected files", err)
	}
	ciphertext, err := os.ReadFile(filepath.Join(dir, manifest.Targets[0].EncryptedFile))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(ciphertext), "secret configuration") {
		t.Fatal("plaintext on disk")
	}
	reader, err := age.Decrypt(strings.NewReader(string(ciphertext)), identity)
	if err != nil {
		t.Fatal(err)
	}
	plain, err := io.ReadAll(reader)
	if err != nil || !strings.Contains(string(plain), "secret configuration") {
		t.Fatal("cannot recover backup", err)
	}
	meta, _ := json.Marshal(manifest)
	if strings.Contains(string(meta), "secret configuration") {
		t.Fatal("manifest contains configuration")
	}
	partial := Run(context.Background(), config, "", dir, identity.Recipient(), func(ctx context.Context, target collector.Target, hosts string) collector.TargetResult {
		result := collect(ctx, target, hosts)
		result.Commands[0].Truncated = true
		return result
	})
	if partial.Complete || partial.Targets[0].Status != "incomplete_output" {
		t.Fatal("truncation not flagged")
	}
}

func TestIncompleteWithoutOutput(t *testing.T) {
	identity, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	config := collector.Config{Targets: []collector.Target{{Name: "sw1"}}}
	manifest := Run(context.Background(), config, "", dir, identity.Recipient(), func(context.Context, collector.Target, string) collector.TargetResult {
		return collector.TargetResult{Status: "connection_failed"}
	})
	files, err := os.ReadDir(dir)
	if err != nil || len(files) != 0 || manifest.Complete || manifest.Targets[0].EncryptedFile != "" {
		t.Fatal("unexpected backup")
	}
}

func TestCompareBackupsWithoutPlaintext(t *testing.T) {
	identity, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	zero := 0
	old := payload{Version: 5, Kind: "encrypted-backup", Name: "SW1", Vendor: "cisco-ios", Complete: true, Commands: []collector.CommandResult{{Command: "show running-config", Status: "ok", ExitCode: &zero, Stdout: "password old-secret\nend\n"}}}
	current := old
	current.Commands = append([]collector.CommandResult(nil), old.Commands...)
	current.Commands[0].Stdout = "password new-secret\nend\n"
	a, b := filepath.Join(dir, "a.age"), filepath.Join(dir, "b.age")
	if err := encryptFile(a, identity.Recipient(), old); err != nil {
		t.Fatal(err)
	}
	if err := encryptFile(b, identity.Recipient(), current); err != nil {
		t.Fatal(err)
	}
	result, err := Compare(a, b, []age.Identity{identity})
	if err != nil || !result.Changed || result.AddedLines != 1 || result.RemovedLines != 1 {
		t.Fatal(result, err)
	}
	jsonReport, _ := json.Marshal(result)
	if strings.Contains(string(jsonReport), "secret") {
		t.Fatal("configuration escaped comparison")
	}
}
