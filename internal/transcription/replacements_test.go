package transcription

import (
	"testing"

	"scriberr/internal/transcriptedit"
	"scriberr/internal/transcription/interfaces"
)

func TestApplyTextReplacements(t *testing.T) {
	res := &interfaces.TranscriptResult{
		Text:         "mở scriber lên",
		Segments:     []interfaces.TranscriptSegment{{Text: "mở scriber lên"}},
		WordSegments: []interfaces.TranscriptWord{{Word: "mở"}, {Word: "scriber"}, {Word: "lên"}},
	}
	applyTextReplacements(res, []transcriptedit.Rule{{From: "scriber", To: "Scriberr"}})
	if res.Text != "mở Scriberr lên" || res.Segments[0].Text != "mở Scriberr lên" || res.WordSegments[1].Word != "Scriberr" {
		t.Fatalf("replacements not applied: %+v", res)
	}
	applyTextReplacements(nil, nil) // must not panic
}
