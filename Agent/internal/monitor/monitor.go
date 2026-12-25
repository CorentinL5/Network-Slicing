package monitor

import (
	"context"
	"math"
	"strconv"
	"sync"
	"time"
)

type Port struct {
	Index              int      `json:"index"`
	Status             string   `json:"status"`
	InOctets           string   `json:"inOctets,omitempty"`
	OutOctets          string   `json:"outOctets,omitempty"`
	InErrors           string   `json:"inErrors,omitempty"`
	OutErrors          string   `json:"outErrors,omitempty"`
	DiscontinuityTicks *uint32  `json:"discontinuityTicks,omitempty"`
	InBps              *float64 `json:"inBps,omitempty"`
	OutBps             *float64 `json:"outBps,omitempty"`
	SpeedBps           *float64 `json:"speedBps,omitempty"`
	CounterReset       bool     `json:"counterReset,omitempty"`
}
type TargetMetric struct {
	Name                string  `json:"name"`
	Address             string  `json:"address,omitempty"`
	Status              string  `json:"status"`
	ConsecutiveFailures int     `json:"consecutiveFailures"`
	Alert               bool    `json:"alert"`
	UptimeTicks         *uint32 `json:"uptimeTicks,omitempty"`
	Ports               []Port  `json:"ports"`
}
type Snapshot struct {
	Version         int            `json:"version"`
	Kind            string         `json:"kind"`
	CollectedAt     time.Time      `json:"collectedAt"`
	IntervalSeconds int            `json:"intervalSeconds"`
	Targets         []TargetMetric `json:"targets"`
}
type Fetch func(context.Context, Target) TargetMetric

func rate(current, previous string, elapsed float64) (*float64, bool) {
	if current == "" || previous == "" || elapsed <= 0 {
		return nil, false
	}
	c, e1 := strconv.ParseUint(current, 10, 64)
	p, e2 := strconv.ParseUint(previous, 10, 64)
	if e1 != nil || e2 != nil {
		return nil, false
	}
	if c < p {
		return nil, true
	}
	value := float64(c-p) * 8 / elapsed
	if math.IsInf(value, 0) || math.IsNaN(value) {
		return nil, false
	}
	return &value, false
}

// Poll limits concurrent requests to eight explicit targets.
func Poll(ctx context.Context, config Config, previous *Snapshot, now time.Time, fetch Fetch) Snapshot {
	result := Snapshot{Version: 5, Kind: "monitor", CollectedAt: now.UTC(), IntervalSeconds: IntervalSeconds,
		Targets: make([]TargetMetric, len(config.Targets))}
	previousTargets := map[string]TargetMetric{}
	if previous != nil {
		for _, target := range previous.Targets {
			previousTargets[target.Name] = target
		}
	}
	sem := make(chan struct{}, 8)
	var workers sync.WaitGroup
	for index, target := range config.Targets {
		workers.Add(1)
		go func(index int, target Target) {
			defer workers.Done()
			select {
			case sem <- struct{}{}:
				defer func() { <-sem }()
			case <-ctx.Done():
				result.Targets[index] = TargetMetric{Name: target.Name, Address: target.Address, Status: "down", Ports: []Port{}}
				return
			}
			metric := fetch(ctx, target)
			metric.Name, metric.Address = target.Name, target.Address
			if metric.Ports == nil {
				metric.Ports = []Port{}
			}
			old, exists := previousTargets[target.Name]
			if metric.Status != "up" {
				metric.ConsecutiveFailures = old.ConsecutiveFailures + 1
			}
			metric.Alert = metric.ConsecutiveFailures >= 3
			if exists && previous != nil && old.Status == "up" && metric.Status == "up" &&
				old.UptimeTicks != nil && metric.UptimeTicks != nil {
				restarted := *metric.UptimeTicks < *old.UptimeTicks
				oldPorts := map[int]Port{}
				for _, port := range old.Ports {
					oldPorts[port.Index] = port
				}
				elapsed := now.Sub(previous.CollectedAt).Seconds()
				for i := range metric.Ports {
					port := &metric.Ports[i]
					prior, ok := oldPorts[port.Index]
					if !ok {
						continue
					}
					if restarted || (port.DiscontinuityTicks != nil && prior.DiscontinuityTicks != nil && *port.DiscontinuityTicks != *prior.DiscontinuityTicks) {
						port.CounterReset = true
						continue
					}
					var inReset, outReset bool
					port.InBps, inReset = rate(port.InOctets, prior.InOctets, elapsed)
					port.OutBps, outReset = rate(port.OutOctets, prior.OutOctets, elapsed)
					port.CounterReset = inReset || outReset
					if port.CounterReset {
						port.InBps, port.OutBps = nil, nil
					}
				}
			}
			result.Targets[index] = metric
		}(index, target)
	}
	workers.Wait()
	return result
}

// Metrics removes addresses before an outbound push.
func Metrics(snapshot Snapshot) Snapshot {
	snapshot.Kind = "monitor-metrics"
	snapshot.Targets = append([]TargetMetric(nil), snapshot.Targets...)
	for i := range snapshot.Targets {
		snapshot.Targets[i].Address = ""
	}
	return snapshot
}
