package backup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"filippo.io/age"
	"network-studio-agent/internal/collector"
)

type Entry struct {
	Name          string `json:"name"`
	Address       string `json:"address"`
	Vendor        string `json:"vendor"`
	Status        string `json:"status"`
	Complete      bool   `json:"complete"`
	EncryptedFile string `json:"encryptedFile,omitempty"`
}
type Manifest struct {
	Version     int       `json:"version"`
	Kind        string    `json:"kind"`
	CollectedAt time.Time `json:"collectedAt"`
	Complete    bool      `json:"complete"`
	Targets     []Entry   `json:"targets"`
}
type payload struct {
	Version     int                       `json:"version"`
	Kind        string                    `json:"kind"`
	CollectedAt time.Time                 `json:"collectedAt"`
	Name        string                    `json:"name"`
	Vendor      string                    `json:"vendor"`
	Complete    bool                      `json:"complete"`
	Commands    []collector.CommandResult `json:"commands"`
}

func completeOutput(result collector.TargetResult) bool {
	if result.Status != "ok" || len(result.Commands) != 1 {
		return false
	}
	command := result.Commands[0]
	if command.Status != "ok" || command.Truncated || command.ExitCode == nil || *command.ExitCode != 0 {
		return false
	}
	output := strings.TrimSpace(command.Stdout)
	lines := strings.Split(output, "\n")
	// Both supported configuration formats normally end with a standalone end.
	return len(lines) > 1 && strings.TrimSpace(lines[len(lines)-1]) == "end"
}

func encryptFile(path string, recipient age.Recipient, value payload) error {
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return errors.New("cannot create encrypted backup")
	}
	writer, err := age.Encrypt(file, recipient)
	if err == nil {
		err = json.NewEncoder(writer).Encode(value)
		closeErr := writer.Close()
		if err == nil {
			err = closeErr
		}
	}
	closeErr := file.Close()
	if err == nil {
		err = closeErr
	}
	if err != nil {
		_ = os.Remove(path) // Only the new file reserved above.
		return errors.New("cannot finish encrypted backup")
	}
	return nil
}

// Run writes only age ciphertext. The returned manifest contains no command output.
func Run(ctx context.Context, config collector.Config, knownHosts, directory string, recipient age.Recipient, collect func(context.Context, collector.Target, string) collector.TargetResult) Manifest {
	now := time.Now().UTC()
	manifest := Manifest{Version: 5, Kind: "backup", CollectedAt: now, Complete: true, Targets: []Entry{}}
	for index, target := range config.Targets {
		entry := Entry{Name: target.Name, Address: target.Address, Vendor: target.Vendor, Status: "cancelled"}
		if ctx.Err() == nil {
			result := collect(ctx, target, knownHosts)
			entry.Status = result.Status
			entry.Complete = completeOutput(result)
			if !entry.Complete && entry.Status == "ok" {
				entry.Status = "incomplete_output"
			}
			if len(result.Commands) > 0 && result.Commands[0].Stdout != "" {
				filename := fmt.Sprintf("backup-%s-%02d.age", now.Format("20060102T150405.000000000Z"), index+1)
				value := payload{Version: 5, Kind: "encrypted-backup", CollectedAt: now, Name: target.Name,
					Vendor: target.Vendor, Complete: entry.Complete, Commands: result.Commands}
				if err := encryptFile(filepath.Join(directory, filename), recipient, value); err != nil {
					entry.Complete = false
					entry.Status = "encryption_failed"
				} else {
					entry.EncryptedFile = filename
				}
			} else {
				entry.Complete = false
			}
		}
		if !entry.Complete {
			manifest.Complete = false
		}
		manifest.Targets = append(manifest.Targets, entry)
	}
	return manifest
}
