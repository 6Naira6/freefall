// freefall-input: tiny helper that moves the mouse, clicks, scrolls and types on macOS.
// Protocol: one JSON object per line on stdin, one JSON reply per line on stdout.
// Needs the Accessibility permission (System Settings > Privacy & Security > Accessibility).
import Foundation
import CoreGraphics
import ApplicationServices
import AppKit

setvbuf(stdout, nil, _IOLBF, 0)

let keyCodes: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11,
  "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21,
  "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31,
  "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42,
  ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "`": 50,
  "return": 36, "enter": 36, "tab": 48, "space": 49, "delete": 51, "backspace": 51,
  "escape": 53, "esc": 53, "forwarddelete": 117, "home": 115, "end": 119, "pageup": 116,
  "pagedown": 121, "left": 123, "right": 124, "down": 125, "up": 126,
  "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100,
  "f9": 101, "f10": 109, "f11": 103, "f12": 111,
]

let src = CGEventSource(stateID: .hidSystemState)

func post(_ e: CGEvent?) { e?.post(tap: .cghidEventTap) }

func mouse(_ type: CGEventType, _ p: CGPoint, _ button: CGMouseButton, clickState: Int64 = 1) {
  let e = CGEvent(mouseEventSource: src, mouseType: type, mouseCursorPosition: p, mouseButton: button)
  e?.setIntegerValueField(.mouseEventClickState, value: clickState)
  post(e)
}

func click(_ p: CGPoint, button: String, count: Int) {
  let (btn, down, up): (CGMouseButton, CGEventType, CGEventType) = {
    switch button {
    case "right": return (.right, .rightMouseDown, .rightMouseUp)
    case "middle": return (.center, .otherMouseDown, .otherMouseUp)
    default: return (.left, .leftMouseDown, .leftMouseUp)
    }
  }()
  mouse(.mouseMoved, p, btn)
  usleep(30_000)
  for i in 1...max(1, count) {
    mouse(down, p, btn, clickState: Int64(i))
    usleep(20_000)
    mouse(up, p, btn, clickState: Int64(i))
    usleep(40_000)
  }
}

func drag(_ a: CGPoint, _ b: CGPoint) {
  mouse(.mouseMoved, a, .left)
  usleep(40_000)
  mouse(.leftMouseDown, a, .left)
  let steps = 20
  for i in 1...steps {
    let t = CGFloat(i) / CGFloat(steps)
    mouse(.leftMouseDragged, CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t), .left)
    usleep(12_000)
  }
  mouse(.leftMouseUp, b, .left)
}

func typeText(_ text: String) {
  // One character per key event: many apps (Calculator, games, some web fields)
  // only read the first character of a multi-character event.
  for ch in text {
    if ch == "\n" || ch == "\r" { try? pressCombo("return"); usleep(8_000); continue }
    if ch == "\t" { try? pressCombo("tab"); usleep(8_000); continue }
    let units = Array(String(ch).utf16)
    for down in [true, false] {
      let e = CGEvent(keyboardEventSource: src, virtualKey: 0, keyDown: down)
      e?.keyboardSetUnicodeString(stringLength: units.count, unicodeString: units)
      e?.flags = []  // never inherit a held modifier (e.g. ⌥ from push-to-talk)
      post(e)
    }
    usleep(6_000)
  }
}

func pressCombo(_ combo: String) throws {
  var flags: CGEventFlags = []
  var key: CGKeyCode? = nil
  for raw in combo.lowercased().split(separator: "+").map({ $0.trimmingCharacters(in: .whitespaces) }) {
    switch raw {
    case "cmd", "command", "meta", "super": flags.insert(.maskCommand)
    case "shift": flags.insert(.maskShift)
    case "alt", "option", "opt": flags.insert(.maskAlternate)
    case "ctrl", "control": flags.insert(.maskControl)
    case "fn": flags.insert(.maskSecondaryFn)
    case "plus": key = 24
    default:
      guard let k = keyCodes[raw] else { throw NSError(domain: "key", code: 1, userInfo: [NSLocalizedDescriptionKey: "unknown key: \(raw)"]) }
      key = k
    }
  }
  guard let k = key else { throw NSError(domain: "key", code: 2, userInfo: [NSLocalizedDescriptionKey: "no key in combo: \(combo)"]) }
  let d = CGEvent(keyboardEventSource: src, virtualKey: k, keyDown: true); d?.flags = flags; post(d)
  usleep(15_000)
  let u = CGEvent(keyboardEventSource: src, virtualKey: k, keyDown: false); u?.flags = flags; post(u)
}

