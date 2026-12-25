package monitor

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestConfigStrict(t *testing.T) {
	valid := `{"version":5,"targets":[{"name":"sw1","address":"192.0.2.1:161","username":"reader","authEnv":"SNMP_AUTH","privEnv":"SNMP_PRIV","interfaces":[1,2]}]}`
	if _, err := LoadConfig(strings.NewReader(valid)); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []string{
		strings.Replace(valid, `"version":5`, `"version":4`, 1),
		strings.Replace(valid, `"username":"reader"`, `"username":"reader","password":"secret"`, 1),
		strings.Replace(valid, "192.0.2.1:161", "example.org:161", 1),
		strings.Replace(valid, "[1,2]", "[1,1]", 1),
		strings.Replace(valid, "SNMP_PRIV", "SNMP_AUTH", 1),
		valid + "{}", strings.Repeat(" ", 128*1024+1),
	} {
		if _, err := LoadConfig(strings.NewReader(invalid)); err == nil {
			t.Fatal("accepted invalid configuration")
		}
	}
}

func TestPollRatesResetAndAlerts(t *testing.T) {
	config := Config{Version: 5, Targets: []Target{{Name: "sw1", Address: "192.0.2.1:161"}}}
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	ticks := uint32(100)
	counter := "1000"
	status := "up"
	fetch := func(context.Context, Target) TargetMetric {
		t := ticks
		return TargetMetric{Status: status, UptimeTicks: &t, Ports: []Port{{Index: 1, Status: "up", InOctets: counter, OutOctets: counter}}}
	}
	first := Poll(context.Background(), config, nil, now, fetch)
	if first.Targets[0].Ports[0].InBps != nil {
		t.Fatal("first sample has rate")
	}
	ticks, counter = 200, "1600"
	second := Poll(context.Background(), config, &first, now.Add(time.Minute), fetch)
	if rate := second.Targets[0].Ports[0].InBps; rate == nil || *rate != 80 {
		t.Fatalf("rate %v", rate)
	}
	ticks, counter = 1, "10"
	third := Poll(context.Background(), config, &second, now.Add(2*time.Minute), fetch)
	if !third.Targets[0].Ports[0].CounterReset || third.Targets[0].Ports[0].InBps != nil {
		t.Fatal("restart not detected")
	}
	status = "down"
	for i := 1; i <= 3; i++ {
		next := Poll(context.Background(), config, &third, now.Add(time.Duration(i+2)*time.Minute), fetch)
		if next.Targets[0].ConsecutiveFailures != i || next.Targets[0].Alert != (i == 3) {
			t.Fatal("incorrect failure count")
		}
		third = next
	}
	status = "up"
	recovered := Poll(context.Background(), config, &third, now.Add(6*time.Minute), fetch)
	if recovered.Targets[0].Alert || recovered.Targets[0].ConsecutiveFailures != 0 {
		t.Fatal("recovery did not reset alert")
	}
	data, _ := json.Marshal(Metrics(recovered))
	if strings.Contains(string(data), "192.0.2.1") || strings.Contains(string(data), `"address"`) {
		t.Fatal("metrics contain address")
	}
	if recovered.Targets[0].Address == "" {
		t.Fatal("metrics modified local report")
	}
}

func TestReadOnlyOIDAndPushURL(t *testing.T) {
	for _, oid := range []string{uptimeOID, ifIn + "1", ifOut + "2147483647", ifStatus + "2", ifSpeed + "3"} {
		if !validOIDName(oid) {
			t.Fatalf("rejected %s", oid)
		}
	}
	for _, oid := range []string{".1.3.6.1.2.1.1.5.0", ifIn + "0", ifIn + "01", ifIn + "1.2"} {
		if validOIDName(oid) {
			t.Fatalf("accepted %s", oid)
		}
	}
	for _, url := range []string{"http://example.org/metrics", "https://user@example.org/metrics", "https://example.org/metrics?token=x", "https://example.org/other"} {
		if _, err := NewPusher(PushConfig{URL: url}); err == nil {
			t.Fatalf("accepted %s", url)
		}
	}
}
