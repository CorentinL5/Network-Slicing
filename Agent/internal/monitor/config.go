package monitor

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"regexp"
	"strconv"
	"strings"
)

const IntervalSeconds = 60
const maxTargets = 32
const maxInterfaces = 64

type Config struct {
	Version int      `json:"version"`
	Targets []Target `json:"targets"`
}
type Target struct {
	Name       string `json:"name"`
	Address    string `json:"address"`
	Username   string `json:"username"`
	AuthEnv    string `json:"authEnv"`
	PrivEnv    string `json:"privEnv"`
	Interfaces []int  `json:"interfaces"`
}

var aliasPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$`)
var envPattern = regexp.MustCompile(`^[A-Z_][A-Z0-9_]{0,127}$`)

func LoadConfig(reader io.Reader) (Config, error) {
	var config Config
	data, err := io.ReadAll(io.LimitReader(reader, 128*1024+1))
	if err != nil || len(data) > 128*1024 {
		return config, errors.New("invalid monitor configuration size")
	}
	decoder := json.NewDecoder(strings.NewReader(string(data)))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&config) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		return Config{}, errors.New("invalid monitor configuration")
	}
	if config.Version != 5 || len(config.Targets) < 1 || len(config.Targets) > maxTargets {
		return Config{}, errors.New("monitor configuration must contain version 5 and 1 to 32 targets")
	}
	names, addresses := map[string]bool{}, map[string]bool{}
	for _, target := range config.Targets {
		if !aliasPattern.MatchString(target.Name) || !aliasPattern.MatchString(target.Username) ||
			!envPattern.MatchString(target.AuthEnv) || !envPattern.MatchString(target.PrivEnv) ||
			target.AuthEnv == target.PrivEnv {
			return Config{}, errors.New("invalid target alias, username or environment reference")
		}
		host, port, err := net.SplitHostPort(target.Address)
		p, portErr := strconv.Atoi(port)
		if err != nil || net.ParseIP(host) == nil || portErr != nil || p < 1 || p > 65535 || strconv.Itoa(p) != port {
			return Config{}, errors.New("SNMP target must be an explicit IP:port")
		}
		if names[target.Name] || addresses[target.Address] {
			return Config{}, errors.New("duplicate monitor target")
		}
		names[target.Name], addresses[target.Address] = true, true
		if len(target.Interfaces) < 1 || len(target.Interfaces) > maxInterfaces {
			return Config{}, errors.New("configure 1 to 64 interface indices per target")
		}
		seen := map[int]bool{}
		for _, index := range target.Interfaces {
			if index < 1 || index > 2147483647 || seen[index] {
				return Config{}, errors.New("invalid or duplicate interface index")
			}
			seen[index] = true
		}
	}
	return config, nil
}
func secrets(target Target) (string, string, bool) {
	auth, priv := os.Getenv(target.AuthEnv), os.Getenv(target.PrivEnv)
	return auth, priv, len(auth) >= 8 && len(auth) <= 128 && len(priv) >= 8 && len(priv) <= 128
}