func scroll(_ p: CGPoint, dx: Int32, dy: Int32) {
  mouse(.mouseMoved, p, .left)
  usleep(20_000)
  // Positive dy from the agent means "scroll down"; CGEvent uses positive = up.
  let e = CGEvent(scrollWheelEvent2Source: src, units: .pixel, wheelCount: 2, wheel1: -dy, wheel2: -dx, wheel3: 0)
  post(e)
}

func reply(_ obj: [String: Any]) {
  if let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) {
    print(s)
  }
}

func num(_ v: Any?) -> CGFloat { (v as? NSNumber).map { CGFloat($0.doubleValue) } ?? 0 }

// ---------- Accessibility tree: the real buttons / fields / labels in the front window ----------
var lastElements: [AXUIElement] = []
var enabledPids = Set<pid_t>()

func axAttr(_ e: AXUIElement, _ name: String) -> AnyObject? {
  var v: AnyObject?
  return AXUIElementCopyAttributeValue(e, name as CFString, &v) == .success ? v : nil
}
func axString(_ e: AXUIElement, _ name: String) -> String? {
  guard let s = axAttr(e, name) as? String else { return nil }
  let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
  return t.isEmpty ? nil : t
}
func axFrame(_ e: AXUIElement) -> CGRect? {
  guard let pv = axAttr(e, kAXPositionAttribute), let sv = axAttr(e, kAXSizeAttribute) else { return nil }
  var p = CGPoint.zero, sz = CGSize.zero
  guard AXValueGetValue(pv as! AXValue, .cgPoint, &p), AXValueGetValue(sv as! AXValue, .cgSize, &sz) else { return nil }
  return CGRect(origin: p, size: sz)
}

let actionable: Set<String> = ["AXButton", "AXTextField", "AXTextArea", "AXCheckBox", "AXRadioButton", "AXPopUpButton",
  "AXMenuButton", "AXLink", "AXComboBox", "AXSlider", "AXDisclosureTriangle", "AXIncrementor", "AXMenuItem", "AXTab",
  "AXCell", "AXSearchField", "AXSecureTextField", "AXSwitch", "AXColorWell", "AXDateField"]
let readable: Set<String> = ["AXStaticText", "AXHeading", "AXImage"]
let containers: Set<String> = ["AXWindow", "AXGroup", "AXScrollArea", "AXSplitGroup", "AXToolbar", "AXTabGroup", "AXSheet",
  "AXLayoutArea", "AXLayoutItem", "AXList", "AXOutline", "AXTable", "AXRow", "AXColumn", "AXWebArea", "AXBrowser",
  "AXDrawer", "AXPopover", "AXSplitter", "AXUnknown", "AXGenericElement", "AXSection", "AXLandmarkMain", "AXLandmarkNavigation",
  "AXLandmarkBanner", "AXLandmarkContentInfo", "AXLandmarkSearch", "AXLandmarkComplementary", "AXForm", "AXArticle", "AXCell",
  "AXRadioGroup", "AXDocument", "AXMenu", "AXMenuBar", "AXApplication", "AXGrid", "AXDialog", "AXTextArea"]

