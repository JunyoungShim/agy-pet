package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

type UsageLimit struct {
	Label            string  `json:"label"`
	RemainingPercent float64 `json:"remainingPercent"`
	ResetText        string  `json:"resetText"`
}

type UsageGroup struct {
	Name   string       `json:"name"`
	Limits []UsageLimit `json:"limits"`
}

type UsageResult struct {
	Available bool         `json:"available"`
	Message   string       `json:"message,omitempty"`
	Groups    []UsageGroup `json:"groups,omitempty"`
	RawText   string       `json:"rawText,omitempty"`
	FetchedAt int64        `json:"fetchedAt"`
}

func (a *App) GetUsage(forceRefresh bool) UsageResult {
	a.usageMu.Lock()
	defer a.usageMu.Unlock()

	if !forceRefresh && a.usageCache != nil && time.Since(a.usageCacheAt) < 30*time.Second {
		return *a.usageCache
	}

	agyBin, err := exec.LookPath("agy")
	if err != nil {
		res := UsageResult{
			Available: false,
			Message:   "agy CLI(v1.5.22+)가 PATH에 설치되어 있지 않습니다. Antigravity 앱 우측 하단 모델 메뉴(View Usage) 또는 Settings > Models에서 확인하거나 agy CLI를 설치해 주세요.",
			FetchedAt: time.Now().UnixMilli(),
		}
		a.usageCache = &res
		a.usageCacheAt = time.Now()
		return res
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	cmd := exec.CommandContext(ctx, agyBin, "usage", "--json")
	hideCmdWindow(cmd)
	out, err := cmd.CombinedOutput()
	text := strings.TrimSpace(string(out))

	if err != nil {
		res := UsageResult{
			Available: false,
			Message:   fmt.Sprintf("사용량 조회 실패: %v", err),
			RawText:   text,
			FetchedAt: time.Now().UnixMilli(),
		}
		return res
	}

	groups := parseUsageJSON(text)
	res := UsageResult{
		Available: true,
		Groups:    groups,
		RawText:   text,
		FetchedAt: time.Now().UnixMilli(),
	}
	if len(groups) == 0 && text != "" {
		res.Message = "사용량 데이터를 텍스트로 표시합니다."
	}
	a.usageCache = &res
	a.usageCacheAt = time.Now()
	return res
}

func parseUsageJSON(raw string) []UsageGroup {
	if raw == "" {
		return nil
	}
	var parsed interface{}
	if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
		return nil
	}

	groupMap := map[string][]UsageLimit{}
	var groupOrder []string

	addLimit := func(groupName string, lim UsageLimit) {
		if groupName == "" {
			groupName = "Antigravity Models"
		}
		if _, exists := groupMap[groupName]; !exists {
			groupOrder = append(groupOrder, groupName)
		}
		groupMap[groupName] = append(groupMap[groupName], lim)
	}

	var walk func(node interface{}, currentGroup string)
	walk = func(node interface{}, currentGroup string) {
		switch v := node.(type) {
		case []interface{}:
			for _, item := range v {
				walk(item, currentGroup)
			}
		case map[string]interface{}:
			grp := currentGroup
			for _, k := range []string{"group", "modelGroup", "model_group", "category", "title", "name"} {
				if s, ok := v[k].(string); ok && s != "" {
					if _, hasLimits := v["limits"]; hasLimits || v["quotas"] != nil || v["models"] != nil {
						grp = s
					}
				}
			}

			// Check if this map itself represents a limit row
			var pct *float64
			for _, k := range []string{"remainingPercent", "remaining_percent", "percentRemaining", "remaining", "leftPercent"} {
				if num, ok := toFloat(v[k]); ok {
					pct = &num
					break
				}
			}
			if pct != nil {
				label := firstString(v, "label", "limitName", "limit_name", "window", "type", "name")
				if label == "" {
					label = "Limit"
				}
				reset := firstString(v, "resetIn", "reset_in", "resetsIn", "resets_in", "resetTime", "reset_time", "resetAt", "reset_at")
				gName := firstString(v, "group", "modelGroup", "model_group", "category")
				if gName == "" {
					gName = grp
				}
				addLimit(gName, UsageLimit{
					Label:            label,
					RemainingPercent: *pct,
					ResetText:        reset,
				})
				return
			}

			for _, sub := range v {
				walk(sub, grp)
			}
		}
	}

	walk(parsed, "Antigravity Models")

	var groups []UsageGroup
	for _, name := range groupOrder {
		groups = append(groups, UsageGroup{
			Name:   name,
			Limits: groupMap[name],
		})
	}
	return groups
}

func firstString(m map[string]interface{}, keys ...string) string {
	for _, k := range keys {
		if s, ok := m[k].(string); ok && s != "" {
			return s
		}
	}
	return ""
}

func toFloat(val interface{}) (float64, bool) {
	switch n := val.(type) {
	case float64:
		if n >= 0 && n <= 1 {
			return n * 100, true
		}
		return n, true
	case int:
		return float64(n), true
	default:
		return 0, false
	}
}
