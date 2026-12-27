#!/usr/bin/env bash
# AgyShell 0.6.8 .deb -> Scribely Studio .deb, with the command the updater runs (dpkg -i).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
new=$(ls dist-new/deb/*.deb); newimg=$(ls dist-new/appimage/*.AppImage)
shot() { import -window root "$1.png"; convert "$1.png" -quality 70 "$1.jpg"; echo "SHOT-BEGIN $1"; base64 -w 200 "$1.jpg"; echo "SHOT-END $1"; }
runapp() { # command, name
  "${@:2}" >"$1.log" 2>&1 & local pid=$!
  sleep 20
  kill -0 $pid || { echo "the app did not stay open"; cat "$1.log"; exit 1; }
  xwininfo -root -tree | grep -iE '"(AgyShell|Scribely Studio)"' || true
  shot "$1"
  kill $pid; wait $pid 2>/dev/null || true; sleep 2
}
echo "== install 0.6.8"
sudo apt-get install -y ./old/AgyShell_0.6.8_amd64.deb >/dev/null
dpkg -l | grep -iE 'agy-shell|scribely'
runapp old agyshell
python3 "$here/seed.py" seed
runapp old-seeded agyshell
echo "== control file"; dpkg-deb -f "$new"
echo "== update"
sudo dpkg -i "$new"
echo "== after"
dpkg -l | grep -iE 'agy-shell|scribely' || true
[ "$(dpkg-query -W -f='${db:Status-Status}' agy-shell 2>/dev/null || echo gone)" != installed ]
[ "$(dpkg-query -W -f='${db:Status-Status}' scribely-studio)" = installed ]
dpkg -S /usr/bin/agyshell | grep '^scribely-studio:'
ls /usr/share/applications | grep -iE 'agy|scribely'
[ ! -e /usr/share/applications/AgyShell.desktop ]; [ ! -e /usr/lib/AgyShell ]
cat "/usr/share/applications/Scribely Studio.desktop"; desktop-file-validate "/usr/share/applications/Scribely Studio.desktop" || true
ls -la "/usr/lib/Scribely Studio"
runapp new agyshell
python3 "$here/seed.py" check
echo "== a second update over the new name"; sudo dpkg -i "$new" | tail -2
echo "== apt can also do the switch"
sudo dpkg -r scribely-studio >/dev/null; sudo apt-get install -y ./old/AgyShell_0.6.8_amd64.deb >/dev/null
sudo apt-get install -y "./$new" | grep -iE 'remov|install'
[ "$(dpkg-query -W -f='${db:Status-Status}' agy-shell 2>/dev/null || echo gone)" != installed ]
sudo dpkg -r scribely-studio >/dev/null
echo "== AppImage starts and reads the same data"
cp "$newimg" AgyShell_0.6.8_amd64.AppImage; chmod +x AgyShell_0.6.8_amd64.AppImage
runapp appimage ./AgyShell_0.6.8_amd64.AppImage --appimage-extract-and-run
pkill -f agyshell || true
python3 "$here/seed.py" check
echo "LINUX OK"