func collectElements(maxCount: Int = 220, maxMs: Double = 450) -> [String: Any] {
  lastElements = []
  guard let app = frontApp() else { return ["ok": false, "error": "no front app"] }
  let pid = app.processIdentifier
  let appEl = AXUIElementCreateApplication(pid)
  AXUIElementSetMessagingTimeout(appEl, 0.25)
  if !enabledPids.contains(pid) {
    // Electron/Chromium apps (Claude, Slack, VS Code…) only build their tree when asked.
    AXUIElementSetAttributeValue(appEl, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    enabledPids.insert(pid)
  }
  var root: AXUIElement? = nil
  if let w = axAttr(appEl, kAXFocusedWindowAttribute) { root = (w as! AXUIElement) }
  else if let ws = axAttr(appEl, kAXWindowsAttribute) as? [AXUIElement], let w = ws.first { root = w }
  guard let rootEl = root else { return ["ok": true, "app": app.localizedName ?? "", "window": "", "elements": [[String: Any]]()] }
  let winFrame = axFrame(rootEl) ?? CGRect(x: -10000, y: -10000, width: 20000, height: 20000)
  let start = Date()
  var out: [[String: Any]] = []
  var queue: [(AXUIElement, Int)] = [(rootEl, 0)]
  var texts = 0
  var visited = 0
  while !queue.isEmpty && out.count < maxCount && visited < 4000 {
    if Date().timeIntervalSince(start) * 1000 > maxMs { break }
    let (el, depth) = queue.removeFirst()
    visited += 1
    let role = axString(el, kAXRoleAttribute) ?? ""
    let subrole = axString(el, kAXSubroleAttribute) ?? ""
    if (actionable.contains(role) || readable.contains(role)) && role != "AXWindow",
       let f = axFrame(el), f.width > 2, f.height > 2, f.intersects(winFrame) {
      var label = axString(el, kAXTitleAttribute) ?? axString(el, kAXDescriptionAttribute)
        ?? axString(el, kAXPlaceholderValueAttribute) ?? axString(el, kAXHelpAttribute)
      var value: String? = nil
      if role == "AXStaticText" || role == "AXHeading" {
        label = label ?? axString(el, kAXValueAttribute)
      } else if role != "AXSecureTextField", let v = axAttr(el, kAXValueAttribute) {
        if let sv = v as? String { value = sv } else if let nv = v as? NSNumber { value = nv.stringValue }
      }
      let isField = ["AXTextField", "AXTextArea", "AXSearchField", "AXComboBox", "AXSecureTextField"].contains(role)
      let isText = readable.contains(role)
      var keep = label != nil || isField
      if isText { keep = keep && texts < 90 && (label?.count ?? 0) <= 120; if keep { texts += 1 } }
      if role == "AXCell" || role == "AXImage" { keep = keep && label != nil }
      if keep {
        lastElements.append(el)
        var item: [String: Any] = ["id": lastElements.count, "role": String(role.dropFirst(2)).lowercased(),
          "x": Double(f.midX), "y": Double(f.midY), "w": Double(f.width), "h": Double(f.height)]
        if subrole == "AXSearchField" { item["role"] = "searchfield" }
        if let l = label { item["label"] = String(l.prefix(80)) }
        if let v = value, !v.isEmpty { item["value"] = String(v.prefix(60)) }
        if let en = axAttr(el, kAXEnabledAttribute) as? Bool, !en { item["disabled"] = true }
        if let foc = axAttr(el, kAXFocusedAttribute) as? Bool, foc { item["focused"] = true }
        out.append(item)
      }
    }
    if depth < 30, containers.contains(role) || role.isEmpty || actionable.contains(role) == false {
      if let kids = axAttr(el, kAXChildrenAttribute) as? [AXUIElement] {
        for k in kids.prefix(150) { queue.append((k, depth + 1)) }
      }
    }
  }
  return ["ok": true, "app": app.localizedName ?? "", "window": axString(rootEl, kAXTitleAttribute) ?? "",
          "elements": out, "ms": Int(Date().timeIntervalSince(start) * 1000)]
}

func element(_ cmd: [String: Any]) throws -> AXUIElement {
  let id = Int(num(cmd["id"]))
  guard id >= 1 && id <= lastElements.count else {
    throw NSError(domain: "ax", code: 1, userInfo: [NSLocalizedDescriptionKey: "no element #\(id)"])
  }
  return lastElements[id - 1]
}

// ---------- push-to-talk: hold Right Option ----------
func runHotkeyMonitor() -> Never {
  let mask = (1 << CGEventType.flagsChanged.rawValue) | (1 << CGEventType.keyDown.rawValue)
  let cb: CGEventTapCallBack = { _, type, event, _ in
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
      if let tap = hotkeyTap { CGEvent.tapEnable(tap: tap, enable: true) }
      return Unmanaged.passUnretained(event)
    }
    let code = event.getIntegerValueField(.keyboardEventKeycode)
    if type == .flagsChanged && code == 61 { // right option
      let down = event.flags.contains(.maskAlternate)
      if down && !hotkeyHeld { hotkeyHeld = true; hotkeyDirty = false; print("down") }
      else if !down && hotkeyHeld { hotkeyHeld = false; print(hotkeyDirty ? "cancel" : "up") }
    } else if type == .keyDown && hotkeyHeld && !hotkeyDirty {
      hotkeyDirty = true; print("cancel") // used as a modifier (e.g. ⌥+key), not push-to-talk
    }
    return Unmanaged.passUnretained(event)
  }
  guard let tap = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
                                    eventsOfInterest: CGEventMask(mask), callback: cb, userInfo: nil) else {
    print("unavailable"); exit(1)
  }
  hotkeyTap = tap
  let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
  CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
  CGEvent.tapEnable(tap: tap, enable: true)
  print("ready")
  CFRunLoopRun()
  exit(0)
}
var hotkeyTap: CFMachPort? = nil
var hotkeyHeld = false
var hotkeyDirty = false

if CommandLine.arguments.contains("--hotkey") { runHotkeyMonitor() }

// The app in front, read live. NSWorkspace only refreshes frontmostApplication when the run loop
// spins, and this process mostly sits in readLine(), so it would keep reporting a stale app.
func frontApp() -> NSRunningApplication? {
  RunLoop.main.run(until: Date())
  let sys = AXUIElementCreateSystemWide()
  AXUIElementSetMessagingTimeout(sys, 0.25)
  if let a = axAttr(sys, kAXFocusedApplicationAttribute) {
    var pid: pid_t = 0
    if AXUIElementGetPid(a as! AXUIElement, &pid) == .success, let app = NSRunningApplication(processIdentifier: pid),
       app.activationPolicy == .regular { return app }
  }
  return NSWorkspace.shared.frontmostApplication
}

