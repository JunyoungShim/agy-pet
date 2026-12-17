//go:build windows

package main

import (
	"os/exec"
	"runtime"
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
	procSetForegroundWin   = user32.NewProc("SetForegroundWindow")
	procCreatePopupMenu    = user32.NewProc("CreatePopupMenu")
	procAppendMenuW        = user32.NewProc("AppendMenuW")
	procTrackPopupMenu     = user32.NewProc("TrackPopupMenu")
	procDestroyMenu        = user32.NewProc("DestroyMenu")
	procGetCursorPos       = user32.NewProc("GetCursorPos")
	procGetAsyncKeyState   = user32.NewProc("GetAsyncKeyState")
	procCreateWindowExW    = user32.NewProc("CreateWindowExW")
	procDestroyWindow      = user32.NewProc("DestroyWindow")
	procPostMessageW       = user32.NewProc("PostMessageW")
	procDwmSetWindowAttr   = dwmapi.NewProc("DwmSetWindowAttribute")
	procOpenProcess        = kernel32.NewProc("OpenProcess")
	procGetExitCodeProcess = kernel32.NewProc("GetExitCodeProcess")
	procCloseHandle        = kernel32.NewProc("CloseHandle")
)

const (
	gwlExStyle = ^uintptr(19) // -20 (GWL_EXSTYLE)

	wsExToolWindow = uintptr(0x00000080)
	wsExAppWindow  = uintptr(0x00040000)
	wsExTopmost    = uintptr(0x00000008)
	wsPopup        = uintptr(0x80000000)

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

	mfString     = uintptr(0x00000000)
	tpmReturnCmd = uintptr(0x0100)
	tpmRightBtn  = uintptr(0x0002)
	tpmNoNotify  = uintptr(0x0080)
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

func showNativeContextMenu(title string) string {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	var pt winPoint
	procGetCursorPos.Call(uintptr(unsafe.Pointer(&pt)))

	className, _ := syscall.UTF16PtrFromString("STATIC")
	emptyTitle, _ := syscall.UTF16PtrFromString("")
	tmpHwnd, _, _ := procCreateWindowExW.Call(
		wsExToolWindow|wsExTopmost,
		uintptr(unsafe.Pointer(className)),
		uintptr(unsafe.Pointer(emptyTitle)),
		wsPopup,
		uintptr(pt.X),
		uintptr(pt.Y),
		0, 0, 0, 0, 0, 0,
	)
	if tmpHwnd == 0 {
		return ""
	}
	defer procDestroyWindow.Call(tmpHwnd)

	hMenu, _, _ := procCreatePopupMenu.Call()
	if hMenu == 0 {
		return ""
	}
	defer procDestroyMenu.Call(hMenu)

	usageLabel, _ := syscall.UTF16PtrFromString("활동 통계 (Stats)")
	settingsLabel, _ := syscall.UTF16PtrFromString("설정 (Settings)")

	procAppendMenuW.Call(hMenu, mfString, 1, uintptr(unsafe.Pointer(usageLabel)))
	procAppendMenuW.Call(hMenu, mfString, 2, uintptr(unsafe.Pointer(settingsLabel)))

	procShowWindow.Call(tmpHwnd, swShowNoActivate)
	procSetForegroundWin.Call(tmpHwnd)

	cmdID, _, _ := procTrackPopupMenu.Call(
		hMenu,
		tpmReturnCmd|tpmRightBtn|tpmNoNotify,
		uintptr(pt.X+8),
		uintptr(pt.Y+8),
		0,
		tmpHwnd,
		0,
	)
	procPostMessageW.Call(tmpHwnd, 0, 0, 0)

	switch cmdID {
	case 1:
		return "usage"
	case 2:
		return "settings"
	default:
		return ""
	}
}

func hideCmdWindow(cmd *exec.Cmd) {
	if cmd == nil {
		return
	}
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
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
