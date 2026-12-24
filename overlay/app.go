package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type Position struct {
	X int `json:"x"`
	Y int `json:"y"`
}

type PetConfig struct {
	PetID              string   `json:"petId"`
	Visible            bool     `json:"visible"`
	AutoLaunch         bool     `json:"autoLaunch"`
	AlwaysOnTop        bool     `json:"alwaysOnTop"`
	Scale              float64  `json:"scale"`
	ShowBubble         bool     `json:"showBubble"`
	FollowCursor       bool     `json:"followCursor"`
	PetPickerCollapsed bool     `json:"petPickerCollapsed"`
	Language           string   `json:"language"`
	SleepAfterSec      int      `json:"sleepAfterSec"`
	Position           Position `json:"position"`
}

type ConversationState struct {
	State     string `json:"state"`
	Detail    string `json:"detail"`
	LastTool  string `json:"lastTool"`
	Summary   string `json:"summary,omitempty"`
	UpdatedAt int64  `json:"updatedAt"`
}

type StateFile struct {
	Version       int                          `json:"version"`
	UpdatedAt     int64                        `json:"updatedAt"`
	Conversations map[string]ConversationState `json:"conversations"`
}

type EffectiveState struct {
	State       string `json:"state"`
	Detail      string `json:"detail"`
	LastTool    string `json:"lastTool"`
	Summary     string `json:"summary,omitempty"`
	ActiveCount int    `json:"activeCount"`
	UpdatedAt   int64  `json:"updatedAt"`
}

type SpriteStateSpec struct {
	Sprite  string `json:"sprite"`
	Frames  int    `json:"frames"`
	FPS     int    `json:"fps"`
	DataURL string `json:"dataUrl,omitempty"`
}

type PetManifest struct {
	ID          string                     `json:"id"`
	Name        string                     `json:"name"`
	Mode        string                     `json:"mode"`
	FrameWidth  int                        `json:"frameWidth"`
	FrameHeight int                        `json:"frameHeight"`
	Image       string                     `json:"image,omitempty"`
	ImageURL    string                     `json:"imageUrl,omitempty"`
	States      map[string]SpriteStateSpec `json:"states,omitempty"`
	IdleMotions []string                   `json:"idleMotions,omitempty"`
	Source      string                     `json:"source"`
	Dir         string                     `json:"-"`
}

type PetSummary struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Mode        string `json:"mode"`
	Source      string `json:"source"`
	ThumbURL    string `json:"thumbUrl,omitempty"`
	ThumbFrames int    `json:"thumbFrames"`
}

type Snapshot struct {
	Effective EffectiveState `json:"effective"`
	Config    PetConfig      `json:"config"`
	ActivePet *PetManifest   `json:"activePet"`
	Pets      []PetSummary   `json:"pets"`
}

type cachedDataURL struct {
	modTime int64
	size    int64
	url     string
}

type App struct {
	ctx          context.Context
	dataDir      string
	assetsDir    string
	parentPID    int
	mode         string
	initialTab   string
	anchorX      int
	anchorY      int
	followCursor bool
	mu           sync.Mutex
	cacheMu      sync.RWMutex
	dataURLCache map[string]cachedDataURL
	watcher      *fsnotify.Watcher
	stopCh       chan struct{}
}

func NewApp(dataDir, assetsDir string, parentPID int, mode, initialTab string, anchorX, anchorY int) *App {
	if mode == "" {
		mode = "pet"
	}
	if initialTab == "" {
		initialTab = "usage"
	}
	return &App{
		dataDir:      dataDir,
		assetsDir:    assetsDir,
		parentPID:    parentPID,
		mode:         mode,
		initialTab:   initialTab,
		anchorX:      anchorX,
		anchorY:      anchorY,
		followCursor: true,
		dataURLCache: make(map[string]cachedDataURL),
		stopCh:       make(chan struct{}),
	}
}

