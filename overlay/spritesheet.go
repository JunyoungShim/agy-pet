package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	_ "image/gif"
	_ "image/jpeg"
	"image/png"
	"math"
	"os"
)

type FrameBox struct {
	X0 int
	Y0 int
	X1 int
	Y1 int
}

type SpriteRow struct {
	Y0     int
	Y1     int
	Frames []FrameBox
}

type stateRowSpec struct {
	RowIdx int
	FPS    int
}

func decodeImageFile(filePath string) (image.Image, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	img, _, err := image.Decode(f)
	return img, err
}

func isOpaquePixel(c color.Color) bool {
	_, _, _, a := c.RGBA()
	return (a >> 8) > 16
}

type span struct {
	Start int
	End   int
}

func mergeSpans(raw []span, maxGap, minSize int) []span {
	if len(raw) == 0 {
		return nil
	}
	merged := []span{raw[0]}
	for _, s := range raw[1:] {
		last := &merged[len(merged)-1]
		if s.Start-last.End-1 <= maxGap {
			last.End = s.End
		} else {
			merged = append(merged, s)
		}
	}
	var filtered []span
	for _, s := range merged {
		if s.End-s.Start+1 >= minSize {
			filtered = append(filtered, s)
		}
	}
	return filtered
}

func detectSpriteGrid(img image.Image) []SpriteRow {
	b := img.Bounds()
	if b.Empty() {
		return nil
	}

	var rawRows []span
	inRow := false
	rowStart := 0
	for y := b.Min.Y; y < b.Max.Y; y++ {
		has := false
		for x := b.Min.X; x < b.Max.X; x++ {
			if isOpaquePixel(img.At(x, y)) {
				has = true
				break
			}
		}
		if has && !inRow {
			rowStart = y
			inRow = true
		} else if !has && inRow {
			rawRows = append(rawRows, span{Start: rowStart, End: y - 1})
			inRow = false
		}
	}
	if inRow {
		rawRows = append(rawRows, span{Start: rowStart, End: b.Max.Y - 1})
	}

	rowSpans := mergeSpans(rawRows, 3, 12)
	var rows []SpriteRow

	for _, rs := range rowSpans {
		var rawCols []span
		inCol := false
		colStart := 0
		for x := b.Min.X; x < b.Max.X; x++ {
			has := false
			for y := rs.Start; y <= rs.End; y++ {
				if isOpaquePixel(img.At(x, y)) {
					has = true
					break
				}
			}
			if has && !inCol {
				colStart = x
				inCol = true
			} else if !has && inCol {
				rawCols = append(rawCols, span{Start: colStart, End: x - 1})
				inCol = false
			}
		}
		if inCol {
			rawCols = append(rawCols, span{Start: colStart, End: b.Max.X - 1})
		}

		colSpans := mergeSpans(rawCols, 4, 12)
		if len(colSpans) == 0 {
			continue
		}

		var frames []FrameBox
		for _, cs := range colSpans {
			// Tighten top/bottom per frame within row band
			fy0, fy1 := rs.End, rs.Start
			for y := rs.Start; y <= rs.End; y++ {
				for x := cs.Start; x <= cs.End; x++ {
					if isOpaquePixel(img.At(x, y)) {
						if y < fy0 {
							fy0 = y
						}
						if y > fy1 {
							fy1 = y
						}
					}
				}
			}
			if fy1 >= fy0 {
				frames = append(frames, FrameBox{X0: cs.Start, Y0: fy0, X1: cs.End, Y1: fy1})
			}
		}

		if len(frames) > 0 {
			rows = append(rows, SpriteRow{
				Y0:     rs.Start,
				Y1:     rs.End,
				Frames: frames,
			})
		}
	}

	return rows
}

func countTotalFrames(rows []SpriteRow) int {
	total := 0
	for _, r := range rows {
		total += len(r.Frames)
	}
	return total
}

func isSpriteSheetGrid(rows []SpriteRow) bool {
	return len(rows) >= 2 || (len(rows) == 1 && len(rows[0].Frames) >= 2)
}

