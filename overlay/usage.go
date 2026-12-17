package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"time"
)

// TODO(future): Once Antigravity exposes a public plugin API for account quota
// (Weekly / 5-hour remaining % and reset countdowns), integrate it here without
// requiring the standalone `agy` CLI.

type ToolStat struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

type PeriodStats struct {
	Turns         int `json:"turns"`
	ToolCalls     int `json:"toolCalls"`
	Errors        int `json:"errors"`
	Sessions      int `json:"sessions"`
	ActiveMinutes int `json:"activeMinutes"`
}

type LocalStatsResult struct {
	Date                string      `json:"date"`
	Today               PeriodStats `json:"today"`
	Week                PeriodStats `json:"week"`
	ActiveConversations int         `json:"activeConversations"`
	TopTools            []ToolStat  `json:"topTools"`
	UpdatedAt           int64       `json:"updatedAt"`
}

type dayStatsFile struct {
	Turns        int            `json:"turns"`
	ToolCalls    int            `json:"toolCalls"`
	Errors       int            `json:"errors"`
	ActiveMs     int64          `json:"activeMs"`
	LastActiveAt int64          `json:"lastActiveAt"`
	Sessions     []string       `json:"sessions"`
	Tools        map[string]int `json:"tools"`
}

type statsFile struct {
	Version int                     `json:"version"`
	Days    map[string]dayStatsFile `json:"days"`
}

func (a *App) GetLocalStats() LocalStatsResult {
	now := time.Now()
	todayKey := now.Format("2006-01-02")

	var sf statsFile
	if raw, err := os.ReadFile(filepath.Join(a.dataDir, "stats.json")); err == nil {
		_ = json.Unmarshal(raw, &sf)
	}

	var today PeriodStats
	var topTools []ToolStat
	if d, ok := sf.Days[todayKey]; ok {
		today = PeriodStats{
			Turns:         d.Turns,
			ToolCalls:     d.ToolCalls,
			Errors:        d.Errors,
			Sessions:      len(d.Sessions),
			ActiveMinutes: int(d.ActiveMs / 60000),
		}
		for name, count := range d.Tools {
			topTools = append(topTools, ToolStat{Name: name, Count: count})
		}
		sort.Slice(topTools, func(i, j int) bool {
			if topTools[i].Count != topTools[j].Count {
				return topTools[i].Count > topTools[j].Count
			}
			return topTools[i].Name < topTools[j].Name
		})
		if len(topTools) > 4 {
			topTools = topTools[:4]
		}
	}

	var weekActiveMs int64
	var week PeriodStats
	for i := 0; i < 7; i++ {
		key := now.AddDate(0, 0, -i).Format("2006-01-02")
		if d, ok := sf.Days[key]; ok {
			week.Turns += d.Turns
			week.ToolCalls += d.ToolCalls
			week.Errors += d.Errors
			week.Sessions += len(d.Sessions)
			weekActiveMs += d.ActiveMs
		}
	}
	week.ActiveMinutes = int(weekActiveMs / 60000)

	st := a.readState()
	cfg := a.readConfig()
	eff := computeEffective(st, cfg, now.UnixMilli())

	return LocalStatsResult{
		Date:                todayKey,
		Today:               today,
		Week:                week,
		ActiveConversations: eff.ActiveCount,
		TopTools:            topTools,
		UpdatedAt:           now.UnixMilli(),
	}
}