func defaultConfig() PetConfig {
	return PetConfig{
		PetID:         "agy-arch",
		Visible:       true,
		AutoLaunch:    true,
		AlwaysOnTop:   true,
		Scale:         2,
		ShowBubble:    true,
		FollowCursor:  true,
		Language:      "auto",
		SleepAfterSec: 180,
		Position:      Position{X: -1, Y: -1},
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	_ = os.MkdirAll(a.dataDir, 0o755)

	if a.mode == "panel" {
		a.placePanel()
		a.startWatcher()
		return
	}

	_ = os.WriteFile(filepath.Join(a.dataDir, "overlay.pid"), []byte(strconv.Itoa(os.Getpid())), 0o644)

	cfg := a.readConfig()
	if !cfg.Visible {
		cfg.Visible = true
		_ = a.writeConfig(cfg)
	}
	a.mu.Lock()
	a.followCursor = cfg.FollowCursor
	a.mu.Unlock()
	runtime.WindowSetAlwaysOnTop(ctx, cfg.AlwaysOnTop)
	if cfg.Position.X != -1 || cfg.Position.Y != -1 {
		setWindowPosAbsolute(ctx, "Agy Pet", cfg.Position.X, cfg.Position.Y)
	} else {
		a.placeBottomRight()
	}

	a.startWatcher()
	a.startTicker()
	a.startCursorTracker()
	if a.parentPID > 0 {
		a.startParentWatchdog()
	}
}

func (a *App) startCursorTracker() {
	if _, _, ok := getCursorPos(); !ok {
		return
	}
	getWinBounds := func() (x, y, w, h int) {
		if l, t, r, b, ok := getWindowRectAbsolute("Agy Pet"); ok {
			return l, t, r - l, b - t
		}
		wx, wy := runtime.WindowGetPosition(a.ctx)
		ww, wh := runtime.WindowGetSize(a.ctx)
		return wx, wy, ww, wh
	}
	go func() {
		ticker := time.NewTicker(90 * time.Millisecond)
		defer ticker.Stop()

		lastX, lastY := -1, -1
		lastMoveAt := time.Time{}
		looking := false

		lastWinX, lastWinY, _, _ := getWinBounds()
		lastWinMoveAt := time.Time{}
		dragging := false

		for {
			select {
			case <-a.stopCh:
				return
			case <-ticker.C:
				a.mu.Lock()
				enabled := a.followCursor
				a.mu.Unlock()
				mouseDown := isLeftMouseDown()

				if !dragging && !mouseDown && !enabled {
					if looking {
						looking = false
						runtime.EventsEmit(a.ctx, "pet:look", map[string]interface{}{"active": false})
					}
					continue
				}

				wx, wy, ww, wh := getWinBounds()
				if wx != lastWinX || wy != lastWinY {
					lastWinX, lastWinY = wx, wy
					lastWinMoveAt = time.Now()
					if !dragging && mouseDown {
						if cx, cy, ok := getCursorPos(); ok {
							if cx >= wx-20 && cx <= wx+ww+20 && cy >= wy-20 && cy <= wy+wh+20 {
								dragging = true
								looking = false
								runtime.EventsEmit(a.ctx, "pet:drag", map[string]interface{}{"dragging": true})
							}
						}
					}
				} else if dragging && !mouseDown && time.Since(lastWinMoveAt) > 150*time.Millisecond {
					dragging = false
					runtime.EventsEmit(a.ctx, "pet:drag", map[string]interface{}{"dragging": false})
					a.SavePosition()
				}

				if dragging {
					continue
				}

				if !enabled {
					if looking {
						looking = false
						runtime.EventsEmit(a.ctx, "pet:look", map[string]interface{}{"active": false})
					}
					continue
				}

				cx, cy, ok := getCursorPos()
				if !ok {
					continue
				}

				if cx != lastX || cy != lastY {
					lastX, lastY = cx, cy
					lastMoveAt = time.Now()
					looking = true

					dx := cx - (wx + ww/2)
					dy := cy - (wy + wh/2)
					runtime.EventsEmit(a.ctx, "pet:look", map[string]interface{}{
						"active": true,
						"dx":     dx,
						"dy":     dy,
					})
				} else if looking && !lastMoveAt.IsZero() && time.Since(lastMoveAt) > 2500*time.Millisecond {
					looking = false
					runtime.EventsEmit(a.ctx, "pet:look", map[string]interface{}{"active": false})
				}
			}
		}
	}()
}

func (a *App) placePanel() {
	w, h := runtime.WindowGetSize(a.ctx)
	if a.anchorX != -1 || a.anchorY != -1 {
		if centerWindowOnPointMonitor(a.ctx, "Agy Pet Panel", a.anchorX, a.anchorY, w, h) {
			return
		}
	}
	runtime.WindowCenter(a.ctx)
}

func (a *App) startParentWatchdog() {
	go func() {
		ticker := time.NewTicker(1 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-a.stopCh:
				return
			case <-ticker.C:
				if !isProcessAlive(a.parentPID) {
					if a.ctx != nil {
						runtime.Quit(a.ctx)
					}
					return
				}
			}
		}
	}()
}

func (a *App) domReady(ctx context.Context) {
	if a.mode == "pet" {
		applyFloatingWindowStyle("Agy Pet")
	}
}

func (a *App) bringToFront() {
	if a.ctx == nil {
		return
	}
	if a.mode == "pet" {
		cfg := a.readConfig()
		if !cfg.Visible {
			cfg.Visible = true
			_ = a.writeConfig(cfg)
		}
	}
	runtime.WindowShow(a.ctx)
	a.emitSnapshot()
}

