package main

import (
	"embed"
	"flag"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/linux"
	"github.com/wailsapp/wails/v2/pkg/options/mac"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend
var assets embed.FS

func defaultDataDir() string {
	if env := os.Getenv("AGY_PET_DATA_DIR"); env != "" {
		return env
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".gemini", "config", "plugin-data", "agy-pet")
}

func defaultAssetsDir() string {
	exe, err := os.Executable()
	if err == nil {
		// Check ../assets/pets relative to bin/agy-pet-overlay
		candidate := filepath.Clean(filepath.Join(filepath.Dir(exe), "..", "assets", "pets"))
		if _, statErr := os.Stat(candidate); statErr == nil {
			return candidate
		}
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".gemini", "config", "plugins", "agy-pet", "assets", "pets")
}

func main() {
	dataDir := flag.String("data-dir", defaultDataDir(), "Plugin data directory")
	assetsDir := flag.String("assets-dir", defaultAssetsDir(), "Built-in pets directory")
	parentPID := flag.Int("parent-pid", 0, "Parent MCP server PID to watch; exit when parent exits")
	mode := flag.String("mode", "pet", "Run mode: pet or panel")
	tab := flag.String("tab", "usage", "Initial panel tab: usage or settings")
	anchorX := flag.Int("anchor-x", -1, "Anchor X for panel mode")
	anchorY := flag.Int("anchor-y", -1, "Anchor Y for panel mode")
	flag.Parse()

	app := NewApp(*dataDir, *assetsDir, *parentPID, *mode, *tab, *anchorX, *anchorY)

	if *mode == "panel" {
		err := wails.Run(&options.App{
			Title:            "Agy Pet Panel",
			Width:            340,
			Height:           496,
			MinWidth:         320,
			MinHeight:        360,
			DisableResize:    false,
			Frameless:        true,
			AlwaysOnTop:      true,
			BackgroundColour: &options.RGBA{R: 18, G: 18, B: 21, A: 255},
			AssetServer: &assetserver.Options{
				Assets: assets,
			},
			OnStartup:  app.startup,
			OnDomReady: app.domReady,
			OnShutdown: app.shutdown,
			SingleInstanceLock: &options.SingleInstanceLock{
				UniqueId: "com.agy-pet.overlay.panel",
				OnSecondInstanceLaunch: func(secondInstanceData options.SecondInstanceData) {
					app.bringToFront()
				},
			},
			Bind: []interface{}{
				app,
			},
			Windows: &windows.Options{
				DisableWindowIcon: true,
			},
		})
		if err != nil {
			println("Error:", err.Error())
		}
		return
	}

	err := wails.Run(&options.App{
		Title:             "Agy Pet",
		Width:             80,
		Height:            80,
		MinWidth:          36,
		MinHeight:         36,
		DisableResize:     true,
		Frameless:         true,
		AlwaysOnTop:       true,
		StartHidden:       false,
		HideWindowOnClose: false,
		BackgroundColour:  &options.RGBA{R: 0, G: 0, B: 0, A: 0},
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		OnStartup:  app.startup,
		OnDomReady: app.domReady,
		OnShutdown: app.shutdown,
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "com.agy-pet.overlay.single-instance",
			OnSecondInstanceLaunch: func(secondInstanceData options.SecondInstanceData) {
				app.bringToFront()
			},
		},
		Bind: []interface{}{
			app,
		},
		Windows: &windows.Options{
			WebviewIsTransparent:              true,
			WindowIsTranslucent:               true,
			BackdropType:                      windows.None,
			DisableFramelessWindowDecorations: true,
			DisableWindowIcon:                 true,
		},
		Mac: &mac.Options{
			TitleBar:             mac.TitleBarHiddenInset(),
			WebviewIsTransparent: true,
			WindowIsTranslucent:  false,
		},
		Linux: &linux.Options{
			WindowIsTranslucent: true,
		},
	})

	if err != nil {
		println("Error:", err.Error())
	}
}
