package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"scriberr/internal/importer"
	"scriberr/internal/models"
	"scriberr/pkg/logger"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const paramProfileID = "profile_id"

// ImportURLRequest is the body of POST /api/v1/transcription/import-url.
type ImportURLRequest struct {
	URL       string  `json:"url" binding:"required"`
	Title     *string `json:"title,omitempty"`
	ProfileID *string `json:"profile_id,omitempty"`
	// Transcribe=false keeps the file in the library without queueing it,
	// even when the user's auto-transcription setting is on.
	Transcribe *bool `json:"transcribe,omitempty"`
}

const paramTranscribe = "transcribe"

// transcribeChoice reads the optional "transcribe" form field. It returns nil
// when the client didn't say, so the auto-transcription setting applies.
func transcribeChoice(c *gin.Context) *bool {
	switch strings.ToLower(strings.TrimSpace(c.PostForm(paramTranscribe))) {
	case "true", "1", "yes":
		v := true
		return &v
	case "false", "0", "no":
		v := false
		return &v
	}
	return nil
}

// requestedProfile loads the profile a client asked to transcribe with right
// after an upload. It writes a 400 response and returns ok=false when the ID
// is unknown or the profile cannot be used for a single-track file.
// An empty ID returns (nil, true).
func (h *Handler) requestedProfile(c *gin.Context, profileID string) (*models.TranscriptionProfile, bool) {
	profileID = strings.TrimSpace(profileID)
	if profileID == "" {
		return nil, true
	}
	profile, err := h.profileRepo.FindByID(c.Request.Context(), profileID)
	if err != nil || profile == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Transcription profile not found"})
		return nil, false
	}
	if profile.Parameters.IsMultiTrackEnabled {
		c.JSON(http.StatusBadRequest, gin.H{"error": "This profile is for multi-track audio and cannot be used for a single file"})
		return nil, false
	}
	return profile, true
}

// autoTranscriptionProfile returns the profile to use when the user has
// automatic transcription turned on, or nil when it is off.
func (h *Handler) autoTranscriptionProfile(c *gin.Context) *models.TranscriptionProfile {
	userID, exists := c.Get("user_id")
	if !exists {
		return nil
	}
	uid, ok := userID.(uint)
	if !ok {
		return nil
	}
	user, err := h.userService.GetUser(c.Request.Context(), uid)
	if err != nil || !user.AutoTranscriptionEnabled {
		return nil
	}

	var profile *models.TranscriptionProfile
	if user.DefaultProfileID != nil {
		profile, _ = h.profileRepo.FindByID(c.Request.Context(), *user.DefaultProfileID)
	}
	if profile == nil {
		profile, _ = h.profileRepo.FindDefault(c.Request.Context())
	}
	if profile == nil {
		profiles, _, _ := h.profileRepo.List(c.Request.Context(), 0, 1)
		if len(profiles) > 0 {
			profile = &profiles[0]
		}
	}
	return profile
}

// queueWithProfile applies a profile to a freshly created job and puts it on
// the transcription queue. On failure the job goes back to "uploaded".
func (h *Handler) queueWithProfile(ctx context.Context, job *models.TranscriptionJob, profile *models.TranscriptionProfile) error {
	job.Parameters = profile.Parameters
	job.Diarization = profile.Parameters.Diarize
	job.Status = models.StatusPending
	if err := h.jobRepo.Update(ctx, job); err != nil {
		job.Status = models.StatusUploaded
		return err
	}
	if err := h.taskQueue.EnqueueJob(job.ID); err != nil {
		job.Status = models.StatusUploaded
		_ = h.jobRepo.Update(ctx, job)
		return err
	}
	return nil
}

// queueAfterImport starts transcription for a new job, either with the
// profile the client asked for or, failing that, with the auto-transcription
// profile. Queue errors are logged and leave the job ready to transcribe.
func (h *Handler) queueAfterImport(c *gin.Context, job *models.TranscriptionJob, requested *models.TranscriptionProfile, transcribe *bool) {
	if transcribe != nil && !*transcribe {
		return
	}
	profile := requested
	if profile == nil {
		profile = h.autoTranscriptionProfile(c)
	}
	if profile == nil {
		return
	}
	if err := h.queueWithProfile(c.Request.Context(), job, profile); err != nil {
		logger.Error("Failed to queue imported job", "job_id", job.ID, "profile_id", profile.ID, "error", err)
	}
}

// extractAudio converts any media file to MP3 with ffmpeg.
func extractAudio(ctx context.Context, in, out string) error {
	cmd := exec.CommandContext(ctx, "ffmpeg", "-y", "-i", in, "-vn", "-acodec", "libmp3lame", "-q:a", "2", out)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if len(msg) > 400 {
			msg = msg[len(msg)-400:]
		}
		return fmt.Errorf("ffmpeg could not read the file: %s", msg)
	}
	return nil
}

