package main

import (
	"image"
	"image/color"
	"testing"
)

func TestDetectSpriteGridAndMapping(t *testing.T) {
	rowCounts := []int{6, 8, 8, 4, 5, 7, 6, 6, 6}
	frameW, frameH := 40, 40
	gapX, gapY := 12, 14

	img := image.NewNRGBA(image.Rect(0, 0, 500, 520))
	c := color.NRGBA{R: 220, G: 200, B: 140, A: 255}

	for r, count := range rowCounts {
		y0 := 8 + r*(frameH+gapY)
		for f := 0; f < count; f++ {
			x0 := 8 + f*(frameW+gapX)
			for y := y0; y < y0+frameH; y++ {
				for x := x0; x < x0+frameW; x++ {
					img.SetNRGBA(x, y, c)
				}
			}
		}
	}

	rows := detectSpriteGrid(img)
	if len(rows) != 9 {
		t.Fatalf("expected 9 rows, got %d", len(rows))
	}
	for i, want := range rowCounts {
		if len(rows[i].Frames) != want {
			t.Fatalf("row %d: expected %d frames, got %d", i, want, len(rows[i].Frames))
		}
	}
	if total := countTotalFrames(rows); total != 56 {
		t.Fatalf("expected 56 total frames, got %d", total)
	}

	mapping := mapRowsToStates(rows)
	for _, st := range []string{"idle", "working", "needs_input", "success", "error", "sleeping"} {
		if _, ok := mapping[st]; !ok {
			t.Fatalf("missing state mapping for %s", st)
		}
	}
	if mapping["idle"].RowIdx != 0 || mapping["sleeping"].RowIdx != 8 {
		t.Fatalf("unexpected mapping: %+v", mapping)
	}

	stripBytes, err := buildRowStripPNG(img, rows[0].Frames, 48, 48)
	if err != nil || len(stripBytes) == 0 {
		t.Fatalf("failed to build row strip PNG: %v", err)
	}
}