func mapRowsToStates(rows []SpriteRow) map[string]stateRowSpec {
	n := len(rows)
	if n == 0 {
		return nil
	}
	clamp := func(idx int) int {
		if idx < 0 {
			return 0
		}
		if idx >= n {
			return n - 1
		}
		return idx
	}

	if n >= 10 {
		return map[string]stateRowSpec{
			"idle":        {RowIdx: 0, FPS: 5},
			"walk_left":   {RowIdx: 1, FPS: 6},
			"walk_right":  {RowIdx: 2, FPS: 6},
			"drag":        {RowIdx: 3, FPS: 8},
			"success":     {RowIdx: 4, FPS: 7},
			"look":        {RowIdx: 5, FPS: 4},
			"working":     {RowIdx: 6, FPS: 7},
			"needs_input": {RowIdx: 7, FPS: 6},
			"error":       {RowIdx: 8, FPS: 6},
			"sleeping":    {RowIdx: 9, FPS: 4},
		}
	}
	if n == 9 {
		return map[string]stateRowSpec{
			"idle":        {RowIdx: 0, FPS: 5},
			"walk_left":   {RowIdx: 1, FPS: 6},
			"walk_right":  {RowIdx: 2, FPS: 6},
			"drag":        {RowIdx: 3, FPS: 8},
			"success":     {RowIdx: 4, FPS: 7},
			"look":        {RowIdx: 5, FPS: 4},
			"working":     {RowIdx: 6, FPS: 7},
			"needs_input": {RowIdx: 7, FPS: 6},
			"error":       {RowIdx: 7, FPS: 6},
			"sleeping":    {RowIdx: 8, FPS: 4},
		}
	}
	if n >= 6 {
		return map[string]stateRowSpec{
			"idle":        {RowIdx: 0, FPS: 5},
			"walk_left":   {RowIdx: 1, FPS: 6},
			"walk_right":  {RowIdx: 2, FPS: 6},
			"drag":        {RowIdx: 3, FPS: 8},
			"success":     {RowIdx: clamp(4), FPS: 7},
			"working":     {RowIdx: 4, FPS: 7},
			"needs_input": {RowIdx: 5, FPS: 6},
			"error":       {RowIdx: 5, FPS: 6},
			"sleeping":    {RowIdx: n - 1, FPS: 4},
		}
	}
	if n >= 2 {
		return map[string]stateRowSpec{
			"idle":        {RowIdx: 0, FPS: 5},
			"working":     {RowIdx: clamp(1), FPS: 7},
			"needs_input": {RowIdx: clamp(2), FPS: 6},
			"success":     {RowIdx: clamp(3), FPS: 7},
			"error":       {RowIdx: clamp(4), FPS: 6},
			"sleeping":    {RowIdx: clamp(n - 1), FPS: 4},
		}
	}
	return map[string]stateRowSpec{
		"idle":        {RowIdx: 0, FPS: 4},
		"working":     {RowIdx: 0, FPS: 7},
		"needs_input": {RowIdx: 0, FPS: 6},
		"success":     {RowIdx: 0, FPS: 7},
		"error":       {RowIdx: 0, FPS: 5},
		"sleeping":    {RowIdx: 0, FPS: 3},
	}
}

