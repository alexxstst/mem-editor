"""Интеграционный тест собранного приложения внутри Xvfb и отдельной сессии D-Bus."""

import os
import subprocess
import sys
import tempfile
import threading
import time

import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

WATCHER = 'org.kde.StatusNotifierWatcher'
PROPERTIES = 'org.freedesktop.DBus.Properties'


class Panel(dbus.service.Object):
    """Имитируем только системную панель. Значок и меню создаёт Tauri."""

    address = None
    enabled = True

    @dbus.service.method(WATCHER, in_signature='s', sender_keyword='sender')
    def RegisterStatusNotifierItem(self, service, sender=None):
        self.address = ((sender, service) if service.startswith('/')
                        else (service, '/StatusNotifierItem'))

    @dbus.service.method(PROPERTIES, in_signature='ss', out_signature='v')
    def Get(self, interface, prop):
        return self.GetAll(interface)[prop]

    @dbus.service.method(PROPERTIES, in_signature='s', out_signature='a{sv}')
    def GetAll(self, interface):
        return {'IsStatusNotifierHostRegistered': dbus.Boolean(self.enabled),
                'ProtocolVersion': dbus.Int32(0),
                'RegisteredStatusNotifierItems': dbus.Array([], signature='s')}


def wait_for(predicate, label):
    for _ in range(80):
        if predicate():
            print('OK', label, flush=True)
            return
        time.sleep(0.1)
    raise RuntimeError(label)


def visible():
    return subprocess.run(['xdotool', 'search', '--onlyvisible', '--name', '^Mem Editor$'],
                          stdout=subprocess.DEVNULL).returncode == 0


def managed(window):
    # После обычного сворачивания окно остаётся в списке окон Openbox.
    clients = subprocess.check_output(['xprop', '-root', '_NET_CLIENT_LIST'], text=True)
    return hex(int(window)) in clients.replace(',', ' ').split()


def hide():
    subprocess.run(['xdotool', 'key', '--clearmodifiers', 'ctrl+shift+m'], check=True)


def check(program):
    DBusGMainLoop(set_as_default=True)
    bus = dbus.SessionBus()
    panel = Panel(dbus.service.BusName(WATCHER, bus=bus, do_not_queue=True), '/StatusNotifierWatcher')
    loop = GLib.MainLoop()
    threading.Thread(target=loop.run, daemon=True).start()
    with tempfile.TemporaryDirectory() as home:
        env = dict(os.environ, HOME=home, WEBKIT_DISABLE_DMABUF_RENDERER='1',
                   CODEX_HOME=home+'/.codex', CLAUDE_CONFIG_DIR=home+'/.claude')
        app = subprocess.Popen([program], env=env)
        try:
            wait_for(lambda: panel.address, 'SNI registration')
            wait_for(visible, 'startup')
            time.sleep(1.5)
            item = bus.get_object(*panel.address)
            menu_path = item.Get('org.kde.StatusNotifierItem', 'Menu', dbus_interface=PROPERTIES)
            menu = dbus.Interface(bus.get_object(panel.address[0], menu_path), 'com.canonical.dbusmenu')
            _, layout = menu.GetLayout(0, -1, dbus.Array([], signature='s'))
            ids = {str(entry[1].get('label')): entry[0] for entry in layout[2]}
            window = subprocess.check_output(['xdotool', 'getactivewindow'], text=True).strip()
            assert managed(window)
            subprocess.run(['xdotool', 'windowminimize', window], check=True)
            wait_for(lambda: not visible() and not managed(window), 'system minimize to tray')
            item.Activate(0, 0, dbus_interface='org.kde.StatusNotifierItem')
            wait_for(lambda: visible() and managed(window), 'restore after system minimize')
            hide()
            wait_for(lambda: not visible(), 'hidden')
            item.Activate(0, 0, dbus_interface='org.kde.StatusNotifierItem')
            wait_for(visible, 'left-click restore')
            hide()
            wait_for(lambda: not visible(), 'hidden again')
            menu.Event(ids['Показать Mem Editor'], 'clicked', dbus.Int32(0), dbus.UInt32(0))
            wait_for(visible, 'menu restore')
            hide()
            wait_for(lambda: not visible(), 'hidden before second launch')
            subprocess.run([program], env=env, check=True, timeout=6)
            wait_for(visible, 'second launch restores original window')
            assert app.poll() is None
            # Крестик открывает диалог. Escape возвращает в редактор.
            window = subprocess.check_output(['xdotool', 'getactivewindow'], text=True).strip()
            subprocess.run(['xdotool', 'key', 'alt+F4'], check=True)
            time.sleep(0.65)
            assert visible(), 'closed without a choice'
            subprocess.run(['xdotool', 'key', 'Escape'], check=True)
            time.sleep(0.3)
            assert visible()
            subprocess.run(['xdotool', 'key', 'alt+F4'], check=True)
            time.sleep(0.6)
            # У диалога по умолчанию выбран безопасный вариант «Свернуть в трей».
            subprocess.run(['xdotool', 'key', 'Return'], check=True)
            wait_for(lambda: not visible(), 'close to tray')
            assert app.poll() is None
            item.Activate(0, 0, dbus_interface='org.kde.StatusNotifierItem')
            wait_for(visible, 'restore after close')
            panel.enabled = False
            hide()
            time.sleep(2.5)
            assert visible(), 'window hidden without an active panel'
            print('OK unavailable panel', flush=True)
            subprocess.run(['xdotool', 'windowminimize', window], check=True)
            wait_for(lambda: not visible(), 'ordinary minimize without tray panel')
            time.sleep(2.5)
            assert managed(window), 'minimized window disappeared from task list'
            panel.enabled = True
            subprocess.run(['xdotool', 'windowactivate', window], check=True)
            wait_for(visible, 'restore from task list')
            hide()
            wait_for(lambda: not visible(), 'hidden before quit')
            menu.Event(ids['Выйти'], 'clicked', dbus.Int32(0), dbus.UInt32(0))
            assert app.wait(timeout=6) == 0
            print('OK tray exit', flush=True)
        finally:
            if app.poll() is None:
                app.terminate()
                app.wait(timeout=6)
            loop.quit()


if __name__ == '__main__':
    check(sys.argv[1])
