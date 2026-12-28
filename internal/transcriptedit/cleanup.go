package transcriptedit

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
)

// CleanupSystemPrompt asks the model for light, line-preserving fixes.
const CleanupSystemPrompt = `You proofread speech-to-text transcripts.
Each input line is "[N] text". Return the same lines, in the same order, with the same [N] numbers, one line each.
For each line:
- fix punctuation, capitalization and obvious misheard or misspelled words;
- remove filler words and stutters (um, uh, ờ, à, kiểu như, you know) when they add nothing;
- keep the original language and meaning. Never translate, summarize, merge or split lines;
- if a line needs no change, return it unchanged.
Return only the numbered lines, with no other text.`

// Change is one proposed edit to a segment.
type Change struct {
	Index  int    `json:"index"`
	Before string `json:"before"`
	After  string `json:"after"`
}

// BuildBatch formats segments [from, to) as numbered lines for the model.
func BuildBatch(segs []Segment, from, to int, vocabulary string) string {
	var b strings.Builder
	if v := strings.TrimSpace(vocabulary); v != "" {
		b.WriteString("Names and terms that may appear: ")
		b.WriteString(v)
		b.WriteString("\n\n")
	}
	for i := from; i < to && i < len(segs); i++ {
		b.WriteString(fmt.Sprintf("[%d] %s\n", i, strings.TrimSpace(segs[i].Text)))
	}
	return b.String()
}

var lineRe = regexp.MustCompile(`^\s*\[(\d+)\]\s?(.*)$`)

// ParseBatch reads the model's answer and returns changes for indices in
// [from, to). Lines it can't read, or for other indices, are ignored.
func ParseBatch(answer string, segs []Segment, from, to int) []Change {
	var out []Change
	seen := map[int]bool{}
	for _, line := range strings.Split(answer, "\n") {
		m := lineRe.FindStringSubmatch(line)
		if m == nil {
			continue
		}
		idx, err := strconv.Atoi(m[1])
		if err != nil || idx < from || idx >= to || idx >= len(segs) || seen[idx] {
			continue
		}
		seen[idx] = true
		after := strings.TrimSpace(m[2])
		before := strings.TrimSpace(segs[idx].Text)
		if after == "" || after == before {
			continue
		}
		out = append(out, Change{Index: idx, Before: before, After: after})
	}
	return out
}
