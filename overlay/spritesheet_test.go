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
	want := map[string]int{
		"idle":        0,
		"walk_left":   1,
		"walk_right":  2,
		"drag":        3,
		"success":     4,
		"look":        5,
		"working":     6,
		"needs_input": 7,
		"error":       7,
		"sleeping":    8,
	}
	for st, wantRow := range want {
		spec, ok := mapping[st]
		if !ok {
			t.Fatalf("missing state mapping for %s", st)
		}
		if spec.RowIdx != wantRow {
			t.Fatalf("state %s: expected row %d, got %d", st, wantRow, spec.RowIdx)
		}
	}

	stripBytes, err := buildRowStripPNG(img, rows[0].Frames, 48, 48)
	if err != nil || len(stripBytes) == 0 {
		t.Fatalf("failed to build row strip PNG: %v", err)
	}
}

func TestDetectAgyArchTemplatePNG(t *testing.T) {
	img, err := decodeImageFile("../assets/templates/agy-arch-template.png")
	if err != nil {
		t.Fatalf("failed to decode template PNG: %v", err)
	}
	rows := detectSpriteGrid(img)
	if len(rows) != 9 {
		t.Fatalf("expected 9 rows in agy-arch-template.png, got %d", len(rows))
	}
	wantCounts := []int{4, 4, 4, 4, 4, 6, 4, 4, 4}
	for i, want := range wantCounts {
		if len(rows[i].Frames) != want {
			t.Fatalf("template row %d: expected %d frames, got %d", i, want, len(rows[i].Frames))
		}
	}
}
