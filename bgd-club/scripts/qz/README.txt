Branded Gallery Dept. till: opening the cash drawer with no paper (QZ Tray)

Once, on the till computer:
1. Install QZ Tray for Windows from https://qz.io/download/ (defaults). A QZ icon appears by the clock.
2. Copy override.crt (this folder) into C:\Program Files\QZ Tray\
3. Restart QZ Tray: right-click the QZ icon by the clock, Exit, then start QZ Tray again from the Start menu.
4. Open the till (open-till.cmd). The dot on "Open drawer" turns green when QZ Tray is connected.
   If Edge asks to let the site access devices on the local network, choose Allow.

Open drawer and every cash sale then send the drawer signal straight to the ZONERICH printer: no paper.
Without QZ Tray (grey dot) the till falls back to printing a short strip, which needs "open cash drawer" turned on
in the printer driver.

override.crt is the shop's public certificate (valid to December 2031). The matching private key is kept only on
the server, as QZ_PRIVATE_KEY_B64.
