; Tauri includes hooks before defining its variables. Emit the callbacks once
; those variables exist, before MUI generates its GUI initialization code.
!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_CUSTOMFUNCTION_GUIINIT CTunesChooseDirectory

  Function CTunesChooseDirectory
    ; Only suggest a new path for first installs. Respect /D= and upgrades.
    ${If} $CmdLineInstallDir == ""
    ${AndIf} $PreviousInstallDir == ""
    ${AndIf} $UpdateMode != 1
      ${GetDrives} "HDD" CTunesTryDrive
      ClearErrors
    ${EndIf}
  FunctionEnd

  ; FileFunc supplies a fixed drive root in $9, in drive-letter order.
  Function CTunesTryDrive
    ${If} $9 == "A:\"
    ${OrIf} $9 == "B:\"
    ${OrIf} $9 == "C:\"
      Goto skipDrive
    ${EndIf}

    System::Call 'kernel32::GetDiskFreeSpaceExW(w r9, *l .r0, p 0, p 0) i.r1'
    StrCmp $1 0 skipDrive
    ; Allow space for the program, uninstaller and filesystem overhead.
    IntOp $1 ${ESTIMATEDSIZE} + 4096
    System::Int64Op $0 / 1024
    Pop $0
    ${If} $0 L< $1
      Goto skipDrive
    ${EndIf}

    StrCpy $1 "$9${PRODUCTNAME}"
    ${IfNot} ${FileExists} "$1\*.*"
      IfFileExists "$1" skipDrive
      StrCpy $1 "$9"
    ${EndIf}
    ClearErrors
    GetTempFileName $0 "$1"
    IfErrors skipDrive
    Delete "$0"
    StrCpy $INSTDIR "$9${PRODUCTNAME}"
    Push "StopGetDrives"
    Return
    skipDrive:
    Push ""
  FunctionEnd

  ; Silent installations skip .onGUIInit and have no directory page.
  Section -CTunesSilentDirectory
    ${If} ${Silent}
      Call CTunesChooseDirectory
    ${EndIf}
  SectionEnd
!macroend