while let line = readLine() {
  RunLoop.main.run(until: Date())
  guard let data = line.data(using: .utf8),
        let cmd = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
        let op = cmd["op"] as? String else { reply(["ok": false, "error": "bad command"]); continue }
  do {
    switch op {
    case "front":
      let ws = NSWorkspace.shared
      let front = frontApp()?.localizedName ?? ""
      let apps = ws.runningApplications.filter { $0.activationPolicy == .regular }.compactMap { $0.localizedName }
      let loc = NSEvent.mouseLocation
      reply(["ok": true, "front": front, "apps": apps, "mouseX": loc.x, "mouseY": loc.y]); continue
    case "check":
      reply(["ok": true, "trusted": AXIsProcessTrusted()]); continue
    case "focus":
      // Where keystrokes will actually go right now: the system-wide focused app and element.
      let sys = AXUIElementCreateSystemWide()
      AXUIElementSetMessagingTimeout(sys, 0.25)
      var out: [String: Any] = ["ok": true]
      if let a = axAttr(sys, kAXFocusedApplicationAttribute) {
        let app = a as! AXUIElement
        var pid: pid_t = 0; AXUIElementGetPid(app, &pid)
        out["app"] = NSRunningApplication(processIdentifier: pid)?.localizedName ?? ""
        if let w = axAttr(app, kAXFocusedWindowAttribute) { out["window"] = axString(w as! AXUIElement, kAXTitleAttribute) ?? "" }
      }
      if let f = axAttr(sys, kAXFocusedUIElementAttribute) {
        let el = f as! AXUIElement
        out["role"] = ((axAttr(el, kAXRoleAttribute) as? String) ?? "").replacingOccurrences(of: "AX", with: "").lowercased()
        out["label"] = axString(el, kAXTitleAttribute) ?? axString(el, kAXDescriptionAttribute) ?? axString(el, kAXPlaceholderValueAttribute) ?? ""
        if let v = axAttr(el, kAXValueAttribute) as? String { out["value"] = String(v.prefix(80)) }
      }
      reply(out); continue
    case "elements":
      reply(collectElements()); continue
    case "press":
      let r = AXUIElementPerformAction(try element(cmd), kAXPressAction as CFString)
      if r != .success { throw NSError(domain: "ax", code: Int(r.rawValue), userInfo: [NSLocalizedDescriptionKey: "press failed (\(r.rawValue))"]) }
    case "settext":
      let el = try element(cmd)
      AXUIElementSetAttributeValue(el, kAXFocusedAttribute as CFString, kCFBooleanTrue)
      let r = AXUIElementSetAttributeValue(el, kAXValueAttribute as CFString, ((cmd["text"] as? String) ?? "") as CFString)
      if r != .success { throw NSError(domain: "ax", code: Int(r.rawValue), userInfo: [NSLocalizedDescriptionKey: "set text failed (\(r.rawValue))"]) }
    case "frame":
      guard let f = axFrame(try element(cmd)) else { throw NSError(domain: "ax", code: 2, userInfo: [NSLocalizedDescriptionKey: "element has no frame"]) }
      reply(["ok": true, "x": Double(f.midX), "y": Double(f.midY)]); continue
    case "prompt":
      let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
      reply(["ok": true, "trusted": AXIsProcessTrustedWithOptions(opts)]); continue
    case "move":
      mouse(.mouseMoved, CGPoint(x: num(cmd["x"]), y: num(cmd["y"])), .left)
    case "click":
      click(CGPoint(x: num(cmd["x"]), y: num(cmd["y"])), button: (cmd["button"] as? String) ?? "left",
            count: Int(num(cmd["clicks"] ?? 1)))
    case "drag":
      drag(CGPoint(x: num(cmd["x"]), y: num(cmd["y"])), CGPoint(x: num(cmd["x2"]), y: num(cmd["y2"])))
    case "type":
      typeText((cmd["text"] as? String) ?? "")
    case "key":
      try pressCombo((cmd["keys"] as? String) ?? "")
    case "scroll":
      scroll(CGPoint(x: num(cmd["x"]), y: num(cmd["y"])), dx: Int32(num(cmd["dx"])), dy: Int32(num(cmd["dy"])))
    default:
      throw NSError(domain: "op", code: 3, userInfo: [NSLocalizedDescriptionKey: "unknown op: \(op)"])
    }
    reply(["ok": true])
  } catch {
    reply(["ok": false, "error": error.localizedDescription])
  }
}
