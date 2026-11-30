# Day 3 Windows USB acceptance

**Step 3.12 approved.** The owner reported **30/30** physical Windows USB acceptance checks passed. Windows version was reported as **Other or unknown**. Additional feedback was **None**. Cumulative owner-reported manual acceptance is **334/334**. These results apply to the Step 3.12 bundle below.

**Step 3.13 approved.** The owner approved the corrected Windows build after **10/10** targeted physical retest checks passed, with no additional feedback. Day 3 manual acceptance is **241/241** and cumulative acceptance is **344/344**. The development dependency advisory and renderer chunk-size warning remain deferred. The [security review](../security/day-3-security-review.md) identifies the corrected bundle and its checksum.

## Build and files

Build from the project root. The output directory below belongs to Step 3.12. For another reproducible build, choose a fresh sibling output directory to preserve this handoff.

```sh
npm run package:win:dir -- --config.directories.output=packaging-output/day-3-step-3.12
node scripts/packaging/verify.mjs packaging-output/day-3-step-3.12/win-unpacked
```

| Item                        | Actual build                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| Application folder          | `/Users/mayursuryawanshi/Desktop/Projects/OT-TA/packaging-output/day-3-step-3.12/win-unpacked` |
| Executable and architecture | `OT-TA.exe`, Windows PE32+ x64                                                                 |
| Folder size                 | 376,367,618 bytes (358.93 MiB)                                                                 |
| Executable size             | 250,417,152 bytes                                                                              |
| Executable SHA-256          | `d0b9d352274ec0ba89af402f9d73b19994893b6924db49dbf817d183296bdf0c`                             |
| Folder checksum manifest    | `packaging-output/day-3-step-3.12/SHA256SUMS.txt`, 72 shipped files                            |
| Manifest SHA-256            | `2d130cab292c6924c962d1b28af0919836efaccf8dca969ebe39971b0c9a2bee`                             |

Electron Builder used Electron **45.5.0**. Static inspection of the Windows executable found the embedded Node.js **24.22.3**, SQLite **3.54.1** and `node:sqlite` identifiers. The matching macOS Electron smoke queried SQLite and returned the same runtime versions. The owner later verified the Step 3.12 bundle during the physical USB checks recorded above.

The package allowlist and byte comparisons passed for all 151 ASAR files. Extracted application content passed Gitleaks. The bundle contains no development database, environment file, private document, development test suite or development dependency tree. The existing standalone diagnostic smoke is intentionally part of the desktop bundle.

The native and Docker suites each passed **289/289**, the database suite passed **15/15**, and the macOS Electron business smoke passed **20/20**. TypeScript, ESLint, Prettier, application build, and security checks passed. The Windows build retains the existing Vite chunk-size warning and uses Electron Builder's default icon. Both owner database files and the migration retained their starting fingerprints.

The distribution is the entire `win-unpacked` directory. Electron, its embedded Node.js runtime and SQLite, the compiled OT-TA frontend, and the Windows runtime files ship together. A compatible standard Windows x64 computer should launch it directly without an installer or a separate Node.js, Electron, or SQLite installation. The executable is unsigned and uses the `asInvoker` execution level. Use a computer where office policy permits this binary.

## Copy to USB and launch

1. Use a writable USB drive and a new directory such as `OT-TA-Day3-312`. Keep all existing OT-TA folders and databases separate. Copy the **contents of the entire** `win-unpacked` directory into the new directory, keeping the subdirectories intact. For example, `E:\OT-TA-Day3-312\OT-TA.exe` and `E:\OT-TA-Day3-312\resources\app.asar` should be present. Replace `E:` with the letter Windows assigned to your drive.
2. Before launch, check the executable using this PowerShell command. Compare its `Hash` with the executable checksum above. The optional `SHA256SUMS.txt` next to the source bundle lists every shipped file and remains outside the USB application folder.

   ```powershell
   Get-FileHash -Algorithm SHA256 'E:\OT-TA-Day3-312\OT-TA.exe'
   ```

3. Use a physically offline test computer or disconnect networking if permitted. Sign in with your normal Windows account. In File Explorer, open the USB folder and double-click **OT-TA.exe**. Record the assigned drive letter and whether any permission, security, or runtime prompt appears. Stop and record any blocking policy notice.
4. Use the test data below. Complete the checklist before using data from any other installation.

## Synthetic data

| Field                   | Test value                    |
| ----------------------- | ----------------------------- |
| Employee                | TEST Windows USB              |
| Designation             | Test Technician               |
| P.F. Number             | 000123                        |
| Account / Ticket Number | 000456                        |
| Headquarters            | TEST HQ                       |
| Shed / Yard             | TEST Yard                     |
| Period From and To      | 01/12/2026 through 14/12/2026 |

