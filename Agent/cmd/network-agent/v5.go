package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"path/filepath"
	"time"

	"filippo.io/age"
	"network-studio-agent/internal/backup"
	"network-studio-agent/internal/collector"
	"network-studio-agent/internal/monitor"
)

func outputDirectory(path string) error {
	info, err := os.Stat(path)
	if path == "" || err != nil || !info.IsDir() {
		return errors.New("provide an existing output directory")
	}
	return nil
}

func writeReport(directory, prefix string, value any) error {
	name := prefix + "-" + time.Now().UTC().Format("20060102T150405.000000000Z") + ".json"
	file, err := os.OpenFile(filepath.Join(directory, name), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return errors.New("cannot create new report")
	}
	encoder := json.NewEncoder(file)
	encoder.SetIndent("", "  ")
	err = encoder.Encode(value)
	closeErr := file.Close()
	if err != nil || closeErr != nil {
		return errors.New("cannot finish report")
	}
	fmt.Println("Local report saved:", name)
	return nil
}

func runMonitor(args []string) error {
	flags := flag.NewFlagSet("monitor", flag.ContinueOnError)
	configPath := flags.String("config", "", "Explicit SNMPv3 target configuration")
	directory := flags.String("out-dir", "", "Existing local report directory")
	once := flags.Bool("once", false, "Collect once")
	url := flags.String("push-url", "", "Optional HTTPS /metrics endpoint")
	cert := flags.String("client-cert", "", "TLS client certificate PEM")
	key := flags.String("client-key", "", "TLS client key PEM")
	ca := flags.String("server-ca", "", "Optional additional server CA PEM")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *configPath == "" {
		return errors.New("provide -config and -out-dir")
	}
	if err := outputDirectory(*directory); err != nil {
		return err
	}
	file, err := os.Open(*configPath)
	if err != nil {
		return errors.New("cannot open monitor configuration")
	}
	config, err := monitor.LoadConfig(file)
	_ = file.Close()
	if err != nil {
		return err
	}
	var pusher *monitor.Pusher
	if *url != "" {
		pusher, err = monitor.NewPusher(monitor.PushConfig{URL: *url, Certificate: *cert, Key: *key, ServerCA: *ca})
		if err != nil {
			return err
		}
		defer pusher.Close()
	} else if *cert != "" || *key != "" || *ca != "" {
		return errors.New("TLS options require an explicit -push-url")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	ticker := time.NewTicker(monitor.IntervalSeconds * time.Second)
	defer ticker.Stop()
	var previous *monitor.Snapshot
	for {
		if ctx.Err() != nil {
			return nil
		}
		snapshot := monitor.Poll(ctx, config, previous, time.Now(), monitor.FetchSNMP)
		if ctx.Err() != nil {
			return nil
		}
		if err := writeReport(*directory, "monitor", snapshot); err != nil {
			return err
		}
		if pusher != nil {
			if err := pusher.Send(ctx, snapshot); err != nil {
				if *once {
					return err
				}
				fmt.Fprintln(os.Stderr, err)
			}
		}
		if *once {
			return nil
		}
		previous = &snapshot
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

func runBackup(args []string) error {
	flags := flag.NewFlagSet("backup", flag.ContinueOnError)
	configPath := flags.String("config", "", "Explicit SSH target configuration")
	knownHosts := flags.String("known-hosts", "", "Verified OpenSSH known_hosts")
	recipient := flags.String("recipient", "", "age X25519 public recipient")
	directory := flags.String("out-dir", "", "Existing local backup directory")
	confirm := flags.Bool("confirm-backup", false, "Authorize fixed configuration reads")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || !*confirm || *configPath == "" || *knownHosts == "" {
		return errors.New("provide -config, -known-hosts, -recipient, -out-dir and -confirm-backup")
	}
	if err := outputDirectory(*directory); err != nil {
		return err
	}
	publicKey, err := age.ParseX25519Recipient(*recipient)
	if err != nil {
		return errors.New("invalid age X25519 recipient")
	}
	file, err := os.Open(*configPath)
	if err != nil {
		return errors.New("cannot open backup configuration")
	}
	config, err := collector.LoadConfig(file)
	_ = file.Close()
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	manifest := backup.Run(ctx, config, *knownHosts, *directory, publicKey, collector.CollectBackup)
	if err := writeReport(*directory, "backup", manifest); err != nil {
		return err
	}
	if !manifest.Complete {
		return errors.New("backup incomplete; inspect local manifest")
	}
	return nil
}

func runCompareBackups(args []string) error {
	flags := flag.NewFlagSet("compare-backups", flag.ContinueOnError)
	oldPath := flags.String("old", "", "Old encrypted archive")
	newPath := flags.String("new", "", "New encrypted archive")
	identityPath := flags.String("identity", "", "Local age identity file")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 0 || *oldPath == "" || *newPath == "" || *identityPath == "" {
		return errors.New("provide -old, -new and -identity")
	}
	file, err := os.Open(*identityPath)
	if err != nil {
		return errors.New("cannot open age identity")
	}
	defer file.Close()
	identities, err := age.ParseIdentities(io.LimitReader(file, 64*1024))
	if err != nil {
		return errors.New("invalid age identity")
	}
	result, err := backup.Compare(*oldPath, *newPath, identities)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(result)
}
