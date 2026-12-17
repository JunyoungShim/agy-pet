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
	flag.Parse()

	app := NewApp(*dataDir, *assetsDir, *parentPID)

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