func (a *App) shutdown(ctx context.Context) {
	close(a.stopCh)
	if a.watcher != nil {
		_ = a.watcher.Close()
	}
	if a.mode == "pet" {
		if a.ctx != nil {
			var x, y int
			if left, top, _, _, ok := getWindowRectAbsolute("Agy Pet"); ok {
				x, y = left, top
			} else {
				x, y = runtime.WindowGetPosition(a.ctx)
			}
			cfg := a.readConfig()
			cfg.Position = Position{X: x, Y: y}
			_ = a.writeConfig(cfg)
		}
		_ = os.Remove(filepath.Join(a.dataDir, "overlay.pid"))
	}
}

func (a *App) placeBottomRight() {
	screens, err := runtime.ScreenGetAll(a.ctx)
	if err != nil || len(screens) == 0 {
		return
	}
	target := screens[0]
	for _, s := range screens {
		if s.IsCurrent || s.IsPrimary {
			target = s
			break
		}
	}
	w, h := runtime.WindowGetSize(a.ctx)
	x := target.Size.Width - w - 24
	y := target.Size.Height - h - 72
	if x < 0 {
		x = 24
	}
	if y < 0 {
		y = 24
	}
	runtime.WindowSetPosition(a.ctx, x, y)
}

func (a *App) startWatcher() {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return
	}
	a.watcher = w
	_ = w.Add(a.dataDir)

	go func() {
		var timer *time.Timer
		for {
			select {
			case <-a.stopCh:
				if timer != nil {
					timer.Stop()
				}
				return
			case ev, ok := <-w.Events:
				if !ok {
					return
				}
				base := filepath.Base(ev.Name)
				if base != "state.json" && base != "config.json" {
					continue
				}
				if timer != nil {
					timer.Stop()
				}
				timer = time.AfterFunc(50*time.Millisecond, func() {
					a.emitSnapshot()
				})
			case <-w.Errors:
			}
		}
	}()
}

func (a *App) startTicker() {
	go func() {
		ticker := time.NewTicker(10 * time.Second)
		defer ticker.Stop()
		last := computeEffective(a.readState(), a.readConfig(), time.Now().UnixMilli())
		for {
			select {
			case <-a.stopCh:
				return
			case <-ticker.C:
				eff := computeEffective(a.readState(), a.readConfig(), time.Now().UnixMilli())
				if eff.State != last.State || eff.Detail != last.Detail || eff.Summary != last.Summary || eff.ActiveCount != last.ActiveCount {
					last = eff
					a.emitSnapshot()
				}
			}
		}
	}()
}

func (a *App) emitSnapshot() {
	if a.ctx == nil {
		return
	}
	snap := a.GetSnapshot()
	if a.mode == "pet" {
		a.mu.Lock()
		a.followCursor = snap.Config.FollowCursor
		a.mu.Unlock()
		runtime.WindowSetAlwaysOnTop(a.ctx, snap.Config.AlwaysOnTop)
		if !snap.Config.Visible {
			runtime.Quit(a.ctx)
			return
		}
	}
	runtime.EventsEmit(a.ctx, "pet:update", snap)
}

func (a *App) readConfig() PetConfig {
	cfg := defaultConfig()
	raw, err := os.ReadFile(filepath.Join(a.dataDir, "config.json"))
	if err != nil {
		return cfg
	}
	_ = json.Unmarshal(raw, &cfg)
	if cfg.Scale <= 0 {
		cfg.Scale = 2.0
	} else if cfg.Scale < 0.5 {
		cfg.Scale = 0.5
	} else if cfg.Scale > 3.0 {
		cfg.Scale = 3.0
	}
	if cfg.SleepAfterSec < 10 {
		cfg.SleepAfterSec = 180
	}
	if cfg.PetID == "" {
		cfg.PetID = "agy-arch"
	}
	if cfg.Language == "" {
		cfg.Language = "auto"
	}
	return cfg
}

func (a *App) writeConfig(cfg PetConfig) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	_ = os.MkdirAll(a.dataDir, 0o755)
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	target := filepath.Join(a.dataDir, "config.json")
	tmp := filepath.Join(a.dataDir, fmt.Sprintf("config.json.%d.tmp", time.Now().UnixNano()))
	if err := os.WriteFile(tmp, append(data, '\n'), 0o644); err != nil {
		return err
	}
	var lastErr error
	for attempt := 0; attempt < 5; attempt++ {
		if err := os.Rename(tmp, target); err == nil {
			return nil
		} else {
			lastErr = err
			time.Sleep(15 * time.Millisecond)
		}
	}
	_ = os.Remove(tmp)
	return lastErr
}

