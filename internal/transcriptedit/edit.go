// Package transcriptedit holds the pure helpers behind manual transcript
// edits, per-profile text replacements and AI cleanup suggestions.
package transcriptedit

import (
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Rule replaces every whole-word, case-insensitive match of From with To.
type Rule struct {
	From string `json:"from"`
	To   string `json:"to"`
}

// CleanRules drops empty or no-op rules and trims whitespace. A rule with an
// empty replacement is dropped too, so a half-typed rule can't delete words.
func CleanRules(rules []Rule) []Rule {
	out := make([]Rule, 0, len(rules))
	for _, r := range rules {
		r.From = strings.TrimSpace(r.From)
		r.To = strings.TrimSpace(r.To)
		if r.From == "" || r.To == "" || r.From == r.To {
			continue
		}
		out = append(out, r)
	}
	return out
}

func isWordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsMark(r) || r == '_'
}

// replaceWord replaces whole-word matches of rule.From in s. Word boundaries
// are checked with Unicode letters so that Vietnamese text works too.
func replaceWord(s string, rule Rule) string {
	re, err := regexp.Compile("(?i)" + regexp.QuoteMeta(rule.From))
	if err != nil {
		return s
	}
	matches := re.FindAllStringIndex(s, -1)
	if len(matches) == 0 {
		return s
	}
	var b strings.Builder
	last := 0
	for _, m := range matches {
		start, end := m[0], m[1]
		if start > 0 {
			prev, _ := utf8.DecodeLastRuneInString(s[:start])
			first, _ := utf8.DecodeRuneInString(s[start:])
			if isWordRune(prev) && isWordRune(first) {
				continue
			}
		}
		if end < len(s) {
			next, _ := utf8.DecodeRuneInString(s[end:])
			lastRune, _ := utf8.DecodeLastRuneInString(s[:end])
			if isWordRune(next) && isWordRune(lastRune) {
				continue
			}
		}
		b.WriteString(s[last:start])
		b.WriteString(rule.To)
		last = end
	}
	b.WriteString(s[last:])
	return b.String()
}

// ApplyRules applies every rule, in order, to s.
func ApplyRules(s string, rules []Rule) string {
	for _, r := range rules {
		s = replaceWord(s, r)
	}
	return s
}

// ParseRules reads rules stored as a JSON array. Empty input gives no rules.
func ParseRules(raw *string) []Rule {
	if raw == nil || strings.TrimSpace(*raw) == "" {
		return nil
	}
	var rules []Rule
	if err := json.Unmarshal([]byte(*raw), &rules); err != nil {
		return nil
	}
	return CleanRules(rules)
}

// SegmentEdit is the edited state of one segment, matched by position.
type SegmentEdit struct {
	Text    string  `json:"text"`
	Speaker *string `json:"speaker,omitempty"`
}

// Segment is the read-only view of a stored segment.
type Segment struct {
	Start   float64
	End     float64
	Text    string
	Speaker string
}

var ErrNoSegments = errors.New("transcript has no segments")

func decode(raw string) (map[string]any, []any, error) {
	var doc map[string]any
	if err := json.Unmarshal([]byte(raw), &doc); err != nil {
		return nil, nil, fmt.Errorf("transcript is not valid JSON: %w", err)
	}
	segs, _ := doc["segments"].([]any)
	if len(segs) == 0 {
		return nil, nil, ErrNoSegments
	}
	return doc, segs, nil
}

func num(v any) float64 {
	f, _ := v.(float64)
	return f
}

func str(v any) string {
	s, _ := v.(string)
	return s
}

// Segments lists the stored segments.
func Segments(raw string) ([]Segment, error) {
	_, segs, err := decode(raw)
	if err != nil {
		return nil, err
	}
	out := make([]Segment, 0, len(segs))
	for _, s := range segs {
		m, _ := s.(map[string]any)
		out = append(out, Segment{Start: num(m["start"]), End: num(m["end"]), Text: str(m["text"]), Speaker: str(m["speaker"])})
	}
	return out, nil
}

// ApplyEdits writes edited text and speakers into the stored transcript JSON.
// Unknown fields are kept. Word timings for a segment whose text changed are
// rebuilt by spreading the new words evenly across the segment's time.
func ApplyEdits(raw string, edits []SegmentEdit) (string, bool, error) {
	doc, segs, err := decode(raw)
	if err != nil {
		return "", false, err
	}
	if len(edits) != len(segs) {
		return "", false, fmt.Errorf("expected %d segments, got %d", len(segs), len(edits))
	}

	words, _ := doc["word_segments"].([]any)
	changed := false
	texts := make([]string, 0, len(segs))

	for i, s := range segs {
		seg, ok := s.(map[string]any)
		if !ok {
			return "", false, fmt.Errorf("segment %d is malformed", i)
		}
		start, end := num(seg["start"]), num(seg["end"])
		oldText := str(seg["text"])
		newText := strings.TrimSpace(edits[i].Text)
		textChanged := newText != strings.TrimSpace(oldText)

		oldSpeaker := str(seg["speaker"])
		speaker := oldSpeaker
		if edits[i].Speaker != nil {
			speaker = strings.TrimSpace(*edits[i].Speaker)
		}
		speakerChanged := speaker != oldSpeaker

		if textChanged {
			seg["text"] = newText
			words = rebuildWords(words, start, end, newText, speaker)
			changed = true
		}
		if speakerChanged {
			if speaker == "" {
				delete(seg, "speaker")
			} else {
				seg["speaker"] = speaker
			}
			if !textChanged {
				relabelWords(words, start, end, speaker)
			}
			changed = true
		}
		if t := strings.TrimSpace(str(seg["text"])); t != "" {
			texts = append(texts, t)
		}
	}

	if !changed {
		return raw, false, nil
	}
	doc["segments"] = segs
	if _, had := doc["word_segments"]; had || len(words) > 0 {
		sort.SliceStable(words, func(a, b int) bool {
			wa, _ := words[a].(map[string]any)
			wb, _ := words[b].(map[string]any)
			return num(wa["start"]) < num(wb["start"])
		})
		doc["word_segments"] = words
	}
	doc["text"] = strings.Join(texts, " ")
	out, err := json.Marshal(doc)
	if err != nil {
		return "", false, err
	}
	return string(out), true, nil
}

func inSegment(w map[string]any, start, end float64) bool {
	mid := (num(w["start"]) + num(w["end"])) / 2
	return mid >= start && mid <= end
}

func relabelWords(words []any, start, end float64, speaker string) {
	for _, w := range words {
		m, ok := w.(map[string]any)
		if !ok || !inSegment(m, start, end) {
			continue
		}
		if speaker == "" {
			delete(m, "speaker")
		} else {
			m["speaker"] = speaker
		}
	}
}

func rebuildWords(words []any, start, end float64, text, speaker string) []any {
	kept := words[:0:0]
	for _, w := range words {
		m, ok := w.(map[string]any)
		if ok && inSegment(m, start, end) {
			continue
		}
		kept = append(kept, w)
	}
	tokens := strings.Fields(text)
	if len(tokens) == 0 {
		return kept
	}
	span := math.Max(end-start, 0.01)
	step := span / float64(len(tokens))
	for i, t := range tokens {
		w := map[string]any{
			"word":  t,
			"start": round3(start + step*float64(i)),
			"end":   round3(start + step*float64(i+1)),
			"score": 1.0,
		}
		if speaker != "" {
			w["speaker"] = speaker
		}
		kept = append(kept, w)
	}
	return kept
}

func round3(f float64) float64 { return math.Round(f*1000) / 1000 }
