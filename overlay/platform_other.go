//go:build !windows

package main

import (
	"context"
	"errors"
	"syscall"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

func applyFloatingWindowStyle(title string) {
	// No-op on macOS / Linux
}

func isProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	err := syscall.Kill(pid, 0)
	return err == nil || errors.Is(err, syscall.EPERM)
}

func getCursorPos() (int, int, bool) {
	return 0, 0, false
}

func isLeftMouseDown() bool {
	return false
}

func setWindowPosAbsolute(ctx context.Context, title string, x, y int) {
	if ctx != nil {
		runtime.WindowSetPosition(ctx, x, y)
	}
}

func centerWindowOnPointMonitor(ctx context.Context, title string, anchorX, anchorY, w, h int) bool {
	if ctx != nil {
		runtime.WindowCenter(ctx)
		return true
	}
	return false
}

func getWindowRectAbsolute(title string) (left, top, right, bottom int, ok bool) {
	return 0, 0, 0, 0, false
}