func (a *App) readState() StateFile {
	var st StateFile
	raw, err := os.ReadFile(filepath.Join(a.dataDir, "state.json"))
	if err != nil {
		return StateFile{Version: 1, Conversations: map[string]ConversationState{}}
	}
	if err := json.Unmarshal(raw, &st); err != nil {
		return StateFile{Version: 1, Conversations: map[string]ConversationState{}}
	}
	return st
}

func statePriority(s string) int {
	switch s {
	case "needs_input":
		return 1
	case "error":
		return 2
	case "working":
		return 3
	case "success":
		return 4
	case "idle":
		return 5
	case "sleeping":
		return 6
	default:
		return 99
	}
}

func computeEffective(st StateFile, cfg PetConfig, nowMs int64) EffectiveState {
	sleepAfterMs := int64(cfg.SleepAfterSec) * 1000
	const activeWindowMs = 30 * 60 * 1000
	const successExpireMs = 30 * 1000

	type candidate struct {
		eff      EffectiveState
		priority int
	}
	var cands []candidate

	for _, entry := range st.Conversations {
		age := nowMs - entry.UpdatedAt
		if age > activeWindowMs {
			continue
		}
		effState := entry.State
		detail := entry.Detail
		if effState == "" {
			effState = "idle"
		}
		if effState == "success" && age > successExpireMs {
			effState = "idle"
			detail = "idle"
		}
		if effState == "idle" && age > sleepAfterMs {
			effState = "sleeping"
			detail = "sleeping"
		}
		summary := ""
		if effState == "working" || effState == "needs_input" {
			summary = entry.Summary
		}
		cands = append(cands, candidate{
			eff: EffectiveState{
				State:     effState,
				Detail:    detail,
				LastTool:  entry.LastTool,
				Summary:   summary,
				UpdatedAt: entry.UpdatedAt,
			},
			priority: statePriority(effState),
		})
	}

	if len(cands) == 0 {
		sleeping := st.UpdatedAt == 0 || (nowMs-st.UpdatedAt) > sleepAfterMs
		if sleeping {
			return EffectiveState{State: "sleeping", Detail: "sleeping", UpdatedAt: st.UpdatedAt}
		}
		return EffectiveState{State: "idle", Detail: "idle", UpdatedAt: st.UpdatedAt}
	}

	sort.Slice(cands, func(i, j int) bool {
		if cands[i].priority != cands[j].priority {
			return cands[i].priority < cands[j].priority
		}
		return cands[i].eff.UpdatedAt > cands[j].eff.UpdatedAt
	})

	activeCount := 0
	for _, c := range cands {
		if c.eff.State == "working" || c.eff.State == "needs_input" || c.eff.State == "error" {
			activeCount++
		}
	}
	top := cands[0].eff
	top.ActiveCount = activeCount
	return top
}

func scanPets(dirPath, source string) []PetManifest {
	entries, err := os.ReadDir(dirPath)
	if err != nil {
		return nil
	}
	var out []PetManifest
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		petDir := filepath.Join(dirPath, e.Name())
		raw, err := os.ReadFile(filepath.Join(petDir, "pet.json"))
		if err != nil {
			continue
		}
		var m PetManifest
		if err := json.Unmarshal(raw, &m); err != nil {
			continue
		}
		if m.ID == "" {
			m.ID = e.Name()
		}
		if m.Name == "" {
			m.Name = m.ID
		}
		if m.Mode == "" {
			if len(m.States) > 0 {
				m.Mode = "spritesheet"
			} else {
				m.Mode = "single"
			}
		}
		m.Source = source
		m.Dir = petDir
		out = append(out, m)
	}
	return out
}

const maxImageFileBytes = 25 * 1024 * 1024

