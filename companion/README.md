# PubBug Companion

[Download for Windows](https://github.com/dnncha/pubbug/releases/download/windows-v1.1.0/PubBug-Setup.exe) · [Download for macOS 14 or later](https://github.com/dnncha/pubbug/releases/download/companion-v1.1.0/PubBug-Companion.dmg) · [Open Audit Studio](https://pubbug.org/studio)

Upgrading to 1.1.0? Quit the previous companion first. To use Google Antigravity, run `agy login`, open the companion, then connect in Studio and select **Antigravity**.

On Windows 10 or 11 x64, run **PubBug-Setup.exe**. It installs for your account and adds PubBug Companion to Start. The installer is unsigned, so Windows may show an unknown publisher warning. [Check the release checksum](https://github.com/dnncha/pubbug/releases/tag/windows-v1.1.0). Sign in with ChatGPT, choose **Connect agents** in Studio and approve **Connect this tab**. Closing the window keeps the companion in the system tray. Quit from the tray before uninstalling through Windows Settings. Claude Code and Antigravity CLI require separate installation and sign-in.

## Mac

1. Open the disk image, drag **PubBug Companion** into Applications and open the app.
2. Sign in with ChatGPT if prompted. Codex and Node are included. For Claude Code or Antigravity CLI, install and sign in separately.
3. In Studio, choose **Connect agents**, then **Connect this tab**. Leave the local window open during your audit.

The ladybug in the Mac menu bar opens Studio or starts Codex sign-in again. Quit from that menu to stop the service. To uninstall, quit and move the application to Trash. Browser sessions and your existing provider accounts are separate. If the app reports port 3976 is occupied, stop any previous terminal copy with Control-C first.

## Terminal option

With Node 22.13+ and a signed-in Codex CLI, Claude Code, or Google Antigravity CLI (`agy`) executable on your PATH, use the following command. No repository checkout is needed.

```sh
npx -y https://pubbug.org/companion.tgz
```

The [companion source](../bin/pubbug-studio.mjs) binds to the loopback interface. Only the connected Studio window can request audits through the pairing interface. Runs use your provider allowance and send the supplied text to your provider. Only share material you are allowed to send.

## Packaging

Run `node scripts/pack-companion.mjs` to refresh the dependency-free terminal archive. The Mac build uses Xcode, librsvg and a Developer ID Application certificate. Set SIGN_ID to its signing identity and run `bash scripts/package-companion.sh`. The output under ~/Library/Caches/PubBugRelease contains a universal app and a signed disk image. Submit the image with notarytool, staple the ticket and validate with stapler and Gatekeeper before release. The package includes Node 24.24.0 and the Codex 0.177.4 CLI with their license files. Install Claude Code or Antigravity CLI separately.


## Build on Windows

Run `./companion/windows/build.ps1` with PowerShell 7.4+, .NET Framework 4.8 and Inno Setup 6. The build downloads and verifies pinned Node and Codex archives. Run `./companion/windows/test.ps1` only on a disposable Windows machine. It installs and removes the app. The manual Windows companion workflow runs both scripts before uploading the setup program.

## Windows distribution

[Code signing policy](https://pubbug.org/companion#signing) · [Privacy policy](https://pubbug.org/companion#privacy)

The Windows workflow packs an x64 MSIX, verifies the extracted files against the staging directory and tests the extracted app. The default PubBug-validation-only.msix is for inspection only. Never publish or submit it. Set GitHub repository variables STORE_IDENTITY, STORE_PUBLISHER, STORE_PUBLISHER_NAME and STORE_PRODUCT_NAME from Partner Center’s Package/Identity/Name, Package/Identity/Publisher, publisher display name and reserved product name. Run the workflow again and submit PubBug-Store.msix after checking the listing screenshot and testing packaged activation on Windows.

Direct installer signing is opt-in on main. Once approved, configure the SignPath GitHub integration, SIGNPATH_ORGANIZATION_ID, SIGNPATH_PROJECT and SIGNPATH_POLICY variables and a submitter-only SIGNPATH_API_TOKEN secret. Select the signing option on manual dispatch. The separate signing job accepts only the current run’s installer artifact and checks the publisher, trust and timestamp before exporting windows-signed. Review the build and approve in SignPath. Use only the verified signed artifact and its new checksum for a signed release.
