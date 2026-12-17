//go:build !windows

package main

import (
	"errors"
	"syscall"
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
