; Upgrade from AgyShell, the app's name up to 0.6.8, for the .exe installer.
;
; Tauri names the install folder, the registry keys and the shortcuts after the product, so on its
; own the renamed installer would leave AgyShell in place and install a second app next to it.
; These hooks make it the same app under a new name: it is installed into AgyShell's folder (so
; pinned shortcuts keep working), and AgyShell's shortcuts and its entry in the list of installed
; apps are replaced. A computer without AgyShell is not affected.
;
; This file is included before Tauri defines PRODUCTNAME and the others, so only the macros, which
; are expanded later, can use those names.

!define LEGACYNAME "AgyShell"
!define LEGACYKEY "Software\mtr\${LEGACYNAME}"
!define LEGACYUNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${LEGACYNAME}"
!define LEGACYBINARY "agyshell.exe"
!define DEFAULTINSTALLDIR "$LOCALAPPDATA\Scribely Studio"

; AgyShell's folder, empty if it is not installed
Var LegacyInstallDir

; The Windows Installer product code and folder of an AgyShell that came from the .msi
Var LegacyMsiProduct
Var LegacyMsiDir

!macro FindLegacyInstall
  ReadRegStr $LegacyInstallDir SHCTX "${LEGACYKEY}" ""
  ${If} $LegacyInstallDir != ""
  ${AndIfNot} ${FileExists} "$LegacyInstallDir\${LEGACYBINARY}"
    StrCpy $LegacyInstallDir ""
  ${EndIf}
!macroend

; Someone who had AgyShell from the .msi and now runs the .exe: remove the .msi version. Tauri does
; this itself only when the names match. Not while updating: an update has the same type as the app
; it replaces. The code is the upgradeCode in tauri.conf.json.
!macro RemoveLegacyMsi
  ${If} $UpdateMode <> 1
    System::Call 'msi::MsiEnumRelatedProducts(t "{6FCD0E90-7AC0-5568-A812-E4166D1AF49E}", i 0, i 0, t .s) i .r0'
    Pop $LegacyMsiProduct
    ${If} $0 = 0
      System::Call 'msi::MsiGetProductInfo(t "$LegacyMsiProduct", t "InstalledProductName", t .r1, *i ${NSIS_MAX_STRLEN})'
      System::Call 'msi::MsiGetProductInfo(t "$LegacyMsiProduct", t "InstallLocation", t .s, *i ${NSIS_MAX_STRLEN})'
      Pop $LegacyMsiDir
      ${If} $1 == "${LEGACYNAME}"
        !insertmacro CheckIfAppIsRunning "$LegacyMsiDir${LEGACYBINARY}" "${LEGACYNAME}"
        ${If} ${Silent}
          ExecWait '"$SYSDIR\msiexec.exe" /x $LegacyMsiProduct /quiet /norestart'
        ${Else}
          ExecWait '"$SYSDIR\msiexec.exe" /x $LegacyMsiProduct /passive /norestart'
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

; Offer AgyShell's folder on the page where the person picks one
!define MUI_CUSTOMFUNCTION_GUIINIT UseLegacyInstallDir
Function UseLegacyInstallDir
  !insertmacro FindLegacyInstall
  ${If} $LegacyInstallDir != ""
  ${AndIf} $INSTDIR == "${DEFAULTINSTALLDIR}"
    StrCpy $INSTDIR $LegacyInstallDir
  ${EndIf}
FunctionEnd

!macro NSIS_HOOK_PREINSTALL
  !insertmacro RemoveLegacyMsi
  !insertmacro FindLegacyInstall
  ${If} $LegacyInstallDir != ""
    ${If} $INSTDIR == "${DEFAULTINSTALLDIR}"
      ; A silent install has no pages, so the folder is still the default one
      StrCpy $INSTDIR $LegacyInstallDir
      SetOutPath $INSTDIR
      ; Tauri has just created the default folder; this removes it only if it is empty
      RMDir "${DEFAULTINSTALLDIR}"
    ${ElseIf} $INSTDIR != $LegacyInstallDir
      ; The person picked another folder: remove the old copy. `/UPDATE` keeps their data
      ExecWait '"$LegacyInstallDir\uninstall.exe" /S /UPDATE _?=$LegacyInstallDir'
      Delete "$LegacyInstallDir\uninstall.exe"
      RMDir "$LegacyInstallDir"
    ${EndIf}
  ${EndIf}
!macroend

; Renames AgyShell's shortcut in `folder`, or deletes it if there is one with the new name already.
; Clobbers $0-$3, like Tauri's own shortcut macros.
!macro ReplaceLegacyShortcut folder
  !insertmacro IsShortcutTarget "${folder}\${LEGACYNAME}.lnk" "$LegacyInstallDir\${LEGACYBINARY}"
  Pop $0
  ${If} $0 = 1
    ${If} ${FileExists} "${folder}\${PRODUCTNAME}.lnk"
      Delete "${folder}\${LEGACYNAME}.lnk"
    ${Else}
      Rename "${folder}\${LEGACYNAME}.lnk" "${folder}\${PRODUCTNAME}.lnk"
      !insertmacro SetShortcutTarget "${folder}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ${If} $LegacyInstallDir != ""
    !insertmacro ReplaceLegacyShortcut "$SMPROGRAMS"
    !insertmacro ReplaceLegacyShortcut "$DESKTOP"

    DeleteRegKey SHCTX "${LEGACYUNINSTKEY}"
    DeleteRegValue SHCTX "${LEGACYKEY}" ""
    DeleteRegValue SHCTX "${LEGACYKEY}" "Installer Language"
    DeleteRegKey /ifempty SHCTX "${LEGACYKEY}"

    ; Have Explorer show the new icon
    !insertmacro UPDATEFILEASSOC
  ${EndIf}
!macroend
