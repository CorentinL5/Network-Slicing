package monitor

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"math/big"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestMutualTLSPushAndNoRedirect(t *testing.T) {
	pub, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	template := &x509.Certificate{SerialNumber: big.NewInt(1), NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth}}
	der, err := x509.CreateCertificate(rand.Reader, template, template, pub, private)
	if err != nil {
		t.Fatal(err)
	}
	certPEM := pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
	keyDER, err := x509.MarshalPKCS8PrivateKey(private)
	if err != nil {
		t.Fatal(err)
	}
	keyPEM := pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER})
	clients := x509.NewCertPool()
	clients.AppendCertsFromPEM(certPEM)
	var redirect atomic.Bool
	var requests atomic.Int32
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		if r.TLS == nil || len(r.TLS.VerifiedChains) == 0 {
			t.Error("missing verified client")
		}
		buf := make([]byte, 8192)
		n, _ := r.Body.Read(buf)
		if strings.Contains(string(buf[:n]), "192.0.2.1") || strings.Contains(string(buf[:n]), `"address"`) {
			t.Error("address leaked")
		}
		if redirect.Load() {
			http.Redirect(w, r, "/other", http.StatusTemporaryRedirect)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	server.TLS = &tls.Config{ClientAuth: tls.RequireAndVerifyClientCert, ClientCAs: clients, MinVersion: tls.VersionTLS12}
	server.StartTLS()
	defer server.Close()
	dir := t.TempDir()
	write := func(name string, data []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	cert := write("client.pem", certPEM)
	key := write("key.pem", keyPEM)
	ca := write("server.pem", pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}))
	pusher, err := NewPusher(PushConfig{URL: server.URL + "/metrics", Certificate: cert, Key: key, ServerCA: ca})
	if err != nil {
		t.Fatal(err)
	}
	defer pusher.Close()
	snapshot := Snapshot{Version: 5, Kind: "monitor", CollectedAt: time.Now(), IntervalSeconds: 60, Targets: []TargetMetric{{Name: "sw1", Address: "192.0.2.1:161", Status: "up", Ports: []Port{}}}}
	if err := pusher.Send(context.Background(), snapshot); err != nil {
		t.Fatal(err)
	}
	redirect.Store(true)
	if err := pusher.Send(context.Background(), snapshot); err == nil {
		t.Fatal("accepted redirect")
	}
	if requests.Load() != 2 {
		t.Fatalf("unexpected request count %d", requests.Load())
	}
}
