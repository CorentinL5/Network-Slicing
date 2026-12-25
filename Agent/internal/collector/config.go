package collector

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"regexp"
	"strconv"
	"strings"
)

const MaxTargets = 32
const maxConfigBytes = 128 * 1024

type Config struct {
	Targets []Target `json:"targets"`
}

type Target struct {
	Name           string `json:"name"`
	Address        string `json:"address"`
	Vendor         string `json:"vendor"`
	Username       string `json:"username"`
	PrivateKeyPath string `json:"privateKeyPath,omitempty"`
	UseAgent       bool   `json:"useAgent,omitempty"`
}

var labelPattern = regexp.MustCompile(`^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$`)
var namePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`)
var userPattern = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$`)

func LoadConfig(reader io.Reader) (Config, error) {
	var config Config
	data, err := io.ReadAll(io.LimitReader(reader, maxConfigBytes+1))
	if err != nil || len(data) > maxConfigBytes {
		return config, errors.New("configuration exceeds size limit or cannot be read")
	}
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&config); err != nil {
		return Config{}, fmt.Errorf("invalid configuration: %w", err)
	}
	if err := decoder.Decode(&struct{}{}); err != io.EOF {
		return Config{}, errors.New("configuration must contain one JSON object")
	}
	if len(config.Targets) < 1 || len(config.Targets) > MaxTargets {
		return Config{}, fmt.Errorf("configure between 1 and %d explicit targets", MaxTargets)
	}
	names, addresses := make(map[string]bool), make(map[string]bool)
	for _, target := range config.Targets {
		if err := ValidateTarget(target); err != nil {
			return Config{}, err
		}
		address := strings.ToLower(target.Address)
		if names[target.Name] || addresses[address] {
			return Config{}, errors.New("duplicate target name or address")
		}
		names[target.Name], addresses[address] = true, true
	}
	return config, nil
}

func ValidateTarget(target Target) error {
	if !namePattern.MatchString(target.Name) || !userPattern.MatchString(target.Username) {
		return errors.New("invalid target name or SSH username")
	}
	if target.Vendor != "cisco-ios" && target.Vendor != "fortios" {
		return errors.New("unsupported vendor")
	}
	host, port, err := net.SplitHostPort(target.Address)
	if err != nil || host == "" {
		return errors.New("target address must be an explicit host:port")
	}
	p, err := strconv.Atoi(port)
	if err != nil || p < 1 || p > 65535 || strconv.Itoa(p) != port {
		return errors.New("invalid SSH port")
	}
	if net.ParseIP(host) == nil {
		if len(host) > 253 {
			return errors.New("invalid SSH host")
		}
		for _, label := range strings.Split(host, ".") {
			if !labelPattern.MatchString(label) {
				return errors.New("invalid SSH host")
			}
		}
	}
	if (target.PrivateKeyPath == "") == !target.UseAgent {
		return errors.New("configure exactly one of privateKeyPath or useAgent")
	}
	if len(target.PrivateKeyPath) > 4096 || strings.ContainsAny(target.PrivateKeyPath, "\x00\r\n") {
		return errors.New("invalid private key path")
	}
	return nil
}

// commands is the sole source of SSH exec requests. Configuration cannot add commands.
func commands(vendor string) []string {
	switch vendor {
	case "cisco-ios":
		return []string{"show version", "show ip interface brief", "show vlan brief", "show lldp neighbors detail", "show cdp neighbors detail"}
	case "fortios":
		return []string{"get system status", "get system interface physical", "get router info routing-table all"}
	default:
		return nil
	}
}
