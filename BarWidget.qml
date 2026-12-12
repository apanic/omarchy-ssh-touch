import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

// SSH Touch: shows when an SSH security key (YubiKey, ed25519-sk) is waiting
// for a touch, which host is asking, and the latest requests in a popup.
// Events come from ~/.local/bin/ssh-askpass-omarchy (see README.md).
BarWidget {
  id: root
  moduleName: "io.github.apanic.ssh-touch"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  readonly property string logPath: Quickshell.env("XDG_RUNTIME_DIR") + "/ssh-touch/events.jsonl"

  property var requests: []
  property var pending: null
  readonly property bool waiting: pending !== null
  property bool popupOpen: false
  property double now: Date.now()
  // Shown once the touch was given, so a quick touch still registers.
  property bool justConfirmed: false

  function close() { popupOpen = false }

  function refresh(text) {
    now = Date.now()
    var wasWaiting = waiting
    var parsed = Model.parse(text, now)
    requests = parsed.requests
    pending = parsed.pending
    if (wasWaiting && !waiting && requests.length > 0 && requests[0].outcome === "done") {
      justConfirmed = true
      confirmedTimer.restart()
    }
  }

  function elapsed(fromMs, toMs) {
    var s = Math.max(0, Math.round((toMs - fromMs) / 1000))
    return s < 60 ? strings.t("time.seconds").arg(Commons.I18n.formatNumber(s))
                  : strings.t("time.minutes").arg(Commons.I18n.formatNumber(Math.floor(s / 60)))
  }

  function clock(ms) {
    return new Date(ms).toLocaleTimeString(Qt.locale(Commons.I18n.formatLocale), "HH:mm:ss")
  }

  function outcomeText(r) {
    if (r.end === null) return strings.t("outcome.waiting").arg(elapsed(r.start, now))
    return strings.t("outcome." + r.outcome).arg(elapsed(r.start, r.end))
  }

  Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  FileView {
    id: logFile
    path: root.logPath
    watchChanges: true
    printErrors: false
    onLoaded: root.refresh(text())
    onLoadFailed: root.refresh("")
    onFileChanged: reload()
  }

  // The helper creates the file on first use; make it exist now so the
  // watch above has something to follow. Private dir, append-only touch.
  Process {
    running: true
    command: ["sh", "-c", "d=\"$1\"; mkdir -p -m 700 \"${d%/*}\" && touch \"$d\"", "sh", root.logPath]
    onExited: logFile.reload()
  }

  // Ticks only while something is moving: a request waiting (elapsed time,
  // stale check) or the popup open (relative times).
  Timer {
    interval: 1000
    repeat: true
    running: root.waiting || root.popupOpen
    onTriggered: root.refresh(logFile.text())
  }

  Timer {
    id: confirmedTimer
    interval: 1500
    onTriggered: root.justConfirmed = false
  }

  // The pulse lives on this wrapper: WidgetButton drives its own opacity
  // (dimming), and animating that directly would break the binding.
  Item {
    id: pulse
    anchors.fill: parent

    SequentialAnimation on opacity {
      // A slow breathing while a touch is waiting, so it catches the eye
      // without flashing. Off when animations are off.
      running: root.waiting && !Style.reduceMotion
      loops: Animation.Infinite
      onRunningChanged: if (!running) pulse.opacity = 1
      NumberAnimation { to: 0.45; duration: Style.duration(700); easing.type: Easing.OutCubic }
      NumberAnimation { to: 1; duration: Style.duration(700); easing.type: Easing.OutCubic }
    }

    WidgetButton {
      id: button
      anchors.fill: parent
      bar: root.bar
      active: root.waiting
      dimmed: !root.waiting && !root.justConfirmed
      text: root.waiting ? "󰌋 " + Model.shortLabel(root.pending)
                         : (root.justConfirmed ? "󰄬" : "󰌋")
      tooltipText: root.waiting
        ? strings.t("tooltip.waiting").arg(root.pending.cmd)
        : (root.requests.length > 0
            ? strings.t("tooltip.last").arg(Model.shortLabel(root.requests[0])).arg(root.elapsed(root.requests[0].start, root.now))
            : strings.t("tooltip.idle"))
      onPressed: function(mouseButton) { root.popupOpen = !root.popupOpen }
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(340))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Column {
      id: column
      width: parent.width
      spacing: Style.space(8)

      Text {
        textFormat: Text.PlainText
        text: strings.t("popup.title")
        color: Commons.Color.popups.text
        font.family: Style.font.family
        font.pixelSize: Style.font.subtitle
        font.bold: true
      }

      Text {
        width: parent.width
        textFormat: Text.PlainText
        wrapMode: Text.Wrap
        visible: root.requests.length === 0
        text: strings.t("popup.empty")
        color: Commons.Color.popups.text
        opacity: 0.7
        font.family: Style.font.family
        font.pixelSize: Style.font.body
      }

      Repeater {
        model: root.requests

        delegate: Column {
          required property var modelData
          width: column.width
          spacing: Style.space(2)

          Row {
            width: parent.width
            spacing: Style.space(8)

            Text {
              id: hostText
              textFormat: Text.PlainText
              text: Model.shortLabel(modelData) || "ssh"
              color: modelData.end === null ? Commons.Color.urgent : Commons.Color.popups.text
              font.family: Style.font.family
              font.pixelSize: Style.font.body
              font.bold: true
              elide: Text.ElideRight
              width: Math.min(implicitWidth, parent.width * 0.45)
            }
            Text {
              textFormat: Text.PlainText
              text: root.clock(modelData.start) + "  ·  " + root.outcomeText(modelData)
              color: Commons.Color.popups.text
              opacity: 0.7
              font.family: Style.font.family
              font.pixelSize: Style.font.body
              elide: Text.ElideRight
              width: parent.width - hostText.width - parent.spacing
            }
          }

          Text {
            width: parent.width
            textFormat: Text.PlainText
            text: modelData.cmd
            color: Commons.Color.popups.text
            opacity: 0.55
            font.family: root.bar ? root.bar.fontFamily : Style.font.family
            font.pixelSize: Style.font.body * 0.9
            elide: Text.ElideMiddle
          }
        }
      }
    }
  }
}
