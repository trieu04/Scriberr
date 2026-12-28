package importer

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestClassify(t *testing.T) {
	cases := []struct {
		in      string
		kind    Kind
		driveID string
		wantErr bool
	}{
		{"https://www.youtube.com/watch?v=abc", KindYouTube, "", false},
		{"https://youtu.be/abc", KindYouTube, "", false},
		{"https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing", KindGoogleDrive, "1AbCdEfGhIjKlMnOp", false},
		{"https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp", KindGoogleDrive, "1AbCdEfGhIjKlMnOp", false},
		{"https://drive.google.com/uc?id=1AbCdEfGhIjKlMnOp&export=download", KindGoogleDrive, "1AbCdEfGhIjKlMnOp", false},
		{"https://drive.google.com/drive/folders/", "", "", true},
		{"https://example.com/meeting.mp4", KindDirect, "", false},
		{"ftp://example.com/a.mp3", "", "", true},
		{"file:///etc/passwd", "", "", true},
		{"  ", "", "", true},
	}
	for _, c := range cases {
		src, err := Classify(c.in)
		if c.wantErr {
			if err == nil {
				t.Errorf("Classify(%q): expected error", c.in)
			}
			continue
		}
		if err != nil {
			t.Errorf("Classify(%q): unexpected error %v", c.in, err)
			continue
		}
		if src.Kind != c.kind || src.DriveID != c.driveID {
			t.Errorf("Classify(%q) = %s/%s, want %s/%s", c.in, src.Kind, src.DriveID, c.kind, c.driveID)
		}
	}
}

func TestIsPublicIP(t *testing.T) {
	private := []string{"127.0.0.1", "10.1.2.3", "192.168.1.1", "172.16.0.5", "169.254.169.254", "::1", "fe80::1", "0.0.0.0", "100.64.1.1", "fc00::1"}
	for _, s := range private {
		if IsPublicIP(net.ParseIP(s)) {
			t.Errorf("%s should not be public", s)
		}
	}
	public := []string{"8.8.8.8", "142.250.190.78", "2606:4700:4700::1111"}
	for _, s := range public {
		if !IsPublicIP(net.ParseIP(s)) {
			t.Errorf("%s should be public", s)
		}
	}
}

func TestDownloadBlocksLocalAddress(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("data"))
	}))
	defer srv.Close()

	src, err := Classify(srv.URL + "/a.mp3")
	if err != nil {
		t.Fatal(err)
	}
	_, err = Download(context.Background(), Client(false), src, t.TempDir(), "job", 0)
	if !errors.Is(err, ErrBlockedAddress) {
		t.Fatalf("expected ErrBlockedAddress, got %v", err)
	}
}

func TestDownloadDirect(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/page":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte("<html></html>"))
		case "/big.mp3":
			w.Header().Set("Content-Type", "audio/mpeg")
			_, _ = w.Write(make([]byte, 2048))
		default:
			w.Header().Set("Content-Type", "video/mp4")
			w.Header().Set("Content-Disposition", `attachment; filename="Weekly sync.mp4"`)
			_, _ = w.Write([]byte("fake video bytes"))
		}
	}))
	defer srv.Close()
	dir := t.TempDir()

	src, _ := Classify(srv.URL + "/download")
	res, err := Download(context.Background(), Client(true), src, dir, "job1", 0)
	if err != nil {
		t.Fatalf("download: %v", err)
	}
	if res.FileName != "Weekly sync.mp4" || filepath.Ext(res.Path) != ".mp4" || res.IsAudio() {
		t.Errorf("unexpected result %+v", res)
	}
	if TitleFromName(res.FileName) != "Weekly sync" {
		t.Errorf("title = %q", TitleFromName(res.FileName))
	}
	if _, err := os.Stat(res.Path); err != nil {
		t.Errorf("file missing: %v", err)
	}

	src, _ = Classify(srv.URL + "/page")
	if _, err := Download(context.Background(), Client(true), src, dir, "job2", 0); !errors.Is(err, ErrNotMedia) {
		t.Errorf("expected ErrNotMedia, got %v", err)
	}

	src, _ = Classify(srv.URL + "/big.mp3")
	if _, err := Download(context.Background(), Client(true), src, dir, "job3", 1024); !errors.Is(err, ErrTooLarge) {
		t.Errorf("expected ErrTooLarge, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "job3.mp3.part")); !os.IsNotExist(err) {
		t.Errorf("partial file should be removed")
	}
}
