package transcriptedit

import (
	"encoding/json"
	"testing"
)

const sample = `{"text":"xin chao scriber. ok","language":"vi","segments":[{"start":0,"end":2,"text":"xin chao scriber.","speaker":"SPEAKER_00","extra":1},{"start":2,"end":3,"text":"ok","speaker":"SPEAKER_01"}],"word_segments":[{"start":0,"end":0.5,"word":"xin","speaker":"SPEAKER_00"},{"start":0.5,"end":1,"word":"chao","speaker":"SPEAKER_00"},{"start":1,"end":2,"word":"scriber.","speaker":"SPEAKER_00"},{"start":2,"end":3,"word":"ok","speaker":"SPEAKER_01"}]}`

func TestApplyRules(t *testing.T) {
	rules := CleanRules([]Rule{{From: " scriber ", To: "Scriberr"}, {From: "", To: "x"}, {From: "a", To: "a"}, {From: "Đà nẵng", To: "Đà Nẵng"}})
	if len(rules) != 2 {
		t.Fatalf("expected 2 rules, got %d", len(rules))
	}
	cases := map[string]string{
		"dùng Scriber hôm nay":   "dùng Scriberr hôm nay",
		"scriberx stays":         "scriberx stays",
		"(scriber), scriber.":    "(Scriberr), Scriberr.",
		"đi đà nẵng nhé":         "đi Đà Nẵng nhé",
		"ăn Đà nẵngxa không đổi": "ăn Đà nẵngxa không đổi",
	}
	for in, want := range cases {
		if got := ApplyRules(in, rules); got != want {
			t.Errorf("ApplyRules(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestApplyEdits(t *testing.T) {
	sp := "SPEAKER_01"
	out, changed, err := ApplyEdits(sample, []SegmentEdit{{Text: "Xin chào Scriberr."}, {Text: "ok", Speaker: &sp}})
	if err != nil || !changed {
		t.Fatalf("err=%v changed=%v", err, changed)
	}
	var doc map[string]any
	if err := json.Unmarshal([]byte(out), &doc); err != nil {
		t.Fatal(err)
	}
	if doc["text"] != "Xin chào Scriberr. ok" {
		t.Errorf("text = %v", doc["text"])
	}
	seg0 := doc["segments"].([]any)[0].(map[string]any)
	if seg0["extra"] != float64(1) || seg0["text"] != "Xin chào Scriberr." {
		t.Errorf("segment 0 = %v", seg0)
	}
	words := doc["word_segments"].([]any)
	if len(words) != 4 {
		t.Fatalf("expected 4 words, got %d", len(words))
	}
	if w := words[2].(map[string]any); w["word"] != "Scriberr." || w["speaker"] != "SPEAKER_00" {
		t.Errorf("word 2 = %v", w)
	}

	// Speaker-only change relabels words.
	other := "SPEAKER_02"
	out, _, err = ApplyEdits(sample, []SegmentEdit{{Text: "xin chao scriber.", Speaker: &other}, {Text: "ok"}})
	if err != nil {
		t.Fatal(err)
	}
	_ = json.Unmarshal([]byte(out), &doc)
	if w := doc["word_segments"].([]any)[0].(map[string]any); w["speaker"] != "SPEAKER_02" {
		t.Errorf("word 0 speaker = %v", w["speaker"])
	}

	if _, changed, _ := ApplyEdits(sample, []SegmentEdit{{Text: "xin chao scriber."}, {Text: "ok"}}); changed {
		t.Error("expected no change")
	}
	if _, _, err := ApplyEdits(sample, []SegmentEdit{{Text: "x"}}); err == nil {
		t.Error("expected count mismatch error")
	}
}

func TestCleanupBatch(t *testing.T) {
	segs, err := Segments(sample)
	if err != nil {
		t.Fatal(err)
	}
	prompt := BuildBatch(segs, 0, 2, "Scriberr")
	if want := "[0] xin chao scriber.\n[1] ok\n"; prompt[len(prompt)-len(want):] != want {
		t.Errorf("prompt = %q", prompt)
	}
	changes := ParseBatch("Here you go\n[0] Xin chào Scriberr.\n[1] ok\n[7] other\n", segs, 0, 2)
	if len(changes) != 1 || changes[0].Index != 0 || changes[0].After != "Xin chào Scriberr." {
		t.Errorf("changes = %+v", changes)
	}
}
