package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"os/signal"

	"network-studio-agent/internal/collector"
)

func main() {
	if len(os.Args) > 1 && (os.Args[1] == "monitor" || os.Args[1] == "backup" || os.Args[1] == "compare-backups") {
		var err error
		if os.Args[1] == "monitor" {
			err = runMonitor(os.Args[2:])
		} else if os.Args[1] == "backup" {
			err = runBackup(os.Args[2:])
		} else {
			err = runCompareBackups(os.Args[2:])
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	configPath := flag.String("config", "", "Path to explicit target configuration JSON")
	knownHosts := flag.String("known-hosts", "", "Path to verified OpenSSH known_hosts")
	output := flag.String("out", "", "New local report file path")
	flag.Parse()
	if *configPath == "" || *knownHosts == "" || *output == "" || flag.NArg() != 0 {
		flag.Usage()
		os.Exit(2)
	}
	if err := run(*configPath, *knownHosts, *output); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(configPath, knownHosts, output string) error {
	file, err := os.Open(configPath)
	if err != nil {
		return fmt.Errorf("cannot open configuration")
	}
	config, err := collector.LoadConfig(file)
	_ = file.Close()
	if err != nil {
		return err
	}
	// Reserve a new file before connecting. Never overwrite an existing report.
	reportFile, err := os.OpenFile(output, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return fmt.Errorf("cannot create new report file")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	report := collector.CollectAll(ctx, config, knownHosts)
	encoder := json.NewEncoder(reportFile)
	encoder.SetIndent("", "  ")
	writeErr := encoder.Encode(report)
	closeErr := reportFile.Close()
	if writeErr != nil || closeErr != nil {
		return fmt.Errorf("cannot finish writing report")
	}
	if ctx.Err() != nil {
		return fmt.Errorf("collection interrupted; partial report saved")
	}
	for _, target := range report.Targets {
		if target.Status != "ok" {
			return fmt.Errorf("collection completed with errors; inspect the local report")
		}
	}
	fmt.Println("Local report saved.")
	return nil
}
