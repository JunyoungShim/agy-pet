//go:build !windows

package main

import (
	"errors"
	"os/exec"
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

func showNativeContextMenu(title string) string {
	return "settings"
}

func hideCmdWindow(cmd *exec.Cmd) {
	// No-op on macOS / Linux
}

func getCursorPos() (int, int, bool) {
	return 0, 0, false
}

func isLeftMouseDown() bool {
	return false
}
