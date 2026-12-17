package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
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
	PetID         string   `json:"petId"`
	Visible       bool     `json:"visible"`
	AutoLaunch    bool     `json:"autoLaunch"`
	AlwaysOnTop   bool     `json:"alwaysOnTop"`
	Scale         int      `json:"scale"`
	ShowBubble    bool     `json:"showBubble"`
	SleepAfterSec int      `json:"sleepAfterSec"`
	Position      Position `json:"position"`
}

type ConversationState struct {
	State     string `json:"state"`
	Detail    string `json:"detail"`
	LastTool  string `json:"lastTool"`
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
	Source      string                     `json:"source"`
	Dir         string                     `json:"-"`
}

type PetSummary struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Mode   string `json:"mode"`
	Source string `json:"source"`
}

type Snapshot struct {
	Effective EffectiveState `json:"effective"`
	Config    PetConfig      `json:"config"`
	ActivePet *PetManifest   `json:"activePet"`
	Pets      []PetSummary   `json:"pets"`
}

type App struct {
	ctx       context.Context
	dataDir   string
	assetsDir string
	parentPID int
	mu        sync.Mutex
	watcher   *fsnotify.Watcher
	stopCh    chan struct{}
}

func NewApp(dataDir, assetsDir string, parentPID int) *App {
	return &App{
		dataDir:   dataDir,
		assetsDir: assetsDir,
		parentPID: parentPID,
		stopCh:    make(chan struct{}),
	}
}

func defaultConfig() PetConfig {
	return PetConfig{
		PetID:         "pixel-bot",
		Visible:       true,
		AutoLaunch:    true,
		AlwaysOnTop:   true,
		Scale:         2,
		ShowBubble:    true,
		SleepAfterSec: 180,
		Position:      Position{X: -1, Y: -1},
	}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	_ = os.MkdirAll(a.dataDir, 0o755)
	_ = os.WriteFile(filepath.Join(a.dataDir, "overlay.pid"), []byte(strconv.Itoa(os.Getpid())), 0o644)

	cfg := a.readConfig()
	if !cfg.Visible {
		cfg.Visible = true
		_ = a.writeConfig(cfg)
	}
	runtime.WindowSetAlwaysOnTop(ctx, cfg.AlwaysOnTop)
	if cfg.Position.X >= 0 && cfg.Position.Y >= 0 {
		runtime.WindowSetPosition(ctx, cfg.Position.X, cfg.Position.Y)
	} else {
		a.placeBottomRight()
	}

	a.startWatcher()
	a.startTicker()
	if a.parentPID > 0 {
		a.startParentWatchdog()
	}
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
	applyFloatingWindowStyle("Agy Pet")
}

func (a *App) bringToFront() {
	if a.ctx == nil {
		return
	}
	cfg := a.readConfig()
	if !cfg.Visible {
		cfg.Visible = true
		_ = a.writeConfig(cfg)
	}
	runtime.WindowShow(a.ctx)
	a.emitSnapshot()
}

func (a *App) shutdown(ctx context.Context) {
	close(a.stopCh)
	if a.watcher != nil {
		_ = a.watcher.Close()
	}
	if a.ctx != nil {
		x, y := runtime.WindowGetPosition(a.ctx)
		if x >= 0 && y >= 0 {
			cfg := a.readConfig()
			cfg.Position = Position{X: x, Y: y}
			_ = a.writeConfig(cfg)
		}
	}
	_ = os.Remove(filepath.Join(a.dataDir, "overlay.pid"))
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
				return
			case ev, ok := <-w.Events:
				if !ok {
					return
				}
				base := filepath.Base(ev.Name)
				if base != "state.json" && base != "config.json" && !strings.HasSuffix(base, ".json") {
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
		for {
			select {
			case <-a.stopCh:
				return
			case <-ticker.C:
				a.emitSnapshot()
			}
		}
	}()
}

func (a *App) emitSnapshot() {
	if a.ctx == nil {
		return
	}
	snap := a.GetSnapshot()
	runtime.WindowSetAlwaysOnTop(a.ctx, snap.Config.AlwaysOnTop)
	if !snap.Config.Visible {
		runtime.Quit(a.ctx)
		return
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
	if cfg.Scale < 1 || cfg.Scale > 3 {
		cfg.Scale = 2
	}
	if cfg.SleepAfterSec < 10 {
		cfg.SleepAfterSec = 180
	}
	if cfg.PetID == "" {
		cfg.PetID = "pixel-bot"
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
	tmp := filepath.Join(a.dataDir, fmt.Sprintf("config.json.%d.tmp", time.Now().UnixNano()))
	if err := os.WriteFile(tmp, append(data, '\n'), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(a.dataDir, "config.json"))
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
		cands = append(cands, candidate{
			eff: EffectiveState{
				State:     effState,
				Detail:    detail,
				LastTool:  entry.LastTool,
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

func encodeFileDataURL(filePath string) string {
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
		return list[i].ID < list[j].ID
	})
	return list
}

func (a *App) hydratePet(p PetManifest) *PetManifest {
	copyPet := p
	if copyPet.Mode == "single" && copyPet.Image != "" {
		copyPet.ImageURL = encodeFileDataURL(filepath.Join(copyPet.Dir, copyPet.Image))
	}
	if len(copyPet.States) > 0 {
		hydrated := map[string]SpriteStateSpec{}
		for k, spec := range copyPet.States {
			spec.DataURL = encodeFileDataURL(filepath.Join(copyPet.Dir, spec.Sprite))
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

	var summaries []PetSummary
	var active *PetManifest
	for _, p := range allPets {
		summaries = append(summaries, PetSummary{
			ID:     p.ID,
			Name:   p.Name,
			Mode:   p.Mode,
			Source: p.Source,
		})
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

func (a *App) UpdateConfig(patch map[string]interface{}) Snapshot {
	cfg := a.readConfig()
	if v, ok := patch["scale"].(float64); ok && v >= 1 && v <= 3 {
		cfg.Scale = int(v)
	}
	if v, ok := patch["showBubble"].(bool); ok {
		cfg.ShowBubble = v
	}
	if v, ok := patch["alwaysOnTop"].(bool); ok {
		cfg.AlwaysOnTop = v
		runtime.WindowSetAlwaysOnTop(a.ctx, v)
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
	x, y := runtime.WindowGetPosition(a.ctx)
	newX := x + (oldW-newW)/2
	newY := y + (oldH - newH)
	if newX < 0 {
		newX = 0
	}
	if newY < 0 {
		newY = 0
	}
	runtime.WindowSetSize(a.ctx, newW, newH)
	runtime.WindowSetPosition(a.ctx, newX, newY)
}

func (a *App) SavePosition() {
	if a.ctx == nil {
		return
	}
	x, y := runtime.WindowGetPosition(a.ctx)
	if x >= 0 && y >= 0 {
		cfg := a.readConfig()
		cfg.Position = Position{X: x, Y: y}
		_ = a.writeConfig(cfg)
	}
}

func (a *App) Hide() {
	cfg := a.readConfig()
	cfg.Visible = false
	_ = a.writeConfig(cfg)
	runtime.Quit(a.ctx)
}
