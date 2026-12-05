@echo off
rem Branded Gallery Dept. till: opens the point of sale in its own Microsoft Edge window with silent printing,
rem so receipts and the cash drawer go straight to the receipt printer with no print dialog.
rem
rem Silent printing sends EVERY print from this window to the Windows default printer (the receipt printer).
rem So print Zebra price labels from your normal Edge window, not this one: there the print dialog lets you
rem choose the Zebra.
rem
rem 1. Make the receipt printer the Windows default printer (Settings, Printers, turn off "Let Windows manage").
rem 2. In the receipt printer's driver, turn on "Open cash drawer before printing".
rem 3. Copy this file to the desktop and open the till with it.
start "" msedge --user-data-dir="%LOCALAPPDATA%\BGD-Till" --kiosk-printing --new-window "https://brandedgallery.ascendit.dev/pos"
