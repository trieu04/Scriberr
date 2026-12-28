package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"scriberr/internal/llm"
	"scriberr/internal/models"
	"scriberr/internal/transcriptedit"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// UpdateTranscriptRequest carries every segment's edited text and speaker,
// in the same order as the stored segments.
type UpdateTranscriptRequest struct {
	Segments []transcriptedit.SegmentEdit `json:"segments" binding:"required"`
}

// TranscriptCleanupRequest optionally names the LLM model to use.
type TranscriptCleanupRequest struct {
	Model string `json:"model"`
}

// TranscriptCleanupResponse lists proposed changes; nothing is saved.
type TranscriptCleanupResponse struct {
	Model   string                  `json:"model"`
	Changes []transcriptedit.Change `json:"changes"`
	Failed  int                     `json:"failed_batches"`
}

const cleanupBatchSize = 40

func (h *Handler) loadCompletedJob(c *gin.Context) (*models.TranscriptionJob, bool) {
	job, err := h.jobRepo.FindByID(c.Request.Context(), c.Param("id"))
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "Job not found"})
		} else {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to get job"})
		}
		return nil, false
	}
	if job.Status != models.StatusCompleted || job.Transcript == nil {
		c.JSON(http.StatusConflict, gin.H{"error": "Transcript is not ready yet"})
		return nil, false
	}
	return job, true
}

// UpdateTranscript saves manual edits to a transcript's text and speakers.
// The machine transcript is kept on the first edit so it can be restored.
// @Summary Edit transcript
// @Tags transcription
// @Accept json
// @Produce json
// @Param id path string true "Job ID"
// @Param request body UpdateTranscriptRequest true "Edited segments"
// @Success 200 {object} map[string]interface{}
// @Router /api/v1/transcription/{id}/transcript [put]
// @Security ApiKeyAuth
// @Security BearerAuth
func (h *Handler) UpdateTranscript(c *gin.Context) {
	var req UpdateTranscriptRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	job, ok := h.loadCompletedJob(c)
	if !ok {
		return
	}
	updated, changed, err := transcriptedit.ApplyEdits(*job.Transcript, req.Segments)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if changed {
		if job.OriginalTranscript == nil {
			original := *job.Transcript
			job.OriginalTranscript = &original
		}
		job.Transcript = &updated
		if err := h.jobRepo.Update(c.Request.Context(), job); err != nil {
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to save transcript"})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{"saved": changed, "edited": job.OriginalTranscript != nil})
}

// RevertTranscript restores the transcript from before the first manual edit.
// @Summary Restore original transcript
// @Tags transcription
// @Produce json
// @Param id path string true "Job ID"
// @Success 200 {object} map[string]interface{}
// @Router /api/v1/transcription/{id}/transcript/revert [post]
// @Security ApiKeyAuth
// @Security BearerAuth
func (h *Handler) RevertTranscript(c *gin.Context) {
	job, ok := h.loadCompletedJob(c)
	if !ok {
		return
	}
	if job.OriginalTranscript == nil {
		c.JSON(http.StatusOK, gin.H{"reverted": false, "edited": false})
		return
	}
	job.Transcript = job.OriginalTranscript
	job.OriginalTranscript = nil
	if err := h.jobRepo.Update(c.Request.Context(), job); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to restore transcript"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"reverted": true, "edited": false})
}

// SuggestTranscriptCleanup asks the configured LLM for punctuation, spelling
// and filler-word fixes, segment by segment. It returns proposals only; the
// client saves the ones the user accepts through UpdateTranscript.
// @Summary Suggest transcript cleanup
// @Tags transcription
// @Accept json
// @Produce json
// @Param id path string true "Job ID"
// @Param request body TranscriptCleanupRequest false "Model override"
// @Success 200 {object} TranscriptCleanupResponse
// @Router /api/v1/transcription/{id}/transcript/cleanup [post]
// @Security ApiKeyAuth
// @Security BearerAuth
func (h *Handler) SuggestTranscriptCleanup(c *gin.Context) {
	var req TranscriptCleanupRequest
	_ = c.ShouldBindJSON(&req)

	job, ok := h.loadCompletedJob(c)
	if !ok {
		return
	}
	segs, err := transcriptedit.Segments(*job.Transcript)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	model := strings.TrimSpace(req.Model)
	if model == "" {
		if s, err := h.summaryRepo.GetSettings(c.Request.Context()); err == nil {
			model = strings.TrimSpace(s.DefaultModel)
		}
	}
	if model == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Pick a default model under Settings → Summary before using AI cleanup"})
		return
	}
	svc, _, err := h.getLLMService(c.Request.Context())
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}

	vocabulary := ""
	if job.Parameters.InitialPrompt != nil {
		vocabulary = *job.Parameters.InitialPrompt
	}

	ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Minute)
	defer cancel()

	type batch struct{ from, to int }
	var batches []batch
	for from := 0; from < len(segs); from += cleanupBatchSize {
		batches = append(batches, batch{from, min(from+cleanupBatchSize, len(segs))})
	}

	results := make([][]transcriptedit.Change, len(batches))
	failed := make([]bool, len(batches))
	sem := make(chan struct{}, 3)
	var wg sync.WaitGroup
	for i, b := range batches {
		wg.Add(1)
		go func(i int, b batch) {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			msgs := []llm.ChatMessage{
				{Role: "system", Content: transcriptedit.CleanupSystemPrompt},
				{Role: "user", Content: transcriptedit.BuildBatch(segs, b.from, b.to, vocabulary)},
			}
			resp, err := svc.ChatCompletion(ctx, model, msgs, 0.1)
			if err != nil || resp == nil || len(resp.Choices) == 0 {
				failed[i] = true
				return
			}
			results[i] = transcriptedit.ParseBatch(resp.Choices[0].Message.Content, segs, b.from, b.to)
		}(i, b)
	}
	wg.Wait()

	out := TranscriptCleanupResponse{Model: model, Changes: []transcriptedit.Change{}}
	for i, r := range results {
		out.Changes = append(out.Changes, r...)
		if failed[i] {
			out.Failed++
		}
	}
	if out.Failed == len(batches) {
		c.JSON(http.StatusBadGateway, gin.H{"error": "The AI model did not answer. Check the LLM settings and try again."})
		return
	}
	c.JSON(http.StatusOK, out)
}
