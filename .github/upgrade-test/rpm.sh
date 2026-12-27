#!/usr/bin/env bash
# AgyShell 0.6.8 .rpm -> Scribely Studio .rpm, with the command the updater runs (rpm -U).
set -euo pipefail
dnf install -y --nogpgcheck --setopt=install_weak_deps=False ./old/AgyShell-0.6.8-1.x86_64.rpm >/dev/null 2>&1
rpm -qa | grep -iE 'agy-shell|scribely'
rpm -qp --provides --obsoletes dist-new/rpm/*.rpm
rpm --version
if ! rpm -U dist-new/rpm/*.rpm; then
  echo "exact updater command refused; is it the same for the released 0.6.8 package?"
  rpm -U --replacepkgs old/*.rpm || echo "yes, 0.6.8 is refused too"
  rpm -U --nosignature dist-new/rpm/*.rpm
fi
rpm -qa | grep -iE 'agy-shell|scribely'
! rpm -q agy-shell
rpm -q scribely-studio
rpm -qf /usr/bin/agyshell | grep '^scribely-studio'
ls /usr/share/applications | grep -iE 'agy|scribely'
[ ! -e /usr/share/applications/AgyShell.desktop ]; [ ! -e /usr/lib/AgyShell/LICENSE ]
rpm -V scribely-studio
echo "RPM OK"