// @Summary Import media from a link
// @Description Download audio or video from a YouTube, Google Drive or direct file link and create a transcription job. With profile_id the job is queued right away.
// @Tags transcription
// @Accept json
// @Produce json
// @Param request body ImportURLRequest true "Link to import"
// @Success 200 {object} models.TranscriptionJob
// @Failure 400 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /api/v1/transcription/import-url [post]
// @Security ApiKeyAuth
// @Security BearerAuth
func (h *Handler) ImportFromURL(c *gin.Context) {
	var req ImportURLRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "A link is required"})
		return
	}

	src, err := importer.Classify(req.URL)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	profileID := ""
	if req.ProfileID != nil {
		profileID = *req.ProfileID
	}
	profile, ok := h.requestedProfile(c, profileID)
	if !ok {
		return
	}

	var title string
	if req.Title != nil {
		title = strings.TrimSpace(*req.Title)
	}

	var job *models.TranscriptionJob
	var details string
	switch src.Kind {
	case importer.KindYouTube:
		job, details, err = h.downloadYouTubeJob(c.Request.Context(), src.URL.String(), title)
	default:
		job, err = h.downloadLinkJob(c.Request.Context(), src, title)
	}
	if err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, importer.ErrBlockedAddress) || errors.Is(err, importer.ErrTooLarge) ||
			errors.Is(err, importer.ErrNotMedia) || errors.Is(err, importer.ErrUnsupportedURL) ||
			src.Kind == importer.KindGoogleDrive {
			status = http.StatusBadRequest
		}
		resp := gin.H{"error": err.Error(), "source": src.Kind}
		if details != "" {
			resp["details"] = details
		}
		c.JSON(status, resp)
		return
	}

	h.queueAfterImport(c, job, profile, req.Transcribe)
	c.JSON(http.StatusOK, gin.H{
		"id":         job.ID,
		"title":      job.Title,
		"status":     job.Status,
		"audio_path": job.AudioPath,
		"created_at": job.CreatedAt,
		"source":     src.Kind,
	})
}

// downloadLinkJob downloads a Google Drive or direct link, extracts the audio
// when needed and saves a job record.
func (h *Handler) downloadLinkJob(ctx context.Context, src *importer.Source, title string) (*models.TranscriptionJob, error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Hour)
	defer cancel()

	jobID := uuid.New().String()
	uploadDir := h.config.UploadDir
	started := time.Now()
	logger.Info("Starting link import", "source", src.Kind, "host", src.URL.Hostname(), "job_id", jobID)

	res, err := importer.Download(ctx, importer.Client(h.config.ImportAllowPrivateURLs), src, uploadDir, jobID, h.config.ImportMaxBytes)
	if err != nil {
		logger.Warn("Link import failed", "source", src.Kind, "job_id", jobID, "error", err.Error())
		return nil, err
	}

	audioPath := res.Path
	if !res.IsAudio() {
		mp3 := filepath.Join(uploadDir, jobID+".mp3")
		if err := extractAudio(ctx, res.Path, mp3); err != nil {
			_ = os.Remove(res.Path)
			_ = os.Remove(mp3)
			return nil, err
		}
		_ = os.Remove(res.Path)
		audioPath = mp3
	}

	if title == "" {
		title = importer.TitleFromName(res.FileName)
	}
	if title == "" {
		if src.Kind == importer.KindGoogleDrive {
			title = "Google Drive import"
		} else {
			title = "Imported from " + src.URL.Hostname()
		}
	}

	job := &models.TranscriptionJob{
		ID:        jobID,
		AudioPath: audioPath,
		Status:    models.StatusUploaded,
		Title:     &title,
	}
	if err := h.jobRepo.Create(ctx, job); err != nil {
		_ = os.Remove(audioPath)
		return nil, fmt.Errorf("failed to save transcription record")
	}
	logger.Info("Link import completed", "job_id", jobID, "size_mb", fmt.Sprintf("%.1f", float64(res.Size)/1024/1024), "duration", time.Since(started))
	return job, nil
}

// downloadYouTubeJob downloads the audio of a YouTube video with yt-dlp and
// saves a job record. details carries yt-dlp's error output on failure.
func (h *Handler) downloadYouTubeJob(ctx context.Context, url, title string) (*models.TranscriptionJob, string, error) {
	uploadDir := h.config.UploadDir
	if err := os.MkdirAll(uploadDir, 0o755); err != nil {
		return nil, "", fmt.Errorf("failed to create upload directory")
	}

	jobID := uuid.New().String()
	outputTemplate := filepath.Join(uploadDir, fmt.Sprintf("%s.%%(ext)s", jobID))

	if title == "" {
		cmd := exec.CommandContext(ctx, "yt-dlp", "--get-title", "--no-playlist", url)
		var out bytes.Buffer
		cmd.Stdout = &out
		if err := cmd.Run(); err != nil {
			title = "YouTube Audio"
			logger.Warn("Failed to get YouTube title", "url", url, "error", err.Error())
		} else {
			title = strings.TrimSpace(out.String())
		}
	}

	started := time.Now()
	logger.Info("Starting YouTube download", "url", url, "job_id", jobID)
	cmd := exec.CommandContext(ctx, "yt-dlp",
		"--extract-audio",
		"--audio-format", "mp3",
		"--audio-quality", "0",
		"--output", outputTemplate,
		"--no-playlist",
		url,
	)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		logger.Error("YouTube download failed", "url", url, "job_id", jobID, "error", err.Error(), "stderr", stderr.String(), "duration", time.Since(started))
		return nil, stderr.String(), fmt.Errorf("failed to download YouTube audio: %v", err)
	}

	matches, err := filepath.Glob(filepath.Join(uploadDir, jobID+".*"))
	if err != nil || len(matches) == 0 {
		return nil, "", fmt.Errorf("downloaded file not found")
	}
	audioPath := matches[0]
	if info, err := os.Stat(audioPath); err == nil {
		logger.Info("YouTube download completed", "url", url, "job_id", jobID,
			"file_size_mb", fmt.Sprintf("%.2f", float64(info.Size())/1024/1024), "duration", time.Since(started))
	}

	job := &models.TranscriptionJob{
		ID:        jobID,
		AudioPath: audioPath,
		Status:    models.StatusUploaded,
	}
	if title != "" {
		job.Title = &title
	}
	if err := h.jobRepo.Create(ctx, job); err != nil {
		_ = os.Remove(audioPath)
		return nil, "", fmt.Errorf("failed to save transcription record")
	}
	return job, "", nil
}