func sampleBilinearNRGBA(src image.Image, fx, fy float64) color.NRGBA {
	b := src.Bounds()
	x0 := int(math.Floor(fx))
	y0 := int(math.Floor(fy))
	x1 := x0 + 1
	y1 := y0 + 1

	clampX := func(x int) int {
		if x < b.Min.X {
			return b.Min.X
		}
		if x >= b.Max.X {
			return b.Max.X - 1
		}
		return x
	}
	clampY := func(y int) int {
		if y < b.Min.Y {
			return b.Min.Y
		}
		if y >= b.Max.Y {
			return b.Max.Y - 1
		}
		return y
	}

	dx := fx - float64(x0)
	dy := fy - float64(y0)

	c00 := color.NRGBAModel.Convert(src.At(clampX(x0), clampY(y0))).(color.NRGBA)
	c10 := color.NRGBAModel.Convert(src.At(clampX(x1), clampY(y0))).(color.NRGBA)
	c01 := color.NRGBAModel.Convert(src.At(clampX(x0), clampY(y1))).(color.NRGBA)
	c11 := color.NRGBAModel.Convert(src.At(clampX(x1), clampY(y1))).(color.NRGBA)

	lerp := func(a, b, t float64) float64 { return a + (b-a)*t }

	// Premultiply alpha to avoid dark halos around transparent edges
	p00r, p00g, p00b, p00a := float64(c00.R)*float64(c00.A), float64(c00.G)*float64(c00.A), float64(c00.B)*float64(c00.A), float64(c00.A)
	p10r, p10g, p10b, p10a := float64(c10.R)*float64(c10.A), float64(c10.G)*float64(c10.A), float64(c10.B)*float64(c10.A), float64(c10.A)
	p01r, p01g, p01b, p01a := float64(c01.R)*float64(c01.A), float64(c01.G)*float64(c01.A), float64(c01.B)*float64(c01.A), float64(c01.A)
	p11r, p11g, p11b, p11a := float64(c11.R)*float64(c11.A), float64(c11.G)*float64(c11.A), float64(c11.B)*float64(c11.A), float64(c11.A)

	pa := lerp(lerp(p00a, p10a, dx), lerp(p01a, p11a, dx), dy)
	if pa < 0.5 {
		return color.NRGBA{}
	}
	pr := lerp(lerp(p00r, p10r, dx), lerp(p01r, p11r, dx), dy)
	pg := lerp(lerp(p00g, p10g, dx), lerp(p01g, p11g, dx), dy)
	pb := lerp(lerp(p00b, p10b, dx), lerp(p01b, p11b, dx), dy)

	clampU8 := func(v float64) uint8 {
		if v < 0 {
			return 0
		}
		if v > 255 {
			return 255
		}
		return uint8(math.Round(v))
	}

	return color.NRGBA{
		R: clampU8(pr / pa),
		G: clampU8(pg / pa),
		B: clampU8(pb / pa),
		A: clampU8(pa),
	}
}

func renderFrameCentered(src image.Image, box FrameBox, cellW, cellH int) *image.NRGBA {
	dst := image.NewNRGBA(image.Rect(0, 0, cellW, cellH))
	srcW := box.X1 - box.X0 + 1
	srcH := box.Y1 - box.Y0 + 1
	if srcW <= 0 || srcH <= 0 {
		return dst
	}

	availW := float64(cellW - 2)
	availH := float64(cellH - 2)
	scale := math.Min(availW/float64(srcW), availH/float64(srcH))
	if scale <= 0 {
		return dst
	}

	dstW := int(math.Max(1, math.Round(float64(srcW)*scale)))
	dstH := int(math.Max(1, math.Round(float64(srcH)*scale)))
	offsetX := (cellW - dstW) / 2
	offsetY := cellH - 1 - dstH // bottom-center anchored
	if offsetY < 1 {
		offsetY = (cellH - dstH) / 2
	}

	upscaling := scale >= 1.0
	for dy := 0; dy < dstH; dy++ {
		for dx := 0; dx < dstW; dx++ {
			var c color.NRGBA
			if upscaling {
				sx := box.X0 + int(float64(dx)/scale)
				sy := box.Y0 + int(float64(dy)/scale)
				if sx > box.X1 {
					sx = box.X1
				}
				if sy > box.Y1 {
					sy = box.Y1
				}
				c = color.NRGBAModel.Convert(src.At(sx, sy)).(color.NRGBA)
			} else {
				fx := float64(box.X0) + (float64(dx)+0.5)/scale - 0.5
				fy := float64(box.Y0) + (float64(dy)+0.5)/scale - 0.5
				c = sampleBilinearNRGBA(src, fx, fy)
			}
			if c.A > 0 {
				dst.SetNRGBA(offsetX+dx, offsetY+dy, c)
			}
		}
	}
	return dst
}

func buildRowStripPNG(src image.Image, frames []FrameBox, cellW, cellH int) ([]byte, error) {
	strip := image.NewNRGBA(image.Rect(0, 0, cellW*len(frames), cellH))
	for i, box := range frames {
		cell := renderFrameCentered(src, box, cellW, cellH)
		baseX := i * cellW
		for y := 0; y < cellH; y++ {
			for x := 0; x < cellW; x++ {
				c := cell.NRGBAAt(x, y)
				if c.A > 0 {
					strip.SetNRGBA(baseX+x, y, c)
				}
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, strip); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func extractPreviewDataURL(src image.Image, rows []SpriteRow) string {
	if len(rows) == 0 || len(rows[0].Frames) == 0 {
		return ""
	}
	cell := renderFrameCentered(src, rows[0].Frames[0], 96, 96)
	var buf bytes.Buffer
	if err := png.Encode(&buf, cell); err != nil {
		return ""
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes())
}
