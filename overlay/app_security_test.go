package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestIsValidPetID(t *testing.T) {
	valid := []string{"agy-arch", "my-pet-1", "a", "0"}
	for _, id := range valid {
		if !isValidPetID(id) {
			t.Errorf("expected %q to be valid", id)
		}
	}

	invalid := []string{"", ".", "..", "../foo", "a/b", `a\b`, "-lead", "trail-", "UPPER", "has space"}
	for _, id := range invalid {
		if isValidPetID(id) {
			t.Errorf("expected %q to be invalid", id)
		}
	}
}

func TestSafeJoinUnder(t *testing.T) {
	base := t.TempDir()

	p, ok := safeJoinUnder(base, "idle.png")
	if !ok {
		t.Fatalf("expected idle.png to be allowed under %s", base)
	}
	if want := filepath.Join(base, "idle.png"); p != want {
		t.Fatalf("got %s, want %s", p, want)
	}

	for _, bad := range []string{
		"",
		".",
		"..",
		"../outside.png",
		`..\outside.png`,
		"/etc/passwd",
		`\\server\share\x.png`,
		`sub\..\..\outside.png`,
		base,
	} {
		if _, ok := safeJoinUnder(base, bad); ok {
			t.Errorf("expected %q to be rejected", bad)
		}
	}
}

func TestDeleteCustomPetRejectsTraversal(t *testing.T) {
	root := t.TempDir()
	dataDir := filepath.Join(root, "data")
	petsDir := filepath.Join(dataDir, "pets")
	outsideDir := filepath.Join(dataDir, "outside")
	if err := os.MkdirAll(petsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(outsideDir, 0o755); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(outsideDir, "keep.txt")
	if err := os.WriteFile(sentinel, []byte("ok"), 0o644); err != nil {
		t.Fatal(err)
	}

	app := NewApp(dataDir, filepath.Join(root, "assets"), 0, "pet", "usage", -1, -1)
	if _, err := app.DeleteCustomPet("../outside"); err == nil {
		t.Fatalf("expected error for traversal pet id")
	}
	if _, err := os.Stat(sentinel); err != nil {
		t.Fatalf("expected sentinel file to remain intact: %v", err)
	}
}
