!include /CHARSET=UTF8 "${TAURIDIR}\windows\installer-options.nsh"

; Older versions always placed a shortcut in Startup. The in-app switch owns
; autostart now. Never remove an unrelated shortcut with the same name.
!macro CTunesRemoveLegacyStartup
  !insertmacro IsShortcutTarget "$SMSTARTUP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  Pop $ShortcutTargetMatches
  ${If} $ShortcutTargetMatches = 1
    Delete "$SMSTARTUP\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  CreateShortCut "$DESKTOP\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
  !insertmacro CTunesRemoveLegacyStartup
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro CTunesRemoveLegacyStartup
  ${EndIf}
!macroend
