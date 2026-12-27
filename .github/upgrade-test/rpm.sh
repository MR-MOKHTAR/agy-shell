#!/usr/bin/env bash
# AgyShell 0.6.8 .rpm -> Scribely Studio .rpm, with the command the updater runs (rpm -U).
set -euo pipefail
dnf install -y ./old/AgyShell-0.6.8-1.x86_64.rpm >/dev/null
rpm -qa | grep -iE 'agy-shell|scribely'
rpm -qp --provides --obsoletes dist-new/rpm/*.rpm
rpm -U dist-new/rpm/*.rpm
rpm -qa | grep -iE 'agy-shell|scribely'
! rpm -q agy-shell
rpm -q scribely-studio
rpm -qf /usr/bin/agyshell | grep '^scribely-studio'
ls /usr/share/applications | grep -iE 'agy|scribely'
[ ! -e /usr/share/applications/AgyShell.desktop ]; [ ! -e /usr/lib/AgyShell/LICENSE ]
rpm -V scribely-studio
echo "RPM OK"