var validPetIDPattern = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$`)

func isValidPetID(id string) bool {
	return id != "" && validPetIDPattern.MatchString(id)
}

func safeJoinUnder(baseDir, rel string) (string, bool) {
	if rel == "" || strings.ContainsRune(rel, 0) || filepath.IsAbs(rel) {
		return "", false
	}
	normalized := strings.ReplaceAll(rel, "\\", "/")
	if strings.HasPrefix(normalized, "/") || filepath.IsAbs(normalized) {
		return "", false
	}
	absBase, err := filepath.Abs(baseDir)
	if err != nil {
		return "", false
	}
	absTarget, err := filepath.Abs(filepath.Join(absBase, filepath.FromSlash(normalized)))
	if err != nil {
		return "", false
	}
	relCheck, err := filepath.Rel(absBase, absTarget)
	if err != nil || relCheck == "." || relCheck == ".." || strings.HasPrefix(relCheck, ".."+string(filepath.Separator)) || filepath.IsAbs(relCheck) {
		return "", false
	}
	return absTarget, true
}

func isAllowedImageExt(ext string) bool {
	switch strings.ToLower(ext) {
	case ".png", ".webp", ".gif", ".jpg", ".jpeg":
		return true
	default:
		return false
	}
}

func atomicWriteFile(target string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(target)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp := filepath.Join(dir, fmt.Sprintf("%s.%d.tmp", filepath.Base(target), time.Now().UnixNano()))
	if err := os.WriteFile(tmp, data, perm); err != nil {
		return err
	}
	var lastErr error
	for attempt := 0; attempt < 5; attempt++ {
		if err := os.Rename(tmp, target); err == nil {
			return nil
		} else {
			lastErr = err
			time.Sleep(15 * time.Millisecond)
		}
	}
	_ = os.Remove(tmp)
	return lastErr
}

func encodeFileDataURL(filePath string) string {
	info, err := os.Stat(filePath)
	if err != nil || !info.Mode().IsRegular() || info.Size() > maxImageFileBytes {
		return ""
	}
	raw, err := os.ReadFile(filePath)
	if err != nil {
		return ""
	}
	ext := strings.ToLower(filepath.Ext(filePath))
	mime := "image/png"
	switch ext {
	case ".jpg", ".jpeg":
		mime = "image/jpeg"
	case ".webp":
		mime = "image/webp"
	case ".gif":
		mime = "image/gif"
	case ".svg":
		mime = "image/svg+xml"
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(raw)
}

func (a *App) loadAllPets() []PetManifest {
	petMap := map[string]PetManifest{}
	for _, p := range scanPets(a.assetsDir, "builtin") {
		petMap[p.ID] = p
	}
	for _, p := range scanPets(filepath.Join(a.dataDir, "pets"), "custom") {
		petMap[p.ID] = p
	}
	var list []PetManifest
	for _, p := range petMap {
		list = append(list, p)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].Source != list[j].Source {
			return list[i].Source == "builtin"
		}
		if list[i].Source == "builtin" {
			if list[i].ID == "agy-arch" {
				return true
			}
			if list[j].ID == "agy-arch" {
				return false
			}
		}
		return list[i].ID < list[j].ID
	})
	return list
}

func (a *App) encodeFileDataURLCached(filePath string) string {
	info, err := os.Stat(filePath)
	if err != nil {
		return ""
	}
	modTime := info.ModTime().UnixNano()
	size := info.Size()

	a.cacheMu.RLock()
	if entry, ok := a.dataURLCache[filePath]; ok && entry.modTime == modTime && entry.size == size {
		a.cacheMu.RUnlock()
		return entry.url
	}
	a.cacheMu.RUnlock()

	url := encodeFileDataURL(filePath)
	if url != "" {
		a.cacheMu.Lock()
		if a.dataURLCache == nil {
			a.dataURLCache = make(map[string]cachedDataURL)
		}
		a.dataURLCache[filePath] = cachedDataURL{modTime: modTime, size: size, url: url}
		a.cacheMu.Unlock()
	}
	return url
}

func (a *App) hydratePet(p PetManifest) *PetManifest {
	copyPet := p
	if copyPet.Mode == "single" && copyPet.Image != "" {
		if safePath, ok := safeJoinUnder(copyPet.Dir, copyPet.Image); ok {
			copyPet.ImageURL = a.encodeFileDataURLCached(safePath)
		}
	}
	if len(copyPet.States) > 0 {
		hydrated := map[string]SpriteStateSpec{}
		for k, spec := range copyPet.States {
			if safePath, ok := safeJoinUnder(copyPet.Dir, spec.Sprite); ok {
				spec.DataURL = a.encodeFileDataURLCached(safePath)
			}
			hydrated[k] = spec
		}
		copyPet.States = hydrated
	}
	return &copyPet
}

func (a *App) GetSnapshot() Snapshot {
	cfg := a.readConfig()
	st := a.readState()
	eff := computeEffective(st, cfg, time.Now().UnixMilli())
	allPets := a.loadAllPets()

	includeSummaries := a.mode != "pet"
	var summaries []PetSummary
	var active *PetManifest
	for _, p := range allPets {
		if includeSummaries {
			thumb := ""
			thumbFrames := 1
			if p.Mode == "single" && p.Image != "" {
				if safePath, ok := safeJoinUnder(p.Dir, p.Image); ok {
					thumb = a.encodeFileDataURLCached(safePath)
				}
			} else if spec, ok := p.States["idle"]; ok {
				if safePath, ok := safeJoinUnder(p.Dir, spec.Sprite); ok {
					thumb = a.encodeFileDataURLCached(safePath)
				}
				if spec.Frames > 1 {
					thumbFrames = spec.Frames
				}
			}
			summaries = append(summaries, PetSummary{
				ID:          p.ID,
				Name:        p.Name,
				Mode:        p.Mode,
				Source:      p.Source,
				ThumbURL:    thumb,
				ThumbFrames: thumbFrames,
			})
		}
		if p.ID == cfg.PetID {
			active = a.hydratePet(p)
		}
	}
	if active == nil && len(allPets) > 0 {
		active = a.hydratePet(allPets[0])
	}

	return Snapshot{
		Effective: eff,
		Config:    cfg,
		ActivePet: active,
		Pets:      summaries,
	}
}

func (a *App) SelectPet(id string) Snapshot {
	cfg := a.readConfig()
	cfg.PetID = id
	_ = a.writeConfig(cfg)
	snap := a.GetSnapshot()
	runtime.EventsEmit(a.ctx, "pet:update", snap)
	return snap
}

func (a *App) SetScale(v float64) {
	if v < 0.5 {
		v = 0.5
	} else if v > 3.0 {
		v = 3.0
	}
	cfg := a.readConfig()
	cfg.Scale = float64(int(v*100+0.5)) / 100
	_ = a.writeConfig(cfg)
}

func (a *App) UpdateConfig(patch map[string]interface{}) Snapshot {
	cfg := a.readConfig()
	if v, ok := patch["scale"].(float64); ok {
		if v < 0.5 {
			v = 0.5
		} else if v > 3.0 {
			v = 3.0
		}
		cfg.Scale = float64(int(v*100+0.5)) / 100
	}
	if v, ok := patch["showBubble"].(bool); ok {
		cfg.ShowBubble = v
	}
	if v, ok := patch["followCursor"].(bool); ok {
		cfg.FollowCursor = v
		a.mu.Lock()
		a.followCursor = v
		a.mu.Unlock()
	}
	if v, ok := patch["alwaysOnTop"].(bool); ok {
		cfg.AlwaysOnTop = v
		if a.mode == "pet" {
			runtime.WindowSetAlwaysOnTop(a.ctx, v)
		}
	}
	if v, ok := patch["petPickerCollapsed"].(bool); ok {
		cfg.PetPickerCollapsed = v
	}
	if v, ok := patch["language"].(string); ok {
		switch v {
		case "auto", "ko", "en", "ja", "zh":
			cfg.Language = v
		}
	}
	_ = a.writeConfig(cfg)
	snap := a.GetSnapshot()
	runtime.EventsEmit(a.ctx, "pet:update", snap)
	return snap
}

func (a *App) ResizeAnchored(newW, newH int) {
	if a.ctx == nil || newW < 36 || newH < 36 {
		return
	}
	oldW, oldH := runtime.WindowGetSize(a.ctx)
	if oldW == newW && oldH == newH {
		return
	}
	if oldL, _, oldR, oldB, ok := getWindowRectAbsolute("Agy Pet"); ok {
		oldCenterX := (oldL + oldR) / 2
		oldBottomY := oldB
		runtime.WindowSetSize(a.ctx, newW, newH)
		if newL, newT, newR, newB, ok2 := getWindowRectAbsolute("Agy Pet"); ok2 {
			newX := oldCenterX - (newR-newL)/2
			newY := oldBottomY - (newB - newT)
			setWindowPosAbsolute(a.ctx, "Agy Pet", newX, newY)
			return
		}
	}
	x, y := runtime.WindowGetPosition(a.ctx)
	newX := x + (oldW-newW)/2
	newY := y + (oldH - newH)
	runtime.WindowSetSize(a.ctx, newW, newH)
	setWindowPosAbsolute(a.ctx, "Agy Pet", newX, newY)
}

func (a *App) SavePosition() {
	if a.ctx == nil {
		return
	}
	var x, y int
	if left, top, _, _, ok := getWindowRectAbsolute("Agy Pet"); ok {
		x, y = left, top
	} else {
		x, y = runtime.WindowGetPosition(a.ctx)
	}
	cfg := a.readConfig()
	cfg.Position = Position{X: x, Y: y}
	_ = a.writeConfig(cfg)
}

func (a *App) GetBootMode() map[string]string {
	return map[string]string{
		"mode": a.mode,
		"tab":  a.initialTab,
	}
}

func (a *App) OpenPanel(tab string) {
	if tab != "usage" && tab != "settings" {
		tab = "settings"
	}
	exe, err := os.Executable()
	if err != nil {
		return
	}
	var anchorX, anchorY int
	if left, top, right, _, ok := getWindowRectAbsolute("Agy Pet"); ok {
		anchorX = (left + right) / 2
		anchorY = top
	} else {
		x, y := runtime.WindowGetPosition(a.ctx)
		w, _ := runtime.WindowGetSize(a.ctx)
		anchorX = x + w/2
		anchorY = y
	}
	cmd := exec.Command(
		exe,
		"--mode", "panel",
		"--tab", tab,
		"--data-dir", a.dataDir,
		"--assets-dir", a.assetsDir,
		"--anchor-x", strconv.Itoa(anchorX),
		"--anchor-y", strconv.Itoa(anchorY),
	)
	_ = cmd.Start()
}

func (a *App) PickPetImage() (map[string]string, error) {
	if a.ctx == nil {
		return nil, fmt.Errorf("app not ready")
	}
	runtime.WindowSetAlwaysOnTop(a.ctx, false)
	defer runtime.WindowSetAlwaysOnTop(a.ctx, true)

	selected, err := runtime.OpenFileDialog(a.ctx, runtime.OpenDialogOptions{
		Title: "커스텀 펫 이미지 선택",
		Filters: []runtime.FileFilter{
			{DisplayName: "Images (*.png;*.webp;*.gif;*.jpg)", Pattern: "*.png;*.webp;*.gif;*.jpg;*.jpeg"},
		},
	})
	if err != nil || selected == "" {
		return map[string]string{"cancelled": "true"}, err
	}

	base := filepath.Base(selected)
	suggested := strings.TrimSuffix(base, filepath.Ext(base))
	previewURL := encodeFileDataURL(selected)
	detectedType := "single"
	detectedInfo := "단일 이미지"
	detectedRows := "0"
	detectedFrames := "0"

	if img, decErr := decodeImageFile(selected); decErr == nil {
		rows := detectSpriteGrid(img)
		if isSpriteSheetGrid(rows) {
			detectedType = "spritesheet"
			totalFrames := countTotalFrames(rows)
			detectedRows = strconv.Itoa(len(rows))
			detectedFrames = strconv.Itoa(totalFrames)
			detectedInfo = fmt.Sprintf("스프라이트 시트 감지 (%d행 · %d프레임)", len(rows), totalFrames)
			if cropPreview := extractPreviewDataURL(img, rows); cropPreview != "" {
				previewURL = cropPreview
			}
		}
	}

	return map[string]string{
		"path":           selected,
		"suggestedName":  suggested,
		"previewUrl":     previewURL,
		"detectedType":   detectedType,
		"detectedInfo":   detectedInfo,
		"detectedRows":   detectedRows,
		"detectedFrames": detectedFrames,
	}, nil
}

var petIDSanitizer = regexp.MustCompile(`[^a-z0-9-]+`)

func (a *App) SaveCustomPet(name, srcPath string) (Snapshot, error) {
	if srcPath == "" {
		return a.GetSnapshot(), fmt.Errorf("이미지 경로가 비어 있습니다")
	}
	cleanName := strings.TrimSpace(name)
	if cleanName == "" {
		cleanName = strings.TrimSuffix(filepath.Base(srcPath), filepath.Ext(srcPath))
	}
	id := strings.ToLower(cleanName)
	id = petIDSanitizer.ReplaceAllString(id, "-")
	id = strings.Trim(id, "-")
	if id == "" {
		id = fmt.Sprintf("custom-%d", time.Now().Unix())
	}

	if !isValidPetID(id) {
		return a.GetSnapshot(), fmt.Errorf("invalid pet id: %s", id)
	}
	petsBaseDir := filepath.Join(a.dataDir, "pets")
	petDir, ok := safeJoinUnder(petsBaseDir, id)
	if !ok {
		return a.GetSnapshot(), fmt.Errorf("invalid pet directory for id: %s", id)
	}
	if err := os.MkdirAll(petDir, 0o755); err != nil {
		return a.GetSnapshot(), err
	}

	const displaySize = 48
	const spritePx = 128
	var manifest map[string]interface{}

	if img, decErr := decodeImageFile(srcPath); decErr == nil {
		rows := detectSpriteGrid(img)
		if isSpriteSheetGrid(rows) {
			mapping := mapRowsToStates(rows)
			statesMap := map[string]interface{}{}
			usedRows := map[int]bool{}
			for stateName, spec := range mapping {
				row := rows[spec.RowIdx]
				usedRows[spec.RowIdx] = true
				stripBytes, stripErr := buildRowStripPNG(img, row.Frames, spritePx, spritePx)
				if stripErr != nil {
					continue
				}
				spriteFile := stateName + ".png"
				if writeErr := os.WriteFile(filepath.Join(petDir, spriteFile), stripBytes, 0o644); writeErr != nil {
					continue
				}
				statesMap[stateName] = map[string]interface{}{
					"sprite": spriteFile,
					"frames": len(row.Frames),
					"fps":    spec.FPS,
				}
			}

			idleMotions := []string{"idle"}
			for _, name := range []string{"walk_left", "walk_right", "success"} {
				if _, ok := statesMap[name]; ok {
					idleMotions = append(idleMotions, name)
				}
			}
			for idx, row := range rows {
				if idx == 0 || usedRows[idx] {
					continue
				}
				stripBytes, stripErr := buildRowStripPNG(img, row.Frames, spritePx, spritePx)
				if stripErr != nil {
					continue
				}
				key := fmt.Sprintf("motion_%d", idx)
				spriteFile := key + ".png"
				if writeErr := os.WriteFile(filepath.Join(petDir, spriteFile), stripBytes, 0o644); writeErr != nil {
					continue
				}
				statesMap[key] = map[string]interface{}{
					"sprite": spriteFile,
					"frames": len(row.Frames),
					"fps":    6,
				}
				idleMotions = append(idleMotions, key)
			}

			if len(statesMap) > 0 {
				manifest = map[string]interface{}{
					"id":          id,
					"name":        cleanName,
					"mode":        "spritesheet",
					"frameWidth":  displaySize,
					"frameHeight": displaySize,
					"states":      statesMap,
					"idleMotions": idleMotions,
				}
			}
		}
	}

	if manifest == nil {
		ext := strings.ToLower(filepath.Ext(srcPath))
		if ext == "" {
			ext = ".png"
		}
		if !isAllowedImageExt(ext) {
			return a.GetSnapshot(), fmt.Errorf("unsupported image format: %s", ext)
		}
		targetFile := "pet" + ext
		dstPath := filepath.Join(petDir, targetFile)

		in, err := os.Open(srcPath)
		if err != nil {
			return a.GetSnapshot(), err
		}
		defer in.Close()

		out, err := os.Create(dstPath)
		if err != nil {
			return a.GetSnapshot(), err
		}
		if _, err := io.Copy(out, in); err != nil {
			out.Close()
			return a.GetSnapshot(), err
		}
		out.Close()

		manifest = map[string]interface{}{
			"id":          id,
			"name":        cleanName,
			"mode":        "single",
			"image":       targetFile,
			"frameWidth":  displaySize,
			"frameHeight": displaySize,
		}
	}
	raw, _ := json.MarshalIndent(manifest, "", "  ")
	if err := atomicWriteFile(filepath.Join(petDir, "pet.json"), append(raw, '\n'), 0o644); err != nil {
		return a.GetSnapshot(), err
	}

	cfg := a.readConfig()
	cfg.PetID = id
	_ = a.writeConfig(cfg)

	snap := a.GetSnapshot()
	runtime.EventsEmit(a.ctx, "pet:update", snap)
	return snap, nil
}

func (a *App) RenameCustomPet(id, newName string) (Snapshot, error) {
	trimmed := strings.TrimSpace(newName)
	if id == "" || trimmed == "" {
		return a.GetSnapshot(), nil
	}
	if !isValidPetID(id) {
		return a.GetSnapshot(), fmt.Errorf("invalid pet id: %s", id)
	}
	petDir, ok := safeJoinUnder(filepath.Join(a.dataDir, "pets"), id)
	if !ok {
		return a.GetSnapshot(), fmt.Errorf("invalid pet directory for id: %s", id)
	}
	manifestPath := filepath.Join(petDir, "pet.json")
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		return a.GetSnapshot(), err
	}
	var doc map[string]interface{}
	if err := json.Unmarshal(raw, &doc); err != nil {
		return a.GetSnapshot(), err
	}
	doc["name"] = trimmed
	out, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return a.GetSnapshot(), err
	}
	if err := atomicWriteFile(manifestPath, append(out, '\n'), 0o644); err != nil {
		return a.GetSnapshot(), err
	}
	snap := a.GetSnapshot()
	runtime.EventsEmit(a.ctx, "pet:update", snap)
	return snap, nil
}

func (a *App) DeleteCustomPet(id string) (Snapshot, error) {
	if id == "" {
		return a.GetSnapshot(), nil
	}
	if !isValidPetID(id) {
		return a.GetSnapshot(), fmt.Errorf("invalid pet id: %s", id)
	}
	petDir, ok := safeJoinUnder(filepath.Join(a.dataDir, "pets"), id)
	if !ok {
		return a.GetSnapshot(), fmt.Errorf("invalid pet directory for id: %s", id)
	}
	if err := os.RemoveAll(petDir); err != nil {
		return a.GetSnapshot(), err
	}

	prefix := petDir + string(filepath.Separator)
	a.cacheMu.Lock()
	for k := range a.dataURLCache {
		if k == petDir || strings.HasPrefix(k, prefix) {
			delete(a.dataURLCache, k)
		}
	}
	a.cacheMu.Unlock()

	cfg := a.readConfig()
	if cfg.PetID == id {
		cfg.PetID = "agy-arch"
		_ = a.writeConfig(cfg)
	}
	snap := a.GetSnapshot()
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "pet:update", snap)
	}
	return snap, nil
}

func (a *App) ClosePanel() {
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
}

func (a *App) Hide() {
	cfg := a.readConfig()
	cfg.Visible = false
	_ = a.writeConfig(cfg)
	runtime.Quit(a.ctx)
}
