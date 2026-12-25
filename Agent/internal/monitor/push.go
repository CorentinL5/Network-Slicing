package monitor

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"time"
)

type PushConfig struct{ URL, Certificate, Key, ServerCA string }
type Pusher struct {
	endpoint string
	client   *http.Client
}

func NewPusher(config PushConfig) (*Pusher, error) {
	u, err := url.Parse(config.URL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil ||
		u.Path != "/metrics" || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("push URL must be an HTTPS /metrics endpoint without credentials or query")
	}
	cert, err := tls.LoadX509KeyPair(config.Certificate, config.Key)
	if err != nil {
		return nil, errors.New("cannot load push client certificate and key")
	}
	tlsConfig := &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{cert}}
	if config.ServerCA != "" {
		file, err := os.Open(config.ServerCA)
		if err != nil {
			return nil, errors.New("cannot open server CA")
		}
		defer file.Close()
		pem, err := io.ReadAll(io.LimitReader(file, 1024*1024+1))
		if err != nil || len(pem) > 1024*1024 {
			return nil, errors.New("invalid server CA")
		}
		pool, err := x509.SystemCertPool()
		if err != nil {
			pool = x509.NewCertPool()
		}
		if !pool.AppendCertsFromPEM(pem) {
			return nil, errors.New("invalid server CA")
		}
		tlsConfig.RootCAs = pool
	}
	transport := &http.Transport{TLSClientConfig: tlsConfig}
	client := &http.Client{Transport: transport, Timeout: 10 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	return &Pusher{endpoint: u.String(), client: client}, nil
}

func (p *Pusher) Send(ctx context.Context, snapshot Snapshot) error {
	body, err := json.Marshal(Metrics(snapshot))
	if err != nil {
		return errors.New("cannot encode metrics")
	}
	if len(body) > 256*1024 {
		return errors.New("metrics exceed server sample limit; reduce targets per agent")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.endpoint, bytes.NewReader(body))
	if err != nil {
		return errors.New("cannot create metrics request")
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := p.client.Do(req)
	if err != nil {
		return errors.New("metrics push failed")
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return errors.New("metrics endpoint rejected request")
	}
	return nil
}
func (p *Pusher) Close() { p.client.CloseIdleConnections() }
