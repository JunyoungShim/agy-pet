//go:build !windows

package main

func applyFloatingWindowStyle(title string) {
	// No-op on macOS / Linux
}
