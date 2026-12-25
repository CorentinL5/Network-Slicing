package monitor

import (
	"context"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"github.com/gosnmp/gosnmp"
)

const uptimeOID = ".1.3.6.1.2.1.1.3.0"
const ifStatus = ".1.3.6.1.2.1.2.2.1.8."
const ifIn = ".1.3.6.1.2.1.31.1.1.1.6."
const ifOut = ".1.3.6.1.2.1.31.1.1.1.10."
const ifSpeed = ".1.3.6.1.2.1.31.1.1.1.15."
const ifInErrors = ".1.3.6.1.2.1.2.2.1.14."
const ifOutErrors = ".1.3.6.1.2.1.2.2.1.20."
const ifDiscontinuity = ".1.3.6.1.2.1.31.1.1.1.19."

func unsigned(value any) (uint64, bool) {
	switch n := value.(type) {
	case uint64:
		return n, true
	case uint32:
		return uint64(n), true
	case uint:
		return uint64(n), true
	case int:
		if n >= 0 {
			return uint64(n), true
		}
	case int64:
		if n >= 0 {
			return uint64(n), true
		}
	}
	return 0, false
}

func get(client *gosnmp.GoSNMP, oids []string) map[string]uint64 {
	packet, err := client.Get(oids)
	if err != nil || packet == nil || packet.Error != gosnmp.NoError {
		return nil
	}
	values := make(map[string]uint64, len(packet.Variables))
	for _, pdu := range packet.Variables {
		switch pdu.Type {
		case gosnmp.Integer, gosnmp.Counter32, gosnmp.Counter64, gosnmp.Gauge32, gosnmp.TimeTicks:
			if value, ok := unsigned(pdu.Value); ok {
				values[pdu.Name] = value
			}
		}
	}
	return values
}

// FetchSNMP sends only fixed GET requests to the configured IP. It never uses
// SET, GETNEXT, BULK or a walk. Authentication always uses SHA-256 and AES-128.
func FetchSNMP(ctx context.Context, target Target) TargetMetric {
	result := TargetMetric{Status: "down", Ports: []Port{}}
	auth, priv, ok := secrets(target)
	if !ok {
		return result
	}
	host, port, err := net.SplitHostPort(target.Address)
	if err != nil || net.ParseIP(host) == nil {
		return result
	}
	p, err := strconv.ParseUint(port, 10, 16)
	if err != nil || p == 0 {
		return result
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	client := &gosnmp.GoSNMP{
		Target: host, Port: uint16(p), Version: gosnmp.Version3, Context: ctx,
		Timeout: 2 * time.Second, Retries: 0, MaxOids: 24,
		MsgFlags: gosnmp.AuthPriv, SecurityModel: gosnmp.UserSecurityModel,
		SecurityParameters: &gosnmp.UsmSecurityParameters{
			UserName: target.Username, AuthenticationProtocol: gosnmp.SHA256,
			PrivacyProtocol: gosnmp.AES, AuthenticationPassphrase: auth, PrivacyPassphrase: priv,
		},
	}
	if err := client.Connect(); err != nil {
		return result
	}
	defer client.Close()
	values := get(client, []string{uptimeOID})
	uptime, ok := values[uptimeOID]
	if !ok || uptime > 4294967295 {
		return result
	}
	ticks := uint32(uptime)
	result.UptimeTicks = &ticks
	result.Status = "up"
	for start := 0; start < len(target.Interfaces); start += 3 {
		end := start + 3
		if end > len(target.Interfaces) {
			end = len(target.Interfaces)
		}
		oids := make([]string, 0, (end-start)*7)
		for _, index := range target.Interfaces[start:end] {
			suffix := strconv.Itoa(index)
			for _, prefix := range []string{ifStatus, ifIn, ifOut, ifSpeed, ifInErrors, ifOutErrors, ifDiscontinuity} {
				oids = append(oids, prefix+suffix)
			}
		}
		values := get(client, oids)
		for _, index := range target.Interfaces[start:end] {
			suffix := strconv.Itoa(index)
			port := Port{Index: index, Status: "unknown"}
			switch values[ifStatus+suffix] {
			case 1:
				port.Status = "up"
			case 2:
				port.Status = "down"
			}
			in, hasIn := values[ifIn+suffix]
			out, hasOut := values[ifOut+suffix]
			if hasIn {
				port.InOctets = strconv.FormatUint(in, 10)
			}
			if hasOut {
				port.OutOctets = strconv.FormatUint(out, 10)
			}
			if n, ok := values[ifInErrors+suffix]; ok {
				port.InErrors = strconv.FormatUint(n, 10)
			}
			if n, ok := values[ifOutErrors+suffix]; ok {
				port.OutErrors = strconv.FormatUint(n, 10)
			}
			if n, ok := values[ifDiscontinuity+suffix]; ok && n <= 4294967295 {
				ticks := uint32(n)
				port.DiscontinuityTicks = &ticks
			}
			if speed, ok := values[ifSpeed+suffix]; ok && speed > 0 {
				bps := float64(speed) * 1000000
				port.SpeedBps = &bps
			}
			if port.Status == "unknown" || !hasIn || !hasOut {
				result.Status = "partial"
			}
			result.Ports = append(result.Ports, port)
		}
	}
	return result
}

// ValidateOIDName is used by tests to ensure all requests stay within the
// fixed read-only OID set.
func validOIDName(oid string) bool {
	if oid == uptimeOID {
		return true
	}
	for _, prefix := range []string{ifStatus, ifIn, ifOut, ifSpeed, ifInErrors, ifOutErrors, ifDiscontinuity} {
		if strings.HasPrefix(oid, prefix) {
			index, err := strconv.Atoi(strings.TrimPrefix(oid, prefix))
			return err == nil && index > 0 && index <= 2147483647 && fmt.Sprint(index) == strings.TrimPrefix(oid, prefix)
		}
	}
	return false
}