Create Train Duty **00042** on **01/12/2026** with departure **08:00**, arrival **12:00**, sign on **07:00**, and sign off **13:00**. Add Maintenance Duty on **02/12/2026**, TR on **03/12/2026**, LAP on **04/12/2026**, and In Route on **05/12/2026**. For an overnight test, enter train **00043** with departure **06/12/2026 22:00** and arrival **07/12/2026 06:00**. Enter the arrival date explicitly. Optionally add a manual progressive override of **00:00** and a periodic rest of **27:30** through the advanced row editor. Leave some optional fields blank.

## Physical acceptance checklist

Record Pass, Fail or Blocked for each item and note the observed behavior.

| Check                                | Expected result                                                                                                                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard account and offline startup | OT-TA opens from the USB copy without elevation or an installer. Home, Open OT and the local connection status are available offline. TA remains unavailable                                                                                      |
| All six OT screens                   | OT Dashboard, New OT Register, OT Duty Register, Saved OT Registers, Print Preview and Printed Documents open. Back and Home return to the correct screens                                                                                        |
| Create a register                    | The synthetic form saves one register, opens its returned Register ID, preserves leading zeros, and displays a 14-day inclusive period                                                                                                            |
| Add, edit and delete duties          | Add the synthetic duties. Edit one selected duty and refresh. Delete one designated synthetic duty after confirmation. Other duties remain. Record which duty was deleted so it can be checked after restart                                      |
| Saved filters and reopen             | Filter by December 2026 and reopen the same register. Confirm the changed duty and remaining rows. Back restores the saved filters                                                                                                                |
| Print Preview                        | Verify the correct register and 14 columns, DD/MM/YYYY dates, 24-hour clocks, overnight dates, borders, and special-duty lines. Try Zoom In, Zoom Out, Fit Page, Reset Zoom and Refresh Preview. Print and Save PDF remain disabled               |
| Printed Documents                    | Confirm the empty state and disabled filters. Go to Print Preview offers a selector. Back returns to Printed Documents. No PDF is generated                                                                                                       |
| Keyboard                             | Use Tab and Shift+Tab to reach actions and see focus. Use Enter or Space on buttons and the date-row controls. Check Cancel-first focus when deleting and Continue Editing when leaving a dirty form                                              |
| Windows scaling                      | At 100%, 125% and 150% Windows display scaling, verify the forms, navigation, dialogs, focus indicators and preview. Scroll the duty table to the final column. Record each setting separately and mark unavailable settings blocked              |
| Close and restart                    | Close normally, reopen from the same USB folder while offline, and verify the same register ID, edited duty and deletion result                                                                                                                   |
| Eject and reconnect                  | Close normally, use Windows Safely Remove Hardware or Eject, and reconnect. Open the same application folder and confirm the register persists                                                                                                    |
| Different drive letter               | If Windows assigns a different letter when reconnecting or using another authorized x64 computer, launch from that letter and verify the same records. Mark this check blocked if the letter does not change. Leave drive-letter policy unchanged |
| Storage verification                 | After the first save, verify the database exists under the USB folder and normal runtime files are under its `.runtime` directory. No print output is expected                                                                                    |

## Storage and shutdown

| Application-controlled storage       | Expected location relative to `OT-TA.exe`                                                |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| SQLite database                      | `data\ot-ta.db`                                                                          |
| SQLite rollback journal, when active | `data\ot-ta.db-journal` alongside the database. The application uses DELETE journal mode |
| Electron profile and session         | `.runtime\profile` and `.runtime\session`                                                |
| Logs and crash data                  | `.runtime\logs` and `.runtime\crash-dumps`                                               |
| Printed documents                    | Future output is reserved under `printed-documents`. Step 3.12 generates no documents    |

The unpacked app resolves its storage root from the executable's directory and uses relative children. An unavailable or unwritable root fails with a startup error. It does not redirect permanent application data to host storage. Normal shutdown closes the SQLite connection. Windows itself may retain traces such as security logs or recent-item history.

Close OT-TA with the window close button and wait until it exits before using Eject. If Windows reports that the drive is in use, leave it connected and close windows or processes using the USB through normal authorized controls. Reconnect before launching OT-TA again.

## Troubleshooting

- **Windows blocks the executable.** Record the exact warning and stop. Use the office-approved process for unsigned applications.
- **Missing DLL, resources or launch files.** Verify the executable hash and copy the complete folder again into a fresh destination. Keep older USB data separate.
- **Startup storage error.** Confirm the correct USB folder is present, writable by your standard account, and has free space. An authorized spare read-only USB, if available, may be used to confirm safe failure. Do not change permissions, use elevation, or use an owner database for this check.
- **Test records appear missing.** Confirm the shortcut or File Explorer path points to the exact same USB folder, even if its drive letter changed. Compare the register period and returned ID. Do not move, reset or synchronize any database.
- **Scaling or offline controls are unavailable.** Record the blocked settings and continue with the checks allowed on that machine.
