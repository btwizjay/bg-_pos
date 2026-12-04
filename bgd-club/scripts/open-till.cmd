@echo off
rem Branded Gallery Dept. till: opens the point of sale in Microsoft Edge with silent printing, so receipts and
rem the cash drawer go straight to the receipt printer with no print dialog.
rem 1. Make the receipt printer the Windows default printer (Settings, Printers, turn off "Let Windows manage").
rem 2. In the receipt printer's driver, turn on "Open cash drawer before printing" (see Settings, Card machines).
rem 3. Copy this file to the desktop and open the till with it. Close every other Edge window first: the setting
rem    only takes effect when Edge starts.
start "" msedge --kiosk-printing --new-window "https://brandedgallery.ascendit.dev/pos"
