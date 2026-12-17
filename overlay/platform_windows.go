//go:build windows

package main

import (
	"context"
	"syscall"
	"unsafe"
)

var (
	user32                 = syscall.NewLazyDLL("user32.dll")
	dwmapi                 = syscall.NewLazyDLL("dwmapi.dll")
	kernel32               = syscall.NewLazyDLL("kernel32.dll")
	procFindWindowW        = user32.NewProc("FindWindowW")
	procGetWindowLongPtrW  = user32.NewProc("GetWindowLongPtrW")
	procSetWindowLongPtrW  = user32.NewProc("SetWindowLongPtrW")
	procSetWindowPos       = user32.NewProc("SetWindowPos")
	procShowWindow         = user32.NewProc("ShowWindow")
	procGetCursorPos       = user32.NewProc("GetCursorPos")
	procGetAsyncKeyState   = user32.NewProc("GetAsyncKeyState")
	procGetWindowRect      = user32.NewProc("GetWindowRect")
	procMonitorFromPoint   = user32.NewProc("MonitorFromPoint")
	procGetMonitorInfoW    = user32.NewProc("GetMonitorInfoW")
	procDwmSetWindowAttr   = dwmapi.NewProc("DwmSetWindowAttribute")
	procOpenProcess        = kernel32.NewProc("OpenProcess")
	procGetExitCodeProcess = kernel32.NewProc("GetExitCodeProcess")
	procCloseHandle        = kernel32.NewProc("CloseHandle")
)

const (
	gwlExStyle = ^uintptr(19) // -20 (GWL_EXSTYLE)

	wsExToolWindow = uintptr(0x00000080)
	wsExAppWindow  = uintptr(0x00040000)

	swHide           = uintptr(0)
	swShowNoActivate = uintptr(4)

	swpNoSize       = uintptr(0x0001)
	swpNoMove       = uintptr(0x0002)
	swpNoZOrder     = uintptr(0x0004)
	swpNoActivate   = uintptr(0x0010)
	swpFrameChanged = uintptr(0x0020)

	dwmwaWindowCornerPreference = uintptr(33)
	dwmwcpDoNotRound            = uint32(1)

	processQueryLimitedInfo = uintptr(0x1000)
	stillActive             = uint32(259)
)

type winPoint struct {
	X int32
	Y int32
}

func applyFloatingWindowStyle(title string) {
	titlePtr, err := syscall.UTF16PtrFromString(title)
	if err != nil {
		return
	}
	hwnd, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(titlePtr)))
	if hwnd == 0 {
		return
	}

	exStyle, _, _ := procGetWindowLongPtrW.Call(hwnd, gwlExStyle)
	newStyle := (exStyle &^ wsExAppWindow) | wsExToolWindow

	procShowWindow.Call(hwnd, swHide)
	procSetWindowLongPtrW.Call(hwnd, gwlExStyle, newStyle)
	procSetWindowPos.Call(
		hwnd,
		0,
		0, 0, 0, 0,
		swpNoMove|swpNoSize|swpNoZOrder|swpNoActivate|swpFrameChanged,
	)

	cornerPref := dwmwcpDoNotRound
	procDwmSetWindowAttr.Call(
		hwnd,
		dwmwaWindowCornerPreference,
		uintptr(unsafe.Pointer(&cornerPref)),
		unsafe.Sizeof(cornerPref),
	)

	procShowWindow.Call(hwnd, swShowNoActivate)
}

func isProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	handle, _, _ := procOpenProcess.Call(processQueryLimitedInfo, 0, uintptr(pid))
	if handle == 0 {
		return false
	}
	defer procCloseHandle.Call(handle)

	var exitCode uint32
	ret, _, _ := procGetExitCodeProcess.Call(handle, uintptr(unsafe.Pointer(&exitCode)))
	if ret == 0 {
		return false
	}
	return exitCode == stillActive
}

func getCursorPos() (int, int, bool) {
	var pt winPoint
	ret, _, _ := procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))
	if ret == 0 {
		return 0, 0, false
	}
	return int(pt.X), int(pt.Y), true
}

func isLeftMouseDown() bool {
	ret, _, _ := procGetAsyncKeyState.Call(uintptr(0x01)) // VK_LBUTTON
	return (ret & 0x8000) != 0
}

func setWindowPosAbsolute(ctx context.Context, title string, x, y int) {
	titlePtr, err := syscall.UTF16PtrFromString(title)
	if err != nil {
		return
	}
	hwnd, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(titlePtr)))
	if hwnd == 0 {
		return
	}
	procSetWindowPos.Call(
		hwnd,
		0,
		uintptr(int32(x)),
		uintptr(int32(y)),
		0,
		0,
		swpNoSize|swpNoZOrder|swpNoActivate,
	)
}

const monitorDefaultToNearest = uintptr(2)

type winRect struct {
	Left   int32
	Top    int32
	Right  int32
	Bottom int32
}

type monitorInfo struct {
	CbSize    uint32
	RcMonitor winRect
	RcWork    winRect
	DwFlags   uint32
}

func centerWindowOnPointMonitor(ctx context.Context, title string, anchorX, anchorY, w, h int) bool {
	pt := uintptr(uint64(uint32(anchorX)) | (uint64(uint32(anchorY)) << 32))
	hMon, _, _ := procMonitorFromPoint.Call(pt, monitorDefaultToNearest)
	if hMon == 0 {
		return false
	}
	var mi monitorInfo
	mi.CbSize = uint32(unsafe.Sizeof(mi))
	ret, _, _ := procGetMonitorInfoW.Call(hMon, uintptr(unsafe.Pointer(&mi)))
	if ret == 0 {
		return false
	}
	workW := int(mi.RcWork.Right - mi.RcWork.Left)
	workH := int(mi.RcWork.Bottom - mi.RcWork.Top)
	x := int(mi.RcWork.Left) + (workW-w)/2
	y := int(mi.RcWork.Top) + (workH-h)/2
	setWindowPosAbsolute(ctx, title, x, y)
	return true
}

func getWindowRectAbsolute(title string) (left, top, right, bottom int, ok bool) {
	titlePtr, err := syscall.UTF16PtrFromString(title)
	if err != nil {
		return 0, 0, 0, 0, false
	}
	hwnd, _, _ := procFindWindowW.Call(0, uintptr(unsafe.Pointer(titlePtr)))
	if hwnd == 0 {
		return 0, 0, 0, 0, false
	}
	var rc winRect
	ret, _, _ := procGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&rc)))
	if ret == 0 {
		return 0, 0, 0, 0, false
	}
	return int(rc.Left), int(rc.Top), int(rc.Right), int(rc.Bottom), true
}
