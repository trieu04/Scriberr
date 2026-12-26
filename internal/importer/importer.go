// Package importer downloads media from a link (Google Drive, a direct file
// URL) so it can be transcribed. YouTube and other sites supported by yt-dlp
// are classified here but downloaded by the caller with yt-dlp.
package importer

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"
)

// Kind is the type of source a link points to.
type Kind string

const (
	KindYouTube     Kind = "youtube"
	KindGoogleDrive Kind = "google_drive"
	KindDirect      Kind = "direct"
)

// DefaultMaxBytes caps a single download (4 GiB), enough for a long meeting video.
const DefaultMaxBytes int64 = 4 << 30

var (
	// ErrUnsupportedURL is returned for anything that is not an http(s) URL.
	ErrUnsupportedURL = errors.New("only http and https links are supported")
	// ErrBlockedAddress is returned when a link resolves to a private or local address.
	ErrBlockedAddress = errors.New("links to local or private network addresses are not allowed")
	// ErrTooLarge is returned when the download exceeds the size limit.
	ErrTooLarge = errors.New("file is larger than the import size limit")
	// ErrNotMedia is returned when the server answers with a web page instead of a file.
	ErrNotMedia = errors.New("the link returned a web page, not a media file")
)

// Source describes a classified link.
type Source struct {
	Kind    Kind
	URL     *url.URL
	DriveID string // set for KindGoogleDrive
}

var driveIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{10,}$`)

// Classify parses a user-supplied link and works out where it points.
func Classify(raw string) (*Source, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, ErrUnsupportedURL
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, ErrUnsupportedURL
	}

	host := strings.ToLower(u.Hostname())
	switch {
	case host == "youtu.be" || host == "youtube.com" || strings.HasSuffix(host, ".youtube.com"):
		return &Source{Kind: KindYouTube, URL: u}, nil
	case host == "drive.google.com" || host == "docs.google.com" || host == "drive.usercontent.google.com":
		id := DriveFileID(u)
		if id == "" {
			return nil, fmt.Errorf("could not find a file ID in this Google Drive link; share a single file, not a folder")
		}
		return &Source{Kind: KindGoogleDrive, URL: u, DriveID: id}, nil
	default:
		return &Source{Kind: KindDirect, URL: u}, nil
	}
}

// DriveFileID extracts the file ID from the common Google Drive link shapes:
//
//	https://drive.google.com/file/d/<id>/view?usp=sharing
//	https://drive.google.com/open?id=<id>
//	https://drive.google.com/uc?id=<id>&export=download
//	https://drive.usercontent.google.com/download?id=<id>
func DriveFileID(u *url.URL) string {
	parts := strings.Split(strings.Trim(u.Path, "/"), "/")
	for i := 0; i+1 < len(parts); i++ {
		if parts[i] == "d" && driveIDPattern.MatchString(parts[i+1]) {
			return parts[i+1]
		}
	}
	if id := u.Query().Get("id"); driveIDPattern.MatchString(id) {
		return id
	}
	return ""
}

// DriveDownloadURL is the direct-download address for a public Drive file.
// confirm=t skips the "can't scan for viruses" page shown for large files.
func DriveDownloadURL(id string) string {
	q := url.Values{}
	q.Set("id", id)
	q.Set("export", "download")
	q.Set("confirm", "t")
	return "https://drive.usercontent.google.com/download?" + q.Encode()
}

// IsPublicIP reports whether ip is a globally routable unicast address.
func IsPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsUnspecified() || ip.IsMulticast() ||
		ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsInterfaceLocalMulticast() {
		return false
	}
	// Carrier-grade NAT 100.64.0.0/10
	if v4 := ip.To4(); v4 != nil && v4[0] == 100 && v4[1]&0xc0 == 64 {
		return false
	}
	return true
}

// Client returns an HTTP client that refuses to connect to non-public
// addresses, including after redirects and DNS changes, because the check
// runs on the address actually dialed.
func Client(allowPrivate bool) *http.Client {
	dialer := &net.Dialer{
		Timeout:   30 * time.Second,
		KeepAlive: 30 * time.Second,
		Control: func(network, address string, _ syscall.RawConn) error {
			if allowPrivate {
				return nil
			}
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return err
			}
			if !IsPublicIP(net.ParseIP(host)) {
				return ErrBlockedAddress
			}
			return nil
		},
	}
	transport := &http.Transport{
		// No proxy: the address check must run on the real destination.
		Proxy:                 nil,
		DialContext:           dialer.DialContext,
		TLSHandshakeTimeout:   30 * time.Second,
		ResponseHeaderTimeout: 2 * time.Minute,
		MaxIdleConns:          4,
	}
	return &http.Client{
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("too many redirects")
			}
			if req.URL.Scheme != "http" && req.URL.Scheme != "https" {
				return ErrUnsupportedURL
			}
			return nil
		},
	}
}

// Result describes a finished download.
type Result struct {
	Path        string // file on disk
	FileName    string // name suggested by the server or the URL
	ContentType string
	Size        int64
}

// Download fetches src into destDir as <id><ext>, enforcing maxBytes.
func Download(ctx context.Context, client *http.Client, src *Source, destDir, id string, maxBytes int64) (*Result, error) {
	if maxBytes <= 0 {
		maxBytes = DefaultMaxBytes
	}
	target := src.URL.String()
	if src.Kind == KindGoogleDrive {
		target = DriveDownloadURL(src.DriveID)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Scriberr-Importer/1.0")

	resp, err := client.Do(req)
	if err != nil {
		if errors.Is(err, ErrBlockedAddress) {
			return nil, ErrBlockedAddress
		}
		return nil, fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		if src.Kind == KindGoogleDrive && (resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusForbidden) {
			return nil, fmt.Errorf("google Drive refused the download (%s); set sharing to \"Anyone with the link\"", resp.Status)
		}
		return nil, fmt.Errorf("download failed: %s", resp.Status)
	}
	if resp.ContentLength > maxBytes {
		return nil, ErrTooLarge
	}

	contentType := resp.Header.Get("Content-Type")
	mediaType, _, _ := mime.ParseMediaType(contentType)
	if strings.HasPrefix(mediaType, "text/html") {
		if src.Kind == KindGoogleDrive {
			return nil, errors.New("google Drive returned a web page instead of the file; set sharing to \"Anyone with the link\"")
		}
		return nil, ErrNotMedia
	}

	name := fileNameFrom(resp, src.URL)
	ext := strings.ToLower(filepath.Ext(name))
	if ext == "" || len(ext) > 6 {
		ext = extFromMediaType(mediaType)
	}

	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return nil, err
	}
	finalPath := filepath.Join(destDir, id+ext)
	tmp := finalPath + ".part"
	out, err := os.Create(tmp)
	if err != nil {
		return nil, err
	}

	n, copyErr := io.Copy(out, io.LimitReader(resp.Body, maxBytes+1))
	closeErr := out.Close()
	if copyErr == nil {
		copyErr = closeErr
	}
	if copyErr != nil {
		_ = os.Remove(tmp)
		return nil, fmt.Errorf("download interrupted: %w", copyErr)
	}
	if n > maxBytes {
		_ = os.Remove(tmp)
		return nil, ErrTooLarge
	}
	if n == 0 {
		_ = os.Remove(tmp)
		return nil, errors.New("the link returned an empty file")
	}
	if err := os.Rename(tmp, finalPath); err != nil {
		_ = os.Remove(tmp)
		return nil, err
	}

	return &Result{Path: finalPath, FileName: name, ContentType: mediaType, Size: n}, nil
}

func fileNameFrom(resp *http.Response, u *url.URL) string {
	if cd := resp.Header.Get("Content-Disposition"); cd != "" {
		if _, params, err := mime.ParseMediaType(cd); err == nil {
			if fn := params["filename"]; fn != "" {
				return filepath.Base(fn)
			}
		}
	}
	base := path.Base(resp.Request.URL.Path)
	if base == "/" || base == "." || base == "download" || base == "uc" {
		base = path.Base(u.Path)
	}
	if base == "/" || base == "." {
		return ""
	}
	if unescaped, err := url.PathUnescape(base); err == nil {
		return unescaped
	}
	return base
}

func extFromMediaType(mediaType string) string {
	switch mediaType {
	case "audio/mpeg":
		return ".mp3"
	case "audio/mp4", "audio/x-m4a":
		return ".m4a"
	case "audio/wav", "audio/x-wav", "audio/wave":
		return ".wav"
	case "audio/ogg":
		return ".ogg"
	case "audio/flac", "audio/x-flac":
		return ".flac"
	case "audio/webm", "video/webm":
		return ".webm"
	case "video/mp4":
		return ".mp4"
	case "video/quicktime":
		return ".mov"
	case "video/x-matroska":
		return ".mkv"
	}
	return ".bin"
}

var audioExts = map[string]bool{
	".mp3": true, ".m4a": true, ".wav": true, ".flac": true, ".ogg": true,
	".aac": true, ".opus": true, ".wma": true,
}

// IsAudio reports whether the downloaded file can be used as audio as is.
// Everything else (video, unknown) is run through ffmpeg first.
func (r *Result) IsAudio() bool {
	return audioExts[strings.ToLower(filepath.Ext(r.Path))]
}

// TitleFromName turns "Weekly sync 2026-12-20.mp4" into "Weekly sync 2026-12-20".
func TitleFromName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return ""
	}
	return strings.TrimSuffix(name, filepath.Ext(name))
}
