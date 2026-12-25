package collector

import (
	"strings"
	"testing"
)

func TestConfigRejectsCommandsAndAmbiguousAuthentication(t *testing.T) {
	valid := `{"targets":[{"name":"lab","address":"192.0.2.1:22","vendor":"cisco-ios","username":"reader","useAgent":true}]}`
	if _, err := LoadConfig(strings.NewReader(valid)); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{
		strings.Replace(valid, `"useAgent":true`, `"useAgent":true,"command":"anything"`, 1),
		strings.Replace(valid, `"useAgent":true`, `"useAgent":true,"privateKeyPath":"key"`, 1),
		strings.Replace(valid, `"useAgent":true`, `"useAgent":false`, 1),
		strings.Replace(valid, "cisco-ios", "unknown", 1),
		strings.Replace(valid, "192.0.2.1:22", "*.example:22", 1),
		valid + "{}",
		strings.Repeat(" ", maxConfigBytes+1),
	} {
		if _, err := LoadConfig(strings.NewReader(invalid)); err == nil {
			t.Errorf("accepted invalid configuration")
		}
	}
}

func TestCommandPolicy(t *testing.T) {
	want := map[string][]string{
		"cisco-ios": {"show version", "show ip interface brief", "show vlan brief", "show lldp neighbors detail", "show cdp neighbors detail"},
		"fortios":   {"get system status", "get system interface physical", "get router info routing-table all"},
	}
	for vendor, expected := range want {
		actual := commands(vendor)
		if strings.Join(actual, "|") != strings.Join(expected, "|") {
			t.Errorf("%s: unexpected command policy: %v", vendor, actual)
		}
	}
	if len(commands("unknown")) != 0 {
		t.Fatal("unknown vendor has commands")
	}
}
