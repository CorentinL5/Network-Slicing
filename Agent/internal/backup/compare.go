package backup

import (
	"encoding/json"
	"errors"
	"io"
	"os"
	"strings"
	"time"

	"filippo.io/age"
	"network-studio-agent/internal/collector"
)

type Comparison struct {
	Name         string    `json:"name"`
	Vendor       string    `json:"vendor"`
	Before       time.Time `json:"before"`
	After        time.Time `json:"after"`
	Changed      bool      `json:"changed"`
	AddedLines   int       `json:"addedLines"`
	RemovedLines int       `json:"removedLines"`
}

func decryptBackup(path string, identities []age.Identity) (payload, error) {
	file, err := os.Open(path)
	if err != nil {
		return payload{}, errors.New("cannot open backup")
	}
	defer file.Close()
	reader, err := age.Decrypt(file, identities...)
	if err != nil {
		return payload{}, errors.New("cannot decrypt backup")
	}
	const limit = 32 * 1024 * 1024
	data, err := io.ReadAll(io.LimitReader(reader, limit+1))
	if err != nil || len(data) > limit {
		return payload{}, errors.New("invalid or oversized backup")
	}
	var result payload
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&result) != nil || decoder.Decode(&struct{}{}) != io.EOF || result.Version != 5 || result.Kind != "encrypted-backup" || !result.Complete || len(result.Commands) != 1 {
		return payload{}, errors.New("backup incomplete or invalid")
	}
	command := result.Commands[0]
	if !completeOutput(collector.TargetResult{Status: "ok", Commands: result.Commands}) {
		return payload{}, errors.New("backup output incomplete")
	}
	if !(result.Vendor == "cisco-ios" && command.Command == "show running-config" || result.Vendor == "fortios" && command.Command == "show full-configuration") {
		return payload{}, errors.New("unsupported configuration type")
	}
	return result, nil
}

// Compare counts line additions/removals without exporting confidential text.
// Line ordering changes are also detected. Both archives must authenticate.
func Compare(oldPath, newPath string, identities []age.Identity) (Comparison, error) {
	old, err := decryptBackup(oldPath, identities)
	if err != nil {
		return Comparison{}, err
	}
	current, err := decryptBackup(newPath, identities)
	if err != nil {
		return Comparison{}, err
	}
	if old.Name == "" || old.Name != current.Name || old.Vendor != current.Vendor {
		return Comparison{}, errors.New("backups describe different targets")
	}
	before := strings.ReplaceAll(old.Commands[0].Stdout, "\r\n", "\n")
	after := strings.ReplaceAll(current.Commands[0].Stdout, "\r\n", "\n")
	counts := map[string]int{}
	for _, line := range strings.Split(before, "\n") {
		counts[line]--
	}
	for _, line := range strings.Split(after, "\n") {
		counts[line]++
	}
	result := Comparison{Name: old.Name, Vendor: old.Vendor, Before: old.CollectedAt, After: current.CollectedAt, Changed: before != after}
	for _, count := range counts {
		if count > 0 {
			result.AddedLines += count
		} else {
			result.RemovedLines -= count
		}
	}
	return result, nil
}
